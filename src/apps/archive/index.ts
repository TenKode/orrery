import type { AppManifest } from '../../os/apps';
import { ArchiveApp } from './ArchiveApp';

export const archiveApp: AppManifest = {
  id: 'archive',
  title: 'Archive',
  summary: 'LEDGER central archive',
  exec: 'ledgerd',
  glyph: 'archive',
  minClearance: 1,
  defaultSize: { w: 980, h: 620 },
  minSize: { w: 620, h: 320 },
  singleton: true,
  component: ArchiveApp,
};
