import type { AppManifest } from '../os/apps';
import { klogApp } from './klog';
import { sessionApp } from './session';
import { configApp } from './settings';

/**
 * The application registry. The OS discovers programs only through this list;
 * applications never import one another.
 */
export const APPS: readonly AppManifest[] = [sessionApp, klogApp, configApp];

export interface Placement {
  readonly id: string;
  /** Fractions of the desktop area. */
  readonly at: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
}

/** Opened on an operator's first link, in this order (the last one ends up focused). */
export const FIRST_RUN: readonly Placement[] = [
  { id: 'klog', at: { x: 0.42, y: 0.52, w: 0.5, h: 0.4 } },
  { id: 'sysstat', at: { x: 0.08, y: 0.1, w: 0.27, h: 0.48 } },
];
