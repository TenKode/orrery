import { Glyph } from '../../ui/Glyph';
import type { AppManifest } from '../apps';
import { useSim } from '../system';
import { useWm } from '../windows/store';
import { pidOf } from '../windows/Window';
import { fmtElapsed, fmtMiB } from './format';
import './desktop.css';

export function Taskbar({ apps, runOpen, onRun }: { apps: ReadonlyMap<string, AppManifest>; runOpen: boolean; onRun: () => void }) {
  const wins = useWm((s) => s.wins);
  const focused = useWm((s) => s.focused);
  const uptimeSec = useSim((s) => Math.floor(s.tick / 4));
  const session = useSim((s) => s.session);
  const mem = useSim((s) => Math.round(s.memUsedMiB / 102.4));

  return (
    <footer className="taskbar">
      <button
        type="button"
        className={runOpen ? 'task-run on' : 'task-run'}
        onClick={onRun}
        aria-expanded={runOpen}
        aria-haspopup="menu"
        title="Run (Alt+R)"
        data-run-toggle
      >
        <Glyph id="run" /> RUN
      </button>
      <nav className="task-list" aria-label="Open windows">
        {[...wins]
          .sort((a, b) => Number(a.id.slice(1)) - Number(b.id.slice(1)))
          .map((w) => {
            const app = apps.get(w.appId);
            if (!app) return null;
            const state = w.mode === 'min' ? 'min' : w.id === focused ? 'focus' : 'open';
            return (
              <button
                key={w.id}
                type="button"
                className={`task-item ${state}`}
                aria-pressed={state === 'focus'}
                onClick={() => {
                  const s = useWm.getState();
                  if (w.mode === 'min') s.restore(w.id);
                  else if (w.id === s.focused) s.minimize(w.id);
                  else s.focus(w.id);
                }}
              >
                <Glyph id={app.glyph} />
                <span>{app.title}</span>
                <span className="task-pid">{pidOf(w.id)}</span>
              </button>
            );
          })}
      </nav>
      <span className="task-stat">
        <span className="sysbar-dim">UP</span> {fmtElapsed(uptimeSec * 1000)}
      </span>
      <span className="task-stat">
        <span className="sysbar-dim">SES</span> {session.toString().padStart(3, '0')}
      </span>
      <span className="task-stat">
        <span className="sysbar-dim">MEM</span> {fmtMiB(mem * 102.4)}/64.0G
      </span>
    </footer>
  );
}
