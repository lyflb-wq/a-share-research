#!/usr/bin/env python3
"""Build a deterministic, provider-neutral AI research pack. No network/API calls."""
from __future__ import annotations
import argparse, hashlib, json
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

ROOT = Path(__file__).resolve().parents[1]
WATCH_STATES = {"突破临界观察", "趋势回撤观察", "趋势修复观察"}
CANDIDATE_FIELDS = (
    "code","name","state","score","research_thesis","reasons","risks","current_price",
    "pct_change","r5","r20","r60","r120","trend_score","momentum_score","volume_score",
    "risk_score","location_score","trend_assessment","momentum_assessment","volume_assessment",
    "ma20","ma60","ma120","recent_high_20d","high_60d","watch_trigger_price",
    "pullback_zone_low","pullback_zone_high","invalidation_price","atr_pct","volume_ratio",
    "distance_60d_high","pe_ttm","pb_mrq","ps_ttm","pcf_ncf_ttm","valuation_date",
    "sector_evidence","fund_flow_evidence","catalyst_evidence","fundamental_evidence",
    "valuation_interpretation","market_regime","market_score","as_of",
)

def _pick(source: dict[str, Any], fields: tuple[str, ...]) -> dict[str, Any]:
    return {key: source.get(key) for key in fields if key in source}

def _number(value: Any) -> float:
    try:
        return float(value)
    except (TypeError, ValueError):
        return float("-inf")

def build_pack(data: dict[str, Any]) -> dict[str, Any]:
    if data.get("status") != "ok":
        raise ValueError("latest.json status is not ok; refusing to build a research pack")
    market, coverage = data.get("market") or {}, data.get("coverage") or {}
    candidates = data.get("candidates") or []
    selected = [_pick(row, CANDIDATE_FIELDS) for row in candidates
                if row.get("state") in WATCH_STATES and _number(row.get("score")) >= 60]
    selected.sort(key=lambda row: (-_number(row.get("score")), str(row.get("code", ""))))
    industries, indices = data.get("industries") or {}, data.get("indices") or {}
    pack = {
        "schema_version": "1.0",
        "generated_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "scan_as_of": data.get("updated_at"),
        "scan_status": data.get("status"),
        "market": _pick(market, ("regime","breadth","up_ratio","down_ratio","up_count","down_count",
            "flat_count","limit_up_proxy","limit_down_proxy","market_score","attack_assessment",
            "total_turnover_yuan","style","universe","data_gaps","spot_source","spot_as_of")),
        "coverage": _pick(coverage, ("eligible_after_filters","analyzed","selection","database",
            "valuation","valuation_covered_eligible","database_covered_eligible",
            "live_fallback_analyzed","not_yet_covered","amount_estimated","partial")),
        "indices": indices,
        "industry_leaders": industries.get("leaders") or [],
        "industry_laggards": industries.get("laggards") or [],
        "candidate_count_in_scan": len(candidates),
        "research_candidate_count": len(selected),
        "candidates": selected,
        "data_integrity": {
            "quantitative_values_are_read_only": True,
            "field_level_source_urls_available": False,
            "instruction": ("Scanner output currently does not provide field-level source URLs and "
                "publication timestamps for every candidate field. Treat numeric and narrative "
                "fields as screening evidence, not independently verified facts. Do not invent "
                "provenance; identify what requires primary-source verification."),
            "unknown_values_must_remain_null": True,
            "do_not_change_quantitative_scores": True,
        },
        "ai_task": {
            "holding_horizon": "3–12 weeks",
            "purpose": "research, verification planning, and risk challenge; not trade execution",
            "required_sections": ["market regime and risk appetite","candidate thesis and timing",
                "evidence quality and missing primary sources","industry and policy transmission mechanism",
                "fundamental and valuation risks","capital/price confirmation and contrary evidence",
                "bear case and thesis invalidation","facts to verify next"],
            "output_rule": ("Separate verified facts, scanner-derived observations, hypotheses, and unknowns. "
                "Do not fabricate financial figures, prices, source links, dates, or probabilities. "
                "Do not issue buy/sell orders or modify scanner scores."),
        },
    }
    fingerprint_payload = {key: value for key, value in pack.items() if key != "generated_at"}
    canonical = json.dumps(fingerprint_payload, ensure_ascii=False, sort_keys=True, separators=(",", ":"))
    pack["evidence_fingerprint"] = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
    return pack

def render_markdown(pack: dict[str, Any]) -> str:
    market, coverage = pack["market"], pack["coverage"]
    lines = ["# A股 AI 研究任务包", "",
        f"- 扫描时间：{pack.get('scan_as_of') or '未知'}",
        f"- 任务包生成时间：{pack['generated_at']}",
        f"- 市场环境：{market.get('regime', '未知')} / {market.get('attack_assessment', '未知')}",
        f"- 市场评分：{market.get('market_score', '未知')}",
        f"- 上涨/下跌家数：{market.get('up_count', '未知')} / {market.get('down_count', '未知')}",
        f"- 有效分析数：{coverage.get('analyzed', '未知')}；符合筛选条件：{coverage.get('eligible_after_filters', '未知')}",
        f"- 本任务包候选数：{pack['research_candidate_count']}",
        f"- 证据指纹：{pack['evidence_fingerprint']}", "",
        "> 本文件仅由现有扫描结果生成，不调用任何 AI API。候选是研究对象，不是买入建议。",
        "> 扫描输出尚未提供逐字段原始公告链接与披露日期，AI 必须把这些项目列为待核验项。",
        "", "## 市场与行业背景", "", "### 行业涨幅靠前"]
    leaders = pack.get("industry_leaders") or []
    lines.extend([f"- {x.get('industry', '未知')}: {x.get('change_pct', '未知')}%" for x in leaders] or ["- 暂无数据"])
    lines.extend(["", "### 行业跌幅靠前"])
    laggards = pack.get("industry_laggards") or []
    lines.extend([f"- {x.get('industry', '未知')}: {x.get('change_pct', '未知')}%" for x in laggards] or ["- 暂无数据"])
    lines.extend(["", "## 候选研究清单", ""])
    if not pack["candidates"]:
        lines.append("本轮没有达到当前技术观察条件的候选；不为凑数补充股票。")
    for row in pack["candidates"]:
        lines.extend([
            f"### {row.get('name', '未知')}（{row.get('code', '未知')}）",
            f"- 状态/优先级：{row.get('state', '未知')} / {row.get('score', '未知')}",
            f"- 扫描判断：{row.get('research_thesis') or '未知'}",
            f"- 主要技术观察：现价 {row.get('current_price')}；5/20/60日收益 {row.get('r5')} / {row.get('r20')} / {row.get('r60')}；20/60日均线 {row.get('ma20')} / {row.get('ma60')}",
            f"- 观察价位：突破 {row.get('watch_trigger_price')}；回撤区间 {row.get('pullback_zone_low')}–{row.get('pullback_zone_high')}；逻辑失效参考 {row.get('invalidation_price')}",
            f"- 风险：{row.get('risks') or '扫描器未标记；仍需核验'}",
            f"- 行业/资金/事件/财务证据：{row.get('sector_evidence')} / {row.get('fund_flow_evidence')} / {row.get('catalyst_evidence')} / {row.get('fundamental_evidence')}",
            f"- 估值：PE {row.get('pe_ttm')}；PB {row.get('pb_mrq')}；PS {row.get('ps_ttm')}；估值日期 {row.get('valuation_date')}",
            "- 来源核验状态：扫描字段缺少逐字段原始来源链接；不得将其表述为已由公告独立核实。", ""])
    lines.extend(["## 给 AI 的研究指令", "",
        "请按市场环境、产业链/政策传导、公司基本面、估值、资金与价格确认、反方论证逐项研究。",
        "明确区分：已核实事实、扫描器观察、分析假设、未知事项。为关键事实提供可追溯的一手来源、披露日期和原文链接；无法核实时明确标注。",
        "逐只给出：投资逻辑、3–12周催化机制、反向证据、主要风险、逻辑失效条件、下一步必须核验的材料。",
        "不得编造数据、来源、日期、目标价或上涨概率；不得修改量化评分；不得生成自动交易指令。", ""])
    return "\n".join(lines)

def write_pack(input_path: Path, json_path: Path, markdown_path: Path) -> dict[str, Any]:
    data = json.loads(input_path.read_text(encoding="utf-8"))
    pack = build_pack(data)
    json_path.parent.mkdir(parents=True, exist_ok=True)
    markdown_path.parent.mkdir(parents=True, exist_ok=True)
    json_path.write_text(json.dumps(pack, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    markdown_path.write_text(render_markdown(pack), encoding="utf-8")
    return pack

def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--input", type=Path, default=ROOT / "site/data/latest.json")
    parser.add_argument("--json-out", type=Path, default=ROOT / "site/data/ai_research_pack.json")
    parser.add_argument("--markdown-out", type=Path, default=ROOT / "site/data/ai_research_pack.md")
    args = parser.parse_args()
    pack = write_pack(args.input, args.json_out, args.markdown_out)
    print(f"AI research pack generated: {pack['research_candidate_count']} candidates; "
          f"fingerprint={pack['evidence_fingerprint']}; no API calls made.")

if __name__ == "__main__":
    main()
