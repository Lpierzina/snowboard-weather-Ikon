# PowderHounds character pipeline

The Character & Sprite Reference Board was used for proportions, palette, materials and role silhouette. No art was cropped from it. The bundled art is a procedural, articulated prototype. It is playable and editable, but it does not represent final commercial character art.

The Female and Male Lead, the choice between them, and the newer detail on Tomas and Moxie are described in [characters-and-lead-selection.md](characters-and-lead-selection.md), with asset formats, animation compatibility and measured cost.

## What stays authoritative

| What the player sees | Existing source | Presentation |
| --- | --- | --- |
| Lead position, direction and ride | `src/sim/types.ts` (`PlayerState`), `src/sim/riding.ts` (`RideState`); driven by `mission.ts`, `tour.ts` and `playground.ts` | A read-only adapter chooses a pose from actual edge load, speed, braking, fall timer, walking and interaction state. The equipment follows the same heading and binding positions as the rig. |
| Moxie | `src/sim/search.ts` and `src/sim/tour.ts`; `MoxieView` | Gait advances from distance covered. Search, investigate, alert, digging, return and rest follow the published state. The normal tour sweep/pacing is untouched. |
| Guests | `src/sim/guests.ts`, `src/sim/tour.ts`; `GuestState` and named `TourGuest` | Keeps current IDs, outfits, equipment, movement, spacing, lift and regroup rules. Ability and confidence affect the presentation of a turn, not steering. |
| Tomas and Ines | `src/sim/mission.ts`, `src/sim/tour.ts`; `TomasState` and `SnowcatState` | Tomas uses his actual position, assignment and sled/vehicle state. Ines is rendered inside the existing snowcat; if the Lead drives, the Lead is in the cab instead. There is no separate Ines world entity or active ski-guide assignment. |
| Surface and visibility | `src/game/WorldScene.ts`, `src/game/terrain3d/projection.ts` | Phaser Images keep the existing y-sort and Dimensional terrain-visibility registration. The feet are the placement anchor. When tilted, actor heading is the local tangent of the same warp used for actor position. |

No collision radii, inputs, scenario logic, AI, rescue timers, or simultaneous group sizes are changed. Existing skis/board separation, ruts, edge spray and pawprint pools are reused; the scene adds contact shadows and a bounded Lead bootprint pool. Ski tracks have two grooves and boards one. Powder size and hang time use existing snow feel with a local pitch modifier. Full-resort map markers have their own simple silhouettes and don't draw equipment.

## Source and build

- `src/game/characters/manifest.ts`: cast ID, role, visual look, equipment, clip/frame range and cadence, logical dimensions, directions, origins and LODs. A named guest indexes into the ten outfits by the scenario's existing `outfit` value.
- `src/game/characters/rider-art.ts`: human geometry, silhouette, fittings, clothing, patches, highlights and stance curves. `dog-art.ts`: quadruped geometry, fur markings, harness, tail/ears and gaits. `pose.ts`: state-to-pose rules, separate from the artwork.
- `src/game/characters/atlas.ts`: crops every runtime rig pose to one transparent 160 × 200 texel tile (80 × 100 logical units). Nominal ground point is (40, 69) in logical pixels; the Phaser origin is (0.50, 0.69). Directions are 32 clockwise samples from east with signed lean. Loop clips use indices 0–15; single-frame poses use index 0. Fall recovery samples the public countdown. Clip rates in the manifest are render sampling rates, not simulation rates.
- The atlas has 16 fixed slots, including the twelve preallocated lift-line guests. Four columns and four rows with gutters occupy a 648 × 808 RGBA canvas (1.997 MiB of raw texels; bookkeeping/driver allocations are additional). Slot stamps prevent unnecessary redraws. The High cadence is 20 Hz; Low and touch use 12 Hz. Equipment position and camera still update on every scene frame. A dirty atlas is submitted at most once that frame; unchanged, paused, off-camera, and full-resort actors are inexpensive. Rig paint and texture submission timing are exposed as render diagnostics, not GPU completion times.
- `src/game/art/atlas.ts` remains the asset source for terrain objects, the lift, vehicles, equipment, shadows, snow particles and markers. Vehicle occupants use the same human rig. The small crew/guest HUD portraits are cached crops of the matching rigs. The distinct, large **Patrol Camera** illustrations and title poster stay in `src/assets/`; they are not gameplay assets.
- `npm run build` in `powderhounds-src/` packages all rig sources into the local Vite bundle in `../powderhounds/`. The build has no runtime image service, font or AI requirement for characters. For a future desktop shell, bundle that directory and serve it at the existing `/powderhounds/` mount from the local origin. There is no Steam/desktop packaging project in this repo to validate.

## Final-art handoff

For authored replacements, start with Lead and Moxie and review rendered silhouettes at actual field zoom before spending time on seam and fur details. Keep source rigs, layer exports and material references outside the optimized atlas output. Use a single north-west key with a cool fill. Preserve each outfit's silhouette across views: rescue red/white and a technical pack for the Lead, blue layered support gear for Tomas, amber operations shell for Ines, orange harness and cream chest on Moxie. Give guests distinct coats, helmet shapes and packs, not just hue changes.

Deliver transparent PNG masters with consistent coordinates: 160 × 200 at minimum, atlas pivot (80, 138) in texels, square 192 px portrait masters, and a 2 px transparent gutter in the packed game pages. Export east-clockwise views and the manifest's clips; for a discrete sprite atlas use at least 8 directions (16 or 32 for Lead/dog) and bake separate slow/fast and toe/heel or signed-lean key poses. Keep board/skis out of body exports; put bindings on the supplied foot contacts. Direction, clip phase and edge should select authored frames through the same adapter. Check calf separation, pole plant, clean alpha, seasonal visibility, correct skin/fur and equipment consistency. Preserve the existing map silhouettes for far LOD. Prefer an offline atlas pack and lightweight sprite decode over individual full-size frame requests. Nothing in that swap should change a character's simulation position.

Tomas has no ski assignment in the current scenarios, and there is no on-snow guide role for Ines. The human rig supports either riding style if a future scenario actually publishes the role, equipment and motion. The existing camera gallery illustrations are independent from roster portraits. Dedicated art is still needed for final material detail, topology, studio-quality silhouettes and hand-authored transitions, especially skis-to-boots, rescue and the dog’s body/coat.

## Reproduce the evidence

```sh
npm run build
npm test
node scripts/character-check.mjs
POWDERHOUNDS_MAP=dimensional node scripts/character-capture.mjs --only tour
POWDERHOUNDS_MAP=classic node scripts/character-capture.mjs --only rescue
POWDERHOUNDS_MAP=classic node scripts/character-capture.mjs --only carve --no-video
```

The browser tools run the built game over loopback. `character-check` measures eight-guest muster at desktop High, desktop Low and a phone-sized touch viewport, and checks gamepad steering and braking by supplying controller input to the real browser polling path. `character-capture` drives the normal scenario UI and controls, uses the public view state to identify screenshot opportunities, and records the browser canvas/HUD via CDP with FFmpeg. Use `--out` to retain local captures, `--url` for a different bundle, and `--no-video` for screenshots only. Run browser checks serially on software-rendered hosts; other Chrome jobs change the wall-clock results. Full scene frame pacing includes terrain, weather, the HUD and browser rendering, and is not a GPU benchmark.

## Visual QA

The Hourglass tour captures at 1× show the red Lead, the line of eight named guests with distinct outfits and gear, and Moxie at the rear. The turn samples confirm a skier and snowboarder turning while all eight guest anchors are in view, plus a separate frame of the Lead steering. In the Riding Playground, a screenshot brackets two live downhill `carve` samples with right-edge intensity 0.48–0.49 (the existing 0.25× QA time scale makes screen capture possible without changing the riding model). Stormline captures cover Moxie sweeping and alerting, Tomas at the probe strike, and Ines waiting with the snowcat at Bowl Bench. Screen-space anchor checks exclude covered HUD areas, but cannot prove visibility behind other actors or scenery.

Compared with the board, the rigged prototypes preserve the role colors, winter equipment, rider stance and orange rescue harness. They read as illustrated rather than materially realistic at field scale. Shoulder patches and goggle hardware lose definition at far zoom, the cab occupant is small, and a guest can overlap another actor at a regroup or at the probe strike. Those positions are owned by the existing gameplay. The captures document live play; the low frame delivery from software WebGL does not demonstrate final animation fluidity.

## Measured cost

Chrome 157 with SwiftShader, eight guests at muster, 2.6-second samples. The unchanged comparison is `9a64508`. Other browser checks were running on the same VM; differences between whole-frame samples are not a controlled estimate of animation overhead.

| Profile | Unchanged browser frame p50 / p95 | New browser frame p50 / p95 | New rig paint + upload submission p95 |
| --- | ---: | ---: | ---: |
| Desktop High, 1440 × 900 | 150 / 350 ms | 133 / 183 ms | 17.7 ms |
| Desktop Low, 1440 × 900 | 200 / 267 ms | 133 / 233 ms | 20.5 ms |
| Touch viewport, 844 × 390 | 50 / 100 ms | 50 / 133 ms | 23.0 ms |

The atlas occupies 2,094,336 bytes of raw texture space. On frames that changed a pose, upload submission was around 9–12 ms at the median in these software-rendered samples; the median across all frames was zero because unchanged slots are not repainted. There is no hardware GPU, physical controller or mobile device result. Bundle JS grew from 1,860,228 to 1,898,517 bytes uncompressed. The clips delivered 30 browser frames across 7.8 seconds of riding and 13 across 6.6 seconds of searching; the exported MP4 cadence repeats delivered frames.

## Regression results

- Production build and typecheck passed. All 450 PowderHounds Vitest tests and 38 root tests passed. No existing assertions were changed.
- `STORMLINE-0412`: both staging variants reached the ground evacuation debrief. The timed WASD assertion failed on the shared software renderer (12 m and 18 m against the original `>20 m` assertion). The same assertion failed on the unmodified build (18 m). The subsequent movement, Moxie search/alert, probe, excavation and evacuations succeeded. Both variants reported no browser errors or failed asset requests.
- `CLEARING-0907`: the existing air-evacuation script passed the drone, search/alert, rescue, handoff and helicopter debrief sequence, including Play Again and refresh. No browser errors or failed asset requests.
- `KESTREL-TOUR-0601`: two desktop clean runs reached the full 7-of-7 debrief, 85/85 checks per run. Other runs on the shared VM missed the Lower Cache Road marker during the route edit. The underlying timing issue was not conclusively diagnosed; the existing suite and assertions are unchanged.
- `HOURGLASS-TOUR-0801`: the upper-entry route passed 70/70 browser checks with touch-only input, including a map round trip, all regroup points and all eight guests accounted for at the lodge.
- The terrain suite opened all four scenarios in Dimensional mode, checked marker projection and selection, switched to Classic and field view, persisted the mode, and verified Canvas fallback and terrain context recovery. The separate High/Low frame-time section timed out waiting for Fit Resort on both the updated and unchanged builds. High and Low field samples above used the existing graphics settings.
- The touch sizing suite passed 113/113 checks for smaller phones, rotation, changing toolbars, safe areas and a tablet. Simulated controller input exercised the original browser Gamepad polling, steering, and braking. The existing game stores settings and supports same-seed restart, but does not save in-progress missions.
- The focused title and Patrol Camera runs were not green: the title run had poster loading and readiness assertions fail; the Patrol Camera sizing run timed out during navigation to the game. Broader browser fixture combinations were not run to completion.
