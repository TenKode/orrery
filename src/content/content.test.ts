import { describe, expect, it } from 'vitest';
import { selfDocuments } from '../engine/archive';
import { DOCUMENTS } from './documents';
import { PUZZLES } from './puzzles';

describe('archive content', () => {
  const all = [...DOCUMENTS, ...selfDocuments('OQC-KV-417-08', 0, [])];
  const ids = new Set(all.map((d) => d.id));

  it('has about sixty cases with unique, well-formed ids', () => {
    expect(all.length).toBeGreaterThanOrEqual(55);
    expect(ids.size).toBe(all.length);
    for (const d of all) expect(d.id).toMatch(/^[A-Z]{3}-\d{4}-\d{4}$/);
  });

  it('every reference resolves', () => {
    const dangling = all.flatMap((d) => d.refs.filter((r) => !ids.has(r)).map((r) => `${d.id} -> ${r}`));
    expect(dangling).toEqual([]);
  });

  it('redaction marks are closed and above the document clearance', () => {
    for (const d of all) {
      const opens = d.body.split('[[').length - 1;
      const closes = d.body.split(']]').length - 1;
      expect(opens, d.id).toBe(closes);
      for (const m of d.body.matchAll(/\[\[([1-5x]):/g)) if (m[1] !== 'x') expect(Number(m[1]), d.id).toBeGreaterThan(d.clearance);
    }
  });

  it('spans every clearance and every enciphered case names a real puzzle', () => {
    for (const c of [1, 2, 3, 4, 5]) expect(all.some((d) => d.clearance === c)).toBe(true);
    for (const d of all) if (d.cipher) expect(PUZZLES.some((p) => p.id === d.cipher)).toBe(true);
  });
});
