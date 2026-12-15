import type { AppManifest } from '../../os/apps';
import { ConfigApp } from './ConfigApp';

export const configApp: AppManifest = {
  id: 'config',
  title: 'Config',
  summary: 'Display settings and operator record',
  exec: 'sysconf',
  glyph: 'config',
  minClearance: 1,
  defaultSize: { w: 500, h: 470 },
  minSize: { w: 420, h: 300 },
  singleton: true,
  component: ConfigApp,
};
