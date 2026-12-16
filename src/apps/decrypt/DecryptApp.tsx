import { useEffect, useMemo, useRef, useState } from 'react';
import type { ChecksumPuzzle, Puzzle, RotorPuzzle, SignalPuzzle, SubstitutionPuzzle, VigenerePuzzle } from '../../content/puzzles';
import { PUZZLES, puzzleById } from '../../content/puzzles';
import type { Attempt } from '../../engine/puzzles';
import {
  applyMapping,
  blockOk,
  check,
  checksumBlocks,
  demodulate,
  letterCounts,
  readMorse,
  rotor,
  rotorCipher,
  signalSamples,
  substitutionCipher,
  vigenere,
} from '../../engine/puzzles';
import type { AppProps } from '../../os/apps';
import { useAppRequest } from '../../os/requests';
import { useSim, useSystem } from '../../os/system';
import { INK, prepare, useElementSize } from '../../ui/canvas';
import './decrypt.css';

/** CRYPTD: the decryption workbench. Every cipher is worked by hand; nothing is a progress bar. */
export function DecryptApp(_props: AppProps) {
  const clearance = useSim((s) => s.clearance);
  const flags = useSim((s) => s.flags);
  const [id, setId] = useState<string>(() => PUZZLES.find((p) => p.clearance <= clearance && !flags.includes(`solved:${p.id}`))?.id ?? PUZZLES[0]?.id ?? '');

  const req = useAppRequest('decrypt');
  const [seenReq, setSeenReq] = useState(0);
  if (req && req.seq !== seenReq) {
    setSeenReq(req.seq);
    const p = puzzleById(req.arg.toLowerCase()) ?? PUZZLES.find((x) => x.file.toUpperCase() === req.arg.toUpperCase());
    if (p) setId(p.id);
  }

  const p = puzzleById(id);
  return (
    <div className="dec">
      <aside className="dec-index" aria-label="Enciphered material">
        <div className="dec-h">Material</div>
        <ul>
          {PUZZLES.map((x) => {
            const open = x.clearance <= clearance;
            const solved = flags.includes(`solved:${x.id}`);
            return (
              <li key={x.id}>
                <button type="button" className={`dec-row${x.id === id ? ' sel' : ''}${open ? '' : ' sealed'}`} onClick={() => setId(x.id)} aria-current={x.id === id}>
                  <span className="dec-kind">{x.kind.toUpperCase()}</span>
                  <span className="dec-title">{open ? x.title : `sealed until C${x.clearance}`}</span>
                  <span className="dec-state">{solved ? 'DECRYPTED' : open ? 'OPEN' : `C${x.clearance}`}</span>
                </button>
              </li>
            );
          })}
        </ul>
      </aside>
      <section className="dec-bench">{p ? <Bench key={p.id} p={p} /> : null}</section>
    </div>
  );
}

function Bench({ p }: { p: Puzzle }) {
  const { engine } = useSystem();
  const clearance = useSim((s) => s.clearance);
  const solved = useSim((s) => s.flags.includes(`solved:${p.id}`));
  const hints = useSim((s) => [1, 2].filter((n) => s.flags.includes(`hint:${p.id}:${n}`)).length);
  const submit = (a: Attempt) => {
    if (check(p, a)) engine.dispatch({ type: 'puzzle/solve', id: p.id, attempt: a });
  };
  if (p.clearance > clearance) {
    return (
      <div className="dec-sealed">
        <div className="dec-stamp">SEALED</div>
        <p>
          {p.file} is held at C{p.clearance}. The workbench will not load it for you.
        </p>
      </div>
    );
  }
  return (
    <div className="dec-work">
      <header className="dec-head">
        <div>
          <div className="dec-name phosphor">{p.title}</div>
          <div className="dec-meta">
            {p.dept} · {p.file} · {p.kind}
          </div>
        </div>
        {solved ? <span className="dec-ok">PLAINTEXT RECOVERED</span> : null}
      </header>
      <p className="dec-brief">{p.brief}</p>
      <div className="dec-tool">
        {p.kind === 'substitution' ? (
          <Substitution p={p} solved={solved} submit={submit} />
        ) : p.kind === 'vigenere' ? (
          <Vigenere p={p} solved={solved} submit={submit} />
        ) : p.kind === 'rotor' ? (
          <Rotors p={p} solved={solved} submit={submit} />
        ) : p.kind === 'signal' ? (
          <Signal p={p} solved={solved} submit={submit} />
        ) : (
          <Checksum p={p} solved={solved} submit={submit} />
        )}
      </div>
      <footer className="dec-foot">
        {solved ? (
          <p className="dec-after">{p.after}</p>
        ) : (
          <>
            <ol className="dec-hints">
              {p.hints.slice(0, hints).map((h, i) => (
                <li key={i}>{h}</li>
              ))}
            </ol>
            <button type="button" className="ui-btn" disabled={hints >= 2} onClick={() => engine.dispatch({ type: 'puzzle/hint', id: p.id })}>
              {hints >= 2 ? 'No more hints' : `Hint ${hints + 1} of 2 · AXIOM notes it`}
            </button>
          </>
        )}
      </footer>
    </div>
  );
}

type ToolProps<P> = { p: P; solved: boolean; submit: (a: Attempt) => void };

// ---------------------------------------------------------------- substitution

function Substitution({ p, solved, submit }: ToolProps<SubstitutionPuzzle>) {
  const cipher = useMemo(() => substitutionCipher(p), [p]);
  const counts = useMemo(() => letterCounts(cipher), [cipher]);
  const letters = useMemo(() => Object.keys(counts).sort((a, b) => (counts[b] ?? 0) - (counts[a] ?? 0) || a.localeCompare(b)), [counts]);
  const truth = useMemo(() => Object.fromEntries([...p.alphabet].map((c, i) => [c, String.fromCharCode(65 + i)])), [p]);
  const [map, setMap] = useState<Record<string, string>>(() => (solved ? truth : {}));
  const [sel, setSel] = useState<string | null>(null);
  const max = Math.max(...Object.values(counts));

  const assign = (c: string, plain: string) => {
    setMap((m) => {
      const next: Record<string, string> = {};
      for (const [k, v] of Object.entries(m)) if (v !== plain && k !== c) next[k] = v;
      if (plain) next[c] = plain;
      if (letters.every((l) => next[l])) submit({ kind: 'substitution', mapping: next });
      return next;
    });
  };

  return (
    <div
      className="dec-sub"
      tabIndex={0}
      onKeyDown={(e) => {
        if (!sel || solved) return;
        if (/^[a-z]$/i.test(e.key)) {
          assign(sel, e.key.toUpperCase());
          const i = letters.indexOf(sel);
          setSel(letters[i + 1] ?? null);
          e.preventDefault();
        } else if (e.key === 'Backspace' || e.key === 'Delete') {
          assign(sel, '');
          e.preventDefault();
        }
      }}
    >
      <div className="dec-freq" role="group" aria-label="Cipher letters by frequency. Select one, then type the letter it stands for.">
        {letters.map((c) => (
          <button key={c} type="button" className={`dec-bar${sel === c ? ' sel' : ''}${map[c] ? ' set' : ''}`} onClick={() => setSel(c)} disabled={solved}>
            <span className="dec-bar-fill" style={{ height: `${((counts[c] ?? 0) / max) * 100}%` }} />
            <span className="dec-bar-c">{c}</span>
            <span className="dec-bar-p">{map[c] ?? '·'}</span>
          </button>
        ))}
      </div>
      <p className="dec-help">Select a cipher letter, then type the plain letter it stands for. Backspace clears it.</p>
      <Pairs cipher={cipher} plain={applyMapping(cipher, map)} sel={sel} onPick={solved ? undefined : setSel} />
    </div>
  );
}

/** Cipher above, working plaintext below, letter by letter. */
function Pairs({ cipher, plain, sel, onPick }: { cipher: string; plain: string; sel?: string | null; onPick?: ((c: string) => void) | undefined }) {
  const words = useMemo(() => {
    const out: { c: string; p: string }[][] = [];
    let i = 0;
    for (const w of cipher.split(' ')) {
      out.push([...w].map((ch, k) => ({ c: ch, p: plain[i + k] ?? '' })));
      i += w.length + 1;
    }
    return out;
  }, [cipher, plain]);
  return (
    <div className="dec-pairs selectable">
      {words.map((w, wi) => (
        <span key={wi} className="dec-word">
          {w.map((x, i) => {
            const letter = x.c >= 'A' && x.c <= 'Z';
            return (
              <span
                key={i}
                className={`dec-cell${letter && x.c === sel ? ' sel' : ''}`}
                onClick={letter && onPick ? () => onPick(x.c) : undefined}
              >
                <span className="c">{x.c}</span>
                <span className={`p${x.p === '_' ? ' gap' : ''}`}>{letter ? x.p : x.c}</span>
              </span>
            );
          })}
        </span>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- running key

function Vigenere({ p, solved, submit }: ToolProps<VigenerePuzzle>) {
  const cipher = useMemo(() => vigenere(p.plain, p.key), [p]);
  const [key, setKey] = useState(solved ? p.key : '');
  const plain = key ? vigenere(cipher, key, true) : cipher.replace(/[A-Z]/g, '_');
  return (
    <div className="dec-vig">
      <label className="dec-field">
        <span className="label">key</span>
        <input
          className="ui-input"
          value={key}
          disabled={solved}
          spellCheck={false}
          maxLength={16}
          onChange={(e) => {
            const k = e.target.value.toUpperCase().replace(/[^A-Z]/g, '');
            setKey(k);
            submit({ kind: 'vigenere', key: k });
          }}
          aria-label="Running key"
        />
      </label>
      <Pairs cipher={cipher} plain={plain} />
    </div>
  );
}

// ---------------------------------------------------------------- rotors

function Rotors({ p, solved, submit }: ToolProps<RotorPuzzle>) {
  const cipher = useMemo(() => rotorCipher(p), [p]);
  const [pos, setPos] = useState<[number, number, number]>(solved ? [...p.rotors] : [0, 0, 0]);
  const plain = rotor(cipher, pos, true);
  const turn = (i: number, d: number) => {
    const next = [...pos] as [number, number, number];
    next[i] = (((next[i] ?? 0) + d) % 26 + 26) % 26;
    setPos(next);
    submit({ kind: 'rotor', rotors: next });
  };
  return (
    <div className="dec-rot">
      <div className="dec-drums">
        {(['FAST', 'MIDDLE', 'SLOW'] as const).map((name, i) => (
          <div key={name} className="dec-drum">
            <span className="label">{name}</span>
            <button type="button" className="ui-btn" disabled={solved} onClick={() => turn(i, -1)} aria-label={`${name} rotor back`}>
              ▲
            </button>
            <Drum value={pos[i] ?? 0} />
            <button type="button" className="ui-btn" disabled={solved} onClick={() => turn(i, 1)} aria-label={`${name} rotor forward`}>
              ▼
            </button>
            <span className="dec-drum-n">{String(pos[i]).padStart(2, '0')}</span>
          </div>
        ))}
      </div>
      <Pairs cipher={cipher} plain={plain} />
    </div>
  );
}

/** A wireframe drum: the letter in the window and its neighbours foreshortened above and below. */
function Drum({ value }: { value: number }) {
  const rows = [-2, -1, 0, 1, 2];
  return (
    <svg className="dec-drum-svg" width="44" height="74" viewBox="-22 -37 44 74" aria-hidden="true">
      <path d="M-18 -34 Q0 -38 18 -34 M-18 34 Q0 38 18 34 M-18 -34 V34 M18 -34 V34" />
      <rect x="-18" y="-9" width="36" height="18" className="win" />
      {rows.map((r) => {
        const y = Math.sin((r * Math.PI) / 6) * 30;
        const scale = Math.cos((r * Math.PI) / 6);
        return (
          <text key={r} x="0" y={y + 4 * scale} transform={`scale(1 ${scale.toFixed(2)})`} className={r === 0 ? 'now' : ''} style={{ transformOrigin: `0 ${y}px` }}>
            {String.fromCharCode(65 + ((value + r + 26) % 26))}
          </text>
        );
      })}
    </svg>
  );
}

// ---------------------------------------------------------------- signal

function Signal({ p, solved, submit }: ToolProps<SignalPuzzle>) {
  const samples = useMemo(() => signalSamples(p), [p]);
  const [smooth, setSmooth] = useState(0.2);
  const [threshold, setThreshold] = useState(0.2);
  const [word, setWord] = useState(solved ? p.answer : '');
  const keyed = useMemo(() => demodulate(samples, smooth, threshold), [samples, smooth, threshold]);
  const reading = useMemo(() => readMorse(keyed), [keyed]);
  const box = useRef<HTMLDivElement>(null);
  const size = useElementSize(box);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const ctx = prepare(canvas.current, size.w, 180);
    if (!ctx) return;
    const w = size.w;
    const h = 180;
    const n = samples.length;
    const yRaw = (v: number) => 70 - v * 45;
    ctx.strokeStyle = INK.grid;
    for (let x = 0; x < w; x += 40) {
      ctx.beginPath();
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, h);
      ctx.stroke();
    }
    // Raw trace.
    ctx.strokeStyle = INK.faint;
    ctx.beginPath();
    for (let x = 0; x < w; x++) {
      const v = samples[Math.floor((x / w) * n)] ?? 0;
      if (x === 0) ctx.moveTo(x, yRaw(v));
      else ctx.lineTo(x, yRaw(v));
    }
    ctx.stroke();
    // Filtered trace and threshold.
    let y = 0;
    const a = Math.max(0.01, 1 - smooth);
    ctx.strokeStyle = INK.hi;
    ctx.beginPath();
    const step = n / w;
    let idx = 0;
    for (let x = 0; x < w; x++) {
      const end = Math.floor((x + 1) * step);
      for (; idx < end; idx++) y += a * ((samples[idx] ?? 0) - y);
      if (x === 0) ctx.moveTo(x, yRaw(y));
      else ctx.lineTo(x, yRaw(y));
    }
    ctx.stroke();
    ctx.strokeStyle = INK.dim;
    ctx.setLineDash([2, 3]);
    ctx.beginPath();
    ctx.moveTo(0, yRaw(threshold));
    ctx.lineTo(w, yRaw(threshold));
    ctx.stroke();
    ctx.setLineDash([]);
    // Keyed output.
    ctx.fillStyle = INK.ink;
    for (let x = 0; x < w; x++) if (keyed[Math.floor((x / w) * n)]) ctx.fillRect(x, 150, 1, 18);
    ctx.fillStyle = INK.dim;
    ctx.font = '10px JetBrains Mono, monospace';
    ctx.fillText('RAW / FILTERED', 4, 12);
    ctx.fillText('KEYED', 4, 146);
  }, [samples, smooth, threshold, keyed, size.w]);

  return (
    <div className="dec-sig" ref={box}>
      <canvas ref={canvas} style={{ width: size.w, height: 180 }} role="img" aria-label="Oscilloscope trace of the carrier" />
      <div className="dec-sliders">
        <label>
          <span className="label">filter</span>
          <input type="range" min={0} max={0.97} step={0.01} value={smooth} onChange={(e) => setSmooth(Number(e.target.value))} aria-label="Low-pass filter" />
          <span className="num">{smooth.toFixed(2)}</span>
        </label>
        <label>
          <span className="label">threshold</span>
          <input type="range" min={-0.2} max={1.2} step={0.01} value={threshold} onChange={(e) => setThreshold(Number(e.target.value))} aria-label="Threshold" />
          <span className="num">{threshold.toFixed(2)}</span>
        </label>
      </div>
      <div className="dec-reading">
        <span className="label">demodulator reads</span> <b>{reading || '—'}</b>
      </div>
      <form
        className="dec-field"
        onSubmit={(e) => {
          e.preventDefault();
          submit({ kind: 'signal', word });
        }}
      >
        <span className="label">word</span>
        <input className="ui-input" value={word} disabled={solved} onChange={(e) => setWord(e.target.value.toUpperCase())} aria-label="Decoded word" spellCheck={false} />
        <button type="submit" className="ui-btn" disabled={solved || !word}>
          Submit
        </button>
      </form>
    </div>
  );
}

// ---------------------------------------------------------------- checksum

function Checksum({ p, solved, submit }: ToolProps<ChecksumPuzzle>) {
  const { engine } = useSystem();
  const blocks = useMemo(() => checksumBlocks(p), [p]);
  const [summed, setSummed] = useState<ReadonlySet<number>>(new Set());
  return (
    <div className="dec-chk">
      <table className="dec-hex">
        <thead>
          <tr>
            <th>BLK</th>
            <th>BYTES</th>
            <th>SUM</th>
            <th>CALC</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {blocks.map((b, i) => {
            const shown = summed.has(i);
            const calc = b.bytes.reduce((a, x) => (a + x) & 0xff, 0);
            return (
              <tr key={i} className={shown && !blockOk(b) ? 'bad' : ''}>
                <td className="num">{String(i).padStart(2, '0')}</td>
                <td className="hex">{b.bytes.map((x) => x.toString(16).padStart(2, '0')).join(' ')}</td>
                <td className="num">{b.sum.toString(16).padStart(2, '0')}</td>
                <td className="num">
                  {shown ? (
                    calc.toString(16).padStart(2, '0')
                  ) : (
                    <button type="button" className="dec-mini" onClick={() => setSummed((s) => new Set([...s, i]))} disabled={solved}>
                      sum
                    </button>
                  )}
                </td>
                <td>
                  <button
                    type="button"
                    className="dec-mini"
                    disabled={solved}
                    onClick={() => {
                      if (check(p, { kind: 'checksum', block: i })) submit({ kind: 'checksum', block: i });
                      else engine.dispatch({ type: 'log', src: 'cryptd', text: `${p.file}: block ${i} restored from parity; dump still fails to load`, level: 'warn' });
                    }}
                  >
                    restore
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {solved ? <pre className="dec-plain selectable">{p.plain}</pre> : null}
    </div>
  );
}
