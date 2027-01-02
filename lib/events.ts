// What the chat route streams to the page: one JSON object per line. Plain text couldn't say that an
// answer was withdrawn or failed halfway, and the page would show the error as if it were an answer.

export type ChatEvent =
  | { type: "text"; text: string }
  /** Show this instead of everything so far. */
  | { type: "replace"; text: string }
  | { type: "done"; truncated: boolean }
  | { type: "error"; message: string };

const encoder = new TextEncoder();
export const encodeEvent = (event: ChatEvent) => encoder.encode(`${JSON.stringify(event)}\n`);

export async function* readEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<ChatEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let pending = "";
  for (;;) {
    const { done, value } = await reader.read();
    pending += done ? decoder.decode() : decoder.decode(value, { stream: true });
    const lines = pending.split("\n");
    pending = lines.pop()!;
    for (const line of lines) if (line) yield JSON.parse(line) as ChatEvent;
    if (done) return;
  }
}
