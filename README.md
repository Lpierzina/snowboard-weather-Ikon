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

A playable ski-patrol game at `/powderhounds/`: one resort and four scenarios on it. Two are patrol shifts ("First Chair After the Storm"), from the storm briefing to the debrief in about ten minutes. Two are guided tours where the player leads five to ten guests down the same mountain: "Kestrel to the Cache", in bounds, and "The Hourglass Traverse", which leaves the resort through Hourglass Gully. Everything in it is fiction. It is not an avalanche forecasting, rescue, guiding, or training tool.

```sh
python3 -m http.server 8080
# open http://localhost:8080/powderhounds/
```

The built game is committed in `powderhounds/`, so the static site serves it with no build step. Its source is the Phaser + TypeScript + Vite project in `powderhounds-src/`.

The [Windows desktop edition](powderhounds-desktop/README.md) packages the same game offline in a Rust/Tauri app, with a portable executable and a per-user installer.

Xbox controller players can use the [controls and Windows test guide](powderhounds-src/XBOX.md).

Press **Tab** or hold **D-pad Left** in the field to [play as Moxie](powderhounds-src/docs/play-as-moxie.md). Run, follow scent, and signal finds in the same shift while AI controls the Lead. Switch back for human rescue tools and decisions.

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
| `P` | Operations map: Dimensional Map / Classic Top-Down Map (the 3D / 2D button beside Fit Resort) |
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
| 3D / 2D, beside Fit Resort | Operations map: Dimensional Map / Classic Top-Down Map. On an upright phone during a shift it stands above the zoom buttons, and steps aside while a sheet is open |
| Set Waypoint, Follow Route | On the selected zone or landmark's sheet. Follow Route is also beside the objective |
| Camera card, at the end of the crew strip | Patrol Camera: tap to open the photo, tap the photo for the next subject, tap the caption to pin, tap the cross to close. Info in the Tools tray shows a tool's photo without using it |
| Map / Field, Pause, Radio | Top right. The stick is in the field view, since one finger drags the map. Dismounting on the map goes to the field view, and with nothing in reach the map's action button is Field View |

**Two map views.** The operations map has two views of the same mountain, switched with `P` or the 3D / 2D button beside Fit Resort and kept in Settings. The **Dimensional Map** shows Stormline Ridge in relief, seen from the south looking up at the summit: a lit terrain mesh with the summit ridge and its peaks, North Bowl as a basin under its headwall, Hourglass Gully as a chute between rock walls, the Kestrel ribs standing between their chutes, the forest, the buildings and the lift standing on the slope. The **Classic Top-Down Map** is the flat sheet. Zones, closures, routes, markers, waypoints, the crew and every name are the same objects at the same world coordinates in both, and a click or tap lands on the same place in either. The field view is top-down whichever map is chosen. The Dimensional Map is what opens on a machine with graphics hardware; where WebGL 2 is missing the game uses the classic map and does not offer the switch, and where WebGL is being run on the processor the classic map opens first and the switch still works. Settings also has **Terrain detail**: Low draws a mesh a quarter the size, at one pixel per screen pixel on a high-density display.

The controls follow whichever input was used last, so a touchscreen laptop can switch between the two at any time. A phone held upright gets a bottom sheet for the briefing and zone details that folds to one row; on its side the sheet takes the right-hand side. Setting a waypoint on open snow, away from any zone or landmark, is still a right-click or Shift-click.

**Phones and tablets: the picture first.** A tablet, either way up, gets the same layouts as a phone (anything touched whose longer side is 1280 px or less); a bigger touchscreen keeps the desktop one. While something is happening the HUD keeps off the middle of the screen:

- **Touch a portrait to play them.** In the crew strip the Lead's portrait and Moxie's are buttons. The one you are playing has an amber ring; the other carries a small swap badge. Touch it and you are them. When the two cannot change places just then the portrait is dimmed and says why.
- **The mission panel folds to one row.** On a heli day and on Moxie's Day Off the panel opens by itself when there is something on it to press (the checklist at the helipad, the route board, a decision) and folds to its heading and one line of count once you are riding, driving or hunting: `Found 2 of 4 · flown out 1`, `Squirrels treed 3 of 8`, `Lap 2 of 3 · jumps matched 4`. A touch on the heading opens it and another folds it; a note to read says so on the fold (`Note: … · tap to read`).
- **On the Valley Road the panel is put away** and a slim bar across the top carries the distance, speed and jumps, so the sled and the road have the screen. Cut-scenes have it to themselves.
- **The Lead's camera buttons** sit in a column at the left edge above the thumbstick, out of the middle.
- **Two toasts at most.** A touchscreen shows the two newest messages, not a column of four down the picture.

`npm run powderhounds:mobile-check` starts the Valley Road Run, Moxie's Day Off, Moxie Takes Point and the default shift by touch at four sizes (phone upright and on its side, tablet each way) and measures it: no panel, bar or button on the middle of the picture (a toast may pass over its edge for a few seconds), a ceiling on how much of the screen the HUD stands on with the thumbstick and buttons counted in (45% on a phone upright, 50% on its side, 30% on a tablet; measured 35 to 48% on the phone and 15 to 28% on the tablet), the fold opening and closing, and a touch on a portrait changing who you play. It runs an emulated touchscreen in headless Chromium; none of this has been tried on a real phone or tablet.

Five scenarios are built in. Add `?seed=` to the URL or pick one on the storm board:

- `STORMLINE-0412` (default): the weather closes in and the helicopter is grounded. Where the snowcat spent the morning decides the ground evacuation.
- `CLEARING-0907`: the ceiling holds, so the airlift from Bench Landing Zone is available.
- `KESTREL-TOUR-0601`: Kestrel to the Cache, the guided tour described below.
- `HOURGLASS-TOUR-0801`: The Hourglass Traverse, the advanced tour described below.
- `FIRST-TRACKS-1001`: Day Off & First Tracks. Take Summit Express with Moxie and make up to ten laps on the open mountain. No guests to guide and no patrol assignments.

Both named patrol shifts bury one person. Other patrol seeds draw one, two or three (75%, 22%, 3%) from a random stream of their own, so the terrain, weather and landmarks of a shared seed are the same whoever is under the snow. Dispatch says how many are missing and the objective counts them off (`1 of 2 rescued`). Moxie's alert marks a find; the dig and the stabilising are still the patroller's to do, and when someone is still missing she ranges out again on her own. The shift only moves on to the evacuation when everyone is accounted for.

For testing, `?fixture=one`, `?fixture=two` and `?fixture=three` open a seed known to bury that many (`RESCUE-ONE-01`, `RESCUE-TWO-07`, `RESCUE-THREE-31`), and the storm board then offers all three.

### Day Off & First Tracks

Board Summit Express with `E`, Xbox `A`, or **Board Summit Express**. Meet Moxie as she comes off the tracked shuttle at Summit Station. Choose Homeward, North Bowl, Kestrel Chutes or Spruce Glades (Xbox: D-pad Up opens the HUD for navigation). The marker points toward the selected line, but riding off the exact centerline is fine. Use the Base Lodge runout to complete a lap, then board again or finish the day. `Tab` or holding Xbox D-pad Left switches between Lead and Moxie. Both Operations Maps remain available.

The [First Tracks implementation notes](powderhounds-src/docs/first-tracks.md) describe what this milestone covers, the remaining terrain and rescue work, and how to repeat the checks.

### Kestrel to the Cache

An in-bounds guided backcountry tour on the same mountain with the same crew: Summit Station, Kestrel Chutes, Spruce Glades, Cache Road, Base Lodge. The player is the Lead, the guests follow, Moxie sweeps behind the last guest, and Tomas is on call with the sled. Any seed that starts `KESTREL-TOUR-` is a tour; `KESTREL-TOUR-0601` deals seven guests.

**Plan.** The briefing opens the operations map on a tour plan: the in-game conditions for the two sectors on the route (a fictional game model), a starter line, and the guide's notes on three hazards. The line is a row of markers. Pick a marker tool (Waypoint, Regroup, Cliff, Rock, No entry) and click or tap the map to place one; select a marker to move it, switch it between waypoint and regroup point, or remove it. There are three starter lines (Main Chute, West Chute, and the Homeward bypass that skips the chutes). The route check walks the marked line over the same rock, timber, buildings, closures and debris the rest of the game uses, and names the leg and the reason when the line is broken or enters a closed sector. Markers are stored in world coordinates, so they stand in the same places in the field view.

Kestrel Chutes starts the morning closed. The Ridge Cannon tests it, Tomas rechecks it from Kestrel Notch, and only then can it be reopened. A shot never opens a sector by itself, and no result removes a cliff, a rock rib or a tree well. With the sector still closed the Lead can reroute or hold the group at the summit; Lead Out stays locked, with the reason, until the marked line is open.

**Summit.** Meet the Group at Summit puts the Lead, every guest and Moxie at Summit Station: Lead in front, guests behind, Moxie behind the last of them. The roster lists each guest by name, as skier or snowboarder, with a beacon check. A beacon is carried equipment, not a tracking dot: nothing in the game shows where a missing guest is. The descent starts when the player chooses Lead Out.

**Leading.** Guests ride the Lead's own recent track, linking turns either side of it with the same carving the lift riders use, and stop at the next regroup point instead of chasing the Lead into the next sector. Two commands talk to the group, on the keyboard and as thumb buttons: **Hold / Regroup** (`R`) and **Follow Me** (`T`). `G`, or Ride, follows the marked line to the next regroup point; steering takes over at any time. Each guest has an ability, a confidence and a tendency to follow, dealt from the seed. A confident guest drifts toward an unmarked powder pocket, a cautious one stops where the line is unclear or at the rope of a closed sector, and a slower one falls behind if the pace is pushed. Each of those is shown first (a marker over the guest, a line on the HUD, Moxie stopping to watch) and Hold / Regroup calls the guest back. Left alone it can become a lost guest, a fall, a tree-well burial or, on a loaded slope opened without control work, an avalanche. A run on a marked, checked line with the regroup points used has no incident.

**When the group is not whole.** Moxie breaks from the back of the group, goes to work, and says so on the radio and the Patrol Camera. Hold / Regroup gathers the rest of the group at a regroup point they can reach, and they wait there while the Lead goes back. A guest who is only lost is found and walked back. A guest who is hurt, in a tree well or under debris is found with the existing tools (Moxie's alert area, the Echo Probe, the dig, the stabilise steps), handed to Tomas, and taken by sled, or by Ines and the snowcat if called, to the Base Aid Station. An avalanche with more than one guest caught runs the multi-person rescue, with Moxie ranging out again while anyone is missing. Afterwards patrol flags a way out down the west chute that stays off the debris, and the marked line moves onto it, so finishing never needs closed terrain. The roster tracks each guest as with the group, separated, located, awaiting rescue, at the lodge, or handed off at the aid station.

**Headcount.** The glades lane keeps running downhill past the Cache Road turn; a guest who misses it has to be called back or recovered. The tour ends only when every guest is at Base Lodge or handed off at the Base Aid Station. The debrief gives the count, the route and regroup choices, the incidents and a short guest experience summary. The top result is for a clean, well-paced powder run; getting someone back earns credit, and no incident does.

**One more run.** After a clean final headcount at Base Lodge, **Take Another Run** starts an optional second descent without changing the original result. Lead the group to **Summit Express** and board once everyone is in the loading area. At Summit Station, choose the marked Summit Descent or an authorized run via **Kestrel Tow** or **Boulder Tow**. Moxie travels in the patrol's tracked shuttle and rejoins the group for the descent. A closed sector, required recheck, blocked exit, or tow weather hold can change the choices; the lift board shows why. There is only one bonus per tour. **Finish Tour** keeps the original result and leaves everyone at Base Lodge.

The same lifts carry the resort's existing ski and snowboard traffic in patrol shifts. In the field, stop near a loading terminal and press `E` or Xbox **A** when **Board** is available; `Esc` or **B** leaves the queue before boarding. Both maps show lift operations. Weather changes with elapsed game time and the scenario seed, affecting what you can see, guest pace on the bonus descent, and surface lift availability. It does not reopen terrain or trigger an avalanche by itself.

`?fixture=tour-five`, `?fixture=tour-ten` and `?fixture=tour-loaded` open a group of five (`KESTREL-TOUR-FIVE`), a group of ten (`KESTREL-TOUR-TEN`) and a morning when Kestrel Chutes is loaded (`KESTREL-TOUR-LOADED`).

### The Hourglass Traverse

An advanced tour on the same mountain, out of bounds and back in: Bowl Shoulder, Hourglass Gully, Hourglass Toe, through the timber below Spruce Line to Tower Three, Cache Cutoff, Spruce Glades, the glades runout and Base Lodge. Any seed that starts `HOURGLASS-TOUR-` is this tour; `HOURGLASS-TOUR-0801` deals eight guests on a morning when both ways in are posted open. It is a second tour definition (`src/sim/tour-hourglass.ts`) played by the same simulation, group movement, guests, Moxie, rescue steps and Patrol Camera as Kestrel to the Cache. The only new terrain is a ski trail from Hourglass Toe through the timber to Tower Three, and the gully's floor, cliff bands and rock shoulders, added to the shared map so all four scenarios stand on them.

**The gully is never called safe.** The board gives a fictional forecast, the storm loading and what the patrol saw, and says in as many words that nobody controls or sweeps the gully. The Ridge Cannon works North Bowl, in bounds, and nothing else. It cannot be aimed at the gully, and no result in the bowl changes what the board says about the gully.

**Two ways in.** Route A crosses North Bowl to the Rope Gate, with regroup points in the bowl, at the gate and below the pinch. It needs North Bowl open (cannon, Tomas's recheck, reopen) and the gate posted open. Route B drops in by the upper entry: steeper, with one regroup point before the Toe. It needs the entry posted open. A gate posted closed stays closed for the whole tour. No marker, tool or command opens it, the plan refuses a line through it, and the careful guests will not follow a Lead under the rope. A line that leaves the resort anywhere but a gate is refused too.

**Plan.** As on Kestrel, plus: five hazards in the guide's notes to mark (a cliff band, a rock shoulder, a dead-end bench and two stands of tree wells), a beacon and equipment check, the guests' abilities on the roster, and an alternate exit. At Bowl Shoulder the Lead has four calls: **Proceed**, **Reroute** (an in-bounds line: North Bowl and the glades, or Ridge Road and Homeward), **Hold** (wait at the top, for control work or for a second look) and **Cancel the Traverse**. Cancelling or rerouting ends with everyone accounted for and is scored as a decision. On a loaded morning it scores above going in, and the gully is never worth more than the careful line just for being the gully.

**Leading.** Three commands: **Hold / Regroup** (`R`), **Follow Me** (`T`) and **Slow the Pace** (`Y`). At a slow pace the Lead eases off to about two thirds of what the hill would give on that ground (`TOUR.slowPace`), gentle run or steep, the back of the group closes up, and careful riders take the roll-over and the pinch without stopping. At full pace they stop above an exposed pitch, queue behind one another, and wait for a word. In the gully the turns come tighter, powder hounds drift toward untracked snow where a hazard was left unmarked, and a hold at the pinch stands the group in single file. The roster uses six states: With group, Falling behind, Separated, Needs assistance, At lodge, At aid station. From the gate the Lead can still take the alternate exit and turn the group round before anyone is through it.

**Incidents.** None is forced: a marked line ridden at a sensible pace with the regroup points used has none. Left unmarked, the dead-end bench can lose a guest, the cliff band can injure one, and the stands beside the glade lane can put one in a tree well. On a loaded morning the gully can release on a group that goes in anyway, after the board, Tomas at the top and Dispatch at the gate have each said so. Moxie notices, leaves the back of the group and alerts on an area; the probe, the dig and the stabilising are the Lead's. Tomas rides the snowmobile only as far as a road goes (Bowl Bench for the gully, the Cache Road turn for the glades), parks it, walks in and pulls the rescue sled out by hand. Ines brings the snowcat only along cat roads, and takes the patient from Tomas at the Cache Road junction. Injured guests finish at the Base Aid Station.

**Debrief.** Seven headings: guests accounted for, route chosen, regroup decisions, separation incidents, rescue outcomes, guest experience and leadership decisions.

**Look.** Spindrift blows across the gully, riders throw heavier spray on the steep turns, Moxie wades through deep snow behind the last guest, and tracks stay in the snow. The Patrol Camera's captions follow the tour (the Lead reading the upper route, Moxie at Bowl Shoulder, Moxie searching the timber, Tomas with the patient). There is no photograph of the guests, so the group's moments (dropping in, regrouping, reaching the lodge) show the group's game icon with a caption, not a photo of someone else.

`?fixture=hourglass-five`, `?fixture=hourglass-ten`, `?fixture=hourglass-loaded` and `?fixture=hourglass-closed` open a group of five, a group of ten, a morning when the gully is loaded, and a morning when both ways in are posted closed. `?fixture=hourglass-expert` opens five strong riders (`HOURGLASS-TOUR-EXPERT`), the group the optional Hourglass Timberline exit from the Toe is offered to.

### Riding

On a tour the Lead rides on skis or a snowboard (chosen at the summit, or with `N` while stopped), and the ride carries momentum. Pointing down the hill picks up speed, turning across it checks it, letting go glides to a stop, and a turn takes time to make: tighter when slow, longer when fast. The hill works both ways: turned uphill the rider carries a little way on the speed they had, slows and stops, and no key climbs it. Going back up is done on foot, with **Walk / Hike**. On a patrol shift the patroller still walks and rides the snowmobile, as before.

| Input | Riding |
| --- | --- |
| `W` `A` `S` `D` or arrows, or the thumbstick | Steer. A light push on a stick is a gentle turn |
| `B`, or the Brake thumb button | Hold to skid to a stop |
| `N` | Change between skis and a snowboard, when stopped |
| `C`, a click of the right stick, or the Camera button on a touchscreen | Next camera: Third-Person Follow, Elevated Guided View, Tactical Top-Down. `K` goes straight to Third-Person Follow and back; `J` looks behind |
| `V`, or the Hike / Clip In thumb button (it takes the Brake button's place when stopped) | Walk / Hike: step out and carry the skis or board, uphill included. Again to clip back in. Only from a near standstill |
| `U`, the HUD button in the ride panel, or the eye button on a touchscreen | Riding HUD: let the panels step back while riding (Auto), or keep them all up (Full). Also in Settings |
| Controls, in the ride panel, or the `?` button on a touchscreen | The riding controls card |
| Game controller | Left stick steers by how far it is pushed, the d-pad steers like the arrows, A, B or a trigger brakes, X is Walk / Hike and Y is the Riding HUD. The right stick brings the whole HUD back up |
| Click or tap the snow, `G` | Ride to that spot, or along the marked line. On a climb it walks, and clips back in where the hill runs down again |

- **Skis and a board are two columns of one table** (`RIDE` in `src/sim/riding.ts`). Skis roll quickly from edge to edge and hold a tight radius. A board is slower to roll over, carves a wider arc with a deeper lean, and floats in deep powder. They are drawn differently too: two separate skis that tip onto their edges and lead with the inside ski, or a rider standing side-on over one board.
- **The hill is a force, not a speed limit** (`rideAccel` in `src/sim/riding.ts`). Each step adds up, along the heading: gravity times the grade under the rider (the pitch of the terrain times how far the heading points down its fall line, negative uphill), the rider's own drive downhill or push on the flat, snow friction, drag that grows with speed, and what a carve or the brake scrubs. Nothing in it looks at which way is up on the screen. Downhill that settles at a speed set by the pitch and the snow; on the flat a rider coasts and stops; uphill gravity and friction both pull against the speed carried in, and it runs out. It is stepped in fixed slices, so it rides the same at any frame rate.
- **Skis and a board climb differently.** A skier can skate on the flat (about 15 km/h) and herringbone up a gentle rise, fading to nothing by a grade of about 0.08. A snowboarder can scoot at walking pace on the flat and stops on any rise. Neither climbs a real slope.
- **Walk / Hike** (`HIKE`, same file) is the way back up: skis or board carried on a shoulder, about 16 km/h on flat firm snow, slower in powder and much slower the steeper it climbs (about 6 km/h on a steep pitch). It is offered when the hill has taken the speed ("Out of momentum"), it is the way back to a marker left above or up to a guest who needs help, and nothing is ever restarted for a missed turn. Cliffs, closures and the rest of the terrain rules stop a walker as they stop a rider.
- **The ride panel**, bottom left, gives the speed, the snow underfoot, the ground (rideable, steep, traverse, uphill, cliff edge) and what the rider is doing: accelerating, carving left or right, gliding, braking, uphill and losing speed, stopped, out of momentum, hiking. A phone has the same in one line beside the thumbstick.
- **Five snow surfaces** (`SNOW` in `src/sim/snow.ts`): groomed, fresh powder, deep powder, wind-packed and tracked. Each sets how fast the snow runs, how well an edge holds, how much snow a turn throws and what the track looks like. Which surface is where is read from the scenario's own sectors and storm data (`SnowField`), and snow that has been ridden becomes tracked.
- **Tracks and plumes** follow the path actually ridden: two narrow lines for skis, one broad band for a board. Snow comes off the outside of a turn or ahead of a skidded stop, more of it for a harder turn, softer snow and a board, and none in a straight line. Old tracks stay as faint ruts.
- **Trees, boulders, rock ribs and cliff bands are solid** (`src/sim/obstacles.ts`). A glancing touch is a bump that scrubs speed; a square hit at speed is a tumble and a couple of seconds on the snow, and neither hurts anyone. A brushed tree shivers and drops its snow, and trees standing in front of the player thin out so the rider is never hidden. Terrain is classed as rideable, steep and technical, cliff edge or impassable, and the readout says which.
- **The riding camera** looks ahead along three things blended together: where the rider is heading, the fall line of the slope under them, and the marked line over the next few hundred metres, turns and traverses included. It eases back with speed and on steep pitches, and frames the Lead in the upper middle of the part of the screen the HUD leaves clear, so the run-out is in view whichever way downhill points. Settings has a switch back to the classic view fixed on the player, and Reduced motion uses the classic view.
- **Guests** follow the Lead's line with turns of their own: strong riders carve harder, careful ones make longer, shallower turns, sit a little further back and give trees a wider berth (`TOUR.style` in `src/sim/tour.ts`). They obey the same hill: where the track climbs they slow, step out and walk it (`TOUR.hike`), so nobody slides uphill to catch the Lead, and the Lead waits at the top of a climb for the group to come up, unless a regroup point is a short ride ahead (`TOUR.crestSkip`), where they gather anyway. Moxie is on foot either way. **Moxie** keeps to the same ground: she goes round trunks, bounds through soft snow, eases to a stop and leaves paw prints that fade.

Every number is a tunable gameplay parameter in those tables and in the constants at the top of `src/game/WorldScene.ts` (`TRACKS`, `PLUME`, `CINEMA`, `QUALITY`). It is a game model, not a simulation of real snow or real skis, and the snow is invented for the game.

**Riding HUD.** While the Lead is riding, the middle and the lower middle of the screen are kept for the mountain. Mission status is top centre; Map, Pause, Controls and Settings top right, with the objective and the small map under them; the crew and Moxie down the left, with the Patrol Camera folded to its small card; the ride panel bottom left; the group commands (`R`, `T`, `Y`) and the eight abilities in a dock bottom right. Notices (a guest falling behind, out of momentum, a marker left above) sit in one line under the status bar. With the Riding HUD on Auto, cruising downhill fades the crew column, the camera, the map and the dock, drops the secondary crew cards and folds the objective to one line. Resting the mouse on a panel, tabbing into one, the right stick, `U`, or the "Abilities and panels" button brings everything back, and slowing down does too. Nothing steps back while there is an alert, a warning, a search or rescue, a tool being aimed, or something within reach to act on. The riding controls card shows for a few seconds on the first ride and then lives behind the Controls button; dismissing it is remembered.

**Staying on the line.** The next marker has a pulsing ring on the snow, chevrons run from the Lead along the marked line, and a marker off screen has an arrow on the edge of the clear part of the view. Markers are passed, not touched: riding by within about 60 m, or crossing the line between two of them, counts. Drifting off the marked line brings a warning before the group is led astray. If a marker is left above, the HUD says how far back up the hill it is, offers Walk / Hike, and where the ground allows names the place lower down where the line can be ridden back onto instead (regroup points cannot be skipped, since the group gathers there). None of it moves anyone: there is no teleport, and neither the walk nor the rejoin crosses closed terrain.

**Riding Playground.** `?seed=RIDING-PLAYGROUND`, or **Open the Riding Playground** at the foot of the Controls sheet (`H`), opens the mountain with no shift, group or incident and puts the rider straight onto the snow. Eight stations (keys `1` to `8`, or the panel) set the rider down on a wide groomed run, a six-gate course of linked turns with a clock, a stopping area that measures the stop, fresh powder, deep powder, wind-pack, a stand of trees and a field of boulders; `R` goes back to the top of the station. The panel switches between skis and a board, reads out speed, top speed, snow, ground, turn phase, lean, turn radius, time to speed, the last hard stop, edges, bumps and tumbles, puts guests on the lift for traffic, switches the camera, and changes the main riding numbers a step at a time with a reset. It also shows the frame time and how much thrown snow and track is live. `?fx=full` or `?fx=low` holds the thrown snow at one level instead of adapting it to the frame rate, for tuning and screenshots.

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
npm run powderhounds:mobile-check # phone and tablet: is the action in view? fold the panel, touch a portrait to change who you play
npm run powderhounds:camera-check # the Patrol Camera on both seeds: mouse, keyboard and touch, map and field view, missing photos
npm run powderhounds:title-check # the opening screen: four links on desktop, upright phone and phone on its side, by tap, mouse and keyboard, with screenshots
npm run powderhounds:tour-check # plays Kestrel to the Cache nine ways on a desktop and a phone-sized touch screen, with screenshots
npm run powderhounds:hourglass-check # plays The Hourglass Traverse nine ways on a desktop and a phone-sized touch screen, with screenshots
npm run powderhounds:terrain-check # the Dimensional Map: clicks, zoom, the switch to the classic map, all four scenarios, an upright phone, no-WebGL fallback, frame times, with screenshots
```

Every browser check opens on the map the game picks for the machine, which in a headless Chrome without a GPU is the classic one. `POWDERHOUNDS_MAP=dimensional` (or `classic`) in front of any of them starts every page in that view while retaining the in-game switch. `terrain-check` always tests both.

For renderer measurements, open the game with `?map=dimensional&perf=1`. See the [2.0 visual and performance comparison](powderhounds-src/docs/dimensional-map-fidelity.md), [stabilization notes](powderhounds-src/docs/dimensional-map-validation.md), and [repeatable Windows hardware procedure](powderhounds-src/docs/dimensional-map-benchmark.md).

`tour-check` plays whole tours through the page with real mouse, keyboard and touch events: a clean run on each kind of screen, a guest who misses the Cache Road turn (called back in one, lost and found in the other), a tree-well rescue by sled and by snowcat, an avalanche with two guests caught, and groups of five and ten. `--only clean,avalanche` runs some of them, `--speed` sets the simulation speed (3 by default), and `--captures <dir>` copies the named pictures there.

`hourglass-check` uses the same harness for the Hourglass: the map compared with Kestrel's, a clean run by each entry (desktop and phone), a group of five, a cancelled tour on a loaded morning, a reroute on a morning with both gates closed, and an injured guest, a lost guest and a tree-well rescue with the snowcat. It takes the same `--only` and `--speed`.

`touch-check` drives Chrome's touch emulation: real touch and pointer events, multi-touch included, but not a phone. It cannot show how the controls feel under a thumb, or what Safari on iOS does with its toolbars and edge swipes.

The poster is `powderhounds-src/art/moxie-leads-through-the-storm.jpg`, kept exactly as supplied (`npm test` checks its hash). The game serves three WebP files derived from it in `powderhounds-src/src/assets/title/`: the whole poster (1024 x 576), the upright-phone crop (568 x 576, from x = 456, right of the lettering) and a 48 x 27 blur used while the poster loads and to extend it on screens of another shape. `npm --prefix powderhounds-src run title-art` writes them again with ffmpeg; the poster itself is never rewritten. The screen's markup is in `powderhounds-src/index.html` and its layout in `src/ui/title.css`, so it paints before the game script has run; `src/ui/title.ts` wires the button.

**How the Dimensional Map is drawn.** `terrainHeight(x, y)` in `src/sim/terrain-height.ts` sculpts a visual heightfield from the same immutable resort geography and riding relief. One WebGL 2 canvas renders the lit terrain, draped roads and trails, instanced tree crowns, dimensional landmark and lift meshes, and layered distant ranges. `MapProjection` projects world points into a panorama that the game pans and zooms. `WarpGraphics` lays the overlays along the same surface, and inverse picking walks the sight line to the first ground it meets. The visual heightfield never feeds into riding or mission rules. The game runs without WebGL 2. On the Vite dev server, `/powderhounds/terrain-lab.html?controls=1` shows the terrain alone and lets you compare camera and lighting configurations.

Rebuild and commit `powderhounds/` whenever `powderhounds-src/` changes; `npm test` fails if the two drift apart. The rules of the shift live in `powderhounds-src/src/sim/` as plain TypeScript with no Phaser, DOM, or browser dependencies (the tours are `tour.ts`, `tour-terrain.ts` and `tour-scoring.ts`, a subclass of the patrol shift that reuses its zones, crew, search and rescue steps; each tour is a definition, `KESTREL_TOUR` in `tour-terrain.ts` and `HOURGLASS_TOUR` in `tour-hourglass.ts`, registered in `tours.ts`); `src/game/` draws them with Phaser and `src/ui/` is the HTML HUD. The mountain is painted at load by `src/game/art/` from the same world coordinates the rules use (`src/sim/resort.ts`); trails, zone outlines, status chips, markers and names are drawn live on top, so the painting never carries gameplay state. `?speed=` (0.25 to 8) scales the simulation clock for testing.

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
