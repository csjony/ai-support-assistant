// The route reads its limits from process.env; the defaults are what the demo shows.
(globalThis as Record<string, unknown>).process ??= { env: {} };
export {};
