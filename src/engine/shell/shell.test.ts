import { describe, expect, it } from 'vitest';
import { Engine } from '../engine';
import type { EngineInit } from '../types';
import { overrideCode } from '../subsystems/world';
import { Vfs } from '../vfs';
import { COMMAND_NAMES, complete, execute } from './index';
import { tokenize } from './parser';
import type { ShellEnv, ShellResult } from './types';

const OP = 'OQC-KV-417-08';
const init: EngineInit = { seed: 77, operator: OP, session: 1, firstContact: Date.UTC(2026, 11, 15), clearance: 1, flags: [], startTime: Date.UTC(2026, 11, 15, 12) };

/** A terminal bound to a live engine, applying intents like the real UI does. */
function terminal(engine = new Engine(init)) {
  const vfs = new Vfs(OP, COMMAND_NAMES);
  let cwd = vfs.home;
  const history: string[] = [];
  const apps = [{ id: 'archive', exec: 'ledgerd', title: 'Archive', minClearance: 1 }];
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
    complete: (line: string) => complete(line, env()),
    get cwd() {
      return cwd;
    },
  };
}

describe('tokenizer', () => {
  it('handles quotes, escapes and whitespace', () => {
    expect(tokenize(`archive  "station kv"  x\\ y 'a b'`).argv).toEqual(['archive', 'station kv', 'x y', 'a b']);
    expect(tokenize('echo "open').error).toMatch(/unterminated/);
    expect(tokenize('   ').argv).toEqual([]);
  });
});

describe('shell', () => {
  it('sysinfo boxes stay aligned in wide and narrow consoles', () => {
    const engine = new Engine(init);
    const vfs = new Vfs(OP, COMMAND_NAMES);
    for (const cols of [120, 44]) {
      const r = execute('sysinfo', { state: engine.getState(), cwd: vfs.home, history: [], vfs, apps: [], cols });
      const boxed = r.lines.map((l) => l.text).filter((t) => t.startsWith('+') || t.startsWith('|'));
      const widths = new Set(boxed.map((t) => t.length));
      expect(widths.size).toBe(1);
      const [w] = widths;
      expect(w).toBeLessThanOrEqual(cols);
    }
  });

  it('starts in the operator home and navigates', () => {
    const t = terminal();
    expect(t.cwd).toBe('/home/oqc-kv-417-08');
    t.run('cd /var/log');
    expect(t.cwd).toBe('/var/log');
    t.run('cd ..');
    expect(t.cwd).toBe('/var');
    t.run('cd');
    expect(t.cwd).toBe('/home/oqc-kv-417-08');
    expect(t.text('cd nowhere')).toMatch(/no such file/);
  });

  it('hides dotfiles until ls -a', () => {
    const t = terminal();
    expect(t.text('ls')).not.toContain('.handover');
    expect(t.text('ls -a')).toContain('.handover');
    expect(t.text('ls -la ~')).toMatch(/r-x {2}C1 .*\.handover/);
  });

  it('denies sealed directories and reports the attempt to AXIOM', () => {
    const t = terminal();
    const out = t.text('cd /home/mreyes');
    expect(out).toMatch(/permission denied \(requires C3 GRAPHITE\)/);
    expect(t.engine.getState().log.at(-1)?.text).toMatch(/access denied: OQC-KV-417-08 -> fs:\/home\/mreyes/);
    t.run('cat /home/mreyes/dates.txt');
    expect(t.engine.getState().log.at(-1)?.text).toContain('(repeat)');
  });

  it('prints archive cases with redactions and records reading', () => {
    const t = terminal();
    const out = t.text('cat /ledger/docs/INC-1983-0001.txt');
    expect(out).toContain('11.04 seconds');
    expect(out).toContain('█');
    expect(out).not.toContain('Hornvik');
    expect(t.engine.getState().flags).toContain('doc:INC-1983-0001');
    expect(t.text('archive read RES-2009-0007')).toMatch(/requires C4 OBSIDIAN/);
  });

  it('searches the archive without leaking sealed words', () => {
    const t = terminal();
    expect(t.text('archive station kv')).toContain('INC-1983-0001');
    expect(t.text('archive Hornvik')).toMatch(/no matching cases/);
    expect(t.text('archive tallow')).toContain('[SEALED]');
  });

  it('renders corrupted files deterministically', () => {
    const a = terminal().text('cat /tmp/clk2d.core');
    const b = terminal().text('cat /tmp/clk2d.core');
    expect(a).toBe(b);
    expect(a).toMatch(/failed parity/);
  });

  it('gates commands by clearance and keeps secrets out of help', () => {
    const t = terminal();
    expect(t.text('connect relay-7')).toMatch(/requires C2/);
    const help = t.text('help');
    expect(help).toContain('further commands are restricted');
    expect(help).not.toMatch(/\bwho\b|\blisten\b/);
    expect(t.text('who')).toContain('warden');
    expect(t.text('ping 0')).toContain('-11040');
  });

  it('completes commands, paths and hidden files', () => {
    const t = terminal();
    expect(t.complete('wh').input).toBe('whoami ');
    expect(t.complete('cat /var/lo').input).toBe('cat /var/log/');
    expect(t.complete('cat /var/log/b').input).toBe('cat /var/log/boot.log ');
    expect(t.complete('cat .h').input).toBe('cat .handover ');
    expect(t.complete('c').options).toEqual(expect.arrayContaining(['cat', 'cd', 'clear', 'clearance']));
    expect(t.complete('archive read INC-19').options.length).toBeGreaterThan(1);
  });

  it('requires the operator id to purge', () => {
    const t = terminal();
    expect(t.run('reboot --purge').effects).toEqual([]);
    expect(t.run(`reboot --purge ${OP}`).effects).toEqual([{ type: 'purge' }]);
  });

  it('survives garbage input', () => {
    const t = terminal();
    for (const junk of ['', '   ', '"', "'''", '\\', 'cat ../../../../../../..', 'ls -zzzz', 'x'.repeat(5000), 'cd /\u0000']) {
      expect(() => t.run(junk)).not.toThrow();
    }
  });
});

describe('progression', () => {
  it('C2 ASH is reachable from a fresh operator using only the terminal', () => {
    const t = terminal();
    expect(t.text('clearance request')).toMatch(/refused/);
    // What a curious operator does, guided only by in-world text:
    t.run('cat ~/notes.txt'); // points at the archive and clearance
    t.run('ls -a'); // finds the handover note
    t.run('cat .handover'); // tells them what AXIOM looks for
    const boot = t.text('cat /var/log/boot.log');
    expect(boot).toContain('first light');
    expect(boot).not.toContain('[object Object]');
    t.run('archive station');
    t.run('archive read INC-1983-0001');
    t.run('archive read DIR-1983-0001');
    t.run('cat /ledger/docs/MEM-2026-1102.txt');
    expect(t.text('clearance')).toContain('all criteria met');
    expect(t.text('clearance request')).toMatch(/review requested/);
    expect(t.engine.getState().review?.level).toBe(2);
    t.engine.step(100);
    const s = t.engine.getState();
    expect(s.clearance).toBe(2);
    expect(s.flags).toContain('clearance:2');
    expect(s.log.some((l) => l.text.includes('granted C2 ASH'))).toBe(true);
    // ASH material is now readable.
    expect(t.text('archive read LED-2004-0031')).toContain('1,204');
    expect(t.text('clearance request')).toMatch(/criteria outstanding for C3 GRAPHITE/);
  });

  it('a review re-checks criteria at decision time', () => {
    const e = new Engine(init);
    e.dispatch({ type: 'clearance/request' });
    expect(e.getState().review).toBeNull();
  });
});

describe('network commands', () => {
  const ash = () => terminal(new Engine({ ...init, clearance: 2 }));

  it('ps shows the process table, including a process nobody owns', () => {
    const t = terminal();
    const out = t.text('ps');
    expect(out).toMatch(/^\s+1 root/m);
    expect(out).toMatch(/1104 \?\s.*wardend/);
    expect(t.text('ps -s cpu').split('\n')[1]).not.toMatch(/^\s+1 root/);
  });

  it('kill is refused below ASH and logged, and works at ASH', () => {
    const t = terminal();
    expect(t.text('kill ledgerd')).toContain('permission denied (requires C2 ASH)');
    expect(t.engine.getState().procs.list.some((p) => p.name === 'ledgerd')).toBe(true);
    const a = ash();
    expect(a.text('kill ledgerd')).toContain('sent SIGTERM');
    expect(a.engine.getState().procs.list.some((p) => p.name === 'ledgerd')).toBe(false);
    expect(a.text('ps')).toContain('restart pending for ledgerd');
    expect(a.text('kill wardend')).toContain('no owner');
    expect(a.text('kill 1')).toContain('operation not permitted');
  });

  it('connect and trace follow the routes traffic uses', () => {
    const a = ash();
    const c = a.text('connect KV');
    expect(c).toContain('Connected (round trip');
    expect(c).toContain('Station KV');
    expect(a.engine.getState().flags).toContain('connect:SIGHT-KV');
    const tr = a.text('trace SIGHT-TR');
    expect(tr).toMatch(/UPL-AS\s/);
    expect(tr).toMatch(/SIGHT-TR\s+\d+ ms\s+sat/);
    expect(tr).toMatch(/hops, \d+ ms one way/);
    expect(a.text('connect NOWHERE')).toContain('unknown host');
    expect(terminal().text('connect KV')).toContain('permission denied');
  });

  it('isolate asks for confirmation, then cuts the node off', () => {
    const a = ash();
    expect(a.text('isolate HL')).toContain('--confirm');
    expect(a.engine.getState().flags).not.toContain('isolated:SIGHT-HL');
    a.text('isolate HL --confirm');
    a.engine.step(2);
    expect(a.text('trace HL')).toContain('host isolated');
    expect(a.text('connect HL')).toContain('no route to host');
    expect(a.text('netstat -n')).toMatch(/SIGHT-HL\s+station\s+SIGHT\s+down/);
  });

  it('without netd the node table is unavailable', () => {
    const a = ash();
    a.text('kill netd');
    expect(a.text('trace KV')).toContain('netd not running');
  });

  it('netstat reports the same totals as the engine', () => {
    const t = terminal();
    t.engine.step(10);
    const total = t.engine.getState().net.totalMbps.toFixed(1);
    expect(t.text('netstat')).toContain(`delivered  ${total} Mbit/s`);
  });

  it('completes node ids and process names', () => {
    const a = ash();
    expect(a.complete('connect SIGHT-K').input).toBe('connect SIGHT-KV ');
    expect(a.complete('kill sightr').input).toBe('kill sightrecv ');
  });
});

describe('world commands', () => {
  it('lists and reads mail, marking it read', () => {
    const t = terminal();
    t.engine.step(40);
    const list = t.text('mail');
    expect(list).toMatch(/\* welcome/);
    expect(t.text('mail welcome')).toMatch(/Subject: T-11 assignment/);
    expect(t.engine.getState().world.read).toContain('m:welcome');
    expect(t.text('mail')).not.toMatch(/\* welcome/);
    expect(t.text('mail nope')).toMatch(/no such message/);
  });

  it('shows the operations board and one operation in detail', () => {
    const t = terminal();
    const board = t.text('ops');
    expect(board).toMatch(/OPERATION\s+DEPT\s+PHASE/);
    const op = t.engine.getState().world.ops[0]!;
    expect(t.text(`ops ${op.codename.split(' ')[0]}`)).toContain(op.summary);
  });

  it('a lockdown restricts the terminal until the override is entered', () => {
    const t = terminal(new Engine({ ...init, clearance: 3 }));
    t.engine.dispatch({ type: 'event/force', kind: 'lockdown' });
    expect(t.text('ls')).toMatch(/restricted during lockdown/);
    expect(t.text('override AA-0000')).toMatch(/rejected/);
    expect(t.text(`override ${overrideCode(init.seed)}`)).toMatch(/accepted/);
    expect(t.text('ls')).not.toMatch(/restricted/);
  });

  it('the override is not needed when nothing is locked', () => {
    const t = terminal();
    expect(t.text('override AB-1234')).toMatch(/no locked action pending/);
  });

  it('a second session shows in who while WARDEN is on the terminal', () => {
    const t = terminal(new Engine({ ...init, clearance: 2 }));
    t.engine.dispatch({ type: 'event/force', kind: 'intruder' });
    expect(t.text('who')).toMatch(/T-11b .*UNREG-0/);
  });

  it('the unregistered node cannot be addressed until it speaks, and leaves files behind', () => {
    const t = terminal(new Engine({ ...init, clearance: 2 }));
    expect(t.text('netstat -n')).not.toContain('UNREG-0');
    expect(t.text('connect UNREG-0')).toMatch(/unknown host/);
    t.engine.dispatch({ type: 'event/force', kind: 'unknown-node' });
    t.engine.step(2);
    expect(t.text('netstat -n')).toContain('UNREG-0');
    expect(t.text('ls')).not.toContain('recv');
    expect(t.text('connect UNREG-0')).toMatch(/mirrored 3 files/);
    expect(t.text('ls')).toContain('recv/');
    expect(t.text('cat recv/README')).toMatch(/addressed to T-11/);
  });

  it('incident reports and intercepts can be read in the archive', () => {
    const t = terminal(new Engine({ ...init, clearance: 2 }));
    t.engine.dispatch({ type: 'event/force', kind: 'transmission' });
    t.engine.step(500);
    const ic = t.engine.getState().world.intercepts[0]!;
    expect(t.text(`archive read ${ic.id}`)).toContain(ic.text);
    const inc = t.engine.getState().world.incidents[0]!;
    expect(t.text(`archive read ${inc.id}`)).toContain(inc.outcome);
  });

  it('released documents open above clearance', () => {
    const t = terminal(new Engine({ ...init, clearance: 2 }));
    t.engine.dispatch({ type: 'event/force', kind: 'unseal' });
    const id = t.engine.getState().flags.find((f) => f.startsWith('unsealed:'))!.slice(9);
    const out = t.text(`archive read ${id}`);
    expect(out).not.toMatch(/permission denied/);
  });
});
