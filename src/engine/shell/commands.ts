import type { FsContext, FsDir, FsNode } from '../../content/types';
import type { ArchiveScope } from '../archive';
import { getDocument, plainText, readLevel, renderBody, search } from '../archive';
import { standing } from '../clearance';
import { PUZZLES, puzzleById, puzzleForFile } from '../../content/puzzles';
import type { Attempt } from '../puzzles';
import { check, checksumBlocks, rotorCipher, substitutionCipher, vigenere } from '../puzzles';
import { fnv1a } from '../rng';
import type { ClearanceLevel } from '../types';
import { CLEARANCE_NAMES, CORE_COUNT, MEM_TOTAL_MIB, TICK_MS } from '../types';
import { normalize, tilde } from '../vfs';
import { NET_COMMANDS } from './netcommands';
import { STORY_COMMANDS } from './storycommands';
import { WORLD_COMMANDS } from './worldcommands';
import { splitFlags } from './parser';
import type { Command, Io, ShellEnv } from './types';

const pad2 = (n: number) => n.toString().padStart(2, '0');
function utc(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())} ${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`;
}
function elapsed(ms: number): string {
  const s = Math.floor(ms / 1000);
  return `${Math.floor(s / 3600)}h ${pad2(Math.floor((s % 3600) / 60))}m ${pad2(s % 60)}s`;
}
const lvl = (n: number) => `C${n} ${CLEARANCE_NAMES[n as ClearanceLevel]}`;

export function fsContext(env: ShellEnv): FsContext {
  const s = env.state;
  return { operator: s.operator, home: env.vfs.home, session: s.session, firstContact: s.firstContact, time: s.time, clearance: s.clearance, flags: s.flags };
}

export function archiveScope(env: ShellEnv): ArchiveScope {
  return { world: env.state.world, flags: env.state.flags, self: { operator: env.state.operator, firstContact: env.state.firstContact } };
}

/** Deterministic damage for corrupted files: the same file always breaks the same way. */
export function corrupt(text: string, seed: string): string {
  const glyphs = '\u2591\u2592\u2593\u2588\u00b7\u00a4#%@?';
  const h = fnv1a(seed);
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const c = text[i] as string;
    const r = ((Math.imul(h ^ i, 0x9e3779b1) >>> 0) % 1000) / 1000;
    out += c !== '\n' && r < 0.07 ? glyphs[(i + h) % glyphs.length] : c;
  }
  return out;
}

function denied(io: Io, cmd: string, target: string, need: number, flagTarget: string): void {
  io.err(`${cmd}: ${target}: permission denied (requires ${lvl(need)})`);
  io.out('attempt recorded by axiomd', 'dim');
  io.intent({ type: 'access/denied', target: flagTarget });
}

/** Prints an archive document in terminal form and records the reading. */
function printDocument(id: string, env: ShellEnv, io: Io): boolean {
  const doc = getDocument(id, archiveScope(env));
  if (!doc) {
    io.err(`archive: no case ${id.toUpperCase()}`);
    return false;
  }
  const body = renderBody(doc, readLevel(doc, env.state.clearance, env.state.flags), env.state.flags);
  const banner = `${lvl(doc.clearance)} // ${doc.dept} // ${doc.caveat}`;
  io.out(banner, 'hi');
  io.out(`${doc.id}   ${doc.title.toUpperCase()}`, 'hi');
  io.out(`filed ${doc.date}   type ${doc.type}   refs ${doc.refs.join(' ') || 'none'}`, 'dim');
  io.out('');
  if (!body) {
    denied(io, 'archive', doc.id, doc.clearance, doc.id);
    return false;
  }
  for (const line of plainText(body)) {
    io.out(line);
    io.out('');
  }
  io.out(banner, 'hi');
  io.intent({ type: 'flag', flag: `doc:${doc.id}` });
  return true;
}

function resolveDir(env: ShellEnv, path: string): { ok: true; dir: FsDir; path: string } | { ok: false; msg: string; need?: number; path: string } {
  const abs = normalize(path, env.cwd, env.vfs.home);
  const r = env.vfs.lookup(abs, env.state.clearance, env.state.flags);
  if (!r.ok) {
    if (r.error === 'denied') return { ok: false, msg: 'permission denied', need: r.need ?? 1, path: r.path };
    return { ok: false, msg: r.error === 'notdir' ? 'not a directory' : 'no such file or directory', path: abs };
  }
  if (r.node.kind !== 'dir') return { ok: false, msg: 'not a directory', path: abs };
  if ((r.node.clearance ?? 1) > env.state.clearance) return { ok: false, msg: 'permission denied', need: r.node.clearance ?? 1, path: abs };
  return { ok: true, dir: r.node, path: abs };
}

function listing(env: ShellEnv, io: Io, args: readonly string[], cmd: string): void {
  const { flags, rest } = splitFlags(args);
  const target = rest[0] ?? '.';
  const abs = normalize(target, env.cwd, env.vfs.home);
  const look = env.vfs.lookup(abs, env.state.clearance, env.state.flags);
  if (look.ok && look.node.kind === 'file') {
    io.out(look.node.name);
    return;
  }
  const r = resolveDir(env, target);
  if (!r.ok) {
    if (r.need) denied(io, cmd, tilde(r.path, env.vfs.home), r.need, `fs:${r.path}`);
    else io.err(`${cmd}: ${target}: ${r.msg}`);
    return;
  }
  const all = flags.has('a');
  const entries = env.vfs.list(r.dir, all, env.state.flags);
  if (all) io.intent({ type: 'flag', flag: `ls-a:${tilde(r.path, env.vfs.home)}` });
  if (entries.length === 0) {
    io.out(all ? '(empty)' : '(empty; hidden entries are not shown)', 'dim');
    return;
  }
  const locked = (n: FsNode) => (n.clearance ?? 1) > env.state.clearance;
  if (flags.has('l')) {
    io.out(`total ${entries.length}`, 'dim');
    for (const e of entries) {
      const kind = e.kind === 'dir' ? 'd' : e.corrupted ? '!' : '-';
      const c = `C${e.clearance ?? 1}`;
      const mtime = (e.mtime === 'now' ? utc(env.state.time).slice(0, 10) : (e.mtime ?? '1983-11-07')).padEnd(10);
      const name = e.kind === 'dir' ? `${e.name}/` : e.name;
      io.out(`${kind}${locked(e) ? '---' : 'r-x'}  ${c}  ${mtime}  ${name}`, locked(e) ? 'dim' : 'normal');
    }
    return;
  }
  const names = entries.map((e) => (e.kind === 'dir' ? `${e.name}/` : e.name));
  const width = Math.max(...names.map((n) => n.length)) + 2;
  const perRow = Math.max(1, Math.floor(72 / width));
  for (let i = 0; i < names.length; i += perRow) io.out(names.slice(i, i + perRow).map((n) => n.padEnd(width)).join('').trimEnd());
  const sealed = entries.filter(locked).length;
  if (sealed > 0) io.out(`${sealed} sealed above your clearance`, 'dim');
}

/** Enciphered files print as stored, or as plaintext once solved. */
function printPuzzle(id: string, env: ShellEnv, io: Io): void {
  const p = puzzleById(id);
  if (!p) return;
  const solved = env.state.flags.includes(`solved:${p.id}`);
  if (solved && p.kind !== 'signal') {
    io.out(`-- decrypted copy (${p.kind}) --`, 'dim');
    for (const line of wrap(p.plain, Math.min(76, (env.cols ?? 80) - 2))) io.out(line);
    return;
  }
  switch (p.kind) {
    case 'substitution':
      for (const line of wrap(substitutionCipher(p), Math.min(76, (env.cols ?? 80) - 2))) io.out(line, 'hi');
      break;
    case 'rotor':
      for (const line of wrap(rotorCipher(p), Math.min(76, (env.cols ?? 80) - 2))) io.out(line, 'hi');
      break;
    case 'vigenere':
      for (const line of wrap(vigenere(p.plain, p.key), Math.min(76, (env.cols ?? 80) - 2))) io.out(line, 'hi');
      break;
    case 'signal':
      io.out(solved ? `capture decoded: ${p.answer}` : 'raw capture: 1 channel, unsigned samples. not printable.', 'dim');
      break;
    case 'checksum':
      checksumBlocks(p).forEach((b, i) => {
        const hex = b.bytes.map((x) => x.toString(16).padStart(2, '0')).join(' ');
        io.out(`${(i * 16).toString(16).padStart(4, '0')}  ${hex}  | ${b.sum.toString(16).padStart(2, '0')}`, 'dim');
      });
      io.out('16-byte blocks, checksum after the bar. the dump does not load.', 'warn');
      break;
  }
  io.out(`decrypt ${p.file}`, 'dim');
}

function wrap(text: string, width: number): string[] {
  const out: string[] = [];
  let line = '';
  for (const w of text.split(' ')) {
    if (line && line.length + 1 + w.length > width) {
      out.push(line);
      line = w;
    } else line = line ? `${line} ${w}` : w;
  }
  if (line) out.push(line);
  return out;
}

const BASE_COMMANDS: readonly Command[] = [
  {
    name: 'help',
    usage: 'help [command]',
    summary: 'list commands, or describe one',
    completes: 'command',
    run(args, env, io) {
      const visible = COMMANDS.filter((c) => !c.secret);
      const name = args[0];
      if (name) {
        const c = COMMANDS.find((x) => x.name === name && (!x.secret || env.state.flags.includes(`cmd:${x.name}`)));
        if (!c) return io.err(`help: no entry for ${name}`);
        io.out(`usage: ${c.usage}`, 'hi');
        io.out(c.summary);
        if (c.detail) for (const l of c.detail.split('\n')) io.out(l, 'dim');
        if ((c.minClearance ?? 1) > env.state.clearance) io.out(`restricted: requires ${lvl(c.minClearance ?? 1)}`, 'warn');
        return;
      }
      const allowed = visible.filter((c) => (c.minClearance ?? 1) <= env.state.clearance);
      io.out(`commands available at ${lvl(env.state.clearance)}:`, 'hi');
      for (const c of allowed) io.out(`  ${c.usage.padEnd(30)} ${c.summary}`);
      const restricted = visible.length - allowed.length;
      if (restricted > 0) io.out(`${restricted} further commands are restricted above your clearance.`, 'dim');
    },
  },
  {
    name: 'man',
    usage: 'man <command>',
    summary: 'manual pages (withdrawn)',
    completes: 'command',
    run(args, env, io) {
      io.out('man: manual pages withdrawn 1994-07-01 (memo 94-07). showing help.', 'dim');
      COMMANDS[0]?.run(args, env, io);
    },
  },
  {
    name: 'status',
    usage: 'status',
    summary: 'mainframe status summary',
    run(_args, env, io) {
      const s = env.state;
      const load = s.cpuHistory.at(-1) ?? 0;
      io.out(`ORRERY-1 status at ${utc(s.time)} Z`, 'hi');
      io.out(`  integrity   ${s.integrity.toFixed(2).padStart(6)}%   ${s.integrity >= 90 ? 'nominal' : s.integrity >= 60 ? 'degraded' : 'CRITICAL'}`, s.integrity < 60 ? 'crit' : 'normal');
      io.out(`  load        ${(load * 100).toFixed(1).padStart(6)}%   ${CORE_COUNT} cores`);
      io.out(`  memory      ${(s.memUsedMiB / 1024).toFixed(1).padStart(6)} / ${MEM_TOTAL_MIB / 1024} GiB`);
      io.out(`  link        T-11 <-> ORRERY-1, encrypted, up ${elapsed(Math.max(0, s.tick) * TICK_MS)}`);
      io.out(
        `  review      ${s.review ? `${lvl(s.review.level)} in progress, ${Math.max(0, Math.ceil(((s.review.due - s.tick) * TICK_MS) / 1000))} s` : 'none pending'}`,
      );
      const dark = s.net.nodeStatus.filter((x) => x === 'down' || x === 'unreachable').length;
      io.out(`  network     ${s.net.totalMbps.toFixed(1).padStart(6)}    Mbit/s, ${s.net.nodeStatus.length} nodes, ${dark} dark${s.net.maint ? ', 1 in maintenance' : ''}`, dark > 0 ? 'warn' : 'normal');
      io.out(`  processes   ${String(s.procs.list.length).padStart(6)}    ${s.procs.respawn.length ? `${s.procs.respawn.length} awaiting watchdog restart` : 'all services running'}`, s.procs.respawn.length ? 'warn' : 'normal');
      const open = s.world.active.filter((e) => e.major).length;
      const filed = s.world.incidents.filter((i) => i.opened >= s.time - Math.max(0, s.tick) * TICK_MS).length;
      io.out(`  incidents   ${String(open).padStart(6)}    open, ${filed} filed this session`, open > 0 ? 'crit' : 'normal');
      const unread = s.world.mail.filter((m) => m.direct && !s.world.read.includes(m.id)).length;
      if (unread > 0) io.out(`  mail        ${String(unread).padStart(6)}    unread; run 'mail'`, 'hi');
    },
  },
  {
    name: 'whoami',
    usage: 'whoami',
    summary: 'your operator identity',
    run(_args, env, io) {
      const s = env.state;
      io.out(s.operator, 'hi');
      io.out(`  clearance   ${lvl(s.clearance)}`);
      io.out(`  terminal    T-11, sublevel B4, rack 11`);
      io.out(`  session     ${s.session.toString().padStart(3, '0')}`);
      io.out(`  enrolled    ${utc(s.firstContact)} Z`);
      io.out(`  previous    REYES, M. (LEDGER), released 2026-11-02`, 'dim');
    },
  },
  {
    name: 'ls',
    usage: 'ls [-a] [-l] [path]',
    summary: 'list a directory',
    detail: '-a  include hidden entries\n-l  long form: type, access, clearance, date',
    completes: 'path',
    run(args, env, io) {
      listing(env, io, args, 'ls');
    },
  },
  {
    name: 'dir',
    usage: 'dir [path]',
    summary: 'list a directory (deprecated)',
    completes: 'path',
    run(args, env, io) {
      io.out('dir: deprecated 1994-02-11, use ls', 'dim');
      listing(env, io, args, 'dir');
    },
  },
  {
    name: 'cd',
    usage: 'cd [path]',
    summary: 'change directory',
    completes: 'dir',
    run(args, env, io) {
      const target = args[0] ?? '~';
      const r = resolveDir(env, target);
      if (!r.ok) {
        if (r.need) denied(io, 'cd', tilde(r.path, env.vfs.home), r.need, `fs:${r.path}`);
        else io.err(`cd: ${target}: ${r.msg}`);
        return;
      }
      io.cd(r.path);
    },
  },
  {
    name: 'pwd',
    usage: 'pwd',
    summary: 'print working directory',
    run(_args, env, io) {
      io.out(env.cwd);
    },
  },
  {
    name: 'cat',
    usage: 'cat <file>',
    summary: 'print a file',
    completes: 'path',
    run(args, env, io) {
      if (args.length === 0) return io.err('cat: missing file operand');
      for (const target of args) {
        const abs = normalize(target, env.cwd, env.vfs.home);
        const r = env.vfs.lookup(abs, env.state.clearance, env.state.flags);
        if (!r.ok) {
          if (r.error === 'denied') denied(io, 'cat', tilde(r.path, env.vfs.home), r.need ?? 1, `fs:${r.path}`);
          else io.err(`cat: ${target}: no such file or directory`);
          continue;
        }
        const node = r.node;
        if (node.kind === 'dir') {
          io.err(`cat: ${target}: is a directory`);
          continue;
        }
        if ((node.clearance ?? 1) > env.state.clearance) {
          denied(io, 'cat', tilde(abs, env.vfs.home), node.clearance ?? 1, `fs:${abs}`);
          continue;
        }
        if (node.binary) {
          io.err(`cat: ${target}: binary executable (run it by name)`);
          continue;
        }
        const text = env.vfs.read(node, fsContext(env));
        if (text.startsWith('@doc:')) {
          printDocument(text.slice(5), env, io);
        } else if (text.startsWith('@puzzle:')) {
          printPuzzle(text.slice(8), env, io);
        } else {
          const shown = node.corrupted ? corrupt(text, abs) : text;
          for (const line of shown.split('\n')) io.out(line, node.corrupted ? 'dim' : 'normal');
          if (node.corrupted) io.out(`cat: ${target}: ${Math.round(text.length * 0.07)} bytes failed parity`, 'warn');
        }
        io.intent({ type: 'flag', flag: `read:${tilde(abs, env.vfs.home)}` });
      }
    },
  },
  {
    name: 'clear',
    usage: 'clear',
    summary: 'clear the screen (also Ctrl+L)',
    run(_args, _env, io) {
      io.effect({ type: 'clear' });
    },
  },
  {
    name: 'history',
    usage: 'history',
    summary: 'your command history',
    run(_args, env, io) {
      const h = env.history.slice(-40);
      const base = env.history.length - h.length;
      h.forEach((c, i) => io.out(`${(base + i + 1).toString().padStart(4)}  ${c}`));
    },
  },
  {
    name: 'echo',
    usage: 'echo <words>',
    summary: 'print words',
    run(args, _env, io) {
      io.out(args.join(' '));
    },
  },
  {
    name: 'date',
    usage: 'date',
    summary: 'system date and time',
    detail: 'Reports the master clock. The secondary reference is discarded.',
    run(args, env, io) {
      const { flags } = splitFlags(args);
      if (flags.has('clk2')) {
        io.out(`${utc(env.state.time + 11040)} Z  (clk2, unverified)`, 'warn');
        io.intent({ type: 'flag', flag: 'secret:clk2' });
        return;
      }
      io.out(`${utc(env.state.time)} Z  (master)`);
    },
  },
  {
    name: 'uptime',
    usage: 'uptime',
    summary: 'link and host uptime',
    run(_args, env, io) {
      const host = env.state.time - Date.UTC(2019, 3, 30, 1, 0, 0);
      io.out(`link ${elapsed(Math.max(0, env.state.tick) * TICK_MS)}, host up ${Math.floor(host / 86_400_000)} days since refit, load ${((env.state.cpuHistory.at(-1) ?? 0) * 100).toFixed(0)}%`);
    },
  },
  {
    name: 'sysinfo',
    usage: 'sysinfo',
    summary: 'hardware inventory',
    run(_args, env, io) {
      const s = env.state;
      const bar = (v: number, w: number) => `[${'#'.repeat(Math.round(v * w)).padEnd(w, '.')}]`;
      const load = s.cpuHistory.at(-1) ?? 0;
      const mem = s.memUsedMiB / MEM_TOTAL_MIB;
      const pct = (v: number) => `${(v * 100).toFixed(0).padStart(3)}%`;
      const L = 40;
      const R = 28;
      const edge = (title: string, w: number) => {
        const t = ` ${title} `;
        const left = Math.floor((w - t.length) / 2);
        return `+${'-'.repeat(left)}${t}${'-'.repeat(w - left - t.length)}+`;
      };
      const racks: readonly [string, readonly string[]][] = [
        ['RACK 11', ['CPU   16 x ARGUS-Q4 @ 3.2 GHz', `      ${bar(load, 20)} ${pct(load)}`, 'CLK   hydrogen maser (master)', '      clk2 secondary   [DISCARD]']],
        ['RACK 12', ['MEM   8 banks x 8 GiB ECC', `      ${bar(mem, 12)} ${pct(mem)}`, 'DISK  14 x 2 TB mirrored', 'TAPE  3 drives, 1 retained']],
        ['RACK 13', ['LINK  T-01..T-14   crypt: Q4 channel', `INTEG ${s.integrity.toFixed(2)}%`]],
        ['RACK 14', ['ARCHIVE  /ledger', 'REGISTER sealed above C2']],
      ];
      const cell = (text: string, w: number) => `| ${text.padEnd(w - 2)} |`;
      const lines: string[] = [];
      if ((env.cols ?? 80) >= 74) {
        lines.push('ORRERY-1   ORRERY/K 7.3.1-q4   commissioned 1983-11-07, refit 2019-04-30');
        const rule = `+${'-'.repeat(L)}+  +${'-'.repeat(R)}+`;
        for (let i = 0; i < racks.length; i += 2) {
          const left = racks[i];
          const right = racks[i + 1];
          if (!left || !right) break;
          const [ta, a] = left;
          const [tb, b] = right;
          lines.push(`${edge(ta, L)}  ${edge(tb, R)}`);
          for (let j = 0; j < a.length; j++) lines.push(`${cell(a[j] ?? '', L)}  ${cell(b[j] ?? '', R)}`);
          lines.push(rule);
        }
      } else {
        // Narrow console: one rack per box, stacked.
        lines.push('ORRERY-1   ORRERY/K 7.3.1-q4', 'commissioned 1983-11-07, refit 2019-04-30');
        for (const [t, rows] of racks) {
          lines.push(edge(t, L));
          for (const r of rows) lines.push(cell(r, L));
        }
        lines.push(`+${'-'.repeat(L)}+`);
      }
      lines.forEach((l, i) => io.out(l, i === 0 ? 'hi' : 'normal'));
    },
  },
  {
    name: 'clearance',
    usage: 'clearance [request]',
    summary: 'your standing, or request review',
    run(args, env, io) {
      const s = env.state;
      const st = standing(s.clearance, s.flags);
      if (args[0] === 'request') {
        if (s.review) return io.out(`review for ${lvl(s.review.level)} already open.`, 'dim');
        if (!st.next) return io.out('no further clearance exists.', 'dim');
        if (!st.unmet) return io.out(`no criteria published for ${lvl(st.next)}. await instruction.`, 'dim');
        if (st.unmet.length > 0) {
          io.err(`request refused: ${st.unmet.length} criteria outstanding for ${lvl(st.next)}.`);
          return;
        }
        io.intent({ type: 'clearance/request' });
        io.out(`review requested for ${lvl(st.next)}. AXIOM will respond.`, 'hi');
        return;
      }
      if (args.length > 0) return io.err('usage: clearance [request]');
      io.out(`current   ${lvl(s.clearance)}`, 'hi');
      if (!st.next) return io.out('next      none');
      io.out(`next      ${lvl(st.next)}`);
      if (s.review) io.out(`review    in progress`, 'warn');
      if (!st.met || !st.unmet) {
        io.out('criteria  not published', 'dim');
        return;
      }
      st.met.forEach((_r, i) => io.out(`  [x] criterion ${i + 1} satisfied`));
      st.unmet.forEach((r) => io.out(`  [ ] ${r.hint}`, 'dim'));
      if (st.unmet.length === 0 && !s.review) io.out("all criteria met. run 'clearance request'.", 'hi');
    },
  },
  {
    name: 'archive',
    usage: 'archive <words> | archive read <case>',
    summary: 'search or read the archive',
    completes: 'doc',
    run(args, env, io) {
      if (args.length === 0) return io.err('usage: archive <words> | archive read <case>');
      if (args[0] === 'read') {
        const id = args[1];
        if (!id) return io.err('usage: archive read <case>');
        printDocument(id, env, io);
        return;
      }
      const hits = search(args.join(' '), env.state.clearance, archiveScope(env));
      if (hits.length === 0) return io.out('no matching cases.', 'dim');
      io.out(`${hits.length} case${hits.length === 1 ? '' : 's'}:`, 'dim');
      for (const h of hits.slice(0, 12)) {
        io.out(`${h.doc.id}  C${h.doc.clearance}  ${h.doc.title}${h.readable ? '' : '  [SEALED]'}`, h.readable ? 'normal' : 'dim');
        if (h.excerpt) io.out(`    ${h.excerpt}`, 'dim');
      }
      if (hits.length > 12) io.out(`${hits.length - 12} more; narrow the search.`, 'dim');
    },
  },
  {
    name: 'open',
    usage: 'open <program> [subject]',
    summary: 'launch a program',
    detail: 'A subject is passed to the program: open archive INC-1983-0001, open netmap SIGHT-KV.',
    completes: 'app',
    run(args, env, io) {
      const q = (args[0] ?? '').toLowerCase();
      if (!q) {
        io.out('programs:', 'dim');
        for (const a of env.apps) io.out(`  ${a.exec.padEnd(10)} ${a.title}${a.minClearance > env.state.clearance ? '  (restricted)' : ''}`);
        return;
      }
      const app = env.apps.find((a) => a.id === q || a.exec === q || a.title.toLowerCase() === q);
      if (!app) return io.err(`open: ${q}: no such program`);
      if (app.minClearance > env.state.clearance) return denied(io, 'open', app.exec, app.minClearance, `app:${app.id}`);
      const subject = args[1];
      io.effect(subject ? { type: 'open', appId: app.id, arg: subject.toUpperCase() } : { type: 'open', appId: app.id });
      io.out(`${app.exec}: started`, 'dim');
    },
  },
  {
    name: 'decrypt',
    usage: 'decrypt [file | case] [answer | --hint]',
    summary: 'open a file in the decryption workbench',
    detail:
      'With no argument, lists the enciphered material you can reach.\nA file path or an archive case number opens it in the workbench.\n\nFrom a terminal alone, give the answer after the file:\n  substitution  the 26 cipher letters standing for A to Z, ? where unknown\n  vigenere      the key\n  rotor         three rotor settings, e.g. 3 14 9\n  signal        the word the carrier keys\n  checksum      the number of the bad block\n--hint        ask AXIOM for a hint (noted for your review)',
    minClearance: 2,
    completes: 'path',
    run(args, env, io) {
      const s = env.state;
      const { flags, rest } = splitFlags(args);
      const arg = rest[0];
      if (!arg) {
        io.out('enciphered material:', 'dim');
        for (const p of PUZZLES) {
          const open = p.clearance <= s.clearance;
          const solved = s.flags.includes(`solved:${p.id}`);
          const state = solved ? 'decrypted' : open ? 'open' : `C${p.clearance}`;
          const tone = solved ? 'normal' : open ? 'hi' : 'dim';
          if ((env.cols ?? 80) < 64) {
            io.out(`  ${open ? p.file : '(sealed)'}`, tone);
            io.out(`    ${p.kind}, ${state}`, 'dim');
          } else io.out(`  ${(open ? p.file : '(sealed)').padEnd(36)} ${p.kind.padEnd(13)} ${state}`, tone);
        }
        return;
      }
      const abs = arg.includes('/') || arg.startsWith('.') || arg.startsWith('~') ? normalize(arg, env.cwd, env.vfs.home) : arg;
      const p = puzzleForFile(abs);
      if (!p) return io.err(`decrypt: ${arg}: not enciphered, or not a format the workbench reads`);
      if (p.clearance > s.clearance) return denied(io, 'decrypt', p.file, p.clearance, `decrypt:${p.id}`);
      const solved = s.flags.includes(`solved:${p.id}`);
      if (flags.has('hint')) {
        const taken = s.flags.includes(`hint:${p.id}:2`) ? 2 : s.flags.includes(`hint:${p.id}:1`) ? 1 : 0;
        const n = Math.min(2, taken + 1);
        if (taken < 2 && !solved) io.intent({ type: 'puzzle/hint', id: p.id });
        for (let i = 0; i < n; i++) io.out(`hint ${i + 1}: ${p.hints[i]}`, i === n - 1 ? 'hi' : 'dim');
        if (taken < 2 && !solved) io.out('axiomd: hint noted. your clearance review will take longer.', 'dim');
        return;
      }
      const answer = rest.slice(1).join(' ').trim();
      if (!answer) {
        io.out(`cryptd: ${p.file} loaded (${p.kind})`, 'dim');
        io.effect({ type: 'open', appId: 'decrypt', arg: p.id });
        if (!solved) io.out(`no workbench? answer here: decrypt ${arg} <answer>  (help decrypt)`, 'dim');
        return;
      }
      if (solved) return io.out(`cryptd: ${p.file} is already decrypted. cat it.`, 'dim');
      const attempt = attemptFrom(p.kind, answer);
      if (!attempt) return io.err(`decrypt: that is not a ${p.kind} answer. see 'help decrypt'`);
      io.intent({ type: 'puzzle/solve', id: p.id, attempt });
      if (check(p, attempt)) {
        io.out(`cryptd: ${p.file}: plaintext recovered.`, 'hi');
        io.out(p.after);
      } else io.err(`cryptd: ${p.file}: does not decrypt. attempt logged.`);
    },
  },
  {
    name: 'reboot',
    usage: 'reboot [--purge <operator>]',
    summary: 'restart the terminal link',
    detail: '--purge <your operator id>  erase this terminal\'s operator record and re-enrol',
    run(args, env, io) {
      const { flags, rest } = splitFlags(args);
      if (flags.has('purge')) {
        if ((rest[0] ?? '').toUpperCase() !== env.state.operator) {
          io.err('reboot: --purge erases your identity, clearance and discoveries.');
          io.out(`confirm with: reboot --purge ${env.state.operator}`, 'dim');
          return;
        }
        io.out('purging operator record...', 'warn');
        io.effect({ type: 'purge' });
        return;
      }
      io.out('link going down for reboot', 'hi');
      io.effect({ type: 'reboot' });
    },
  },
  {
    name: 'logout',
    usage: 'logout',
    summary: 'end the session',
    run(_args, _env, io) {
      io.err('logout: refused. sessions on T-11 end at the Directorate\'s discretion.');
    },
  },
  {
    name: 'sudo',
    usage: 'sudo <command>',
    summary: 'run as another user',
    run(_args, env, io) {
      io.err(`${env.state.operator.toLowerCase()} is not in the sudoers file. This incident will be reported.`);
      io.intent({ type: 'access/denied', target: 'sudo' });
    },
  },
  // ---- undocumented ----
  {
    name: 'ping',
    usage: 'ping <host>',
    summary: 'test reachability',
    secret: true,
    run(args, env, io) {
      const host = args[0];
      if (!host) return io.err('usage: ping <host>');
      io.intent({ type: 'flag', flag: 'cmd:ping' });
      if (host === '0' || host === 'clk2') {
        for (let i = 0; i < 3; i++) io.out(`reply from ${host}: seq=${i} time=-11040.00${i} ms`, 'warn');
        io.out('3 sent, 3 received before they were sent', 'dim');
        io.intent({ type: 'flag', flag: 'secret:ping0' });
        return;
      }
      if (host === 'orrery-1' || host === 'localhost') {
        const h = fnv1a(`${env.state.tick}`);
        for (let i = 0; i < 3; i++) io.out(`reply from ${host}: seq=${i} time=0.${(40 + ((h >> (i * 3)) % 50)).toString()} ms`);
        return;
      }
      io.err(`ping: ${host}: unknown host`);
    },
  },
  {
    name: 'listen',
    usage: 'listen',
    summary: 'monitor the raw carrier',
    secret: true,
    run(_args, _env, io) {
      io.out('tuning 4.1 MHz ... carrier present', 'dim');
      io.out('  __    __    __    __    __    __    __    __    __    __');
      io.out(' /  \\__/  \\__/  \\__/  \\__/  \\__/  \\__/  \\__/  \\__/  \\__/  \\_');
      io.out('carrier leads reference by 11.040 s. nothing has keyed yet.', 'warn');
      io.intent({ type: 'flag', flag: 'cmd:listen' });
    },
  },
];

/** Reads a typed answer as an attempt for a puzzle kind; null if it cannot be one. */
export function attemptFrom(kind: Attempt['kind'], answer: string): Attempt | null {
  const a = answer.trim().toUpperCase();
  switch (kind) {
    case 'substitution': {
      const alpha = a.replace(/\s+/g, '');
      if (!/^[A-Z?]{26}$/.test(alpha)) return null;
      const mapping: Record<string, string> = {};
      [...alpha].forEach((c, i) => {
        if (c !== '?') mapping[c] = String.fromCharCode(65 + i);
      });
      return { kind, mapping };
    }
    case 'vigenere':
      return /^[A-Z]+$/.test(a) ? { kind, key: a } : null;
    case 'rotor': {
      const n = a.split(/[\s,]+/).map(Number);
      if (n.length !== 3 || n.some((x) => !Number.isInteger(x) || x < 0 || x > 25)) return null;
      return { kind, rotors: [n[0] ?? 0, n[1] ?? 0, n[2] ?? 0] };
    }
    case 'signal':
      return /^[A-Z]+$/.test(a) ? { kind, word: a } : null;
    case 'checksum': {
      const b = Number(a);
      return Number.isInteger(b) && b >= 0 ? { kind, block: b } : null;
    }
  }
}

export const COMMANDS: readonly Command[] = [...BASE_COMMANDS, ...NET_COMMANDS, ...WORLD_COMMANDS, ...STORY_COMMANDS];
export const COMMAND_NAMES: readonly string[] = COMMANDS.map((c) => c.name);
