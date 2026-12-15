/** Shared simulation types. The engine owns every value here; views only read them. */

export const TICK_MS = 250;
/** Upper bound on ticks replayed after the tab was hidden: 30 minutes of simulation. */
export const MAX_CATCHUP_TICKS = (30 * 60 * 1000) / TICK_MS;
export const LOG_CAPACITY = 400;
export const CORE_COUNT = 16;
export const MEM_TOTAL_MIB = 65536;
export const CPU_HISTORY = 240;

export type ClearanceLevel = 1 | 2 | 3 | 4 | 5;

export const CLEARANCE_NAMES: Readonly<Record<ClearanceLevel, string>> = {
  1: 'CINDER',
  2: 'ASH',
  3: 'GRAPHITE',
  4: 'OBSIDIAN',
  5: 'UMBRA',
};

export type LogLevel = 'info' | 'warn' | 'crit';

export interface LogEntry {
  readonly seq: number;
  readonly tick: number;
  readonly time: number;
  readonly src: string;
  readonly level: LogLevel;
  readonly text: string;
}

export interface SimState {
  /** Ticks since this session's engine started. */
  readonly tick: number;
  /** Simulation wall time in epoch ms. Anchored to the real clock at start, then advanced by ticks. */
  readonly time: number;
  /** Generator state; see rng.ts. */
  readonly rng: number;
  /** World seed derived from the operator; constant for an operator. */
  readonly seed: number;
  readonly operator: string;
  readonly session: number;
  readonly firstContact: number;
  readonly clearance: ClearanceLevel;
  readonly flags: readonly string[];
  /** Mainframe integrity, 0..100. */
  readonly integrity: number;
  /** Per-core utilisation, 0..1. */
  readonly cpu: readonly number[];
  readonly memUsedMiB: number;
  /** Mean CPU over the last CPU_HISTORY ticks, oldest first. */
  readonly cpuHistory: readonly number[];
  readonly log: readonly LogEntry[];
  readonly logSeq: number;
  /** A pending AXIOM clearance review, resolved when the tick reaches `due`. */
  readonly review: { readonly level: ClearanceLevel; readonly due: number } | null;
}

export interface EngineInit {
  readonly seed: number;
  readonly operator: string;
  readonly session: number;
  readonly firstContact: number;
  readonly clearance: ClearanceLevel;
  readonly flags: readonly string[];
  readonly startTime: number;
}

/** Intents are the only way views change the simulation. */
export type Intent =
  | { readonly type: 'log'; readonly src: string; readonly text: string; readonly level?: LogLevel }
  | { readonly type: 'flag'; readonly flag: string }
  /** Ask AXIOM to review the operator for the next level. Ignored unless criteria are met. */
  | { readonly type: 'clearance/request' }
  /** An attempt to open material above clearance. Logged and counted. */
  | { readonly type: 'access/denied'; readonly target: string };
