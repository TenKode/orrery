import type { Department } from '../content/types';
import type { LogEntry, LogLevel, NetState, NodeStatus, Packet, Proc, ProcState, SimState } from './types';
import { CPU_HISTORY, LINK_FRAMES, LOG_CAPACITY, PACKET_CAPACITY } from './types';

/**
 * A mutable working copy of SimState used while a batch of ticks runs.
 * Subsystems mutate the draft; the engine freezes it into a new snapshot once per batch,
 * so subscribers are notified once however many ticks were replayed.
 */
export interface NetDraft {
  nodeLoad: number[];
  nodeStatus: NodeStatus[];
  linkMbps: number[];
  linkLoad: number[];
  linkLatency: number[];
  deptMbps: Record<Department, number>;
  totalMbps: number;
  lostMbps: number;
  throughput: number[];
  linkHist: (readonly number[])[];
  latHist: (readonly number[])[];
  packets: Packet[];
  packetSeq: number;
  prcCount: number;
  maint: NetState['maint'];
}

export interface ProcDraft {
  list: Proc[];
  cpu: number[];
  mem: number[];
  respawn: { def: number; at: number }[];
  nextPid: number;
}

export type Draft = Omit<{ -readonly [K in keyof SimState]: SimState[K] }, 'net' | 'procs'> & {
  log: LogEntry[];
  cpu: number[];
  cpuHistory: number[];
  /** Copy-on-write: replaced (never mutated) by addFlag, so its identity changes only when a flag is added. */
  flags: readonly string[];
  net: NetDraft;
  procs: ProcDraft;
};

export function toDraft(s: SimState): Draft {
  const n = s.net;
  const p = s.procs;
  return {
    ...s,
    log: [...s.log],
    cpu: [...s.cpu],
    cpuHistory: [...s.cpuHistory],
    flags: s.flags,
    net: {
      ...n,
      nodeLoad: [...n.nodeLoad],
      nodeStatus: [...n.nodeStatus],
      linkMbps: [...n.linkMbps],
      linkLoad: [...n.linkLoad],
      linkLatency: [...n.linkLatency],
      deptMbps: { ...n.deptMbps },
      throughput: [...n.throughput],
      linkHist: [...n.linkHist],
      latHist: [...n.latHist],
      packets: [...n.packets],
    },
    procs: { ...p, list: [...p.list], cpu: [...p.cpu], mem: [...p.mem], respawn: p.respawn.map((r) => ({ ...r })) },
  };
}

function trim<T>(a: T[], max: number): T[] {
  if (a.length > max) a.splice(0, a.length - max);
  return a;
}

export function finalize(d: Draft): SimState {
  const n = d.net;
  const p = d.procs;
  const net: NetState = Object.freeze({
    ...n,
    nodeLoad: Object.freeze(n.nodeLoad),
    nodeStatus: Object.freeze(n.nodeStatus),
    linkMbps: Object.freeze(n.linkMbps),
    linkLoad: Object.freeze(n.linkLoad),
    linkLatency: Object.freeze(n.linkLatency),
    deptMbps: Object.freeze(n.deptMbps),
    throughput: Object.freeze(trim(n.throughput, CPU_HISTORY)),
    linkHist: Object.freeze(trim(n.linkHist, LINK_FRAMES)),
    latHist: Object.freeze(trim(n.latHist, LINK_FRAMES)),
    packets: Object.freeze(trim(n.packets, PACKET_CAPACITY)),
  });
  const procs: ProcState = Object.freeze({
    ...p,
    list: Object.freeze(p.list),
    cpu: Object.freeze(p.cpu),
    mem: Object.freeze(p.mem),
    respawn: Object.freeze(p.respawn.map((r) => Object.freeze(r))),
  });
  return Object.freeze({
    ...d,
    log: Object.freeze(trim(d.log, LOG_CAPACITY)),
    cpu: Object.freeze(d.cpu),
    cpuHistory: Object.freeze(trim(d.cpuHistory, CPU_HISTORY)),
    flags: Object.isFrozen(d.flags) ? d.flags : Object.freeze(d.flags),
    net,
    procs,
  });
}

export function appendLog(d: Draft, src: string, text: string, level: LogLevel = 'info'): void {
  d.logSeq += 1;
  d.log.push({ seq: d.logSeq, tick: d.tick, time: d.time, src, level, text });
  // Trim lazily in large batches to keep catch-up linear.
  if (d.log.length > LOG_CAPACITY * 2) d.log.splice(0, d.log.length - LOG_CAPACITY);
}

export function hasFlag(d: { readonly flags: readonly string[] }, flag: string): boolean {
  return d.flags.includes(flag);
}

export function addFlag(d: Draft, flag: string): void {
  if (!d.flags.includes(flag)) d.flags = [...d.flags, flag];
}
