// The whole route over HTTP: the real SDK talks to a small local server that speaks the Messages API.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from "vitest";
import { type ChatEvent, readEvents } from "../lib/events";

type Handler = (res: ServerResponse, send: (event: Record<string, unknown>) => void, req: IncomingMessage) => unknown;

let api: Server;
let answer: Handler;
let received: { system: unknown; messages: { role: string; content: string }[] }[] = [];
let logs: Record<string, unknown>[] = [];

const usage = { input_tokens: 40, output_tokens: 1, cache_read_input_tokens: 700, cache_creation_input_tokens: 0 };
const begin = (send: (e: Record<string, unknown>) => void) => {
  send({
    type: "message_start",
    message: { id: "msg_1", type: "message", role: "assistant", model: "claude-opus-5-5", content: [], stop_reason: null, stop_sequence: null, usage },
  });
  send({ type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
};
const text = (t: string) => ({ type: "content_block_delta", index: 0, delta: { type: "text_delta", text: t } });
const says =
  (...chunks: string[]): Handler =>
  (res, send) => {
    begin(send);
    for (const c of chunks) send(text(c));
    send({ type: "content_block_stop", index: 0 });
    send({ type: "message_delta", delta: { stop_reason: "end_turn", stop_sequence: null }, usage: { ...usage, output_tokens: 30 } });
    send({ type: "message_stop" });
    res.end();
  };

beforeAll(async () => {
  api = createServer(async (req, res) => {
    let body = "";
    for await (const chunk of req) body += chunk;
    received.push(JSON.parse(body));
    await answer(
      res,
      (event) => {
        if (!res.headersSent) res.writeHead(200, { "Content-Type": "text/event-stream" });
        res.write(`event: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`);
      },
      req,
    );
  });
  await new Promise<void>((r) => api.listen(0, "127.0.0.1", r));
});
afterAll(() => {
  api.closeAllConnections();
  api.close();
});

beforeEach(() => {
  received = [];
  logs = [];
  vi.resetModules();
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
  vi.stubEnv("ANTHROPIC_BASE_URL", `http://127.0.0.1:${(api.address() as AddressInfo).port}`);
  vi.spyOn(console, "log").mockImplementation((line: string) => void logs.push(JSON.parse(line)));
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

const load = async (env: Record<string, string> = {}) => {
  for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);
  return (await import("../app/api/chat/route")).POST;
};
const ask = (content: string, headers: Record<string, string> = {}) =>
  new Request("http://app/api/chat", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...headers },
    body: JSON.stringify({ messages: [{ role: "user", content }] }),
  });
const events = async (res: Response) => {
  const all: ChatEvent[] = [];
  for await (const e of readEvents(res.body!)) all.push(e);
  return all;
};

it("answers, and keeps personal data out of both the request and the log", async () => {
  const POST = await load();
  answer = says("Write to jane.", "doe@mail.exa", "mple. Bye!");
  const res = await POST(ask("I'm maya.k@example.com, card 4242 4242 4242 4242 12/27 123"));
  expect(await events(res)).toEqual([
    { type: "text", text: "Write to [email]." },
    { type: "text", text: " Bye!" },
    { type: "done", truncated: false },
  ]);
  expect(received[0].messages).toEqual([{ role: "user", content: "I'm [email], card [card]" }]);
  expect(logs).toHaveLength(1);
  expect(logs[0]).toMatchObject({
    event: "chat.completed",
    stopReason: "end_turn",
    inputRedactions: { email: 1, card: 1 },
    outputRedactions: { email: 1 },
    costUSD: (40 * 4 + 30 * 20 + 700 * 0.2) / 1_000_000,
  });
  expect(JSON.stringify(logs)).not.toMatch(/maya|4242|jane/);
});

it("doesn't let a burst of chats pass the daily budget together", async () => {
  const POST = await load({ DAILY_BUDGET_USD: "0.25", RATE_LIMIT_PER_MINUTE: "100" });
  answer = says("Hi.");
  const all = await Promise.all(Array.from({ length: 10 }, () => POST(ask("Hi"))));
  expect(all.filter((r) => r.status === 200)).toHaveLength(2);
  expect(all.filter((r) => r.status === 503)).toHaveLength(8);
  await Promise.all(all.filter((r) => r.ok).map(events));
  expect((await POST(ask("Hi"))).status).toBe(200); // the two replies cost far less than was set aside
});

it("rate-limits by the address the proxy saw, whatever the client claims", async () => {
  const POST = await load({ RATE_LIMIT_PER_MINUTE: "2" });
  answer = says("Hi.");
  const from = (n: number) => ({ "X-Forwarded-For": `10.9.8.${n}, 203.0.113.7` });
  const statuses = [];
  for (let n = 1; n <= 3; n++) statuses.push((await POST(ask("Hi", from(n)))).status);
  expect(statuses).toEqual([200, 200, 429]);
});

it("stops the model when the visitor leaves, and still counts the cost", async () => {
  const POST = await load();
  const closed = new Promise<void>((resolve) => {
    answer = (res, send) => {
      begin(send);
      send(text("One sentence. "));
      res.on("close", resolve);
    };
  });
  const reader = (await POST(ask("Hi"))).body!.getReader();
  await reader.read();
  await reader.cancel();
  await closed;
  await vi.waitFor(() => expect(logs).toHaveLength(1));
  expect(logs[0].event).toBe("chat.cancelled");
  expect(logs[0].costUSD).toBeGreaterThan(0.08);
});

it("reports a failure as a failure, without the details", async () => {
  const POST = await load();
  answer = (res) => res.writeHead(400, { "Content-Type": "application/json" }).end(JSON.stringify({ type: "error", error: { type: "invalid_request_error", message: "secret detail" } }));
  expect(await events(await POST(ask("Hi")))).toEqual([{ type: "error", message: "Sorry, something went wrong. Please try again." }]);
  expect(logs[0]).toMatchObject({ event: "chat.failed", status: 400, costUSD: 0 });
});

it("refuses what isn't JSON, is too big, or is malformed, before calling the model", async () => {
  const POST = await load();
  expect((await POST(ask("Hi", { "Content-Type": "text/plain" }))).status).toBe(415);
  expect((await POST(ask("x".repeat(600_000)))).status).toBe(413);
  expect((await POST(ask(""))).status).toBe(400);
  expect(received).toHaveLength(0);
  expect(logs.map((l) => l.reason)).toEqual(["invalid_request", "invalid_request", "invalid_request"]);
});

it("won't start with a limit it can't read", async () => {
  await expect(load({ RATE_LIMIT_PER_MINUTE: "ten" })).rejects.toThrow('RATE_LIMIT_PER_MINUTE must be a whole number of at least 1, not "ten"');
});
