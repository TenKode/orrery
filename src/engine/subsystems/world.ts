import { PERSONNEL, STAFF_MAIL, WARDEN_MAIL } from '../../content/world';
import type { Draft } from '../draft';
import { WORLD_CAPS, addFlag, appendLog } from '../draft';
import { Rng, fnv1a } from '../rng';
import type { LogLevel, Mail, MailKind, WorldState } from '../types';
import { TICK_MS } from '../types';
import { historicalIncidents } from './incidents';
import { initialOps } from './ops';

/**
 * Shared helpers for the living world: notices, mail, timelines and the codes the
 * story depends on. Everything here is derived from the seed, so one operator's
 * world is the same world every time they look at it.
 */

const pad2 = (n: number) => n.toString().padStart(2, '0');

export function hms(ms: number): string {
  const d = new Date(ms);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`;
}

/** The lockdown override for this operator's world. It is never printed anywhere except an intercept. */
export function overrideCode(seed: number): string {
  const h = fnv1a(`override:${seed}`);
  const letters = 'ACDEFHJKLMNPRTUVWXY';
  const a = letters[h % letters.length] ?? 'K';
  const b = letters[(h >>> 7) % letters.length] ?? 'V';
  const n = ((h >>> 13) % 9000) + 1000;
  return `${a}${b}-${n}`;
}

/** Running case numbers continue the Office's count for the year. */
export function caseNumber(prefix: 'INC' | 'INT', seed: number, n: number, time: number): string {
  const base = prefix === 'INC' ? 180 + ((seed >>> 4) % 140) : 420 + ((seed >>> 9) % 200);
  return `${prefix}-${new Date(time).getUTCFullYear()}-${String(base + n).padStart(4, '0')}`;
}

export function notify(d: Draft, level: LogLevel, text: string, app?: string, arg?: string): void {
  const w = d.world;
  w.noticeSeq += 1;
  w.notices.push({ seq: w.noticeSeq, time: d.time, level, text, ...(app ? { app } : {}), ...(arg ? { arg } : {}) });
  if (w.notices.length > WORLD_CAPS.notices * 2) w.notices.splice(0, w.notices.length - WORLD_CAPS.notices);
}

export function personName(id: string): string {
  return PERSONNEL.find((p) => p.id === id)?.name ?? id;
}

export interface MailInput {
  readonly from: string;
  readonly to: string;
  readonly subject: string;
  readonly body: string;
  readonly kind: MailKind;
  readonly direct: boolean;
  /** Story mail keeps a stable id and is remembered across sessions through a flag. */
  readonly key?: string;
  readonly stamp?: number;
  readonly time?: number;
}

export function deliver(d: Draft, m: MailInput, quiet = false): Mail {
  const w = d.world;
  w.mailSeq += 1;
  const time = m.time ?? d.time;
  const mail: Mail = {
    id: m.key ? `m:${m.key}` : `m${w.mailSeq}`,
    time,
    stamp: m.stamp ?? time,
    from: m.from,
    to: m.to,
    subject: m.subject,
    body: m.body,
    kind: m.kind,
    direct: m.direct,
  };
  w.mail.push(mail);
  if (w.mail.length > WORLD_CAPS.mail * 2) w.mail.splice(0, w.mail.length - WORLD_CAPS.mail);
  if (!quiet && m.direct) notify(d, m.kind === 'warden' ? 'warn' : 'info', `mail from ${m.kind === 'warden' ? 'an unregistered sender' : personName(m.from)}: ${m.subject}`, 'mail', mail.id);
  if (!quiet && m.direct) appendLog(d, 'maild', `delivered ${mail.id} to ${d.operator}${m.kind === 'warden' ? ' (no route recorded)' : ''}`, m.kind === 'warden' ? 'warn' : 'info');
  return mail;
}

/** Story mail recorded in flags as `mail:<key>@<time>`. */
export function storyTime(flags: readonly string[], key: string): number | undefined {
  const prefix = `mail:${key}@`;
  const f = flags.find((x) => x.startsWith(prefix));
  return f ? Number(f.slice(prefix.length)) : undefined;
}

export interface StoryMail {
  readonly key: string;
  readonly from: string;
  readonly subject: string;
  readonly body: (operator: string) => string;
  readonly kind: MailKind;
  /** WARDEN dates its mail 11.04 s ahead of delivery. */
  readonly ahead?: number;
}

export const STORY_MAIL: readonly StoryMail[] = [
  {
    key: 'welcome',
    from: 'plaszlo',
    subject: 'T-11 assignment',
    kind: 'staff',
    body: (op) =>
      `${op},\n\nYou are assigned terminal T-11, sublevel B4. Your predecessor's material has been removed, as is usual. If you find anything that was missed, read it and report it; do not delete it.\n\nThe Operations Center shows what the departments are doing. You are not expected to act on it. You are expected to know it.\n\nP. Laszlo\nSecretariat`,
  },
  ...WARDEN_MAIL.map((m, i) => ({ key: `warden${i}`, from: 'warden', subject: m.subject, kind: 'warden' as const, body: (op: string) => m.body.replaceAll('{operator}', op), ahead: 11_040 })),
  {
    key: 'mail-self',
    from: 'self',
    subject: 'do not open the next one',
    kind: 'system',
    body: (op) => `${op},\n\nYou wrote this. You do not remember writing it yet.\n\n${op}`,
  },
];

export function sendStory(d: Draft, key: string): void {
  if (storyTime(d.flags, key) !== undefined) return;
  const s = STORY_MAIL.find((m) => m.key === key);
  if (!s) return;
  const from = s.from === 'self' ? d.operator.toLowerCase() : s.from;
  deliver(d, { key, from, to: d.operator.toLowerCase(), subject: s.subject, body: s.body(d.operator), kind: s.kind, direct: true, stamp: d.time + (s.ahead ?? 0) });
  addFlag(d, `mail:${key}@${d.time}`);
}

/** A per-session order for background mail; replies always follow what they answer. */
export function staffOrder(seed: number, session: number): number[] {
  const rng = new Rng((seed ^ Math.imul(session, 0x9e3779b1)) >>> 0);
  const threads: number[][] = [];
  for (let i = 0; i < STAFF_MAIL.length; i++) {
    const m = STAFF_MAIL[i];
    if (m?.subject.startsWith('Re: ')) threads.at(-1)?.push(i);
    else threads.push([i]);
  }
  for (let i = threads.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [threads[i], threads[j]] = [threads[j] as number[], threads[i] as number[]];
  }
  return threads.flat();
}

export interface WorldInit {
  readonly seed: number;
  readonly operator: string;
  readonly session: number;
  readonly flags: readonly string[];
  readonly startTime: number;
  /** Ticks the engine will replay before the link opens, including pre-roll. */
  readonly replay: number;
  /** Of which absence. */
  readonly absent: number;
}

/** The world as it stands when the link opens: live operations, old incidents, story mail. */
export function emptyWorld(init: WorldInit): WorldState {
  const rng = new Rng((init.seed ^ Math.imul(init.session + 1, 0x85ebca6b)) >>> 0);
  const origin = init.startTime - init.replay * TICK_MS;
  const mail: Mail[] = [];
  const op = init.operator.toLowerCase();
  for (const s of STORY_MAIL) {
    const t = storyTime(init.flags, s.key);
    if (t === undefined) continue;
    const from = s.from === 'self' ? op : s.from;
    mail.push({ id: `m:${s.key}`, time: t, stamp: t + (s.ahead ?? 0), from, to: op, subject: s.subject, body: s.body(init.operator), kind: s.kind, direct: true });
  }
  mail.sort((a, b) => a.time - b.time);
  const read = mail.filter((m) => init.flags.includes(`read:mail:${m.id.slice(2)}`)).map((m) => m.id);
  const first = init.session <= 1;
  // The scheduler stays quiet through the first three minutes of a first session; replayed absence is never quiet.
  const nextAt = init.absent > 0 ? -init.absent + rng.int(120, 480) : first ? 720 + rng.int(0, 240) : rng.int(240, 600);
  const { ops, opSeq } = initialOps(init.seed, rng, origin);
  const incidents = historicalIncidents(init.seed, rng, origin);
  return {
    active: [],
    eventSeq: 0,
    nextAt,
    lastMajor: -1_000_000,
    lockdowns: 0,
    incidents,
    intercepts: [],
    ops,
    opSeq,
    mail,
    mailSeq: 0,
    read,
    staffNext: 0,
    notices: [],
    noticeSeq: 0,
    incSeq: incidents.length,
    intSeq: 0,
    away: null,
  };
}
