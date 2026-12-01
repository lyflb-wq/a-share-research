# AI Research Engine — cost-controlled integration plan

## Decision

- Primary provider: Volcengine Ark (火山引擎方舟), using an eligible free inference model.
- Initial mode: free quota only; enable the provider's "安心体验模式" / free-token-only mode before adding credentials.
- No paid fallback, no automatic model switching, no GPU hosting, and no model training.
- The model identifier is configuration, not hard-coded. Select an actually free-eligible model in the account console and verify its quota before enabling calls.
- The system remains research-only. No broker integration or automatic trading.

## Invocation policy (strict)

1. **At most one AI API request per trading day**, after the daily scan has completed successfully. Manual scans and intraday refreshes do not invoke AI.
2. Send a single compact batch containing market regime context and the highest-priority eligible candidate stocks. Do not call once per stock.
3. Only include candidates whose evidence pack changed materially since the previous AI report, or which have never been reviewed. If there is no material change, skip the call.
4. Limit each batch to at most five candidates initially. This is a research throughput limit, not a limit on the scanner's candidate universe or final recommendation count; unreviewed candidates remain queued.
5. Hard local budget: at most 12,000 input tokens and 4,000 output tokens per request; at most 12,000 estimated total tokens per trading day. Reject oversized payloads before network access.
6. Retry only transient network/HTTP 429/5xx failures, once, with backoff. Never retry quota exhaustion or authentication errors.
7. Cache reports by stock code + evidence fingerprint + prompt version. Identical inputs must not trigger another request.
8. Persist call date, model ID, prompt version, input/output token usage, request status, quota/error response, evidence fingerprint, and report. Never store API keys in repository files or logs.
9. If the provider quota is exhausted, API access is disabled, or usage cannot be verified, fail closed: skip AI and keep the quantitative scanner operating normally.
10. No fallback provider in phase one. This avoids accidental duplicate calls and fragmented quotas.

## Research output contract

For each candidate, require structured output containing:
- thesis and why the opportunity is timely;
- supporting evidence, each tied to an evidence ID/source URL and publication date;
- catalyst and expected 3–12 week mechanism;
- market/sector/flow confirmation and contrary evidence;
- financial quality and valuation caveats;
- principal risks and explicit thesis invalidation conditions;
- unknown or conflicting fields;
- confidence label with explanation (not a fabricated probability).

The model must not invent missing data, prices, financial values, source URLs, or publication dates. Unknown stays unknown. Numeric values and derived indicators come from the validated data pipeline, not model arithmetic.

## Evaluation and promotion rules

- AI output is advisory research, not a replacement for the quantitative score or evidence sufficiency gates.
- Do not allow AI-generated sentiment or narrative to directly raise a stock's numeric ranking in phase one.
- Store immutable dated reports and measure their subsequent 3/6/12-week outcomes without look-ahead bias.
- Compare AI-reviewed candidates with the scanner-only baseline. Keep the AI feature only if it demonstrates measurable incremental value.
- Show "AI unavailable / not reviewed" explicitly; never imply a candidate was reviewed when the API was skipped.

## Required user setup before activation

The user must create an Ark API key and add it as a GitHub Actions repository secret (for example, `ARK_API_KEY`). The user should first enable the provider's free-token-only / 安心体验 mode and confirm the selected model displays a free quota. Do not request or accept the secret in chat. No AI API call can occur until this secret is configured.

## Official provider policy references

- Free inference quota: https://console.volcengine.com/ark/region:cn-beijing/docs/free-inference-quota
- Free-token-only / 安心体验 mode: https://console.volcengine.com/ark/region:cn-beijing/docs/free-tokens-only-mode
