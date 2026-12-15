import { TOPOLOGY, greatCircleKm } from './network/topology';
import { fnv1a } from './rng';
import type { ClearanceLevel, Packet } from './types';

/**
 * Signal analysis: precursor captures, their drift profiles, and the bearings that
 * the receiving stations took on them. Pure and deterministic, so the workbench can
 * redraw them freely and the tests can prove where they converge.
 */

const RAD = Math.PI / 180;
const topo = TOPOLOGY;

export interface Capture {
  readonly register: string;
  /** Node index of the receiving station. */
  readonly station: number;
  readonly time: number;
  readonly clearance: ClearanceLevel;
  /** Seconds the carrier led the reference clock. */
  readonly lead: number;
  readonly note: string;
  /** A case that discusses this capture, if any. */
  readonly doc?: string;
  readonly live: boolean;
}

interface ArchiveCapture {
  readonly register: string;
  readonly station: string;
  readonly date: string;
  readonly clearance: ClearanceLevel;
  readonly note: string;
  readonly doc?: string;
}

/** Captures the Office has kept on file. Bearings were taken on all of them; nobody plotted them together. */
const ARCHIVE: readonly ArchiveCapture[] = [
  { register: 'PRC-1983-0001', station: 'SIGHT-KV', date: '1983-10-14T02:51:00Z', clearance: 1, note: 'first recording', doc: 'INC-1983-0001' },
  { register: 'PRC-1986-0007', station: 'SIGHT-KV', date: '1986-02-11T02:51:06Z', clearance: 2, note: 'oldest open lacuna', doc: 'LED-1986-0007' },
  { register: 'PRC-1990-0102', station: 'SIGHT-TR', date: '1990-01-02T11:04:00Z', clearance: 3, note: 'plain-language keying', doc: 'INT-1990-0102' },
  { register: 'PRC-1997-0012', station: 'SIGHT-HL', date: '1997-04-12T04:12:00Z', clearance: 2, note: 'station log dated 2031', doc: 'INC-1997-0012' },
  { register: 'PRC-2004-0031', station: 'SIGHT-MB', date: '2004-07-19T19:40:11Z', clearance: 2, note: 'routine' },
  { register: 'PRC-2009-1114', station: 'SIGHT-KV', date: '2009-11-14T03:00:00Z', clearance: 4, note: 'TALLOW test transmission', doc: 'RES-2009-0007' },
  { register: 'PRC-2015-0228', station: 'SIGHT-AN', date: '2015-02-28T08:15:42Z', clearance: 2, note: 'routine' },
  { register: 'PRC-2022-0019', station: 'SIGHT-CW', date: '2022-10-14T02:51:00Z', clearance: 2, note: 'anniversary of first recording' },
];

/** The fixed lead every precursor shows. */
export const PRECURSOR_LEAD = 11.04;

/** Archived captures visible at a clearance, oldest first. */
export function archiveCaptures(clearance: number): readonly Capture[] {
  const out: Capture[] = [];
  for (const a of ARCHIVE) {
    const station = topo.index(a.station);
    if (station === undefined || a.clearance > clearance) continue;
    out.push({ register: a.register, station, time: Date.parse(a.date), clearance: a.clearance, lead: PRECURSOR_LEAD, note: a.note, ...(a.doc ? { doc: a.doc } : {}), live: false });
  }
  return out;
}

/** Captures from the live packet ring: precursor packets carry their register. */
export function liveCaptures(packets: readonly Packet[]): readonly Capture[] {
  const seen = new Set<string>();
  const out: Capture[] = [];
  for (const p of packets) {
    if (p.proto !== 'PRC' || !p.register || seen.has(p.register)) continue;
    seen.add(p.register);
    out.push({ register: p.register, station: p.src, time: p.time, clearance: 1, lead: PRECURSOR_LEAD, note: 'live capture', live: true });
  }
  return out;
}

// ---------------------------------------------------------------- geometry

type Vec = readonly [number, number, number];

const vec = (lat: number, lon: number): Vec => [Math.cos(lat * RAD) * Math.cos(lon * RAD), Math.cos(lat * RAD) * Math.sin(lon * RAD), Math.sin(lat * RAD)];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a: Vec): Vec => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};
const toLatLon = (v: Vec): { lat: number; lon: number } => ({ lat: Math.asin(Math.max(-1, Math.min(1, v[2]))) / RAD, lon: Math.atan2(v[1], v[0]) / RAD });

/** Initial great-circle bearing from one point to another, degrees clockwise from north. */
export function initialBearing(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const y = Math.sin((lon2 - lon1) * RAD) * Math.cos(lat2 * RAD);
  const x = Math.cos(lat1 * RAD) * Math.sin(lat2 * RAD) - Math.sin(lat1 * RAD) * Math.cos(lat2 * RAD) * Math.cos((lon2 - lon1) * RAD);
  return ((Math.atan2(y, x) / RAD) % 360 + 360) % 360;
}

/** The point `km` along a great circle from a start position on a bearing. */
export function destination(lat: number, lon: number, bearing: number, km: number): { lat: number; lon: number } {
  const d = km / 6371;
  const b = bearing * RAD;
  const la = Math.asin(Math.sin(lat * RAD) * Math.cos(d) + Math.cos(lat * RAD) * Math.sin(d) * Math.cos(b));
  const lo = lon * RAD + Math.atan2(Math.sin(b) * Math.sin(d) * Math.cos(lat * RAD), Math.cos(d) - Math.sin(lat * RAD) * Math.sin(la));
  return { lat: la / RAD, lon: ((((lo / RAD + 540) % 360) + 360) % 360) - 180 };
}

/**
 * The bearing the station's direction finder recorded. Every precursor arrives from the
 * same place, to within the instrument's error of a few tenths of a degree.
 */
export function captureBearing(c: Capture): number {
  const st = topo.nodes[c.station];
  const core = topo.nodes[topo.core];
  if (!st || !core) return 0;
  const err = ((fnv1a(`bearing:${c.register}`) % 1000) / 1000 - 0.5) * 0.8;
  return (initialBearing(st.lat, st.lon, core.lat, core.lon) + err + 360) % 360;
}

export interface Fix {
  readonly lat: number;
  readonly lon: number;
  /** RMS distance from the fix to the bearing lines, km. */
  readonly spreadKm: number;
  /** Nearest site to the fix and its distance. */
  readonly nearest: string;
  readonly nearestKm: number;
}

/**
 * Least-squares intersection of great-circle bearing lines: the unit vector closest to
 * lying on every line's plane, which is the smallest eigenvector of the sum of the planes'
 * normal outer products. Needs at least two stations that are not co-located.
 */
export function triangulate(captures: readonly Capture[]): Fix | null {
  const lines: { n: Vec; p: Vec; d: Vec }[] = [];
  for (const c of captures) {
    const st = topo.nodes[c.station];
    if (!st) continue;
    const p = vec(st.lat, st.lon);
    const ahead = destination(st.lat, st.lon, captureBearing(c), 100);
    const d = vec(ahead.lat, ahead.lon);
    lines.push({ n: norm(cross(p, d)), p, d: norm([d[0] - p[0], d[1] - p[1], d[2] - p[2]]) });
  }
  const stations = new Set(captures.map((c) => c.station));
  if (lines.length < 2 || stations.size < 2) return null;

  const m = [0, 0, 0, 0, 0, 0, 0, 0, 0];
  for (const { n } of lines) for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) m[i * 3 + j] = (m[i * 3 + j] ?? 0) + (n[i] ?? 0) * (n[j] ?? 0);
  // Power iteration on (k I - M) converges to M's smallest eigenvector.
  const k = lines.length + 1;
  let x: Vec = norm([1, 0.3, 0.7]);
  for (let it = 0; it < 200; it++) {
    const y: Vec = [
      k * x[0] - ((m[0] ?? 0) * x[0] + (m[1] ?? 0) * x[1] + (m[2] ?? 0) * x[2]),
      k * x[1] - ((m[3] ?? 0) * x[0] + (m[4] ?? 0) * x[1] + (m[5] ?? 0) * x[2]),
      k * x[2] - ((m[6] ?? 0) * x[0] + (m[7] ?? 0) * x[1] + (m[8] ?? 0) * x[2]),
    ];
    x = norm(y);
  }
  // Two antipodal candidates; the source is the one the stations are looking towards.
  const ahead = lines.reduce((s, l) => s + dot(l.d, x), 0);
  if (ahead < 0) x = [-x[0], -x[1], -x[2]];
  const fix = toLatLon(x);
  const spread = Math.sqrt(lines.reduce((s, l) => s + Math.asin(Math.min(1, Math.abs(dot(l.n, x)))) ** 2, 0) / lines.length) * 6371;

  let nearest = '';
  let nearestKm = Infinity;
  for (const n of topo.nodes) {
    if (n.kind === 'relay') continue;
    const km = greatCircleKm(fix.lat, fix.lon, n.lat, n.lon);
    if (km < nearestKm) {
      nearestKm = km;
      nearest = n.id;
    }
  }
  return { lat: fix.lat, lon: fix.lon, spreadKm: spread, nearest, nearestKm };
}

// ---------------------------------------------------------------- signal

/**
 * The capture's waveform: a carrier envelope sampled `n` times over a window that starts
 * 2 s before the carrier and ends 2 s after the reference clock caught up (the lead).
 * Values are in [-1, 1].
 */
export function waveform(c: Capture, n: number): Float32Array {
  const out = new Float32Array(n);
  const h = fnv1a(c.register);
  let s = h || 1;
  const rnd = () => {
    s = (Math.imul(s ^ (s >>> 15), 0x2c1b3c6d) + 0x9e3779b9) | 0;
    return ((s >>> 0) % 10000) / 10000;
  };
  const span = c.lead + 4;
  for (let i = 0; i < n; i++) {
    const t = (i / n) * span - 2;
    const on = t >= 0 && t <= c.lead;
    const env = on ? Math.min(1, t * 4, (c.lead - t) * 4) : 0;
    const carrier = Math.sin(t * 40 + (h % 7)) * 0.6 + Math.sin(t * 97 + (h % 13)) * 0.2;
    out[i] = Math.max(-1, Math.min(1, env * carrier + (rnd() - 0.5) * (on ? 0.25 : 0.12)));
  }
  return out;
}

/**
 * The drift profile: the carrier's frequency offset from 4.1 MHz over the capture, in Hz.
 * It is the signature of the equipment that produced it. Every precursor on file shares one
 * profile except PRC-1997-0012's, which matches nothing the Office owns.
 */
export function driftProfile(c: Capture, n: number): Float32Array {
  const out = new Float32Array(n);
  const foreign = c.register === 'PRC-1997-0012';
  const j = fnv1a(`jitter:${c.register}`);
  for (let i = 0; i < n; i++) {
    const u = i / Math.max(1, n - 1);
    // A line driver warming up: a fast rise, a slow sag, a ripple at its clock rate.
    const base = foreign ? 140 * Math.sin(u * Math.PI * 3.2) - 60 * u : 180 * (1 - Math.exp(-u * 6)) - 70 * u + 12 * Math.sin(u * 44);
    out[i] = base + (((j >>> (i % 24)) & 7) - 3.5) * 2;
  }
  return out;
}

/** Correlation of two drift profiles in [-1, 1]. Office equipment matches its own profile above 0.95. */
export function driftMatch(a: Float32Array, b: Float32Array): number {
  const n = Math.min(a.length, b.length);
  let ma = 0;
  let mb = 0;
  for (let i = 0; i < n; i++) {
    ma += a[i] ?? 0;
    mb += b[i] ?? 0;
  }
  ma /= n;
  mb /= n;
  let sab = 0;
  let saa = 0;
  let sbb = 0;
  for (let i = 0; i < n; i++) {
    const x = (a[i] ?? 0) - ma;
    const y = (b[i] ?? 0) - mb;
    sab += x * y;
    saa += x * x;
    sbb += y * y;
  }
  return saa && sbb ? sab / Math.sqrt(saa * sbb) : 0;
}

/** The T-11 line driver's own profile, measured by LEDGER in 2010. */
export const T11_PROFILE: Float32Array = driftProfile({ register: 'T-11', station: 0, time: 0, clearance: 1, lead: PRECURSOR_LEAD, note: '', live: false }, 64);
