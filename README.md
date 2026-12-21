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
- `scripts/build-climate.ts` builds `public/data/climate.json`, weekly snow history for major resorts from every winter since 2017–18. Western US resorts with a SNOTEL station within 15 km use the station's measured precipitation (free, no quota); the rest use the 9 km ECMWF analysis from Open-Meteo. Raw daily data is cached in `scripts/data/climate/`, so nothing is downloaded twice.
- `scripts/build-calibration.ts` builds `public/data/calib.json`: forecast corrections for US resorts from SNOTEL stations, comparing two winters of measured precipitation with the forecast blend's day-ahead predictions (Open-Meteo previous-runs API). Station results are cached in `scripts/data/snotel-cache.json`.
- `scripts/build-slr.ts` builds `public/data/slr.json`: a snow-density factor for every area. NOAA GHCN-Daily stations (US + Canada) record daily snowfall and its water content; on all-snow days we compare measured snowfall with our temperature-based snow-to-liquid ratio, and each area gets the distance- and elevation-weighted ratio from up to 6 stations within 150 km. Free (no Open-Meteo quota), about 5 minutes, cached in `scripts/data/slr-cache.json`.
- `scripts/build-status.ts` builds `public/data/status.json` every deploy: lifts, runs and acres open (and runs open by difficulty) for about 35 resorts, read from their owners' open status feeds (MountainPowder for Alterra and partners, Boyne, POWDR, Jackson Hole). Sites that block automated requests, like Vail Resorts', are left out. A failed feed keeps its last reading for up to a day.
- The calibration and history scripts share an Open-Meteo budget (`scripts/data/usage.json`: 5,000 calls/day, 2,000 per step per run) and run twice a day in `climate.yml`, which commits their progress. Don't run them locally at the same time, or the commits will conflict.
- Forecasts (`build-summary.ts`, in `deploy.yml` every 3 hours) refresh major resorts every run and all areas at 00 and 12 UTC, carrying forward the rest from the live site. That's about 4,300 Open-Meteo calls a day.
- `scripts/build-airports.ts` builds `public/data/airports.json` from OurAirports (committed). `npm run airports`
- Epic/Ikon membership is hand-curated in `src/lib/passes.ts`.
- Snow math lives in `src/lib/snow.ts` and is shared by the pipeline and the browser.

Data: © OpenSkiMap / OpenStreetMap contributors (ODbL), Open-Meteo (CC BY 4.0, non-commercial), Environment and Climate Change Canada, NOAA NOHRSC, OurAirports (public domain), OpenFreeMap.
