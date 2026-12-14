import json

import pytest

from src.bayesian_evidence import Evidence, EvidenceLedger, append_snapshot, load_latest_snapshot


def evidence(evidence_id, *, group="industry_orders", kind="fact",
            direction="supports", likelihood_ratio=2.0):
    return Evidence(
        evidence_id=evidence_id,
        hypothesis_id="H-001",
        observed_at="2026-12-14T10:00:00+08:00",
        family="industry",
        independence_group=group,
        kind=kind,
        direction=direction,
        likelihood_ratio=likelihood_ratio,
        statement=f"Evidence {evidence_id}",
        source="test fixture",
    )


def test_bayesian_update_moves_posterior_in_expected_direction():
    ledger = EvidenceLedger("H-001", 0.5).add(evidence("E-1", likelihood_ratio=3.0))
    result = ledger.calculate()
    assert result["posterior_probability"] == pytest.approx(0.75)
    assert result["independent_groups_counted"] == 1


def test_opposing_evidence_reduces_posterior():
    ledger = EvidenceLedger("H-001", 0.6).add(
        evidence("E-1", direction="opposes", likelihood_ratio=3.0)
    )
    assert ledger.calculate()["posterior_probability"] == pytest.approx(0.3333333333)


def test_same_independence_group_is_not_double_counted():
    ledger = EvidenceLedger("H-001", 0.5)
    ledger = ledger.add(evidence("E-1", group="same_news", likelihood_ratio=2.0))
    ledger = ledger.add(evidence("E-2", group="same_news", likelihood_ratio=4.0))
    result = ledger.calculate()
    assert result["independent_groups_counted"] == 1
    assert result["posterior_probability"] == pytest.approx(0.8)
    assert result["contributions"][0]["selected_evidence_id"] == "E-2"


def test_hypothesis_and_neutral_items_do_not_update_posterior():
    ledger = EvidenceLedger("H-001", 0.4)
    ledger = ledger.add(evidence("E-1", kind="hypothesis", likelihood_ratio=8.0))
    ledger = ledger.add(evidence("E-2", direction="neutral", likelihood_ratio=1.0))
    result = ledger.calculate()
    assert result["posterior_probability"] == pytest.approx(0.4)
    assert result["excluded_hypothesis_count"] == 1
    assert result["excluded_neutral_count"] == 1


def test_duplicate_evidence_id_is_rejected_and_add_is_immutable():
    original = EvidenceLedger("H-001", 0.5)
    updated = original.add(evidence("E-1"))
    assert len(original.evidence) == 0
    assert len(updated.evidence) == 1
    with pytest.raises(ValueError, match="duplicate evidence_id"):
        updated.add(evidence("E-1"))


def test_invalid_likelihood_ratio_is_rejected():
    with pytest.raises(ValueError, match="likelihood_ratio"):
        evidence("E-1", likelihood_ratio=0.8).validate()


def test_snapshot_log_is_append_only_and_loads_latest(tmp_path):
    path = tmp_path / "evidence" / "H-001.jsonl"
    first = EvidenceLedger("H-001", 0.5).add(evidence("E-1")).snapshot()
    append_snapshot(path, EvidenceLedger("H-001", 0.5).add(evidence("E-1")))
    append_snapshot(path, EvidenceLedger("H-001", 0.5).add(evidence("E-1")).add(
        evidence("E-2", group="policy", direction="opposes", likelihood_ratio=1.5)
    ))
    lines = path.read_text(encoding="utf-8").splitlines()
    assert len(lines) == 2
    assert json.loads(lines[0])["calculation"]["evidence_ids"] == ["E-1"]
    latest = load_latest_snapshot(path, "H-001")
    assert latest["calculation"]["evidence_ids"] == ["E-1", "E-2"]
    assert first["hypothesis_id"] == "H-001"


def test_snapshot_loader_returns_none_for_missing_hypothesis(tmp_path):
    path = tmp_path / "evidence.jsonl"
    append_snapshot(path, EvidenceLedger("H-001", 0.5))
    assert load_latest_snapshot(path, "H-002") is None

def test_conflicting_directions_in_same_group_are_rejected():
    ledger = EvidenceLedger("H-001", 0.5)
    ledger = ledger.add(evidence("E-1", group="same_event", direction="supports"))
    ledger = ledger.add(evidence("E-2", group="same_event", direction="opposes"))
    with pytest.raises(ValueError, match="conflicting directions"):
        ledger.calculate()
