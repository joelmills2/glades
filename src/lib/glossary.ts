// Plain-English explanations used by the ⓘ tooltips and the Guide.
export interface Term { title: string; text: string }

export const GLOSSARY = {
  pow: {
    title: 'Pow Meter (0–100)',
    text: 'How much skiable powder to expect that day. It starts from snow in the 48 hours before first chair (light, dry snow counts extra) and drops for wind, warm temperatures and rain.',
  },
  verdict: {
    title: 'Conditions (Deep → Sketchy)',
    text: 'Overall skiing quality on a 0–10 scale. New snow and cold push it up; wind, warmth and rain pull it down. "Firm" means no new snow but fine for groomers. "Sketchy" means rain, slush or big wind.',
  },
  new72: {
    title: 'New (72h)',
    text: 'Total new snow over the last 3 days, up to this morning. It is one total, not a per-day number. It comes from weather data, not the resort’s own report.',
  },
  snowpack: {
    title: 'Snowpack',
    text: 'Estimated snow depth on the ground at the summit, from the weather model. It ignores snowmaking and is often wrong early in the season, so treat it as rough.',
  },
  next: {
    title: 'Next 3 / 7 days',
    text: 'Total snow expected over the window, starting today. The small range underneath is the likely low and high from 80+ forecast runs.',
  },
  strip: {
    title: 'Next two weeks',
    text: 'Big number: that day’s Pow Meter. "+X": new snow in the 24 hours before first chair (9am). That is per day, not a running total, so add them up for a total. Outlined: the best day. Faded: more than a week away, so less certain.',
  },
  storms: {
    title: 'Storms',
    text: 'A storm is a run of snowy hours with no break longer than 6 hours. The amount is the storm total. "Light/dry" vs "dense" comes from how fluffy the snow is (snow-to-water ratio).',
  },
  best: {
    title: 'Best day',
    text: 'The day with the most powder in the next two weeks, with overall conditions as a tiebreaker. Confidence is high up to 3 days out, medium up to 7, and low after that.',
  },
  timeline: {
    title: 'Snow timeline',
    text: 'Each bar is one day’s snowfall, not a running total. Left of "now" is what fell (modeled); right is the forecast. Bars fade as certainty drops, and the dashed band shows the likely range.',
  },
  odds: {
    title: 'Odds',
    text: 'Chance of getting at least that much snow in total over the window, based on how many of 80+ forecast runs reach it.',
  },
  snowlevel: {
    title: 'Snow or rain?',
    text: 'Snow level is the elevation where rain turns to snow (about 1,000 ft below the freezing level). When the orange line is above the dashed Base line, the bottom of the mountain may get rain.',
  },
  map: {
    title: 'Map pins',
    text: 'Pins are colored by the selected chip. "Pow today" is 0–100. "Past 72h" and "Next 3/7/14d" are snow totals for that window. A grouped circle shows the highest value in that group.',
  },
  history: {
    title: 'Best weeks to go',
    text: 'Average snowfall each week of the season over every winter since 2017–18, and how often that week had at least one 15 cm (6″) day. For 72 western US resorts it comes from a SNOTEL snow station at or near the mountain: measured daily precipitation, with temperature adjusted to the summit to tell snow from rain. Those mostly land within 25% of the resorts’ published averages. Everywhere else it comes from a 9 km weather model, which can be well off for a single mountain (Whistler reads about 40% high), so use it to pick weeks and be careful comparing totals.',
  },
  open: {
    title: 'Open now',
    text: 'How much of the mountain is open, straight from the resort’s own lift and trail status feed, checked every 3 hours. The percentage is runs open out of all runs; lifts count as running when they’re open, on hold or scheduled to run today (so they don’t all read closed overnight). Bars show runs open by difficulty. Available for about 35 resorts whose owners (Alterra, Boyne, POWDR, Jackson Hole) publish an open feed. Vail Resorts and most smaller areas don’t, so check their official lift report.',
  },
  calib: {
    title: 'Station corrections',
    text: 'Weather models smooth mountains, so Glades checks them against real measurements. Forecast: for US resorts with a SNOTEL snow station within 15 km, forecast precipitation is scaled by what the station measured versus what was forecast one day ahead, over two winters. Snow density: across the US and Canada, NOAA stations record both daily snowfall and its water content; comparing them with our temperature-based snow-to-water ratio shows where snow is wetter (coastal ranges) or drier than temperature suggests, and every area gets the factor from the stations around it. History: western US resorts near a SNOTEL station use its measured precipitation directly.',
  },
  trip: {
    title: 'Trip links',
    text: 'Pass info is based on the 2025–26 lists and passes change every season, so check before buying. The airport is the nearest with scheduled flights (straight-line distance). Links open searches on other sites with your dates filled in; Glades doesn’t see or store any of it.',
  },
  planner: {
    title: 'How the planner ranks',
    text: 'Forecast mode adds snow from the 2 days before your trip to the snow during it. History mode uses averages for those dates from every winter since 2017–18, so use it for trips weeks or months away.',
  },
} satisfies Record<string, Term>;

export type TermId = keyof typeof GLOSSARY;
