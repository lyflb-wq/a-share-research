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
    rejection_reasons: dict[str, int] = {}
    for item in rejected:
        reason = str(item.get("reason", "unknown"))
        rejection_reasons[reason] = rejection_reasons.get(reason, 0) + 1

    statement_counts: dict[str, int] = {}
    for item in normalized:
        key = item["statement_type"]
        statement_counts[key] = statement_counts.get(key, 0) + 1

    # Expose provider field names without flattening or silently remapping them.
    provider_field_names = sorted({key for item in raw for key in item.keys()})
    status = {
        "code": str(args.code).zfill(6),
        "source": "AKShare/Eastmoney",
        "collected_at": collected_at,
        "raw_rows": len(raw),
        "saved_rows": saved,
        "rejected_rows": len(rejected),
        "rejection_reasons": rejection_reasons,
        "rejected_samples": [
            {"row_index": item.get("row_index"), "reason": item.get("reason"),
             "raw_fields": sorted((item.get("raw_payload") or {}).keys()),
             "raw_dates_and_ids": {k: (item.get("raw_payload") or {}).get(k) for k in
                 ("code", "SECURITY_CODE", "SECUCODE", "REPORT_DATE", "NOTICE_DATE", "REPORT_TYPE",
                  "statement_type", "SECURITY_NAME_ABBR")}}
            for item in rejected[:10]
        ],
        "fetch_errors": fetch_errors,
        "provider_field_names": provider_field_names,
        "statement_coverage": [
            {"statement_type": x[0], "rows": x[1], "earliest_report": str(x[2]),
             "latest_report": str(x[3]), "latest_publication": str(x[4])}
            for x in counts
        ],
        "accepted_rows_by_statement": statement_counts,
        "database": str(db_path),
        "status": "success" if saved and not fetch_errors and not rejected and len(statement_counts) == 3 else (
            "partial" if saved else "failed"
        ),
    }
    # Export latest filing metric candidates for field/unit verification.
    # Values remain raw until provider units are independently confirmed.
    latest_date = "2026-09-30"
    metric_candidates = {
        "资产负债表": ["TOTAL_ASSETS", "TOTAL_LIABILITIES", "TOTAL_EQUITY", "LIAB_EQUITY_BALANCE"],
        "利润表": ["OPERATE_INCOME", "OPERATE_INCOME_BALANCE", "OPERATE_INCOME_OTHER",
                   "NETPROFIT", "PARENT_NETPROFIT", "DEDUCT_PARENT_NETPROFIT"],
        "现金流量表": ["NETCASH_OPERATE", "FBNETCASH_OPERATE", "OPERATE_NETCASH_BALANCE",
                   "OPERATE_NETCASH_OTHER"],
    }
    latest_detail = []
    for item in raw:
        report_date = str(item.get("REPORT_DATE") or item.get("报告期") or "")[:10]
        if report_date != latest_date:
            continue
        statement = str(item.get("statement_type") or "")
        keys = metric_candidates.get(statement, [])
        latest_detail.append({
            "statement_type": statement,
            "code": item.get("code") or item.get("SECURITY_CODE") or item.get("SECUCODE"),
            "company_name": item.get("SECURITY_NAME_ABBR"),
            "report_date": report_date,
            "published_at": item.get("NOTICE_DATE"),
            "report_type": item.get("REPORT_TYPE"),
            "currency": item.get("CURRENCY"),
            "metric_candidates": {k: item.get(k) for k in keys if k in item},
            "provider_raw_fields": sorted(item.keys()),
        })
    detail = {
        "code": str(args.code).zfill(6),
        "source": "AKShare/Eastmoney",
        "latest_report_date_requested": latest_date,
        "provider_unit": "unverified; raw values retained without conversion",
        "candidate_rows": latest_detail,
        "rejected_rows_diagnostic": status["rejected_samples"],
    }
    detail_path = db_path.parent / "financial-pilot-detail.json"
    detail_path.write_text(json.dumps(detail, ensure_ascii=False, indent=2, default=str), encoding="utf-8")
    status["detail_export"] = str(detail_path)
    print(json.dumps(status, ensure_ascii=False, indent=2))
    status_path = db_path.parent / "financial-pilot-status.json"
    status_path.write_text(json.dumps(status, ensure_ascii=False, indent=2), encoding="utf-8")
    return 0 if saved else 2


if __name__ == "__main__":
    raise SystemExit(main())
