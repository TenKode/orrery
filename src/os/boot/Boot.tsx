import { useEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { CLEARANCE_NAMES } from '../../engine';
import { useSim } from '../system';
import type { BootKind } from './script';
import { buildScript } from './script';
import './boot.css';

const SCRAMBLE = '0123456789ABCDEF#%&@$*+=?';

/** Cinematic link-up. Driven by a single clock; every widget is a pure function of elapsed time. */
export function Boot({ kind, onDone }: { kind: BootKind; onDone: () => void }) {
  const operator = useSim((s) => s.operator);
  const session = useSim((s) => s.session);
  const clearance = useSim((s) => s.clearance);
  const script = useMemo(() => buildScript(kind, operator, session, clearance), [kind, operator, session, clearance]);
  const [t, setT] = useState(0);
  const offset = useRef(0);
  const start = useRef(0);
  const done = useRef(false);

  useEffect(() => {
    start.current = performance.now();
    let raf = 0;
    const frame = (now: number) => {
      const el = now - start.current + offset.current;
      setT(el);
      if (el >= script.end) {
        if (!done.current) {
          done.current = true;
          onDone();
        }
        return;
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    const skip = (e: Event) => {
      if (e instanceof KeyboardEvent && (e.altKey || e.ctrlKey || e.metaKey)) return;
      const el = performance.now() - start.current + offset.current;
      // A full boot skips to identification (the operator must see their number); otherwise to the end.
      const target = el < script.skipTo ? script.skipTo : script.end;
      offset.current += target - el;
    };
    window.addEventListener('keydown', skip);
    window.addEventListener('pointerdown', skip);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', skip);
      window.removeEventListener('pointerdown', skip);
    };
  }, [script, onDone]);

  const linking = t >= script.link[0];

  // Lines and widgets in one timeline, so each appears where it happened.
  const items: { at: number; key: string; render: () => ReactNode }[] = script.lines.map((l, i) => ({
    at: l.at,
    key: `l${i}`,
    render: () => (
      <div className={`boot-line ${l.tone ?? ''}`}>
        <span>{l.text}</span>
        {l.status ? <Status line={l} t={t} /> : null}
      </div>
    ),
  }));
  const mem = script.memory;
  if (mem) items.push({ at: mem[0], key: 'mem', render: () => <MemoryWalk t={t} span={mem} /> });
  const chan = script.channel;
  if (chan) items.push({ at: chan[0], key: 'chan', render: () => <Channel t={t} span={chan} fps={script.fingerprints} /> });
  if (script.kind === 'full') items.push({ at: script.auth[0], key: 'auth', render: () => <Auth t={t} span={script.auth} operator={operator} /> });
  items.push({
    at: script.stamp,
    key: 'stamp',
    render: () => (
      <div className="boot-stamp" aria-label={`Clearance C${clearance} ${CLEARANCE_NAMES[clearance]}`}>
        <span className="boot-stamp-lvl">C{clearance}</span>
        <span>{CLEARANCE_NAMES[clearance]}</span>
      </div>
    ),
  });
  items.sort((a, b) => a.at - b.at);

  return (
    <div className={`boot${linking ? ' linking' : ''}`} role="status" aria-live="polite" aria-label="System start-up">
      <div className="boot-col">
        {items
          .filter((it) => it.at <= t)
          .map((it) => (
            <div key={it.key}>{it.render()}</div>
          ))}
      </div>
      {linking ? <Wordmark p={(t - script.link[0]) / (script.link[1] - script.link[0])} /> : null}
      <div className="boot-foot">
        {kind === 'full' && t < script.skipTo ? 'press any key to skip to identification' : 'press any key to continue'}
      </div>
    </div>
  );
}

function Status({ line, t }: { line: { status?: string; doneAt?: number; tone?: string }; t: number }) {
  const pending = line.doneAt !== undefined && t < line.doneAt;
  const dots = pending ? '.'.repeat(1 + (Math.floor(t / 120) % 3)) : '';
  return <span className={`boot-status${pending ? ' pending' : ''}${line.status === 'DISCARD' ? ' warn' : ''}`}>{pending ? dots : line.status}</span>;
}

function MemoryWalk({ t, span }: { t: number; span: readonly [number, number] }) {
  const p = Math.min(1, (t - span[0]) / (span[1] - span[0]));
  const banks = 8;
  return (
    <div className="boot-mem">
      {Array.from({ length: banks }, (_, b) => {
        const bp = Math.max(0, Math.min(1, p * banks - b));
        const addr = Math.floor((b + bp) * 0x200000000).toString(16).toUpperCase().padStart(9, '0');
        const cells = 32;
        const filled = Math.round(bp * cells);
        return (
          <div key={b} className={`boot-mem-row${bp >= 1 ? ' done' : bp > 0 ? ' active' : ''}`}>
            <span>BANK {b}</span>
            <span className="boot-mem-addr">0x{addr}</span>
            <span className="boot-mem-cells">{'█'.repeat(filled)}{'·'.repeat(cells - filled)}</span>
            <span>{bp >= 1 ? '8192 MiB OK' : bp > 0 ? 'walking' : ''}</span>
          </div>
        );
      })}
    </div>
  );
}

function scramble(text: string, p: number, t: number): string {
  const n = Math.floor(p * text.length);
  let out = text.slice(0, n);
  for (let i = n; i < text.length; i++) {
    const c = text[i] as string;
    out += c === ':' ? ':' : SCRAMBLE[(i * 7 + Math.floor(t / 40)) % SCRAMBLE.length];
  }
  return out;
}

function Channel({ t, span, fps }: { t: number; span: readonly [number, number]; fps: readonly [string, string] }) {
  const p = Math.min(1, (t - span[0]) / (span[1] - span[0]));
  const a = Math.min(1, p * 1.6);
  const b = Math.max(0, Math.min(1, p * 1.6 - 0.6));
  return (
    <div className="boot-chan">
      <svg viewBox="0 0 520 70" className="boot-chan-svg" aria-hidden="true">
        <rect x="1" y="20" width="110" height="30" />
        <rect x="409" y="20" width="110" height="30" />
        <text x="56" y="39">T-11</text>
        <text x="464" y="39">ORRERY-1</text>
        <line x1="111" y1="30" x2={111 + 298 * a} y2="30" />
        <line x1="409" y1="40" x2={409 - 298 * b} y2="40" />
        {p >= 1 ? <text x="260" y="14" className="ok">KEYED</text> : <text x="260" y="14">DH-Q4 EXCHANGE</text>}
      </svg>
      <div className="boot-fp">
        <span>host</span> {scramble(fps[0], a, t)}
      </div>
      <div className="boot-fp">
        <span>term</span> {scramble(fps[1], b, t)}
      </div>
    </div>
  );
}

function Auth({ t, span, operator }: { t: number; span: readonly [number, number]; operator: string }) {
  const el = t - span[0];
  const typed = operator.slice(0, Math.floor(el / 90));
  const traceP = Math.max(0, Math.min(1, (el - 1400) / 1400));
  const accepted = el >= span[1] - span[0] - 200;
  const pts: string[] = [];
  for (let i = 0; i <= 120 * traceP; i++) {
    const x = i * 4;
    const y = 30 + Math.sin(i * 0.35) * 10 * Math.exp(-((i - 60) ** 2) / 900) + Math.sin(i * 1.7) * 2;
    pts.push(`${x},${y.toFixed(1)}`);
  }
  return (
    <div className="boot-auth">
      <div className="boot-auth-row">
        <span className="boot-auth-label">OPERATOR</span>
        <span className="boot-auth-field">
          {typed}
          {typed.length < operator.length ? <span className="boot-caret">{'█'}</span> : null}
        </span>
      </div>
      <div className="boot-auth-row">
        <span className="boot-auth-label">TRACE</span>
        <svg className="boot-trace" viewBox="0 0 484 60" aria-hidden="true">
          <line x1="0" y1="30" x2="484" y2="30" className="axis" />
          <polyline points={pts.join(' ')} />
        </svg>
      </div>
      <div className={`boot-auth-result${accepted ? ' on' : ''}`}>{accepted ? 'IDENTITY ACCEPTED' : traceP > 0 ? 'MATCHING' : ''}</div>
    </div>
  );
}

function Wordmark({ p }: { p: number }) {
  const q = Math.min(1, p * 1.4);
  const fade = Math.max(0, (p - 0.75) / 0.25);
  return (
    <div className="boot-mark" style={{ opacity: 1 - fade }}>
      <svg viewBox="-200 -80 400 160" aria-hidden="true">
        {[60, 100, 140, 180].map((rx, i) => (
          <ellipse key={rx} rx={rx} ry={rx * 0.32} pathLength={1} strokeDasharray="1 1" strokeDashoffset={1 - Math.min(1, q * 1.3 - i * 0.12)} />
        ))}
        <rect x="-4" y="-4" width="8" height="8" />
      </svg>
      <div className="boot-mark-word">ORRERY</div>
      <div className="boot-mark-sub">OFFICE OF QUIET CONTINUITY</div>
    </div>
  );
}
