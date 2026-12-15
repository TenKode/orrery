import type { Department } from '../../content/types';
import type { Medium, NodeDef, NodeKind } from '../../content/network';
import { CORE_ID, NODES, RELAY_COUNT, RELAY_SEED, TRUNKS } from '../../content/network';
import { Rng } from '../rng';
import type { ClearanceLevel } from '../types';

/**
 * The static shape of the network: authored sites, generated relays, and links with their
 * physical properties. Built once from content; the simulation only changes load and status.
 */

export interface TopoNode {
  readonly index: number;
  readonly id: string;
  readonly name: string;
  readonly kind: NodeKind;
  readonly dept: Department;
  readonly lat: number;
  readonly lon: number;
  readonly clearance: ClearanceLevel;
  readonly since: number;
  readonly docs: readonly string[];
  readonly note: string;
  /** Mbit/s the node can switch before it saturates. */
  readonly capacity: number;
}

export interface TopoLink {
  readonly index: number;
  readonly a: number;
  readonly b: number;
  readonly medium: Medium;
  readonly km: number;
  /** Mbit/s. */
  readonly capacity: number;
  /** Propagation delay with an idle queue, ms. */
  readonly baseLatency: number;
}

export interface Topology {
  readonly nodes: readonly TopoNode[];
  readonly links: readonly TopoLink[];
  /** Link indices touching each node. */
  readonly adj: readonly (readonly number[])[];
  readonly core: number;
  index(id: string): number | undefined;
}

const NODE_CAPACITY: Readonly<Record<NodeKind, number>> = {
  core: 4000,
  facility: 900,
  station: 320,
  base: 220,
  uplink: 700,
  relay: 480,
  unknown: 300,
};

const LINK_CAPACITY: Readonly<Record<Medium, number>> = { fibre: 10000, cable: 2500, microwave: 622, sat: 155 };

/** ms per km including route slack; satellite hops add the geostationary round trip. */
export function propagation(medium: Medium, km: number): number {
  switch (medium) {
    case 'fibre':
      return km * 0.0049 * 1.3;
    case 'cable':
      return km * 0.0049 * 1.2;
    case 'microwave':
      return km * 0.00334 * 1.1;
    case 'sat':
      return 238 + km * 0.00334;
  }
}

const EARTH_KM = 6371;
const RAD = Math.PI / 180;

export function greatCircleKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = (lat2 - lat1) * RAD;
  const dLon = (lon2 - lon1) * RAD;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.sin(dLon / 2) ** 2;
  return 2 * EARTH_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** Point a fraction `f` of the way along the great circle between two positions. */
function along(lat1: number, lon1: number, lat2: number, lon2: number, f: number): [number, number] {
  const p1 = [Math.cos(lat1 * RAD) * Math.cos(lon1 * RAD), Math.cos(lat1 * RAD) * Math.sin(lon1 * RAD), Math.sin(lat1 * RAD)] as const;
  const p2 = [Math.cos(lat2 * RAD) * Math.cos(lon2 * RAD), Math.cos(lat2 * RAD) * Math.sin(lon2 * RAD), Math.sin(lat2 * RAD)] as const;
  const x = p1[0] + (p2[0] - p1[0]) * f;
  const y = p1[1] + (p2[1] - p1[1]) * f;
  const z = p1[2] + (p2[2] - p1[2]) * f;
  return [Math.atan2(z, Math.hypot(x, y)) / RAD, Math.atan2(y, x) / RAD];
}

export function buildTopology(): Topology {
  const defs: NodeDef[] = [...NODES];
  const ids = new Set(defs.map((d) => d.id));
  // Sites reached only by satellite stay that way; relays never land on them.
  const satOnly = new Set(
    defs.filter((d) => {
      const t = TRUNKS.filter((l) => l.a === d.id || l.b === d.id);
      return t.length > 0 && t.every((l) => l.medium === 'sat') && d.kind === 'station';
    }).map((d) => d.id),
  );
  const anchors = defs.filter((d) => !satOnly.has(d.id) && d.kind !== 'unknown');

  const rng = new Rng(RELAY_SEED);
  for (let i = 0; i < RELAY_COUNT; i++) {
    const a = rng.pick(anchors);
    let b = rng.pick(anchors);
    if (b.id === a.id) b = anchors[(anchors.indexOf(a) + 1) % anchors.length] ?? a;
    const [lat, lon] = along(a.lat, a.lon, b.lat, b.lon, 0.25 + rng.next() * 0.5);
    let id: string;
    do id = `R-${rng.int(100, 899)}`;
    while (ids.has(id));
    ids.add(id);
    defs.push({
      id,
      name: `Relay ${id.slice(2)}`,
      kind: 'relay',
      dept: 'DIRECTORATE',
      lat: clampLat(lat + rng.gauss() * 1.5),
      lon: wrapLon(lon + rng.gauss() * 2),
      clearance: 1,
      since: 1984 + rng.int(0, 38),
    });
  }

  const nodes: TopoNode[] = defs.map((d, index) => ({
    index,
    id: d.id,
    name: d.name,
    kind: d.kind,
    dept: d.dept,
    lat: d.lat,
    lon: d.lon,
    clearance: d.clearance,
    since: d.since,
    docs: d.docs ?? [],
    note: d.note ?? '',
    capacity: NODE_CAPACITY[d.kind],
  }));
  const byId = new Map(nodes.map((n) => [n.id, n.index]));
  const dist = (a: TopoNode, b: TopoNode) => greatCircleKm(a.lat, a.lon, b.lat, b.lon);

  const links: TopoLink[] = [];
  const seen = new Set<string>();
  const addLink = (a: number, b: number, medium?: Medium) => {
    const key = a < b ? `${a}:${b}` : `${b}:${a}`;
    if (a === b || seen.has(key)) return;
    seen.add(key);
    const na = nodes[a];
    const nb = nodes[b];
    if (!na || !nb) return;
    const km = dist(na, nb);
    const m: Medium = medium ?? (km < 900 ? 'microwave' : 'cable');
    links.push({ index: links.length, a, b, medium: m, km, capacity: LINK_CAPACITY[m], baseLatency: propagation(m, km) });
  };

  for (const t of TRUNKS) {
    const a = byId.get(t.a);
    const b = byId.get(t.b);
    if (a === undefined || b === undefined) throw new Error(`trunk references unknown node ${t.a}-${t.b}`);
    addLink(a, b, t.medium);
  }
  // Each relay joins its three nearest terrestrial neighbours.
  const terrestrial = nodes.filter((n) => !satOnly.has(n.id) && n.kind !== 'core' && n.kind !== 'unknown');
  for (const r of nodes.filter((n) => n.kind === 'relay')) {
    const near = terrestrial
      .filter((n) => n.index !== r.index)
      .map((n) => ({ n, km: dist(r, n) }))
      .sort((x, y) => x.km - y.km)
      .slice(0, 3);
    for (const { n } of near) addLink(r.index, n.index);
  }
  // Join any island to the nearest reachable node so every site has a route to the core.
  const core = byId.get(CORE_ID) ?? 0;
  for (;;) {
    const reached = reach(nodes.length, links, core);
    const missing = nodes.filter((n) => !reached.has(n.index));
    if (missing.length === 0) break;
    let best: { a: number; b: number; km: number } | null = null;
    for (const m of missing) {
      if (satOnly.has(m.id)) continue;
      for (const r of nodes) {
        if (!reached.has(r.index) || satOnly.has(r.id)) continue;
        const km = dist(m, r);
        if (!best || km < best.km) best = { a: m.index, b: r.index, km };
      }
    }
    if (!best) throw new Error('network has a satellite-only island');
    addLink(best.a, best.b);
  }

  const adj: number[][] = nodes.map(() => []);
  for (const l of links) {
    adj[l.a]?.push(l.index);
    adj[l.b]?.push(l.index);
  }
  return { nodes, links, adj, core, index: (id) => byId.get(id) };
}

function reach(n: number, links: readonly TopoLink[], from: number): Set<number> {
  const adj: number[][] = Array.from({ length: n }, () => []);
  for (const l of links) {
    adj[l.a]?.push(l.b);
    adj[l.b]?.push(l.a);
  }
  const seen = new Set([from]);
  const stack = [from];
  while (stack.length) {
    const v = stack.pop() ?? 0;
    for (const w of adj[v] ?? []) {
      if (seen.has(w)) continue;
      seen.add(w);
      stack.push(w);
    }
  }
  return seen;
}

function clampLat(v: number): number {
  return Math.max(-70, Math.min(80, v));
}

function wrapLon(v: number): number {
  return ((((v + 180) % 360) + 360) % 360) - 180;
}

/** The one network. Built at module load; pure data. */
export const TOPOLOGY: Topology = buildTopology();
