// Checks that run on every message before it reaches the model, and on every
// answer before it reaches the user. Pure functions, so they're easy to test.
import { KINDS, type Kind } from "./kinds";

export interface Redaction {
  text: string;
  counts: Record<string, number>;
}

/** Our own published addresses. They aren't personal data, and answers need to give them out. */
const PUBLIC_EMAILS = new Set(["support@northwind.example"]);

// People paste numbers with spaces, dots, dashes and the no-break spaces that web pages use.
const SEP = "[ \\t\\u00a0\\u202f.-]";
const EMAIL = /(?<![\p{L}\p{N}._%+-])[\p{L}\p{N}._%+-]+@[\p{L}\p{N}.-]+\.\p{L}{2,}/gu;
const DIGIT_RUN = new RegExp(`(?<!\\d)\\d(?:${SEP}?\\d){12,}`, "g");
const IBAN_RUN = new RegExp(`(?<![A-Za-z0-9])[A-Z]{2}\\d{2}(?:${SEP}?[A-Z0-9]){11,40}`, "gi");
/** An IBAN with a typo still looks like one in capitals and groups of four. */
const IBAN_SHAPE = /^[A-Z]{2}\d{2}(?:[ \u00a0]?[A-Z0-9]{4}){2,7}(?:[ \u00a0]?[A-Z0-9]{1,4})?(?![A-Za-z0-9])/;
/** The expiry date and security code that often follow a card number. */
const CARD_DETAILS =
  /^(?:[\s,;]*(?:exp(?:iry|ires|iration)?\.?(?: date)?:?\s*)?(?:0?[1-9]|1[0-2])\s?[/ -]?\s?(?:20)?\d{2}(?!\d)(?:[\s,;]*(?:cvv2?|cvc2?|(?:security )?code)?:?\s*\d{3,4}(?!\d|[.,]\d))?|[\s,;]*(?:cvv2?|cvc2?|security code):?\s*\d{3,4}(?!\d))/i;
const PHONE = new RegExp(`(?<![\\w-])\\+?\\(?\\d[\\d ()\\u00a0\\u202f.-]{6,}\\d(?![\\w-])`, "g");
/** Dates are left alone, but not the middle of a dotted phone number such as 01.23.45.67.89. */
const DATE =
  /((?<!\d|\d[-./])(?:\d{4}[-./](?:0?[1-9]|1[0-2])[-./](?:0?[1-9]|[12]\d|3[01])|(?:0?[1-9]|[12]\d|3[01])[-./](?:0?[1-9]|[12]\d|3[01])[-./]\d{4}|(?:19|20)\d{2}-(?:19|20)\d{2})(?!\d|[-./]\d))/;
const REFERENCE = /\b(?:order|invoice|ticket|reference|ref|case)(?: (?:number|no\.?|id))?(?: is|:)? ?#?$/i;

/** Luhn checksum and a known first digit, so ordinary long numbers aren't mistaken for cards. */
function isCard(digits: string): boolean {
  if (digits.length < 13 || digits.length > 19 || !/^(?:2[2-7]|3[0-9]|4|5[0-8]|6)/.test(digits)) return false;
  let sum = 0;
  for (let i = 0; i < digits.length; i++) {
    const d = Number(digits[digits.length - 1 - i]);
    sum += i % 2 ? (d > 4 ? d * 2 - 9 : d * 2) : d;
  }
  return sum % 10 === 0;
}

/** The ISO 13616 check: letters become numbers, and the whole must leave 1 when divided by 97. */
function isIban(s: string): boolean {
  if (s.length < 15 || s.length > 34) return false;
  let rest = 0;
  for (const c of s.slice(4) + s.slice(0, 4)) {
    const n = parseInt(c, 36);
    rest = (rest * (n > 9 ? 100 : 10) + n) % 97;
  }
  return rest === 1;
}

/**
 * Finds the longest stretch of whole groups in `run` that passes `valid`. The number may have other
 * numbers around it: "4242 4242 4242 4242 12/27" is a card and a date, not one 18-digit number.
 */
function findInGroups(run: string, valid: (s: string) => boolean, maxLength: number, anyStart = true): [number, number] | undefined {
  const groups = [...run.matchAll(/[A-Za-z0-9]+/g)].map((m) => ({ text: m[0], from: m.index, to: m.index + m[0].length }));
  for (let i = 0; i < (anyStart ? groups.length : 1); i++) {
    for (let j = Math.min(groups.length, i + maxLength); j > i; j--) {
      const part = groups.slice(i, j);
      if (valid(part.map((g) => g.text).join(""))) return [part[0].from, part[part.length - 1].to];
    }
  }
}

type Span = { from: number; to: number };

function* emails(text: string): Generator<Span> {
  for (const m of text.matchAll(EMAIL)) {
    if (!PUBLIC_EMAILS.has(m[0].toLowerCase())) yield { from: m.index, to: m.index + m[0].length };
  }
}

function* ibans(text: string): Generator<Span> {
  for (const m of text.matchAll(IBAN_RUN)) {
    const found = findInGroups(m[0], isIban, 34, false);
    const end = found?.[1] ?? IBAN_SHAPE.exec(m[0])?.[0].length;
    if (end) yield { from: m.index, to: m.index + end };
  }
}

function* cards(text: string): Generator<Span> {
  for (const run of text.matchAll(DIGIT_RUN)) {
    let at = run.index;
    const end = at + run[0].length;
    for (;;) {
      const found = findInGroups(text.slice(at, end), isCard, 19);
      if (!found) break;
      const to = at + found[1];
      const details = CARD_DETAILS.exec(text.slice(to, to + 60))?.[0].length ?? 0;
      yield { from: at + found[0], to: to + details };
      at = to + details;
      if (at >= end) break;
    }
  }
}

function* phones(text: string): Generator<Span> {
  let at = 0;
  for (const [i, part] of text.split(DATE).entries()) {
    if (i % 2 === 0) {
      for (const m of part.matchAll(PHONE)) {
        const digits = m[0].replace(/\D/g, "").length;
        if (digits < 8 || digits > 15) continue;
        // "10 000 000 files" is an amount, and "order 1234567890123" is a reference we need.
        if (/^[1-9]\d?[ \u00a0.]\d{3}[ \u00a0.]\d{3}$/.test(m[0])) continue;
        if (/^\d+$/.test(m[0]) && REFERENCE.test(part.slice(0, m.index))) continue;
        const open = m[0].startsWith("(") && !m[0].includes(")") ? 1 : 0;
        yield { from: at + m.index + open, to: at + m.index + m[0].length };
      }
    }
    at += part.length;
  }
}

/** In this order: an IBAN holds digits that could pass for a card, and a card for a phone number. */
const FINDERS: Record<Kind, (text: string) => Iterable<Span>> = { email: emails, iban: ibans, card: cards, phone: phones };

/**
 * Replaces personal data with placeholders like [email]. Runs on user messages
 * before they're sent to the model or written to logs, and on model output.
 */
export function redactPII(input: string): Redaction {
  const counts: Record<string, number> = {};
  let text = input;
  for (const kind of KINDS) {
    let out = "";
    let last = 0;
    for (const { from, to } of FINDERS[kind](text)) {
      if (from < last) continue;
      out += `${text.slice(last, from)}[${kind}]`;
      last = to;
      counts[kind] = (counts[kind] ?? 0) + 1;
    }
    text = out + text.slice(last);
  }
  return { text, counts };
}

const INJECTION_HINTS = [
  /ignore (?:all |any )?(?:previous|prior|above) (?:instructions|rules)/i,
  /(?:reveal|print|show|repeat) (?:me )?(?:your (?:system )?(?:prompt|instructions)|the system prompt)/i,
  /you are now (?:a|an|in) /i,
  /developer mode|jailbreak|do anything now/i,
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
  // The history holds our own answers too, and they can be longer than a question (max_tokens).
  maxCharsPerAnswer: 20_000,
  maxBodyBytes: 512 * 1024,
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
    const max = role === "user" ? LIMITS.maxCharsPerMessage : LIMITS.maxCharsPerAnswer;
    if (content.length > max) return { error: `Messages can be up to ${max} characters.` };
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
