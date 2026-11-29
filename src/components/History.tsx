import { useApp } from '../state';
import { topWeeks, weekIndex, weekLabel } from '../lib/climate';
import { snowColor } from '../lib/colors';
import { snowStr } from '../lib/units';
import { Info } from './Help';

/** "Best weeks to go": 10-winter average snowfall for each week of the season. */
export function BestWeeks({ id }: { id: string }) {
  const { climate, units } = useApp();
  const c = climate?.c[id];
  if (!climate) return null;
  if (!c) {
    return (
      <section>
        <h3>Best weeks to go <Info id="history" /></h3>
        <p className="small muted">History for this mountain isn't downloaded yet. It's only built for major resorts, and the download is still in progress.</p>
      </section>
    );
  }
  const max = Math.max(...c.w.map((w) => w[0]), 1);
  const top = topWeeks(c, 3);
  const topSet = new Set(top.map((x) => x.k));
  const now = weekIndex(new Date().toISOString().slice(0, 10));
  return (
    <section>
      <h3>Best weeks to go <Info id="history" /></h3>
      <p className="small">
        Typically snowiest: {top.map((x, i) => (
          <span key={x.k}>{i > 0 && ', '}<b>{weekLabel(x.k)}</b> <span className="muted">(~{snowStr(x.snow, units)}/wk, {x.pow}% pow)</span></span>
        ))}
      </p>
      <div className="weeks" role="img" aria-label="Average snowfall by week, November to April">
        {c.w.map(([cm, pow], k) => (
          <div key={k} className={'wk' + (topSet.has(k) ? ' top' : '') + (k === now ? ' now' : '')}
            title={`${weekLabel(k)}: ~${snowStr(cm, units)} per week on average · ${pow}% of winters had a 15 cm+ day`}>
            <div style={{ height: `${Math.max(3, (cm / max) * 100)}%`, background: snowColor(cm) }} />
          </div>
        ))}
      </div>
      <div className="weeks-axis small muted"><span>Nov</span><span>Dec</span><span>Jan</span><span>Feb</span><span>Mar</span><span>Apr</span></div>
      <p className="small muted">
        Average Nov–Apr: ~{snowStr(c.tot, units)} over {c.yrs} winters
        {c.src === 'station'
          ? ` (from precipitation measured at the ${c.st?.n} snow station)`
          : ' (modeled, so the total can be well off; the pattern of weeks is more reliable)'}
        . Outlined weeks are the best; the underline marks this week.
      </p>
    </section>
  );
}
