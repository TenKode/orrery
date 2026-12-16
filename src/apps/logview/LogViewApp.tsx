import { useMemo, useState } from 'react';
import type { LogArchive, LogLine } from '../../content/logs';
import { LOG_ARCHIVES, fillLog } from '../../content/logs';
import type { AppProps } from '../../os/apps';
import { useSim, useSystem } from '../../os/system';
import './logview.css';

type Order = 'seq' | 'stamp';

/** LOGVIEW: the archived logs, read as written. Lines whose stamps do not fit are marked, not fixed. */
export function LogViewApp(_props: AppProps) {
  const { engine } = useSystem();
  const clearance = useSim((s) => s.clearance);
  const operator = useSim((s) => s.operator);
  const first = useSim((s) => s.firstContact);
  // The Second Clock moves; a stamp per second is plenty for a log.
  const second = useSim((s) => Math.floor((s.time + 11_040) / 1000) * 1000);
  const fill = useMemo(() => ({ operator, first, second }), [operator, first, second]);
  const flags = useSim((s) => s.flags);
  const [id, setId] = useState(LOG_ARCHIVES[0]?.id ?? '');
  const [query, setQuery] = useState('');
  const [badOnly, setBadOnly] = useState(false);
  const [order, setOrder] = useState<Order>('seq');

  const archive = LOG_ARCHIVES.find((a) => a.id === id);
  const open = archive ? archive.clearance <= clearance : false;

  const rows = useMemo(() => {
    if (!archive || !open) return [];
    const q = query.trim().toLowerCase();
    let out: LogLine[] = archive.lines.map((l) => ({ ...l, stamp: fillLog(l.stamp, fill), text: fillLog(l.text, fill) }));
    if (badOnly) out = out.filter((l) => l.bad);
    if (q) out = out.filter((l) => l.text.toLowerCase().includes(q) || l.src.toLowerCase().includes(q) || l.stamp.includes(q));
    if (order === 'stamp') out = out.slice().sort((a, b) => (a.stamp < b.stamp ? -1 : a.stamp > b.stamp ? 1 : a.seq - b.seq));
    return out;
  }, [archive, open, query, badOnly, order, fill]);

  const pick = (a: LogArchive) => {
    setId(a.id);
    if (a.clearance <= clearance && !flags.includes(`log:${a.id}`)) engine.dispatch({ type: 'flag', flag: `log:${a.id}` });
  };

  const badCount = archive && open ? archive.lines.filter((l) => l.bad).length : 0;

  return (
    <div className="lv">
      <aside className="lv-index" aria-label="Log files">
        <div className="lv-h">/var/log/archive</div>
        <ul>
          {LOG_ARCHIVES.map((a) => {
            const ok = a.clearance <= clearance;
            return (
              <li key={a.id}>
                <button type="button" className={`lv-file${a.id === id ? ' sel' : ''}${ok ? '' : ' sealed'}`} onClick={() => pick(a)} aria-current={a.id === id}>
                  <span className="lv-name">{a.path.split('/').pop()}</span>
                  <span className="lv-c">C{a.clearance}</span>
                  <span className="lv-title">{ok ? a.title : 'sealed'}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>
      <section className="lv-main">
        <div className="lv-bar">
          <label className="lv-grep">
            <span className="label">grep</span>
            <input value={query} onChange={(e) => setQuery(e.target.value)} spellCheck={false} aria-label="Search this log" placeholder="text, source or date" />
          </label>
          <button type="button" className={`ui-btn${badOnly ? ' on' : ''}`} aria-pressed={badOnly} onClick={() => setBadOnly((b) => !b)}>
            Bad stamps · {badCount}
          </button>
          <button type="button" className="ui-btn" onClick={() => setOrder((o) => (o === 'seq' ? 'stamp' : 'seq'))}>
            Order: {order === 'seq' ? 'as written' : 'by stamp'}
          </button>
          <span className="lv-count">
            {rows.length}/{archive && open ? archive.lines.length : 0}
          </span>
        </div>
        {archive && !open ? (
          <div className="lv-sealed">
            <div className="lv-stamp">SEALED</div>
            <p>
              {archive.path} is held at C{archive.clearance}. Your clearance is C{clearance}.
            </p>
          </div>
        ) : (
          <div className="lv-lines selectable" role="log" tabIndex={0} aria-label={archive?.title}>
            {rows.map((l) => (
              <div key={l.seq} className={`lv-line ${l.level}${l.bad ? ' bad' : ''}`}>
                <span className="lv-seq">{String(l.seq).padStart(5, '0')}</span>
                <span className="lv-ts">{l.stamp}</span>
                <span className="lv-src">{l.src}</span>
                <span className="lv-text">{l.text}</span>
              </div>
            ))}
            {rows.length === 0 ? <div className="lv-none">No lines match.</div> : null}
          </div>
        )}
      </section>
    </div>
  );
}
