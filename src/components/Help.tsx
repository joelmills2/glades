import { useEffect, useRef, useState } from 'react';
import { useApp } from '../state';
import { Icon } from './Icon';
import { GLOSSARY, type TermId } from '../lib/glossary';
import { POW_TIERS } from '../lib/snow';
import { LABEL_COLORS, SNOW_STOPS, snowColor } from '../lib/colors';
import { snowStr } from '../lib/units';

/** Small ⓘ that explains a metric on hover/tap, with a link into the Guide. */
export function Info({ id }: { id: TermId }) {
  const { openHelp } = useApp();
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const ref = useRef<HTMLSpanElement>(null);
  const show = () => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const w = Math.min(280, innerWidth - 16);
    const below = r.bottom + 180 < innerHeight;
    setPos({ top: below ? r.bottom + 6 : Math.max(8, r.top - 186), left: Math.min(Math.max(8, r.left + r.width / 2 - w / 2), innerWidth - w - 8) });
  };
  useEffect(() => {
    if (!pos) return;
    const close = (e: Event) => { if (!ref.current?.contains(e.target as Node)) setPos(null); };
    document.addEventListener('mousedown', close);
    document.addEventListener('scroll', close, true);
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('scroll', close, true); };
  }, [pos]);
  const t = GLOSSARY[id];
  return (
    <span className="info" ref={ref} onMouseEnter={show} onMouseLeave={() => setPos(null)}>
      <button type="button" className="info-btn" aria-label={`What is ${t.title}?`} aria-expanded={!!pos}
        onClick={(e) => { e.stopPropagation(); show(); }}>i</button>
      {pos && (
        <span className="info-pop" role="tooltip" style={{ top: pos.top, left: pos.left }} onClick={(e) => e.stopPropagation()}>
          <b>{t.title}</b>
          <span>{t.text}</span>
          <button type="button" className="link small" onClick={() => { setPos(null); openHelp(id); }}>Open the guide →</button>
        </span>
      )}
    </span>
  );
}

const ORDER: { head: string; ids: TermId[] }[] = [
  { head: 'The quick read', ids: ['pow', 'verdict', 'best'] },
  { head: 'Snow numbers', ids: ['new72', 'next', 'snowpack', 'strip', 'storms'] },
  { head: 'Charts', ids: ['timeline', 'odds', 'snowlevel'] },
  { head: 'Planning', ids: ['map', 'planner', 'history', 'trip'] },
  { head: 'Data', ids: ['open', 'calib'] },
];

export function HelpModal() {
  const { help, openHelp, units } = useApp();
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!help) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && openHelp(null);
    addEventListener('keydown', onKey);
    if (help !== 'top') document.getElementById('help-' + help)?.scrollIntoView({ block: 'start' });
    return () => removeEventListener('keydown', onKey);
  }, [help, openHelp]);
  if (!help) return null;

  return (
    <div className="modal-back" onClick={() => openHelp(null)}>
      <div className="modal" role="dialog" aria-modal="true" aria-label="How to read Glades" onClick={(e) => e.stopPropagation()}>
        <header className="modal-head">
          <h2>How to read Glades</h2>
          <button className="icon-btn" onClick={() => openHelp(null)} aria-label="Close"><Icon name="close" /></button>
        </header>
        <div className="modal-body" ref={body}>
          <p className="lede">
            Every snow number comes from weather models, not resort reports. Glades converts rain and snow amounts into snow depth using the temperature, so cold storms make fluffier, deeper snow. Totals are for the whole window shown unless it says "per day".
          </p>
          {ORDER.map((sec) => (
            <section key={sec.head}>
              <h3 className="modal-sec">{sec.head}</h3>
              {sec.ids.map((id) => (
                <div key={id} id={'help-' + id} className={'term' + (help === id ? ' hl' : '')}>
                  <h4>{GLOSSARY[id].title}</h4>
                  <p>{GLOSSARY[id].text}</p>
                  {id === 'pow' && (
                    <div className="tier-list">
                      {[...POW_TIERS].reverse().map((t, k, arr) => (
                        <span key={t.name} className="tier">
                          <i style={{ background: snowColor(Math.max(1, (t.min + 5) * 0.8)) }} />
                          {t.name} <span className="muted">{t.min}{k < arr.length - 1 ? `–${arr[k + 1].min - 1}` : '+'}</span>
                        </span>
                      ))}
                    </div>
                  )}
                  {id === 'verdict' && (
                    <div className="tier-list">
                      {(['Sketchy', 'Firm', 'Decent', 'Fresh', 'Deep'] as const).map((l, k) => (
                        <span key={l} className="tier"><i style={{ background: LABEL_COLORS[l] }} />{l} <span className="muted">{['<1.5', '1.5–4', '4–6', '6–8', '8+'][k]}</span></span>
                      ))}
                    </div>
                  )}
                  {id === 'map' && (
                    <div className="tier-list">
                      {SNOW_STOPS.slice(1).map(([cm, c]) => (
                        <span key={cm} className="tier"><i style={{ background: c }} />{snowStr(cm, units)}</span>
                      ))}
                    </div>
                  )}
                </div>
              ))}
            </section>
          ))}
          <p className="small muted">
            Data: OpenSkiMap and OpenStreetMap contributors, Open-Meteo, Environment and Climate Change Canada, NOAA NOHRSC and OurAirports.
          </p>
        </div>
      </div>
    </div>
  );
}
