import { describe, expect, it } from 'vitest';
import { Engine } from '../../engine';
import { cuesBetween, snapshot } from './cues';

const init = { seed: 9, operator: 'OQC-KV-417-08', session: 1, firstContact: Date.UTC(2026, 11, 15), clearance: 2 as const, flags: ['clearance:2'], startTime: Date.UTC(2026, 11, 15, 12) };

describe('audio cues', () => {
  it('a quiet tick makes no sound', () => {
    const e = new Engine(init);
    const a = snapshot(e.getState());
    expect(cuesBetween(a, a, e.getState())).toEqual([]);
  });

  it('a breach sounds the alert, a lockdown its own tone', () => {
    const e = new Engine(init);
    const a = snapshot(e.getState());
    e.dispatch({ type: 'event/force', kind: 'breach' });
    expect(cuesBetween(a, snapshot(e.getState()), e.getState())).toContain('alert');
    const b = snapshot(e.getState());
    const f = new Engine({ ...init, clearance: 3, flags: ['clearance:3'] });
    const c = snapshot(f.getState());
    f.dispatch({ type: 'event/force', kind: 'lockdown' });
    expect(cuesBetween(c, snapshot(f.getState()), f.getState())[0]).toBe('lockdown');
    expect(b.noticeSeq).toBeGreaterThan(a.noticeSeq);
  });

  it('new mail chimes, and a denied access buzzes', () => {
    const e = new Engine(init);
    let a = snapshot(e.getState());
    let heard: string[] = [];
    for (let i = 0; i < 200 && !heard.includes('mail'); i++) {
      e.step(4);
      const s = e.getState();
      const b = snapshot(s);
      heard = heard.concat(cuesBetween(a, b, s));
      a = b;
    }
    expect(heard).toContain('mail');
    const before = snapshot(e.getState());
    e.dispatch({ type: 'access/denied', target: 'doc:DIR-2026-0009' });
    expect(cuesBetween(before, snapshot(e.getState()), e.getState())).toContain('denied');
  });
});
