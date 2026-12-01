"""Append daily recommendations and measure realized forward outcomes when enough future bars accrue."""
from __future__ import annotations
import pandas as pd
from pathlib import Path

HORIZONS={"3w":15,"6w":30,"12w":60}

def forward_metrics(close, entry_index:int, horizon:int):
    """Return future return and path max drawdown; None if future window is incomplete."""
    prices=pd.Series(close,dtype="float64").reset_index(drop=True)
    end=entry_index+horizon
    if entry_index<0 or end>=len(prices):return None
    entry=float(prices.iloc[entry_index])
    path=prices.iloc[entry_index+1:end+1]
    if entry<=0 or path.empty:return None
    ret=float(path.iloc[-1]/entry-1)
    peak=path.cummax()
    dd=float((path/peak-1).min())
    return {"forward_return":ret,"max_drawdown":dd}

def append_recommendations(report_path:Path, archive_path:Path):
    today=pd.read_csv(report_path)
    if archive_path.exists():
        old=pd.read_csv(archive_path)
        # A stock is archived once per scan date; reruns update the date's row.
        combined=pd.concat([old,today],ignore_index=True)
        combined=combined.drop_duplicates(subset=["as_of","code"],keep="last")
    else: combined=today.copy()
    archive_path.parent.mkdir(parents=True,exist_ok=True)
    combined.to_csv(archive_path,index=False,encoding="utf-8-sig")
    return combined
