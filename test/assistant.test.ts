import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { maxCostUSD, messageCostUSD, MODEL, REFUSAL_REPLY, runChat } from "../lib/assistant";
import type { ChatEvent } from "../lib/events";

/** What the page ends up showing. */
const shown = (events: ChatEvent[]) =>
  events.reduce((s, e) => (e.type === "text" ? s + e.text : e.type === "replace" ? e.text : s), "");

/** A stand-in for the SDK client: streams the given text and returns a final message. */
function fakeClient(chunks: string[], stopReason = "end_turn") {
  const calls: Record<string, unknown>[] = [];
  const client = {
    beta: {
      messages: {
        stream(params: Record<string, unknown>) {
          calls.push(params);
          return {
            async *[Symbol.asyncIterator]() {
              for (const text of chunks) {
                yield { type: "content_block_delta", index: 0, delta: { type: "text_delta", text } };
              }
            },
            async finalMessage() {
              return {
                model: MODEL,
                stop_reason: stopReason,
                usage: {
                  input_tokens: 100,
                  output_tokens: 50,
                  cache_read_input_tokens: 2000,
                  cache_creation_input_tokens: 0,
                },
              };
            },
          };
        },
      },
    },
  };
  return { client: client as unknown as Anthropic, calls };
}

describe("runChat", () => {
  it("streams the answer and reports usage and cost", async () => {
    const { client, calls } = fakeClient(["You can turn on two-factor ", "sign-in under Settings. ", "Done!"]);
    const seen: ChatEvent[] = [];
    const result = await runChat(client, [{ role: "user", content: "How do I add 2FA?" }], (t) => seen.push(t));

    expect(shown(seen)).toBe("You can turn on two-factor sign-in under Settings. Done!");
    expect(result.text).toBe(shown(seen));
    expect(seen.at(-1)).toEqual({ type: "done", truncated: false });
    expect(result.stopReason).toBe("end_turn");
    expect(result.costUSD).toBeCloseTo((100 * 4 + 50 * 20 + 2000 * 0.2) / 1_000_000);

    const params = calls[0];
    expect(params.model).toBe("claude-opus-5-5");
    expect(params.fallbacks).toBe("default");
    expect(params.betas).toEqual(["server-side-fallback-2026-07-01"]);
    expect(params.messages).toEqual([{ role: "user", content: "How do I add 2FA?" }]);
  });

  it("redacts personal data the model writes", async () => {
    const { client } = fakeClient(["Email jane@", "example.com for help."]);
    const result = await runChat(client, [{ role: "user", content: "Who do I contact?" }], () => {});
    expect(result.text).toBe("Email [email] for help.");
    expect(result.outputRedactions).toEqual({ email: 1 });
  });

  it("takes back what was streamed before a refusal", async () => {
    const { client } = fakeClient(["First sentence. ", "Partial"], "refusal");
    const seen: ChatEvent[] = [];
    const result = await runChat(client, [{ role: "user", content: "x" }], (t) => seen.push(t));
    expect(result.text).toBe(REFUSAL_REPLY);
    expect(seen[0]).toEqual({ type: "text", text: "First sentence." });
    expect(shown(seen)).toBe(REFUSAL_REPLY);
  });

  it("says when an answer hit the length cap, and fails on an empty one", async () => {
    const seen: ChatEvent[] = [];
    await runChat(fakeClient(["Step 1"], "max_tokens").client, [{ role: "user", content: "x" }], (e) => seen.push(e));
    expect(seen.at(-1)).toEqual({ type: "done", truncated: true });
    await expect(runChat(fakeClient([]).client, [{ role: "user", content: "x" }], () => {})).rejects.toThrow("no text");
  });
});

describe("cost", () => {
  const u = { input_tokens: 100, output_tokens: 50, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 };

  it("adds up every attempt when a fallback model answered", () => {
    const iterations = [{ type: "message", ...u }, { type: "fallback_message", ...u }];
    expect(messageCostUSD({ ...u, iterations })).toBeCloseTo((100 * 4 + 50 * 20 + 100 * 5 + 50 * 25) / 1_000_000);
    expect(messageCostUSD(u)).toBeCloseTo((100 * 4 + 50 * 20) / 1_000_000);
  });

  it("sets aside more than a full-length reply costs", () => {
    expect(maxCostUSD([{ role: "user", content: "Hi" }])).toBeGreaterThan((4096 * 20) / 1_000_000);
  });
});
