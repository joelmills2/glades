// Glades snow math. Shared by the scheduled pipeline (Node) and the browser.
import type { Hourly, ResortWx, Storm } from './types';

/**
 * Snow-to-liquid ratio from 2 m air temperature (°C).
 * Open-Meteo uses a fixed ~7:1; real ratios swing from ~8:1 (wet, near freezing)
 * to ~18:1 (cold, dendrite-friendly), dropping again in very cold air.
 */
const SLR_TABLE: [number, number][] = [
  [2, 7], [0, 9], [-3, 11], [-6, 14], [-10, 17], [-14, 18], [-18, 15], [-24, 12],
];
export function slrFromTemp(t: number): number {
  if (t >= SLR_TABLE[0][0]) return SLR_TABLE[0][1];
  for (let i = 1; i < SLR_TABLE.length; i++) {
    const [t1, r1] = SLR_TABLE[i - 1];
    const [t2, r2] = SLR_TABLE[i];
    if (t >= t2) return r1 + ((t - t1) / (t2 - t1)) * (r2 - r1);
  }
  return SLR_TABLE[SLR_TABLE.length - 1][1];
}

/**
 * Split one hour's precip into snow water + rain using the model's phase, then apply our SLR.
 * q is the place's regional snow-density factor (wet coastal snow < 1), measured by build-slr.ts.
 */
export function hourSnow(precip: number, modelSnowCm: number, temp: number, q = 1) {
  const swe = modelSnowCm > 0 ? Math.min(precip, modelSnowCm / 0.7) : 0;
  const rain = Math.max(0, precip - swe);
  const slr = slrFromTemp(temp) * q;
  return { swe, rain, slr, cm: (swe * slr) / 10 };
}

export const SNOW_LEVEL_OFFSET = 300; // snow typically reaches ~300 m below the freezing level

const r1 = (x: number) => Math.round(x * 10) / 10;

export function localParts(t: number, off: number) {
  const d = new Date((t + off) * 1000);
  return { date: d.toISOString().slice(0, 10), hour: d.getUTCHours() };
}

export function addDays(date: string, n: number) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

export function dayDiff(a: string, b: string) {
  return Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 864e5);
}

/** Turn an hourly series into compact per-day values, storms and ski-day scores. */
export function processHourly(h: Hourly, off: number, upd = Math.floor(Date.now() / 1000)): ResortWx {
  const n = h.time.length;
  const hs = h.time.map((_, i) => hourSnow(h.precip[i] ?? 0, h.snowfall[i] ?? 0, h.temp[i] ?? 0, h.q ?? 1));
  const d0 = localParts(h.time[0], off).date;
  const days = dayDiff(d0, localParts(h.time[n - 1], off).date) + 1;

  const z = () => new Array(days).fill(0);
  const snow = z(), on = z(), rain = z(), gust = z(), swe = z();
  const tmax = new Array(days).fill(-99), tmin = new Array(days).fill(99);
  const slrW = z();
  const slSum = z(), slN = z();
  const dep: (number | null)[] = new Array(days).fill(null);

  for (let i = 0; i < n; i++) {
    const { date, hour } = localParts(h.time[i], off);
    const di = dayDiff(d0, date);
    const x = hs[i];
    snow[di] += x.cm;
    swe[di] += x.swe;
    slrW[di] += x.slr * x.swe;
    rain[di] += x.rain;
    tmax[di] = Math.max(tmax[di], h.temp[i]);
    tmin[di] = Math.min(tmin[di], h.temp[i]);
    if (hour >= 9 && hour <= 16) gust[di] = Math.max(gust[di], h.gust[i] ?? 0);
    if (hour === 9 && h.depth[i] != null) dep[di] = Math.round((h.depth[i] as number) * 100);
    // overnight: 16:00 previous day -> 09:00 this day
    if (hour >= 16 && di + 1 < days) on[di + 1] += x.cm;
    else if (hour < 9) on[di] += x.cm;
    if ((h.precip[i] ?? 0) >= 0.2 && h.fl[i] != null) {
      slSum[di] += Math.max(0, (h.fl[i] as number) - SNOW_LEVEL_OFFSET);
      slN[di]++;
    }
  }

  // fresh snow credited to each ski day: 48h before 9am, plus half of what falls 9am-4pm
  const fr = z();
  const n24 = z(); // new snow in the 24h before first chair (9am) — doesn't overlap between days
  for (let di = 0; di < days; di++) {
    const t9 = Date.parse(addDays(d0, di) + 'T09:00:00Z') / 1000 - off;
    for (let i = 0; i < n; i++) {
      const t = h.time[i];
      if (t >= t9 - 24 * 3600 && t < t9) n24[di] += hs[i].cm;
      if (t >= t9 - 48 * 3600 && t < t9) fr[di] += hs[i].cm;
      else if (t >= t9 && t < t9 + 7 * 3600) fr[di] += hs[i].cm * 0.5;
    }
  }

  const storms = findStorms(h, hs);
  const wx: ResortWx = {
    d0, off, upd,
    snow: snow.map(r1), on: on.map(r1), rain: rain.map(r1),
    tmax: tmax.map(r1), tmin: tmin.map(r1), gust: gust.map(Math.round),
    slr: slrW.map((w, i) => (swe[i] > 0 ? r1(w / swe[i]) : 0)),
    sl: slN.map((k, i) => (k ? Math.round(slSum[i] / k / 10) * 10 : null)),
    fr: fr.map(r1), n24: n24.map(r1), dep, score: [], storms,
  };
  wx.score = scoreAll(wx);
  return wx;
}

/** (Re)compute every day's score — lets the browser apply scoring tweaks to older pipeline data. */
export function scoreAll(wx: ResortWx) {
  return wx.snow.map((_, i) => r1(dayScore(wx, i).score));
}

function findStorms(h: Hourly, hs: ReturnType<typeof hourSnow>[]): Storm[] {
  const out: Storm[] = [];
  let cur: { s: number; e: number; cm: number; swe: number; slrW: number; rain: number } | null = null;
  let gap = 0;
  const flush = () => {
    if (cur && cur.cm >= 2) {
      out.push({ s: cur.s, e: cur.e, cm: r1(cur.cm), slr: r1(cur.swe ? cur.slrW / cur.swe : 0), rain: r1(cur.rain) });
    }
    cur = null;
  };
  for (let i = 0; i < hs.length; i++) {
    const x = hs[i];
    if (x.cm >= 0.1) {
      if (!cur) cur = { s: h.time[i], e: h.time[i], cm: 0, swe: 0, slrW: 0, rain: 0 };
      cur.e = h.time[i] + 3600;
      cur.cm += x.cm; cur.swe += x.swe; cur.slrW += x.slr * x.swe; cur.rain += x.rain;
      gap = 0;
    } else if (cur) {
      cur.rain += x.rain;
      if (++gap > 6) flush();
    }
  }
  flush();
  return out;
}

export type Label = 'Deep' | 'Fresh' | 'Decent' | 'Firm' | 'Sketchy';

export function labelFor(score: number): Label {
  if (score >= 8) return 'Deep';
  if (score >= 6) return 'Fresh';
  if (score >= 4) return 'Decent';
  if (score >= 1.5) return 'Firm'; // dry, no new snow: groomers and packed powder
  return 'Sketchy';
}

export interface Reason { text: string; tone: 'good' | 'bad' | 'neutral' }

/**
 * Pow Meter (0-100): how much *skiable powder* there is on a ski day.
 * Fresh snow (48h, plus a little of the 2 days before) scaled by how light it is,
 * then knocked down for wind (scoured/wind-packed), warmth (heavy/sun-crusted) and rain (crust).
 */
export const POW_TIERS = [
  { min: 85, name: 'Bottomless' },
  { min: 65, name: 'Deep day' },
  { min: 45, name: 'Pow day' },
  { min: 25, name: 'Soft & fun' },
  { min: 8, name: 'Dust on crust' },
  { min: 0, name: 'Groomer day' },
] as const;

export function powTier(p: number) {
  return POW_TIERS.find((t) => p >= t.min)!.name;
}

export function powMeter(wx: ResortWx, i: number) {
  const fresh = wx.fr[i] ?? 0;
  // snow from 3-4 days ago still softens things a little, but is mostly tracked out by then
  const older = Math.min(8, ((wx.snow[i - 3] ?? 0) + (wx.snow[i - 4] ?? 0)) * 0.15);
  const slr = wx.slr[i] || wx.slr[i - 1] || wx.slr[i - 2] || 11;
  const quality = Math.min(1.2, Math.max(0.7, 0.7 + (slr - 8) * 0.05));
  let eff = (fresh + older) * quality;
  const g = wx.gust[i] ?? 0;
  if (g > 85) eff *= 0.6;
  else if (g > 55) eff *= 0.8;
  const tmax = wx.tmax[i] ?? 0;
  if (tmax > 6) eff *= 0.5;
  else if (tmax > 2) eff *= 0.75;
  const rain = (wx.rain[i] ?? 0) + (wx.rain[i - 1] ?? 0);
  if (rain > 1) eff *= 0.4;
  const value = Math.round(100 * (1 - Math.exp(-eff / 25)));
  return { value, tier: powTier(value) };
}

/** 0-10 "how good is skiing on this day" heuristic with human-readable reasons. */
export function dayScore(wx: ResortWx, i: number, cmToStr: (cm: number) => string = (c) => `${Math.round(c)}cm`) {
  const reasons: Reason[] = [];
  const fresh = wx.fr[i] ?? 0;
  let s = 2 + 7 * (1 - Math.exp(-fresh / 15));
  if (fresh >= 3) reasons.push({ text: `${cmToStr(fresh)} fresh`, tone: 'good' });

  const slr = wx.slr[i] || (i > 0 ? wx.slr[i - 1] : 0);
  if (fresh >= 5 && slr >= 14) { s += 1; reasons.push({ text: 'light & dry', tone: 'good' }); }
  else if (fresh >= 5 && slr >= 11) s += 0.5;
  else if (fresh >= 5 && slr > 0 && slr < 10) reasons.push({ text: 'dense snow', tone: 'neutral' });

  const tmax = wx.tmax[i];
  if (tmax <= -2) { s += 1; reasons.push({ text: 'cold', tone: 'good' }); }
  else if (tmax <= 2) s += 0.5;
  else if (tmax > 8) { s -= 2; reasons.push({ text: 'warm / slushy', tone: 'bad' }); }
  else if (tmax > 4) { s -= 1; reasons.push({ text: 'mild', tone: 'neutral' }); }

  const g = wx.gust[i];
  if (g > 85) { s -= 2; reasons.push({ text: 'wind holds likely', tone: 'bad' }); }
  else if (g > 55) { s -= 1; reasons.push({ text: 'windy up top', tone: 'bad' }); }
  else if (g < 25) { s += 0.5; reasons.push({ text: 'calm', tone: 'good' }); }

  const rain = (wx.rain[i] ?? 0) + (i > 0 ? wx.rain[i - 1] : 0);
  if (rain > 2) { s -= 2; reasons.push({ text: 'rain', tone: 'bad' }); }
  else if (rain > 0.5) { s -= 1; reasons.push({ text: 'some rain', tone: 'bad' }); }

  const dep = wx.dep[i];
  // Modeled depth ignores snowmaking and is often wrong early season, so it informs but never caps the score
  if (dep != null && dep < 8 && fresh < 5) reasons.push({ text: 'thin natural cover?', tone: 'neutral' });

  return { score: Math.max(0, Math.min(10, s)), fresh, reasons };
}

/** Index of "today" in a resort's arrays, based on its local time. */
export function todayIndex(wx: ResortWx, now = Date.now() / 1000) {
  return dayDiff(wx.d0, localParts(now, wx.off).date);
}

export function sumRange(arr: number[], a: number, b: number) {
  let s = 0;
  for (let i = Math.max(0, a); i <= Math.min(arr.length - 1, b); i++) s += arr[i];
  return s;
}

/** Totals for common windows relative to today. */
export function windows(wx: ResortWx) {
  const t = todayIndex(wx);
  return {
    t,
    past24: wx.on[t] ?? 0, // overnight into this morning
    past72: sumRange(wx.snow, t - 3, t - 1) + (wx.on[t] ?? 0),
    past7: sumRange(wx.snow, t - 7, t - 1),
    next3: sumRange(wx.snow, t, t + 2),
    next7: sumRange(wx.snow, t, t + 6),
    next14: sumRange(wx.snow, t, t + 13),
  };
}

/** Best upcoming ski day within [from, to]: most powder first, overall conditions as tiebreaker. */
export function bestDay(wx: ResortWx, from: number, to: number) {
  let best = -1, bk = -1;
  for (let i = Math.max(0, from); i <= Math.min(wx.score.length - 1, to); i++) {
    const k = powMeter(wx, i).value + wx.score[i] * 3;
    if (k > bk) { bk = k; best = i; }
  }
  return best < 0 ? null : { i: best, score: wx.score[best], pow: powMeter(wx, best), date: addDays(wx.d0, best) };
}

export function confidenceFor(leadDays: number): 'high' | 'medium' | 'low' {
  if (leadDays <= 3) return 'high';
  if (leadDays <= 7) return 'medium';
  return 'low';
}

export function qualityLabel(slr: number) {
  if (slr >= 14) return 'light/dry';
  if (slr >= 11) return 'medium';
  return 'dense';
}
