import duckdb

from src.financial_data import normalize_financial_records, ensure_financial_schema, upsert_financial_records


def test_normalize_preserves_report_period_and_publication_date_separately():
    rows, rejected = normalize_financial_records([{
        "证券代码": "000001", "报告期": "2026-09-30", "公告日期": "2026-10-28",
        "报表类型": "资产负债表", "应收账款": 123.4, "url": "https://example.test/report.pdf"
    }], "CNINFO-adapter", "2026-12-01T08:00:00+00:00")
    assert not rejected
    assert rows[0]["report_date"] == "2026-09-30"
    assert rows[0]["published_at"] == "2026-10-28"
    assert '"应收账款": 123.4' in rows[0]["raw_payload_json"]
    assert rows[0]["source_url"] == "https://example.test/report.pdf"


def test_invalid_or_incomplete_rows_are_quarantined_not_filled_with_zero():
    rows, rejected = normalize_financial_records([
        {"证券代码": "000001", "报告期": "2026-09-30", "报表类型": "利润表"}
    ], "test")
    assert rows == []
    assert len(rejected) == 1
    assert "published_at" in rejected[0]["reason"]


def test_duckdb_upsert_is_idempotent_and_preserves_multiple_statement_types():
    rows, rejected = normalize_financial_records([
        {"code": "000001", "report_date": "2026-09-30", "announce_date": "2026-10-28",
         "report_type": "Income", "营业收入": 100},
        {"code": "000001", "report_date": "2026-09-30", "announce_date": "2026-10-28",
         "report_type": "Balance", "总资产": 200},
    ], "test-provider", "2026-12-01T08:00:00+00:00")
    assert not rejected
    con = duckdb.connect(":memory:")
    ensure_financial_schema(con)
    assert upsert_financial_records(con, rows) == 2
    assert upsert_financial_records(con, rows) == 2
    assert con.execute("select count(*) from financial_reports").fetchone()[0] == 2
    con.close()


def test_akshare_adapter_calls_all_three_statements_and_keeps_raw_columns():
    import pandas as pd
    from types import SimpleNamespace
    from src.financial_data import fetch_akshare_financial_records

    calls = []
    def endpoint(symbol):
        calls.append(symbol)
        return pd.DataFrame([{
            "REPORT_DATE": "2026-09-30", "NOTICE_DATE": "2026-10-28",
            "metric_original_name": 123
        }])
    fake = SimpleNamespace(
        stock_balance_sheet_by_report_em=endpoint,
        stock_profit_sheet_by_report_em=endpoint,
        stock_cash_flow_sheet_by_report_em=endpoint,
    )
    records, errors = fetch_akshare_financial_records("000001", fake)
    assert calls == ["SZ000001"] * 3
    assert errors == []
    assert len(records) == 3
    assert {r["statement_type"] for r in records} == {"资产负债表", "利润表", "现金流量表"}
    assert all(r["metric_original_name"] == 123 for r in records)
