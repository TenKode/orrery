import type { Intent, SimState } from '../types';
import type { Vfs } from '../vfs';

export type Tone = 'normal' | 'dim' | 'hi' | 'warn' | 'crit';

export interface OutLine {
  readonly text: string;
  readonly tone: Tone;
}

export type Effect =
  | { readonly type: 'clear' }
  | { readonly type: 'open'; readonly appId: string; readonly arg?: string }
  | { readonly type: 'reboot' }
  | { readonly type: 'purge' }
  /** Hands the screen to LACUNA, the chrome-less channel behind the T-11 account table. */
  | { readonly type: 'lacuna' };

export interface AppRef {
  readonly id: string;
  readonly exec: string;
  readonly title: string;
  readonly minClearance: number;
}

export interface ShellEnv {
  readonly state: SimState;
  readonly cwd: string;
  readonly history: readonly string[];
  readonly vfs: Vfs;
  readonly apps: readonly AppRef[];
  /** Visible character columns; wide layouts fold below 74. Defaults to 80. */
  readonly cols?: number;
}

export interface ShellResult {
  readonly lines: readonly OutLine[];
  readonly cwd: string;
  readonly intents: readonly Intent[];
  readonly effects: readonly Effect[];
}

/** Mutable output collector handed to each command. */
export interface Io {
  out(text?: string, tone?: Tone): void;
  err(text: string): void;
  intent(i: Intent): void;
  effect(e: Effect): void;
  cd(path: string): void;
}

export interface Command {
  readonly name: string;
  readonly usage: string;
  readonly summary: string;
  /** Longer help text, shown by `help <name>`. */
  readonly detail?: string;
  readonly minClearance?: number;
  /** Secret commands never appear in help or completion until discovered. */
  readonly secret?: boolean;
  /** What tab completion offers for arguments. */
  readonly completes?: 'path' | 'dir' | 'app' | 'doc' | 'command' | 'node' | 'proc';
  run(args: readonly string[], env: ShellEnv, io: Io): void;
}
