import { useEffect, useMemo, useRef, useState } from 'react';
import maplibregl, { type GeoJSONSource, type Map as MLMap } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { TIMEFRAMES, useApp, type Theme } from '../state';
import { powMeter, todayIndex, windows } from '../lib/snow';
import { SNOW_STOPS } from '../lib/colors';
import { snowVal, snowUnit, ago } from '../lib/units';
import { depthTileUrl, fetchForecastTimes, forecastLegendUrl, forecastTileUrl, type ForecastTimes } from '../lib/overlays';
import { SearchBox } from './SearchBox';
import { Info } from './Help';
import { Icon } from './Icon';
import { QuickCard } from './Glance';
import { isMajor } from '../lib/resorts';

const STYLES: Record<Theme, string> = {
  bluebird: 'https://tiles.openfreemap.org/styles/positron',
  storm: 'https://tiles.openfreemap.org/styles/dark',
  topo: 'https://tiles.openfreemap.org/styles/liberty',
};
const HILLSHADE: Record<Theme, { shadow: string; highlight: string; accent: string; exaggeration: number }> = {
  bluebird: { shadow: '#5b6f8a', highlight: '#ffffff', accent: '#8aa0bd', exaggeration: 0.45 },
  storm: { shadow: '#000000', highlight: '#5d6f8f', accent: '#1a2233', exaggeration: 0.5 },
  topo: { shadow: '#6b5a44', highlight: '#fffdf5', accent: '#9a8b70', exaggeration: 0.5 },
};

type Overlay = 'none' | 'forecast' | 'depth';

const colorExpr = (prop: string): any => ['interpolate', ['linear'], ['get', prop], ...SNOW_STOPS.flat()];

export function MapView() {
  const { resorts, wx, timeframe, setTimeframe, units, theme, select, selected, byId, refresh, refreshing, favorites, generated, fullAt, locate, showAll, setShowAll } = useApp();
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MLMap | null>(null);
  const [ready, setReady] = useState(0);
  const [overlay, setOverlay] = useState<Overlay>('none');
  const [fc, setFc] = useState<ForecastTimes | null>(null);
  const [fcIdx, setFcIdx] = useState(0);
  const [fcErr, setFcErr] = useState<string | null>(null);
  const [quick, setQuick] = useState<string | null>(null);
  const focus = selected ?? quick; // highlighted pin
  const selectedRef = useRef(selected);
  selectedRef.current = selected;
  const majorCount = useMemo(() => resorts.filter(isMajor).length, [resorts]);

  // Features carry snow (cm) for the chosen timeframe plus a display-unit value for labels
  const geojson = useMemo(() => {
    const keep = new Set([...favorites, ...(focus ? [focus] : [])]);
    const features = resorts.filter((r) => showAll || isMajor(r) || keep.has(r.id)).map((r) => {
      const w = wx[r.id];
      const isPow = timeframe === 'pow';
      // pow (0-100) is drawn on the snow color scale with 100 ≈ 80 cm
      const raw = !w ? -1 : isPow ? powMeter(w, todayIndex(w)).value : windows(w)[timeframe];
      const v = raw < 0 ? -1 : isPow ? raw * 0.8 : raw;
      const dv = raw < 0 ? -1 : isPow ? raw : Math.round(snowVal(raw, units));
      return {
        type: 'Feature' as const,
        geometry: { type: 'Point' as const, coordinates: [r.lon, r.lat] },
        properties: { id: r.id, name: r.n, km: r.km, v: Math.max(v, 0), dv, has: v >= 0 ? 1 : 0 },
      };
    });
    return { type: 'FeatureCollection' as const, features };
  }, [resorts, wx, timeframe, units, showAll, favorites, focus]);

  // Create map once
  useEffect(() => {
    if (!el.current) return;
    const map = new maplibregl.Map({
      container: el.current,
      style: STYLES[theme],
      center: [-110, 45],
      zoom: 3.2,
      attributionControl: { compact: true, customAttribution: 'Ski areas © <a href="https://openskimap.org">OpenSkiMap</a> / OpenStreetMap contributors · Weather <a href="https://open-meteo.com">Open-Meteo</a>' },
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');
    map.on('style.load', () => setReady((n) => n + 1));
    map.on('click', 'points', (e) => {
      const id = e.features?.[0]?.properties?.id;
      if (!id) return;
      // with the full panel open, switch it; otherwise show the quick-look card
      if (selectedRef.current) select(id);
      else setQuick(id);
    });
    map.on('click', 'clusters', async (e) => {
      const f = e.features?.[0];
      if (!f) return;
      const src = map.getSource('resorts') as GeoJSONSource;
      const z = await src.getClusterExpansionZoom(f.properties!.cluster_id);
      map.easeTo({ center: (f.geometry as any).coordinates, zoom: z + 0.3 });
    });
    for (const l of ['points', 'clusters']) {
      map.on('mouseenter', l, () => (map.getCanvas().style.cursor = 'pointer'));
      map.on('mouseleave', l, () => (map.getCanvas().style.cursor = ''));
    }

    mapRef.current = map;
    return () => map.remove();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Theme switch → swap base style (layers are re-added on style.load)
  const firstTheme = useRef(theme);
  useEffect(() => {
    if (theme === firstTheme.current) return;
    firstTheme.current = theme;
    mapRef.current?.setStyle(STYLES[theme], { diff: false });
  }, [theme]);

  // Add our sources/layers whenever a style finishes loading
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    const firstSymbol = map.getStyle().layers.find((l) => l.type === 'symbol')?.id;
    const hs = HILLSHADE[theme];
    if (!map.getSource('dem')) {
      map.addSource('dem', {
        type: 'raster-dem', encoding: 'terrarium', tileSize: 256, maxzoom: 13,
        tiles: ['https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png'],
        attribution: 'Terrain: Mapzen / AWS Open Data',
      });
      map.addLayer({
        id: 'hillshade', type: 'hillshade', source: 'dem',
        paint: { 'hillshade-shadow-color': hs.shadow, 'hillshade-highlight-color': hs.highlight, 'hillshade-accent-color': hs.accent, 'hillshade-exaggeration': hs.exaggeration },
      }, firstSymbol);
    }
    if (!map.getSource('resorts')) {
      map.addSource('resorts', {
        type: 'geojson', data: geojson as any, cluster: true, clusterRadius: 38, clusterMaxZoom: 6,
        clusterProperties: { maxv: ['max', ['get', 'v']], maxdv: ['max', ['get', 'dv']] },
      });
      const dark = theme === 'storm';
      map.addLayer({
        id: 'clusters', type: 'circle', source: 'resorts', filter: ['has', 'point_count'],
        paint: {
          'circle-color': colorExpr('maxv'),
          'circle-radius': ['step', ['get', 'point_count'], 14, 10, 17, 30, 21],
          'circle-stroke-width': 2, 'circle-stroke-color': dark ? '#0d1422' : '#ffffff', 'circle-opacity': 0.92,
        },
      });
      map.addLayer({
        id: 'cluster-label', type: 'symbol', source: 'resorts', filter: ['has', 'point_count'],
        layout: { 'text-field': ['case', ['>=', ['get', 'maxdv'], 0], ['to-string', ['get', 'maxdv']], '·'], 'text-font': ['Noto Sans Bold'], 'text-size': 12, 'text-allow-overlap': true },
        paint: { 'text-color': ['case', ['>', ['get', 'maxv'], 12], '#ffffff', '#16233a'] },
      });
      map.addLayer({
        id: 'points', type: 'circle', source: 'resorts', filter: ['!', ['has', 'point_count']],
        paint: {
          'circle-color': ['case', ['==', ['get', 'has'], 1], colorExpr('v'), '#c7ced8'],
          'circle-radius': ['interpolate', ['linear'], ['zoom'], 4, ['interpolate', ['linear'], ['get', 'km'], 0, 4, 100, 8], 10, ['interpolate', ['linear'], ['get', 'km'], 0, 7, 100, 13]],
          'circle-stroke-width': ['case', ['==', ['get', 'id'], focus ?? ''], 3.5, 1.6],
          'circle-stroke-color': ['case', ['==', ['get', 'id'], focus ?? ''], '#ff5b8a', dark ? '#0d1422' : '#ffffff'],
        },
      });
      map.addLayer({
        id: 'point-label', type: 'symbol', source: 'resorts', filter: ['!', ['has', 'point_count']], minzoom: 6.5,
        layout: {
          'text-field': ['format', ['get', 'name'], { 'font-scale': 0.85 }, '\n', {}, ['case', ['>=', ['get', 'dv'], 0], ['concat', ['to-string', ['get', 'dv']], timeframe === 'pow' ? '' : units === 'imperial' ? '″' : ' cm'], ''], { 'font-scale': 1.05 }],
          'text-font': ['Noto Sans Bold'], 'text-offset': [0, 1.1], 'text-anchor': 'top', 'text-size': 12, 'text-max-width': 9,
        },
        paint: { 'text-color': dark ? '#e8f0ff' : '#14213a', 'text-halo-color': dark ? '#0d1422' : '#ffffff', 'text-halo-width': 1.6 },
      });

    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready]);

  // Push fresh data into the source
  useEffect(() => {
    const src = mapRef.current?.getSource('resorts') as GeoJSONSource | undefined;
    src?.setData(geojson as any);
  }, [geojson, ready]);

  // Selected-pin highlight & unit-aware labels
  useEffect(() => {
    const map = mapRef.current;
    if (!map?.getLayer('points')) return;
    const dark = theme === 'storm';
    map.setPaintProperty('points', 'circle-stroke-width', ['case', ['==', ['get', 'id'], focus ?? ''], 3.5, 1.6]);
    map.setPaintProperty('points', 'circle-stroke-color', ['case', ['==', ['get', 'id'], focus ?? ''], '#ff5b8a', dark ? '#0d1422' : '#ffffff']);
    map.setLayoutProperty('point-label', 'text-field', ['format', ['get', 'name'], { 'font-scale': 0.85 }, '\n', {}, ['case', ['>=', ['get', 'dv'], 0], ['concat', ['to-string', ['get', 'dv']], timeframe === 'pow' ? '' : units === 'imperial' ? '″' : ' cm'], ''], { 'font-scale': 1.05 }]);
  }, [focus, units, theme, ready, timeframe]);

  // Fly to a resort when it's selected from elsewhere
  useEffect(() => {
    const map = mapRef.current;
    const r = focus ? byId.get(focus) : null;
    if (!map || !r) return;
    const inView = map.getBounds().contains([r.lon, r.lat]);
    if (!inView || map.getZoom() < 6) map.flyTo({ center: [r.lon, r.lat], zoom: Math.max(map.getZoom(), 8), duration: 1200 });
  }, [focus, byId]);

  // Snow overlay
  useEffect(() => {
    if (overlay !== 'forecast' || fc) return;
    fetchForecastTimes()
      .then((t) => {
        setFc(t);
        const target = Date.now() + 72 * 3600e3;
        let best = 0;
        t.times.forEach((x, i) => { if (Math.abs(Date.parse(x) - target) < Math.abs(Date.parse(t.times[best]) - target)) best = i; });
        setFcIdx(best);
      })
      .catch((e) => setFcErr(String(e)));
  }, [overlay, fc]);

  const fcSteps = useMemo(() => {
    if (!fc) return [];
    const now = Date.now();
    // future steps only, thinned to ≥3h apart
    const out: number[] = [];
    let last = 0;
    fc.times.forEach((t, i) => {
      const ms = Date.parse(t);
      if (ms < now - 3600e3) return;
      if (ms - last >= 3 * 3600e3) { out.push(i); last = ms; }
    });
    return out;
  }, [fc]);

  useEffect(() => {
    const map = mapRef.current;
    if (!map || !ready) return;
    if (map.getLayer('snowmap')) map.removeLayer('snowmap');
    if (map.getSource('snowmap')) map.removeSource('snowmap');
    let url: string | null = null;
    if (overlay === 'depth') url = depthTileUrl;
    if (overlay === 'forecast' && fc) url = forecastTileUrl(fc.ref, fc.times[fcIdx]);
    if (!url) return;
    map.addSource('snowmap', {
      type: 'raster', tiles: [url], tileSize: 256,
      attribution: overlay === 'depth' ? 'Snow depth: NOAA NOHRSC' : 'Snowfall: Environment and Climate Change Canada (GDPS)',
    });
    map.addLayer({ id: 'snowmap', type: 'raster', source: 'snowmap', paint: { 'raster-opacity': overlay === 'depth' ? 0.75 : 0.6, 'raster-fade-duration': 0 } }, 'clusters');
  }, [overlay, fc, fcIdx, ready]);

  const onRefresh = () => {
    const map = mapRef.current;
    if (!map) return;
    const b = map.getBounds();
    const inView = resorts.filter((r) => (showAll || isMajor(r)) && b.contains([r.lon, r.lat])).sort((a, c) => c.km - a.km).slice(0, 60).map((r) => r.id);
    refresh([...new Set([...favorites, ...inView])]);
  };

  const onNearMe = async () => {
    const p = await locate();
    if (p) mapRef.current?.flyTo({ center: [p.lon, p.lat], zoom: 7 });
  };

  const fcTime = fc ? fc.times[fcIdx] : null;
  const fmtTime = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: 'short', hour: 'numeric' });

  return (
    <div className="map-wrap">
      <div ref={el} className="map" />

      <div className="map-top">
        <SearchBox onPick={(id) => (selected ? select(id) : setQuick(id))} />
        <div className="chips" role="tablist" aria-label="Snow timeframe">
          {TIMEFRAMES.map((t) => (
            <button key={t.id} role="tab" aria-selected={timeframe === t.id} className={'chip' + (timeframe === t.id ? ' on' : '')} onClick={() => setTimeframe(t.id)}>
              {t.label}
            </button>
          ))}
          <div className="seg size-toggle" title="Show only bigger mountains, or every ski area">
            <button className={!showAll ? 'on' : ''} onClick={() => setShowAll(false)}>Major ({majorCount})</button>
            <button className={showAll ? 'on' : ''} onClick={() => setShowAll(true)}>All ({resorts.length})</button>
          </div>
        </div>
      </div>

      {quick && !selected && byId.get(quick) && <QuickCard resort={byId.get(quick)!} onClose={() => setQuick(null)} />}

      <div className="map-side">
        <div className="card mini">
          <div className="mini-row">
            <button className="btn" onClick={onRefresh} disabled={refreshing} title="Fetch live data for the resorts in view and your favorites">
              {refreshing ? <span className="spin" /> : <Icon name="refresh" />} Refresh
            </button>
            <button className="btn ghost" onClick={onNearMe} title="Center on my location"><Icon name="locate" /> Near me</button>
          </div>
          {generated && (
            <div className="muted small">
              Updated {ago(generated)}
              {fullAt && generated - fullAt > 3600 && <> · smaller areas {ago(fullAt)}</>}
            </div>
          )}
        </div>

        <div className="card mini">
          <div className="label">Snow map</div>
          <div className="seg">
            {(['none', 'forecast', 'depth'] as Overlay[]).map((o) => (
              <button key={o} className={overlay === o ? 'on' : ''} onClick={() => setOverlay(o)}>
                {o === 'none' ? 'Off' : o === 'forecast' ? 'Forecast' : 'Depth (US)'}
              </button>
            ))}
          </div>
          {overlay === 'forecast' && (
            <div className="overlay-ctl">
              {fcErr && <div className="warn small">Couldn't load forecast map.</div>}
              {fc && fcTime && (
                <>
                  <div className="small">
                    Model snowfall from <b>{fmtTime(fc.ref)}</b> through <b>{fmtTime(fcTime)}</b>
                  </div>
                  <input
                    type="range" min={0} max={Math.max(0, fcSteps.length - 1)}
                    value={Math.max(0, fcSteps.indexOf(fcIdx))}
                    onChange={(e) => setFcIdx(fcSteps[+e.target.value])}
                    aria-label="Forecast time"
                  />
                  <details>
                    <summary className="small">Legend (cm)</summary>
                    <img src={forecastLegendUrl} alt="Snowfall legend in centimetres" className="legend-img" />
                  </details>
                </>
              )}
              {!fc && !fcErr && <div className="small muted">Loading model run…</div>}
            </div>
          )}
          {overlay === 'depth' && <div className="small muted">NOAA snow depth analysis (US only), updated daily.</div>}
        </div>
      </div>

      <div className="map-legend card mini">
        <div className="ramp" style={{ background: `linear-gradient(90deg, ${SNOW_STOPS.map(([, c]) => c).join(',')})` }} />
        <div className="ramp-labels small">
          {timeframe === 'pow'
            ? ['0', '25', '50', '75', '100'].map((x) => <span key={x}>{x}</span>)
            : <>
                {SNOW_STOPS.filter((_, i) => i % 2 === 0 || i === SNOW_STOPS.length - 1).map(([cm]) => (
                  <span key={cm}>{Math.round(snowVal(cm, units))}</span>
                ))}
                <span>{snowUnit(units)}</span>
              </>}
        </div>
        <div className="small muted">{timeframe === 'pow' ? 'Pow Meter (0–100): skiable powder today' : `${TIMEFRAMES.find((t) => t.id === timeframe)!.label} total · estimate at summit`} <Info id="map" /></div>
      </div>
    </div>
  );
}
