import { useEffect, useSyncExternalStore } from 'react';
import { APPS, FIRST_RUN } from '../apps';
import { MobileShell } from '../mobile/MobileShell';
import { Crt } from './crt/Crt';
import { Desktop } from './desktop/Desktop';
import { watchFullscreen } from './fullscreen';
import { useNvram } from './system';
import { useWm } from './windows/store';

const NARROW = '(max-width: 899px)';
const REDUCED = '(prefers-reduced-motion: reduce)';

function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (cb) => {
      const m = window.matchMedia(query);
      m.addEventListener('change', cb);
      return () => m.removeEventListener('change', cb);
    },
    () => window.matchMedia(query).matches,
  );
}

/** Root of the OS: picks desktop or handheld mode and applies display settings. */
export function Shell() {
  const narrow = useMedia(NARROW);
  const systemReduced = useMedia(REDUCED);
  const crt = useNvram((d) => d.settings.crt);
  const motion = useNvram((d) => d.settings.motion);
  const fullscreen = useWm((s) => s.fullscreen);
  const reduced = motion === 'reduced' || (motion === 'system' && systemReduced);

  useEffect(() => watchFullscreen(), []);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset['crt'] = crt;
    root.dataset['motion'] = reduced ? 'reduced' : 'full';
  }, [crt, reduced]);

  return (
    <>
      {narrow ? <MobileShell /> : <Desktop apps={APPS} firstRun={FIRST_RUN} />}
      <Crt mode={crt} fullscreen={fullscreen} reducedMotion={reduced} />
    </>
  );
}
