import type { Draft } from '../draft';
import { fractal } from '../rng';
import { CORE_COUNT, CPU_HISTORY, MEM_TOTAL_MIB } from '../types';

/**
 * Host machine metrics: per-core CPU, memory, integrity.
 * Values are smooth functions of (seed, tick) so they behave like real load,
 * not like a random number generator.
 */

/** Ticks per noise unit: one slow load cycle is roughly 40 s. */
const CPU_PERIOD = 160;

export function tickSystem(d: Draft): void {
  const t = d.tick / CPU_PERIOD;
  // A shared "workload" curve that every core follows, so cores rise and fall together like a real scheduler.
  const workload = fractal(d.seed, 900, t * 0.35);
  for (let c = 0; c < CORE_COUNT; c++) {
    const own = fractal(d.seed, c, t + c * 0.37);
    // Core 0 handles interrupts and is always a bit busier.
    const bias = c === 0 ? 0.12 : 0;
    d.cpu[c] = clamp01(0.08 + workload * 0.45 + own * 0.32 + bias - 0.1);
  }
  const avg = d.cpu.reduce((a, b) => a + b, 0) / CORE_COUNT;
  d.cpuHistory.push(avg);
  if (d.cpuHistory.length > CPU_HISTORY * 2) d.cpuHistory.splice(0, d.cpuHistory.length - CPU_HISTORY);
  // Memory follows load with a lag-like smooth component and a slowly growing cache.
  const cache = Math.min(0.18, d.tick / 400_000);
  d.memUsedMiB = Math.round(MEM_TOTAL_MIB * clamp01(0.41 + avg * 0.22 + cache + fractal(d.seed, 950, t * 0.2) * 0.06));
  // Integrity recovers toward a seed-specific baseline; sustained high load wears it down slightly.
  const baseline = 96 + fractal(d.seed, 980, 0) * 3;
  const pressure = Math.max(0, avg - 0.55) * 0.02;
  d.integrity = clamp(d.integrity + (baseline - d.integrity) * 0.002 - pressure, 0, 100);
}

function clamp01(v: number): number {
  return clamp(v, 0, 1);
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}
