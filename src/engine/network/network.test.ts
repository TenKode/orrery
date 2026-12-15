import { describe, expect, it } from 'vitest';
import { CORE_ID, NODES, TRUNKS } from '../../content/network';
import { Engine } from '../engine';
import { maintenanceAt, MAINT_LENGTH_MS } from '../subsystems/network';
import { WARDEN_PID } from '../subsystems/processes';
import type { EngineInit, SimState } from '../types';
import { MAX_CATCHUP_TICKS, TICK_MS } from '../types';
import { assertNetworkInvariants } from './invariants';
import { pathTo, shortestTree } from './routes';
import { TOPOLOGY } from './topology';

const T0 = Date.UTC(2026, 11, 15, 12, 0, 30);
const base: EngineInit = { seed: 77, operator: 'OQC-KV-417-08', session: 1, firstContact: T0, clearance: 2, flags: [], startTime: T0 };

const pidOf = (s: SimState, name: string) => s.procs.list.find((p) => p.name === name)?.pid;
const node = (id: string) => TOPOLOGY.index(id)!;
const sightLoad = (s: SimState) => NODES.filter((n) => n.dept === 'SIGHT' && n.kind === 'station').reduce((a, n) => a + s.net.nodeLoad[node(n.id)]!, 0);

describe('topology', () => {
  it('reaches every site from the core, with unique ids', () => {
    const tree = shortestTree(TOPOLOGY, TOPOLOGY.core, () => true);
    for (const n of TOPOLOGY.nodes) expect(Number.isFinite(tree.cost[n.index]), n.id).toBe(true);
    expect(new Set(TOPOLOGY.nodes.map((n) => n.id)).size).toBe(TOPOLOGY.nodes.length);
    expect(TOPOLOGY.nodes.length).toBeGreaterThan(45);
  });

  it('keeps satellite-only stations on satellite links', () => {
    const tr = node('SIGHT-TR');
    for (const li of TOPOLOGY.adj[tr]!) expect(TOPOLOGY.links[li]!.medium).toBe('sat');
    expect(TRUNKS.some((t) => t.b === 'SIGHT-TR')).toBe(true);
  });

  it('latency of a satellite hop is dominated by the geostationary round trip', () => {
    const tree = shortestTree(TOPOLOGY, TOPOLOGY.core, () => true);
    expect(tree.cost[node('SIGHT-TR')]).toBeGreaterThan(238);
    expect(tree.cost[node('LDG-ANNEX')]).toBeLessThan(20);
  });
});

describe('network simulation', () => {
  it('killing sightrecv drops SIGHT traffic everywhere at once, and the watchdog restores it', () => {
    const e = new Engine(base);
    e.step(40);
    const before = e.getState();
    const pid = pidOf(before, 'sightrecv')!;
    e.dispatch({ type: 'proc/kill', pid });
    e.step(1);
    const after = e.getState();
    expect(pidOf(after, 'sightrecv')).toBeUndefined();
    expect(after.net.deptMbps.SIGHT).toBeLessThan(before.net.deptMbps.SIGHT * 0.1);
    // Stations still switch relay and audit traffic passing through them.
    expect(sightLoad(after)).toBeLessThan(sightLoad(before) * 0.2);
    // The ingest processes it fed go quiet too.
    const corr = (s: SimState) => s.procs.cpu[s.procs.list.findIndex((p) => p.name === 'sightcorr')]!;
    expect(corr(after)).toBeLessThan(corr(before));
    expect(after.flags).toContain('killed:sightrecv');
    expect(after.log.some((l) => l.text.startsWith('sightrecv (pid'))).toBe(true);
    e.step(170);
    const back = e.getState();
    expect(pidOf(back, 'sightrecv')).toBeGreaterThan(1000);
    expect(back.net.deptMbps.SIGHT).toBeGreaterThan(before.net.deptMbps.SIGHT * 0.3);
    assertNetworkInvariants(back);
  });

  it('refuses kills below ASH and never kills wardend or the kernel', () => {
    const e = new Engine({ ...base, clearance: 1 });
    const s = e.getState();
    e.dispatch({ type: 'proc/kill', pid: pidOf(s, 'ledgerd')! });
    e.dispatch({ type: 'proc/kill', pid: WARDEN_PID });
    e.dispatch({ type: 'proc/kill', pid: 1 });
    const t = e.getState();
    expect(pidOf(t, 'ledgerd')).toBeDefined();
    expect(pidOf(t, 'wardend')).toBe(WARDEN_PID);
    expect(pidOf(t, 'init')).toBe(1);
    expect(t.log.some((l) => l.text.includes('kill refused'))).toBe(true);
    expect(t.log.some((l) => l.text.includes('has no owner'))).toBe(true);
  });

  it('killing axiomd is a critical event that costs integrity', () => {
    const e = new Engine(base);
    const before = e.getState().integrity;
    e.dispatch({ type: 'proc/kill', pid: pidOf(e.getState(), 'axiomd')! });
    const s = e.getState();
    expect(s.integrity).toBeLessThan(before - 5);
    expect(s.log.filter((l) => l.level === 'crit').length).toBeGreaterThanOrEqual(2);
  });

  it('an isolated node goes dark, traffic reroutes around it, and the decision persists', () => {
    const e = new Engine(base);
    e.step(20);
    const hl = node('SIGHT-HL');
    e.dispatch({ type: 'net/isolate', node: 'SIGHT-HL' });
    e.step(200);
    const s = e.getState();
    expect(s.net.nodeStatus[hl]).toBe('down');
    expect(s.net.nodeLoad[hl]).toBe(0);
    expect(s.net.packets.every((p) => !p.path.includes(hl))).toBe(true);
    expect(s.flags).toContain('isolated:SIGHT-HL');
    // A later session starts with the node already dark.
    const next = new Engine({ ...base, session: 2, flags: s.flags });
    expect(next.getState().net.nodeStatus[hl]).toBe('down');
    assertNetworkInvariants(s);
  });

  it('cannot isolate the core, and ignores unknown nodes', () => {
    const e = new Engine(base);
    const s = e.getState();
    e.dispatch({ type: 'net/isolate', node: CORE_ID });
    e.dispatch({ type: 'net/isolate', node: 'NOWHERE' });
    expect(e.getState()).toBe(s);
  });

  it('runs scheduled relay maintenance, announced a minute ahead', () => {
    const w = maintenanceAt(T0);
    const e = new Engine({ ...base, startTime: w.from - 70_000 });
    e.step(Math.ceil(80_000 / TICK_MS));
    const s = e.getState();
    expect(s.net.nodeStatus[w.node]).toBe('maint');
    const id = TOPOLOGY.nodes[w.node]!.id;
    expect(s.log.some((l) => l.src === 'cron' && l.text.includes(`maintenance in 60 s: ${id}`))).toBe(true);
    e.step(Math.ceil(MAINT_LENGTH_MS / TICK_MS));
    expect(e.getState().net.nodeStatus[w.node]).not.toBe('maint');
  });

  it('captures precursors as rare, distinct packets with a register number', () => {
    const e = new Engine(base);
    let prc;
    for (let i = 0; i < 40 && !prc; i++) {
      e.step(250);
      prc = e.getState().net.packets.find((p) => p.proto === 'PRC');
    }
    expect(prc?.register).toMatch(/^PRC-\d{4}-\d{4}$/);
    expect(prc?.flags).toContain('LEAD+11.040');
    expect(TOPOLOGY.nodes[prc!.src]!.kind).toBe('station');
  });

  it('routes respond to load: busy links are slower than idle ones', () => {
    const e = new Engine(base);
    e.step(100);
    const s = e.getState();
    for (const l of TOPOLOGY.links) {
      const extra = s.net.linkLatency[l.index]! - l.baseLatency;
      if (s.net.linkLoad[l.index]! > 0.2) expect(extra).toBeGreaterThan(0.1);
    }
    expect(pathTo(shortestTree(TOPOLOGY, TOPOLOGY.core, () => true), node('SIGHT-KV')).length).toBeGreaterThan(1);
  });

  it('replays 30 minutes of absence within budget', () => {
    const e = new Engine(base);
    const t0 = performance.now();
    e.step(MAX_CATCHUP_TICKS);
    expect(performance.now() - t0).toBeLessThan(1500);
    assertNetworkInvariants(e.getState());
  });
});
