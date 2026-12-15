import { LAND_COLS, LAND_HEX, LAND_ROWS, LAND_STEP } from '../../content/landmask';
import type { SatelliteDef } from '../../content/network';
import type { GroundPoint, NetState, SimState, TopoNode } from '../../engine';
import { daylight, groundTrack, inView, subSatellite, TOPOLOGY } from '../../engine';
import { FONT, INK } from '../../ui/canvas';
import type { Proj } from './projection';
import { LAT_BOTTOM, LAT_TOP, segments, trackRuns } from './projection';

/** Land cells decoded once: row-major booleans. */
const LAND: Uint8Array = (() => {
  const out = new Uint8Array(LAND_COLS * LAND_ROWS);
  for (let i = 0; i < LAND_HEX.length; i++) {
    const v = parseInt(LAND_HEX[i] ?? '0', 16);
    for (let b = 0; b < 4; b++) out[i * 4 + b] = (v >> (3 - b)) & 1;
  }
  return out;
})();

/** Base layer: dot-matrix land shaded by daylight, graticule, terminator. Redrawn once a minute. */
export function drawBase(ctx: CanvasRenderingContext2D, p: Proj, sun: GroundPoint, night: boolean): void {
  ctx.fillStyle = INK.bg;
  ctx.fillRect(0, 0, p.w, p.h);
  const cell = (p.w / LAND_COLS) * 1;
  const dot = Math.max(1, Math.min(2, cell * 0.45));
  // Graticule every 30 degrees, dotted.
  ctx.fillStyle = '#1b1b1b';
  for (let lon = -180; lon <= 180; lon += 30) {
    const x = Math.round(p.x(lon));
    for (let y = 0; y < p.h; y += 3) ctx.fillRect(x, y, 1, 1);
  }
  for (let lat = -60; lat <= 80; lat += 30) {
    const y = Math.round(p.y(lat));
    for (let x = 0; x < p.w; x += 3) ctx.fillRect(x, y, 1, 1);
  }
  const rowStart = Math.floor((90 - LAT_TOP) / LAND_STEP);
  const rowEnd = Math.ceil((90 - LAT_BOTTOM) / LAND_STEP);
  for (let r = rowStart; r < rowEnd; r++) {
    const lat = 90 - (r + 0.5) * LAND_STEP;
    const y = p.y(lat) - dot / 2;
    for (let c = 0; c < LAND_COLS; c++) {
      if (!LAND[r * LAND_COLS + c]) continue;
      const lon = -180 + (c + 0.5) * LAND_STEP;
      let shade = 0x66;
      if (night) {
        const z = daylight(sun, lat, lon);
        // Civil twilight band about 6 degrees wide.
        const t = Math.max(0, Math.min(1, (z + 0.1) / 0.2));
        shade = Math.round(0x24 + (0x66 - 0x24) * t);
      }
      ctx.fillStyle = `rgb(${shade},${shade},${shade})`;
      ctx.fillRect(p.x(lon) - dot / 2, y, dot, dot);
    }
  }
  if (night) drawTerminator(ctx, p, sun);
}

function drawTerminator(ctx: CanvasRenderingContext2D, p: Proj, sun: GroundPoint): void {
  const rad = Math.PI / 180;
  const tanDec = Math.tan(sun.lat * rad);
  ctx.fillStyle = '#3c3c3c';
  for (let lon = -180; lon <= 180; lon += 1.2) {
    // Where the sun is exactly on the horizon: tan(lat) = -cos(dlon) / tan(dec).
    const lat = Math.abs(tanDec) < 1e-6 ? 0 : Math.atan(-Math.cos((lon - sun.lon) * rad) / tanDec) / rad;
    if (lat > LAT_TOP || lat < LAT_BOTTOM) continue;
    ctx.fillRect(Math.round(p.x(lon)), Math.round(p.y(lat)), 1, 1);
  }
}

export interface Layers {
  readonly traffic: boolean;
  readonly sats: boolean;
}

const topo = TOPOLOGY;

function dark(net: NetState, i: number): boolean {
  const s = net.nodeStatus[i];
  return s === 'down' || s === 'unreachable' || s === 'maint';
}

function grey(v: number): string {
  const c = Math.round(Math.max(0, Math.min(255, v)));
  return `rgb(${c},${c},${c})`;
}

const trackCache = new Map<string, GroundPoint[]>();

function trackFor(sat: SatelliteDef, time: number): GroundPoint[] {
  // Recomputed every 20 s of sim time; the drift in between is invisible.
  const key = `${sat.id}:${Math.floor(time / 20_000)}`;
  let t = trackCache.get(key);
  if (!t) {
    if (trackCache.size > 64) trackCache.clear();
    const half = Math.min(90, sat.period / 2);
    t = groundTrack(sat, time, half * 0.35, half, Math.max(0.5, sat.period / 200));
    trackCache.set(key, t);
  }
  return t;
}

/**
 * Live layer: links whose dashes run at a speed set by their load, packets travelling their
 * routes, the selected route, and satellite ground tracks with downlinks to uplinks in view.
 */
export function drawLive(
  ctx: CanvasRenderingContext2D,
  p: Proj,
  s: SimState,
  simNow: number,
  wall: number,
  layers: Layers,
  route: readonly number[],
  sats: readonly SatelliteDef[],
  dimmed: (n: TopoNode) => boolean,
  still: boolean,
): void {
  const net = s.net;
  ctx.lineWidth = 1;
  drawZones(ctx, p, s);
  for (const l of topo.links) {
    const a = topo.nodes[l.a];
    const b = topo.nodes[l.b];
    if (!a || !b) continue;
    if (net.nodeStatus[l.a] === 'hidden' || net.nodeStatus[l.b] === 'hidden') continue;
    const load = net.linkLoad[l.index] ?? 0;
    const off = dark(net, l.a) || dark(net, l.b);
    const faded = dimmed(a) && dimmed(b);
    const segs = segments(p, a.lat, a.lon, b.lat, b.lon);
    ctx.setLineDash(off ? [1, 4] : l.medium === 'sat' ? [3, 3] : []);
    ctx.lineDashOffset = 0;
    ctx.strokeStyle = off ? '#262626' : faded ? '#161616' : grey(0x24 + load * 0x70);
    ctx.beginPath();
    for (const [x1, y1, x2, y2] of segs) {
      ctx.moveTo(x1, y1);
      ctx.lineTo(x2, y2);
    }
    ctx.stroke();
    // Flow: short bright dashes moving from the busier end, faster with load.
    if (layers.traffic && !off && !faded && load > 0.01 && !still) {
      ctx.setLineDash([2, 10]);
      ctx.lineDashOffset = -((wall / 1000) * (8 + load * 60)) % 12;
      ctx.strokeStyle = grey(0x50 + load * 0xa0);
      ctx.beginPath();
      for (const [x1, y1, x2, y2] of segs) {
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
      }
      ctx.stroke();
    }
  }
  ctx.setLineDash([]);

  if (route.length > 1) {
    ctx.strokeStyle = INK.hi;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 1; i < route.length; i++) {
      const a = topo.nodes[route[i - 1] ?? 0];
      const b = topo.nodes[route[i] ?? 0];
      if (!a || !b) continue;
      for (const [x1, y1, x2, y2] of segments(p, a.lat, a.lon, b.lat, b.lon)) {
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
      }
    }
    ctx.stroke();
    ctx.lineWidth = 1;
  }

  if (layers.sats) drawSatellites(ctx, p, sats, simNow);
  drawEvents(ctx, p, s, wall, still);
  if (layers.traffic) drawPackets(ctx, p, net, simNow, still);
}

function stroke(ctx: CanvasRenderingContext2D, segs: readonly (readonly [number, number, number, number])[]): void {
  ctx.beginPath();
  for (const [x1, y1, x2, y2] of segs) {
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
  }
  ctx.stroke();
}

/** Field positions of live operations: a dotted circle at their radius, named. */
function drawZones(ctx: CanvasRenderingContext2D, p: Proj, s: SimState): void {
  const pxPerDeg = Math.abs(p.y(0) - p.y(1));
  ctx.font = `9px ${FONT}`;
  for (const op of s.world.ops) {
    if (op.phase === 'CLOSED') continue;
    const x = p.x(op.lon);
    const y = p.y(op.lat);
    const r = Math.max(4, (op.radiusKm / 111) * pxPerDeg);
    ctx.strokeStyle = op.compromised ? INK.alert : op.phase === 'ACTIVE' ? '#5a5a5a' : '#333333';
    ctx.setLineDash([1, 3]);
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.fillStyle = op.compromised ? INK.alert : op.phase === 'ACTIVE' ? INK.dim : '#444444';
    ctx.fillText(op.codename, x + r * 0.72 + 2, y + r * 0.72 + 8);
  }
}

/** What events do to the picture: cut links marked, a breach ringed in red, its traffic traced. */
function drawEvents(ctx: CanvasRenderingContext2D, p: Proj, s: SimState, wall: number, still: boolean): void {
  for (const e of s.world.active) {
    if (e.kind === 'comms') {
      for (const li of e.links ?? []) {
        const l = topo.links[li];
        const a = l ? topo.nodes[l.a] : undefined;
        const b = l ? topo.nodes[l.b] : undefined;
        if (!a || !b) continue;
        ctx.strokeStyle = INK.dim;
        ctx.setLineDash([2, 2]);
        stroke(ctx, segments(p, a.lat, a.lon, b.lat, b.lon));
        ctx.setLineDash([]);
        const mx = (p.x(a.lon) + p.x(b.lon)) / 2;
        const my = (p.y(a.lat) + p.y(b.lat)) / 2;
        if (Math.abs(p.x(a.lon) - p.x(b.lon)) < p.w / 2) {
          ctx.strokeStyle = INK.hi;
          stroke(ctx, [
            [mx - 3, my - 3, mx + 3, my + 3],
            [mx + 3, my - 3, mx - 3, my + 3],
          ]);
        }
      }
    } else if (e.kind === 'breach' && e.node !== undefined) {
      const n = topo.nodes[e.node];
      if (!n) continue;
      const x = p.x(n.lon);
      const y = p.y(n.lat);
      const phase = still ? 0.5 : (wall / 1400) % 1;
      ctx.strokeStyle = INK.alert;
      ctx.globalAlpha = 1 - phase * 0.8;
      ctx.beginPath();
      ctx.arc(x, y, 6 + phase * 18, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.beginPath();
      ctx.arc(x, y, 6, 0, Math.PI * 2);
      ctx.stroke();
    } else if (e.kind === 'unknown-node' && e.node !== undefined) {
      const n = topo.nodes[e.node];
      if (!n) continue;
      const x = p.x(n.lon);
      const y = p.y(n.lat);
      const phase = still ? 0 : (wall / 2200) % 1;
      ctx.strokeStyle = INK.hi;
      ctx.globalAlpha = 0.8 - phase * 0.7;
      ctx.setLineDash([1, 2]);
      ctx.beginPath();
      ctx.arc(x, y, 5 + phase * 12, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.globalAlpha = 1;
    }
  }
}

function drawSatellites(ctx: CanvasRenderingContext2D, p: Proj, sats: readonly SatelliteDef[], time: number): void {
  const uplinks = topo.nodes.filter((n) => n.kind === 'uplink');
  for (const sat of sats) {
    ctx.fillStyle = '#3a3a3a';
    for (const run of trackRuns(p, trackFor(sat, time))) {
      for (let i = 0; i < run.length; i += 2) {
        const pt = run[i];
        if (pt) ctx.fillRect(Math.round(pt[0]), Math.round(pt[1]), 1, 1);
      }
    }
    const pos = subSatellite(sat, time);
    for (const u of uplinks) {
      if (!inView(sat, time, u, 10)) continue;
      const segs = segments(p, pos.lat, pos.lon, u.lat, u.lon);
      ctx.strokeStyle = '#4a4a4a';
      ctx.setLineDash([1, 2]);
      ctx.beginPath();
      for (const [x1, y1, x2, y2] of segs) {
        ctx.moveTo(x1, y1);
        ctx.lineTo(x2, y2);
      }
      ctx.stroke();
      ctx.setLineDash([]);
    }
  }
}

/** Visual travel time for a packet: not its real latency (milliseconds), but slow enough to follow. */
function travelMs(hops: number, prc: boolean): number {
  return prc ? 5200 : 1200 + hops * 320;
}

function drawPackets(ctx: CanvasRenderingContext2D, p: Proj, net: NetState, now: number, still: boolean): void {
  for (const pk of net.packets) {
    const hops = pk.path.length - 1;
    if (hops < 1) continue;
    const prc = pk.proto === 'PRC';
    const dur = travelMs(hops, prc);
    const age = now - pk.time;
    if (age < 0 || age > dur) continue;
    const f = still ? 1 : age / dur;
    // Position along the path, hop by hop.
    const pos = f * hops;
    const h = Math.min(hops - 1, Math.floor(pos));
    const a = topo.nodes[pk.path[h] ?? 0];
    const b = topo.nodes[pk.path[h + 1] ?? 0];
    if (!a || !b) continue;
    const t = pos - h;
    let lonB = b.lon;
    if (lonB - a.lon > 180) lonB -= 360;
    else if (a.lon - lonB > 180) lonB += 360;
    let lon = a.lon + (lonB - a.lon) * t;
    if (lon > 180) lon -= 360;
    if (lon < -180) lon += 360;
    const x = p.x(lon);
    const y = p.y(a.lat + (b.lat - a.lat) * t);
    if (prc) {
      const r = 3 + (age / dur) * 10;
      ctx.strokeStyle = INK.hi;
      ctx.globalAlpha = 1 - (age / dur) * 0.7;
      ctx.beginPath();
      ctx.arc(x, y, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
      ctx.fillStyle = INK.hi;
      ctx.fillRect(x - 1.5, y - 1.5, 3, 3);
    } else {
      // Traffic with no registered owner is a security matter, and the only packet drawn in red.
      ctx.fillStyle = pk.proto === 'UNK' && pk.flags === 'FOREIGN' ? INK.alert : pk.flags.includes('RTX') ? INK.dim : INK.hi;
      const sz = pk.proto === 'UNK' || pk.proto === 'XMT' ? 3 : 2;
      ctx.fillRect(Math.round(x) - 1, Math.round(y) - 1, sz, sz);
    }
  }
}
