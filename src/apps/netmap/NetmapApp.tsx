import { useEffect, useMemo, useRef, useState } from 'react';
import { SATELLITES } from '../../content/network';
import type { SatelliteDef } from '../../content/network';
import type { Department } from '../../content/types';
import type { NodeStatus, TopoNode } from '../../engine';
import { blockedOf, CLEARANCE_NAMES, DEPARTMENTS, inView, LINK_FRAMES, maintenanceAt, pathTo, subSatellite, subSolar, TOPOLOGY, treeFrom } from '../../engine';
import type { AppProps } from '../../os/apps';
import { fmtTime } from '../../os/desktop/format';
import { useAppRequest } from '../../os/requests';
import { useOs, useSim, useSystem } from '../../os/system';
import { prefersStill, prepare, useElementSize, useFrameLoop } from '../../ui/canvas';
import { Meter } from '../../ui/Meter';
import { Sparkline } from '../../ui/Sparkline';
import { drawBase, drawLive } from './draw';
import { fitStage, projection } from './projection';
import './netmap.css';

const topo = TOPOLOGY;
type Selection = { readonly kind: 'node'; readonly index: number } | { readonly kind: 'sat'; readonly id: string } | null;
type DeptFilter = Department | 'ALL';

const STATUS_WORD: Readonly<Record<NodeStatus, string>> = {
  up: 'UP',
  degraded: 'DEGRADED',
  maint: 'MAINTENANCE',
  unreachable: 'UNREACHABLE',
  down: 'ISOLATED',
  hidden: 'NOT IN REGISTER',
};

function findNode(arg: string): number | undefined {
  const key = arg.toUpperCase();
  return topo.index(key) ?? topo.nodes.find((n) => n.id.endsWith(`-${key}`))?.index;
}

/** GINET: the Global Intelligence Network. Every mark on it is drawn from engine state. */
export function NetmapApp(_props: AppProps) {
  const { engine } = useSystem();
  const os = useOs();
  const clearance = useSim((s) => s.clearance);
  const status = useSim((s) => s.net.nodeStatus);
  const load = useSim((s) => s.net.nodeLoad);
  const total = useSim((s) => s.net.totalMbps);
  const minute = useSim((s) => Math.floor(s.time / 60_000));
  const time = useSim((s) => s.time);
  const maint = useSim((s) => s.net.maint);
  const flags = useSim((s) => s.flags);
  const [sel, setSel] = useState<Selection>(null);
  const [dept, setDept] = useState<DeptFilter>('ALL');
  const [traffic, setTraffic] = useState(true);
  const [sats, setSats] = useState(true);
  const [night, setNight] = useState(true);
  const [showRoute, setShowRoute] = useState(true);

  // A subject passed by `open netmap KV` or another program selects that node.
  const req = useAppRequest('netmap');
  const [seenReq, setSeenReq] = useState(0);
  if (req && req.seq !== seenReq) {
    setSeenReq(req.seq);
    const i = findNode(req.arg);
    const sat = SATELLITES.find((x) => x.id === req.arg.toUpperCase());
    setSel(i !== undefined ? { kind: 'node', index: i } : sat ? { kind: 'sat', id: sat.id } : sel);
  }

  const body = useRef<HTMLDivElement>(null);
  const bodySize = useElementSize(body);
  // In a tall window the panel moves under the map instead of beside it.
  const stacked = bodySize.w > 0 && (bodySize.w - 236) / Math.max(1, bodySize.h) < 1.5;
  const area = useRef<HTMLDivElement>(null);
  const baseRef = useRef<HTMLCanvasElement>(null);
  const liveRef = useRef<HTMLCanvasElement>(null);
  const size = useElementSize(area);
  const stage = fitStage(size.w, size.h);
  const proj = useMemo(() => projection(stage.w, stage.h), [stage.w, stage.h]);
  const visibleSats = useMemo(() => SATELLITES.filter((x) => x.clearance <= clearance), [clearance]);
  const dimmed = useMemo(() => (n: TopoNode) => dept !== 'ALL' && n.dept !== dept, [dept]);

  const route = useMemo(() => {
    if (!showRoute || sel?.kind !== 'node' || clearance < 2) return [];
    return pathTo(treeFrom(topo.core, blockedOf(engine.getState())), sel.index);
    // Routes change when node status does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showRoute, sel, clearance, status, engine]);

  useEffect(() => {
    const ctx = prepare(baseRef.current, proj.w, proj.h);
    if (ctx) drawBase(ctx, proj, subSolar(minute * 60_000), night);
  }, [proj, minute, night]);

  // Interpolate sim time between ticks so motion is smooth at frame rate.
  const anchor = useRef({ time: 0, wall: 0 });
  const still = prefersStill();
  const paint = (wall: number) => {
    const s = engine.getState();
    if (anchor.current.time !== s.time) anchor.current = { time: s.time, wall };
    const simNow = s.time + Math.min(250, wall - anchor.current.wall);
    const ctx = prepare(liveRef.current, proj.w, proj.h);
    if (ctx) drawLive(ctx, proj, s, simNow, wall, { traffic, sats }, route, sats ? visibleSats : [], dimmed, still);
  };
  useFrameLoop(paint, !still && proj.w > 0, 30);
  useEffect(() => {
    if (still) paint(performance.now());
  });

  // Place labels by priority and drop any that would overlap one already placed.
  const labelled = useMemo(() => {
    const rank: Record<TopoNode['kind'], number> = { core: 0, unknown: 0, station: 1, facility: 2, uplink: 3, base: 4, relay: 9 };
    const order = topo.nodes.filter((n) => n.kind !== 'relay').sort((a, b) => rank[a.kind] - rank[b.kind]);
    if (sel?.kind === 'node') {
      const chosen = topo.nodes[sel.index];
      if (chosen) order.unshift(chosen);
    }
    const boxes: [number, number, number, number][] = [];
    const out = new Set<number>();
    for (const n of order) {
      if (out.has(n.index)) continue;
      const x = proj.x(n.lon) + 7;
      const y = proj.y(n.lat) - 5;
      const box: [number, number, number, number] = [x, y, x + n.id.length * 5.6, y + 10];
      if (boxes.some((b) => box[0] < b[2] && box[2] > b[0] && box[1] < b[3] && box[3] > b[1])) continue;
      boxes.push(box);
      out.add(n.index);
    }
    return out;
  }, [proj, sel]);

  const counts = useMemo(() => {
    const c = { up: 0, degraded: 0, maint: 0, unreachable: 0, down: 0, hidden: 0 };
    for (const s of status) c[s]++;
    return c;
  }, [status]);
  const nextMaint = maintenanceAt(time);

  return (
    <div className="nm">
      <div className="nm-bar">
        <div className="nm-chips" role="toolbar" aria-label="Filter by department">
          {(['ALL', ...DEPARTMENTS] as const).map((d) => (
            <button key={d} type="button" className={d === dept ? 'on' : ''} aria-pressed={d === dept} onClick={() => setDept(d)}>
              {d === 'DIRECTORATE' ? 'DIR' : d}
            </button>
          ))}
        </div>
        <div className="nm-chips" role="toolbar" aria-label="Layers">
          <Toggle on={traffic} set={setTraffic} label="TRAFFIC" />
          <Toggle on={sats} set={setSats} label="ORBITS" />
          <Toggle on={night} set={setNight} label="NIGHT" />
        </div>
      </div>
      <div className={`nm-body${stacked ? ' stacked' : ''}`} ref={body}>
        <div className="nm-area" ref={area} style={stacked ? { height: Math.floor(bodySize.w / 2.5) } : undefined}>
          <div className="nm-stage" style={{ width: stage.w, height: stage.h }}>
            <canvas ref={baseRef} className="nm-canvas" style={{ width: stage.w, height: stage.h }} aria-hidden="true" />
            <canvas ref={liveRef} className="nm-canvas" style={{ width: stage.w, height: stage.h }} aria-hidden="true" />
            <svg className="nm-svg" width={stage.w} height={stage.h} viewBox={`0 0 ${stage.w} ${stage.h}`} role="group" aria-label="Network nodes">
              {topo.nodes.map((n) => (
                <NodeMark
                  key={n.id}
                  node={n}
                  x={proj.x(n.lon)}
                  y={proj.y(n.lat)}
                  status={status[n.index] ?? 'up'}
                  load={load[n.index] ?? 0}
                  known={n.clearance <= clearance}
                  labelled={labelled.has(n.index)}
                  dim={dimmed(n)}
                  selected={sel?.kind === 'node' && sel.index === n.index}
                  onSelect={() => setSel({ kind: 'node', index: n.index })}
                />
              ))}
              {sats
                ? visibleSats.map((sat) => {
                    const pos = subSatellite(sat, time);
                    const x = proj.x(pos.lon);
                    const y = proj.y(pos.lat);
                    const on = sel?.kind === 'sat' && sel.id === sat.id;
                    return (
                      <g key={sat.id} className={`nm-sat${on ? ' sel' : ''}`} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}>
                        <rect className="nm-hit" x={-7} y={-7} width={14} height={14} onClick={() => setSel({ kind: 'sat', id: sat.id })}>
                          <title>{sat.id}</title>
                        </rect>
                        <path d="M0 -3.5L3.5 0L0 3.5L-3.5 0Z" />
                        <text x={6} y={3}>
                          {sat.id}
                        </text>
                      </g>
                    );
                  })
                : null}
            </svg>
          </div>
        </div>
        <aside className="nm-panel" aria-label="Node details">
          {sel?.kind === 'node' ? (
            <NodePanel index={sel.index} showRoute={showRoute} setShowRoute={setShowRoute} onClose={() => setSel(null)} openCase={(id) => os.openApp('archive', id)} />
          ) : sel?.kind === 'sat' ? (
            <SatPanel sat={SATELLITES.find((x) => x.id === sel.id)} time={time} onClose={() => setSel(null)} />
          ) : (
            <Overview counts={counts} flags={flags} select={(i) => setSel({ kind: 'node', index: i })} selectSat={(id) => setSel({ kind: 'sat', id })} sats={visibleSats} time={time} />
          )}
        </aside>
      </div>
      <div className="nm-status">
        <span>{topo.nodes.length - counts.hidden} NODES</span>
        <span>{counts.up + counts.degraded} UP</span>
        {counts.maint ? <span>{counts.maint} MAINT</span> : null}
        {counts.down + counts.unreachable ? <span className="hi">{counts.down + counts.unreachable} DARK</span> : null}
        <span>{total.toFixed(1)} Mbit/s</span>
        <span className="nm-grow" />
        <span>
          {maint ? `MAINT ${topo.nodes[maint.node]?.id ?? ''} UNTIL ${fmtTime(maint.until, true)}Z` : `NEXT MAINT ${topo.nodes[nextMaint.node]?.id ?? ''} ${fmtTime(nextMaint.from, true)}Z`}
        </span>
      </div>
    </div>
  );
}

function Toggle({ on, set, label }: { on: boolean; set: (v: boolean) => void; label: string }) {
  return (
    <button type="button" className={on ? 'on' : ''} aria-pressed={on} onClick={() => set(!on)}>
      {label}
    </button>
  );
}

function NodeMark(props: {
  node: TopoNode;
  x: number;
  y: number;
  status: NodeStatus;
  load: number;
  known: boolean;
  labelled: boolean;
  dim: boolean;
  selected: boolean;
  onSelect: () => void;
}) {
  const { node, x, y, status, known, dim, selected } = props;
  if (status === 'hidden') return null;
  const darkNode = status === 'down' || status === 'unreachable';
  const cls = `nm-node k-${node.kind} s-${status}${dim ? ' dim' : ''}${selected ? ' sel' : ''}`;
  const label = props.labelled ? (known ? node.id : `${node.id.split('-')[0] ?? ''}-??`) : '';
  const r = node.kind === 'relay' ? 1.5 : node.kind === 'core' ? 4.5 : 3.5;
  return (
    <g className={cls} transform={`translate(${x.toFixed(1)} ${y.toFixed(1)})`}>
      <rect className="nm-hit" x={-8} y={-8} width={16} height={16} onClick={props.onSelect}>
        <title>{`${known ? `${node.id}  ${node.name}` : `${node.id}  (restricted)`}  ${STATUS_WORD[status]}`}</title>
      </rect>
      {node.kind === 'core' ? (
        <>
          <rect x={-r} y={-r} width={r * 2} height={r * 2} />
          <rect x={-r + 2} y={-r + 2} width={r * 2 - 4} height={r * 2 - 4} />
        </>
      ) : node.kind === 'station' ? (
        <path d={`M0 ${-r}L${r} ${r * 0.8}L${-r} ${r * 0.8}Z`} />
      ) : node.kind === 'base' ? (
        <path d={`M0 ${-r}L${r} 0L0 ${r}L${-r} 0Z`} />
      ) : node.kind === 'relay' ? (
        <rect x={-r} y={-r} width={r * 2} height={r * 2} />
      ) : node.kind === 'unknown' ? (
        <circle r={r} className="nm-unknown" />
      ) : (
        <rect x={-r} y={-r} width={r * 2} height={r * 2} />
      )}
      {node.kind === 'uplink' ? <path d={`M${-r} ${-r - 3}L0 ${-r}L${r} ${-r - 3}`} /> : null}
      {darkNode ? <path className="nm-x" d={`M${-r - 2} ${-r - 2}L${r + 2} ${r + 2}M${r + 2} ${-r - 2}L${-r - 2} ${r + 2}`} /> : null}
      {selected ? <rect className="nm-ring" x={-r - 4} y={-r - 4} width={r * 2 + 8} height={r * 2 + 8} /> : null}
      {label ? (
        <text x={r + 4} y={3}>
          {label}
        </text>
      ) : null}
    </g>
  );
}

function Overview(props: {
  counts: Record<NodeStatus, number>;
  flags: readonly string[];
  sats: readonly SatelliteDef[];
  time: number;
  select: (i: number) => void;
  selectSat: (id: string) => void;
}) {
  const status = useSim((s) => s.net.nodeStatus);
  const sites = topo.nodes.filter((n) => n.kind !== 'relay' && status[n.index] !== 'hidden');
  const clearance = useSim((s) => s.clearance);
  return (
    <div className="nm-sheet">
      <div className="nm-h">Sites</div>
      <ul className="nm-list">
        {sites.map((n) => (
          <li key={n.id}>
            <button type="button" onClick={() => props.select(n.index)}>
              <span className={`nm-dot s-${status[n.index] ?? 'up'}`} />
              <span className="nm-id">{n.id}</span>
              <span className="nm-st">{n.clearance <= clearance ? STATUS_WORD[status[n.index] ?? 'up'] : '--'}</span>
            </button>
          </li>
        ))}
      </ul>
      <div className="nm-h">Orbits</div>
      <ul className="nm-list">
        {props.sats.map((sat) => {
          const p = subSatellite(sat, props.time);
          return (
            <li key={sat.id}>
              <button type="button" onClick={() => props.selectSat(sat.id)}>
                <span className="nm-id">{sat.id}</span>
                <span className="nm-st">
                  {fmtLat(p.lat)} {fmtLon(p.lon)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      <div className="nm-legend">
        <span>▲ station</span>
        <span>■ facility</span>
        <span>◆ base</span>
        <span>· relay</span>
        <span>╳ dark</span>
      </div>
    </div>
  );
}

const fmtLat = (v: number) => `${Math.abs(v).toFixed(1).padStart(4, '0')}${v >= 0 ? 'N' : 'S'}`;
const fmtLon = (v: number) => `${Math.abs(v).toFixed(1).padStart(5, '0')}${v >= 0 ? 'E' : 'W'}`;

function NodePanel(props: { index: number; showRoute: boolean; setShowRoute: (v: boolean) => void; onClose: () => void; openCase: (id: string) => void }) {
  const node = topo.nodes[props.index];
  const clearance = useSim((s) => s.clearance);
  const st = useSim((s) => s.net.nodeStatus[props.index] ?? 'up');
  const load = useSim((s) => s.net.nodeLoad[props.index] ?? 0);
  const lat = useSim((s) => s.net.linkLatency);
  const linkLoad = useSim((s) => s.net.linkLoad);
  const hist = useSim((s) => s.net.linkHist);
  const log = useSim((s) => s.log);
  const adj = useMemo(() => topo.adj[props.index] ?? [], [props.index]);
  const series = useMemo(() => {
    if (!node) return [];
    return hist.map((frame) => {
      let mbps = 0;
      for (const li of adj) mbps += (frame[li] ?? 0) * (topo.links[li]?.capacity ?? 0);
      return Math.min(1, mbps / 2 / node.capacity);
    });
  }, [hist, adj, node]);
  const history = useMemo(() => (node ? log.filter((e) => e.text.includes(node.id)).slice(-6).reverse() : []), [log, node]);
  if (!node) return null;
  const known = node.clearance <= clearance;
  const inspect = known && clearance >= 2;
  return (
    <div className="nm-sheet">
      <div className="nm-head">
        <span className="nm-title">{node.id}</span>
        <button type="button" className="nm-x-btn" aria-label="Close" onClick={props.onClose}>
          ×
        </button>
      </div>
      <div className="nm-name">{known ? node.name : 'RESTRICTED'}</div>
      <dl className="nm-dl">
        <dt>Status</dt>
        <dd className={st === 'up' ? '' : 'hi'}>{STATUS_WORD[st]}</dd>
        <dt>Kind</dt>
        <dd>{node.kind.toUpperCase()}</dd>
        <dt>Dept</dt>
        <dd>{known ? node.dept : '--'}</dd>
        <dt>Position</dt>
        <dd>
          {fmtLat(node.lat)} {fmtLon(node.lon)}
        </dd>
        {known ? (
          <>
            <dt>Since</dt>
            <dd>{node.since}</dd>
          </>
        ) : null}
      </dl>
      {!known ? (
        <p className="nm-note">Designator only. Details require C{node.clearance} {CLEARANCE_NAMES[node.clearance]}.</p>
      ) : !inspect ? (
        <p className="nm-note">Node inspection requires C2 {CLEARANCE_NAMES[2]}.</p>
      ) : (
        <>
          <div className="nm-h">
            Load <span className="nm-aside">{Math.round(load * 100)}% of {node.capacity} Mbit/s</span>
          </div>
          <Meter value={Math.min(1, load)} ticks={20} label={`${node.id} load`} />
          <div className="nm-h">Traffic, last 3 min</div>
          <Sparkline data={series} capacity={LINK_FRAMES} height={36} label={`${node.id} traffic history`} />
          <div className="nm-h">Links</div>
          <ul className="nm-links">
            {adj.map((li) => {
              const l = topo.links[li];
              if (!l) return null;
              const other = topo.nodes[l.a === node.index ? l.b : l.a];
              return (
                <li key={li}>
                  <span className="nm-id">{other?.id}</span>
                  <span>{l.medium}</span>
                  <span>{Math.round((linkLoad[li] ?? 0) * 100)}%</span>
                  <span>{(lat[li] ?? 0) >= 100 ? (lat[li] ?? 0).toFixed(0) : (lat[li] ?? 0).toFixed(1)} ms</span>
                </li>
              );
            })}
          </ul>
          {node.note ? <p className="nm-note">{node.note}</p> : null}
          {node.docs.length ? (
            <>
              <div className="nm-h">Cases</div>
              <div className="nm-cases">
                {node.docs.map((d) => (
                  <button key={d} type="button" onClick={() => props.openCase(d)}>
                    {d}
                  </button>
                ))}
              </div>
            </>
          ) : null}
          <div className="nm-h">Connection history</div>
          <ul className="nm-hist">
            {history.length === 0 ? <li className="dim">no entries in the kernel buffer</li> : null}
            {history.map((e) => (
              <li key={e.seq} className={e.level}>
                <span>{fmtTime(e.time)}</span> {e.src}: {e.text}
              </li>
            ))}
          </ul>
          <label className="nm-check">
            <input type="checkbox" checked={props.showRoute} onChange={(e) => props.setShowRoute(e.target.checked)} /> show route from ORRERY-1
          </label>
        </>
      )}
    </div>
  );
}

function SatPanel({ sat, time, onClose }: { sat: SatelliteDef | undefined; time: number; onClose: () => void }) {
  if (!sat) return null;
  const pos = subSatellite(sat, time);
  const altitude = Math.round(Math.cbrt((sat.period / 84.49) ** 2) * 6371 - 6371);
  const inViewOf = topo.nodes.filter((n) => (n.kind === 'uplink' || n.kind === 'station') && inView(sat, time, n, 10));
  return (
    <div className="nm-sheet">
      <div className="nm-head">
        <span className="nm-title">{sat.id}</span>
        <button type="button" className="nm-x-btn" aria-label="Close" onClick={onClose}>
          ×
        </button>
      </div>
      <dl className="nm-dl">
        <dt>Owner</dt>
        <dd>{sat.dept}</dd>
        <dt>Position</dt>
        <dd>
          {fmtLat(pos.lat)} {fmtLon(pos.lon)}
        </dd>
        <dt>Altitude</dt>
        <dd>{altitude.toLocaleString('en-GB')} km</dd>
        <dt>Period</dt>
        <dd>{sat.period.toFixed(1)} min</dd>
        <dt>Inclination</dt>
        <dd>{sat.inclination.toFixed(2)}°</dd>
      </dl>
      <p className="nm-note">{sat.note}</p>
      <div className="nm-h">In view of</div>
      <ul className="nm-hist">
        {inViewOf.length === 0 ? <li className="dim">no ground site</li> : null}
        {inViewOf.map((n) => (
          <li key={n.id}>{n.id}</li>
        ))}
      </ul>
    </div>
  );
}
