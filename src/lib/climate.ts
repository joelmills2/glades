import type { ClimateEntry } from './types';

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Nov 1 of the season a date belongs to (Nov–Apr seasons). */
function seasonStart(date: string) {
  const [y, m] = date.split('-').map(Number);
  return `${m >= 8 ? y : y - 1}-11-01`;
}

/** Season-week index (0 = Nov 1–7) for a date, or null outside Nov–Apr. */
export function weekIndex(date: string): number | null {
  const d = (Date.parse(date) - Date.parse(seasonStart(date))) / 864e5;
  const k = Math.floor(d / 7);
  return k >= 0 && k < 26 ? k : null;
}

export function weekLabel(k: number) {
  const a = new Date(Date.UTC(2001, 10, 1 + k * 7));
  const b = new Date(Date.UTC(2001, 10, 7 + k * 7));
  const am = MON[a.getUTCMonth()], bm = MON[b.getUTCMonth()];
  return am === bm ? `${am} ${a.getUTCDate()}–${b.getUTCDate()}` : `${am} ${a.getUTCDate()}–${bm} ${b.getUTCDate()}`;
}

/** Typical snow (cm) and chance of at least one 15 cm+ day for a date range, from history. */
export function historyForRange(c: ClimateEntry, start: string, end: string) {
  let snow = 0, noPow = 1, days = 0;
  for (let t = Date.parse(start); t <= Date.parse(end); t += 864e5) {
    const k = weekIndex(new Date(t).toISOString().slice(0, 10));
    if (k == null) continue;
    days++;
    snow += c.w[k][0] / 7;
    noPow *= Math.pow(1 - c.w[k][1] / 100, 1 / 7);
  }
  return { snow, powChance: days ? 1 - noPow : 0, days };
}

/** Best weeks by a blend of average snow and powder-day chance. */
export function topWeeks(c: ClimateEntry, n = 3) {
  return c.w.map((w, k) => ({ k, snow: w[0], pow: w[1], key: w[0] + w[1] * 0.4 }))
    .sort((a, b) => b.key - a.key).slice(0, n);
}
