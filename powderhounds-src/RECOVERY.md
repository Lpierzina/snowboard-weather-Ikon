# Patrol vehicle recovery

## Snowcat evacuation

Follow Homeward downhill to the signed **Base Aid Station** arm of Aid Station Y. The packed connector stays east of Summit Express, away from the loading queue. The original ski runout and lift access stay in service; the separate Lodge arm crosses the chairline higher up. The Operations Map, minimap, road signs and Follow Route use the same graph. Stop within the painted bay and select **Unload**. Reaching Base Lodge, driving past the paint, or stopping beside the bay does not hand off the patient.

Summit Express still boards and unloads at its original terminal height. The spans over the patrol crossings are raised locally; the higher summit-area tower and terminal coordinates are unchanged. The low canopy and rope at Summit Station mark the end of snowcat access, not an obstruction for lift riders.

The lift survey uses the snowcat's 188 × 96 × 102 world-unit envelope, up to 70 units below the rope for occupied chairs, and 8 units of headroom. The lower crossing is also driven on pitched and rolled ground, comparing the drawn snowcat mesh against moving occupied chairs. The surveyed Lodge approach has 28 units of canopy clearance on entry and 16 on guided departure. The snowcat backs out before turning at the Lodge; the collision guard also stops a manual turn that would swing the blade under the low canopy.

## Snowmobile

On packed snow and moderate powder the snowmobile carries momentum. If the track starts to dig in, back off the throttle or rock it with **B** (keyboard **Z**). Rocking builds recovery progress, not jump height. At a crawl, **Hold X + steer** (keyboard **X + A/D**) pivots the snowmobile as long as the skis and track have room to swing. Existing tip-over recovery is still available.

For a buried track, stop and dismount. Interact at the sled to take its recovery shovel, walk to the marked patch beside the track, and interact again. Finishing the short dig gives the machine a firm start without using any victim-rescue gear. Movement cancels the dig.

Use **D-pad Up → Call Tomas — Vehicle Recovery**, or the radio prompt near the stuck sled, if self-recovery isn't enough. Tomas keeps any active rescue or essential inspection assignment. Otherwise he rides to the sled, rigs a strap, pulls the machine to a nearby open groomed patrol road, and unhitches. The player can still shovel or rock themselves free before hitching; Tomas then stands down. If the road closes or there is no reachable drop, Tomas won't cut across it. The fallback is to keep the machine where it is and try the shovel or continue on foot. Recovery never delivers a patient or resolves a patrol objective.

The tow follows checked paths with a limited-length strap; it isn't a rigid-body rope or a vehicle reset. Physical gamepad vibration, Windows and Steam builds were not tested. Browser checks use Chromium's standard-mapped Xbox controller input and capture the actuator calls.

## Browser checks and performance

`scripts/recovery-check.mjs` supports `--case rock`, `--case shovel`, and `--case tow`. The test fixture selects the patrol's starting shoulder and heading. Driving, opening the radio menu, moving to the shovel marker, digging, and remounting are browser inputs, not writes to the game state. `--before` and `--sample-only` measure a stationary mounted comparison without video recording.

With Chromium/SwiftShader at 1280×720 on the Cache Road shoulder (27 samples after warm-up), baseline → updated median/p95 simulation cost was **0.10/0.20 → 0.20/0.30 ms**. Scene update was **17.56/27.93 → 20.98/34.64 ms**; chase submission was **2.24/2.85 → 1.44/2.20 ms**. A separate recorded test during an active tow measured **0.30/10.40 ms** for the simulation and **18.77/23.90 ms** for scene update. This is a short software-rendered sample, not a frame-rate or native GPU benchmark; the tow sample includes the return-to-trail transition.
