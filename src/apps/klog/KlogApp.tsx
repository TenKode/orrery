import { useEffect, useMemo, useRef, useState } from 'react';
import type { LogEntry } from '../../engine';
import type { AppProps } from '../../os/apps';
import { fmtTime } from '../../os/desktop/format';
import { useSim } from '../../os/system';
import './klog.css';

/** KLOG: live tail of the kernel message buffer. Scrolling up pauses follow; a filter narrows by source or text. */
export function KlogApp(_props: AppProps) {
  const log = useSim((s) => s.log);
  const [filter, setFilter] = useState('');
  const [follow, setFollow] = useState(true);
  const scroller = useRef<HTMLDivElement>(null);

  const rows = useMemo(() => {
    const f = filter.trim().toLowerCase();
    if (!f) return log;
    return log.filter((e) => e.src.toLowerCase().includes(f) || e.text.toLowerCase().includes(f));
  }, [log, filter]);

  useEffect(() => {
    const el = scroller.current;
    if (el && follow) el.scrollTop = el.scrollHeight;
  }, [rows, follow]);

  const counts = useMemo(() => {
    let warn = 0;
    let crit = 0;
    for (const e of log) {
      if (e.level === 'warn') warn++;
      else if (e.level === 'crit') crit++;
    }
    return { warn, crit };
  }, [log]);

  return (
    <div className="klog">
      <div className="klog-bar">
        <label className="klog-filter">
          <span className="label">grep</span>
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            spellCheck={false}
            aria-label="Filter messages by source or text"
            placeholder="src or text"
          />
        </label>
        <span className="klog-count">
          {rows.length}/{log.length} · <span className={counts.warn ? 'klog-w' : ''}>{counts.warn} warn</span> ·{' '}
          <span className={counts.crit ? 'klog-c' : ''}>{counts.crit} crit</span>
        </span>
        <button type="button" className={follow ? 'klog-follow on' : 'klog-follow'} aria-pressed={follow} onClick={() => setFollow((f) => !f)}>
          {follow ? 'FOLLOW' : 'PAUSED'}
        </button>
      </div>
      <div
        ref={scroller}
        className="klog-lines selectable"
        tabIndex={0}
        role="log"
        aria-live="off"
        onWheel={(e) => {
          if (e.deltaY < 0 && follow) setFollow(false);
        }}
        onScroll={(e) => {
          const el = e.currentTarget;
          if (!follow && el.scrollHeight - el.scrollTop - el.clientHeight < 4) setFollow(true);
        }}
      >
        {rows.map((e) => (
          <Line key={e.seq} e={e} />
        ))}
      </div>
    </div>
  );
}

function Line({ e }: { e: LogEntry }) {
  const frac = Math.floor((e.time % 1000) / 10)
    .toString()
    .padStart(2, '0');
  return (
    <div className={`klog-line ${e.level}`}>
      <span className="klog-seq">{e.seq.toString().padStart(6, '0')}</span>
      <span className="klog-time">
        {fmtTime(e.time)}.{frac}
      </span>
      <span className="klog-src">{e.src}</span>
      <span className="klog-text">{e.text}</span>
    </div>
  );
}
