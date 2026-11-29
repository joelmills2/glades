// Builds public/data/airports.json: nearest airport with scheduled flights (and nearest big hub) per ski area.
// Source: OurAirports (public domain). Usage: npm run airports [path-to-airports.csv]
import { readFileSync, writeFileSync } from 'node:fs';
import type { Resort } from '../src/lib/types';
import { haversineKm } from '../src/lib/units';

const SRC = 'https://davidmegginson.github.io/ourairports-data/airports.csv';

function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
    else if (c !== '\r') cur += c;
  }
  if (cur || row.length) { row.push(cur); rows.push(row); }
  return rows;
}

const text = process.argv[2] ? readFileSync(process.argv[2], 'utf8') : await (await fetch(SRC)).text();
const [head, ...rows] = parseCsv(text);
const col = (n: string) => head.indexOf(n);
const airports = rows
  .filter((r) => ['large_airport', 'medium_airport'].includes(r[col('type')]) && r[col('scheduled_service')] === 'yes'
    && r[col('iata_code')] && ['US', 'CA', 'MX'].includes(r[col('iso_country')]))
  .map((r) => ({ code: r[col('iata_code')], name: r[col('name')], lat: +r[col('latitude_deg')], lon: +r[col('longitude_deg')], large: r[col('type')] === 'large_airport' }));
console.log(`${airports.length} airports with scheduled service`);

const resorts: Resort[] = JSON.parse(readFileSync('public/data/resorts.json', 'utf8'));
type A = [string, string, number];
const out: Record<string, A[]> = {};
for (const r of resorts) {
  const ranked = airports.map((a) => ({ a, km: haversineKm(r, a) })).sort((x, y) => x.km - y.km);
  const near = ranked[0];
  const hub = ranked.find((x) => x.a.large);
  const list: A[] = [[near.a.code, near.a.name, Math.round(near.km)]];
  if (hub && hub.a.code !== near.a.code && hub.km < 400) list.push([hub.a.code, hub.a.name, Math.round(hub.km)]);
  out[r.id] = list;
}
writeFileSync('public/data/airports.json', JSON.stringify(out));
console.log(`Wrote airports for ${resorts.length} ski areas`);
