// Builds public/data/status.json: how much of each mountain is open right now (lifts, runs, acres,
// and runs open by difficulty). Runs every 3 hours in GitHub Actions, alongside the forecasts.
//
// There's no free feed for every ski area, but several resort groups publish their own lift and
// trail status as open JSON (the same data their websites and apps load):
//   - MountainPowder: Alterra resorts and partners (Mammoth, Palisades, Steamboat, Winter Park…)
//   - Boyne: Big Sky, Brighton, Sugarloaf, Sunday River, Loon, Cypress, the Summit at Snoqualmie…
//   - POWDR: Copper, Snowbird, Mt. Bachelor, Eldora, Boreal
//   - Jackson Hole's own feed
// Sites that block automated requests (Vail Resorts' pages, for one) are left out on purpose.
// Each feed is read in a few seconds and none of this uses the Open-Meteo quota.
//
// A feed that fails keeps its last reading from the deployed status.json for up to a day.
// Usage: npx tsx scripts/build-status.ts   (PREV_STATUS_URL: the deployed status.json, optional)
import { readFileSync, writeFileSync } from 'node:fs';
import type { Resort, Status, StatusEntry } from '../src/lib/types';

const STALE_S = 24 * 3600;
const nowS = Math.floor(Date.now() / 1000);

type Diff = 0 | 1 | 2 | 3; // green, blue, black, double black
/** What one feed gives us, before it's attached to our resort ids. */
type Reading = Omit<StatusEntry, 't' | 'src' | 'of'>;

interface Source {
  src: string;
  ids: string[]; // our resort ids this feed describes
  of?: string; // the feed covers a bigger resort than one of our areas
  read: () => Promise<Reading>;
}

async function json(url: string): Promise<any> {
  for (let a = 0; ; a++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(30_000), headers: { accept: 'application/json' } });
      if (!r.ok) throw new Error(`${r.status}`);
      return await r.json();
    } catch (e) {
      if (a >= 1) throw new Error(`${new URL(url).host}: ${(e as Error).message}`);
      await new Promise((r) => setTimeout(r, 5000));
    }
  }
}

/** Open/total counts by difficulty, from a list of runs. */
function byDiff<T>(runs: T[], diff: (t: T) => Diff | null, open: (t: T) => boolean): StatusEntry['d'] {
  const d: [number, number][] = [[0, 0], [0, 0], [0, 0], [0, 0]];
  for (const t of runs) {
    const k = diff(t);
    if (k == null) continue;
    d[k][1]++;
    if (open(t)) d[k][0]++;
  }
  return d.some(([, n]) => n) ? d : undefined;
}
const num = (v: unknown) => (Number.isFinite(Number(v)) && v !== '' && v != null ? Number(v) : undefined);
const RUNNING = /^(open|hold|on_hold|scheduled|expected)$/i; // a lift that's turning or due to today

// --- MountainPowder (feed?resortId=N). The resort's own totals, plus per-run detail for difficulty.
const MP_ICON: Record<string, Diff> = {
  GreenCircle: 0, BlueSquare: 1, BlueBlueSquare: 1, BlueBlackSquare: 1,
  BlackDiamond: 2, DoubleBlackDiamond: 3, ExtremeTerrain: 3,
};
async function mountainPowder(id: number): Promise<Reading> {
  const d = await json(`https://mtnpowder.com/feed?resortId=${id}`);
  const sr = d.SnowReport ?? {};
  const areas: any[] = d.MountainAreas ?? [];
  const lifts = areas.flatMap((a) => a.Lifts ?? []);
  const runs = areas.flatMap((a) => a.Trails ?? []).filter((t) => t.Nordic !== 'Yes' && t.Touring !== 'Yes');
  const running = lifts.filter((l) => RUNNING.test(l.StatusEnglish ?? '')).length;
  const rep = Date.parse(String(sr.LastUpdate ?? '').replace(/([+-]\d\d)(\d\d)$/, '$1:$2'));
  return {
    lo: Math.max(num(sr.TotalOpenLifts) ?? 0, running), lt: num(sr.TotalLifts) ?? lifts.length,
    ro: num(sr.TotalOpenTrails) ?? runs.filter((t) => t.StatusEnglish === 'open').length,
    rt: num(sr.TotalTrails) ?? runs.length,
    ao: num(sr.OpenTerrainAcres), at: num(sr.TotalTerrainAcres) || undefined,
    d: byDiff(runs, (t) => MP_ICON[t.TrailIcon] ?? null, (t) => t.StatusEnglish === 'open'),
    ...(rep ? { rep: Math.floor(rep / 1000) } : {}),
  };
}

// --- Boyne (azure FeedService)
const BOYNE_DIFF: Record<string, Diff> = {
  beginner: 0, intermediate: 1, 'advanced intermediate': 1, advanced: 2, expert: 3, 'high exposure': 3,
};
async function boyne(code: string): Promise<Reading> {
  const base = 'https://apim-marketing-001.azure-api.net/FeedService/v1/Feed/Facilities/Areas';
  const [lifts, all]: any[][] = await Promise.all([
    json(`${base}/Lifts/All?resortName=${code}`), json(`${base}/Trails/All?resortName=${code}`),
  ]);
  let runs = all;
  const open = (t: any) => /^open$/i.test(t.status ?? '');
  runs = runs.filter((t) => !/cross ?country|nordic|snowshoe/i.test(t.type ?? ''));
  return {
    lo: lifts.filter((l) => RUNNING.test(l.status ?? '')).length, lt: lifts.length,
    ro: runs.filter(open).length, rt: runs.length,
    d: byDiff(runs, (t) => BOYNE_DIFF[String(t.difficultyIcon).toLowerCase()] ?? BOYNE_DIFF[String(t.difficulty).toLowerCase()] ?? null, open),
  };
}

// --- POWDR (api.<resort>.com/api/v1/dor/drupal)
const POWDR_DIFF: Record<string, Diff> = {
  easiest: 0, more_difficult: 1, most_difficult: 2, extreme: 3, extreme_terrain: 3,
};
async function powdr(host: string): Promise<Reading> {
  const base = `https://${host}/api/v1/dor/drupal`;
  const [lifts, trails]: any[][] = await Promise.all([json(`${base}/lifts`), json(`${base}/trails`)]);
  const winter = (x: any) => x.season !== 'summer' && x.include !== false;
  const ls = lifts.filter(winter);
  const runs = trails.filter((t) => winter(t) && t.type === 'alpine_trail');
  const open = (t: any) => t.status === 'open';
  return {
    lo: ls.filter((l) => RUNNING.test(l.status ?? '')).length, lt: ls.length,
    ro: runs.filter(open).length, rt: runs.length,
    d: byDiff(runs, (t) => POWDR_DIFF[t.difficulty] ?? null, open),
  };
}

// --- Jackson Hole
const JH_DIFF: Record<string, Diff> = {
  GREEN_CIRCLE: 0, BLUE_SQUARE: 1, DOUBLE_BLUE_SQUARE: 1, BLACK_DIAMOND: 2, DOUBLE_BLACK_DIAMOND: 3,
};
async function jacksonHole(): Promise<Reading> {
  const d = await json('https://www.jacksonhole.com/api/all.json');
  const runs: any[] = Object.values(d.trails ?? {});
  const open = (t: any) => t.openingStatus === 'OPEN';
  const ls = d.liftStatus ?? {}, ts = d.trailStatus ?? {};
  const rep = Date.parse(d.lastModified ?? '');
  return {
    lo: (num(ls.openLifts) ?? 0) + (num(ls.expectedOpenLifts) ?? 0), lt: num(ls.totalLifts) ?? 0,
    ro: num(ts.openTrails) ?? runs.filter(open).length, rt: num(ts.totalTrails) ?? runs.length,
    d: byDiff(runs, (t) => JH_DIFF[t.trailLevel] ?? null, open),
    ...(rep ? { rep: Math.floor(rep / 1000) } : {}),
  };
}

const mp = (id: number, ids: string[], of?: string): Source => ({ src: 'MountainPowder', ids, of, read: () => mountainPowder(id) });
const by = (code: string, ids: string[], of?: string): Source => ({ src: 'Boyne', ids, of, read: () => boyne(code) });
const pw = (host: string, ids: string[]): Source => ({ src: 'POWDR', ids, read: () => powdr(host) });
const SOURCES: Source[] = [
  mp(1, ['stratton']), mp(2, ['snowshoe-mountain']), mp(3, ['blue-mountain']),
  mp(4, ['mont-tremblant-station-mont-tremblant']), mp(5, ['winter-park']), mp(6, ['steamboat']),
  mp(49, ['deer-valley']), mp(57, ['bear-mountain']), mp(58, ['snow-summit']), mp(59, ['june-mountain']),
  mp(60, ['mammoth-mountain']),
  mp(61, ['palisades-tahoe-olympic-valley', 'palisades-tahoe-alpine-meadows'], 'Palisades Tahoe (both sides)'),
  mp(65, ['solitude']), mp(70, ['sugarbush']), mp(80, ['crystal-mountain']), mp(93, ['arapahoe-basin']),
  mp(168, ['schweitzer']), mp(173, ['snow-valley']),
  by('bs', ['big-sky']), by('br', ['brighton']), by('sl', ['sugarloaf']), by('sr', ['sunday-river']),
  by('lm', ['loon']), by('pm', ['pleasant-mountain']), by('bm', ['boyne-mountain']), by('th', ['boyne-highlands']),
  by('cy', ['cypress-mountain']), by('ss', ['summit-west', 'alpental'], 'The Summit at Snoqualmie (all areas)'),
  pw('api.coppercolorado.com', ['copper-mountain']), pw('api.snowbird.com', ['snowbird']),
  pw('api.mtbachelor.com', ['mt-bachelor']), pw('api.eldora.com', ['eldora']), pw('api.rideboreal.com', ['boreal']),
  { src: 'Jackson Hole', ids: ['jackson-hole'], read: jacksonHole },
];

// Every id must exist in resorts.json (catches a renamed area)
const known = new Set((JSON.parse(readFileSync('public/data/resorts.json', 'utf8')) as Resort[]).map((r) => r.id));
for (const s of SOURCES) for (const id of s.ids) if (!known.has(id)) throw new Error(`status: unknown resort id ${id}`);

let prev: Status | null = null;
if (process.env.PREV_STATUS_URL) {
  try {
    const r = await fetch(process.env.PREV_STATUS_URL, { signal: AbortSignal.timeout(30_000) });
    if (r.ok) prev = await r.json();
  } catch { /* first deploy */ }
}

const out: Status = { built: nowS, s: {} };
let ok = 0, kept = 0;
const failed: string[] = [];
await Promise.all(SOURCES.map(async (s) => {
  try {
    const x = await s.read();
    if (!x.lt && !x.rt) throw new Error('no lifts or runs listed');
    for (const id of s.ids) out.s[id] = { ...x, t: nowS, src: s.src, ...(s.of ? { of: s.of } : {}) };
    ok++;
  } catch (e) {
    failed.push(`${s.ids[0]} (${(e as Error).message})`);
    for (const id of s.ids) {
      const p = prev?.s[id];
      if (p && nowS - p.t < STALE_S) { out.s[id] = p; kept++; }
    }
  }
}));
writeFileSync('public/data/status.json', JSON.stringify(out));
const open = Object.values(out.s).filter((x) => x.ro > 0).length;
console.log(`Open-terrain status for ${Object.keys(out.s).length} areas from ${ok}/${SOURCES.length} feeds (${open} with runs open)`
  + (kept ? `; kept ${kept} from the last deploy` : '') + (failed.length ? `; failed: ${failed.join(', ')}` : ''));
