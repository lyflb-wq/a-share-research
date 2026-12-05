#!/usr/bin/env python3
"""DEV_TASK_034-B: one orchestrator for the local post-collection research flow.

Data update -> readiness gate -> market environment -> 019 scan -> 020/021
hand-off -> formal tracking -> offline AI pack, with a per-task append-only run
ledger in the authoritative DuckDB.

The orchestrator deliberately contains NO research algorithm. Every research
step delegates to an existing, already-accepted module. Admission to 020 stays
with the existing 025/026/030 rule: only subjects already marked
``eligible_020`` may produce a deep report. New 019 candidates are registered
as ``pending`` research subjects, never as automatic deep reports.
"""
from __future__ import annotations

import argparse
import hashlib
import json
import os
import secrets
import sys
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

import duckdb

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT / "src") not in sys.path:
    sys.path.insert(0, str(ROOT / "src"))

try:
    from . import ai_research as air
    from . import chatgpt_export as ce
    from . import chatgpt_publish as cp
    from . import deep_validation as dv
    from . import market_environment as me
    from . import opportunity_discovery as od
    from . import opportunity_tracking as ot
    from . import research_subjects as rs
    from .db_lock import DatabaseLockError, DatabaseWriteLock, default_lock_path, read_owner
except ImportError:  # direct script execution from src/
    import ai_research as air  # type: ignore
    import chatgpt_export as ce  # type: ignore
    import chatgpt_publish as cp  # type: ignore
    import deep_validation as dv  # type: ignore
    import market_environment as me  # type: ignore
    import opportunity_discovery as od  # type: ignore
    import opportunity_tracking as ot  # type: ignore
    import research_subjects as rs  # type: ignore
    from db_lock import DatabaseLockError, DatabaseWriteLock, default_lock_path, read_owner  # type: ignore

TASKS = (
    "data_readiness",
    "market_environment",
    "opportunity_scan",
    "research_handoff",
    "tracking_refresh",
    "ai_research_pack",
    "chatgpt_export",
)
VALID_STATUSES = {"queued", "running", "success", "partial", "failed", "skipped"}
PIPELINE_VERSION = "research-pipeline-v1"

LEDGER_DDL = """
CREATE TABLE IF NOT EXISTS research_pipeline_runs (
    run_id VARCHAR PRIMARY KEY,
    task_name VARCHAR NOT NULL,
    trigger_reason VARCHAR NOT NULL,
    data_cutoff DATE,
    started_at TIMESTAMP NOT NULL,
    finished_at TIMESTAMP,
    status VARCHAR NOT NULL,
    processed_count INTEGER DEFAULT 0,
    changed_count INTEGER DEFAULT 0,
    error_detail VARCHAR,
    idempotency_key VARCHAR NOT NULL,
    payload VARCHAR,
    parent_run_id VARCHAR
);
CREATE INDEX IF NOT EXISTS idx_pipeline_run_key
    ON research_pipeline_runs(task_name, idempotency_key, status);
CREATE INDEX IF NOT EXISTS idx_pipeline_run_parent
    ON research_pipeline_runs(parent_run_id, started_at);
"""


def default_db_path() -> Path:
    root = Path(os.environ.get("ASHARE_DATA_DIR", str(Path.home() / "ashare-data")))
    return root.expanduser() / "history_db" / "ashare.duckdb"


def _db(path: Path | str | None) -> Path:
    if path is not None:
        return Path(path).expanduser()
    return default_db_path()


def _now() -> datetime:
    return datetime.now(timezone.utc).replace(tzinfo=None)


def _iso(value: Any) -> str | None:
    if value is None:
        return None
    return str(value)


def _run_id(prefix: str) -> str:
    return f"{prefix}-{_now().strftime('%Y%m%dT%H%M%S%f')}-{secrets.token_hex(4)}"


def _dumps(value: Any) -> str:
    return json.dumps(value, ensure_ascii=False, default=str)


def ensure_schema(db_path: Path | str | None = None) -> Path:
    """Create the minimal append-only ledger, sharing the warehouse write lock."""
    path = _db(db_path)
    with DatabaseWriteLock(path, owner={"mode": "task034-pipeline-ledger"}):
        con = duckdb.connect(str(path))
        try:
            con.execute(LEDGER_DDL)
        finally:
            con.close()
    return path


def _insert_run(db_path: Path, *, run_id: str, task_name: str, trigger_reason: str,
                data_cutoff: Any, idempotency_key: str, parent_run_id: str | None,
                status: str = "running") -> None:
    with DatabaseWriteLock(db_path, owner={"mode": "task034-pipeline-insert"}):
        con = duckdb.connect(str(db_path))
        try:
            con.execute(
                """INSERT INTO research_pipeline_runs
                   (run_id, task_name, trigger_reason, data_cutoff, started_at,
                    status, idempotency_key, parent_run_id)
                   VALUES (?,?,?,?,?,?,?,?)""",
                [run_id, task_name, trigger_reason,
                 date.fromisoformat(str(data_cutoff)[:10]) if data_cutoff else None,
                 _now(), status, idempotency_key, parent_run_id],
            )
        finally:
            con.close()


def _finish_run(db_path: Path, run_id: str, *, status: str,
                processed_count: int = 0, changed_count: int = 0,
                error_detail: str | None = None, payload: Any = None,
                data_cutoff: Any = None) -> None:
    if status not in VALID_STATUSES:
        raise ValueError(f"未知流水线状态：{status}")
    with DatabaseWriteLock(db_path, owner={"mode": "task034-pipeline-finish"}):
        con = duckdb.connect(str(db_path))
        try:
            con.execute(
                """UPDATE research_pipeline_runs
                   SET finished_at=?, status=?, processed_count=?, changed_count=?,
                       error_detail=?, payload=?, data_cutoff=COALESCE(?, data_cutoff)
                   WHERE run_id=?""",
                [_now(), status, int(processed_count), int(changed_count),
                 error_detail, _dumps(payload or {}),
                 date.fromisoformat(str(data_cutoff)[:10]) if data_cutoff else None,
                 run_id],
            )
        finally:
            con.close()


def _prior_success(db_path: Path, task_name: str, idempotency_key: str,
                   parent_run_id: str) -> dict[str, Any] | None:
    """A task is only re-executed when its exact input has never succeeded."""
    con = duckdb.connect(str(db_path), read_only=True)
    try:
        tables = {r[0] for r in con.execute("SELECT table_name FROM information_schema.tables").fetchall()}
        if "research_pipeline_runs" not in tables:
            return None
        row = con.execute(
            """SELECT run_id, finished_at, processed_count, changed_count, payload
               FROM research_pipeline_runs
               WHERE task_name=? AND idempotency_key=? AND status='success'
                 AND parent_run_id<>? AND finished_at IS NOT NULL
               ORDER BY finished_at DESC LIMIT 1""",
            [task_name, idempotency_key, parent_run_id],
        ).fetchone()
        if not row:
            return None
        payload = json.loads(row[4]) if row[4] else {}
        return {"run_id": row[0], "finished_at": str(row[1]),
                "processed_count": row[2], "changed_count": row[3], "result": payload.get("result", {})}
    finally:
        con.close()


def _lock_is_free(db_path: Path) -> tuple[bool, dict[str, Any]]:
    """Probe the existing advisory lock; never skip a held lock silently."""
    probe = DatabaseWriteLock(db_path, owner={"mode": "task034-pipeline-lock-probe"})
    try:
        probe.acquire()
    except DatabaseLockError as exc:
        return False, {"owner": exc.owner or read_owner(default_lock_path(db_path)),
                       "reason": str(exc)}
    finally:
        probe.release()
    return True, {"owner": read_owner(default_lock_path(db_path))}


def confirm_data_ready(db_path: Path | str | None = None, *, now: datetime | None = None) -> dict[str, Any]:
    """Task A: collection must be finished, unlocked, and complete for one date.

    A 200-symbol history batch is explicitly NOT a completed trading day; only
    a finished daily_update_runs record with status='complete' plus verified
    bar/valuation coverage qualifies.
    """
    path = _db(db_path)
    now = now or _now()
    result: dict[str, Any] = {
        "status": "blocked", "data_cutoff": None, "collection_run_id": None,
        "checks": [], "reason": None,
    }
    con = duckdb.connect(str(path), read_only=True)
    try:
        tables = {r[0] for r in con.execute("SELECT table_name FROM information_schema.tables").fetchall()}
        required = {"daily_update_runs", "daily_bars", "valuation_daily", "sync_state"}
        missing_tables = sorted(required - tables)
        if missing_tables:
            result["reason"] = f"缺少必要数据表：{missing_tables}"
            return result
        unfinished = con.execute(
            """SELECT run_id, trade_date, status FROM daily_update_runs
               WHERE finished_at IS NULL AND status IN ('running','queued')
               ORDER BY started_at DESC LIMIT 5"""
        ).fetchall()
        if unfinished:
            result["reason"] = (
                "存在未结束的采集运行记录，不能确认采集完成："
                + "; ".join(f"{r[0]}/{r[1]}/{r[2]}" for r in unfinished)
            )
            result["checks"].append({"check": "collection_finished", "ok": False})
            return result
        result["checks"].append({"check": "collection_finished", "ok": True})

        expected = int(con.execute("SELECT count(*) FROM sync_state WHERE status='ok'").fetchone()[0])
        if expected == 0:
            expected = int(con.execute(
                "SELECT max(n) FROM (SELECT count(*) n FROM daily_bars GROUP BY trade_date)"
            ).fetchone()[0] or 0)
        threshold = max(1, int(-(-expected * me.MIN_COVERAGE // 1))) if expected else 1

        # A 'complete' run may cover only a handful of symbols (e.g. a 3-symbol
        # probe). The existing 90% session-coverage rule is the definition of a
        # complete trading day, so apply it while selecting the day, not only
        # after selecting a too-recent partial day. Thresholds are unchanged.
        candidates = con.execute(
            """SELECT run_id, trade_date, universe_count, success_count, failed_count,
                      missing_count, coverage_ratio, status,
                      (SELECT count(*) FROM daily_bars b WHERE b.trade_date=r.trade_date) AS bars,
                      (SELECT count(*) FROM valuation_daily v WHERE v.trade_date=r.trade_date) AS valuations
               FROM daily_update_runs r
               WHERE status='complete' AND finished_at IS NOT NULL
               ORDER BY trade_date DESC, finished_at DESC"""
        ).fetchall()
        if not candidates:
            result["reason"] = "没有已完成的 daily_update_runs 记录"
            result["checks"].append({"check": "complete_run", "ok": False})
            return result

        row = None
        excluded: list[dict[str, Any]] = []
        for cand in candidates:
            bars, valuations = int(cand[8] or 0), int(cand[9] or 0)
            if bars >= threshold and valuations >= threshold:
                row = cand
                break
            excluded.append({"run_id": cand[0], "trade_date": str(cand[1]),
                             "bars": bars, "valuations": valuations})
        result["excluded_incomplete_days"] = excluded

        if row is None:
            # Keep the historical reason wording for callers/tests: the newest
            # complete run is the one whose coverage is reported.
            newest = candidates[0]
            trade_date = str(newest[1])
            result["collection_run_id"] = newest[0]
            result["data_cutoff"] = trade_date
            result["coverage"] = {"expected": expected, "threshold": threshold,
                                  "bars": int(newest[8] or 0), "valuations": int(newest[9] or 0),
                                  "min_coverage": me.MIN_COVERAGE}
            result["reason"] = (
                f"{trade_date} 行情/估值覆盖不足：bars={result['coverage']['bars']} "
                f"valuation={result['coverage']['valuations']} threshold={threshold}"
                "（可能是每批 200 只的增量采集，不是完整交易日）"
            )
            result["checks"].append({"check": "complete_run", "ok": True, "run_id": newest[0]})
            result["checks"].append({"check": "session_coverage", "ok": False})
            return result

        run_id, trade_date = row[0], str(row[1])
        bars, valuations = int(row[8] or 0), int(row[9] or 0)
        result["collection_run_id"] = run_id
        result["data_cutoff"] = trade_date
        result["checks"].append({"check": "complete_run", "ok": True, "run_id": run_id})

        if int(row[2] or 0) > 0 and (int(row[4] or 0) > 0 or int(row[5] or 0) > 0):
            result["reason"] = f"采集记录 {run_id} 存在失败或缺失：failed={row[4]} missing={row[5]}"
            result["checks"].append({"check": "run_no_failures", "ok": False})
            return result
        result["checks"].append({"check": "run_no_failures", "ok": True})

        coverage = {"expected": expected, "threshold": threshold,
                    "bars": bars, "valuations": valuations,
                    "min_coverage": me.MIN_COVERAGE}
        result["coverage"] = coverage
        result["checks"].append({"check": "session_coverage", "ok": True})
    finally:
        con.close()

    free, lock_info = _lock_is_free(path)
    result["lock"] = lock_info
    if not free:
        result["reason"] = "数据库写锁仍被占用，研究任务不得与采集并发"
        result["checks"].append({"check": "write_lock_released", "ok": False})
        return result
    result["checks"].append({"check": "write_lock_released", "ok": True})
    result["status"] = "ready"
    return result


def _input_fingerprint(db_path: Path, cutoff: str) -> str:
    """Config + model versions decide whether the same input was already run."""
    config = od.load_config()
    raw = "|".join([
        str(cutoff), str(config.get("config_version")), od.MODEL_VERSION,
        ot.MODEL_VERSION, dv.MODEL_VERSION, rs.MODEL_VERSION, PIPELINE_VERSION,
    ])
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()[:20]


def _market_environment_task(db_path: Path, cutoff: str) -> dict[str, Any]:
    env = me.build_market_environment(db_path=db_path, refresh=False)
    if env.get("status") != "ok":
        raise RuntimeError(f"市场环境计算失败：{env.get('reason') or env.get('status')}")
    selected = str(env.get("analysis_date") or "")
    if selected != cutoff:
        raise RuntimeError(
            f"市场环境选中交易日 {selected} 与采集完成日 {cutoff} 不一致，拒绝以其他日期冒充本次研究口径"
        )
    return {
        "analysis_date": selected, "generated_at": env.get("generated_at"),
        "regime": (env.get("market_environment") or {}).get("regime"),
        "data_gaps": (env.get("market_environment") or {}).get("data_gaps") or [],
    }


def _handoff_task(db_path: Path, scan: dict[str, Any], cutoff: str) -> dict[str, Any]:
    """019 -> research-subject registry; 020/021 only via existing 030 rules."""
    current: list[dict[str, Any]] = []
    for group in (scan.get("by_strategy") or {}).values():
        current.extend(group or [])
    current_codes = {str(x.get("code")) for x in current}

    registered = 0
    for opp in current:
        ev = {
            "source": "019_strategy",
            "strategy": opp.get("strategy"),
            "key_facts": opp.get("key_facts") or [],
            "supporting_evidence": opp.get("supporting_evidence") or [],
            "counter_evidence": opp.get("counter_evidence") or [],
            "risks": opp.get("risks") or [],
            "causal_chain": opp.get("causal_chain"),
            "admission_reason": (
                "019 扫描候选未经 026 A 级证据验证，保持 pending；"
                "不得由流水线自动升格为 020 深度研究"
            ),
        }
        reg = rs.register_subject(
            code=str(opp["code"]), name=str(opp.get("stock_name") or ""),
            source_type="019_opportunity", source_id=str(opp.get("opportunity_id") or opp["code"]),
            industry=str(opp.get("industry") or ""), evidence=ev,
            admission="pending", status="candidate",
            priority_tier=str(opp.get("priority_tier") or "C"),
            evidence_completeness="medium" if opp.get("key_facts") else "low",
            data_cutoff=cutoff,
            reason="019 自动登记：等待 026/人工证据准入",
            db_path=db_path,
        )
        registered += 1 if reg.get("created") else 0

    subjects = rs.list_subjects(db_path, admission="eligible_020", limit=1000)["items"]
    reports: list[dict[str, Any]] = []
    tracking: list[dict[str, Any]] = []
    re_research: list[dict[str, Any]] = []
    blocked: list[dict[str, Any]] = []
    for subject in subjects:
        sid = subject["subject_id"]
        if subject.get("status") in ("invalidated", "expired"):
            continue
        existing = dv.latest_deep_report(sid, db_path=db_path)
        if existing:
            if str(existing.get("data_cutoff") or "") < cutoff:
                re_research.append({"subject_id": sid, "code": subject.get("code"),
                                    "report_data_cutoff": existing.get("data_cutoff"),
                                    "reason": "证据日期前进，等待人工确认后重新研究；不覆盖历史报告"})
            continue
        payload = dv.generate_deep_report(sid, db_path=db_path, persist=True)
        persistence = payload.get("persistence") or {}
        if persistence.get("status") in ("not_persisted", "error"):
            blocked.append({"subject_id": sid, "code": subject.get("code"),
                            "reason": "020 报告未持久化"})
            continue
        reports.append({"subject_id": sid, "code": subject.get("code"),
                        "report_id": persistence.get("report_id"),
                        "conclusion": (payload.get("conclusion") or {}).get("code")})
        if (payload.get("conclusion") or {}).get("code") != "worth_research":
            continue
        current_status = rs.subject_detail(sid, db_path=db_path)["status"]
        if current_status == "candidate":
            rs.set_status(sid, "researching",
                          f"020 报告 {persistence.get('report_id')} 结论：值得深入研究",
                          db_path=db_path, source="task034-020-to-021")
        snaps = ot.list_snapshots(sid, db_path=db_path)["items"]
        if snaps:
            snap = {"status": "existing", "snapshot_id": snaps[0]["snapshot_id"], "new_record": False}
        else:
            snap = ot.build_snapshot(sid, db_path=db_path, persist=True).get("persistence") or {}
        if rs.subject_detail(sid, db_path=db_path)["status"] != "watching":
            rs.set_status(sid, "watching",
                          f"021 快照 {snap.get('snapshot_id')} 已登记；准入依据：020 结论值得深入研究",
                          db_path=db_path, source="task034-020-to-021")
        tracking.append({"subject_id": sid, "code": subject.get("code"), **snap})

    con = duckdb.connect(str(db_path), read_only=True)
    try:
        active = con.execute(
            """SELECT code, count(*) FROM opportunity_records
               WHERE status NOT IN ('invalidated','expired') GROUP BY code"""
        ).fetchall()
    finally:
        con.close()
    prior_codes = {str(r[0]) for r in active}
    continuing = sorted(prior_codes & current_codes)
    lapsed = sorted(prior_codes - current_codes)
    return {
        "registered_new_subjects": registered,
        "submitted_scan_candidates": len(current),
        "continuing_opportunities": continuing,
        "lapsed_not_auto_invalidated": lapsed,
        "deep_reports_created": reports,
        "tracking_snapshots_created": tracking,
        "re_research_pending": re_research,
        "blocked": blocked,
        "admission_note": "只有 admission=eligible_020 的既有研究对象进入 020；019 新机会只登记 pending",
    }


def _ai_pack_task(db_path: Path, cutoff: str) -> dict[str, Any]:
    """Regenerate the offline pack only when latest.json is not older than the cutoff."""
    latest = ROOT / "site" / "data" / "latest.json"
    if not latest.exists():
        raise RuntimeError("site/data/latest.json 不存在，拒绝生成离线研究任务包")
    data = json.loads(latest.read_text(encoding="utf-8"))
    if data.get("status") != "ok":
        raise RuntimeError("latest.json status 不是 ok，拒绝生成离线研究任务包")
    stamp = str(data.get("updated_at") or "")
    if not stamp or stamp[:10] < cutoff:
        raise RuntimeError(
            f"latest.json 生成于 {stamp[:10] or '未知'}，早于本次数据截止日 {cutoff}；"
            "拒绝把旧快照包装成本次最新成果"
        )
    pack = air.write_pack(
        latest,
        ROOT / "site" / "data" / "ai_research_pack.json",
        ROOT / "site" / "data" / "ai_research_pack.md",
    )
    return {"scan_as_of": pack.get("scan_as_of"),
            "evidence_fingerprint": pack.get("evidence_fingerprint"),
            "research_candidate_count": pack.get("research_candidate_count")}


def _chatgpt_export_task(db_path: Path, cutoff: str) -> dict[str, Any]:
    """Export the current research data as public read-only JSON after a scan.

    This deliberately does not depend on ai_research_pack: that task can fail
    because site/data/latest.json is an older static scanner snapshot, while
    the DuckDB research tables are already current. Gate on scan/tracking only.
    """
    summary = ce.build()
    source_date = str(summary.get("source_trade_date") or "")
    if not source_date or source_date < cutoff:
        raise RuntimeError(
            f"公开镜像源交易日 {source_date or '未知'} 早于本次数据截止日 {cutoff}；"
            "拒绝把旧快照包装成本次最新成果"
        )
    if os.environ.get("ASHARE_CHATGPT_PUBLISH", "1") == "0":
        summary["publish"] = {"status": "skipped", "reason": "ASHARE_CHATGPT_PUBLISH=0"}
    else:
        summary["publish"] = cp.publish()
    return summary


def run(db_path: Path | str | None = None, *, trigger_reason: str = "manual",
        retry_failed: bool = False, force: bool = False,
        now: datetime | None = None) -> dict[str, Any]:
    """Execute the ordered pipeline with a per-task ledger. No silent success."""
    path = ensure_schema(db_path)
    parent_id = _run_id("pipeline")
    started = now or _now()
    _insert_run(path, run_id=parent_id, task_name="pipeline", trigger_reason=trigger_reason,
                data_cutoff=None, idempotency_key=_run_id("run"), parent_run_id=None)

    result: dict[str, Any] = {
        "pipeline_run_id": parent_id, "db_path": str(path),
        "trigger_reason": trigger_reason, "status": "running",
        "data_cutoff": None, "tasks": {},
    }
    previous: dict[str, str] = {}
    if retry_failed:
        con = duckdb.connect(str(path), read_only=True)
        try:
            last = con.execute(
                "SELECT parent_run_id FROM research_pipeline_runs "
                "WHERE task_name='pipeline' ORDER BY started_at DESC LIMIT 1"
            ).fetchone()
            if last:
                rows = con.execute(
                    """SELECT task_name, status FROM research_pipeline_runs
                       WHERE parent_run_id=? ORDER BY started_at""", [last[0]]
                ).fetchall()
                previous = {name: status for name, status in rows if status != "success"}
        finally:
            con.close()
        result["retry_from"] = previous

    def execute(name: str, fn: Any, *, cutoff: str, fingerprint: str,
                gate: bool = True, gate_reason: str = "") -> dict[str, Any]:
        key = f"TASK|{name}|{cutoff}|{fingerprint}"
        if retry_failed and previous and name not in previous:
            return {"status": "skipped", "reason": "本次为失败重试，该任务上次已成功", "result": {}}
        if not gate:
            entry = {"status": "skipped", "reason": gate_reason or "上游任务未完成", "result": {}}
            task_id = _run_id("task")
            _insert_run(path, run_id=task_id, task_name=name, trigger_reason=trigger_reason,
                        data_cutoff=cutoff, idempotency_key=key, parent_run_id=parent_id,
                        status="skipped")
            _finish_run(path, task_id, status="skipped", error_detail=entry["reason"], payload=entry)
            return entry
        prior = _prior_success(path, name, key, parent_id)
        if prior and not force:
            entry = {"status": "skipped", "reason": "相同输入已成功执行，不重复研究",
                     "result": prior["result"], "reused_run_id": prior["run_id"]}
            task_id = _run_id("task")
            _insert_run(path, run_id=task_id, task_name=name, trigger_reason=trigger_reason,
                        data_cutoff=cutoff, idempotency_key=key, parent_run_id=parent_id,
                        status="skipped")
            _finish_run(path, task_id, status="skipped", error_detail=entry["reason"], payload=entry)
            return entry
        task_id = _run_id("task")
        _insert_run(path, run_id=task_id, task_name=name, trigger_reason=trigger_reason,
                    data_cutoff=cutoff, idempotency_key=key, parent_run_id=parent_id)
        try:
            output = fn() or {}
            processed = int(output.get("processed_count") or output.get("scanned_count")
                            or output.get("submitted_scan_candidates")
                            or output.get("opportunities") or 0)
            changed = int(output.get("changed_count") or output.get("new_records")
                          or output.get("newly_created") or 0)
            entry = {"status": "success", "result": output}
            _finish_run(path, task_id, status="success", processed_count=processed,
                        changed_count=changed, payload=entry)
        except Exception as exc:
            detail = f"{type(exc).__name__}: {exc}"[:800]
            entry = {"status": "failed", "reason": detail, "result": {}}
            _finish_run(path, task_id, status="failed", error_detail=detail, payload=entry)
        return entry

    readiness = confirm_data_ready(path, now=started)
    result["tasks"]["data_readiness"] = {
        "status": "success" if readiness["status"] == "ready" else "failed",
        "result": readiness,
        "reason": readiness.get("reason"),
    }
    ready_task_id = _run_id("task")
    _insert_run(path, run_id=ready_task_id, task_name="data_readiness",
                trigger_reason=trigger_reason, data_cutoff=readiness.get("data_cutoff"),
                idempotency_key=f"TASK|data_readiness|{readiness.get('data_cutoff')}|{PIPELINE_VERSION}",
                parent_run_id=parent_id)
    _finish_run(path, ready_task_id,
                status=result["tasks"]["data_readiness"]["status"],
                error_detail=readiness.get("reason"),
                payload=result["tasks"]["data_readiness"])

    if readiness["status"] != "ready":
        reason = readiness.get("reason") or "数据未满足研究条件"
        for name in TASKS[1:]:
            result["tasks"][name] = {"status": "skipped", "reason": reason, "result": {}}
            sid = _run_id("task")
            _insert_run(path, run_id=sid, task_name=name, trigger_reason=trigger_reason,
                        data_cutoff=None, idempotency_key=f"TASK|{name}|blocked|{PIPELINE_VERSION}",
                        parent_run_id=parent_id, status="skipped")
            _finish_run(path, sid, status="skipped", error_detail=reason, payload=result["tasks"][name])
        result["status"] = "failed"
        result["error_detail"] = reason
        _finish_run(path, parent_id, status="failed", error_detail=reason,
                    payload=result, data_cutoff=readiness.get("data_cutoff"))
        return result

    cutoff = str(readiness["data_cutoff"])
    fingerprint = _input_fingerprint(path, cutoff)
    result["data_cutoff"] = cutoff
    result["idempotency_key"] = f"PIPELINE|{cutoff}|{fingerprint}"

    env_out = execute("market_environment", lambda: _market_environment_task(path, cutoff),
                      cutoff=cutoff, fingerprint=fingerprint)
    result["tasks"]["market_environment"] = env_out
    scan_out = execute("opportunity_scan",
                       lambda: od.run_scan(path, market_env=None, cutoff=cutoff, persist=True),
                       cutoff=cutoff, fingerprint=fingerprint,
                       gate=env_out["status"] in ("success", "skipped"),
                       gate_reason="市场环境任务失败，跳过机会扫描")
    result["tasks"]["opportunity_scan"] = scan_out
    scan_result = scan_out.get("result") or {}

    def handoff() -> dict[str, Any]:
        return _handoff_task(path, scan_result, cutoff)

    hand_out = execute("research_handoff", handoff, cutoff=cutoff, fingerprint=fingerprint,
                       gate=scan_out["status"] in ("success", "skipped")
                       and bool(scan_result.get("by_strategy")),
                       gate_reason="机会扫描失败或无本次扫描结果，跳过研究衔接")
    result["tasks"]["research_handoff"] = hand_out

    track_out = execute("tracking_refresh", lambda: ot.refresh_all(path, as_of=cutoff),
                        cutoff=cutoff, fingerprint=fingerprint,
                        gate=True, gate_reason="")
    result["tasks"]["tracking_refresh"] = track_out

    ai_out = execute("ai_research_pack", lambda: _ai_pack_task(path, cutoff),
                     cutoff=cutoff, fingerprint=fingerprint,
                     gate=scan_out["status"] in ("success", "skipped"),
                     gate_reason="上游扫描失败，禁止用旧快照伪装为最新任务包")
    result["tasks"]["ai_research_pack"] = ai_out

    export_out = execute(
        "chatgpt_export",
        lambda: _chatgpt_export_task(path, cutoff),
        cutoff=cutoff, fingerprint=fingerprint,
        gate=scan_out["status"] in ("success", "skipped")
        and track_out["status"] in ("success", "skipped"),
        gate_reason="上游扫描或跟踪未完成，禁止生成可能过期的公开镜像",
    )
    result["tasks"]["chatgpt_export"] = export_out

    states = [v["status"] for v in result["tasks"].values()]
    processed = 0
    changed = 0
    errors: list[str] = []
    for item in result["tasks"].values():
        payload = item.get("result") or {}
        processed += int(payload.get("processed_count") or payload.get("scanned_count")
                         or payload.get("submitted_scan_candidates")
                         or payload.get("opportunities") or 0)
        changed += int(payload.get("changed_count") or payload.get("new_records")
                       or payload.get("newly_created") or 0)
        if item.get("reason") and item["status"] in ("failed", "skipped"):
            errors.append(f"{item.get('reason')}"[:160])
    if "failed" in states:
        result["status"] = "partial" if "success" in states else "failed"
    elif all(s in ("success", "skipped") for s in states):
        result["status"] = "success"
    else:
        result["status"] = "partial"
    result["processed_count"] = processed
    result["changed_count"] = changed
    result["error_detail"] = " | ".join(errors[:5]) if errors else None
    _finish_run(path, parent_id, status=result["status"], processed_count=processed,
                changed_count=changed, error_detail=result["error_detail"],
                payload=result, data_cutoff=cutoff)
    return result


def _read_rows(db_path: Path, *, run_id: str | None = None, limit: int = 50) -> list[dict[str, Any]]:
    con = duckdb.connect(str(db_path), read_only=True)
    try:
        tables = {r[0] for r in con.execute("SELECT table_name FROM information_schema.tables").fetchall()}
        if "research_pipeline_runs" not in tables:
            return []
        if run_id:
            rows = con.execute(
                "SELECT * FROM research_pipeline_runs WHERE run_id=? OR parent_run_id=? "
                "ORDER BY started_at", [run_id, run_id]
            ).fetchall()
        else:
            rows = con.execute(
                "SELECT * FROM research_pipeline_runs ORDER BY started_at DESC LIMIT ?", [int(limit)]
            ).fetchall()
        cols = [d[0] for d in con.description]
        return [dict(zip(cols, r)) for r in rows]
    finally:
        con.close()


def _shape(row: dict[str, Any]) -> dict[str, Any]:
    payload = json.loads(row.get("payload") or "{}") if row.get("payload") else {}
    return {
        "run_id": row["run_id"], "task_name": row["task_name"],
        "trigger_reason": row["trigger_reason"],
        "data_cutoff": str(row["data_cutoff"]) if row.get("data_cutoff") else None,
        "started_at": str(row["started_at"]), "finished_at": str(row["finished_at"]) if row.get("finished_at") else None,
        "status": row["status"], "processed_count": row.get("processed_count") or 0,
        "changed_count": row.get("changed_count") or 0,
        "error_detail": row.get("error_detail"),
        "idempotency_key": row["idempotency_key"],
        "parent_run_id": row.get("parent_run_id"),
        "result": payload.get("result", {}),
    }


def status_summary(db_path: Path | str | None = None) -> dict[str, Any]:
    """Latest pipeline state, per-task state and genuinely pending work."""
    path = _db(db_path)
    rows = _read_rows(path, limit=500)
    pipelines = [_shape(r) for r in rows if r["task_name"] == "pipeline"]
    base = {
        "available": bool(pipelines), "last_full_run_at": None, "run_id": None,
        "data_cutoff": None, "status": "never_run", "task_statuses": {},
        "processed_count": 0, "changed_count": 0, "last_error": None,
        "pending_tasks": [],
    }
    if not pipelines:
        return base
    latest = pipelines[0]
    children = [_shape(r) for r in rows if r.get("parent_run_id") == latest["run_id"]]
    base.update({
        "last_full_run_at": latest["finished_at"] or latest["started_at"],
        "run_id": latest["run_id"], "data_cutoff": latest["data_cutoff"],
        "status": latest["status"], "processed_count": latest["processed_count"],
        "changed_count": latest["changed_count"], "last_error": latest["error_detail"],
        "task_statuses": {c["task_name"]: {
            "status": c["status"], "finished_at": c["finished_at"],
            "error_detail": c["error_detail"], "processed_count": c["processed_count"],
            "changed_count": c["changed_count"],
        } for c in children},
    })
    for child in children:
        if child["status"] in ("failed", "skipped"):
            base["pending_tasks"].append({
                "task_name": child["task_name"], "reason": child["error_detail"],
            })
    con = duckdb.connect(str(path), read_only=True)
    try:
        tables = {r[0] for r in con.execute("SELECT table_name FROM information_schema.tables").fetchall()}
        if "research_subjects" in tables:
            n = con.execute(
                "SELECT count(*) FROM research_subjects WHERE admission='pending' "
                "AND status NOT IN ('invalidated','expired')"
            ).fetchone()[0]
            if n:
                base["pending_tasks"].append({
                    "task_name": "020_admission_review",
                    "reason": f"{n} 个 019 研究对象处于 pending，等待 026/人工证据准入",
                })
    finally:
        con.close()
    return base


def list_runs(db_path: Path | str | None = None, *, limit: int = 20) -> dict[str, Any]:
    path = _db(db_path)
    runs = [_shape(r) for r in _read_rows(path, limit=limit)]
    return {"status": "ok", "count": len(runs), "items": runs}


def run_detail(db_path: Path | str | None, run_id: str) -> dict[str, Any]:
    path = _db(db_path)
    rows = [_shape(r) for r in _read_rows(path, run_id=run_id)]
    if not rows:
        raise ValueError(f"流水线运行不存在：{run_id}")
    head = next((r for r in rows if r["run_id"] == run_id), rows[0])
    children = [r for r in rows if r["parent_run_id"] in (run_id, head["parent_run_id"])
                and r["run_id"] != head["run_id"]]
    return {"status": "ok", "run": head, "tasks": children}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="DEV_TASK_034-B unified research pipeline")
    parser.add_argument("--db-path", default=None)
    parser.add_argument("--trigger", default="manual", choices=("manual", "schedule", "data_update"))
    parser.add_argument("--retry-failed", action="store_true")
    parser.add_argument("--force", action="store_true", help="re-run even if identical input succeeded")
    parser.add_argument("--dry-run", action="store_true", help="readiness check and plan only")
    parser.add_argument("--status", action="store_true", help="print status summary and exit")
    args = parser.parse_args(argv)
    path = _db(args.db_path)

    if args.status:
        print(json.dumps(status_summary(path), ensure_ascii=False, indent=2, default=str))
        return 0
    if args.dry_run:
        ready = confirm_data_ready(path)
        plan = {
            "status": "ready" if ready["status"] == "ready" else "blocked",
            "readiness": ready,
            "planned_tasks": list(TASKS),
            "note": "dry-run 不写入任何记录、不启动研究模块",
        }
        print(json.dumps(plan, ensure_ascii=False, indent=2, default=str))
        return 0 if ready["status"] == "ready" else 2

    out = run(path, trigger_reason=args.trigger, retry_failed=args.retry_failed, force=args.force)
    print(json.dumps(out, ensure_ascii=False, indent=2, default=str))
    return 0 if out["status"] in ("success", "partial") else 1


if __name__ == "__main__":
    raise SystemExit(main())
