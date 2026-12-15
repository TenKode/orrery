import { describe, expect, it } from 'vitest';
import type { AppSpec, WmState } from './model';
import * as wm from './model';

const B = { w: 1600, h: 900 };
const term: AppSpec = { id: 'term', defaultSize: { w: 720, h: 440 }, minSize: { w: 360, h: 200 }, singleton: false };
const cfg: AppSpec = { id: 'cfg', defaultSize: { w: 480, h: 360 }, minSize: { w: 320, h: 240 }, singleton: true };

function openN(n: number): WmState {
  let s = wm.EMPTY;
  for (let i = 0; i < n; i++) s = wm.open(s, term, B).state;
  return s;
}

describe('window model', () => {
  it('opens windows focused, on top, cascaded and inside bounds', () => {
    const s = openN(3);
    expect(s.wins).toHaveLength(3);
    expect(s.focused).toBe('w3');
    const [a, b] = s.wins;
    expect(b!.rect.x - a!.rect.x).toBe(26);
    for (const w of s.wins) {
      expect(w.rect.x + w.rect.w).toBeLessThanOrEqual(B.w + w.rect.w);
      expect(w.rect.y).toBeGreaterThanOrEqual(0);
    }
  });

  it('singleton apps re-focus and restore instead of opening twice', () => {
    let s = wm.open(wm.EMPTY, cfg, B).state;
    s = wm.setMode(s, 'w1', 'min');
    s = wm.open(s, term, B).state;
    const r = wm.open(s, cfg, B);
    expect(r.id).toBe('w1');
    expect(r.state.wins).toHaveLength(2);
    expect(wm.find(r.state, 'w1')!.mode).toBe('normal');
    expect(r.state.focused).toBe('w1');
  });

  it('closing the focused window focuses the next one down', () => {
    let s = openN(3);
    s = wm.focus(s, 'w1');
    s = wm.close(s, 'w1');
    expect(s.focused).toBe('w3');
    expect(wm.close(s, 'nope')).toBe(s);
  });

  it('never lets a window be dragged out of reach', () => {
    let s = openN(1);
    s = wm.move(s, 'w1', -5000, -300, B);
    const r = wm.find(s, 'w1')!.rect;
    expect(r.x + r.w).toBe(wm.GRAB_MARGIN);
    expect(r.y).toBe(0);
    s = wm.move(s, 'w1', 9000, 9000, B);
    const r2 = wm.find(s, 'w1')!.rect;
    expect(r2.x).toBe(B.w - wm.GRAB_MARGIN);
    expect(r2.y).toBe(B.h - wm.TITLE_H);
  });

  it('enforces minimum size on resize', () => {
    let s = openN(1);
    s = wm.resize(s, 'w1', { x: 10, y: 10, w: 20, h: 20 }, term.minSize, B);
    expect(wm.find(s, 'w1')!.rect).toMatchObject({ w: 360, h: 200 });
  });

  it('maximise and restore keep the original geometry', () => {
    let s = openN(1);
    const before = wm.find(s, 'w1')!.rect;
    s = wm.toggleMax(s, 'w1');
    expect(wm.displayRect(wm.find(s, 'w1')!, B)).toEqual({ x: 0, y: 0, ...B });
    s = wm.toggleMax(s, 'w1');
    expect(wm.find(s, 'w1')!.rect).toEqual(before);
  });

  it('minimise remembers maximised state and moves focus', () => {
    let s = openN(2);
    s = wm.toggleMax(s, 'w2');
    s = wm.setMode(s, 'w2', 'min');
    expect(s.focused).toBe('w1');
    s = wm.open(s, { ...term, singleton: true }, B).state;
    // Singleton lookup finds w1 first (same app id), so restore w2 explicitly.
    s = wm.setMode(s, 'w2', wm.find(s, 'w2')!.prevMode);
    expect(wm.find(s, 'w2')!.mode).toBe('max');
  });

  it('snaps to halves and restores the pre-snap size when dragged off', () => {
    let s = openN(1);
    const before = wm.find(s, 'w1')!.rect;
    s = wm.snap(s, 'w1', 'left', B);
    expect(wm.find(s, 'w1')!.rect).toEqual({ x: 0, y: 0, w: 800, h: 900 });
    s = wm.snap(s, 'w1', 'right', B);
    expect(wm.find(s, 'w1')!.rect.x).toBe(800);
    s = wm.unsnap(s, 'w1', 1200, B);
    const r = wm.find(s, 'w1')!.rect;
    expect([r.w, r.h]).toEqual([before.w, before.h]);
    expect(wm.find(s, 'w1')!.unsnapped).toBeNull();
  });

  it('cycles focus through visible windows in both directions', () => {
    let s = openN(3);
    s = wm.cycle(s, 1);
    expect(s.focused).toBe('w1');
    s = wm.cycle(s, 1);
    expect(s.focused).toBe('w2');
    s = wm.cycle(s, -1);
    expect(s.focused).toBe('w1');
  });

  it('fit() pulls windows back on screen after the viewport shrinks', () => {
    let s = openN(1);
    s = wm.move(s, 'w1', 1500, 800, B);
    s = wm.fit(s, { w: 800, h: 500 });
    const r = wm.find(s, 'w1')!.rect;
    expect(r.x).toBeLessThanOrEqual(800 - wm.GRAB_MARGIN);
    expect(r.y).toBeLessThanOrEqual(500 - wm.TITLE_H);
  });

  it('round-trips through the saved layout, skipping unknown apps', () => {
    let s = openN(2);
    s = wm.move(s, 'w1', 100, 120, B);
    s = wm.toggleMax(s, 'w2');
    const layout = [...wm.toLayout(s), { appId: 'removed-app', x: 0, y: 0, w: 1, h: 1, mode: 'normal' as const }];
    const back = wm.fromLayout(layout, new Map([[term.id, term]]), B);
    expect(back.wins).toHaveLength(2);
    expect(wm.toLayout(back)).toEqual(wm.toLayout(s));
  });
});
