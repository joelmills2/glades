// Snow map overlays: Environment Canada GeoMet (forecast snowfall, all of North America)
// and NOAA NOHRSC (US snow depth analysis). Both serve CORS-enabled images.

const GEOMET = 'https://geo.weather.gc.ca/geomet';
export const FORECAST_LAYER = 'GDPS_15km_Snow-Accum';

export interface ForecastTimes { ref: string; times: string[] }

/** Read the current model run and its forecast hours from the layer's capabilities. */
export async function fetchForecastTimes(): Promise<ForecastTimes> {
  const res = await fetch(`${GEOMET}?service=WMS&version=1.3.0&request=GetCapabilities&layer=${FORECAST_LAYER}`);
  const xml = await res.text();
  const timeDim = xml.match(/<Dimension name="time"[^>]*>([^<]*)<\/Dimension>/);
  const refDim = xml.match(/<Dimension name="reference_time"[^>]*default="([^"]+)"/);
  if (!timeDim || !refDim) throw new Error('GeoMet capabilities missing time dimension');
  return { ref: refDim[1], times: expandTimes(timeDim[1]) };
}

/** Expand "a,b,c" or "start/end/PT3H" lists. */
function expandTimes(s: string): string[] {
  const out: string[] = [];
  for (const part of s.split(',')) {
    const m = part.split('/');
    if (m.length === 3) {
      const step = isoDurationMs(m[2]);
      for (let t = Date.parse(m[0]); t <= Date.parse(m[1]); t += step) out.push(new Date(t).toISOString().replace('.000', ''));
    } else out.push(part.trim());
  }
  return out;
}

function isoDurationMs(d: string) {
  const m = d.match(/PT?(?:(\d+)D)?T?(?:(\d+)H)?(?:(\d+)M)?/);
  if (!m) return 3600e3;
  return ((+(m[1] || 0) * 24 + +(m[2] || 0)) * 60 + +(m[3] || 0)) * 60e3;
}

export function forecastTileUrl(ref: string, time: string) {
  return `${GEOMET}?service=WMS&version=1.3.0&request=GetMap&layers=${FORECAST_LAYER}&styles=Snow-Accum_0to100cm_BlueRed`
    + `&crs=EPSG:3857&bbox={bbox-epsg-3857}&width=256&height=256&format=image/png&transparent=true`
    + `&dim_reference_time=${ref}&time=${time}`;
}

export const forecastLegendUrl = `${GEOMET}?version=1.3.0&service=WMS&request=GetLegendGraphic&sld_version=1.1.0&layer=${FORECAST_LAYER}&format=image/png&STYLE=Snow-Accum_0to100cm_BlueRed`;

export const depthTileUrl = 'https://mapservices.weather.noaa.gov/raster/rest/services/snow/NOHRSC_Snow_Analysis/MapServer/export'
  + '?bbox={bbox-epsg-3857}&bboxSR=3857&imageSR=3857&size=256,256&format=png32&transparent=true&layers=show:3&f=image';
