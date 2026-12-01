#!/usr/bin/env python3
"""Explainable main-board A-share scanner. Research only; no trading."""
from __future__ import annotations
import json, time, logging, socket
from pathlib import Path
from datetime import datetime, timedelta
import numpy as np
import pandas as pd
from market import summarize_market, industry_snapshot, index_snapshot
from tracking import append_recommendations, update_outcomes
from evidence import build_evidence_scorecard

ROOT = Path(__file__).resolve().parents[1]
CFG = json.loads((ROOT / "config.json").read_text(encoding="utf-8"))
CACHE = ROOT / "data" / "cache"
REPORTS = ROOT / "reports"
CACHE.mkdir(parents=True, exist_ok=True)
REPORTS.mkdir(parents=True, exist_ok=True)
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
_BAOSTOCK_SESSION_READY = False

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
    # Preserve current price/volume fields for merging with the daily-bar warehouse.
    if "trade" in out.columns and "最新价" not in out.columns:
        out["最新价"] = pd.to_numeric(out["trade"], errors="coerce")
    if "volume" in out.columns and "成交量" not in out.columns:
        out["成交量"] = pd.to_numeric(out["volume"], errors="coerce")
    required={"代码","名称","涨跌幅","成交额"}
    if not required.issubset(out.columns):
        raise RuntimeError(f"{provider}行情字段不完整: {list(out.columns)[:12]}")
    out["代码"]=out["代码"].astype(str).str.replace(r"^(sh|sz|bj)","",regex=True).str.zfill(6)
    out["成交额"]=pd.to_numeric(out["成交额"],errors="coerce")
    out["涨跌幅"]=pd.to_numeric(out["涨跌幅"],errors="coerce")
    out["数据源"]=provider
    return out

def cached_spot():
    import akshare as ak
    path = CACHE / "spot.csv"
    spot_cache_minutes = max(1, int(CFG.get("spot_cache_minutes", 10)))
    if path.exists() and datetime.now() - datetime.fromtimestamp(path.stat().st_mtime) < timedelta(minutes=spot_cache_minutes):
        cached = pd.read_csv(path, dtype={"代码": str})
        if "数据源" not in cached.columns:
            cached["数据源"] = "历史缓存来源未知"
        return cached
    errors=[]
    providers=[
        # Tencent is tried first because the previous Eastmoney source was rate-limiting.
        ("Tencent", lambda: ak.stock_zh_a_spot_tx()),
        ("Sina", lambda: ak.stock_zh_a_spot_sina()),
        ("Eastmoney", lambda: ak.stock_zh_a_spot_em()),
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

def normalize_history(df, provider):
    """Normalize daily-bar schemas from Eastmoney and Tencent."""
    if df is None or df.empty:
        raise RuntimeError(f"{provider}: empty response")
    aliases={
        "date":"日期", "open":"开盘", "close":"收盘",
        "high":"最高", "low":"最低", "volume":"成交量",
        "amount":"成交额", "turnover":"换手率", "turn":"换手率",
        "change":"涨跌额", "change_pct":"涨跌幅", "pctChg":"涨跌幅",
    }
    rename={k:v for k,v in aliases.items() if k in df.columns and v not in df.columns}
    out=df.rename(columns=rename).copy()
    required={"收盘","成交量","最高"}
    if not required.issubset(out.columns):
        raise RuntimeError(f"{provider}: unexpected schema {list(out.columns)[:12]}")
    numeric_columns = ("开盘", "收盘", "最高", "最低", "成交量", "成交额", "换手率", "涨跌幅")
    for col in numeric_columns:
        if col in out.columns:
            out[col] = pd.to_numeric(out[col], errors="coerce")
    out=out.dropna(subset=["收盘","成交量","最高"])
    if out.empty:
        raise RuntimeError(f"{provider}: no valid numeric bars")
    return out

def history(code: str):
    """Fetch adjusted daily bars from BaoStock and incrementally update local history."""
    path = CACHE / f"{code}.csv"
    now = datetime.now()
    cached = None
    start_date = (now - timedelta(days=500)).strftime("%Y-%m-%d")
    if path.exists():
        try:
            cached = normalize_history(pd.read_csv(path), "cache")
            if "日期" in cached.columns:
                dates = pd.to_datetime(cached["日期"], errors="coerce").dropna()
                if not dates.empty:
                    start_date = max(dates.max().date() - timedelta(days=7), (now - timedelta(days=500)).date()).strftime("%Y-%m-%d")
            # Legacy cache files predate provider attribution; refresh them once through the new pipeline.
            latest_source = str(cached.iloc[-1].get("数据源", "")) if len(cached) else ""
            if latest_source in ("BaoStock", "Efinance", "Eastmoney", "Tencent") and now - datetime.fromtimestamp(path.stat().st_mtime) < timedelta(hours=CFG["cache_hours"]):
                return cached
            if latest_source not in ("BaoStock", "Efinance", "Eastmoney", "Tencent"):
                # Rebuild the full lookback once so adjusted prices never mix providers.
                start_date = (now - timedelta(days=500)).strftime("%Y-%m-%d")
            if "数据源" not in cached.columns:
                cached["数据源"] = "legacy-cache"
        except Exception as exc:
            logging.warning("Cached history invalid for %s: %s", code, exc)
            cached = None

    end_date = now.strftime("%Y-%m-%d")
    errors = []

    # Primary: BaoStock independent data service; only request the recent window.
    try:
        import baostock as bs
        socket.setdefaulttimeout(15)
        global _BAOSTOCK_SESSION_READY
        if not _BAOSTOCK_SESSION_READY:
            login = bs.login()
            if getattr(login, "error_code", "1") != "0":
                raise RuntimeError(f"BaoStock login failed: {getattr(login, 'error_msg', '')}")
            _BAOSTOCK_SESSION_READY = True
        bs_code = ("sh." if code.startswith(("6", "9")) else "sz.") + code
        fields = "date,open,high,low,close,volume,amount,turn,pctChg"
        rs = bs.query_history_k_data_plus(bs_code, fields, start_date=start_date, end_date=end_date, frequency="d", adjustflag="2")
        if getattr(rs, "error_code", "1") != "0":
            raise RuntimeError(f"BaoStock query failed: {getattr(rs, 'error_msg', '')}")
        records = []
        while rs.next():
            records.append(rs.get_row_data())
        fresh = normalize_history(pd.DataFrame(records, columns=rs.fields), "BaoStock")
        fresh["数据源"] = "BaoStock"
        merged = pd.concat([cached, fresh], ignore_index=True) if cached is not None else fresh
        if "日期" in merged.columns:
            merged = merged.drop_duplicates(subset=["日期"], keep="last").sort_values("日期")
        merged.to_csv(path, index=False, encoding="utf-8-sig")
        logging.info("History source for %s: BaoStock (+%d bars; total %d)", code, len(fresh), len(merged))
        return merged.reset_index(drop=True)
    except Exception as exc:
        errors.append(f"BaoStock: {str(exc)[:180]}")
        logging.warning("BaoStock history failed for %s: %s", code, exc)

    # Fallback 1: Efinance.
    try:
        import efinance as ef
        beg, end = start_date.replace("-", ""), end_date.replace("-", "")
        fresh = ef.stock.get_quote_history(code, beg=beg, end=end, klt=101, fqt=1, suppress_error=True)
        fresh = normalize_history(fresh, "Efinance")
        fresh["数据源"] = "Efinance"
        merged = pd.concat([cached, fresh], ignore_index=True) if cached is not None else fresh
        if "日期" in merged.columns:
            merged = merged.drop_duplicates(subset=["日期"], keep="last").sort_values("日期")
        merged.to_csv(path, index=False, encoding="utf-8-sig")
        logging.info("History source for %s: Efinance (+%d bars; total %d)", code, len(fresh), len(merged))
        return merged.reset_index(drop=True)
    except Exception as exc:
        errors.append(f"Efinance: {str(exc)[:180]}")
        logging.warning("Efinance history failed for %s: %s", code, exc)

    # Fallback 2: existing AKShare Eastmoney/Tencent adapters.
    try:
        import akshare as ak
        beg, end = start_date.replace("-", ""), end_date.replace("-", "")
        providers = [
            ("Eastmoney", lambda: ak.stock_zh_a_hist_em(symbol=code, period="daily", start_date=beg, end_date=end, adjust="qfq")),
            ("Tencent", lambda: ak.stock_zh_a_hist_tx(symbol=("sh" if code.startswith(("6","9")) else "sz")+code, start_date=beg, end_date=end, adjust="qfq")),
        ]
        for name, fetch in providers:
            try:
                fresh = normalize_history(fetch(), name)
                fresh["数据源"] = name
                merged = pd.concat([cached, fresh], ignore_index=True) if cached is not None else fresh
                if "日期" in merged.columns:
                    merged = merged.drop_duplicates(subset=["日期"], keep="last").sort_values("日期")
                merged.to_csv(path, index=False, encoding="utf-8-sig")
                logging.info("History source for %s: %s (+%d bars; total %d)", code, name, len(fresh), len(merged))
                return merged.reset_index(drop=True)
            except Exception as exc:
                errors.append(f"{name}: {str(exc)[:160]}")
    except Exception as exc:
        errors.append(f"AKShare import: {str(exc)[:160]}")

    if cached is not None and len(cached) >= int(CFG["minimum_history_days"]):
        logging.warning("All refresh providers failed for %s; using cached bars (%d rows)", code, len(cached))
        return cached
    raise RuntimeError("历史行情源均失败；" + " | ".join(errors))




def close_history_sessions():
    """Release long-lived market-data sessions after the scan."""
    global _BAOSTOCK_SESSION_READY
    if _BAOSTOCK_SESSION_READY:
        try:
            import baostock as bs
            bs.logout()
        except Exception as exc:
            logging.warning("BaoStock logout warning: %s", exc)
        _BAOSTOCK_SESSION_READY = False

def evaluate(raw):
    """Explainable, evidence-bounded technical research; score is not a probability."""
    if raw is None or len(raw) < int(CFG["minimum_history_days"]): return None
    df=raw.rename(columns={"收盘":"close","成交量":"volume","成交额":"amount","日期":"date","最高":"high","最低":"low"}).copy()
    if not {"close","volume","high","low"}.issubset(df.columns): return None
    for col in ("close","volume","high","low","amount"):
        if col in df.columns: df[col]=pd.to_numeric(df[col],errors="coerce")
    df=df.dropna(subset=["close","volume","high","low"]).reset_index(drop=True)
    if len(df)<100 or (df["close"]<=0).any(): return None
    close,volume=df["close"],df["volume"]; c=float(close.iloc[-1])
    ma20=float(close.rolling(20).mean().iloc[-1]); ma60=float(close.rolling(60).mean().iloc[-1])
    ma120=float(close.rolling(120).mean().iloc[-1]) if len(close)>=120 else np.nan
    r5=float(c/close.iloc[-6]-1); r20=float(c/close.iloc[-21]-1); r60=float(c/close.iloc[-61]-1)
    r120=float(c/close.iloc[-121]-1) if len(close)>=121 else np.nan
    v5,v20=float(volume.tail(5).mean()),float(volume.tail(20).mean()); vr=v5/v20 if v20>0 else np.nan
    daily=close.pct_change().replace([np.inf,-np.inf],np.nan)
    vol10,vol60=float(daily.tail(10).std()),float(daily.tail(60).std())
    volatility_ratio=vol10/vol60 if vol60>0 else np.nan
    recent_high=float(df["high"].tail(20).max()); low10=float(df["low"].tail(10).min())
    low20=float(df["low"].tail(20).min()); high60=float(df["high"].tail(60).max())
    dist20=c/recent_high-1 if recent_high>0 else np.nan; dist60=c/high60-1 if high60>0 else np.nan
    prev=close.shift(1)
    tr=pd.concat([df["high"]-df["low"],(df["high"]-prev).abs(),(df["low"]-prev).abs()],axis=1).max(axis=1)
    atr14=float(tr.tail(14).mean()); atr_pct=atr14/c if c>0 else np.nan
    trend_score=(10 if c>ma20 else 0)+(10 if ma20>ma60 else 0)+(10 if np.isfinite(ma120) and ma60>ma120 else 0)
    momentum_score=(10 if r20>0 else 0)+(10 if r60>0 else 0)+(5 if r20>r60*0.35 else 0)
    volume_score=10 if 1.05<=vr<=2.5 and r5>0 else (5 if 0.75<=vr<1.05 and r5>=0 else 0)
    if c>ma20 and dist20>=-0.06 and vr>=1.0: volume_score+=10
    risk_score,risk_notes=15,[]
    if r5>0.12: risk_score-=8; risk_notes.append("近5日涨幅超过12%，短线拥挤风险较高")
    elif r5>0.08: risk_score-=5; risk_notes.append("近5日涨幅偏大，追高赔率下降")
    if np.isfinite(volatility_ratio) and volatility_ratio>1.5: risk_score-=5; risk_notes.append("短期波动显著放大")
    if c<ma60: risk_score-=5; risk_notes.append("价格仍在60日均线下方，中期趋势未修复")
    if np.isfinite(vr) and vr>3: risk_score-=3; risk_notes.append("量比异常放大，需核对消息与筹码变化")
    risk_score=max(0,risk_score)
    location_score=10 if -0.08<=dist20<=-0.015 else (5 if -0.015<dist20<=0.005 else (6 if dist20< -0.08 and c>ma20 else 0))
    score=int(round(trend_score+momentum_score+volume_score+risk_score+location_score))
    reasons=[]
    if c>ma20 and ma20>ma60: reasons.append("价格站上20日线且20日线位于60日线上方，短中期趋势偏强")
    elif c>ma20: reasons.append("价格站上20日线，但中期均线结构尚未完全转强")
    else: reasons.append("价格位于20日线下方，趋势修复尚未确认")
    if r20>0 and r60>0: reasons.append("20日与60日动量同向为正")
    elif r20>0>=r60: reasons.append("短期动量转正，但60日动量仍弱，属于修复而非完整上升趋势")
    elif r20<=0: reasons.append("近20日动量偏弱")
    if vr>=1.15 and r5>0: reasons.append("近5日均量高于20日均量，且短期价格上涨，量价暂时同向")
    elif vr<0.85: reasons.append("成交活跃度低于近20日均值，突破需要更多成交确认")
    else: reasons.append("成交量尚未提供强确认")
    if -0.08<=dist20<=0.005: reasons.append("价格处于20日高点下方8%以内，接近关键压力区")
    if r5>0.12: state="短线过热"
    elif c>ma20 and ma20>ma60 and dist20>=-0.03 and vr>=1.05: state="突破临界观察"
    elif c>ma20 and ma20>ma60 and -0.10<=dist20< -0.03: state="趋势回撤观察"
    elif c>ma20 and r20>0 and r60<=0: state="趋势修复观察"
    elif c<ma60: state="中期趋势偏弱"
    else: state="等待方向确认"
    trend_text="多头排列" if c>ma20>ma60 else ("短期强于中期" if c>ma20 else "中期均线下方")
    momentum_text="中短期动量共振" if r20>0 and r60>0 else ("短期反弹、中期仍待修复" if r20>0>=r60 else "动量不足")
    volume_text="温和放量且价格上涨" if 1.05<=vr<=2.5 and r5>0 else ("缩量/量能平淡" if vr<1.05 else "异常放量，需事件核验")
    invalidation = max(low10, ma20*0.97)
    if invalidation >= c: invalidation = low10*0.995
    pullback_label = "回撤承接观察区" if c > ma20 else "均线修复观察区"
    thesis={"突破临界观察":"趋势结构偏强，股价靠近阶段高点；后续需要放量有效越过压力位，并观察突破后能否守住。",
    "趋势回撤观察":"中短期趋势仍偏强，但价格正从阶段高点回撤；重点观察20日线附近承接，而不是追逐前期涨幅。",
    "趋势修复观察":"短期走势已改善，但中期趋势尚未确认反转；需要持续站稳20日线并修复60日动量。",
    "短线过热":"短期涨幅已明显扩张，当前风险收益比不理想；等待波动收敛或回撤后的新结构。",
    "中期趋势偏弱":"价格仍受制于中期趋势，暂不具备趋势型机会的充分条件。",
    "等待方向确认":"当前趋势、动量或量价证据尚未形成一致方向，先观察，不强行给出交易结论。"}[state]
    evidence_available = {
        "price_history": True, "trend": True, "momentum": True,
        "volume": bool(np.isfinite(vr)), "risk_levels": bool(np.isfinite(invalidation)),
    }
    technical_source = str(raw.iloc[-1].get("数据源", "来源未标注"))
    technical_date = str(raw.iloc[-1].get("日期", "")) or None
    evidence_card = build_evidence_scorecard(
        evidence_available,
        sources={"technical": {"name": technical_source, "data_date": technical_date}},
    )
    evidence_gaps = [f"{item['label']}：缺少" + "、".join(item["missing"])
                     for item in evidence_card["categories"].values() if item["missing"]]
    return {"score":score,"state":state,"research_thesis":thesis,
    "evidence_coverage":evidence_card["coverage"],
    "evidence_present_count":evidence_card["present_count"],
    "evidence_required_count":evidence_card["required_count"],
    "evidence_gaps":"；".join(evidence_gaps),
    "evidence_scorecard":json.dumps(evidence_card,ensure_ascii=False),
    "trend_score":trend_score,"momentum_score":momentum_score,"volume_score":volume_score,"risk_score":risk_score,"location_score":location_score,
    "trend_assessment":trend_text,"momentum_assessment":momentum_text,"volume_assessment":volume_text,
    "r5":r5,"r20":r20,"r60":r60,"r120":r120,"current_price":c,"ma20":ma20,"ma60":ma60,"ma120":ma120,
    "recent_high_20d":recent_high,"recent_low_10d":low10,"recent_low_20d":low20,"high_60d":high60,
    "watch_trigger_price":round(recent_high*1.005,3),"pullback_zone_low":round(ma20*0.985,3),"pullback_zone_high":round(ma20*1.015,3),
    "invalidation_price":round(invalidation,3),"pullback_zone_label":pullback_label,"trend_risk_line":round(ma20,3),
    "atr14":atr14,"atr_pct":atr_pct,"volume_ratio":vr,"volatility_ratio":volatility_ratio,"distance_20d_high":dist20,"distance_60d_high":dist60,
    "reasons":"；".join(reasons),"risks":"；".join(risk_notes),
    "sector_evidence":"待补证：尚未接入可核验的行业景气与产业链数据",
    "fund_flow_evidence":"待补证：尚未接入可靠的主动资金流/融资融券连续数据",
    "catalyst_evidence":"待补证：尚未接入公告、订单、政策事件的逐股核验",
    "fundamental_evidence":"待补证：财务质量与盈利预期尚未纳入本轮评分",
    "valuation_interpretation":"仅展示绝对估值指标；缺少行业分位与历史分位，不能据此判断高估或低估"}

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
    spot_path = CACHE / "spot.csv"
    spot_mtime = datetime.fromtimestamp(spot_path.stat().st_mtime).astimezone()
    spot_age_minutes = max(0.0, (datetime.now().astimezone() - spot_mtime).total_seconds() / 60.0)
    market_source = str(spot["数据源"].dropna().iloc[0]) if "数据源" in spot.columns and spot["数据源"].notna().any() else "未知"
    snapshot_dir = ROOT / "data" / "snapshots"
    snapshot_dir.mkdir(parents=True, exist_ok=True)
    snapshot_date = datetime.now().strftime("%Y%m%d")
    spot.to_csv(snapshot_dir / f"{snapshot_date}.csv", index=False, encoding="utf-8-sig")
    spot["代码"] = spot["代码"].astype(str).str.zfill(6)
    market = summarize_market(spot)
    market["spot_source"] = market_source
    market["spot_as_of"] = spot_mtime.isoformat(timespec="seconds")
    market["spot_cache_age_minutes"] = round(spot_age_minutes, 1)
    if spot_age_minutes > 30:
        market.setdefault("data_gaps", []).append(f"行情快照缓存已超过30分钟（{spot_age_minutes:.1f}分钟）")
    indices = index_snapshot()
    if indices.get("status") != "ok":
        market.setdefault("data_gaps", []).append("主要指数行情不可用：" + str(indices.get("reason", "未知原因"))[:160])
    industries = industry_snapshot()
    # Universe-wide analysis: use the incrementally built DuckDB warehouse for
    # every covered symbol; only top-turnover uncovered symbols use live fallback.
    eligible = spot[spot["代码"].map(mainboard)].copy()
    eligible = eligible[~eligible["名称"].astype(str).apply(lambda n: any(k in n.upper() for k in CFG["exclude_name_keywords"]))]
    amount = pd.to_numeric(eligible["成交额"], errors="coerce").fillna(0)
    eligible = eligible.loc[amount >= CFG["minimum_amount_yuan"]].copy()
    eligible["成交额_num"] = pd.to_numeric(eligible["成交额"], errors="coerce")
    eligible = eligible.sort_values("成交额_num", ascending=False)

    db_histories = {}
    valuation_by_code = {}
    valuation_coverage = {"available": False, "covered_symbols": 0, "latest_date": None}
    db_coverage = {"available": False, "covered_symbols": 0, "bar_rows": 0, "last_trade_date": None}
    db_path = ROOT / "data" / "history_db" / "ashare.duckdb"
    if db_path.exists():
        try:
            import duckdb
            con = duckdb.connect(str(db_path), read_only=True)
            stats = con.execute("SELECT count(DISTINCT code), count(*), max(trade_date) FROM daily_bars").fetchone()
            db_coverage = {"available": True, "covered_symbols": int(stats[0]),
                           "bar_rows": int(stats[1]), "last_trade_date": str(stats[2]) if stats[2] else None}
            bars = con.execute("""
                SELECT code, trade_date AS 日期, open AS 开盘, high AS 最高,
                       low AS 最低, close AS 收盘, volume AS 成交量,
                       amount AS 成交额, turnover_rate AS 换手率,
                       pct_change AS 涨跌幅
                FROM daily_bars
                WHERE trade_date >= current_date - INTERVAL 550 DAY
                ORDER BY code, trade_date
            """).df()
            valuation_by_code = {}
            valuation_coverage = {"available": False, "covered_symbols": 0, "latest_date": None}
            try:
                valuation = con.execute("""
                    SELECT code, trade_date, pe_ttm, pb_mrq, ps_ttm,
                           pcf_ncf_ttm, turnover_rate, trade_status, is_st
                    FROM (
                        SELECT *, row_number() OVER (
                            PARTITION BY code ORDER BY trade_date DESC
                        ) AS rn
                        FROM valuation_daily
                    )
                    WHERE rn = 1
                """).df()
                if not valuation.empty:
                    for _, item in valuation.iterrows():
                        code_key = str(item["code"]).split(".")[-1].zfill(6)
                        valuation_by_code[code_key] = {
                            "pe_ttm": json_safe(item.get("pe_ttm")),
                            "pb_mrq": json_safe(item.get("pb_mrq")),
                            "ps_ttm": json_safe(item.get("ps_ttm")),
                            "pcf_ncf_ttm": json_safe(item.get("pcf_ncf_ttm")),
                            "valuation_turnover_rate": json_safe(item.get("turnover_rate")),
                            "valuation_trade_status": json_safe(item.get("trade_status")),
                            "valuation_is_st": json_safe(item.get("is_st")),
                            "valuation_date": str(item.get("trade_date"))[:10] if pd.notna(item.get("trade_date")) else None
                        }
                    valuation_coverage = {
                        "available": True,
                        "covered_symbols": len(valuation_by_code),
                        "latest_date": str(valuation["trade_date"].max())[:10]
                    }
            except Exception as valuation_exc:
                logging.info("Valuation snapshot table not ready: %s", valuation_exc)
            con.close()
            if not bars.empty:
                for code, group in bars.groupby("code", sort=False):
                    db_histories[str(code).split(".")[-1].zfill(6)] = group.drop(columns=["code"]).reset_index(drop=True)
            logging.info("Historical database loaded: %d/%d eligible symbols; %d bars",
                         len(set(db_histories) & set(eligible["代码"].astype(str))), len(eligible), len(bars))
        except Exception as exc:
            logging.warning("Historical database unavailable; using limited live fallback: %s", exc)

    price_col = next((c for c in ("最新价", "现价", "trade", "price") if c in spot.columns), None)
    volume_col = next((c for c in ("成交量", "volume") if c in spot.columns), None)
    rows = []
    scan_started = time.monotonic()
    scan_limit = float(CFG.get("max_scan_minutes", 20)) * 60
    eligible_count = len(eligible)
    fallback_limit = int(CFG.get("uncovered_live_fallback", 50))
    fallback_used = 0
    analyzed = 0
    for index, (_, stock) in enumerate(eligible.iterrows(), start=1):
        if time.monotonic() - scan_started >= scan_limit:
            logging.warning("Scan time budget reached after %d/%d eligible symbols; publishing partial coverage.", index - 1, eligible_count)
            break
        code = str(stock["代码"]).zfill(6)
        raw = db_histories.get(code)
        try:
            if raw is not None and len(raw) >= int(CFG["minimum_history_days"]):
                raw = raw.copy()
                current_price = pd.to_numeric(stock.get(price_col), errors="coerce") if price_col else np.nan
                if pd.notna(current_price) and current_price > 0:
                    today = pd.Timestamp.now().normalize()
                    raw["日期"] = pd.to_datetime(raw["日期"], errors="coerce")
                    if len(raw) and raw["日期"].iloc[-1].normalize() == today:
                        raw.loc[raw.index[-1], "收盘"] = float(current_price)
                    else:
                        last = raw.iloc[-1].copy()
                        last["日期"], last["收盘"] = today, float(current_price)
                        if volume_col:
                            current_volume = pd.to_numeric(stock.get(volume_col), errors="coerce")
                            if pd.notna(current_volume):
                                last["成交量"] = float(current_volume)
                        prior_high = pd.to_numeric(last.get("最高"), errors="coerce")
                        prior_low = pd.to_numeric(last.get("最低"), errors="coerce")
                        last["最高"] = max(float(prior_high) if pd.notna(prior_high) else float(current_price), float(current_price))
                        last["最低"] = min(float(prior_low) if pd.notna(prior_low) else float(current_price), float(current_price))
                        raw = pd.concat([raw, pd.DataFrame([last])], ignore_index=True)
                result = evaluate(raw)
            elif fallback_used < fallback_limit:
                fallback_used += 1
                result = evaluate(history(code))
            else:
                result = None
            if result:
                analyzed += 1
                rows.append({"code":code, "name":str(stock["名称"]),
                             "pct_change":json_safe(pd.to_numeric(stock.get("涨跌幅"), errors="coerce")),
                             **result, **valuation_by_code.get(code, {})})
        except Exception as exc:
            logging.warning("Skip %s: %s", code, exc)
        if index % 250 == 0:
            logging.info("Universe scan progress: %d/%d; analyzed=%d; DB-covered=%d; live-fallback=%d",
                         index, eligible_count, analyzed, len(set(db_histories) & set(eligible["代码"].astype(str))), fallback_used)
    close_history_sessions()
    minimum_success = int(CFG.get("minimum_successful_histories", 8))
    required_success = min(minimum_success, eligible_count)
    if len(rows) < required_success:
        raise RuntimeError(f"行情历史有效覆盖不足：成功分析 {len(rows)} 只，至少需要 {required_success} 只；保留上次网页数据，不发布空结果。")
    columns = ["code","name","pct_change","score","state","research_thesis","evidence_coverage","evidence_present_count","evidence_required_count","evidence_gaps","evidence_scorecard","trend_score","momentum_score","volume_score","risk_score","location_score","trend_assessment","momentum_assessment","volume_assessment","r5","r20","r60","r120","volume_ratio","volatility_ratio","distance_20d_high","distance_60d_high","watch_trigger_price","pullback_zone_low","pullback_zone_high","invalidation_price","sector_evidence","fund_flow_evidence","catalyst_evidence","fundamental_evidence","valuation_interpretation","pe_ttm","pb_mrq","ps_ttm","pcf_ncf_ttm","valuation_date","reasons","risks"]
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
        gross = pd.to_numeric(outcomes.get(f"{horizon}_return"), errors="coerce").dropna() if outcomes is not None and f"{horizon}_return" in outcomes else pd.Series(dtype="float64")
        net = pd.to_numeric(outcomes.get(f"{horizon}_net_return"), errors="coerce").dropna() if outcomes is not None and f"{horizon}_net_return" in outcomes else gross
        drawdowns = pd.to_numeric(outcomes.get(f"{horizon}_max_drawdown"), errors="coerce").dropna() if outcomes is not None and f"{horizon}_max_drawdown" in outcomes else pd.Series(dtype="float64")
        performance[horizon] = {"samples":int(len(net)),"win_rate":float((net > 0).mean()) if len(net) else None,"mean_return":float(net.mean()) if len(net) else None,"mean_return_gross":float(gross.mean()) if len(gross) else None,"median_max_drawdown":float(drawdowns.median()) if len(drawdowns) else None,"return_basis":"扣除假设双边交易成本后的估算收益"}
    pd.DataFrame([market]).to_csv(REPORTS / f"market_{stamp}.csv", index=False, encoding="utf-8-sig")
    payload = {"status":"ok", "updated_at":updated, "market":market, "indices":indices,
               "coverage":{"eligible_after_filters":int(len(eligible)),"analyzed":int(len(rows)),
               "selection":"DuckDB历史库覆盖股票全量因子分析；未覆盖股票仅对成交额靠前的少量标的实时补查",
               "database":db_coverage,
               "valuation":valuation_coverage,
               "valuation_covered_eligible":int(len(set(valuation_by_code) & set(eligible["代码"].astype(str)))),
               "database_covered_eligible":int(len(set(db_histories) & set(eligible["代码"].astype(str)))),
               "live_fallback_analyzed":int(fallback_used),
               "not_yet_covered":int(max(0, eligible_count-len(set(db_histories) & set(eligible["代码"].astype(str))))),
               "amount_estimated":bool("成交额估算" in spot.columns and spot["成交额估算"].fillna(False).any()),
               "time_budget_minutes":float(CFG.get("max_scan_minutes",20)), "partial":len(rows) < eligible_count},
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
