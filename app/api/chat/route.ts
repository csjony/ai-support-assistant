import Anthropic from "@anthropic-ai/sdk";
import { randomUUID } from "node:crypto";
import { runChat } from "@/lib/assistant";
import { DailyBudget, RateLimiter } from "@/lib/budget";
import { looksLikeInjection, redactPII, validateTurns } from "@/lib/guardrails";
import { log } from "@/lib/logger";

export const runtime = "nodejs";

// Module-level, so they live for as long as the server process.
const budget = new DailyBudget(Number(process.env.DAILY_BUDGET_USD ?? 5));
const limiter = new RateLimiter(Number(process.env.RATE_LIMIT_PER_MINUTE ?? 10), 60_000);
let client: Anthropic | undefined;

function json(status: number, error: string) {
  return Response.json({ error }, { status });
}

export async function POST(req: Request) {
  const requestId = randomUUID();
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";

  if (!limiter.allow(ip)) {
    log("chat.rejected", { requestId, reason: "rate_limit" });
    return json(429, "Too many messages. Please wait a minute.");
  }
  if (!budget.canSpend()) {
    log("chat.rejected", { requestId, reason: "daily_budget", spentUSD: budget.spentToday });
    return json(503, "The assistant is resting for today. Please email support@northwind.example.");
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json(400, "The request body must be JSON.");
  }
  const checked = validateTurns(body);
  if ("error" in checked) return json(400, checked.error);

  // Personal data never reaches the model or the logs.
  const inputRedactions: Record<string, number> = {};
  const turns = checked.turns.map((t) => {
    const { text, counts } = redactPII(t.content);
    for (const [k, v] of Object.entries(counts)) inputRedactions[k] = (inputRedactions[k] ?? 0) + v;
    return { ...t, content: text };
  });
  const injectionSuspected = looksLikeInjection(turns[turns.length - 1].content);

  client ??= new Anthropic(); // reads ANTHROPIC_API_KEY from the environment
  const started = Date.now();
  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      try {
        const result = await runChat(client!, turns, (chunk) => controller.enqueue(encoder.encode(chunk)));
        budget.record(result.costUSD);
        log("chat.completed", {
          requestId,
          model: result.servedBy,
          stopReason: result.stopReason,
          latencyMs: Date.now() - started,
          ...result.usage,
          costUSD: Number(result.costUSD.toFixed(6)),
          spentTodayUSD: Number(budget.spentToday.toFixed(4)),
          inputRedactions,
          outputRedactions: result.outputRedactions,
          injectionSuspected,
          turns: turns.length,
        });
      } catch (err) {
        const status = err instanceof Anthropic.APIError ? err.status : undefined;
        log("chat.failed", { requestId, status, error: err instanceof Error ? err.name : "unknown" });
        controller.enqueue(encoder.encode("\n\nSorry, something went wrong. Please try again."));
      } finally {
        controller.close();
      }
    },
  });

  return new Response(stream, {
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store", "X-Request-Id": requestId },
  });
}
