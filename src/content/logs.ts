import type { ClearanceLevel } from '../engine/types';

/**
 * Archived system logs. Most lines are the routine noise of a machine that has run since
 * 1983; a few were written by something that was not keeping the same time as the rest.
 *
 * Placeholders filled by the viewer: {operator} (the operator ID), {first} (the operator's
 * first contact, as a log stamp) and {second} (the Second Clock: now plus 11.04 s).
 */

export type LogLevelTag = 'info' | 'warn' | 'crit';

export interface LogLine {
  /** Sequence number as written; gaps and reversals are part of the record. */
  readonly seq: number;
  /** Timestamp as recorded. May be corrupt. */
  readonly stamp: string;
  readonly src: string;
  readonly level: LogLevelTag;
  readonly text: string;
  /** The stamp does not fit its place in the sequence. */
  readonly bad?: true;
}

export interface LogArchive {
  readonly id: string;
  readonly path: string;
  readonly title: string;
  readonly clearance: ClearanceLevel;
  readonly lines: readonly LogLine[];
}

interface Story {
  /** Position in the file (0..1). */
  readonly at: number;
  readonly stamp?: string;
  readonly src?: string;
  readonly level?: LogLevelTag;
  readonly text: string;
  readonly bad?: true;
}

interface Spec {
  readonly id: string;
  readonly path: string;
  readonly title: string;
  readonly clearance: ClearanceLevel;
  readonly start: string;
  /** Seconds between routine lines, on average. */
  readonly step: number;
  readonly count: number;
  readonly srcs: readonly string[];
  readonly routine: readonly string[];
  readonly story: readonly Story[];
  /** How many routine lines get a garbled stamp. */
  readonly garble: number;
}

function rng(seed: string): () => number {
  let s = 0x811c9dc5;
  for (let i = 0; i < seed.length; i++) s = Math.imul(s ^ seed.charCodeAt(i), 0x01000193);
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const fmt = (ms: number) => new Date(ms).toISOString().slice(0, 19).replace('T', ' ');

/** A stamp damaged the ways old media damage things: dropped digits, bit flips, a zeroed field. */
function garbled(stamp: string, r: () => number): string {
  const k = Math.floor(r() * 4);
  if (k === 0) return stamp.replace(/\d/g, (d) => (r() < 0.3 ? '#' : d));
  if (k === 1) return `${stamp.slice(0, 11)}${String(24 + Math.floor(r() * 75)).padStart(2, '0')}${stamp.slice(13)}`;
  if (k === 2) return `0000-00-00 ${stamp.slice(11)}`;
  return stamp.replace(/0/g, () => (r() < 0.5 ? 'O' : '0'));
}

function fill(template: string, r: () => number): string {
  return template.replace(/\{n\}/g, () => String(Math.floor(r() * 9000) + 100)).replace(/\{h\}/g, () => `0x${Math.floor(r() * 0xffffff).toString(16).padStart(6, '0')}`);
}

function build(spec: Spec): LogArchive {
  const r = rng(spec.id);
  const lines: LogLine[] = [];
  let t = Date.parse(spec.start);
  const storyAt = spec.story.map((s) => Math.floor(s.at * spec.count));
  const garbleSet = new Set<number>();
  while (garbleSet.size < spec.garble) garbleSet.add(Math.floor(r() * spec.count));
  let seq = 1;
  for (let i = 0; i < spec.count; i++) {
    t += Math.round((0.3 + r() * 1.4) * spec.step * 1000);
    spec.story.forEach((s, k) => {
      if (storyAt[k] !== i) return;
      lines.push({ seq: seq++, stamp: s.stamp ?? fmt(t), src: s.src ?? spec.srcs[0] ?? 'kernel', level: s.level ?? 'warn', text: s.text, ...(s.bad ? { bad: true as const } : {}) });
    });
    const stamp = fmt(t);
    const bad = garbleSet.has(i);
    const src = spec.srcs[Math.floor(r() * spec.srcs.length)] ?? 'kernel';
    const raw = fill(spec.routine[Math.floor(r() * spec.routine.length)] ?? '', r);
    // A routine line that names its daemon is filed under that daemon.
    const named = /^([a-z0-9-]+): (.*)$/.exec(raw);
    lines.push({
      seq: seq++,
      stamp: bad ? garbled(stamp, r) : stamp,
      src: named?.[1] ?? src,
      level: r() < 0.06 ? 'warn' : 'info',
      text: named?.[2] ?? raw,
      ...(bad ? { bad: true as const } : {}),
    });
  }
  return { id: spec.id, path: spec.path, title: spec.title, clearance: spec.clearance, lines };
}

const SPECS: readonly Spec[] = [
  {
    id: 'clk2-1983',
    path: '/var/log/archive/clk2.1983',
    title: 'Secondary clock reference, installation',
    clearance: 1,
    start: '1983-11-07T01:58:00Z',
    step: 41,
    count: 150,
    garble: 9,
    srcs: ['clk2', 'clk', 'kernel'],
    routine: [
      'master reference stable, jitter {n} ns',
      'clk2: discipline loop sample {n}',
      'ntpd-proto: peer TR-RELAY offset +0.00{n} s',
      'kernel: timer interrupt rate nominal',
      'clk2: oven temperature settled',
      'clk: leap table checked, no entries pending',
      'clk2: phase comparator idle',
    ],
    story: [
      { at: 0.02, src: 'clk2', level: 'info', text: 'secondary reference installed by FOUNDRY engineer, serial 1983-0442' },
      { at: 0.06, src: 'clk2', text: 'secondary reference leads master by 11.040 s; slewing' },
      { at: 0.18, src: 'clk2', text: 'slew complete. secondary reference leads master by 11.040 s' },
      { at: 0.31, src: 'clk2', text: 'step adjust -11.040 s applied' },
      { at: 0.32, src: 'clk2', text: 'secondary reference leads master by 11.040 s', bad: true, stamp: '1983-11-07 02:51:06' },
      { at: 0.45, src: 'clk', level: 'info', text: 'engineer note: replace crystal. (crystal replaced 02:40.)' },
      { at: 0.58, src: 'clk2', text: 'secondary reference leads master by 11.040 s. crystal is not the cause' },
      { at: 0.71, src: 'clk', level: 'info', text: 'by order of the installing engineer: clk2 is discarded by design. do not file tickets about it.' },
      { at: 0.86, src: 'login', level: 'info', text: 'T-11: session opened for {operator}', stamp: '{first}', bad: true },
      { at: 0.87, src: 'clk2', text: 'secondary reference agrees with the session stamp' },
    ],
  },
  {
    id: 'tty11-1986',
    path: '/var/log/archive/tty11.1986',
    title: 'Terminal T-11 line activity, February 1986',
    clearance: 2,
    start: '1986-02-11T02:31:00Z',
    step: 22,
    count: 120,
    garble: 6,
    srcs: ['tty11', 'ldrv11', 'kernel'],
    routine: ['tty11: carrier detect low, no session', 'ldrv11: idle, line impedance {n} ohm', 'kernel: serial controller poll', 'tty11: keepalive sent to ORRERY-1', 'ldrv11: drive level 0.{n} V'],
    story: [
      { at: 0.4, stamp: '1986-02-11 02:50:55', src: 'ldrv11', text: 'line driver keyed for 4.000 s with no session open', bad: true },
      { at: 0.41, src: 'ldrv11', text: 'output not addressed to any port. 4.1 MHz component on the line' },
      { at: 0.42, src: 'tty11', level: 'info', text: 'carrier detect low, no session' },
      { at: 0.6, src: 'kernel', level: 'info', text: 'operator note (V. Okonkwo): nobody at T-11 tonight. rack locked from 22:00.' },
      { at: 0.61, stamp: '1986-02-11 02:51:06', src: 'sightrecv', text: 'KV reports precursor, 4 seconds, no echo. register PRC-1986-0007' },
    ],
  },
  {
    id: 'sight-1997',
    path: '/var/log/archive/sightrecv.1997',
    title: 'Station HL receiver log, April 1997',
    clearance: 2,
    start: '1997-04-12T03:30:00Z',
    step: 30,
    count: 110,
    garble: 14,
    srcs: ['sightrecv', 'hl-array', 'kernel'],
    routine: ['hl-array: element {n} gain trimmed', 'sightrecv: sweep 4.0-4.2 MHz clear', 'hl-array: wind {n} km/h, array stowed partially', 'sightrecv: calibration tone recovered', 'kernel: tape {n} mounted'],
    story: [
      { at: 0.35, src: 'sightrecv', text: 'precursor, 4.1 MHz, lead +11.040 s. register PRC-1997-0012' },
      { at: 0.36, src: 'sightrecv', text: 'drift profile: no match in FOUNDRY catalogue' },
      { at: 0.37, stamp: '2031-04-12 04:12:00', src: 'hl-array', text: 'station clock reports 2031. resetting from master', bad: true },
      { at: 0.38, stamp: '2031-04-12 04:12:00', src: 'hl-array', text: 'reset refused: station clock reports it is correct', bad: true },
      { at: 0.52, src: 'sightrecv', level: 'info', text: 'operator note: echo still not received. holding register open.' },
      { at: 0.9, src: 'sightrecv', level: 'info', text: 'register PRC-1997-0012 remains open' },
    ],
  },
  {
    id: 'axiomd-2019',
    path: '/var/log/archive/axiomd.2019',
    title: 'AXIOM session audit, T-11, April 2019',
    clearance: 3,
    start: '2019-04-11T21:00:00Z',
    step: 64,
    count: 140,
    garble: 5,
    srcs: ['axiomd', 'login', 'kernel'],
    routine: ['axiomd: session reyes on T-11 within profile', 'axiomd: archive read by reyes, {n} bytes', 'login: keepalive reyes', 'kernel: swap {n} pages', 'axiomd: review cycle {n} complete, 0 findings'],
    story: [
      { at: 0.2, src: 'axiomd', text: 'reyes reading SIGHT spool outside assigned scope' },
      { at: 0.38, src: 'login', text: 'second session on T-11 while reyes logged in: account warden' },
      { at: 0.39, src: 'axiomd', text: 'account warden cannot be audited: record predates AXIOM', level: 'crit' },
      { at: 0.4, src: 'axiomd', text: 'session stamps for warden lead master by 11.040 s', bad: true, stamp: '2019-04-12 04:12:11' },
      { at: 0.62, src: 'login', level: 'info', text: 'reyes: session closed. home directory sealed at C3 by LEDGER.' },
      { at: 0.63, src: 'axiomd', text: 'warden: session still open', bad: true, stamp: '{second}' },
    ],
  },
  {
    id: 'foundry-2009',
    path: '/var/log/archive/tallow.2009',
    title: 'FOUNDRY TALLOW transmit harness',
    clearance: 4,
    start: '2009-11-14T02:40:00Z',
    step: 18,
    count: 100,
    garble: 4,
    srcs: ['tallow', 'fdy-lab', 'kernel'],
    routine: ['fdy-lab: bench rig 2 warm, {n} W', 'tallow: dummy load swr 1.{n}', 'kernel: harness poll', 'fdy-lab: oscillator locked'],
    story: [
      { at: 0.3, src: 'tallow', level: 'info', text: 'transmission armed: plain language, 4 seconds, 4.1 MHz' },
      { at: 0.4, stamp: '2009-11-14 02:59:48', src: 'sightrecv', text: 'KV reports precursor ahead of transmission: lead +11.040 s', bad: true },
      { at: 0.41, src: 'tallow', text: 'keyed. 4.000 s. off.' },
      { at: 0.42, src: 'fdy-lab', text: 'bench rig 2 output measured: zero. energy was on the T-11 line driver', level: 'crit' },
      { at: 0.7, src: 'tallow', level: 'info', text: 'harness suspended by DIR-2009-1201. command table entry left in place.' },
    ],
  },
  {
    id: 'acct-table',
    path: '/var/log/archive/acct.table',
    title: 'Account table, all writes since installation',
    clearance: 5,
    start: '1983-11-07T02:00:00Z',
    step: 86400 * 120,
    count: 120,
    garble: 3,
    srcs: ['acct', 'kernel'],
    routine: ['acct: operator record written, cohort {n}', 'acct: password age check', 'acct: operator record retired', 'kernel: table compaction'],
    story: [
      { at: 0.0, stamp: '1983-11-07 02:00:01', src: 'acct', level: 'info', text: 'account root created by installing engineer' },
      { at: 0.001, stamp: '1983-11-07 02:00:02', src: 'acct', text: 'account warden created by installing engineer. channel: LACUNA', bad: true },
      { at: 0.3, src: 'acct', text: 'removal of warden refused: account owns the T-11 line driver' },
      { at: 0.6, src: 'acct', text: 'removal of warden refused: account owns the T-11 line driver' },
      { at: 0.95, stamp: '{first}', src: 'acct', level: 'info', text: 'operator record written: {operator}, terminal T-11', bad: true },
      { at: 0.96, stamp: '{second}', src: 'acct', text: 'warden: last write. reads: not yet.', bad: true },
    ],
  },
];

export const LOG_ARCHIVES: readonly LogArchive[] = SPECS.map(build);

export interface LogFill {
  readonly operator: string;
  readonly first: number;
  /** The Second Clock: the master time plus 11.04 s. */
  readonly second: number;
}

/** Fills a log string's placeholders. */
export function fillLog(s: string, f: LogFill): string {
  return s.replace('{operator}', f.operator).replace('{first}', fmt(f.first)).replace('{second}', fmt(Math.floor(f.second / 1000) * 1000));
}

/** A whole archive as plain text, the way `cat` shows it. */
export function logText(a: LogArchive, f: LogFill): string {
  return a.lines.map((l) => `${String(l.seq).padStart(5, '0')} [${fillLog(l.stamp, f)}] ${l.src.padEnd(9)} ${fillLog(l.text, f)}`).join('\n');
}
