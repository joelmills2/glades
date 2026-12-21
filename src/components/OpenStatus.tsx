import { useApp } from '../state';
import type { StatusEntry } from '../lib/types';
import { ago } from '../lib/units';
import { Info } from './Help';

const DIFF = [
  { k: 'green', label: 'Green', title: 'Easiest' },
  { k: 'blue', label: 'Blue', title: 'Intermediate' },
  { k: 'black', label: 'Black', title: 'Advanced' },
  { k: 'dbl', label: 'Double', title: 'Expert' },
];

const pctOpen = (s: StatusEntry) => (s.rt ? Math.round((s.ro / s.rt) * 100) : 0);
/** Older than a day: the resort's feed has gone quiet, so don't present it as current. */
const isStale = (s: StatusEntry) => Date.now() / 1000 - s.t > 24 * 3600;
const isClosed = (s: StatusEntry) => s.ro === 0 && s.lo === 0;

/** One-line summary for cards and the map quick look. */
export function OpenLine({ id }: { id: string }) {
  const { status } = useApp();
  const s = status?.s[id];
  if (!s || isStale(s)) return null;
  return (
    <div className={'open-line small' + (isClosed(s) ? ' closed' : '')}>
      <span className="open-dot" aria-hidden />
      {isClosed(s)
        ? 'Not open right now'
        : <><b>{pctOpen(s)}% open</b> · {s.ro}/{s.rt} runs · {s.lo}/{s.lt} lifts</>}
    </div>
  );
}

/** The resort panel's section: how much of the mountain is open, by difficulty. */
export function OpenStatus({ id }: { id: string }) {
  const { status } = useApp();
  const s = status?.s[id];
  if (!s) return null;
  const pc = pctOpen(s);
  const closed = isClosed(s);
  return (
    <section className="open-status">
      <h3>Open now <Info id="open" /></h3>
      {isStale(s) ? (
        <p className="small muted">The resort's status feed hasn't updated since {ago(s.t)}. Check the official lift report.</p>
      ) : (
        <>
          <div className="open-top">
            <div className={'open-big' + (closed ? ' closed' : '')}>
              {closed ? 'Closed' : <>{pc}<span>%</span></>}
              <div className="small muted">{closed ? 'nothing running right now' : 'of runs open'}</div>
            </div>
            <div className="open-nums small">
              <div><b>{s.ro}</b> of {s.rt} runs</div>
              <div><b>{s.lo}</b> of {s.lt} lifts running or scheduled</div>
              {s.ao != null && s.ao > 0 && s.at ? <div><b>{s.ao.toLocaleString()}</b> of {s.at.toLocaleString()} acres</div> : null}
            </div>
          </div>
          {s.d && (
            <div className="open-diff" aria-label="Runs open by difficulty">
              {s.d.map(([o, t], i) => t > 0 && (
                <div key={i} className="od" title={`${DIFF[i].title}: ${o} of ${t} runs open`}>
                  <span className={'diff-ico ' + DIFF[i].k} aria-hidden />
                  <span className="od-bar"><span style={{ width: `${(o / t) * 100}%` }} /></span>
                  <span className="small">{o}/{t}</span>
                </div>
              ))}
            </div>
          )}
          <p className="small muted">
            {s.of ? `Counts are for ${s.of}. ` : ''}From the resort's own status feed, read {ago(s.t)}
            {s.rep ? `; resort report updated ${ago(s.rep)}` : ''}.
          </p>
        </>
      )}
    </section>
  );
}
