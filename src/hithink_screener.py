#!/usr/bin/env python3
"""Build an explainable main-board stock screener from HiThink Financial API.

API credentials are read only from HITHINK_FINANCE_API_KEY. Raw vendor data and
API credentials are never written to the public repository. Output is a local
JSON snapshot consumed by site/hithink-screener.html.
"""
from __future__ import annotations

import argparse
import json
import os
import statistics
import time
import urllib.error
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from typing import Any

BASE = "https://fuyao.aicubes.cn"
MAINBOARD_PREFIXES = ("600", "601", "603", "605", "000", "001", "002", "003")
ROOT = Path(__file__).resolve().parents[1]
DEFAULT_OUTPUT = ROOT / "site" / "data" / "hithink_screener.json"
DEFAULT_DB = Path(os.environ.get("ASHARE_DATA_DIR", str(Path.home() / "ashare-data"))) / "history_db" / "ashare.duckdb"


class HiThinkAPIError(RuntimeError):
    pass


class HiThinkClient:
    def __init__(self, api_key: str, pause: float = 0.25):
        if not api_key:
            raise ValueError("请先设置环境变量 HITHINK_FINANCE_API_KEY")
        self.api_key, self.pause = api_key, pause

    def get(self, path: str, params: dict[str, Any] | None = None) -> dict[str, Any]:
        query = urllib.parse.urlencode({k: v for k, v in (params or {}).items() if v is not None})
        url = f"{BASE}{path}" + (f"?{query}" if query else "")
        req = urllib.request.Request(url, headers={"X-api-key": self.api_key, "Accept": "application/json"})
        last_error = None
        for attempt in range(3):
            try:
                with urllib.request.urlopen(req, timeout=35) as response:
                    payload = json.loads(response.read().decode("utf-8"))
                if payload.get("code") != 0:
                    raise HiThinkAPIError(f"{path}: code={payload.get('code')} {payload.get('message')} request_id={payload.get('request_id')}")
                time.sleep(self.pause)
                return payload.get("data") or {}
            except urllib.error.HTTPError as exc:
                detail = exc.read().decode("utf-8", "replace")[:300]
                if exc.code in (401, 403):
                    raise HiThinkAPIError(f"API认证/权限失败 HTTP {exc.code}: {detail}") from exc
                last_error = HiThinkAPIError(f"HTTP {exc.code}: {detail}")
            except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
                last_error = exc
            if attempt < 2:
                time.sleep(1.5 * (attempt + 1))
        raise HiThinkAPIError(f"{path}: {last_error}")


def is_mainboard(thscode: str) -> bool:
    ticker = str(thscode or "").split(".")[0]
    return len(ticker) == 6 and ticker.startswith(MAINBOARD_PREFIXES)


def percentile(values: list[float], value: float, higher_is_better: bool = True) -> float | None:
    clean = [x for x in values if x is not None]
    if not clean or value is None:
        return None
    below = sum(x <= value for x in clean) / len(clean) * 100
    return below if higher_is_better else 100 - below


def safe_num(value: Any) -> float | None:
    try:
        if value is None or value == "":
            return None
        number = float(value)
        return number if number == number and abs(number) != float("inf") else None
    except (TypeError, ValueError):
        return None


def fetch_tickers(client: HiThinkClient) -> list[dict[str, Any]]:
    rows: list[dict[str, Any]] = []
    offset = 0
    while True:
        data = client.get("/api/meta/tickers/list", {"asset_type": "a-share", "limit": 1000, "offset": offset})
        batch = data.get("item") or []
        rows.extend(batch)
        if len(batch) < 1000:
            break
        offset += len(batch)
    return rows


def fetch_market(client: HiThinkClient) -> tuple[list[dict[str, Any]], int | None]:
    rows: list[dict[str, Any]] = []
    offset, total = 0, None
    while total is None or offset < total:
        data = client.get("/api/a-share/prices/snapshot", {"limit": 100, "offset": offset})
        batch = data.get("item") or []
        if total is None:
            total = int(data.get("total") or 0)
        if not batch:
            break
        rows.extend(batch)
        offset += len(batch)
        if len(batch) < 100:
            break
    return rows, safe_num(data.get("timestamp")) if rows else None


def fetch_valuations(client: HiThinkClient, symbols: list[str]) -> dict[str, dict[str, Any]]:
    result: dict[str, dict[str, Any]] = {}
    for start in range(0, len(symbols), 100):
        data = client.get("/api/a-share/valuations/snapshot", {"thscodes": ",".join(symbols[start:start + 100])})
        for row in data.get("item") or []:
            result[str(row.get("thscode"))] = row
    return result


def fetch_industries(client: HiThinkClient) -> dict[str, Any]:
    catalog = client.get("/api/a-share-index/catalog/ths-index-list", {"tag": "industry"})
    indexes = catalog.get("item") or []
    rows: list[dict[str, Any]] = []
    codes = [str(x["thscode"]) for x in indexes if x.get("thscode")]
    for start in range(0, len(codes), 100):
        data = client.get("/api/a-share-index/prices/snapshot", {"thscodes": ",".join(codes[start:start + 100])})
        rows.extend(data.get("item") or [])
    names = {str(x.get("thscode")): x.get("name") for x in indexes}
    for row in rows:
        row["name"] = row.get("name") or names.get(str(row.get("thscode")), "")
    rows = [x for x in rows if safe_num(x.get("price_change_ratio_pct")) is not None]
    rows.sort(key=lambda x: safe_num(x.get("price_change_ratio_pct")) or 0, reverse=True)
    return {"count": len(rows), "leaders": rows[:15], "laggards": list(reversed(rows[-15:])), "total_indexes": len(indexes)}


def fetch_auxiliary(client: HiThinkClient) -> dict[str, Any]:
    endpoints = {
        "hot": ("/api/a-share/special-data/hot-stock-list", {"period": "day", "limit": 100}),
        "skyrocket": ("/api/a-share/special-data/skyrocket-list", {"period": "day", "limit": 100}),
        "dragon_tiger": ("/api/a-share/special-data/dragon-tiger-list", {"board_type": "all"}),
        "abnormal": ("/api/a-share/special-data/abnormal-monitor-list", {"state": "current", "page": 1, "size": 30}),
        "limit_up": ("/api/a-share/special-data/limit-up-pool", {"page": 1, "size": 200}),
    }
    out = {}
    for key, (path, params) in endpoints.items():
        try:
            out[key] = client.get(path, params)
        except Exception as exc:
            out[key] = {"_error": str(exc)}
    return out


def local_technical(db_path: Path) -> dict[str, dict[str, Any]]:
    """Read existing local daily bars; no adjustment series are mixed."""
    if not db_path.exists():
        return {}
    try:
        import duckdb
        con = duckdb.connect(str(db_path), read_only=True)
        try:
            rows = con.execute("""
                SELECT code, trade_date, close, amount
                FROM daily_bars
                QUALIFY ROW_NUMBER() OVER (PARTITION BY code ORDER BY trade_date DESC) <= 130
                ORDER BY code, trade_date
            """).fetchall()
        finally:
            con.close()
    except Exception:
        return {}
    grouped: dict[str, list[tuple[Any, Any, Any]]] = {}
    for code, trade_date, close, amount in rows:
        ticker = str(code).split(".")[-1]
        grouped.setdefault(ticker, []).append((trade_date, safe_num(close), safe_num(amount)))
    result = {}
    for ticker, bars in grouped.items():
        bars = [b for b in bars if b[1] is not None]
        if len(bars) < 20:
            continue
        closes = [b[1] for b in bars]
        amounts = [b[2] for b in bars if b[2] is not None]
        last = closes[-1]
        ma20 = statistics.mean(closes[-20:])
        ma60 = statistics.mean(closes[-60:]) if len(closes) >= 60 else None
        result[ticker] = {
            "history_rows": len(closes), "history_as_of": str(bars[-1][0]),
            "return_20d_pct": (last / closes[-21] - 1) * 100 if len(closes) > 20 and closes[-21] else None,
            "return_60d_pct": (last / closes[-61] - 1) * 100 if len(closes) > 60 and closes[-61] else None,
            "ma20": ma20, "ma60": ma60, "above_ma20": last > ma20,
            "above_ma60": last > ma60 if ma60 is not None else None,
            "avg_amount20": statistics.mean(amounts[-20:]) if len(amounts) >= 20 else None,
        }
    return result


def flatten_indicators(payload: dict[str, Any]) -> dict[str, float | None]:
    values: dict[str, float | None] = {}
    for ability in payload.get("abilities") or []:
        for item in ability.get("indicators") or []:
            values[str(item.get("index_id"))] = safe_num(item.get("value"))
    return values


def fetch_financials(client: HiThinkClient, symbols: list[str], report: str, limit: int) -> dict[str, dict[str, Any]]:
    result = {}
    for symbol in symbols[:limit]:
        try:
            payload = client.get("/api/a-share/financials/indicators", {"thscode": symbol, "report": report})
            result[symbol] = {"report": report, "indicators": flatten_indicators(payload)}
        except Exception as exc:
            result[symbol] = {"report": report, "indicators": {}, "error": str(exc)}
    return result


def score_stock(row: dict[str, Any], peer_values: dict[str, list[float]]) -> dict[str, Any]:
    tech, fin = row.get("technical") or {}, row.get("financial") or {}
    f = fin.get("indicators") or {}
    v = row.get("valuation") or {}
    scores: dict[str, float | None] = {}

    # Price behaviour: medium-term trend and liquidity, not a prediction.
    momentum = []
    r20, r60 = safe_num(tech.get("return_20d_pct")), safe_num(tech.get("return_60d_pct"))
    if r20 is not None: momentum.append(60 if r20 > 0 else 25)
    if r60 is not None: momentum.append(40 if r60 > 0 else 15)
    if tech.get("above_ma20") is not None: momentum.append(tech["above_ma20"] * 100)
    if tech.get("above_ma60") is not None: momentum.append(tech["above_ma60"] * 100)
    scores["price_trend"] = statistics.mean(momentum) if momentum else None

    # Financial quality and growth.
    quality_parts = []
    rev = f.get("operating_income_yoy_growth_ratio")
    profit = f.get("net_profit_yoy_growth_ratio")
    roe = f.get("index_weighted_avg_roe")
    cash = f.get("net_profit_cash_content")
    debt = f.get("assets_debt_ratio")
    margin = f.get("sale_gross_margin")
    for x in (rev, profit):
        if x is not None: quality_parts.append(max(0, min(100, 50 + x * 1.5)))
    if roe is not None: quality_parts.append(max(0, min(100, roe / 20 * 100)))
    if cash is not None: quality_parts.append(max(0, min(100, cash * 70)))
    if debt is not None: quality_parts.append(max(0, min(100, 100 - debt)))
    if margin is not None: quality_parts.append(max(0, min(100, margin)))
    scores["financial_quality"] = statistics.mean(quality_parts) if len(quality_parts) >= 3 else None
    row["financial_indicator_coverage_pct"] = round(len(quality_parts) / 6 * 100)

    # Relative valuation within the screened main-board universe; negative PE is not treated as cheap.
    pe, pb = safe_num(v.get("pe_ttm")), safe_num(v.get("pb_mrq"))
    val_parts = []
    if pe is not None and pe > 0:
        p = percentile(peer_values.get("pe", []), pe, higher_is_better=False)
        if p is not None: val_parts.append(p)
    if pb is not None and pb > 0:
        p = percentile(peer_values.get("pb", []), pb, higher_is_better=False)
        if p is not None: val_parts.append(p)
    scores["relative_valuation"] = statistics.mean(val_parts) if val_parts else None

    # Publicly available institutional participation / attention signals.
    activity = row.get("activity") or {}
    act_parts = []
    if activity.get("dragon_tiger"):
        dt = activity["dragon_tiger"]
        if dt.get("org_net_value") is not None: act_parts.append(100 if dt["org_net_value"] > 0 else 20)
        elif dt.get("net_value") is not None: act_parts.append(75 if dt["net_value"] > 0 else 25)
    if activity.get("hot_rank") is not None:
        act_parts.append(max(0, 100 - (activity["hot_rank"] - 1)))
    if activity.get("limit_up"): act_parts.append(65)
    scores["market_participation"] = statistics.mean(act_parts) if act_parts else None

    weights = {"price_trend": 0.30, "financial_quality": 0.30, "relative_valuation": 0.20, "market_participation": 0.20}
    available = [(scores[k], w) for k, w in weights.items() if scores[k] is not None]
    total_weight = sum(w for _, w in available)
    score = round(sum(float(s) * w for s, w in available) / total_weight, 1) if total_weight else None
    coverage = round(total_weight * 100)
    row["factor_scores"] = {k: round(v, 1) if v is not None else None for k, v in scores.items()}
    row["score"] = score
    row["score_coverage_pct"] = coverage
    row["decision"] = "重点观察" if score is not None and score >= 70 and coverage >= 65 else (
        "观察" if score is not None and score >= 50 and coverage >= 50 else "暂不进入候选池")
    row["research_notes"] = []
    if rev is not None: row["research_notes"].append(f"营收同比 {rev:.1f}%")
    if profit is not None: row["research_notes"].append(f"净利润同比 {profit:.1f}%")
    if roe is not None: row["research_notes"].append(f"ROE {roe:.1f}%")
    if r20 is not None: row["research_notes"].append(f"20日涨跌幅 {r20:+.1f}%")
    if pe is not None: row["research_notes"].append(f"PE(TTM) {pe:.1f}")
    return row


def latest_report_period(today: date | None = None) -> str:
    today = today or date.today()
    if today.month >= 11:
        return f"{today.year}-3"
    if today.month >= 8:
        return f"{today.year}-2"
    if today.month >= 5:
        return f"{today.year}-1"
    if today.month >= 3:
        return f"{today.year - 1}-4"
    return f"{today.year - 1}-3"


def build(args: argparse.Namespace) -> dict[str, Any]:
    client = HiThinkClient(os.environ.get("HITHINK_FINANCE_API_KEY", ""), args.pause)
    tickers = fetch_tickers(client)
    ticker_map = {str(x.get("thscode")): x for x in tickers if x.get("thscode")}
    market, market_ts = fetch_market(client)
    quotes = {str(x.get("thscode")): x for x in market if x.get("thscode")}
    mainboard = []
    for code, item in ticker_map.items():
        if not is_mainboard(code):
            continue
        if item.get("end_date") and str(item["end_date"]) < date.today().isoformat():
            continue
        quote = quotes.get(code)
        if quote:
            mainboard.append({**quote, "name": item.get("name") or ""})
    symbols = [str(x["thscode"]) for x in mainboard if x.get("thscode")]
    valuations = fetch_valuations(client, symbols)
    aux = fetch_auxiliary(client)
    try:
        industry_data = fetch_industries(client)
    except Exception as exc:
        industry_data = {"_error": str(exc), "leaders": [], "laggards": [], "count": 0}
    technical = local_technical(Path(args.db_path).expanduser())
    hot = {str(x.get("thscode")): x for x in (aux.get("hot") or {}).get("item", []) if isinstance(x, dict)}
    dt_data = aux.get("dragon_tiger") or {}
    dt_rows = {str(x.get("thscode")): x for x in dt_data.get("stock_items", []) if isinstance(x, dict)}
    abnormal = {str(x.get("thscode")): x for x in (aux.get("abnormal") or {}).get("item", []) if isinstance(x, dict)}
    limit_up = {str(x.get("thscode")): x for x in (aux.get("limit_up") or {}).get("item", []) if isinstance(x, dict)}

    candidates = []
    for quote in mainboard:
        code = str(quote.get("thscode"))
        ticker = str(quote.get("ticker") or code.split(".")[0])
        name = quote.get("name") or (valuations.get(code) or {}).get("name") or ""
        if not name:
            continue
        if "ST" in name.upper() or "退" in name:
            continue
        if (safe_num(quote.get("turnover")) or 0) < args.min_turnover:
            continue
        candidates.append({
            "thscode": code, "ticker": ticker, "name": name,
            "price": safe_num(quote.get("last_price")),
            "change_pct": safe_num(quote.get("price_change_ratio_pct")),
            "turnover_yuan": safe_num(quote.get("turnover")),
            "volume": safe_num(quote.get("volume")),
            "valuation": valuations.get(code, {}),
            "technical": technical.get(ticker, {}),
            "financial": {},
            "activity": {
                "dragon_tiger": dt_rows.get(code),
                "hot_rank": safe_num(hot.get(code, {}).get("rank")),
                "hot_rank_change": safe_num(hot.get(code, {}).get("rank_change")),
                "limit_up": limit_up.get(code),
                "abnormal": abnormal.get(code),
            },
        })

    pe_values = [safe_num(x["valuation"].get("pe_ttm")) for x in candidates]
    pb_values = [safe_num(x["valuation"].get("pb_mrq")) for x in candidates]
    peer_values = {"pe": [x for x in pe_values if x is not None and x > 0],
                   "pb": [x for x in pb_values if x is not None and x > 0]}
    for row in candidates:
        score_stock(row, peer_values)
    preliminary = sorted(candidates, key=lambda x: (x.get("score") or 0, x["turnover_yuan"] or 0), reverse=True)
    report = args.report or latest_report_period()
    symbols_for_financials = [x["thscode"] for x in preliminary[:args.financial_limit]]
    financials = fetch_financials(client, symbols_for_financials, report, args.financial_limit)
    for row in candidates:
        if row["thscode"] in financials:
            row["financial"] = financials[row["thscode"]]
            score_stock(row, peer_values)

    candidates.sort(key=lambda x: (x.get("score") or 0, x["turnover_yuan"] or 0), reverse=True)
    pct = [safe_num(x.get("price_change_ratio_pct")) for x in market]
    valid_pct = [x for x in pct if x is not None]
    summary = {
        "market_symbols": len(market), "mainboard_symbols": len(mainboard),
        "eligible_candidates": len(candidates),
        "up_count": sum(x > 0 for x in valid_pct), "down_count": sum(x < 0 for x in valid_pct),
        "flat_count": sum(x == 0 for x in valid_pct),
        "mainboard_turnover_yuan": round(sum(safe_num(x.get("turnover")) or 0 for x in mainboard), 2),
        "financial_covered": sum(any(v is not None for v in (x["financial"].get("indicators") or {}).values()) for x in candidates),
        "industry_indexes": industry_data.get("total_indexes", 0),
        "industry_quotes": industry_data.get("count", 0),
        "financial_errors": sum(bool(x["financial"].get("error")) for x in candidates),
        "technical_covered": sum(bool(x["technical"]) for x in candidates),
        "重点观察": sum(x["decision"] == "重点观察" for x in candidates),
        "观察": sum(x["decision"] == "观察" for x in candidates),
    }
    errors = {k: v["_error"] for k, v in aux.items() if isinstance(v, dict) and v.get("_error")}
    if industry_data.get("_error"):
        errors["industries"] = industry_data["_error"]
    return {
        "schema_version": 1, "generated_at": datetime.now(timezone.utc).isoformat(),
        "market_timestamp_ms": market_ts, "financial_report": report,
        "universe": "沪深主板（排除ST/退市风险名称；创业板、科创板、北交所不纳入）",
        "method": "启发式横截面评分；按有数据的维度动态归一权重；不是收益概率或买卖建议。",
        "summary": summary, "stocks": candidates,
        "market_events": {
            "industry_leaders": industry_data.get("leaders", []),
            "industry_laggards": industry_data.get("laggards", []),
            "hot": (aux.get("hot") or {}).get("item", []),
            "skyrocket": (aux.get("skyrocket") or {}).get("item", []),
            "dragon_tiger": (dt_data.get("stock_items") or []),
            "abnormal": (aux.get("abnormal") or {}).get("item", []),
            "limit_up": (aux.get("limit_up") or {}).get("item", []),
        },
        "data_gaps": errors,
        "sources": ["同花顺 A 股代码表（股票名称、上市状态）", "同花顺行业指数目录与行情快照", "同花顺行情快照", "同花顺估值快照", "同花顺财务指标", "同花顺龙虎榜/热榜/异动/涨停池",
                    "本地 DuckDB 日线（如可用；技术指标明确标注历史日期）"],
    }


def main() -> int:
    parser = argparse.ArgumentParser(description="Build HiThink main-board stock screener snapshot")
    parser.add_argument("--output", default=str(DEFAULT_OUTPUT))
    parser.add_argument("--db-path", default=str(DEFAULT_DB))
    parser.add_argument("--min-turnover", type=float, default=20_000_000, help="minimum daily turnover in CNY")
    parser.add_argument("--financial-limit", type=int, default=80, help="maximum single-stock financial indicator requests")
    parser.add_argument("--report", default=None, help="report period such as 2026-3; default selects latest expected quarter")
    parser.add_argument("--pause", type=float, default=0.25, help="seconds between API calls")
    args = parser.parse_args()
    payload = build(args)
    output = Path(args.output).expanduser()
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(payload, ensure_ascii=False, indent=2, default=str), encoding="utf-8")
    print(json.dumps({"output": str(output), "summary": payload["summary"], "data_gaps": payload["data_gaps"]},
                     ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
