"use client";

import { useEffect, useRef, useState } from "react";

type Turn = { role: "user" | "assistant"; content: string };

const SUGGESTIONS = [
  "How do I turn on two-factor sign-in?",
  "Can I get a refund?",
  "Why isn't my folder syncing?",
  "How much is the Team plan for five people?",
];

const Mark = () => (
  <span className="mark" aria-hidden="true">
    <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M7 18a4.5 4.5 0 0 1-.6-8.96A6 6 0 0 1 18 10.2 3.9 3.9 0 0 1 17.5 18H7Z" />
    </svg>
  </span>
);

/** The redactor's placeholders, such as [email], stand out as small tags. */
function Text({ children }: { children: string }) {
  return children
    .split(/(\[(?:email|card|iban|phone)\])/)
    .map((part, i) => (i % 2 ? <span key={i} className="placeholder">{part.slice(1, -1)} removed</span> : part));
}

export default function Page() {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const log = useRef<HTMLDivElement>(null);

  // Keep the newest text in view inside the chat, without moving the page around it.
  useEffect(() => {
    log.current?.scrollTo({ top: log.current.scrollHeight });
  }, [turns, error]);

  async function send(text: string) {
    const question = text.trim();
    if (!question || busy) return;
    setError(null);
    setInput("");
    const history: Turn[] = [...turns, { role: "user", content: question }];
    setTurns([...history, { role: "assistant", content: "" }]);
    setBusy(true);

    try {
      const res = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        // Only the last turns are sent; the server enforces the same limit.
        body: JSON.stringify({ messages: history.slice(-19) }),
      });
      if (!res.ok || !res.body) {
        const body = await res.json().catch(() => ({ error: "Something went wrong." }));
        throw new Error(body.error ?? "Something went wrong.");
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let answer = "";
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        answer += decoder.decode(value, { stream: true });
        setTurns([...history, { role: "assistant", content: answer }]);
      }
    } catch (err) {
      setTurns(history.slice(0, -1));
      setInput(question);
      setError(err instanceof Error ? err.message : "Something went wrong.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="support">
      <header>
        <Mark />
        <div>
          <h1>Northwind Drive support</h1>
          <p>Answers from the help center, day and night</p>
        </div>
        {turns.length > 0 && (
          <button className="restart" disabled={busy} onClick={() => (setTurns([]), setError(null))}>
            Start over
          </button>
        )}
      </header>

      <div className="log" ref={log} role="log" aria-label="Conversation" tabIndex={0}>
        <div className="row assistant">
          <Mark />
          <div className="bubble">
            Hi! I can help with your account, billing, syncing and sharing. Please don&apos;t send passwords or card
            numbers.
          </div>
        </div>
        {turns.length === 0 && (
          <div className="suggestions">
            {SUGGESTIONS.map((s) => (
              <button key={s} onClick={() => send(s)}>
                {s}
              </button>
            ))}
          </div>
        )}
        {turns.map((t, i) => (
          <div key={i} className={`row ${t.role}`}>
            {t.role === "assistant" && <Mark />}
            <div className="bubble">
              {t.content ? (
                <Text>{t.content}</Text>
              ) : (
                <span className="typing" role="img" aria-label="Writing an answer">
                  <i />
                  <i />
                  <i />
                </span>
              )}
            </div>
          </div>
        ))}
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(input);
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder="Type your question"
          maxLength={2000}
          aria-label="Your question"
        />
        <button type="submit" disabled={busy || !input.trim()} aria-label="Send">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M12 19V5m-6 6 6-6 6 6" />
          </svg>
        </button>
      </form>
    </main>
  );
}
