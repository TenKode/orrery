import type { AppManifest } from '../../os/apps';
import { NetmapApp } from './NetmapApp';

export const netmapApp: AppManifest = {
  id: 'netmap',
  title: 'Intelligence Network',
  summary: 'Global map of sites, links, traffic and orbits',
  exec: 'ginet',
  glyph: 'map',
  minClearance: 1,
  defaultSize: { w: 1100, h: 470 },
  minSize: { w: 640, h: 340 },
  singleton: true,
  component: NetmapApp,
};
