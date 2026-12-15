import { describe, expect, it } from 'vitest';
import { EngineClock } from './clock';
import { Engine } from './engine';
import { assertNetworkInvariants } from './network/invariants';
import type { EngineInit, SimState } from './types';
import { CORE_COUNT, CPU_HISTORY, LOG_CAPACITY, MAX_CATCHUP_TICKS, MEM_TOTAL_MIB, TICK_MS } from './types';

const init: EngineInit = {
  seed: 0xdecafbad,
  operator: 'OQC-KV-417-08',
  session: 1,
  firstContact: 1_700_000_000_000,
  clearance: 1,
  flags: [],
  startTime: 1_700_000_000_000,
};

function assertInvariants(s: SimState): void {
  expect(s.cpu).toHaveLength(CORE_COUNT);
  for (const c of s.cpu) {
    expect(c).toBeGreaterThanOrEqual(0);
    expect(c).toBeLessThanOrEqual(1);
  }
  expect(s.memUsedMiB).toBeGreaterThan(0);
  expect(s.memUsedMiB).toBeLessThanOrEqual(MEM_TOTAL_MIB);
  expect(s.integrity).toBeGreaterThanOrEqual(0);
  expect(s.integrity).toBeLessThanOrEqual(100);
  expect(s.log.length).toBeLessThanOrEqual(LOG_CAPACITY);
  expect(s.cpuHistory.length).toBeLessThanOrEqual(CPU_HISTORY);
  expect(s.time).toBe(init.startTime + s.tick * TICK_MS);
  for (let i = 1; i < s.log.length; i++) expect(s.log[i]!.seq).toBe(s.log[i - 1]!.seq + 1);
  assertNetworkInvariants(s);
}

describe('engine', () => {
  it('is a pure function of seed and tick count, regardless of batching', () => {
    const a = new Engine(init);
    const b = new Engine(init);
    a.step(5000);
    for (let i = 0; i < 50; i++) b.step(100);
    expect(b.getState()).toEqual(a.getState());
  });

  it('different seeds give different worlds', () => {
    const a = new Engine(init);
    const b = new Engine({ ...init, seed: 1 });
    a.step(400);
    b.step(400);
    expect(a.getState().cpu).not.toEqual(b.getState().cpu);
  });

  it('keeps invariants over a simulated day', () => {
    const e = new Engine(init);
    const day = (24 * 3600 * 1000) / TICK_MS;
    for (let done = 0; done < day; done += 2000) {
      e.step(2000);
      assertInvariants(e.getState());
    }
    expect(e.getState().log.length).toBe(LOG_CAPACITY);
  }, 60_000);

  it('log lines report the state they describe', () => {
    const e = new Engine(init);
    e.step(20_000);
    const mem = e.getState().log.find((l) => l.src === 'kswapd0');
    expect(mem?.text).toMatch(/\d+\/65536 MiB resident/);
  });

  it('cpu moves smoothly, not like white noise', () => {
    const e = new Engine(init);
    let prev = e.getState().cpu[3]!;
    let maxJump = 0;
    for (let i = 0; i < 1000; i++) {
      e.step();
      const cur = e.getState().cpu[3]!;
      maxJump = Math.max(maxJump, Math.abs(cur - prev));
      prev = cur;
    }
    expect(maxJump).toBeLessThan(0.08);
  });

  it('notifies once per batch and unsubscribes cleanly', () => {
    const e = new Engine(init);
    let calls = 0;
    const off = e.subscribe(() => calls++);
    e.step(300);
    expect(calls).toBe(1);
    off();
    e.step(1);
    expect(calls).toBe(1);
    expect(e.listenerCount()).toBe(0);
  });

  it('snapshots are immutable and replaced on change', () => {
    const e = new Engine(init);
    const s0 = e.getState();
    expect(Object.isFrozen(s0)).toBe(true);
    expect(Object.isFrozen(s0.log)).toBe(true);
    e.step();
    expect(e.getState()).not.toBe(s0);
  });

  it('flag intents are idempotent', () => {
    const e = new Engine(init);
    e.dispatch({ type: 'flag', flag: 'read:boot.log' });
    const s = e.getState();
    e.dispatch({ type: 'flag', flag: 'read:boot.log' });
    expect(e.getState()).toBe(s);
    expect(s.flags).toEqual(['read:boot.log']);
  });
});

describe('engine clock', () => {
  function fakeHost() {
    let now = 0;
    let pending: { fn: () => void; at: number } | null = null;
    return {
      host: {
        now: () => now,
        setTimer: (fn: () => void, ms: number) => (pending = { fn, at: now + ms }),
        clearTimer: () => {
          pending = null;
        },
      },
      advance(ms: number) {
        const end = now + ms;
        while (pending && pending.at <= end) {
          now = pending.at;
          const p = pending;
          pending = null;
          p.fn();
        }
        now = end;
      },
      jump(ms: number) {
        now += ms;
      },
      get pending() {
        return pending;
      },
    };
  }

  it('converts real time into whole ticks', () => {
    const e = new Engine(init);
    const h = fakeHost();
    const c = new EngineClock(e, h.host);
    c.start();
    h.advance(10_000);
    expect(e.getState().tick).toBe(40);
  });

  it('pauses fully and replays missed time on resume, capped', () => {
    const e = new Engine(init);
    const h = fakeHost();
    const c = new EngineClock(e, h.host);
    c.start();
    h.advance(1000);
    c.pause();
    expect(h.pending).toBeNull();
    h.jump(60_000);
    expect(c.resume()).toBe(240);
    expect(e.getState().tick).toBe(4 + 240);
    expect(e.getState().log.at(-1)?.text).toContain('replayed 240 ticks');

    c.pause();
    h.jump(10 * 3600 * 1000);
    expect(c.resume()).toBe(MAX_CATCHUP_TICKS);
    c.stop();
    expect(c.running).toBe(false);
  });
});

describe('engine identity', () => {
  it('keeps the flags array identical across ticks until a flag is added', () => {
    const e = new Engine(init);
    // Past the welcome mail, which is remembered as a flag.
    e.step(40);
    const f0 = e.getState().flags;
    e.step(50);
    expect(e.getState().flags).toBe(f0);
    e.dispatch({ type: 'flag', flag: 'read:x' });
    expect(e.getState().flags).not.toBe(f0);
    expect(Object.isFrozen(e.getState().flags)).toBe(true);
  });
});
