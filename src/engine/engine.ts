import type { Draft } from './draft';
import { addFlag, appendLog, finalize, toDraft } from './draft';
import { Rng } from './rng';
import { tickKernelLog } from './subsystems/klog';
import { tickSystem } from './subsystems/system';
import { emptyNet, tickNetwork } from './subsystems/network';
import { aliveNames, initialProcs, killProcess, tickProcesses } from './subsystems/processes';
import { enterOverride, startEvent, tickWorld } from './subsystems/events';
import { emptyWorld, notify } from './subsystems/world';
import { HINT_REVIEW_TICKS, hintCount, reply, sendPrecursor, solvePuzzle, takeHint, tickReplies } from './subsystems/story';
import { TOPOLOGY } from './network/topology';
import { REVIEW_TICKS } from '../content/clearance';
import { standing } from './clearance';
import type { EngineInit, Intent, SimState } from './types';
import { CLEARANCE_NAMES, CORE_COUNT, CPU_HISTORY, MAX_CATCHUP_TICKS, TICK_MS } from './types';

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
    const seed = init.seed >>> 0;
    const absent = Math.max(0, Math.min(MAX_CATCHUP_TICKS, Math.floor(init.absentTicks ?? 0)));
    // The machine was running before the operator arrived; tick 0 is the moment of connection.
    // Pre-roll a minute so graphs are populated, plus any absence so the world moved on without them.
    const replay = PREROLL_TICKS + absent;
    const initial: SimState = {
      tick: -replay,
      time: init.startTime - replay * TICK_MS,
      rng: seed,
      seed,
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
      net: emptyNet(),
      procs: initialProcs(seed, init.flags),
      world: emptyWorld({ seed, operator: init.operator, session: init.session, flags: init.flags, startTime: init.startTime, replay, absent }),
    };
    this.state = finalize(toDraft(initial));
    this.step(replay);
    if (absent > 0) this.dispatch({ type: 'away', from: init.startTime - absent * TICK_MS, to: init.startTime });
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
      tickNetwork(d, rng, aliveNames(d));
      tickProcesses(d);
      tickSystem(d);
      tickKernelLog(d, rng);
      tickReview(d);
      tickWorld(d, rng);
      tickReplies(d);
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
        addFlag(d, intent.flag);
        break;
      case 'clearance/request': {
        if (d.review) return;
        const st = standing(d.clearance, d.flags);
        if (!st.next || !st.unmet || st.unmet.length > 0) return;
        d.review = { level: st.next, due: d.tick + REVIEW_TICKS + HINT_REVIEW_TICKS * hintCount(d.flags) };
        appendLog(d, 'axiomd', `clearance review opened: ${d.operator} for C${st.next} ${CLEARANCE_NAMES[st.next]}`);
        break;
      }
      case 'access/denied': {
        const flag = `denied:${intent.target}`;
        const repeat = d.flags.includes(flag);
        if (!repeat) addFlag(d, flag);
        appendLog(d, 'axiomd', `access denied: ${d.operator} -> ${intent.target}${repeat ? ' (repeat)' : ''}`, 'warn');
        break;
      }
      case 'proc/kill':
        killProcess(d, intent.pid);
        break;
      case 'net/isolate':
        if (!isolate(d, intent.node)) return;
        break;
      case 'net/connect': {
        const node = TOPOLOGY.nodes[TOPOLOGY.index(intent.node) ?? -1];
        if (!node) return;
        appendLog(d, 'netd', `session T-11 -> ${node.id} opened by ${d.operator}`);
        addFlag(d, `connect:${node.id}`);
        break;
      }
      case 'override':
        enterOverride(d, intent.code);
        break;
      case 'away': {
        if (intent.to - intent.from < 60_000) return;
        d.world.away = { from: intent.from, to: intent.to };
        const min = Math.round((intent.to - intent.from) / 60_000);
        notify(d, 'info', `link resumed after ${min} min; ORRERY-1 kept running`, 'ops', 'away');
        appendLog(d, 'netd', `T-11 link resumed after ${min} min unattended`);
        break;
      }
      case 'mail/read': {
        if (d.world.read.includes(intent.id) || !d.world.mail.some((m) => m.id === intent.id)) return;
        d.world.read.push(intent.id);
        if (intent.id.startsWith('m:')) addFlag(d, `read:mail:${intent.id.slice(2)}`);
        break;
      }
      case 'puzzle/solve':
        // A rejected candidate is logged too, so the state changes either way.
        solvePuzzle(d, intent.id, intent.attempt);
        break;
      case 'puzzle/hint':
        if (takeHint(d, intent.id) === 0) return;
        break;
      case 'mail/reply':
        if (reply(d, intent.id, intent.text) === 'refused' && !d.world.mail.some((m) => m.id === intent.id)) return;
        break;
      case 'lacuna/send':
        if (!sendPrecursor(d, intent.text)) return;
        break;
      case 'event/force': {
        const rng = new Rng(d.rng);
        const ok = startEvent(d, rng, intent.kind);
        d.rng = rng.state;
        if (!ok) return;
        break;
      }
    }
    this.commit(d);
  }

  listenerCount(): number {
    return this.listeners.size;
  }

  private commit(d: Draft): void {
    this.state = finalize(d, this.state);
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
    addFlag(d, `clearance:${r.level}`);
    appendLog(d, 'axiomd', `clearance review closed: ${d.operator} granted C${r.level} ${CLEARANCE_NAMES[r.level]}`);
  } else {
    appendLog(d, 'axiomd', `clearance review closed: ${d.operator} not granted`, 'warn');
  }
}

/** Cuts a node off for good. The decision is recorded as a flag and survives every later session. */
function isolate(d: Draft, id: string): boolean {
  const i = TOPOLOGY.index(id);
  const node = i === undefined ? undefined : TOPOLOGY.nodes[i];
  if (!node || node.kind === 'core') return false;
  if (d.clearance < 2) {
    appendLog(d, 'axiomd', `isolate refused: ${d.operator} -> ${node.id}, requires C2 ${CLEARANCE_NAMES[2]}`, 'warn');
    return true;
  }
  if (d.flags.includes(`isolated:${node.id}`)) return false;
  addFlag(d, `isolated:${node.id}`);
  appendLog(d, 'netd', `${node.id} isolated by ${d.operator}; routes recomputed; this cannot be undone from T-11`, 'crit');
  return true;
}
