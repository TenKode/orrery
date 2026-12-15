/** 12px line glyphs drawn in the border stroke weight. No icon library, by design. */

export type GlyphId =
  | 'close'
  | 'max'
  | 'restore'
  | 'min'
  | 'session'
  | 'klog'
  | 'config'
  | 'terminal'
  | 'generic'
  | 'fullscreen'
  | 'windowed'
  | 'run'
  | 'archive'
  | 'map'
  | 'netmon'
  | 'diag'
  | 'ops'
  | 'mail'
  | 'decrypt'
  | 'signal';

const PATHS: Record<GlyphId, string> = {
  close: 'M3 3L9 9M9 3L3 9',
  max: 'M2.5 2.5H9.5V9.5H2.5Z M2.5 4.5H9.5',
  restore: 'M4.5 2.5H9.5V7.5 M2.5 4.5H7.5V9.5H2.5Z',
  min: 'M3 8.5H9',
  session: 'M1.5 2.5H10.5V8.5H1.5Z M4 10.5H8 M6 8.5V10.5 M3.5 6.5L5 5L6.5 6L8.5 4',
  klog: 'M2.5 1.5H9.5V10.5H2.5Z M4 4H8 M4 6H8 M4 8H6.5',
  config: 'M2 3.5H10 M2 8.5H10 M4.5 2V5 M7.5 7V10',
  terminal: 'M1.5 2.5H10.5V9.5H1.5Z M3.5 5L5 6.25L3.5 7.5 M6 7.5H8.5',
  generic: 'M2.5 2.5H9.5V9.5H2.5Z',
  fullscreen: 'M1.5 4V1.5H4 M8 1.5H10.5V4 M10.5 8V10.5H8 M4 10.5H1.5V8',
  windowed: 'M4 1.5V4H1.5 M10.5 4H8V1.5 M8 10.5V8H10.5 M1.5 8H4V10.5',
  run: 'M2.5 2.5L9.5 6L2.5 9.5Z',
  archive: 'M1.5 2.5H10.5V5H1.5Z M2.5 5V10.5H9.5V5 M4.5 7H7.5',
  map: 'M1.5 2.5H10.5V9.5H1.5Z M1.5 6H10.5 M6 2.5V9.5 M3.5 4.5H4.5 M7.5 7.5H8.5',
  netmon: 'M1.5 9.5H10.5 M2.5 9.5V7 M4.5 9.5V4 M6.5 9.5V6 M8.5 9.5V2.5',
  diag: 'M1.5 6H3.5L4.5 3L6 9L7.5 4.5L8.5 6H10.5',
  ops: 'M6 1.5V10.5 M1.5 6H10.5 M3 3L9 9 M6 3.5A2.5 2.5 0 1 1 5.99 3.5',
  mail: 'M1.5 2.5H10.5V9.5H1.5Z M1.5 2.5L6 6.5L10.5 2.5',
  decrypt: 'M3.5 5.5V3.5A2.5 2.5 0 0 1 8.5 3.5V5.5 M2.5 5.5H9.5V10.5H2.5Z M6 7.5V8.5',
  signal: 'M1.5 6H3L4 2.5L5.5 9.5L7 4L8 7.5L9 6H10.5',
};

export function Glyph({ id, size = 12, title }: { id: GlyphId; size?: number; title?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 12 12"
      fill="none"
      stroke="currentColor"
      strokeWidth="1"
      shapeRendering="crispEdges"
      aria-hidden={title ? undefined : true}
      role={title ? 'img' : undefined}
    >
      {title ? <title>{title}</title> : null}
      <path d={PATHS[id]} />
    </svg>
  );
}
