import type { AppManifest } from '../../os/apps';
import { MailApp } from './MailApp';

export const mailApp: AppManifest = {
  id: 'mail',
  title: 'Messages',
  summary: 'Mail addressed to you and copied staff traffic',
  exec: 'maild',
  glyph: 'mail',
  minClearance: 1,
  defaultSize: { w: 820, h: 480 },
  minSize: { w: 520, h: 300 },
  singleton: true,
  component: MailApp,
};
