/**
 * Packet filter, in the terminal's style: space-separated terms, all of which must match.
 *   src:SIGHT-*  dst:ORRERY-1  node:R-411  proto:PRC  dept:LEDGER  flag:RTX  size:>4000
 * A bare word matches any field. `*` is a wildcard. Case is ignored. A term starting with `!` is negated.
 */

export interface PacketFields {
  readonly src: string;
  readonly dst: string;
  readonly proto: string;
  readonly dept: string;
  readonly flags: string;
  readonly size: number;
  /** Every node on the path. */
  readonly via: readonly string[];
}

export type Term = { readonly key: string; readonly test: (p: PacketFields) => boolean; readonly negate: boolean };

export interface ParsedFilter {
  readonly terms: readonly Term[];
  readonly error: string | null;
}

const KEYS = new Set(['src', 'dst', 'node', 'proto', 'dept', 'flag', 'size']);

function glob(pattern: string): (v: string) => boolean {
  const re = new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`, 'i');
  return (v) => re.test(v);
}

export function parseFilter(input: string): ParsedFilter {
  const terms: Term[] = [];
  for (const raw of input.trim().split(/\s+/).filter(Boolean)) {
    const negate = raw.startsWith('!');
    const word = negate ? raw.slice(1) : raw;
    const colon = word.indexOf(':');
    if (colon < 0) {
      const m = glob(`*${word}*`);
      terms.push({ key: '*', negate, test: (p) => m(p.src) || m(p.dst) || m(p.proto) || m(p.dept) || m(p.flags) });
      continue;
    }
    const key = word.slice(0, colon).toLowerCase();
    const value = word.slice(colon + 1);
    if (!KEYS.has(key)) return { terms: [], error: `unknown field '${key}' (src dst node proto dept flag size)` };
    if (!value) return { terms: [], error: `${key}: needs a value` };
    if (key === 'size') {
      const m = /^([<>]=?|=)?(\d+)$/.exec(value);
      if (!m) return { terms: [], error: 'size: use a number, optionally with < or >' };
      const op = m[1] ?? '=';
      const n = Number(m[2]);
      terms.push({ key, negate, test: (p) => (op === '<' ? p.size < n : op === '<=' ? p.size <= n : op === '>' ? p.size > n : op === '>=' ? p.size >= n : p.size === n) });
      continue;
    }
    const m = glob(value);
    const test: Term['test'] =
      key === 'src'
        ? (p) => m(p.src)
        : key === 'dst'
          ? (p) => m(p.dst)
          : key === 'node'
            ? (p) => p.via.some(m)
            : key === 'proto'
              ? (p) => m(p.proto)
              : key === 'dept'
                ? (p) => m(p.dept)
                : (p) => p.flags.split(' ').some(m);
    terms.push({ key, negate, test });
  }
  return { terms, error: null };
}

export function matches(f: ParsedFilter, p: PacketFields): boolean {
  for (const t of f.terms) if (t.test(p) === t.negate) return false;
  return true;
}
