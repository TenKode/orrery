import type { Topology } from '../../engine';

/**
 * Force-directed layout of the topology, seeded from geography so related sites stay near
 * each other. Deterministic: same topology, same picture. Returns positions in 0..1.
 */
export function forceLayout(topo: Topology, iterations = 260): { x: number; y: number }[] {
  const n = topo.nodes.length;
  const pos = topo.nodes.map((v) => ({ x: (v.lon + 180) / 360, y: (90 - v.lat) / 180 }));
  const k = Math.sqrt(1 / n) * 0.9;
  for (let it = 0; it < iterations; it++) {
    const temp = 0.06 * (1 - it / iterations) + 0.002;
    const disp = pos.map(() => ({ x: 0, y: 0 }));
    for (let i = 0; i < n; i++) {
      const a = pos[i];
      const da = disp[i];
      if (!a || !da) continue;
      for (let j = i + 1; j < n; j++) {
        const b = pos[j];
        const db = disp[j];
        if (!b || !db) continue;
        const dx = a.x - b.x;
        const dy = a.y - b.y;
        const d2 = Math.max(1e-6, dx * dx + dy * dy);
        const f = (k * k) / d2;
        da.x += dx * f;
        da.y += dy * f;
        db.x -= dx * f;
        db.y -= dy * f;
      }
    }
    for (const l of topo.links) {
      const a = pos[l.a];
      const b = pos[l.b];
      const da = disp[l.a];
      const db = disp[l.b];
      if (!a || !b || !da || !db) continue;
      const dx = a.x - b.x;
      const dy = a.y - b.y;
      const d = Math.max(1e-6, Math.hypot(dx, dy));
      const f = d / k;
      da.x -= dx * f;
      da.y -= dy * f;
      db.x += dx * f;
      db.y += dy * f;
    }
    for (let i = 0; i < n; i++) {
      const p = pos[i];
      const dv = disp[i];
      if (!p || !dv) continue;
      const len = Math.max(1e-9, Math.hypot(dv.x, dv.y));
      p.x += (dv.x / len) * Math.min(len, temp);
      p.y += (dv.y / len) * Math.min(len, temp);
    }
  }
  // Normalise into the unit square with a margin.
  const xs = pos.map((p) => p.x);
  const ys = pos.map((p) => p.y);
  const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return pos.map((p) => ({ x: 0.05 + ((p.x - x0) / Math.max(1e-9, x1 - x0)) * 0.9, y: 0.06 + ((p.y - y0) / Math.max(1e-9, y1 - y0)) * 0.88 }));
}
