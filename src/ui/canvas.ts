import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

/** Canvas colours. Mirrors styles/tokens.css; canvas cannot read custom properties cheaply per frame. */
export const INK = {
  bg: '#000000',
  bg1: '#0a0a0a',
  grid: '#161616',
  line: '#2a2a2a',
  lineMid: '#383838',
  lineHi: '#4a4a4a',
  faint: '#555555',
  dim: '#808080',
  ink: '#b8b8b8',
  hi: '#ededed',
  alert: '#d0342c',
} as const;

export const FONT = "'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace";

export interface CanvasSize {
  readonly w: number;
  readonly h: number;
  readonly dpr: number;
}

/**
 * Tracks a canvas's CSS size and keeps its backing store matched to it at device resolution.
 * Returns the size so drawing code can re-run when it changes.
 */
export function useCanvasSize(ref: RefObject<HTMLCanvasElement | null>): CanvasSize {
  const [size, setSize] = useState<CanvasSize>({ w: 0, h: 0, dpr: 1 });
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    const ro = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const w = Math.round(entry.contentRect.width);
      const h = Math.round(entry.contentRect.height);
      if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
        canvas.width = w * dpr;
        canvas.height = h * dpr;
      }
      setSize((s) => (s.w === w && s.h === h && s.dpr === dpr ? s : { w, h, dpr }));
    });
    ro.observe(canvas);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

/** A 2D context prepared for CSS-pixel drawing, cleared. Null until the canvas has a size. */
export function context2d(canvas: HTMLCanvasElement | null, size: CanvasSize): CanvasRenderingContext2D | null {
  if (!canvas || size.w === 0 || size.h === 0) return null;
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(size.dpr, 0, 0, size.dpr, 0, 0);
  ctx.clearRect(0, 0, size.w, size.h);
  return ctx;
}

/**
 * Calls `frame` on animation frames at up to `fps`, only while `active` and the page is visible.
 * The callback is read through a ref, so it may change every render without restarting the loop.
 */
export function useFrameLoop(frame: (now: number) => void, active: boolean, fps = 30): void {
  const cb = useRef(frame);
  useEffect(() => {
    cb.current = frame;
  });
  useEffect(() => {
    if (!active) return;
    let raf = 0;
    let last = 0;
    const interval = 1000 / fps;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      if (document.hidden || now - last < interval) return;
      last = now;
      cb.current(now);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [active, fps]);
}

/** Reads the document's motion preference as set by the shell (data-motion on <html>). */
export function prefersStill(): boolean {
  return document.documentElement.dataset['motion'] === 'reduced';
}

/** Observes an element's content-box size. */
export function useElementSize(ref: RefObject<HTMLElement | null>): { w: number; h: number } {
  const [size, setSize] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([entry]) => {
      if (!entry) return;
      const w = Math.round(entry.contentRect.width);
      const h = Math.round(entry.contentRect.height);
      setSize((s) => (s.w === w && s.h === h ? s : { w, h }));
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
  return size;
}

/** Sizes a canvas's backing store for CSS size w x h and returns a cleared, scaled context. */
export function prepare(canvas: HTMLCanvasElement | null, w: number, h: number): CanvasRenderingContext2D | null {
  if (!canvas || w <= 0 || h <= 0) return null;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  if (canvas.width !== Math.round(w * dpr) || canvas.height !== Math.round(h * dpr)) {
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
  }
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return ctx;
}
