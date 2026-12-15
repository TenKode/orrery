import { REQUIREMENTS } from '../content/clearance';
import type { Requirement } from '../content/types';
import type { ClearanceLevel } from './types';

export interface Standing {
  readonly next: ClearanceLevel | null;
  /** null when criteria for the next level are not published. */
  readonly met: readonly Requirement[] | null;
  readonly unmet: readonly Requirement[] | null;
}

export function isMet(req: Requirement, flags: readonly string[]): boolean {
  if (req.kind === 'flag') return flags.includes(req.flag);
  let n = 0;
  for (const f of flags) if (f.startsWith(req.prefix)) n++;
  return n >= req.n;
}

export function standing(level: ClearanceLevel, flags: readonly string[]): Standing {
  if (level >= 5) return { next: null, met: null, unmet: null };
  const next = (level + 1) as ClearanceLevel;
  const reqs = REQUIREMENTS[next];
  if (!reqs) return { next, met: null, unmet: null };
  return { next, met: reqs.filter((r) => isMet(r, flags)), unmet: reqs.filter((r) => !isMet(r, flags)) };
}
