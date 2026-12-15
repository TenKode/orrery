import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Placement } from '../../apps';
import type { AppManifest } from '../apps';
import { useShortcuts } from '../shortcuts/useShortcuts';
import { useOs, useSim, useSystem } from '../system';
import { toLayout } from '../windows/model';
import type { LayoutRecord } from '../windows/model';
import { useWm } from '../windows/store';
import { Window } from '../windows/Window';
import { Launcher } from './Launcher';
import { LockdownBanner, Notices } from './Notices';
import { SysBar } from './SysBar';
import { Taskbar } from './Taskbar';
import { Wallpaper } from './Wallpaper';
import './desktop.css';

export function Desktop({ apps, firstRun }: { apps: readonly AppManifest[]; firstRun: readonly Placement[] }) {
  const { nvram } = useSystem();
  const areaRef = useRef<HTMLDivElement>(null);
  const [runOpen, setRunOpen] = useState(false);
  const clearance = useSim((s) => s.clearance);
  const available = useMemo(() => apps.filter((a) => a.minClearance <= clearance), [apps, clearance]);
  const byId = useMemo(() => new Map(apps.map((a) => [a.id, a])), [apps]);
  const wins = useWm((s) => s.wins);
  const lockdown = useSim((s) => s.world.active.some((e) => e.kind === 'lockdown'));
  const unstable = useSim((s) => s.world.active.some((e) => e.kind === 'instability'));
  const { engine } = useSystem();
  const os = useOs();

  const toggleRun = useCallback(() => setRunOpen((o) => !o), []);
  const closeRun = useCallback(() => setRunOpen(false), []);
  useShortcuts(available, toggleRun);

  // Measure the desktop area, then restore the saved layout (or a first-run arrangement) once.
  useEffect(() => {
    const el = areaRef.current;
    if (!el) return;
    const measure = () => useWm.getState().setBounds({ w: el.clientWidth, h: el.clientHeight });
    measure();
    const saved = nvram.get().layout;
    if (saved.length > 0) {
      useWm.getState().hydrate(saved, byId);
    } else {
      const { w: bw, h: bh } = useWm.getState().bounds;
      for (const { id, at } of firstRun) {
        const app = byId.get(id);
        if (!app) continue;
        const wid = useWm.getState().open(app);
        const rect = { x: at.x * bw, y: at.y * bh, w: Math.max(app.minSize.w, at.w * bw), h: Math.max(app.minSize.h, at.h * bh) };
        useWm.getState().resize(wid, rect, app.minSize);
      }
    }
    // Back after a long absence: show what happened before anything else.
    if (engine.getState().world.away) os.openApp('ops', 'away');
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
    // Runs once per mount: layout hydration must not repeat when app lists re-render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Persist layout whenever windows change. NVRAM debounces the actual write.
  useEffect(
    () =>
      useWm.subscribe((s, prev) => {
        if (s.wins === prev.wins) return;
        const layout: LayoutRecord[] = toLayout(s);
        nvram.update((d) => ({ ...d, layout }));
      }),
    [nvram],
  );

  return (
    <div className="desktop" data-lockdown={lockdown || undefined} data-unstable={unstable || undefined}>
      <SysBar apps={byId} />
      <main ref={areaRef} className="desk-area" aria-label="Desktop">
        <Wallpaper />
        {wins.map((w) => {
          const app = byId.get(w.appId);
          return app ? <Window key={w.id} win={w} app={app} /> : null;
        })}
        <SnapPreview />
        <LockdownBanner />
        <Notices />
      </main>
      <Taskbar apps={byId} runOpen={runOpen} onRun={toggleRun} />
      {runOpen ? <Launcher apps={available} onClose={closeRun} /> : null}
    </div>
  );
}

function SnapPreview() {
  const zone = useWm((s) => s.snapPreview);
  const bounds = useWm((s) => s.bounds);
  if (!zone) return null;
  const half = Math.floor(bounds.w / 2);
  const r = zone === 'max' ? { x: 0, y: 0, ...bounds } : { x: zone === 'left' ? 0 : bounds.w - half, y: 0, w: half, h: bounds.h };
  return <div className="snap-preview" style={{ left: r.x + 6, top: r.y + 6, width: r.w - 12, height: r.h - 12 }} />;
}
