# PowderHounds character pipeline

The Character & Sprite Reference Board was used for proportions, palette, materials and role silhouette. No art was cropped from it. The bundled art is a procedural, articulated prototype. It is playable and editable, but it does not represent final commercial character art.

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
