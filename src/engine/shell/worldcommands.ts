import { PERSONNEL } from '../../content/world';
import { TOPOLOGY } from '../network/topology';
import { overrideCode } from '../subsystems/world';
import type { Mail, Operation, SimState } from '../types';
import { TICK_MS } from '../types';
import type { Command, Io } from './types';

/**
 * Commands for the living world: mail, operations, sessions and the lockdown override.
 * They read the snapshot like every other command; reading mail is an intent.
 */

const pad2 = (n: number) => n.toString().padStart(2, '0');
const hm = (ms: number) => {
  const d = new Date(ms);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
};
const day = (ms: number) => new Date(ms).toISOString().slice(5, 10);

export function sender(m: Mail): string {
  if (m.kind === 'warden') return '(no sender)';
  return PERSONNEL.find((p) => p.id === m.from)?.name ?? m.from.toUpperCase();
}

/** The short handle the terminal shows for a message: its id without the prefix. */
export function mailHandle(m: Mail): string {
  return m.id.startsWith('m:') ? m.id.slice(2) : m.id.slice(1);
}

function findMail(s: SimState, handle: string): Mail | undefined {
  const h = handle.toLowerCase();
  return s.world.mail.find((m) => mailHandle(m) === h);
}

function printMail(m: Mail, s: SimState, io: Io): void {
  io.out(`From:    ${m.kind === 'sent' ? s.operator : sender(m)}${m.kind === 'warden' ? '' : ` <${m.from}>`}`, m.kind === 'warden' ? 'warn' : 'hi');
  io.out(`To:      ${m.to === 'all' ? 'all staff' : m.to}`, 'dim');
  io.out(`Date:    ${new Date(m.stamp).toISOString().replace('T', ' ').slice(0, 19)} Z${m.stamp > m.time ? '   (header later than delivery)' : ''}`, 'dim');
  io.out(`Subject: ${m.subject}`, 'hi');
  io.out();
  for (const line of m.body.split('\n')) io.out(line);
  io.out();
  if (!m.direct) io.out(`copied to ${s.operator} by distribution list`, 'dim');
}

function opLine(op: Operation): string {
  const site = TOPOLOGY.nodes[op.node]?.id ?? '?';
  const done = op.objectives.filter((o) => o.done).length;
  const flag = op.compromised ? ' COMPROMISED' : op.cut ? ' NO COMMS' : '';
  return `${op.codename.padEnd(14)} ${op.dept.padEnd(11)} ${op.phase.padEnd(10)} ${site.padEnd(11)} ${done}/${op.objectives.length}${flag}`;
}

export const WORLD_COMMANDS: readonly Command[] = [
  {
    name: 'mail',
    usage: 'mail [-a|-s] [message] | mail reply <message> <text>',
    summary: 'read your mail',
    detail:
      "With no argument, lists mail addressed to you, newest first.\n-a         include traffic you were copied on\n-s         list replies you have sent\nmessage    the handle shown in the list, e.g. mail welcome\nreply      answer a message: mail reply welcome understood.",
    run(args, env, io) {
      const s = env.state;
      if (args[0] === 'reply') {
        const handle = args[1];
        const text = args.slice(2).join(' ').trim();
        if (!handle || !text) return io.err('usage: mail reply <message> <text>');
        const m = findMail(s, handle);
        if (!m) return io.err(`mail: ${handle}: no such message`);
        if (m.kind === 'sent') return io.err('mail: that is your own reply');
        if (m.kind === 'warden' && s.clearance < 4) {
          io.intent({ type: 'mail/reply', id: m.id, text });
          return io.err('maild: reply undeliverable: sender has no route');
        }
        io.intent({ type: 'mail/reply', id: m.id, text });
        io.out(m.kind === 'warden' ? 'maild: delivered to UNREG-0 via the T-11 channel key.' : `maild: reply filed for ${sender(m)}. no response expected.`, m.kind === 'warden' ? 'warn' : 'dim');
        return;
      }
      if (args.includes('-s')) {
        const sent = s.world.mail.filter((m) => m.kind === 'sent').slice().reverse();
        if (sent.length === 0) return io.out('you have not replied to anything.', 'dim');
        for (const m of sent.slice(0, 20)) io.out(`  ${mailHandle(m).padEnd(9)} ${day(m.stamp)} ${hm(m.stamp)}  to ${m.to.padEnd(12)} ${m.subject}`);
        return;
      }
      const arg = args.find((a) => !a.startsWith('-'));
      if (arg) {
        const m = findMail(s, arg);
        if (!m) return io.err(`mail: ${arg}: no such message`);
        printMail(m, s, io);
        if (m.kind !== 'sent' && s.flags.includes(`replied:${m.id}`)) io.out('you replied to this message.', 'dim');
        else if (m.kind !== 'sent') io.out(`answer with 'mail reply ${mailHandle(m)} <text>'`, 'dim');
        io.intent({ type: 'mail/read', id: m.id });
        return;
      }
      const all = args.includes('-a');
      const list = s.world.mail.filter((m) => m.kind !== 'sent' && (all || m.direct)).slice().reverse();
      if (list.length === 0) return io.out(all ? 'no mail.' : "no mail addressed to you. 'mail -a' shows copied traffic.", 'dim');
      const narrow = (env.cols ?? 80) < 64;
      for (const m of list.slice(0, 20)) {
        const unread = !s.world.read.includes(m.id);
        const head = `${unread ? '*' : ' '} ${mailHandle(m).padEnd(9)} ${day(m.stamp)} ${hm(m.stamp)}`;
        const from = sender(m).padEnd(narrow ? 12 : 16).slice(0, narrow ? 12 : 16);
        io.out(narrow ? `${head} ${from}` : `${head}  ${from} ${m.subject}`, unread ? (m.kind === 'warden' ? 'warn' : 'hi') : 'normal');
        if (narrow) io.out(`            ${m.subject}`, 'dim');
      }
      if (list.length > 20) io.out(`${list.length - 20} older`, 'dim');
      io.out("read with 'mail <handle>'", 'dim');
    },
  },
  {
    name: 'ops',
    usage: 'ops [operation]',
    summary: 'operations board',
    detail: 'With no argument, lists live operations and active alerts.\noperation  a codename (or its first word) for the comms log',
    run(args, env, io) {
      const s = env.state;
      const w = s.world;
      const q = args.join(' ').toUpperCase();
      if (q) {
        const op = w.ops.find((o) => o.codename === q || o.codename.split(' ')[0] === q);
        if (!op) return io.err(`ops: ${q}: no live operation by that name`);
        io.out(`${op.codename}   ${op.dept}   ${op.phase}${op.compromised ? '   COMPROMISED' : ''}`, op.compromised ? 'crit' : 'hi');
        io.out(op.summary);
        io.out(`lead ${PERSONNEL.find((p) => p.id === op.lead)?.name ?? op.lead}, field position ${op.lat.toFixed(2)} ${op.lon.toFixed(2)}, radius ${op.radiusKm} km`, 'dim');
        io.out();
        for (const o of op.objectives) io.out(`  [${o.done ? 'x' : ' '}] ${o.text}`, o.done ? 'normal' : 'dim');
        io.out();
        for (const c of op.comms.slice(-10)) io.out(`  ${hm(c.time)}  ${c.from.padEnd(10)} ${c.text}`, 'dim');
        if (op.cut) io.out('  -- carrier lost --', 'warn');
        return;
      }
      const alerts = w.active.filter((e) => e.kind !== 'anomaly' && e.kind !== 'unseal');
      if (alerts.length) {
        io.out('ALERTS', 'crit');
        for (const e of alerts) {
          const left = Math.max(0, Math.round(((e.ends - s.tick) * TICK_MS) / 1000));
          const at = e.node !== undefined ? ` at ${TOPOLOGY.nodes[e.node]?.id ?? '?'}` : '';
          io.out(`  ${e.kind.toUpperCase()}${at}, since ${hm(e.startedAt)} Z${e.kind === 'lockdown' ? `, ${left} s to review` : ''}`, e.major ? 'crit' : 'warn');
        }
        io.out();
      }
      const tone = (op: Operation) => (op.compromised ? 'crit' : op.cut ? 'warn' : op.phase === 'CLOSED' ? 'dim' : 'normal');
      if ((env.cols ?? 80) < 64) {
        for (const op of w.ops) {
          const done = op.objectives.filter((o) => o.done).length;
          io.out(`${op.codename.padEnd(14)} ${op.phase}${op.compromised ? ' !' : op.cut ? ' (no comms)' : ''}`, tone(op));
          io.out(`  ${op.dept} at ${TOPOLOGY.nodes[op.node]?.id ?? '?'}, ${done}/${op.objectives.length} done`, 'dim');
        }
      } else {
        io.out(`${'OPERATION'.padEnd(14)} ${'DEPT'.padEnd(11)} ${'PHASE'.padEnd(10)} ${'SITE'.padEnd(11)} OBJ`, 'dim');
        for (const op of w.ops) io.out(opLine(op), tone(op));
      }
      io.out();
      io.out(`${w.incidents.length} incident reports on file; latest ${w.incidents.at(-1)?.id ?? 'none'}. read with 'archive read <case>'`, 'dim');
    },
  },
  {
    name: 'override',
    usage: 'override <code>',
    summary: 'end a lockdown',
    detail: 'Accepted at any clearance while AXIOM holds the mainframe in lockdown.\nThe code is not issued to operators.',
    run(args, env, io) {
      const code = args[0];
      if (!code) return io.err('usage: override <code>');
      const lock = env.state.world.active.some((e) => e.kind === 'lockdown');
      io.intent({ type: 'override', code });
      if (!lock) {
        io.err('override: no locked action pending');
        io.out('attempt recorded by axiomd', 'dim');
        return;
      }
      if (code.toUpperCase() === overrideCode(env.state.seed)) {
        io.out('override accepted. lockdown lifted.', 'hi');
        io.out('axiomd: the code you used was never issued. this has been noted.', 'warn');
      } else {
        io.err('override rejected.');
        io.out('attempt recorded by axiomd', 'dim');
      }
    },
  },
  {
    name: 'who',
    usage: 'who',
    summary: 'sessions on this host',
    secret: true,
    run(_args, env, io) {
      const s = env.state;
      const t = new Date(s.time - Math.max(0, s.tick) * TICK_MS);
      io.out(`${s.operator.toLowerCase().padEnd(16)} T-11   ${pad2(t.getUTCHours())}:${pad2(t.getUTCMinutes())}   (this session)`);
      const intruder = s.world.active.find((e) => e.kind === 'intruder');
      if (intruder) io.out(`${'?'.padEnd(16)} T-11b  ${hm(intruder.startedAt)}   from UNREG-0, no credential`, 'crit');
      if (s.world.active.some((e) => e.kind === 'anomaly' && e.subject === 'ghost-login')) io.out(`${'mreyes'.padEnd(16)} T-11c  02:51   account retired 2026-11-02`, 'warn');
      io.out(`${'warden'.padEnd(16)} T-11   03:11   idle 11s`, 'dim');
      io.intent({ type: 'flag', flag: 'cmd:who' });
    },
  },
];
