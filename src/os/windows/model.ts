/**
 * Window manager model: pure functions over WmState, so placement, focus,
 * snapping and clamping are unit-testable without a DOM.
 */

export interface Rect {
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
}

export interface Size {
  readonly w: number;
  readonly h: number;
}

export type WinMode = 'normal' | 'max' | 'min';
export type SnapZone = 'left' | 'right' | 'max';

export interface Win {
  readonly id: string;
  readonly appId: string;
  /** Normal-mode geometry. Kept while maximised or minimised so restore is exact. */
  readonly rect: Rect;
  readonly mode: WinMode;
  readonly z: number;
  /** Geometry to return to after a snap; null when not snapped. */
  readonly unsnapped: Rect | null;
  /** Mode to return to when un-minimised. */
  readonly prevMode: 'normal' | 'max';
}

export interface WmState {
  readonly wins: readonly Win[];
  readonly focused: string | null;
  readonly zTop: number;
  readonly seq: number;
}

export interface AppSpec {
  readonly id: string;
  readonly defaultSize: Size;
  readonly minSize: Size;
  readonly singleton: boolean;
}

export const EMPTY: WmState = { wins: [], focused: null, zTop: 0, seq: 0 };

/** Minimum part of a window that must stay on screen so it can always be grabbed. */
export const GRAB_MARGIN = 72;
export const TITLE_H = 22;
const CASCADE = 26;

export function find(s: WmState, id: string): Win | undefined {
  return s.wins.find((w) => w.id === id);
}

function replace(s: WmState, id: string, fn: (w: Win) => Win): WmState {
  return { ...s, wins: s.wins.map((w) => (w.id === id ? fn(w) : w)) };
}

export function open(s: WmState, app: AppSpec, bounds: Size): { state: WmState; id: string } {
  if (app.singleton) {
    const existing = s.wins.find((w) => w.appId === app.id);
    if (existing) {
      const restored = existing.mode === 'min' ? setMode(s, existing.id, existing.prevMode) : s;
      return { state: focus(restored, existing.id), id: existing.id };
    }
  }
  const seq = s.seq + 1;
  const id = `w${seq}`;
  const w = Math.min(app.defaultSize.w, bounds.w - 16);
  const h = Math.min(app.defaultSize.h, bounds.h - 16);
  const n = s.wins.length % 8;
  const baseX = Math.round((bounds.w - w) / 2) - CASCADE * 3;
  const baseY = Math.round((bounds.h - h) / 2) - CASCADE * 2;
  const rect = clampRect({ x: baseX + n * CASCADE, y: baseY + n * CASCADE, w, h }, bounds);
  const win: Win = { id, appId: app.id, rect, mode: 'normal', z: s.zTop + 1, unsnapped: null, prevMode: 'normal' };
  return { state: { wins: [...s.wins, win], focused: id, zTop: s.zTop + 1, seq }, id };
}

export function close(s: WmState, id: string): WmState {
  const wins = s.wins.filter((w) => w.id !== id);
  if (wins.length === s.wins.length) return s;
  const focused = s.focused === id ? topVisible(wins)?.id ?? null : s.focused;
  return { ...s, wins, focused };
}

export function focus(s: WmState, id: string): WmState {
  const w = find(s, id);
  if (!w || w.mode === 'min') return s;
  if (s.focused === id && w.z === s.zTop) return s;
  const zTop = s.zTop + 1;
  return { ...replace(s, id, (x) => ({ ...x, z: zTop })), focused: id, zTop };
}

export function move(s: WmState, id: string, x: number, y: number, bounds: Size): WmState {
  return replace(s, id, (w) => ({ ...w, mode: w.mode === 'max' ? 'normal' : w.mode, rect: clampRect({ ...w.rect, x, y }, bounds) }));
}

export function resize(s: WmState, id: string, rect: Rect, min: Size, bounds: Size): WmState {
  const w = Math.max(min.w, Math.min(rect.w, bounds.w));
  const h = Math.max(min.h, Math.min(rect.h, bounds.h));
  return replace(s, id, (win) => ({ ...win, unsnapped: null, rect: clampRect({ x: rect.x, y: rect.y, w, h }, bounds) }));
}

export function setMode(s: WmState, id: string, mode: WinMode): WmState {
  const w = find(s, id);
  if (!w || w.mode === mode) return s;
  if (mode === 'min') {
    const next = replace(s, id, (x) => ({ ...x, mode: 'min', prevMode: x.mode === 'max' ? 'max' : 'normal' }));
    return s.focused === id ? { ...next, focused: topVisible(next.wins)?.id ?? null } : next;
  }
  return focus(replace(s, id, (x) => ({ ...x, mode })), id);
}

export function toggleMax(s: WmState, id: string): WmState {
  const w = find(s, id);
  if (!w) return s;
  return setMode(s, id, w.mode === 'max' ? 'normal' : 'max');
}

export function snap(s: WmState, id: string, zone: SnapZone, bounds: Size): WmState {
  const w = find(s, id);
  if (!w) return s;
  if (zone === 'max') return setMode(s, id, 'max');
  const half = Math.floor(bounds.w / 2);
  const rect = zone === 'left' ? { x: 0, y: 0, w: half, h: bounds.h } : { x: bounds.w - half, y: 0, w: half, h: bounds.h };
  return focus(replace(s, id, (x) => ({ ...x, mode: 'normal', rect, unsnapped: x.unsnapped ?? x.rect })), id);
}

/** Called when a snapped window starts being dragged: restore its size under the pointer. */
export function unsnap(s: WmState, id: string, pointerX: number, bounds: Size): WmState {
  const w = find(s, id);
  if (!w?.unsnapped) return s;
  const r = w.unsnapped;
  const ratio = (pointerX - w.rect.x) / Math.max(1, w.rect.w);
  const x = Math.round(pointerX - r.w * ratio);
  return replace(s, id, (win) => ({ ...win, unsnapped: null, rect: clampRect({ x, y: win.rect.y, w: r.w, h: r.h }, bounds) }));
}

/** Focus the next (dir=1) or previous (dir=-1) visible window in stacking order. */
export function cycle(s: WmState, dir: 1 | -1): WmState {
  const visible = s.wins.filter((w) => w.mode !== 'min').sort((a, b) => b.z - a.z);
  if (visible.length < 2) return s;
  if (dir === 1) {
    const bottom = visible.at(-1);
    return bottom ? focus(s, bottom.id) : s;
  }
  // Previous: push the current top window to the bottom of the stack.
  const top = visible[0];
  if (!top) return s;
  const minZ = Math.min(...visible.map((w) => w.z)) - 1;
  const lowered = replace(s, top.id, (w) => ({ ...w, z: minZ }));
  const next = visible[1];
  return next ? focus(lowered, next.id) : lowered;
}

/** Keep every window reachable after the desktop shrinks. */
export function fit(s: WmState, bounds: Size): WmState {
  return { ...s, wins: s.wins.map((w) => ({ ...w, rect: clampRect(w.rect, bounds) })) };
}

export function clampRect(r: Rect, bounds: Size): Rect {
  const w = Math.min(r.w, bounds.w);
  const h = Math.min(r.h, bounds.h);
  const x = Math.min(Math.max(r.x, GRAB_MARGIN - w), bounds.w - GRAB_MARGIN);
  const y = Math.min(Math.max(r.y, 0), bounds.h - TITLE_H);
  return { x: Math.round(x), y: Math.round(y), w: Math.round(w), h: Math.round(h) };
}

export function topVisible(wins: readonly Win[]): Win | undefined {
  let best: Win | undefined;
  for (const w of wins) if (w.mode !== 'min' && (!best || w.z > best.z)) best = w;
  return best;
}

/** Geometry the window is drawn at, given its mode. */
export function displayRect(w: Win, bounds: Size): Rect {
  return w.mode === 'max' ? { x: 0, y: 0, w: bounds.w, h: bounds.h } : w.rect;
}

export interface LayoutRecord {
  readonly appId: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly mode: WinMode;
}

export function toLayout(s: WmState): LayoutRecord[] {
  return [...s.wins].sort((a, b) => a.z - b.z).map((w) => ({ appId: w.appId, ...w.rect, mode: w.mode }));
}

/** Rebuilds windows from a saved layout, dropping apps that no longer exist. */
export function fromLayout(layout: readonly LayoutRecord[], apps: ReadonlyMap<string, AppSpec>, bounds: Size): WmState {
  let s = EMPTY;
  for (const e of layout) {
    const app = apps.get(e.appId);
    if (!app) continue;
    const { state, id } = open(s, app, bounds);
    s = resize(state, id, { x: e.x, y: e.y, w: e.w, h: e.h }, app.minSize, bounds);
    if (e.mode !== 'normal') s = setMode(s, id, e.mode);
  }
  return s;
}
