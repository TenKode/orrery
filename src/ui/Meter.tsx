import './ui.css';

interface MeterProps {
  /** 0..1 */
  readonly value: number;
  readonly label?: string;
  /** Number of tick marks drawn under the bar. */
  readonly ticks?: number;
  /** Value above which the bar renders in the alert colour. Omit for never. */
  readonly critical?: number;
  readonly width?: number | string;
}

/** A segmented horizontal bar, like a panel meter. */
export function Meter({ value, label, ticks = 10, critical, width = '100%' }: MeterProps) {
  const v = Math.max(0, Math.min(1, value));
  const crit = critical !== undefined && v >= critical;
  return (
    <div className="ui-meter" style={{ width }} role="meter" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v * 100)} aria-label={label}>
      <div className="ui-meter-track">
        <div className={crit ? 'ui-meter-fill crit' : 'ui-meter-fill'} style={{ transform: `scaleX(${v})` }} />
      </div>
      <div className="ui-meter-ticks" style={{ backgroundSize: `${100 / ticks}% 100%` }} />
    </div>
  );
}
