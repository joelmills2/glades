// Shared network helpers for the data scripts: retries, Open-Meteo's rate limits, and a daily budget.
//
// Open-Meteo's free tier allows 600 calls/minute, 5,000/hour and 10,000/day, where a request counts
// as (locations × days/14 × variables/10) calls. The APIs themselves answer in about a second; all
// of our waiting is to stay inside those limits.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';

export class DailyLimit extends Error { constructor(m = 'DAILY_LIMIT') { super(m); } }
export class BudgetDone extends Error { constructor(m = 'BUDGET_DONE') { super(m); } }
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Weighted Open-Meteo call count for one request. */
export const omWeight = (locations: number, days: number, vars = 3) =>
  locations * Math.max(1, days / 14) * Math.max(1, vars / 10);

/** fetch with a per-request timeout that waits out network blips instead of throwing. */
export async function fetchRetry(url: string, tries = 6): Promise<Response> {
  for (let a = 0; ; a++) {
    try {
      return await fetch(url, { signal: AbortSignal.timeout(120_000) });
    } catch (e) {
      if (a >= tries - 1) throw e;
      const wait = [15, 30, 60, 120, 240][a] ?? 240; // connect blips from shared CI networks usually clear fast
      console.log(`  network error (${(e as Error).message}), retrying in ${wait}s…`);
      await sleep(wait * 1000);
    }
  }
}

/**
 * GET JSON, reading Open-Meteo's 429 reasons: wait a minute for the minutely limit, pause for the
 * hourly one, and throw DailyLimit for the daily one. Server errors back off and retry.
 */
export async function getJson(url: string): Promise<any> {
  for (let a = 0; ; a++) {
    const res = await fetchRetry(url);
    if (res.ok) return res.json();
    const body = await res.text();
    if (res.status === 429) {
      if (/daily/i.test(body)) throw new DailyLimit();
      const hourly = /hour/i.test(body);
      if (a < 8) {
        console.log(`  rate limited (${hourly ? 'hourly' : 'per-minute'}), waiting ${hourly ? 15 : 1} min…`);
        await sleep(hourly ? 15 * 60_000 : 65_000);
        continue;
      }
    }
    if (res.status >= 500 && a < 5) {
      console.log(`  server error ${res.status}, retrying in ${2 ** a} min…`);
      await sleep(60_000 * 2 ** a);
      continue;
    }
    throw new Error(`${res.status} from ${new URL(url).host}: ${body.slice(0, 200)}`);
  }
}

/**
 * A daily Open-Meteo allowance shared by every data script and run, saved in a small committed file,
 * plus a smaller per-run allowance so each run stays short (minutes, not hours). spend() paces
 * requests under the hourly and per-minute limits and throws BudgetDone at either cap.
 */
export class Budget {
  private recent: { t: number; w: number }[] = [];
  private state: { date: string; used: number };
  private run = 0;
  constructor(private file: string, readonly cap: number, readonly runCap = cap, private perHour = 4500, private perMinute = 500) {
    const today = new Date().toISOString().slice(0, 10);
    const s = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
    this.state = s?.date === today ? s : { date: today, used: 0 };
  }
  get used() { return Math.round(this.state.used); }
  get left() { return Math.max(0, Math.round(Math.min(this.cap - this.state.used, this.runCap - this.run))); }
  async spend(w: number) {
    if (this.state.used + w > this.cap || this.run + w > this.runCap) throw new BudgetDone();
    for (;;) {
      const now = Date.now();
      this.recent = this.recent.filter((x) => now - x.t < 3600_000);
      const hour = this.recent.reduce((s, x) => s + x.w, 0);
      const minute = this.recent.filter((x) => now - x.t < 60_000).reduce((s, x) => s + x.w, 0);
      if (!this.recent.length || (hour + w <= this.perHour && minute + w <= this.perMinute)) break;
      const oldest = hour + w > this.perHour ? this.recent[0] : this.recent.find((x) => now - x.t < 60_000)!;
      const wait = (hour + w > this.perHour ? 3600_000 : 60_000) - (now - oldest.t) + 1000;
      if (wait > 60_000) console.log(`  pacing under the hourly limit: ${Math.round(wait / 60_000)} min`);
      await sleep(wait);
    }
    this.recent.push({ t: Date.now(), w });
    this.state.used += w;
    this.run += w;
    writeFileSync(this.file, JSON.stringify(this.state));
  }
}
