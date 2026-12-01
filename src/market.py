"""Market breadth, limit-move proxies, liquidity and style diagnostics."""
from __future__ import annotations
import pandas as pd

def summarize_market(spot: pd.DataFrame) -> dict:
    """Summarize the full A-share snapshot; unavailable dimensions are explicit."""
    pct = pd.to_numeric(spot.get("涨跌幅"), errors="coerce")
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

    gaps=["指数趋势与指数成交额尚未接入","涨停/跌停为涨跌幅阈值估算，未按不同板块及ST规则精确识别"]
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

def industry_snapshot():
    """Use one industry-board quote snapshot; avoid one request per constituent."""
    try:
        import akshare as ak
        boards=ak.stock_board_industry_name_em()
        name_col=next((c for c in ("板块名称","名称") if c in boards.columns),None)
        pct_col=next((c for c in ("涨跌幅","涨跌幅(%)") if c in boards.columns),None)
        if name_col is None or pct_col is None:
            return {"status":"unavailable","reason":"板块行情字段不匹配","leaders":[],"laggards":[]}
        out=boards[[name_col,pct_col]].copy(); out.columns=["industry","change_pct"]
        out["change_pct"]=pd.to_numeric(out["change_pct"],errors="coerce")
        out=out.dropna().sort_values("change_pct",ascending=False)
        pack=lambda frame:[{"industry":str(x.industry),"change_pct":float(x.change_pct)} for x in frame.itertuples(index=False)]
        return {"status":"ok","leaders":pack(out.head(8)),"laggards":pack(out.tail(8).sort_values("change_pct"))}
    except Exception as exc:
        return {"status":"unavailable","reason":str(exc)[:240],"leaders":[],"laggards":[]}
