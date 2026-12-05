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
