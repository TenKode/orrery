import type { SimState } from '../../engine';

/**
 * Which sounds a change in the simulation calls for. Pure, so it can be tested without
 * a sound card: the audio engine only plays what this returns.
 */

export type Cue = 'notice' | 'alert' | 'mail' | 'warden' | 'precursor' | 'transmission' | 'granted' | 'denied' | 'lockdown';

export interface CueSnapshot {
  readonly noticeSeq: number;
  readonly mailCount: number;
  readonly prc: number;
  readonly transmitting: boolean;
  readonly lockdown: boolean;
  readonly clearance: number;
  readonly denials: number;
}

export function snapshot(s: SimState): CueSnapshot {
  return {
    noticeSeq: s.world.notices.at(-1)?.seq ?? 0,
    mailCount: s.world.mail.length,
    prc: s.net.prcCount,
    transmitting: s.world.active.some((e) => e.kind === 'transmission'),
    lockdown: s.world.active.some((e) => e.kind === 'lockdown'),
    clearance: s.clearance,
    denials: s.flags.filter((f) => f.startsWith('denied:')).length,
  };
}

/** Cues for the step from one snapshot to the next, loudest first; at most one per bus. */
export function cuesBetween(prev: CueSnapshot, next: CueSnapshot, s: SimState): Cue[] {
  const out: Cue[] = [];
  if (next.lockdown && !prev.lockdown) out.push('lockdown');
  else if (next.clearance > prev.clearance) out.push('granted');
  else if (next.noticeSeq > prev.noticeSeq) {
    const fresh = s.world.notices.filter((n) => n.seq > prev.noticeSeq);
    if (fresh.some((n) => n.level === 'crit')) out.push('alert');
    else if (next.mailCount > prev.mailCount) out.push(s.world.mail.at(-1)?.kind === 'warden' ? 'warden' : 'mail');
    else out.push('notice');
  }
  if (next.denials > prev.denials) out.push('denied');
  if (next.prc > prev.prc) out.push('precursor');
  else if (next.transmitting && !prev.transmitting) out.push('transmission');
  return out;
}
