import { puzzleById } from '../../content/puzzles';
import type { Draft } from '../draft';
import { addFlag, appendLog } from '../draft';
import type { Attempt } from '../puzzles';
import { check } from '../puzzles';
import type { Mail } from '../types';
import { deliver, notify, sendStory, storyTime } from './world';

/**
 * The deeper story: puzzles solved in the workbench, replies to WARDEN, and LACUNA.
 * Each leaves a permanent flag, because these are the decisions the Office remembers.
 */

/** Extra review ticks per hint taken: AXIOM takes longer over an operator who needed help. */
export const HINT_REVIEW_TICKS = 40;
/** Time between answering WARDEN and its reply. */
const WARDEN_REPLY_MS = 15_000;

export function solvePuzzle(d: Draft, id: string, attempt: Attempt): boolean {
  const p = puzzleById(id);
  if (!p || d.flags.includes(`solved:${id}`)) return false;
  if (p.clearance > d.clearance) {
    appendLog(d, 'axiomd', `decrypt refused: ${d.operator} -> ${p.file}, requires C${p.clearance}`, 'warn');
    addFlag(d, `denied:decrypt:${id}`);
    return false;
  }
  if (!check(p, attempt)) {
    appendLog(d, 'cryptd', `${p.file}: candidate rejected`);
    return false;
  }
  addFlag(d, `solved:${id}`);
  appendLog(d, 'cryptd', `${p.file}: plaintext recovered by ${d.operator}`, 'warn');
  notify(d, 'info', `decrypted: ${p.title}`, 'decrypt', id);
  return true;
}

export function takeHint(d: Draft, id: string): number {
  const p = puzzleById(id);
  if (!p || p.clearance > d.clearance) return 0;
  const n = d.flags.includes(`hint:${id}:1`) ? 2 : 1;
  if (d.flags.includes(`hint:${id}:2`)) return 2;
  addFlag(d, `hint:${id}:${n}`);
  appendLog(d, 'axiomd', `hint ${n} issued to ${d.operator} for ${p.file}; noted for review`);
  return n;
}

export function hintCount(flags: readonly string[]): number {
  return flags.filter((f) => f.startsWith('hint:')).length;
}

/** Cap on a reply's length; the terminal's message buffer is small. */
export const REPLY_MAX = 600;

/** Keeps a copy of the operator's reply in the sent folder. */
function keepSent(d: Draft, m: Mail, text: string, to: string): void {
  const sent = deliver(d, { from: d.operator.toLowerCase(), to, subject: m.subject.startsWith('Re: ') ? m.subject : `Re: ${m.subject}`, body: text, kind: 'sent', direct: false }, true);
  d.world.read.push(sent.id);
  addFlag(d, `replied:${m.id}`);
}

export function reply(d: Draft, id: string, text: string): 'warden' | 'filed' | 'refused' {
  const m = d.world.mail.find((x) => x.id === id);
  const body = text.replace(/\r/g, '').trim().slice(0, REPLY_MAX);
  if (!m || !body || m.kind === 'sent') return 'refused';
  if (m.kind !== 'warden') {
    keepSent(d, m, body, m.from);
    appendLog(d, 'maild', `reply from ${d.operator} filed for ${m.from}; no response expected`);
    return 'filed';
  }
  if (d.clearance < 4) {
    appendLog(d, 'maild', `reply from ${d.operator} undeliverable: sender has no route`, 'warn');
    return 'refused';
  }
  keepSent(d, m, body, 'UNREG-0');
  if (d.flags.includes('reply:warden')) {
    appendLog(d, 'maild', `reply from ${d.operator} delivered to UNREG-0; no acknowledgement`);
    return 'filed';
  }
  addFlag(d, 'reply:warden');
  addFlag(d, `reply:warden@${d.time + WARDEN_REPLY_MS}`);
  appendLog(d, 'maild', `reply from ${d.operator} delivered to UNREG-0 via the T-11 channel key`, 'warn');
  return 'warden';
}

/** WARDEN's answer arrives a little after the operator's reply. Called every tick. */
export function tickReplies(d: Draft): void {
  if (!d.flags.includes('reply:warden') || storyTime(d.flags, 'warden4') !== undefined) return;
  const due = d.flags.find((f) => f.startsWith('reply:warden@'));
  const at = due ? Number(due.slice('reply:warden@'.length)) : 0;
  if (d.time >= at) sendStory(d, 'warden4');
}

/** The one oldest open lacuna the operator's precursor closes. */
export const OLDEST_LACUNA = 'PRC-1986-0007';

export function sendPrecursor(d: Draft, text: string): boolean {
  if (d.clearance < 5 || d.flags.includes('lacuna:sent')) return false;
  const clean = text
    .toUpperCase()
    .replace(/[^A-Z0-9 .,?'-]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80);
  if (!clean) return false;
  addFlag(d, 'lacuna:sent');
  addFlag(d, `lacuna:at:${d.time}`);
  addFlag(d, `lacuna:msg:${clean}`);
  appendLog(d, 'lacuna', `precursor composed at T-11; register ${OLDEST_LACUNA} matched; lacuna closed`, 'warn');
  appendLog(d, 'clk2', 'secondary reference agrees with master. first time since installation.', 'warn');
  return true;
}

export function lacunaMessage(flags: readonly string[]): string | null {
  const f = flags.find((x) => x.startsWith('lacuna:msg:'));
  return f ? f.slice('lacuna:msg:'.length) : null;
}

export function lacunaTime(flags: readonly string[]): number | null {
  const f = flags.find((x) => x.startsWith('lacuna:at:'));
  return f ? Number(f.slice('lacuna:at:'.length)) : null;
}
