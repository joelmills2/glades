import { Bar, Line } from 'react-chartjs-2';
import { useApp } from '../state';
import { applyChartDefaults, cssVar, nowLine } from '../lib/chart';
import type { Hourly, Resort, ResortWx } from '../lib/types';
import { addDays, hourSnow, todayIndex, SNOW_LEVEL_OFFSET } from '../lib/snow';
import { snowColor } from '../lib/colors';
import { dayLabel, elevVal, snowUnit, snowVal, tempVal, windVal } from '../lib/units';
import { pct } from '../lib/openmeteo';

export interface Ens { dates: string[]; members: number[][] }

function withAlpha(rgb: string, a: number) {
  if (rgb.startsWith('#')) {
    const n = parseInt(rgb.slice(1), 16);
    return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
  }
  return rgb.replace('rgb(', 'rgba(').replace(')', `,${a})`);
}

/** Past 7 days | now | next 16 days, with an ensemble 10–90% band. */
export function SnowTimeline({ wx, ens }: { wx: ResortWx; ens: Ens | null }) {
  const { units, theme } = useApp();
  applyChartDefaults();
  const t = todayIndex(wx);
  const from = Math.max(0, t - 7);
  const to = Math.min(wx.snow.length - 1, t + 15);
  const idx = Array.from({ length: to - from + 1 }, (_, k) => from + k);
  const dates = idx.map((i) => addDays(wx.d0, i));
  const vals = idx.map((i) => +snowVal(wx.snow[i], units).toFixed(1));
  const colors = idx.map((i) => {
    const lead = i - t;
    const c = snowColor(wx.snow[i]);
    if (lead < 0) return withAlpha(cssVar('--past-bar') || '#8a9ab3', 0.75);
    return withAlpha(c, lead <= 3 ? 1 : Math.max(0.35, 1 - (lead - 3) * 0.06));
  });

  let lo: (number | null)[] = [], hi: (number | null)[] = [];
  if (ens) {
    const byDate = new Map(ens.dates.map((d, k) => [d, k]));
    lo = dates.map((d, k) => (idx[k] < t || !byDate.has(d) ? null : +snowVal(pct(ens.members.map((m) => m[byDate.get(d)!]), 0.1), units).toFixed(1)));
    hi = dates.map((d, k) => (idx[k] < t || !byDate.has(d) ? null : +snowVal(pct(ens.members.map((m) => m[byDate.get(d)!]), 0.9), units).toFixed(1)));
  }
  const u = snowUnit(units);
  return (
    <div className="chart-box tall" key={theme}>
      <Bar
        plugins={[nowLine as any]}
        data={{
          labels: dates.map((d) => dayLabel(d)),
          datasets: [
            { type: 'bar' as const, label: 'Snow', data: vals, backgroundColor: colors, borderRadius: 4, order: 2 },
            ...(ens ? [
              { type: 'line' as const, label: 'Ensemble 10%', data: lo, borderWidth: 0, pointRadius: 0, fill: false, order: 1 },
              { type: 'line' as const, label: 'Ensemble 90%', data: hi, borderColor: withAlpha(cssVar('--accent'), 0.5), borderDash: [3, 3], borderWidth: 1, pointRadius: 0, fill: '-1', backgroundColor: withAlpha(cssVar('--accent'), 0.12), order: 1 },
            ] : []),
          ] as any,
        }}
        options={{
          plugins: {
            nowLine: { index: t - from },
            tooltip: {
              callbacks: {
                label: (c: any) => c.dataset.label === 'Snow'
                  ? `${idx[c.dataIndex] < t ? 'Modeled' : 'Forecast'}: ${c.parsed.y} ${u}`
                  : `${c.dataset.label}: ${c.parsed.y} ${u}`,
              },
            },
          } as any,
          scales: {
            x: { grid: { display: false }, ticks: { maxRotation: 0, autoSkipPadding: 6 } },
            y: { beginAtZero: true, title: { display: true, text: u }, ticks: { precision: 0 } },
          },
        }}
      />
    </div>
  );
}

/** Snow level vs base & summit for each day with precipitation. */
export function SnowLevelChart({ wx, resort }: { wx: ResortWx; resort: Resort }) {
  const { units, theme } = useApp();
  applyChartDefaults();
  const t = todayIndex(wx);
  const idx = Array.from({ length: Math.min(10, wx.sl.length - t) }, (_, k) => t + k);
  const dates = idx.map((i) => dayLabel(addDays(wx.d0, i)));
  const sl = idx.map((i) => (wx.sl[i] == null ? null : Math.round(elevVal(wx.sl[i] as number, units))));
  const top = resort.top != null ? Math.round(elevVal(resort.top, units)) : null;
  const base = resort.base != null ? Math.round(elevVal(resort.base, units)) : null;
  const unit = units === 'imperial' ? 'ft' : 'm';
  return (
    <div className="chart-box" key={theme}>
      <Line
        data={{
          labels: dates,
          datasets: [
            { label: 'Snow level', data: sl, borderColor: cssVar('--warn'), backgroundColor: cssVar('--warn'), pointRadius: 4, spanGaps: false, tension: 0.3 },
            ...(top != null ? [{ label: 'Summit', data: idx.map(() => top), borderColor: cssVar('--accent'), borderDash: [6, 4], borderWidth: 1.5, pointRadius: 0 }] : []),
            ...(base != null ? [{ label: 'Base', data: idx.map(() => base), borderColor: cssVar('--muted'), borderDash: [6, 4], borderWidth: 1.5, pointRadius: 0 }] : []),
          ],
        }}
        options={{
          plugins: { legend: { display: true, position: 'bottom', labels: { boxWidth: 12, boxHeight: 2 } }, tooltip: { callbacks: { label: (c: any) => `${c.dataset.label}: ${c.parsed.y?.toLocaleString()} ${unit}` } } },
          scales: { x: { grid: { display: false } }, y: { title: { display: true, text: unit } } },
        }}
      />
    </div>
  );
}

/** Next 72 hours: snowfall bars, temperature and gusts. */
export function HourlyChart({ h, off }: { h: Hourly; off: number }) {
  const { units, theme } = useApp();
  applyChartDefaults();
  const now = Date.now() / 1000;
  const start = h.time.findIndex((t) => t >= now - 3600);
  const sl = Array.from({ length: 72 }, (_, k) => start + k).filter((i) => i >= 0 && i < h.time.length);
  const labels = sl.map((i) => {
    const d = new Date((h.time[i] + off) * 1000);
    const hr = d.getUTCHours();
    return hr === 0 ? ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'][d.getUTCDay()] : hr % 6 === 0 ? `${hr % 12 || 12}${hr < 12 ? 'a' : 'p'}` : '';
  });
  const fl = units === 'imperial' ? '°F' : '°C';
  const wl = units === 'imperial' ? 'mph' : 'km/h';
  return (
    <div className="chart-box tall" key={theme}>
      <Bar
        data={{
          labels,
          datasets: [
            { type: 'bar' as const, label: `Snow (${snowUnit(units)}/h)`, data: sl.map((i) => +snowVal(hourSnow(h.precip[i], h.snowfall[i], h.temp[i], h.q ?? 1).cm, units).toFixed(2)), backgroundColor: cssVar('--accent'), yAxisID: 'ys', barPercentage: 1, categoryPercentage: 1 },
            { type: 'line' as const, label: `Temp (${fl})`, data: sl.map((i) => Math.round(tempVal(h.temp[i], units))), borderColor: cssVar('--warn'), pointRadius: 0, borderWidth: 1.8, yAxisID: 'yt', tension: 0.3 },
            { type: 'line' as const, label: `Gusts (${wl})`, data: sl.map((i) => Math.round(windVal(h.gust[i], units))), borderColor: cssVar('--muted'), borderDash: [3, 3], pointRadius: 0, borderWidth: 1.2, yAxisID: 'yt', tension: 0.3 },
          ] as any,
        }}
        options={{
          interaction: { mode: 'index', intersect: false },
          plugins: { legend: { display: true, position: 'bottom', labels: { boxWidth: 12, boxHeight: 2 } } },
          scales: {
            x: { grid: { display: false }, ticks: { autoSkip: false, maxRotation: 0, callback: (_v: any, i: number) => labels[i] || null } },
            ys: { position: 'left', beginAtZero: true, title: { display: true, text: `${snowUnit(units)}/h` } },
            yt: { position: 'right', grid: { display: false }, title: { display: true, text: `${fl} · ${wl}` } },
          } as any,
        }}
      />
    </div>
  );
}

export { SNOW_LEVEL_OFFSET };
