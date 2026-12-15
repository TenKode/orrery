import { describe, expect, it } from 'vitest';
import { Engine } from './engine';
import { assertNetworkInvariants } from './network/invariants';
import { TOPOLOGY } from './network/topology';
import { encode } from './subsystems/events';
import { overrideCode } from './subsystems/world';
import type { ClearanceLevel, EngineInit, EventKind, SimState } from './types';
import { TICK_MS } from './types';

const init: EngineInit = {
  seed: 0x5eed1104,
  operator: 'OQC-HL-221-03',
  session: 1,
  firstContact: 1_700_000_000_000,
  clearance: 1,
  flags: [],
  startTime: 1_700_000_000_000,
};

const at = (clearance: ClearanceLevel, extra: Partial<EngineInit> = {}) => new Engine({ ...init, clearance, ...extra });
const active = (s: SimState, kind: EventKind) => s.world.active.find((e) => e.kind === kind);
const pidOf = (s: SimState, name: string) => s.procs.list.find((p) => p.name === name)?.pid;

function assertWorld(s: SimState): void {
  const w = s.world;
  expect(new Set(w.incidents.map((i) => i.id)).size).toBe(w.incidents.length);
  expect(new Set(w.intercepts.map((i) => i.id)).size).toBe(w.intercepts.length);
  expect(new Set(w.mail.map((m) => m.id)).size).toBe(w.mail.length);
  expect(w.ops.length).toBeGreaterThan(0);
  expect(w.ops.length).toBeLessThanOrEqual(8);
  for (const op of w.ops) {
    // Objectives are ticked off in order.
    const done = op.objectives.map((o) => o.done);
    expect(done.indexOf(false) === -1 || done.slice(done.indexOf(false)).every((x) => !x)).toBe(true);
    expect(op.comms.length).toBeLessThanOrEqual(30);
  }
  // Cut links carry nothing; event processes exist while their event runs.
  for (const e of w.active) {
    for (const li of e.links ?? []) expect(s.net.linkMbps[li]).toBe(0);
  }
  for (let i = 1; i < w.notices.length; i++) expect(w.notices[i]!.seq).toBe(w.notices[i - 1]!.seq + 1);
  assertNetworkInvariants(s);
}

describe('world events', () => {
  it('a breach adds foreign traffic and ends when 1nk0 is killed', () => {
    const e = at(2);
    e.dispatch({ type: 'event/force', kind: 'breach' });
    const ev = active(e.getState(), 'breach');
    expect(ev).toBeDefined();
    e.step(4);
    const s = e.getState();
    expect(s.net.foreignMbps).toBeGreaterThan(0);
    expect(s.world.notices.some((n) => n.level === 'crit' && n.text.startsWith('BREACH'))).toBe(true);
    assertWorld(s);
    const pid = pidOf(s, '1nk0');
    expect(pid).toBe(ev?.pid);
    const before = s.world.incidents.length;
    e.dispatch({ type: 'proc/kill', pid: pid ?? -1 });
    e.step(2);
    const after = e.getState();
    expect(active(after, 'breach')).toBeUndefined();
    expect(after.net.foreignMbps).toBe(0);
    expect(after.world.incidents.length).toBe(before + 1);
    const inc = after.world.incidents.at(-1);
    expect(inc?.lines.some((l) => l.includes('1nk0 terminated by'))).toBe(true);
  });

  it('a breach also ends when its entry node is isolated', () => {
    const e = at(2);
    e.dispatch({ type: 'event/force', kind: 'breach' });
    const node = TOPOLOGY.nodes[active(e.getState(), 'breach')?.node ?? -1];
    e.dispatch({ type: 'net/isolate', node: node?.id ?? '' });
    e.step(2);
    const s = e.getState();
    expect(active(s, 'breach')).toBeUndefined();
    expect(pidOf(s, '1nk0')).toBeUndefined();
    expect(s.world.incidents.at(-1)?.outcome).toMatch(/Contained/);
  });

  it('an uncontained breach costs integrity and is remembered', () => {
    const e = at(2);
    const i0 = e.getState().integrity;
    e.dispatch({ type: 'event/force', kind: 'breach' });
    e.step(1000);
    const s = e.getState();
    expect(active(s, 'breach')).toBeUndefined();
    expect(s.flags).toContain('breach:uncontained');
    expect(s.integrity).toBeLessThan(i0);
  });

  it('instability runs ecc_retry, drains integrity, and the kill resolves it', () => {
    const e = at(2);
    e.dispatch({ type: 'event/force', kind: 'instability' });
    const i0 = e.getState().integrity;
    e.step(120);
    const s = e.getState();
    expect(pidOf(s, 'ecc_retry')).toBeDefined();
    expect(s.integrity).toBeLessThan(i0);
    e.dispatch({ type: 'proc/kill', pid: pidOf(s, 'ecc_retry') ?? -1 });
    e.step(1);
    expect(active(e.getState(), 'instability')).toBeUndefined();
    expect(e.getState().world.incidents.at(-1)?.kind).toBe('instability');
  });

  it('a transmission files an intercept, unless the receiver is stopped', () => {
    const a = at(2);
    a.dispatch({ type: 'event/force', kind: 'transmission' });
    expect(a.getState().net.deptMbps.SIGHT).toBeGreaterThan(0);
    a.step(500);
    expect(a.getState().world.intercepts).toHaveLength(1);
    expect(a.getState().flags).toContain('story:xmt');

    const b = at(2);
    b.dispatch({ type: 'event/force', kind: 'transmission' });
    const ends = active(b.getState(), 'transmission')?.ends ?? 0;
    b.step(ends - b.getState().tick - 2);
    // The watchdog brings sightrecv back after 40 s, so stop it just before the carrier ends.
    b.dispatch({ type: 'proc/kill', pid: pidOf(b.getState(), 'sightrecv') ?? -1 });
    b.step(5);
    expect(b.getState().world.intercepts).toHaveLength(0);
  });

  it('comms cuts stop the op log mid-sentence and route around the cut links', () => {
    const e = at(1);
    e.dispatch({ type: 'event/force', kind: 'comms' });
    const ev = active(e.getState(), 'comms');
    expect(ev?.links?.length).toBeGreaterThanOrEqual(1);
    e.step(4);
    const op = e.getState().world.ops.find((o) => o.id === ev?.op);
    expect(op?.cut).toBe(true);
    assertWorld(e.getState());
    e.step(500);
    const back = e.getState().world.ops.find((o) => o.id === ev?.op);
    if (back) expect(back.comms.at(-1)?.text).toMatch(/comms restored|closed|ordered out/);
  });

  it('a lockdown lifts only with the right override', () => {
    const e = at(3);
    e.dispatch({ type: 'event/force', kind: 'lockdown' });
    expect(active(e.getState(), 'lockdown')).toBeDefined();
    e.dispatch({ type: 'override', code: 'XX-0000' });
    expect(active(e.getState(), 'lockdown')).toBeDefined();
    e.dispatch({ type: 'override', code: overrideCode(init.seed).toLowerCase() });
    expect(active(e.getState(), 'lockdown')).toBeUndefined();
    expect(e.getState().flags).toContain('lockdown:override');
    // Once per session.
    e.step(2000);
    e.dispatch({ type: 'event/force', kind: 'lockdown' });
    expect(active(e.getState(), 'lockdown')).toBeUndefined();
  });

  it('the unregistered node is invisible until it speaks', () => {
    const e = at(1);
    const u = TOPOLOGY.index('UNREG-0') ?? -1;
    expect(e.getState().net.nodeStatus[u]).toBe('hidden');
    e.dispatch({ type: 'event/force', kind: 'unknown-node' });
    e.step(4);
    const s = e.getState();
    expect(s.net.nodeStatus[u]).not.toBe('hidden');
    expect(s.net.nodeLoad[u]).toBeGreaterThan(0);
    expect(s.net.foreignMbps).toBeGreaterThan(0);
    e.step(1000);
    expect(e.getState().net.nodeStatus[u]).toBe('hidden');
  });

  it('an unseal releases one document above clearance, for good', () => {
    const e = at(2);
    e.dispatch({ type: 'event/force', kind: 'unseal' });
    const flags = e.getState().flags.filter((f) => f.startsWith('unsealed:'));
    expect(flags).toHaveLength(1);
  });
});

describe('pacing', () => {
  it('is quiet early in a first session and spaces major events four minutes apart', () => {
    const e = at(3);
    const starts: { kind: EventKind; major: boolean; tick: number }[] = [];
    const seen = new Set<number>();
    const twoHours = (2 * 3600 * 1000) / TICK_MS;
    for (let t = 0; t < twoHours; t += 4) {
      e.step(4);
      for (const ev of e.getState().world.active) {
        if (seen.has(ev.id)) continue;
        seen.add(ev.id);
        starts.push({ kind: ev.kind, major: ev.major, tick: ev.started });
      }
    }
    expect(starts.length).toBeGreaterThan(12);
    expect(starts.filter((x) => x.tick < 720)).toHaveLength(0);
    const majors = starts.filter((x) => x.major).map((x) => x.tick);
    for (let i = 1; i < majors.length; i++) expect(majors[i]! - majors[i - 1]!).toBeGreaterThanOrEqual(960);
    expect(new Set(starts.map((x) => x.kind)).size).toBeGreaterThanOrEqual(5);
    assertWorld(e.getState());
  }, 60_000);

  it('the first transmission arrives about four minutes into a first session', () => {
    const e = at(1);
    e.step(1000);
    const s = e.getState();
    expect(s.world.active.some((x) => x.kind === 'transmission') || s.flags.includes('story:xmt')).toBe(true);
  });
});

describe('story mail', () => {
  it('welcomes the operator, and WARDEN writes once they reach C2', () => {
    const e = at(1);
    e.step(30);
    const s = e.getState();
    expect(s.world.mail.some((m) => m.id === 'm:welcome' && m.direct)).toBe(true);
    expect(s.world.mail.some((m) => m.kind === 'warden')).toBe(false);
    const c2 = at(2);
    c2.step(130);
    const w = c2.getState().world.mail.find((m) => m.id === 'm:warden0');
    expect(w).toBeDefined();
    expect((w?.stamp ?? 0) - (w?.time ?? 0)).toBe(11_040);
  });

  it('remembers story mail and what was read across sessions', () => {
    const e = at(2);
    e.step(130);
    e.dispatch({ type: 'mail/read', id: 'm:welcome' });
    const flags = e.getState().flags;
    expect(flags).toContain('read:mail:welcome');
    const next = new Engine({ ...init, clearance: 2, session: 2, flags, startTime: init.startTime + 86_400_000 });
    const w = next.getState().world;
    expect(w.mail.map((m) => m.id)).toEqual(expect.arrayContaining(['m:welcome', 'm:warden0']));
    expect(w.read).toContain('m:welcome');
    expect(w.read).not.toContain('m:warden0');
  });

  it('WARDEN visits T-11 five minutes after its first mail, then explains', () => {
    const e = at(2);
    e.step(130 + (5 * 60_000) / TICK_MS + 2000);
    const s = e.getState();
    expect(s.flags).toContain('story:intruder');
    expect(s.world.mail.some((m) => m.id === 'm:warden2')).toBe(true);
    expect(s.world.incidents.some((i) => i.kind === 'intruder')).toBe(true);
  });
});

describe('story pacing', () => {
  it('WARDEN does not write again until its last letter is read', () => {
    const e = at(2, { session: 3 });
    e.step((25 * 60_000) / TICK_MS);
    const keys = e.getState().world.mail.filter((m) => m.kind === 'warden').map((m) => m.id);
    expect(keys).not.toContain('m:warden1');
    expect(keys).not.toContain('m:warden3');
    e.dispatch({ type: 'mail/read', id: 'm:warden0' });
    e.step(300);
    expect(e.getState().world.mail.some((m) => m.id === 'm:warden1')).toBe(true);
  });
});

describe('absence', () => {
  it('leaving for ten minutes produces a believable ops log on return', () => {
    const away = (10 * 60_000) / TICK_MS;
    const e = new Engine({ ...init, session: 3, clearance: 2, absentTicks: away });
    const s = e.getState();
    expect(s.tick).toBe(0);
    expect(s.time).toBe(init.startTime);
    const w = s.world;
    expect(w.away).toEqual({ from: init.startTime - 600_000, to: init.startTime });
    const inWindow = (t: number) => t >= init.startTime - 600_000 && t <= init.startTime;
    // Field teams kept talking, the kernel kept logging, and the scheduler kept working.
    expect(w.ops.flatMap((o) => o.comms).filter((c) => inWindow(c.time)).length).toBeGreaterThan(2);
    expect(s.log.filter((l) => inWindow(l.time)).length).toBeGreaterThan(20);
    expect(w.eventSeq).toBeGreaterThan(0);
    expect(w.notices.at(-1)?.text).toMatch(/link resumed after 10 min/);
    assertWorld(s);
  });

  it('a short absence is not announced', () => {
    const e = at(1);
    e.dispatch({ type: 'away', from: init.startTime, to: init.startTime + 30_000 });
    expect(e.getState().world.away).toBeNull();
  });
});

describe('determinism', () => {
  it('two engines with the same operator live the same world', () => {
    const a = at(2);
    const b = at(2);
    a.step(3000);
    for (let i = 0; i < 30; i++) b.step(100);
    expect(b.getState().world).toEqual(a.getState().world);
  });
});

describe('encodings', () => {
  it('round-trips the text a receiver would hear', () => {
    expect(encode('ABC xyz', 'rot13')).toBe('NOP KLM');
    expect(atob(encode('CARRIER ONLY.', 'base64'))).toBe('CARRIER ONLY.');
    expect(encode('SOS DE T11', 'morse')).toBe('... --- ... / -.. . / - .---- .----');
  });
});
