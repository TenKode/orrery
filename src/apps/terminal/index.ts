import type { AppManifest } from '../../os/apps';
import { TerminalApp } from './TerminalApp';

export { TerminalView } from './TerminalView';
export type { TerminalHandle } from './TerminalView';

export const terminalApp: AppManifest = {
  id: 'terminal',
  title: 'Terminal',
  summary: 'Command interpreter on ORRERY-1',
  exec: 'tty11',
  glyph: 'terminal',
  minClearance: 1,
  defaultSize: { w: 760, h: 460 },
  minSize: { w: 420, h: 220 },
  singleton: false,
  component: TerminalApp,
};
