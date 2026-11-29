// Builds public/data/climate.json: how much snow each major resort historically gets, week by week.
// Source: Open-Meteo historical archive, ECMWF IFS 9 km analysis (available from 2017), Nov 1 → Apr 30.
// The coarser 25 km ERA5 reanalysis smooths mountains away, so we use only the 9 km years.
//
// The free API allows ~10k weighted calls/day, and each resort-season costs ~13, so this script is
// RESUMABLE: it skips resorts already in climate.json, paces itself under the hourly limit, and
// stops cleanly when the daily limit is hit. Rerun it (npm run climate) until it reports done.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { Calib, Climate, ClimateEntry, Resort } from '../src/lib/types';
import { slrFromTemp } from '../src/lib/snow';
import { applyCalib, isMajor } from '../src/lib/resorts';


const OUT = 'public/data/climate.json';
// Every complete winter since the 9 km data starts (2017–18). A winter counts once it's over (May 1).
const now = new Date();
const LAST = now.getUTCMonth() >= 4 ? now.getUTCFullYear() - 1 : now.getUTCFullYear() - 2;
const SEASONS = Array.from({ length: LAST - 2017 + 1 }, (_, k) => 2017 + k); // season starting Nov of this year
const MODEL = 'ecmwf_ifs';
const WEEKS = 26; // Nov 1 + 26 weeks ≈ Apr 30
const BATCH = 10;
const PAUSE_MS = 105_000; // 10 locations × ~13 = ~130 weight/request → ~4.5k/hour (limit 5k)
const POW_CM = 15;

// SNOTEL corrections (scripts/build-calibration.ts) scale the model's precipitation per resort
const calib: Calib | null = existsSync('public/data/calib.json') ? JSON.parse(readFileSync('public/data/calib.json', 'utf8')) : null;
const resorts: Resort[] = applyCalib(JSON.parse(readFileSync('public/data/resorts.json', 'utf8')), calib).filter(isMajor);
const climate: Climate = existsSync(OUT)
  ? JSON.parse(readFileSync(OUT, 'utf8'))
  : { start: '11-01', weeks: WEEKS, built: 0, c: {} };
// Each entry records which source and winters built it. When either changes (a new winter ends every
// May), entries are rebuilt one batch at a time and the old ones stay visible until they're replaced.
const key = `${MODEL}:${SEASONS[0]}-${SEASONS[SEASONS.length - 1]}`;
climate.src = key;
const current = (r: Resort) => climate.c[r.id]?.src === key && (climate.c[r.id].k ?? 1) === (r.kh ?? 1);
const todo = resorts.filter((r) => !current(r));
const fresh = () => resorts.filter(current).length;
console.log(`${fresh()}/${resorts.length} up to date, ${todo.length} to go (winters ${SEASONS[0]}–${String(SEASONS[0] + 1).slice(2)} to ${LAST}–${String(LAST + 1).slice(2)})`);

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

async function fetchSeason(batch: Resort[], y: number) {
  const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${batch.map((r) => r.lat).join(',')}&longitude=${batch.map((r) => r.lon).join(',')}`
    + `&elevation=${batch.map((r) => Math.round(r.top ?? r.base ?? 0)).join(',')}`
    + `&start_date=${y}-11-01&end_date=${y + 1}-04-30&daily=snowfall_sum,precipitation_sum,temperature_2m_mean&timezone=auto&models=${MODEL}`;
  for (;;) {
    const res = await fetchRetry(url);
    if (res.ok) {
      const d = await res.json();
      return (Array.isArray(d) ? d : [d]) as any[];
    }
    const body = await res.text();
    if (res.status === 429 && /daily/i.test(body)) throw new Error('DAILY_LIMIT');
    if (res.status === 429 || res.status >= 500) {
      console.log(`  ${res.status} (${body.slice(0, 80)}), waiting 10 min…`);
      await new Promise((r) => setTimeout(r, 600_000));
      continue;
    }
    throw new Error(`archive ${res.status}: ${body.slice(0, 200)}`);
  }
}

function summarize(seasons: any[], k: number): ClimateEntry {
  const w: [number, number, number][] = [];
  let tot = 0;
  const perSeasonWeek: number[][] = []; // [season][week] cm
  const powWeek: boolean[][] = [];
  const snowyDays: number[][] = [];
  for (const s of seasons) {
    const d = s.daily;
    const cm: number[] = d.time.map((_: string, i: number) => {
      const p = (d.precipitation_sum[i] ?? 0) * k, sf = (d.snowfall_sum[i] ?? 0) * k, t = d.temperature_2m_mean[i] ?? 0;
      const swe = sf > 0 ? Math.min(p, sf / 0.7) : 0;
      return (swe * slrFromTemp(t)) / 10;
    });
    tot += cm.reduce((a, b) => a + b, 0);
    const sw: number[] = [], pw: boolean[] = [], sd: number[] = [];
    for (let k = 0; k < WEEKS; k++) {
      const days = cm.slice(k * 7, k * 7 + 7);
      sw.push(days.reduce((a, b) => a + b, 0));
      pw.push(days.some((x) => x >= POW_CM));
      sd.push(days.filter((x) => x >= 2.5).length);
    }
    perSeasonWeek.push(sw); powWeek.push(pw); snowyDays.push(sd);
  }
  const n = seasons.length;
  for (let k = 0; k < WEEKS; k++) {
    const avg = perSeasonWeek.reduce((a, s) => a + s[k], 0) / n;
    const pow = powWeek.filter((s) => s[k]).length / n;
    const sd = snowyDays.reduce((a, s) => a + s[k], 0) / n;
    w.push([Math.round(avg * 10) / 10, Math.round(pow * 100), Math.round(sd * 10) / 10]);
  }
  return { w, tot: Math.round(tot / n), yrs: n };
}

const save = () => { climate.built = Math.floor(Date.now() / 1000); writeFileSync(OUT, JSON.stringify(climate)); };

try {
  for (let i = 0; i < todo.length; i += BATCH) {
    const batch = todo.slice(i, i + BATCH);
    const bySeason: any[][] = [];
    for (const y of SEASONS) {
      bySeason.push(await fetchSeason(batch, y));
      await new Promise((r) => setTimeout(r, PAUSE_MS));
    }
    batch.forEach((r, j) => { climate.c[r.id] = { ...summarize(bySeason.map((s) => s[j]), r.kh ?? 1), src: key, ...(r.kh && r.kh !== 1 ? { k: r.kh } : {}) }; });
    save();
    console.log(`${fresh()}/${resorts.length} — ${batch.map((r) => r.n).join(', ')}`);
  }
  console.log('Climate done for all major resorts.');
} catch (e) {
  save();
  if ((e as Error).message === 'DAILY_LIMIT') {
    console.log(`Hit the daily API limit with ${fresh()}/${resorts.length} done. Rerun tomorrow to continue.`);
  } else throw e;
}
