import { useEffect, useMemo, useRef, useState } from 'react';
import { PROCESSES } from '../../content/network';
import type { ProcOwner } from '../../content/network';
import type { SimState } from '../../engine';
import { CLEARANCE_NAMES, CORE_COUNT, CPU_HISTORY, MEM_TOTAL_MIB, TICK_MS, TOPOLOGY } from '../../engine';
import type { AppProps } from '../../os/apps';
import { fmtElapsed, fmtTime } from '../../os/desktop/format';
import { useSim, useSystem } from '../../os/system';
import { FONT, INK, prepare, useElementSize } from '../../ui/canvas';
import { Meter } from '../../ui/Meter';
import './diag.css';

const topo = TOPOLOGY;
type SortKey = 'pid' | 'owner' | 'cpu' | 'mem' | 'name';
/** Memory map granularity: 64 GiB in 512 blocks of 128 MiB. */
const BLOCK_MIB = 128;
const BLOCKS = MEM_TOTAL_MIB / BLOCK_MIB;
/** Shade per owner, so the memory map reads like an allocation chart without colour. */
const OWNER_SHADE: Readonly<Record<ProcOwner, number>> = { root: 0x8a, SIGHT: 0xd0, LEDGER: 0xb0, CHORUS: 0x70, FOUNDRY: 0xe8, AXIOM: 0x5a, DIRECTORATE: 0x9c, none: 0xff, unknown: 0xff };
const KERNEL_MIB = 2600;

/**
 * Per-core history is kept by the view, not the engine: the engine holds only the mean.
 * It lives at module level so closing and reopening Diagnostics keeps the traces.
 */
const coreHistory: number[][] = Array.from({ length: CORE_COUNT }, () => []);
let lastTick = Number.NaN;
function recordCores(s: SimState): void {
  if (s.tick === lastTick) return;
  lastTick = s.tick;
  s.cpu.forEach((v, c) => {
    const h = coreHistory[c];
    if (!h) return;
    h.push(v);
    if (h.length > CPU_HISTORY) h.splice(0, h.length - CPU_HISTORY);
  });
}

/** DIAG: processors, memory, processes and site health. Some processes can be stopped; not all of them should be. */
export function DiagApp(_props: AppProps) {
  const { engine } = useSystem();
  const tick = useSim((s) => s.tick);
  const cpu = useSim((s) => s.cpu);
  const procs = useSim((s) => s.procs);
  const mem = useSim((s) => s.memUsedMiB);
  const integrity = useSim((s) => s.integrity);
  const avg = useSim((s) => s.cpuHistory.at(-1) ?? 0);
  const clearance = useSim((s) => s.clearance);
  const status = useSim((s) => s.net.nodeStatus);
  const load = useSim((s) => s.net.nodeLoad);
  const log = useSim((s) => s.log);
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'cpu', desc: true });
  const [arm, setArm] = useState<number | null>(null);

  useEffect(() => {
    recordCores(engine.getState());
  }, [engine, tick]);

  const rows = useMemo(() => {
    const out = procs.list.map((p, i) => ({ p, cpu: procs.cpu[i] ?? 0, mem: procs.mem[i] ?? 0 }));
    const dir = sort.desc ? -1 : 1;
    out.sort((a, b) => {
      const k = sort.key;
      const va = k === 'cpu' ? a.cpu : k === 'mem' ? a.mem : k === 'pid' ? a.p.pid : k === 'owner' ? a.p.owner : a.p.name;
      const vb = k === 'cpu' ? b.cpu : k === 'mem' ? b.mem : k === 'pid' ? b.p.pid : k === 'owner' ? b.p.owner : b.p.name;
      return (va < vb ? -1 : va > vb ? 1 : 0) * dir || a.p.pid - b.p.pid;
    });
    return out;
  }, [procs, sort]);

  const lastEvent = useMemo(() => [...log].reverse().find((e) => e.src === 'kernel' || e.src === 'watchdog' || (e.src === 'axiomd' && e.text.startsWith('kill'))), [log]);
  const header = (key: SortKey, label: string, right = false) => (
    <th className={right ? 'r' : ''} aria-sort={sort.key === key ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
      <button type="button" onClick={() => setSort((s) => ({ key, desc: s.key === key ? !s.desc : key === 'cpu' || key === 'mem' }))}>
        {label}
        {sort.key === key ? (sort.desc ? ' ▾' : ' ▴') : ''}
      </button>
    </th>
  );

  const kill = (pid: number) => {
    if (arm !== pid) {
      setArm(pid);
      return;
    }
    setArm(null);
    engine.dispatch({ type: 'proc/kill', pid });
  };

  const sites = topo.nodes.filter((n) => n.kind !== 'relay' && status[n.index] !== 'hidden');
  const relays = topo.nodes.filter((n) => n.kind === 'relay');
  const relaysUp = relays.filter((n) => status[n.index] === 'up' || status[n.index] === 'degraded').length;

  return (
    <div className="diag">
      <div className="diag-summary">
        <div className="diag-big">
          <span className="label">Integrity</span>
          <span className={`diag-num${integrity < 60 ? ' crit' : ''}`}>{integrity.toFixed(2)}%</span>
          <Meter value={integrity / 100} ticks={24} label="Integrity" />
        </div>
        <div className="diag-big">
          <span className="label">Load</span>
          <span className="diag-num">{(avg * 100).toFixed(1)}%</span>
          <span className="diag-sub">{((avg * CORE_COUNT * 100) / 100).toFixed(2)} of {CORE_COUNT} cores</span>
        </div>
        <div className="diag-big">
          <span className="label">Memory</span>
          <span className="diag-num">{(mem / 1024).toFixed(2)} GiB</span>
          <span className="diag-sub">of {MEM_TOTAL_MIB / 1024} GiB ECC</span>
        </div>
        <div className="diag-big">
          <span className="label">Link uptime</span>
          <span className="diag-num">{fmtElapsed(Math.max(0, tick) * TICK_MS)}</span>
          <span className="diag-sub">{procs.list.length} processes</span>
        </div>
      </div>
      <div className="diag-body">
        <div className="diag-left">
          <div className="diag-h">Processors</div>
          <CoreGrid cpu={cpu} tick={tick} />
          <div className="diag-h">
            Memory map <span className="diag-aside">{BLOCK_MIB} MiB blocks</span>
          </div>
          <MemoryMap procs={procs} used={mem} />
          <div className="diag-h">
            Sites <span className="diag-aside">relays {relaysUp}/{relays.length} up</span>
          </div>
          <ul className="diag-sites">
            {sites.map((n) => {
              const st = status[n.index] ?? 'up';
              const known = n.clearance <= clearance;
              return (
                <li key={n.id} className={`s-${st}`}>
                  <span>{n.id}</span>
                  <span className="diag-st">{st === 'down' ? 'ISOLATED' : st.toUpperCase()}</span>
                  <span className="diag-track">
                    <span style={{ transform: `scaleX(${known ? Math.min(1, load[n.index] ?? 0) : 0})` }} />
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
        <div className="diag-right">
          <div className="diag-tablewrap">
            <table className="diag-table">
              <thead>
                <tr>
                  {header('pid', 'PID', true)}
                  {header('owner', 'OWNER')}
                  {header('cpu', '%CPU', true)}
                  {header('mem', 'RSS MiB', true)}
                  <th>S</th>
                  {header('name', 'COMMAND')}
                  <th><span className="sr-only">Action</span></th>
                </tr>
              </thead>
              <tbody>
                {rows.map(({ p, cpu: c, mem: m }) => {
                  const def = PROCESSES[p.def];
                  const killable = def?.kill !== 'no' && p.owner !== 'none';
                  const state = p.owner === 'none' ? '?' : c > 5 ? 'R' : 'S';
                  return (
                    <tr key={p.pid} className={p.owner === 'none' ? 'unowned' : ''}>
                      <td className="r">{p.pid}</td>
                      <td>{p.owner === 'none' ? '?' : p.owner.toLowerCase()}</td>
                      <td className="r">{c.toFixed(1)}</td>
                      <td className="r">{m}</td>
                      <td>{state}</td>
                      <td title={def?.about || undefined}>{p.name.slice(0, 15)}</td>
                      <td className="r">
                        <button
                          type="button"
                          className={`diag-kill${arm === p.pid ? ' armed' : ''}`}
                          disabled={!killable && p.owner !== 'none'}
                          onClick={() => kill(p.pid)}
                          onBlur={() => setArm((a) => (a === p.pid ? null : a))}
                          aria-label={`${arm === p.pid ? 'Confirm' : 'Kill'} ${p.name}`}
                        >
                          {arm === p.pid ? 'CONFIRM' : 'KILL'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="diag-foot">
            {procs.respawn.length ? (
              <span className="hi">watchdog: {procs.respawn.map((r) => PROCESSES[r.def]?.name).join(', ')} restarting</span>
            ) : lastEvent ? (
              <span className={lastEvent.level}>
                {fmtTime(lastEvent.time)} {lastEvent.src}: {lastEvent.text}
              </span>
            ) : (
              <span className="dim">
                {clearance < 2 ? `stopping mainframe services requires C2 ${CLEARANCE_NAMES[2]}` : 'services under the watchdog restart on their own'}
              </span>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}

function CoreGrid({ cpu, tick }: { cpu: readonly number[]; tick: number }) {
  const box = useRef<HTMLDivElement>(null);
  const ref = useRef<HTMLCanvasElement>(null);
  const size = useElementSize(box);
  useEffect(() => {
    const ctx = prepare(ref.current, size.w, size.h);
    if (!ctx) return;
    const cols = 4;
    const rows = CORE_COUNT / cols;
    const cw = size.w / cols;
    const ch = size.h / rows;
    ctx.font = `9px ${FONT}`;
    ctx.textBaseline = 'top';
    for (let c = 0; c < CORE_COUNT; c++) {
      const x = (c % cols) * cw;
      const y = Math.floor(c / cols) * ch;
      ctx.strokeStyle = INK.line;
      ctx.strokeRect(x + 0.5, y + 0.5, cw - 3, ch - 3);
      const h = coreHistory[c] ?? [];
      const step = (cw - 5) / (CPU_HISTORY - 1);
      const x0 = x + cw - 4 - (h.length - 1) * step;
      ctx.beginPath();
      h.forEach((v, i) => {
        const px = x0 + i * step;
        const py = y + ch - 5 - v * (ch - 16);
        if (i === 0) ctx.moveTo(px, py);
        else ctx.lineTo(px, py);
      });
      ctx.strokeStyle = INK.ink;
      ctx.stroke();
      ctx.fillStyle = INK.dim;
      ctx.fillText(`cpu${c.toString(16)}`, x + 4, y + 3);
      const pct = `${Math.round((cpu[c] ?? 0) * 100)}%`;
      ctx.fillStyle = INK.hi;
      ctx.fillText(pct, x + cw - 8 - ctx.measureText(pct).width, y + 3);
    }
  }, [cpu, tick, size]);
  return (
    <div className="diag-cores" ref={box}>
      <canvas ref={ref} role="img" aria-label="Per-core load, last 60 seconds" />
    </div>
  );
}

function MemoryMap({ procs, used }: { procs: SimState['procs']; used: number }) {
  const box = useRef<HTMLDivElement>(null);
  const ref = useRef<HTMLCanvasElement>(null);
  const size = useElementSize(box);
  useEffect(() => {
    const ctx = prepare(ref.current, size.w, size.h);
    if (!ctx) return;
    const cols = 64;
    const rows = BLOCKS / cols;
    const bw = size.w / cols;
    const bh = size.h / rows;
    // Kernel first, then processes in PID order (allocation order), then page cache, then free.
    const owners: (number | 'kernel' | 'cache' | null)[] = [];
    const push = (what: number | 'kernel' | 'cache', mib: number) => {
      for (let b = 0; b < Math.round(mib / BLOCK_MIB); b++) owners.push(what);
    };
    push('kernel', KERNEL_MIB);
    const order = procs.list.map((p, i) => ({ p, i })).sort((a, b) => a.p.pid - b.p.pid);
    let accounted = KERNEL_MIB;
    for (const { p, i } of order) {
      const m = procs.mem[i] ?? 0;
      accounted += m;
      push(OWNER_SHADE[p.owner], m);
    }
    push('cache', Math.max(0, used - accounted));
    for (let b = 0; b < BLOCKS; b++) {
      const x = (b % cols) * bw;
      const y = Math.floor(b / cols) * bh;
      const o = owners[b] ?? null;
      if (o === null) {
        ctx.fillStyle = '#121212';
        ctx.fillRect(x + 1, y + 1, bw - 2, bh - 2);
      } else if (o === 'cache') {
        ctx.fillStyle = '#3a3a3a';
        ctx.fillRect(x + bw / 2 - 1, y + bh / 2 - 1, 2, 2);
      } else if (o === 'kernel') {
        ctx.fillStyle = INK.hi;
        ctx.fillRect(x + 1, y + 1, bw - 2, bh - 2);
      } else {
        ctx.fillStyle = `rgb(${o},${o},${o})`;
        ctx.fillRect(x + 1, y + 1, bw - 2, bh - 2);
        ctx.fillStyle = INK.bg;
        ctx.fillRect(x + 1, y + bh - 2, bw - 2, 1);
      }
    }
  }, [procs, used, size]);
  return (
    <div className="diag-mem" ref={box}>
      <canvas ref={ref} role="img" aria-label="Memory allocation map: kernel, processes, page cache, free" />
    </div>
  );
}
