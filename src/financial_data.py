"""Point-in-time financial filing ingestion and DuckDB storage.

This module deliberately preserves provider field names and raw payloads. It does
not silently equate similarly named accounting items across vendors/statements.
"""
from __future__ import annotations

import json
from datetime import datetime, timezone
from typing import Any, Iterable

import pandas as pd

ALIASES = {
    "code": ("code", "stock_code", "证券代码", "股票代码", "SECURITY_CODE", "STOCK_CODE"),
    "report_date": ("report_date", "REPORT_DATE", "报告期", "报告日期", "截止日期"),
    "published_at": ("published_at", "announce_date", "NOTICE_DATE", "公告日期", "披露日期", "公告时间"),
    "statement_type": ("statement_type", "report_type", "报表类型", "报告类型", "STATEMENT_TYPE"),
    "company_name": ("company_name", "证券简称", "股票简称", "SECURITY_NAME_ABBR"),
}

def _first(row: dict[str, Any], names: tuple[str, ...]) -> Any:
    for name in names:
        value = row.get(name)
        if value is not None and not (isinstance(value, float) and pd.isna(value)) and str(value).strip():
            return value
    return None

def _date(value: Any) -> str | None:
    if value is None or str(value).strip().lower() in {"", "0", "--", "-", "nan", "none", "null"}:
        return None
    parsed = pd.to_datetime(value, errors="coerce")
    if pd.isna(parsed):
        return None
    return parsed.date().isoformat()

def normalize_financial_records(
    records: Iterable[dict[str, Any]],
    source: str,
    collected_at: str | None = None,
) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """Return normalized report records and rejected rows with explicit reasons."""
    if not source or not source.strip():
        raise ValueError("source must be a non-empty provider name")
    collected = collected_at or datetime.now(timezone.utc).isoformat(timespec="seconds")
    accepted: list[dict[str, Any]] = []
    rejected: list[dict[str, Any]] = []
    for index, raw in enumerate(records):
        row = dict(raw)
        code_value = _first(row, ALIASES["code"])
        code = "".join(ch for ch in str(code_value or "") if ch.isdigit())[-6:].zfill(6)
        report_date = _date(_first(row, ALIASES["report_date"]))
        published_at = _date(_first(row, ALIASES["published_at"]))
        statement_type = _first(row, ALIASES["statement_type"])
        if len(code) != 6 or not code.strip("0") or not report_date or not published_at or not statement_type:
            rejected.append({
                "row_index": index,
                "reason": "missing_or_invalid_code_report_date_published_at_or_statement_type",
                "raw_payload": row,
            })
            continue
        accepted.append({
            "code": code,
            "company_name": str(_first(row, ALIASES["company_name"]) or ""),
            "report_date": report_date,
            "published_at": published_at,
            "statement_type": str(statement_type),
            "source": source.strip(),
            "source_url": str(row.get("source_url") or row.get("url") or ""),
            "collected_at": collected,
            # Keep every provider field exactly as received for later audited mapping.
            "raw_payload_json": json.dumps(row, ensure_ascii=False, default=str, sort_keys=True),
        })
    return accepted, rejected

def fetch_akshare_financial_records(code: str, ak_module: Any | None = None) -> tuple[list[dict[str, Any]], list[str]]:
    """Fetch the three report tables for one security through AKShare's Eastmoney adapters.

    This is a third-party data adapter, not the exchange's primary disclosure record.
    A successful empty response is kept distinct from an exception in the returned errors.
    """
    normalized_code = "".join(ch for ch in str(code) if ch.isdigit())[-6:].zfill(6)
    if len(normalized_code) != 6 or not normalized_code.strip("0"):
        raise ValueError("code must contain a valid six-digit A-share code")
    if ak_module is None:
        import akshare as ak_module
    prefix = "SH" if normalized_code.startswith(("6", "9")) else "SZ"
    symbol = prefix + normalized_code
    endpoints = (
        ("资产负债表", "stock_balance_sheet_by_report_em"),
        ("利润表", "stock_profit_sheet_by_report_em"),
        ("现金流量表", "stock_cash_flow_sheet_by_report_em"),
    )
    records: list[dict[str, Any]] = []
    errors: list[str] = []
    for statement_type, endpoint in endpoints:
        fetcher = getattr(ak_module, endpoint, None)
        if fetcher is None:
            errors.append(f"{endpoint}: unavailable_in_installed_akshare")
            continue
        try:
            frame = fetcher(symbol=symbol)
            if frame is None or frame.empty:
                errors.append(f"{endpoint}: empty_response")
                continue
            for raw in frame.to_dict(orient="records"):
                item = dict(raw)
                item["code"] = normalized_code
                item["statement_type"] = statement_type
                records.append(item)
        except Exception as exc:
            errors.append(f"{endpoint}: {type(exc).__name__}: {str(exc)[:180]}")
    return records, errors

def ensure_financial_schema(connection: Any) -> None:
    connection.execute("""
        CREATE TABLE IF NOT EXISTS financial_reports (
            code VARCHAR NOT NULL,
            company_name VARCHAR,
            report_date DATE NOT NULL,
            published_at DATE NOT NULL,
            statement_type VARCHAR NOT NULL,
            source VARCHAR NOT NULL,
            source_url VARCHAR,
            collected_at TIMESTAMP NOT NULL,
            raw_payload_json VARCHAR NOT NULL,
            PRIMARY KEY (code, report_date, published_at, statement_type, source)
        )
    """)
    connection.execute("""
        CREATE TABLE IF NOT EXISTS financial_ingest_audit (
            audit_id BIGINT PRIMARY KEY,
            source VARCHAR NOT NULL,
            collected_at TIMESTAMP NOT NULL,
            accepted_rows INTEGER NOT NULL,
            rejected_rows INTEGER NOT NULL,
            rejection_json VARCHAR NOT NULL
        )
    """)

def upsert_financial_records(connection: Any, records: list[dict[str, Any]]) -> int:
    """Idempotently store normalized filings; returns the number of input rows."""
    ensure_financial_schema(connection)
    if not records:
        return 0
    frame = pd.DataFrame(records)
    frame["report_date"] = pd.to_datetime(frame["report_date"]).dt.date
    frame["published_at"] = pd.to_datetime(frame["published_at"]).dt.date
    frame["collected_at"] = pd.to_datetime(frame["collected_at"], utc=True).dt.tz_localize(None)
    connection.register("_incoming_financial_reports", frame)
    connection.execute("""
        INSERT OR REPLACE INTO financial_reports
        SELECT code, company_name, report_date, published_at, statement_type,
               source, source_url, collected_at, raw_payload_json
        FROM _incoming_financial_reports
    """)
    connection.unregister("_incoming_financial_reports")
    return len(records)

def record_financial_audit(
    connection: Any,
    source: str,
    collected_at: str,
    accepted_rows: int,
    rejected_rows: list[dict[str, Any]],
    fetch_errors: list[str] | None = None,
) -> None:
    """Persist rejected rows and upstream failures for operational review."""
    ensure_financial_schema(connection)
    next_id = connection.execute(
        "SELECT COALESCE(MAX(audit_id), 0) + 1 FROM financial_ingest_audit"
    ).fetchone()[0]
    payload = {"rejected_rows": rejected_rows, "fetch_errors": fetch_errors or []}
    connection.execute(
        """INSERT INTO financial_ingest_audit
           VALUES (?, ?, ?, ?, ?, ?)""",
        [next_id, source, pd.to_datetime(collected_at, utc=True).tz_localize(None).to_pydatetime(),
         int(accepted_rows), len(rejected_rows), json.dumps(payload, ensure_ascii=False, default=str)],
    )
