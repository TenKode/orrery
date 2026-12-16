import { describe, expect, it } from 'vitest';
import { WORLD_CAPS } from './draft';
import { Engine } from './engine';
import type { EngineInit, SimState } from './types';

/**
 * A terminal left open for a working day must not grow without bound or slow down.
 * Eight simulated hours at C5 (every event kind enabled), with the operator idle.
 */

const init: EngineInit = { seed: 31337, operator: 'OQC-HL-201-03', session: 4, firstContact: Date.UTC(2026, 10, 1), clearance: 5, flags: ['clearance:5'], startTime: Date.UTC(2026, 11, 15, 8) };

function sizes(s: SimState) {
  return {
    log: s.log.length,
    flags: s.flags.length,
    mail: s.world.mail.length,
    notices: s.world.notices.length,
    incidents: s.world.incidents.length,
    intercepts: s.world.intercepts.length,
    packets: s.net.packets.length,
    ops: s.world.ops.length,
    procs: s.procs.list.length,
    json: JSON.stringify(s).length,
  };
}

describe('long session', () => {
  it('eight hours idle stays bounded and fast', () => {
    const e = new Engine(init);
    const HOUR = 14_400;
    const samples: ReturnType<typeof sizes>[] = [];
    const t0 = performance.now();
    for (let h = 0; h < 8; h++) {
      e.step(HOUR);
      samples.push(sizes(e.getState()));
    }
    const ms = performance.now() - t0;
    const last = samples.at(-1)!;
    const second = samples[1]!;
    // World collections have hard caps; everything else is no bigger at hour 8 than 1.5x hour 2.
    const capped = { mail: WORLD_CAPS.mail * 2, notices: WORLD_CAPS.notices * 2, incidents: WORLD_CAPS.incidents * 2, intercepts: WORLD_CAPS.intercepts * 2 } as const;
    for (const [k, cap] of Object.entries(capped)) expect(last[k as keyof typeof capped], k).toBeLessThanOrEqual(cap);
    for (const k of ['log', 'packets', 'ops', 'procs', 'json'] as const) {
      expect(last[k], k).toBeLessThanOrEqual(Math.max(10, second[k] * 1.5));
    }
    // Flags only record discoveries; an idle operator discovers little.
    expect(last.flags).toBeLessThan(200);
    expect(last.json).toBeLessThan(2_000_000);
    // 115,200 ticks; well under a millisecond each.
    expect(ms / (8 * HOUR)).toBeLessThan(1);
  }, 120_000);
});
