/** A ski area, compacted from OpenSkiMap at build time. */
export interface Resort {
  id: string; // url-safe slug, unique
  n: string; // name
  r: string; // region code, e.g. "US-UT"
  rn: string; // region name, e.g. "Utah"
  c: string; // country code
  lat: number;
  lon: number;
  top: number | null; // summit elevation (m)
  base: number | null; // base elevation (m)
  web: string | null;
  km: number; // mapped downhill run km (size proxy)
  lifts: number;
  // Forecast precipitation correction from nearby SNOTEL stations (attached from calib.json at load)
  k?: number; // 1 = none
  cal?: CalibEntry; // the stations behind k
  q?: number; // snow-density factor from NOAA stations (slr.json); 1 = none
  slr?: SlrEntry;
}

/** Hourly weather series for one location (unix seconds, UTC). */
export interface Hourly {
  time: number[];
  temp: number[]; // °C
  precip: number[]; // mm water
  snowfall: number[]; // cm, Open-Meteo's fixed ~7:1 conversion
  wind: number[]; // km/h
  gust: number[]; // km/h
  fl: (number | null)[]; // freezing level (m)
  depth: (number | null)[]; // snow depth (m)
  q?: number; // regional snow-density factor for this place (see Slr); 1 = none
}

export interface Storm {
  s: number; // start unix
  e: number; // end unix
  cm: number; // Glades snow estimate (cm)
  slr: number; // average snow:liquid ratio
  rain: number; // mm rain during storm
}

/** Processed, compact per-resort weather. Arrays are indexed by local day starting at d0. */
export interface ResortWx {
  d0: string; // first local date YYYY-MM-DD
  off: number; // UTC offset seconds
  upd: number; // unix seconds when fetched
  snow: number[]; // cm per local day (Glades SLR)
  on: number[]; // overnight cm (prev 16:00 -> 09:00) credited to day
  rain: number[]; // mm
  tmax: number[];
  tmin: number[];
  gust: number[]; // max lift-hours gust km/h
  slr: number[]; // snow-weighted SLR (0 if no snow)
  sl: (number | null)[]; // snow level (m) during precip, null if dry
  n24?: number[]; // new snow in the 24h before 9am (older summaries may lack it)
  fr: number[]; // fresh snow credited to the ski day (48h before 9am + half of daytime)
  dep: (number | null)[]; // modeled snow depth at 9am (cm)
  score: number[]; // 0-10 ski-day score
  storms: Storm[];
}

export interface Summary {
  generated: number; // last run (major resorts refresh every run)
  full?: number; // last run that refreshed every area
  wx: Record<string, ResortWx>;
}

export type Units = 'imperial' | 'metric';

/** Historical (10-season) weekly snow stats per major resort. Week 0 starts Nov 1. */
export interface ClimateEntry {
  w: [number, number, number][]; // [avg cm/week, % of seasons with a ≥15 cm day, avg snowy days]
  tot: number; // average Nov–Apr total (cm)
  yrs: number;
  src?: 'station' | 'model'; // measured at a SNOTEL station, or the 9 km weather model (older entries: unset)
  st?: { n: string; km: number; elev: number }; // the station, when src is 'station' (elev in m)
}

/** Per-resort precipitation correction from SNOTEL stations (scripts/build-calibration.ts). */
export interface CalibEntry {
  f: number; // multiply forecast precip by this
  st: { n: string; km: number; elev: number; f: number }[]; // stations used
}
export interface Calib { built: number; winters: string; c: Record<string, CalibEntry> }
export interface Climate { start: string; weeks: number; built: number; src?: string; c: Record<string, ClimateEntry> }

/** Per-area snow-density correction from NOAA GHCN-Daily stations (scripts/build-slr.ts). */
export interface SlrEntry {
  q: number; // multiply our snow-to-liquid ratio by this
  n: number; // stations used
  km: number; // distance to the nearest one
}
export interface Slr { built: number; winters: string; c: Record<string, SlrEntry> }

/** How much of a mountain is open, from the resort's own lift and trail feed (scripts/build-status.ts). */
export interface StatusEntry {
  t: number; // unix when we read the feed
  rep?: number; // unix when the resort last updated its report, if the feed says
  lo: number; lt: number; // lifts open, on hold or scheduled to run today / total
  ro: number; rt: number; // runs open / total
  ao?: number; at?: number; // acres open / total, when given
  d?: [number, number][]; // [open, total] runs: green, blue, black, double black
  of?: string; // set when one feed covers a bigger resort than this area alone
  src: string; // which feed
}
export interface Status { built: number; s: Record<string, StatusEntry> }
