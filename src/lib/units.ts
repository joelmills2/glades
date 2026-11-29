import type { Units } from './types';

export function snowStr(cm: number, u: Units, opts: { unit?: boolean } = {}) {
  const unit = opts.unit ?? true;
  if (u === 'imperial') {
    const inch = cm / 2.54;
    const v = inch > 0 && inch < 0.5 ? '<1' : inch < 10 && inch % 1 >= 0.25 && inch < 3 ? inch.toFixed(1) : Math.round(inch).toString();
    return unit ? `${v}″` : v;
  }
  const v = cm > 0 && cm < 1 ? '<1' : Math.round(cm).toString();
  return unit ? `${v} cm` : v;
}

export const snowVal = (cm: number, u: Units) => (u === 'imperial' ? cm / 2.54 : cm);
export const snowUnit = (u: Units) => (u === 'imperial' ? 'in' : 'cm');

export const tempVal = (c: number, u: Units) => (u === 'imperial' ? c * 1.8 + 32 : c);
export const tempStr = (c: number, u: Units) => `${Math.round(tempVal(c, u))}°${u === 'imperial' ? 'F' : 'C'}`;

export const elevVal = (m: number, u: Units) => (u === 'imperial' ? m * 3.28084 : m);
export const elevStr = (m: number | null, u: Units) =>
  m == null ? '—' : `${Math.round(elevVal(m, u) / (u === 'imperial' ? 10 : 1)) * (u === 'imperial' ? 10 : 1)}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (u === 'imperial' ? ' ft' : ' m');

export const windVal = (kmh: number, u: Units) => (u === 'imperial' ? kmh * 0.621371 : kmh);
export const windStr = (kmh: number, u: Units) => `${Math.round(windVal(kmh, u))} ${u === 'imperial' ? 'mph' : 'km/h'}`;

export const distStr = (km: number, u: Units) => (u === 'imperial' ? `${Math.round(km * 0.621371)} mi` : `${Math.round(km)} km`);

export function haversineKm(a: { lat: number; lon: number }, b: { lat: number; lon: number }) {
  const R = 6371, toR = Math.PI / 180;
  const dLat = (b.lat - a.lat) * toR, dLon = (b.lon - a.lon) * toR;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * toR) * Math.cos(b.lat * toR) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}

const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function dayLabel(date: string, style: 'short' | 'long' = 'short') {
  const d = new Date(date + 'T12:00:00Z');
  const dow = DOW[d.getUTCDay()];
  return style === 'short' ? `${dow} ${d.getUTCDate()}` : `${dow}, ${MON[d.getUTCMonth()]} ${d.getUTCDate()}`;
}

/** Format a unix time in a resort's local time, e.g. "Thu 4pm". */
export function localTimeLabel(t: number, off: number) {
  const d = new Date((t + off) * 1000);
  const h = d.getUTCHours();
  const hh = h === 0 ? '12am' : h === 12 ? 'noon' : h < 12 ? `${h}am` : `${h - 12}pm`;
  return `${DOW[d.getUTCDay()]} ${hh}`;
}

export function ago(unix: number) {
  const m = Math.round((Date.now() / 1000 - unix) / 60);
  if (m < 2) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  return h < 48 ? `${h}h ago` : `${Math.round(h / 24)}d ago`;
}
