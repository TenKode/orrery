import type { AppManifest } from '../os/apps';
import { archiveApp } from './archive';
import { decryptApp } from './decrypt';
import { diagApp } from './diag';
import { klogApp } from './klog';
import { logviewApp } from './logview';
import { mailApp } from './mail';
import { netmapApp } from './netmap';
import { netmonApp } from './netmon';
import { opsApp } from './ops';
import { sessionApp } from './session';
import { signalApp } from './signal';
import { configApp } from './settings';
import { terminalApp } from './terminal';

export { TerminalView } from './terminal';
export type { TerminalHandle } from './terminal';

/**
 * The application registry. The OS discovers programs only through this list;
 * applications never import one another.
 */
export const APPS: readonly AppManifest[] = [terminalApp, archiveApp, opsApp, mailApp, decryptApp, signalApp, netmapApp, netmonApp, diagApp, sessionApp, klogApp, logviewApp, configApp];

export interface Placement {
  readonly id: string;
  /** Fractions of the desktop area. */
  readonly at: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
}

/** Opened on an operator's first link, in this order (the last one ends up focused). */
export const FIRST_RUN: readonly Placement[] = [
  { id: 'klog', at: { x: 0.62, y: 0.6, w: 0.35, h: 0.34 } },
  { id: 'sysstat', at: { x: 0.69, y: 0.06, w: 0.28, h: 0.5 } },
  { id: 'terminal', at: { x: 0.04, y: 0.08, w: 0.56, h: 0.6 } },
];
