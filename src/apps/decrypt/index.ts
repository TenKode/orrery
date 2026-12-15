import type { AppManifest } from '../../os/apps';
import { DecryptApp } from './DecryptApp';

export const decryptApp: AppManifest = {
  id: 'decrypt',
  title: 'Decryption',
  summary: 'Work enciphered material by hand',
  exec: 'cryptd',
  glyph: 'decrypt',
  minClearance: 2,
  defaultSize: { w: 940, h: 600 },
  minSize: { w: 640, h: 420 },
  singleton: true,
  component: DecryptApp,
};
