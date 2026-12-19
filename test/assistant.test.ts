import type Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { MODEL, REFUSAL_REPLY, runChat } from "../lib/assistant";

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
    const seen: string[] = [];
    const result = await runChat(client, [{ role: "user", content: "How do I add 2FA?" }], (t) => seen.push(t));

    expect(seen.join("")).toBe("You can turn on two-factor sign-in under Settings. Done!");
    expect(result.text).toBe(seen.join(""));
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

  it("replaces a refusal with a fixed reply", async () => {
    const { client } = fakeClient(["Partial"], "refusal");
    const seen: string[] = [];
    const result = await runChat(client, [{ role: "user", content: "x" }], (t) => seen.push(t));
    expect(result.text).toBe(REFUSAL_REPLY);
    expect(seen.join("")).toContain(REFUSAL_REPLY);
  });
});
