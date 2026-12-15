import { useEffect, useRef } from 'react';
import './ui.css';

/**
 * Canvas trace of a 0..1 series, drawn like an oscilloscope: a crisp 1px line,
 * a faint fill beneath, and a horizontal reference grid.
 */
export function Sparkline({
  data,
  height = 48,
  capacity,
  label,
}: {
  data: readonly number[];
  height?: number;
  capacity: number;
  label: string;
}) {
  const ref = useRef<HTMLCanvasElement>(null);
  const width = useRef(0);

  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ro = new ResizeObserver(([entry]) => {
      if (!entry) return;
      width.current = Math.round(entry.contentRect.width);
      draw(canvas, data, capacity, width.current, height);
    });
    ro.observe(canvas);
    return () => ro.disconnect();
    // Size changes are handled by the observer; data changes by the effect below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [capacity, height]);

  useEffect(() => {
    const canvas = ref.current;
    if (canvas && width.current > 0) draw(canvas, data, capacity, width.current, height);
  }, [data, capacity, height]);

  return <canvas ref={ref} className="ui-spark" style={{ height }} role="img" aria-label={label} />;
}

function draw(canvas: HTMLCanvasElement, data: readonly number[], capacity: number, w: number, h: number): void {
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
    canvas.width = w * dpr;
    canvas.height = h * dpr;
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  ctx.strokeStyle = '#1f1f1f';
  ctx.lineWidth = 1;
  ctx.beginPath();
  for (let i = 1; i < 4; i++) {
    const y = Math.round((h * i) / 4) + 0.5;
    ctx.moveTo(0, y);
    ctx.lineTo(w, y);
  }
  ctx.stroke();
  if (data.length < 2) return;
  const step = w / Math.max(1, capacity - 1);
  const x0 = w - (data.length - 1) * step;
  ctx.beginPath();
  data.forEach((v, i) => {
    const x = x0 + i * step;
    const y = h - 1 - v * (h - 2);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.strokeStyle = '#d6d6d6';
  ctx.stroke();
  ctx.lineTo(w, h);
  ctx.lineTo(x0, h);
  ctx.closePath();
  ctx.fillStyle = 'rgba(214,214,214,0.06)';
  ctx.fill();
}
