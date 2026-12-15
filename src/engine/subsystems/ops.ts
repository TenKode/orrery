import type { OpPhase, OpTemplate } from '../../content/world';
import { CODENAMES, OP_COMMS, OP_PHASES, OP_TEMPLATES, PERSONNEL, WEATHER } from '../../content/world';
import type { Draft } from '../draft';
import { appendLog } from '../draft';
import { TOPOLOGY } from '../network/topology';
import type { Rng } from '../rng';
import type { Operation } from '../types';
import { hms, notify } from './world';

/**
 * Live operations. Each moves through its phases on its own clock, ticks off objectives
 * and talks on its comms log; when one closes, another is tasked. Events push into them:
 * a comms cut stops the log mid-sentence, a breach near the site pulls the team out.
 */

const topo = TOPOLOGY;
const MIN_OPS = 5;
const MAX_OPS = 8;
const COMMS_CAP = 30;
/** Phase lengths in ticks, [min, max]. */
const PHASE_TICKS: Readonly<Record<OpPhase, readonly [number, number]>> = {
  PLANNING: [480, 1200],
  STAGING: [480, 960],
  ACTIVE: [720, 1440],
  EXTRACTION: [240, 720],
  CLOSED: [360, 600],
};
/** Mean ticks between routine comms lines per operation (about 75 s). */
const CHATTER = 1 / 300;

function leadFor(t: OpTemplate, rng: Rng): string {
  const staff = PERSONNEL.filter((p) => p.dept === t.dept);
  return (staff.length > 1 ? rng.pick(staff.slice(1)) : rng.pick(staff)).id;
}

function fill(text: string, op: Pick<Operation, 'node' | 'lat' | 'lon'>, rng: Rng, time: number): string {
  const node = topo.nodes[op.node]?.id ?? '?';
  return text
    .replaceAll('{node}', node)
    .replaceAll('{zone}', `grid ${op.lat.toFixed(1)}/${op.lon.toFixed(1)}`)
    .replaceAll('{weather}', rng.pick(WEATHER))
    .replaceAll('{n}', String(rng.int(4, 40)))
    .replaceAll('{time}', hms(time));
}

function siteFor(t: OpTemplate, rng: Rng, taken: ReadonlySet<number>): number {
  const sites = topo.nodes.filter((n) => (t.at as readonly string[]).includes(n.kind) && n.kind !== 'unknown');
  const free = sites.filter((n) => !taken.has(n.index));
  return rng.pick(free.length ? free : sites).index;
}

export function newOperation(id: number, rng: Rng, tick: number, time: number, used: ReadonlySet<string>, sites: ReadonlySet<number>, phase: OpPhase = 'PLANNING'): Operation {
  const t = rng.pick(OP_TEMPLATES);
  const free = CODENAMES.filter((c) => !used.has(c));
  const codename = rng.pick(free.length ? free : CODENAMES);
  const node = siteFor(t, rng, sites);
  const site = topo.nodes[node];
  // The field position is near the site, not on it.
  const bearing = rng.next() * Math.PI * 2;
  const dist = (t.radius * (0.2 + rng.next() * 0.5)) / 111;
  const lat = Math.max(-80, Math.min(80, (site?.lat ?? 0) + Math.sin(bearing) * dist));
  const lon = (site?.lon ?? 0) + (Math.cos(bearing) * dist) / Math.max(0.2, Math.cos(((site?.lat ?? 0) * Math.PI) / 180));
  const [lo, hi] = PHASE_TICKS[phase];
  const pos = { node, lat, lon };
  const k = OP_PHASES.indexOf(phase);
  const done = Math.min(t.objectives.length, Math.round((t.objectives.length * Math.max(0, k - 1)) / 3));
  return {
    id,
    codename,
    dept: t.dept,
    summary: fill(t.summary, pos, rng, time),
    node,
    lat,
    lon,
    radiusKm: t.radius,
    phase,
    phaseSince: tick - (phase === 'PLANNING' ? 0 : rng.int(0, lo)),
    phaseEnds: tick + rng.int(phase === 'PLANNING' ? lo : 60, hi),
    objectives: t.objectives.map((o, i) => ({ text: fill(o, pos, rng, time), done: i < done })),
    comms: [],
    lead: leadFor(t, rng),
    cut: false,
    compromised: false,
  };
}

/** Five to seven operations already under way, each with a little history. */
export function initialOps(seed: number, rng: Rng, origin: number): { ops: Operation[]; opSeq: number } {
  const count = 5 + rng.int(0, 2);
  const ops: Operation[] = [];
  const used = new Set<string>();
  const sites = new Set<number>();
  const base = 300 + (seed % 400);
  for (let i = 0; i < count; i++) {
    const phase = rng.pick(['PLANNING', 'STAGING', 'ACTIVE', 'ACTIVE', 'EXTRACTION'] as const);
    let op = newOperation(base + i, rng, 0, origin, used, sites, phase);
    const lines = OP_COMMS[phase];
    const back = 1 + rng.int(0, 2);
    const comms = [];
    for (let j = back; j >= 1; j--) comms.push({ time: origin - j * rng.int(40, 300) * 1000, from: op.lead, text: fill(rng.pick(lines), op, rng, origin) });
    op = { ...op, comms };
    used.add(op.codename);
    sites.add(op.node);
    ops.push(op);
  }
  return { ops, opSeq: base + count };
}

function say(op: Operation, time: number, from: string, text: string): Operation {
  const comms = [...op.comms, { time, from, text }];
  return { ...op, comms: comms.length > COMMS_CAP ? comms.slice(-COMMS_CAP) : comms };
}

/** Breaks a line off part-way, as a cut link leaves it. */
export function truncate(text: string, rng: Rng): string {
  const at = Math.max(6, Math.floor(text.length * (0.3 + rng.next() * 0.4)));
  return text.slice(0, at);
}

export function tickOps(d: Draft, rng: Rng): void {
  const w = d.world;
  for (let i = 0; i < w.ops.length; i++) {
    let op = w.ops[i];
    if (!op) continue;
    if (op.phase !== 'CLOSED' && !op.cut && rng.chance(CHATTER)) {
      // Field teams do not repeat themselves back to back.
      const last = op.comms.at(-1)?.text;
      const lines = OP_COMMS[op.phase].filter((l) => !last || !last.startsWith(l.slice(0, 12)));
      if (lines.length) op = say(op, d.time, op.lead, fill(rng.pick(lines), op, rng, d.time));
    }
    if (d.tick >= op.phaseEnds) op = advance(d, op, rng);
    w.ops[i] = op;
  }
  // Retire closed operations once they have been on the board a while, and task new ones.
  for (let i = w.ops.length - 1; i >= 0; i--) {
    const op = w.ops[i];
    if (op?.phase === 'CLOSED' && d.tick >= op.phaseEnds) w.ops.splice(i, 1);
  }
  const live = w.ops.filter((o) => o.phase !== 'CLOSED').length;
  if (w.ops.length < MAX_OPS && (live < MIN_OPS || rng.chance(1 / 2400))) {
    const op = newOperation(w.opSeq++, rng, d.tick, d.time, new Set(w.ops.map((o) => o.codename)), new Set(w.ops.map((o) => o.node)));
    const head = PERSONNEL.find((p) => p.dept === op.dept)?.id ?? op.lead;
    w.ops.push(say(op, d.time, head, `tasked: ${op.summary}`));
    appendLog(d, 'opsd', `operation ${op.codename} opened by ${op.dept}`);
  }
}

function advance(d: Draft, op: Operation, rng: Rng): Operation {
  if (op.phase === 'CLOSED') return op;
  const next = OP_PHASES[OP_PHASES.indexOf(op.phase) + 1] ?? 'CLOSED';
  const [lo, hi] = PHASE_TICKS[next];
  const n = op.objectives.length;
  const target = op.compromised ? op.objectives.filter((o) => o.done).length : next === 'CLOSED' ? n : Math.round((n * (OP_PHASES.indexOf(next) - 1)) / 3);
  const objectives = op.objectives.map((o, i) => (i < target ? { ...o, done: true } : o));
  const line = op.compromised && next === 'CLOSED' ? 'closed early. Site compromised; findings incomplete' : fill(rng.pick(OP_COMMS[next]), op, rng, d.time);
  let out: Operation = { ...op, phase: next, phaseSince: d.tick, phaseEnds: d.tick + rng.int(lo, hi), objectives };
  if (!op.cut) out = say(out, d.time, op.lead, line);
  if (next === 'ACTIVE' || next === 'CLOSED') {
    notify(d, 'info', `${op.codename}: ${next === 'ACTIVE' ? 'team active at ' + (topo.nodes[op.node]?.id ?? '?') : 'operation closed'}`, 'ops', String(op.id));
  }
  appendLog(d, 'opsd', `${op.codename} ${op.phase} -> ${next}`);
  return out;
}

/** Pulls teams out of a compromised area. */
export function compromiseNear(d: Draft, node: number): string[] {
  const w = d.world;
  const near = new Set([node, ...(topo.adj[node] ?? []).map((li) => { const l = topo.links[li]; return l ? (l.a === node ? l.b : l.a) : node; })]);
  const hit: string[] = [];
  w.ops = w.ops.map((op) => {
    if (!near.has(op.node) || op.phase === 'CLOSED' || op.phase === 'EXTRACTION' || op.compromised) return op;
    hit.push(op.codename);
    return say({ ...op, compromised: true, phase: 'EXTRACTION', phaseSince: d.tick, phaseEnds: d.tick + 240 }, d.time, 'ecastellan', 'ordered out: foreign traffic at the site. Leave the kit.');
  });
  return hit;
}

/** Cuts an operation's comms mid-sentence. */
export function cutComms(d: Draft, rng: Rng, opId: number): void {
  const w = d.world;
  w.ops = w.ops.map((op) => (op.id === opId ? say({ ...op, cut: true }, d.time, op.lead, truncate(fill(rng.pick(OP_COMMS[op.phase]), op, rng, d.time), rng)) : op));
}

export function restoreComms(d: Draft, opId: number, gapMs: number): void {
  const w = d.world;
  w.ops = w.ops.map((op) => (op.id === opId ? say({ ...op, cut: false }, d.time, op.lead, `comms restored after ${Math.round(gapMs / 1000)} s; resending last`) : op));
}
