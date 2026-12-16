import { useEffect, useState } from 'react';
import { CLEARANCE_NAMES } from '../../engine';
import { Glyph } from '../../ui/Glyph';
import { toggleFullscreen } from '../fullscreen';
import { useNvram, useOs, useSim, useSystem } from '../system';
import { useWm } from '../windows/store';
import type { AppManifest } from '../apps';
import { fmtDate, fmtTime } from './format';
import './desktop.css';

/** Top system strip: identity, focused task, hardware lights, clocks. */
export function SysBar({ apps }: { apps: ReadonlyMap<string, AppManifest> }) {
  const operator = useSim((s) => s.operator);
  const clearance = useSim((s) => s.clearance);
  const second = useSim((s) => Math.floor(s.time / 1000));
  const focusedTitle = useWm((s) => {
    const w = s.wins.find((x) => x.id === s.focused);
    return w ? (apps.get(w.appId)?.title ?? null) : null;
  });
  const fullscreen = useWm((s) => s.fullscreen);
  const ms = second * 1000;

  return (
    <header className="sysbar" role="banner">
      <span className="sysbar-mark phosphor">ORRERY</span>
      <span className="sysbar-dim">K7.3.1-q4</span>
      <span className="sysbar-sep" />
      <span className="sysbar-item" title="Operator">
        <span className="sysbar-dim">OPR</span> {operator}
      </span>
      <span className="sysbar-item" title="Security clearance">
        <span className="sysbar-dim">CLR</span> C{clearance} {CLEARANCE_NAMES[clearance]}
      </span>
      <span className="sysbar-sep" />
      <span className="sysbar-task">{focusedTitle ?? '—'}</span>
      <span className="sysbar-fill" />
      <Lights />
      <span className="sysbar-sep" />
      <span className="sysbar-clock" title="Local time">
        {fmtDate(ms)} <b>{fmtTime(ms)}</b> <span className="sysbar-dim">LCL</span>
      </span>
      <span className="sysbar-clock" title="Coordinated universal time">
        {fmtTime(ms, true)} <span className="sysbar-dim">Z</span>
      </span>
      <button
        type="button"
        className="sysbar-btn"
        onClick={() => void toggleFullscreen()}
        aria-label={fullscreen ? 'Leave fullscreen' : 'Enter fullscreen'}
        title="Fullscreen (F11)"
      >
        <Glyph id={fullscreen ? 'windowed' : 'fullscreen'} />
      </button>
    </header>
  );
}

function Lights() {
  const { nvram } = useSystem();
  const os = useOs();
  const alert = useSim((s) => (s.world.active.some((e) => e.major) ? 2 : s.world.active.some((e) => e.kind !== 'unseal' && e.kind !== 'anomaly') ? 1 : 0));
  const unread = useSim((s) => s.world.mail.filter((m) => m.direct && !s.world.read.includes(m.id)).length);
  const integrity = useSim((s) => Math.round(s.integrity * 10) / 10);
  const load = useSim((s) => Math.round((s.cpuHistory.at(-1) ?? 0) * 20) / 20);
  const [nvr, setNvr] = useState(false);
  const sound = useNvram((d) => d.settings.audio.enabled);
  const toggleSound = () => nvram.update((d) => ({ ...d, settings: { ...d.settings, audio: { ...d.settings.audio, enabled: !d.settings.audio.enabled } } }));

  useEffect(() => {
    let t = 0;
    const off = nvram.onCommit(() => {
      setNvr(true);
      window.clearTimeout(t);
      t = window.setTimeout(() => setNvr(false), 180);
    });
    return () => {
      off();
      window.clearTimeout(t);
    };
  }, [nvram]);

  const intCrit = integrity < 60;
  return (
    <span className="lights" aria-label="Status indicators">
      <Light label="LNK" on title="Mainframe link established" />
      <Light label="NVR" on={nvr} title="Non-volatile record write" />
      <Light label="INT" on crit={intCrit} title={`Integrity ${integrity.toFixed(1)}%`} />
      <button type="button" className="light-btn" onClick={() => os.openApp('ops')} title={alert ? 'Active alert: open Operations' : 'No active alerts'}>
        <Light label="ALR" on={alert > 0} crit={alert > 1} blink={alert > 1} title="" />
      </button>
      <button type="button" className="light-btn" onClick={() => os.openApp('mail')} title={unread ? `${unread} unread` : 'No unread mail'}>
        <Light label={unread ? `MSG ${unread}` : 'MSG'} on={unread > 0} title="" />
      </button>
      <button type="button" className="light-btn" onClick={toggleSound} aria-label="SND sound" aria-pressed={sound} title={sound ? 'Sound on: click to mute' : 'Sound off: click to turn on'}>
        <Light label="SND" on={sound} title="" />
      </button>
      <span className="light-load" title={`Processor load ${Math.round(load * 100)}%`}>
        <span className="sysbar-dim">CPU</span>
        <span className="light-bar">
          <span style={{ transform: `scaleX(${load})` }} />
        </span>
      </span>
    </span>
  );
}

function Light({ label, on, crit, blink, title }: { label: string; on: boolean; crit?: boolean; blink?: boolean; title: string }) {
  return (
    <span className="light" title={title || undefined}>
      <i className={`light-dot${on ? ' on' : ''}${crit ? ' crit' : ''}${blink ? ' blink' : ''}`} />
      {label}
    </span>
  );
}
