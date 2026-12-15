import { useCallback, useEffect, useRef, useState } from 'react';
import type { Notice } from '../engine';
import { TerminalView } from '../apps';
import type { TerminalHandle } from '../apps';
import { CLEARANCE_NAMES } from '../engine';
import { useSim, useSystem } from '../os/system';
import './mobile.css';

const VERBS: readonly { label: string; insert: string }[] = [
  { label: 'help', insert: 'help' },
  { label: 'ls -a', insert: 'ls -a ' },
  { label: 'cd', insert: 'cd ' },
  { label: 'cat', insert: 'cat ' },
  { label: 'archive', insert: 'archive ' },
  { label: 'status', insert: 'status' },
  { label: 'mail', insert: 'mail' },
  { label: 'ops', insert: 'ops' },
  { label: 'clearance', insert: 'clearance' },
  { label: '/', insert: '/' },
  { label: '..', insert: '..' },
];

/** Handheld link: the terminal alone, with a touch command bar. */
export function MobileShell() {
  const operator = useSim((s) => s.operator);
  const clearance = useSim((s) => s.clearance);
  const handle = useRef<TerminalHandle | null>(null);
  const onReady = useCallback((h: TerminalHandle) => {
    handle.current = h;
  }, []);

  return (
    <div className="mob">
      <div className="mob-head">
        <span>ORRERY · HANDHELD</span>
        <span>
          {operator} · C{clearance} {CLEARANCE_NAMES[clearance]}
        </span>
      </div>
      <MobileNotice />
      <div className="mob-term">
        <TerminalView focused onReady={onReady} />
      </div>
      <nav className="mob-bar" aria-label="Command shortcuts">
        <div className="mob-verbs">
          {VERBS.map((v) => (
            <button key={v.label} type="button" onPointerDown={(e) => e.preventDefault()} onClick={() => handle.current?.insert(v.insert)}>
              {v.label}
            </button>
          ))}
        </div>
        <div className="mob-keys">
          <button type="button" onPointerDown={(e) => e.preventDefault()} onClick={() => handle.current?.historyUp()} aria-label="Previous command">
            HIST
          </button>
          <button type="button" onPointerDown={(e) => e.preventDefault()} onClick={() => handle.current?.tab()} aria-label="Complete">
            TAB
          </button>
          <button type="button" className="go" onPointerDown={(e) => e.preventDefault()} onClick={() => handle.current?.submit()} aria-label="Run command">
            RUN
          </button>
        </div>
      </nav>
    </div>
  );
}

/** The latest notice raised while the operator is watching, for a few seconds. */
function MobileNotice() {
  const { engine } = useSystem();
  const notices = useSim((s) => s.world.notices);
  const since = useRef(engine.getState().world.noticeSeq);
  const [shown, setShown] = useState<Notice | null>(null);
  useEffect(() => {
    const last = notices.at(-1);
    if (!last || last.seq <= since.current) return;
    since.current = last.seq;
    setShown(last);
    const t = window.setTimeout(() => setShown(null), last.level === 'crit' ? 14_000 : 7_000);
    return () => window.clearTimeout(t);
  }, [notices]);
  if (!shown) return null;
  return (
    <div className={`mob-notice ${shown.level}`} role="status">
      {shown.text}
    </div>
  );
}
