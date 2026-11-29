import { useMemo, useState } from 'react';
import { useApp } from '../state';
import type { Resort } from '../lib/types';
import { addDays, bestDay, confidenceFor, dayDiff, sumRange } from '../lib/snow';
import { snowColor } from '../lib/colors';
import { dayLabel, distStr, haversineKm, snowStr } from '../lib/units';
import { isMajor } from '../lib/resorts';
import { historyForRange } from '../lib/climate';
import { passesFor, type Pass } from '../lib/passes';
import { Info } from './Help';
import { PassBadges } from './TripLinks';

type Mode = 'forecast' | 'history';
type Preset = 'weekend' | 'nextweekend' | 'week' | 'twoweeks' | 'custom';

function localToday() {
  const d = new Date();
  return new Date(d.getTime() - d.getTimezoneOffset() * 60e3).toISOString().slice(0, 10);
}

function presetRange(p: Preset, today: string): [string, string] {
  const dow = new Date(today + 'T12:00:00Z').getUTCDay();
  const toSat = dow === 6 ? 0 : dow === 0 ? -1 : 6 - dow;
  if (p === 'weekend') return dow === 0 ? [today, today] : [addDays(today, toSat), addDays(today, toSat + 1)];
  if (p === 'nextweekend') return [addDays(today, toSat + 7), addDays(today, toSat + 8)];
  if (p === 'week') return [today, addDays(today, 6)];
  return [today, addDays(today, 13)];
}

/** A sensible default for "months ahead": mid-February of the current/next season. */
function defaultHistoryRange(today: string): [string, string] {
  const y = +today.slice(0, 4) + (+today.slice(5, 7) >= 5 ? 1 : 0);
  const start = `${y}-02-14`;
  return [start, addDays(start, 4)];
}

const RADII = [0, 250, 500, 1000]; // km; 0 = any

interface Row { r: Resort; total: number; before?: number; during?: number; best?: ReturnType<typeof bestDay>; pow?: number; dist: number | null }

export function Planner() {
  const { resorts, wx, units, select, me, locate, climate } = useApp();
  const today = localToday();
  const [mode, setMode] = useState<Mode>('forecast');
  const [preset, setPreset] = useState<Preset>('weekend');
  const [custom, setCustom] = useState<[string, string]>([today, addDays(today, 4)]);
  const [hist, setHist] = useState<[string, string]>(() => defaultHistoryRange(today));
  const [region, setRegion] = useState('all');
  const [radius, setRadius] = useState(0);
  const [bigOnly, setBigOnly] = useState(true);
  const [pass, setPass] = useState<'' | Pass>('');

  const [start, end] = mode === 'history' ? hist : preset === 'custom' ? custom : presetRange(preset, today);
  const lead = dayDiff(today, end);

  const regions = useMemo(() => {
    const m = new Map<string, string>();
    resorts.forEach((r) => m.set(r.r, r.rn));
    return [...m.entries()].sort((a, b) => a[0].slice(0, 2).localeCompare(b[0].slice(0, 2)) || a[1].localeCompare(b[1]));
  }, [resorts]);

  const rows = useMemo(() => {
    const out: Row[] = [];
    for (const r of resorts) {
      if (region !== 'all' && r.r !== region && r.c !== region) continue;
      if (bigOnly && !isMajor(r)) continue;
      if (pass && !passesFor(r.id).includes(pass)) continue;
      const dist = me ? haversineKm(me, r) : null;
      if (radius && dist != null && dist > radius) continue;
      if (mode === 'history') {
        const c = climate?.c[r.id];
        if (!c) continue;
        const h = historyForRange(c, start, end);
        out.push({ r, total: h.snow, pow: Math.round(h.powChance * 100), dist });
      } else {
        const w = wx[r.id];
        if (!w) continue;
        const a = dayDiff(w.d0, start), b = dayDiff(w.d0, end);
        const before = sumRange(w.snow, a - 2, a - 1);
        const during = sumRange(w.snow, a, b);
        out.push({ r, before, during, total: before + during, best: bestDay(w, a, b), dist });
      }
    }
    return out.sort((x, y) => y.total - x.total).slice(0, 40);
  }, [resorts, wx, climate, mode, region, bigOnly, pass, radius, me, start, end]);

  const maxTotal = Math.max(1, ...rows.map((x) => x.total));
  const conf = confidenceFor(lead);
  const histCount = climate ? Object.keys(climate.c).length : 0;

  return (
    <div className="page">
      <h2>Plan a trip <Info id="planner" /></h2>
      <div className="card planner-ctl">
        <div className="seg mode">
          <button className={mode === 'forecast' ? 'on' : ''} onClick={() => setMode('forecast')}>Next 2 weeks <span className="muted">· forecast</span></button>
          <button className={mode === 'history' ? 'on' : ''} onClick={() => setMode('history')}>Weeks or months away <span className="muted">· history</span></button>
        </div>

        {mode === 'forecast' ? (
          <>
            <div className="seg wrap">
              {([['weekend', 'This weekend'], ['nextweekend', 'Next weekend'], ['week', 'Next 7 days'], ['twoweeks', 'Next 14 days'], ['custom', 'Custom']] as [Preset, string][]).map(([k, l]) => (
                <button key={k} className={preset === k ? 'on' : ''} onClick={() => setPreset(k)}>{l}</button>
              ))}
            </div>
            {preset === 'custom' && (
              <div className="row small">
                <label>From <input type="date" value={custom[0]} min={today} max={addDays(today, 15)} onChange={(e) => setCustom([e.target.value, e.target.value > custom[1] ? e.target.value : custom[1]])} /></label>
                <label>To <input type="date" value={custom[1]} min={custom[0]} max={addDays(today, 15)} onChange={(e) => setCustom([custom[0], e.target.value])} /></label>
              </div>
            )}
          </>
        ) : (
          <div className="row small">
            <label>Arrive <input type="date" value={hist[0]} min={today} onChange={(e) => setHist([e.target.value, e.target.value > hist[1] ? addDays(e.target.value, 3) : hist[1]])} /></label>
            <label>Leave <input type="date" value={hist[1]} min={hist[0]} onChange={(e) => setHist([hist[0], e.target.value])} /></label>
            <span className="muted">Uses every winter since 2017–18 for these dates.</span>
          </div>
        )}

        <div className="row small">
          <label>Region{' '}
            <select value={region} onChange={(e) => setRegion(e.target.value)}>
              <option value="all">All of North America</option>
              <option value="US">United States</option>
              <option value="CA">Canada</option>
              {regions.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
            </select>
          </label>
          <label>Pass{' '}
            <select value={pass} onChange={(e) => setPass(e.target.value as '' | Pass)}>
              <option value="">Any</option>
              <option value="epic">Epic</option>
              <option value="ikon">Ikon</option>
            </select>
          </label>
          <label>Distance{' '}
            <select value={radius} onChange={async (e) => { const v = +e.target.value; if (v && !me) await locate(); setRadius(v); }}>
              {RADII.map((km) => <option key={km} value={km}>{km ? `Within ${distStr(km, units)}` : 'Any distance'}</option>)}
            </select>
          </label>
          {mode === 'forecast' && <label className="check"><input type="checkbox" checked={bigOnly} onChange={(e) => setBigOnly(e.target.checked)} /> Major resorts only</label>}
        </div>
        <div className="small muted">
          {dayLabel(start, 'long')}{start !== end && <> → {dayLabel(end, 'long')}</>} ·{' '}
          {mode === 'forecast'
            ? <>ranked by snow in the 2 days before plus during your trip · <span className={'conf ' + conf}>{conf} confidence</span></>
            : <>ranked by typical snowfall for these dates · history for {histCount} of {resorts.filter(isMajor).length} major resorts so far</>}
          {radius > 0 && !me && <span className="warn"> · allow location to filter by distance</span>}
        </div>
      </div>

      <ol className="ranked">
        {rows.map((x, i) => (
          <li key={x.r.id} className="card" onClick={() => select(x.r.id)} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && select(x.r.id)}>
            <span className="rank">{i + 1}</span>
            <div className="ranked-main">
              <div className="ranked-name">{x.r.n} <span className="muted small">{x.r.rn}{x.dist != null && ` · ${distStr(x.dist, units)}`}</span> <PassBadges id={x.r.id} /></div>
              {mode === 'forecast' ? (
                <>
                  <div className="bar2" aria-hidden>
                    <div className="bar2-before" style={{ width: `${((x.before ?? 0) / maxTotal) * 100}%` }} />
                    <div className="bar2-during" style={{ width: `${((x.during ?? 0) / maxTotal) * 100}%`, background: snowColor(x.during ?? 0) }} />
                  </div>
                  <div className="small muted">
                    {snowStr(x.before ?? 0, units)} before · {snowStr(x.during ?? 0, units)} during
                    {x.best && <> · best day <b>{dayLabel(x.best.date)}</b> · pow <b>{x.best.pow.value}</b></>}
                  </div>
                </>
              ) : (
                <>
                  <div className="bar2" aria-hidden>
                    <div className="bar2-during" style={{ width: `${(x.total / maxTotal) * 100}%`, background: snowColor(x.total) }} />
                  </div>
                  <div className="small muted">typically ~{snowStr(x.total, units)} over these dates · <b>{x.pow}%</b> chance of a 15 cm+ (6″) day</div>
                </>
              )}
            </div>
            <div className="ranked-total">{mode === 'history' && '~'}{snowStr(x.total, units)}</div>
          </li>
        ))}
        {rows.length === 0 && (
          <li className="card muted">
            {mode === 'history' && histCount === 0 ? 'Historical data is still downloading. Check back later.' : 'No ski areas match these filters.'}
          </li>
        )}
      </ol>
    </div>
  );
}
