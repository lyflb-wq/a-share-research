# Mac mini local research node (macOS)

This is an optional local research node. GitHub Actions and GitHub Pages remain the remote baseline; the Mac is not required for the site to work.

## Setup
1. Install Xcode command-line tools: `xcode-select --install` (skip if already installed).
2. Install Homebrew if absent, from its official installer at brew.sh.
3. Clone the repository and bootstrap:

```bash
git clone https://github.com/lyflb-wq/a-share-research.git
cd a-share-research
bash scripts/bootstrap_mac.sh
```

The bootstrap creates a Python virtual environment and installs requirements. It does not configure credentials, run scans, or call AI APIs.

## First local run
```bash
source .venv/bin/activate
python src/scanner.py
```

Review output and generated files before enabling scheduled execution. Local runs can use the same external market-data providers as cloud scans and may be throttled.

## Fundamental data collection
After a current AI research pack exists locally:
```bash
python src/fundamental_sync.py
```
This fetches vendor financial statement data and filing references for the pack candidates. It does not yet verify figures against PDFs or modify quantitative ranks.

## Storage / remote access
- Data cache and financial DuckDB are local under `data/`; do not commit cache or database files.
- Dashboard remains hosted at GitHub Pages.
- This node is not configured as a public web server. Do not expose it to the internet or port-forward it.
- Before automated scheduling, verify the first run and configure macOS sleep settings as appropriate.

## Schedule
A LaunchAgent template is provided under `scripts/launchd`. It is disabled from installation by default. Edit the path/interval and run it only after validating manual scans. The launch agent should run under the logged-in account; keep Mac awake during the intended run window.
