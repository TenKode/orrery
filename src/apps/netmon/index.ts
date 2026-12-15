import type { AppManifest } from '../../os/apps';
import { NetmonApp } from './NetmonApp';

export const netmonApp: AppManifest = {
  id: 'netmon',
  title: 'Network Monitor',
  summary: 'Packet capture, link history, bandwidth, topology',
  exec: 'netmon',
  glyph: 'netmon',
  minClearance: 2,
  defaultSize: { w: 940, h: 600 },
  minSize: { w: 640, h: 380 },
  singleton: true,
  component: NetmonApp,
};
