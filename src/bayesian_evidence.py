#!/usr/bin/env python3
"""Auditable Bayesian evidence updates for investment hypotheses.

This module is deliberately separate from stock scoring and trading rules.
Likelihood ratios must be supplied explicitly; the module does not invent
confidence values from prose or turn a posterior into a buy/sell instruction.
"""
from __future__ import annotations

import json
import math
from dataclasses import asdict, dataclass
from datetime import datetime, timezone
from pathlib import Path
from typing import Iterable, Literal

Direction = Literal["supports", "opposes", "neutral"]
EvidenceKind = Literal["fact", "inference", "hypothesis"]


@dataclass(frozen=True)
class Evidence:
    evidence_id: str
    hypothesis_id: str
    observed_at: str
    family: str
    independence_group: str
    kind: EvidenceKind
    direction: Direction
    likelihood_ratio: float
    statement: str
    source: str

    def validate(self) -> None:
        required = (self.evidence_id, self.hypothesis_id, self.observed_at,
                    self.family, self.independence_group, self.statement, self.source)
        if any(not str(value).strip() for value in required):
            raise ValueError("evidence identifiers, date, family, group, statement and source are required")
        try:
            datetime.fromisoformat(self.observed_at.replace("Z", "+00:00"))
        except ValueError as exc:
            raise ValueError("observed_at must be an ISO-8601 date or timestamp") from exc
        if self.kind not in ("fact", "inference", "hypothesis"):
            raise ValueError("kind must be fact, inference, or hypothesis")
        if self.direction not in ("supports", "opposes", "neutral"):
            raise ValueError("direction must be supports, opposes, or neutral")
        if not math.isfinite(self.likelihood_ratio) or self.likelihood_ratio < 1.0 or self.likelihood_ratio > 100.0:
            raise ValueError("likelihood_ratio must be finite and between 1 and 100")
        if self.direction == "neutral" and self.likelihood_ratio != 1.0:
            raise ValueError("neutral evidence must use likelihood_ratio=1")


@dataclass(frozen=True)
class EvidenceLedger:
    hypothesis_id: str
    prior_probability: float
    evidence: tuple[Evidence, ...] = ()

    def __post_init__(self) -> None:
        if not self.hypothesis_id.strip():
            raise ValueError("hypothesis_id is required")
        if not 0.0 < self.prior_probability < 1.0:
            raise ValueError("prior_probability must be strictly between 0 and 1")
        seen: set[str] = set()
        for item in self.evidence:
            item.validate()
            if item.hypothesis_id != self.hypothesis_id:
                raise ValueError("all evidence must refer to the ledger hypothesis")
            if item.evidence_id in seen:
                raise ValueError(f"duplicate evidence_id: {item.evidence_id}")
            seen.add(item.evidence_id)

    def add(self, item: Evidence) -> "EvidenceLedger":
        """Return a new ledger; existing evidence records are never modified."""
        item.validate()
        if item.hypothesis_id != self.hypothesis_id:
            raise ValueError("evidence hypothesis_id does not match ledger")
        if any(old.evidence_id == item.evidence_id for old in self.evidence):
            raise ValueError(f"duplicate evidence_id: {item.evidence_id}")
        return EvidenceLedger(self.hypothesis_id, self.prior_probability, self.evidence + (item,))

    def calculate(self) -> dict:
        """Calculate posterior odds, counting only the strongest item per dependence group.

        Hypothesis-kind entries are retained in the audit trail but do not update
        the posterior. Fact and inference entries are eligible; their LR is an
        explicit analyst input, not a calibrated model output.
        """
        eligible = [item for item in self.evidence
                    if item.kind in ("fact", "inference") and item.direction != "neutral"]
        grouped: dict[str, list[Evidence]] = {}
        for item in eligible:
            grouped.setdefault(item.independence_group, []).append(item)
        by_group: dict[str, Evidence] = {}
        for group, items in grouped.items():
            directions = {item.direction for item in items}
            if len(directions) > 1:
                raise ValueError(
                    f"conflicting directions in independence_group {group!r}; "
                    "split genuinely independent evidence or resolve the event before updating"
                )
            by_group[group] = max(items, key=lambda item: math.log(item.likelihood_ratio))

        prior_log_odds = math.log(self.prior_probability / (1.0 - self.prior_probability))
        contributions = []
        total_log_lr = 0.0
        for group, item in sorted(by_group.items()):
            signed_log_lr = math.log(item.likelihood_ratio)
            if item.direction == "opposes":
                signed_log_lr = -signed_log_lr
            total_log_lr += signed_log_lr
            contributions.append({
                "independence_group": group,
                "selected_evidence_id": item.evidence_id,
                "kind": item.kind,
                "direction": item.direction,
                "likelihood_ratio": item.likelihood_ratio,
                "signed_log_likelihood_ratio": signed_log_lr,
            })
        posterior_log_odds = prior_log_odds + total_log_lr
        # Stable logistic transform.
        if posterior_log_odds >= 0:
            posterior = 1.0 / (1.0 + math.exp(-min(posterior_log_odds, 700)))
        else:
            exp_value = math.exp(max(posterior_log_odds, -700))
            posterior = exp_value / (1.0 + exp_value)
        return {
            "hypothesis_id": self.hypothesis_id,
            "prior_probability": self.prior_probability,
            "posterior_probability": posterior,
            "prior_log_odds": prior_log_odds,
            "posterior_log_odds": posterior_log_odds,
            "eligible_evidence_count": len(eligible),
            "independent_groups_counted": len(contributions),
            "excluded_hypothesis_count": sum(item.kind == "hypothesis" for item in self.evidence),
            "excluded_neutral_count": sum(item.direction == "neutral" for item in self.evidence),
            "contributions": contributions,
            "evidence_ids": [item.evidence_id for item in self.evidence],
            "calculation_method": "prior odds × one strongest likelihood ratio per independence_group",
            "calibration_status": "analyst_assigned_likelihood_ratios_not_empirically_calibrated",
            "decision": "no_automatic_trading_decision",
        }

    def snapshot(self) -> dict:
        return {
            "created_at": datetime.now(timezone.utc).isoformat(),
            "hypothesis_id": self.hypothesis_id,
            "prior_probability": self.prior_probability,
            "evidence": [asdict(item) for item in self.evidence],
            "calculation": self.calculate(),
        }


def append_snapshot(path: str | Path, ledger: EvidenceLedger) -> dict:
    """Append a complete immutable snapshot as one JSONL record."""
    target = Path(path).expanduser()
    target.parent.mkdir(parents=True, exist_ok=True)
    record = ledger.snapshot()
    with target.open("a", encoding="utf-8") as stream:
        stream.write(json.dumps(record, ensure_ascii=False, allow_nan=False) + "\n")
    return record


def load_latest_snapshot(path: str | Path, hypothesis_id: str) -> dict | None:
    """Read the latest matching snapshot without altering the audit log."""
    target = Path(path).expanduser()
    if not target.exists():
        return None
    latest = None
    with target.open("r", encoding="utf-8") as stream:
        for line in stream:
            if not line.strip():
                continue
            record = json.loads(line)
            if record.get("hypothesis_id") == hypothesis_id:
                latest = record
    return latest
