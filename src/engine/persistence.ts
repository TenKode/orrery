import { generateOperatorId, parseOperatorId } from './operator';
import { fnv1a, Rng } from './rng';
import type { ClearanceLevel } from './types';

/**
 * NVRAM: the single persisted record for an operator.
 *
 * Stored as {"v": <version>, "sum": <fnv1a of data JSON>, "data": {...}} under one key.
 * Loading never throws. A damaged record is backed up under a separate key, salvaged where
 * possible (the operator ID survives if it still validates), and the reason is reported so
 * the OS can say so in-fiction.
 */

export const NVRAM_KEY = 'orrery.nvram';
export const NVRAM_BACKUP_PREFIX = 'orrery.nvram.damaged.';
export const NVRAM_VERSION = 1;

export interface KeyValueStore {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export type CrtMode = 'full' | 'reduced' | 'off';
export type MotionMode = 'system' | 'reduced' | 'full';

export interface AudioSettings {
  readonly enabled: boolean;
  readonly master: number;
  readonly interface: number;
  readonly ambience: number;
  readonly signals: number;
  readonly alerts: number;
}

export interface Settings {
  readonly crt: CrtMode;
  readonly motion: MotionMode;
  readonly audio: AudioSettings;
}

/** Window placement, stored opaquely for the OS layer. */
export interface LayoutEntry {
  readonly appId: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly mode: 'normal' | 'max' | 'min';
}

export interface NvramData {
  readonly operator: string;
  readonly seed: number;
  readonly firstContact: number;
  readonly lastSeen: number;
  readonly sessions: number;
  readonly clearance: ClearanceLevel;
  readonly flags: readonly string[];
  readonly settings: Settings;
  readonly layout: readonly LayoutEntry[];
  readonly history: readonly string[];
}

export type LoadOutcome =
  | { readonly kind: 'fresh' }
  | { readonly kind: 'restored' }
  | { readonly kind: 'migrated'; readonly from: number }
  | { readonly kind: 'tampered'; readonly problems: readonly string[] }
  | { readonly kind: 'recovered'; readonly reason: string; readonly salvagedOperator: boolean; readonly backupKey: string | null };

export interface LoadResult {
  readonly data: NvramData;
  readonly outcome: LoadOutcome;
}

export const DEFAULT_SETTINGS: Settings = {
  crt: 'full',
  motion: 'system',
  audio: { enabled: false, master: 0.7, interface: 0.4, ambience: 0.2, signals: 0.5, alerts: 0.6 },
};

const HISTORY_LIMIT = 200;
const LAYOUT_LIMIT = 32;
const FLAG_LIMIT = 512;

export function freshRecord(now: number, entropy: number): NvramData {
  const rng = new Rng((entropy ^ now) >>> 0);
  const id = generateOperatorId(rng);
  return newRecordFor(id.text, now, rng.int(1, 0x7fffffff));
}

function newRecordFor(operator: string, now: number, seedSalt: number): NvramData {
  return {
    operator,
    seed: fnv1a(`${operator}:${seedSalt}`),
    firstContact: now,
    lastSeen: now,
    sessions: 0,
    clearance: 1,
    flags: [],
    settings: DEFAULT_SETTINGS,
    layout: [],
    history: [],
  };
}

export function serialize(data: NvramData): string {
  const body = JSON.stringify(data);
  return `{"v":${NVRAM_VERSION},"sum":${fnv1a(body)},"data":${body}}`;
}

export function load(store: KeyValueStore, now: number, entropy: number): LoadResult {
  let raw: string | null;
  try {
    raw = store.getItem(NVRAM_KEY);
  } catch {
    raw = null;
  }
  if (raw === null) return { data: freshRecord(now, entropy), outcome: { kind: 'fresh' } };

  let envelope: unknown;
  try {
    envelope = JSON.parse(raw);
  } catch {
    return recover(store, raw, 'record is not parseable', null, now, entropy);
  }
  if (!isObject(envelope) || !isObject(envelope['data'])) {
    return recover(store, raw, 'record envelope missing', null, now, entropy);
  }
  const version = envelope['v'];
  const dataRaw = envelope['data'];
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) {
    return recover(store, raw, 'record version unreadable', dataRaw, now, entropy);
  }
  if (version > NVRAM_VERSION) {
    return recover(store, raw, `record version ${version} is newer than this kernel`, dataRaw, now, entropy);
  }

  const migrated = migrate(version, dataRaw);
  const { data, problems, fatal } = sanitize(migrated, now);
  if (fatal || !data) return recover(store, raw, fatal ?? 'record unreadable', dataRaw, now, entropy);

  if (version < NVRAM_VERSION) return { data, outcome: { kind: 'migrated', from: version } };

  const sumOk = envelope['sum'] === fnv1a(JSON.stringify(dataRaw));
  if (!sumOk || problems.length > 0) {
    return { data, outcome: { kind: 'tampered', problems: sumOk ? problems : ['checksum mismatch', ...problems] } };
  }
  return { data, outcome: { kind: 'restored' } };
}

export function save(store: KeyValueStore, data: NvramData): boolean {
  try {
    store.setItem(NVRAM_KEY, serialize(data));
    return true;
  } catch {
    return false;
  }
}

export function purge(store: KeyValueStore): void {
  try {
    store.removeItem(NVRAM_KEY);
  } catch {
    /* storage unavailable: nothing to purge */
  }
}

/** Upgrades older record shapes to the current one. Version 1 is the first; future steps chain here. */
function migrate(_from: number, data: Record<string, unknown>): Record<string, unknown> {
  return data;
}

function recover(
  store: KeyValueStore,
  raw: string,
  reason: string,
  dataRaw: unknown,
  now: number,
  entropy: number,
): LoadResult {
  let backupKey: string | null = NVRAM_BACKUP_PREFIX + now.toString(36);
  try {
    store.setItem(backupKey, raw);
  } catch {
    backupKey = null;
  }
  const salvaged = isObject(dataRaw) && typeof dataRaw['operator'] === 'string' ? parseOperatorId(dataRaw['operator']) : null;
  const data = salvaged ? newRecordFor(salvaged.text, now, entropy) : freshRecord(now, entropy);
  return { data, outcome: { kind: 'recovered', reason, salvagedOperator: salvaged !== null, backupKey } };
}

interface Sanitized {
  readonly data: NvramData | null;
  readonly problems: string[];
  readonly fatal: string | null;
}

/** Validates field by field. Bad optional fields fall back to defaults and are reported; a bad identity is fatal. */
export function sanitize(input: Record<string, unknown>, now: number): Sanitized {
  const problems: string[] = [];
  const op = typeof input['operator'] === 'string' ? parseOperatorId(input['operator']) : null;
  if (!op) return { data: null, problems, fatal: 'operator identity invalid' };
  const seed = input['seed'];
  if (typeof seed !== 'number' || !Number.isInteger(seed) || seed < 0 || seed > 0xffffffff) {
    return { data: null, problems, fatal: 'world seed invalid' };
  }

  const num = (key: string, fallback: number, ok: (n: number) => boolean): number => {
    const v = input[key];
    if (typeof v === 'number' && Number.isFinite(v) && ok(v)) return v;
    problems.push(`${key} reset`);
    return fallback;
  };

  const firstContact = num('firstContact', now, (n) => n > 0 && n <= now + 86_400_000);
  const lastSeen = num('lastSeen', now, (n) => n > 0);
  const sessions = num('sessions', 0, (n) => Number.isInteger(n) && n >= 0);
  const clearance = num('clearance', 1, (n) => Number.isInteger(n) && n >= 1 && n <= 5) as ClearanceLevel;

  const flags = stringList(input['flags'], FLAG_LIMIT, 'flags', problems);
  const history = stringList(input['history'], HISTORY_LIMIT, 'history', problems);
  const settings = sanitizeSettings(input['settings'], problems);
  const layout = sanitizeLayout(input['layout'], problems);

  return {
    data: { operator: op.text, seed, firstContact, lastSeen, sessions, clearance, flags, settings, layout, history },
    problems,
    fatal: null,
  };
}

function stringList(v: unknown, limit: number, name: string, problems: string[]): string[] {
  if (v === undefined) return [];
  if (!Array.isArray(v)) {
    problems.push(`${name} reset`);
    return [];
  }
  const out = v.filter((x): x is string => typeof x === 'string' && x.length <= 512);
  if (out.length !== v.length) problems.push(`${name} entries dropped`);
  return out.slice(-limit);
}

function sanitizeSettings(v: unknown, problems: string[]): Settings {
  if (!isObject(v)) {
    if (v !== undefined) problems.push('settings reset');
    return DEFAULT_SETTINGS;
  }
  const crt = v['crt'] === 'full' || v['crt'] === 'reduced' || v['crt'] === 'off' ? v['crt'] : DEFAULT_SETTINGS.crt;
  const motion =
    v['motion'] === 'system' || v['motion'] === 'reduced' || v['motion'] === 'full' ? v['motion'] : DEFAULT_SETTINGS.motion;
  const a = isObject(v['audio']) ? v['audio'] : {};
  const d = DEFAULT_SETTINGS.audio;
  const vol = (k: keyof Omit<AudioSettings, 'enabled'>): number => {
    const x = a[k];
    return typeof x === 'number' && x >= 0 && x <= 1 ? x : d[k];
  };
  return {
    crt,
    motion,
    audio: {
      enabled: typeof a['enabled'] === 'boolean' ? a['enabled'] : d.enabled,
      master: vol('master'),
      interface: vol('interface'),
      ambience: vol('ambience'),
      signals: vol('signals'),
      alerts: vol('alerts'),
    },
  };
}

function sanitizeLayout(v: unknown, problems: string[]): LayoutEntry[] {
  if (v === undefined) return [];
  if (!Array.isArray(v)) {
    problems.push('layout reset');
    return [];
  }
  const out: LayoutEntry[] = [];
  for (const e of v.slice(0, LAYOUT_LIMIT)) {
    if (!isObject(e)) continue;
    const { appId, x, y, w, h, mode } = e;
    if (typeof appId !== 'string' || appId.length > 32) continue;
    if (![x, y, w, h].every((n) => typeof n === 'number' && Number.isFinite(n))) continue;
    if (mode !== 'normal' && mode !== 'max' && mode !== 'min') continue;
    out.push({ appId, x: x as number, y: y as number, w: w as number, h: h as number, mode });
  }
  if (out.length !== Math.min(v.length, LAYOUT_LIMIT)) problems.push('layout entries dropped');
  return out;
}

function isObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}
