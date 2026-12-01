#!/usr/bin/env python3
"""Local FastAPI backend for the A-share research dashboard.

Default bind is loopback-only. The backend serves the existing static dashboard
and exposes read-only research APIs plus an explicit local scan trigger.
"""
from __future__ import annotations

import json
import os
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
