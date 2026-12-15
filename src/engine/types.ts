/** Shared simulation types. The engine owns every value here; views only read them. */

import type { Proto, ProcOwner } from '../content/network';
import type { Department } from '../content/types';
import type { OpPhase } from '../content/world';
import type { Attempt } from './puzzles';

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
  readonly net: NetState;
  readonly procs: ProcState;
  readonly world: WorldState;
}

export type EventKind = 'transmission' | 'instability' | 'breach' | 'intruder' | 'comms' | 'lockdown' | 'unknown-node' | 'unseal' | 'anomaly';

export interface ActiveEvent {
  readonly id: number;
  readonly kind: EventKind;
  readonly major: boolean;
  readonly started: number;
  readonly startedAt: number;
  readonly ends: number;
  /** Node the event is about (station, breach entry, unregistered node). */
  readonly node?: number;
  /** Links cut by a comms interruption. */
  readonly links?: readonly number[];
  /** Process spawned by the event. */
  readonly pid?: number;
  /** Operation affected. */
  readonly op?: number;
  /** Case released, anomaly variant, or similar. */
  readonly subject?: string;
  /** What happened, as it happened: "HH:MM:SS text". Becomes the incident report. */
  readonly timeline: readonly string[];
}

export interface Incident {
  /** Case number, INC-YYYY-NNNN. */
  readonly id: string;
  readonly kind: EventKind;
  readonly title: string;
  readonly opened: number;
  readonly closed: number;
  readonly outcome: string;
  readonly lines: readonly string[];
  readonly clearance: ClearanceLevel;
}

export type Encoding = 'plain' | 'rot13' | 'base64' | 'morse';

export interface Intercept {
  readonly id: string;
  readonly time: number;
  readonly station: string;
  readonly freq: string;
  readonly encoding: Encoding;
  /** As received (encoded). */
  readonly text: string;
}

export interface Operation {
  readonly id: number;
  readonly codename: string;
  readonly dept: Department;
  readonly summary: string;
  readonly node: number;
  readonly lat: number;
  readonly lon: number;
  readonly radiusKm: number;
  readonly phase: OpPhase;
  readonly phaseSince: number;
  readonly phaseEnds: number;
  readonly objectives: readonly { readonly text: string; readonly done: boolean }[];
  readonly comms: readonly { readonly time: number; readonly from: string; readonly text: string }[];
  readonly lead: string;
  /** Comms cut by an interruption: the log stops mid-sentence. */
  readonly cut: boolean;
  readonly compromised: boolean;
}

/** 'sent' is the operator's own reply, kept in the sent folder. */
export type MailKind = 'staff' | 'notice' | 'incident' | 'warden' | 'system' | 'sent';

export interface Mail {
  readonly id: string;
  readonly time: number;
  /** Time shown in the header; WARDEN's is ahead of delivery. */
  readonly stamp: number;
  readonly from: string;
  readonly to: string;
  readonly subject: string;
  readonly body: string;
  readonly kind: MailKind;
  /** Addressed to the operator (or to everyone), rather than copied traffic. */
  readonly direct: boolean;
}

export interface Notice {
  readonly seq: number;
  readonly time: number;
  readonly level: LogLevel;
  readonly text: string;
  /** Program that shows more, and its subject. */
  readonly app?: string;
  readonly arg?: string;
}

export interface WorldState {
  readonly active: readonly ActiveEvent[];
  readonly eventSeq: number;
  /** Tick at which the scheduler next rolls. */
  readonly nextAt: number;
  readonly lastMajor: number;
  readonly lockdowns: number;
  readonly incidents: readonly Incident[];
  readonly intercepts: readonly Intercept[];
  readonly ops: readonly Operation[];
  readonly opSeq: number;
  readonly mail: readonly Mail[];
  readonly mailSeq: number;
  /** Ids of mail the operator has opened. */
  readonly read: readonly string[];
  /** Next background staff mail, as an index into the session's shuffled order. */
  readonly staffNext: number;
  readonly notices: readonly Notice[];
  readonly noticeSeq: number;
  readonly incSeq: number;
  readonly intSeq: number;
  /** The most recent stretch replayed while nobody watched. */
  readonly away: { readonly from: number; readonly to: number } | null;
}

/** Ticks between link-history frames, and how many frames are kept (3 minutes). */
export const LINK_SAMPLE_TICKS = 8;
export const LINK_FRAMES = 90;
export const PACKET_CAPACITY = 160;

export type NodeStatus = 'up' | 'degraded' | 'maint' | 'unreachable' | 'down' | 'hidden';

export interface Packet {
  readonly seq: number;
  readonly tick: number;
  readonly time: number;
  /** Topology node indices. */
  readonly src: number;
  readonly dst: number;
  readonly proto: Proto;
  /** Bytes. */
  readonly size: number;
  readonly flags: string;
  /** Node indices from src to dst. */
  readonly path: readonly number[];
  /** End-to-end latency when sent, ms. */
  readonly latency: number;
  /** Precursor register number, for PRC packets. */
  readonly register?: string;
}

export interface NetState {
  /** Utilisation of each node, 0..~1.2 (above 1 the node is dropping). Indexed like TOPOLOGY.nodes. */
  readonly nodeLoad: readonly number[];
  readonly nodeStatus: readonly NodeStatus[];
  /** Mbit/s carried by each link. Indexed like TOPOLOGY.links. */
  readonly linkMbps: readonly number[];
  /** Utilisation of each link, 0..1. */
  readonly linkLoad: readonly number[];
  /** Current one-way latency of each link, ms. */
  readonly linkLatency: readonly number[];
  /** Mbit/s delivered per department this tick. Sums to totalMbps. */
  readonly deptMbps: Readonly<Record<Department, number>>;
  /** Mbit/s with no registered owner (breaches, unregistered nodes). Departments plus this equal totalMbps. */
  readonly foreignMbps: number;
  readonly totalMbps: number;
  /** Mbit/s lost to unreachable or stopped endpoints this tick. */
  readonly lostMbps: number;
  /** totalMbps per tick, oldest first, CPU_HISTORY long. */
  readonly throughput: readonly number[];
  /** linkLoad and linkLatency frames, one every LINK_SAMPLE_TICKS, oldest first. */
  readonly linkHist: readonly (readonly number[])[];
  readonly latHist: readonly (readonly number[])[];
  readonly packets: readonly Packet[];
  readonly packetSeq: number;
  /** Precursors captured this session. */
  readonly prcCount: number;
  /** Relay under scheduled maintenance, by time window. */
  readonly maint: { readonly node: number; readonly from: number; readonly until: number } | null;
}

export interface Proc {
  readonly pid: number;
  /** Index into content PROCESSES. */
  readonly def: number;
  readonly name: string;
  readonly owner: ProcOwner;
  /** Tick the process started. */
  readonly since: number;
}

export interface ProcState {
  readonly list: readonly Proc[];
  /** Per process, aligned with list: percent of one core (may exceed 100). */
  readonly cpu: readonly number[];
  /** Per process, aligned with list: resident MiB. */
  readonly mem: readonly number[];
  /** Watchdog restarts pending. */
  readonly respawn: readonly { readonly def: number; readonly at: number }[];
  readonly nextPid: number;
}

export interface EngineInit {
  /** Ticks replayed before the link opens, for time that passed since the last session. */
  readonly absentTicks?: number;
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
  | { readonly type: 'access/denied'; readonly target: string }
  /** Signal a mainframe process. Clearance, ownership and protection are checked by the engine. */
  | { readonly type: 'proc/kill'; readonly pid: number }
  /** Permanently cut a node off the network. Requires C2. */
  | { readonly type: 'net/isolate'; readonly node: string }
  /** Record that the operator opened a session on a node. */
  | { readonly type: 'net/connect'; readonly node: string }
  /** Enter an override code: ends a lockdown when it matches. */
  | { readonly type: 'override'; readonly code: string }
  /** The host replayed a stretch nobody watched; summarised for the operator. */
  | { readonly type: 'away'; readonly from: number; readonly to: number }
  /** Mail read by the operator; story mail is remembered. */
  | { readonly type: 'mail/read'; readonly id: string }
  /** Submit a solution in the decryption workbench. The engine checks it. */
  | { readonly type: 'puzzle/solve'; readonly id: string; readonly attempt: Attempt }
  /** Take the next hint for a puzzle. Each hint lengthens the next clearance review. */
  | { readonly type: 'puzzle/hint'; readonly id: string }
  /** Reply to a message. Only some correspondents are listening. */
  | { readonly type: 'mail/reply'; readonly id: string; readonly text: string }
  /** Compose a precursor in LACUNA. */
  | { readonly type: 'lacuna/send'; readonly text: string }
  /** Start an event now (development and tests only; the shell never sends it). */
  | { readonly type: 'event/force'; readonly kind: EventKind };
