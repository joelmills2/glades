import type { Resort } from './types';

/**
 * "Major" resorts shown on the map by default (~170 in North America):
 * 25+ km of mapped runs, or 10+ lifts with at least 10 km of runs.
 */
export const isMajor = (r: Resort) => r.km >= 25 || (r.lifts >= 10 && r.km >= 10);
