import { CLEARANCE_NAMES, CORE_COUNT, CPU_HISTORY, MEM_TOTAL_MIB } from '../../engine';
import type { AppProps } from '../../os/apps';
import { fmtDate, fmtElapsed, fmtTime } from '../../os/desktop/format';
import { useSim } from '../../os/system';
import { Field, Section } from '../../ui/Field';
import { Meter } from '../../ui/Meter';
import { Sparkline } from '../../ui/Sparkline';
import './session.css';

/** SYSSTAT: the operator's session and the host's vital signs, straight from the engine. */
export function SessionApp(_props: AppProps) {
  const operator = useSim((s) => s.operator);
  const clearance = useSim((s) => s.clearance);
  const session = useSim((s) => s.session);
  const firstContact = useSim((s) => s.firstContact);
  const uptime = useSim((s) => Math.floor(s.tick / 4));
  const integrity = useSim((s) => s.integrity);
  const cpu = useSim((s) => s.cpu);
  const history = useSim((s) => s.cpuHistory);
  const mem = useSim((s) => s.memUsedMiB);
  const avg = history.at(-1) ?? 0;

  return (
    <div className="sess">
      <div className="sess-id">
        <div className="label">Operator</div>
        <div className="sess-opr phosphor selectable">{operator}</div>
        <div className="sess-clr">
          <span className="sess-stamp">C{clearance}</span>
          <span>{CLEARANCE_NAMES[clearance]}</span>
        </div>
      </div>

      <Section title="Session">
        <Field label="Session no.">{session.toString().padStart(3, '0')}</Field>
        <Field label="First contact">
          {fmtDate(firstContact)} {fmtTime(firstContact)}
        </Field>
        <Field label="Link uptime" hi>
          {fmtElapsed(uptime * 1000)}
        </Field>
      </Section>

      <Section title="Processor" aside={`${CORE_COUNT} cores · ${(avg * 100).toFixed(1)}%`}>
        <Sparkline data={history} capacity={CPU_HISTORY} height={44} label="Mean processor load, last 60 seconds" />
        <div className="sess-cores" role="img" aria-label="Per-core load">
          {cpu.map((c, i) => (
            <div key={i} className="sess-core" title={`cpu${i} ${(c * 100).toFixed(0)}%`}>
              <div className="sess-core-cell">
                <div className="sess-core-bar" style={{ transform: `scaleY(${c})` }} />
              </div>
              <span>{i.toString(16).toUpperCase()}</span>
            </div>
          ))}
        </div>
      </Section>

      <Section title="Memory" aside={`${(mem / 1024).toFixed(2)} / ${MEM_TOTAL_MIB / 1024} GiB`}>
        <Meter value={mem / MEM_TOTAL_MIB} ticks={16} label="Resident memory" />
      </Section>

      <Section title="Integrity" aside={`${integrity.toFixed(2)}%`}>
        <Meter value={integrity / 100} ticks={20} label="Mainframe integrity" />
      </Section>
    </div>
  );
}
