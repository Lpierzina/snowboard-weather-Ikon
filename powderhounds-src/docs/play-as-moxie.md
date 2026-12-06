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

AI Lead follows the approved route, slows for gaps in the line, and waits for
headcount at regroups. It holds for a player decision at a backcountry access
gate, a blocked route, or a rescue decision. On a tour it gathers the guests
before approaching a nearby indicated find. It won't move the party down a
new line or use human rescue tools by itself. On a patrol shift it holds for
operations decisions and can walk to a marked alert if the approach is clear.

Switching is suspended during authoritative interactions and group/lift
transfers. That includes the dog shuttle in bonus-run logistics. Once the full
party regroups at the upper terminal, both characters are available again. The
Lead still has to authorize the next leg.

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
or `-- --captures /path` to save gameplay footage. With a Vite dev server running,
`npm run moxie-check -- --exercise --url http://127.0.0.1:5173/powderhounds/`
triggers one controlled separation through the existing tour simulation. The
player investigates, barks, and then checks on the guest as the Lead. The check
continues the same route to an eight-guest debrief.

On the dev server, `npm run moxie-check -- --rescue --url
http://127.0.0.1:5173/powderhounds/` uses the original Stormline avalanche:
after the normal response, Moxie investigates and marks the area, then the Lead
confirms and treats the casualty. `--seed CLEARING-0907` runs the other patrol shift.

The browser check uses standard Gamepad API snapshots and a simulated vibration
actuator; it does not certify physical controller rumble.
