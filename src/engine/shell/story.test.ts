import { describe, expect, it } from 'vitest';
import { DOCUMENTS } from '../../content/documents';
import { PUZZLES, puzzleById } from '../../content/puzzles';
import { Engine } from '../engine';
import type { EngineInit } from '../types';
import { Vfs } from '../vfs';
import { COMMAND_NAMES, attemptFrom, execute } from './index';
import type { ShellEnv, ShellResult } from './types';

/**
 * The deep story, played end to end from the terminal: GRAPHITE, OBSIDIAN, UMBRA and LACUNA.
 * Only commands an operator could type, plus the passage of time.
 */

const OP = 'OQC-TR-164-16';
const init: EngineInit = { seed: 4242, operator: OP, session: 3, firstContact: Date.UTC(2026, 11, 14, 9), clearance: 2, flags: ['clearance:2'], startTime: Date.UTC(2026, 11, 15, 22) };

function terminal(engine = new Engine(init)) {
  const vfs = new Vfs(OP, COMMAND_NAMES);
  let cwd = vfs.home;
  const history: string[] = [];
  const apps = [{ id: 'decrypt', exec: 'cryptd', title: 'Decryption', minClearance: 2 }];
  const env = (): ShellEnv => ({ state: engine.getState(), cwd, history, vfs, apps });
  return {
    engine,
    run(line: string): ShellResult {
      const r = execute(line, env());
      history.push(line);
      cwd = r.cwd;
      for (const i of r.intents) engine.dispatch(i);
      return r;
    },
    text(line: string): string {
      return this.run(line)
        .lines.map((l) => l.text)
        .join('\n');
    },
  };
}

/** The substitution key a patient operator would work out on paper: cipher letter for A..Z. */
function substitutionKey(): string {
  const p = puzzleById('sub-hl');
  if (p?.kind !== 'substitution') throw new Error('missing');
  return p.alphabet;
}

function grant(t: ReturnType<typeof terminal>, level: number): void {
  const req = t.text('clearance request');
  expect(req, `criteria for C${level}:\n${t.text('clearance')}`).toMatch(/review requested/);
  t.engine.step(400);
  expect(t.engine.getState().clearance).toBe(level);
}

describe('the deep story', () => {
  it('a GRAPHITE operator can reach UMBRA and close the oldest lacuna from the terminal', () => {
    const t = terminal();

    // ---------------------------------------------------------------- C3 GRAPHITE
    expect(t.text('decrypt /var/spool/sight/hl-0412.sub ABCDEFGHIJKLMNOPQRSTUVWXYZ')).toContain('does not decrypt');
    expect(t.text(`decrypt /var/spool/sight/hl-0412.sub ${substitutionKey()}`)).toContain('plaintext recovered');
    expect(t.text('cat /var/spool/sight/hl-0412.sub')).not.toMatch(/^[A-Z ]{40}$/m);
    t.text('connect KV');
    t.text('trace SIGHT-HL');
    for (const d of DOCUMENTS.filter((x) => x.clearance <= 2).slice(0, 8)) t.run(`archive read ${d.id}`);
    grant(t, 3);

    // ---------------------------------------------------------------- C4 OBSIDIAN
    expect(t.text('decrypt PER-2019-0412 HORNVIK')).toContain('plaintext recovered');
    const rot = puzzleById('rotor-tallow');
    if (rot?.kind !== 'rotor') throw new Error('missing');
    expect(t.text(`decrypt /ledger/foundry/tallow-tx.rot ${rot.rotors.join(' ')}`)).toContain('plaintext recovered');
    t.run('archive read INT-1990-0102');
    // GRAPHITE brings a breach; the operator kills the process it spawned.
    let breach = t.engine.getState().world.active.find((e) => e.kind === 'breach');
    for (let i = 0; i < 40 && !breach; i++) {
      t.engine.step(60);
      breach = t.engine.getState().world.active.find((e) => e.kind === 'breach');
    }
    expect(breach, 'a breach arrives at GRAPHITE').toBeDefined();
    expect(breach?.pid, 'the breach spawned a process').toBeDefined();
    expect(t.text(`kill ${breach?.pid ?? 0}`)).toContain('SIGTERM');
    t.engine.step(4);
    expect(t.engine.getState().flags).toContain('contained:breach');
    grant(t, 4);

    // ---------------------------------------------------------------- C5 UMBRA
    expect(t.text('lacuna')).toContain('command not found');
    expect(t.text('tallow')).toContain('LACUNA');
    t.run('archive read RES-2009-0007');
    t.run('archive read AXM-2009-1130');
    const sig = puzzleById('sig-0011');
    if (sig?.kind !== 'signal') throw new Error('missing');
    expect(t.text(`decrypt /var/spool/sight/carrier-0011.raw ${sig.answer}`)).toContain('plaintext recovered');
    expect(t.text('decrypt /tmp/core.1104 3')).toContain('does not decrypt');
    expect(t.text('decrypt /tmp/core.1104 --hint')).toContain('hint 1');
    const chk = puzzleById('chk-core');
    if (chk?.kind !== 'checksum') throw new Error('missing');
    expect(t.text(`decrypt /tmp/core.1104 ${chk.bad}`)).toContain('plaintext recovered');
    // WARDEN has been writing since ASH. Answer it.
    const warden = t.engine.getState().world.mail.find((m) => m.kind === 'warden');
    expect(warden, 'WARDEN has written').toBeDefined();
    const handle = warden!.id.startsWith('m:') ? warden!.id.slice(2) : warden!.id.slice(1);
    expect(t.text(`mail reply ${handle} who are you`)).toContain('UNREG-0');
    expect(t.engine.getState().world.mail.some((m) => m.kind === 'sent' && m.to === 'UNREG-0')).toBe(true);
    t.engine.step(80);
    expect(t.engine.getState().world.mail.some((m) => m.id === 'm:warden4')).toBe(true);
    grant(t, 5);

    // ---------------------------------------------------------------- LACUNA
    const opened = t.run('lacuna');
    expect(opened.effects).toContainEqual({ type: 'lacuna' });
    expect(t.text('cat /ledger/.lacunae/open.list')).toContain('PRC-1986-0007');
    t.engine.dispatch({ type: 'lacuna/send', text: 'the clock is right. trust it.' });
    const s = t.engine.getState();
    expect(s.flags).toContain('lacuna:sent');
    expect(s.flags).toContain('lacuna:msg:THE CLOCK IS RIGHT. TRUST IT.');
    expect(t.text('lacuna')).toContain('received 1986-02-11 02:51:06 Z: THE CLOCK IS RIGHT. TRUST IT.');
    expect(t.text('cat /ledger/.lacunae/open.list')).toMatch(/PRC-1986-0007.*CLOSED/);
    // It can be sent once.
    t.engine.dispatch({ type: 'lacuna/send', text: 'again' });
    expect(t.engine.getState().flags.filter((f) => f.startsWith('lacuna:msg:'))).toHaveLength(1);
  });

  it('every puzzle can be answered from the terminal alone', () => {
    for (const p of PUZZLES) {
      const answer =
        p.kind === 'substitution' ? p.alphabet : p.kind === 'vigenere' ? p.key : p.kind === 'rotor' ? p.rotors.join(' ') : p.kind === 'signal' ? p.answer : String(p.bad);
      const a = attemptFrom(p.kind, answer);
      expect(a, p.id).not.toBeNull();
      const t = terminal(new Engine({ ...init, clearance: 5 }));
      expect(t.text(`decrypt ${p.file} ${answer}`), p.id).toContain('plaintext recovered');
      expect(t.engine.getState().flags).toContain(`solved:${p.id}`);
    }
  });

  it('secret commands do not exist below their clearance', () => {
    const t = terminal();
    expect(t.text('tallow')).toContain('command not found');
    expect(t.text('help')).not.toContain('tallow');
  });

  it('replies to staff are filed and kept; WARDEN cannot be answered before OBSIDIAN', () => {
    const t = terminal();
    t.engine.step(600);
    const staff = t.engine.getState().world.mail.find((m) => m.kind !== 'warden' && m.kind !== 'sent');
    expect(staff).toBeDefined();
    const h = staff!.id.startsWith('m:') ? staff!.id.slice(2) : staff!.id.slice(1);
    expect(t.text(`mail reply ${h} noted, thank you`)).toContain('filed');
    expect(t.text('mail -s')).toContain('Re: ');
    expect(t.text(`mail ${h}`)).toContain('you replied');
    const w = t.engine.getState().world.mail.find((m) => m.kind === 'warden');
    if (w) {
      const wh = w.id.startsWith('m:') ? w.id.slice(2) : w.id.slice(1);
      expect(t.text(`mail reply ${wh} hello`)).toContain('undeliverable');
      expect(t.engine.getState().flags).not.toContain('reply:warden');
    }
  });

  it('the log archive is readable and gated', () => {
    const t = terminal();
    const clk = t.text('cat /var/log/archive/clk2.1983');
    expect(clk).toContain('leads master by 11.040 s');
    expect(clk).toContain(`session opened for ${OP}`);
    expect(t.text('cat /var/log/archive/acct.table')).toMatch(/permission denied|requires C5/);
  });
});
