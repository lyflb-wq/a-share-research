"""Recommendation archive and leakage-safe realized outcomes from daily full-market snapshots."""
from __future__ import annotations
from pathlib import Path
import pandas as pd

HORIZONS={"3w":15,"6w":30,"12w":60}

def forward_metrics(close, entry_index:int, horizon:int, round_trip_cost_rate:float=0.002):
    """Measure gross and estimated net returns; default 20bp round-trip cost is an explicit model assumption."""
    prices=pd.Series(close,dtype="float64").reset_index(drop=True)
    end=entry_index+horizon
    if entry_index<0 or end>=len(prices): return None
    entry=float(prices.iloc[entry_index])
    path=prices.iloc[entry_index+1:end+1]
    if entry<=0 or path.empty: return None
    peak=pd.concat([pd.Series([entry]),path]).cummax().iloc[1:]
    gross=float(path.iloc[-1]/entry-1)
    return {"forward_return":gross,
            "net_forward_return":gross-round_trip_cost_rate,
            "round_trip_cost_rate":float(round_trip_cost_rate),
            "max_drawdown":float((path/peak-1).min())}

def append_recommendations(report_path:Path, archive_path:Path):
    today=pd.read_csv(report_path,dtype={"code":str})
    if archive_path.exists():
        old=pd.read_csv(archive_path,dtype={"code":str})
        combined=pd.concat([old,today],ignore_index=True)
        combined=combined.drop_duplicates(subset=["as_of","code"],keep="last")
    else: combined=today.copy()
    archive_path.parent.mkdir(parents=True,exist_ok=True)
    combined.to_csv(archive_path,index=False,encoding="utf-8-sig")
    return combined

def update_outcomes(archive_path:Path, snapshot_dir:Path, output_path:Path|None=None, round_trip_cost_rate:float=0.002):
    """Use daily full-market snapshots, so outcomes do not depend on today's candidate universe."""
    if not archive_path.exists(): return None
    archive=pd.read_csv(archive_path,dtype={"code":str})
    if archive.empty or not {"code","as_of"}.issubset(archive.columns): return None
    files=sorted(snapshot_dir.glob("*.csv"))
    if not files: return None
    frames=[]
    for path in files:
        try:
            date=pd.to_datetime(path.stem,format="%Y%m%d",errors="raise")
            snap=pd.read_csv(path,dtype={"代码":str})
            price_col=next((c for c in ("最新价","收盘") if c in snap.columns),None)
            if price_col is None or "代码" not in snap: continue
            part=snap[["代码",price_col]].copy()
            part.columns=["code","close"]
            part["code"]=part["code"].astype(str).str.zfill(6)
            part["date"]=date
            part["close"]=pd.to_numeric(part["close"],errors="coerce")
            frames.append(part.dropna(subset=["close"]))
        except Exception:
            continue
    if not frames: return None
    history=pd.concat(frames,ignore_index=True).sort_values(["code","date"])
    dates=sorted(history["date"].drop_duplicates().tolist())
    date_index={d:i for i,d in enumerate(dates)}
    for horizon in HORIZONS:
        for metric in ("return","net_return","max_drawdown"):
            col=f"{horizon}_{metric}"
            if col not in archive: archive[col]=float("nan")
    grouped={code:group.reset_index(drop=True) for code,group in history.groupby("code")}
    for idx,row in archive.iterrows():
        code=str(row["code"]).zfill(6)
        scan_date=pd.to_datetime(row["as_of"],errors="coerce")
        if pd.isna(scan_date): continue
        scan_date=scan_date.tz_localize(None) if scan_date.tzinfo else scan_date
        di=date_index.get(scan_date.normalize())
        bars=grouped.get(code)
        if di is None or bars is None: continue
        # Map the scan date into this security's own available trading observations.
        match=bars.index[bars["date"]==scan_date.normalize()].tolist()
        if not match: continue
        entry=match[0]
        prices=bars["close"]
        for label,days in HORIZONS.items():
            metrics=forward_metrics(prices,entry,days,round_trip_cost_rate=round_trip_cost_rate)
            if metrics is None: continue
            archive.at[idx,f"{label}_return"]=metrics["forward_return"]
            archive.at[idx,f"{label}_net_return"]=metrics["net_forward_return"]
            archive.at[idx,f"{label}_max_drawdown"]=metrics["max_drawdown"]
    target=output_path or archive_path
    archive.to_csv(target,index=False,encoding="utf-8-sig")
    return archive
