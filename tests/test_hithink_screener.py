from datetime import date

from src.hithink_screener import (
    flatten_indicators,
    is_mainboard,
    latest_report_period,
    percentile,
    score_stock,
)


def test_mainboard_universe():
    assert is_mainboard("600519.SH")
    assert is_mainboard("000001.SZ")
    assert is_mainboard("002594.SZ")
    assert not is_mainboard("300750.SZ")
    assert not is_mainboard("688981.SH")
    assert not is_mainboard("920001.BJ")


def test_latest_report_period():
    assert latest_report_period(date(2026, 12, 14)) == "2026-3"
    assert latest_report_period(date(2026, 9, 10)) == "2026-2"
    assert latest_report_period(date(2026, 6, 10)) == "2026-1"
    assert latest_report_period(date(2026, 4, 10)) == "2025-4"
    assert latest_report_period(date(2026, 1, 10)) == "2025-3"


def test_percentile_preserves_direction():
    values = [10.0, 20.0, 30.0]
    assert percentile(values, 30.0) == 100
    assert percentile(values, 30.0, higher_is_better=False) == 0


def test_flatten_indicators_keeps_null():
    payload = {"abilities": [{"ability": "growth", "indicators": [
        {"index_id": "operating_income_yoy_growth_ratio", "value": "12.5"},
        {"index_id": "net_profit_yoy_growth_ratio", "value": None},
    ]}]}
    result = flatten_indicators(payload)
    assert result["operating_income_yoy_growth_ratio"] == 12.5
    assert result["net_profit_yoy_growth_ratio"] is None


def test_score_coverage_does_not_fill_missing_dimensions():
    row = {
        "technical": {},
        "financial": {},
        "valuation": {"pe_ttm": 12, "pb_mrq": 1.2},
        "activity": {},
    }
    score_stock(row, {"pe": [10, 12, 20], "pb": [1, 1.2, 2]})
    assert row["score"] is not None
    assert row["score_coverage_pct"] == 20
    assert row["factor_scores"]["financial_quality"] is None
    assert row["factor_scores"]["price_trend"] is None
