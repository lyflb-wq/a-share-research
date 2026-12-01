"""Recommendation archive and leakage-safe realized forward outcome tracking."""
from __future__ import annotations
from pathlib import Path
from datetime import datetime, timedelta
import pandas as pd
import numpy as np

HORIZONS={"3w":15,"6w":30,"12w":60}

def forward_metrics(close, entry_index:int, horizon:int):
    """Return horizon close return and max peak-to-trough drawdown after entry."""
    prices=pd.Series(close,dtype="float64").reset_index(drop=True)
    end=entry_index+horizon
    if entry_index<0 or end>=len(prices): return None
    entry=float(prices.iloc[entry_index])
    path=prices.iloc[entry_index+1:end+1]
    if entry<=0 or path.empty: return None
    peak=pd.concat([pd.Series([entry]),path]).cummax().iloc[1:]
    return {"forward_return":float(path.iloc[-1]/entry-1),
            "max_drawdown":float((path/peak-1).min())}

def append_recommendations(report_path:Path, archive_path:Path):
    today=pd.read_csv(report_path)
    if archive_path.exists():
        old=pd.read_csv(archive_path)
        combined=pd.concat([old,today],ignore_index=True)
        combined=combined.drop_duplicates(subset=["as_of","code"],keep="last")
    else: combined=today.copy()
    archive_path.parent.mkdir(parents=True,exist_ok=True)
    combined.to_csv(archive_path,index=False,encoding="utf-8-sig")
    return combined

def update_outcomes(archive_path:Path, cache_dir:Path, output_path:Path|None=None):
    """Fill realized labels only when complete future bars exist; never writes estimates."""
    if not archive_path.exists(): return None
    archive=pd.read_csv(archive_path,dtype={"code":str})
    if archive.empty or not {"code","as_of"}.issubset(archive.columns): return None
    for horizon in HORIZONS:
        for metric in ("return","max_drawdown"):
            col=f"{horizon}_{metric}"
            if col not in archive: archive[col]=np.nan
    for code, indices in archive.groupby("code").groups.items():
        path=cache_dir/f"{str(code).zfill(6)}.csv"
        if not path.exists(): continue
        try:
            bars=pd.read_csv(path)
            if not {"日期","收盘"}.issubset(bars.columns): continue
            bars["日期"]=pd.to_datetime(bars["日期"],errors="coerce")
            bars["收盘"]=pd.to_numeric(bars["收盘"],errors="coerce")
            bars=bars.dropna(subset=["日期","收盘"]).sort_values("日期").drop_duplicates("日期")
            closes=bars["收盘"].reset_index(drop=True)
            dates=bars["日期"].reset_index(drop=True)
            for idx in indices:
                scan_date=pd.to_datetime(archive.at[idx,"as_of"],errors="coerce")
                if pd.isna(scan_date): continue
                scan_date=scan_date.tz_localize(None) if scan_date.tzinfo else scan_date
                match=dates[dates.dt.date==scan_date.date()].index
                if len(match)==0: continue
                entry=int(match[0])
                for label,days in HORIZONS.items():
                    metrics=forward_metrics(closes,entry,days)
                    if metrics is None: continue
                    archive.at[idx,f"{label}_return"]=metrics["forward_return"]
                    archive.at[idx,f"{label}_max_drawdown"]=metrics["max_drawdown"]
        except Exception:
            continue
    target=output_path or archive_path
    archive.to_csv(target,index=False,encoding="utf-8-sig")
    return archive
