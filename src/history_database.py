#!/usr/bin/env python3
"""Free, incremental A-share daily-bar warehouse backed by DuckDB.

Storage is intentionally kept in GitHub Actions cache (not committed to Git).
The cache is free but evictable; if it is lost, the bootstrap can be repeated.
"""
from __future__ import annotations

import argparse
import json
import logging
import os
import socket
import time
from datetime import date, datetime, timedelta
from pathlib import Path

import duckdb
import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
DATA_ROOT = Path(os.environ.get("ASHARE_DATA_DIR", str(ROOT / "data"))).expanduser().resolve()
STORE = DATA_ROOT / "history_db"
DB_PATH = STORE / "ashare.duckdb"
STATUS_PATH = STORE / "status.json"
START_DATE = date(2023, 12, 1)
# Main board + ChiNext. ST names are excluded from the research universe,
# but retained in raw history so filters can be applied point-in-time later.
PREFIXES = ("600", "601", "603", "605", "000", "001", "002", "003", "300", "301")
FIELDS = "date,code,open,high,low,close,volume,amount,turn,pctChg"

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")


def connect():
    STORE.mkdir(parents=True, exist_ok=True)
    con = duckdb.connect(str(DB_PATH))
    con.execute("""
        CREATE TABLE IF NOT EXISTS daily_bars (
            code VARCHAR NOT NULL,
            trade_date DATE NOT NULL,
            open DOUBLE, high DOUBLE, low DOUBLE, close DOUBLE,
            volume DOUBLE, amount DOUBLE, turnover_rate DOUBLE, pct_change DOUBLE,
            source VARCHAR NOT NULL,
            updated_at TIMESTAMP NOT NULL,
            PRIMARY KEY (code, trade_date)
        )
    """)
    con.execute("""
        CREATE TABLE IF NOT EXISTS sync_state (
            code VARCHAR PRIMARY KEY,
            stock_name VARCHAR,
            ipo_date DATE,
            last_trade_date DATE,
            last_sync TIMESTAMP,
            status VARCHAR
        )
    """)
    con.execute("""
        CREATE TABLE IF NOT EXISTS valuation_daily (
            code VARCHAR NOT NULL,
            trade_date DATE NOT NULL,
            close DOUBLE,
            pe_ttm DOUBLE,
            pb_mrq DOUBLE,
            ps_ttm DOUBLE,
            pcf_ncf_ttm DOUBLE,
            turnover_rate DOUBLE,
            trade_status VARCHAR,
            is_st VARCHAR,
            source VARCHAR NOT NULL,
            updated_at TIMESTAMP NOT NULL,
            PRIMARY KEY (code, trade_date)
        )
    """)
    return con


def get_universe(bs):
    rs = bs.query_stock_basic()
    if getattr(rs, "error_code", "1") != "0":
        raise RuntimeError(f"BaoStock证券列表失败: {getattr(rs, 'error_msg', '')}")
    rows = []
    while rs.next():
        rows.append(rs.get_row_data())
    frame = pd.DataFrame(rows, columns=rs.fields)
    if frame.empty or not {"code", "code_name", "type", "status"}.issubset(frame.columns):
        raise RuntimeError("BaoStock证券列表为空或字段结构变化")
    frame = frame[
        frame["code"].astype(str).str.match(r"^(sh|sz)\.")
        & frame["code"].astype(str).str.split(".").str[-1].str.startswith(PREFIXES)
        & frame["type"].astype(str).eq("1")
    ].copy()
    # Keep both listed and delisted securities when BaoStock supplies them.
    ipo_values = frame["ipoDate"] if "ipoDate" in frame.columns else pd.Series([None] * len(frame), index=frame.index)
    frame["ipo_date"] = pd.to_datetime(ipo_values, errors="coerce").dt.date
    frame["listing_status"] = frame["status"].astype(str)
    frame = frame.drop_duplicates("code").sort_values("code")
    return frame[["code", "code_name", "ipo_date", "listing_status"]].reset_index(drop=True)


def select_batch(con, universe, limit):
    state = con.execute(
        "SELECT code, last_trade_date, last_sync, status FROM sync_state"
    ).df()
    known = {} if state.empty else {
        row.code: (row.last_trade_date, row.last_sync, row.status)
        for row in state.itertuples(index=False)
    }
    now = datetime.utcnow()
    items = []
    for row in universe.itertuples(index=False):
        code = row.code
        last, last_sync, sync_status = known.get(code, (None, None, None))
        if isinstance(last, (pd.Timestamp, datetime)):
            last = last.date()
        elif pd.isna(last):
            last = None
        if isinstance(last_sync, pd.Timestamp):
            last_sync = last_sync.to_pydatetime()
        if isinstance(last_sync, datetime) and last_sync.tzinfo is not None:
            last_sync = last_sync.replace(tzinfo=None)
        # Failed/empty securities are cooled down instead of monopolizing
        # every subsequent batch. They remain eligible for later retries.
        if isinstance(last_sync, datetime):
            age = now - last_sync
            if str(sync_status or "").startswith("error:") and age < timedelta(hours=6):
                continue
            if sync_status == "empty" and age < timedelta(days=30):
                continue
        # Build the currently listed universe first. Delisted securities are
        # retained for survivorship-bias research, but cannot delay live coverage.
        listing_priority = 0 if str(getattr(row, "listing_status", "1")) == "1" else 1
        sort_date = last or date(1900, 1, 1)
        items.append((listing_priority, sort_date, code, row))
    items.sort(key=lambda item: (item[0], item[1], item[2]))
    return [item[3] for item in items[:max(1, limit)]]


def fetch_one(bs, con, row):
    code, name = row.code, row.code_name
    prior_rows = con.execute(
        "SELECT max(trade_date) FROM daily_bars WHERE code = ?", [code]
    ).fetchall()
    prior = prior_rows[0][0]
    if prior:
        begin = max(START_DATE, prior - timedelta(days=10))
    else:
        begin = max(START_DATE, row.ipo_date or START_DATE)
    end = date.today()
    if begin > end:
        return 0, "no_history"
    rs = bs.query_history_k_data_plus(
        code, FIELDS, start_date=begin.isoformat(), end_date=end.isoformat(),
        frequency="d", adjustflag="2"
    )
    if getattr(rs, "error_code", "1") != "0":
        raise RuntimeError(f"历史行情查询失败: {getattr(rs, 'error_msg', '')}")
    rows = []
    while rs.next():
        values = rs.get_row_data()
        rows.append(values)
    if rows:
        frame = pd.DataFrame(rows, columns=rs.fields)
        frame = frame.rename(columns={
            "date": "trade_date", "turn": "turnover_rate", "pctChg": "pct_change"
        })
        frame["code"] = code
        frame["trade_date"] = pd.to_datetime(frame["trade_date"], errors="coerce").dt.date
        for col in ("open", "high", "low", "close", "volume", "amount", "turnover_rate", "pct_change"):
            frame[col] = pd.to_numeric(frame[col], errors="coerce")
        frame = frame.dropna(subset=["trade_date", "close"])
        frame["source"] = "BaoStock"
        frame["updated_at"] = datetime.utcnow()
        frame = frame[[
            "code", "trade_date", "open", "high", "low", "close", "volume",
            "amount", "turnover_rate", "pct_change", "source", "updated_at"
        ]]
        con.register("incoming_bars", frame)
        con.execute("INSERT OR REPLACE INTO daily_bars SELECT * FROM incoming_bars")
        con.unregister("incoming_bars")
    latest_rows = con.execute(
        "SELECT max(trade_date) FROM daily_bars WHERE code = ?", [code]
    ).fetchall()
    latest = latest_rows[0][0]
    con.execute("""
        INSERT OR REPLACE INTO sync_state
        VALUES (?, ?, ?, ?, ?, ?)
    """, [code, name, row.ipo_date, latest, datetime.utcnow(), "ok" if latest else "empty"])
    return len(rows), "ok" if rows else "empty"



def fetch_valuation(bs, con, row):
    """Collect daily valuation snapshots using the BaoStock method audited in stock-data-share."""
    code = row.code
    fields = "date,code,close,peTTM,pbMRQ,psTTM,pcfNcfTTM,turn,tradestatus,isST"
    prior_rows = con.execute(
        "SELECT max(trade_date) FROM valuation_daily WHERE code = ?", [code]
    ).fetchall()
    prior = prior_rows[0][0]
    if prior:
        begin = max(START_DATE, prior - timedelta(days=10))
    else:
        begin = START_DATE if row.ipo_date is None or pd.isna(row.ipo_date) else max(START_DATE, row.ipo_date)
    rs = bs.query_history_k_data_plus(
        code, fields, start_date=begin.isoformat(), end_date=date.today().isoformat(),
        frequency="d", adjustflag="3"
    )
    if getattr(rs, "error_code", "1") != "0":
        raise RuntimeError(f"BaoStock估值查询失败: {getattr(rs, 'error_msg', '')}")
    rows = []
    while rs.next():
        rows.append(rs.get_row_data())
    if not rows:
        return 0
    frame = pd.DataFrame(rows, columns=rs.fields).rename(columns={
        "date": "trade_date", "peTTM": "pe_ttm", "pbMRQ": "pb_mrq",
        "psTTM": "ps_ttm", "pcfNcfTTM": "pcf_ncf_ttm",
        "turn": "turnover_rate", "tradestatus": "trade_status", "isST": "is_st"
    })
    frame["code"] = code
    frame["trade_date"] = pd.to_datetime(frame["trade_date"], errors="coerce").dt.date
    for col in ("close", "pe_ttm", "pb_mrq", "ps_ttm", "pcf_ncf_ttm", "turnover_rate"):
        frame[col] = pd.to_numeric(frame[col], errors="coerce")
    frame["source"] = "BaoStock"
    frame["updated_at"] = datetime.utcnow()
    frame = frame.dropna(subset=["trade_date"])
    frame = frame[["code", "trade_date", "close", "pe_ttm", "pb_mrq", "ps_ttm",
                   "pcf_ncf_ttm", "turnover_rate", "trade_status", "is_st",
                   "source", "updated_at"]]
    con.register("incoming_valuation", frame)
    con.execute("INSERT OR REPLACE INTO valuation_daily SELECT * FROM incoming_valuation")
    con.unregister("incoming_valuation")
    return len(frame)

def write_status(con, started, attempted, succeeded, failed, total_symbols, errors):
    stats = con.execute("""
        SELECT count(*) AS rows, count(DISTINCT code) AS symbols,
               min(trade_date) AS first_date, max(trade_date) AS last_date
        FROM daily_bars
    """).fetchall()[0]
    valuation_stats = con.execute(
        "SELECT count(*), count(DISTINCT code) FROM valuation_daily"
    ).fetchall()[0]
    payload = {
        "updated_at_utc": datetime.utcnow().isoformat(timespec="seconds") + "Z",
        "database": "DuckDB",
        "storage": "GitHub Actions cache (free, evictable; not a permanent backup)",
        "provider": "BaoStock",
        "adjustment": "前复权(adjustflag=2)，用于技术指标；回测需另行处理复权与时点偏差",
        "universe": "沪深主板 + 创业板；以BaoStock证券列表为准，历史退市证券是否完整取决于源端返回",
        "bootstrap_start": START_DATE.isoformat(),
        "total_universe_symbols": total_symbols,
        "attempted_this_run": attempted,
        "succeeded_this_run": succeeded,
        "failed_this_run": failed,
        "bar_rows": int(stats[0]),
        "covered_symbols": int(stats[1]),
        "valuation_rows": int(valuation_stats[0]),
        "valuation_covered_symbols": int(valuation_stats[1]),
        "valuation_fields": ["pe_ttm", "pb_mrq", "ps_ttm", "pcf_ncf_ttm", "turnover_rate", "trade_status", "is_st"],
        "first_trade_date": str(stats[2]) if stats[2] else None,
        "last_trade_date": str(stats[3]) if stats[3] else None,
        "elapsed_seconds": round(time.monotonic() - started, 1),
        "errors_sample": errors[:10],
    }
    STATUS_PATH.write_text(json.dumps(payload, ensure_ascii=False, indent=2), encoding="utf-8")
    logging.info("DATABASE_STATUS %s", json.dumps(payload, ensure_ascii=False))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--max-symbols", type=int, default=100)
    args = parser.parse_args()
    started = time.monotonic()
    con = connect()
    import baostock as bs
    socket.setdefaulttimeout(20)
    login = bs.login()
    if getattr(login, "error_code", "1") != "0":
        raise RuntimeError(f"BaoStock登录失败: {getattr(login, 'error_msg', '')}")
    attempted = succeeded = failed = 0
    valuation_succeeded = valuation_failed = 0
    errors = []
    try:
        universe = get_universe(bs)
        batch = select_batch(con, universe, args.max_symbols)
        logging.info("Universe %d symbols; processing %d this run", len(universe), len(batch))
        for row in batch:
            attempted += 1
            try:
                bars, status = fetch_one(bs, con, row)
                succeeded += 1
                try:
                    vrows = fetch_valuation(bs, con, row)
                    valuation_succeeded += 1
                    logging.info("%s %s: %d valuation rows", row.code, row.code_name, vrows)
                except Exception as vex:
                    valuation_failed += 1
                    errors.append(f"{row.code} valuation: {str(vex)[:150]}")
                    logging.warning("Valuation skipped %s: %s", row.code, vex)
                logging.info("%s %s: %d bars (%s)", row.code, row.code_name, bars, status)
            except Exception as exc:
                failed += 1
                message = str(exc)[:150]
                errors.append(f"{row.code}: {message}")
                prior = con.execute(
                    "SELECT max(trade_date) FROM daily_bars WHERE code = ?", [row.code]
                ).fetchone()[0]
                con.execute(
                    "INSERT OR REPLACE INTO sync_state VALUES (?, ?, ?, ?, ?, ?)",
                    [row.code, row.code_name, row.ipo_date, prior, datetime.utcnow(), "error: " + message]
                )
                logging.warning("Skip %s: %s", row.code, exc)
            if attempted % 10 == 0:
                con.execute("CHECKPOINT")
                logging.info(
                    "Progress %d/%d; bars_ok=%d bars_failed=%d valuation_ok=%d valuation_failed=%d",
                    attempted, len(batch), succeeded, failed, valuation_succeeded, valuation_failed
                )
                write_status(con, started, attempted, succeeded, failed, len(universe), errors)
                time.sleep(0.15)
        con.execute("CHECKPOINT")
        write_status(con, started, attempted, succeeded, failed, len(universe), errors)
        if attempted and succeeded == 0:
            raise RuntimeError("本次所有证券历史数据均获取失败")
    finally:
        try:
            bs.logout()
        except Exception:
            pass
        con.close()


if __name__ == "__main__":
    main()
