import { useEffect, useRef, useState } from 'react';
import type { Notice } from '../../engine';
import { useOs, useSim, useSystem } from '../system';
import { fmtTime } from './format';

const SHOW_MS = 8000;
const SHOW_CRIT_MS = 16000;
const MAX = 3;

/**
 * Notices from the world, shown briefly above the taskbar. Only notices raised while the
 * operator is watching appear; what happened earlier is in the Operations Center.
 */
export function Notices() {
  const { engine } = useSystem();
  const os = useOs();
  const notices = useSim((s) => s.world.notices);
  const since = useRef(engine.getState().world.noticeSeq);
  const [shown, setShown] = useState<readonly (Notice & { until: number })[]>([]);

  useEffect(() => {
    const fresh = notices.filter((n) => n.seq > since.current);
    if (fresh.length === 0) return;
    since.current = fresh.at(-1)?.seq ?? since.current;
    const now = performance.now();
    setShown((s) => [...s, ...fresh.map((n) => ({ ...n, until: now + (n.level === 'crit' ? SHOW_CRIT_MS : SHOW_MS) }))].slice(-MAX));
  }, [notices]);

  useEffect(() => {
    if (shown.length === 0) return;
    const next = Math.min(...shown.map((n) => n.until)) - performance.now();
    const t = window.setTimeout(() => setShown((s) => s.filter((n) => n.until > performance.now() + 20)), Math.max(50, next));
    return () => window.clearTimeout(t);
  }, [shown]);

  if (shown.length === 0) return null;
  return (
    <div className="notices" role="status" aria-live="polite">
      {shown.map((n) => (
        <button
          key={n.seq}
          type="button"
          className={`notice ${n.level}`}
          onClick={() => {
            if (n.app) os.openApp(n.app, n.arg);
            setShown((s) => s.filter((x) => x.seq !== n.seq));
          }}
        >
          <span className="notice-t">{fmtTime(n.time, true)}Z</span>
          <span className="notice-x">{n.text}</span>
        </button>
      ))}
    </div>
  );
}

/** Lockdown: everything but the terminal is suspended until an override or AXIOM's review. */
export function LockdownBanner() {
  const left = useSim((s) => {
    const e = s.world.active.find((x) => x.kind === 'lockdown');
    return e ? Math.max(0, Math.ceil((e.ends - s.tick) / 4)) : null;
  });
  if (left === null) return null;
  return (
    <div className="lockdown" role="alert">
      <div className="lockdown-word">AXIOM LOCKDOWN</div>
      <div className="lockdown-sub">
        All programs suspended. Enter <b>override &lt;code&gt;</b> at T-11, or wait for review: {Math.floor(left / 60)}:{String(left % 60).padStart(2, '0')}
      </div>
    </div>
  );
}
