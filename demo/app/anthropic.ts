/**
 * Stands in for the Anthropic SDK: same stream, but the words come from recorded.json. Those
 * answers were recorded by sending each question through this app's own chat route.
 */
import recorded from "../recorded.json";
import { redactPII } from "../../lib/guardrails";
import { KNOWLEDGE_BASE } from "../../lib/knowledge-base";
import { update } from "./trace";

const STOP = new Set("a an and are can do does for from get how i in is it me my of on or the to what when with you your much many long put there this".split(" "));
const words = (s: string) => new Set((s.toLowerCase().match(/[a-z0-9]+/g) ?? []).filter((w) => !STOP.has(w)).map((w) => w.replace(/(ing|ed|es|s)$/, "")));

/** The recorded question that shares the most words, if it is close enough. */
function closest(question: string): string | undefined {
  const asked = words(question);
  let best = { score: 0, answer: "" };
  for (const r of recorded.answers) {
    const known = words(redactPII(r.question).text);
    const shared = [...asked].filter((w) => known.has(w)).length;
    const score = (2 * shared) / (asked.size + known.size || 1);
    if (score > best.score) best = { score, answer: r.answer };
  }
  return best.score >= 0.6 ? best.answer : undefined;
}

/** No recording fits: show the part of the help center the model would have answered from. */
function fromHelpCenter(question: string): string {
  const asked = words(question);
  const lines = KNOWLEDGE_BASE.split("\n").filter((l) => l.startsWith("- "));
  const ranked = lines
    .map((l) => ({ l: l.slice(2), n: [...words(l)].filter((w) => asked.has(w)).length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n);
  const note = "This demo has no live model, so I can only repeat answers recorded earlier.";
  return ranked.length
    ? `${note} The closest line in the help center is:\n\n${ranked[0].l}`
    : `${note} Nothing in the help center mentions that either, so the real assistant would say it doesn't know.`;
}

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const tokens = (s: string) => Math.ceil(s.length / 4);

export default class Anthropic {
  static APIError = class extends Error {
    status?: number;
  };
  beta = {
    messages: {
      stream(
        params: { system: { text: string }[]; messages: { role: string; content: string }[] },
        { signal }: { signal?: AbortSignal } = {},
      ) {
        const question = params.messages[params.messages.length - 1].content;
        const hit = closest(question);
        const answer = hit ?? fromHelpCenter(question);
        update({ request: params, recorded: hit !== undefined });
        return {
          async *[Symbol.asyncIterator]() {
            await wait(500);
            signal?.throwIfAborted();
            yield { type: "message_start" };
            for (const text of answer.match(/.{1,12}/gs) ?? []) {
              signal?.throwIfAborted();
              yield { type: "content_block_delta", delta: { type: "text_delta", text } };
              await wait(28);
            }
          },
          async finalMessage() {
            return {
              model: hit ? `${recorded.model} (recorded)` : "none",
              stop_reason: "end_turn",
              usage: {
                input_tokens: hit ? params.messages.reduce((n, m) => n + tokens(m.content), 0) : 0,
                output_tokens: hit ? tokens(answer) : 0,
                cache_read_input_tokens: hit ? tokens(params.system[0].text) : 0,
                cache_creation_input_tokens: 0,
              },
            };
          },
        };
      },
    },
  };
}
