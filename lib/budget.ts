// Spending cap and per-client rate limit. Kept in memory: fine for one server
// instance. With several instances, move both to Redis or the database.

// Claude list prices, USD per million tokens. Cache writes cost 1.25x input.
export const PRICES = { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 }; // Claude Opus 5.5
/** What a fallback model costs at most (Claude Opus 5 and 4.8), so its turns are never under-counted. */
export const FALLBACK_PRICES = { input: 5, output: 25, cacheWrite: 6.25, cacheRead: 0.5 };

export interface Usage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}

export function costUSD(u: Usage, prices = PRICES): number {
  return (
    (u.input_tokens * prices.input +
      u.output_tokens * prices.output +
      (u.cache_creation_input_tokens ?? 0) * prices.cacheWrite +
      (u.cache_read_input_tokens ?? 0) * prices.cacheRead) /
    1_000_000
  );
}

/** Money set aside for a reply that is being written. */
export interface Reservation {
  day: string;
  usd: number;
}

/**
 * Stops new chats once today's spend reaches the cap. Resets at midnight UTC.
 *
 * A reply's cost is known only when it ends, so the most it could cost is set aside first. Without
 * that, a hundred chats arriving together would all see an unspent budget.
 */
export class DailyBudget {
  private day = "";
  private spent = 0;

  constructor(
    private readonly capUSD: number,
    private readonly now: () => Date = () => new Date(),
  ) {}

  private roll() {
    const today = this.now().toISOString().slice(0, 10);
    if (today !== this.day) {
      this.day = today;
      this.spent = 0;
    }
  }

  /** Sets `usd` aside, or returns undefined when that would pass the cap. */
  reserve(usd: number): Reservation | undefined {
    this.roll();
    if (this.spent + usd > this.capUSD) return undefined;
    this.spent += usd;
    return { day: this.day, usd };
  }

  /** Replaces a reservation with what the reply really cost. */
  settle(reservation: Reservation, usd: number) {
    this.roll();
    // Past midnight the amount set aside is already gone with the old day.
    this.spent += reservation.day === this.day ? usd - reservation.usd : usd;
  }

  /** Spent so far today, with replies still being written counted at their most. */
  get spentToday(): number {
    this.roll();
    return this.spent;
  }
}

/** Sliding-window rate limit: at most `limit` requests per `windowMs` per key. */
export class RateLimiter {
  private hits = new Map<string, number[]>();
  private sweptAt = -Infinity;

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  allow(key: string): boolean {
    const t = this.now();
    this.sweep(t);
    const recent = (this.hits.get(key) ?? []).filter((h) => t - h < this.windowMs);
    const ok = recent.length < this.limit;
    if (ok) recent.push(t);
    this.hits.set(key, recent);
    return ok;
  }

  /** Forgets clients that have gone quiet, or the map would keep every address ever seen. */
  private sweep(t: number) {
    if (t - this.sweptAt < this.windowMs) return;
    this.sweptAt = t;
    for (const [key, times] of this.hits) {
      if (t - times[times.length - 1] >= this.windowMs) this.hits.delete(key);
    }
  }

  get size(): number {
    return this.hits.size;
  }
}

/**
 * The address to rate-limit by. Each proxy adds the address it saw to the end of X-Forwarded-For,
 * and everything before that came from the client, who can write anything there. So count back
 * from the end by the number of our own proxies.
 */
export function clientKey(forwardedFor: string | null, trustedProxies: number): string {
  const hops = (forwardedFor ?? "").split(",").map((h) => h.trim()).filter(Boolean);
  const ip = (hops.at(-trustedProxies) ?? hops[0] ?? "unknown").toLowerCase();
  if (!ip.includes(":") || ip.includes(".")) return ip;
  // One home or server usually gets a whole IPv6 /64, so count it as one client.
  const [head, tail] = ip.split("::");
  const groups = head.split(":").filter(Boolean);
  if (tail !== undefined) {
    const end = tail.split(":").filter(Boolean);
    while (groups.length + end.length < 8) groups.push("0");
    groups.push(...end);
  }
  return `${groups.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":")}::/64`;
}
