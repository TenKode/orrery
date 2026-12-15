import { allDocuments } from '../archive';
import type { Intent } from '../types';
import { normalize } from '../vfs';
import { fnv1a } from '../rng';
import { COMMANDS } from './commands';
import { nodeIds, procNames } from './netcommands';
import { tokenize } from './parser';
import type { Effect, Io, OutLine, ShellEnv, ShellResult } from './types';

export type { AppRef, Effect, OutLine, ShellEnv, ShellResult, Tone } from './types';
export { COMMAND_NAMES, attemptFrom } from './commands';

const MAX_LINE = 512;
const LOCKDOWN_ALLOWED: ReadonlySet<string> = new Set(['override', 'status', 'help', 'clear', 'who', 'date', 'man', 'history', 'whoami']);

/** Runs one command line against a snapshot. Pure: all changes come back as intents and effects. */
export function execute(input: string, env: ShellEnv): ShellResult {
  const lines: OutLine[] = [];
  const intents: Intent[] = [];
  const effects: Effect[] = [];
  let cwd = env.cwd;
  const io: Io = {
    out: (text = '', tone = 'normal') => void lines.push({ text, tone }),
    err: (text) => void lines.push({ text, tone: 'warn' }),
    intent: (i) => void intents.push(i),
    effect: (e) => void effects.push(e),
    cd: (p) => {
      cwd = p;
    },
  };
  const line = input.slice(0, MAX_LINE);
  const parsed = tokenize(line);
  if (parsed.error) {
    io.err(`orrery: ${parsed.error}`);
    return { lines, cwd, intents, effects };
  }
  const [name, ...args] = parsed.argv;
  if (!name) return { lines, cwd, intents, effects };
  const cmd = COMMANDS.find((c) => c.name === name.toLowerCase());
  const world = env.state.world;
  // A lockdown leaves the terminal only what it needs to end the lockdown.
  if (world.active.some((e) => e.kind === 'lockdown') && cmd && !LOCKDOWN_ALLOWED.has(cmd.name)) {
    io.err('axiomd: T-11 restricted during lockdown');
    io.out("enter 'override <code>' or wait for AXIOM to finish its review", 'dim');
    return { lines, cwd, intents, effects };
  }
  // A retry storm on the mainframe makes the link stutter; the command still runs.
  if (world.active.some((e) => e.kind === 'instability') && fnv1a(`${line}:${env.state.tick}`) % 3 === 0) {
    io.out(`T-11: response timeout from ORRERY-1 after ${1 + (env.state.tick % 4)}.${(env.state.tick * 7) % 10} s; retrying`, 'warn');
  }
  // A secret command above the operator's clearance does not exist, as far as they can tell.
  if (!cmd || (cmd.secret && (cmd.minClearance ?? 1) > env.state.clearance)) {
    io.err(`orrery: ${name}: command not found`);
  } else if ((cmd.minClearance ?? 1) > env.state.clearance) {
    io.err(`${cmd.name}: permission denied (requires C${cmd.minClearance})`);
    intents.push({ type: 'access/denied', target: `cmd:${cmd.name}` });
  } else {
    try {
      cmd.run(args, { ...env, cwd }, io);
    } catch (e) {
      io.err(`${cmd.name}: internal fault: ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  return { lines, cwd, intents, effects };
}

export interface Completion {
  /** The input with the completed word substituted (unchanged when ambiguous). */
  readonly input: string;
  /** Candidates to show when more than one matches. */
  readonly options: readonly string[];
}

/** Tab completion for the last word of the input. */
export function complete(input: string, env: ShellEnv): Completion {
  const endsWithSpace = /\s$/.test(input);
  const words = input.trimStart().split(/\s+/);
  const current = endsWithSpace ? '' : (words.at(-1) ?? '');
  const before = input.slice(0, input.length - current.length);
  const position = endsWithSpace ? words.filter(Boolean).length : words.length - 1;

  let candidates: string[];
  if (position === 0) {
    candidates = COMMANDS.filter((c) => (!c.secret || env.state.flags.includes(`cmd:${c.name}`)) && (c.minClearance ?? 1) <= env.state.clearance).map(
      (c) => c.name,
    );
  } else {
    const cmd = COMMANDS.find((c) => c.name === words[0]);
    switch (cmd?.completes) {
      case 'command':
        candidates = COMMANDS.filter((c) => !c.secret).map((c) => c.name);
        break;
      case 'app':
        candidates = env.apps.filter((a) => a.minClearance <= env.state.clearance).map((a) => a.exec);
        break;
      case 'doc':
        candidates = position === 1 && !/^[A-Z]{3}-/i.test(current) ? ['read'] : allDocuments({ world: env.state.world, self: { operator: env.state.operator, firstContact: env.state.firstContact } }).map((d) => d.id);
        break;
      case 'node':
        candidates = nodeIds(env.state);
        break;
      case 'proc':
        candidates = procNames(env.state);
        break;
      case 'path':
      case 'dir':
        return completePath(before, current, env, cmd.completes === 'dir');
      default:
        candidates = [];
    }
  }
  const matches = candidates.filter((c) => c.toLowerCase().startsWith(current.toLowerCase()));
  if (matches.length === 1) return { input: `${before}${matches[0]} `, options: [] };
  const common = commonPrefix(matches);
  return { input: common.length > current.length ? before + common : input, options: matches.length > 1 ? matches : [] };
}

function completePath(before: string, current: string, env: ShellEnv, dirsOnly: boolean): Completion {
  const slash = current.lastIndexOf('/');
  const dirPart = slash >= 0 ? current.slice(0, slash + 1) : '';
  const stem = slash >= 0 ? current.slice(slash + 1) : current;
  const abs = normalize(dirPart || '.', env.cwd, env.vfs.home);
  const r = env.vfs.lookup(abs, env.state.clearance, env.state.flags);
  if (!r.ok || r.node.kind !== 'dir' || (r.node.clearance ?? 1) > env.state.clearance) return { input: before + current, options: [] };
  const showHidden = stem.startsWith('.');
  const entries = env.vfs
    .list(r.node, showHidden, env.state.flags)
    .filter((e) => (!dirsOnly || e.kind === 'dir') && e.name.startsWith(stem))
    .map((e) => (e.kind === 'dir' ? `${e.name}/` : e.name));
  if (entries.length === 1) {
    const only = entries[0] as string;
    return { input: `${before}${dirPart}${only}${only.endsWith('/') ? '' : ' '}`, options: [] };
  }
  const common = commonPrefix(entries);
  return { input: `${before}${dirPart}${common.length > stem.length ? common : stem}`, options: entries.length > 1 ? entries : [] };
}

function commonPrefix(xs: readonly string[]): string {
  if (xs.length === 0) return '';
  let p = xs[0] as string;
  for (const x of xs) while (!x.startsWith(p)) p = p.slice(0, -1);
  return p;
}
