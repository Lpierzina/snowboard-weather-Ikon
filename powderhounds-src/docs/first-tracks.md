# Day Off & First Tracks

## Playing the day

Use `/powderhounds/?seed=FIRST-TRACKS-1001` or choose **Day Off & First Tracks** on the scenario board. The Lead and Moxie start at Summit Express with the main lift ready. The radio greeting is optional and does not hold up the lift.

- Use the existing lift queue, chair, tows and tracked dog shuttle. Wait at the upper terminal until Moxie rejoins you. The opening lift and first descent are yours; subsequent laps share the mountain with the public.
- Choose an open Homeward, North Bowl, Kestrel Chutes, Spruce Glades or Hourglass Timberline descent. Use either map and the route waypoint for orientation. The Lead can choose their own turns; there is no centerline-follow requirement. The rider must reach the selected line on skis or a board and rack up real distance and elevation loss before reaching its runout.
- Stops, hikes and lift rides do not accumulate downhill distance. Switch to Moxie for her existing sprint, bound, jump, nose and bark controls; Lead waits in place until the switch back.
- Finish at Base Lodge or ride another lap. The tenth completed lap ends the day. Results separate actual downhill riding from lift transport and carrying your gear.
- Weather uses the existing seeded forecast interpolator. The first chair begins at first light with a warmer horizon in Follow and a quiet wind bed. The surface tows can go on a weather hold; snow rendering by itself does not change run permissions. Simulated weather and time do not progress while paused.

- Kestrel Tow and Boulder Tow are named with their state (**Operating**, **Closing**, **On hold**, **Closed**) at every zoom on both maps and in the field view. On the maps each is drawn as a surface lift, not a chair: a dark line with dashes in its state colour that run while the rope turns, a loading disc with an arrowhead at the foot and a white unloading disc at the top. Point at one to light it; click it to pick it and read where it loads and unloads. This is drawing only: boarding, travel and closures are the lift network's, unchanged.
- People are drawn to scale against the mountain. In the follow camera the Lead, guests, Tomas, Moxie and the chairs they ride are drawn at 0.6 of their field-view size, and the trees 1.15× taller (about four body heights). The camera stands in by as much, so the rider fills the same share of the screen and the mountain around them looks bigger. On the field view, figures give up a little size up close (0.86) and none once you zoom out to the resort. Machines (snowmobile, snowcat, rescue sled) keep their size. Only the drawing changes: positions, riding, collisions, lift loading and unloading are untouched (`src/game/figure-scale.ts`).

## Momentum and natural features

- On Xbox, feather **LT** to brake and hold **RT** to tuck (the ride readout says **TUCK — Reduced Drag**). **A** still prioritizes existing context actions (including boarding, rescue actions and tools). On clear ground, hold **A** for rhythmic pole plants or snowboard kicks at low speed; tap it to jump (pop) once you're moving. The prompt bar names which before you press. First Tracks also offers a dedicated **RB** jump. The first run with a controller shows a riding card with every riding control; **B** puts it away for good. Keyboard: hold **Z** to push and tap **X** to pop. R3 cycles cameras; hold D-pad Left to switch riders. Moxie's existing controls remain separate.
- Grounded riding uses the established fall-line gravity. The old model charged all speed-dependent loss as quadratic air drag and imposed a large extra penalty when a turn command got ahead of the skis or board. The new model retains the same resistance at reference speed, moves part of it into high-speed snow shear, and ties extra turning losses to the severity of the maneuver. Tuck reduces aerodynamic drag and slows steering response; it does not add thrust. Ski and board pushes have separate low-speed caps, intervals and uphill cutoffs.
- Carved turns keep their momentum. Swinging from one traverse to the other through the fall line is carved however far the stick goes over; only a line asked back up the hill skids the skis or board sideways or strains the rider, as far as it points uphill. On a clean stretch of Homeward, eleven seconds of linked turns from a standstill averaged **51 → 88** (skis) and **46 → 100** (board) against about 112 riding straight. Snow friction came down (skis 6 → 3.6, board 7 → 4.2) and a full tuck takes more drag off (about 1.13 → 1.23 times the speed on skis, 1.08 → 1.15 on a board, where the hill is doing the work). Top speeds are unchanged. `tests/downhill.spec.ts` covers carving on groomed and First Tracks powder, the tuck, the flat run-out, a steep climb, pole push and board kick, and every natural jump reached from a standstill 120 back.
- The numbers below were measured before that tuning.
- A controlled four-second glide on groomed snow, starting at 65 m/s with no pushing or turning: on level ground, skis covered **157.3 → 164.6 m** and a board **152.0 → 159.2 m**. On a 14% downhill grade, upright exit speeds were **59.5 → 63.5 m/s** (skis) and **59.7 → 63.7 m/s** (board). The tuned tucked speeds were **70.3** and **68.1 m/s**, respectively. These are simulation units on the accelerated game clock, not real ski speed targets.
- Optional hits include the Bowl shoulder roll, Kestrel snow lip, Spruce powder pillow, Spruce Gap shoulder, three Timberline side hits and Lower Homeward roll. Ride the crown in its downhill direction with enough speed or go around it. Moxie can clear appropriately sized features with a running approach. The height renderer and flight simulation read the same snow profile; rock flanks, trees, cliff bands and closures are not jump shortcuts.
- Launch carries your actual approach speed and reads the terrain tangent. Gravity, limited aerial steering, landing slope and impact determine the result. A clean landing compresses the rider and keeps most speed; rough or hard landings lose speed or cause a recoverable fall.

## Hourglass Timberline

Follow Bowl Gate, Bowl Bench and Toe Trail toward Hourglass Toe `(640, 2250)`. The double-black gate is below the Toe, on its own branch. The standing timber hems in the cut; the tightest part has only 15 m cleared on either side of the line, with wider sections at the dogleg and the runout. The Patrol Hut `(960, 4330)` marks the finish. Follow Base Flats back to the chair for another lap.

The run has an independent patrol inspection and weather hold. It does not open the Hourglass Gully Rope Gate or replace Tower Trail or Toe Trail. Both Operations Maps draw the same route the simulation uses. At Hourglass Toe, **Take Hourglass Timberline** is available only if the whole group is strong enough and the gate, inspection and conditions permit. The original `HOURGLASS-TOUR-0801` booking keeps its mixed-ability party and Tower Trail descent. Choose **The Hourglass Traverse — Expert Group** (`HOURGLASS-TOUR-EXPERT`) on the scenario board to ride with a qualified party.

## Falls and rescue

Ordinary mistakes are recoverable. A high-energy collision or severe drop can end the Lead's day. In dry powder, a hard impact into a tree can leave the Lead in a tree well. Sustained blowing snow can load North Bowl enough to release under the same instability model used in patrol. Only contact with the moving slide can cause a burial; passing old debris does not roll for an injury.

Control switches to Moxie. For a surface incident, get within indication range and bark (**Y** on Xbox, **B** on keyboard) to alert Tomas. At a burial, work the scent after the slide stops and investigate the strong patch to indicate it. Dispatch can also start the response when the Lead misses a radio check. The HUD and radio show Tomas's actual progress: traveling by an authorized patrol route, approaching on foot, digging if needed, stabilizing, packaging and sled transport. If a normal route is unavailable, Dispatch can authorize a specific foot link, but never through an active slide. Moxie can bark to guide Tomas when a leg is blocked. She cannot become a patient. The session ends with the medical handoff at Base Aid Station. A rescue does not add a completed run or overwrite a record.

## Public traffic and weather

The public is released after the first descent ends. Riders leave the lodge one at a time on seeded intervals; there are at most 12. They use the actual lift queues and follow permitted itineraries, with individual gear, speeds and turns, and can lap again. A tow on wind hold takes no new riders. The weather forecast runs continuously across lift rides, and new route selections use current access. Traffic yields to rescue operations.

## Run scores and personal bests

The results panel reports ridden distance, vertical, peak speed, clean carves, landings, best air, falls and Moxie's natural jumps. Route exploration, landed features and clean runs earn points. Walking, lift transport, interruptions and closed ground do not earn points. A fast partial lap cannot set the fastest-descent record.

Use the results panel to ride again or finish the day. The personal-bests table reads a versioned local save on this device. A missing or damaged document never blocks play, and a document from a newer game version is left alone. There is no account or cross-device sync.

## Verification

From the repository root, run `npm run powderhounds:test`. The suite covers the ten-lap limit, existing patrol and tours, both surface lifts and Summit Express, weather, the route graph and closures, riding and landing physics, dog control, scoring and local storage.

For the browser smoke, start `npm run dev` in `powderhounds-src/`, then run `npm run day-off-check` there. Set `CHROME_PATH` if needed and `DAY_OFF_ARTIFACTS` to an existing directory to save gameplay screenshots. Set `DAY_OFF_VIDEO=1` to also record the jump and rescue clips after `npx playwright-core install ffmpeg`. The Vite-only fixture feeds move targets and stick directions to the real simulation and holds important frames for capture. It stages the dog jump and the controlled incident on surveyed approaches; the jumps, collision, Moxie's alert, Tomas's approach and treatment, and the evacuation all run through gameplay state. The fixture never edits results or the saved records.

Rebuild the checked-in site with `npm run powderhounds:build` and stage the same web bundle for the desktop host with `npm --prefix powderhounds-desktop run stage`. Chrome's emulated controller verifies the standard mapping only. Physical Xbox rumble, Steam Input and native Windows/WebView2 gameplay require hardware verification.
