import { useMemo, useState } from 'react';
import { PERSONNEL } from '../../content/world';
import type { ActiveEvent, Incident, Notice, Operation, SimState } from '../../engine';
import { TICK_MS, TOPOLOGY } from '../../engine';
import type { AppProps } from '../../os/apps';
import { fmtTime } from '../../os/desktop/format';
import { useAppRequest } from '../../os/requests';
import { useOs, useSim, useSystem } from '../../os/system';
import './ops.css';

const ALERT_WORD: Readonly<Record<ActiveEvent['kind'], string>> = {
  transmission: 'TRANSMISSION',
  instability: 'MEMORY FAULT',
  breach: 'BREACH',
  intruder: 'SECOND SESSION',
  comms: 'COMMS LOSS',
  lockdown: 'LOCKDOWN',
  'unknown-node': 'UNREGISTERED NODE',
  unseal: 'RELEASE',
  anomaly: 'ANOMALY',
};

const PHASE_ORDER: Readonly<Record<Operation['phase'], number>> = { ACTIVE: 0, EXTRACTION: 1, STAGING: 2, PLANNING: 3, CLOSED: 4 };
const person = (id: string) => PERSONNEL.find((p) => p.id === id)?.name ?? id;
const site = (i: number | undefined) => (i === undefined ? '' : (TOPOLOGY.nodes[i]?.id ?? '?'));
const z = (ms: number) => fmtTime(ms, true);

/** OPSCEN: what the departments are doing, what is going wrong, and what was filed about it. */
export function OpsApp(_props: AppProps) {
  const raw = useSim((s) => s.world.ops);
  // Live work first, by phase; closed operations sink to the bottom until they are retired.
  const ops = useMemo(() => [...raw].sort((a, b) => PHASE_ORDER[a.phase] - PHASE_ORDER[b.phase] || a.id - b.id), [raw]);
  const [selId, setSelId] = useState<number | null>(null);
  const [showAway, setShowAway] = useState(false);

  const req = useAppRequest('ops');
  const [seenReq, setSeenReq] = useState(0);
  if (req && req.seq !== seenReq) {
    setSeenReq(req.seq);
    if (req.arg.toUpperCase() === 'AWAY') setShowAway(true);
    else if (/^\d+$/.test(req.arg)) setSelId(Number(req.arg));
  }

  const sel = ops.find((o) => o.id === selId) ?? ops.find((o) => o.phase === 'ACTIVE') ?? ops[0];

  return (
    <div className="ops">
      <AlertRail />
      {showAway ? <AwayBanner onClose={() => setShowAway(false)} /> : null}
      <div className="ops-main">
        <section className="ops-board" aria-label="Operations">
          <div className="ops-h">
            <span>Operations</span>
            <span className="ops-aside">{ops.filter((o) => o.phase !== 'CLOSED').length} live</span>
          </div>
          <table className="ops-table">
            <thead>
              <tr>
                <th>OPERATION</th>
                <th>DEPT</th>
                <th>PHASE</th>
                <th>SITE</th>
                <th>OBJ</th>
              </tr>
            </thead>
            <tbody>
              {ops.map((o) => (
                <OpRow key={o.id} op={o} selected={o.id === sel?.id} onSelect={() => setSelId(o.id)} />
              ))}
            </tbody>
          </table>
        </section>
        <section className="ops-detail" aria-label="Operation detail">
          {sel ? <OpDetail op={sel} /> : <div className="ops-empty">No operations on the board.</div>}
        </section>
      </div>
      <div className="ops-foot">
        <Incidents />
        <Activity />
      </div>
    </div>
  );
}

function OpRow({ op, selected, onSelect }: { op: Operation; selected: boolean; onSelect: () => void }) {
  const done = op.objectives.filter((o) => o.done).length;
  const state = op.compromised ? 'crit' : op.cut ? 'cut' : op.phase === 'CLOSED' ? 'closed' : '';
  return (
    <tr className={`ops-row ${state}${selected ? ' sel' : ''}`} onClick={onSelect} aria-selected={selected}>
      <td>
        <button type="button" className="ops-link" onClick={onSelect}>
          {op.codename}
        </button>
      </td>
      <td>{op.dept}</td>
      <td>
        <PhaseTrack phase={op.phase} />
      </td>
      <td>{site(op.node)}</td>
      <td className="num">
        {done}/{op.objectives.length}
        {op.cut ? <span className="ops-tag">NO COMMS</span> : null}
        {op.compromised ? <span className="ops-tag crit">COMPROMISED</span> : null}
      </td>
    </tr>
  );
}

const PHASES = ['PLANNING', 'STAGING', 'ACTIVE', 'EXTRACTION', 'CLOSED'] as const;

function PhaseTrack({ phase }: { phase: Operation['phase'] }) {
  const k = PHASES.indexOf(phase);
  return (
    <span className="ops-phase" title={phase}>
      <span className="ops-pips" aria-hidden="true">
        {PHASES.map((p, i) => (
          <i key={p} className={i < k ? 'past' : i === k ? 'now' : ''} />
        ))}
      </span>
      {phase}
    </span>
  );
}

function OpDetail({ op }: { op: Operation }) {
  const os = useOs();
  const tick = useSim((s) => s.tick);
  const left = Math.max(0, Math.round(((op.phaseEnds - tick) * TICK_MS) / 1000));
  return (
    <div className="ops-op">
      <div className="ops-op-head">
        <span className="ops-op-name phosphor">{op.codename}</span>
        <span className="ops-aside">
          {op.dept} · lead {person(op.lead)}
        </span>
      </div>
      <p className="ops-summary">{op.summary}</p>
      <div className="ops-meta">
        <span>
          <span className="label">phase</span> {op.phase}
          {op.phase !== 'CLOSED' ? ` · next in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}` : ''}
        </span>
        <button type="button" className="ops-link" onClick={() => os.openApp('netmap', site(op.node))}>
          {site(op.node)} · {op.lat.toFixed(2)} {op.lon.toFixed(2)} · r {op.radiusKm} km
        </button>
      </div>
      <ul className="ops-obj">
        {op.objectives.map((o, i) => (
          <li key={i} className={o.done ? 'done' : ''}>
            <span aria-hidden="true">{o.done ? '[x]' : '[ ]'}</span> {o.text}
          </li>
        ))}
      </ul>
      <div className="ops-h">
        <span>Comms</span>
        <span className="ops-aside">{op.cut ? 'carrier lost' : `${op.comms.length} lines`}</span>
      </div>
      <ol className="ops-comms selectable" aria-live="polite">
        {op.comms.slice(-14).map((c, i) => (
          <li key={`${c.time}-${i}`}>
            <span className="t">{z(c.time)}</span>
            <span className="f">{person(c.from)}</span>
            <span className="x">{c.text}</span>
          </li>
        ))}
        {op.cut ? <li className="ops-cut">-- carrier lost --</li> : null}
      </ol>
    </div>
  );
}

function AlertRail() {
  const active = useSim((s) => s.world.active);
  const tick = useSim((s) => s.tick);
  const last = useSim((s) => s.world.incidents.at(-1));
  const os = useOs();
  const shown = active.filter((e) => e.kind !== 'unseal' && e.kind !== 'anomaly');
  if (shown.length === 0) {
    return (
      <div className="ops-rail quiet" role="status">
        <span className="ops-rail-word">NO ACTIVE ALERTS</span>
        {last ? (
          <button type="button" className="ops-link" onClick={() => os.openApp('archive', last.id)}>
            last filed {last.id} · {last.title}
          </button>
        ) : null}
      </div>
    );
  }
  return (
    <div className={`ops-rail${shown.some((e) => e.major) ? ' crit' : ''}`} role="alert">
      {shown.map((e) => {
        const secs = Math.max(0, Math.round(((tick - e.started) * TICK_MS) / 1000));
        return (
          <span key={e.id} className={`ops-alert${e.major ? ' crit' : ''}`}>
            <span className="ops-rail-word">{ALERT_WORD[e.kind]}</span>
            {e.node !== undefined ? <span>{site(e.node)}</span> : null}
            <span className="ops-aside">
              {Math.floor(secs / 60)}:{String(secs % 60).padStart(2, '0')}
            </span>
            <span className="ops-alert-line">{e.timeline.at(-1)?.slice(9) ?? ''}</span>
          </span>
        );
      })}
    </div>
  );
}

function Incidents() {
  const incidents = useSim((s) => s.world.incidents);
  const clearance = useSim((s) => s.clearance);
  const os = useOs();
  const rows = useMemo(() => [...incidents].reverse(), [incidents]);
  return (
    <section className="ops-inc" aria-label="Incident reports">
      <div className="ops-h">
        <span>Incident reports</span>
        <span className="ops-aside">{incidents.length} on file</span>
      </div>
      <ul>
        {rows.map((i: Incident) => (
          <li key={i.id}>
            <button type="button" className={`ops-inc-row${i.clearance > clearance ? ' sealed' : ''}`} onClick={() => os.openApp('archive', i.id)}>
              <span className="id">{i.id}</span>
              <span className="when">{new Date(i.opened).toISOString().slice(5, 16).replace('T', ' ')}</span>
              <span className="title">{i.title}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Activity() {
  const notices = useSim((s) => s.world.notices);
  const os = useOs();
  const rows = useMemo(() => [...notices].reverse().slice(0, 40), [notices]);
  return (
    <section className="ops-act" aria-label="Activity">
      <div className="ops-h">
        <span>Activity</span>
        <span className="ops-aside">master clock, Z</span>
      </div>
      <ol>
        {rows.map((n: Notice) => (
          <li key={n.seq} className={n.level}>
            <span className="t">{z(n.time)}</span>
            {n.app ? (
              <button type="button" className="ops-link" onClick={() => os.openApp(n.app ?? '', n.arg)}>
                {n.text}
              </button>
            ) : (
              <span>{n.text}</span>
            )}
          </li>
        ))}
      </ol>
    </section>
  );
}

/** What happened while nobody watched, summarised from the record. */
export function awaySummary(s: SimState): { from: number; to: number; lines: string[] } | null {
  const a = s.world.away;
  if (!a) return null;
  const inside = (t: number) => t >= a.from && t <= a.to;
  const lines: string[] = [];
  const inc = s.world.incidents.filter((i) => inside(i.opened));
  const notices = s.world.notices.filter((n) => inside(n.time) && n.level !== 'info');
  const comms = s.world.ops.reduce((k, o) => k + o.comms.filter((c) => inside(c.time)).length, 0);
  const mail = s.world.mail.filter((m) => inside(m.time)).length;
  const kernel = s.log.filter((l) => inside(l.time) && l.level !== 'info').length;
  for (const n of notices.slice(-4)) lines.push(`${z(n.time)}  ${n.text}`);
  for (const i of inc) lines.push(`${z(i.opened)}  ${i.id} filed: ${i.title.toLowerCase()}`);
  lines.push(`${comms} comms lines from the field · ${mail} messages · ${kernel} kernel warnings`);
  return { from: a.from, to: a.to, lines };
}

function AwayBanner({ onClose }: { onClose: () => void }) {
  const { engine } = useSystem();
  const away = useSim((s) => s.world.away);
  // Summarised once per absence; the record of that stretch does not change afterwards.
  const sum = useMemo(() => (away ? awaySummary(engine.getState()) : null), [away, engine]);
  if (!sum) return null;
  return (
    <div className="ops-away" role="status">
      <div className="ops-away-head">
        <span className="ops-rail-word">WHILE THE LINK WAS CLOSED</span>
        <span className="ops-aside">
          {z(sum.from)} to {z(sum.to)} Z · {Math.round((sum.to - sum.from) / 60_000)} min
        </span>
        <button type="button" className="ops-x" aria-label="Dismiss" onClick={onClose}>
          ×
        </button>
      </div>
      <ul>
        {sum.lines.map((l, i) => (
          <li key={i}>{l}</li>
        ))}
      </ul>
    </div>
  );
}
