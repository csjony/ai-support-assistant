// The app's own guardrail code, bundled for the demo page (esbuild, ESM). The page
// calls these exactly as the chat route does; nothing here talks to the Claude API.
export { KINDS } from "../lib/kinds";
export { LIMITS, looksLikeInjection, redactPII, StreamRedactor, validateTurns } from "../lib/guardrails";
export { costUSD, DailyBudget, PRICES, RateLimiter } from "../lib/budget";
export { buildRequest, maxCostUSD, MODEL, REFUSAL_REPLY } from "../lib/assistant";
