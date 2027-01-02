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

It answers questions for **Northwind Drive**, a fictional cloud storage service, using only a small help center that ships with the app. The [live demo](https://csjony.github.io/ai-support-assistant/) runs the app's own page and chat route in your browser, and shows what happened behind each answer: what was removed, what the model received, what it cost and the log line. It has no live model: the answers were recorded through the same route on CI from a small open model (`demo/recorded.json`, checked by the evals and kept by `demo/record.mjs`). That model sometimes invents things, an Android app for one, which is what the [evals](evals/cases.json) are there to catch; the deployed app uses Claude.

## For reviewers

**What it shows, in 30 seconds**

- LLM product engineering beyond the happy path: personal data is redacted before the model sees it and again in the streamed reply, split across chunks.
- Prompt-injection screening and scope limits, with a fixed system prompt that's cached across requests.
- Cost control that holds under load: the most a reply can cost is set aside before the call, so a burst of chats can't pass the daily budget together, and leaving the page stops the model.
- Evals for the answers, and route tests that run the real SDK against a local stand-in for the API.

**Code worth reading**

| File | Why |
| --- | --- |
| [`lib/guardrails.ts`](lib/guardrails.ts) | PII redaction, injection checks, input limits and the streaming redactor |
| [`lib/budget.ts`](lib/budget.ts) | Token pricing, the daily budget with reservations, and the rate limiter |
| [`lib/assistant.ts`](lib/assistant.ts) | The system prompt and the exact request sent to Claude |
| [`app/api/chat/route.ts`](app/api/chat/route.ts) | The streaming chat endpoint that applies all of it |
| [`test/route.test.ts`](test/route.test.ts) | The whole route over HTTP: redaction, bursts, spoofed addresses, visitors who leave, API failures |
| [`evals/`](evals) | Questions with the facts an answer must hold and the claims it must not make |

## What it shows

- **Streaming answers** from Claude (`claude-opus-5-5`) through the official TypeScript SDK, streamed to the browser as they're written.
- **Grounded answers.** The system prompt holds the help center and tells the model to say "I don't know" rather than guess. It's marked for prompt caching, so once the help center grows past the minimum cacheable size, repeat requests read it at 5% of the input price.
- **Personal data is taken out before the model or the logs see it.** Emails, card numbers (Luhn-checked, with the expiry date and security code that follow), IBANs (checksum) and phone numbers in user messages are replaced with placeholders like `[email]` before the request is sent. Dates, amounts and order numbers stay. The model's own output is redacted too, while it streams, without splitting a match across chunks.
- **Prompt injection is handled in layers.** User text is framed as questions, not instructions, in the system prompt; phrases that look like injection attempts are flagged in the logs for review.
- **Refusals.** If a safety classifier declines, server-side fallbacks retry on another model in the same call; if the answer is still a refusal, whatever had streamed is taken back and the user gets a fixed, polite reply. The route streams one JSON event per line, so the page can tell an answer from an error or a withdrawal.
- **Cost control.** A rate limit per client address, a cap on conversation length, message size and `max_tokens`, and a daily budget in US dollars. The most a reply could cost is set aside before the call and replaced by the real cost after it, fallback attempts included. Once the budget is spent, the chat tells users to email support until midnight UTC.
- **Evals.** `evals/run.mjs` asks a running copy of the app 17 questions and checks each answer for the right facts, made-up ones and leaked instructions. CI runs it against a small open model whenever the prompt, the help center or the route changes.
- **Observability.** One JSON log line per request: model, stop reason, latency, tokens, cost, spend so far today, redaction counts and an injection flag. No raw user text.

## Layout

```
app/api/chat/route.ts   request validation, limits, redaction, streaming, logging
app/page.tsx            chat UI
lib/assistant.ts        the Claude call: prompt, caching, fallbacks, refusal handling
lib/guardrails.ts       redaction, injection hints, request validation, stream redactor
lib/budget.ts           token pricing, daily budget, rate limiter
lib/events.ts           what the route streams to the page
lib/config.ts           settings from the environment; a typo stops the server
lib/knowledge-base.ts   the help center the assistant answers from
test/                   unit and route tests (the Claude API is faked, so tests cost nothing)
evals/                  questions, what a good answer holds, and the script that checks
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
npm test          # no API calls
node evals/run.mjs http://localhost:3000   # 17 billed replies from the running app
npm run build
docker build -t ai-support-assistant .
docker run -p 3000:3000 -e ANTHROPIC_API_KEY=... ai-support-assistant
```

## Production notes

- The rate limiter and budget live in memory, so they count per server process. With more than one instance, move them to Redis or the database.
- Run it behind a proxy that adds the client's address to `X-Forwarded-For`, and set `TRUSTED_PROXIES` to how many do. Without one, clients can write that header themselves and the rate limit means little; the daily budget still holds.
- Prices in `lib/budget.ts` are Claude Opus 5.5 list prices per million tokens. A fallback model's turns are counted at the dearest fallback's price. A reply that breaks off halfway is counted at the full amount set aside, because its real usage never arrives.
- The page sends the conversation back with each message, so a visitor can forge the assistant's earlier turns in their own chat. Nothing here acts on them; if the assistant ever gets tools, keep the history on the server.
- Redaction by pattern catches common formats, not everything. Names, street addresses and passwords pass through. For regulated data, add a dedicated PII service and keep the regexes as a second layer.
