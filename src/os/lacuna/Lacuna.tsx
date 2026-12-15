import { useEffect, useRef, useState } from 'react';
import { OLDEST_LACUNA, lacunaMessage, lacunaTime } from '../../engine';
import { useSim, useSystem } from '../system';
import './lacuna.css';

/** The precursor lead. The Second Clock has always been this far ahead. */
const LEAD_MS = 11_040;
/** How long the Second Clock takes to fall back into step once the message is sent. */
const SETTLE_MS = 6_000;

const clock = (ms: number) => {
  const d = new Date(ms);
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())}:${p(d.getUTCSeconds())}.${p(Math.floor(d.getUTCMilliseconds() / 10))}`;
};

type Phase = 'compose' | 'settling' | 'closed';

/**
 * LACUNA: no windows, no system bar, nothing of the Office's. Two clocks and one line.
 * What the operator types here is what Station KV heard on 11 February 1986.
 */
export function Lacuna({ onClose }: { onClose: () => void }) {
  const { engine } = useSystem();
  const flags = useSim((s) => s.flags);
  const sent = lacunaMessage(flags);
  const sentAt = lacunaTime(flags);
  const [phase, setPhase] = useState<Phase>(sent !== null ? 'closed' : 'compose');
  const [text, setText] = useState('');
  const [clockAt, setClockAt] = useState(() => ({ sim: engine.getState().time, wall: 0 }));
  const [settleFrom, setSettleFrom] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    let raf = 0;
    let lastSim = -1;
    let lastWall = 0;
    const loop = () => {
      // Interpolate between 250 ms ticks from the wall clock so the hundredths run smoothly.
      const wall = performance.now();
      const sim = engine.getState().time;
      if (sim !== lastSim) {
        lastSim = sim;
        lastWall = wall;
      }
      setClockAt({ sim: sim + Math.min(250, wall - lastWall), wall });
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [engine]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && phase !== 'settling') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose, phase]);

  useEffect(() => {
    if (phase !== 'settling') return;
    const t = window.setTimeout(() => setPhase('closed'), SETTLE_MS);
    return () => window.clearTimeout(t);
  }, [phase]);

  const send = () => {
    if (!text.trim()) return;
    engine.dispatch({ type: 'lacuna/send', text });
    setSettleFrom(performance.now());
    setPhase('settling');
  };

  let lead = LEAD_MS;
  if (phase === 'settling') {
    const k = Math.max(0, Math.min(1, (clockAt.wall - settleFrom) / SETTLE_MS));
    lead = LEAD_MS * (1 - k * k * (3 - 2 * k));
  } else if (phase === 'closed') lead = 0;

  return (
    <div className="lacuna" role="dialog" aria-modal="true" aria-label="LACUNA" onMouseDown={(e) => {
        if (!(e.target instanceof HTMLButtonElement)) input.current?.focus();
      }}>
      <div className="lacuna-mark">LACUNA</div>
      <div className="lacuna-clocks" aria-live="off">
        <div className="lacuna-clock">
          <span className="lacuna-label">MASTER</span>
          <span className="lacuna-time">{clock(clockAt.sim)}</span>
        </div>
        <div className={`lacuna-clock second${phase === 'closed' ? ' agree' : ''}`}>
          <span className="lacuna-label">SECOND CLOCK</span>
          <span className="lacuna-time">{clock(clockAt.sim + lead)}</span>
          <span className="lacuna-lead">{phase === 'closed' ? 'in step' : `+${(lead / 1000).toFixed(3)} s`}</span>
        </div>
      </div>

      {phase === 'compose' ? (
        <form
          className="lacuna-compose"
          onSubmit={(e) => {
            e.preventDefault();
            send();
          }}
        >
          <p>
            Register {OLDEST_LACUNA} is open. Station KV, 02:51:06, 11 February 1986. Four seconds on 4.1 MHz.
            <br />
            It came from this line driver. It has not been sent yet.
          </p>
          <label className="lacuna-line">
            <span aria-hidden="true">&gt;</span>
            <input
              ref={input}
              autoFocus
              spellCheck={false}
              autoComplete="off"
              maxLength={80}
              aria-label="Message"
              value={text}
              onChange={(e) => setText(e.target.value.toUpperCase())}
            />
          </label>
          <p className="lacuna-hint">
            Enter sends. It can be sent once.{' '}
            <button type="button" className="lacuna-back" onClick={onClose}>
              Leave it unsent (Esc)
            </button>
          </p>
        </form>
      ) : null}

      {phase === 'settling' ? <p className="lacuna-status">keying the line driver ... the second clock is falling back</p> : null}

      {phase === 'closed' ? (
        <div className="lacuna-end">
          <p className="lacuna-heard">
            <span className="lacuna-label">KV · 1986-02-11 02:51:06 Z · received</span>
            {lacunaMessage(engine.getState().flags) ?? sent}
          </p>
          <p>
            {OLDEST_LACUNA} closed{sentAt !== null ? ` at ${new Date(sentAt).toISOString().slice(0, 19).replace('T', ' ')} Z` : ''}. Thirty-two of thirty-three lacunae are
            the Office talking to itself.
          </p>
          <p>The secondary reference agrees with the master for the first time since installation.</p>
          <p className="lacuna-open">PRC-1997-0012 is still open. Its station log is dated 2031. Nothing here can send it. Someone will.</p>
          <p className="lacuna-hint">
            <button type="button" className="lacuna-back" onClick={onClose}>
              Return to T-11 (Esc)
            </button>
          </p>
        </div>
      ) : null}
    </div>
  );
}
