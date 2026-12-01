#!/usr/bin/env python3
"""Lightweight 15-minute A-share intraday anomaly scan; research only."""
from __future__ import annotations
import json, logging, re, time, socket
from pathlib import Path
from datetime import datetime
from zoneinfo import ZoneInfo
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / "data" / "intraday"
OUT = ROOT / "site" / "data" / "intraday.json"
TZ = ZoneInfo("Asia/Shanghai")
CFG = json.loads((ROOT / "config.json").read_text(encoding="utf-8"))
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")

def in_market_session(now):
    t = now.hour * 60 + now.minute
    return 9 * 60 + 30 <= t <= 11 * 60 + 30 or 13 * 60 <= t <= 15 * 60

def is_trading_day(now):
    import akshare as ak
    calendar_path=ROOT / "data" / "cache" / "trade_dates.csv"
    calendar_path.parent.mkdir(parents=True,exist_ok=True)
    if calendar_path.exists() and datetime.now().timestamp()-calendar_path.stat().st_mtime < 30*86400:
        calendar=pd.read_csv(calendar_path)
    else:
        fn=getattr(ak,"calendar_trade_date_hist_sina",None) or getattr(ak,"tool_trade_date_hist_sina",None)
        if fn is None:
            raise RuntimeError("交易日历接口不可用，停止盘中扫描以避免节假日误报")
        calendar=fn()
        calendar.to_csv(calendar_path,index=False,encoding="utf-8-sig")
    col=next((c for c in ("trade_date","日期") if c in calendar.columns),None)
    if col is None:
        raise RuntimeError("交易日历字段不匹配，停止盘中扫描")
    dates=pd.to_datetime(calendar[col],errors="coerce").dt.date
    return now.date() in set(dates.dropna())

def fetch_spot():
    socket.setdefaulttimeout(15)
    import akshare as ak
    import requests
    original_request = requests.sessions.Session.request

    def bounded_request(self, method, url, **kwargs):
        kwargs.setdefault("timeout", 15)
        return original_request(self, method, url, **kwargs)

    errors=[]
    requests.sessions.Session.request = bounded_request
    try:
        for name, fn in [
            ("Tencent", lambda: ak.stock_zh_a_spot_tx()),
            ("Eastmoney", lambda: ak.stock_zh_a_spot_em()),
            ("Sina", lambda: ak.stock_zh_a_spot_sina()),
        ]:
            try:
                raw=fn()
                if raw is None or raw.empty:
                    raise RuntimeError("empty quote snapshot")
                df=raw.copy()
                estimated=False
                if name=="Tencent" and {"code","name","zdf","hsl","ltsz"}.issubset(df.columns):
                    df["代码"]=df["code"].astype(str)
                    df["名称"]=df["name"].astype(str)
                    df["涨跌幅"]=pd.to_numeric(df["zdf"],errors="coerce")
                    df["成交额"]=pd.to_numeric(df["hsl"],errors="coerce")/100.0*pd.to_numeric(df["ltsz"],errors="coerce")*100_000_000
                    price_col=next((c for c in ("trade","price","最新价") if c in df.columns),None)
                    if price_col:
                        df["最新价"]=pd.to_numeric(df[price_col],errors="coerce")
                    estimated=True
                else:
                    if "代码" not in df.columns:
                        df=df.rename(columns={"code":"代码","name":"名称","changepercent":"涨跌幅",
                                              "amount":"成交额","trade":"最新价","symbol":"代码"})
                required={"代码","名称","涨跌幅","成交额","最新价"}
                if not required.issubset(df.columns):
                    raise RuntimeError("quote fields missing: "+",".join(df.columns[:12]))
                df["代码"]=df["代码"].astype(str).str.replace(r"^(sh|sz|bj)","",regex=True).str.zfill(6)
                for c in ("涨跌幅","成交额","最新价"):
                    df[c]=pd.to_numeric(df[c],errors="coerce")
                df.attrs["source"]=name
                df.attrs["amount_estimated"]=estimated
                logging.info("Intraday snapshot source=%s rows=%d amount_estimated=%s",name,len(df),estimated)
                return df
            except Exception as e:
                errors.append(name+": "+str(e)[:180])
                logging.warning("%s quote failed: %s",name,e)
    finally:
        requests.sessions.Session.request = original_request
    raise RuntimeError("all quote sources failed: "+" | ".join(errors))

def main():
    now=datetime.now(TZ)
    if now.weekday() >= 5 or not in_market_session(now):
        logging.info("Outside A-share trading session; no intraday scan.")
        return
    if not is_trading_day(now):
        logging.info("Exchange holiday; no intraday scan.")
        return
    CACHE.mkdir(parents=True,exist_ok=True)
    for old in CACHE.glob("*.csv"):
        if not old.name.startswith(now.strftime("%Y%m%d")+"_"):
            old.unlink()
    day=now.strftime("%Y%m%d")
    current=fetch_spot()
    source=current.attrs.get("source","未知")
    amount_estimated=bool(current.attrs.get("amount_estimated",False))
    current=current[current["代码"].str.startswith(tuple(CFG["mainboard_prefixes"]))]
    current=current[~current["名称"].astype(str).str.upper().apply(
        lambda n:any(k in n for k in CFG["exclude_name_keywords"]))]
    current=current[["代码","名称","最新价","涨跌幅","成交额"]].dropna(subset=["成交额"])
    current=current.sort_values("成交额",ascending=False)
    previous_files=sorted(CACHE.glob(day+"_*.csv"))
    previous=None
    if previous_files:
        previous=pd.read_csv(previous_files[-1],dtype={"代码":str})
        logging.info("Comparing against %s",previous_files[-1].name)
    if previous is not None and not previous.empty:
        previous["代码"]=previous["代码"].astype(str).str.zfill(6)
        merged=current.merge(previous[["代码","最新价","成交额"]],on="代码",how="left",suffixes=("","_prev"))
        merged["interval_change_pct"]=(merged["最新价"]/merged["最新价_prev"]-1)*100
        merged["amount_delta"]=merged["成交额"]-merged["成交额_prev"]
        merged["amount_delta"]=merged["amount_delta"].clip(lower=0)
    else:
        merged=current.copy()
        merged["interval_change_pct"]=None
        merged["amount_delta"]=None
    # Persist a compact snapshot for comparison with the next 15-minute run.
    stamp=now.strftime("%Y%m%d_%H%M")
    current.to_csv(CACHE/(stamp+".csv"),index=False,encoding="utf-8-sig")
    # Keep only today's snapshots; historical performance remains in the close-scan archive.
    min_amount=float(CFG["minimum_amount_yuan"])
    candidates=merged[merged["成交额"]>=min_amount].copy()
    candidates["interval_change_pct_num"]=pd.to_numeric(candidates["interval_change_pct"],errors="coerce")
    candidates["amount_delta_num"]=pd.to_numeric(candidates["amount_delta"],errors="coerce")
    candidates["signal"]="成交活跃观察"
    candidates.loc[(candidates["interval_change_pct_num"]>=0.5)&(candidates["amount_delta_num"]>=5_000_000),"signal"]="短时放量上行"
    candidates.loc[(candidates["interval_change_pct_num"]<=-0.5)&(candidates["amount_delta_num"]>=5_000_000),"signal"]="短时放量下行"
    candidates["priority"]=candidates["amount_delta_num"].fillna(0)/1_000_000 + candidates["interval_change_pct_num"].abs().fillna(0)*2
    candidates=candidates.sort_values(["priority","成交额"],ascending=False).head(80)
    def safe(v):
        if pd.isna(v): return None
        return float(v) if isinstance(v,(int,float)) else v
    rows=[]
    for _,r in candidates.iterrows():
        rows.append({"code":str(r["代码"]),"name":str(r["名称"]),
                     "price":safe(r["最新价"]),"day_change_pct":safe(r["涨跌幅"]),
                     "interval_change_pct":safe(r["interval_change_pct"]),
                     "amount":safe(r["成交额"]),"amount_delta":safe(r["amount_delta"]),
                     "signal":str(r["signal"])})
    payload={"status":"ok","updated_at":now.isoformat(timespec="seconds"),
             "source":source,"amount_estimated":amount_estimated,
             "comparison_available":previous is not None,
             "note":"盘中异动观察，不是买入信号；成交额为当日累计值，短时增量为两次快照之差。"+("成交额由换手率与流通市值估算，增量仅作近似观察。" if amount_estimated else ""),
             "count":len(rows),"candidates":rows}
    OUT.parent.mkdir(parents=True,exist_ok=True)
    OUT.write_text(json.dumps(payload,ensure_ascii=False,allow_nan=False),encoding="utf-8")
    logging.info("Published %d intraday observations",len(rows))

if __name__=="__main__":
    main()
