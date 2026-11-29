// Fetches hourly forecasts and writes public/data/summary.json. Runs every 3 hours in GitHub Actions.
//
// To stay well inside Open-Meteo's free daily limit, major resorts refresh every run and smaller
// areas only on full runs (00 and 12 UTC, or when asked). Everything else, and any batch that fails,
// keeps its last good forecast from the deployed summary, so a hiccup never blanks a resort.
// Each resort's own `upd` says when it was fetched.
//
// Usage: npx tsx scripts/build-summary.ts [--full | --majors] [--limit N]
//   PREV_SUMMARY_URL: the deployed summary.json to carry forward (optional)
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { Calib, Resort, Slr, Summary } from '../src/lib/types';
import { fetchHourly } from '../src/lib/openmeteo';
import { processHourly } from '../src/lib/snow';
import { applyCalib, applySlr, isMajor, pointOf } from '../src/lib/resorts';

const BATCH = 40; // locations per request
const PAUSE_MS = 9000; // keep well under Open-Meteo's per-minute limit
const STALE_S = 24 * 3600; // after a day without a refresh, a carried-forward forecast is dropped

const arg = (k: string) => process.argv.indexOf(k);
const limit = arg('--limit') > 0 ? Number(process.argv[arg('--limit') + 1]) : Infinity;
const calib: Calib | null = existsSync('public/data/calib.json') ? JSON.parse(readFileSync('public/data/calib.json', 'utf8')) : null;
const slr: Slr | null = existsSync('public/data/slr.json') ? JSON.parse(readFileSync('public/data/slr.json', 'utf8')) : null;
const resorts: Resort[] = applySlr(applyCalib(JSON.parse(readFileSync('public/data/resorts.json', 'utf8')), calib), slr).slice(0, limit);

// The last deployed summary, to carry forward resorts we don't refresh this run
let prev: Summary | null = null;
if (process.env.PREV_SUMMARY_URL) {
  try {
    const res = await fetch(process.env.PREV_SUMMARY_URL, { signal: AbortSignal.timeout(30_000) });
    if (res.ok) prev = await res.json();
  } catch { /* first deploy, or Pages unreachable: refresh everything */ }
}
const nowS = Math.floor(Date.now() / 1000);
const hour = new Date().getUTCHours();
const full = arg('--majors') < 0 && (arg('--full') > 0 || !prev || hour < 3 || (hour >= 12 && hour < 15));
const fresh = (id: string) => prev?.wx[id] && nowS - prev.wx[id].upd < STALE_S;
const todo = resorts.filter((r) => full || isMajor(r) || !fresh(r.id));
console.log(`${full ? 'Full' : 'Major-resort'} run: refreshing ${todo.length}/${resorts.length} areas${prev ? '' : ' (no previous summary)'}`);

const summary: Summary = { generated: nowS, full: full ? nowS : prev?.full ?? prev?.generated ?? nowS, wx: {} };
const failed: Resort[] = [];

async function fetchBatch(batch: Resort[]) {
  const results = await fetchHourly(batch.map((r) => pointOf(r)));
  results.forEach((res, j) => { summary.wx[batch[j].id] = processHourly(res.hourly, res.off); });
}

for (let i = 0; i < todo.length; i += BATCH) {
  const batch = todo.slice(i, i + BATCH);
  try {
    const t0 = Date.now();
    await fetchBatch(batch);
    console.log(`${Math.min(i + BATCH, todo.length)}/${todo.length} (${((Date.now() - t0) / 1000).toFixed(1)}s)`);
  } catch (e) {
    failed.push(...batch);
    console.warn(`batch ${i} failed:`, (e as Error).message);
  }
  if (i + BATCH < todo.length) await new Promise((r) => setTimeout(r, PAUSE_MS));
}

// One more try for failed batches after a pause (rate-limit blips usually clear in a minute)
if (failed.length) {
  console.log(`Retrying ${failed.length} areas in 70 s…`);
  await new Promise((r) => setTimeout(r, 70_000));
  const again = failed.splice(0);
  for (let i = 0; i < again.length; i += BATCH) {
    const batch = again.slice(i, i + BATCH);
    try { await fetchBatch(batch); } catch (e) { failed.push(...batch); console.warn('retry failed:', (e as Error).message); }
  }
}

// Carry forward everything not refreshed (or still failing) from the last deploy
let carried = 0;
for (const r of resorts) {
  if (!summary.wx[r.id] && fresh(r.id)) { summary.wx[r.id] = prev!.wx[r.id]; carried++; }
}
const got = Object.keys(summary.wx).length;
if (got < resorts.length / 2) {
  console.error(`Only ${got}/${resorts.length} areas have data; keeping the last deploy`);
  process.exit(1);
}
writeFileSync('public/data/summary.json', JSON.stringify(summary));
console.log(`Wrote ${got}/${resorts.length} areas: ${got - carried} refreshed, ${carried} carried forward, ${failed.length} failed`);
