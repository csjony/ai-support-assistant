<div align="center">

# AI support assistant

**A customer support chat on the Claude API with the guardrails a real product needs: PII redaction, injection checks, rate limits, a daily spending cap and structured logs.**

<p><a href="https://csjony.github.io/ai-support-assistant/"><img alt="Try the chat" src="https://img.shields.io/badge/Live%20demo-try%20the%20chat-3d2c8d?style=for-the-badge"></a></p>

<p><a href="https://github.com/csjony/ai-support-assistant/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/csjony/ai-support-assistant/actions/workflows/ci.yml/badge.svg"></a>
<a href="https://github.com/csjony/ai-support-assistant/actions/workflows/pages.yml"><img alt="Demo site build" src="https://github.com/csjony/ai-support-assistant/actions/workflows/pages.yml/badge.svg"></a><br>
<img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-3178C6?style=flat-square&logo=typescript&logoColor=white">
<img alt="Next.js" src="https://img.shields.io/badge/Next.js-000000?style=flat-square&logo=nextdotjs&logoColor=white">
<img alt="Claude API" src="https://img.shields.io/badge/Claude%20API-D97757?style=flat-square&logo=anthropic&logoColor=white">
<img alt="Vitest" src="https://img.shields.io/badge/Vitest-6E9F18?style=flat-square&logo=vitest&logoColor=white">
<img alt="license MIT" src="https://img.shields.io/badge/license%20MIT-64748b?style=flat-square"></p>

</div>

> Portfolio project, built with AI-assisted engineering.

![Support assistant walkthrough: the chat, personal data taken out before the model sees it, and an attempt to break the rules flagged](docs/walkthrough.gif)

It answers questions for **Northwind Drive**, a fictional cloud storage service, using only a small help center that ships with the app. The [live demo](https://csjony.github.io/ai-support-assistant/) runs the app's own page and chat route in your browser, and shows what happened behind each answer: what was removed, what the model received, what it cost and the log line. It has no live model: the answers were recorded through the same route on CI from a small open model (`demo/recorded.json`, made by `demo/record.mjs`). That model invented an Android app when asked about one, so that question is left out; the deployed app uses Claude.

## For reviewers

**What it shows, in 30 seconds**

- LLM product engineering beyond the happy path: personal data is redacted before the model sees it and again in the streamed reply, split across chunks.
- Prompt-injection screening and scope limits, with a fixed system prompt that's cached across requests.
- Cost control: per-user rate limits and a daily budget priced from token usage, including prompt-cache reads.
- Structured JSON logs without personal data, and unit tests for every guardrail.

**Code worth reading**

| File | Why |
| --- | --- |
| [`lib/guardrails.ts`](lib/guardrails.ts#L50) | PII redaction, injection checks, input limits and the streaming redactor |
| [`lib/budget.ts`](lib/budget.ts) | Token pricing, the daily budget and the rate limiter |
| [`lib/assistant.ts`](lib/assistant.ts) | The system prompt and the exact request sent to Claude |
| [`app/api/chat/route.ts`](app/api/chat/route.ts) | The streaming chat endpoint that applies all of it |
| [`test/guardrails.test.ts`](test/guardrails.test.ts) | Tests, including PII split across stream chunks |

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
npm test          # 21 unit tests, no API calls
npm run build
docker build -t ai-support-assistant .
docker run -p 3000:3000 -e ANTHROPIC_API_KEY=... ai-support-assistant
```

## Production notes

- The rate limiter and budget live in memory, so they count per server process. With more than one instance, move them to Redis or the database.
- Prices in `lib/budget.ts` are Claude Opus 5.5 list prices per million tokens. If a fallback model answers, its cost is an estimate.
- Regex redaction catches common formats, not everything. For regulated data, add a dedicated PII service and keep the regexes as a second layer.
