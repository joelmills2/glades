// Fetches hourly weather for every ski area and writes public/data/summary.json.
// Runs on a schedule in GitHub Actions. Usage: npx tsx scripts/build-summary.ts [--limit N]
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { Calib, Resort, Summary } from '../src/lib/types';
import { applyCalib, pointOf } from '../src/lib/resorts';
import { fetchHourly } from '../src/lib/openmeteo';
import { processHourly } from '../src/lib/snow';

const BATCH = 40; // locations per request
const PAUSE_MS = 9000; // keep well under Open-Meteo's per-minute limit

const limitArg = process.argv.indexOf('--limit');
const limit = limitArg > 0 ? Number(process.argv[limitArg + 1]) : Infinity;

const calib: Calib | null = existsSync('public/data/calib.json') ? JSON.parse(readFileSync('public/data/calib.json', 'utf8')) : null;
const resorts: Resort[] = applyCalib(JSON.parse(readFileSync('public/data/resorts.json', 'utf8')), calib).slice(0, limit);
const summary: Summary = { generated: Math.floor(Date.now() / 1000), wx: {} };
let failed = 0;

for (let i = 0; i < resorts.length; i += BATCH) {
  const batch = resorts.slice(i, i + BATCH);
  try {
    const results = await fetchHourly(batch.map((r) => pointOf(r)));
    results.forEach((res, j) => { summary.wx[batch[j].id] = processHourly(res.hourly, res.off); });
    console.log(`${Math.min(i + BATCH, resorts.length)}/${resorts.length}`);
  } catch (e) {
    failed += batch.length;
    console.warn(`batch ${i} failed:`, (e as Error).message);
  }
  if (i + BATCH < resorts.length) await new Promise((r) => setTimeout(r, PAUSE_MS));
}

if (failed > resorts.length / 2) {
  console.error(`Too many failures (${failed}); not writing summary`);
  process.exit(1);
}
writeFileSync('public/data/summary.json', JSON.stringify(summary));
console.log(`Wrote summary for ${Object.keys(summary.wx).length} areas (${failed} failed)`);
