# AI Research Engine — provider-neutral, free-first integration plan

## Current implementation stage

- API integration is deliberately **not activated**. No API key is required for the current workflow.
- After each successful full scan, GitHub Actions runs `src/ai_research.py` locally and generates:
  - `site/data/ai_research_pack.json`: structured machine-readable research input.
  - `reports/ai_research_pack.md`: human-readable research brief.
- Pack generation makes no network calls and incurs no model/API cost.
- The pack contains all candidates meeting the current technical observation states and score threshold; it does not impose a fixed recommendation quota.
- The pack fingerprint supports deduplication and future cache keys.
- Scanner fields are explicitly marked as not independently verified when field-level source URLs/publication dates are absent. Unknowns remain unknown.

## Provider selection — pending evening setup

No provider is selected or called yet. Compare the available options using the same fixed evaluation set:
1. Google Gemini API free tier (model and quota must be verified in the account console).
2. OpenAI API (ChatGPT web free access is separate from API billing; check whether the API account has any promotional credit).
3. A domestic provider with a verified free quota and suitable data-handling terms.

Selection criteria: factual accuracy against primary filings, fabricated-source rate, financial-statement interpretation, Chinese industry/policy reasoning, risk detection, context length, rate limits, data retention/training terms, and actual cost.

Do not assume a free tier is unlimited or permanent. Record the exact model ID, quota, region, data-use terms, and verification date before activation.

## Invocation policy (only after explicit user setup)

1. No request until the user configures a key and explicitly authorizes activation.
2. Free-quota-only mode; no paid fallback, no automatic provider switching, no automatic top-ups.
3. At most one batch request per trading day after a successful daily scan. Manual and intraday scans do not invoke AI.
4. Cache by evidence fingerprint + prompt version + model ID; identical evidence must not trigger duplicate calls.
5. Preflight the provider quota and local token budget. If quota/cost cannot be verified, fail closed.
6. Never put API keys in source files, dashboard JavaScript, reports, or logs. Use GitHub Actions repository secrets.
7. AI output is advisory; quantitative values and scores remain owned by deterministic code until independent walk-forward validation demonstrates incremental value.
8. Persist model ID, prompt version, timestamp, token usage, status, fingerprint, and output. Do not send private holdings or personal account data.

## Research output contract

For each candidate, require:
- thesis and 3–12 week catalyst mechanism;
- supporting evidence with primary-source URL, publication date, and evidence ID;
- contrary evidence and market/sector/flow confirmation;
- financial quality and valuation caveats;
- risks and explicit thesis invalidation conditions;
- unknown or conflicting fields;
- confidence label with explanation, not fabricated probability.

The model must separate verified facts, scanner-derived observations, hypotheses, and unknowns. It must not invent financial values, prices, source URLs, dates, or calculations. It must not issue orders or alter quantitative scores.

## Evaluation and promotion rules

- AI output is research assistance, not a replacement for evidence sufficiency gates.
- Measure AI-reviewed candidates' subsequent 3/6/12-week outcomes against the scanner-only baseline, without look-ahead bias or survivorship bias.
- Keep the feature only if it demonstrates measurable incremental value.
- Dashboard must show "AI unavailable / not reviewed" when no successful model analysis exists.

## Evening setup checklist

- Confirm the chosen provider's current free quota and data-use terms.
- Create an API key in the provider console.
- Add it as a GitHub Actions repository secret; do not paste it into chat.
- Start with a manual one-off test after explicit approval. Verify the request count, model ID, token usage, quota behavior, and cost before enabling the daily schedule.

## Official reference links

- Gemini API pricing: https://ai.google.dev/gemini-api/docs/pricing
- Gemini API key / AI Studio: https://aistudio.google.com/
- OpenAI API pricing: https://openai.com/api/pricing/
- OpenAI API billing: https://help.openai.com/en/articles/8156019
