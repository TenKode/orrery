import { useId } from 'react';
import './ui.css';

/** A labelled level control, 0 to 100%, drawn as a segmented bar over a native range input. */
export function Slider({ label, value, onChange, disabled }: { label: string; value: number; onChange: (v: number) => void; disabled?: boolean }) {
  const id = useId();
  const pct = Math.round(value * 100);
  return (
    <div className={`ui-seg ui-slider${disabled ? ' off' : ''}`}>
      <label className="ui-seg-label" htmlFor={id}>
        {label}
      </label>
      <span className="ui-slider-track">
        <span className="ui-slider-fill" style={{ transform: `scaleX(${value})` }} />
        <input
          id={id}
          type="range"
          min={0}
          max={100}
          step={5}
          value={pct}
          disabled={disabled}
          onChange={(e) => onChange(Number(e.target.value) / 100)}
          aria-valuetext={`${pct}%`}
        />
      </span>
      <span className="ui-slider-val">{pct}%</span>
    </div>
  );
}
