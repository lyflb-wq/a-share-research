#!/usr/bin/env python3
"""One-security pilot for point-in-time A-share financial statement ingestion."""
from __future__ import annotations

import argparse
import json
from datetime import datetime, timezone
from pathlib import Path

import duckdb

from financial_data import (
    fetch_akshare_financial_records,
    normalize_financial_records,
    upsert_financial_records,
    record_financial_audit,
)

ROOT = Path(__file__).resolve().parents[1]


def main() -> int:
    parser = argparse.ArgumentParser()
    parser.add_argument("--code", default="000001", help="six-digit A-share code")
    parser.add_argument("--db-path", default=str(ROOT / "data/financial_db/ashare_financial.duckdb"))
    args = parser.parse_args()
    db_path = Path(args.db_path).expanduser().resolve()
    db_path.parent.mkdir(parents=True, exist_ok=True)
    collected_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
    raw, fetch_errors = fetch_akshare_financial_records(args.code)
    normalized, rejected = normalize_financial_records(
        raw, source="AKShare/Eastmoney", collected_at=collected_at
    )
    con = duckdb.connect(str(db_path))
    try:
        saved = upsert_financial_records(con, normalized)
        record_financial_audit(
            con, "AKShare/Eastmoney", collected_at, saved, rejected, fetch_errors
        )
        counts = con.execute("""
            SELECT statement_type, COUNT(*) AS rows,
                   MIN(report_date) AS earliest_report,
                   MAX(report_date) AS latest_report,
                   MAX(published_at) AS latest_publication
            FROM financial_reports WHERE code = ?
            GROUP BY statement_type ORDER BY statement_type
        """, [str(args.code).zfill(6)]).fetchall()
    finally:
        con.close()
    status = {
        "code": str(args.code).zfill(6),
        "source": "AKShare/Eastmoney",
        "collected_at": collected_at,
        "raw_rows": len(raw),
        "saved_rows": saved,
        "rejected_rows": len(rejected),
        "fetch_errors": fetch_errors,
        "statement_coverage": [
            {"statement_type": x[0], "rows": x[1], "earliest_report": str(x[2]),
             "latest_report": str(x[3]), "latest_publication": str(x[4])}
            for x in counts
        ],
        "database": str(db_path),
        "status": "success" if saved and not fetch_errors and not rejected else (
            "partial" if saved else "failed"
        ),
    }
    print(json.dumps(status, ensure_ascii=False, indent=2))
    status_path = db_path.parent / "financial-pilot-status.json"
    status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2), encoding="utf-8")
    return 0 if saved else 2


if __name__ == "__main__":
    raise SystemExit(main())
