// What the route did with each message, collected for the panel beside the chat.
import { useSyncExternalStore } from "react";

export type Trace = {
  raw: string;
  request?: { messages: { role: string; content: string }[]; system: { text: string }[] };
  status?: number;
  log?: Record<string, unknown>;
  recorded?: boolean;
};

let traces: Trace[] = [];
const listeners = new Set<() => void>();
const changed = () => listeners.forEach((l) => l());

export const start = (raw: string) => {
  traces = [...traces, { raw }];
  changed();
};
export const update = (patch: Partial<Trace>) => {
  traces = [...traces.slice(0, -1), { ...traces[traces.length - 1], ...patch }];
  changed();
};
export const useTraces = () =>
  useSyncExternalStore(
    (l) => (listeners.add(l), () => void listeners.delete(l)),
    () => traces,
  );
