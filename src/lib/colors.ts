// One blue→violet snow scale used everywhere (stops in cm).
export const SNOW_STOPS: [number, string][] = [
  [0, '#a9b4c4'],
  [1, '#cfe6ff'],
  [5, '#8ec5ff'],
  [15, '#4f8dff'],
  [30, '#5a4dff'],
  [50, '#8f3dff'],
  [80, '#c93dff'],
];

function hexToRgb(h: string) {
  const n = parseInt(h.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

export function snowColor(cm: number): string {
  if (cm <= SNOW_STOPS[0][0]) return SNOW_STOPS[0][1];
  for (let i = 1; i < SNOW_STOPS.length; i++) {
    const [a, ca] = SNOW_STOPS[i - 1];
    const [b, cb] = SNOW_STOPS[i];
    if (cm <= b) {
      const t = (cm - a) / (b - a);
      const A = hexToRgb(ca), B = hexToRgb(cb);
      return `rgb(${A.map((x, k) => Math.round(x + (B[k] - x) * t)).join(',')})`;
    }
  }
  return SNOW_STOPS[SNOW_STOPS.length - 1][1];
}

export const LABEL_COLORS: Record<string, string> = {
  Deep: '#7b3dff',
  Fresh: '#2f7bff',
  Decent: '#2a9d8f',
  Firm: '#8a94a6',
  Sketchy: '#e0613a',
};
