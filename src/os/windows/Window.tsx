import { memo, useCallback, useRef } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';
import { Glyph } from '../../ui/Glyph';
import type { AppManifest } from '../apps';
import { Fault } from './Fault';
import type { Rect, SnapZone, Win } from './model';
import { displayRect, GRAB_MARGIN } from './model';
import { useWm } from './store';
import './windows.css';

type Edge = 'n' | 's' | 'e' | 'w' | 'ne' | 'nw' | 'se' | 'sw';
const EDGES: readonly Edge[] = ['n', 's', 'e', 'w', 'ne', 'nw', 'se', 'sw'];
/** Pointer distance from a desktop edge that arms a snap. */
const SNAP_EDGE = 4;

export function pidOf(winId: string): number {
  return 400 + Number(winId.slice(1)) * 7;
}

function zoneAt(x: number, y: number, bw: number): SnapZone | null {
  if (y <= SNAP_EDGE) return 'max';
  if (x <= SNAP_EDGE) return 'left';
  if (x >= bw - SNAP_EDGE) return 'right';
  return null;
}

function applyRect(el: HTMLElement, r: Rect): void {
  el.style.left = `${r.x}px`;
  el.style.top = `${r.y}px`;
  el.style.width = `${r.w}px`;
  el.style.height = `${r.h}px`;
}

export const Window = memo(function Window({ win, app }: { win: Win; app: AppManifest }) {
  const ref = useRef<HTMLDivElement>(null);
  const bounds = useWm((s) => s.bounds);
  const focused = useWm((s) => s.focused === win.id);
  const wmFocus = useWm((s) => s.focus);
  const pid = pidOf(win.id);
  const r = displayRect(win, bounds);

  const desktopOrigin = () => ref.current?.parentElement?.getBoundingClientRect() ?? { left: 0, top: 0 };

  const onTitleDown = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 || (e.target as HTMLElement).closest('button')) return;
      const el = ref.current;
      if (!el) return;
      e.preventDefault();
      const wm = useWm.getState();
      wm.focus(win.id);
      const pid = e.pointerId;
      const origin = desktopOrigin();
      let start = { px: e.clientX, py: e.clientY, rect: displayRect(win, wm.bounds) };
      let detached = win.mode !== 'max' && win.unsnapped === null;
      let moved = false;
      let zone: SnapZone | null = null;
      let pos = { x: start.rect.x, y: start.rect.y };

      const onMove = (ev: PointerEvent) => {
        if (ev.pointerId !== pid) return;
        const dx = ev.clientX - start.px;
        const dy = ev.clientY - start.py;
        if (!moved && Math.abs(dx) + Math.abs(dy) < 3) return;
        moved = true;
        el.classList.add('dragging');
        if (!detached) {
          // Pull a maximised or snapped window off at its normal size, keeping the grab point under the pointer.
          detached = true;
          const s = useWm.getState();
          const cur = s.wins.find((w) => w.id === win.id);
          if (!cur) return;
          const px = ev.clientX - origin.left;
          const normal = cur.unsnapped ?? cur.rect;
          const ratio = (start.px - origin.left - start.rect.x) / Math.max(1, start.rect.w);
          const nx = Math.round(px - normal.w * ratio);
          if (cur.unsnapped) s.unsnap(win.id, px);
          s.move(win.id, nx, Math.max(0, start.rect.y));
          const after = useWm.getState().wins.find((w) => w.id === win.id);
          if (after) start = { px: ev.clientX, py: ev.clientY, rect: after.rect };
          return;
        }
        const b = useWm.getState().bounds;
        pos = {
          x: Math.min(Math.max(start.rect.x + dx, GRAB_MARGIN - start.rect.w), b.w - GRAB_MARGIN),
          y: Math.min(Math.max(start.rect.y + dy, 0), b.h - 22),
        };
        applyRect(el, { ...start.rect, ...pos });
        zone = zoneAt(ev.clientX - origin.left, ev.clientY - origin.top, b.w);
        useWm.getState().setSnapPreview(zone);
      };
      const onUp = (ev: PointerEvent) => {
        if (ev.pointerId !== pid) return;
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        el.classList.remove('dragging');
        const s = useWm.getState();
        s.setSnapPreview(null);
        if (!moved) return;
        if (zone) s.snap(win.id, zone);
        else s.move(win.id, pos.x, pos.y);
      };
      // Listen on the window so fast pointers and re-renders never drop the gesture.
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [win],
  );

  const onResizeDown = useCallback(
    (edge: Edge) => (e: ReactPointerEvent<HTMLDivElement>) => {
      if (e.button !== 0 || win.mode === 'max') return;
      const el = ref.current;
      if (!el) return;
      e.preventDefault();
      e.stopPropagation();
      useWm.getState().focus(win.id);
      const pid = e.pointerId;
      const start = { px: e.clientX, py: e.clientY, rect: win.rect };
      const min = app.minSize;
      let rect = start.rect;
      const onMove = (ev: PointerEvent) => {
        if (ev.pointerId !== pid) return;
        const dx = ev.clientX - start.px;
        const dy = ev.clientY - start.py;
        let { x, y, w, h } = start.rect;
        if (edge.includes('e')) w = Math.max(min.w, w + dx);
        if (edge.includes('s')) h = Math.max(min.h, h + dy);
        if (edge.includes('w')) {
          const nw = Math.max(min.w, w - dx);
          x += w - nw;
          w = nw;
        }
        if (edge.includes('n')) {
          const nh = Math.max(min.h, h - dy);
          const ny = Math.max(0, y + h - nh);
          h = y + h - ny;
          y = ny;
        }
        rect = { x, y, w, h };
        applyRect(el, rect);
      };
      const onUp = (ev: PointerEvent) => {
        if (ev.pointerId !== pid) return;
        window.removeEventListener('pointermove', onMove);
        window.removeEventListener('pointerup', onUp);
        window.removeEventListener('pointercancel', onUp);
        el.classList.remove('dragging');
        useWm.getState().resize(win.id, rect, min);
      };
      el.classList.add('dragging');
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
    },
    [win, app.minSize],
  );

  const Body = app.component;
  const classes = ['win', focused ? 'focused' : '', win.mode === 'max' ? 'max' : ''].join(' ');

  return (
    <div
      ref={ref}
      className={classes}
      role="dialog"
      aria-label={`${app.title} window`}
      aria-hidden={win.mode === 'min' ? true : undefined}
      data-win={win.id}
      data-app={app.id}
      style={{ left: r.x, top: r.y, width: r.w, height: r.h, zIndex: win.z, display: win.mode === 'min' ? 'none' : undefined }}
      onPointerDownCapture={() => {
        if (!focused) wmFocus(win.id);
      }}
    >
      <div className="win-title" onPointerDown={onTitleDown} onDoubleClick={() => useWm.getState().toggleMax(win.id)}>
        <span className="win-glyph">
          <Glyph id={app.glyph} />
        </span>
        <span className="win-name">{app.title}</span>
        <span className="win-proc" aria-hidden="true">
          {app.exec}[{pid}]
        </span>
        <span className="win-spacer" />
        <button type="button" className="win-btn" aria-label="Minimise" title="Minimise (Alt+M)" onClick={() => useWm.getState().minimize(win.id)}>
          <Glyph id="min" />
        </button>
        <button
          type="button"
          className="win-btn"
          aria-label={win.mode === 'max' ? 'Restore' : 'Maximise'}
          title="Maximise (Alt+Up)"
          onClick={() => useWm.getState().toggleMax(win.id)}
        >
          <Glyph id={win.mode === 'max' ? 'restore' : 'max'} />
        </button>
        <button type="button" className="win-btn close" aria-label="Close" title="Close (Alt+W)" onClick={() => useWm.getState().close(win.id)}>
          <Glyph id="close" />
        </button>
      </div>
      <div className="win-body">
        <Fault exec={app.exec} pid={pid}>
          <Body winId={win.id} />
        </Fault>
      </div>
      {win.mode === 'normal'
        ? EDGES.map((edge) => <div key={edge} className={`win-rs rs-${edge}`} onPointerDown={onResizeDown(edge)} aria-hidden="true" />)
        : null}
      <i className="win-tick tl" aria-hidden="true" />
      <i className="win-tick tr" aria-hidden="true" />
      <i className="win-tick bl" aria-hidden="true" />
      <i className="win-tick br" aria-hidden="true" />
    </div>
  );
});
