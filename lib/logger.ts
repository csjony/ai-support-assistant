/** One JSON line per event, ready for any log collector. Never pass raw user text here. */
export function log(event: string, fields: Record<string, unknown>) {
  console.log(JSON.stringify({ time: new Date().toISOString(), event, ...fields }));
}
