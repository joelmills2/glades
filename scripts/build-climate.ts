// Builds public/data/climate.json: how much snow each major resort historically gets, week by week.
// Source: Open-Meteo historical archive (ERA5 reanalysis), 10 seasons, Nov 1 → Apr 30.
//
// The free API allows ~10k weighted calls/day, and each resort-season costs ~13, so this script is
// RESUMABLE: it skips resorts already in climate.json, paces itself under the hourly limit, and
// stops cleanly when the daily limit is hit. Rerun it (npm run climate) until it reports done.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import type { Climate, ClimateEntry, Resort } from '../src/lib/types';
import { slrFromTemp } from '../src/lib/snow';
import { isMajor } from '../src/lib/resorts';


const OUT = 'public/data/climate.json';
const SEASONS = Array.from({ length: 10 }, (_, k) => 2015 + k); // season starting Nov of this year
const WEEKS = 26; // Nov 1 + 26 weeks ≈ Apr 30
const BATCH = 10;
const PAUSE_MS = 105_000; // 10 locations × ~13 = ~130 weight/request → ~4.5k/hour
const POW_CM = 15;

const resorts: Resort[] = JSON.parse(readFileSync('public/data/resorts.json', 'utf8')).filter(isMajor);
const climate: Climate = existsSync(OUT)
  ? JSON.parse(readFileSync(OUT, 'utf8'))
  : { start: '11-01', weeks: WEEKS, built: 0, c: {} };
const todo = resorts.filter((r) => !climate.c[r.id]);
console.log(`${Object.keys(climate.c).length}/${resorts.length} done, ${todo.length} to go`);

async function fetchSeason(batch: Resort[], y: number) {
  const url = `https://archive-api.open-meteo.com/v1/archive?latitude=${batch.map((r) => r.lat).join(',')}&longitude=${batch.map((r) => r.lon).join(',')}`
    + `&elevation=${batch.map((r) => Math.round(r.top ?? r.base ?? 0)).join(',')}`
    + `&start_date=${y}-11-01&end_date=${y + 1}-04-30&daily=snowfall_sum,precipitation_sum,temperature_2m_mean&timezone=auto`;
  for (;;) {
    const res = await fetch(url);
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

function summarize(seasons: any[]): ClimateEntry {
  const w: [number, number, number][] = [];
  let tot = 0;
  const perSeasonWeek: number[][] = []; // [season][week] cm
  const powWeek: boolean[][] = [];
  const snowyDays: number[][] = [];
  for (const s of seasons) {
    const d = s.daily;
    const cm: number[] = d.time.map((_: string, i: number) => {
      const p = d.precipitation_sum[i] ?? 0, sf = d.snowfall_sum[i] ?? 0, t = d.temperature_2m_mean[i] ?? 0;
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
    batch.forEach((r, j) => { climate.c[r.id] = summarize(bySeason.map((s) => s[j])); });
    save();
    console.log(`${Object.keys(climate.c).length}/${resorts.length} — ${batch.map((r) => r.n).join(', ')}`);
  }
  console.log('Climate done for all major resorts.');
} catch (e) {
  save();
  if ((e as Error).message === 'DAILY_LIMIT') {
    console.log(`Hit the daily API limit with ${Object.keys(climate.c).length}/${resorts.length} done. Rerun tomorrow to continue.`);
  } else throw e;
}
