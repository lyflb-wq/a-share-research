#!/usr/bin/env python3
"""Collect candidate financial statements and official CNINFO filing references.

Vendor statement values remain raw and unconverted until units are independently
verified against the linked primary filing. This script never turns missing data
into zero and never changes the scanner's technical score.
"""
from __future__ import annotations
import argparse, json, time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from zoneinfo import ZoneInfo

import duckdb
import requests

from financial_data import fetch_akshare_financial_records, normalize_financial_records, upsert_financial_records, record_financial_audit

ROOT = Path(__file__).resolve().parents[1]
CNINFO_SEARCH = "https://www.cninfo.com.cn/new/hisAnnouncement/query"
CNINFO_TOP = "https://www.cninfo.com.cn/new/information/topSearch/query"
CNINFO_STOCK_LISTS = (
    "https://www.cninfo.com.cn/new/data/szse_stock.json",
    "https://www.cninfo.com.cn/new/data/sse_stock.json",
)
STATIC_BASE = "https://static.cninfo.com.cn/"
UA = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120.0 Safari/537.36"
FINANCIAL_SECTOR_CODES = {"600015", "601398", "600030"}

METRICS = {
    "资产负债表": {
        "total_assets": ("TOTAL_ASSETS",),
        "total_liabilities": ("TOTAL_LIABILITIES",),
        "total_equity": ("TOTAL_EQUITY",),
        "accounts_receivable": ("ACCOUNTS_RECE",),
        "goodwill": ("GOODWILL",),
        "monetary_funds": ("MONETARY_CAP", "MONETARY_FUND"),
    },
    "利润表": {
        "operating_revenue": ("OPERATE_INCOME",),
        "net_profit": ("NETPROFIT",),
        "parent_net_profit": ("PARENT_NETPROFIT",),
        "deducted_parent_net_profit": ("DEDUCT_PARENT_NETPROFIT",),
        "basic_eps": ("BASIC_EPS",),
    },
    "现金流量表": {
        "net_operating_cash_flow": ("NETCASH_OPERATE", "FBNETCASH_OPERATE"),
        "net_investing_cash_flow": ("NETCASH_INVEST",),
        "net_financing_cash_flow": ("NETCASH_FINANCE",),
    },
}
GROWTH_FIELDS = {
    "operating_revenue_yoy": ("OPERATE_INCOME_YOY",),
    "parent_net_profit_yoy": ("PARENT_NETPROFIT_YOY",),
    "deducted_parent_net_profit_yoy": ("DEDUCT_PARENT_NETPROFIT_YOY",),
    "net_operating_cash_flow_yoy": ("NETCASH_OPERATE_YOY",),
}

def first_value(row: dict[str, Any], aliases: tuple[str, ...]):
    for key in aliases:
        value = row.get(key)
        if value not in (None, "", "-", "--", "None", "nan"):
            return value, key
    return None, None

def fetch_cninfo_org(session: requests.Session, code: str) -> str | None:
    for url in CNINFO_STOCK_LISTS:
        try:
            response = session.get(url, timeout=20)
            response.raise_for_status()
            payload = response.json()
            rows = payload.get("stockList", []) if isinstance(payload, dict) else []
            for row in rows:
                if str(row.get("code", "")).zfill(6) == code and row.get("orgId"):
                    return str(row["orgId"])
        except Exception:
            pass
    try:
        response = session.post(CNINFO_TOP, data={"keyWord": code, "maxNum": 10},
                                headers={"Referer": "https://www.cninfo.com.cn/"}, timeout=20)
        response.raise_for_status()
        payload = response.json()
        rows = payload if isinstance(payload, list) else payload.get("data", [])
        for row in rows:
            row_code = str(row.get("code") or row.get("scode") or "").zfill(6)
            if row_code == code:
                return str(row.get("orgId") or row.get("orgid") or row.get("orgCode") or "") or None
    except Exception:
        return None
    return None

def fetch_official_q3_filing(session: requests.Session, code: str) -> dict[str, Any]:
    org_id = fetch_cninfo_org(session, code)
    if not org_id:
        return {"status": "org_id_unresolved", "source_name": "CNINFO"}
    column = "sse" if code.startswith("6") else "szse"
    plate = "sh" if code.startswith("6") else ("szcy" if code.startswith(("300", "301")) else "sz")
    common = {"pageNum": 1, "pageSize": 30, "tabName": "fulltext",
              "column": column, "plate": plate, "stock": f"{code},{org_id}",
              "secid": "", "category": "", "trade": "", "isHLtitle": "true",
              "seDate": "2026-10-01~2026-12-01"}
    for keyword in ("2026年第三季度报告", "第三季度报告"):
        try:
            response = session.post(CNINFO_SEARCH, data={**common, "searchkey": keyword},
                headers={"Referer": "https://www.cninfo.com.cn/new/commonUrl/pageOfSearch?url=disclosure/list/search",
                         "X-Requested-With": "XMLHttpRequest"}, timeout=25)
            response.raise_for_status()
            rows = response.json().get("announcements") or []
            matched = [x for x in rows if code == str(x.get("secCode", "")).zfill(6)
                       and ("第三季度报告" in str(x.get("announcementTitle", "")))]
            if matched:
                matched.sort(key=lambda x: int(x.get("announcementTime") or 0), reverse=True)
                row = matched[0]
                ms = int(row.get("announcementTime") or 0)
                published = datetime.fromtimestamp(ms / 1000, tz=ZoneInfo("Asia/Shanghai")).date().isoformat() if ms else None
                adjunct = str(row.get("adjunctUrl") or "")
                pdf_url = adjunct if adjunct.startswith("http") else STATIC_BASE + adjunct.lstrip("/")
                return {"status": "found", "source_name": "CNINFO official disclosure",
                    "code": code, "company_name": row.get("secName"),
                    "announcement_title": row.get("announcementTitle"),
                    "published_at": published, "announcement_id": row.get("announcementId"),
                    "pdf_url": pdf_url, "detail_url": "https://www.cninfo.com.cn/new/disclosure/detail?stockCode="
                    + code + "&announcementId=" + str(row.get("announcementId") or "")}
        except Exception as exc:
            last_error = f"{type(exc).__name__}: {str(exc)[:160]}"
    return {"status": "not_found_or_query_failed", "source_name": "CNINFO",
            "error": locals().get("last_error")}

def latest_report_row(records: list[dict[str, Any]], statement: str, report_date: str):
    rows = [r for r in records if r.get("statement_type") == statement
            and str(r.get("REPORT_DATE") or r.get("报告期") or "")[:10] == report_date]
    if not rows:
        return None
    rows.sort(key=lambda r: str(r.get("NOTICE_DATE") or r.get("公告日期") or ""), reverse=True)
    return rows[0]

def build_history(raw: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Preserve up to 12 common reporting periods; do not convert cumulative YTD values."""
    dates = sorted({str(r.get("REPORT_DATE") or r.get("报告期") or "")[:10] for r in raw
                    if str(r.get("REPORT_DATE") or r.get("报告期") or "")[:10]})
    history = []
    for report_date in dates[-12:]:
        period = {"report_date": report_date, "statements": {}}
        for statement, fields in METRICS.items():
            row = latest_report_row(raw, statement, report_date)
            if row is None:
                period["statements"][statement] = {"status": "missing", "metrics": {}}
                continue
            metrics = {}
            for metric, aliases in fields.items():
                value, original = first_value(row, aliases)
                metrics[metric] = {"raw_value": value, "provider_field": original,
                                   "verification_status": "vendor_single_source" if value is not None else "unknown"}
            period["statements"][statement] = {
                "status": "available", "published_at": str(row.get("NOTICE_DATE") or row.get("公告日期") or "")[:10] or None,
                "metrics": metrics}
        history.append(period)
    return history

def build_company_evidence(code: str, name: str, raw: list[dict[str, Any]],
                           official: dict[str, Any], collected_at: str) -> dict[str, Any]:
    report_dates = sorted({str(r.get("REPORT_DATE") or "")[:10] for r in raw
                           if str(r.get("REPORT_DATE") or "")[:10]})
    common_dates = []
    for d in report_dates:
        if all(latest_report_row(raw, s, d) for s in METRICS):
            common_dates.append(d)
    target = common_dates[-1] if common_dates else (report_dates[-1] if report_dates else None)
    statements, metric_sources = {}, {}
    for statement, fields in METRICS.items():
        row = latest_report_row(raw, statement, target) if target else None
        if row is None:
            statements[statement] = {"status": "missing", "report_date": target, "published_at": None, "metrics": {}}
            continue
        pub = row.get("NOTICE_DATE") or row.get("公告日期")
        metrics = {}
        for metric, aliases in fields.items():
            value, original = first_value(row, aliases)
            metrics[metric] = {"raw_value": value, "provider_field": original,
                "unit": "provider native unit; not yet verified against filing",
                "verification_status": "vendor_single_source" if value is not None else "unknown"}
        for metric, aliases in GROWTH_FIELDS.items():
            if statement == "利润表" and metric in ("operating_revenue_yoy","parent_net_profit_yoy","deducted_parent_net_profit_yoy") or statement == "现金流量表" and metric == "net_operating_cash_flow_yoy":
                value, original = first_value(row, aliases)
                metrics[metric] = {"raw_value": value, "provider_field": original,
                    "unit": "provider-reported YoY; unit/definition requires validation",
                    "verification_status": "vendor_single_source" if value is not None else "unknown"}
        statements[statement] = {"status": "available", "report_date": target,
            "published_at": str(pub)[:10] if pub else None, "source_name": "AKShare/Eastmoney adapter",
            "source_url": None, "metrics": metrics}
    balance = statements["资产负债表"]["metrics"]
    assets = balance.get("total_assets", {}).get("raw_value")
    liabilities = balance.get("total_liabilities", {}).get("raw_value")
    leverage = None
    if code not in FINANCIAL_SECTOR_CODES and assets not in (None, 0, "0") and liabilities is not None:
        try: leverage = float(liabilities) / float(assets)
        except (ValueError, TypeError, ZeroDivisionError): pass
    return {"code": code, "name": name, "report_date": target,
        "collected_at": collected_at, "provider": "AKShare/Eastmoney",
        "provider_unit_status": "unverified; raw values retained without conversion",
        "statements": statements,
        "derived_ratios": {
            "liabilities_to_assets": {"value": leverage, "status": "not_applicable_for_bank_or_broker" if code in FINANCIAL_SECTOR_CODES else ("derived_from_same_provider_fields_unit_cancels" if leverage is not None else "unknown")}
        },
        "official_filing": official,
        "verification_summary": {
            "official_q3_filing_reference_found": official.get("status") == "found",
            "financial_values_cross_checked_to_pdf": False,
            "unit_verified": False,
            "note": "Official filing link is attached where found; vendor statement values are not marked as primary-source verified until the PDF tables are parsed and reconciled."
        }}

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--pack", type=Path, default=ROOT / "site/data/ai_research_pack.json")
    parser.add_argument("--db-path", type=Path, default=ROOT / "data/financial_db/ashare_financial.duckdb")
    parser.add_argument("--output", type=Path, default=ROOT / "site/data/fundamental_evidence.json")
    parser.add_argument("--markdown", type=Path, default=ROOT / "site/data/fundamental_evidence.md")
    parser.add_argument("--pause", type=float, default=0.6)
    args = parser.parse_args()
    pack = json.loads(args.pack.read_text(encoding="utf-8"))
    candidates = pack.get("candidates") or []
    collected = datetime.now(timezone.utc).isoformat(timespec="seconds")
    args.db_path.parent.mkdir(parents=True, exist_ok=True)
    con = duckdb.connect(str(args.db_path))
    session = requests.Session()
    session.headers.update({"User-Agent": UA})
    companies, audit = [], []
    try:
        for i, candidate in enumerate(candidates):
            code, name = str(candidate["code"]).zfill(6), str(candidate.get("name") or "")
            try:
                raw, errors = fetch_akshare_financial_records(code)
                normalized, rejected = normalize_financial_records(raw, "AKShare/Eastmoney", collected)
                saved = upsert_financial_records(con, normalized)
                record_financial_audit(con, "AKShare/Eastmoney", collected, saved, rejected, errors)
                filing = fetch_official_q3_filing(session, code)
                company = build_company_evidence(code, name, raw, filing, collected)
                company["ingest"] = {"raw_rows": len(raw), "saved_rows": saved,
                    "rejected_rows": len(rejected), "fetch_errors": errors}
            except Exception as exc:
                company = {"code": code, "name": name, "report_date": None,
                    "verification_summary": {"status": "collection_failed", "error": f"{type(exc).__name__}: {str(exc)[:240]}"}}
            companies.append(company)
            audit.append({"code": code, "name": name, "status": company.get("verification_summary", {}).get("status", "collected"),
                "report_date": company.get("report_date"), "official_filing": company.get("official_filing", {}).get("status")})
            print(f"[{i+1}/{len(candidates)}] {code} {name}: report={company.get('report_date')} filing={audit[-1]['official_filing']}")
            time.sleep(max(0, args.pause))
    finally:
        con.close()
        session.close()
    payload = {"schema_version": "1.0", "generated_at": collected,
        "scan_as_of": pack.get("scan_as_of"), "candidate_count": len(candidates),
        "companies": companies, "audit": audit,
        "global_caveats": ["AKShare/Eastmoney is a secondary data adapter, not the primary disclosure source.",
            "Raw values and provider field names are preserved; no unit conversion is performed.",
            "Official CNINFO links are references only; figures are not called primary-source verified until PDF reconciliation.",
            "Financial-sector balance-sheet leverage and operating cash flow are not compared with industrial firms.",
            "No missing metric is filled with zero. This dataset does not change technical scanner scores."]}
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(payload, ensure_ascii=False, indent=2, default=str)+"\n", encoding="utf-8")
    lines = ["# 候选股基本面证据采集", "", f"- 扫描时点：{pack.get('scan_as_of')}",
        f"- 生成时间：{collected}", f"- 候选数量：{len(companies)}", "",
        "> 数值目前保留供应商原始字段和原始单位；尚未完成逐份公告 PDF 交叉核验，不标记为已核实。", ""]
    for c in companies:
        lines += [f"## {c.get('name')}（{c.get('code')}）", f"- 报告期：{c.get('report_date') or '未知'}"]
        f = c.get("official_filing") or {}
        lines.append(f"- 巨潮公告：{f.get('announcement_title') or f.get('status')}")
        if f.get("pdf_url"): lines.append(f"- 原始报告 PDF：{f['pdf_url']}")
        for st, obj in (c.get("statements") or {}).items():
            lines.append(f"- {st}：{obj.get('status')}，披露日 {obj.get('published_at')}")
            for metric, v in (obj.get("metrics") or {}).items():
                lines.append(f"  - {metric}: {v.get('raw_value')} [{v.get('provider_field') or 'unknown'}; {v.get('verification_status')}]")
        lines.append(f"- 交叉核验：{(c.get('verification_summary') or {}).get('financial_values_cross_checked_to_pdf', False)}")
        lines.append("")
    args.markdown.write_text("\n".join(lines), encoding="utf-8")
    print(json.dumps({"output": str(args.output), "companies": len(companies),
        "official_filings_found": sum(x.get("official_filing", {}).get("status") == "found" for x in companies),
        "db_path": str(args.db_path)}, ensure_ascii=False))
if __name__ == "__main__":
    main()
