import { useEffect, useMemo, useRef, useState } from 'react';
import { LAND, LAND_COLS, LAND_ROWS, LAND_STEP } from '../../content/land';
import type { Capture, Fix } from '../../engine';
import { T11_PROFILE, TOPOLOGY, archiveCaptures, captureBearing, destination, driftMatch, driftProfile, greatCircleKm, liveCaptures, triangulate, waveform } from '../../engine';
import type { AppProps } from '../../os/apps';
import { useOs, useSim, useSystem } from '../../os/system';
import { FONT, INK, prepare, useElementSize } from '../../ui/canvas';
import './signal.css';

const topo = TOPOLOGY;
const LAT_TOP = 82;
const LAT_BOTTOM = -62;

const day = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const hms = (ms: number) => new Date(ms).toISOString().slice(11, 19);

/** SIGAN: waveform, spectrogram and direction-finding on precursor captures. */
export function SignalApp(_props: AppProps) {
  const { engine } = useSystem();
  const os = useOs();
  const clearance = useSim((s) => s.clearance);
  const packets = useSim((s) => s.net.packets);
  const flags = useSim((s) => s.flags);

  // Live captures leave the packet ring quickly; keep the ones this window has seen.
  const [kept, setKept] = useState<readonly Capture[]>([]);
  const live = useMemo(() => liveCaptures(packets), [packets]);
  const [seenLive, setSeenLive] = useState(live);
  if (seenLive !== live) {
    setSeenLive(live);
    const fresh = live.filter((c) => !kept.some((k) => k.register === c.register));
    if (fresh.length) setKept(kept.concat(fresh).slice(-12));
  }
  const captures = useMemo(() => [...archiveCaptures(clearance), ...kept.slice().reverse()], [clearance, kept]);

  const [sel, setSel] = useState<string>(() => captures[0]?.register ?? '');
  const [use, setUse] = useState<ReadonlySet<string>>(() => new Set());
  const [fix, setFix] = useState<Fix | null>(null);
  const [fixNote, setFixNote] = useState<string | null>(null);
  const cap = captures.find((c) => c.register === sel) ?? captures[0];

  const toggle = (r: string) => {
    const next = new Set(use);
    if (next.has(r)) next.delete(r);
    else next.add(r);
    setUse(next);
    setFix(null);
    setFixNote(null);
  };

  const solve = () => {
    const chosen = captures.filter((c) => use.has(c.register));
    const f = triangulate(chosen);
    if (!f) {
      setFix(null);
      setFixNote('No fix. Bearings from at least two different stations are needed.');
      return;
    }
    setFix(f);
    const stations = new Set(chosen.map((c) => c.station)).size;
    if (f.nearest === 'ORRERY-1' && f.nearestKm < 150) {
      setFixNote(stations >= 3 ? 'The source is inside the Office. Rack 11, Sublevel B4: terminal T-11.' : 'Two stations agree. A third would settle it.');
      if (stations >= 3 && !flags.includes('fix:t11')) {
        engine.dispatch({ type: 'flag', flag: 'fix:t11' });
        engine.dispatch({ type: 'log', src: 'sigan', text: 'direction-finding fix on precursor source: ORRERY-1, rack 11', level: 'warn' });
      }
    } else setFixNote(null);
  };

  return (
    <div className="sig">
      <aside className="sig-index" aria-label="Captures">
        <div className="sig-h">Captures · {captures.length}</div>
        <ul>
          {captures.map((c) => {
            const st = topo.nodes[c.station];
            return (
              <li key={c.register} className={`sig-row${c.register === cap?.register ? ' sel' : ''}${c.live ? ' live' : ''}`}>
                <input type="checkbox" aria-label={`Use ${c.register} in fix`} checked={use.has(c.register)} onChange={() => toggle(c.register)} />
                <button type="button" onClick={() => setSel(c.register)} aria-current={c.register === cap?.register}>
                  <span className="sig-reg">{c.register}</span>
                  <span className="sig-st">{st?.id.replace('SIGHT-', '') ?? '?'}</span>
                  <span className="sig-when">{c.live ? hms(c.time) : day(c.time)}</span>
                  <span className="sig-note">{c.note}</span>
                </button>
              </li>
            );
          })}
        </ul>
        <div className="sig-foot">Tick captures to plot their bearings. Live captures are kept while this window is open.</div>
      </aside>
      <section className="sig-main">
        {cap ? <Analysis key={cap.register} c={cap} clearance={clearance} onDoc={(d) => os.openApp('archive', d)} /> : <div className="sig-empty">No captures on file.</div>}
        <div className="sig-df">
          <div className="sig-df-head">
            <span className="label">Direction finding</span>
            <span className="sig-df-n">{use.size} bearing{use.size === 1 ? '' : 's'}</span>
            <button type="button" className="ui-btn" onClick={solve} disabled={use.size < 2}>
              Fix
            </button>
            <button type="button" className="ui-btn" onClick={() => setUse(new Set(captures.map((c) => c.register)))}>
              All
            </button>
            {fix ? (
              <span className="sig-fix">
                {Math.abs(fix.lat).toFixed(2)}
                {fix.lat >= 0 ? 'N' : 'S'} {Math.abs(fix.lon).toFixed(2)}
                {fix.lon >= 0 ? 'E' : 'W'} ±{Math.max(1, fix.spreadKm).toFixed(0)} km · nearest {fix.nearest} {fix.nearestKm.toFixed(0)} km
              </span>
            ) : null}
          </div>
          {fixNote ? <div className={`sig-fixnote${fix?.nearest === 'ORRERY-1' ? ' hot' : ''}`}>{fixNote}</div> : null}
          <DfMap captures={captures.filter((c) => use.has(c.register))} fix={fix} />
        </div>
      </section>
    </div>
  );
}

function Analysis({ c, clearance, onDoc }: { c: Capture; clearance: number; onDoc: (doc: string) => void }) {
  const st = topo.nodes[c.station];
  const match = driftMatch(driftProfile(c, 64), T11_PROFILE);
  // The match only means something once the operator has seen LEDGER's 2010 comparison.
  const named = clearance >= 4;
  return (
    <div className="sig-an">
      <header className="sig-an-head">
        <div>
          <div className="sig-title phosphor">{c.register}</div>
          <div className="sig-meta">
            {st?.name ?? '?'} · {new Date(c.time).toISOString().slice(0, 19).replace('T', ' ')} Z · 4.1 MHz · bearing {captureBearing(c).toFixed(1)}°
          </div>
        </div>
        {c.doc ? (
          <button type="button" className="ui-btn" onClick={() => onDoc(c.doc ?? '')}>
            {c.doc}
          </button>
        ) : null}
      </header>
      <Scope c={c} />
      <div className="sig-pair">
        <Waterfall c={c} />
        <dl className="sig-read">
          <div>
            <dt>Lead</dt>
            <dd>+{c.lead.toFixed(3)} s</dd>
          </div>
          <div>
            <dt>Echo</dt>
            <dd>{c.register === 'PRC-1986-0007' || c.register === 'PRC-1997-0012' ? 'none on file' : 'matched'}</dd>
          </div>
          <div>
            <dt>Drift match</dt>
            <dd className={named && match > 0.95 ? 'hot' : ''}>{named ? (match > 0.95 ? `T-11 line driver · ${match.toFixed(3)}` : `no equipment on file · ${match.toFixed(3)}`) : 'no catalogue entry'}</dd>
          </div>
          <div>
            <dt>Range</dt>
            <dd>{st ? `${greatCircleKm(st.lat, st.lon, topo.nodes[topo.core]?.lat ?? 0, topo.nodes[topo.core]?.lon ?? 0).toFixed(0)} km to the core` : '?'}</dd>
          </div>
        </dl>
      </div>
    </div>
  );
}

/** Amplitude over the capture window, with the carrier and the reference marked. */
function Scope({ c }: { c: Capture }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const size = useElementSize(box);
  useEffect(() => {
    const h = 110;
    const ctx = prepare(canvas.current, size.w, h);
    if (!ctx) return;
    const w = size.w;
    const span = c.lead + 4;
    const xOf = (t: number) => ((t + 2) / span) * w;
    ctx.fillStyle = INK.bg;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = INK.grid;
    for (let s = -2; s <= c.lead + 2; s++) ctx.fillRect(Math.round(xOf(s)), 0, 1, h);
    const samples = waveform(c, Math.max(64, Math.floor(w)));
    ctx.strokeStyle = INK.ink;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 0; i < samples.length; i++) {
      const x = (i / samples.length) * w;
      const y = h / 2 - (samples[i] ?? 0) * (h / 2 - 12);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.font = `10px ${FONT}`;
    ctx.fillStyle = INK.hi;
    ctx.fillRect(Math.round(xOf(0)), 0, 1, h);
    ctx.fillText('CARRIER', xOf(0) + 4, 11);
    ctx.fillStyle = INK.dim;
    ctx.fillRect(Math.round(xOf(c.lead)), 0, 1, h);
    ctx.fillText('REFERENCE', xOf(c.lead) + 4, 11);
    ctx.fillText(`+${c.lead.toFixed(3)} s`, (xOf(0) + xOf(c.lead)) / 2 - 24, h - 4);
  }, [c, size.w]);
  return (
    <div ref={box} className="sig-scope">
      <canvas ref={canvas} style={{ width: '100%', height: 110 }} aria-label="Waveform" />
    </div>
  );
}

/** Spectrogram: frequency offset against time, the carrier's drift drawn as a bright trace. */
function Waterfall({ c }: { c: Capture }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const size = useElementSize(box);
  useEffect(() => {
    const h = 130;
    const ctx = prepare(canvas.current, size.w, h);
    if (!ctx) return;
    const w = size.w;
    const cols = 96;
    const rows = 48;
    const cw = w / cols;
    const rh = h / rows;
    const drift = driftProfile(c, cols);
    const span = c.lead + 4;
    let s = 0;
    for (let i = 0; i < c.register.length; i++) s = (s * 31 + c.register.charCodeAt(i)) | 0;
    const rnd = () => {
      s = (Math.imul(s ^ (s >>> 13), 0x5bd1e995) + 0x6b43a9b5) | 0;
      return ((s >>> 0) % 1000) / 1000;
    };
    for (let x = 0; x < cols; x++) {
      const t = (x / cols) * span - 2;
      const on = t >= 0 && t <= c.lead;
      const f = drift[x] ?? 0;
      const row = rows / 2 - (f / 300) * (rows / 2);
      for (let y = 0; y < rows; y++) {
        const d = Math.abs(y - row);
        let v = rnd() * 0.18;
        if (on) v += Math.max(0, 1 - d / 1.6) * 0.95 + Math.max(0, 1 - d / 5) * 0.15;
        const g = Math.round(Math.min(1, v) * 0xe0);
        ctx.fillStyle = `rgb(${g},${g},${g})`;
        ctx.fillRect(x * cw, y * rh, Math.ceil(cw), Math.ceil(rh));
      }
    }
    ctx.font = `10px ${FONT}`;
    ctx.fillStyle = INK.dim;
    ctx.fillText('+300 Hz', 4, 11);
    ctx.fillText('-300 Hz', 4, h - 4);
  }, [c, size.w]);
  return (
    <div ref={box} className="sig-fall">
      <canvas ref={canvas} style={{ width: '100%', height: 130 }} aria-label="Spectrogram" />
    </div>
  );
}

/** World plot of the chosen bearings, drawn as great circles from each station. */
function DfMap({ captures, fix }: { captures: readonly Capture[]; fix: Fix | null }) {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const size = useElementSize(box);
  useEffect(() => {
    const w = size.w;
    const h = Math.max(120, size.h);
    const ctx = prepare(canvas.current, w, h);
    if (!ctx) return;
    const x = (lon: number) => ((lon + 180) / 360) * w;
    const y = (lat: number) => ((LAT_TOP - lat) / (LAT_TOP - LAT_BOTTOM)) * h;
    ctx.fillStyle = INK.bg;
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#2c2c2c';
    const dotSize = Math.max(1, Math.min(2, (w / LAND_COLS) * 0.45));
    for (let r = 0; r < LAND_ROWS; r++) {
      const lat = 90 - (r + 0.5) * LAND_STEP;
      if (lat > LAT_TOP || lat < LAT_BOTTOM) continue;
      for (let col = 0; col < LAND_COLS; col++) {
        if (!LAND[r * LAND_COLS + col]) continue;
        ctx.fillRect(x(-180 + (col + 0.5) * LAND_STEP), y(lat), dotSize, dotSize);
      }
    }
    const core = topo.nodes[topo.core];
    ctx.lineWidth = 1;
    for (const c of captures) {
      const st = topo.nodes[c.station];
      if (!st || !core) continue;
      const b = captureBearing(c);
      const len = greatCircleKm(st.lat, st.lon, core.lat, core.lon) + 2500;
      ctx.strokeStyle = c.live ? INK.hi : INK.dim;
      ctx.setLineDash(c.live ? [] : [3, 3]);
      ctx.beginPath();
      let prevX: number | null = null;
      for (let km = 0; km <= len; km += 80) {
        const p = destination(st.lat, st.lon, b, km);
        const px = x(p.lon);
        const py = y(p.lat);
        if (prevX === null || Math.abs(px - prevX) > w / 2) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
        prevX = px;
      }
      ctx.stroke();
    }
    ctx.setLineDash([]);
    ctx.font = `10px ${FONT}`;
    for (const c of captures) {
      const st = topo.nodes[c.station];
      if (!st) continue;
      ctx.fillStyle = INK.hi;
      ctx.fillRect(x(st.lon) - 2, y(st.lat) - 2, 5, 5);
      ctx.fillStyle = INK.ink;
      ctx.fillText(st.id.replace('SIGHT-', ''), x(st.lon) + 5, y(st.lat) - 4);
    }
    if (fix) {
      const fx = x(fix.lon);
      const fy = y(fix.lat);
      ctx.strokeStyle = INK.hi;
      ctx.strokeRect(fx - 6, fy - 6, 12, 12);
      ctx.fillStyle = INK.hi;
      ctx.fillRect(fx - 12, fy, 24, 1);
      ctx.fillRect(fx, fy - 12, 1, 24);
      ctx.fillText(`FIX · ${fix.nearest}`, fx + 10, fy + 14);
    }
  }, [captures, fix, size.w, size.h]);
  return (
    <div ref={box} className="sig-map">
      <canvas ref={canvas} style={{ width: '100%', height: '100%' }} aria-label="Direction-finding plot" />
    </div>
  );
}
