// Builds public/data/calib.json: a per-resort precipitation correction from nearby SNOTEL stations.
//
// Weather models smooth mountains, so they miss a lot of the extra snow that terrain squeezes out
// (and overdo it in a few places). SNOTEL stations (USDA NRCS, western US) measure precipitation
// every day at mountain sites, many right at ski areas. For each station we compare two recent
// winters of measured precipitation with what the models gave for that exact spot and elevation:
//   - h: the 9 km ECMWF analysis that snow history uses
//   - f: what the live forecast blend predicted one day ahead (Open-Meteo previous-runs API).
//     Not the historical-forecast archive: it's stitched from the first hour of each run, where
//     HRRR is still spinning up, so it reads 30–75% low in the mountains and would over-correct.
// A resort within 15 km of stations gets their distance-weighted ratio. Gauges catch a bit less snow
// than really falls in wind, so if anything this under-corrects.
//
// Resumable like build-climate.ts: station results are cached in scripts/data/snotel-cache.json,
// and it stops cleanly at Open-Meteo's daily limit. Usage: npx tsx scripts/build-calibration.ts [--no-fetch]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { Calib, Resort } from '../src/lib/types';
import { haversineKm } from '../src/lib/units';

const OUT = 'public/data/calib.json';
const CACHE = 'scripts/data/snotel-cache.json';
const AWDB = 'https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1';
const RADIUS_KM = 15; // farther stations are often across a ridge, in different weather
const MAX_STATIONS = 2;
const BATCH = 10;
const PAUSE_MS = 360_000; // 10 stations × 2 winters × 2 sources ≈ 520 weight per batch → ~4.5k/hour (limit 5k)
const CLAMP: [number, number] = [0.6, 2.2];
const MIN_DAYS = 150; // per source (two winters ≈ 362 days), so a gauge outage doesn't skew the ratio

// The last two complete winters (Nov–Apr), counted once they're over (May 1)
const now = new Date();
const LAST = now.getUTCMonth() >= 4 ? now.getUTCFullYear() - 1 : now.getUTCFullYear() - 2;
const WINTERS = [LAST - 1, LAST];
const winterKey = WINTERS.map((y) => `${y}-${String(y + 1).slice(2)}`).join(',');

interface Station { id: string; n: string; lat: number; lon: number; elev: number }
interface StationResult { oh: number; h: number; dh: number; of: number; f: number; df: number } // obs/model sums and day counts per source
interface Cache { winters: string; st: Record<string, StationResult | null> }

const resorts: Resort[] = JSON.parse(readFileSync('public/data/resorts.json', 'utf8')).filter((r: Resort) => r.c === 'US');
mkdirSync('scripts/data', { recursive: true });
let cache: Cache = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, 'utf8')) : { winters: winterKey, st: {} };
if (cache.winters !== winterKey) cache = { winters: winterKey, st: {} };

/** fetch that waits out network blips (connect timeouts, resets) instead of crashing the run. */
async function fetchRetry(url: string): Promise<Response> {
  for (let a = 0; ; a++) {
    try {
      return await fetch(url, { signal: AbortSignal.timeout(120_000) });
    } catch (e) {
      if (a >= 5) throw e;
      console.log(`  network error (${(e as Error).message}), retrying in ${a + 1} min…`);
      await new Promise((r) => setTimeout(r, 60_000 * (a + 1)));
    }
  }
}

async function getJson(url: string): Promise<any> {
  for (let a = 0; ; a++) {
    const res = await fetchRetry(url);
    if (res.ok) return res.json();
    const body = await res.text();
    if (res.status === 429 && /daily/i.test(body)) throw new Error('DAILY_LIMIT');
    if (a < 8 && (res.status === 429 || res.status >= 500)) {
      console.log(`  ${res.status} (${body.slice(0, 60)}), waiting 10 min…`);
      await new Promise((r) => setTimeout(r, 600_000));
      continue;
    }
    throw new Error(`${res.status} ${url.slice(0, 80)}: ${body.slice(0, 200)}`);
  }
}

// 1. Active SNOTEL stations and the ones near each resort
const all: any[] = await getJson(`${AWDB}/stations?networkCds=SNTL&activeOnly=true`);
const stations: Station[] = all
  .filter((s) => s.networkCode === 'SNTL' && String(s.endDate).startsWith('2100'))
  .map((s) => ({ id: s.stationTriplet, n: s.name, lat: s.latitude, lon: s.longitude, elev: Math.round(s.elevation * 0.3048) }));
const near = new Map<string, { s: Station; km: number }[]>();
for (const r of resorts) {
  const list = stations
    .map((s) => ({ s, km: haversineKm(r, s) }))
    .filter((x) => x.km <= RADIUS_KM)
    .sort((a, b) => a.km - b.km)
    .slice(0, MAX_STATIONS);
  if (list.length) near.set(r.id, list);
}
const needed = [...new Map([...near.values()].flat().map((x) => [x.s.id, x.s])).values()];
const todo = process.argv.includes('--no-fetch') ? [] : needed.filter((s) => !(s.id in cache.st));
console.log(`${near.size} US resorts have SNOTEL within ${RADIUS_KM} km; ${needed.length} stations, ${todo.length} to fetch (winters ${winterKey})`);

// 2. Measured vs modeled precipitation per station
const byDay = (d: any, i: number, key: 'daily' | 'hourly', v: string) => {
  const x = Array.isArray(d) ? d[i] : d;
  const m: Record<string, number> = {};
  x[key].time.forEach((t: string, n: number) => {
    const val = x[key][v][n];
    if (val != null) m[t.slice(0, 10)] = (m[t.slice(0, 10)] ?? 0) + val;
  });
  return m;
};

const save = () => writeFileSync(CACHE, JSON.stringify(cache));
try {
  for (let i = 0; i < todo.length; i += BATCH) {
    const b = todo.slice(i, i + BATCH);
    const acc: StationResult[] = b.map(() => ({ oh: 0, h: 0, dh: 0, of: 0, f: 0, df: 0 }));
    for (const y of WINTERS) {
      const a = `${y}-11-01`, e = `${y + 1}-04-30`;
      const obs = await getJson(`${AWDB}/data?stationTriplets=${b.map((s) => s.id).join(',')}&elements=PRCP&duration=DAILY&beginDate=${a}&endDate=${e}`);
      const loc = `latitude=${b.map((s) => s.lat).join(',')}&longitude=${b.map((s) => s.lon).join(',')}&elevation=${b.map((s) => s.elev).join(',')}`
        + `&start_date=${a}&end_date=${e}&timezone=auto`;
      const hist = await getJson(`https://archive-api.open-meteo.com/v1/archive?models=ecmwf_ifs&daily=precipitation_sum&${loc}`);
      const prev = await getJson(`https://previous-runs-api.open-meteo.com/v1/forecast?hourly=precipitation_previous_day1&${loc}`);
      b.forEach((s, j) => {
        const o = obs.find((x: any) => x.stationTriplet === s.id)?.data?.[0]?.values ?? [];
        const H = byDay(hist, j, 'daily', 'precipitation_sum'), F = byDay(prev, j, 'hourly', 'precipitation_previous_day1');
        for (const v of o) {
          const day = String(v.date).slice(0, 10);
          if (v.value == null || v.value < 0) continue;
          const mm = v.value * 25.4;
          if (H[day] != null) { acc[j].oh += mm; acc[j].h += H[day]; acc[j].dh++; }
          if (F[day] != null) { acc[j].of += mm; acc[j].f += F[day]; acc[j].df++; }
        }
      });
    }
    b.forEach((s, j) => { cache.st[s.id] = acc[j]; });
    save();
    console.log(`${Object.keys(cache.st).length}/${needed.length} stations — ${b.map((s) => s.n).join(', ')}`);
    if (i + BATCH < todo.length) await new Promise((r) => setTimeout(r, PAUSE_MS));
  }
} catch (e) {
  save();
  if ((e as Error).message !== 'DAILY_LIMIT') throw e;
  console.log('Hit the daily API limit. Rerun tomorrow to continue; writing what we have.');
}

// 3. Per-resort factors (distance-weighted across up to two stations)
const clamp = (x: number) => Math.min(CLAMP[1], Math.max(CLAMP[0], x));
const r2 = (x: number) => Math.round(x * 100) / 100;
const out: Calib = { built: Math.floor(Date.now() / 1000), winters: winterKey, c: {} };
// A station's ratio for one source, or null if it has too few days or too little precipitation
const ratio = (o: number, m: number, days: number) => (days >= MIN_DAYS && o > 100 && m > 20 ? clamp(o / m) : null);
const wavg = (xs: { v: number | null; w: number }[]) => {
  const ok = xs.filter((x) => x.v != null);
  return ok.length ? r2(ok.reduce((a, x) => a + x.w * (x.v as number), 0) / ok.reduce((a, x) => a + x.w, 0)) : 1;
};
for (const [id, list] of near) {
  const st = list
    .filter((x) => cache.st[x.s.id])
    .map(({ s, km }) => {
      const v = cache.st[s.id] as StationResult;
      return { n: s.n, km: Math.round(km * 10) / 10, elev: s.elev, f: ratio(v.of, v.f, v.df), h: ratio(v.oh, v.h, v.dh), w: 1 / (km + 2) };
    })
    .filter((x) => x.f != null || x.h != null);
  if (!st.length) continue;
  out.c[id] = {
    f: wavg(st.map((x) => ({ v: x.f, w: x.w }))),
    h: wavg(st.map((x) => ({ v: x.h, w: x.w }))),
    st: st.map(({ n, km, elev, f, h }) => ({ n, km, elev, f: f == null ? null : r2(f), h: h == null ? null : r2(h) })),
  };
}
writeFileSync(OUT, JSON.stringify(out));
const fs = Object.values(out.c).map((c) => c.f).sort((a, b) => a - b);
const hs = Object.values(out.c).map((c) => c.h).sort((a, b) => a - b);
const q = (xs: number[], p: number) => xs[Math.floor((xs.length - 1) * p)];
console.log(`Wrote corrections for ${fs.length} resorts. Forecast ×${q(fs, 0.1)}–${q(fs, 0.9)} (median ${q(fs, 0.5)}), history ×${q(hs, 0.1)}–${q(hs, 0.9)} (median ${q(hs, 0.5)})`);
