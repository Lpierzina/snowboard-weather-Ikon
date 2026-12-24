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
follow camera; Page Up/Page Down (or `]`/`[`) tip it up and down; minus/equal
adjust distance and V steps Follow, Tactical and her own eyes (see
[first-person.md](first-person.md#moxies-eyes)).
See the [Xbox guide](../XBOX.md) for controller controls.

## Looking around

In the Follow camera Moxie's view tips up and down as well as turning. On a
controller it is the right stick: across turns the camera, pushed away looks
up, pulled back looks down (Settings → Gamepad → Invert camera Y swaps the
two). The camera's distance, which that axis used to set, is now a held
**D-pad Down** (further out) and **D-pad Right** (closer in).

- **Up**: the boom comes down behind her until the lens is skimming the snow,
  and from there the view itself tips up. She is carried down the picture as
  it does, only until her paws reach the bottom of the screen, so she is never
  lost. The top of the picture goes from just over the horizon to well up the
  trunks of the trees in front of her: where a treed squirrel is, and where
  the slope above her goes.
- **Down**: the camera rises over her and looks down on the snow round her,
  nearly from above at the limit. Good for reading the scent ring and the
  ground she has already sampled.

The tilt stays where it is put. Unlike the turn, which comes back behind her
as she runs, nothing recentres it: a look up into the timber is held while she
runs under it. It moves with the hand, without easing. It is Moxie's alone:
the Lead's camera has its own tilt and takes no notice of hers. The Tactical
camera and the map are not tipped.

On a touchscreen there is still no turn or tilt for Moxie's camera, but there
is a **Camera** button for her, at the left over the stick on a phone on its
side and over her card held upright: the same button, in the same place, as the
Lead's. It names the view on screen (*Behind her*, *From above*, *Her eyes*),
says in its label which one a tap gives next, and steps them as V does. Before
it, her briefing told players to use "the camera button" and only the Lead had
one.

**On a phone the HUD keeps off her.** The camera frames whoever is played in
the part of the screen the HUD leaves clear, and on a touchscreen that part now
stops above the row at the foot (her card, the Camera button, the Lead's camera
row) as well as clear of the panels at the sides: before, held sideways, it ran
down behind her card and Moxie was often drawn under it. On a Pixel 7 on its
side the clear part now ends 60 px higher for Moxie and 52 px higher for the
Lead (`bar()` in `src/ui/hud.ts`).

![Tipped up: the treetops, with Moxie low in the picture](play-as-moxie/n02-tilt-up.jpg)
![Tipped down: the snow round her, and the ring](play-as-moxie/n03-tilt-down.jpg)

### In the timber

Hunting squirrels, Moxie is in among standing trunks, fallen logs, leaning
trees and boulders the whole way down, and the Follow picture stays up through
all of it. It used to give way to the view from above for a moment, now and
then, and come straight back: a flash of the map in the middle of a chase.
There were two causes, and both are gone.

- **Standing trees.** Her camera looks through them. A trunk behind her used
  to pull the camera in, and one right at her back left it nowhere to stand.
  Now a tree between the lens and her thins to a lattice round her, a tree at
  the lens is not drawn, and the tree she is standing under thins on the
  camera's side of her, so she is seen through it. The Lead's camera is as it
  was: it goes round a trunk.
- **Fallen and leaning trunks.** To the camera each was one box round the whole
  piece, as wide as the trunk is long and as tall as the slope it lies down, so
  a camera following her beside a log, or under a leaning tree, was "inside"
  it. Each is now only as solid as its wood. Boulders are still solid, as rock.

If her camera ever is left with nowhere to stand (in among boulders, say), the
picture now fades toward the view from above and back, as the Lead's does,
instead of cutting to it for a frame. With reduced motion it gives way at once,
as before.

![A tree at her back, seen through](play-as-moxie/n07-tree-at-her-back.jpg)
![Beside a fallen trunk](play-as-moxie/n08-beside-a-fallen-trunk.jpg)

`tests/moxie-camera-timber.spec.ts` plays a 200-second hunt down the real Wild
Mountain with her camera level, tipped up and tipped down, and asks that it has
a picture on every frame (158 frames of that hunt had none before). The code is
`reachAt` in `src/game/chase/rig.ts`, `cameraBlocker` in
`src/game/chase/collision.ts`, `woodSolids` in `src/game/chase/wild-site.ts`
and the solid-tree programme in `src/game/chase/shaders.ts`.

## How she moves and acts

**Her turns.** Her heading used to turn at a flat rate right up to where the
stick points and stop dead there, so every turn started and ended with a jolt,
in every view. Now her rate of turn is taken up and let go over a few
hundredths of a second, and as she comes onto the new line she turns no faster
than what is left of it allows: she slows onto it and never swings past. The
top rate, and how it falls off with speed, are as before (`DOG_TURN` in
`src/sim/moxie-player.ts`).

**Fallen logs.** Pushed hard into a fallen trunk she could clear, she used to
stand there for good until steered away; where two trunks lie in a V she could
not even slide off. Now, with the stick pushed well over (60% or more) and
getting nowhere for a quarter of a second, she hops it, high enough to clear it
(`DOG_HOP`). In the air in any hop she passes over whatever is lower than she
is at that moment, as riders do. A light hand still only noses up to a log and
works round it.

**Her acting.** A layer over her gait, in both views, picks what she does from
what is around her (`src/game/characters/dog-acting.ts`). The rules are not
touched; this is only how she is drawn.

- **Creeping.** On a squirrel close in front of her that has not seen her, and
  while she is slow, she creeps low, and stopped she crouches with her
  hindquarters wriggling.
- **Listening.** She stops on a sound and listens, her head cocked one way and
  then the other.
- **Nose to the wind.** With work to do and nothing to go on, she stands tall
  with her nose up into the wind, turned toward where it comes from.
- **Her head.** It turns to what she is on, and leads her round a turn.
- **Digging, four ways.** The way changes every few seconds and at each hole:
  forepaws in turn; both together in big scoops; from the side of the hole,
  the snow thrown out past her flank; and with her nose shoved in.
- **Shaking off.** Once everyone is dug out, or after she comes up out of the
  powder, she shakes the snow off when she next stands still: a twist from her
  head back to her tail, with snow thrown out all round her three times.

In the Follow camera her gaits blend into each other instead of switching, her
head turns and tips on its own, and the shake twists her coat about her spine
with her paws planted (`src/game/chase/dog.ts`). The field view has eight new
drawn poses for these (`src/game/characters/dog-art.ts`).

**Looking after the Lead.** When you play the Lead, Moxie watches the line
you are on and barks you off a lethal cliff, or runs to cut you off above it:
see [Moxie guards the Lead](heli-drop.md#moxie-guards-the-lead).

## Her nose, on the snow

While Moxie is played and out on the snow, her nose is drawn round her: a
see-through ring on the ground at her feet, lying on the terrain in the Follow
camera and flat in the Tactical one. Her status panel still says the same in
words and bars; the ring is the picture of it, where the player is already
looking. It is drawn on a canvas of its own over the mountain and under every
panel, and takes no taps.

**Squirrels (Moxie's Day Off).** The rules give her nose the nearest squirrel
not yet treed: which way, how far and how strong. The ring shows all three.

- The ring's colour runs from ice blue (nothing) through gold and amber to
  ember as the scent strengthens.
- A fan runs out from the rim toward the squirrel, with chevrons moving along
  it and a marker standing up from the snow at its end, so the direction
  reads even with the camera low. The fan is narrower and longer the stronger
  the scent.
- A plate under the ring has the bars and the words: `SQUIRREL · ahead left ·
  38 m`.
- A squirrel under the snow close by is marked where it is, with rings
  spreading on the snow over it: the place to dive in beside.
- With nothing on the air the ring is faint and says to head for the trees.
  When the run is over it is gone.
- **On a phone the words keep off her.** The plate goes under the ring when
  there is room there, and otherwise to the top of the part of the screen the
  HUD leaves clear, never over the ring: in the view from behind her, just over
  the ring is across Moxie herself. The room it is given also keeps out from
  under the passing messages and the buttons at the foot (`app.markers`).

![The ring on a squirrel](play-as-moxie/n01-nose-squirrel.jpg)

**Her ears, on the 2-D map.** Her hearing is far better than her crew's, and
in the Tactical camera the ring carries it (`src/sim/moxie-hearing.ts`):

- A ripple comes in toward her from each squirrel she can hear, up to four at
  once: one on the move or chirping out to about 160 m, one foraging quietly
  out to about 80 m, never one treed or tunnelling. The last call of someone
  under the snow comes in the same way, as a bearing only.
- The nearest squirrel she hears is labelled with how far it is.
- With nothing on the air but a squirrel in earshot, the plate says
  `Hears one ahead left · 40 m` in place of "Head for the trees".

**A steering hand, on the 2-D map.** On the north-up map a stick held within
about 30 degrees of something she hears or smells is bent most of the way
toward it, less and less out to the edge of that cone. The speed stays the
player's own, a stick barely touched (under 20%) is left alone, and the Follow
camera and her eyes are not helped at all.

![Ripples from the squirrels she hears, the nearest with its metres](play-as-moxie/n09-hearing.jpg)

**A search (patrol, tours, the heli-drop slide, the day-off rescue).** Here
the rules publish only how strong the scent is under her nose, and only while
her nose is down. That has not changed, and the ring is given nothing else.
What it adds is memory:

- Every patch she puts her nose on is kept for a while (about 75 seconds, the
  last 56 patches) with what she smelled there, and drawn where it was: a
  small blue ring for cold ground, a filled dot from gold to ember for scent,
  bigger the stronger. The ground already covered, and where it was warm, is
  on the snow to read.
- The rim of the ring is the meter: twelve segments, lit round as the scent
  grows.
- Which way the scent grows is worked out from those samples alone, by a
  least-squares plane through them with the fresher ones counting for more.
  When there is enough to go on (four patches, spread out, differing by at
  least one step of the meter) the ring draws a softer fan that way, wider
  when it is less sure, and the plate says `stronger ahead right`. A straight
  run of samples only says stronger ahead or behind; casting across the slope
  is what gives it a side.
- The plate also says `Warmer`, `Colder` or `Steady` against the last patch a
  few strides back, and `Investigate here` when the rules offer Investigate.
- The strongest patch she remembers has a pin in it, if she has moved off it.
- While she paws, the rim fills with how far through she is.
- With her nose up the ring fades to what she remembers, and goes once that
  is stale. A new shift starts with nothing remembered; a switch to the Lead
  and back keeps it.

The pointer in a search is a reading, not the answer. The scent in the rules
is patchy on purpose, and near the source the samples flatten out; the ring
says how sure it is by how wide and how faint the fan is. Nothing drawn reads
where anyone is buried: the browser check and the unit tests both look for
the buried place in what the ring holds, and it is not there.

![A cast across the debris: the trail, the meter and the reading](play-as-moxie/n04-nose-search.jpg)
![On the strong scent](play-as-moxie/n05-nose-strong.jpg)
![The same from the Tactical camera](play-as-moxie/n06-nose-tactical.jpg)

**A rescue with nothing to listen for (Moxie Takes Point).** Four riders are
under a slide with no transceivers, and the rules give her nose and her ears
what a dog would have: the strongest scent of anyone not yet found, with a
direction once it is strong enough and a distance once it has one, and the
last whistle, shout or radio crackle she heard. The ring shows whichever she
would follow.

- A scent with a direction is the fan, the marker and the plate, as for a
  squirrel: `HUMAN SCENT · right · 7 m`, then `STRONG SCENT` and `VERY STRONG
  SCENT` as she closes.
- Right over someone, nose down, it is `RIGHT UNDER YOU! · dig: Investigate`.
- A sound is a bearing and nothing else: a softer, wider fan and no distance
  on the plate (`WHISTLE · ahead`). It fades over five seconds unless she
  hears it again.
- A faint scent with no direction says so and says to put her nose down;
  with nothing at all it says to work across the debris.
- While she helps at a hole the plate reads `DIGGING · move to stop`. With
  all four found it reads `ALL FOUND`, and when the search is over it goes.

It remembers no ground here: the scent is given with its direction, so there
is no trail of samples to read. The storm shortens everything the ring can
show, by the rules and not by the drawing. See [Moxie Takes Point](heli-drop.md#moxie-takes-point).

Reduced motion (Settings) holds the ring still: nothing sweeps or pulses.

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
Map. Moxie's jump never disables cliff or boundary collision, and never lets her
through a standing tree. In the air she passes over only what is lower than she
is at that moment, such as a fallen log she hops.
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

`npm run moxie-nose-check -- --url http://127.0.0.1:5173/powderhounds/` (dev
server only) checks the tilt and the scent ring: on Moxie's Day Off it stands
her near a squirrel in the timber, reads the ring, tips the camera up and down
with the keys and with the right stick of a simulated controller, and lets the
camera out and in with the D-pad; on the Stormline shift it plays the real
opening to the avalanche, casts her across the debris with her nose down, and
compares the ring's reading with where the scent really is, which only the
check knows. `--captures DIR` saves the six pictures above; `--only hunt` or
`--only search` runs one half. The unit tests are `tests/moxie-camera-tilt.spec.ts`
and `tests/scent-hud.spec.ts`.

How she moves and acts is covered by:

- `tests/moxie-movement.spec.ts` (15 tests): each piece of acting and when it
  comes on, all four ways of digging coming round, the shake-off and when it
  happens, the gaits blending in the Follow camera, the head cocking without
  the body, her paws planted in a shake, and the new field-view poses drawn
  from every side.
- `tests/moxie-turn.spec.ts` (3 tests): a turn with no snap at the start and no
  swing past the line; a hop over a real fallen trunk on the Wild Mountain when
  pushed hard into it, and none with a light hand.
- `tests/moxie-hearing.spec.ts` (8 tests): what she hears and how far, the
  nearest first, nothing treed or tunnelling, a call from under the snow as a
  bearing only; the steering hand inside the cone, easing off toward its edge,
  and not outside it nor for a light stick; the plate's "Hears one" line, and
  quiet once the hunt is over.
- `tests/heli-tomas.spec.ts`: a played Moxie still trees all twenty squirrels on
  each of the three Keep Up with Tomas laps.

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
