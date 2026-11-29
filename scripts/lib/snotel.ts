// USDA NRCS SNOTEL stations (western US): free daily measurements, no API quota.
import type { Resort } from '../../src/lib/types';
import { haversineKm } from '../../src/lib/units';
import { getJson } from './net';

export const AWDB = 'https://wcc.sc.egov.usda.gov/awdbRestApi/services/v1';
export const RADIUS_KM = 15; // farther stations are often across a ridge, in different weather

export interface Station { id: string; n: string; lat: number; lon: number; elev: number } // elev in m

export async function loadStations(): Promise<Station[]> {
  const all: any[] = await getJson(`${AWDB}/stations?networkCds=SNTL&activeOnly=true`);
  return all
    .filter((s) => s.networkCode === 'SNTL' && String(s.endDate).startsWith('2100'))
    .map((s) => ({ id: s.stationTriplet, n: s.name, lat: s.latitude, lon: s.longitude, elev: Math.round(s.elevation * 0.3048) }));
}

/** Up to `max` active stations within RADIUS_KM of a US resort, nearest first. */
export function nearStations(r: Resort, stations: Station[], max = 2) {
  if (r.c !== 'US') return [];
  return stations
    .map((s) => ({ s, km: haversineKm(r, s) }))
    .filter((x) => x.km <= RADIUS_KM)
    .sort((a, b) => a.km - b.km)
    .slice(0, max);
}

/** Daily values for several stations and elements: out[stationId][element][YYYY-MM-DD] = value. */
export async function stationDaily(ids: string[], elements: string[], begin: string, end: string) {
  const out: Record<string, Record<string, Record<string, number>>> = {};
  for (let i = 0; i < ids.length; i += 10) {
    const b = ids.slice(i, i + 10);
    const j = await getJson(`${AWDB}/data?stationTriplets=${b.join(',')}&elements=${elements.join(',')}&duration=DAILY&beginDate=${begin}&endDate=${end}`);
    for (const s of j) {
      const o = (out[s.stationTriplet] ??= {});
      for (const e of s.data ?? []) {
        const m = (o[e.stationElement.elementCode] ??= {});
        for (const v of e.values ?? []) if (v.value != null) m[String(v.date).slice(0, 10)] = v.value;
      }
    }
  }
  return out;
}
