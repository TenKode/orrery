/**
 * Deterministic randomness. Every random value in ORRERY comes from here,
 * so a given operator seed always produces the same world history.
 *
 * The generator state is a single uint32 kept inside simulation state,
 * which makes the simulation a pure function of (seed, tick count).
 */

/** One step of mulberry32. Returns [value in [0,1), next state]. */
export function mulberry32(state: number): readonly [number, number] {
  const next = (state + 0x6d2b79f5) >>> 0;
  let t = next;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  const value = ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  return [value, next] as const;
}

/** FNV-1a 32-bit hash. Used for seeds and integrity checksums. */
export function fnv1a(input: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/**
 * A mutable cursor over the generator, for use inside one tick.
 * Callers take it from state, draw values, then write `state` back.
 */
export class Rng {
  constructor(public state: number) {}

  next(): number {
    const [v, s] = mulberry32(this.state);
    this.state = s;
    return v;
  }

  /** Integer in [min, max] inclusive. */
  int(min: number, max: number): number {
    return min + Math.floor(this.next() * (max - min + 1));
  }

  chance(p: number): boolean {
    return this.next() < p;
  }

  pick<T>(items: readonly T[]): T {
    if (items.length === 0) throw new Error('Rng.pick on empty list');
    return items[Math.floor(this.next() * items.length)] as T;
  }

  /** Roughly normal sample (Irwin-Hall, n=4), mean 0, sd about 1. */
  gauss(): number {
    return (this.next() + this.next() + this.next() + this.next() - 2) * 1.732;
  }
}

/**
 * Stateless value noise: the same (seed, channel, t) always gives the same value in [0,1).
 * Used for smooth, believable fluctuation of metrics without storing history.
 */
export function noise1(seed: number, channel: number, t: number): number {
  const i = Math.floor(t);
  const f = t - i;
  const a = hash01(seed, channel, i);
  const b = hash01(seed, channel, i + 1);
  const u = f * f * (3 - 2 * f);
  return a + (b - a) * u;
}

function hash01(seed: number, channel: number, i: number): number {
  let h = (seed ^ Math.imul(channel + 1, 0x9e3779b1) ^ Math.imul(i, 0x85ebca6b)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}

/** Layered noise: a slow trend plus faster detail, normalised to [0,1). */
export function fractal(seed: number, channel: number, t: number): number {
  return (
    noise1(seed, channel, t) * 0.6 +
    noise1(seed, channel + 101, t * 3.1) * 0.28 +
    noise1(seed, channel + 202, t * 9.7) * 0.12
  );
}
