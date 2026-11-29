// Builds public/data/calib.json: a per-resort forecast precipitation correction from SNOTEL stations.
//
// Weather models smooth mountains, so they miss (or overdo) the extra snow terrain squeezes out.
// SNOTEL stations (USDA NRCS, western US) measure precipitation daily at mountain sites, many right
// at ski areas. For each station we compare two recent winters of measured precipitation with what
// the live forecast blend predicted for that spot one day ahead (Open-Meteo previous-runs API).
// A US resort within 15 km of stations gets their distance-weighted ratio. Gauges catch a bit less
// snow than really falls in wind, so if anything this under-corrects.
//
// Not the historical-forecast archive: it's stitched from the first hour of each run, where HRRR is
// still spinning up, so it reads 30–75% low in the mountains and would badly over-correct.
// (History doesn't need a correction: for these resorts it's built from the stations directly.)
//
// Resumable: station results are cached in scripts/data/snotel-cache.json and Open-Meteo use is
// capped by the shared budget in scripts/data/usage.json.
// Usage: npx tsx scripts/build-calibration.ts [--no-fetch]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { Calib, Resort } from '../src/lib/types';
import { Budget, BudgetDone, DailyLimit, getJson, omWeight } from './lib/net';
import { loadStations, nearStations, stationDaily, RADIUS_KM } from './lib/snotel';

const OUT = 'public/data/calib.json';
const CACHE = 'scripts/data/snotel-cache.json';
const BATCH = 10;
const CLAMP: [number, number] = [0.6, 2.2];
const MIN_DAYS = 150; // of ~362 winter days, so a gauge outage doesn't skew the ratio

// The last two complete winters (Nov–Apr), counted once they're over (May 1)
const now = new Date();
const LAST = now.getUTCMonth() >= 4 ? now.getUTCFullYear() - 1 : now.getUTCFullYear() - 2;
const WINTERS = [LAST - 1, LAST];
const winterKey = WINTERS.map((y) => `${y}-${String(y + 1).slice(2)}`).join(',');

// of/f: measured and forecast precipitation sums (mm) over df days with both
interface StationResult { of: number; f: number; df: number }
interface Cache { winters: string; st: Record<string, StationResult | null> }

mkdirSync('scripts/data', { recursive: true });
const budget = new Budget('scripts/data/usage.json', Number(process.env.OM_DAILY_CAP ?? 5000), Number(process.env.OM_RUN_CAP ?? 2000));
const resorts: Resort[] = JSON.parse(readFileSync('public/data/resorts.json', 'utf8')).filter((r: Resort) => r.c === 'US');
let cache: Cache = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, 'utf8')) : { winters: winterKey, st: {} };
if (cache.winters !== winterKey) cache = { winters: winterKey, st: {} };

const stations = await loadStations();
// resorts.json is sorted biggest first, so stations near the most-viewed resorts are fetched first
const near = new Map(resorts.map((r) => [r.id, nearStations(r, stations)] as const).filter(([, l]) => l.length));
const needed = [...new Map([...near.values()].flat().map((x) => [x.s.id, x.s])).values()];
const has = (id: string) => cache.st[id] != null && 'df' in (cache.st[id] as object);
const todo = process.argv.includes('--no-fetch') ? [] : needed.filter((s) => !has(s.id));
console.log(`${near.size} US resorts have SNOTEL within ${RADIUS_KM} km; ${needed.length} stations, ${todo.length} to fetch (winters ${winterKey}; budget left ${budget.left})`);

const save = () => writeFileSync(CACHE, JSON.stringify(cache));
try {
  for (let i = 0; i < todo.length; i += BATCH) {
    const b = todo.slice(i, i + BATCH);
    const acc: StationResult[] = b.map(() => ({ of: 0, f: 0, df: 0 }));
    for (const y of WINTERS) {
      const a = `${y}-11-01`, e = `${y + 1}-04-30`;
      await budget.spend(omWeight(b.length, 181, 1));
      const prev = await getJson(`https://previous-runs-api.open-meteo.com/v1/forecast?hourly=precipitation_previous_day1`
        + `&latitude=${b.map((s) => s.lat).join(',')}&longitude=${b.map((s) => s.lon).join(',')}&elevation=${b.map((s) => s.elev).join(',')}`
        + `&start_date=${a}&end_date=${e}&timezone=auto`);
      const obs = await stationDaily(b.map((s) => s.id), ['PRCP'], a, e);
      b.forEach((s, j) => {
        const x = Array.isArray(prev) ? prev[j] : prev;
        const F: Record<string, number> = {};
        x.hourly.time.forEach((t: string, n: number) => {
          const v = x.hourly.precipitation_previous_day1[n];
          if (v != null) F[t.slice(0, 10)] = (F[t.slice(0, 10)] ?? 0) + v;
        });
        for (const [day, v] of Object.entries(obs[s.id]?.PRCP ?? {})) {
          if (v < 0 || v > 10 || F[day] == null) continue; // skip gauge glitches (> 10 in/day)
          acc[j].of += v * 25.4; acc[j].f += F[day]; acc[j].df++;
        }
      });
    }
    b.forEach((s, j) => { cache.st[s.id] = acc[j]; });
    save();
    console.log(`${needed.filter((s) => has(s.id)).length}/${needed.length} stations — ${b.map((s) => s.n).join(', ')}`);
  }
} catch (e) {
  save();
  if (e instanceof BudgetDone) console.log(`Used this run's Open-Meteo budget; the next run continues.`);
  else if (e instanceof DailyLimit) console.log('Open-Meteo daily limit reached; the next run continues.');
  else throw e;
}

// Per-resort factors (distance-weighted across up to two stations)
const clamp = (x: number) => Math.min(CLAMP[1], Math.max(CLAMP[0], x));
const r2 = (x: number) => Math.round(x * 100) / 100;
const out: Calib = { built: Math.floor(Date.now() / 1000), winters: winterKey, c: {} };
for (const [id, list] of near) {
  const st = list.flatMap(({ s, km }) => {
    const v = cache.st[s.id];
    if (!v || !('df' in v) || v.df < MIN_DAYS || v.of < 100 || v.f < 20) return [];
    return [{ n: s.n, km: Math.round(km * 10) / 10, elev: s.elev, f: r2(clamp(v.of / v.f)), w: 1 / (km + 2) }];
  });
  if (!st.length) continue;
  const f = st.reduce((a, x) => a + x.w * x.f, 0) / st.reduce((a, x) => a + x.w, 0);
  out.c[id] = { f: r2(f), st: st.map(({ n, km, elev, f }) => ({ n, km, elev, f })) };
}
writeFileSync(OUT, JSON.stringify(out));
const fs = Object.values(out.c).map((c) => c.f).sort((a, b) => a - b);
const q = (p: number) => fs[Math.floor((fs.length - 1) * p)];
console.log(`Wrote forecast corrections for ${fs.length} resorts: ×${q(0.1)}–${q(0.9)} (median ${q(0.5)}). Open-Meteo used today: ${budget.used}`);
