"""Market breadth and industry rotation from public AKShare snapshots."""
from __future__ import annotations
import pandas as pd

def summarize_market(spot: pd.DataFrame) -> dict:
    """Full A-share snapshot breadth; this is not main-board-only breadth."""
    pct=pd.to_numeric(spot.get("涨跌幅"),errors="coerce").dropna()
    if pct.empty:
        return {"regime":"数据不足","breadth":None,"up_ratio":None,"market_score":0,"universe":"全A股行情快照"}
    up=float((pct>0).mean()); down=float((pct<0).mean())
    limit_up=int((pct>=9.8).sum()); limit_down=int((pct<=-9.8).sum())
    score=50+20*(up-0.5)+min(limit_up,30)*0.5-min(limit_down,30)*0.8
    score=max(0,min(100,round(score)))
    if up>=0.65 and limit_up>limit_down: regime="偏强"
    elif up<=0.35 or limit_down>limit_up: regime="偏弱"
    else: regime="中性/分化"
    return {"regime":regime,"breadth":round(up-down,4),"up_ratio":round(up,4),
            "down_ratio":round(down,4),"limit_up_proxy":limit_up,
            "limit_down_proxy":limit_down,"market_score":score,"universe":"全A股行情快照"}

def industry_snapshot():
    """Use the single industry-board quote snapshot; avoid one request per constituent."""
    try:
        import akshare as ak
        boards=ak.stock_board_industry_name_em()
        name_col=next((c for c in ("板块名称","名称") if c in boards.columns),None)
        pct_col=next((c for c in ("涨跌幅","涨跌幅(%)") if c in boards.columns),None)
        if name_col is None or pct_col is None:
            return {"status":"unavailable","reason":"板块行情字段不匹配","leaders":[],"laggards":[]}
        out=boards[[name_col,pct_col]].copy()
        out.columns=["industry","change_pct"]
        out["change_pct"]=pd.to_numeric(out["change_pct"],errors="coerce")
        out=out.dropna().sort_values("change_pct",ascending=False)
        pack=lambda frame:[{"industry":str(x.industry),"change_pct":float(x.change_pct)} for x in frame.itertuples(index=False)]
        return {"status":"ok","leaders":pack(out.head(8)),"laggards":pack(out.tail(8).sort_values("change_pct"))}
    except Exception as exc:
        return {"status":"unavailable","reason":str(exc)[:240],"leaders":[],"laggards":[]}
