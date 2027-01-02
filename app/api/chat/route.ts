import Anthropic from "@anthropic-ai/sdk";
import { randomUUID } from "node:crypto";
import { maxCostUSD, runChat } from "@/lib/assistant";
import { clientKey, DailyBudget, RateLimiter } from "@/lib/budget";
import { readConfig } from "@/lib/config";
import { type ChatEvent, encodeEvent } from "@/lib/events";
import { LIMITS, looksLikeInjection, redactPII, validateTurns } from "@/lib/guardrails";
import { log } from "@/lib/logger";

export const runtime = "nodejs";

// Module-level, so they live for as long as the server process.
const config = readConfig();
const budget = new DailyBudget(config.dailyBudgetUSD);
const limiter = new RateLimiter(config.ratePerMinute, 60_000);
let client: Anthropic | undefined;

/** The body as text, or undefined once it passes the size limit, without reading the rest. */
async function readBody(req: Request): Promise<string | undefined> {
  const decoder = new TextDecoder();
  let size = 0;
  let text = "";
  for (const reader = req.body?.getReader(); reader; ) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > LIMITS.maxBodyBytes) {
      await reader.cancel();
      return undefined;
    }
    text += decoder.decode(value, { stream: true });
  }
  return text + decoder.decode();
}

export async function POST(req: Request) {
  const requestId = randomUUID();
  const reject = (status: number, reason: string, error: string, headers?: Record<string, string>) => {
    log("chat.rejected", { requestId, reason });
    return Response.json({ error }, { status, headers: { "X-Request-Id": requestId, ...headers } });
  };

  if (!limiter.allow(clientKey(req.headers.get("x-forwarded-for"), config.trustedProxies))) {
    return reject(429, "rate_limit", "Too many messages. Please wait a minute.", { "Retry-After": "60" });
  }
  // Other sites can post plain text here from a visitor's browser, but not JSON: that needs CORS.
  if (!/^application\/json\b/i.test(req.headers.get("content-type") ?? "")) {
    return reject(415, "invalid_request", "The request must be JSON.");
  }
  let body: unknown;
  try {
    const text = await readBody(req);
    if (text === undefined) return reject(413, "invalid_request", "This conversation is too long. Please start a new one.");
    body = JSON.parse(text);
  } catch {
    return reject(400, "invalid_request", "The request body must be JSON.");
  }
  const checked = validateTurns(body);
  if ("error" in checked) return reject(400, "invalid_request", checked.error);

  // Redacted here, before anything is sent to the model or logged.
  const inputRedactions: Record<string, number> = {};
  const turns = checked.turns.map((t) => {
    const { text, counts } = redactPII(t.content);
    for (const [k, v] of Object.entries(counts)) inputRedactions[k] = (inputRedactions[k] ?? 0) + v;
    return { ...t, content: text };
  });
  const injectionSuspected = looksLikeInjection(turns[turns.length - 1].content);

  const reservation = budget.reserve(maxCostUSD(turns));
  if (!reservation) {
    return reject(503, "daily_budget", "The assistant is resting for today. Please email support@northwind.example.");
  }

  const started = Date.now();
  const abort = new AbortController();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const emit = (event: ChatEvent) => {
        if (!abort.signal.aborted) controller.enqueue(encodeEvent(event));
      };
      // If the reply breaks off once the model has begun, its tokens are billed but never reported
      // to us, so the full amount set aside is kept. Before that, nothing was billed.
      let cost = 0;
      try {
        // Reads ANTHROPIC_API_KEY from the environment. A chat can't wait the SDK's ten minutes.
        client ??= new Anthropic({ timeout: 60_000 });
        const result = await runChat(client, turns, emit, {
          signal: abort.signal,
          onStart: () => (cost = reservation.usd),
        });
        cost = result.costUSD;
        budget.settle(reservation, cost);
        log("chat.completed", {
          requestId,
          model: result.servedBy,
          stopReason: result.stopReason,
          latencyMs: Date.now() - started,
          ...result.usage,
          costUSD: Number(cost.toFixed(6)),
          spentTodayUSD: Number(budget.spentToday.toFixed(4)),
          inputRedactions,
          outputRedactions: result.outputRedactions,
          injectionSuspected,
          turns: turns.length,
        });
      } catch (err) {
        budget.settle(reservation, cost);
        const costUSD = Number(cost.toFixed(6));
        if (abort.signal.aborted) {
          log("chat.cancelled", { requestId, latencyMs: Date.now() - started, costUSD });
        } else {
          const status = err instanceof Anthropic.APIError ? err.status : undefined;
          log("chat.failed", { requestId, status, error: err instanceof Error ? err.name : "unknown", costUSD });
          emit({ type: "error", message: "Sorry, something went wrong. Please try again." });
        }
      } finally {
        if (!abort.signal.aborted) controller.close();
      }
    },
    // The visitor closed the page or pressed Stop: stop paying for the answer too.
    cancel() {
      abort.abort();
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      // nginx would otherwise hold the answer back and deliver it in one piece.
      "X-Accel-Buffering": "no",
      "X-Request-Id": requestId,
    },
  });
}
