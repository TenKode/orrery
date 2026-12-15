import { useEffect } from 'react';
import type { AppManifest } from '../apps';
import { toggleFullscreen } from '../fullscreen';
import { useWm } from '../windows/store';

export interface ShortcutHelp {
  readonly keys: string;
  readonly action: string;
}

/** The single source for keyboard bindings, also shown in the launcher. */
export const SHORTCUTS: readonly ShortcutHelp[] = [
  { keys: 'Alt+R', action: 'Run menu' },
  { keys: 'Alt+1..9', action: 'Launch application by number' },
  { keys: 'Alt+] / Alt+[', action: 'Next / previous window' },
  { keys: 'Alt+W', action: 'Close window' },
  { keys: 'Alt+M', action: 'Minimise window' },
  { keys: 'Alt+Up', action: 'Maximise or restore' },
  { keys: 'Alt+Left / Right', action: 'Snap to half' },
  { keys: 'F11 or Alt+Enter', action: 'Fullscreen' },
];

/**
 * Global window-manager keys. Uses physical key codes so layouts and macOS Option
 * characters do not interfere.
 */
export function useShortcuts(apps: readonly AppManifest[], toggleRun: () => void): void {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.code === 'F11' || (e.altKey && e.code === 'Enter')) {
        e.preventDefault();
        void toggleFullscreen();
        return;
      }
      if (!e.altKey || e.ctrlKey || e.metaKey) return;
      const wm = useWm.getState();
      const id = wm.focused;
      let handled = true;
      switch (e.code) {
        case 'KeyR':
          toggleRun();
          break;
        case 'KeyW':
          if (id) wm.close(id);
          break;
        case 'KeyM':
          if (id) wm.minimize(id);
          break;
        case 'ArrowUp':
          if (id) wm.toggleMax(id);
          break;
        case 'ArrowLeft':
          if (id) wm.snap(id, 'left');
          break;
        case 'ArrowRight':
          if (id) wm.snap(id, 'right');
          break;
        case 'BracketRight':
          wm.cycle(1);
          break;
        case 'BracketLeft':
          wm.cycle(-1);
          break;
        default: {
          const m = /^Digit([1-9])$/.exec(e.code);
          const app = m ? apps[Number(m[1]) - 1] : undefined;
          if (app) wm.open(app);
          else handled = false;
        }
      }
      if (handled) e.preventDefault();
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, [apps, toggleRun]);
}
