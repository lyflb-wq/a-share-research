#!/usr/bin/env python3
"""Explainable main-board A-share scanner. Candidate research only; no trading."""
from __future__ import annotations
import json, time, logging
from pathlib import Path
from datetime import datetime, timedelta
import numpy as np
import pandas as pd
from market import summarize_market\nfrom tracking import append_recommendations

ROOT=Path(__file__).resolve().parents[1]
CFG=json.loads((ROOT/"config.json").read_text(encoding="utf-8"))
CACHE=ROOT/"data"/"cache"; REPORTS=ROOT/"reports"
CACHE.mkdir(parents=True,exist_ok=True); REPORTS.mkdir(parents=True,exist_ok=True)
logging.basicConfig(level=logging.INFO,format="%(asctime)s %(levelname)s %(message)s")

def mainboard(code:str)->bool:
    return str(code).zfill(6).startswith(tuple(CFG["mainboard_prefixes"]))

def cached_spot():
    import akshare as ak
    p=CACHE/"spot.csv"
    if p.exists() and datetime.now()-datetime.fromtimestamp(p.stat().st_mtime)<timedelta(hours=CFG["cache_hours"]):
        df=pd.read_csv(p,dtype={"代码":str})
    else:
        df=ak.stock_zh_a_spot_em()
        df["代码"]=df["代码"].astype(str).str.zfill(6)
        df.to_csv(p,index=False,encoding="utf-8-sig")
    return df

def history(code:str):
    import akshare as ak
    p=CACHE/f"{code}.csv"
    if p.exists() and datetime.now()-datetime.fromtimestamp(p.stat().st_mtime)<timedelta(hours=CFG["cache_hours"]):
        return pd.read_csv(p)
    start=(datetime.now()-timedelta(days=500)).strftime("%Y%m%d")
    end=datetime.now().strftime("%Y%m%d")
    df=ak.stock_zh_a_hist_em(symbol=code,period="daily",start_date=start,end_date=end,adjust="qfq")
    if df is not None and not df.empty: df.to_csv(p,index=False,encoding="utf-8-sig")
    time.sleep(CFG["request_pause_seconds"])
    return df

def evaluate(raw):
    if raw is None or len(raw)<CFG["minimum_history_days"]: return None
    df=raw.rename(columns={"收盘":"close","成交量":"volume","成交额":"amount","日期":"date","最高":"high","最低":"low"}).copy()
    if not {"close","volume","high"}.issubset(df.columns): return None
    # Keep price and volume aligned when missing values occur.
    df["close"]=pd.to_numeric(df["close"],errors="coerce")
    df["volume"]=pd.to_numeric(df["volume"],errors="coerce")
    df["high"]=pd.to_numeric(df["high"],errors="coerce")
    df=df.dropna(subset=["close","volume","high"]).reset_index(drop=True)
    close=df["close"]; volume=df["volume"]
    if len(close)<100:return None
    c=float(close.iloc[-1]); ma20=float(close.rolling(20).mean().iloc[-1]); ma60=float(close.rolling(60).mean().iloc[-1])
    r5=float(c/close.iloc[-6]-1); r20=float(c/close.iloc[-21]-1); r60=float(c/close.iloc[-61]-1)
    v5=float(volume.tail(5).mean()); v20=float(volume.tail(20).mean())
    vr=v5/v20 if v20>0 else np.nan
    daily=close.pct_change(); vol10=float(daily.tail(10).std()); vol60=float(daily.tail(60).std())
    contraction=vol10/vol60 if vol60>0 else np.nan
    recent_high=float(df["high"].tail(20).max()); dist=c/recent_high-1
    score=0; reasons=[]; risks=[]
    if c>ma20:score+=10; reasons.append("收盘价高于20日均线")
    if ma20>ma60:score+=12; reasons.append("20日均线高于60日均线")
    if r20>0:score+=8; reasons.append("近20日收益为正")
    if r60>0:score+=8; reasons.append("近60日收益为正")
    if vr>=1.15:score+=8; reasons.append("短期成交量改善")
    if 0<contraction<0.85:score+=12; reasons.append("波动率收缩")
    if -0.08<=dist<=-0.015:score+=10; reasons.append("接近20日高点")
    if r5>0.08:score-=12; risks.append("短期涨幅较大，存在追高风险")
    if c<ma60:score-=10; risks.append("价格低于60日均线")
    if vr>3: risks.append("异常放量，需核查事件")
    if contraction>=1.5: risks.append("近期波动放大")
    score=max(0,min(100,score))
    if c>=recent_high*0.995 and vr>1.2:state="初始启动观察"
    elif contraction<0.85 and c>ma20 and c>ma60:state="蓄势观察"
    elif r5>0.08:state="过热风险"
    else:state="普通观察"
    return {"score":score,"state":state,"r5":r5,"r20":r20,"r60":r60,"volume_ratio":vr,"volatility_ratio":contraction,"distance_20d_high":dist,"reasons":"；".join(reasons),"risks":"；".join(risks)}

def run():
    logging.info("Fetching market snapshot")
    spot=cached_spot(); spot["代码"]=spot["代码"].astype(str).str.zfill(6)
    market=summarize_market(spot)
    logging.info("Market state: %s",market)
    eligible=spot[spot["代码"].map(mainboard)].copy()
    eligible=eligible[~eligible["名称"].astype(str).apply(lambda n:any(k in n.upper() for k in CFG["exclude_name_keywords"]))]
    amount=pd.to_numeric(eligible["成交额"],errors="coerce").fillna(0)
    eligible=eligible.loc[amount>=CFG["minimum_amount_yuan"]].sort_values("成交额",ascending=False).head(CFG["max_stocks_to_analyze"])
    rows=[]
    for _,s in eligible.iterrows():
        try:
            result=evaluate(history(s["代码"]))
            if result: rows.append({"code":s["代码"],"name":s["名称"],"pct_change":s.get("涨跌幅"),**result})
        except Exception as e: logging.warning("Skip %s: %s",s["代码"],e)
    if not rows:
        logging.error("No candidates. Check API availability and data columns.");return
    out=pd.DataFrame(rows)
    # Market regime acts as a context label rather than falsely modifying individual scores.
    out["market_regime"]=market["regime"]; out["market_score"]=market["market_score"]
    out=out.sort_values(["score","r20"],ascending=False)
    out["as_of"]=datetime.now().strftime("%Y-%m-%d %H:%M")
    report_path=REPORTS/f"candidates_{datetime.now():%Y%m%d}.csv"\n    out.to_csv(report_path,index=False,encoding="utf-8-sig")\n    append_recommendations(report_path, REPORTS/"recommendations_archive.csv")
    pd.DataFrame([market]).to_csv(REPORTS/f"market_{datetime.now():%Y%m%d}.csv",index=False,encoding="utf-8-sig")
    print(out.head(40).to_string(index=False))
if __name__=="__main__":run()
