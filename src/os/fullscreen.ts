import { useWm } from './windows/store';

export function isFullscreen(): boolean {
  return document.fullscreenElement !== null;
}

export async function toggleFullscreen(): Promise<void> {
  try {
    if (isFullscreen()) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
  } catch {
    // Refused (no user gesture, or an embedding frame without permission). Nothing to do.
  }
}

/** Mirrors the browser's fullscreen state into the WM store and the root element. */
export function watchFullscreen(): () => void {
  const sync = () => {
    const on = isFullscreen();
    document.documentElement.dataset['fullscreen'] = on ? 'on' : 'off';
    useWm.getState().setFullscreen(on);
  };
  sync();
  document.addEventListener('fullscreenchange', sync);
  return () => document.removeEventListener('fullscreenchange', sync);
}
