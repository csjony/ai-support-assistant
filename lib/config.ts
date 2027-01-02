/** Reads a positive number from the environment. A typo must stop the server, not switch a limit off. */
function number(name: string, fallback: number, min: number, whole = false): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < min || (whole && !Number.isInteger(value))) {
    throw new Error(`${name} must be a ${whole ? "whole " : ""}number of at least ${min}, not "${raw}"`);
  }
  return value;
}

export const readConfig = () => ({
  dailyBudgetUSD: number("DAILY_BUDGET_USD", 5, 0),
  ratePerMinute: number("RATE_LIMIT_PER_MINUTE", 10, 1, true),
  /** How many of our own proxies add to X-Forwarded-For in front of the app. */
  trustedProxies: number("TRUSTED_PROXIES", 1, 1, true),
});
