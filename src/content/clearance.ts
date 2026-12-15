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
  3: [
    { kind: 'flag', flag: 'solved:sub-hl', hint: 'Has not read what Station HL kept off the station link.' },
    { kind: 'count', prefix: 'connect:SIGHT-', n: 1, hint: 'Has not opened a session on a listening station.' },
    { kind: 'flag', flag: 'cmd:trace', hint: 'Has not followed a route through the network.' },
    { kind: 'count', prefix: 'doc:', n: 8, hint: 'Has read fewer than eight archive cases.' },
  ],
  4: [
    { kind: 'flag', flag: 'solved:vig-reyes', hint: 'Has not read the previous operator\'s file.' },
    { kind: 'flag', flag: 'solved:rotor-tallow', hint: 'Has not read FOUNDRY\'s transmit log.' },
    { kind: 'flag', flag: 'doc:INT-1990-0102', hint: 'Has not read the 1990 intercept from KV.' },
    { kind: 'flag', flag: 'contained:breach', hint: 'Has not contained a breach.' },
  ],
  5: [
    { kind: 'flag', flag: 'doc:RES-2009-0007', hint: 'Has not read FOUNDRY\'s account of TALLOW.' },
    { kind: 'flag', flag: 'doc:AXM-2009-1130', hint: 'Has not read AXIOM\'s account of TALLOW.' },
    { kind: 'flag', flag: 'solved:sig-0011', hint: 'Has not read the keyed carrier.' },
    { kind: 'flag', flag: 'solved:chk-core', hint: 'Has not repaired what wardend left in /tmp.' },
    { kind: 'flag', flag: 'reply:warden', hint: 'Has not answered.' },
  ],
};

/** Ticks between a review request and its outcome (about 20 s). */
export const REVIEW_TICKS = 80;
