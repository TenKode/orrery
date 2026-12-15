import type { AppManifest } from '../../os/apps';
import { KlogApp } from './KlogApp';

export const klogApp: AppManifest = {
  id: 'klog',
  title: 'Kernel Log',
  summary: 'Live kernel message buffer',
  exec: 'klogd',
  glyph: 'klog',
  minClearance: 1,
  defaultSize: { w: 720, h: 380 },
  minSize: { w: 420, h: 200 },
  singleton: true,
  component: KlogApp,
};
