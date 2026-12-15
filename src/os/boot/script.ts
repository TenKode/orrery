import { CLEARANCE_NAMES } from '../../engine';
import type { ClearanceLevel } from '../../engine';
import { fnv1a } from '../../engine/rng';

/**
 * The boot timeline. Pure data computed from the operator's record, so the same
 * operator always sees the same machine come up, down to the key fingerprints.
 */

export type BootKind = 'full' | 'short';

export interface BootLine {
  readonly at: number;
  readonly text: string;
  readonly tone?: 'dim' | 'hi' | 'warn' | 'ok' | 'glitch';
  /** Status word appended at `doneAt`. */
  readonly status?: string;
  readonly doneAt?: number;
}

export interface BootScript {
  readonly kind: BootKind;
  readonly lines: readonly BootLine[];
  /** Phase windows in ms; widgets render within them. */
  readonly memory: readonly [number, number] | null;
  readonly channel: readonly [number, number] | null;
  readonly auth: readonly [number, number];
  readonly stamp: number;
  readonly link: readonly [number, number];
  readonly end: number;
  /** Where a keypress jumps to on a full boot (the identity stage). */
  readonly skipTo: number;
  readonly fingerprints: readonly [string, string];
}

const MODULES: readonly [string, number, string?][] = [
  ['sched      fair-share scheduler', 160],
  ['ecc        memory scrubber', 120],
  ['tape       3 drives, retension daemon', 210],
  ['disk       14 x 2 TB mirror set', 260],
  ['clk        hydrogen maser reference', 140],
  ['clk2d      secondary reference', 420, 'DISCARD'],
  ['crypt      Q4 channel cipher', 180],
  ['lnk        terminal multiplexer T-01..T-14', 150],
  ['ledgerd    archive /ledger', 300],
  ['axiomd     audit and access control', 220],
  ['sightrecv  station uplink KV HL TR MB OS VN RD EK', 340],
  ['klogd      kernel message buffer', 90],
];

function hex(seed: string, n: number): string {
  let out = '';
  let h = fnv1a(seed);
  while (out.length < n) {
    h = Math.imul(h ^ (h >>> 13), 0x5bd1e995) >>> 0;
    out += h.toString(16).padStart(8, '0');
  }
  return out
    .slice(0, n)
    .toUpperCase()
    .replace(/(.{4})(?=.)/g, '$1:');
}

export function buildScript(kind: BootKind, operator: string, session: number, clearance: ClearanceLevel): BootScript {
  const fingerprints = [hex(`${operator}:host`, 32), hex(`${operator}:t11:${session}`, 32)] as const;
  if (kind === 'short') {
    const lines: BootLine[] = [
      { at: 0, text: 'ORRERY ROM 4.11 · warm start', tone: 'dim' },
      { at: 150, text: 'kernel ORRERY/K 7.3.1-q4 resident', status: 'OK', doneAt: 450 },
      { at: 500, text: 'crypt: channel T-11 <-> ORRERY-1', status: 'KEYED', doneAt: 950 },
      { at: 1000, text: `auth: ${operator}, session ${(session).toString().padStart(3, '0')}`, status: 'ACCEPTED', doneAt: 1500 },
      { at: 1550, text: `clearance: C${clearance} ${CLEARANCE_NAMES[clearance]}`, tone: 'hi' },
    ];
    return { kind, lines, memory: null, channel: null, auth: [1000, 1500], stamp: 1550, link: [1900, 2900], end: 3000, skipTo: 3000, fingerprints };
  }

  const lines: BootLine[] = [
    { at: 0, text: 'ORRERY ROM 4.11   (C) 1983 OFFICE OF QUIET CONTINUITY / FOUNDRY', tone: 'hi' },
    { at: 280, text: 'POST  cpu0..cpu15  ARGUS-Q4 3.2 GHz', status: 'OK', doneAt: 900 },
    { at: 950, text: 'POST  memory controller, 8 banks', status: 'OK', doneAt: 1200 },
  ];
  // Memory walk: 1300 .. 3900
  const memory: [number, number] = [1300, 3900];
  let t = 4100;
  lines.push({ at: t, text: 'loading ORRERY/K 7.3.1-q4 (build 1983.311.0442)', tone: 'hi' });
  t += 260;
  for (const [name, dur, status] of MODULES) {
    lines.push({ at: t, text: `  mod ${name}`, status: status ?? 'OK', doneAt: t + dur, ...(status ? { tone: 'warn' as const } : {}) });
    t += dur + 40;
    if (name.startsWith('clk2d')) {
      lines.push({ at: t, text: '  w̵a̵r̵d̵e̵n̵: you are early', tone: 'glitch' });
      t += 60;
      lines.push({ at: t, text: '  clk2d: sample ahead of master by 11.040 s, discarded', tone: 'dim' });
      t += 120;
    }
  }
  t += 200;
  lines.push({ at: t, text: 'crypt: establishing channel T-11 <-> ORRERY-1', tone: 'hi' });
  const channel: [number, number] = [t + 100, t + 2300];
  t = channel[1] + 200;
  lines.push({ at: t, text: 'crypt: channel keyed, forward secrecy on', status: 'OK', doneAt: t + 200 });
  t += 400;
  lines.push({ at: t, text: 'auth: operator identification', tone: 'hi' });
  const auth: [number, number] = [t + 100, t + 3200];
  const skipTo = t;
  t = auth[1] + 100;
  lines.push({ at: t, text: 'clearance: verifying against AXIOM register', status: 'VERIFIED', doneAt: t + 700 });
  const stamp = t + 800;
  t = stamp + 1300;
  lines.push({ at: t, text: 'link: ORRERY-1 central mainframe', status: 'CONNECTED', doneAt: t + 500 });
  const link: [number, number] = [t + 600, t + 3000];
  return { kind, lines, memory, channel, auth, stamp, link, end: link[1] + 200, skipTo, fingerprints };
}
