"""Evidence coverage model for explainable A-share research."""
from __future__ import annotations
from datetime import datetime, timezone
from typing import Any

CATEGORIES = {
    "market": {"label": "市场环境", "required": ["market_regime", "market_breadth", "market_turnover"]},
    "technical": {"label": "技术结构", "required": ["price_history", "trend", "momentum", "volume", "risk_levels"]},
    "sector": {"label": "行业景气", "required": ["sector_classification", "industry_relative_strength", "industry_supply_demand"]},
    "fundamental": {"label": "公司基本面", "required": ["latest_financials", "profit_quality", "cash_flow", "earnings_revision"]},
    "valuation": {"label": "估值水平", "required": ["valuation_snapshot", "industry_percentile", "historical_percentile"]},
    "capital": {"label": "资金行为", "required": ["turnover_history", "northbound_or_institutional_flow", "margin_balance"]},
    "catalyst": {"label": "政策与事件", "required": ["official_announcements", "policy_or_order_evidence", "event_timeline"]},
}

def build_evidence_scorecard(available: dict[str, Any] | None = None,
                             sources: dict[str, Any] | None = None,
                             as_of: str | None = None) -> dict[str, Any]:
    """Only explicit True counts as present; missing is unknown, not zero."""
    available = available or {}
    sources = sources or {}
    categories = {}
    total_required = total_present = 0
    for key, spec in CATEGORIES.items():
        required = spec["required"]
        present = [field for field in required if available.get(field) is True]
        missing = [field for field in required if field not in present]
        total_required += len(required)
        total_present += len(present)
        source_meta = sources.get(key) or {}
        categories[key] = {
            "label": spec["label"],
            "status": "complete" if not missing else ("partial" if present else "missing"),
            "present": present, "missing": missing,
            "coverage": round(len(present) / len(required), 4),
            "source": source_meta.get("name"), "source_url": source_meta.get("url"),
            "published_at": source_meta.get("published_at"),
            "collected_at": source_meta.get("collected_at"),
            "data_date": source_meta.get("data_date"),
        }
    return {
        "schema_version": 1,
        "as_of": as_of or datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "coverage": round(total_present / total_required, 4) if total_required else 0.0,
        "present_count": total_present, "required_count": total_required,
        "categories": categories,
        "interpretation": "证据覆盖率仅表示资料完整程度，不代表上涨概率、收益预期或推荐等级。",
    }
