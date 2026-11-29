// Multi-resort pass membership as of the 2025–26 lists, hand-curated from what we know of each pass's published list.
// Passes change every season, so the UI always says "check before buying". Edit freely.
export type Pass = 'epic' | 'ikon';

const EPIC = [
  'whistler-blackcomb', 'park-city', 'vail', 'beaver-creek-arrowhead-mountain', 'keystone', 'breckenridge',
  'heavenly', 'northstar-at-tahoe', 'kirkwood', 'crested-butte', 'okemo-mountain', 'stowe', 'mount-snow',
  'hunter-mountain', 'attitash', 'wildcat-mountain', 'mount-sunapee', 'seven-springs', 'afton-alps', 'mt-brighton',
  'stevens-pass', 'telluride', 'fernie-alpine', 'kicking-horse', 'kimberley-alpine', 'nakiska', 'mont-sainte-anne',
  'station-touristique-stoneham',
];

const IKON = [
  'aspen-snowmass', 'aspen-mountain', 'aspen-highlands', 'buttermilk', 'steamboat', 'winter-park', 'copper-mountain',
  'eldora', 'arapahoe-basin', 'palisades-tahoe-olympic-valley', 'palisades-tahoe-alpine-meadows', 'mammoth-mountain',
  'june-mountain', 'snow-summit', 'bear-mountain', 'alta', 'snowbird', 'brighton', 'solitude', 'deer-valley',
  'jackson-hole', 'big-sky', 'crystal-mountain', 'mt-bachelor', 'schweitzer', 'revelstoke', 'red', 'cypress-mountain',
  'banff-sunshine-village', 'lake-louise', 'mt-norquay', 'mont-tremblant-station-mont-tremblant', 'blue-mountain',
  'killington', 'pico', 'sugarbush', 'stratton', 'sunday-river', 'sugarloaf', 'loon',
  'windham-mountain-club', 'snowshoe-mountain', 'taos-ski-valley', 'boyne-mountain', 'boyne-highlands', 'alyeska',
];

const MAP = new Map<string, Pass[]>();
for (const id of EPIC) MAP.set(id, [...(MAP.get(id) ?? []), 'epic']);
for (const id of IKON) MAP.set(id, [...(MAP.get(id) ?? []), 'ikon']);

export const passesFor = (id: string): Pass[] => MAP.get(id) ?? [];
export const PASS_NAMES: Record<Pass, string> = { epic: 'Epic', ikon: 'Ikon' };
