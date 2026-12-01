#!/usr/bin/env python3
"""Explainable main-board A-share setup scanner. Research only, not trading advice."""
from __future__ import annotations
import json, time, logging
from pathlib import Path
from datetime import datetime, timedelta
import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
CFG = json.loads((ROOT / "config.json").read_text(encoding="utf-8"))
CACHE = ROOT / "data" / "cache"
REPORTS = ROOT / "reports"
CACHE.mkdir(parents=True, exist_ok=True); REPORTS.mkdir(parents=True, exist_ok=True)
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")

def mainboard(code: str) -> bool:
    return str(code).startswith(tuple(CFG["mainboard_prefixes"]))

def cached_spot():
    import akshare as ak
    p=CACHE/"spot.csv"
    if p.exists() and datetime.now()-datetime.fromtimestamp(p.stat().st_mtime)<timedelta(hours=CFG["cache_hours"]):
        return pd.read_csv(p,dtype={"代码":str})
    df=ak.stock_zh_a_spot_em()
    df["代码"]=df["代码"].astype(str).str.zfill(6)
    df.to_csv(p,index=False,encoding="utf-8-sig")
    return df

def history(code):
    import akshare as ak
    p=CACHE/f"{code}.csv"
    if p.exists() and datetime.now()-datetime.fromtimestamp(p.stat().st_mtime)<timedelta(hours=CFG["cache_hours"]):
        return pd.read_csv(p)
    start=(datetime.now()-timedelta(days=480)).strftime("%Y%m%d")
    end=datetime.now().strftime("%Y%m%d")
    df=ak.stock_zh_a_hist_em(symbol=code,period="daily",start_date=start,end_date=end,adjust="qfq")
    if df is not None and not df.empty:
        df.to_csv(p,index=False,encoding="utf-8-sig")
    time.sleep(CFG["request_pause_seconds"])
    return df

def evaluate(df):
    if df is None or len(df)<CFG["minimum_history_days"]: return None
    df=df.copy()
    # Eastmoney daily-history column names are standardized by AKShare.
    colmap={"收盘":"close","成交量":"volume","成交额":"amount","日期":"date","最高":"high","最低":"low"}
    df=df.rename(columns=colmap)
    required={"close","volume"}
    if not required.issubset(df.columns): return None
    close=pd.to_numeric(df["close"],errors="coerce").dropna()
    volume=pd.to_numeric(df["volume"],errors="coerce")
    if len(close)<100:return None
    c=close.iloc[-1]; ma20=close.rolling(20).mean().iloc[-1]; ma60=close.rolling(60).mean().iloc[-1]
    r5=c/close.iloc[-6]-1 if len(close)>=6 else np.nan
    r20=c/close.iloc[-21]-1 if len(close)>=21 else np.nan
    r60=c/close.iloc[-61]-1 if len(close)>=61 else np.nan
    v5=volume.tail(5).mean(); v20=volume.tail(20).mean()
    volume_ratio=v5/v20 if v20 and not np.isnan(v20) else np.nan
    daily=close.pct_change()
    vol10=daily.tail(10).std(); vol60=daily.tail(60).std()
    contraction=vol10/vol60 if vol60 and not np.isnan(vol60) else np.nan
    high=pd.to_numeric(df.get("high",df["close"]),errors="coerce")
    recent_high=high.tail(20).max()
    distance_high=c/recent_high-1
    score=0; reasons=[]; risks=[]
    if c>ma20:score+=10; reasons.append("收盘价站上20日均线")
    if ma20>ma60:score+=12; reasons.append("20日均线高于60日均线")
    if r20>0:score+=8; reasons.append("近20日涨幅为正")
    if r60>0:score+=8; reasons.append("近60日趋势向上")
    if volume_ratio>=1.15:score+=8; reasons.append("近5日均量较20日改善")
    if 0<contraction<0.85:score+=12; reasons.append("短周期波动收缩")
    if -0.08<=distance_high<=-0.015:score+=10; reasons.append("接近近期高点但尚未明显突破")
    if r5>0.08:score-=12; risks.append("近5日涨幅偏大，防止追高")
    if c<ma60:score-=10; risks.append("价格低于60日均线")
    if volume_ratio>3:risks.append("成交量异常放大，需核查事件")
    score=max(0,min(100,score))
    if c>recent_high*0.995 and volume_ratio>1.2: state="初始启动观察"
    elif contraction<0.85 and c>ma20 and c>ma60: state="蓄势观察"
    elif r5>0.08: state="过热风险"
    else: state="普通观察"
    return {"score":score,"state":state,"r5":r5,"r20":r20,"r60":r60,"volume_ratio":volume_ratio,"volatility_ratio":contraction,"distance_20d_high":distance_high,"reasons":"；".join(reasons),"risks":"；".join(risks)}

def run():
    logging.info("Fetching A-share snapshot...")
    spot=cached_spot()
    spot["代码"]=spot["代码"].astype(str).str.zfill(6)
    spot=spot[spot["代码"].map(mainboard)]
    spot=spot[~spot["名称"].astype(str).apply(lambda n:any(k in n.upper() for k in CFG["exclude_name_keywords"]))]
    amount=pd.to_numeric(spot.get("成交额",0),errors="coerce").fillna(0)
    spot=spot[amount>=CFG["minimum_amount_yuan"]].copy()
    spot=spot.sort_values("成交额",ascending=False).head(CFG["max_stocks_to_analyze"])
    rows=[]
    for _,s in spot.iterrows():
        code=s["代码"]; name=s.get("名称","")
        try:
            h=history(code); result=evaluate(h)
            if result: rows.append({"code":code,"name":name,**result})
        except Exception as e:
            logging.warning("Skip %s: %s",code,e)
    if not rows:
        logging.error("No candidates scored; check connectivity/data-source changes.")
        return
    out=pd.DataFrame(rows).sort_values(["score","r20"],ascending=False)
    out["as_of"]=datetime.now().strftime("%Y-%m-%d %H:%M")
    path=REPORTS/f"candidates_{datetime.now().strftime('%Y%m%d')}.csv"
    out.to_csv(path,index=False,encoding="utf-8-sig")
    print(out.head(40).to_string(index=False))
    logging.info("Saved %s",path)

if __name__=="__main__": run()
