"""Market breadth, index trends, industry rotation and data provenance."""
from __future__ import annotations
import pandas as pd

INDEX_MAP = {
    "sh000001": "上证指数",
    "sz399001": "深证成指",
    "sz399006": "创业板指",
}

def normalize_index_code(value) -> str:
    code = str(value or "").strip().lower()
    code = code.replace(".", "")
    if code.isdigit():
        if code == "000001":
            return "sh000001"
        if code in ("399001", "399006"):
            return "sz" + code
    return code

def summarize_market(spot: pd.DataFrame) -> dict:
    """Summarize full-market breadth and liquidity; unavailable dimensions stay explicit."""
    pct = pd.to_numeric(spot["涨跌幅"], errors="coerce") if "涨跌幅" in spot else pd.Series(dtype=float)
    valid = pct.dropna()
    if valid.empty:
        return {"regime":"数据不足","breadth":None,"up_ratio":None,"down_ratio":None,
                "market_score":0,"attack_assessment":"暂不判断","universe":"全A股行情快照",
                "data_gaps":["涨跌幅数据缺失"]}
    up_count, down_count, flat_count = int((valid>0).sum()), int((valid<0).sum()), int((valid==0).sum())
    up_ratio, down_ratio = up_count/len(valid), down_count/len(valid)
    limit_up, limit_down = int((valid>=9.8).sum()), int((valid<=-9.8).sum())
    score = max(0,min(100,round(50+70*(up_ratio-0.5)+min(limit_up,40)*0.45-min(limit_down,40)*0.75)))
    if up_ratio>=0.65 and limit_up>limit_down: regime="偏强"
    elif up_ratio<=0.35 or limit_down>limit_up: regime="偏弱"
    else: regime="中性/分化"
    if score>=65 and up_ratio>=0.60 and limit_up>limit_down: attack="进攻条件较好"
    elif score<=38 or down_ratio>=0.65 or limit_down>limit_up*1.5: attack="防守优先"
    else: attack="控制仓位、精选方向"
    gaps=["指数成交额拆分尚未接入，指数趋势已单独接入","涨停/跌停为涨跌幅阈值估算，未按不同板块及ST规则精确识别"]
    style={"label":"暂不可判断","basis":"快照缺少可用市值字段"}
    cap_col=next((c for c in ("总市值","流通市值","ltsz") if c in spot.columns),None)
    if cap_col:
        frame=pd.DataFrame({"cap":pd.to_numeric(spot[cap_col],errors="coerce"),"pct":pct}).dropna()
        frame=frame[frame["cap"]>0]
        if len(frame)>=30:
            frame["bucket"]=pd.qcut(frame["cap"].rank(method="first"),3,labels=["小市值","中市值","大市值"])
            means=frame.groupby("bucket",observed=False)["pct"].mean()
            small,large=float(means.loc["小市值"]),float(means.loc["大市值"])
            style={"label":"小盘占优" if small-large>=0.5 else ("大盘占优" if large-small>=0.5 else "大小盘分化不明显"),
                   "basis":"按快照市值三分组计算平均涨跌幅","small_cap_avg_pct":round(small,3),"large_cap_avg_pct":round(large,3)}
    else:
        gaps.append("大小盘风格数据缺失")
    amount_col=next((c for c in ("成交额","amount") if c in spot.columns),None)
    total_amount=None
    if amount_col:
        amount=pd.to_numeric(spot[amount_col],errors="coerce").dropna()
        if not amount.empty: total_amount=round(float(amount.sum()),2)
    return {"regime":regime,"breadth":round(up_ratio-down_ratio,4),"up_ratio":round(up_ratio,4),
            "down_ratio":round(down_ratio,4),"up_count":up_count,"down_count":down_count,"flat_count":flat_count,
            "limit_up_proxy":limit_up,"limit_down_proxy":limit_down,"market_score":score,
            "attack_assessment":attack,"total_turnover_yuan":total_amount,"style":style,
            "universe":"全A股行情快照","data_gaps":gaps}

def index_snapshot() -> dict:
    """Fetch index quotes from Sina, with independent daily-bar trend calculations."""
    try:
        import akshare as ak
        # AKShare renamed this endpoint in newer releases; keep the legacy name as fallback.
        spot_fn = getattr(ak, "index_zh_spot_sina", None) or getattr(ak, "stock_zh_index_spot_sina", None)
        if spot_fn is None:
            raise RuntimeError("AKShare新浪指数快照接口不可用")
        raw=spot_fn()
        code_col=next((c for c in ("代码","symbol","code","指数代码") if c in raw.columns),None)
        name_col=next((c for c in ("名称","name","指数名称") if c in raw.columns),None)
        price_col=next((c for c in ("最新价","trade","现价","最新") if c in raw.columns),None)
        pct_col=next((c for c in ("涨跌幅","changepercent","涨跌幅(%)","涨跌幅%") if c in raw.columns),None)
        if code_col is None or pct_col is None:
            raise RuntimeError(f"指数快照字段不匹配: {list(raw.columns)[:15]}")
        normalized=raw.copy()
        normalized["_normalized_code"]=normalized[code_col].map(normalize_index_code)
        rows=[]
        for symbol,label in INDEX_MAP.items():
            match=normalized[normalized["_normalized_code"]==symbol]
            if match.empty:
                continue
            row=match.iloc[0]
            pct_value=pd.to_numeric(str(row[pct_col]).replace("%","").replace(",",""),errors="coerce")
            if pd.isna(pct_value):
                continue
            item={"code":symbol,"name":str(row[name_col]) if name_col else label,
                  "change_pct":float(pct_value)}
            if price_col:
                p=pd.to_numeric(row[price_col],errors="coerce")
                item["latest_price"]=float(p) if pd.notna(p) else None
            try:
                history_fn = getattr(ak, "index_zh_daily_sina", None) or getattr(ak, "stock_zh_index_daily", None)
                if history_fn is None:
                    raise RuntimeError("AKShare新浪指数日线接口不可用")
                hist=history_fn(symbol=symbol)
                close_col=next((c for c in ("close","收盘","收盘价") if c in hist.columns),None)
                if close_col:
                    close=pd.to_numeric(hist[close_col],errors="coerce").dropna()
                    if len(close)>=21:
                        item["return_5d"]=round(float(close.iloc[-1]/close.iloc[-6]-1)*100,2)
                        item["return_20d"]=round(float(close.iloc[-1]/close.iloc[-21]-1)*100,2)
                        item["trend"]="20日上涨" if item["return_20d"]>0 else "20日下跌"
            except Exception as exc:
                item["trend_error"]=str(exc)[:120]
            rows.append(item)
        if not rows:
            raise RuntimeError("未取得上证、深证或创业板指数报价")
        return {"status":"ok","source":"新浪财经指数快照；日线趋势由新浪历史行情计算","indices":rows}
    except Exception as exc:
        return {"status":"unavailable","source":"新浪财经指数接口","reason":str(exc)[:220],"indices":[]}

def industry_snapshot() -> dict:
    """Try Eastmoney industry boards, then Sina sector snapshot as a separate provider."""
    errors=[]
    try:
        import akshare as ak
        boards=ak.stock_board_industry_name_em()
        name_col=next((c for c in ("板块名称","名称") if c in boards.columns),None)
        pct_col=next((c for c in ("涨跌幅","涨跌幅(%)") if c in boards.columns),None)
        if name_col is None or pct_col is None:
            raise RuntimeError("东方财富行业板块字段不匹配")
        out=boards[[name_col,pct_col]].copy(); out.columns=["industry","change_pct"]
        source="东方财富行业板块行情"
    except Exception as exc:
        errors.append("东方财富: "+str(exc)[:120])
        try:
            import akshare as ak
            boards=ak.stock_sector_spot()
            name_col=next((c for c in ("名称","name","板块名称","板块") if c in boards.columns),None)
            pct_col=next((c for c in ("涨跌幅","changepercent","涨幅") if c in boards.columns),None)
            if name_col is None or pct_col is None:
                raise RuntimeError(f"新浪行业/板块字段不匹配: {list(boards.columns)[:20]}")
            out=boards[[name_col,pct_col]].copy(); out.columns=["industry","change_pct"]
            source="新浪财经行业板块快照"
        except Exception as exc2:
            errors.append("新浪: "+str(exc2)[:120])
            return {"status":"unavailable","reason":"；".join(errors),"source":"东方财富/新浪财经","leaders":[],"laggards":[]}
    out["change_pct"]=pd.to_numeric(out["change_pct"],errors="coerce")
    out=out.dropna().sort_values("change_pct",ascending=False)
    pack=lambda frame:[{"industry":str(x.industry),"change_pct":float(x.change_pct)} for x in frame.itertuples(index=False)]
    return {"status":"ok","source":source,"leaders":pack(out.head(8)),"laggards":pack(out.tail(8).sort_values("change_pct"))}
