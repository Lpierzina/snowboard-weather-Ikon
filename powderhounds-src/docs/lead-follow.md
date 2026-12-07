# Lead follow camera

The existing Elevated Guided View is still the default. In the field, **K** toggles the Lead's Third-Person Follow and **J** gives a quick rear glance. On Xbox, hold **R3** from the elevated view to enter follow; hold **R3** again to look behind while riding, or tap to return to the elevated view. Use **View** for the Operations Map. On touch, select follow in **Settings** and use **Look behind** in the field. The map and Moxie's own camera settings are independent.

The right stick looks around the Lead and recenters when released. It uses the existing camera sensitivity and Y inversion. Steering in follow uses the downhill reference, so a held carve does not change direction during a rear glance. The camera, not the skiing or snowboard physics, changes when riding speed, slope or the nearby group changes. Reduced Motion removes banking and speed-driven widening and skips the camera's animated descent.

The camera widens moderately for nearby riders, with a small framing bias toward the visible group. Off-screen text describes known group members beyond the frame, not missing victims; terrain and solid geometry can suppress a cue. The chase camera temporarily retracts around obstructions. If there's no safe shot, it uses the elevated view until one is available. The classic map and elevated view also remain available without WebGL2 and during lift or snowcat travel.

## Browser checks and rendering cost

Run `npm run lead-follow-check` from `powderhounds-src` with the Vite game running. `npm run lead-follow-check -- --low --reduced` exercises Low detail with reduced motion. `--captures <directory>` saves gameplay screenshots and a short MP4 using system `ffmpeg`.

A headless Chrome run at a 1200×760 viewport used ANGLE/SwiftShader (software WebGL). The perspective renderer's adaptive resolution was 600×380 in the High capture. For each setting, the check sampled 32 consecutive callbacks in the same Hourglass standstill, first elevated and then in steady follow. The scene's measured frame time is a rolling average; the table summarizes that metric, not individual raw GPU frames:

| Settings | Elevated median | Follow median | Follow rig median / p95 | Follow draw submission median |
|---|---:|---:|---:|---:|
| High, normal motion | 74.6 ms | 137.0 ms | 0.1 / 0.4 ms | 0.44 ms |
| Low, reduced motion | 94.2 ms | 132.0 ms | 0.2 / 0.3 ms | 0.44 ms |

The shared terrain renderer took about 0.6 seconds of build work spread over its first use. These results show that full perspective rendering costs more on this software path, while the camera calculations themselves are small. GPU timer queries were unavailable; the table does not estimate discrete-GPU or Windows/Steam performance.
