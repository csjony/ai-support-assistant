# AI support assistant

A customer support chat built on the Claude API, with the guardrails a real product needs: personal data redaction, scope limits, rate limiting, a daily spending cap and structured logs.

It answers questions for **Northwind Drive**, a fictional cloud storage service, using only a small help center that ships with the app.

> Portfolio project, built with AI-assisted engineering.

**[Try the guardrails](https://csjony.github.io/ai-support-assistant/)**: the demo page bundles the app's own guardrail code (`lib/guardrails.ts`, `lib/budget.ts` and the request builder in `lib/assistant.ts`) for the browser. Type a message and see what Claude would receive after redaction, whether it's flagged as an injection attempt, the exact API request and the log line; stream a reply through the output redactor; hit the rate limit; and price a reply against the daily budget. CI checks the page in a real browser before publishing it, with screenshots of the chat. Live answers need an Anthropic API key, so the page doesn't call the model.

## What it shows

- **Streaming answers** from Claude (`claude-opus-5-5`) through the official TypeScript SDK, streamed to the browser as they're written.
- **Grounded answers.** The system prompt holds the help center and tells the model to say "I don't know" rather than guess. It's marked for prompt caching, so once the help center grows past the minimum cacheable size, repeat requests read it at 5% of the input price.
- **Personal data never reaches the model or the logs.** Emails, card numbers (Luhn-checked), IBANs and phone numbers in user messages are replaced with placeholders like `[email]` before the request is sent. The model's own output is redacted too, while it streams, without splitting a match across chunks.
- **Prompt injection is handled in layers.** User text is framed as questions, not instructions, in the system prompt; phrases that look like injection attempts are flagged in the logs for review.
- **Refusals.** If a safety classifier declines, server-side fallbacks retry on another model in the same call; if the answer is still a refusal, the user gets a fixed, polite reply.
- **Cost control.** A per-IP rate limit, a cap on conversation length and message size, a `max_tokens` cap, and a daily budget in US dollars computed from the token usage of each reply. Once the budget is spent, the chat tells users to email support until midnight UTC.
- **Observability.** One JSON log line per request: model, stop reason, latency, tokens, cost, spend so far today, redaction counts and an injection flag. No raw user text.

## Layout

```
app/api/chat/route.ts   request validation, limits, redaction, streaming, logging
app/page.tsx            chat UI
lib/assistant.ts        the Claude call: prompt, caching, fallbacks, refusal handling
lib/guardrails.ts       redaction, injection hints, request validation, stream redactor
lib/budget.ts           token pricing, daily budget, rate limiter
lib/knowledge-base.ts   the help center the assistant answers from
test/                   unit tests (the Claude client is faked, so tests cost nothing)
```

## Run it

Needs Node 22.

```bash
npm install
ant auth login   # or set ANTHROPIC_API_KEY
npm run dev
```

Open http://localhost:3000. Settings are in `.env.example`. A deployed server needs `ANTHROPIC_API_KEY` set in its environment.

```bash
npm test          # 20 unit tests, no API calls
npm run build
docker build -t ai-support-assistant .
docker run -p 3000:3000 -e ANTHROPIC_API_KEY=... ai-support-assistant
```

## Production notes

- The rate limiter and budget live in memory, so they count per server process. With more than one instance, move them to Redis or the database.
- Prices in `lib/budget.ts` are Claude Opus 5.5 list prices per million tokens. If a fallback model answers, its cost is an estimate.
- Regex redaction catches common formats, not everything. For regulated data, add a dedicated PII service and keep the regexes as a second layer.
