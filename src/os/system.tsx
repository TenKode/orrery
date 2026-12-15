import { createContext, useCallback, useContext, useRef, useSyncExternalStore } from 'react';
import type { NvramData, SimState } from '../engine';
import type { AppManifest } from './apps';
import type { System } from './host';

const SystemContext = createContext<System | null>(null);

export const SystemProvider = SystemContext.Provider;

/** OS services that applications may call. Provided by the Shell. */
export interface OsServices {
  readonly apps: readonly AppManifest[];
  /** Opens (or focuses) a program, optionally on a subject such as a case number or node. */
  openApp(id: string, arg?: string): void;
  reboot(): void;
  purge(): void;
  /** Hands the whole screen to LACUNA until the operator leaves it. */
  lacuna(): void;
}

const OsContext = createContext<OsServices | null>(null);
export const OsProvider = OsContext.Provider;

export function useOs(): OsServices {
  const s = useContext(OsContext);
  if (!s) throw new Error('useOs outside OsProvider');
  return s;
}

export function useSystem(): System {
  const s = useContext(SystemContext);
  if (!s) throw new Error('useSystem outside SystemProvider');
  return s;
}

/**
 * Subscribe to a slice of simulation state. The component re-renders only when the
 * selected value changes (by Object.is), so a ticking clock does not re-render a static view.
 */
export function useSim<T>(selector: (s: SimState) => T): T {
  const { engine } = useSystem();
  return useSelected(engine.subscribe, engine.getState, selector);
}

export function useNvram<T>(selector: (d: NvramData) => T): T {
  const { nvram } = useSystem();
  return useSelected(nvram.subscribe, nvram.getSnapshot, selector);
}

function useSelected<S, T>(subscribe: (l: () => void) => () => void, get: () => S, selector: (s: S) => T): T {
  const cache = useRef<{ src: S; value: T } | null>(null);
  const getSelected = useCallback(() => {
    const src = get();
    const c = cache.current;
    if (c && c.src === src) return c.value;
    const value = selector(src);
    if (c && Object.is(c.value, value)) {
      cache.current = { src, value: c.value };
      return c.value;
    }
    cache.current = { src, value };
    return value;
  }, [get, selector]);
  return useSyncExternalStore(subscribe, getSelected, getSelected);
}
