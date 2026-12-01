#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
cd "$ROOT"
if ! command -v python3 >/dev/null 2>&1; then
  echo "python3 not found. Install Python 3.11+ (Homebrew: brew install python@3.11) and retry."
  exit 1
fi
python3 -m venv .venv
source .venv/bin/activate
python -m pip install --upgrade pip
pip install -r requirements.txt
python -m compileall -q src
python -m pytest -q
echo "Bootstrap and tests complete. Manual first scan: source .venv/bin/activate && python src/scanner.py"
