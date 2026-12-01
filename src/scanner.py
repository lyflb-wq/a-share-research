#!/usr/bin/env python3
"""Explainable main-board A-share scanner. Research only; no trading."""
from __future__ import annotations
import json, time, logging
from pathlib import Path
from datetime import datetime, timedelta
import numpy as np
import pandas as pd
from market import summarize_market, industry_snapshot
from tracking import append_recommendations, update_outcomes

ROOT = Path(__file__).resolve().parents[1]
CFG = json.loads((ROOT / "config.json").read_text(encoding="utf-8"))
CACHE = ROOT / "data" / "cache"
REPORTS = ROOT / "reports"
CACHE.mkdir(parents=True, exist_ok=True)
REPORTS.mkdir(parents=True, exist_ok=True)
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")

def mainboard(code: str) -> bool:
    return str(code).zfill(6).startswith(tuple(CFG["mainboard_prefixes"]))

def is_trading_day():
    import akshare as ak
    path = CACHE / "trade_dates.csv"
    if path.exists() and datetime.now() - datetime.fromtimestamp(path.stat().st_mtime) < timedelta(days=30):
        calendar = pd.read_csv(path)
    else:
        calendar_fn = getattr(ak, "calendar_trade_date_hist_sina", None) or getattr(ak, "tool_trade_date_hist_sina", None)
        if calendar_fn is None:
            raise RuntimeError("AKShare交易日历接口不可用")
        calendar = calendar_fn()
        calendar.to_csv(path, index=False, encoding="utf-8-sig")
    date_col = next((c for c in ("trade_date", "日期") if c in calendar.columns), None)
    if date_col is None:
        raise RuntimeError("Trading calendar API returned an unknown schema; refusing to create a false trading-day snapshot.")
    dates = pd.to_datetime(calendar[date_col], errors="coerce").dt.date
    return datetime.now().date() in set(dates.dropna())

def normalize_spot(df, provider):
    """Normalize provider snapshots; Tencent traded value is estimated from turnover rate and float cap."""
    if df is None or df.empty:
        raise RuntimeError(f"{provider}行情快照为空")
    if provider == "Tencent" and {"code","name","zdf","hsl","ltsz"}.issubset(df.columns):
        out=df.copy()
        out["代码"]=out["code"].astype(str)
        out["名称"]=out["name"].astype(str)
        out["涨跌幅"]=pd.to_numeric(out["zdf"],errors="coerce")
        # Tencent reports turnover rate (%) and float market value (100m CNY).
        # Their product gives an estimated traded amount in CNY.
        turnover=pd.to_numeric(out["hsl"],errors="coerce")
        float_cap=pd.to_numeric(out["ltsz"],errors="coerce")
        out["成交额"]=turnover / 100.0 * float_cap * 100_000_000
        out["成交额估算"]=True
    elif "代码" in df.columns:
        out=df.copy()
    else:
        mapping={"code":"代码","name":"名称","changepercent":"涨跌幅","amount":"成交额",
                 "trade":"最新价","volume":"成交量","symbol":"代码"}
        out=df.rename(columns=mapping).copy()
    required={"代码","名称","涨跌幅","成交额"}
    if not required.issubset(out.columns):
        raise RuntimeError(f"{provider}行情字段不完整: {list(out.columns)[:12]}")
    out["代码"]=out["代码"].astype(str).str.replace(r"^(sh|sz|bj)","",regex=True).str.zfill(6)
    out["成交额"]=pd.to_numeric(out["成交额"],errors="coerce")
    out["涨跌幅"]=pd.to_numeric(out["涨跌幅"],errors="coerce")
    return out

def cached_spot():
    import akshare as ak
    path = CACHE / "spot.csv"
    if path.exists() and datetime.now() - datetime.fromtimestamp(path.stat().st_mtime) < timedelta(hours=CFG["cache_hours"]):
        return pd.read_csv(path, dtype={"代码": str})
    errors=[]
    providers=[
        ("Eastmoney", lambda: ak.stock_zh_a_spot_em()),
        ("Tencent", lambda: ak.stock_zh_a_spot_tx()),
        ("Sina", lambda: ak.stock_zh_a_spot_sina()),
    ]
    for name, fetch in providers:
        try:
            df=normalize_spot(fetch(),name)
            df.to_csv(path,index=False,encoding="utf-8-sig")
            logging.info("Market snapshot source: %s (%d rows)",name,len(df))
            return df
        except Exception as exc:
            errors.append(f"{name}: {str(exc)[:180]}")
            logging.warning("%s snapshot failed: %s",name,exc)
    raise RuntimeError("所有全市场行情源均失败；"+" | ".join(errors))

def history(code: str):
    import akshare as ak
    path = CACHE / f"{code}.csv"
    if path.exists() and datetime.now() - datetime.fromtimestamp(path.stat().st_mtime) < timedelta(hours=CFG["cache_hours"]):
        return pd.read_csv(path)
    start = (datetime.now() - timedelta(days=500)).strftime("%Y%m%d")
    end = datetime.now().strftime("%Y%m%d")
    errors=[]
    providers=[
        ("Eastmoney", lambda: ak.stock_zh_a_hist_em(symbol=code, period="daily", start_date=start, end_date=end, adjust="qfq")),
        ("Tencent", lambda: ak.stock_zh_a_hist_tx(symbol=("sh" if code.startswith(("6","9")) else "sz")+code, start_date=start, end_date=end, adjust="qfq")),
    ]
    for name, fetch in providers:
        try:
            df=fetch()
            if df is None or df.empty:
                errors.append(f"{name}: empty response")
                continue
            # Tencent's history endpoint returns English field names
            # (date/open/close/high/low/volume/amount); normalize both
            # providers to the Chinese schema consumed by evaluate().
            aliases={
                "date":"日期", "open":"开盘", "close":"收盘",
                "high":"最高", "low":"最低", "volume":"成交量",
                "amount":"成交额", "turnover":"换手率",
                "change":"涨跌额", "change_pct":"涨跌幅",
            }
            rename={k:v for k,v in aliases.items() if k in df.columns and v not in df.columns}
            if rename:
                df=df.rename(columns=rename)
            required={"收盘","成交量","最高"}
            if not required.issubset(df.columns):
                errors.append(f"{name}: unexpected schema {list(df.columns)[:12]}")
                continue
            df=df.copy()
            for col in required:
                df[col]=pd.to_numeric(df[col],errors="coerce")
            df=df.dropna(subset=["收盘","成交量","最高"])
            if df.empty:
                errors.append(f"{name}: no valid numeric bars")
                continue
            df.to_csv(path,index=False,encoding="utf-8-sig")
            logging.info("%s history source for %s (%d bars)",name,code,len(df))
            time.sleep(float(CFG["request_pause_seconds"]))
            return df
        except Exception as exc:
            errors.append(f"{name}: {str(exc)[:140]}")
            logging.warning("%s history failed for %s: %s",name,code,exc)
    time.sleep(float(CFG["request_pause_seconds"]))
    raise RuntimeError("历史行情源均失败；"+" | ".join(errors))

def evaluate(raw):
    if raw is None or len(raw) < int(CFG["minimum_history_days"]):
        return None
    df = raw.rename(columns={"收盘":"close", "成交量":"volume", "成交额":"amount", "日期":"date", "最高":"high", "最低":"low"}).copy()
    if not {"close", "volume", "high"}.issubset(df.columns):
        return None
    for col in ("close", "volume", "high"):
        df[col] = pd.to_numeric(df[col], errors="coerce")
    df = df.dropna(subset=["close", "volume", "high"]).reset_index(drop=True)
    if len(df) < 100:
        return None
    close, volume = df["close"], df["volume"]
    c = float(close.iloc[-1])
    ma20, ma60 = float(close.rolling(20).mean().iloc[-1]), float(close.rolling(60).mean().iloc[-1])
    r5, r20, r60 = float(c/close.iloc[-6]-1), float(c/close.iloc[-21]-1), float(c/close.iloc[-61]-1)
    v5, v20 = float(volume.tail(5).mean()), float(volume.tail(20).mean())
    vr = v5/v20 if v20 > 0 else np.nan
    daily = close.pct_change()
    vol10, vol60 = float(daily.tail(10).std()), float(daily.tail(60).std())
    contraction = vol10/vol60 if vol60 > 0 else np.nan
    recent_high = float(df["high"].tail(20).max())
    dist = c/recent_high-1 if recent_high > 0 else np.nan
    score, reasons, risks = 0, [], []
    if c > ma20: score += 10; reasons.append("收盘价高于20日均线")
    if ma20 > ma60: score += 12; reasons.append("20日均线高于60日均线")
    if r20 > 0: score += 8; reasons.append("近20日收益为正")
    if r60 > 0: score += 8; reasons.append("近60日收益为正")
    if vr >= 1.15: score += 8; reasons.append("短期成交量改善")
    if 0 < contraction < 0.85: score += 12; reasons.append("波动率收缩")
    if -0.08 <= dist <= -0.015: score += 10; reasons.append("接近20日高点")
    if r5 > 0.08: score -= 12; risks.append("短期涨幅较大，存在追高风险")
    if c < ma60: score -= 10; risks.append("价格低于60日均线")
    if vr > 3: risks.append("异常放量，需核查事件")
    if contraction >= 1.5: risks.append("近期波动放大")
    score = max(0, min(100, score))
    if r5 > 0.08: state = "过热风险"
    elif c >= recent_high*0.995 and vr > 1.2: state = "初始启动观察"
    elif contraction < 0.85 and c > ma20 and c > ma60: state = "蓄势观察"
    else: state = "普通观察"
    return {"score":score, "state":state, "r5":r5, "r20":r20, "r60":r60,
            "volume_ratio":vr, "volatility_ratio":contraction, "distance_20d_high":dist,
            "reasons":"；".join(reasons), "risks":"；".join(risks)}

def json_safe(value):
    if pd.isna(value):
        return None
    if isinstance(value, (np.integer,)): return int(value)
    if isinstance(value, (np.floating,)): return float(value)
    return value

def run():
    if not is_trading_day():
        logging.info("Today is not an exchange trading day; no snapshot or forward-label observation will be created.")
        return
    logging.info("Fetching market snapshot")
    spot = cached_spot()
    snapshot_dir = ROOT / "data" / "snapshots"
    snapshot_dir.mkdir(parents=True, exist_ok=True)
    snapshot_date = datetime.now().strftime("%Y%m%d")
    spot.to_csv(snapshot_dir / f"{snapshot_date}.csv", index=False, encoding="utf-8-sig")
    spot["代码"] = spot["代码"].astype(str).str.zfill(6)
    market = summarize_market(spot)
    industries = industry_snapshot()
    eligible = spot[spot["代码"].map(mainboard)].copy()
    eligible = eligible[~eligible["名称"].astype(str).apply(lambda n: any(k in n.upper() for k in CFG["exclude_name_keywords"]))]
    amount = pd.to_numeric(eligible["成交额"], errors="coerce").fillna(0)
    eligible = eligible.loc[amount >= CFG["minimum_amount_yuan"]].copy()
    eligible["成交额_num"] = pd.to_numeric(eligible["成交额"], errors="coerce")
    eligible = eligible.sort_values("成交额_num", ascending=False).head(int(CFG["max_stocks_to_analyze"]))
    rows = []
    scan_started = time.monotonic()
    scan_limit = float(CFG.get("max_scan_minutes", 20)) * 60
    eligible_count = len(eligible)
    for index, (_, stock) in enumerate(eligible.iterrows(), start=1):
        if time.monotonic() - scan_started >= scan_limit:
            logging.warning("Scan time budget reached after %d/%d stocks; publishing only if coverage is adequate.", index - 1, eligible_count)
            break
        code = str(stock["代码"]).zfill(6)
        try:
            result = evaluate(history(code))
            if result:
                rows.append({"code":code, "name":str(stock["名称"]), "pct_change":json_safe(pd.to_numeric(stock.get("涨跌幅"), errors="coerce")), **result})
        except Exception as exc:
            logging.warning("Skip %s: %s", code, exc)
        if index % 10 == 0:
            logging.info("Scan progress: %d/%d stocks; valid histories: %d", index, eligible_count, len(rows))
    minimum_success = int(CFG.get("minimum_successful_histories", 8))
    required_success = min(minimum_success, eligible_count)
    if len(rows) < required_success:
        raise RuntimeError(f"行情历史有效覆盖不足：成功分析 {len(rows)} 只，至少需要 {required_success} 只；保留上次网页数据，不发布空结果。")
    columns = ["code","name","pct_change","score","state","r5","r20","r60","volume_ratio","volatility_ratio","distance_20d_high","reasons","risks"]
    out = pd.DataFrame(rows)
    out["market_regime"], out["market_score"] = market["regime"], market["market_score"]
    out = out.sort_values(["score", "r20"], ascending=False) if len(out) else out
    updated = datetime.now().astimezone().isoformat(timespec="seconds")
    out["as_of"] = updated
    stamp = datetime.now().strftime("%Y%m%d")
    report_path = REPORTS / f"candidates_{stamp}.csv"
    out.to_csv(report_path, index=False, encoding="utf-8-sig")
    archive_path = REPORTS / "recommendations_archive.csv"
    append_recommendations(report_path, archive_path)
    outcomes = update_outcomes(archive_path, snapshot_dir)
    performance = {}
    for horizon in ("3w", "6w", "12w"):
        returns = pd.to_numeric(outcomes.get(f"{horizon}_return"), errors="coerce").dropna() if outcomes is not None and f"{horizon}_return" in outcomes else pd.Series(dtype="float64")
        drawdowns = pd.to_numeric(outcomes.get(f"{horizon}_max_drawdown"), errors="coerce").dropna() if outcomes is not None and f"{horizon}_max_drawdown" in outcomes else pd.Series(dtype="float64")
        performance[horizon] = {"samples":int(len(returns)),"win_rate":float((returns > 0).mean()) if len(returns) else None,"mean_return":float(returns.mean()) if len(returns) else None,"median_max_drawdown":float(drawdowns.median()) if len(drawdowns) else None}
    pd.DataFrame([market]).to_csv(REPORTS / f"market_{stamp}.csv", index=False, encoding="utf-8-sig")
    payload = {"status":"ok", "updated_at":updated, "market":market,
               "coverage":{"eligible_after_filters":int(len(eligible)),"analyzed":int(len(rows)),"selection":"按当日成交额排序，最多扫描配置数量；非全主板覆盖", "amount_estimated":bool("成交额估算" in spot.columns and spot["成交额估算"].fillna(False).any()), "time_budget_minutes":float(CFG.get("max_scan_minutes",20)), "partial":len(rows) < eligible_count},
               "industries":industries,
               "performance":performance,
               "candidates":[{k:json_safe(v) for k,v in row.items()} for row in out.to_dict(orient="records")]}
    public_data = ROOT / "site" / "data"
    public_data.mkdir(parents=True, exist_ok=True)
    (public_data / "latest.json").write_text(json.dumps(payload, ensure_ascii=False, allow_nan=False), encoding="utf-8")
    logging.info("Published %d candidates to site/data/latest.json", len(out))
    print(out.head(40).to_string(index=False))

if __name__ == "__main__":
    run()
