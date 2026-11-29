import { useState } from 'react';
import { useApp } from '../state';
import { Icon } from './Icon';
import type { Resort, ResortWx } from '../lib/types';
import { addDays, bestDay, todayIndex } from '../lib/snow';
import { passesFor, PASS_NAMES, type Pass } from '../lib/passes';
import { distStr } from '../lib/units';
import { Info } from './Help';

export function PassBadges({ id }: { id: string }) {
  const ps = passesFor(id);
  if (!ps.length) return null;
  return (
    <span className="passes">
      {ps.map((p: Pass) => <span key={p} className={'pass ' + p} title={`On the ${PASS_NAMES[p]} pass (based on 2025–26 lists; check before buying)`}>{PASS_NAMES[p]}</span>)}
    </span>
  );
}

const enc = encodeURIComponent;

export function TripLinks({ resort, wx }: { resort: Resort; wx: ResortWx | undefined }) {
  const { airports, units } = useApp();
  const t = wx ? todayIndex(wx) : 0;
  const best = wx ? bestDay(wx, t + 1, t + 13) : null;
  const base = best && wx ? addDays(wx.d0, best.i) : new Date(Date.now() + 7 * 864e5).toISOString().slice(0, 10);
  const [arrive, setArrive] = useState(addDays(base, -1));
  const [leave, setLeave] = useState(addDays(base, 2));
  const aps = airports?.[resort.id] ?? [];
  const where = `${resort.n}, ${resort.rn}`;
  const ap = aps[0]?.[0];

  const links = [
    ap && { label: `Flights to ${aps.map((a) => a[0]).join(' / ')}`, href: `https://www.google.com/travel/flights?q=${enc(`Flights to ${aps[aps.length - 1][0]} on ${arrive} through ${leave}`)}` },
    { label: 'Lodging (Booking)', href: `https://www.booking.com/searchresults.html?ss=${enc(where)}&checkin=${arrive}&checkout=${leave}&group_adults=2` },
    { label: 'Lodging (Airbnb)', href: `https://www.airbnb.com/s/${enc(where)}/homes?checkin=${arrive}&checkout=${leave}` },
    { label: 'Lift tickets', href: resort.web ?? `https://www.google.com/search?q=${enc(resort.n + ' lift tickets')}` },
    { label: 'Ski rentals', href: `https://www.google.com/search?q=${enc(resort.n + ' ski rentals')}` },
    ap && { label: `Drive from ${ap}`, href: `https://www.google.com/maps/dir/?api=1&origin=${enc(ap + ' airport')}&destination=${resort.lat},${resort.lon}` },
  ].filter(Boolean) as { label: string; href: string }[];

  return (
    <section>
      <h3>Plan a trip here <Info id="trip" /></h3>
      <div className="trip-meta small">
        <PassBadges id={resort.id} />
        {aps.map(([code, name, km]) => (
          <span key={code} className="airport" title={name}><Icon name="plane" size={14} /> <b>{code}</b> {distStr(km, units)}</span>
        ))}
      </div>
      <div className="row small trip-dates">
        <label>Arrive <input type="date" value={arrive} onChange={(e) => { setArrive(e.target.value); if (e.target.value >= leave) setLeave(addDays(e.target.value, 1)); }} /></label>
        <label>Leave <input type="date" value={leave} min={addDays(arrive, 1)} onChange={(e) => setLeave(e.target.value)} /></label>
      </div>
      {best && <p className="small muted">Dates default to around the best upcoming day.</p>}
      <div className="trip-links">
        {links.map((l) => <a key={l.label} href={l.href} target="_blank" rel="noreferrer" className="trip-link">{l.label} <Icon name="ext" size={13} /></a>)}
      </div>
    </section>
  );
}
