import { describe, expect, it } from "vitest";
import { costUSD, DailyBudget, RateLimiter } from "../lib/budget";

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
    budget.record(0.6);
    expect(budget.canSpend()).toBe(true);
    budget.record(0.5);
    expect(budget.canSpend()).toBe(false);
    now = new Date("2026-12-20T00:00:01Z");
    expect(budget.canSpend()).toBe(true);
    expect(budget.spentToday).toBe(0);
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
});
