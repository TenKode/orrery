import type { LoadOutcome, NvramData } from '../engine';
import { Engine, EngineClock, MAX_CATCHUP_TICKS, Nvram, TICK_MS } from '../engine';

/** Absences shorter than this are not replayed as an away stretch. */
const AWAY_MIN_MS = 60_000;

/**
 * Boots the simulation in a browser: loads NVRAM, starts the engine and its clock,
 * and wires page lifecycle (visibility, unload) to pause, replay and flush.
 * Everything browser-specific lives here so the engine stays portable.
 */

export interface System {
  readonly engine: Engine;
  readonly nvram: Nvram;
  readonly clock: EngineClock;
  readonly outcome: LoadOutcome;
  dispose(): void;
}

function browserStorage(): Storage | null {
  try {
    const s = window.localStorage;
    const probe = '__orrery_probe__';
    s.setItem(probe, '1');
    s.removeItem(probe);
    return s;
  } catch {
    return null;
  }
}

/** In-memory fallback for private modes that refuse storage. The session still works; nothing persists. */
function memoryStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> {
  const m = new Map<string, string>();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), removeItem: (k) => void m.delete(k) };
}

function entropy(): number {
  const a = new Uint32Array(1);
  crypto.getRandomValues(a);
  return a[0] ?? 0;
}

export function startSystem(): System {
  const store = browserStorage();
  const now = Date.now();
  const nvram = new Nvram(store ?? memoryStorage(), now, entropy(), {
    set: (fn, ms) => window.setTimeout(fn, ms),
    clear: (h) => window.clearTimeout(h as number),
  });
  const outcome = nvram.loaded.outcome;
  // The world kept running while the operator was gone; replay up to 30 minutes of it before the link opens.
  const prevSeen = nvram.get().lastSeen;
  const gone = outcome.kind === 'fresh' ? 0 : now - prevSeen;
  const absentTicks = gone > AWAY_MIN_MS ? Math.min(MAX_CATCHUP_TICKS, Math.floor(gone / TICK_MS)) : 0;
  nvram.update((d) => ({ ...d, sessions: d.sessions + 1, lastSeen: now }));
  const data = nvram.get();

  const engine = new Engine({
    seed: data.seed,
    operator: data.operator,
    session: data.sessions,
    firstContact: data.firstContact,
    clearance: data.clearance,
    flags: data.flags,
    startTime: now,
    absentTicks,
  });
  logStartup(engine, data, outcome, store !== null);

  // Persist simulation-owned progress (flags, clearance) whenever it changes.
  let lastFlags = engine.getState().flags;
  let lastClearance = engine.getState().clearance;
  const offEngine = engine.subscribe(() => {
    const s = engine.getState();
    if (s.flags !== lastFlags || s.clearance !== lastClearance) {
      lastFlags = s.flags;
      lastClearance = s.clearance;
      nvram.update((d) => ({ ...d, flags: s.flags, clearance: s.clearance }));
    }
  });

  const clock = new EngineClock(engine, {
    now: () => performance.now(),
    setTimer: (fn, ms) => window.setTimeout(fn, ms),
    clearTimer: (h) => window.clearTimeout(h as number),
  });
  clock.start();

  const onVisibility = () => {
    if (document.visibilityState === 'hidden') {
      clock.pause();
      nvram.update((d) => ({ ...d, lastSeen: Date.now() }));
      nvram.flush();
    } else {
      const ticks = clock.resume();
      if (ticks * TICK_MS > AWAY_MIN_MS) {
        const t = engine.getState().time;
        engine.dispatch({ type: 'away', from: t - ticks * TICK_MS, to: t });
      }
    }
  };
  const onUnload = () => {
    nvram.update((d) => ({ ...d, lastSeen: Date.now() }));
    nvram.flush();
  };
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', onUnload);

  return {
    engine,
    nvram,
    clock,
    outcome,
    dispose() {
      clock.stop();
      offEngine();
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onUnload);
      nvram.flush();
    },
  };
}

function logStartup(engine: Engine, data: NvramData, outcome: LoadOutcome, persistent: boolean): void {
  const log = (src: string, text: string, level: 'info' | 'warn' | 'crit' = 'info') =>
    engine.dispatch({ type: 'log', src, text, level });
  log('kernel', 'ORRERY/K 7.3.1-q4 (build 1983.311.0442) up');
  switch (outcome.kind) {
    case 'fresh':
      log('nvram', `no operator record; enrolled ${data.operator}`);
      break;
    case 'restored':
      log('nvram', `operator record restored, session ${data.sessions}`);
      break;
    case 'migrated':
      log('nvram', `operator record upgraded from format ${outcome.from}`);
      break;
    case 'tampered':
      log('nvram', `record altered outside the kernel (${outcome.problems.join('; ')})`, 'warn');
      log('axiomd', `integrity exception referred for review: ${data.operator}`, 'warn');
      engine.dispatch({ type: 'flag', flag: 'sys.nvram-tampered' });
      break;
    case 'recovered':
      log('nvram', `record damaged: ${outcome.reason}`, 'crit');
      log(
        'nvram',
        outcome.salvagedOperator
          ? `operator identity salvaged; progress lost${outcome.backupKey ? `, image kept as ${outcome.backupKey}` : ''}`
          : `identity unrecoverable; re-enrolled as ${data.operator}`,
        'warn',
      );
      break;
  }
  if (!persistent) log('nvram', 'backing store refused; session will not persist', 'warn');
}
