# Glades — Requirements

> Where's the best snow, and when should I go?

A free, map-first website for tracking powder across North American ski areas and **planning ski trips around storms**. Built for me, friends and family first; possibly a free public site later.

_Last updated: 2026-11-28 (v2: Pow Meter, history, passes, guide)_

---

## 1. Goals

- **Did it dump?** Recent new snow (overnight, 48h, 72h, 7 days) at any mountain.
- **How's the skiing right now?** A quick verdict with the reasons behind it.
- **Plan a trip.** Which mountains get the most snow over the next week, two weeks, or a chosen date range? When is the best window? Trip planning is the main use; hour-by-hour detail matters mostly when you're already there or nearby.
- **See the snow.** A weather-map-style snow overlay you can scrub through time.
- **Is it open?** Link to the official lift/trail report plus modeled snow depth. No guessing.
- **Nice to look at.** Data-rich, but snowy and fun, on phone and desktop.

## 2. Non-goals (for now)

- Alerts / notifications
- User accounts (favorites live in the browser)
- Native apps
- Coverage outside North America
- Anything that costs money
- Scraping sites whose terms forbid it (OpenSnow, OnTheSnow, etc.)

---

## 3. Views

The app has three views. The **Map** opens by default.

### 3.1 Map (default)
- Every North American ski area (~780 from OpenSkiMap) shown as a pin, colored by snow for the selected **timeframe** (past 72h / next 3d / next 7d / next 14d). Pins cluster when zoomed out.
- **Snow overlay** (toggle):
  - *Forecast snowfall*: Environment Canada model snowfall, covers all of North America. Includes a time slider.
  - *Snow on the ground (US)*: NOAA NOHRSC snow depth analysis.
- **Refresh** button: fetches live data for the resorts in view and your favorites, so you don't have to wait for the next scheduled update.
- Search by resort name. A "Near me" button.

### 3.2 Board (favorites)
- Cards for starred resorts: past-72h total, verdict, storm callout, a 14-day snow sparkline.
- Sortable. Tap a card to open the resort panel.

### 3.3 Trip planner
- Pick a window: *this weekend*, *next 7 days*, *next 14 days*, or custom dates.
- Filters: region/state, distance from me.
- Ranks resorts by expected snow in the window (snow before arrival counts too), with the **best ski day** in the window and a confidence label.

### 3.4 Resort panel
Opens from any view. A side panel on desktop, a sheet on mobile.
- Header: name, region, base and summit elevation, official website / lift report link, a ★ favorite toggle, a share link.
- **Verdict:** a 0–10 score and label (*Deep / Fresh / Decent / Firm / Sketchy*) with reason badges (e.g. `14″/48h · cold · calm`).
- **Snow timeline chart:** past 7 days | now | next 16 days. Forecast bars fade with lead time; an ensemble range band shows uncertainty.
- **Storms:** detected storms with timing and totals, e.g. *"Thu 4pm → Sat 2am · 12–20″ · light/dry"*.
- **Trip summary:** totals for the next 3 / 7 / 14 days and the best upcoming ski day.
- **Snow vs. rain:** snow level compared with base and summit elevations, with a rain-at-base warning.
- **Details (collapsed):** hourly temperature and wind, model comparison (GFS / ECMWF / GEM / HRRR), modeled snow depth.

---

## 4. Snow science (our own math)

- **Snow-to-liquid ratio (SLR):** Open-Meteo converts precipitation to snow at a fixed ~7:1 ratio. Glades estimates SLR from temperature instead (≈8:1 near 0 °C up to ≈18:1 around −12 °C). That gives more realistic totals and a snow-quality signal: *dense*, *medium* or *light/blower*.
- **Ski day:** totals are grouped by the resort's local time. **Overnight** means 4pm → 9am.
- **Storms:** consecutive snowy hours, with gaps of 6h or less, that add up to at least 2 cm.
- **Best ski day:** fresh snow in the prior ~36h, plus low wind, no rain and cold temperatures.
- **Labeling:** every number says whether it's *forecast* or *modeled past*. Measured data (SNOTEL) comes later.

## 5. Data sources

| Source | Used for | Access |
|---|---|---|
| OpenSkiMap (OSM-derived) | Ski areas: names, location, elevations, websites | Static GeoJSON, filtered at build time. ODbL, attribution required. |
| Open-Meteo Forecast | Hourly precipitation, snowfall, temperature, wind, freezing level; past days | Scheduled job + live in the browser. Free, non-commercial. |
| Open-Meteo Ensemble | Uncertainty range | Live, in the resort panel |
| Environment Canada GeoMet (WMS) | Forecast snowfall map overlay | Live tiles, CORS OK, free |
| NOAA NOHRSC (ArcGIS) | US snow depth overlay | Live tiles, CORS OK, free |
| OpenFreeMap | Base map tiles | Free, no key |

## 6. Architecture

- **Static site, no backend.** Vite + React + TypeScript, MapLibre GL, Chart.js.
- **Scheduled pipeline (GitHub Actions, every 6h — about how often the models update):**
  1. Load ski areas.
  2. Batch-fetch hourly Open-Meteo data at each resort's summit elevation.
  3. Run the shared snow math.
  4. Write a compact `summary.json` (daily values + storms + scores).
  5. Deploy to GitHub Pages.
- **Live fetches:** the resort panel (hourly + ensemble + base elevation) and the Refresh button. Cached in localStorage for ~30 min.
- **Shared code:** the pipeline and the browser use the same snow math module.
- **Hosting:** `joelmills2.github.io/glades`. Budget: $0.

## 7. Look and feel

- Map-first, snowy, fun, and readable.
- **Themes you can switch live:** *Bluebird* (bright, crisp), *Storm Night* (dark, falling snow), *Topo* (trail-map style).
- Snow amounts on a single blue→violet scale. Warm colors only for warnings (rain, wind, warm temperatures).
- Imperial by default, with a metric toggle.
- Mobile-first. Installable to the home screen (PWA) later.

## 8. Known limits

- Past snow is **modeled**, not measured, so it can differ from resort reports.
- Model grids (2.5–25 km) smooth out mountain terrain. Querying at summit elevation helps, but it's not perfect.
- Forecasts beyond ~7–10 days have little skill, and the UI must show that.
- No free real-time open/closed data, so we link to the official report.
- OpenSkiMap data quality varies; fall back gracefully when fields are missing.
- Open-Meteo is free for non-commercial use only. Rate limits are per IP; the scheduled job stays under ~10k calls/day.

## 9. Backlog

1. SNOTEL measured snow (Western US)
2. Avalanche danger (avalanche.org)
3. Lift status via Liftie
4. PWA install + offline
5. Season-to-date charts
6. Compare 2–3 resorts side by side
7. Drive-time filter (instead of straight-line distance)

## 10. Definition of done (MVP)

- [ ] Map shows every NA ski area, colored by timeframe, plus a snow overlay with time slider
- [ ] Refresh fetches live data for the resorts in view
- [ ] Board shows favorites with key stats
- [ ] Trip planner ranks resorts for a chosen window
- [ ] Resort panel: verdict, timeline, storms, trip summary, snow vs. rain, details
- [ ] Imperial/metric toggle, theme switcher
- [ ] Works well on a phone
- [ ] Scheduled pipeline + GitHub Pages deploy

---

## 11. Added after the first build (v2)

- **Simple first:** the map shows the ~170 major resorts by default (25+ km of runs, or 10+ lifts with 10+ km), with a Major/All toggle. Tapping a pin opens a quick-look card; the full panel leads with the same summary, and charts sit under "More detail".
- **Pow Meter (0–100):** skiable powder for a ski day. It uses fresh snow (48h before 9am, plus a little older snow), weighted by how light the snow is and reduced for wind, warmth and rain. Tiers: Groomer day, Dust on crust, Soft & fun, Pow day, Deep day, Bottomless. "Best day" means the most powder.
- **Per-day numbers:** the two-week strip shows new snow in the 24h before first chair, which never overlaps between days.
- **Guide and ⓘ tips:** every metric has a plain-English explanation, plus a full "How to read Glades" guide.
- **Long-range planning:** "Best weeks to go" uses every winter since 2017–18 (Nov–Apr) from the ECMWF IFS 9 km analysis per major resort (the 25 km ERA5 reanalysis smoothed mountains too much): weekly average snow and the chance of a 15 cm+ day. The planner's History mode ranks resorts for any future dates. The data is built by a resumable script (`npm run climate`) because of free-API daily limits. Model precipitation can be well off for a single mountain (spot checks: 30–50% low at Big Sky and Powder Mountain, ~40% high at Whistler), so the week-by-week pattern is the reliable part.
- **Station data (SNOTEL):** For the 72 major western US resorts with a SNOTEL station within 15 km that has data for most winters, snow history comes straight from the station: measured daily precipitation, with temperature lapse-adjusted to the summit (6.5 °C/km) for the rain/snow split and the snow-to-water ratio. Against published resort averages these mostly land within ×0.72–1.21 (Alta 0.97, Jackson 0.96), against ×0.5–0.9 for the model. Washington Cascades still read ~50% high (dense maritime snow) and Alyeska low (station at the base). Forecasts for the 144 US resorts near a station are scaled by measured ÷ day-ahead-forecast precipitation over two winters (previous-runs API; the historical-forecast archive is stitched from HRRR's spin-up hour and reads 30–75% low, so it must not be used).
- **Snow density (NOAA GHCN-Daily):** The temperature-based snow-to-liquid ratio overstates depth where snow is wetter than temperature suggests. Every area gets a factor `q` measured from up to 6 GHCN stations within 150 km (1,410 stations in all). On all-snow days (high ≤ 0.5 °C), measured snowfall is divided by what our formula gives from that day's water and temperature. Mixed rain/snow days are excluded because forecasts split rain from snow separately. Medians: Colorado 0.99, Utah 0.83, Washington 0.80, Oregon 0.75, BC 0.78, Vermont 0.78, New Hampshire 0.66, Quebec 0.72. `q` multiplies the ratio in forecasts and history alike. Against published averages it cut the coastal over-read from ×1.53 to ×1.27 (inland ×0.92 → 0.83; published averages run high, e.g. NOAA's Alta observer measures ~1,080 cm vs 1,384 advertised).
- **Data pipeline limits:** Open-Meteo's free tier is 600 calls/min, 5,000/hour, 10,000/day (weighted by locations × days/14). Forecasts use ~4,300/day (majors every 3 h, all areas twice a day, failures carried forward). The history/calibration job is capped at 5,000/day in short twice-daily runs, and raw data is cached so nothing is fetched twice.
- **Trip links (no live prices):** Epic/Ikon badges (hand-curated for 2025–26, "check before buying"), the nearest airport with scheduled flights plus a hub within 400 km (OurAirports), and pre-filled searches for flights, lodging, tickets, rentals and driving directions. Live prices were dropped because no free APIs exist.
- **Look:** flat ski-signage style (Barlow / Barlow Condensed, square corners, line icons). Themes: Bluebird, Storm Night, Trail Map.
