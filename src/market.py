"""Market breadth and industry relative-strength context from free AKShare snapshot APIs."""
from __future__ import annotations
import pandas as pd

def summarize_market(spot: pd.DataFrame) -> dict:
    """Estimate daily risk regime using breadth and snapshot fields; gracefully degrade."""
    df=spot.copy()
    pct=pd.to_numeric(df.get("涨跌幅"),errors="coerce")
    valid=pct.dropna()
    if valid.empty:
        return {"regime":"数据不足","breadth":None,"up_ratio":None,"market_score":0}
    up=(valid>0).mean(); down=(valid<0).mean()
    limit_up=(valid>=9.8).sum(); limit_down=(valid<=-9.8).sum()
    # Simple heuristic, not a prediction or a validated regime model.
    score=50
    score += 20*(up-0.5)
    score += min(limit_up,30)*0.5
    score -= min(limit_down,30)*0.8
    score=max(0,min(100,round(score)))
    if up>=0.65 and limit_up>limit_down: regime="偏强"
    elif up<=0.35 or limit_down>limit_up: regime="偏弱"
    else: regime="中性/分化"
    return {"regime":regime,"breadth":round(up-down,4),"up_ratio":round(up,4),"down_ratio":round(down,4),"limit_up_proxy":int(limit_up),"limit_down_proxy":int(limit_down),"market_score":score}

def industry_snapshot():
    """Best-effort industry board ranking. API failure is returned, not silently hidden."""
    try:
        import akshare as ak
        boards=ak.stock_board_industry_name_em()
        col=next((c for c in boards.columns if c in ("板块名称","名称")),None)
        if not col: raise ValueError("Industry board name column not found")
        rows=[]
        for name in boards[col].astype(str).tolist():
            try:
                cons=ak.stock_board_industry_cons_em(symbol=name)
                pct=pd.to_numeric(cons.get("涨跌幅"),errors="coerce").dropna()
                if len(pct):
                    rows.append({"industry":name,"mean_change_pct":float(pct.mean()),"positive_ratio":float((pct>0).mean()),"members":int(len(pct))})
            except Exception:
                continue
        return pd.DataFrame(rows).sort_values("mean_change_pct",ascending=False) if rows else pd.DataFrame()
    except Exception as e:
        return {"error":str(e)}
