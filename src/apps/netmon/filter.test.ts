import { describe, expect, it } from 'vitest';
import type { PacketFields } from './filter';
import { matches, parseFilter } from './filter';

const pkt: PacketFields = { src: 'SIGHT-KV', dst: 'ORRERY-1', proto: 'RAW', dept: 'SIGHT', flags: 'ENC JUMBO', size: 8100, via: ['SIGHT-KV', 'CHR-BASE-N', 'ORRERY-1'] };
const ok = (q: string) => matches(parseFilter(q), pkt);

describe('packet filter', () => {
  it('matches fields with globs, case-insensitively', () => {
    expect(ok('src:SIGHT-*')).toBe(true);
    expect(ok('src:sight-kv proto:raw')).toBe(true);
    expect(ok('src:SIGHT-* proto:PRC')).toBe(false);
    expect(ok('node:CHR-*')).toBe(true);
    expect(ok('flag:JUMBO')).toBe(true);
  });
  it('supports negation, size comparisons and bare words', () => {
    expect(ok('!proto:CTL')).toBe(true);
    expect(ok('!src:SIGHT-*')).toBe(false);
    expect(ok('size:>4000')).toBe(true);
    expect(ok('size:<=100')).toBe(false);
    expect(ok('kv')).toBe(true);
    expect(ok('')).toBe(true);
  });
  it('reports unknown fields instead of guessing', () => {
    expect(parseFilter('colour:red').error).toContain('unknown field');
    expect(parseFilter('size:big').error).toContain('size');
    expect(parseFilter('src:').error).toContain('needs a value');
  });
  it('treats regex characters literally', () => {
    expect(parseFilter('src:(a+').error).toBeNull();
    expect(ok('src:(a+')).toBe(false);
  });
});
