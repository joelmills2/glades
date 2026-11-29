import type { Calib, Resort } from './types';

/**
 * "Major" resorts shown on the map by default (~170 in North America):
 * 25+ km of mapped runs, or 10+ lifts with at least 10 km of runs.
 */
export const isMajor = (r: Resort) => r.km >= 25 || (r.lifts >= 10 && r.km >= 10);

/** Forecast request point for a resort, carrying its station correction. */
export const pointOf = (r: Resort, elev: number | null = r.top ?? r.base) => ({ lat: r.lat, lon: r.lon, elev, k: r.k ?? 1 });

/** Attach SNOTEL corrections (calib.json) to resorts. */
export function applyCalib(rs: Resort[], calib: Calib | null) {
  if (!calib) return rs;
  for (const r of rs) {
    const c = calib.c[r.id];
    if (c) { r.k = c.f; r.kh = c.h; r.cal = c; }
  }
  return rs;
}
