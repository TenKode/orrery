import type { AppManifest } from '../../os/apps';
import { OpsApp } from './OpsApp';

export const opsApp: AppManifest = {
  id: 'ops',
  title: 'Operations',
  summary: 'Live operations, alerts and incident reports',
  exec: 'opscen',
  glyph: 'ops',
  minClearance: 1,
  defaultSize: { w: 980, h: 600 },
  minSize: { w: 640, h: 400 },
  singleton: true,
  component: OpsApp,
};
