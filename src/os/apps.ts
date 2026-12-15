import type { ComponentType } from 'react';
import type { ClearanceLevel } from '../engine';
import type { GlyphId } from '../ui/Glyph';
import type { Size } from './windows/model';

/** Props every application window receives. */
export interface AppProps {
  readonly winId: string;
}

export interface AppManifest {
  readonly id: string;
  /** Short uppercase name used in title bars and the taskbar. */
  readonly title: string;
  /** One-line description for the launcher. */
  readonly summary: string;
  /** The executable name shown in process lists and the launcher, e.g. "sysstat". */
  readonly exec: string;
  readonly glyph: GlyphId;
  readonly minClearance: ClearanceLevel;
  readonly defaultSize: Size;
  readonly minSize: Size;
  readonly singleton: boolean;
  readonly component: ComponentType<AppProps>;
}
