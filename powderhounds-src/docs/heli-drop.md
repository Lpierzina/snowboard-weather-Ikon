# HELI-DROP — THE WILD MOUNTAIN

Choose **HELI-DROP — The Wild Mountain** on the scenario board, or use one of these seeds:

- `HELI-DROP-1201` — the trip as booked.
- `HELI-DROP-EXPERT` — a party strong enough for Eagle Spine and, with authorisation, Black Fang.
- `HELI-DROP-STORM` — a morning that starts on a weather hold.

The Lead, Moxie and four guests fly from a helipad at the resort to the Wild Mountain. The Wild Mountain is a second mountain in its own coordinate frame. The party drops at the summit, skis and rides one continuous descent, and is picked up in the valley. After a rescue, the patient is flown out instead. Everything is played. No stage is a cutscene and none is skipped by a script.

## Playing it

### The helipad

The helipad stands on a flat bench east of Base Aid Station. It is well clear of the lift, the snowcat road and the loading areas. `tests/heli-drop-plan.spec.ts` checks the pitch, the zones, the walkability and the distance from every lift terminal.

1. **The guests arrive on foot.** The four guests walk over from the lodge and the car park to the muster spot. Their names and kit are fixed by the seed:
   - Priya Raman: snowboard, expert.
   - Jonas Weller: skis, advanced.
   - Mei Okafor: skis, expert.
   - Dale Hutchins: snowboard, advanced.

   The booked seed's faults are fixed: Priya's transceiver is left in search, Jonas is on the wrong radio channel, Mei's chin strap is undone and Dale's transceiver battery is at 18%. Other heli seeds draw their faults from the seed.
2. **Meet each guest, then do their three checks.** The checks are the transceiver (battery, transmit, group check), the helmet and the trip radio channel.
   - A fault, such as a low battery, a chin strap or a wrong channel, must be fixed and checked again.
   - **GPS tracking is a separate line.** It is the operator's flight-following. It starts when the aircraft lifts and is never shown as the avalanche transceiver.
3. **Ready Moxie** in her harness, clipped to the cabin floor ring. **Take the pilot's briefing.** Then **board**.
4. **Explanation cards.** Each step has a card the first time you meet it. "Got it" stores it on the device (`powderhounds.heliDrop.learned`), and later trips skip the card. The check itself is never skipped. **Show explanations again** on the results screen brings the cards back.

On a pad, **D-pad Up** opens the panel. The D-pad moves through it, **A** presses and **B** goes back to the field. The panel shows one compact line per guest, with the one thing to do next with them. The checks of the guest the Lead is standing with are read out in full.

### The flight

The flight is the aircraft flying in real time:

- It spools, lifts and climbs out, then cruises to the Wild Mountain.
- It burns fuel the whole way.
- It holds on the pad or in a hover while the weather at its next landing zone is outside the flight limits.

During the flight you have these controls:

- **The pilot's questions are real choices.** "Recon pass first, or straight to the top?" A recon pass costs fuel and time. It reports what the snow looks like on each line. Without it, the couloir cannot be authorised.
- **Skip to the end of this leg.** The leg runs at simulation speed rather than jumping, so fuel, weather and the clock come out the same as if you had watched it. `tests/heli-drop.spec.ts` checks the skip against a flown leg. Skip is refused while the pilot is waiting for an answer.
- **Camera:** cabin, exterior or tactical. The mode is part of the trip's state; see *Remaining work* for how it is drawn.
- **The route board.** It shows each line with its rating, the hazards and what was seen from the air. A line the party, the weather or the authorisation does not allow is refused, with the reasons.

| Line | Rating | Needs |
|---|---|---|
| Glacier Bowl | Advanced | — |
| Eagle Spine | Expert | every guest expert |
| Timber Ghost Glades | Advanced / Expert | — |
| Black Fang Couloir | Extreme | base authorisation, a recon pass that found it stable, every guest expert, couloir weather |

The routes can also be closed by recon findings. **No drop: fly home** is always offered.

### The Wild Mountain

- **Size and frame.** The Wild Mountain is 4,400 × 10,000 world units, in its own frame. Its vertical across the play area is 4,218 units, against the resort's 2,125, or 1.98×. It has its own:
  - relief (`wildElevation`), slopes, rock bands and couloir walls, including collision;
  - treeline and forest;
  - open snow, snow field, natural features and scenery stream;
  - landing zones (7) and guide lines with their stops.
- **Same rules, its own geometry.** The resort's terrain queries answer from the Wild Mountain's geometry while a party is there. These are `terrainHeight`, `slopeAt`, `walkable`, the obstacle grid, the snow and the natural features. So riding, collisions, Moxie's nose and the rescue rules are the same code on both mountains. The resort's geometry, landmarks and coordinates are untouched (`tests/wild-mountain.spec.ts`).
- **Drop and descent.** The party is dropped at Summit Landing and rides one continuous descent to the valley pickup.
  - **The guests.** The four guests ride with the same riding model as the Lead: two on skis and two on boards, at their own abilities.
  - **Group orders.** The HUD and the pad offer:
    - **Hold.**
    - **Follow me.**
    - **Slow the pace.**
    - Spacing calls at the decision stops (together, one at a time).
  - **Regroup stops** count the group in. The Lead is told when someone is missing.
- **Switching to Moxie.** Hold **D-pad Left** to switch between the Lead and Moxie. While you play Moxie, the AI Lead holds at the next stop for the group. It never takes the couloir or crosses a closed line on its own: "Only the Lead commits to the Fang".
- **Incidents come only from modelled conditions.** The bowl rim's wind slab, for example, can release only if the party crosses the loaded rim together. That is the decision at Bowl Rim, so the call is the player's.

### Rescue

The rescue reuses the patrol's own systems:

1. Moxie searches the area and indicates the find.
2. The Lead probes, digs and stabilises.
3. The Lead packages the patient and tows them in the sled at walking pace, to the nearest landing zone the weather allows.

The aircraft lands only at a valid landing zone and only inside the flight limits. Otherwise it holds and says why. The patient is handed to the flight crew, and the base aid team takes over at the resort. Rules that keep the rescue honest:

- Nobody is carried by magic.
- Tomas stays on base radio at the helipad and never teleports.
- Moxie is never a victim.
- The group carries on to the pickup afterwards.

The tests check:

- the Lead's moves never exceed foot speed;
- the sled stays behind the Lead;
- every landing is at a valid landing zone with no hold;
- the patient's handover.

### The pickup and the end

At the valley pickup, the party boards the aircraft. The completion screen reads **WILD MOUNTAIN — DESCENT COMPLETE!** with the run's real numbers, as the sim measured them:

- the vertical lost from the drop to the pickup;
- the distance, time and top speed;
- the regroups made and missed;
- the guests who started and who reached the bottom;
- the incidents;
- how far Moxie travelled.

**ONE MORE HELI DROP?** is offered at most once, when fuel, weather and the day allow. Otherwise it says why not. Then the aircraft flies home and lands, and the results and debrief follow.

## Weather and flight limits

Each mountain has its own seeded weather profile through the morning: visibility, wind and cloud base. It is the same for the same seed. The trip runs on the game's accelerated clock, as the resort shift does: one simulated second is 20 seconds of trip time. The day starts at 09:00 and the last drop leaves at 15:00. The flight limits are **fictional game numbers**, not an operator's real minimums (`HELI_LIMITS`):

- 55 km/h of wind at a landing zone;
- visibility 0.45;
- a 150-unit ceiling margin;
- for the couloir, better than visibility 0.7 and less than 40 km/h of wind.

High, exposed landing zones close first in wind. The `HELI-DROP-STORM` seed starts on a hold, and the aircraft waits on the pad until the weather clears.

## Haptics

The aircraft adds these controller patterns:

- `heli-spool`
- `heli-liftoff`
- `heli-touchdown`
- `heli-skid`, for a touchdown on an exposed zone
- `heli-hold`
- `heli-downwash`
- `heli-shutdown`

Each one sits below every alert in priority, so a guest separation or Moxie's alert always comes through over the rotor. They are played through the existing haptics service and its settings. `scripts/heli-check.mjs` checks that the game asks the Gamepad API's `vibrationActuator` for effects during the flight. **Physical Xbox vibration has not been verified on real hardware.**

## Architecture

- **`src/sim/region.ts`** holds the active region and the shape a region fills in (`RegionTerrain`). With no region entered, every query answers for the resort exactly as before. Region code wraps itself in `withRegion`.
- **The party's region for the whole frame.** `App.enterPartyRegion()` enters it at the start of each frame and again after the sim step, so the HUD's readouts, the scene's drawing and the input all answer for the mountain the party is on. `HeliDropSim.step` enters the party's region and puts back whatever the caller had.
- **`src/sim/wild-mountain.ts`** holds the Wild Mountain's geometry, routes, stops, landing zones, scenery stream and place names (`wildWhere`).
- **`src/sim/heli-drop-plan.ts`** holds the plan and its pure rules:
  - the guests and their kit;
  - the checks and their faults;
  - the helipad site and the departure order;
  - weather, flight limits, landing-zone holds and route eligibility;
  - the bonus drop's rules.
- **`src/sim/heli-drop.ts`** holds `HeliDropSim`, which extends `MissionSim`. Riding, Moxie, probing, digging, stabilising and the sled tow are the mission's own. Heli-Drop adds:
  - the helipad stage and the aircraft;
  - the guests and the descent;
  - the extraction and the end.
  
  A proxy runs each outside call inside the party's region, so the HUD, the app and the tests never see resort answers for Wild Mountain points. Resort-only tools (drone, snowcat, cannon, charges) are refused by the sim, not only greyed in the dock. Small hooks added to `mission.ts`: `resumePockets`, `stepInactiveLead`, `afterStabilized`.
- **App and UI:**
  - `src/app/app.ts` handles `heliCommand` and puts the panel on the pad when a choice appears.
  - `src/app/heli-store.ts` stores the learned explanations.
  - `src/ui/heli-panels.ts` draws the panel and the debrief.
  - The haptics live in `src/app/haptic-patterns.ts` and `src/app/haptic-events.ts`.
- **Drawing.** `src/game/wild-view.ts` paints the Wild Mountain's ground from its own terrain:
  - hillshade from its heights, and rock drawn with sharp, broken edges;
  - the timber floor and the couloir;
  - the guide lines and landing-zone pads.
  
  It also plants the Wild Mountain's own trees from its own scenery stream, adds the names, and adds live marks for landing zones the weather has closed and for the next stop. `WorldScene` switches mountains by the party's region. It puts the resort's art away while the Wild Mountain is shown and restores it exactly afterwards. Nothing of one mountain is moved or scaled onto the other. The trip's helicopter is mirrored into the shared aircraft state the views already draw.

## Tests

- **`tests/wild-mountain.spec.ts`** (11): region isolation, the resort unchanged, the Wild Mountain's vertical, collision, snow, scenery and routes.
- **`tests/heli-drop-plan.spec.ts`** (12): guests, checks, GPS ≠ transceiver, helipad site, weather determinism, holds, landing-zone wind closures, route and couloir eligibility, the bonus rules.
- **`tests/heli-drop.spec.ts`** (17): one test per behaviour:
  - the checklist blocks boarding;
  - learned explanations are skipped but the checks are not;
  - GPS starts at liftoff;
  - the aircraft's continuity across regions;
  - the skip matches a flown leg;
  - the cameras;
  - no recon closes the couloir;
  - the storm hold;
  - a clean trip with the bonus;
  - the whole rescue;
  - the AI Lead never enters the couloir.
- **`tests/heli-app.spec.ts`** (10): the explanation store, the panels as the HUD renders them, the debrief, haptics mapping and priority, a trip's cues in order, resort tools refused, the shared aircraft, Wild Mountain place names.
- **`tests/hourglass.spec.ts`**: the scenario list includes the new seeds.
- **`scripts/heli-check.mjs`**: a browser check played with a simulated Xbox pad through the standard Gamepad API. It drives the real HUD with the stick, the D-pad and A:
  - the stick walks the Lead to each guest (round the aid station when it is in the way), and every meet, check and fix is done on the panel;
  - Moxie's harness, the briefing and boarding;
  - the pilot's question, the camera and the skip;
  - the route board and the drop;
  - **Hold** and **Follow me**;
  - riding to Bowl Rim with the stick, pushing with A and braking with LT;
  - the rim decision;
  - the Wild Mountain map.

  It asserts that:
  - every check ends ready;
  - the controller was asked for rumble during the flight (the calls are recorded; no motor is involved);
  - the HUD names Wild Mountain places;
  - the ground readout at the pickup is the Wild Mountain's;
  - there are no page errors.

  `--rest` rides the remaining descent at simulation speed with the stick-and-brake driver from `tests/heli-drive.ts`. It then plays the pickup, completion, bonus decision and results with the pad. The page runs at `?speed=3`, because software WebGL draws only about ten frames a second here. `--captures DIR` saves the screenshots below. It needs the dev server for the fixture:

  ```bash
  node scripts/heli-check.mjs --url http://127.0.0.1:5173/powderhounds/ --captures docs/heli-drop --rest
  ```

  The last run passed in about 14 minutes.

## Gameplay captures

The captures were taken from the live game by `scripts/heli-check.mjs` and are in `docs/heli-drop/`.

Each step through the descent complete screen was played with the simulated pad. `--rest` rode the remaining descent at simulation speed with the stick-and-brake driver from `tests/heli-drive.ts`.

| Capture | What it shows |
|---|---|
| `01-helipad.jpg` | The helipad on arrival: the aircraft on its pad by Base Aid Station, the guests arriving, the first explanation card. |
| `02-checklist.jpg` | The checklist mid-way. Faults found (Priya's transceiver in search, Jonas on channel 4) and fixed, with one line per guest. |
| `03-liftoff.jpg` | Lifting off. Everyone is aboard and nobody is drawn on the snow. GPS flight-following starts, with its own card. |
| `04-pilot-dialogue.jpg` | The pilot's question: recon pass or straight to the top. |
| `05-route-board.jpg` | Over the Wild Mountain after the recon: the route board, what was seen, and the refusals with their reasons. |
| `06-summit-drop.jpg` | Dropped at Summit Landing. The Wild Mountain's own ground and line, and its place names on the HUD. |
| `07-bowl-rim.jpg` | Ridden to Bowl Rim with the stick, A and LT. The group gathered and the next stop ringed. |
| `08-rim-decision.jpg` | The call at the rim: ski cut one at a time, or drop in together. |
| `09-wild-map.jpg` | The Wild Mountain's map: its legend, its lines, its landing zones and its names. No resort art. |
| `10-valley-pickup.jpg` | Everyone at the valley pickup, the regroups on the way, and the board button. |
| `11-descent-complete.jpg` | **WILD MOUNTAIN — DESCENT COMPLETE!** with the run's measured numbers. |
| `12-no-second-drop.jpg` or `12-one-more-drop.jpg` | The bonus decision. This careful descent ran past the last drop time, so the pilot says why there is no second drop and flies home. A faster descent gets **ONE MORE HELI DROP?**, which `tests/heli-drop.spec.ts` flies, at most once. |
| `13-results.jpg` | Trip results and the debrief, with **Fly again** and **Show explanations again**. |

## Performance findings

The numbers were measured in this repository's headless Chromium, with SwiftShader software WebGL, at 1280 × 800 and `?perf=1`. Software rendering makes every frame slow, so compare the rows with each other rather than reading them as real-hardware frame rates. `window.__powderhounds.fieldPerformance.wild` reports the Wild Mountain's numbers.

| Where | Median frame | 95th pct | Sim update | Trees drawn |
|---|---|---|---|---|
| Resort helipad (baseline) | 99.9 ms | 112.1 ms | 13.2 ms | — |
| Wild Mountain, Summit Landing | 78.3 ms | 88.7 ms | 10.1 ms | 1 of 3,797 |
| Wild Mountain, in the timber | 88.5 ms | 97.7 ms | 4.7 ms | 235 of 3,797 |
| Wild Mountain, whole map | 74.9 ms | 82.0 ms | 0.9 ms | 3,797 of 3,797 |

- **No regression against the resort.** On the Wild Mountain, a frame costs no more than at the resort. The resort's art is hidden rather than drawn underneath, so it costs nothing there.
- **The build is a one-off of about 1.5 s here.** It covers painting a 1,100 × 2,500 ground texture from 172,000 terrain samples and planting 3,797 props. It is not repeated, and it is released when the scenario ends.
  - The first version did the build on arrival, so a stall landed on the route board.
  - It now runs while the aircraft is between the mountains, where nothing is interactive.
- **Tree culling.** The trees are culled to the camera each frame, so in the field only the trees in view are drawn. The first browser run had 3,831 objects visible at the summit, before culling.
  - On the whole-mountain map every tree is drawn. It still measures the fastest here, because the ground texture dominates under SwiftShader.
  - On real GPUs, drawing the forest as masses on the overview, as the resort's overview painting does, would be the next step if the map is found to be slow.
- **Sim cost.** The Heli-Drop sim, with four guests riding the full riding model, Moxie, the aircraft and the weather, steps in 1–13 ms per frame. The figure is highest on the helipad, where the resort's own simulation also runs.
- **Ground resolution.** The first painting sampled the terrain every 16 units and smoothed it up, so rock outcrops were soft blurs at the field camera's zoom. Rock is now kept as a separate layer and thresholded per ground pixel with fixed-hash noise. Its edges are crisp and broken at no extra terrain-sampling cost.

## Remaining work

These parts are not done:

1. **A Dimensional (3D) Wild Mountain map.** The Dimensional Map's terrain renderer (`src/game/terrain3d`) is built for the resort. Its heightfield, projection and standing structures read the resort's `WORLD` bounds, buildings and lift. On the Wild Mountain the game uses the Classic map only. The map-mode switch there says so, rather than drawing the resort in 3D under the party.
   - **To do:** build a second `Terrain` inside `withRegion(WILD_TERRAIN)` with the region's bounds passed in, in place of `WORLD`. Skip buildings and the lift. Keep it alongside the resort's, and switch with `shownRegion` as the Classic map does.
2. **The follow (chase) camera on the Wild Mountain.** `chaseWanted` returns null there, so the Lead and Moxie use the top-down field camera. The chase camera samples the resort's heightfield. It needs the same region-aware terrain as item 1.
3. **A 3D helicopter and drawn cabin, exterior and tactical views.**
   - What exists: the aircraft is simulated in full (position, height above ground, rotor, fuel, holds), and the camera choice is a real part of the flight's state.
   - What is drawn: the existing helicopter sprite at the aircraft's position and height, with its shadow.
   - Not drawn yet: a modelled aircraft and views from the cabin.
4. **A minimap on the Wild Mountain.** The resort minimap is hidden there. `wildMinimap()` already makes the image; it needs a HUD slot and a position marker.
5. **Streaming the Wild Mountain's trees.** All 3,797 props are built at once when the party first arrives, and only those in view are drawn (see the performance findings). On a weak device, building them in chunks around the camera would spread the cost.
6. **Physical Xbox vibration** has not been verified on real hardware.
7. **Small HUD wording while aboard.** The party cards on the left still describe the Lead as "On foot" while seated in the aircraft. The Flight card and the panel give the aircraft's state.
