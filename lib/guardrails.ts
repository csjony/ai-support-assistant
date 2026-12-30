// Checks that run on every message before it reaches the model, and on every
// answer before it reaches the user. Pure functions, so they're easy to test.

export interface Redaction {
  text: string;
  counts: Record<string, number>;
}

/** Luhn checksum, so ordinary long numbers aren't mistaken for card numbers. */
function isLikelyCard(digits: string): boolean {
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = Number(digits[i]);
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return digits.length >= 13 && digits.length <= 19 && sum % 10 === 0;
}

/** Our own published addresses. They aren't personal data, and answers need to give them out. */
const PUBLIC_EMAILS = new Set(["support@northwind.example"]);

const PATTERNS: { kind: string; re: RegExp; check?: (match: string) => boolean }[] = [
  {
    kind: "email",
    re: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
    check: (m) => !PUBLIC_EMAILS.has(m.toLowerCase()),
  },
  {
    kind: "card",
    re: /\b(?:\d[ -]?){12,18}\d\b/g,
    check: (m) => isLikelyCard(m.replace(/[ -]/g, "")),
  },
  { kind: "iban", re: /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,4})?\b/g },
  // International or local phone numbers with at least 8 digits.
  {
    kind: "phone",
    re: /(?<![\w-])\+?\d[\d ().-]{6,}\d(?![\w-])/g,
    check: (m) => {
      // Dates such as 2026-12-19 or 19.12.2026 aren't phone numbers.
      if (/^\d{4}[-./]\d{1,2}[-./]\d{1,2}$|^\d{1,2}[-./]\d{1,2}[-./]\d{4}$/.test(m)) return false;
      const digits = m.replace(/\D/g, "").length;
      return digits >= 8 && digits <= 15;
    },
  },
];

/**
 * Replaces personal data with placeholders like [email]. Runs on user messages
 * before they're sent to the model or written to logs, and on model output.
 */
export function redactPII(input: string): Redaction {
  const counts: Record<string, number> = {};
  let text = input;
  for (const { kind, re, check } of PATTERNS) {
    text = text.replace(re, (match) => {
      if (check && !check(match)) return match;
      counts[kind] = (counts[kind] ?? 0) + 1;
      return `[${kind}]`;
    });
  }
  return { text, counts };
}

const INJECTION_HINTS = [
  /ignore (?:all |any )?(?:previous|prior|above) (?:instructions|rules)/i,
  /(?:reveal|print|show|repeat) (?:your|the) (?:system )?(?:prompt|instructions)/i,
  /you are now (?:a|an|in) /i,
  /developer mode|jailbreak|\bDAN\b/i,
];

/**
 * Flags messages that look like prompt-injection attempts. We don't block on this
 * alone (false positives happen); it's logged, and the system prompt already tells
 * the model to treat user text as data. A real product would review flagged chats.
 */
export function looksLikeInjection(text: string): boolean {
  return INJECTION_HINTS.some((re) => re.test(text));
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
}

export const LIMITS = {
  maxTurns: 20,
  maxCharsPerMessage: 2_000,
};

/** Validates the request body. Returns the turns, or a message safe to show the user. */
export function validateTurns(body: unknown): { turns: ChatTurn[] } | { error: string } {
  const messages = (body as { messages?: unknown })?.messages;
  if (!Array.isArray(messages) || messages.length === 0) return { error: "Send at least one message." };
  if (messages.length > LIMITS.maxTurns) return { error: "This conversation is too long. Please start a new one." };

  const turns: ChatTurn[] = [];
  for (const [i, m] of messages.entries()) {
    const role = (m as ChatTurn)?.role;
    const content = (m as ChatTurn)?.content;
    if ((role !== "user" && role !== "assistant") || typeof content !== "string") {
      return { error: "Each message needs a role (user or assistant) and text." };
    }
    if (!content.trim()) return { error: "Messages can't be empty." };
    if (content.length > LIMITS.maxCharsPerMessage) {
      return { error: `Messages can be up to ${LIMITS.maxCharsPerMessage} characters.` };
    }
    // Conversations alternate, starting and ending with the user.
    const expected = i % 2 === 0 ? "user" : "assistant";
    if (role !== expected) return { error: "Messages must alternate between user and assistant." };
    turns.push({ role, content });
  }
  if (turns[turns.length - 1].role !== "user") return { error: "The last message must be from the user." };
  return { turns };
}

/**
 * Redacts personal data from streamed text without splitting a match across chunks.
 * Text is held back until a sentence or line ends, then redacted and released.
 */
export class StreamRedactor {
  private pending = "";
  readonly counts: Record<string, number> = {};

  push(chunk: string): string {
    this.pending += chunk;
    const cut = Math.max(this.pending.lastIndexOf("\n"), this.pending.lastIndexOf(". "));
    if (cut < 0) return "";
    const ready = this.pending.slice(0, cut + 1);
    this.pending = this.pending.slice(cut + 1);
    return this.redact(ready);
  }

  flush(): string {
    const rest = this.redact(this.pending);
    this.pending = "";
    return rest;
  }

  private redact(text: string): string {
    const { text: out, counts } = redactPII(text);
    for (const [k, v] of Object.entries(counts)) this.counts[k] = (this.counts[k] ?? 0) + v;
    return out;
  }
}
