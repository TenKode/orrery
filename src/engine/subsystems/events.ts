import { allDocuments } from '../archive';
import { PROCESSES } from '../../content/network';
import { ANOMALIES, INTERCEPT_TEXTS, STAFF_MAIL } from '../../content/world';
import type { Draft } from '../draft';
import { addFlag, appendLog } from '../draft';
import { TOPOLOGY } from '../network/topology';
import type { Rng } from '../rng';
import type { ActiveEvent, Encoding, EventKind, Intercept } from '../types';
import { TICK_MS } from '../types';
import { fileIncident } from './incidents';
import { blockedOf, isolatedSet, treeFrom } from './network';
import { compromiseNear, cutComms, restoreComms, tickOps } from './ops';
import { caseNumber, deliver, hms, notify, overrideCode, sendStory, staffOrder, storyTime } from './world';

/**
 * The event system. A scheduler rolls every one to three minutes and picks something that
 * fits the moment: never two major events within four minutes, never anything in the first
 * three minutes of a first session. Each event changes the simulation itself (traffic,
 * processes, routes, integrity), so every view reports it without being told, and each
 * major event closes into an incident report built from what actually happened.
 */

const topo = TOPOLOGY;
const MAJOR_GAP = 960;
const MAJOR: ReadonlySet<EventKind> = new Set(['instability', 'breach', 'intruder', 'lockdown']);
const LORE_STATIONS = ['SIGHT-KV', 'SIGHT-HL', 'SIGHT-TR', 'SIGHT-MB'].map((id) => topo.index(id) ?? 0);
const FREQS = ['4.100', '4.625', '6.840', '11.040', '3.188'];
/** Ticks after the welcome mail at which the first transmission is due (about 4 minutes into a first session). */
const FIRST_TRANSMISSION = 960;
/** WARDEN's intruder visit, after its first mail (5 minutes). */
const INTRUDER_DELAY_MS = 5 * 60_000;
const BACKGROUND_MAIL = [360, 900] as const;
/** Least time between WARDEN's letters. */
const WARDEN_GAP_MS = 10 * 60_000;

export function tickWorld(d: Draft, rng: Rng): void {
  tickOps(d, rng);
  tickStory(d, rng);
  tickBackgroundMail(d, rng);
  for (let i = d.world.active.length - 1; i >= 0; i--) {
    const e = d.world.active[i];
    if (!e) continue;
    const next = tickEvent(d, e, rng);
    if (next) d.world.active[i] = next;
    else d.world.active.splice(i, 1);
  }
  if (d.tick >= d.world.nextAt) {
    d.world.nextAt = d.tick + rng.int(240, 720);
    const kind = choose(d, rng);
    if (kind) startEvent(d, rng, kind);
  }
}

// ---------------------------------------------------------------- scheduling

function canStart(d: Draft, kind: EventKind): boolean {
  const w = d.world;
  if (w.active.some((e) => e.kind === kind)) return false;
  if (MAJOR.has(kind) && (w.active.some((e) => e.major) || d.tick - w.lastMajor < MAJOR_GAP)) return false;
  switch (kind) {
    case 'lockdown':
      return d.clearance >= 3 && w.lockdowns === 0;
    case 'intruder':
      return d.clearance >= 2;
    case 'unseal':
      return d.clearance >= 2 && unsealCandidates(d).length > 0;
    case 'anomaly':
      return ANOMALIES.some((a) => !d.flags.includes(`anomaly:${a}`));
    case 'comms':
      return d.world.ops.some((o) => !o.cut && (o.phase === 'STAGING' || o.phase === 'ACTIVE'));
    default:
      return true;
  }
}

const WEIGHTS: readonly (readonly [EventKind, number])[] = [
  ['transmission', 5],
  ['comms', 4],
  ['instability', 2.5],
  ['breach', 2],
  ['unknown-node', 1.5],
  ['unseal', 1],
  ['intruder', 0.6],
  ['lockdown', 0.8],
  ['anomaly', 0.35],
];

function choose(d: Draft, rng: Rng): EventKind | null {
  // Quiet spells are part of the rhythm.
  if (rng.chance(0.3)) return null;
  const ok = WEIGHTS.filter(([k]) => canStart(d, k));
  const total = ok.reduce((a, [, w]) => a + w, 0);
  let r = rng.next() * total;
  for (const [k, w] of ok) {
    r -= w;
    if (r < 0) return k;
  }
  return null;
}

function stamp(d: Draft, text: string): string {
  return `${hms(d.time)} ${text}`;
}

function note(e: ActiveEvent, d: Draft, text: string): ActiveEvent {
  return { ...e, timeline: [...e.timeline, stamp(d, text)] };
}

function reachable(d: Draft, kinds: readonly string[]): number[] {
  const routing = blockedOf(d);
  const tree = treeFrom(topo.core, routing);
  return topo.nodes.filter((n) => kinds.includes(n.kind) && !routing.nodes.has(n.index) && Number.isFinite(tree.cost[n.index] ?? Infinity)).map((n) => n.index);
}

function spawn(d: Draft, name: string): number {
  const def = PROCESSES.findIndex((p) => p.name === name);
  const p = PROCESSES[def];
  if (!p) throw new Error(`no process definition: ${name}`);
  const pid = d.procs.nextPid++;
  d.procs.list.push({ pid, def, name, owner: p.owner, since: d.tick });
  d.procs.cpu.push(0);
  d.procs.mem.push(0);
  return pid;
}

function reap(d: Draft, pid: number | undefined): void {
  if (pid === undefined) return;
  const i = d.procs.list.findIndex((p) => p.pid === pid);
  if (i < 0) return;
  d.procs.list.splice(i, 1);
  d.procs.cpu.splice(i, 1);
  d.procs.mem.splice(i, 1);
}

const alive = (d: Draft, pid: number | undefined) => pid !== undefined && d.procs.list.some((p) => p.pid === pid);
const nodeId = (i: number | undefined) => (i === undefined ? '?' : (topo.nodes[i]?.id ?? '?'));

/** Starts an event. Returns false when nothing suitable could start (no reachable site, for example). */
export function startEvent(d: Draft, rng: Rng, kind: EventKind): boolean {
  const w = d.world;
  const base = { kind, major: MAJOR.has(kind), started: d.tick, startedAt: d.time, timeline: [] as string[] };
  let e: ActiveEvent | null = null;
  const id = w.eventSeq + 1;
  switch (kind) {
    case 'transmission': {
      const live = LORE_STATIONS.filter((s) => reachable(d, ['station']).includes(s));
      if (live.length === 0) return false;
      const node = rng.pick(live);
      const freq = rng.pick(FREQS);
      e = { ...base, id, node, subject: freq, ends: d.tick + rng.int(240, 480), timeline: [stamp(d, `carrier detected at ${nodeId(node)} on ${freq} MHz`)] };
      notify(d, 'warn', `${nodeId(node)}: transmission on ${freq} MHz`, 'netmon', 'XMT');
      appendLog(d, 'sightrecv', `${nodeId(node)} reports carrier on ${freq} MHz; recording`, 'warn');
      break;
    }
    case 'instability': {
      const pid = spawn(d, 'ecc_retry');
      e = { ...base, id, pid, ends: d.tick + rng.int(480, 720), timeline: [stamp(d, 'ecc: bank 5 uncorrectable error rate above threshold'), stamp(d, `ecc_retry started by kernel as pid ${pid}`)] };
      notify(d, 'warn', 'ORRERY-1: memory fault, retry storm on bank 5', 'diag');
      appendLog(d, 'ecc', 'bank 5: uncorrectable error rate above threshold; entering retry', 'crit');
      break;
    }
    case 'breach': {
      const sites = reachable(d, ['relay', 'base']);
      if (sites.length === 0) return false;
      const node = rng.pick(sites);
      const pid = spawn(d, '1nk0');
      const b: ActiveEvent = { ...base, id, node, pid, ends: d.tick + rng.int(600, 960), timeline: [stamp(d, `foreign traffic entering at ${nodeId(node)}`), stamp(d, `process 1nk0 started as pid ${pid}, owner unknown`)] };
      notify(d, 'crit', `BREACH: foreign traffic entering at ${nodeId(node)}`, 'netmap', nodeId(node));
      appendLog(d, 'netd', `foreign traffic at ${nodeId(node)}: no registered source; routing to ORRERY-1`, 'crit');
      appendLog(d, 'axiomd', `breach declared; kill 1nk0 or isolate ${nodeId(node)}`, 'crit');
      const hit = compromiseNear(d, node);
      e = hit.length ? note(b, d, `field teams ordered out: ${hit.join(', ')}`) : b;
      break;
    }
    case 'intruder': {
      e = { ...base, id, subject: 'T-11b', ends: d.tick + rng.int(240, 360), timeline: [stamp(d, 'session T-11b opened on T-11, no credential presented')] };
      notify(d, 'crit', 'second session open on T-11', 'klog');
      appendLog(d, 'login', 'session T-11b opened on T-11 (no credential presented)', 'crit');
      break;
    }
    case 'comms': {
      const candidates = w.ops.filter((o) => !o.cut && (o.phase === 'STAGING' || o.phase === 'ACTIVE'));
      if (candidates.length === 0) return false;
      const op = rng.pick(candidates);
      const links = [...(topo.adj[op.node] ?? [])];
      for (let i = links.length - 1; i > 0; i--) {
        const j = Math.floor(rng.next() * (i + 1));
        [links[i], links[j]] = [links[j] as number, links[i] as number];
      }
      const cut = links.slice(0, Math.min(links.length, 2 + rng.int(0, 1)));
      cutComms(d, rng, op.id);
      e = { ...base, id, node: op.node, op: op.id, links: cut, ends: d.tick + rng.int(240, 480), timeline: [stamp(d, `${cut.length} links at ${nodeId(op.node)} lost carrier`), stamp(d, `${op.codename} out of contact`)] };
      notify(d, 'warn', `${op.codename}: field comms lost near ${nodeId(op.node)}`, 'ops', String(op.id));
      appendLog(d, 'netd', `carrier lost on ${cut.length} links at ${nodeId(op.node)}`, 'warn');
      break;
    }
    case 'lockdown': {
      // Once per session, however it is asked for.
      if (w.lockdowns > 0) return false;
      w.lockdowns += 1;
      e = { ...base, id, ends: d.tick + 360, timeline: [stamp(d, 'AXIOM lockdown declared on ORRERY-1')] };
      notify(d, 'crit', 'LOCKDOWN: AXIOM has suspended all programs; override required', 'terminal');
      appendLog(d, 'axiomd', 'lockdown declared; programs suspended; enter override at T-11', 'crit');
      break;
    }
    case 'unknown-node': {
      const node = topo.nodes.find((n) => n.kind === 'unknown')?.index;
      if (node === undefined) return false;
      e = { ...base, id, node, ends: d.tick + rng.int(480, 960), timeline: [stamp(d, `traffic from ${nodeId(node)}, no commissioning record`)] };
      notify(d, 'warn', `${nodeId(node)}: unregistered node answering on the T-11 key`, 'netmap', nodeId(node));
      appendLog(d, 'netd', `${nodeId(node)} joined the routing table; no record of it`, 'warn');
      break;
    }
    case 'unseal': {
      const docs = unsealCandidates(d);
      if (docs.length === 0) return false;
      const doc = rng.pick(docs);
      addFlag(d, `unsealed:${doc}`);
      e = { ...base, id, subject: doc, ends: d.tick + 4, timeline: [stamp(d, `${doc} released to C${d.clearance} by LEDGER in error`)] };
      notify(d, 'warn', `LEDGER released ${doc} to your clearance`, 'archive', doc);
      appendLog(d, 'ledgerd', `${doc}: release level lowered to C${d.clearance}; reason field empty`, 'warn');
      break;
    }
    case 'anomaly': {
      const left = ANOMALIES.filter((a) => !d.flags.includes(`anomaly:${a}`));
      if (left.length === 0) return false;
      const a = rng.pick(left);
      addFlag(d, `anomaly:${a}`);
      e = { ...base, id, subject: a, ends: d.tick + (a === 'ghost-login' ? 160 : 4), timeline: [] };
      anomaly(d, a);
      break;
    }
  }
  if (!e) return false;
  w.eventSeq = id;
  if (e.major) w.lastMajor = d.tick;
  w.active.push(e);
  return true;
}

function unsealCandidates(d: Draft): string[] {
  return allDocuments()
    .filter((doc) => doc.clearance === d.clearance + 1 && !d.flags.includes(`unsealed:${doc.id}`))
    .map((doc) => doc.id);
}

function anomaly(d: Draft, a: string): void {
  switch (a) {
    case 'echo-self':
      appendLog(d, 'tty', 'T-11: input echoed 11.040 s before keypress; buffer discarded', 'warn');
      break;
    case 'mail-self':
      sendStory(d, 'mail-self');
      break;
    case 'clock-1983':
      appendLog(d, 'clk2', 'secondary reference reports 1983-10-14 02:51:06 Z; sample discarded', 'warn');
      notify(d, 'warn', 'clk2: reference reports 1983-10-14 02:51:06 Z', 'diag');
      break;
    case 'ghost-login':
      appendLog(d, 'login', 'session T-11c opened for REYES (account retired 2026-11-02)', 'warn');
      break;
  }
}

// ---------------------------------------------------------------- progress

function tickEvent(d: Draft, e: ActiveEvent, rng: Rng): ActiveEvent | null {
  const over = d.tick >= e.ends;
  switch (e.kind) {
    case 'transmission': {
      if (!over) return e;
      if (!d.procs.list.some((p) => p.name === 'sightrecv')) {
        notify(d, 'warn', `transmission at ${nodeId(e.node)} ended; not recorded (sightrecv not running)`);
        appendLog(d, 'sightrecv', 'carrier lost; no receiver process to record it', 'warn');
        return null;
      }
      const ic = intercept(d, rng, e);
      notify(d, 'info', `${ic.id} filed from ${ic.station}, ${ic.encoding === 'plain' ? 'plain text' : `encoded (${ic.encoding})`}`, 'archive', ic.id);
      appendLog(d, 'sightrecv', `carrier lost after ${Math.round(((d.tick - e.started) * TICK_MS) / 1000)} s; ${ic.id} filed`);
      addFlag(d, 'story:xmt');
      return null;
    }
    case 'instability': {
      if (!alive(d, e.pid)) {
        appendLog(d, 'ecc', 'retry loop stopped; bank 5 mapped out', 'warn');
        fileIncident(d, note(e, d, `ecc_retry terminated by ${d.operator}`), `Resolved by operator ${d.operator}. Bank 5 mapped out pending replacement.`);
        notify(d, 'info', 'ORRERY-1: memory fault contained');
        return null;
      }
      d.integrity = Math.max(0, d.integrity - 0.018);
      if (rng.chance(1 / 24)) appendLog(d, 'ecc', `bank 5: retry ${rng.int(1000, 99999)} failed at 0x${rng.int(0, 0xfffffff).toString(16).padStart(7, '0')}`, 'warn');
      if (!over) return e;
      reap(d, e.pid);
      appendLog(d, 'ecc', 'retry budget exhausted; bank 5 mapped out by kernel', 'warn');
      fileIncident(d, note(e, d, `retry budget exhausted; integrity ${d.integrity.toFixed(1)}%`), 'Ran its course. Integrity loss recorded against T-11 shift.');
      return null;
    }
    case 'breach': {
      const isolated = e.node !== undefined && isolatedSet(d.flags).has(e.node);
      if (isolated || !alive(d, e.pid)) {
        reap(d, e.pid);
        const how = isolated ? `${nodeId(e.node)} isolated by ${d.operator}` : `1nk0 terminated by ${d.operator}`;
        appendLog(d, 'axiomd', `breach contained: ${how}`, 'warn');
        addFlag(d, 'contained:breach');
        notify(d, 'info', `breach contained: ${how}`);
        fileIncident(d, note(e, d, how), `Contained by operator ${d.operator}. Origin not established.`, 2);
        return null;
      }
      d.integrity = Math.max(0, d.integrity - 0.012);
      if (rng.chance(1 / 40)) appendLog(d, 'netd', `foreign frames at ${nodeId(e.node)}: ${rng.int(40, 900)} in last interval`, 'crit');
      if (!over) return e;
      reap(d, e.pid);
      addFlag(d, 'breach:uncontained');
      appendLog(d, 'axiomd', `foreign traffic at ${nodeId(e.node)} stopped by itself; nothing was contained`, 'crit');
      fileIncident(d, note(e, d, 'foreign traffic ceased without intervention'), 'Not contained. The traffic stopped when it chose to. Integrity loss recorded.', 2);
      return null;
    }
    case 'intruder': {
      if (!over) {
        if (rng.chance(1 / 60)) appendLog(d, 'tty', `T-11b: ${rng.pick(['date', 'clk2 -q', 'cat /proc/clk2', 'who'])}`, 'warn');
        return e;
      }
      appendLog(d, 'login', 'session T-11b closed', 'warn');
      fileIncident(d, note(e, d, 'session T-11b closed by its owner'), 'No credential, no origin. AXIOM is reviewing T-11.', 2);
      if (storyTime(d.flags, 'warden0') !== undefined) sendStory(d, 'warden2');
      addFlag(d, 'story:intruder');
      return null;
    }
    case 'comms': {
      if (!over) return e;
      restoreComms(d, e.op ?? -1, (d.tick - e.started) * TICK_MS);
      appendLog(d, 'netd', `carrier restored at ${nodeId(e.node)}`);
      notify(d, 'info', `field comms restored near ${nodeId(e.node)}`);
      return null;
    }
    case 'lockdown': {
      if (!over) return e;
      d.integrity = Math.max(0, d.integrity - 4);
      addFlag(d, 'lockdown:expired');
      appendLog(d, 'axiomd', 'lockdown lifted after review; no override was entered', 'warn');
      fileIncident(d, note(e, d, 'lockdown expired without override'), 'Lifted by AXIOM after review. Operator did not enter an override.', 3);
      return null;
    }
    case 'unknown-node': {
      if (!over) return e;
      appendLog(d, 'netd', `${nodeId(e.node)} left the routing table`);
      notify(d, 'info', `${nodeId(e.node)} stopped answering`);
      return null;
    }
    case 'unseal':
    case 'anomaly':
      return over ? null : e;
  }
}

/** Enters an override code at T-11. Returns whether a lockdown was lifted. */
export function enterOverride(d: Draft, code: string): boolean {
  const i = d.world.active.findIndex((e) => e.kind === 'lockdown');
  const e = d.world.active[i];
  if (!e) {
    appendLog(d, 'axiomd', 'override entered with no lockdown in effect; recorded', 'warn');
    return false;
  }
  if (code.trim().toUpperCase() !== overrideCode(d.seed)) {
    appendLog(d, 'axiomd', 'override rejected', 'crit');
    d.world.active[i] = note(e, d, 'override rejected');
    return false;
  }
  d.world.active.splice(i, 1);
  addFlag(d, 'lockdown:override');
  appendLog(d, 'axiomd', `lockdown lifted by override from T-11 (${d.operator})`, 'warn');
  notify(d, 'info', 'lockdown lifted by override');
  fileIncident(d, note(e, d, `override accepted from T-11 (${d.operator})`), `Lifted by override from T-11. AXIOM would like to know where ${d.operator} found the code.`, 3);
  return true;
}

// ---------------------------------------------------------------- intercepts

const ROT13 = (s: string) => s.replace(/[A-Z]/gi, (c) => String.fromCharCode(((c.toUpperCase().charCodeAt(0) - 65 + 13) % 26) + 65));
const MORSE: Readonly<Record<string, string>> = {
  A: '.-', B: '-...', C: '-.-.', D: '-..', E: '.', F: '..-.', G: '--.', H: '....', I: '..', J: '.---', K: '-.-', L: '.-..', M: '--',
  N: '-.', O: '---', P: '.--.', Q: '--.-', R: '.-.', S: '...', T: '-', U: '..-', V: '...-', W: '.--', X: '-..-', Y: '-.--', Z: '--..',
  '0': '-----', '1': '.----', '2': '..---', '3': '...--', '4': '....-', '5': '.....', '6': '-....', '7': '--...', '8': '---..', '9': '----.',
  '.': '.-.-.-', ',': '--..--', ':': '---...', '-': '-....-',
};

export function encode(text: string, enc: Encoding): string {
  switch (enc) {
    case 'plain':
      return text;
    case 'rot13':
      return ROT13(text);
    case 'base64':
      return btoa(text);
    case 'morse':
      return text
        .toUpperCase()
        .split(' ')
        .map((w) => [...w].map((c) => MORSE[c] ?? '').filter(Boolean).join(' '))
        .filter(Boolean)
        .join(' / ');
  }
}

function intercept(d: Draft, rng: Rng, e: ActiveEvent): Intercept {
  const w = d.world;
  w.intSeq += 1;
  const first = !d.flags.includes('story:xmt');
  const encs: readonly Encoding[] = d.clearance >= 2 ? ['plain', 'rot13', 'base64', 'morse'] : ['plain', 'rot13'];
  const encoding: Encoding = first ? 'plain' : rng.pick(encs);
  // The override fragment is heard only by someone who could use it.
  const pool = INTERCEPT_TEXTS.filter((t) => d.clearance >= 3 || !t.includes('{code}'));
  // The first carrier a GRAPHITE operator hears carries the override fragment.
  const auth = d.clearance >= 3 && !d.flags.includes('story:authcode');
  if (auth) addFlag(d, 'story:authcode');
  const text = auth ? INTERCEPT_TEXTS.find((t) => t.includes('{code}')) : undefined;
  const plain = (text ?? (first ? (INTERCEPT_TEXTS[0] ?? '') : rng.pick(pool))).replaceAll('{code}', overrideCode(d.seed)).replaceAll('{station}', nodeId(e.node));
  const ic: Intercept = { id: caseNumber('INT', d.seed, w.intSeq, d.time), time: d.time, station: nodeId(e.node), freq: e.subject ?? '4.100', encoding, text: encode(plain, encoding) };
  w.intercepts.push(ic);
  return ic;
}

// ---------------------------------------------------------------- story and mail

function tickStory(d: Draft, rng: Rng): void {
  if (d.tick <= 0) return;
  const flags = d.flags;
  if (storyTime(flags, 'welcome') === undefined && d.tick >= 20) sendStory(d, 'welcome');
  // The first transmission arrives about four minutes into the first session, whatever the scheduler is doing.
  if (!flags.includes('story:xmt') && d.tick >= FIRST_TRANSMISSION && !d.world.active.some((e) => e.kind === 'transmission')) {
    if (startEvent(d, rng, 'transmission')) appendLog(d, 'sightrecv', 'priority: first carrier of this shift', 'warn');
  }
  if (d.clearance >= 2 && storyTime(flags, 'warden0') === undefined && d.tick % 120 === 0) sendStory(d, 'warden0');
  const w0 = storyTime(flags, 'warden0');
  if (w0 !== undefined && !flags.includes('story:intruder') && d.time >= w0 + INTRUDER_DELAY_MS && canStart(d, 'intruder')) startEvent(d, rng, 'intruder');
  // WARDEN writes rarely: each later letter waits for the last to be read, and for time to pass.
  if (w0 !== undefined && storyTime(flags, 'warden1') === undefined && flags.includes('read:mail:warden0') && d.time >= w0 + WARDEN_GAP_MS && d.tick >= 240) sendStory(d, 'warden1');
  // GRAPHITE beats: a carrier with the override fragment, then a breach to contain.
  if (d.clearance >= 3 && !flags.includes('story:authcode') && d.tick >= 720 && d.tick % 120 === 0 && canStart(d, 'transmission')) startEvent(d, rng, 'transmission');
  if (d.clearance >= 3 && !flags.includes('contained:breach') && d.tick >= 960 && d.tick % 240 === 0 && canStart(d, 'breach')) startEvent(d, rng, 'breach');
  const w2 = storyTime(flags, 'warden2');
  if (w2 !== undefined && storyTime(flags, 'warden3') === undefined && flags.includes('read:mail:warden2') && d.time >= w2 + WARDEN_GAP_MS && d.net.prcCount >= 3) sendStory(d, 'warden3');
}

function tickBackgroundMail(d: Draft, rng: Rng): void {
  const w = d.world;
  if (w.staffNext >= STAFF_MAIL.length) return;
  // First background mail arrives a little after the welcome; then every few minutes.
  if (d.tick < 120 || !rng.chance(1 / (BACKGROUND_MAIL[0] + (BACKGROUND_MAIL[1] - BACKGROUND_MAIL[0]) / 2))) return;
  const order = staffOrder(d.seed, d.session);
  const m = STAFF_MAIL[order[w.staffNext] ?? 0];
  w.staffNext += 1;
  if (!m) return;
  deliver(d, { from: m.from, to: m.to, subject: m.subject, body: m.body, kind: m.to === 'all' ? 'notice' : 'staff', direct: m.to === 'all' }, m.to !== 'all');
}
