import { useState } from 'react';
import type { AudioSettings, CrtMode, MotionMode } from '../../engine';
import { NVRAM_KEY } from '../../engine';
import type { AppProps } from '../../os/apps';
import { fmtDate, fmtTime } from '../../os/desktop/format';
import { useNvram, useSystem } from '../../os/system';
import { Field, Section } from '../../ui/Field';
import { Segmented } from '../../ui/Segmented';
import { Slider } from '../../ui/Slider';
import './config.css';

const CRT_OPTIONS = [
  { value: 'full', label: 'Full' },
  { value: 'reduced', label: 'Static' },
  { value: 'off', label: 'Off' },
] as const satisfies readonly { value: CrtMode; label: string }[];

const SOUND_OPTIONS = [
  { value: 'on', label: 'On' },
  { value: 'off', label: 'Off' },
] as const;

const BUSES = [
  { key: 'master', label: 'Master' },
  { key: 'interface', label: 'Interface' },
  { key: 'ambience', label: 'Machine room' },
  { key: 'signals', label: 'Signals' },
  { key: 'alerts', label: 'Alerts' },
] as const satisfies readonly { key: keyof Omit<AudioSettings, 'enabled'>; label: string }[];

const MOTION_OPTIONS = [
  { value: 'system', label: 'System' },
  { value: 'full', label: 'Full' },
  { value: 'reduced', label: 'Reduced' },
] as const satisfies readonly { value: MotionMode; label: string }[];

/** CONFIG: display settings and the operator's non-volatile record. */
export function ConfigApp(_props: AppProps) {
  const { nvram, outcome } = useSystem();
  const settings = useNvram((d) => d.settings);
  const operator = useNvram((d) => d.operator);
  const lastSeen = useNvram((d) => d.lastSeen);
  const sessions = useNvram((d) => d.sessions);
  const flags = useNvram((d) => d.flags.length);
  const [confirm, setConfirm] = useState('');

  const set = (patch: Partial<typeof settings>) => nvram.update((d) => ({ ...d, settings: { ...d.settings, ...patch } }));
  const setAudio = (patch: Partial<AudioSettings>) => nvram.update((d) => ({ ...d, settings: { ...d.settings, audio: { ...d.settings.audio, ...patch } } }));
  const armed = confirm.trim().toUpperCase() === 'PURGE';

  return (
    <div className="cfg">
      <Section title="Display">
        <Segmented label="Tube emulation" value={settings.crt} options={CRT_OPTIONS} onChange={(crt) => set({ crt })} />
        <Segmented label="Motion" value={settings.motion} options={MOTION_OPTIONS} onChange={(motion) => set({ motion })} />
        <p className="cfg-note">Static keeps scanlines and vignette without animation. Reduced motion also stops window animations.</p>
      </Section>

      <Section title="Sound">
        <Segmented label="Sound" value={settings.audio.enabled ? 'on' : 'off'} options={SOUND_OPTIONS} onChange={(v) => setAudio({ enabled: v === 'on' })} />
        {BUSES.map((b) => (
          <Slider key={b.key} label={b.label} value={settings.audio[b.key]} disabled={!settings.audio.enabled} onChange={(v) => setAudio({ [b.key]: v })} />
        ))}
        <p className="cfg-note">All sound is synthesised on this terminal. Off by default; the machine room hum starts after your next keypress or click.</p>
      </Section>

      <Section title="Non-volatile record" aside={NVRAM_KEY}>
        <Field label="Operator">{operator}</Field>
        <Field label="Sessions">{sessions}</Field>
        <Field label="Discoveries">{flags}</Field>
        <Field label="Last committed">
          {fmtDate(lastSeen)} {fmtTime(lastSeen)}
        </Field>
        <Field label="Load status">{outcome.kind.toUpperCase()}</Field>
      </Section>

      <Section title="Purge">
        <p className="cfg-note">
          Erases the operator record from this terminal: identity, clearance, discoveries and layout. A new operator is enrolled on
          next link. This cannot be undone. Type PURGE to arm.
        </p>
        <div className="cfg-purge">
          <input
            className="ui-input"
            value={confirm}
            onChange={(e) => setConfirm(e.target.value)}
            aria-label="Type PURGE to confirm"
            spellCheck={false}
            maxLength={8}
          />
          <button
            type="button"
            className="ui-btn danger"
            disabled={!armed}
            onClick={() => {
              nvram.purge();
              window.location.reload();
            }}
          >
            Purge and relink
          </button>
        </div>
      </Section>
    </div>
  );
}
