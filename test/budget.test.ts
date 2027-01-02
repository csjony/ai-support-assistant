import { describe, expect, it } from "vitest";
import { clientKey, costUSD, DailyBudget, RateLimiter } from "../lib/budget";

describe("costUSD", () => {
  it("prices input, output and cache tokens", () => {
    // 1M input ($4) + 100k output ($2) + 1M cache reads ($0.20)
    expect(
      costUSD({ input_tokens: 1_000_000, output_tokens: 100_000, cache_read_input_tokens: 1_000_000 }),
    ).toBeCloseTo(6.2);
  });
});

describe("DailyBudget", () => {
  it("stops at the cap and resets the next UTC day", () => {
    let now = new Date("2026-12-19T10:00:00Z");
    const budget = new DailyBudget(1, () => now);
    budget.settle(budget.reserve(0.6)!, 0.6);
    expect(budget.reserve(0.5)).toBeUndefined();
    expect(budget.reserve(0.4)).toBeDefined();
    now = new Date("2026-12-20T00:00:01Z");
    expect(budget.spentToday).toBe(0);
    expect(budget.reserve(1)).toBeDefined();
  });

  it("counts replies still being written, so a burst can't pass the cap together", () => {
    const budget = new DailyBudget(1);
    const burst = Array.from({ length: 50 }, () => budget.reserve(0.1)).filter(Boolean);
    expect(burst).toHaveLength(10);
    for (const r of burst) budget.settle(r!, 0.01);
    expect(budget.spentToday).toBeCloseTo(0.1);
  });

  it("charges a reply that ends after midnight to the new day, once", () => {
    let now = new Date("2026-12-19T23:59:59Z");
    const budget = new DailyBudget(1, () => now);
    const late = budget.reserve(0.5)!;
    now = new Date("2026-12-20T00:00:05Z");
    budget.settle(late, 0.02);
    expect(budget.spentToday).toBeCloseTo(0.02);
  });
});

describe("RateLimiter", () => {
  it("allows `limit` requests per window per key", () => {
    let t = 0;
    const limiter = new RateLimiter(2, 60_000, () => t);
    expect(limiter.allow("a")).toBe(true);
    expect(limiter.allow("a")).toBe(true);
    expect(limiter.allow("a")).toBe(false);
    expect(limiter.allow("b")).toBe(true);
    t = 60_001;
    expect(limiter.allow("a")).toBe(true);
  });

  it("forgets clients that have gone quiet", () => {
    let t = 0;
    const limiter = new RateLimiter(2, 60_000, () => t);
    for (let i = 0; i < 1000; i++) limiter.allow(`client-${i}`);
    t = 60_001;
    limiter.allow("new");
    expect(limiter.size).toBe(1);
  });
});

describe("clientKey", () => {
  it("takes the address our proxy saw, not what the client wrote in front of it", () => {
    expect(clientKey("1.2.3.4, 203.0.113.7", 1)).toBe("203.0.113.7");
    expect(clientKey("1.2.3.4, 203.0.113.7, 10.0.0.2", 2)).toBe("203.0.113.7");
    expect(clientKey("203.0.113.7", 1)).toBe("203.0.113.7");
    expect(clientKey(null, 1)).toBe("unknown");
  });

  it("counts an IPv6 /64 as one client", () => {
    expect(clientKey("2001:db8:0:1:aaaa::1", 1)).toBe("2001:db8:0:1::/64");
    expect(clientKey("2001:DB8::1:bbbb:1:2:3", 1)).toBe("2001:db8:0:1::/64");
    expect(clientKey("::1", 1)).toBe("0:0:0:0::/64");
  });
});
