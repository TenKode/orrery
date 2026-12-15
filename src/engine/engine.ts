import type { Draft } from './draft';
import { appendLog, finalize, toDraft } from './draft';
import { Rng } from './rng';
import { tickKernelLog } from './subsystems/klog';
import { tickSystem } from './subsystems/system';
import { REVIEW_TICKS } from '../content/clearance';
import { standing } from './clearance';
import type { EngineInit, Intent, SimState } from './types';
import { CLEARANCE_NAMES, CORE_COUNT, CPU_HISTORY, TICK_MS } from './types';

const PREROLL_TICKS = CPU_HISTORY;

type Listener = () => void;

/**
 * The central simulation. Owns SimState, advances it in fixed ticks, and accepts intents.
 * It has no knowledge of the DOM, timers or React; see clock.ts for real-time driving.
 */
export class Engine {
  private state: SimState;
  private readonly listeners = new Set<Listener>();

  constructor(init: EngineInit) {
    const draft: Draft = {
      tick: 0,
      time: init.startTime,
      rng: init.seed >>> 0,
      seed: init.seed >>> 0,
      operator: init.operator,
      session: init.session,
      firstContact: init.firstContact,
      clearance: init.clearance,
      flags: [...init.flags],
      integrity: 97,
      cpu: new Array<number>(CORE_COUNT).fill(0),
      memUsedMiB: 0,
      cpuHistory: [],
      log: [],
      logSeq: 0,
      review: null,
    };
    this.state = finalize(draft);
    // Pre-roll one minute of history so graphs and logs are populated the moment the link opens.
    // The machine was running before the operator arrived; tick 0 is the moment of connection.
    this.state = finalize({ ...toDraft(this.state), tick: -PREROLL_TICKS, time: init.startTime - PREROLL_TICKS * TICK_MS });
    this.step(PREROLL_TICKS);
  }

  getState = (): SimState => this.state;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** Advance by `count` ticks and notify subscribers once. */
  step(count = 1): void {
    if (count <= 0) return;
    const d = toDraft(this.state);
    const rng = new Rng(d.rng);
    for (let i = 0; i < count; i++) {
      d.tick += 1;
      d.time += TICK_MS;
      tickSystem(d);
      tickKernelLog(d, rng);
      tickReview(d);
    }
    d.rng = rng.state;
    this.commit(d);
  }

  dispatch(intent: Intent): void {
    const d = toDraft(this.state);
    switch (intent.type) {
      case 'log':
        appendLog(d, intent.src, intent.text, intent.level ?? 'info');
        break;
      case 'flag':
        if (d.flags.includes(intent.flag)) return;
        d.flags.push(intent.flag);
        break;
      case 'clearance/request': {
        if (d.review) return;
        const st = standing(d.clearance, d.flags);
        if (!st.next || !st.unmet || st.unmet.length > 0) return;
        d.review = { level: st.next, due: d.tick + REVIEW_TICKS };
        appendLog(d, 'axiomd', `clearance review opened: ${d.operator} for C${st.next} ${CLEARANCE_NAMES[st.next]}`);
        break;
      }
      case 'access/denied': {
        const flag = `denied:${intent.target}`;
        const repeat = d.flags.includes(flag);
        if (!repeat) d.flags.push(flag);
        appendLog(d, 'axiomd', `access denied: ${d.operator} -> ${intent.target}${repeat ? ' (repeat)' : ''}`, 'warn');
        break;
      }
    }
    this.commit(d);
  }

  listenerCount(): number {
    return this.listeners.size;
  }

  private commit(d: Draft): void {
    this.state = finalize(d);
    for (const l of this.listeners) l();
  }
}

/** Resolves a due clearance review. Criteria are re-checked at decision time. */
function tickReview(d: Draft): void {
  const r = d.review;
  if (!r || d.tick < r.due) return;
  d.review = null;
  const st = standing(d.clearance, d.flags);
  if (st.next === r.level && st.unmet?.length === 0) {
    d.clearance = r.level;
    if (!d.flags.includes(`clearance:${r.level}`)) d.flags.push(`clearance:${r.level}`);
    appendLog(d, 'axiomd', `clearance review closed: ${d.operator} granted C${r.level} ${CLEARANCE_NAMES[r.level]}`);
  } else {
    appendLog(d, 'axiomd', `clearance review closed: ${d.operator} not granted`, 'warn');
  }
}
