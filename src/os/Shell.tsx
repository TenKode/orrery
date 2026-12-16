import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { APPS, FIRST_RUN } from '../apps';
import { MobileShell } from '../mobile/MobileShell';
import { useAudio } from './audio/useAudio';
import { Boot } from './boot/Boot';
import type { BootKind } from './boot/script';
import { Crt } from './crt/Crt';
import { Desktop } from './desktop/Desktop';
import { Lacuna } from './lacuna/Lacuna';
import { watchFullscreen } from './fullscreen';
import type { OsServices } from './system';
import { OsProvider, useNvram, useSystem } from './system';
import { useWm } from './windows/store';
import { useRequests } from './requests';
import '../os/boot/boot.css';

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

/** Root of the OS: boot, then desktop or handheld mode, with display settings applied. */
export function Shell() {
  const { outcome, nvram } = useSystem();
  const narrow = useMedia(NARROW);
  const systemReduced = useMedia(REDUCED);
  const crt = useNvram((d) => d.settings.crt);
  const motion = useNvram((d) => d.settings.motion);
  const fullscreen = useWm((s) => s.fullscreen);
  const reduced = motion === 'reduced' || (motion === 'system' && systemReduced);
  const firstLink = outcome.kind === 'fresh' || outcome.kind === 'recovered';
  const skipBoot = new URLSearchParams(window.location.search).has('noboot');
  const [boot, setBoot] = useState<BootKind | null>(skipBoot ? null : firstLink ? 'full' : 'short');
  const [lacuna, setLacuna] = useState(false);
  useAudio(lacuna);

  useEffect(() => watchFullscreen(), []);
  useEffect(() => {
    const root = document.documentElement;
    root.dataset['crt'] = crt;
    root.dataset['motion'] = reduced ? 'reduced' : 'full';
  }, [crt, reduced]);

  const services = useMemo<OsServices>(
    () => ({
      apps: APPS,
      openApp: (id, arg) => {
        const app = APPS.find((a) => a.id === id);
        if (!app) return;
        if (arg) useRequests.getState().post(id, arg);
        useWm.getState().open(app);
      },
      reboot: () => {
        nvram.flush();
        setBoot('short');
      },
      purge: () => {
        nvram.purge();
        window.location.reload();
      },
      lacuna: () => setLacuna(true),
    }),
    [nvram],
  );

  const onBootDone = useCallback(() => setBoot(null), []);
  const onLacunaClose = useCallback(() => setLacuna(false), []);

  return (
    <OsProvider value={services}>
      {boot ? (
        <Boot kind={boot} onDone={onBootDone} />
      ) : (
        <div className="os-arrive" style={{ height: '100%' }}>
          {narrow ? <MobileShell /> : <Desktop apps={APPS} firstRun={FIRST_RUN} />}
        </div>
      )}
      {lacuna && !boot ? <Lacuna onClose={onLacunaClose} /> : null}
      <Crt mode={crt} fullscreen={fullscreen} reducedMotion={reduced} />
    </OsProvider>
  );
}
