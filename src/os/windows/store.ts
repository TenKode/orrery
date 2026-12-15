import { create } from 'zustand';
import type { AppManifest } from '../apps';
import type { LayoutRecord, Rect, Size, SnapZone, WmState } from './model';
import * as wm from './model';

interface WmStore extends WmState {
  readonly bounds: Size;
  readonly snapPreview: SnapZone | null;
  readonly fullscreen: boolean;
  setBounds(b: Size): void;
  hydrate(layout: readonly LayoutRecord[], apps: ReadonlyMap<string, AppManifest>): void;
  open(app: AppManifest): string;
  close(id: string): void;
  focus(id: string): void;
  move(id: string, x: number, y: number): void;
  resize(id: string, rect: Rect, min: Size): void;
  minimize(id: string): void;
  restore(id: string): void;
  toggleMax(id: string): void;
  snap(id: string, zone: SnapZone): void;
  unsnap(id: string, pointerX: number): void;
  cycle(dir: 1 | -1): void;
  setSnapPreview(z: SnapZone | null): void;
  setFullscreen(f: boolean): void;
}

function pick(s: WmStore): WmState {
  return { wins: s.wins, focused: s.focused, zTop: s.zTop, seq: s.seq };
}

export const useWm = create<WmStore>()((set, get) => {
  const apply = (fn: (s: WmState, b: Size) => WmState) => {
    const s = get();
    const next = fn(pick(s), s.bounds);
    if (next.wins !== s.wins || next.focused !== s.focused) set(next);
  };
  return {
    ...wm.EMPTY,
    bounds: { w: 1280, h: 720 },
    snapPreview: null,
    fullscreen: false,
    setBounds: (b) => {
      const s = get();
      if (s.bounds.w === b.w && s.bounds.h === b.h) return;
      set({ bounds: b, ...wm.fit(pick(s), b) });
    },
    hydrate: (layout, apps) => set(wm.fromLayout(layout, apps, get().bounds)),
    open: (app) => {
      const s = get();
      const r = wm.open(pick(s), app, s.bounds);
      set(r.state);
      return r.id;
    },
    close: (id) => apply((s) => wm.close(s, id)),
    focus: (id) => apply((s) => wm.focus(s, id)),
    move: (id, x, y) => apply((s, b) => wm.move(s, id, x, y, b)),
    resize: (id, rect, min) => apply((s, b) => wm.resize(s, id, rect, min, b)),
    minimize: (id) => apply((s) => wm.setMode(s, id, 'min')),
    restore: (id) =>
      apply((s) => {
        const w = wm.find(s, id);
        return w ? wm.setMode(s, id, w.mode === 'min' ? w.prevMode : w.mode) : s;
      }),
    toggleMax: (id) => apply((s) => wm.toggleMax(s, id)),
    snap: (id, zone) => apply((s, b) => wm.snap(s, id, zone, b)),
    unsnap: (id, px) => apply((s, b) => wm.unsnap(s, id, px, b)),
    cycle: (dir) => apply((s) => wm.cycle(s, dir)),
    setSnapPreview: (z) => {
      if (get().snapPreview !== z) set({ snapPreview: z });
    },
    setFullscreen: (f) => set({ fullscreen: f }),
  };
});
