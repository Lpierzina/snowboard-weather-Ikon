# Powder Chase

Static ski and snowboard storm tracker. Serve the folder as a static website. No build step or API key required.

## Version 2

- 50 ski destinations with searchable IKON destination discovery flags.
- Interactive snowfall pin map (Leaflet + CARTO/OpenStreetMap) sharing forecast periods and resort filters with the leaderboard. The map pins represent modeled mountain snowfall, **not** radar or verified resort snow reports.
- Resort detail popups and local saved-mountain watchlist.
- Cinematic mountain photography and responsive alpine dashboard.

**External resources:** live forecasts use Open-Meteo, map tiles come from OpenStreetMap's standard public tile service (subject to its [tile usage policy](https://operations.osmfoundation.org/policies/tiles/)), the Leaflet map library loads from a public CDN, and decorative mountain photos load from Unsplash. Network access is needed. If map assets are blocked, the forecast cards remain available. For production at significant traffic, switch to a commercial or self-hosted tile service.

**Pass accuracy:** the IKON and Base labels are an exploratory guide, not a determination of eligibility or remaining ski days. Verify access against the [official current season directory](https://www.ikonpass.com/en/destinations) and the [pass comparison](https://www.ikonpass.com/en/compare-benefits). Some worldwide multi-resort destinations are represented by a single approximate reference coordinate. Base candidates have deliberately conservative coverage pending a complete entitlement dataset.

**DADA:** the requested AnEntrypoint/dada package could not be independently verified in this build environment, so no unverified design automation was installed. The visual style uses project-local CSS.

Live forecast data is requested from [Open-Meteo](https://open-meteo.com/) for mountain coordinates. Forecast values are not observed resort reports. IKON pass information is an exploratory directory; verify eligibility, exclusions, and operating status with the official provider.

## Preview

```sh
python3 -m http.server 8080
```

Open http://localhost:8080 when serving this directory.

## Deploy

Upload the folder contents with `index.html` at the static site root. Network access is needed for weather requests and remote imagery. On API failure, the application shows an error rather than fabricated snowfall.
