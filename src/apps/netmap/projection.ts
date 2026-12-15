/**
 * Equirectangular projection cropped to the inhabited latitudes (84N to 60S), so the
 * map is 2.5:1 and no space goes to the poles.
 */
export const LAT_TOP = 84;
export const LAT_BOTTOM = -60;
export const ASPECT = 360 / (LAT_TOP - LAT_BOTTOM);

export interface Proj {
  readonly w: number;
  readonly h: number;
  x(lon: number): number;
  y(lat: number): number;
}

export function projection(w: number, h: number): Proj {
  return {
    w,
    h,
    x: (lon) => ((lon + 180) / 360) * w,
    y: (lat) => ((LAT_TOP - lat) / (LAT_TOP - LAT_BOTTOM)) * h,
  };
}

/** Largest 2.5:1 stage that fits in an area. */
export function fitStage(aw: number, ah: number): { w: number; h: number } {
  if (aw <= 0 || ah <= 0) return { w: 0, h: 0 };
  const w = Math.min(aw, ah * ASPECT);
  return { w: Math.floor(w), h: Math.floor(w / ASPECT) };
}

/**
 * Segments for a line between two positions, split at the antimeridian when the short way
 * round crosses it. Returns pairs of screen points.
 */
export function segments(p: Proj, lat1: number, lon1: number, lat2: number, lon2: number): [number, number, number, number][] {
  const d = lon2 - lon1;
  if (Math.abs(d) <= 180) return [[p.x(lon1), p.y(lat1), p.x(lon2), p.y(lat2)]];
  // Cross the edge: unwrap lon2, find the latitude at the crossing, draw both halves.
  const lon2u = d > 0 ? lon2 - 360 : lon2 + 360;
  const edge = d > 0 ? -180 : 180;
  const f = (edge - lon1) / (lon2u - lon1);
  const latE = lat1 + (lat2 - lat1) * f;
  return [
    [p.x(lon1), p.y(lat1), p.x(edge), p.y(latE)],
    [p.x(-edge), p.y(latE), p.x(lon2), p.y(lat2)],
  ];
}

/** Splits a sampled track into runs that do not jump across the antimeridian. */
export function trackRuns(p: Proj, pts: readonly { lat: number; lon: number }[]): [number, number][][] {
  const runs: [number, number][][] = [];
  let run: [number, number][] = [];
  let prev: { lat: number; lon: number } | undefined;
  for (const q of pts) {
    if (prev && Math.abs(q.lon - prev.lon) > 180) {
      if (run.length > 1) runs.push(run);
      run = [];
    }
    run.push([p.x(q.lon), p.y(q.lat)]);
    prev = q;
  }
  if (run.length > 1) runs.push(run);
  return runs;
}
