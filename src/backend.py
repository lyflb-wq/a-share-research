#!/usr/bin/env python3
"""Local FastAPI backend for the A-share research dashboard.

Default bind is loopback-only. The backend serves the existing static dashboard
and exposes read-only research APIs plus an explicit local scan trigger.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
import threading
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import duckdb
from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles

ROOT = Path(__file__).resolve().parents[1]
SITE = ROOT / "site"
DATA_DIR = Path(os.environ.get("ASHARE_DATA_DIR", str(ROOT / "data"))).expanduser()
DB_PATH = DATA_DIR / "history_db" / "ashare.duckdb"
LATEST_PATH = SITE / "data" / "latest.json"
SCAN_SCRIPT = ROOT / "src" / "scanner.py"
LOCK = threading.Lock()
SCAN_STATE: dict[str, Any] = {
    "running": False, "started_at": None, "finished_at": None,
    "exit_code": None, "log_tail": [], "pid": None,
}

app = FastAPI(title="A-share Research Backend", version="0.1.0")
app.mount("/assets", StaticFiles(directory=SITE), name="assets")


def read_json(path: Path) -> dict[str, Any]:
    if not path.exists():
        return {}
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return {}


def database_status() -> dict[str, Any]:
    if not DB_PATH.exists():
        return {"available": False, "path": str(DB_PATH), "reason": "数据库文件不存在"}
    try:
        con = duckdb.connect(str(DB_PATH), read_only=True)
        tables = {r[0] for r in con.execute("show tables").fetchall()}
        result: dict[str, Any] = {"available": True, "path": str(DB_PATH), "size_bytes": DB_PATH.stat().st_size}
        if "daily_bars" in tables:
            row = con.execute(
                "select count(*), count(distinct code), min(trade_date), max(trade_date) from daily_bars"
            ).fetchone()
            result.update({"bar_rows": row[0], "covered_symbols": row[1],
                           "first_trade_date": str(row[2]) if row[2] else None,
                           "last_trade_date": str(row[3]) if row[3] else None})
        if "valuation_daily" in tables:
            row = con.execute(
                "select count(*), count(distinct code), max(trade_date) from valuation_daily"
            ).fetchone()
            result.update({"valuation_rows": row[0], "valuation_symbols": row[1],
                           "valuation_last_date": str(row[2]) if row[2] else None})
        con.close()
        return result
    except Exception as exc:
        return {"available": False, "path": str(DB_PATH), "reason": str(exc)[:300]}


def run_scan() -> None:
    log_path = ROOT / "reports" / "backend_scan.log"
    log_path.parent.mkdir(parents=True, exist_ok=True)
    with log_path.open("a", encoding="utf-8") as log:
        log.write(f"\\n[{datetime.now(timezone.utc).isoformat()}] scan started\\n")
        proc = subprocess.Popen(
            [sys.executable, str(SCAN_SCRIPT)], cwd=ROOT,
            stdout=log, stderr=subprocess.STDOUT,
            env={**os.environ, "ASHARE_DATA_DIR": str(DATA_DIR)},
        )
        SCAN_STATE["pid"] = proc.pid
        SCAN_STATE["log_tail"] = []
        code = proc.wait()
        log.flush()
    tail = log_path.read_text(encoding="utf-8", errors="replace").splitlines()[-40:]
    SCAN_STATE.update({"running": False, "finished_at": datetime.now(timezone.utc).isoformat(),
                       "exit_code": code, "log_tail": tail, "pid": None})


@app.get("/", include_in_schema=False)
def dashboard() -> FileResponse:
    return FileResponse(SITE / "index.html")


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {"ok": True, "service": "a-share-research-backend", "time": datetime.now(timezone.utc).isoformat()}


@app.get("/api/market/latest")
def latest_market() -> dict[str, Any]:
    data = read_json(LATEST_PATH)
    if not data:
        raise HTTPException(status_code=404, detail="尚无扫描结果")
    return data


@app.get("/api/stocks")
def stocks(min_score: float = 0, limit: int = 1000) -> dict[str, Any]:
    data = read_json(LATEST_PATH)
    rows = data.get("candidates", [])
    rows = [x for x in rows if float(x.get("score") or 0) >= min_score]
    rows.sort(key=lambda x: float(x.get("score") or 0), reverse=True)
    return {"count": len(rows), "items": rows[:max(1, min(limit, 5000))],
            "updated_at": data.get("updated_at")}



@app.get("/api/database/status")
def db_status() -> dict[str, Any]:
    return database_status()


def normalize_stock_code(raw_code: str) -> tuple[str, str]:
    """Accept six-digit dashboard codes or BaoStock sh./sz. codes."""
    value = str(raw_code).strip().lower()
    if re.fullmatch(r"\d{6}", value):
        prefix = "sh" if value.startswith(("5", "6", "9")) else "sz"
        return f"{prefix}.{value}", value
    match = re.fullmatch(r"(sh|sz)\.(\d{6})", value)
    if not match:
        raise HTTPException(status_code=400, detail="股票代码格式错误，应为6位代码或sh./sz.代码")
    return value, match.group(2)


def database_connection():
    if not DB_PATH.exists():
        raise HTTPException(status_code=503, detail="本地历史数据库尚不可用")
    try:
        return duckdb.connect(str(DB_PATH), read_only=True)
    except Exception as exc:
        raise HTTPException(status_code=503, detail=f"本地数据库暂时无法读取：{str(exc)[:160]}")


@app.get("/api/database/stocks")
def database_stocks(limit: int = 5000, query: str = "") -> dict[str, Any]:
    """List symbols actually present in the local historical warehouse."""
    limit = max(1, min(int(limit), 5000))
    con = database_connection()
    try:
        rows = con.execute("""
            SELECT b.code,
                   COALESCE(s.stock_name, '') AS stock_name,
                   COUNT(*) AS bar_rows,
                   MIN(b.trade_date) AS first_trade_date,
                   MAX(b.trade_date) AS last_trade_date,
                   arg_max(b.close, b.trade_date) AS latest_close,
                   COALESCE(v.valuation_rows, 0) AS valuation_rows,
                   v.valuation_last_date
            FROM daily_bars b
            LEFT JOIN sync_state s ON s.code = b.code
            LEFT JOIN (
                SELECT code, COUNT(*) AS valuation_rows, MAX(trade_date) AS valuation_last_date
                FROM valuation_daily GROUP BY code
            ) v ON v.code = b.code
            WHERE (? = '' OR b.code ILIKE '%' || ? || '%' OR COALESCE(s.stock_name, '') ILIKE '%' || ? || '%')
            GROUP BY b.code, s.stock_name, v.valuation_rows, v.valuation_last_date
            ORDER BY b.code
            LIMIT ?
        """, [query.strip(), query.strip(), query.strip(), limit]).fetchall()
        items = [{
            "code": str(row[0]).split(".")[-1],
            "baostock_code": str(row[0]),
            "name": row[1],
            "bar_rows": int(row[2]),
            "first_trade_date": str(row[3]) if row[3] else None,
            "last_trade_date": str(row[4]) if row[4] else None,
            "latest_close": float(row[5]) if row[5] is not None else None,
            "valuation_rows": int(row[6]),
            "valuation_last_date": str(row[7]) if row[7] else None,
        } for row in rows]
        return {"count": len(items), "items": items, "source": "Mac mini DuckDB"}
    finally:
        con.close()


@app.get("/api/database/history/{code}")
def database_history(code: str, limit: int = 500) -> dict[str, Any]:
    """Return the most recent daily bars in chronological order."""
    db_code, plain_code = normalize_stock_code(code)
    limit = max(1, min(int(limit), 1500))
    con = database_connection()
    try:
        rows = con.execute("""
            SELECT trade_date, open, high, low, close, volume, amount,
                   turnover_rate, pct_change, source
            FROM (
                SELECT * FROM daily_bars WHERE code = ?
                ORDER BY trade_date DESC LIMIT ?
            ) recent
            ORDER BY trade_date ASC
        """, [db_code, limit]).fetchall()
        if not rows:
            raise HTTPException(status_code=404, detail=f"本地历史库没有股票 {plain_code} 的日线数据")
        items = [{
            "trade_date": str(r[0]),
            "open": r[1], "high": r[2], "low": r[3], "close": r[4],
            "volume": r[5], "amount": r[6], "turnover_rate": r[7],
            "pct_change": r[8], "source": r[9],
        } for r in rows]
        return {"code": plain_code, "baostock_code": db_code, "count": len(items),
                "first_trade_date": items[0]["trade_date"], "last_trade_date": items[-1]["trade_date"],
                "items": items, "source": "Mac mini DuckDB"}
    finally:
        con.close()


@app.get("/api/database/valuation/{code}")
def database_valuation(code: str, limit: int = 500) -> dict[str, Any]:
    """Return the most recent daily valuation snapshots in chronological order."""
    db_code, plain_code = normalize_stock_code(code)
    limit = max(1, min(int(limit), 1500))
    con = database_connection()
    try:
        rows = con.execute("""
            SELECT trade_date, close, pe_ttm, pb_mrq, ps_ttm, pcf_ncf_ttm,
                   turnover_rate, trade_status, is_st, source
            FROM (
                SELECT * FROM valuation_daily WHERE code = ?
                ORDER BY trade_date DESC LIMIT ?
            ) recent
            ORDER BY trade_date ASC
        """, [db_code, limit]).fetchall()
        if not rows:
            raise HTTPException(status_code=404, detail=f"本地历史库没有股票 {plain_code} 的估值数据")
        items = [{
            "trade_date": str(r[0]), "close": r[1], "pe_ttm": r[2],
            "pb_mrq": r[3], "ps_ttm": r[4], "pcf_ncf_ttm": r[5],
            "turnover_rate": r[6], "trade_status": r[7], "is_st": r[8],
            "source": r[9],
        } for r in rows]
        return {"code": plain_code, "baostock_code": db_code, "count": len(items),
                "first_trade_date": items[0]["trade_date"], "last_trade_date": items[-1]["trade_date"],
                "items": items, "source": "Mac mini DuckDB"}
    finally:
        con.close()


@app.get("/api/scan/status")
def scan_status() -> dict[str, Any]:
    return {**SCAN_STATE, "database": database_status()}


@app.post("/api/scan")
def start_scan(authorization: str | None = Header(default=None)) -> dict[str, Any]:
    token = os.environ.get("ASHARE_BACKEND_TOKEN")
    if token and authorization != f"Bearer {token}":
        raise HTTPException(status_code=401, detail="unauthorized")
    if not LOCK.acquire(blocking=False):
        return {"accepted": False, "already_running": True, "status": SCAN_STATE}
    if SCAN_STATE["running"]:
        LOCK.release()
        return {"accepted": False, "already_running": True, "status": SCAN_STATE}
    SCAN_STATE.update({"running": True, "started_at": datetime.now(timezone.utc).isoformat(),
                       "finished_at": None, "exit_code": None, "pid": None})
    thread = threading.Thread(target=lambda: _scan_worker(), daemon=True)
    thread.start()
    return {"accepted": True, "already_running": False, "message": "扫描任务已在后台启动"}


def _scan_worker() -> None:
    try:
        run_scan()
    finally:
        LOCK.release()


app.mount("/data", StaticFiles(directory=SITE / "data", check_dir=False), name="data")
