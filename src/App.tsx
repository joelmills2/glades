import { AppProvider, useApp, type Theme, type View } from './state';
import { MapView } from './components/MapView';
import { Board } from './components/Board';
import { Planner } from './components/Planner';
import { ResortPanel } from './components/ResortPanel';
import { Snowfall } from './components/Snowfall';
import { HelpModal } from './components/Help';
import { Icon } from './components/Icon';

const VIEWS: { id: View; label: string; icon: 'map' | 'board' | 'plan' }[] = [
  { id: 'map', label: 'Map', icon: 'map' },
  { id: 'board', label: 'Board', icon: 'board' },
  { id: 'plan', label: 'Plan a trip', icon: 'plan' },
];

const THEMES: { id: Theme; label: string }[] = [
  { id: 'bluebird', label: 'Bluebird' },
  { id: 'storm', label: 'Storm Night' },
  { id: 'topo', label: 'Trail Map' },
];

function Logo() {
  return (
    <svg viewBox="0 0 32 32" width="28" height="28" aria-hidden>
      <path d="M16 3 L24 15 H20 L27 25 H5 L12 15 H8 Z" fill="var(--tree)" />
      <path d="M16 3 L20.5 9.8 Q18 11 16 9.6 Q14 11 11.5 9.8 Z" fill="var(--snowcap)" />
      <path d="M12.6 15.2 Q16 17.4 19.4 15.2 L21 17.6 Q16 20 11 17.6 Z" fill="var(--snowcap)" />
      <rect x="14.5" y="25" width="3" height="4" rx="1" fill="var(--trunk)" />
    </svg>
  );
}

function Shell() {
  const { view, setView, selected, select, units, setUnits, theme, setTheme, loading, error, openHelp } = useApp();
  return (
    <div className={'app view-' + view + (selected ? ' has-panel' : '')}>
      {theme === 'storm' && <Snowfall />}
      <header className="topbar">
        <button className="brand" onClick={() => { setView('map'); select(null); }}>
          <Logo />
          <span>Glades</span>
        </button>
        <nav className="tabs" aria-label="Views">
          {VIEWS.map((v) => (
            <button key={v.id} className={view === v.id ? 'on' : ''} aria-current={view === v.id} onClick={() => setView(v.id)}>
              <span className="tab-icon"><Icon name={v.icon} /></span>
              <span className="tab-label">{v.label}</span>
            </button>
          ))}
        </nav>
        <div className="prefs">
          <button className="guide-btn" onClick={() => openHelp('top')} title="What do these numbers mean?">?<span className="guide-label"> Guide</span></button>
          <select value={theme} onChange={(e) => setTheme(e.target.value as Theme)} aria-label="Theme">
            {THEMES.map((t) => <option key={t.id} value={t.id}>{t.label}</option>)}
          </select>
          <button className="units" onClick={() => setUnits(units === 'imperial' ? 'metric' : 'imperial')} title="Switch units">
            {units === 'imperial' ? 'in · °F' : 'cm · °C'}
          </button>
        </div>
      </header>

      <main className="main">
        {error && <div className="banner warn">Couldn't load data: {error}</div>}
        {loading && <div className="banner">Loading ski areas…</div>}
        {view === 'map' && <MapView />}
        {view === 'board' && <Board />}
        {view === 'plan' && <Planner />}
        {selected && <ResortPanel key={selected} id={selected} />}
      </main>
      <HelpModal />
    </div>
  );
}

export default function App() {
  return (
    <AppProvider>
      <Shell />
    </AppProvider>
  );
}
