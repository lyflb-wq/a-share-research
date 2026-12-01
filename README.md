# A-share Research

A zero-cost research scanner for Shanghai/Shenzhen main-board stocks. Research and candidate ranking only; no brokerage integration or automated trading.

## MVP
- Main-board universe: Shanghai 600/601/603/605 and Shenzhen 000/001/002/003 prefixes.
- Excludes ST and delisting-risk names.
- Daily data via AKShare Eastmoney interfaces.
- Technical pre-screen and explainable scores for accumulation/setup, initial breakout, and overheating.
- Cache and CSV report output.
- This first version is a heuristic scanner, not calibrated predictive probabilities.

## Setup
Python 3.10+

```bash
python -m venv .venv
# Windows: .venv\\Scripts\\activate
# macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
python src/scanner.py
```

Outputs under `reports/`; cached data under `data/cache/`.

## Limitations
No point-in-time financial data, delisted-stock universe, verified institutional-flow data, industry/event catalyst module, or walk-forward backtest yet. Avoid interpreting ranks as buy signals. Data providers may rate-limit or change interfaces.
