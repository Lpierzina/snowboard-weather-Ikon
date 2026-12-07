# Play as Moxie

The Lead and Moxie are two persistent actors in the same shift. Switching changes
who receives the controls, not either actor's place on the mountain. The Lead's
existing controls, field camera, and rescue tools are unchanged.

## What to try

1. On the Hourglass Traverse, choose Ridge Road and Homeward, meet all eight
   guests, check their beacons, and lead out. In the field, press **Tab** or
   hold **D-pad Left** on a standard Xbox controller. Tap the D-pad normally to
   retain its existing field behavior.
2. With Moxie, steer, sprint, and jump. The dog-follow camera shows the ground
   and obstacles in perspective. Tactical view is available if you prefer the
   elevated view or WebGL cannot initialize.
3. If dispatch reports someone missing, compare scent strength across patches
   of snow. Surface traces can be interesting without being a find. At a
   surface guest, bark to alert the Lead; at an authorized burial indication,
   investigate to paw at the loose snow and mark an area.
4. Switch back for human-only actions, including probing, excavation,
   stabilizing, rejoining guests, and arranging transport. A marked dog alert
   is an area to check, not a confirmed probe strike.

On keyboard, use WASD or arrows to move, Shift to sprint, X to jump, Q to
focus, E to investigate, B to bark, and Esc to cancel or sit. Z/C orbit the
follow camera; minus/equal adjust distance and V selects Follow or Tactical.
See the [Xbox guide](../XBOX.md) for controller controls.

AI Lead follows the approved route, slows for gaps in the line, and waits for
headcount at regroups. If a gathered group is still holding, press **B** on
keyboard or **Y** on Xbox, or tap **Bark to continue** in the objective card
when prompted. The Lead calls the guests onto the next approved leg without
changing who you play. Routine AI regroups still resume on their own.
The Lead holds for a player decision at a backcountry access
gate, a blocked route, or a rescue decision. On a tour it gathers the guests
before approaching a nearby indicated find. It won't move the party down a
new line or use human rescue tools by itself. On a patrol shift it holds for
operations decisions and can walk to a marked alert if the approach is clear.

Switching is suspended during authoritative interactions and group/lift
transfers. That includes the dog shuttle in bonus-run logistics. Once the full
party regroups at the upper terminal, both characters are available again. The
Lead still has to authorize the next leg.

Pause keeps the current actor and both positions. Restarting a shift starts
with the Lead; the browser saves preferences, not mid-shift mission state.
The existing solo Riding Playground does not have Moxie in the field.

## Terrain and search model

The original route, collision, snow, and weather rules remain authoritative.
The low field camera reads the same visible height model as the Dimensional
Map. Moxie's jump never disables trunk, boulder, cliff, or boundary collision.
The added snowbanks and open hollow are authored heightfield features; the
mountain does not support tunnel or overhang collision, and Moxie cannot cut a
new passage through it. Scent strength is a fictional local cue tied to the
mission's search targets; it is not a real-world model.

## Verification

From `powderhounds-src`, run `npm test` for the deterministic simulation suites,
then `npm run build` and `npm run moxie-check` for the browser handoff.
Add `-- --canvas` to exercise the non-WebGL fallback, `-- --low` for Low detail,
`-- --seed KESTREL-TOUR-0601` to exercise the Kestrel tour, or
`-- --captures /path` to save gameplay footage with FFmpeg. With a Vite dev server running,
`npm run moxie-check -- --exercise --url http://127.0.0.1:5173/powderhounds/`
triggers one controlled separation through the existing tour simulation. The
player investigates, barks, and then checks on the guest as the Lead. The check
continues the same route to an eight-guest debrief.

On the dev server, `npm run moxie-check -- --rescue --url
http://127.0.0.1:5173/powderhounds/` uses the original Stormline avalanche:
after the normal response, Moxie investigates and marks the area, then the Lead
confirms and treats the casualty. `--seed CLEARING-0907` runs the other patrol shift.

The browser check uses standard Gamepad API snapshots and a simulated vibration
actuator. In the controlled exercises it drives the characters with normal
input, and uses the existing test pilot for setup and parts of mission completion.
Neither test certifies physical rumble, native Windows, or Steam.

The follow camera is built when first used and then reused. Low detail and
software WebGL reduce the terrain mesh and drawing resolution; the tactical
camera is available manually and takes over if the follow context is lost.
The original Dimensional and Classic operations maps are unchanged.
Use `?perf=1` to see the follow camera's submission, pose, overlay, particle,
geometry, and frame-time counters.

### Measuring performance

The browser check samples 80 `requestAnimationFrame` intervals per character
on the opening section of `HOURGLASS-TOUR-0801`, without recording. It reports
median and p95 wall-clock frame intervals, scene CPU time, renderer counters,
and a point-in-time JavaScript heap estimate. The chase build time is a
one-off total across several frames. Submission and pose timers measure CPU
work only; GPU time stays `null` when the browser cannot provide a reliable
disjoint timer query. The heap estimate does not include GPU allocations.

On the Linux cloud VM (four vCPUs, headless Chrome 157, 1200×760, SwiftShader),
the High run measured 333.2/450.0 ms median/p95 for the Lead and 216.7/383.3 ms
for Moxie. The Low run measured 350.0/583.3 ms for the Lead and 399.9/549.9 ms
for Moxie. Other browser verification was running on the same VM, so these
are observations under load, not a hardware target or a controlled estimate
of the chase camera's incremental cost. Both software WebGL views were slow.

In that Moxie sample, the chase rendered at 420×266 (adaptive scale 0.35):
16 draw calls, 70,582 submitted triangles, and 36 flakes. Scene update took
26.12 ms and chase submission 1.13 ms, with 0.20 ms for the dog pose and
0.70 ms for the snow overlay. The first build took 916 ms across several
frames. The sampled JS heap was 91 MiB; hardware GPU timing was unavailable.
Low reduced the sampled chase workload to 14 draws and 51,480 triangles,
but did not make software WebGL responsive on this VM.

With WebGL disabled in Chrome, the Phaser Canvas fallback measured
16.7/16.7 ms for the Lead and 16.7/33.4 ms for Moxie in the tactical view.
The Moxie scene update was 2.91 ms, with 21 live snowfall particles and a
77.5 MiB sampled JS heap. Use Tactical if the chase view is slow. Where the
browser allows WebGL to be disabled, doing so also avoids software WebGL in
the Phaser field renderer; the tradeoff is losing the low perspective view
and the Dimensional Map.
