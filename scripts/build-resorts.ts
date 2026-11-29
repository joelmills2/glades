// Builds public/data/resorts.json from OpenSkiMap (OpenStreetMap-derived, ODbL).
// Usage: npx tsx scripts/build-resorts.ts [path-to-ski_areas.geojson]
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import type { Resort } from '../src/lib/types';

const SRC = 'https://tiles.openskimap.org/geojson/ski_areas.geojson';
const NA = new Set(['US', 'CA', 'MX']);

async function load(): Promise<any> {
  const local = process.argv[2];
  if (local) return JSON.parse(readFileSync(local, 'utf8'));
  console.log('Downloading', SRC);
  const res = await fetch(SRC);
  if (!res.ok) throw new Error(`OpenSkiMap ${res.status}`);
  return res.json();
}

function centroid(g: any): [number, number] {
  const pts: number[][] = [];
  const walk = (c: any) => (typeof c[0] === 'number' ? pts.push(c) : c.forEach(walk));
  walk(g.coordinates);
  const lon = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const lat = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  return [lon, lat];
}

function slug(s: string) {
  return s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase()
    .replace(/\b(ski (area|resort|hill)|mountain resort|resort)\b/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'area';
}

async function fillElevations(rs: Resort[]) {
  const missing = rs.filter((r) => r.top == null);
  for (let i = 0; i < missing.length; i += 100) {
    const b = missing.slice(i, i + 100);
    const url = `https://api.open-meteo.com/v1/elevation?latitude=${b.map((r) => r.lat.toFixed(4)).join(',')}&longitude=${b.map((r) => r.lon.toFixed(4)).join(',')}`;
    const res = await fetch(url);
    if (!res.ok) { console.warn('elevation lookup failed', res.status); return; }
    const { elevation } = (await res.json()) as { elevation: number[] };
    b.forEach((r, j) => { r.base = r.base ?? Math.round(elevation[j]); });
  }
  console.log(`Filled base elevation for ${missing.length} areas without mapped lifts/runs elevation`);
}

const data = await load();
const out: Resort[] = [];
const seen = new Map<string, number>();
for (const f of data.features) {
  const p = f.properties;
  const places: any[] = p.places || [];
  const place = places.find((x) => NA.has(x.iso3166_1Alpha2));
  if (!place || p.status !== 'operating' || !(p.activities || []).includes('downhill') || !p.name) continue;
  const st = p.statistics || {};
  const runs = st.runs?.byActivity?.downhill?.byDifficulty || {};
  const km = Object.values<any>(runs).reduce((s, v) => s + (v.lengthInKm || 0), 0);
  const lifts = Object.values<any>(st.lifts?.byType || {}).reduce((s, v) => s + (v.count || 0), 0);
  if (km < 0.3 && lifts < 1) continue;
  const tops = [st.runs?.maxElevation, st.lifts?.maxElevation, st.maxElevation].filter((x) => typeof x === 'number');
  const bases = [st.runs?.minElevation, st.lifts?.minElevation, st.minElevation].filter((x) => typeof x === 'number');
  const [lon, lat] = p.viewportHint?.center || centroid(f.geometry);
  const region = place.iso3166_2 || place.iso3166_1Alpha2;
  // OpenSkiMap sometimes lists the same area twice; keep the first (largest-first after sort is fine)
  if (out.some((o) => o.n === p.name && o.r === region && Math.abs(o.lat - lat) < 0.03 && Math.abs(o.lon - lon) < 0.04)) continue;
  let id = slug(p.name);
  if (seen.has(id)) id = `${id}-${slug(region)}`;
  if (seen.has(id)) id = `${id}-${seen.size}`;
  seen.set(id, 1);
  out.push({
    id, n: p.name, r: region, rn: place.localized?.en?.region || region, c: place.iso3166_1Alpha2,
    lat: +lat.toFixed(4), lon: +lon.toFixed(4),
    top: tops.length ? Math.round(Math.max(...tops)) : null,
    base: bases.length ? Math.round(Math.min(...bases)) : null,
    web: (p.websites || [])[0] || null,
    km: Math.round(km * 10) / 10, lifts,
  });
}
await fillElevations(out);
out.sort((a, b) => b.km - a.km);
mkdirSync('public/data', { recursive: true });
writeFileSync('public/data/resorts.json', JSON.stringify(out));
console.log(`Wrote ${out.length} ski areas`);
