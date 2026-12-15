import { useEffect, useRef, useState } from 'react';
import { CLEARANCE_NAMES } from '../../engine';
import { Glyph } from '../../ui/Glyph';
import type { AppManifest } from '../apps';
import { SHORTCUTS } from '../shortcuts/useShortcuts';
import { useSim } from '../system';
import { useWm } from '../windows/store';
import './desktop.css';

/** The RUN menu: numbered program list, gated by clearance, fully keyboard operable. */
export function Launcher({ apps, onClose }: { apps: readonly AppManifest[]; onClose: () => void }) {
  const clearance = useSim((s) => s.clearance);
  const [sel, setSel] = useState(0);
  const listRef = useRef<HTMLUListElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    listRef.current?.querySelector<HTMLButtonElement>(`[data-idx="${sel}"]`)?.focus();
  }, [sel]);

  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (rootRef.current?.contains(t) || (t instanceof Element && t.closest('[data-run-toggle]'))) return;
      onClose();
    };
    window.addEventListener('pointerdown', onDown, true);
    return () => window.removeEventListener('pointerdown', onDown, true);
  }, [onClose]);

  const launch = (app: AppManifest) => {
    if (app.minClearance > clearance) return;
    useWm.getState().open(app);
    onClose();
  };

  return (
    <div
      ref={rootRef}
      className="launcher"
      role="menu"
      aria-label="Run program"
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.preventDefault();
          onClose();
        } else if (e.key === 'ArrowDown') {
          e.preventDefault();
          setSel((i) => (i + 1) % apps.length);
        } else if (e.key === 'ArrowUp') {
          e.preventDefault();
          setSel((i) => (i - 1 + apps.length) % apps.length);
        }
      }}
    >
      <div className="launcher-head">
        <span>PROGRAMS</span>
        <span className="sysbar-dim">/sys/bin</span>
      </div>
      <ul ref={listRef} className="launcher-list">
        {apps.map((app, i) => {
          const locked = app.minClearance > clearance;
          return (
            <li key={app.id}>
              <button
                type="button"
                role="menuitem"
                data-idx={i}
                className={locked ? 'launcher-item locked' : 'launcher-item'}
                aria-disabled={locked}
                onClick={() => launch(app)}
                onMouseEnter={() => setSel(i)}
              >
                <span className="launcher-num">{i + 1}</span>
                <Glyph id={app.glyph} />
                <span className="launcher-title">{app.title}</span>
                <span className="launcher-exec">{app.exec}</span>
                <span className="launcher-sum">
                  {locked ? `RESTRICTED: C${app.minClearance} ${CLEARANCE_NAMES[app.minClearance]}` : app.summary}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <dl className="launcher-keys">
        {SHORTCUTS.map((s) => (
          <div key={s.keys}>
            <dt>{s.keys}</dt>
            <dd>{s.action}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}
