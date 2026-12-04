# Dimensional Map GPU benchmark

The in-game developer panel is disabled by default. Add `?map=dimensional&perf=1` to show:

- CPU frame, scene-update, and terrain-submission time
- GPU frame time when `EXT_disjoint_timer_query_webgl2` is available
- draw calls, terrain triangles, and sprite instances
- terrain build time and an estimated buffer/texture footprint
- main-thread tasks longer than 50 ms over the last 10 seconds
- the active detail level, GPU renderer, and terrain-occluded actor count

`GPU frame unsupported/pending` is a valid result. Browsers and drivers may withhold timer queries. The resource figure covers known terrain buffers and mipmapped textures; WebGL does not expose program, driver, alignment, or compositor allocations, so it is an estimate rather than total process VRAM.

## Windows hardware run

1. Install Node.js 22 or newer and Chrome, clone the repository, then run:

   ```powershell
   cd powderhounds-src
   npm install
   npm run build
   npm run dev -- --host 127.0.0.1
   ```

2. Open the printed local URL with `/powderhounds/?map=dimensional&perf=1`. In `chrome://gpu`, confirm WebGL is hardware accelerated. The panel's renderer must not contain `SwiftShader`, `llvmpipe`, `software`, or `Basic Render`.
3. Record High and Low detail separately at the fitted resort and while zoomed into North Bowl/Hourglass. Pan and zoom continuously for at least 10 seconds, then leave the map still to confirm terrain draw calls stop.
4. Repeat on all four seeds: `STORMLINE-0412`, `CLEARING-0907`, `KESTREL-TOUR-0601`, and `HOURGLASS-TOUR-0801`. Record viewport, display scale, Chrome version, GPU/driver, detail, build time, CPU/GPU frame time, stalls, draw calls, triangles, instances, and estimated resources.
5. Run the automated dimensional checks against hardware Chrome:

   ```powershell
   $env:CHROME = "$env:ProgramFiles\Google\Chrome\Application\chrome.exe"
   $env:POWDERHOUNDS_GPU = "hardware"
   npm run terrain-check
   ```

The check writes `e2e-output/terrain/summary.json`. Do not compare SwiftShader frame times with hardware results or describe either as a hardware measurement unless `software` is false and `chrome://gpu` confirms acceleration.
