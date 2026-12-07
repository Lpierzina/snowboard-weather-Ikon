# PowderHounds riding controls

The Operations Map is separate from the Lead's field cameras. Press **C** or click **R3** to cycle Third-Person Follow, Elevated Guided View, and Tactical Top-Down. Gear selection moved from **C** to **N**. If the right stick has turned Follow away from center, the first R3 click recenters it. Use the right stick to orbit and tilt; press or hold **J**, or hold **R3** in Follow, to look behind. Touch has Camera and Look Behind buttons. Rear glance does not steer the rider or change the selected camera. Moxie keeps her own controls and camera.

The last selected camera is saved. Settings lets you adjust Follow distance, recenter delay and speed, sensitivity, camera inversion, and how long a tapped rear glance lasts. Turn off auto-recenter to leave the view where the stick puts it.

## Snowmobile

| Action | Keyboard | Xbox | Touch |
|---|---|---|---|
| Mount or dismount at a stop | E | A | Action button |
| Accelerate | W / ↑ | RT | Aim stick and hold |
| Steer | A/D or ←/→ | Left stick | Aim stick |
| Slow down | S / ↓ or B | LT | Hold Brake |
| Reverse from a stop | S / ↓ or B | LT | Use the stick to turn |
| Recover | E, next to the sled | X | Action button |

Packed routes have the best grip. A full throttle grab on a deep, steep shoulder can bog down the track. Ease off and alternate forward and reverse, or step off and push. A tipped sled can be righted where it stopped. Neither recovery moves the sled beyond a gate or around an obstacle.

The sled stays on the marked network and its immediate shoulders. A signed route inside a closed sector and dense debris remain blocked. Foot travel and rescue tools still follow the existing mission rules; the sled is not patient transport. When stopped, wait for the **Riding on the rear pad** status if Moxie is at heel. If you leave before she boards, slow or stop again so she can catch up without sprinting after the sled.

Arcade handling is the default. Simulation Lite allows more drift and reduces powder traction. Snowmobile vibration can be set independently within the overall controller vibration and riding levels. Motion reduction and the Low graphics option still apply to field rendering.

## Validation

```sh
npm run powderhounds:build
npm test
npm run powderhounds:test
npm run powderhounds:dev
# In a second terminal:
node powderhounds-src/scripts/lead-follow-check.mjs
node powderhounds-src/scripts/snowmobile-check.mjs
node powderhounds-src/scripts/snowmobile-check.mjs --seed CLEARING-0907 --low
```

Both browser checks accept `--captures DIR`. The browser makes real game inputs; the Xbox Gamepad API is emulated, so those checks do not measure USB/Bluetooth latency or physical motor strength. On devices without the chase renderer, field sprites remain available and camera preferences stay saved.

### Performance and limitations

- On the VM's software WebGL renderer at 1200×760, the Chase renderer adapted to a 420×266 internal surface. In the Stormline High run, median scene CPU time was 18.3 ms walking and 26.6 ms riding; camera work was 0.2 ms and 0.1 ms, respectively. WebGL submission was 1.6 ms and 2.4 ms. The Clearing Low run measured 14.0/16.1 ms scene CPU time and 0.2/0.3 ms camera time. Median frame intervals were 213/227 ms in the High run and 135/147 ms in the Low run, using different weather seeds. These software measurements are not hardware frame-rate estimates. GPU timing was unavailable.
- A moving vehicle sample used 792 triangles, two vehicle geometry draws, three spray particles, and three track segments. Vehicle effects share the existing sprite batch and are bounded. Low graphics and Reduced Motion reduce visual work.
- In the Node microbenchmarks, a 60 Hz vehicle step with terrain and collision was 0.023 ms at p99. Five height samples were 0.007 ms, and one route/obstacle query was 0.002 ms at p99. The benchmark runner adds module export instrumentation overhead.
- Follow retracts and raises around solids and looks to either side when stopped. If there's genuinely no usable camera position clear of the rider and sled, a temporary elevated picture takes over while the Follow preference stays selected. Nearby buildings can still fill part of the frame: solid structures and warning signs are never faded. Ski framing still favors the fall line so carving doesn't whip the view side to side.
- The sled is patrol transport for the Lead and Moxie. Patient transport remains with the existing rescue tools and crew. Physics uses the simulation's accumulated snow classification, not visual weather particles.
