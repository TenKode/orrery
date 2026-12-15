import { PROCESSES } from '../../content/network';
import type { Draft } from '../draft';
import { addFlag, appendLog } from '../draft';
import { fractal, noise1 } from '../rng';
import type { Proc, ProcState } from '../types';
import { CLEARANCE_NAMES, CORE_COUNT, CPU_HISTORY, MEM_TOTAL_MIB } from '../types';
import { DEPT_NOMINAL } from './network';

/**
 * Resident processes and the host load they add up to. Each process has a demand curve
 * (shared workload plus its own noise, scaled by the traffic it serves); host CPU is the sum
 * of demands spread across cores, and host memory is the sum of resident sets plus cache.
 * So the process table, the core meters and the kernel log always agree.
 */

/** The process with no owner. Its PID matches a core file nobody admits to writing. */
export const WARDEN_PID = 1104;
/** Watchdog restart delay in ticks, per process. */
const RESPAWN: Readonly<Record<string, number>> = { axiomd: 120, sightrecv: 160, netd: 80, ledgerd: 60, klogd: 20, cron: 40 };
const DEFAULT_RESPAWN = 100;
/** Kernel, buffers and unaccounted memory. */
const KERNEL_MIB = 2600;
/** One Second Clock period in ms. */
const LEAD_MS = 11_040;

export function initialProcs(seed: number, flags: readonly string[]): ProcState {
  const list: Proc[] = [];
  let pid = 0;
  PROCESSES.forEach((def, i) => {
    if (def.transient) return;
    if (def.name === 'wardend') {
      list.push({ pid: WARDEN_PID, def: i, name: def.name, owner: def.owner, since: -1 });
      return;
    }
    pid = i < 2 ? i + 1 : pid + 1 + Math.floor(noise1(seed, 4000, i) * 23);
    // Processes stopped for good in an earlier session stay stopped.
    if (def.kill === 'yes' && flags.includes(`killed:${def.name}`)) return;
    list.push({ pid, def: i, name: def.name, owner: def.owner, since: -1 });
  });
  return { list, cpu: list.map(() => 0), mem: list.map(() => 0), respawn: [], nextPid: 1200 + Math.floor(noise1(seed, 4001, 0) * 300) };
}

export function aliveNames(d: { readonly procs: ProcState }): Set<string> {
  return new Set(d.procs.list.map((p) => p.name));
}

export function tickProcesses(d: Draft): void {
  const p = d.procs;
  // Watchdog restarts.
  for (let i = p.respawn.length - 1; i >= 0; i--) {
    const r = p.respawn[i];
    if (!r || d.tick < r.at) continue;
    p.respawn.splice(i, 1);
    const def = PROCESSES[r.def];
    if (!def) continue;
    const pid = p.nextPid++;
    p.list.push({ pid, def: r.def, name: def.name, owner: def.owner, since: d.tick });
    p.cpu.push(0);
    p.mem.push(0);
    appendLog(d, 'watchdog', `restarted ${def.name} as pid ${pid}`);
  }

  const t = d.tick / 160;
  const workload = fractal(d.seed, 900, t * 0.35);
  const demand: number[] = [];
  let total = 0;
  for (let i = 0; i < p.list.length; i++) {
    const proc = p.list[i];
    const def = proc ? PROCESSES[proc.def] : undefined;
    if (!proc || !def) {
      demand.push(0);
      continue;
    }
    let cores: number;
    if (def.name === 'wardend') {
      // Wakes once per Second Clock period, for three quarters of a second, on the dot.
      const phase = d.time % LEAD_MS;
      cores = phase < 250 ? 0.45 : phase < 750 ? 0.9 : phase < 1000 ? 0.45 : 0.03;
    } else {
      let act = clamp01(0.1 + workload * 0.55 + fractal(d.seed, 200 + proc.def, t * 1.3) * 0.55 - 0.15);
      if (def.drives) act *= 0.3 + 0.7 * Math.min(1.4, d.net.deptMbps[def.drives] / (DEPT_NOMINAL[def.drives] || 1));
      cores = def.weight * act;
    }
    demand.push(cores);
    total += cores;
  }
  // The machine cannot run more than it has; everyone slows down together.
  const scale = total > CORE_COUNT * 0.97 ? (CORE_COUNT * 0.97) / total : 1;
  let memSum = 0;
  for (let i = 0; i < p.list.length; i++) {
    const proc = p.list[i];
    const def = proc ? PROCESSES[proc.def] : undefined;
    const c = (demand[i] ?? 0) * scale;
    p.cpu[i] = c * 100;
    const m = def ? Math.round(def.mem * (0.85 + 0.3 * clamp01(c / (def.weight || 1)))) : 0;
    p.mem[i] = m;
    memSum += m;
  }
  const avg = (total * scale) / CORE_COUNT;
  spreadCores(d, avg, t);
  d.cpuHistory.push(avg);
  if (d.cpuHistory.length > CPU_HISTORY * 2) d.cpuHistory.splice(0, d.cpuHistory.length - CPU_HISTORY);
  // Page cache grows slowly over a session, as it does on a long-running machine.
  const cache = Math.min(0.18 * MEM_TOTAL_MIB, d.tick * 0.03) + fractal(d.seed, 950, t * 0.2) * 900;
  d.memUsedMiB = Math.min(MEM_TOTAL_MIB, Math.round(KERNEL_MIB + memSum + cache));
}

/** Distributes the mean load over cores with per-core character, preserving the mean exactly when it can. */
function spreadCores(d: Draft, avg: number, t: number): void {
  const raw: number[] = [];
  let sum = 0;
  for (let c = 0; c < CORE_COUNT; c++) {
    // Core 0 handles interrupts and is always a bit busier.
    const v = 0.55 + fractal(d.seed, c, t + c * 0.37) * 0.9 + (c === 0 ? 0.25 : 0);
    raw.push(v);
    sum += v;
  }
  const k = sum > 0 ? (avg * CORE_COUNT) / sum : 0;
  for (let c = 0; c < CORE_COUNT; c++) d.cpu[c] = clamp01((raw[c] ?? 0) * k);
}

export type KillOutcome = 'ok' | 'no-such' | 'protected' | 'denied' | 'unowned';

/** Applies a kill intent. Returns what happened so tests and the shell agree on wording. */
export function killProcess(d: Draft, pid: number): KillOutcome {
  const p = d.procs;
  const i = p.list.findIndex((x) => x.pid === pid);
  const proc = p.list[i];
  const def = proc ? PROCESSES[proc.def] : undefined;
  if (!proc || !def) {
    appendLog(d, 'kernel', `kill: pid ${pid}: no such process`);
    return 'no-such';
  }
  if (def.owner === 'none') {
    appendLog(d, 'kernel', `kill: pid ${pid} (${def.name}): process has no owner; signal not delivered`, 'warn');
    addFlag(d, 'tried:wardend');
    return 'unowned';
  }
  if (def.kill === 'no') {
    appendLog(d, 'kernel', `kill: pid ${pid} (${def.name}): operation not permitted`);
    return 'protected';
  }
  if (d.clearance < 2) {
    appendLog(d, 'axiomd', `kill refused: ${d.operator} -> ${def.name}, requires C2 ${CLEARANCE_NAMES[2]}`, 'warn');
    addFlag(d, `denied:kill:${def.name}`);
    return 'denied';
  }
  p.list.splice(i, 1);
  p.cpu.splice(i, 1);
  p.mem.splice(i, 1);
  addFlag(d, `killed:${def.name}`);
  const restart = def.kill === 'watchdog';
  if (restart) p.respawn.push({ def: proc.def, at: d.tick + (RESPAWN[def.name] ?? DEFAULT_RESPAWN) });
  if (def.name === 'axiomd') {
    appendLog(d, 'kernel', `axiomd (pid ${pid}) terminated by ${d.operator}; internal audit offline`, 'crit');
    appendLog(d, 'watchdog', `axiomd will be restarted in 30 s; incident filed`, 'crit');
    d.integrity = Math.max(0, d.integrity - 6);
  } else {
    appendLog(d, 'kernel', `${def.name} (pid ${pid}) terminated by ${d.operator}${restart ? '; watchdog will restart it' : ''}`, 'warn');
  }
  return 'ok';
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}
