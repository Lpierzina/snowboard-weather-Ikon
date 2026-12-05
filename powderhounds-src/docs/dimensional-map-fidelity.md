# Dimensional Map 2.0

## What the two references show

These are screenshots of different things: the December 5 game frame has browser chrome, the patrol briefing, and the North Bowl sheet open; the target is a composed 4:3 illustration with sparse labels. The comparisons below are qualitative, not a reconstruction of the illustrator's lens or survey geometry. Use matched renderer captures to compare changes.

| Aspect | December 5 game frame | Target illustration |
| --- | --- | --- |
| Camera and projection | Nearly head-on, with a steep exposed relief face and weak near/far change. | More foreground shoulder and depth, with the eye looking across a wide alpine face. |
| Width and scale | The usable mountain is a narrow column between dark, cut-off shoulders. | A wide interconnected massif; the base, forest bands, bowl and upper ridge establish scale. |
| North Bowl | A small white opening under the crest; little visual separation between headwall, shoulders and floor. | An asymmetric amphitheater with a sweeping headwall and a lower outlet. |
| Rock | Tall dark crests and thin repeating fins; an obvious gridded grain. | Thick irregular buttresses, warm facets, recesses and snow-filled gaps. |
| Snow | Flat blue-white fields with visibly regular contour lines. | Wind-smoothed faces, softer powder, shelf deposits and bluish shade. |
| Forest | A near-continuous fine-grain carpet with a few bright holes. | Individual evergreen crowns, dense stands, airy treeline, glades and open trails. |
| Infrastructure | Tiny flat markers and upright artwork. | Distinct grounded roofs, warm windows, terminal, towers and legible cables. |
| Light | Most foreground surfaces share the same cold palette; crest faces are dark. | Warm oblique light breaks up faces, with cool directional shadows and dark forest interiors. |
| Distance | A thin far ridge backing an abrupt near skyline. | Several offset ranges, pale distant summits and mist wrapping the valley sides. |
| Composition | Tall terrain squeezed by HUD panels; dark corners dominate. | Horizontal geography reads left to right with summit and base as top and bottom anchors. |

## Starting architecture

- `src/sim/terrain-height.ts` adds summit, bowl, West Horn, Hourglass and Kestrel visual relief to `relief.ts` elevation. It reads immutable resort geometry. Riding, collision and fall line do not import the visual height model.
- `terrain3d/heightfield.ts` samples a 12 m interior / 30 m skirt grid, bilinearly samples between vertices for map picking, and bakes normals, ambient occlusion and directional terrain visibility. High and Low index the same grid at different strides.
- `projection.ts` projects into a perspective panorama; the operations camera pans and scales it. Its inverse intersects the heightfield nearest-first and retains ambiguous intersections. The terrain vertex shader uses the same camera equation. Classic is the identity branch.
- `renderer.ts` starts with three submissions: procedural full-screen sky, indexed terrain with packed attributes, instanced scenery quads. `standing.ts` contributes gameplay scenery and visual filler; `sprites.ts` repacks Classic art into a GL atlas. Buildings/towers were quads; cables were separately drawn by Phaser. `masks.ts` bakes prop shadows; the terrain fragment shader also samples draped infrastructure and repeated procedural noise.
- `warp-graphics.ts` subdivides world-space paths before projection and culls occluded pieces through the shared projection. Small symbols keep screen shape. Phaser still owns the overlays, actor/marker handling and input.

## Review gates

1. **Camera:** actual 1366×900 images of legacy and three alternatives on unchanged terrain. Prefer visible bowl/entry/base and improved horizontal use with landmark picks under 3 m, without modifying world axes.
2. **Sculpt:** recognizable terrain-only bowl, thick Hourglass banks and distinguishable Kestrel channels; retain zone anchors, route coordinates, the Rope Gate ambiguity guard and heightfield cell counts.
3. **Surface:** no contour/grid look; distinguish exposed wind-pack, protected powder, rock snow and forest snow, with a consistent sun and independently testable storm presentation.
4. **Timber:** clustered silhouettes, clear existing corridors and glades, upper treeline, bounded instancing and Low LOD.
5. **Landmarks:** grounded roofs, tower tops and sagging cables rendered in 3D without moving existing markers; multiple depth planes behind the resort.
6. **Verification:** geometry locks, scenario/Classic/fallback checks; matched before/after evidence and High/Low draw counts, memory estimates, build, submission, synchronous draw and moving-frame measurements. Hardware results must come from a hardware backend.

## Result and design decisions

- **Camera.** Legacy is 30° / 1.80× / 21,000 m, Survey 36° / 1.08× / 17,000 m, Alpine 28° / 1.28× / 15,600 m, and the selected Cinematic 24° / 1.16× / 13,800 m (focus 1600, 2180). On the unchanged camera-lab terrain at 1366×900, fit zoom increased from 0.149 to 0.196 px per panorama metre (+31%). Survey exposed more slope but flattened the faces; Alpine sat between Legacy and Cinematic. Cinematic is the best balance of width, cliff depth, and base visibility. The perspective distance controls convergence; the fitted panorama scale determines view angle on a particular screen, so a separate FOV setting would duplicate the fit zoom. No horizontal or vertical *world coordinate* is scaled.
- **Landforms.** North Bowl uses offset cross-sections, a round headwall and a downhill outlet that fades into the approach. Hourglass gets thicker banks and shelves; the apron tapers around Rope Gate so the control remains pickable. Kestrel's individual ribs have different widths, leans and shoulders around the existing chute lanes. All of these shapes go through the same sampled heightfield, so the existing ray tests see them. True overhangs inside a gameplay zone would introduce a second surface the heightfield cannot pick. The cliffs intentionally remain single-valued; the separate, depth-tested rock meshes are at existing boulder sites. Neither the sculpt nor the boulders feed into riding collision.
- **Light and materials.** The renderer shades wind-pack, sheltered powder, ledge snow and timber snow with the same configurable sun that drives the terrain shadow bake and object shadow mask. Rock uses oblique strata and fracture normals rather than contour noise. The existing per-scenario storm value still controls direct light and haze. The scenery skirt and backdrop mist do not fog hazard overlays.
- **Scenery.** Instanced, vertical crown cards replace the Classic art on the dimensional pass. They have varied profiles and yaw, with a second card on High at close zoom and a smaller shared instance prefix on Low. Existing scenery coordinates are retained; filler is visual-only and checked against open runs. A single opaque mesh batch holds the dimensional landmarks, boulders, lift terminals, towers, and cables. Cables and chairs share the same span positions, and Classic keeps the original lift art.
- **Distance.** Three independent shaded mountain profiles move at different speeds with panorama pan. Their bases fade into haze, and soft clouds are visible through the gaps. The sky pass shades only pixels not already covered by terrain or solid objects.

The target remains a hand-painted perspective: its footprints, mountain spacing, vertical cliffs and mist are composed freely. The game's landmarks and routes cannot move to match that layout. The rendered lighting is subtler than the concept's warm side light, Kestrel's crests are still sharper than the painted buttresses, and the trees, building façades and distant ranges remain stylized at close range. The image is not used as a texture or an overlay.

## Reproduce the review

From `powderhounds-src`, start `npm run dev`. Open `/powderhounds/terrain-lab.html?controls=1` to choose a camera preset and adjust pitch, display relief, distance, focus, headroom, sun azimuth/altitude and storm. `?x=1200&y=1030&zoom=0.50` frames North Bowl; `detail=low` uses Low. The legacy preset reproduces the old *camera*, not the old art.

```sh
node scripts/fidelity-capture.mjs /tmp/powderhounds-review http://127.0.0.1:5173 review
node scripts/fidelity-capture.mjs /tmp/powderhounds-perf http://127.0.0.1:5173
npm run build
npm run terrain-check
```

For a true before image or performance baseline, run the capture script against a separate Vite checkout at `06ebf6e`. The harness uses the actual game and developer perf panel at 1366×900 with `CLEARING-0907`, plus the standalone renderer for terrain-only close-ups. The benchmark records seven synchronous draws per fit/detail case (median), browser-frame intervals through actual drag and wheel input (p50/p95), terrain build time, and the renderer's buffer/texture and timer query counters. A synchronous readback includes queue and readback time; it is not an FPS estimate.

## Matched performance measurements

Chrome 157, 1366×900 at 1×, same seed and input sequence. All results are from **ANGLE SwiftShader**, not a hardware GPU. Values are from one matched run per build; timings can vary between runs.

| Metric | High before → after | Low before → after |
| --- | ---: | ---: |
| Terrain triangles | 497,930 → 497,930 | 124,982 → 124,982 |
| Scenery and sky triangles at fit | 21,280 → 20,384 | 21,280 → 14,964 |
| Total submitted triangles at fit, including sky and props | 519,210 → 518,314 | 146,262 → 139,946 |
| Standing sprite / tree instances | 10,639 → 8,165 | 10,639 → 5,455 |
| Draw calls | 3 → 4 | 3 → 4 |
| Known buffer/texture memory estimate | 61.9 → 43.5 MiB | 57.6 → 39.3 MiB |
| One-off terrain build | 936 → 717 ms | 955 → 673 ms |
| CPU frame / scene update, panel snapshot | 34.92 / 2.86 → 34.78 / 3.43 ms | 40.96 / 2.57 → 38.72 / 2.36 ms |
| CPU terrain submission, fit median | 0.1 → <0.1 ms | <0.1 → <0.1 ms |
| Synchronous draw, fit / zoomed median | 937 / 867 → 842 / 701 ms | 523 / 550 → 471 / 452 ms |
| Resolved fitted WebGL timer query | 898 → 793 ms | 486 → 434 ms |
| Browser frame interval during drag and zoom, p50 / p95 | 867 / 1,700 → 717 / 1,433 ms | 550 / 1,117 → 450 / 900 ms |

The additional draw call batches 4,052 landmark, tower, cable and boulder triangles. Removing unnecessary forest instances offsets it at fit. A static view still submits no terrain frames. SwiftShader timings do not establish desktop responsiveness or 60 FPS headroom; use the [hardware benchmark procedure](dimensional-map-benchmark.md) on a machine where Chrome confirms hardware acceleration. Set `POWDERHOUNDS_GPU=hardware` in the capture script's environment to repeat the paired sequence there, and check `fit.map.software` and the recorded renderer before treating the sample as hardware data.

## Release checks

The production build and typecheck passed, along with 445 Vitest tests, 38 root Node tests, and all 150 real-browser terrain checks against the rebuilt static bundle. The browser suite checked both maps, the four scenario seeds and closures, route markers, waypoint placement, ambiguous-slope refusal, pan/zoom/Fit, touch and narrow layouts, detail settings, WebGL fallback and context restoration. An earlier browser run timed out during reload; the full retry completed without failures.
