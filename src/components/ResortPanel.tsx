import { useEffect, useMemo, useState } from 'react';
import { useApp } from '../state';
import type { Hourly, Resort, ResortWx } from '../lib/types';
import { fetchEnsemble, fetchHourly, fetchModels, MODELS, pct } from '../lib/openmeteo';
import { addDays, bestDay, dayScore, powMeter, powTier, labelFor, processHourly, qualityLabel, todayIndex, windows } from '../lib/snow';
import { snowColor } from '../lib/colors';
import { ago, dayLabel, elevStr, localTimeLabel, snowStr, tempStr, windStr } from '../lib/units';
import { HourlyChart, SnowLevelChart, SnowTimeline, type Ens } from './Charts';
import { Glance } from './Glance';
import { Info } from './Help';
import { Icon } from './Icon';
import { PassBadges, TripLinks } from './TripLinks';
import { BestWeeks } from './History';
import { pointOf } from '../lib/resorts';
import { OpenStatus } from './OpenStatus';

interface Live { summit: { h: Hourly; off: number; wx: ResortWx }; base: ResortWx | null; at: number }
const cache = new Map<string, { live?: Live; ens?: Ens; models?: Awaited<ReturnType<typeof fetchModels>> }>();
const FRESH_MS = 30 * 60e3;

export function ResortPanel({ id }: { id: string }) {
  const { byId, wx: allWx, units, select, favorites, toggleFavorite, updateWx } = useApp();
  const resort = byId.get(id);
  const [live, setLive] = useState<Live | null>(cache.get(id)?.live ?? null);
  const [ens, setEns] = useState<Ens | null>(cache.get(id)?.ens ?? null);
  const [models, setModels] = useState(cache.get(id)?.models ?? null);
  const [err, setErr] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!resort) return;
    const c = cache.get(id) ?? {};
    cache.set(id, c);
    setLive(c.live ?? null); setEns(c.ens ?? null); setModels(c.models ?? null); setErr(null);
    if (c.live && Date.now() - c.live.at < FRESH_MS) return;
    let dead = false;
    const top = resort.top ?? resort.base;
    const pts = [pointOf(resort, top)];
    if (resort.base != null && resort.top != null && resort.top - resort.base > 150) pts.push(pointOf(resort, resort.base));
    fetchHourly(pts)
      .then((res) => {
        if (dead) return;
        const summitWx = processHourly(res[0].hourly, res[0].off);
        const l: Live = { summit: { h: res[0].hourly, off: res[0].off, wx: summitWx }, base: res[1] ? processHourly(res[1].hourly, res[1].off) : null, at: Date.now() };
        c.live = l; setLive(l); updateWx(id, summitWx);
      })
      .catch((e) => !dead && setErr(String(e.message || e)));
    const p = pts[0];
    fetchEnsemble(p).then((e) => { c.ens = e; if (!dead) setEns(e); }).catch(() => {});
    fetchModels(p).then((m) => { c.models = m; if (!dead) setModels(m); }).catch(() => {});
    return () => { dead = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  const wx = live?.summit.wx ?? allWx[id];
  if (!resort) return null;
  const fav = favorites.includes(id);

  const share = async () => {
    const url = `${location.origin}${location.pathname}#/r/${id}`;
    try {
      if (navigator.share) await navigator.share({ title: `${resort.n} on Glades`, url });
      else { await navigator.clipboard.writeText(url); setCopied(true); setTimeout(() => setCopied(false), 1500); }
    } catch { /* cancelled */ }
  };

  return (
    <aside className="panel" aria-label={`${resort.n} details`}>
      <header className="panel-head">
        <div>
          <h2>{resort.n}</h2>
          <div className="muted small">
            {resort.rn} · Summit {elevStr(resort.top, units)} · Base {elevStr(resort.base, units)} <PassBadges id={id} />
          </div>
        </div>
        <div className="panel-actions">
          <button className={'icon-btn' + (fav ? ' fav' : '')} onClick={() => toggleFavorite(id)} aria-pressed={fav} title={fav ? 'Remove from favorites' : 'Add to favorites'}><Icon name="star" fill={fav} /></button>
          <button className="icon-btn" onClick={share} title="Share link">{copied ? 'Copied' : <Icon name="share" />}</button>
          <button className="icon-btn" onClick={() => select(null)} title="Close" aria-label="Close"><Icon name="close" /></button>
        </div>
      </header>

      <div className="panel-body">
        <div className="links small">
          {resort.web && <a href={resort.web} target="_blank" rel="noreferrer">Official site & lift report <Icon name="ext" size={12} /></a>}
          <span className="muted">
            {live ? `Live forecast · ${ago(live.at / 1000)}` : wx ? `Map data · ${ago(wx.upd)}` : 'Loading…'}
            {err && <span className="warn"> · live fetch failed</span>}
          </span>
        </div>

        {!wx ? <div className="loading">Loading snow data…</div> : <Body resort={resort} wx={wx} live={live} ens={ens} models={models} />}
      </div>
    </aside>
  );
}

function Body({ resort, wx, live, ens, models }: { resort: Resort; wx: ResortWx; live: Live | null; ens: Ens | null; models: Awaited<ReturnType<typeof fetchModels>> | null }) {
  const { units } = useApp();
  const w = windows(wx);
  const t = w.t;
  const s = (cm: number) => snowStr(cm, units);
  const today = dayScore(wx, t, s);
  const label = labelFor(today.score);
  const best = bestDay(wx, t, t + 13);

  // ensemble ranges & odds for upcoming windows
  const ensStats = useMemo(() => {
    if (!ens) return null;
    const todayDate = addDays(wx.d0, t);
    const k0 = ens.dates.indexOf(todayDate);
    if (k0 < 0) return null;
    const sumN = (n: number) => ens.members.map((m) => m.slice(k0, k0 + n).reduce((a, b) => a + b, 0));
    const out: Record<number, { lo: number; hi: number; p15: number; p30: number }> = {};
    for (const n of [3, 7, 14]) {
      const xs = sumN(n);
      out[n] = { lo: pct(xs, 0.1), hi: pct(xs, 0.9), p15: xs.filter((x) => x >= 15).length / xs.length, p30: xs.filter((x) => x >= 30).length / xs.length };
    }
    return out;
  }, [ens, wx, t]);

  const now = Date.now() / 1000;
  const storms = wx.storms.filter((st) => st.e > now - 4 * 86400).slice(0, 5);
  const rainRisk = live?.base
    ? Array.from({ length: 7 }, (_, k) => t + k).filter((i) => (live.base!.rain[i] ?? 0) > 1 && (wx.snow[i] ?? 0) > 1)
    : [];

  const stormList = storms.length === 0 ? <p className="small muted">No storms in the recent past or the forecast window.</p> : (
    <ul className="storms">
      {storms.map((st) => {
        const state = st.e < now ? 'past' : st.s < now ? 'now' : 'next';
        return (
          <li key={st.s}>
            <span className={'pill ' + state}>{state === 'past' ? 'Recent' : state === 'now' ? 'Snowing' : 'Incoming'}</span>
            <span>{localTimeLabel(st.s, wx.off)} → {localTimeLabel(st.e, wx.off)}</span>
            <b>{s(st.cm)}</b>
            <span className="muted small">{qualityLabel(st.slr)}{st.rain > 1 ? ' · some rain' : ''}</span>
          </li>
        );
      })}
    </ul>
  );

  return (
    <>
      <Glance wx={wx} ranges={ensStats} rainDays={rainRisk.map((i) => dayLabel(addDays(wx.d0, i)))} />

      <OpenStatus id={resort.id} />

      <section>
        <h3>Next two weeks <Info id="strip" /></h3>
        <div className="daystrip">
          {Array.from({ length: 14 }, (_, k) => t + k).filter((i) => i < wx.score.length).map((i) => {
            const pw = powMeter(wx, i).value;
            return (
              <div key={i} className={'day' + (best?.i === i ? ' best' : '') + (i - t > 7 ? ' far' : '')} title={`${dayLabel(addDays(wx.d0, i), 'long')}: Pow ${pw} (${powTier(pw)}), conditions ${labelFor(wx.score[i])}`}>
                <div className="small">{i === t ? 'Today' : dayLabel(addDays(wx.d0, i))}</div>
                <div className="day-snow" style={{ background: snowColor(Math.max(1, pw * 0.8)) }}>{pw}</div>
                <div className="day-pow">{(wx.n24?.[i] ?? wx.on[i]) >= 0.5 ? '+' + snowStr(wx.n24?.[i] ?? wx.on[i], units) : '—'}</div>
              </div>
            );
          })}
        </div>
        <p className="small muted">Box = Pow Meter for that ski day; below = fresh snow by first chair. Outlined = best day. Faded days are less certain.</p>
      </section>

      <section>
        <h3>Storms <Info id="storms" /></h3>
        {stormList}
      </section>

      <TripLinks resort={resort} wx={wx} />

      <BestWeeks id={resort.id} />

      <details className="more">
        <summary><h3>More detail</h3> <span className="small muted">charts, odds, rain line, models</span></summary>

        <StationCheck resort={resort} />

        <section>
          <h4>Today</h4>
          <div className="reasons">
            {today.reasons.length ? today.reasons.map((r) => <span key={r.text} className={'badge ' + r.tone}>{r.text}</span>) : <span className="badge neutral">nothing notable</span>}
          </div>
          <div className="small muted">
            Score {today.score.toFixed(1)} ({label}) · {tempStr(wx.tmin[t], units)} – {tempStr(wx.tmax[t], units)} · gusts {windStr(wx.gust[t], units)}
            {wx.dep[t] != null && <> · modeled depth ~{snowStr(wx.dep[t]!, units)}</>}
          </div>
        </section>

        <section className="tiles">
          <Tile k="Overnight" v={s(w.past24)} tag="past" />
          <Tile k="Past 72h" v={s(w.past72)} tag="past" />
          <Tile k="Past 7d" v={s(w.past7)} tag="past" />
          <Tile k="Next 3d" v={s(w.next3)} range={ensStats?.[3]} tag="fc" />
          <Tile k="Next 7d" v={s(w.next7)} range={ensStats?.[7]} tag="fc" />
          <Tile k="Next 14d" v={s(w.next14)} range={ensStats?.[14]} tag="fc" />
        </section>

        <section>
          <h4>Snow timeline <Info id="timeline" /></h4>
          <SnowTimeline wx={wx} ens={ens} />
          <p className="small muted">Glades estimates at summit elevation. Forecast bars fade with lead time{ens ? '; the dashed band is the 10–90% range of 80+ ensemble runs.' : '.'}</p>
        </section>

        {ensStats && (
          <section>
            <h4>Odds <Info id="odds" /></h4>
            <div className="odds">
              {[3, 7].map((n) => (
                <div key={n} className="odds-row">
                  <span className="small">Next {n} days</span>
                  <Odd label={`${s(15)}+`} p={ensStats[n].p15} />
                  <Odd label={`${s(30)}+`} p={ensStats[n].p30} />
                </div>
              ))}
            </div>
          </section>
        )}

        {resort.base != null && wx.sl.slice(t, t + 10).some((x) => x != null) && (
          <section>
            <h4>Snow or rain? <Info id="snowlevel" /></h4>
            <SnowLevelChart wx={wx} resort={resort} />
            <p className="small muted">Snow level ≈ freezing level minus ~1,000 ft. When the orange line is above the base, the lower mountain can see rain.</p>
          </section>
        )}

        {live ? (
          <section>
            <h4>Next 72 hours at the summit</h4>
            <HourlyChart h={live.summit.h} off={live.summit.off} />
          </section>
        ) : <p className="small muted">Loading hourly data…</p>}
        {models && <ModelTable models={models} startDate={addDays(wx.d0, t)} />}
        <p className="small muted">
          All snow numbers use Glades' temperature-based snow-to-liquid ratio applied to Open-Meteo precipitation. Past values are model analyses, not measurements, and may differ from what the resort reports.
        </p>
      </details>
    </>
  );
}

function Tile({ k, v, range, tag }: { k: string; v: string; range?: { lo: number; hi: number }; tag: 'past' | 'fc' }) {
  const { units } = useApp();
  return (
    <div className={'tile ' + tag}>
      <div className="small muted">{k}</div>
      <div className="tile-v">{v}</div>
      {range && <div className="small muted">{snowStr(range.lo, units, { unit: false })}–{snowStr(range.hi, units)}</div>}
    </div>
  );
}

function Odd({ label, p }: { label: string; p: number }) {
  const pc = Math.round(p * 100);
  return (
    <div className="odd">
      <div className="odd-bar"><div style={{ width: `${pc}%` }} /></div>
      <span className="small"><b>{pc}%</b> chance of {label}</span>
    </div>
  );
}

function ModelTable({ models, startDate }: { models: Awaited<ReturnType<typeof fetchModels>>; startDate: string }) {
  const { units } = useApp();
  const k0 = Math.max(0, models.dates.indexOf(startDate));
  const days = models.dates.slice(k0, k0 + 7);
  return (
    <>
      <h4>Model comparison (next 7 days)</h4>
      <div className="table-wrap">
        <table className="models">
          <thead>
            <tr><th>Model</th>{days.map((d) => <th key={d}>{dayLabel(d)}</th>)}<th>Total</th></tr>
          </thead>
          <tbody>
            {MODELS.filter((m) => models.byModel[m.id]).map((m) => {
              const row = models.byModel[m.id].slice(k0, k0 + 7);
              const total = row.reduce<number>((a, b) => a + (b ?? 0), 0);
              return (
                <tr key={m.id}>
                  <td>{m.name}</td>
                  {row.map((v, i) => <td key={i} style={{ background: v ? snowColor(v) + '' : undefined }} className={v && v > 12 ? 'inv' : ''}>{v == null ? '—' : snowStr(v, units, { unit: false })}</td>)}
                  <td><b>{snowStr(total, units)}</b></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="small muted">When models disagree a lot, trust the forecast less.</p>
    </>
  );
}

export { todayIndex };

const pctStr = (k: number) => (Math.abs(k - 1) < 0.03 ? 'no change' : `${k > 1 ? '+' : '−'}${Math.round(Math.abs(k - 1) * 100)}%`);

/** How measured station data corrects this resort's numbers: precipitation, snow density, history. */
function StationCheck({ resort }: { resort: Resort }) {
  const { units, climate } = useApp();
  const c = resort.cal;
  const h = climate?.c[resort.id];
  const none = resort.c === 'US' ? 'no SNOTEL station within 15 km' : 'no snow stations in our data for this country';
  return (
    <section>
      <h4>Station corrections <Info id="calib" /></h4>
      <p className="small">
        <b>Forecast:</b>{' '}
        {c ? (
          <>
            snow {pctStr(c.f) === 'no change' ? 'unchanged' : <b>{pctStr(c.f)}</b>}, matched to what{' '}
            {c.st.map((s, i) => (
              <span key={s.n}>{i > 0 && ' and '}<b>{s.n}</b> <span className="muted">({s.km} km, {elevStr(s.elev, units)})</span></span>
            ))}{' '}
            measured over the last two winters.
          </>
        ) : (
          <span className="muted">weather models, uncorrected ({none}).</span>
        )}
      </p>
      <p className="small">
        <b>Snow density:</b>{' '}
        {resort.slr ? (
          <>
            {Math.abs(resort.slr.q - 1) < 0.03
              ? 'about what temperature alone suggests'
              : resort.slr.q < 1
                ? <>snow here is <b>denser</b> than temperature alone suggests, so depths are <b>{pctStr(resort.slr.q)}</b></>
                : <>snow here is <b>lighter</b> than temperature alone suggests, so depths are <b>{pctStr(resort.slr.q)}</b></>}
            <span className="muted"> (from snowfall measured at {resort.slr.n} NOAA station{resort.slr.n > 1 ? 's' : ''}, nearest {resort.slr.km} km)</span>.
          </>
        ) : (
          <span className="muted">no NOAA snowfall stations within 150 km, uncorrected.</span>
        )}
      </p>
      {h && (
        <p className="small">
          <b>History:</b>{' '}
          {h.src === 'station'
            ? <>measured at the <b>{h.st?.n}</b> station{h.st && <span className="muted"> ({h.st.km} km, {elevStr(h.st.elev, units)})</span>}, with its temperature adjusted to the summit.</>
            : <span className="muted">9 km weather model, uncorrected.</span>}
        </p>
      )}
    </section>
  );
}
