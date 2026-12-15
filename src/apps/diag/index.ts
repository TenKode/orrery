import type { AppManifest } from '../../os/apps';
import { DiagApp } from './DiagApp';

export const diagApp: AppManifest = {
  id: 'diag',
  title: 'Diagnostics',
  summary: 'Processors, memory, processes and site health',
  exec: 'diagd',
  glyph: 'diag',
  minClearance: 1,
  defaultSize: { w: 900, h: 560 },
  minSize: { w: 620, h: 380 },
  singleton: true,
  component: DiagApp,
};
