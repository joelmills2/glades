// Builds public/data/slr.json: a snow-density correction for every ski area, from NOAA GHCN-Daily.
//
// Glades turns precipitation into snow depth with a temperature-based snow-to-liquid ratio (SLR).
// Real snow density also depends on the climate: wet coastal snow (Cascades, Coast Mountains,
// Sierra) is denser than the same temperature would suggest. GHCN-Daily has thousands of US and
// Canadian weather stations that record daily snowfall AND its water content (plus temperature).
// On days cold enough that it's clearly snow, we compare measured snowfall with what our formula
// gives from that day's precipitation and temperature. Each ski area gets the distance-weighted
// ratio from the stations around it (favoring ones near its elevation), so the correction comes
// from data the same way everywhere, with no hand tuning.
//
// Free and fast (no Open-Meteo quota). Station results are cached in scripts/data/slr-cache.json;
// rebuilt when a new winter ends. Usage: npx tsx scripts/build-slr.ts [--no-fetch]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import type { Resort, Slr } from '../src/lib/types';
import { slrFromTemp } from '../src/lib/snow';
import { haversineKm } from '../src/lib/units';
import { fetchRetry } from './lib/net';

const OUT = 'public/data/slr.json';
const CACHE = 'scripts/data/slr-cache.json';
const GHCN = 'https://www.ncei.noaa.gov/pub/data/ghcn/daily';
const ACCESS = 'https://www.ncei.noaa.gov/access/services/data/v1';
const RADIUS_KM = 150;
const PER_RESORT = 6;
const BATCH = 10;
const MIN_DAYS = 30; // all-snow days per station
const PARALLEL = 4; // NOAA requests at once
const CLAMP: [number, number] = [0.55, 1.4];

const now = new Date();
const LAST = now.getUTCMonth() >= 4 ? now.getUTCFullYear() - 1 : now.getUTCFullYear() - 2;
const FIRST = 2017;
const winterKey = `${FIRST}-${LAST}:allsnow`; // bump the suffix when the day filter changes

interface St { id: string; n: string; lat: number; lon: number; elev: number }
interface Res { obs: number; pred: number; days: number } // cm sums over cold snowy days
interface Cache { winters: string; st: Record<string, Res | null> }

mkdirSync('scripts/data', { recursive: true });
let cache: Cache = existsSync(CACHE) ? JSON.parse(readFileSync(CACHE, 'utf8')) : { winters: winterKey, st: {} };
if (cache.winters !== winterKey) cache = { winters: winterKey, st: {} };
const resorts: Resort[] = JSON.parse(readFileSync('public/data/resorts.json', 'utf8'));

// 1. Stations (US + Canada) that recorded snowfall, precipitation and temperature across these winters
const text = async (url: string) => {
  const r = await fetchRetry(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return r.text();
};
console.log('Reading the GHCN-Daily station list…');
const [inventory, stationList] = await Promise.all([text(`${GHCN}/ghcnd-inventory.txt`), text(`${GHCN}/ghcnd-stations.txt`)]);
const cover: Record<string, Set<string>> = {};
for (const l of inventory.split('\n')) {
  const p = l.trim().split(/\s+/);
  if (p.length < 6 || !/^(US|CA)/.test(p[0])) continue;
  if (['SNOW', 'PRCP', 'TMAX', 'TMIN'].includes(p[3]) && +p[4] <= FIRST && +p[5] >= LAST + 1) (cover[p[0]] ??= new Set()).add(p[3]);
}
const stations: St[] = [];
for (const l of stationList.split('\n')) {
  const id = l.slice(0, 11);
  if (cover[id]?.size !== 4) continue;
  stations.push({ id, lat: +l.slice(12, 20), lon: +l.slice(21, 30), elev: +l.slice(31, 37), n: l.slice(41, 71).trim() });
}

// 2. Nearby stations per resort. Lower stations count as farther (1,000 m lower ≈ 50 km farther),
//    since valley weather differs most from the mountain.
const score = (r: Resort, s: St, km: number) => km + 0.05 * Math.max(0, (r.base ?? r.top ?? 0) - s.elev);
const near = new Map<string, { s: St; km: number; sc: number }[]>();
for (const r of resorts) {
  const l = stations
    .map((s) => { const km = haversineKm(r, s); return { s, km, sc: score(r, s, km) }; })
    .filter((x) => x.km <= RADIUS_KM)
    .sort((a, b) => a.sc - b.sc)
    .slice(0, PER_RESORT);
  if (l.length) near.set(r.id, l);
}
const needed = [...new Map([...near.values()].flat().map((x) => [x.s.id, x.s])).values()];
const todo = process.argv.includes('--no-fetch') ? [] : needed.filter((s) => !(s.id in cache.st));
console.log(`${stations.length} stations qualify; ${near.size}/${resorts.length} areas have some within ${RADIUS_KM} km; ${needed.length} needed, ${todo.length} to fetch`);

// 3. Measured vs formula snowfall per station, on days that were snow all day (high ≤ 0.5 °C,
//    ≥ 2.5 mm water). Rain/snow mixes are left out: forecasts split rain from snow separately,
//    so this factor should only measure how dense the snow itself is.
const save = () => writeFileSync(CACHE, JSON.stringify(cache));
async function fetchBatch(b: St[]) {
  const r = await fetchRetry(`${ACCESS}?dataset=daily-summaries&stations=${b.map((s) => s.id).join(',')}`
    + `&dataTypes=PRCP,SNOW,TMAX,TMIN&startDate=${FIRST}-11-01&endDate=${LAST + 1}-04-30&units=metric&format=json`);
  if (!r.ok) { console.warn(`  NOAA ${r.status} for ${b.length} stations, skipping for now`); return; }
  const rows: any[] = await r.json();
  const acc: Record<string, Res> = Object.fromEntries(b.map((s) => [s.id, { obs: 0, pred: 0, days: 0 }]));
  for (const x of rows) {
    const m = +x.DATE.slice(5, 7);
    if ((m > 4 && m < 11) || x.SNOW == null || x.PRCP == null || x.TMAX == null || x.TMIN == null) continue;
    const p = +x.PRCP, s = +x.SNOW, t = (+x.TMAX + +x.TMIN) / 2;
    if (+x.TMAX > 0.5 || p < 2.5 || s < 0 || s > 1500) continue;
    const a = acc[x.STATION];
    if (!a) continue;
    a.obs += s / 10; a.pred += (p * slrFromTemp(t)) / 10; a.days++;
  }
  for (const s of b) { const a = acc[s.id]; cache.st[s.id] = a.days >= MIN_DAYS && a.pred > 30 ? a : null; }
}
const batches = Array.from({ length: Math.ceil(todo.length / BATCH) }, (_, k) => todo.slice(k * BATCH, k * BATCH + BATCH));
for (let i = 0; i < batches.length; i += PARALLEL) {
  await Promise.all(batches.slice(i, i + PARALLEL).map(fetchBatch));
  save();
  if ((i / PARALLEL) % 5 === 0) console.log(`  ${Object.keys(cache.st).length}/${needed.length} stations`);
}

// 4. Per-resort factor: pooled measured ÷ formula, weighted toward closer, similar-elevation stations
const clamp = (x: number) => Math.min(CLAMP[1], Math.max(CLAMP[0], x));
const out: Slr = { built: Math.floor(Date.now() / 1000), winters: winterKey, c: {} };
for (const [id, list] of near) {
  let o = 0, p = 0, n = 0;
  for (const { s, sc } of list) {
    const v = cache.st[s.id];
    if (!v) continue;
    const w = 1 / (sc + 15) ** 2;
    o += w * v.obs; p += w * v.pred; n++;
  }
  if (n) out.c[id] = { q: Math.round(clamp(o / p) * 100) / 100, n, km: Math.round(list[0].km) };
}
writeFileSync(OUT, JSON.stringify(out));
const qs = Object.values(out.c).map((c) => c.q).sort((a, b) => a - b);
const q = (x: number) => qs[Math.floor((qs.length - 1) * x)];
console.log(`Wrote snow-density factors for ${qs.length}/${resorts.length} areas: ×${q(0.1)}–${q(0.9)} (median ${q(0.5)})`);
