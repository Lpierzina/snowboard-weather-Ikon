# Powder Chase v3

Static ski and snowboard forecast intelligence for 53 destinations. No build step, account, private API key, or backend is required.

## Implemented

- Global US/Metric display mode persisted in `localStorage`; calculations stay in canonical °C, km/h, cm, m, and meters of visibility.
- Batched Open-Meteo best-match forecasts at the directory's mountain reference elevation.
- Base, mid-mountain, and summit forecast views for every destination, using mapped terrain elevations.
- Modeled snowfall for the previous 24 hours and seven days, current modeled snow depth, and on-demand season-to-date snowfall at the selected elevation from Open-Meteo historical reanalysis.
- An accessible “Stoke Spider” in mountain details comparing season snow, upcoming forecast snow, snow depth, and the last seven days at a glance.
- Deterministic experimental Powder Chase Score, daily recommendation, snow-quality estimate, completeness disclosure, and score explanation.
- On-demand NOAA GFS, DWD ICON, and ECMWF IFS comparison.
- NOAA GFS ensemble-member P10, median, P90, spread, and agreement labels where the provider returns enough members.
- Resort-local day grouping with IANA time zones returned by Open-Meteo.
- Forecast/observation separation. Recent snowfall, snow depth, and season totals are labeled as model estimates; no official resort observation feed is configured.
- Snowfall, score, and agreement map modes; agreement remains gray until comparison data is available.
- Saved mountains, IKON discovery filters, 24/48/72-hour and seven-day windows, responsive details, and reduced-motion support.

## Evidence limits

The directory's base and summit terrain ranges come from OpenSkiData / OpenSkiMap.org; the existing approximate mountain reference points remain the mid-mountain locations. Broad destinations such as Aspen Snowmass and Dolomiti Superski use their mapped combined skiable range. Open-Meteo's `elevation` parameter performs statistical downscaling of gridded model output; it does not turn a forecast into an observation at that elevation.

The Powder Chase Score is a proprietary experimental heuristic, not a safety assessment or scientifically validated measure of ride quality. It uses:

| Component | Configured weight |
| --- | ---: |
| Forecast snowfall | 40% |
| Forecast snow-quality potential | 20% |
| Wind | 15% |
| Observed snowfall | 10% |
| Visibility | 10% |
| Forecast reliability | 5% |

Missing nonessential inputs are not replaced. Available weights are normalized and the UI discloses coverage. Snowfall, quality, and wind are minimum requirements. See `powder-score.js` for the deterministic piecewise-linear curves.

## Data and external resources

- [Open-Meteo Forecast API](https://open-meteo.com/en/docs): best-match, GFS, ICON, and ECMWF model output (CC BY 4.0 attribution required).
- [Open-Meteo Historical Weather API](https://open-meteo.com/en/docs/historical-weather-api): reanalysis used for modeled season snowfall totals.
- [Open-Meteo Ensemble API](https://open-meteo.com/en/docs/ensemble-api): individual GFS ensemble members.
- [OpenSkiData / OpenSkiMap.org](https://openskidata.org/): mapped base and summit terrain elevations (OpenStreetMap-derived data under ODbL, with upstream attributions).
- [OpenStreetMap](https://www.openstreetmap.org/copyright) tiles and Leaflet from a public CDN.
- Original bundled WebP hero artwork generated for Powder Chase, plus an optimized resort-specific Wikimedia Commons photo for every mountain card. Each card links to its source, photographer, and license.

Network access is required. For significant production traffic, review Open-Meteo's licence and use a production tile provider or self-host tiles. The app contains no secrets or undocumented environment variables.

IKON labels are discovery aids, not access determinations. Verify current access, exclusions, resort operations, road conditions, and avalanche advisories with official sources.

## Preview and tests

```sh
python3 -m http.server 8080
# open http://localhost:8080

npm test
npm run check
```

## Static deployment

Upload the deployment archive contents with `index.html` at the archive root. The archive must contain only regular files; do not zip the parent directory.
