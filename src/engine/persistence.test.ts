import { describe, expect, it } from 'vitest';
import { Nvram } from './nvram';
import type { KeyValueStore, NvramData } from './persistence';
import { freshRecord, load, NVRAM_BACKUP_PREFIX, NVRAM_KEY, save, serialize } from './persistence';

class MemStore implements KeyValueStore {
  map = new Map<string, string>();
  failWrites = false;
  getItem(k: string) {
    return this.map.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    if (this.failWrites) throw new Error('QuotaExceededError');
    this.map.set(k, v);
  }
  removeItem(k: string) {
    this.map.delete(k);
  }
}

const NOW = 1_765_000_000_000;

describe('nvram persistence', () => {
  it('creates a fresh record when storage is empty', () => {
    const r = load(new MemStore(), NOW, 99);
    expect(r.outcome.kind).toBe('fresh');
    expect(r.data.operator).toMatch(/^OQC-/);
    expect(r.data.clearance).toBe(1);
  });

  it('round-trips a record exactly', () => {
    const s = new MemStore();
    const data: NvramData = { ...freshRecord(NOW, 5), sessions: 4, clearance: 3, flags: ['a', 'b'], history: ['ls', 'cd /'] };
    save(s, data);
    const r = load(s, NOW + 1000, 1);
    expect(r.outcome.kind).toBe('restored');
    expect(r.data).toEqual(data);
  });

  it.each([
    ['not json', '{{{'],
    ['empty string', ''],
    ['null', 'null'],
    ['array', '[1,2]'],
    ['no data', '{"v":1,"sum":0}'],
    ['bad version', '{"v":"x","sum":0,"data":{}}'],
    ['future version', '{"v":99,"sum":0,"data":{}}'],
    ['bad identity', '{"v":1,"sum":0,"data":{"operator":"OQC-KV-417-00","seed":5}}'],
    ['truncated', serialize(freshRecord(NOW, 1)).slice(0, 60)],
  ])('recovers from a damaged record: %s', (_name, raw) => {
    const s = new MemStore();
    s.map.set(NVRAM_KEY, raw);
    const r = load(s, NOW, 7);
    expect(r.outcome.kind).toBe('recovered');
    expect(r.data.operator).toMatch(/^OQC-[A-Z]{2}-\d{3}-\d{2}$/);
    const backups = [...s.map.keys()].filter((k) => k.startsWith(NVRAM_BACKUP_PREFIX));
    expect(backups).toHaveLength(1);
    expect(s.map.get(backups[0]!)).toBe(raw);
  });

  it('salvages a valid operator id from an otherwise broken record', () => {
    const s = new MemStore();
    const original = freshRecord(NOW, 3);
    s.map.set(NVRAM_KEY, JSON.stringify({ v: 1, sum: 0, data: { operator: original.operator, seed: -1 } }));
    const r = load(s, NOW, 7);
    expect(r.outcome).toMatchObject({ kind: 'recovered', salvagedOperator: true });
    expect(r.data.operator).toBe(original.operator);
  });

  it('flags a hand-edited record as tampered but keeps it, fixing bad fields', () => {
    const s = new MemStore();
    const data = freshRecord(NOW, 3);
    const edited = { ...data, clearance: 9, settings: { crt: 'rainbow' }, layout: [{ appId: 'x', x: 0, y: 0, w: 1, h: 1, mode: 'normal' }, 'junk'] };
    s.map.set(NVRAM_KEY, JSON.stringify({ v: 1, sum: 123, data: edited }));
    const r = load(s, NOW, 7);
    expect(r.outcome.kind).toBe('tampered');
    if (r.outcome.kind === 'tampered') {
      expect(r.outcome.problems).toContain('checksum mismatch');
      expect(r.outcome.problems).toContain('clearance reset');
    }
    expect(r.data.clearance).toBe(1);
    expect(r.data.settings.crt).toBe('full');
    expect(r.data.layout).toHaveLength(1);
    expect(r.data.operator).toBe(data.operator);
  });

  it('survives storage that throws on read and write', () => {
    const broken: KeyValueStore = {
      getItem: () => {
        throw new Error('SecurityError');
      },
      setItem: () => {
        throw new Error('SecurityError');
      },
      removeItem: () => {
        throw new Error('SecurityError');
      },
    };
    expect(load(broken, NOW, 1).outcome.kind).toBe('fresh');
    expect(save(broken, freshRecord(NOW, 1))).toBe(false);
  });

  it('caps unbounded lists', () => {
    const s = new MemStore();
    const data = { ...freshRecord(NOW, 3), history: Array.from({ length: 1000 }, (_, i) => `cmd ${i}`) };
    save(s, data);
    const r = load(s, NOW, 1);
    expect(r.data.history).toHaveLength(200);
    expect(r.data.history.at(-1)).toBe('cmd 999');
  });
});

describe('Nvram handle', () => {
  function timers() {
    const queue: (() => void)[] = [];
    return {
      t: { set: (fn: () => void) => queue.push(fn), clear: () => queue.splice(0) },
      run: () => queue.splice(0).forEach((f) => f()),
    };
  }

  it('debounces writes and flushes on demand', () => {
    const s = new MemStore();
    const { t, run } = timers();
    const n = new Nvram(s, NOW, 1, t);
    n.update((d) => ({ ...d, sessions: 1 }));
    n.update((d) => ({ ...d, sessions: 2 }));
    expect(s.map.has(NVRAM_KEY)).toBe(false);
    run();
    expect(load(s, NOW, 1).data.sessions).toBe(2);
  });

  it('keeps data dirty when storage refuses, and retries on next flush', () => {
    const s = new MemStore();
    const { t } = timers();
    const n = new Nvram(s, NOW, 1, t);
    s.failWrites = true;
    n.update((d) => ({ ...d, sessions: 5 }));
    expect(n.flush()).toBe(false);
    s.failWrites = false;
    expect(n.flush()).toBe(true);
    expect(load(s, NOW, 1).data.sessions).toBe(5);
  });
});

describe('Nvram purge', () => {
  it('erases the record and refuses later writes, so unload handlers cannot resurrect it', () => {
    const s = new MemStore();
    const n = new Nvram(s, NOW, 1, { set: () => 0, clear: () => undefined });
    n.update((d) => ({ ...d, sessions: 3 }));
    n.flush();
    expect(s.map.has(NVRAM_KEY)).toBe(true);
    n.purge();
    expect(s.map.has(NVRAM_KEY)).toBe(false);
    n.update((d) => ({ ...d, sessions: 4 }));
    n.flush();
    expect(s.map.has(NVRAM_KEY)).toBe(false);
  });
});
