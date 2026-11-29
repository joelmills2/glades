# Glades ❄🌲

Where's the best snow, and when should I go? A free, map-first powder tracker and trip planner for North American ski areas.

See [REQUIREMENTS.md](REQUIREMENTS.md) for scope and decisions.

## Run locally

```bash
npm install
npm run summary   # fetch forecasts for all ~780 ski areas (~3 min)
npm run dev
```

## Data

- `scripts/build-resorts.ts` builds `public/data/resorts.json` from OpenSkiMap (committed; rerun occasionally).
- `scripts/build-summary.ts` builds `public/data/summary.json` from Open-Meteo (gitignored; CI regenerates it every 6 hours). `npm run summary`
- `scripts/build-climate.ts` builds `public/data/climate.json`, weekly snow history from every winter since 2017–18 (9 km ECMWF analysis) for major resorts (committed). It's resumable because of free-API daily limits. The daily `climate.yml` workflow runs it and commits progress, so don't run it locally at the same time.
- `scripts/build-calibration.ts` builds `public/data/calib.json`: per-resort precipitation corrections from SNOTEL stations within 15 km (US only). It compares two winters of measured precipitation with the 9 km analysis (for history) and with the live blend's day-ahead forecasts (Open-Meteo previous-runs API, for forecasts). Station results are cached in `scripts/data/`. Also run daily by `climate.yml`.
- `scripts/build-airports.ts` builds `public/data/airports.json` from OurAirports (committed). `npm run airports`
- Epic/Ikon membership is hand-curated in `src/lib/passes.ts`.
- Snow math lives in `src/lib/snow.ts` and is shared by the pipeline and the browser.

Data: © OpenSkiMap / OpenStreetMap contributors (ODbL), Open-Meteo (CC BY 4.0, non-commercial), Environment and Climate Change Canada, NOAA NOHRSC, OurAirports (public domain), OpenFreeMap.
