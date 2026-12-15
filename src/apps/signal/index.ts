import type { AppManifest } from '../../os/apps';
import { SignalApp } from './SignalApp';

export const signalApp: AppManifest = {
  id: 'signal',
  title: 'Signal Analysis',
  summary: 'Precursor waveforms, spectra and direction finding',
  exec: 'sigan',
  glyph: 'signal',
  minClearance: 3,
  defaultSize: { w: 1000, h: 680 },
  minSize: { w: 640, h: 420 },
  singleton: true,
  component: SignalApp,
};
