import { describe, expect, it } from 'vitest';
import { fnv1a, fractal, mulberry32, noise1, Rng } from './rng';

describe('rng', () => {
  it('is deterministic for a given state', () => {
    const a = new Rng(42);
    const b = new Rng(42);
    const xs = Array.from({ length: 100 }, () => a.next());
    const ys = Array.from({ length: 100 }, () => b.next());
    expect(xs).toEqual(ys);
  });

  it('produces values in [0, 1) with a sane spread', () => {
    const r = new Rng(7);
    let sum = 0;
    for (let i = 0; i < 10_000; i++) {
      const v = r.next();
      expect(v).toBeGreaterThanOrEqual(0);
      expect(v).toBeLessThan(1);
      sum += v;
    }
    expect(sum / 10_000).toBeGreaterThan(0.48);
    expect(sum / 10_000).toBeLessThan(0.52);
  });

  it('int() covers its inclusive range', () => {
    const r = new Rng(1);
    const seen = new Set<number>();
    for (let i = 0; i < 2000; i++) seen.add(r.int(3, 6));
    expect([...seen].sort()).toEqual([3, 4, 5, 6]);
  });

  it('mulberry32 advances state', () => {
    const [, s1] = mulberry32(0);
    const [, s2] = mulberry32(s1);
    expect(s1).not.toBe(s2);
  });

  it('fnv1a matches the reference value', () => {
    expect(fnv1a('')).toBe(0x811c9dc5);
    expect(fnv1a('a')).toBe(0xe40c292c);
  });

  it('noise is continuous and repeatable', () => {
    expect(noise1(5, 1, 3.25)).toBe(noise1(5, 1, 3.25));
    const step = Math.abs(noise1(5, 1, 3.25) - noise1(5, 1, 3.26));
    expect(step).toBeLessThan(0.05);
    const v = fractal(9, 2, 17.3);
    expect(v).toBeGreaterThanOrEqual(0);
    expect(v).toBeLessThan(1);
  });
});
