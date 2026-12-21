import { useApp } from '../state';
import { Icon } from './Icon';
import type { Resort, ResortWx } from '../lib/types';
import { bestDay, confidenceFor, dayScore, labelFor, powMeter, windows } from '../lib/snow';
import { PowGauge } from './PowMeter';
import { Info } from './Help';
import { PassBadges } from './TripLinks';
import { OpenLine } from './OpenStatus';
import type { TermId } from '../lib/glossary';
import { LABEL_COLORS } from '../lib/colors';
import { dayLabel, elevStr, localTimeLabel, snowStr } from '../lib/units';

export interface Range { lo: number; hi: number }

/** The simple answer: how is it today, how much snow is there/coming, and when to go. */
export function Glance({ wx, ranges, rainDays }: { wx: ResortWx; ranges?: Record<number, Range> | null; rainDays?: string[] }) {
  const { units } = useApp();
  const s = (cm: number) => snowStr(cm, units);
  const w = windows(wx);
  const t = w.t;
  const today = dayScore(wx, t, s);
  const label = labelFor(today.score);
  const best = bestDay(wx, t, t + 13);
  const now = Date.now() / 1000;
  const storm = wx.storms.find((st) => st.e > now && st.cm >= 5);
  const depth = wx.dep[t];
  const pow = powMeter(wx, t);

  return (
    <div className="glance">
      <div className="glance-top">
        <PowGauge value={pow.value} tier={pow.tier} />
        <div className="glance-right">
          <div className="small muted">Pow Meter · today <Info id="pow" /></div>
          <div className="glance-verdict" style={{ ['--lc' as any]: LABEL_COLORS[label] }}>
            <div className="glance-pill">
              <span className="glance-label">{label}</span>
              <span className="glance-score">{today.score.toFixed(1)}</span>
            </div>
            <Info id="verdict" />
          </div>
          {today.reasons.length > 0 && <div className="small muted">{today.reasons.slice(0, 3).map((r) => r.text).join(' · ')}</div>}
        </div>
      </div>

      <div className="glance-stats">
        <Stat k="New (72h)" v={s(w.past72)} info="new72" />
        <Stat k="Snowpack" v={depth != null && depth >= 10 ? `~${s(depth)}` : '—'} info="snowpack" />
        <Stat k="Next 3 days" info="next" v={s(w.next3)} sub={ranges?.[3] && `${snowStr(ranges[3].lo, units, { unit: false })}–${s(ranges[3].hi)}`} />
        <Stat k="Next 7 days" info="next" v={s(w.next7)} sub={ranges?.[7] && `${snowStr(ranges[7].lo, units, { unit: false })}–${s(ranges[7].hi)}`} />
      </div>

      <ul className="glance-lines">
        {storm && (
          <li>
            <Icon name="snow" />
            {storm.s < now ? <b>Snowing now</b> : <>Storm <b>{localTimeLabel(storm.s, wx.off)}</b></>} → {localTimeLabel(storm.e, wx.off)} · <b>{s(storm.cm)}</b>
          </li>
        )}
        {best && best.pow.value >= 25 ? (
          <li>
            <Icon name="star" />
            Best day: <b>{best.i === t ? 'today' : dayLabel(best.date, 'long')}</b> · Pow <b>{best.pow.value}</b> {best.pow.tier}
            {wx.fr[best.i] >= 2.5 && <> · ~{s(wx.fr[best.i])} fresh</>}
            <span className={'conf ' + confidenceFor(best.i - t)}> · {confidenceFor(best.i - t)} confidence</span>
            <Info id="best" />
          </li>
        ) : (
          <li><Icon name="sun" /> No standout powder days in the next two weeks.</li>
        )}
        {rainDays && rainDays.length > 0 && (
          <li className="warn"><Icon name="rain" /> Rain possible at the base: {rainDays.join(', ')}</li>
        )}
      </ul>
    </div>
  );
}

function Stat({ k, v, sub, info }: { k: string; v: string; sub?: string | false; info?: TermId }) {
  return (
    <div className="gstat">
      <div className="gstat-v">{v}</div>
      <div className="small muted">{k}{info && <> <Info id={info} /></>}</div>
      {sub && <div className="small muted">{sub}</div>}
    </div>
  );
}

/** Compact card shown when tapping a pin on the map. */
export function QuickCard({ resort, onClose }: { resort: Resort; onClose: () => void }) {
  const { wx, units, select, favorites, toggleFavorite } = useApp();
  const w = wx[resort.id];
  const fav = favorites.includes(resort.id);
  return (
    <div className="quick card" role="dialog" aria-label={`${resort.n} quick look`}>
      <div className="quick-head">
        <div>
          <div className="quick-name">{resort.n}</div>
          <div className="small muted">{resort.rn} · Summit {elevStr(resort.top, units)} <PassBadges id={resort.id} /></div>
        </div>
        <div className="panel-actions">
          <button className={'icon-btn' + (fav ? ' fav' : '')} onClick={() => toggleFavorite(resort.id)} aria-pressed={fav} title="Favorite"><Icon name="star" fill={fav} /></button>
          <button className="icon-btn" onClick={onClose} aria-label="Close"><Icon name="close" /></button>
        </div>
      </div>
      <OpenLine id={resort.id} />
      {w ? <Glance wx={w} /> : <div className="small muted">No forecast loaded yet. Open the full forecast to fetch it.</div>}
      <button className="btn full" onClick={() => { select(resort.id); onClose(); }}>Full forecast →</button>
    </div>
  );
}
