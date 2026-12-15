import { describe, expect, it } from 'vitest';
import { TOPOLOGY, greatCircleKm } from './network/topology';
import { T11_PROFILE, archiveCaptures, captureBearing, destination, driftMatch, driftProfile, initialBearing, liveCaptures, triangulate, waveform } from './signals';
import type { Packet } from './types';

const core = TOPOLOGY.nodes[TOPOLOGY.core]!;

describe('signal analysis', () => {
  it('archive captures are gated by clearance', () => {
    expect(archiveCaptures(1).map((c) => c.register)).toEqual(['PRC-1983-0001']);
    expect(archiveCaptures(5).length).toBe(8);
    expect(archiveCaptures(3).some((c) => c.register === 'PRC-2009-1114')).toBe(false);
  });

  it('bearing and destination are inverse operations', () => {
    const b = initialBearing(70, 25, core.lat, core.lon);
    const km = greatCircleKm(70, 25, core.lat, core.lon);
    const p = destination(70, 25, b, km);
    expect(greatCircleKm(p.lat, p.lon, core.lat, core.lon)).toBeLessThan(1);
  });

  it('every station bearing points within a degree of ORRERY-1', () => {
    for (const c of archiveCaptures(5)) {
      const st = TOPOLOGY.nodes[c.station]!;
      const exact = initialBearing(st.lat, st.lon, core.lat, core.lon);
      const diff = Math.abs(((captureBearing(c) - exact + 540) % 360) - 180);
      expect(diff).toBeLessThan(0.5);
    }
  });

  it('three or more stations converge on the T-11 terminal at ORRERY-1', () => {
    const fix = triangulate(archiveCaptures(3));
    expect(fix).not.toBeNull();
    expect(fix!.nearest).toBe('ORRERY-1');
    expect(fix!.nearestKm).toBeLessThan(150);
  });

  it('one station cannot fix a source', () => {
    const kv = archiveCaptures(5).filter((c) => c.register.startsWith('PRC-198'));
    expect(triangulate(kv)).toBeNull();
  });

  it('live captures come from precursor packets, once per register', () => {
    const p = { proto: 'PRC', register: 'PRC-2026-1200', src: 3, time: 5 } as unknown as Packet;
    const q = { proto: 'DAT', src: 4, time: 6 } as unknown as Packet;
    expect(liveCaptures([p, p, q]).map((c) => c.register)).toEqual(['PRC-2026-1200']);
  });

  it('drift profiles match the T-11 line driver, except one', () => {
    for (const c of archiveCaptures(5)) {
      const m = driftMatch(driftProfile(c, 64), T11_PROFILE);
      if (c.register === 'PRC-1997-0012') expect(m).toBeLessThan(0.6);
      else expect(m).toBeGreaterThan(0.95);
    }
  });

  it('waveforms are deterministic and bounded', () => {
    const c = archiveCaptures(1)[0]!;
    const a = waveform(c, 256);
    const b = waveform(c, 256);
    expect(Array.from(a)).toEqual(Array.from(b));
    expect(Math.max(...a.map(Math.abs))).toBeLessThanOrEqual(1);
  });
});
