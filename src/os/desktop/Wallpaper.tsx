import { memo } from 'react';
import { useSim } from '../system';
import './desktop.css';

/**
 * The desktop plate: a wireframe orrery whose bodies advance with simulation time,
 * station markings, and the property notice. Re-renders once every 2 s of sim time.
 */

const ORBITS = [
  { rx: 120, ry: 44, period: 600, phase: 0.1 },
  { rx: 190, ry: 70, period: 1400, phase: 0.55 },
  { rx: 270, ry: 100, period: 3100, phase: 0.8 },
  { rx: 360, ry: 133, period: 7300, phase: 0.33 },
] as const;

export const Wallpaper = memo(function Wallpaper() {
  const step = useSim((s) => Math.floor(s.tick / 8));
  const seconds = step * 2;
  return (
    <div className="wall" aria-hidden="true">
      <svg className="wall-orrery" viewBox="-420 -220 840 440" preserveAspectRatio="xMidYMid meet">
        <g transform="rotate(-12)">
          <line x1="-400" y1="0" x2="400" y2="0" className="wall-axis" />
          <line x1="0" y1="-160" x2="0" y2="160" className="wall-axis" />
          {ORBITS.map((o, i) => {
            const a = (seconds / o.period + o.phase) * Math.PI * 2;
            const x = Math.cos(a) * o.rx;
            const y = Math.sin(a) * o.ry;
            return (
              <g key={i}>
                <ellipse rx={o.rx} ry={o.ry} className="wall-orbit" />
                <line x1="0" y1="0" x2={x} y2={y} className="wall-radius" />
                <rect x={x - 2.5} y={y - 2.5} width="5" height="5" className="wall-body" />
                <text x={x + 7} y={y - 5} className="wall-label">
                  {`B${i + 1} ${((((a * 180) / Math.PI) % 360) + 360) % 360 | 0}°`.padEnd(8, ' ')}
                </text>
              </g>
            );
          })}
          <rect x="-4" y="-4" width="8" height="8" className="wall-core" />
          <circle r="16" className="wall-orbit" strokeDasharray="2 3" />
        </g>
      </svg>
      <div className="wall-plate tl">
        <div>OFFICE OF QUIET CONTINUITY</div>
        <div>CENTRAL MAINFRAME ORRERY-1 / SUBLEVEL B4 / RACK 11-14</div>
        <div>COMMISSIONED 1983.11.07 · REFIT 2019.04.30</div>
      </div>
      <div className="wall-plate br">
        <div>PROPERTY OF THE OFFICE. USE OF THIS SYSTEM CONSTITUTES CONSENT TO MONITORING.</div>
        <div>UNAUTHORISED ACCESS IS AN OFFENCE UNDER DIRECTIVE 7 (CONTINUITY OF RECORD).</div>
      </div>
    </div>
  );
});
