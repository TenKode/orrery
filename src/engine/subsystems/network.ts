import type { Department } from '../../content/types';
import type { Proto } from '../../content/network';
import { DEPT_PROTO, ORIGIN_RATE } from '../../content/network';
import type { Draft, NetDraft } from '../draft';
import { appendLog } from '../draft';
import type { RouteTree } from '../network/routes';
import { HOP_MS, RouteCache, linksOf, pathTo } from '../network/routes';
import { TOPOLOGY } from '../network/topology';
import type { Rng } from '../rng';
import { noise1 } from '../rng';
import type { NetState, NodeStatus, Packet } from '../types';
import { CPU_HISTORY, LINK_FRAMES, LINK_SAMPLE_TICKS, PACKET_CAPACITY, TICK_MS } from '../types';

/**
 * Network traffic as flows between sites. Every number the views show is derived here:
 * link load is the sum of the flows routed over it, latency is propagation plus a queue
 * that grows with load, node load follows the traffic it switches, and packets are
 * samples of the same flows. Nothing is rolled independently.
 */

const topo = TOPOLOGY;
const routes = new RouteCache(topo);

export const DEPARTMENTS: readonly Department[] = ['DIRECTORATE', 'SIGHT', 'LEDGER', 'CHORUS', 'FOUNDRY', 'AXIOM'];

/** The mainframe process that terminates each department's traffic. */
export const DEPT_DRIVER: Readonly<Record<Department, string>> = {
  DIRECTORATE: 'dirsvc',
  SIGHT: 'sightrecv',
  LEDGER: 'ledgerd',
  CHORUS: 'chorusd',
  FOUNDRY: 'foundryd',
  AXIOM: 'axiomd',
};

export interface Flow {
  readonly src: number;
  readonly dst: number;
  readonly proto: Proto;
  readonly dept: Department;
  /** Mean Mbit/s. */
  readonly base: number;
  /** Which end the route tree is rooted at. */
  readonly root: number;
}

function buildFlows(): Flow[] {
  const core = topo.core;
  const flows: Flow[] = [];
  for (const n of topo.nodes) {
    if (n.index === core || n.kind === 'unknown') continue;
    const proto: Proto = n.kind === 'relay' ? 'CTL' : DEPT_PROTO[n.dept];
    flows.push({ src: n.index, dst: core, proto, dept: n.dept, base: ORIGIN_RATE[n.kind], root: core });
  }
  const axm = topo.index('AXM-WATCH');
  if (axm !== undefined) {
    for (const n of topo.nodes) {
      if (n.index === axm || n.index === core || n.kind === 'unknown') continue;
      flows.push({ src: axm, dst: n.index, proto: 'AUD', dept: 'AXIOM', base: 0.35, root: axm });
    }
  }
  const fdy = topo.index('FDY-LAB');
  if (fdy !== undefined) flows.push({ src: core, dst: fdy, proto: 'FDY', dept: 'FOUNDRY', base: 16, root: core });
  const ldg = topo.index('LDG-ANNEX');
  if (ldg !== undefined) flows.push({ src: core, dst: ldg, proto: 'LDG', dept: 'LEDGER', base: 24, root: core });
  return flows;
}

export const FLOWS: readonly Flow[] = buildFlows();

/** Mean Mbit/s per department with every process running, for normalising process load. */
export const DEPT_NOMINAL: Readonly<Record<Department, number>> = (() => {
  const out = Object.fromEntries(DEPARTMENTS.map((d) => [d, 0])) as Record<Department, number>;
  for (const f of FLOWS) out[f.dept] += f.base;
  return out;
})();

export function emptyNet(): NetState {
  return {
    nodeLoad: topo.nodes.map(() => 0),
    nodeStatus: topo.nodes.map((): NodeStatus => 'up'),
    linkMbps: topo.links.map(() => 0),
    linkLoad: topo.links.map(() => 0),
    linkLatency: topo.links.map((l) => l.baseLatency),
    deptMbps: Object.fromEntries(DEPARTMENTS.map((d) => [d, 0])) as Record<Department, number>,
    foreignMbps: 0,
    totalMbps: 0,
    lostMbps: 0,
    throughput: [],
    linkHist: [],
    latHist: [],
    packets: [],
    packetSeq: 0,
    prcCount: 0,
    maint: null,
  };
}

// ---------------------------------------------------------------- maintenance

/** A relay maintenance window opens every 10 minutes of wall time, 3 minutes into the slot, for 2 minutes. */
export const MAINT_PERIOD_MS = 10 * 60_000;
const MAINT_OFFSET_MS = 3 * 60_000;
export const MAINT_LENGTH_MS = 2 * 60_000;
const MAINT_NOTICE_MS = 60_000;
const RELAYS = topo.nodes.filter((n) => n.kind === 'relay').map((n) => n.index);

/** The scheduled window containing or following `time`. The schedule is global, not per operator. */
export function maintenanceAt(time: number): { node: number; from: number; until: number } {
  const slot = Math.floor((time - MAINT_OFFSET_MS) / MAINT_PERIOD_MS);
  const from = slot * MAINT_PERIOD_MS + MAINT_OFFSET_MS;
  const pick = (s: number) => RELAYS[Math.floor(noise1(0x5eed, 77, s) * RELAYS.length) % RELAYS.length] ?? 0;
  if (time < from + MAINT_LENGTH_MS) return { node: pick(slot), from, until: from + MAINT_LENGTH_MS };
  const next = from + MAINT_PERIOD_MS;
  return { node: pick(slot + 1), from: next, until: next + MAINT_LENGTH_MS };
}

function tickMaintenance(d: Draft, n: NetDraft, isolated: ReadonlySet<number>): void {
  const w = maintenanceAt(d.time);
  const prev = d.time - TICK_MS;
  const id = topo.nodes[w.node]?.id ?? '?';
  const skip = isolated.has(w.node);
  if (prev < w.from - MAINT_NOTICE_MS && d.time >= w.from - MAINT_NOTICE_MS && !skip) {
    appendLog(d, 'cron', `relay maintenance in 60 s: ${id}, 2 min, traffic will reroute`);
  }
  if (d.time >= w.from && d.time < w.until && !skip) {
    if (!n.maint || n.maint.node !== w.node) {
      n.maint = w;
      appendLog(d, 'cron', `${id} entering scheduled maintenance`);
    }
  } else if (n.maint) {
    appendLog(d, 'cron', `${topo.nodes[n.maint.node]?.id ?? '?'} maintenance complete, back in service`);
    n.maint = null;
  }
}

// ---------------------------------------------------------------- traffic

/** Nodes cut off for good by the operator. */
export function isolatedSet(flags: readonly string[]): Set<number> {
  const out = new Set<number>();
  for (const f of flags) {
    if (!f.startsWith('isolated:')) continue;
    const i = topo.index(f.slice(9));
    if (i !== undefined) out.add(i);
  }
  return out;
}

/** What routing must avoid right now: dark nodes and cut links. */
export interface Routing {
  readonly nodes: ReadonlySet<number>;
  readonly links: ReadonlySet<number>;
  readonly key: string;
}

function routingOf(nodes: ReadonlySet<number>, links: ReadonlySet<number>): Routing {
  const key = `${[...nodes].sort((a, b) => a - b).join(',')}/${[...links].sort((a, b) => a - b).join(',')}`;
  return { nodes, links, key };
}

/** Route trees for the current routing. Exposed so `trace` sees exactly what traffic uses. */
export function treeFrom(root: number, r: Routing): RouteTree {
  return routes.tree(root, r.nodes, r.key, r.links);
}

/** Unregistered nodes currently carrying traffic, by node index. */
export function revealedNodes(s: { readonly world: { readonly active: readonly { readonly kind: string; readonly node?: number }[] } }): Set<number> {
  const out = new Set<number>();
  for (const e of s.world.active) if (e.kind === 'unknown-node' && e.node !== undefined) out.add(e.node);
  return out;
}

const UNKNOWN_NODES = topo.nodes.filter((n) => n.kind === 'unknown').map((n) => n.index);

/** Routing as the network sees it in a given state (isolation, maintenance, hidden nodes, cut links). */
export function blockedOf(s: {
  readonly flags: readonly string[];
  readonly net: { readonly maint: NetState['maint'] };
  readonly world: { readonly active: readonly { readonly kind: string; readonly node?: number; readonly links?: readonly number[] }[] };
}): Routing {
  const nodes = isolatedSet(s.flags);
  if (s.net.maint) nodes.add(s.net.maint.node);
  const shown = revealedNodes(s);
  for (const u of UNKNOWN_NODES) if (!shown.has(u)) nodes.add(u);
  const links = new Set<number>();
  for (const e of s.world.active) if (e.kind === 'comms') for (const li of e.links ?? []) links.add(li);
  return routingOf(nodes, links);
}

/** Path for a flow, oriented from src to dst; empty when there is no route. */
export function flowPath(f: { readonly src: number; readonly dst: number; readonly root: number }, r: Routing): number[] {
  if (r.nodes.has(f.src) || r.nodes.has(f.dst)) return [];
  const p = pathTo(treeFrom(f.root, r), f.root === f.dst ? f.src : f.dst);
  return f.root === f.dst ? p.reverse() : p;
}

interface FlowPlan {
  readonly paths: readonly (readonly number[])[];
  readonly links: readonly (readonly number[])[];
}

const plans = new Map<string, FlowPlan>();
const EMPTY: readonly number[] = Object.freeze([]);
const FLOW_DEPT = FLOWS.map((f) => DEPARTMENTS.indexOf(f.dept));
// Scratch buffers reused every tick; nothing here escapes into state.
const scratchNode = new Float64Array(topo.nodes.length);
const scratchLink = new Float64Array(topo.links.length);
const scratchDept = new Float64Array(DEPARTMENTS.length);
const scratchRate = new Float64Array(FLOWS.length);
const driverOn = new Float64Array(DEPARTMENTS.length);

/** Paths and link lists for every flow under a routing, cached: routes change only when nodes or links do. */
function planFor(r: Routing): FlowPlan {
  let plan = plans.get(r.key);
  if (!plan) {
    if (plans.size > 128) plans.clear();
    const paths = FLOWS.map((f) => Object.freeze(flowPath(f, r)));
    plan = { paths, links: paths.map((p) => Object.freeze(linksOf(topo, p))) };
    plans.set(r.key, plan);
  }
  return plan;
}

/** Traffic added by events: transmissions, breaches, unregistered nodes. A null dept is foreign. */
export interface ExtraFlow {
  readonly src: number;
  readonly dst: number;
  readonly proto: Proto;
  readonly dept: Department | null;
  readonly rate: number;
  readonly flags: string;
}

export function extraFlows(s: { readonly world: { readonly active: readonly { readonly kind: string; readonly node?: number }[] } }): ExtraFlow[] {
  const out: ExtraFlow[] = [];
  for (const e of s.world.active) {
    if (e.node === undefined) continue;
    if (e.kind === 'transmission') out.push({ src: e.node, dst: topo.core, proto: 'XMT', dept: 'SIGHT', rate: 18, flags: 'XMT CARRIER' });
    else if (e.kind === 'breach') out.push({ src: e.node, dst: topo.core, proto: 'UNK', dept: null, rate: 26, flags: 'FOREIGN' });
    else if (e.kind === 'unknown-node') out.push({ src: e.node, dst: topo.core, proto: 'UNK', dept: null, rate: 12, flags: 'UNREGISTERED' });
  }
  return out;
}

const SIZE: Readonly<Record<Proto, readonly [number, number]>> = {
  RAW: [1400, 9000],
  LDG: [4096, 4096],
  OPS: [180, 1200],
  FDY: [64, 1500],
  AUD: [96, 512],
  CTL: [64, 64],
  T11: [64, 256],
  PRC: [4096, 4096],
  XMT: [512, 2048],
  UNK: [64, 1400],
};

/** Mean ticks between precursor captures (about 2.5 minutes). */
const PRC_RATE = 1 / 600;

export function tickNetwork(d: Draft, rng: Rng, alive: ReadonlySet<string>): void {
  const n = d.net;
  const isolated = isolatedSet(d.flags);
  tickMaintenance(d, n, isolated);
  const routing = blockedOf(d);
  const blocked = routing.nodes;

  const nodeMbps = scratchNode.fill(0);
  const linkMbps = scratchLink.fill(0);
  const dept = scratchDept.fill(0);
  const rates = scratchRate;
  let total = 0;
  let baseTotal = 0;
  let lost = 0;
  const t = d.tick / 120;
  const plan = planFor(routing);
  const ctlOn = alive.has('netd');
  for (let k = 0; k < DEPARTMENTS.length; k++) driverOn[k] = alive.has(DEPT_DRIVER[DEPARTMENTS[k] ?? 'SIGHT']) ? 1 : 0.04;

  for (let i = 0; i < FLOWS.length; i++) {
    const f = FLOWS[i];
    if (!f) continue;
    const di = FLOW_DEPT[i] ?? 0;
    // A stopped receiver leaves only retries on the wire; without netd, control traffic stops entirely.
    const gate = f.proto === 'CTL' ? (ctlOn ? 1 : 0) : (driverOn[di] ?? 1);
    const offered = f.base * (0.55 + 0.9 * (noise1(d.seed, 3000 + i, t) * 0.75 + noise1(d.seed, 3500 + i, t * 3.1) * 0.25)) * gate;
    const path = plan.paths[i] ?? EMPTY;
    if (path.length === 0) {
      rates[i] = 0;
      lost += offered;
      continue;
    }
    rates[i] = offered;
    total += offered;
    baseTotal += offered;
    dept[di] = (dept[di] ?? 0) + offered;
    for (let j = 0; j < path.length; j++) {
      const v = path[j] ?? 0;
      nodeMbps[v] = (nodeMbps[v] ?? 0) + offered;
    }
    const links = plan.links[i] ?? EMPTY;
    for (let j = 0; j < links.length; j++) {
      const li = links[j] ?? 0;
      linkMbps[li] = (linkMbps[li] ?? 0) + offered;
    }
  }

  // Event traffic, routed like any other.
  let foreign = 0;
  const extras = extraFlows(d);
  const extraPaths: (readonly number[])[] = [];
  for (const x of extras) {
    const path = flowPath({ src: x.src, dst: x.dst, root: x.dst }, routing);
    extraPaths.push(path);
    if (path.length === 0) {
      lost += x.rate;
      continue;
    }
    total += x.rate;
    if (x.dept) {
      const k = DEPARTMENTS.indexOf(x.dept);
      dept[k] = (dept[k] ?? 0) + x.rate;
    } else foreign += x.rate;
    for (const v of path) nodeMbps[v] = (nodeMbps[v] ?? 0) + x.rate;
    for (const li of linksOf(topo, path)) linkMbps[li] = (linkMbps[li] ?? 0) + x.rate;
  }

  const reach = treeFrom(topo.core, routing);
  for (const node of topo.nodes) {
    const i = node.index;
    const load = (nodeMbps[i] ?? 0) / node.capacity;
    n.nodeLoad[i] = load;
    n.nodeStatus[i] = isolated.has(i)
      ? 'down'
      : node.kind === 'unknown' && blocked.has(i)
        ? 'hidden'
      : n.maint?.node === i
        ? 'maint'
        : !Number.isFinite(reach.cost[i] ?? Infinity)
          ? 'unreachable'
          : load > 0.92
            ? 'degraded'
            : 'up';
  }
  for (const l of topo.links) {
    const mbps = linkMbps[l.index] ?? 0;
    const u = Math.min(1, mbps / l.capacity);
    n.linkMbps[l.index] = mbps;
    n.linkLoad[l.index] = u;
    const q = Math.min(u, 0.97);
    n.linkLatency[l.index] = l.baseLatency + (l.medium === 'sat' ? 9 : 0.8) * (q / (1 - q));
  }
  n.deptMbps = {
    DIRECTORATE: dept[0] ?? 0,
    SIGHT: dept[1] ?? 0,
    LEDGER: dept[2] ?? 0,
    CHORUS: dept[3] ?? 0,
    FOUNDRY: dept[4] ?? 0,
    AXIOM: dept[5] ?? 0,
  };
  n.foreignMbps = foreign;
  n.totalMbps = total;
  n.lostMbps = lost;
  n.throughput.push(total);
  if (n.throughput.length > CPU_HISTORY * 2) n.throughput.splice(0, n.throughput.length - CPU_HISTORY);
  if (d.tick % LINK_SAMPLE_TICKS === 0) {
    n.linkHist.push(Object.freeze([...n.linkLoad]));
    n.latHist.push(Object.freeze([...n.linkLatency]));
    if (n.linkHist.length > LINK_FRAMES * 2) {
      n.linkHist.splice(0, n.linkHist.length - LINK_FRAMES);
      n.latHist.splice(0, n.latHist.length - LINK_FRAMES);
    }
  }

  emitPackets(d, rng, rates, plan, baseTotal);
  extras.forEach((x, k) => {
    const path = extraPaths[k] ?? [];
    // About one packet a second per event flow, so it stands out without flooding the capture.
    if (path.length > 0 && rng.chance(0.25)) {
      const [lo, hi] = SIZE[x.proto];
      pushPacket(n, { seq: 0, tick: d.tick, time: d.time, src: x.src, dst: x.dst, proto: x.proto, size: rng.int(lo, hi), flags: x.flags, path, latency: pathLatency(path, n) });
    }
  });
  if (alive.has('sightrecv') && rng.chance(PRC_RATE)) capturePrecursor(d, rng, routing);
}

function pathLatency(path: readonly number[], n: NetDraft, links: readonly number[] = linksOf(topo, path)): number {
  let ms = HOP_MS * Math.max(0, path.length - 1);
  for (const li of links) ms += n.linkLatency[li] ?? 0;
  return ms;
}

function emitPackets(d: Draft, rng: Rng, rates: Float64Array, plan: FlowPlan, total: number): void {
  const n = d.net;
  if (total <= 0) return;
  const expected = total / 240;
  const count = Math.min(6, Math.floor(expected) + (rng.next() < expected % 1 ? 1 : 0));
  for (let k = 0; k < count; k++) {
    let r = rng.next() * total;
    let i = 0;
    for (; i < rates.length - 1; i++) {
      r -= rates[i] ?? 0;
      if (r < 0) break;
    }
    const f = FLOWS[i];
    const path = plan.paths[i];
    const links = plan.links[i] ?? [];
    if (!f || !path || path.length === 0) continue;
    const [lo, hi] = SIZE[f.proto];
    const size = lo === hi ? lo : rng.int(lo, hi);
    let peak = 0;
    for (const li of links) peak = Math.max(peak, n.linkLoad[li] ?? 0);
    const flags = [f.proto === 'CTL' ? 'KA' : 'ENC', f.proto === 'AUD' ? 'SIG' : '', size > 1500 ? 'JUMBO' : '', peak > 0.85 && rng.chance(0.35) ? 'RTX' : '']
      .filter(Boolean)
      .join(' ');
    pushPacket(n, { seq: 0, tick: d.tick, time: d.time, src: f.src, dst: f.dst, proto: f.proto, size, flags, path, latency: pathLatency(path, n, links) });
  }
}

function pushPacket(n: NetDraft, p: Packet): void {
  n.packetSeq += 1;
  n.packets.push({ ...p, seq: n.packetSeq });
  if (n.packets.length > PACKET_CAPACITY * 2) n.packets.splice(0, n.packets.length - PACKET_CAPACITY);
}

function capturePrecursor(d: Draft, rng: Rng, routing: Routing): void {
  const n = d.net;
  const tree = treeFrom(topo.core, routing);
  const stations = topo.nodes.filter((x) => x.kind === 'station' && !routing.nodes.has(x.index) && Number.isFinite(tree.cost[x.index] ?? Infinity));
  if (stations.length === 0) return;
  const st = rng.pick(stations);
  const path = Object.freeze(pathTo(tree, st.index).reverse());
  n.prcCount += 1;
  const year = new Date(d.time).getUTCFullYear();
  // Register numbers continue the Office's running count for the year.
  const register = `PRC-${year}-${String(1100 + ((d.seed >>> 8) % 300) + n.prcCount).padStart(4, '0')}`;
  pushPacket(n, { seq: 0, tick: d.tick, time: d.time, src: st.index, dst: topo.core, proto: 'PRC', size: 4096, flags: 'LEAD+11.040', path, latency: pathLatency(path, n), register });
  appendLog(d, 'sightrecv', `precursor capture at ${st.id}, register ${register}, lead +11.040 s`, 'warn');
}
