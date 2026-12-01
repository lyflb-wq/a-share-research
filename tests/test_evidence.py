from src.evidence import build_evidence_scorecard, CATEGORIES

def test_empty_evidence_is_missing_not_zero_signal():
    card = build_evidence_scorecard({})
    assert card["present_count"] == 0
    assert card["coverage"] == 0
    assert card["categories"]["fundamental"]["status"] == "missing"

def test_only_explicit_true_counts_as_evidence():
    card = build_evidence_scorecard({"price_history": True, "trend": 1, "momentum": "yes", "volume": False})
    tech = card["categories"]["technical"]
    assert tech["present"] == ["price_history"]
    assert tech["status"] == "partial"
    assert "risk_levels" in tech["missing"]

def test_source_provenance_is_preserved():
    card = build_evidence_scorecard(
        {"latest_financials": True},
        {"fundamental": {"name": "exchange filing", "url": "https://example.com",
                         "published_at": "2026-10-30", "collected_at": "2026-12-01T09:00:00+08:00",
                         "data_date": "2026-09-30"}},
    )
    item = card["categories"]["fundamental"]
    assert item["source"] == "exchange filing"
    assert item["data_date"] == "2026-09-30"
    assert item["status"] == "partial"

def test_category_schema_has_required_fields():
    assert set(CATEGORIES) == {"market", "technical", "sector", "fundamental", "valuation", "capital", "catalyst"}
