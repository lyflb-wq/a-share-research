#!/usr/bin/env python3
"""Build a public, read-only JSON mirror of Dashboard1 research for ChatGPT.

No network calls to market data providers and no recomputation: every payload is
read from the existing local FastAPI (loopback only) or from already published
research JSON under site/data. Local paths, Tailscale addresses and credentials
are stripped before anything is written to the public directory.
"""
from __future__ import annotations

import json
import os
import re
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from urllib.parse import urlencode
from urllib.request import ProxyHandler, build_opener

ROOT = Path(__file__).resolve().parents[1]
OUT_DIR = ROOT / "site" / "data" / "chatgpt"
API_BASE = os.environ.get("ASHARE_LOCAL_API_BASE", "http://127.0.0.1:8765").rstrip("/")
SCHEMA_VERSION = "chatgpt-export-v1"

DENY_KEYS = {
    "path", "db_path", "database_path", "log_path", "file_path", "local_path",
    "api_base", "endpoint", "tailscale", "mac_mini", "private_url", "source_url",
    "token", "secret", "password", "authorization", "credential", "api_key",
    "access_token", "private_key", "cookie", "session_id",
}
REDACT_PATTERNS = (
    re.compile(r"/Users/[^\s\"']+", re.I),
    re.compile(r"/home/[^\s\"']+", re.I),
    re.compile(r"[A-Za-z]:\\{1,2}[^\s\"']+"),
    re.compile(r"\b[a-z0-9-]+\.ts\.net\b", re.I),
    re.compile(r"https?://(?:127\.0\.0\.1|localhost)(?::\d+)?", re.I),
    re.compile(r"gh[pousr]_[A-Za-z0-9]{16,}"),
    re.compile(r"github_pat_[A-Za-z0-9_]{16,}"),
    re.compile(r"ASHARE_BACKEND_TOKEN", re.I),
)
FORBIDDEN_OUTPUT = re.compile(
    r"/Users/|\.ts\.net|ghp_|github_pat_|"
    r"127\.0\.0\.1|localhost|ASHARE_BACKEND_TOKEN",
    re.I,
)


def _clean(value: Any) -> Any:
    """Recursively remove private fields and redact private strings."""
    if isinstance(value, dict):
        out: dict[str, Any] = {}
        for key, item in value.items():
            if str(key).lower() in DENY_KEYS:
                continue
            out[str(key)] = _clean(item)
        return out
    if isinstance(value, (list, tuple)):
        return [_clean(item) for item in value]
    if isinstance(value, str):
        for pattern in REDACT_PATTERNS:
            if pattern.search(value):
                return "[redacted]"
        return value
    return value


def fetch(path: str, **params: Any) -> dict[str, Any]:
    """Read one existing local API. `path` is never written into public files."""
    url = API_BASE + path
    if params:
        url += "?" + urlencode(params)
    # Loopback reads must never go through the desktop proxy.
    opener = build_opener(ProxyHandler({}))
    with opener.open(url, timeout=60) as response:
        payload = json.loads(response.read().decode("utf-8"))
    if not isinstance(payload, dict):
        raise ValueError(f"unexpected payload for {path}")
    return payload


def _write(name: str, payload: dict[str, Any]) -> dict[str, Any]:
    text = json.dumps(_clean(payload), ensure_ascii=False, indent=2) + "\n"
    if FORBIDDEN_OUTPUT.search(text):
        raise RuntimeError(f"refusing to write {name}: private marker survived sanitisation")
    target = OUT_DIR / name
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(text, encoding="utf-8")
    return {"path": f"site/data/chatgpt/{name}", "bytes": len(text.encode("utf-8"))}


def _read_static(name: str) -> dict[str, Any]:
    path = ROOT / "site" / "data" / "research" / name
    if not path.exists():
        return {"status": "unavailable", "reason": "静态研究文件不存在"}
    data = json.loads(path.read_text(encoding="utf-8"))
    data["_data_nature"] = "static_research_package"
    return data


def build() -> dict[str, Any]:
    """Generate all public module files and return a build summary."""
    generated_at = datetime.now(timezone.utc).isoformat(timespec="seconds")

    env = fetch("/api/market/environment")
    summary = fetch("/api/opportunities/summary")
    opportunities = fetch("/api/opportunities", limit=1000)
    tracking = fetch("/api/tracking/list", limit=1000)
    priority = fetch("/api/tracking/priority/list", limit=1000)
    tracking_overview = fetch("/api/tracking/overview")
    priority_overview = fetch("/api/tracking/priority/overview")
    subjects = fetch("/api/research-flow/subjects")
    scan = fetch("/api/scan/status")
    daily = fetch("/api/daily-collection/status")
    pipeline = fetch("/api/research-pipeline/status")
    runs = fetch("/api/research-pipeline/runs", limit=8)
    # The scan task payload embeds the full candidate list; keep only run metadata.
    light_result_keys = {
        "status", "run_id", "data_cutoff", "generated_at", "config_version",
        "model_version", "market_regime", "market_environment_status", "scanned",
        "candidates", "first_pass", "insufficient_data", "opportunities",
        "processed_count", "changed_count", "as_of",
    }
    for item in runs.get("items") or []:
        result = item.get("result")
        if isinstance(result, dict):
            item["result"] = {k: v for k, v in result.items() if k in light_result_keys}

    if env.get("status") != "ok" or summary.get("status") != "ok":
        raise RuntimeError("上游市场/机会数据状态不是 ok，拒绝生成公开镜像")
    source_trade_date = str(env.get("analysis_date") or summary.get("scan_date") or "")
    if not source_trade_date:
        raise RuntimeError("无法确定源交易日，拒绝生成公开镜像")

    files: dict[str, dict[str, Any]] = {}
    written: list[dict[str, Any]] = []

    market = {
        "schema_version": SCHEMA_VERSION,
        "generated_at": generated_at,
        "source_trade_date": source_trade_date,
        "data_nature": "static_readonly_mirror",
        "market_environment": env.get("market_environment"),
        "analysis_date_basis": env.get("analysis_date_basis"),
        "breadth": env.get("breadth"),
        "turnover": env.get("turnover"),
        "trend": env.get("trend"),
        "indices": env.get("indices"),
        "industries": env.get("industries"),
        "strategy": env.get("strategy"),
        "data_gaps": env.get("data_gaps"),
        "source_generated_at": env.get("generated_at"),
        "facts_vs_inference": {
            "facts": "市场统计与指数来自正式行情库的只读接口",
            "inference": "market_environment.regime/score 与 strategy 是模型判断，不是行情事实",
            "unknown": "data_gaps 中列出的项目尚未接入，保持缺失而非填零",
        },
    }
    written.append(_write("market.json", market))
    files["market"] = {
        "relative_path": "market.json", "status": "ok", "count": len(env.get("indices") or []),
        "description": "市场环境、指数、行业与宽度统计",
    }

    # Candidates are all 019 opportunities, split by the strategy used by Dashboard1.
    by_strategy: dict[str, list[dict[str, Any]]] = {}
    labels: dict[str, str] = {}
    for row in opportunities.get("items") or []:
        strategy = str(row.get("strategy") or "unknown")
        by_strategy.setdefault(strategy, []).append(row)
        labels[strategy] = str(row.get("strategy_label") or strategy)
    chunk_size = 25
    for strategy, rows in sorted(by_strategy.items()):
        chunks = [rows[i:i + chunk_size] for i in range(0, len(rows), chunk_size)] or [[]]
        for index, chunk in enumerate(chunks, start=1):
            suffix = "" if len(chunks) == 1 else f"_{index:02d}"
            name = f"candidates_{strategy}{suffix}.json"
            payload = {
                "schema_version": SCHEMA_VERSION,
                "generated_at": generated_at,
                "source_trade_date": source_trade_date,
                "data_nature": "static_readonly_mirror",
                "strategy": strategy,
                "strategy_label": labels[strategy],
                "count": len(chunk),
                "strategy_total": len(rows),
                "part": index if len(chunks) > 1 else None,
                "part_count": len(chunks),
                "scan_run_id": summary.get("run_id"),
                "scan_date": summary.get("scan_date"),
                "scan_generated_at": summary.get("generated_at"),
                "selection_note": "包含 Dashboard1 当前机会池内该策略的全部记录，按 60 条分块，不截取排名靠前部分",
                "evidence_grades": ["FACT", "INFERENCE", "HYPOTHESIS", "UNKNOWN"],
                "items": chunk,
            }
            written.append(_write(name, payload))
            files[f"candidates_{strategy}{suffix}"] = {
                "relative_path": name, "status": "ok", "count": len(chunk),
                "description": f"{labels[strategy]}候选与研究依据（共 {len(rows)} 条，第 {index}/{len(chunks)} 块）",
            }

    opportunity_summary = {
        "schema_version": SCHEMA_VERSION,
        "generated_at": generated_at,
        "source_trade_date": source_trade_date,
        "data_nature": "static_readonly_mirror",
        "summary": summary,
        "strategy_files": [files[k]["relative_path"] for k in files if k.startswith("candidates_")],
    }
    written.append(_write("opportunities.json", opportunity_summary))
    files["opportunities"] = {
        "relative_path": "opportunities.json", "status": "ok", "count": len(opportunities.get("items") or []),
        "description": "机会发现汇总、策略分类与扫描口径",
    }

    subject_items = subjects.get("items") or []
    stock_research = {
        "schema_version": SCHEMA_VERSION,
        "generated_at": generated_at,
        "source_trade_date": source_trade_date,
        "data_nature": "static_readonly_mirror",
        "count": len(subject_items),
        "items": subject_items,
        "evidence_note": "report/snapshot 字段保留原始来源与结论；空值表示尚未研究，不补零、不推测",
    }
    written.append(_write("stock_research.json", stock_research))
    files["stock_research"] = {
        "relative_path": "stock_research.json", "status": "ok", "count": len(subject_items),
        "description": "个股研究对象、证据等级、报告与快照",
    }

    def _chunked_tracking(prefix: str, response: dict[str, Any], label: str,
                          size: int = 200) -> list[str]:
        rows = response.get("items") or []
        chunks = [rows[i:i + size] for i in range(0, len(rows), size)] or [[]]
        paths: list[str] = []
        for index, chunk in enumerate(chunks, start=1):
            name = f"{prefix}_{index:02d}.json"
            payload = {
                "schema_version": SCHEMA_VERSION,
                "generated_at": generated_at,
                "source_trade_date": source_trade_date,
                "data_nature": "static_readonly_mirror",
                "status": response.get("status"),
                "count": len(chunk),
                "total": len(rows),
                "part": index,
                "part_count": len(chunks),
                "items": chunk,
            }
            written.append(_write(name, payload))
            key = f"{prefix}_{index:02d}"
            files[key] = {
                "relative_path": name, "status": "ok", "count": len(chunk),
                "description": f"{label}（共 {len(rows)} 条，第 {index}/{len(chunks)} 块）",
            }
            paths.append(name)
        return paths

    tracking_paths = _chunked_tracking("tracking_list", tracking, "机会跟踪与历史快照")
    priority_paths = _chunked_tracking("priority_list", priority, "研究优先级队列", size=20)
    tracking_payload = {
        "schema_version": SCHEMA_VERSION,
        "generated_at": generated_at,
        "source_trade_date": source_trade_date,
        "data_nature": "static_readonly_mirror",
        "overview": tracking_overview,
        "priority_overview": priority_overview,
        "tracking_files": tracking_paths,
        "priority_files": priority_paths,
        "counts": {
            "tracking_items": len(tracking.get("items") or []),
            "priority_items": len(priority.get("items") or []),
        },
        "history_note": "tracking_list/priority_list 分块中的快照与变化字段即 Dashboard1 当前历史表现口径",
    }
    written.append(_write("tracking.json", tracking_payload))
    files["tracking"] = {
        "relative_path": "tracking.json", "status": "ok",
        "count": len(tracking.get("items") or []),
        "description": "机会跟踪总览与分块索引",
    }

    static_reports = {
        "schema_version": SCHEMA_VERSION,
        "generated_at": generated_at,
        "source_trade_date": source_trade_date,
        "data_nature": "static_research_package",
        "note": "023–026 研究包由既有报告只读转换，不是实时接口结果",
        "datasets": {name: _read_static(name) for name in (
            "manifest.json", "companies.json", "industries.json", "industry_data.json",
            "signals.json", "progress.json",
        )},
    }
    written.append(_write("research_reports.json", static_reports))
    files["research_reports"] = {
        "relative_path": "research_reports.json", "status": "ok", "count": 6,
        "description": "已有 023–026 研究成果（静态包，明确标注生成时间）",
    }

    status_payload = {
        "schema_version": SCHEMA_VERSION,
        "generated_at": generated_at,
        "source_trade_date": source_trade_date,
        "data_nature": "static_readonly_mirror",
        "scan_status": scan,
        "daily_collection_status": daily,
        "research_pipeline_status": pipeline,
        "research_pipeline_runs": runs,
        "mirror_generated_at": generated_at,
        "mirror_is_live_connection": False,
        "status_note": "本文件是导出时刻的运行状态快照，不是与本地数据库的实时连接",
    }
    written.append(_write("status.json", status_payload))
    files["status"] = {
        "relative_path": "status.json", "status": "ok", "count": len(runs.get("items") or []),
        "description": "扫描、日采集、研究流水线运行状态",
    }

    manifest = {
        "schema_version": SCHEMA_VERSION,
        "generated_at": generated_at,
        "source_trade_date": source_trade_date,
        "source_as_of": {
            "market_environment": env.get("generated_at"),
            "opportunity_scan": summary.get("generated_at"),
            "research_pipeline_last_run": pipeline.get("last_full_run_at"),
        },
        "data_nature": "static_readonly_mirror",
        "purpose": "公开只读研究镜像，供 ChatGPT 免费版通过公开 URL 读取；不是实时数据库连接",
        "access": "GitHub Pages public JSON; no authentication, no local API exposure",
        "files": files,
        "counts": {
            "opportunities": len(opportunities.get("items") or []),
            "research_subjects": len(subject_items),
            "tracking_items": len(tracking.get("items") or []),
            "priority_items": len(priority.get("items") or []),
        },
        "boundaries": {
            "facts": "行情统计、机会触发条件与快照字段来自正式库只读接口",
            "inference": "regime/score、策略判断、研究结论属于模型推断",
            "to_verify": "evidence_grades 中的 HYPOTHESIS/UNKNOWN 与 data_gaps 保持待验证",
            "no_fill": "缺失值保留 null，不填 0，不生成未经证实的研究结论",
        },
        "excluded": [
            "DuckDB 文件与本地绝对路径", "Tailscale 地址与本地 API 地址",
            "Token、密钥、运行时凭据", "写操作接口与本地服务控制命令",
        ],
    }
    written.append(_write("manifest.json", manifest))

    expected_names = {Path(item["path"]).name for item in written}
    for stale in OUT_DIR.glob("*.json"):
        if stale.name not in expected_names:
            stale.unlink()

    return {
        "schema_version": SCHEMA_VERSION,
        "generated_at": generated_at,
        "source_trade_date": source_trade_date,
        "file_count": len(written),
        "files": written,
        "counts": manifest["counts"],
        "published": False,
    }


def main() -> None:
    import argparse

    parser = argparse.ArgumentParser(description="Build ChatGPT read-only JSON mirror")
    parser.add_argument("--print-summary", action="store_true")
    args = parser.parse_args()
    result = build()
    if args.print_summary:
        print(json.dumps(result, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
