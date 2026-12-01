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
