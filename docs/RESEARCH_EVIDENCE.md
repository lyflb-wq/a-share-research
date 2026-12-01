# Research evidence framework

## Purpose
The scanner's technical score is a research-priority heuristic, not a probability or recommendation. This framework tracks factual support independently from that score.

## Evidence layers and source hierarchy

| Layer | Evidence to collect | Preferred sources | Current state |
|---|---|---|---|
| Market | breadth, turnover, index trend, style, volatility | exchanges, official index data, market snapshots | Snapshot exists; some fields are estimates |
| Technical | adjusted OHLCV, trend, momentum, volume, ATR, invalidation | BaoStock and independently cross-checked market data | Daily-bar pipeline exists |
| Sector | industry mapping, relative strength, prices, capacity, inventory, orders | exchange classifications, official industry data, filings | Not connected |
| Fundamental | revenue, profit, margins, cash flow, debt, receivables, guidance | SSE/SZSE/BSE filings, CNINFO, company announcements | Not connected |
| Valuation | PE/PB/PS/PCF, industry and own-history percentiles | dated valuation snapshots and financial statements | Snapshot table exists; percentiles absent |
| Capital | turnover, block trades, margin balance, fund holdings, institutional flow | exchanges, China Securities Finance, fund reports | Not connected |
| Catalyst | contracts/orders, policy, capacity, price changes, regulatory events | official announcements, ministries, exchanges, filings | Not connected |

## Evidence record contract
Every evidence item must carry category, field, value, unit, source_name, source_url, published_at, collected_at, data_date, verification_status, method and optional notes.

Verification status must distinguish verified, cross_checked, single_source, unverified, stale and conflict. Announcement time and data-effective time are separate. Financial data must retain both report period and publication date. Current web pages must not be treated as historical knowledge available before publication.

## Confidence and gating
- Evidence coverage measures completeness only; it is not an investment score.
- A missing field is unknown, never zero.
- Do not promote a candidate to high-priority research until technical evidence is current, at least one independent sector indicator and one company fundamental indicator are verified, the valuation date is explicit, and any cited catalyst links to a primary source.
- Conflicting sources remain visible; never silently select the favorable value.
- Stale evidence is downgraded, not silently reused.
- Keep technical ranking and evidence sufficiency as separate dimensions.

## Build sequence
1. Establish evidence schema and missing-field reporting.
2. Add official filing and financial-statement ingestion with report-period/publication-time separation.
3. Add sector classification and industry time series.
4. Add dated valuation history and industry/own-history percentiles.
5. Add capital-flow data only where stable, attributable sources exist; distinguish observed flow from vendor estimates.
6. Add policy/event ingestion with primary-source links and per-stock relevance mapping.
7. Store evidence snapshots and evaluate outcomes without look-ahead bias.

## Current limitation
Only market snapshot and technical history are materially available in the current scanner. Sector, fundamental, valuation-percentile, capital-flow and catalyst layers remain gaps until source adapters and persistence are implemented.
