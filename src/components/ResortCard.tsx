import { useApp } from '../state';
import type { Resort } from '../lib/types';
import { addDays, powMeter, windows } from '../lib/snow';
import { PowBar } from './PowMeter';
import { Icon } from './Icon';
import { PassBadges } from './TripLinks';
import { OpenLine } from './OpenStatus';
import { snowColor } from '../lib/colors';
import { dayLabel, localTimeLabel, snowStr } from '../lib/units';

export function ResortCard({ r, extra }: { r: Resort; extra?: React.ReactNode }) {
  const { wx: all, units, select, favorites, toggleFavorite } = useApp();
  const wx = all[r.id];
  const fav = favorites.includes(r.id);
  if (!wx) {
    return (
      <div className="rcard card">
        <div className="rcard-head"><button className="link" onClick={() => select(r.id)}>{r.n}</button></div>
        <div className="small muted">No data yet — open to load.</div>
      </div>
    );
  }
  const w = windows(wx);
  const t = w.t;
  const pow = powMeter(wx, t);
  const now = Date.now() / 1000;
  const nextStorm = wx.storms.find((s) => s.e > now && s.cm >= 5);
  const spark = Array.from({ length: 21 }, (_, k) => t - 7 + k).filter((i) => i >= 0 && i < wx.snow.length);
  const max = Math.max(10, ...spark.map((i) => wx.snow[i]));

  return (
    <div className="rcard card" onClick={() => select(r.id)} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && select(r.id)}>
      <div className="rcard-head">
        <div>
          <div className="rcard-name">{r.n}</div>
          <div className="small muted">{r.rn} <PassBadges id={r.id} /></div>
        </div>
        <button className={'icon-btn' + (fav ? ' fav' : '')} onClick={(e) => { e.stopPropagation(); toggleFavorite(r.id); }} aria-pressed={fav} title="Favorite"><Icon name="star" fill={fav} /></button>
      </div>
      <div className="rcard-stats">
        <div><div className="small muted">Past 72h</div><b>{snowStr(w.past72, units)}</b></div>
        <div><div className="small muted">Next 7d</div><b>{snowStr(w.next7, units)}</b></div>
        <div><div className="small muted">Pow today</div><b>{pow.value}</b> <span className="small muted">{pow.tier}</span></div>
      </div>
      <PowBar value={pow.value} />
      <OpenLine id={r.id} />
      <div className="spark" aria-hidden>
        {spark.map((i) => (
          <div key={i} className={'sb' + (i === t ? ' today' : '') + (i < t ? ' past' : '')} title={`${dayLabel(addDays(wx.d0, i))}: ${snowStr(wx.snow[i], units)}`}>
            <div style={{ height: `${Math.max(2, (wx.snow[i] / max) * 100)}%`, background: i < t ? undefined : snowColor(wx.snow[i]) }} />
          </div>
        ))}
      </div>
      {nextStorm && (
        <div className="storm-callout small">
          <Icon name="snow" size={14} /> {nextStorm.s < now ? 'Snowing now' : `Storm ${localTimeLabel(nextStorm.s, wx.off)}`} · <b>{snowStr(nextStorm.cm, units)}</b>
        </div>
      )}
      {extra}
    </div>
  );
}
