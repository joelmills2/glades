// Builds public/data/climate.json: how much snow each major resort typically gets, week by week,
// over every winter (Nov 1 → Apr 30) since 2017–18.
//
// Two sources:
//   - station: US resorts with a SNOTEL station within 15 km that has measured precipitation for
//     most winters. Measured daily precipitation, with the station's temperature moved up to the
//     summit (6.5 °C/km) to split snow from rain and set how fluffy it is. Free, fast, no quota.
//   - model: everyone else. Open-Meteo's archive of the 9 km ECMWF IFS analysis at the summit.
//     The coarser 25 km ERA5 reanalysis smooths mountains away, so only the 9 km years are used.
//
// Raw daily snow water and temperature are cached per resort in scripts/data/climate/, so nothing
// is downloaded twice: a new winter (each May) fetches just that winter. Open-Meteo use is capped
// by the shared budget in scripts/data/usage.json, and the summary is rebuilt from the cache every run.
// Usage: npx tsx scripts/build-climate.ts
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { Climate, ClimateEntry, Resort, Slr } from '../src/lib/types';
import { slrFromTemp } from '../src/lib/snow';
import { applySlr, isMajor } from '../src/lib/resorts';
import { Budget, BudgetDone, DailyLimit, getJson, omWeight } from './lib/net';
import { loadStations, nearStations, stationDaily } from './lib/snotel';

const OUT = 'public/data/climate.json';
const DIR = 'scripts/data/climate';
const WEEKS = 26; // Nov 1 + 26 weeks ≈ Apr 30
const DAYS = 181;
const BATCH = 10;
const POW_CM = 15;
const MIN_COVER = 0.85; // a station winter counts if 85%+ of days have precipitation
const MIN_WINTERS = 5;
const LAPSE = 0.0065; // °C per m

// Every complete winter since the 9 km data starts (2017–18). A winter counts once it's over (May 1).
const now = new Date();
const LAST = now.getUTCMonth() >= 4 ? now.getUTCFullYear() - 1 : now.getUTCFullYear() - 2;
const SEASONS = Array.from({ length: LAST - 2017 + 1 }, (_, k) => 2017 + k); // season starting Nov of this year

/** Per-resort raw cache: daily snow water (mm) and summit temperature (°C) for each winter. */
interface Raw {
  src: 'station' | 'model';
  st?: { id: string; n: string; km: number; elev: number };
  winters: Record<string, { s: number[]; t: number[] }>;
  skip?: number[]; // station winters with too little data (not refetched)
}

mkdirSync(DIR, { recursive: true });
const budget = new Budget('scripts/data/usage.json', Number(process.env.OM_DAILY_CAP ?? 5000), Number(process.env.OM_RUN_CAP ?? 2000));
// Regional snow-density factors (build-slr.ts) apply when turning snow water into depth
const slr: Slr | null = existsSync('public/data/slr.json') ? JSON.parse(readFileSync('public/data/slr.json', 'utf8')) : null;
const resorts: Resort[] = applySlr(JSON.parse(readFileSync('public/data/resorts.json', 'utf8')), slr).filter(isMajor);
const rawPath = (id: string) => `${DIR}/${id}.json`;
const raw = new Map<string, Raw>();
for (const f of readdirSync(DIR)) if (f.endsWith('.json')) raw.set(f.slice(0, -5), JSON.parse(readFileSync(`${DIR}/${f}`, 'utf8')));
const saveRaw = (id: string) => writeFileSync(rawPath(id), JSON.stringify(raw.get(id)));
const r1 = (x: number) => Math.round(x * 10) / 10;
const dates = (y: number) => Array.from({ length: DAYS }, (_, i) => new Date(Date.UTC(y, 10, 1 + i)).toISOString().slice(0, 10));
const missing = (id: string) => SEASONS.filter((y) => !raw.get(id)?.winters[y] && !raw.get(id)?.skip?.includes(y));

// 1. Station-based history for US resorts (free). Decided once per resort; model otherwise.
const stations = await loadStations();
// New resorts, plus station resorts when a new winter has ended (re-reading a station is free)
const stationTodo = resorts.filter((r) => nearStations(r, stations).length && (!raw.has(r.id) || (raw.get(r.id)!.src === 'station' && missing(r.id).length)));
if (stationTodo.length) console.log(`Checking SNOTEL stations for ${stationTodo.length} US resorts…`);
for (const r of stationTodo) {
  const top = r.top ?? r.base ?? 0;
  let chosen = false;
  for (const { s, km } of nearStations(r, stations)) {
    const d = (await stationDaily([s.id], ['PRCP', 'TAVG'], `${SEASONS[0]}-11-01`, `${LAST + 1}-04-30`))[s.id] ?? {};
    const P = d.PRCP ?? {}, T = d.TAVG ?? {};
    // Fill missing temperature days with that station's average for the calendar month
    const mon: Record<string, number[]> = {};
    for (const [k, v] of Object.entries(T)) (mon[k.slice(5, 7)] ??= []).push((v - 32) / 1.8);
    const monAvg = (m: string) => (mon[m]?.length ? mon[m].reduce((a, b) => a + b, 0) / mon[m].length : -5);
    const winters: Raw['winters'] = {}, skip: number[] = [];
    for (const y of SEASONS) {
      const ds = dates(y);
      const cover = ds.filter((k) => P[k] != null && P[k] >= 0 && P[k] <= 10).length / DAYS;
      if (cover < MIN_COVER) { skip.push(y); continue; }
      const t = ds.map((k) => r1((T[k] != null ? (T[k] - 32) / 1.8 : monAvg(k.slice(5, 7))) - LAPSE * (top - s.elev)));
      const s_ = ds.map((k, i) => {
        const p = P[k] != null && P[k] >= 0 && P[k] <= 10 ? P[k] * 25.4 : 0;
        const snowFrac = t[i] <= 0 ? 1 : t[i] >= 3 ? 0 : 1 - t[i] / 3; // rain/snow split by temperature
        return r1(p * snowFrac);
      });
      winters[y] = { s: s_, t };
    }
    if (Object.keys(winters).length >= MIN_WINTERS) {
      raw.set(r.id, { src: 'station', st: { id: s.id, n: s.n, km: Math.round(km * 10) / 10, elev: s.elev }, winters, skip });
      saveRaw(r.id);
      console.log(`  ${r.n}: station ${s.n} (${Math.round(km * 10) / 10} km, ${Object.keys(winters).length} winters)`);
      chosen = true;
      break;
    }
  }
  if (!chosen) console.log(`  ${r.n}: no station with enough data, using the model`);
}

// 2. Model history (Open-Meteo, budgeted) for the rest, biggest resorts first, one winter at a time
const modelTodo = resorts.filter((r) => raw.get(r.id)?.src !== 'station' && missing(r.id).length);
console.log(`${resorts.length - modelTodo.length}/${resorts.length} resorts complete; ${modelTodo.length} need model data (budget left ${budget.left})`);
try {
  for (let i = 0; i < modelTodo.length; i += BATCH) {
    const b = modelTodo.slice(i, i + BATCH);
    for (const y of SEASONS) {
      const need = b.filter((r) => missing(r.id).includes(y));
      if (!need.length) continue;
      await budget.spend(omWeight(need.length, DAYS, 3));
      const d = await getJson(`https://archive-api.open-meteo.com/v1/archive?models=ecmwf_ifs`
        + `&latitude=${need.map((r) => r.lat).join(',')}&longitude=${need.map((r) => r.lon).join(',')}`
        + `&elevation=${need.map((r) => Math.round(r.top ?? r.base ?? 0)).join(',')}`
        + `&start_date=${y}-11-01&end_date=${y + 1}-04-30&daily=snowfall_sum,precipitation_sum,temperature_2m_mean&timezone=auto`);
      (Array.isArray(d) ? d : [d]).forEach((x: any, j: number) => {
        const r = need[j];
        const e: Raw = raw.get(r.id)?.src === 'model' ? raw.get(r.id)! : { src: 'model', winters: {} };
        const D = x.daily;
        e.winters[y] = {
          s: D.time.map((_: string, n: number) => {
            const p = D.precipitation_sum[n] ?? 0, sf = D.snowfall_sum[n] ?? 0;
            return r1(sf > 0 ? Math.min(p, sf / 0.7) : 0); // model's snow share of precipitation
          }),
          t: D.temperature_2m_mean.map((v: number | null) => r1(v ?? 0)),
        };
        raw.set(r.id, e);
        saveRaw(r.id);
      });
    }
    console.log(`  model: ${b.map((r) => r.n).join(', ')}`);
  }
} catch (e) {
  if (e instanceof BudgetDone) console.log(`Used this run's Open-Meteo budget (${budget.used} today); the next run continues.`);
  else if (e instanceof DailyLimit) console.log('Open-Meteo daily limit reached; the next run continues.');
  else throw e;
}

// 3. Summarize every resort from its cache (no downloads). Older entries stay until replaced.
function summarize(r: Raw, q: number): ClimateEntry {
  const ys = Object.keys(r.winters);
  const sw = Array.from({ length: WEEKS }, () => 0), pw = [...sw], sd = [...sw];
  let tot = 0;
  for (const y of ys) {
    const { s, t } = r.winters[y];
    const cm = s.map((v, i) => (v * slrFromTemp(t[i]) * q) / 10);
    tot += cm.reduce((a, b) => a + b, 0);
    for (let k = 0; k < WEEKS; k++) {
      const days = cm.slice(k * 7, k * 7 + 7);
      sw[k] += days.reduce((a, b) => a + b, 0);
      if (days.some((x) => x >= POW_CM)) pw[k]++;
      sd[k] += days.filter((x) => x >= 2.5).length;
    }
  }
  const n = ys.length;
  return {
    w: sw.map((_, k) => [r1(sw[k] / n), Math.round((pw[k] / n) * 100), r1(sd[k] / n)]),
    tot: Math.round(tot / n), yrs: n, src: r.src,
    ...(r.st ? { st: { n: r.st.n, km: r.st.km, elev: r.st.elev } } : {}),
  };
}
const climate: Climate = existsSync(OUT) ? JSON.parse(readFileSync(OUT, 'utf8')) : { start: '11-01', weeks: WEEKS, built: 0, c: {} };
let done = 0;
for (const r of resorts) {
  const e = raw.get(r.id);
  if (e && Object.keys(e.winters).length >= MIN_WINTERS && (e.src === 'station' || !missing(r.id).length)) {
    climate.c[r.id] = summarize(e, r.q ?? 1);
    done++;
  }
}
climate.built = Math.floor(Date.now() / 1000);
delete climate.src;
writeFileSync(OUT, JSON.stringify(climate));
const st = resorts.filter((r) => raw.get(r.id)?.src === 'station').length;
console.log(`History current for ${done}/${resorts.length} major resorts (${st} from stations). Open-Meteo used today: ${budget.used}`);
