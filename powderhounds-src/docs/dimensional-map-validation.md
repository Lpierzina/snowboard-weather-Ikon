# Dimensional Map stabilization

Validated against merge commit `8c7b625` (PR #30) and its pre-merge main parent `67318ed`.

## Verified implementation

- Simulation coordinates remain authoritative. PR #30 added only `src/sim/terrain-height.ts` under `src/sim`; no simulation module imports it. The renderer samples that visual height model without feeding height back into riding, routing, mission, or AI state.
- One `MapProjection` supplies CPU projection, inverse picking, overlay warping, camera bounds, and the camera constants mirrored by the three WebGL passes. The stabilized inverse recognizes both crossing and tangent surface intersections at folded and steep terrain.
- The renderer submits three draw calls when the terrain changes: sky, indexed terrain, and instanced standing sprites. High detail contains 497,930 terrain triangles; Low contains 124,982. The standing pass contains 10,639 instances.
- Terrain capability is probed when the scene starts. Terrain construction is deferred until the Dimensional Map is requested, then retained. An unchanged camera submits no terrain frame. Context loss switches in place to Classic 2D; context restoration rebuilds GL resources and returns to the selected mode.
- Map selection and waypoints remain application/simulation state, independent of the renderer. A map-mode transition reprojects the world point at the camera centre and preserves zoom relative to Fit Resort.

## Stabilization changes

- Inverse picking now retains tangent contacts instead of skipping to a farther surface, uses finer cliff sampling, and can report all surfaces on an overlapping sight line.
- Route-marker clicks are resolved from their projected overlay position, including markers whose ground is behind a nearer ridge. Ambiguous point placement is refused rather than snapped to the wrong slope and directs the player to press `P` for Classic 2D.
- Ground overlay strokes are cut where nearer terrain occludes them. Physical actors are hidden behind terrain while their map labels remain as HUD visibility cues. Critical rescue and route markers remain visible.
- Moxie's active-search distance is accumulated by deterministic simulation steps. The browser check now tests her investigative route from that value instead of undercounting a curved path from wall-clock samples.
- A held tour group is not counted gathered until each guest reaches the longitudinal slot and finishes moving laterally into formation. This corrects the observed transient stacking without changing riding physics or normal follow behavior.

## Performance scope

`?map=dimensional&perf=1` enables the developer panel. It reports CPU frame/scene/submission time, GPU timer-query results where supported, draw calls, triangles, instances, build time, estimated known GPU resources, long main-thread tasks, detail level, renderer, and terrain-occluded actors.

This cloud environment uses SwiftShader. Its timings are software-renderer diagnostics, not hardware GPU measurements. See [dimensional-map-benchmark.md](dimensional-map-benchmark.md) for the Windows hardware procedure.

The final 1366×900 software run reported an 882 ms terrain build and a 61.9 MiB known-resource estimate. High detail reported 909.3 ms fitted / 847.6 ms zoomed frame time and an 876.4 ms timer query; Low reported 520.8 ms / 547.5 ms and 482.7 ms. Both used three draw calls and 10,639 instances. These SwiftShader numbers diagnose instrumentation only and are not GPU hardware performance.

## Deterministic flake investigation

- **Three-burial Moxie search:** the simulation path was deterministic, but the browser check estimated her route from wall-clock samples. Slow frames could miss most of a curved cast and make it look like a beeline. `searchDistance` now accumulates active-search movement inside fixed simulation steps, and the unchanged investigative-distance assertion uses that value.
- **Hourglass spacing:** a guest was counted gathered up to 10 m before reaching the longitudinal slot and before finishing the lateral move into formation. The tour now counts the rider only at the feasible terrain-constrained waiting position. The final Hourglass suite observed distinct positions without relaxing its spacing assertion.

## Regression results

All browser suites below opened in the Dimensional Map. Runs used SwiftShader and were serial to avoid software-renderer contention.

| Suite | Final result |
| --- | ---: |
| `terrain-check` | 150 / 150 |
| `map-check` | 64 / 64 |
| `touch-check` | 408 / 408 |
| `camera-check` | 262 / 262 |
| `hourglass-check` | 566 / 566 |
| `e2e` | 571 / 571 |
| `tour-check` | 762 / 762 |
| Vitest | 440 / 440 |
| Repository Node tests | 38 / 38 |

Failures found during stabilization were investigated individually:

- Wrong zone/landmark targets after resize and an Hourglass Toe overlap were actual screen-space picking regressions and were fixed.
- Route moves snapping back to a nearby marker and a touch compatibility click changing selection after a view switch were actual interaction regressions and were fixed.
- Fit, radio, and toast checks sampled before SwiftShader produced the next frame; their waits now observe the intended state instead of weakening assertions.
- Tour and Hourglass runs exposed an actual deadlock when a nominal lateral waiting slot was not rideable. Gathering now uses the feasible terrain-constrained slot.
- Follow-on page-load timeouts after that deadlock were environment/test-runner consequences, not separate gameplay failures.

## Readiness

The interaction and regression gates are ready for the next environmental-art phase. Hardware GPU performance remains an explicit external gate: this environment can validate counters and software-renderer behavior but cannot establish Windows hardware frame-time headroom.
