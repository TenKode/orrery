import { useEffect, useMemo, useRef, useState } from 'react';
import type { Department } from '../../content/types';
import type { Packet } from '../../engine';
import { CPU_HISTORY, DEPARTMENTS, LINK_FRAMES, TOPOLOGY } from '../../engine';
import type { AppProps } from '../../os/apps';
import { fmtTime } from '../../os/desktop/format';
import { useOs, useSim, useSystem } from '../../os/system';
import { FONT, INK, prepare, useElementSize } from '../../ui/canvas';
import { Sparkline } from '../../ui/Sparkline';
import type { PacketFields } from './filter';
import { matches, parseFilter } from './filter';
import { forceLayout } from './layout';
import './netmon.css';

const topo = TOPOLOGY;
const ROW = 14;
/** The case that explains precursor captures; PRC rows open it. */
const PRC_CASE = 'RES-1984-0003';
const LAYOUT = forceLayout(topo);

function deptOf(p: Packet): Department {
  if (p.proto === 'AUD') return 'AXIOM';
  if (p.proto === 'CTL') return 'DIRECTORATE';
  const end = p.src === topo.core ? p.dst : p.src;
  return topo.nodes[end]?.dept ?? 'DIRECTORATE';
}

function fieldsOf(p: Packet): PacketFields {
  return {
    src: topo.nodes[p.src]?.id ?? '?',
    dst: topo.nodes[p.dst]?.id ?? '?',
    proto: p.proto,
    dept: deptOf(p),
    flags: p.flags,
    size: p.size,
    via: p.path.map((i) => topo.nodes[i]?.id ?? '?'),
  };
}

const linkName = (li: number) => {
  const l = topo.links[li];
  return l ? `${topo.nodes[l.a]?.id ?? '?'} - ${topo.nodes[l.b]?.id ?? '?'}` : '?';
};

/** NETMON: packets, link history, departmental bandwidth and topology, all from the same flows the map draws. */
export function NetmonApp(_props: AppProps) {
  const { engine } = useSystem();
  const os = useOs();
  const live = useSim((s) => s.net.packets);
  const linkLoad = useSim((s) => s.net.linkLoad);
  const linkLatency = useSim((s) => s.net.linkLatency);
  const linkHist = useSim((s) => s.net.linkHist);
  const latHist = useSim((s) => s.net.latHist);
  const dept = useSim((s) => s.net.deptMbps);
  const total = useSim((s) => s.net.totalMbps);
  const lost = useSim((s) => s.net.lostMbps);
  const throughput = useSim((s) => s.net.throughput);
  const status = useSim((s) => s.net.nodeStatus);

  const [query, setQuery] = useState('');
  const filter = useMemo(() => parseFilter(query), [query]);
  const [frozen, setFrozen] = useState<readonly Packet[] | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const [link, setLink] = useState<number | null>(null);

  const packets = frozen ?? live;
  const rows = useMemo(() => (filter.error ? [] : packets.filter((p) => matches(filter, fieldsOf(p)))), [packets, filter]);
  const busiest = useMemo(() => linkLoad.reduce((best, v, i) => (v > (linkLoad[best] ?? 0) ? i : best), 0), [linkLoad]);
  const shownLink = link ?? busiest;
  const pickedPacket = picked === null ? undefined : packets.find((p) => p.seq === picked);
  const peak = Math.max(400, ...throughput);
  const linkNames = useMemo(() => topo.links.map((l) => ({ i: l.index, name: linkName(l.index) })).sort((a, b) => a.name.localeCompare(b.name)), []);

  const openPacket = (p: Packet) => {
    setPicked(p.seq);
    if (p.proto === 'PRC') {
      engine.dispatch({ type: 'flag', flag: 'seen:prc' });
      os.openApp('archive', PRC_CASE);
    }
  };

  return (
    <div className="nmon">
      <div className="nmon-bar">
        <label className="nmon-filter">
          <span className="label">filter</span>
          <input value={query} onChange={(e) => setQuery(e.target.value)} spellCheck={false} aria-label="Packet filter" placeholder="src:SIGHT-* proto:PRC !flag:KA" />
        </label>
        <span className={`nmon-count${filter.error ? ' err' : ''}`}>{filter.error ?? `${rows.length}/${packets.length} pkts`}</span>
        <button type="button" className={frozen ? 'on' : ''} aria-pressed={!!frozen} onClick={() => setFrozen(frozen ? null : live)}>
          {frozen ? 'RESUME' : 'HOLD'}
        </button>
      </div>
      <div className="nmon-top">
        <section className="nmon-panel">
          <div className="nmon-h">
            <span>Link</span>
            <select value={shownLink} onChange={(e) => setLink(Number(e.target.value))} aria-label="Link">
              {linkNames.map((l) => (
                <option key={l.i} value={l.i}>
                  {l.name}
                  {l.i === busiest ? '  (busiest)' : ''}
                </option>
              ))}
            </select>
          </div>
          <LinkGraph load={linkHist.map((f) => f[shownLink] ?? 0)} latency={latHist.map((f) => f[shownLink] ?? 0)} />
          <div className="nmon-kv">
            <span>{topo.links[shownLink]?.medium}</span>
            <span>{Math.round(topo.links[shownLink]?.km ?? 0)} km</span>
            <span>load {Math.round((linkLoad[shownLink] ?? 0) * 100)}%</span>
            <span>{(linkLatency[shownLink] ?? 0).toFixed((linkLatency[shownLink] ?? 0) >= 100 ? 0 : 2)} ms</span>
            <span>cap {topo.links[shownLink]?.capacity} Mbit/s</span>
          </div>
        </section>
        <section className="nmon-panel">
          <div className="nmon-h">
            <span>Bandwidth</span>
            <span className="nmon-aside">
              {total.toFixed(1)} Mbit/s{lost > 0.05 ? ` · lost ${lost.toFixed(1)}` : ''}
            </span>
          </div>
          <Sparkline data={throughput.map((v) => v / peak)} capacity={CPU_HISTORY} height={34} label="Delivered throughput, last 60 seconds" />
          <ul className="nmon-depts">
            {DEPARTMENTS.map((d) => (
              <li key={d}>
                <span>{d === 'DIRECTORATE' ? 'DIR' : d}</span>
                <span className="nmon-track">
                  <span className="nmon-fill" style={{ transform: `scaleX(${total > 0 ? dept[d] / total : 0})` }} />
                </span>
                <span>{dept[d].toFixed(1)}</span>
              </li>
            ))}
          </ul>
        </section>
        <section className="nmon-panel">
          <div className="nmon-h">
            <span>Topology</span>
            <span className="nmon-aside">click a node to filter</span>
          </div>
          <TopologyView load={linkLoad} status={status} selectedLink={shownLink} onNode={(id) => setQuery(`node:${id}`)} />
        </section>
      </div>
      <PacketTable rows={rows} picked={picked} onPick={openPacket} />
      <div className="nmon-detail">
        {pickedPacket ? (
          <>
            <span>#{pickedPacket.seq}</span>
            <span>{pickedPacket.proto}</span>
            <span>{pickedPacket.path.map((i) => topo.nodes[i]?.id ?? '?').join(' > ')}</span>
            <span>{pickedPacket.latency.toFixed(pickedPacket.latency >= 100 ? 0 : 2)} ms</span>
            {pickedPacket.register ? <span className="hi">{pickedPacket.register}</span> : null}
          </>
        ) : (
          <span className="dim">select a packet for its route. precursor captures (PRC) open the case on the 11.04 second lead.</span>
        )}
      </div>
    </div>
  );
}

function LinkGraph({ load, latency }: { load: readonly number[]; latency: readonly number[] }) {
  const box = useRef<HTMLDivElement>(null);
  const ref = useRef<HTMLCanvasElement>(null);
  const size = useElementSize(box);
  useEffect(() => {
    const ctx = prepare(ref.current, size.w, size.h);
    if (!ctx) return;
    const { w, h } = size;
    ctx.strokeStyle = INK.grid;
    ctx.beginPath();
    for (let i = 1; i < 4; i++) {
      const y = Math.round((h * i) / 4) + 0.5;
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();
    const step = w / (LINK_FRAMES - 1);
    const x0 = w - (load.length - 1) * step;
    // Scaled to a band around the window's range so small jitter is not exaggerated.
    const maxLat = Math.max(1e-6, ...latency) * 1.25;
    const minLat = Math.min(...latency) * 0.75;
    const trace = (data: readonly number[], norm: (v: number) => number, color: string) => {
      ctx.strokeStyle = color;
      ctx.beginPath();
      data.forEach((v, i) => {
        const x = x0 + i * step;
        const y = h - 2 - norm(v) * (h - 4);
        if (i === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      });
      ctx.stroke();
    };
    trace(latency, (v) => (maxLat - minLat < 1e-6 ? 0.5 : (v - minLat) / (maxLat - minLat)), INK.faint);
    trace(load, (v) => v, INK.hi);
    ctx.font = `9px ${FONT}`;
    ctx.fillStyle = INK.dim;
    ctx.fillText('LOAD', 4, 10);
    ctx.fillStyle = INK.faint;
    ctx.fillText('LATENCY (scaled)', 40, 10);
  }, [load, latency, size]);
  return (
    <div className="nmon-graph" ref={box}>
      <canvas ref={ref} role="img" aria-label="Link load and latency, last 3 minutes" />
    </div>
  );
}

function TopologyView(props: { load: readonly number[]; status: readonly string[]; selectedLink: number; onNode: (id: string) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const ref = useRef<HTMLCanvasElement>(null);
  const size = useElementSize(box);
  const { load, status, selectedLink } = props;
  useEffect(() => {
    const ctx = prepare(ref.current, size.w, size.h);
    if (!ctx) return;
    const { w, h } = size;
    const at = (i: number) => LAYOUT[i] ?? { x: 0, y: 0 };
    for (const l of topo.links) {
      if (status[l.a] === 'hidden' || status[l.b] === 'hidden') continue;
      const a = at(l.a);
      const b = at(l.b);
      const off = ['down', 'unreachable', 'maint'].includes(status[l.a] ?? '') || ['down', 'unreachable', 'maint'].includes(status[l.b] ?? '');
      const v = load[l.index] ?? 0;
      const c = Math.round(0x2a + v * 0xb0);
      ctx.strokeStyle = l.index === selectedLink ? INK.hi : off ? '#1c1c1c' : `rgb(${c},${c},${c})`;
      ctx.setLineDash(off ? [1, 3] : l.medium === 'sat' ? [3, 2] : []);
      ctx.beginPath();
      ctx.moveTo(a.x * w, a.y * h);
      ctx.lineTo(b.x * w, b.y * h);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    for (const n of topo.nodes) {
      const p = at(n.index);
      const st = status[n.index];
      if (st === 'hidden') continue;
      const r = n.kind === 'core' ? 3 : n.kind === 'relay' ? 1.5 : 2.5;
      const dark = st === 'down' || st === 'unreachable';
      ctx.fillStyle = dark ? INK.bg : n.kind === 'relay' ? INK.dim : INK.ink;
      ctx.strokeStyle = dark ? INK.faint : INK.ink;
      ctx.fillRect(p.x * w - r, p.y * h - r, r * 2, r * 2);
      if (dark || st === 'maint') ctx.strokeRect(p.x * w - r - 0.5, p.y * h - r - 0.5, r * 2 + 1, r * 2 + 1);
    }
  }, [load, status, selectedLink, size]);
  const onClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const x = (e.clientX - r.left) / r.width;
    const y = (e.clientY - r.top) / r.height;
    let best = -1;
    let bd = 0.03 * 0.03;
    LAYOUT.forEach((p, i) => {
      const d = (p.x - x) ** 2 + (p.y - y) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    });
    const node = topo.nodes[best];
    if (node && status[node.index] !== 'hidden') props.onNode(node.id);
  };
  return (
    <div className="nmon-graph" ref={box}>
      <canvas ref={ref} onClick={onClick} role="img" aria-label="Network topology" />
    </div>
  );
}

const COLS = [
  { key: 'time', w: 64, label: 'TIME' },
  { key: 'seq', w: 52, label: 'SEQ' },
  { key: 'src', w: 92, label: 'SRC' },
  { key: 'dst', w: 92, label: 'DST' },
  { key: 'proto', w: 44, label: 'PROTO' },
  { key: 'size', w: 46, label: 'BYTES', right: true },
  { key: 'lat', w: 62, label: 'LAT ms', right: true },
  { key: 'flags', w: 140, label: 'FLAGS' },
] as const;

function PacketTable({ rows, picked, onPick }: { rows: readonly Packet[]; picked: number | null; onPick: (p: Packet) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const ref = useRef<HTMLCanvasElement>(null);
  const size = useElementSize(box);
  const visible = Math.max(0, Math.floor((size.h - ROW - 2) / ROW));
  const shown = rows.slice(-visible);
  useEffect(() => {
    const ctx = prepare(ref.current, size.w, size.h);
    if (!ctx) return;
    ctx.font = `11px ${FONT}`;
    ctx.textBaseline = 'middle';
    ctx.fillStyle = INK.bg1;
    ctx.fillRect(0, 0, size.w, ROW);
    let x = 8;
    ctx.fillStyle = INK.dim;
    for (const c of COLS) {
      ctx.fillText(c.label, 'right' in c ? x + c.w - 8 - ctx.measureText(c.label).width : x, ROW / 2 + 1);
      x += c.w;
    }
    ctx.fillStyle = INK.line;
    ctx.fillRect(0, ROW, size.w, 1);
    shown.forEach((p, r) => {
      const y = ROW + 2 + r * ROW;
      const prc = p.proto === 'PRC';
      if (p.seq === picked) {
        ctx.fillStyle = INK.hi;
        ctx.fillRect(0, y, size.w, ROW);
      } else if (prc) {
        ctx.fillStyle = '#1e1e1e';
        ctx.fillRect(0, y, size.w, ROW);
      }
      const color = p.seq === picked ? INK.bg : prc ? INK.hi : p.proto === 'CTL' ? INK.dim : INK.ink;
      const cells: Record<(typeof COLS)[number]['key'], string> = {
        time: fmtTime(p.time, true),
        seq: String(p.seq % 100000).padStart(5, '0'),
        src: topo.nodes[p.src]?.id ?? '?',
        dst: topo.nodes[p.dst]?.id ?? '?',
        proto: p.proto,
        size: String(p.size),
        lat: p.latency >= 100 ? p.latency.toFixed(0) : p.latency.toFixed(2),
        flags: prc ? `${p.flags} ${p.register ?? ''}` : p.flags,
      };
      let cx = 8;
      for (const c of COLS) {
        const text = cells[c.key];
        ctx.fillStyle = color;
        ctx.fillText(text, 'right' in c ? cx + c.w - 8 - ctx.measureText(text).width : cx, y + ROW / 2 + 1);
        cx += c.w;
      }
    });
  }, [shown, picked, size]);
  const onClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    const row = Math.floor((e.clientY - r.top - ROW - 2) / ROW);
    const p = shown[row];
    if (p) onPick(p);
  };
  return (
    <div className="nmon-table" ref={box}>
      <canvas ref={ref} onClick={onClick} role="img" aria-label={`Packet capture, ${rows.length} packets`} />
    </div>
  );
}
