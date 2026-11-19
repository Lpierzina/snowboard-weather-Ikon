# Powder Chase v3

Ski and snowboard forecast intelligence for 54 destinations. The forecast directory still works without an account or private browser key; optional serverless APIs add resilient weather delivery and confirmed email/SMS alerts.

## Implemented

- Global US/Metric display mode persisted in `localStorage`; calculations stay in canonical °C, km/h, cm, m, and meters of visibility.
- Batched Open-Meteo best-match forecasts at the directory's mountain reference elevation.
- Same-origin weather gateway with provider retries, edge caching, 24-hour stale serving, direct-provider failover, and a 48-hour last-good browser cache.
- Independent MET Norway Locationforecast fallback. It also appears in mountain model comparisons when Open-Meteo is healthy; fallback snowfall is an estimate derived from forecast precipitation type, amount, and temperature.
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
- Double-opt-in Powder Chase Alerts by email or SMS for saved mountains, configurable at 2, 6, or 12 forecast inches, with per-resort cooldowns and one-click unsubscribe.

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

Network access is required. For significant production traffic, review Open-Meteo's and MET Norway's terms and use a production tile provider or self-host tiles. Weather credentials are not exposed to the browser.

IKON labels are discovery aids, not access determinations. Verify current access, exclusions, resort operations, road conditions, and avalanche advisories with official sources.

## Preview and tests

```sh
python3 -m http.server 8080
# open http://localhost:8080

npm test
npm run check
```

## PowderHounds

A playable ski-patrol game at `/powderhounds/`: one resort, one shift ("First Chair After the Storm"), from the storm briefing to the debrief in about ten minutes. Everything in it is fiction. It is not an avalanche forecasting, rescue, or training tool.

```sh
python3 -m http.server 8080
# open http://localhost:8080/powderhounds/
```

The built game is committed in `powderhounds/`, so the static site serves it with no build step. Its source is the Phaser + TypeScript + Vite project in `powderhounds-src/`.

The game opens on a title screen, the "Moxie Leads Through the Storm" poster, with one button: **Start Patrol**. That opens the patrol briefing (the storm board), and **Open the operations map** goes on to the map as before. Nothing in the shift runs behind the title screen, so waiting on it costs no recon time, and it is shown once per page load: switching views, pausing and restarting a shift never bring it back. A `?seed=` link opens the title screen too, with that shift already selected in the briefing.

On a desktop, a tablet or a phone on its side the whole poster is shown as one picture, with its own POWDERHOUNDS / FOLLOW HER LEAD. lettering, and any screen left over is filled with the poster's storm blues. An upright phone gets the character side of the poster instead, with the title and tagline as live text under it. If the poster cannot be loaded the title, tagline and button show on the dark background.

| Input | Action |
| --- | --- |
| `W` `A` `S` `D` or arrows | Move. Vehicles stay on the route network |
| Click | Field view: move there. Operations map: select a zone or landmark |
| Right-click or Shift-click | Set a waypoint |
| `G` | Follow the route to the waypoint |
| `E` | Interact: mount, inspect, investigate, dig (hold), stabilise, load, hand off |
| `1`-`8` | Moxie search, recall, echo probe, patrol charge, ridge cannon, drone, snowcat, helicopter |
| `M` | Operations map / field view |
| Scroll, drag | Operations map: zoom and pan |
| `F` | Operations map: fit the whole resort (the Fit Resort button) |
| `Space` | Pause |
| `H` | Controls |
| `Esc` | Cancel targeting or close a panel |
| Hover or focus a crew card, a tool, or a crew marker on the map | Patrol Camera: preview that subject. Click a crew card to pin it |

Every action also has an on-screen button, and a locked button says why it is locked.

On a touchscreen the same actions are on screen, and the game needs no keyboard, hover or right-click:

| Touch | Action |
| --- | --- |
| Thumbstick, lower left | Field view: move. Lifting the thumb stops at once |
| Action button, lower right | Named for what it does here: Mount, Excavate (hold), Stabilise, Load Patient, Hand Off |
| Buttons above the action button | The tools the moment calls for: Moxie's Search and Recall and the Echo Probe during a search, then the Snowcat and Helicopter calls |
| Tools | Every ability, each with its name and what it is waiting for |
| Search, then tap the snow | Send Moxie. A bar with a Cancel button shows while a target is being placed |
| Tap | Field view: move there. Operations map: select a zone or landmark |
| One-finger drag, two-finger pinch | Operations map: pan and zoom. Neither ends as a selection |
| Set Waypoint, Follow Route | On the selected zone or landmark's sheet. Follow Route is also beside the objective |
| Camera card, at the end of the crew strip | Patrol Camera: tap to open the photo, tap the photo for the next subject, tap the caption to pin, tap the cross to close. Info in the Tools tray shows a tool's photo without using it |
| Map / Field, Pause, Radio | Top right. The stick is in the field view, since one finger drags the map. Dismounting on the map goes to the field view, and with nothing in reach the map's action button is Field View |

The controls follow whichever input was used last, so a touchscreen laptop can switch between the two at any time. A phone held upright gets a bottom sheet for the briefing and zone details that folds to one row; on its side the sheet takes the right-hand side. Setting a waypoint on open snow, away from any zone or landmark, is still a right-click or Shift-click.

Two seeds are built in. Add `?seed=` to the URL or pick one on the storm board:

- `STORMLINE-0412` (default): the weather closes in and the helicopter is grounded. Where the snowcat spent the morning decides the ground evacuation.
- `CLEARING-0907`: the ceiling holds, so the airlift from Bench Landing Zone is available.

Both of those bury one person. Any other seed draws one, two or three (75%, 22%, 3%) from a random stream of its own, so the terrain, weather and landmarks of a shared seed are the same whoever is under the snow. Dispatch says how many are missing and the objective counts them off (`1 of 2 rescued`). Moxie's alert marks a find; the dig and the stabilising are still the patroller's to do, and when someone is still missing she ranges out again on her own. The shift only moves on to the evacuation when everyone is accounted for.

For testing, `?fixture=one`, `?fixture=two` and `?fixture=three` open a seed known to bury that many (`RESCUE-ONE-01`, `RESCUE-TWO-07`, `RESCUE-THREE-31`), and the storm board then offers all three.

Skiers and snowboarders ride the lift and carve the open runs: skiers on two skis in tighter turns, snowboarders side-on on one board in wider heel-to-toe arcs. They are the same guests the terrain rules count, so they stay on open runs and out of closed zones. The Drone action flies a real sortie from the pad beside the Patrol Hut: it climbs, flies to the zone, sweeps it, and comes back to land. What it sees is filed as the sweep passes over it, and the same flight shows in the field view, on the operations map, on the minimap and in the crew column. It never marks where anyone is buried.

The Patrol Camera sits under the crew column (a compact card on a phone or a short window). It shows illustrative stills, not a live feed: a standby photo and an in-action photo for the lead, Moxie, Tomas, Ines and the snowcat, the helicopter, the Ridge Cannon, the drone and the Echo Probe, with a caption read from the current shift. Which photo is up is decided from the mission state alone, so the helicopter is only shown in the air, the cannon firing, or the drone flying while the game says so. An action in progress takes the camera from a pinned photo, a hover or keyboard focus previews something else for as long as it lasts, and when actions overlap the current one stays until it ends or a higher-priority rescue event starts. The camera never moves the map, reads nothing hidden, and changes no ability. The mapping of subject and state to photo and caption is `powderhounds-src/src/app/camera.ts`; the photos are 640 x 360 WebP files in `powderhounds-src/src/assets/camera/`, loaded the first time each is wanted, and a photo that fails to load is replaced by the subject's game icon and the same status text. The photos are original to this project: they were generated for it with an image model as one consistent set, and none is a photograph of a real person, patrol or resort.

Working on the game:

```sh
npm run powderhounds:install   # once
npm run powderhounds:dev       # dev server, prints the URL (…/powderhounds/)
npm run powderhounds:test      # simulation and input specs (Vitest, no browser)
npm run powderhounds:build     # type-check and rebuild powderhounds/
npm run powderhounds:e2e       # plays eight full shifts in Chrome against the build, the 1-, 2- and 3-person fixtures included (CHROME=/path/to/chrome)
npm run powderhounds:map-check # operations map framing, labels, clicks and field alignment, with screenshots
npm run powderhounds:touch-check # plays both seeds on phone-sized screens with touch events only, with screenshots
npm run powderhounds:camera-check # the Patrol Camera on both seeds: mouse, keyboard and touch, map and field view, missing photos
npm run powderhounds:title-check # the opening screen: three links on desktop, upright phone and phone on its side, by tap, mouse and keyboard, with screenshots
```

`touch-check` drives Chrome's touch emulation: real touch and pointer events, multi-touch included, but not a phone. It cannot show how the controls feel under a thumb, or what Safari on iOS does with its toolbars and edge swipes.

The poster is `powderhounds-src/art/moxie-leads-through-the-storm.jpg`, kept exactly as supplied (`npm test` checks its hash). The game serves three WebP files derived from it in `powderhounds-src/src/assets/title/`: the whole poster (1024 x 576), the upright-phone crop (568 x 576, from x = 456, right of the lettering) and a 48 x 27 blur used while the poster loads and to extend it on screens of another shape. `npm --prefix powderhounds-src run title-art` writes them again with ffmpeg; the poster itself is never rewritten. The screen's markup is in `powderhounds-src/index.html` and its layout in `src/ui/title.css`, so it paints before the game script has run; `src/ui/title.ts` wires the button.

Rebuild and commit `powderhounds/` whenever `powderhounds-src/` changes; `npm test` fails if the two drift apart. The rules of the shift live in `powderhounds-src/src/sim/` as plain TypeScript with no Phaser, DOM, or browser dependencies; `src/game/` draws them with Phaser and `src/ui/` is the HTML HUD. The mountain is painted at load by `src/game/art/` from the same world coordinates the rules use (`src/sim/resort.ts`); trails, zone outlines, status chips, markers and names are drawn live on top, so the painting never carries gameplay state. `?speed=` (0.25 to 8) scales the simulation clock for testing.

## Static deployment

Upload the deployment archive contents with `index.html` at the archive root. On a static-only host, forecasts fall back to direct Open-Meteo requests and the browser's last-good cache; the same-origin weather gateway, MET Norway fallback, and alerts require a host that runs the included `/api` serverless functions.

## Serverless weather and alerts

The included Vercel configuration runs the weather gateway and checks active alerts every six hours. Configure the names in `.env.example`:

- Upstash Redis or Vercel KV stores pending and active subscriptions.
- Resend delivers confirmation and forecast emails.
- Twilio delivers confirmations and forecast texts. Point the Twilio incoming-message webhook to `/api/alerts/sms` and enable Advanced Opt-Out so standard STOP keywords are enforced by Twilio as well as removed from application storage.
- `CRON_SECRET` protects scheduled alert delivery.
- `PUBLIC_SITE_URL` must be the canonical HTTPS deployment so confirmation and unsubscribe links cannot use a request-supplied host.

Email and SMS signups are inactive until the corresponding provider and storage variables are configured. The API never reports a successful signup when delivery is unavailable. Production operators remain responsible for sender verification, privacy disclosures, regional consent requirements, and Twilio/Resend account configuration.
