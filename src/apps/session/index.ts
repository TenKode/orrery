import type { AppManifest } from '../../os/apps';
import { SessionApp } from './SessionApp';

export const sessionApp: AppManifest = {
  id: 'sysstat',
  title: 'Session',
  summary: 'Operator session and host vital signs',
  exec: 'sysstat',
  glyph: 'session',
  minClearance: 1,
  defaultSize: { w: 460, h: 500 },
  minSize: { w: 360, h: 320 },
  singleton: true,
  component: SessionApp,
};
