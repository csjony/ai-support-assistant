// Spending cap and per-client rate limit. Kept in memory: fine for one server
// instance. With several instances, move both to Redis or the database.

// Claude Opus 5.5 list prices, USD per million tokens (input, output).
// Cache writes cost 1.25x input; cache reads $0.20.
export const PRICES = { input: 4, output: 20, cacheWrite: 5, cacheRead: 0.2 };

export interface Usage {
  input_tokens: number;
  output_tokens: number;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}

export function costUSD(u: Usage): number {
  return (
    (u.input_tokens * PRICES.input +
      u.output_tokens * PRICES.output +
      (u.cache_creation_input_tokens ?? 0) * PRICES.cacheWrite +
      (u.cache_read_input_tokens ?? 0) * PRICES.cacheRead) /
    1_000_000
  );
}

/** Stops new chats once today's spend reaches the cap. Resets at midnight UTC. */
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

  canSpend(): boolean {
    this.roll();
    return this.spent < this.capUSD;
  }

  record(usd: number) {
    this.roll();
    this.spent += usd;
  }

  get spentToday(): number {
    this.roll();
    return this.spent;
  }
}

/** Sliding-window rate limit: at most `limit` requests per `windowMs` per key. */
export class RateLimiter {
  private hits = new Map<string, number[]>();

  constructor(
    private readonly limit: number,
    private readonly windowMs: number,
    private readonly now: () => number = Date.now,
  ) {}

  allow(key: string): boolean {
    const t = this.now();
    const recent = (this.hits.get(key) ?? []).filter((h) => t - h < this.windowMs);
    if (recent.length >= this.limit) {
      this.hits.set(key, recent);
      return false;
    }
    recent.push(t);
    this.hits.set(key, recent);
    return true;
  }
}
