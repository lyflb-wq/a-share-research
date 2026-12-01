# A-share Research

A zero-cost, explainable candidate scanner for Shanghai/Shenzhen main-board shares. Research-only; no brokerage integration or automatic trading.

## MVP scope
- Filter Shanghai main board (600/601/603/605) and Shenzhen main board (000/001/002/003); exclude ST and delisting-risk names.
- Snapshot market breadth/risk regime.
- Screen liquid stocks and compute setup indicators (trend, returns, volume change, volatility compression, proximity to recent highs).
- Export candidate and market-context CSV files.
- Best-effort industry-board breadth module (optional; API failures are nonfatal).
- Cache fetched data to reduce requests.

## Run
Python 3.10+:
```bash
python -m venv .venv
# Windows: .venv\\Scripts\\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
python src/scanner.py
```
Run tests: `python -m pytest`.

## Limitations
Universe is liquidity-filtered to a configurable maximum, not exhaustive. Current score is a heuristic, not a calibrated probability or recommendation. No point-in-time financial statements, historical delisted universe, catalyst/news, benchmark-relative industry factor in stock scoring, or walk-forward backtest yet. Snapshot market breadth uses simple proxies and should be validated. Data-source API changes/rate limits may interrupt retrieval.
