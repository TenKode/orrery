import type { AppManifest } from '../../os/apps';
import { LogViewApp } from './LogViewApp';

export const logviewApp: AppManifest = {
  id: 'logview',
  title: 'Log Archive',
  summary: 'Archived system logs since installation',
  exec: 'logview',
  glyph: 'klog',
  minClearance: 1,
  defaultSize: { w: 940, h: 540 },
  minSize: { w: 560, h: 260 },
  singleton: true,
  component: LogViewApp,
};
