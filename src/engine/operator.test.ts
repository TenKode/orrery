import { describe, expect, it } from 'vitest';
import { checkDigits, formatOperatorId, generateOperatorId, parseOperatorId, STATIONS } from './operator';
import { Rng } from './rng';

describe('operator id', () => {
  it('generates well-formed, self-validating ids', () => {
    const rng = new Rng(123);
    for (let i = 0; i < 500; i++) {
      const id = generateOperatorId(rng);
      expect(id.text).toMatch(/^OQC-[A-Z]{2}-\d{3}-\d{2}$/);
      expect(parseOperatorId(id.text)?.text).toBe(id.text);
    }
  });

  it('rejects a single mistyped digit', () => {
    const id = formatOperatorId('KV', 417);
    const wrongCohort = id.text.replace('-417-', '-418-');
    expect(parseOperatorId(wrongCohort)).toBeNull();
    const badCheck = id.text.slice(0, -1) + (((id.check % 10) + 1) % 10).toString();
    expect(parseOperatorId(badCheck)).toBeNull();
  });

  it('check digits are always two digits in range 2..98', () => {
    for (const s of STATIONS) {
      for (let c = 100; c < 1000; c += 37) {
        const d = checkDigits(s, c);
        expect(d).toBeGreaterThanOrEqual(2);
        expect(d).toBeLessThanOrEqual(98);
      }
    }
  });

  it('parses case-insensitively and rejects unknown stations', () => {
    const id = formatOperatorId('HL', 250);
    expect(parseOperatorId(id.text.toLowerCase())?.text).toBe(id.text);
    expect(parseOperatorId('OQC-ZZ-250-11')).toBeNull();
    expect(parseOperatorId('garbage')).toBeNull();
  });
});
