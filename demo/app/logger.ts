// Stands in for lib/logger.ts: the same line, shown on the page instead of the server's output.
import { update } from "./trace";

export function log(event: string, fields: Record<string, unknown>) {
  update({ log: { time: new Date().toISOString(), event, ...fields } });
}
