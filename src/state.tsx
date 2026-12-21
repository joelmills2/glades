import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { Calib, Climate, Resort, ResortWx, Slr, Status, Summary, Units } from './lib/types';
import { applyCalib, applySlr, pointOf } from './lib/resorts';
import { fetchHourly } from './lib/openmeteo';
import { processHourly, scoreAll } from './lib/snow';

export type View = 'map' | 'board' | 'plan';
export type Theme = 'bluebird' | 'storm' | 'topo';
export type Timeframe = 'pow' | 'past72' | 'next3' | 'next7' | 'next14';

export const TIMEFRAMES: { id: Timeframe; label: string }[] = [
  { id: 'pow', label: 'Pow today' },
  { id: 'past72', label: 'Past 72h' },
  { id: 'next3', label: 'Next 3d' },
  { id: 'next7', label: 'Next 7d' },
  { id: 'next14', label: 'Next 14d' },
];

function load<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem('glades.' + key);
    return v ? (JSON.parse(v) as T) : fallback;
  } catch {
    return fallback;
  }
}
function save(key: string, v: unknown) {
  try { localStorage.setItem('glades.' + key, JSON.stringify(v)); } catch { /* private mode */ }
}

interface Ctx {
  resorts: Resort[];
  byId: Map<string, Resort>;
  wx: Record<string, ResortWx>;
  generated: number | null;
  fullAt: number | null;
  loading: boolean;
  error: string | null;
  units: Units; setUnits: (u: Units) => void;
  theme: Theme; setTheme: (t: Theme) => void;
  view: View; setView: (v: View) => void;
  timeframe: Timeframe; setTimeframe: (t: Timeframe) => void;
  showAll: boolean; setShowAll: (v: boolean) => void;
  favorites: string[]; toggleFavorite: (id: string) => void;
  selected: string | null; select: (id: string | null) => void;
  me: { lat: number; lon: number } | null; locate: () => Promise<{ lat: number; lon: number } | null>;
  refresh: (ids: string[]) => Promise<void>;
  refreshing: boolean;
  updateWx: (id: string, w: ResortWx) => void;
  help: string | null; openHelp: (id: string | null) => void;
  airports: Record<string, [string, string, number][]> | null;
  climate: Climate | null;
  status: Status | null; // how much of each mountain is open (some resorts)
}

const AppCtx = createContext<Ctx | null>(null);
export const useApp = () => {
  const c = useContext(AppCtx);
  if (!c) throw new Error('useApp outside provider');
  return c;
};

function parseHash(): { view: View; selected: string | null } {
  const h = location.hash.replace(/^#\/?/, '');
  const [a, b] = h.split('/');
  if (a === 'r' && b) return { view: (load<View>('view', 'map')), selected: decodeURIComponent(b) };
  if (a === 'board' || a === 'plan' || a === 'map') return { view: a, selected: null };
  return { view: 'map', selected: null };
}

export function AppProvider({ children }: { children: ReactNode }) {
  const [resorts, setResorts] = useState<Resort[]>([]);
  const [wx, setWx] = useState<Record<string, ResortWx>>({});
  const [generated, setGenerated] = useState<number | null>(null);
  const [fullAt, setFullAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [units, setUnitsS] = useState<Units>(() => load('units', 'imperial'));
  const [theme, setThemeS] = useState<Theme>(() => load('theme', matchMedia('(prefers-color-scheme: dark)').matches ? 'storm' : 'bluebird'));
  const initial = useMemo(parseHash, []);
  const [view, setViewS] = useState<View>(initial.view);
  const [selected, setSelected] = useState<string | null>(initial.selected);
  const [timeframe, setTimeframeS] = useState<Timeframe>(() => load('timeframe', 'past72'));
  const [favorites, setFavorites] = useState<string[]>(() => load('favorites', []));
  const [showAll, setShowAllS] = useState<boolean>(() => load('showAll', false));
  const [me, setMe] = useState<{ lat: number; lon: number } | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [help, openHelp] = useState<string | null>(null);
  const [airports, setAirports] = useState<Ctx['airports']>(null);
  const [climate, setClimate] = useState<Climate | null>(null);
  const [status, setStatus] = useState<Status | null>(null);
  const loadStatus = useCallback(() => {
    fetch(`${import.meta.env.BASE_URL}data/status.json`, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).then((s) => s && setStatus(s)).catch(() => {});
  }, []);

  // The summary is rebuilt every few hours in CI. Load it, and reload it when a long-open tab comes back.
  const loadedAt = useRef(0);
  const genRef = useRef(0);
  const loadSummary = useCallback(async () => {
    const base = import.meta.env.BASE_URL;
    const sum: Summary | null = await fetch(`${base}data/summary.json`, { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : null)).catch(() => null);
    loadedAt.current = Date.now();
    if (!sum) return;
    for (const w of Object.values(sum.wx)) w.score = scoreAll(w);
    if (genRef.current && sum.generated <= genRef.current) return; // nothing newer
    genRef.current = sum.generated;
    setWx((cur) => ({ ...cur, ...sum.wx }));
    setGenerated(sum.generated);
    setFullAt(sum.full ?? sum.generated);
  }, []);

  useEffect(() => {
    const base = import.meta.env.BASE_URL;
    Promise.all([
      fetch(`${base}data/resorts.json`, { cache: 'no-cache' }).then((r) => r.json()),
      fetch(`${base}data/calib.json`, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      fetch(`${base}data/slr.json`, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).catch(() => null),
      loadSummary(),
    ])
      .then(([rs, calib, slr]: [Resort[], Calib | null, Slr | null, void]) => setResorts(applySlr(applyCalib(rs, calib), slr)))
      .catch((e) => setError(String(e)))
      .finally(() => setLoading(false));
    // extras load after the essentials
    fetch(`${base}data/airports.json`, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).then(setAirports).catch(() => {});
    fetch(`${base}data/climate.json`, { cache: 'no-cache' }).then((r) => (r.ok ? r.json() : null)).then(setClimate).catch(() => {});
    loadStatus();
    const onVisible = () => {
      if (document.visibilityState === 'visible' && Date.now() - loadedAt.current > 30 * 60_000) { loadSummary(); loadStatus(); }
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [loadSummary, loadStatus]);

  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);

  // follow links like #/plan or #/r/alta pasted or clicked while the app is open
  useEffect(() => {
    const onHash = () => {
      const p = parseHash();
      setSelected(p.selected);
      if (!p.selected) setViewS(p.view);
    };
    addEventListener('hashchange', onHash);
    return () => removeEventListener('hashchange', onHash);
  }, []);

  // keep the URL hash in sync so resort links can be shared
  useEffect(() => {
    const h = selected ? `#/r/${encodeURIComponent(selected)}` : `#/${view}`;
    if (location.hash !== h) history.replaceState(null, '', h);
  }, [view, selected]);

  const byId = useMemo(() => new Map(resorts.map((r) => [r.id, r])), [resorts]);

  const setUnits = (u: Units) => { setUnitsS(u); save('units', u); };
  const setTheme = (t: Theme) => { setThemeS(t); save('theme', t); };
  const setView = (v: View) => { setViewS(v); save('view', v); };
  const setTimeframe = (t: Timeframe) => { setTimeframeS(t); save('timeframe', t); };
  const setShowAll = (v: boolean) => { setShowAllS(v); save('showAll', v); };
  const toggleFavorite = (id: string) =>
    setFavorites((f) => {
      const n = f.includes(id) ? f.filter((x) => x !== id) : [...f, id];
      save('favorites', n);
      return n;
    });

  const locate = useCallback(
    () =>
      new Promise<{ lat: number; lon: number } | null>((resolve) => {
        if (!navigator.geolocation) return resolve(null);
        navigator.geolocation.getCurrentPosition(
          (p) => { const v = { lat: p.coords.latitude, lon: p.coords.longitude }; setMe(v); resolve(v); },
          () => resolve(null),
          { timeout: 10000, maximumAge: 600000 },
        );
      }),
    [],
  );

  const updateWx = useCallback((id: string, w: ResortWx) => setWx((cur) => ({ ...cur, [id]: w })), []);

  const refresh = useCallback(
    async (ids: string[]) => {
      setRefreshing(true);
      try {
        const list = ids.map((id) => byId.get(id)).filter(Boolean) as Resort[];
        for (let i = 0; i < list.length; i += 40) {
          const b = list.slice(i, i + 40);
          const res = await fetchHourly(b.map((r) => pointOf(r)));
          const upd: Record<string, ResortWx> = {};
          res.forEach((x, j) => { upd[b[j].id] = processHourly(x.hourly, x.off); });
          setWx((cur) => ({ ...cur, ...upd }));
        }
      } finally {
        setRefreshing(false);
      }
    },
    [byId],
  );

  // If the scheduled summary is more than 2 hours old (or missing), pull live forecasts for favorites.
  const autoRefreshed = useRef(false);
  useEffect(() => {
    if (loading || !resorts.length || autoRefreshed.current) return;
    autoRefreshed.current = true;
    const stale = !generated || Date.now() / 1000 - generated > 2 * 3600;
    if (stale && favorites.length) refresh(favorites.slice(0, 80)).catch(() => {});
  }, [loading, resorts, generated, favorites, refresh]);

  const value: Ctx = {
    resorts, byId, wx, generated, fullAt, loading, error,
    units, setUnits, theme, setTheme, view, setView, timeframe, setTimeframe, showAll, setShowAll,
    favorites, toggleFavorite, selected, select: setSelected, me, locate, refresh, refreshing, updateWx, help, openHelp, airports, climate, status,
  };
  return <AppCtx.Provider value={value}>{children}</AppCtx.Provider>;
}
