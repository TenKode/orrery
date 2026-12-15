import type { ClearanceLevel } from '../engine/types';
import type { Requirement } from './types';

/**
 * What AXIOM looks for before granting each level. Hints are what `clearance` prints
 * for an unmet requirement: they point without spoiling.
 * Levels whose criteria are not yet published have no entry; review then reports
 * "no criteria published", which is honest in-fiction and in development.
 */
export const REQUIREMENTS: Readonly<Partial<Record<ClearanceLevel, readonly Requirement[]>>> = {
  2: [
    { kind: 'flag', flag: 'read:/var/log/boot.log', hint: 'Has not reviewed the terminal boot record.' },
    { kind: 'count', prefix: 'doc:', n: 3, hint: 'Has read fewer than three archive cases.' },
    { kind: 'flag', flag: 'read:~/.handover', hint: 'Has not accounted for all material left on this terminal.' },
  ],
};

/** Ticks between a review request and its outcome (about 20 s). */
export const REVIEW_TICKS = 80;
