import type { LogEntry, LogLevel, SimState } from './types';
import { CPU_HISTORY, LOG_CAPACITY } from './types';

/**
 * A mutable working copy of SimState used while a batch of ticks runs.
 * Subsystems mutate the draft; the engine freezes it into a new snapshot once per batch,
 * so subscribers are notified once however many ticks were replayed.
 */
export type Draft = { -readonly [K in keyof SimState]: SimState[K] } & {
  log: LogEntry[];
  cpu: number[];
  cpuHistory: number[];
  flags: string[];
};

export function toDraft(s: SimState): Draft {
  return { ...s, log: [...s.log], cpu: [...s.cpu], cpuHistory: [...s.cpuHistory], flags: [...s.flags] };
}

export function finalize(d: Draft): SimState {
  if (d.cpuHistory.length > CPU_HISTORY) d.cpuHistory.splice(0, d.cpuHistory.length - CPU_HISTORY);
  if (d.log.length > LOG_CAPACITY) d.log.splice(0, d.log.length - LOG_CAPACITY);
  return Object.freeze({ ...d, log: Object.freeze(d.log), cpu: Object.freeze(d.cpu), cpuHistory: Object.freeze(d.cpuHistory), flags: Object.freeze(d.flags) });
}

export function appendLog(d: Draft, src: string, text: string, level: LogLevel = 'info'): void {
  d.logSeq += 1;
  d.log.push({ seq: d.logSeq, tick: d.tick, time: d.time, src, level, text });
  // Trim lazily in large batches to keep catch-up linear.
  if (d.log.length > LOG_CAPACITY * 2) d.log.splice(0, d.log.length - LOG_CAPACITY);
}
