import { CLEARANCE_NAMES } from '../engine';
import { useSim } from '../os/system';
import './mobile.css';

/**
 * Handheld link. Phase 2 replaces the body with the touch terminal; until then the
 * device is told, in-fiction, that only a console session is permitted.
 */
export function MobileShell() {
  const operator = useSim((s) => s.operator);
  const clearance = useSim((s) => s.clearance);
  const recent = useSim((s) => s.log.slice(-8));
  return (
    <div className="mob">
      <div className="mob-head">
        <span>ORRERY/K 7.3.1-q4</span>
        <span>HANDHELD LINK</span>
      </div>
      <div className="mob-body">
        <p>
          OPERATOR {operator} · C{clearance} {CLEARANCE_NAMES[clearance]}
        </p>
        <p>Remote handheld terminals are restricted to console sessions. Graphical workstation access requires a display of at least 900 columns.</p>
        <p className="mob-dim">Console service starting…</p>
        <div className="mob-log">
          {recent.map((e) => (
            <div key={e.seq}>
              {e.src}: {e.text}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
