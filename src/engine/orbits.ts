import type { SatelliteDef } from '../content/network';

/**
 * Satellite ground positions and the sun's sub-point, as pure functions of simulation time.
 * Orbits are circular; good enough for a tracking display and exactly repeatable.
 */

/** Orbit epoch: the first recording at Station KV, 14 October 1983, 02:51:06 UTC. */
export const ORBIT_EPOCH = Date.UTC(1983, 9, 14, 2, 51, 6);
const SIDEREAL_DAY_MS = 86_164_091;
const RAD = Math.PI / 180;

export interface GroundPoint {
  readonly lat: number;
  readonly lon: number;
}

export function wrapLon(lon: number): number {
  return ((((lon + 180) % 360) + 360) % 360) - 180;
}

/** Sub-satellite point at `time`. */
export function subSatellite(sat: SatelliteDef, time: number): GroundPoint {
  const minutes = (time - ORBIT_EPOCH) / 60_000;
  const u = (sat.phase + (360 * minutes) / sat.period) * RAD;
  const inc = sat.inclination * RAD;
  const lat = Math.asin(Math.sin(inc) * Math.sin(u)) / RAD;
  const earth = (360 * (time - ORBIT_EPOCH)) / SIDEREAL_DAY_MS;
  const lon = sat.raan + Math.atan2(Math.cos(inc) * Math.sin(u), Math.cos(u)) / RAD - earth;
  return { lat, lon: wrapLon(lon) };
}

/** Ground track from `before` minutes ago to `after` minutes ahead, sampled every `step` minutes. */
export function groundTrack(sat: SatelliteDef, time: number, before: number, after: number, step = 1): GroundPoint[] {
  const out: GroundPoint[] = [];
  for (let m = -before; m <= after; m += step) out.push(subSatellite(sat, time + m * 60_000));
  return out;
}

/** Whether a satellite is above `minElevation` degrees as seen from a ground site (spherical earth). */
export function inView(sat: SatelliteDef, time: number, site: GroundPoint, minElevation = 5): boolean {
  const p = subSatellite(sat, time);
  const c = Math.sin(p.lat * RAD) * Math.sin(site.lat * RAD) + Math.cos(p.lat * RAD) * Math.cos(site.lat * RAD) * Math.cos((p.lon - site.lon) * RAD);
  const central = Math.acos(Math.max(-1, Math.min(1, c)));
  // Orbit radius from period (Kepler's third law), in earth radii.
  const r = Math.cbrt((sat.period / 84.49) ** 2);
  const elevation = Math.atan2(Math.cos(central) - 1 / r, Math.sin(central)) / RAD;
  return elevation >= minElevation;
}

/** The point on earth where the sun is overhead (ignores the equation of time). */
export function subSolar(time: number): GroundPoint {
  const d = new Date(time);
  const start = Date.UTC(d.getUTCFullYear(), 0, 0);
  const doy = (time - start) / 86_400_000;
  const lat = -23.44 * Math.cos((2 * Math.PI * (doy + 10)) / 365.25);
  const hours = d.getUTCHours() + d.getUTCMinutes() / 60 + d.getUTCSeconds() / 3600;
  return { lat, lon: wrapLon((12 - hours) * 15) };
}

/** Cosine of the sun's zenith angle at a point: above 0 is day. */
export function daylight(sun: GroundPoint, lat: number, lon: number): number {
  return Math.sin(sun.lat * RAD) * Math.sin(lat * RAD) + Math.cos(sun.lat * RAD) * Math.cos(lat * RAD) * Math.cos((lon - sun.lon) * RAD);
}
