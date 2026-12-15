import type { Draft } from '../draft';
import { fractal } from '../rng';

/**
 * Mainframe integrity. CPU and memory come from the process table (see processes.ts);
 * integrity recovers toward a seed-specific baseline and is worn down by sustained load,
 * by sites the network cannot reach, and by internal audit being offline.
 */
export function tickSystem(d: Draft): void {
  const avg = d.cpuHistory.at(-1) ?? 0;
  let dark = 0;
  for (const s of d.net.nodeStatus) if (s === 'down' || s === 'unreachable') dark++;
  const auditOffline = !d.procs.list.some((p) => p.name === 'axiomd');
  const baseline = 96 + fractal(d.seed, 980, 0) * 3 - dark * 0.6 - (auditOffline ? 3 : 0);
  const pressure = Math.max(0, avg - 0.55) * 0.02;
  d.integrity = clamp(d.integrity + (baseline - d.integrity) * 0.002 - pressure, 0, 100);
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
