// Open-Meteo access, shared by the pipeline and the browser.
import type { Hourly } from './types';
import { hourSnow, localParts, dayDiff } from './snow';

const FORECAST = 'https://api.open-meteo.com/v1/forecast';
const ENSEMBLE = 'https://ensemble-api.open-meteo.com/v1/ensemble';
const HOURLY_VARS = 'temperature_2m,precipitation,snowfall,wind_speed_10m,wind_gusts_10m,freezing_level_height,snow_depth';

// k: precipitation correction from nearby snow stations (1 = none). Applied to precip and snowfall.
// q: regional snow-density factor (see hourSnow), carried on the returned hourly data.
export interface Point { lat: number; lon: number; elev: number | null; k?: number; q?: number }
export interface HourlyResult { hourly: Hourly; off: number; tz: string }

const fmt = (x: number) => x.toFixed(4);

async function getJson(url: string, tries = 4): Promise<any> {
  for (let a = 0; ; a++) {
    const res = await fetch(url);
    if (res.ok) return res.json();
    const body = await res.text();
    if (a >= tries - 1 || (res.status !== 429 && res.status < 500)) {
      throw new Error(`Open-Meteo ${res.status}: ${body.slice(0, 200)}`);
    }
    // A shared IP (e.g. GitHub's runners) can hit the per-minute limit; it clears within a minute
    const wait = res.status === 429 ? 20_000 * (a + 1) : 5000 * (a + 1);
    console.warn(`Open-Meteo ${res.status} (${body.slice(0, 60)}), retrying in ${wait / 1000}s`);
    await new Promise((r) => setTimeout(r, wait));
  }
}

function elevParam(pts: Point[]) {
  // Missing elevations fall back to Open-Meteo's own terrain model
  return pts.every((p) => p.elev == null) ? '' : `&elevation=${pts.map((p) => (p.elev == null ? 'nan' : Math.round(p.elev))).join(',')}`;
}

function parseHourly(d: any, k = 1, q = 1): HourlyResult {
  const h = d.hourly;
  return {
    off: d.utc_offset_seconds,
    tz: d.timezone,
    hourly: {
      time: h.time,
      temp: h.temperature_2m.map((x: number | null) => x ?? 0),
      precip: h.precipitation.map((x: number | null) => (x ?? 0) * k),
      snowfall: h.snowfall.map((x: number | null) => (x ?? 0) * k),
      wind: h.wind_speed_10m.map((x: number | null) => x ?? 0),
      gust: h.wind_gusts_10m.map((x: number | null) => x ?? 0),
      fl: h.freezing_level_height,
      depth: h.snow_depth,
      q,
    },
  };
}

/** Hourly forecast (+ past days) for many points in one request. */
export async function fetchHourly(pts: Point[], pastDays = 7, forecastDays = 16): Promise<HourlyResult[]> {
  const url = `${FORECAST}?latitude=${pts.map((p) => fmt(p.lat)).join(',')}&longitude=${pts.map((p) => fmt(p.lon)).join(',')}`
    + `${elevParam(pts)}&hourly=${HOURLY_VARS}&past_days=${pastDays}&forecast_days=${forecastDays}&timeformat=unixtime&timezone=auto`;
  const d = await getJson(url);
  return (Array.isArray(d) ? d : [d]).map((x: any, i: number) => parseHourly(x, pts[i].k ?? 1, pts[i].q ?? 1));
}

export const MODELS = [
  { id: 'ecmwf_ifs025', name: 'ECMWF' },
  { id: 'gfs_seamless', name: 'GFS' },
  { id: 'gem_seamless', name: 'GEM (Canada)' },
  { id: 'icon_seamless', name: 'ICON' },
  { id: 'ncep_hrrr_conus', name: 'HRRR (US, 2 days)' },
] as const;

/** Daily snow per model, with our SLR applied hour by hour. */
export async function fetchModels(p: Point): Promise<{ dates: string[]; byModel: Record<string, (number | null)[]> }> {
  const url = `${FORECAST}?latitude=${fmt(p.lat)}&longitude=${fmt(p.lon)}${elevParam([p])}`
    + `&hourly=temperature_2m,precipitation,snowfall&models=${MODELS.map((m) => m.id).join(',')}&forecast_days=16&timeformat=unixtime&timezone=auto`;
  const d = await getJson(url);
  const off = d.utc_offset_seconds;
  const time: number[] = d.hourly.time;
  const d0 = localParts(time[0], off).date;
  const nd = dayDiff(d0, localParts(time[time.length - 1], off).date) + 1;
  const dates = Array.from({ length: nd }, (_, i) => new Date(Date.parse(d0) + i * 864e5).toISOString().slice(0, 10));
  const byModel: Record<string, (number | null)[]> = {};
  const k = p.k ?? 1, q = p.q ?? 1;
  for (const m of MODELS) {
    const P = d.hourly[`precipitation_${m.id}`], S = d.hourly[`snowfall_${m.id}`], T = d.hourly[`temperature_2m_${m.id}`];
    if (!P) continue;
    const out: (number | null)[] = new Array(nd).fill(null);
    time.forEach((t, i) => {
      if (P[i] == null) return;
      const di = dayDiff(d0, localParts(t, off).date);
      out[di] = (out[di] ?? 0) + hourSnow(P[i] * k, (S[i] ?? 0) * k, T[i] ?? 0, q).cm;
    });
    if (out.some((v) => v != null)) byModel[m.id] = out;
  }
  return { dates, byModel };
}

/**
 * Ensemble members (GFS + ECMWF) -> per-day snow for every member.
 * Returns dates and members[m][day] in cm.
 */
export async function fetchEnsemble(p: Point): Promise<{ dates: string[]; members: number[][] }> {
  const url = `${ENSEMBLE}?latitude=${fmt(p.lat)}&longitude=${fmt(p.lon)}${elevParam([p])}`
    + `&hourly=precipitation,snowfall,temperature_2m&models=gfs025,ecmwf_ifs025&forecast_days=16&timeformat=unixtime&timezone=auto`;
  const d = await getJson(url);
  const off = d.utc_offset_seconds;
  const time: number[] = d.hourly.time;
  const d0 = localParts(time[0], off).date;
  const nd = dayDiff(d0, localParts(time[time.length - 1], off).date) + 1;
  const dates = Array.from({ length: nd }, (_, i) => new Date(Date.parse(d0) + i * 864e5).toISOString().slice(0, 10));
  const members: number[][] = [];
  const k = p.k ?? 1, q = p.q ?? 1;
  for (const key of Object.keys(d.hourly)) {
    if (!key.startsWith('precipitation')) continue;
    const suffix = key.slice('precipitation'.length);
    const P = d.hourly[key], S = d.hourly['snowfall' + suffix], T = d.hourly['temperature_2m' + suffix];
    if (!S || !T) continue;
    const out = new Array(nd).fill(0);
    let valid = 0;
    time.forEach((t, i) => {
      if (P[i] == null) return;
      valid++;
      out[dayDiff(d0, localParts(t, off).date)] += hourSnow(P[i] * k, (S[i] ?? 0) * k, T[i] ?? 0, q).cm;
    });
    if (valid > 24) members.push(out);
  }
  return { dates, members };
}

/** Percentile of a numeric array (p in 0..1). */
export function pct(xs: number[], p: number) {
  if (!xs.length) return 0;
  const s = [...xs].sort((a, b) => a - b);
  const i = (s.length - 1) * p;
  const lo = Math.floor(i), hi = Math.ceil(i);
  return s[lo] + (s[hi] - s[lo]) * (i - lo);
}
