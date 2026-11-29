import { useMemo, useState } from 'react';
import { useApp } from '../state';
import { Icon } from './Icon';
import { windows } from '../lib/snow';
import { ResortCard } from './ResortCard';
import type { Resort } from '../lib/types';

type Sort = 'past72' | 'next7' | 'score' | 'name';

export function Board() {
  const { resorts, byId, wx, favorites } = useApp();
  const [sort, setSort] = useState<Sort>('next7');

  const metric = (r: Resort, k: Exclude<Sort, 'name'>) => {
    const w = wx[r.id];
    if (!w) return -1;
    const win = windows(w);
    return k === 'score' ? w.score[win.t] ?? 0 : win[k];
  };

  const favs = useMemo(() => {
    const list = favorites.map((id) => byId.get(id)).filter(Boolean) as Resort[];
    return sort === 'name' ? list.sort((a, b) => a.n.localeCompare(b.n)) : list.sort((a, b) => metric(b, sort) - metric(a, sort));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [favorites, byId, wx, sort]);

  const top = (k: 'past72' | 'next7') => resorts.filter((r) => wx[r.id]).sort((a, b) => metric(b, k) - metric(a, k)).slice(0, 8);

  return (
    <div className="page">
      <section>
        <div className="section-head">
          <h2>Your mountains</h2>
          {favs.length > 1 && (
            <label className="small">
              Sort{' '}
              <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
                <option value="next7">Next 7 days</option>
                <option value="past72">Past 72h</option>
                <option value="score">Today's conditions</option>
                <option value="name">Name</option>
              </select>
            </label>
          )}
        </div>
        {favs.length === 0 ? (
          <div className="empty card">
            <div className="empty-icon"><Icon name="star" size={28} /></div>
            <p>Star a mountain on the map, or from the lists below, to pin it here.</p>
          </div>
        ) : (
          <div className="grid">{favs.map((r) => <ResortCard key={r.id} r={r} />)}</div>
        )}
      </section>

      <section>
        <h2>Most snow coming · next 7 days</h2>
        <div className="grid">{top('next7').map((r) => <ResortCard key={r.id} r={r} />)}</div>
      </section>

      <section>
        <h2>Biggest dumps · past 72 hours</h2>
        <div className="grid">{top('past72').map((r) => <ResortCard key={r.id} r={r} />)}</div>
      </section>
    </div>
  );
}
