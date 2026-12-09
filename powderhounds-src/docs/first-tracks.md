# Day Off & First Tracks

## Stage A: playable free-ride day

Use `/powderhounds/?seed=FIRST-TRACKS-1001` or choose **Day Off & First Tracks** on the scenario board. The Lead and Moxie start at Summit Express with the main lift ready. The radio greeting is optional and does not hold up the lift.

- Use the existing lift queue, chair, tows and tracked dog shuttle. Wait at the upper terminal until Moxie rejoins you. Public traffic is absent on first chair, ramps in after the reunion, and uses the existing lift and itinerary AI.
- Choose an open Homeward, North Bowl, Kestrel Chutes or Spruce Glades descent. Use either map and the route waypoint for orientation. The Lead can choose their own turns; there is no centerline-follow requirement. The lift puts the Lead at an upper station, the rider has to reach the selected sector on skis or a board, and the run must have real ridden distance and elevation loss before entering the Base Lodge runout.
- Stops, hikes and lift rides do not accumulate downhill distance. Switch to Moxie for her existing sprint, bound, jump, nose and bark controls; Lead waits in place until the switch back.
- Finish at Base Lodge or ride another lap. The tenth completed lap ends the day. The debrief shows measured distance, peak speed, clean carves, tightest clean carve, snow, falls and weather. Results are session-local.
- Weather uses the existing seeded forecast interpolator. The first chair begins at first light with a warmer horizon in Follow and a quiet wind bed. The surface tows can go on a weather hold; snow rendering by itself does not change run permissions. Simulated weather and time do not progress while paused.

## Verification

From `powderhounds-src/`, run `npm test`. `tests/day-off.spec.ts` rides all four offered itineraries, tests ten complete lift-and-descent cycles, and covers first-chair exclusivity, shuttle reunion, closure enforcement, weather and the character handoff.

For the browser smoke, start `npm run dev`, then in another terminal run `node scripts/day-off-check.mjs`. It opens the scenario from the board, boards using a simulated Xbox standard mapping, switches to Moxie, jumps, checks the Operations Map round trip, and completes a measured Homeward ride in Chrome. The Dev-only browser fixture feeds world-space move targets to the real rider for repeatability; it does not set actor positions or run results. The script prints a frame/scene/simulation sample and can save screenshots via `DAY_OFF_ARTIFACTS=<directory>`.

The committed web build is also what the Windows host stages. The browser check does not exercise a physical Xbox actuator, WebView2 or Steam Input.

One 1280 × 800 headless Chrome sample during the Follow descent took roughly 183 ms per frame on the VM's SwiftShader software renderer, with 12.4 ms for the scene update and 0.30 ms for the simulation. This is a software-rendering datapoint, not a hardware performance target or a comparison with the previous build.

## Remaining stages

- **B — Hourglass Timberline and the Hourglass Tour.** Hourglass Toe is at `(640, 2250)` and Patrol Hut at `(960, 4330)` in the shared coordinate system. The existing way east from Toe is Tower Trail, while Toe Trail approaches from Bowl Bench. Neither is the new downhill run. Sample the relief and solids south of the lower access first, design a coherent exit to the hut area, and audit the new corridor on both maps. Give it its own inspection and access state and test the optional tour exit against guest abilities, original entry gates and the existing alternative. No new trail, access exception or landmark relocation is in Stage A.
- **C–D — Natural features and jumping.** Select approaches and landings that do not interfere with existing routes, then extend the shared rider physics, animation and Xbox feedback. Moxie currently uses her existing safe jump rather than feature-driven takeoff.
- **E — Serious incidents and rescue.** Stage A only uses the existing recoverable rider falls. It does not create off-duty avalanche, cliff or tree-well casualties. Add an incapacitated Lead state, Moxie indication, authorized Tomas navigation, human stabilization/packaging and a verified Base Aid Station handoff as one end-to-end change.
- **F–H — Resort, progression and polish.** Validate rider spacing and weather interactions at higher traffic, add jump and clean-run scoring and persisted personal bests, exercise both maps on the expanded mountain, and profile native Windows/WebView2 with a physical controller.
