# HELI-DROP — THE WILD MOUNTAIN

Choose **HELI-DROP — The Wild Mountain** on the scenario board, or use one of these seeds:

- `HELI-DROP-1201` — the trip as booked.
- `HELI-DROP-EXPERT` — a party strong enough for Eagle Spine and, with authorisation, Black Fang.
- `HELI-DROP-STORM` — a morning that starts on a weather hold.
- `HELI-DROP-TOMAS` — **Keep Up with Tomas**: a day off with Tomas, no guests (see [Keep Up with Tomas](#keep-up-with-tomas)).
- `HELI-DROP-MOXIE` — **Moxie's Day Off**: just the Lead and Moxie, and you start as Moxie, with squirrels to tree (see [Moxie's Day Off](#moxies-day-off)).
- `HELI-DROP-POINT` — **Moxie Takes Point**: an avalanche rescue late in the afternoon with the Lead, Tomas and Moxie. You start as Moxie, and only she can find the four under the snow (see [Moxie Takes Point](#moxie-takes-point)).

Three call-outs are played on the same rules with the helicopter grounded. They are not heli-drops: nothing flies, and the Lead and Moxie go on the snowmobile or in the snowcat, so they have seeds of their own. They were `HELI-DROP-ROAD`, `HELI-DROP-NIGHT` and `HELI-DROP-SNOWCAT`; a link with any of these still opens the scenario, under its new name, and deals exactly the play it dealt before (see `src/sim/seed-names.ts`).

- `SNOWMOBILE-ROAD` — **Valley Road Run**: the Lead and Moxie take the resort's new fast sled down the valley road to four riders in tree wells at the foot of the Wild Mountain, with the snowcat ten minutes behind (see [The Valley Road Run](#the-valley-road-run)).
- `SNOWMOBILE-NIGHT` — **Night Avalanche**: the same fast sled at dusk up the River Road, between the mountain and the drop to the river, to three cars a slide has buried below the road. It is night by the time you are there, and the snowcat is ten minutes behind.
- `SNOWCAT-NIGHT` — **Snowcat Night**: the Lead drives the snowcat up the old East Road in the dark and a blizzard, with Tomas and Moxie in the back, to the lift crew buried at the top station; they sit the night out in the machine and drive it down in the morning (see [The Snowcat Night](#the-snowcat-night)).

The Lead, Moxie and four guests fly from a helipad at the resort to the Wild Mountain. The Wild Mountain is a second mountain in its own coordinate frame. The party drops at the summit, skis and rides one continuous descent, and is picked up in the valley. After a rescue, the patient is flown out instead. Everything is played. No stage is a cutscene and none is skipped by a script.

## Playing it

### The helipad

The helipad stands on a flat bench east of Base Aid Station. It is well clear of the lift, the snowcat road and the loading areas. `tests/heli-drop-plan.spec.ts` checks the pitch, the zones, the walkability and the distance from every lift terminal.

1. **The guests arrive on foot.** The four guests walk over from the lodge and the car park to the muster spot. Their names and kit are fixed by the seed:
   - Priya Raman: snowboard, expert.
   - Jonas Weller: skis, advanced.
   - Mei Okafor: skis, expert.
   - Dale Hutchins: snowboard, advanced.

   The booked seed's faults are fixed: Priya's transceiver is left in search, Jonas is on the wrong radio channel, Mei's chin strap is undone and Dale's transceiver battery is at 18%. Other heli seeds draw their faults from the seed.
2. **Check each guest in with one press.** Walk up to a guest and press **Check in** (A on the pad). The Lead meets them and runs all three checks: the transceiver (battery, transmit, group check), the helmet and the trip radio channel. A fault, such as a low battery, a chin strap or a wrong channel, is put right on the spot and checked again, and one message says what was found. The panel's step line counts the guests in ("0 of 4"), and a checked-in guest's line turns green.
   - **GPS tracking is a separate line.** It is the operator's flight-following. It starts when the aircraft lifts and is never shown as the avalanche transceiver.
3. **Board.** Once everyone is checked in, walk to the aircraft and press **Board the helicopter**. The pilot's briefing is given and Moxie's harness is clipped to the cabin floor ring. Then the guests, Moxie and the Lead **walk aboard**: nobody slides across the pad.
4. **Explanation cards.** Each step has a card the first time you meet it. "Got it" stores it on the device (`powderhounds.heliDrop.learned`), and later trips skip the card. The check itself is never skipped. **Show explanations again** on the results screen brings the cards back.

On a pad, **D-pad Up** opens the panel. The D-pad moves through it, **A** presses and **B** goes back to the field. The panel shows one compact line per guest, with the one thing to do next with them. The checks of the guest the Lead is standing with are read out in full.

### The flight

The flight is the aircraft flying in real time. It does not wait at the resort. The leg between the mountains is a short cut (about 1.2 s) rather than a long flight over empty map, and the Wild Mountain's Follow camera is built during it.

**The crossing is a snow flurry.** Over the last 620 units before the crossing the helicopter flies into a flurry: snow streams past and thickens to a whiteout. The picture changes mountain inside the whiteout, and it clears over about 2.2 s on the far side. It is the same both ways and in every flight camera. With reduced motion there are no flakes: the picture fades to white and back. It is only shown to whoever is riding in the aircraft (`FLURRY`, `stepFlurry` and `drawFlurry` in `src/game/WorldScene.ts`; `HeliDropSim.crossingAhead()` says how far off the crossing is and is read by nothing in the rules).

**The ride is eased.** The rules fly the aircraft straight from waypoint to waypoint at a fixed height over whatever snow is under it. Drawn as flown, it turned on the spot at each waypoint and rode every ridge and gully. The Follow camera now draws it, and rides with it, eased (`src/game/chase/flight-ease.ts`):

- its path is rounded through the turns and its nose comes round gently, so the bank the aircraft already shows builds and comes off smoothly;
- it holds a height over the lie of the country 600 units ahead and behind, not over each bump, and never less than 45% of its flown height over the snow right under it;
- it looks three seconds up its way (700 units at most) and starts up early for snow that would bring it under that floor. Left until the face was underneath, the floor threw it upward in one frame under the summit;
- below 8 units over the snow it is exactly where the rules have it, so it lands, loads and lifts on the spot;
- the camera behind it starts to rise for a ridge before it reaches it and settles back slowly (`HELI_SHOT.swell` and `lookahead` in `src/game/chase/heli-shot.ts`);
- the camera's height follows the aircraft's softly (`HELI_SHOT.follow`, `slack`, `catch`): when the aircraft lifts off, climbs or settles, it moves in the picture and the picture itself stays level, then catches up. It still aims at the aircraft where it really is.

Flown at 60 frames a second in `tests/heli-ride.spec.ts`, the camera's vertical acceleration on the ride in peaks at about 80 units/s². Before, it was 3,295 at lift-off and 14,064 over the face under the summit. That is measured in the test and in headless Chromium, not on a phone or with a real GPU. Not changed: the cabin and tactical cameras, and how the camera swings sideways in a turn.

The easing changed nothing in the rules. The view from above and the minimap show the aircraft where the rules have it. The rules' own flying did change later, to keep it over the timber: see *Over the timber* under *The aircraft*.

### The aircraft

The helicopter is drawn **1.2 times** the size it was (`CRAFT.size` in `src/sim/craft.ts`), in the rules as well as on screen: the seats, the door, the boarding spots and where people stand round it all scale with it. It is built in `src/game/chase/aircraft.ts`.

- **Outside.** It is a working machine, not a new one:
  - **Patina:** sun-faded and chipped paint, scuffed and rubbed edges, exhaust soot down the tail boom, oil streaks under the engine deck, rivet lines and panel seams. Close to, there is more: the white turned yellow aft of the cabin, the door rails scratched to the metal, grime round the door handle and streaked under the boom, packed snow on the skids, speed tape on the fin's leading edge and an oil streak down it, and the left cowling panel a replacement, a shade off the rest.
  - **Fittings:** grab handles and step plates; the registration **PWDR** on the boom; a pitot tube and antennas; skid shoes; the rotor head's links and the tail rotor's gearbox. Close to, also: a rescue hoist over the right door (its arm, drum, cable and hook), mirrors on stalks either side of the nose, a searchlight under the chin, cowling access panels with their fasteners, rivets along the band and the boom, and red and white stripes round the boom before the tail rotor (`details` and `patina` in `src/game/chase/aircraft.ts`). Far off, none of this is built.
  - **The white band** round the lower sides now shows near to as well as far off. At full detail no face of the hull fell in its band, so it was drawn only at low detail.
  - **On the map** (the 2-D side-on sprite, `heli` in `src/game/art/atlas.ts`) it has the same machine: the band yellowed aft, panel seams and rivets, the sliding door with its window, rail and handle, the operator's cross, chips and oil streaks, soot down the boom with a warning stripe and PWDR, speed tape on the fin, the rotor head's mast and swashplate, a beacon, the hoist and a cargo hook, and snow packed on the skids.
  - **The ski rack** on the left skid is a proper basket: rails, uprights and straps, with the party's skis and boards standing in it.
- **Inside.** It has a cabin and a cockpit:
  - **The cabin:** benches and belts, the floor ring Moxie's harness clips to, a padded lining and the doors' frames.
  - **The cockpit:** the instrument console and its screens, the windscreen frame, and **Kai**, the pilot. Kai is helmeted, with a headset and mic and the harness done up. One hand is on the cyclic stick and the other on the collective lever, feet on the pedals.
  - `tests/aircraft-visual.spec.ts` checks that every part of Kai and the cockpit is inside the shell.
- **Sound** (`src/app/heli-sound.ts`, played in `src/app/audio.ts`). A turning rotor is heard as four layers:
  - the slap of its blades, as fast as they pass;
  - the turbine's whine, which leads the rotor up as it spools and falls behind it as it stops. It is a middling note, not a whistle: 380 Hz at idle to 1.9 kHz at full speed (it was 700 to 5,200), a sine with a breath of band-passed noise on it, pulsing with the blades, its pitch wandering a few cents so it never sits still. It sings out while the turbine spools up and settles back to 40% within a few seconds of steady flight (`easeSpool`, `HELI_SOUND.steady`), so a long flight does not drone;
  - the buzz of the tail rotor;
  - the roar of its wash on the snow, loud only when it is low over the ground.

  The sound is loudest close up and dies away with distance, the high parts first. From inside the cabin it is heard through the shell, muffled and lower. Nothing is heard once the rotor stops, or on the results, briefing, title or pause screens.
- **Dust-off.** On lift-off and as it settles, its downwash tears loose snow up off the ground under the disc in a cloud that blows outward and hangs. The cloud thickens the lower and faster it climbs or settles, and fades out by about 110 over the snow. The rotor idling on the pad raises a little; a stopped rotor raises none (`DUST_OFF` in `src/game/chase/machine-visuals.ts`, `wash` in `src/game/chase/snowmobile-effects.ts`). The map view puffs snow round it at lift-off and touchdown too, but not with reduced motion.
- **Heads down under the rotor.** Anyone on foot under a turning rotor goes in bent low:
  - walking, they **duck** with a hand on the helmet;
  - standing, waiting or on the radio, they **crouch**;
  - on skis they keep both poles planted.

  This covers the Lead, Tomas, the guests and whoever the player is not playing. It happens only within the disc's reach while the rotor turns faster than a slow idle and the aircraft is near the ground (`underRotor` and `DUCK` in `src/game/chase/aircraft.ts`; the `duck` and `crouch` poses in `src/game/characters/rider-art.ts`).

#### Over the timber

The aircraft flies **clear of every tree**, the giant ones too (task #77 made a quarter of the trees on every map one and a half to three times the usual size). How tall each tree is drawn is in `src/sim/canopy.ts`, and the rules fly by it (`HELI.canopy`, `overTrees` and `treesAlong` in `src/sim/heli-drop.ts`):

- **Off the pad it goes straight up** until its skids are 40 over the highest tree within 220 of its middle, which covers its rotor, its tail and the widest crown. It also climbs high enough for the first stretch of its way out, so it never has to stop and climb again.
- **On the way** it looks six seconds ahead, at least 400 units, and climbs for what is coming. It climbs faster the higher it is, up to 150 a second. If it is still not clear it holds where it is until it is, and the panel says *Climbing over the timber*.
- **Onto a pad it comes over the timber**, then **straight down** into the clearing: fast from high up, slowing as it nears the snow.
- The medevac does the same at its own pad.

The flights take a little longer than they did. In Moxie Takes Point the four are all out about 17 s later, so the bonus round has that much less weather (4:02 rather than 4:19 on the test seed). The hunt still ends on time.

`tests/heli-canopy.spec.ts` checks:

- that every tree is reckoned at least as tall as it is drawn, on every map;
- that the resort's filler timber past its edges is reckoned;
- that the aircraft's reach covers its rotor and tail;
- that it goes straight down and up on every pad without touching a crown;
- three whole flights (Keep Up with Tomas out to the Wild Mountain, Moxie Takes Point's air search low along the tree line, and Titan Mountain). In those it builds the aircraft as drawn every half second and checks its points against the follow camera's own crowns.

#### The camera through the trip

- **On the pad, from above.** A trip starts in the view from above, the riding camera in the settings (Elevated, or Tactical with the classic camera). The guests arriving, the aid station and the aircraft are all in view for check-in.
- **Board: down into Follow.** Pressing **Board the helicopter** brings the camera down behind the Lead in Third-Person Follow. The guests, Moxie and then the Lead are seen walking to the door and in.
- **Aboard: the 3D picture rides with the helicopter.** The flight camera (the **Camera** button on the panel, or R3 while aboard) steps through three views:
  - **exterior** (the default): behind and a little above the aircraft, looking out ahead, with the country and the sky beyond it;
  - **cabin**: in the cockpit, just behind and beside Kai, looking out through the windscreen past the console, Kai's helmet and hands on the controls, and the windscreen's frame (`HELI_SHOT.cabin` in `src/game/chase/heli-shot.ts`). It used to be a camera in the nose;
  - **tactical**: the view from above, following the aircraft.
- **The crossing.** The aircraft is seen flying on from the resort for the 1.2 s between the mountains. The picture then cuts straight to the Wild Mountain, with no fade through the map.
- **Coming in to the Wild Mountain, from far off.** The aircraft comes in at the far end of the valley, about 8,600 units from the summit. The camera stands well back, about 900 units behind the aircraft and 380 above it. The aircraft sits low in the picture, and the whole mountain rises beyond it to the summit. The eye carries further than usual in this shot, so the summit is not lost in haze. As the aircraft climbs within about 5,600 to 2,600 units of the summit, the camera closes in to the usual exterior shot (`src/game/chase/heli-shot.ts`).
- **Choosing the line.** Hovering over Summit Landing with the route board up, the camera swings round above the aircraft to look down the mountain, about 40° down. The couloir's mouth, the ridges and the bowl are below, with the helicopter in the foreground.
- **The drop: Follow again.** When the Lead steps out at the summit, the descent opens in Third-Person Follow.

A camera pinned in the address (`?camera=`) is left as it is, and so is any camera the player picks between these moments. A step line on the panel says what to do next on each leg: answer the pilot, choose a line, or wait for the drop. Each route card has a one-line summary of what the line asks of the group.

- It spools, lifts and climbs out, then cruises to the Wild Mountain.
- It burns fuel the whole way.
- It holds on the pad or in a hover while the weather at its next landing zone is outside the flight limits.

During the flight you have these controls:

- **The pilot's questions are real choices.** "Recon pass first, or straight to the top?" A recon pass costs fuel and time. It reports what the snow looks like on each line. Without it, the couloir cannot be authorised.
- **Skip to the end of this leg.** The leg runs at simulation speed rather than jumping, so fuel, weather and the clock come out the same as if you had watched it. `tests/heli-drop.spec.ts` checks the skip against a flown leg. Skip is refused while the pilot is waiting for an answer.
- **Camera:** exterior, cabin or tactical; see *The camera through the trip*.
- **The route board.** It shows each line with its rating, the hazards and what was seen from the air. A line the party, the weather or the authorisation does not allow is refused, with the reasons.

| Line | Rating | Needs |
|---|---|---|
| Glacier Bowl | Advanced | — |
| Eagle Spine | Expert | every guest expert |
| Timber Ghost Glades | Advanced / Expert | — |
| Black Fang Couloir | Extreme | base authorisation, a recon pass that found it stable, every guest expert, couloir weather |

The routes can also be closed by recon findings. **No drop: fly home** is always offered.

### The Wild Mountain

- **Size and frame.** The Wild Mountain is 4,400 × 10,000 world units, in its own frame. Its vertical across the play area is 4,218 units, against the resort's 2,125, or 1.98×. It has its own:
  - relief (`wildElevation`), slopes, rock bands and couloir walls, including collision;
  - treeline and forest;
  - open snow, snow field, natural features and scenery stream;
  - landing zones (7) and guide lines with their stops.
- **Same rules, its own geometry.** The resort's terrain queries answer from the Wild Mountain's geometry while a party is there. These are `terrainHeight`, `slopeAt`, `walkable`, the obstacle grid, the snow and the natural features. So riding, collisions, Moxie's nose and the rescue rules are the same code on both mountains. The resort's geometry, landmarks and coordinates are untouched (`tests/wild-mountain.spec.ts`).
- **Drop and descent.** The party is dropped at Summit Landing and rides one continuous descent to the valley pickup.
  - **The guests.** The four guests ride with the same riding model as the Lead: two on skis and two on boards, at their own abilities.
  - **Group orders.** The HUD and the pad offer:
    - **Hold.**
    - **Follow me.**
    - **Slow the pace.**
    - Spacing calls at the decision stops (together, one at a time).
  - **Regroup stops** count the group in. The Lead is told when someone is missing.
- **Switching to Moxie.** Hold **D-pad Left** to switch between the Lead and Moxie. While you play Moxie, the AI Lead rides the route at an expert's pace and holds at the next stop for the group. Moxie sweeps behind the last guest. The AI Lead never takes the couloir or crosses a closed line on its own: "Only the Lead commits to the Fang".
- **Incidents come only from modelled conditions.** The bowl rim's wind slab, for example, can release only if the party crosses the loaded rim together. That is the decision at Bowl Rim, so the call is the player's.

### Expert freeride

The descent is a freeride with a group of experts. Everything below runs on the same riding model, terrain queries and collision as the rest of the game. The physics lives in `src/sim/heli-freeride.ts`, `src/sim/wild-hazards.ts` and `src/sim/tricks.ts`.

#### The Follow camera

Follow is the default camera from the drop to the pickup. It is the resort's chase renderer (`src/game/chase`) built a second time for the Wild Mountain:

- `src/game/chase/wild-site.ts` gives it the Wild Mountain's heightfield, drape, trees, boulders, downed timber and landing-zone pads.
- `ChaseBuilder` takes a region and reads its bounds and structures from a per-region `SITES` table. The Wild Mountain has no lift, buildings, ropes or trail signs, so none are built.
- The wild chase is built while the aircraft is between the mountains, so it never stalls the drop. It is released on restart.
- **R3** cycles Follow → Elevated → Map as at the resort. In Follow, the stick steers relative to the rider; in the overhead views, it steers in map directions.
- While the Lead (or Moxie, when played) is aboard, the same renderer rides with the aircraft instead: see *The camera through the trip*.
- To the camera, a fallen or leaning trunk is only as solid as its wood (a run of small boxes along it), and Moxie's camera looks through standing trees: see *In the timber* in [play-as-moxie.md](play-as-moxie.md). The Lead's camera still goes round a trunk.

#### Four expert guests, and their jump calls

The four guests ride as four different riders. Each has their own lane beside the Lead's track, a turn shape, a reaction time, a powder pace and stamina, and five numbers that matter at a lip: the tallest drop they land as a matter of course (`maxDrop`), `confidence`, `airControl`, `consistency` and `precision`.

| Guest | Style |
|---|---|
| Priya Raman | Long, surfy arcs; reads the landing early |
| Jonas Weller | Fast, short swings; first to the lip |
| Mei Okafor | Tight, exact turns; steady on steeps |
| Dale Hutchins | Big slashes; slow on flats, strong in deep snow |

**A guest's call at a feature is physics, not a dice roll.** `judgeJump` flies the launch ahead of time with the riding model's own launch kick (`launchKick`), gravity and the real ground under every step (`forecastFlight`). It gets the airtime, peak, landing point and the impact the riding model would measure. The guest takes the feature only if none of these reasons says no:

- the forecast impact is above what this rider lands cleanly, less tiredness, plus a small per-rider, per-feature wobble drawn from the seed (the same day rides the same way every time);
- the bolder the rider, the less margin under that limit they need;
- the drop is bigger than their `maxDrop`, which tiredness lowers;
- they are not carrying the feature's minimum speed;
- something solid is in the flight path;
- the Lead has not shown it (jumped it, or stopped above it to look);
- the pace is held down;
- someone is in the landing;
- they are still feeling a hard landing from earlier;
- there is no room to stop below, clear of a lethal cliff;
- the light is flat (see *Weather* below).

When they go, they ride off the lip with the riding model. The landing is judged by the riding model, not by the forecast. A guest can still land rough or fall; a fall stops them and the Lead is told who is down and where. When they don't go, they ride round on the near side, by `bypassPoint`. The panel shows the call and its reasons for six seconds of game time.

#### The A button

A is contextual, by what the rider is doing:

- **In the air:** a trick. The left stick picks it: neutral, up, either side or down. A skier has Mute Grab, Spread Eagle, 360 and Tweak. A snowboarder has Indy Grab, Method, Frontside 360 and Tweaked Air.
- **In the air, the style button (X on a controller, V on the keys):** a second set, picked by the same stick. Neutral, up or down is the twisted pose: a skier's **Twister Spread** (legs wide and swung across), a snowboarder's **Stalefish** (grabbed and turned the other way); up throws it to one side and down to the other. Either side is a grabbed spin: **360 Mute** on skis, **360 Indy** on a board. They are worth more than A's (180 and 310 points before the multipliers) and the grabbed 360 takes the longest air of any trick. The controller prompt shows both picks while the Lead is in the air ("A Trick: Mute Grab", "X Style: Twister Spread"). They are drawn with the poses the figures already have (`STYLE_SET` in `src/sim/tricks.ts`, `trickPose` in `src/game/characters/ride-motion.ts`).
- **Coming into a jump, moving (Heli-Drop):** **Jump + trick**. The panel names the jump ahead ("Jump + trick: Glacier Step"), from up to `max(40, speed × 1.6)` units out, and only one that the line the player is holding (stick, carve axis or heading) actually reaches. One press is a trick off it, every time. The stick, held as A is pressed, picks the trick (`queueTrick`, `throwQueuedTrick` in `src/sim/heli-drop.ts`). What the press does:
  - **The speed check.** The Lead checks their speed to the fastest one whose forecast flight lands clean either side of it, with air for at least a Shifty (`trickSpeed`). The check comes as late as a share of the brake allows (`EXPERT.trickBrake`, 0.4), so most of the run-in is ridden at speed. It is over before the takeoff, because nobody leaves the snow with the brake on.
  - **The line held on the lip.** A line crossing it a little wide (more than a quarter of its width off its middle) is steered back onto it, so a mogul is popped from on it rather than from the snow beside it (`lipAim`). Turned clearly off the jump after the press, the trick is let go, and with it the speed check.
  - **The takeoff.** A powder mogul is popped at its lip (`armedPop`). A ledge, a drop with no ramp to it, is popped too: rolled off, it throws hardly any air, and on a straight run-in such as Glacier Step none at all. A kicker or a roll throws the Lead as it always has.
  - **The trick** goes with the takeoff: the stick's pick if the air has room for it, otherwise the grab, then a **Shifty** (the quickest there is, 0.22 s), and none in air too short even for that (`trickThatFits`).
- **At a lip, moving:** a pop: a bigger launch than rolling off.
- **A downed log ahead, moving (Heli-Drop):** **Hop the log**. The hop is armed when A is pressed and fires at the right moment for the Lead's speed. The kick comes from the ground under the flight, so the rider clears the trunk (`hopKick`, `hopNow` in `src/sim/heli-freeride.ts`). An airborne rider passes over a log's real footprint; there is no scripted animation. Guests following the Lead's track hop the same log the same way, with the same physics. The panel's A label says **Hop the log** when it applies.
- **A powder mogul ahead, moving (Heli-Drop):** the same **Jump + trick**. A press arms the pop, and the pop fires within a step and a half of the lip, whatever the frame rate (`armedPop` in `src/sim/heli-drop.ts`). Unpopped, a mogul is ridden over; popped, it throws the rider into the air like a small kicker (`mogulPopKick` in `src/sim/ride-air.ts`).
- **Moving on the flat (Heli-Drop):** **Skate-hop**: a skate with a small pop that adds speed, up to a skier's or a boarder's skating limit, with a short cooldown.
- **Stopped, or slow on the resort:** a pole push or skate.

**Tucking holds more speed for these experts.** On Heli-Drop, the tuck's gain is 1.6 times the resort's. The resort's riding is unchanged.

Each trick has entry, execution and recovery phases, and the landing is judged by where the trick is when the snow comes up (`trickAtTouchdown`): a grab still held is a fall, and one let go late is rough. A 360 more than about 35° short of round is a fall, and 15–35° short is rough.

**What is drawn.** Before this change the tricks were scored but **never drawn**: the figure showed the plain air pose whatever the trick. Each one now has its own pose on the figure, in the Follow camera and on the map (`trickPose` in `src/game/characters/ride-motion.ts`, `buildRig` in `rider-art.ts`):

| Trick | On the figure |
|---|---|
| Mute Grab, Indy Grab | Knees up, the body folded over them, and one hand down at the outside of the boot; the other arm out for balance. |
| Spread Eagle | Skis splayed wide either side, arms out. |
| Tweak, Tweaked Air | Skis or board swung across the flight, the body turned against them. |
| Shifty | The same swing, less far, and straight back. |
| Method | The grab and the tweak together. |
| 360 | The whole figure turned round, frame by frame, as far as the spin has gone. |

Each pose eases in through the trick's entry, is held through its execution and eases out through its recovery, so the figure is back in its landing stance as the snow comes up. They are held poses, not hand-animated keyframes; each trick's definition says so in its `shows` field. A grab fits in the air a mogul or a small drop gives; a 360 needs most of a second, so it wants one of the bigger jumps.

#### Small drops

Five drops sit on or beside the advanced and expert lines: Glacier Step, Apron Ledge, Perch Ledge, Ghost Ledge and Fang Apron Drop, from 4.5 to 6.5 units. Each is narrower than its route's corridor, so the way round is on the route as well. The ground is cut into a shelf above the lip, a face, and a landing steeper than the run-in. That is what makes them land like drops:

- rolled off, about 0.3 s of air, landing clean;
- popped, about 0.45 s, landing clean.

`tests/heli-freeride.spec.ts` checks the shape of every drop and that a roll-off lands clean.

#### The icy apron at the foot of the Black Fang

The bottom of the Black Fang couloir is **ice**, from y 2,380 to 150 units past the couloir's mouth (`FANG_ICE`, `onCouloirIce` in `src/sim/wild-mountain.ts`). It is a new snow surface, `icy` (`SNOW.icy` in `src/sim/snow.ts`):

- it glides faster than any other surface (glide 1.24) and drags least;
- it grips worst (0.55), so turning there is hard;
- it is never tracked out, and it is no landing: a jump that lands on it is judged harder (`judgeJump`).

Every rider picks up speed on it. The guests let themselves run about 26 faster than their couloir pace while on the ice (`GROUP.iceRun`), and the powder below slows them again. `tests/heli-moguls.spec.ts` checks the guests run faster on the ice than in the narrows, and slower again on the apron below. The ice is tinted blue-grey on the map and in the Follow camera, and the ride panel reads **Icy**.

#### Natural powder moguls

**126 powder moguls** sit in small fields of three beside the routes' lines (`WILD_MOGULS`, `placeMoguls` in `src/sim/wild-mountain.ts`). Each is a hump about 0.8 m high with a run-up and a lee. They are placed by a seeded stream, and only:

- on open snow;
- out of the couloir and off its ice;
- clear of rock, drops, lethal cliffs (at least 220 units), the big jumps, the stops and the landing zones.

The Follow camera paints each with a bright windward face and a blue lee, so a field reads from a distance.

- **The Lead pops them with A**, with or without the group nearby, and throws a trick off every one popped (see **The A button**).
- **The guests take them on their own,** with no call from the Lead. A guest who wants a mogul checks their speed down to a pace the landing suits and re-checks the landing at the lip; at the wrong speed they ride over it. A guest with the airtime for it, by the forecast flight, sometimes throws a grab. Their air is drawn: the figure leaves the snow with its shadow shrinking under it. A mogul is not a "call": nothing goes in the leadership record and the Lead does not have to show it.
- **The AI Lead pops the moguls on its line** while the player is Moxie.

#### Moxie's leaps and powder dives

- **Leaps.** Moxie leaps the moguls and the dog-sized lips, both following the group and when you play her. She leaps only when the whole arc is clear: no tree or rock, no steep ground beyond the mogul itself, nothing near a cliff's edge (`leapClear` in `src/sim/dog-moves.ts`). At a lope she can leap about four moguls in five; the rest have trees or steep ground beyond them.
- **Powder dives.** Following the group in powder, every 5–10 s she dives: nose first into the snow, under it for about 1.4 m, and out again in a bound, in stride with the group. Played, **Sprint + Jump in soft snow is a dive**; anywhere else Jump is her usual hop. A dive is refused toward a cliff, into trees or rock, or onto snow that isn't soft.

- **Tricks, played.** In the air her jump button is a trick, picked by the stick against the way she is facing: let go or pushed on ahead, the **Superdog** (all four legs thrown out straight); to either side, a **Helicopter 360** that way; pulled back, a **Backflip**. Her other button in the air (B on a controller, her cancel key) is a **Barrel Roll**, to the side the stick is on. From a hop on the spot, Jump and then Jump again is a trick hop: she kicks for just the height the trick needs (never more than about twice her usual hop). Off a mogul or a lip the flight is what it is: she throws the trick asked for if there is air for it, the Superdog if not, and nothing in air too short for that. One trick a jump. Landed after it is finished, it counts (60 to 180 points, a toast, and a running count in `control.moxie.tricksLanded` and `trickPoints`); not finished, it is simply not counted. She lands on her feet either way: a trick changes nothing about where she comes down, her stamina or her safety (`src/sim/dog-tricks.ts`, `startTrick` and `stepTrick` in `src/sim/moxie-player.ts`). The Follow camera's solid dog shows them (`tumble` in `src/game/chase/dog.ts`); the elevated map view shows only her jump.
- **The right trigger, played.** With the stick at rest or only leaned (under half way), RT puts her nose down to smell, as LT does. With the stick pushed to run, RT is her sprint, as before. Sprint + Jump in soft snow is the dive, and so is a running hop with RT pulled while she is in the air.

Under the snow the map hides her and her shadow, and the Follow camera clips her at the snow line: only her ear tips and the tip of her tail show above the powder. Moxie is never hurt by a leap or a dive.

#### The Rim Cliffs: huck them, with a trick

The rock band west of the Black Fang's entrance, at the top of Glacier Bowl, is now the **Rim Cliffs**: a 16-unit band, smaller than before, that can be jumped and survived. The landing below is steep and hard. **Throw a trick (A) to land it.** A rider who lands it without a completed trick falls. That is a hard fall, not a death. The lip is tiled with launch features (`HUCK_LIPS`, `trickToLand`). The Lead is told "Off the Rim Cliffs: throw a trick (A) to land it" at takeoff. The guests do not huck it. They ride round its west end (`huckBypass`) under control. The map draws the band in amber, labelled "Rim Cliffs · huck: trick to land".

#### Lethal cliffs

Five cliffs, 126 to 174 units tall (three times their earlier heights), stand off the lines: the Fang Band east of the couloir entrance, the Glacier Bowl sidewall, the Eagle Spine east face, the Ghost Drop-off and Confluence Gorge.

- **Lethal but avoidable.** Every guide line, stop and landing zone stands well off every cliff; a test checks it. The safe side of each is open, rideable snow.
- **Only the face is lethal.** A rider is killed by being on the face itself, or by crossing the lip into it, in the air or on the snow (`wentOver`). The runout at the foot is ordinary snow.
- **Warnings.** The Lead is warned inside a band above the lip: the cliff's name in red on the panel, three short haptic taps with a cooldown, and red ticks along the lip on the minimap and the Wild Mountain map.
- **Guests.** They steer away from a lip their line would cross. A guest who goes over anyway, carried by their own speed and line, ends the expedition the same way. Nothing random puts anyone there.
- **Moxie is never at risk.** She is excluded from every lethal check.
- **Moxie guards the Lead.** See below.
- **Going over ends the expedition.** The riding stops at once, and nobody rides on. The panel shows **EXPEDITION ENDED** with who, which cliff and where, and one **End the expedition** button. There is no bonus drop, nobody can switch to Moxie (so the AI Lead never moves the fallen Lead), and the run scores zero for safety and style. The debrief records it plainly. The haptic for it is a single short pulse: no long or repeating rumble.

#### Moxie guards the Lead

When you ride as the Lead and Moxie follows on her own, she watches the line you are on (`src/sim/cliff-guard.ts`, `cliffGuard` in `src/sim/heli-drop.ts`).

- **Reading the line.** She reads where your turns have been carrying you, not where the skis point at that instant, and looks four and a half seconds down it. Only a line that runs over the lip of a lethal cliff counts. Riding along above a lip, away from it, or slowly, sets nothing off.
- **Barking.** She barks it, about once a second, and your panel says so: `MOXIE'S BARKING · your line runs over the Fang Band · 60 m`. When she first sees it, the radio has her WOOF.
- **Cutting you off.** If she can get there first, she races to stand across your line on the safe side, about nine metres short of the lip (`MOXIE'S CUTTING YOU OFF`). Planted there she stands square to you and barks, with a red ring at each bark in the 2-D and 3-D views (`MOXIE'S ACROSS YOUR LINE · … ahead: turn away`).
- **A hard check.** Riding into her the first time at that cliff (and again after half a minute), you check hard: a hockey stop, skis swung along the lip toward its nearer end, where it rolls out and is the way round. The radio says so. After that, while she stands between you and the lip and your skis point at it, you get past her only at a crawl. Turned away, you are free at once.
- **She cannot save you from yourself.** She never steers you and never stops you for good: held at the lip you still go over, seconds later. Too far off to get there first, she can only bark. The guard ends when your line is clear for a moment and you are not held.
- **When it is off.** It is on only on a descent with you on skis or a board, and only while Moxie is with you, at heel or coming back: off after a squirrel she is busy. It is off while you play Moxie, for the AI Lead, in a replay, a tumble, a tree well, or aboard the copter.

![Moxie racing past the Lead to cut them off above the Fang Band](heli-drop/g01-moxie-cuts-off.jpg)
![From above: checked hard beside her, above the lip](heli-drop/g02-moxie-across-the-line.jpg)

`tests/moxie-cliff-guard.spec.ts` (11 tests) reads the line at each lip and rides at the Fang Band and the Ghost Drop-off on the real Wild Mountain: cut off and checked, turned away and free, held at the lip and over, too far off and only barked at, never set off riding along a lip or while Moxie is played, and the panel's three lines.

#### Downed timber and boulders

Logs, stumps, broken branches, leaning trunks and boulders are scattered through the timber and the glades. Thicker timber has more. The lower mountain's easy exit is kept clear, as a guide keeps their exit. Each piece is a real obstacle in the region's obstacle grid, with a height. On the snow, a log stops a rider like any obstacle; a rider in the air higher than it passes over it. A landing that meets one is at best rough. The leadership measures count every hard hit by anyone in the group. The same pieces are drawn in Follow and on the maps.

The Lead can hop a log with A (see *The A button*). A guest who sees the Lead hop a log rides the Lead's track to it and hops it too.

#### The guests ride like the experts they are

The guests used to fall early and often, and that slowed the trip. They no longer do:

- With no call from the Lead, a guest takes the careful option.
- They keep to the Lead's track in the timber, below 20 units of speed. They look a speed's length ahead and check their speed before they reach the trees, not once they are in them.
- They get up again in 6 s.
- They go round a hazard rather than into it.
- **They do not get stuck.** A guest who stalls for 1.2 s, whether on a flat, on an uphill traverse a snowboard cannot push up, or pinned against a log they cannot see past, steps off and **skates**. They skate along the Lead's track at walking-plus pace until the ground falls away again, then click back in and ride off at speed. Before this change a guest waited 5 s, walked a short way and stood back up at a standstill, so a snowboarder on a long flat could stop again and again.

The **Black Fang** is wider at the top and runs a more pronounced S. A guest follows the Lead's track down it, so if the Lead rides it clean, so do they.

**The couloir, whichever way the Lead comes into it.** Guests are spaced and slowed for the couloir on every route, not only on the Black Fang:

- **They slow before the entrance.** Above the narrows, a guest brakes to under about 40 to 50, depending on their precision. Before this change a guest could reach over 100 on the steep approach.
- **They look ahead in proportion to their speed** (2.5 s of travel), so they see the narrows coming in time.
- **They keep 320 units of the Lead's track between them** in the couloir. This holds even with no spacing call, because the sluff from one rider above another is what buries a guest. On **one at a time**, the next guest drops in only once the one ahead is 150 units out of the narrows.

`tests/heli-group-flow.spec.ts` rides the couloir as part of the Glacier Bowl route three ways: on its line, tucked flat out, and hard against one wall. Each run must be clean: no incident, no fall, no collision, and never a guest under another in the narrows.

#### The Follow camera in the trees

In the trees, the Follow camera no longer flicks to the overhead view and back. It treats a tree as solid only at its trunk, not its whole crown. When the view really is blocked, it dims and holds for over a second before it changes view, instead of cutting at once.

#### Moxie and the AI Lead

While you play Moxie, the Lead rides under the AI Lead, on the riding model, along the route's line. Nothing is moved by teleport: the AI Lead steers and brakes like any rider.

- It holds at the next stop until the group is in, and waits for a decision that is the player's.
- It stops when someone is down on a landing, or when guests have fallen well behind.
- **It rides like an expert.** It holds about 52 on open snow and 40 through light trees. It slows to 28 in dense timber, on technical ground and near the couloir. On **Slow the pace** it rides slower.
- **It hits the jumps.** It airs a roll, a step or a ledge when it is carrying the speed for it, and goes round one when it is not. A drop it airs is shown to the group, so each guest makes their own call on it, as they would behind the player. It never airs a drop that needs a trick to land (the Rim Cliffs), and it never steers toward a lethal cliff.
- It never takes the group into the couloir: "Switch to the Lead to commit."
- It never crosses the loaded rim unless the group is going one at a time.

Before this change it held 20 in the timber and 30 on open snow and went round every drop. On the Glacier Bowl route the group now reaches the valley in about 250 s instead of about 390 s. Through Timber Ghost it takes about 330 s instead of about 480 s.

**Moxie sweeps.** When you play the Lead, Moxie heels on you as she always has. When you play Moxie and leave the stick alone, she rides at heel behind the **last guest**, not behind the Lead, and the panel says "Sweeping behind" and the guest's name. Push the stick and she is yours again, as before. `tests/heli-group-flow.spec.ts` checks she stays nearer the last guest than the Lead for a whole descent.

The panel shows what the AI Lead is doing and why it is waiting.

**Moxie flies with the party.** She is harnessed and clipped to the cabin floor ring at the helipad, and the aircraft does not lift until she is seated with the guests and the Lead. She is aboard for every leg, including the flight to the Wild Mountain. The panel's manifest lists her, and `tests/heli-drop.spec.ts` checks she is seated on every airborne step.

#### The Wild Mountain minimap

The minimap on the Wild Mountain is its own (`src/ui/wild-minimap.ts`). It sits **beside the right-hand column, to its left**, not under the route panel. The panel's decisions, Hold, Follow me and the pace, are never pushed below the screen, and the player does not have to scroll to see them (`.minimap--wild` in `src/ui/hud.css`). It shows:

- the ground, the line, the stops and the landing zones;
- the group;
- lethal cliff lips, drops and downed timber;
- the next regroup and the distance left to the pickup, in metres.

Press the minimap to step its zoom: 700, 1,300 and 2,600 units across. **View** opens the full Wild Mountain map. **Neither map shows a buried guest or an incident site** until the party has actually located it: the same rule as the resort's search.

#### Leadership

The trip keeps how the Lead led, measured where it happened:

- time spread wider than the spacing called for, and time with a guest out of contact;
- time outrunning the slowest guest;
- time off the route;
- time in a cliff's warning band, and the closest lip;
- features shown, and every guest's call and how it went;
- regroups and how long they took;
- the Lead's own tricks;
- collisions with timber;
- clean-line team bonuses, when every guest who jumped a feature landed it clean.

The debrief scores safety (40%), group management (25%), guest jumps (15%), regroups (12%) and the Lead's style (8%). Style counts for nothing on a run with an incident.

### Rescue

The rescue reuses the patrol's own systems:

1. Moxie searches the area and indicates the find.
2. The Lead probes, digs and stabilises.
3. The Lead packages the patient and tows them in the sled at walking pace, to the nearest landing zone the weather allows.

The aircraft lands only at a valid landing zone and only inside the flight limits. Otherwise it holds and says why. The patient is handed to the flight crew, and the base aid team takes over at the resort. Rules that keep the rescue honest:

- Nobody is carried by magic.
- Tomas stays on base radio at the helipad and never teleports.
- Moxie is never a victim.
- The group carries on to the pickup afterwards.

The tests check:

- the Lead's moves never exceed foot speed;
- the sled stays behind the Lead;
- every landing is at a valid landing zone with no hold;
- the patient's handover.

### The pickup and the end

At the valley pickup, the party boards the aircraft. The completion screen reads **WILD MOUNTAIN — DESCENT COMPLETE!** with the run's real numbers, as the sim measured them:

- the vertical lost from the drop to the pickup;
- the distance, time and top speed;
- the regroups made and missed;
- the guests who started and who reached the bottom;
- the incidents;
- how far Moxie travelled.

Played as Moxie, the Lead's last steps to the door are not the player's to walk. The pickup can be boarded with the Lead where their own riding stopped them (within `HELI.pickupReach`, 150 units, of the aircraft) or with Moxie herself at the aircraft, and Moxie is called in at a run (`HELI.moxieCalled`) from however far off she is. Before this, "Board for the flight" stayed locked on "Walk to the helicopter" for as long as Moxie was played, because the AI Lead stops a little further from the aircraft than the door's own reach.

**ONE MORE HELI DROP?** is offered at most once, when fuel, weather and the day allow. Otherwise it says why not. Then the aircraft flies home and lands, and the results and debrief follow.

**Play another scenario.** Every results screen, in every scenario (the shifts and tours, the Day Off, and each Wild Mountain and road chapter), has a **Play another scenario** row under its own replay buttons. It holds a card for each other scenario on the board, and a card starts that scenario fresh (`otherScenarios` in `src/ui/panels.ts`).

## Keep Up with Tomas

Choose **Keep Up with Tomas** on the scenario board (seed `HELI-DROP-TOMAS`). It is the same Wild Mountain and the same heli entrance, but no guided trip: the Lead, Moxie and Tomas, the patrol partner, on a day off. Tomas skis fast and sure, a different way down each lap, and airs whatever he finds on it. The Lead's job is to keep up.

- **The helipad.** Tomas is already there and has checked his own kit, so there is nobody to check in. Ready Moxie, take Kai's briefing and board. Ines is on base radio. The day is calm and the snow stable.
- **The summit.** There is no route board choice and no recon pass: Tomas picks the line. He drops in three seconds after the descent starts.
- **His lines.** Seven ways down (`TOMAS_LINES` in `src/sim/heli-tomas.ts`): the four routes, and three crossovers (Glacier Bowl to the Fang's foot, the Fang out to Glacier Toe, and the Spine down to the Fang's foot). Each lap is a different one, picked from the seed. Every line is checked off the lethal cliffs, the huck bands and the rock, and never climbs more than a roll.
- **How he rides.** The game's own riding model (`stepRide`), as every rider's is. His pace is 115 on open snow, 77 in light trees, 53 in thick timber or on technical ground, and 64 in the couloir, and he holds 1.25 times what a standard rider would on any pitch (`TOMAS` in `src/sim/heli-tomas.ts`). He tucks on open snow and lets it run on the ice at the Fang's foot. He takes a jump on or near his line only at a speed its forecast flight lands well inside a clean landing, a little either side of it too, and no faster than he can be going by the lip (`jumpSpeed`). He checks his speed into it as late as his brake allows, as the Lead's A does. One he would not land clean, he skirts. He pops powder moguls at the lip. He never goes near a lethal lip or a huck band.
- **Hit his jumps.** When the Lead or Moxie takes off from a jump Tomas has already hit, it counts and he cheers it on the radio (a powder mogul gets a toast, without the radio call). He does **not** slow down for it: he keeps moving fast. Each jump counts once, and only after he has hit it. A pop just short of one of his lips counts as hitting it.
- **He slows only for the hero camera, and waits out an epic wreck.** It is the same on every Tomas day, here and on Titan Mountain (`tomasSeesReplay` in `src/sim/heli-drop.ts`):
  - **A landing the hero camera replays.** He saw it, and eases off to just over half his pace for seven seconds (`TOMAS.ease`): *"Huge! I saw that one. Okay, I'll ease off a bit."*
  - **An epic crash the camera replays, with him ahead.** He pulls up: *"Whoa! Epic wipeout! I'll wait: shake it off."* He waits, at most 30 s (`TOMAS.crashWait`), until the Lead is up and riding again at 6 or more, then *"There you go! Let's ride!"*
  - The crew card reads *Easing off for you* or *Pulled up, waiting for you*, and the keep-up panel says *Tomas easing off for you* or *Tomas waiting for you*. Otherwise it is *Riding fast*.
- **The copter.** The Lead must be at the valley pickup's aircraft no more than **ten seconds** after him (`TOMAS.keepUp`). It was five while he eased off for every jump matched; now that he keeps moving fast, a Lead on his tail at his pace, hitting his jumps, comes in about two to eight seconds behind him (8.1, 4.7 and 2.0 s on the three laps in the tests). Played as Moxie, the AI Lead keeps up too: it chases at 95% of his pace (`TOMAS.aiShare`, 85% while he eased off, which now left it about 13 s behind), and comes in 2.7–6.2 s behind him, never past him and without a fall. Titan Mountain keeps its five (see below). The panel shows the gap as it stands, in seconds and metres, his jumps matched, and whether he is easing off or waiting. Once he is at the copter, it counts the seconds since.
- **Play the Lead or Moxie at any time.** As Moxie, the AI Lead chases him down his line at 95% of his pace, takes his jumps, and keeps up. Moxie can match his jumps too, and he cheers her. The Lead's arrival is the one that counts.
- **Moxie's fifteen at the foot.** Every lap ends with a job for Moxie: **fifteen squirrels up trees before Kai flies anyone anywhere** (it was twenty), as many as ten of them treed on the way down, the next lap or home (`TOMAS_HUNT` in `src/sim/heli-tomas.ts`). They are planted at the drop-in (`footRing`, `startFootHunt`), a different spread each lap. Most are in the timber round the valley pickup: 38 or 39 of them on the seeds measured, four of them white ones out on the open snow. About forty more are close by Tomas's line, for the way down (`TOMAS_HUNT.line`, kept within 300 of it).
  - **On the way down she sticks close to the Lead.** Following on her own, Moxie goes for a squirrel by the line only when it is within 200 of the Lead (`TOMAS_HUNT.leash`), and lets it go once it is a quarter further than that, back at the Lead's heel. The riding never waits for her. Any she trees count toward her fifteen, each told as it goes up (*"Moxie treed a gray squirrel · 3 of 15"*). **At ten she stops**: following on her own she goes after no more on the way down (`TOMAS_HUNT.onTheWay`), and the Lead calls her to heel (*"That's 10 on the way down, Moxie! Heel now: the other 5 are at the pickup."*). The HUD shows **Moxie on the way n/15** (no clock until she is told the job), and the Lead's minimap *On the way · treed n/15*. At the foot the Lead and the card say how many she already has (*"…: 10 on the way down, 5 to go"*). Measured with the Lead flat out behind Tomas on `HELI-DROP-TOMAS`, `-2` and `-3`: 41 or 42 squirrels close by his line, ten treed on the way on all three (it was 4 to 7), 23 to 30 seconds of chasing in a run of about two and a half minutes, never more than about 255 from the Lead (about 105 on average; it was about 240 and 95), and the Lead's gap to Tomas at the copter unchanged. The leash is as it was: she gets more because there are more close by the line. Played as Moxie on the way down, the squirrels by the line are yours to chase, with no stop at ten, and the Lead does not wait for you either.
  - **Handed to the player, behind her.** Once the Lead has stopped at the copter, a played Lead is switched to Moxie, seen from behind her (her Follow camera, whatever she had last), on the field view. Already playing Moxie, she stays yours. The Lead says the job (*"Your turn, Moxie! 15 squirrels up trees round the pickup, and then Kai flies us again. Go get 'em!"*) and Kai says he will wait.
  - **The briefing.** A card at the top of the screen for 12 seconds of play (a pause holds it): on a wide screen it sits in the clear between the roster and the minimap. It gives the job and the three ways to hunt with her three cameras (V on a keyboard, a click of the right stick on a pad, or the **Camera** button on a touchscreen, which names the view on screen and is in the same place as the Lead's). Once it has gone, the panel keeps the job as one line (*"Moxie's job: 15 up trees for the next ride. V: behind her, from above (2-D), her eyes."*), short enough to stay above her card. The three ways:
    - **Behind her:** see them dart and cut one off before it reaches a trunk.
    - **From above (2-D):** every squirrel near her on one screen; plan a loop through the trees.
    - **Her eyes:** follow her nose to the ones under the snow, and dive in beside them.
  - **No clock.** The HUD counts what is treed and the time she has taken. The squirrels are those of [Moxie's Day Off](#moxies-day-off): they run, chirp, dive under the snow, and tree when she stays on one. Boarding is shut until she has fifteen (*"Kai lifts off once Moxie has treed 15: n more to go"*). With fifteen, the Lead calls her in, and played, she boards them by running to the door. Played as the Lead meanwhile, walk her toward the trees (she goes after what she can see near you) or press **Send Moxie**.
  - The lap screen keeps the lap's own verdict and adds *Moxie at the pickup: n treed in m:ss*; the debrief adds the day's squirrels. With the Lead flat out behind Tomas, the AI Moxie trees ten on the way down on three seeds (`HELI-DROP-TOMAS`, `-2` and `-3`), so the job at the foot is the last five.
- **Three laps.** After each lap the completion screen says **YOU KEPT UP WITH TOMAS!**, **YOU BEAT TOMAS DOWN!** or **TOMAS BY *n* SECONDS**, with his line, the gap, and his jumps matched. **ONE MORE LAP WITH TOMAS?** is offered while fuel, weather and the day allow, up to three laps. The debrief is the day: laps kept up and jumps matched, lap by lap. There is no leadership score and no guests.

**Faster than before.** His pace is about a tenth higher than it was (105, 70, 48 and 58, holding 1.15), and he no longer checks his speed for a jump from as soon as he sees it, but as late as he can. On his own he is down in 101–127 s from drop-in to the copter on his seven lines, at 60 and at 30 frames a second: about 12–14% quicker than before (126, 117 and 119 s on Glacier Bowl, Eagle Spine and the Fang out to Glacier Toe, now 108, 102 and 105 s). He lands every jump on every line at both frame rates.

Measured in the sim with a scripted rider at 60 and 30 frames a second, on three of his lines (`tests/heli-tomas.spec.ts`, and probes). The second and last rows are since he keeps moving fast, at 60 frames a second:

| Rider | At the copter |
|---|---|
| Rides his line no faster than 60 (about 43 km/h on the speedometer) and skips his jumps | 45–57 s behind: does not keep up |
| On his tail at his pace, A at each of his jumps after him | 8.1, 4.7 and 2.0 s behind on the three laps of `HELI-DROP-TOMAS` (Glacier Bowl; Glacier Bowl over to the Fang Foot; Eagle Spine): keeps up, with 10–14 of his jumps matched |
| Tucks and lets it run past him | 10–18 s ahead: beats him |
| The AI Lead, while the player is Moxie | 2.7–6.2 s behind on six of his seven lines (three laps on each of three seeds): keeps up, and never falls |

## Moxie's Day Off

Choose **Moxie's Day Off** on the scenario board (seed `HELI-DROP-MOXIE`). It is the same Wild Mountain and the same heli entrance, with nobody on it but the Lead and Moxie, and **you start as Moxie**. Moxie has decided that her job today is to tree at least **20 squirrels in 6:00** as she follows the Lead down through the timber. The Lead's job is to **mark at least 5 rocks with a flag** on the way down, then wait for her at the copter. The Lead is fine with all of it.

- **The helipad.** There is nobody to check in and no briefing. The AI Lead walks to the door; run Moxie to the helicopter (or press **Load up** on the panel) and you are both aboard.
- **The flight.** Straight to the summit: no recon question and no route board. The run is always the timber line (**Timber Ghost**), because that is where the squirrels live. The day is calm and the snow stable.
- **The clock.** Six minutes from stepping out at the summit. It is in the top bar with the count ("Treed 7 of 20 · 3:12"), on the panel, and on Moxie's minimap.
- **Three kinds of squirrel** (`SQUIRRELS` in `src/sim/squirrels.ts`). About 54 live in the trees either side of the line each run, mixed, and 12 more white ones live out on the snowfields beside the timber:

  | Kind | Size | Dash speed | Seen from | Gives in after | Dives at the end of a dash |
  |---|---|---|---|---|---|
  | **White**: fast, small, the colour of the snow | 0.8 | 185 | 200 | 4 dashes | 45% |
  | **Gray**: the big ones | 1.25 | 122 | 340 | 2 dashes | 16% |
  | **Brown**: the jumpy ones, high hops and a change of direction every few strides | 1.0 | 150 | 290 | 3 dashes | 28% |

  Moxie runs at 135 and sprints at 208 (less in deep snow), so every one can be caught up with, the white ones only just.
- **How they live.** Each has a home tree and looks for food on the snow round it: hopping about, stopping, nose in the snow, sitting up to look, and now and then going under the snow after something and coming up a little way off. The ones of the timber stay in it: none runs or tunnels to where there is no tree within 150 units.
- **The white ones of the snowfields.** White squirrels have the open snow as well. Twelve of them a run live out on the snowfields beside the timber: open ground with no tree within 150 units and the nearest trees within 520, spread down the line at least 230 units apart. They feed out there, hard to see until they move. **Chased, one runs for the trees**: each dash is toward the nearest trunk within 640 units, bent a little away from her, and it is treed there like any other. One that shakes her off goes back out onto its snowfield.
- **A spooked squirrel chirps.** When she startles one off its feed, sets it running, scares it with a dive or flushes it from under the snow, it chirps, no more often than once every three seconds. You hear it (within 620 units of whoever you are playing) and see it: three small arcs by its head for most of a second. **The others on the snow within 190 units dart at the sound**: a short dash, about half a usual one, away from Moxie if she is close and away from the one that chirped if she is not. A dart does not count toward giving in, and a squirrel will not be set off again for three and a half seconds. So going at one in a busy patch scatters the rest, and a chirp tells you where they are.
- **The last minute.** At 1:00 left every squirrel still on the ground is out and on the move: they hop two and a half times as fast, hardly stop, range nearly twice as far from home, do not go under the snow to feed, and chatter as they go, which sets the ones around them darting. The Lead says so on the radio, the top bar reads "Last minute · 14 of 20" in amber, and the panel and Moxie's map say so too. The timber is alive with them: it is the time to make up the count.
- **All of them run from Moxie**, and none of them wants to be treed. One sits up when she comes within its notice distance and dashes away when she comes on, then stops to look back. If it has shaken her (270 units clear) it goes back to feeding. At the end of a dash it may **dive into the snow and tunnel** 85–170 units to come up somewhere else.
- **Treeing one.** It makes for the nearest trunk and climbs when she is right on its heels, or when it has run its dashes without shaking her, or when she **dives into the snow** beside it. Once up it stays up for the rest of the run and scolds from a bough: it is scared to come down. A treed squirrel counts once.
- **Her nose.** She smells a squirrel on the snow from 520 units, long before she can see it (200–340). The HUD's scent bars and the panel say how strong and which way ("Strong scent, ahead, left"). One **under the snow** she smells only with her **nose down (RT on a pad, the nose key on a keyboard)** and only within 150 units ("Under the snow, ahead"). A dive into the snow within 58 units of a tunnelling squirrel flushes it out and up a tree; stood right over it with her nose down does the same. A dive within 74 units of one on the snow scares it straight to a tree.
- **Her nose, on the snow.** Playing Moxie, the same scent is drawn round her: a see-through ring on the snow at her feet, a fan running out from its rim toward the squirrel with a marker standing at its end, and a plate under it with the bars, the direction and the distance ("SQUIRREL · ahead left · 38 m"). One under the snow close by (within 190 units) has rings spreading on the snow over it, where to dive in. The ring is ice blue with nothing on the air and warms through gold and amber to ember as she closes. It shows only what the rules already give her nose. The same ring serves every search she is played in, where it keeps the ground she has sampled: see [Her nose, on the snow](play-as-moxie.md#her-nose-on-the-snow).
- **Looking up.** Her Follow camera tips: the right stick pushed away (or Page Up, or `]`) looks up into the trees, where a treed squirrel sits, and pulled back (Page Down, `[`) looks down over the snow round her. It stays where it is put. The camera's distance has moved from the right stick to a held D-pad Down and Right. See [Looking around](play-as-moxie.md#looking-around).
- **Seeing them.** Squirrels are drawn running and darting across the snow, for the Lead and for Moxie. In the Follow camera the ones near you are solid 3-D squirrels (see [The look of the Follow camera](#the-look-of-the-follow-camera)). A squirrel either of them has seen is on the minimap, by kind, and stays there for five seconds after it is lost to sight. One on the move is seen from 1.3 times as far as one sat still. The Lead's eyes are higher: the Lead sees 1.35 times as far as Moxie.
- **The Lead's rocks.** Rocks within 480 units of the line are the ones to flag. Ride up to one and press the interact button (**Flag the rock**), or use the button on the panel: a red pennant goes in on its uphill side. Playing Moxie, the **AI Lead** flags five by itself on the way down, then rides to the copter and waits. On the Lead's minimap the unflagged rocks are grey diamonds; flagged ones are red pennants on both maps.
- **Playing the Lead.** Switch at any time on the mountain. Moxie then hunts for herself: any squirrel she sees within 460 units of the Lead, she chases until it is treed or lost, and comes back to heel. When the Lead can see a squirrel, **Send Moxie** (the panel, or Y on a pad) sends her after it, up to 820 units from the Lead. Ride easy and stop while she works.
- **Moxie's own minimap.** Playing Moxie it is centred on her and shows where the Lead is, where the copter is (both with distances), every squirrel she has treed (a small tree with a dot, at its tree), the ones in sight, the Lead's flags, a fan for the scent she has, and the time left.
- **The copter.** When the Lead reaches the valley pickup the radio says how long is left; the Lead waits. With both jobs done you can run Moxie to the aircraft to board early. **At 6:00 the Lead calls her in** and she is loaded with the Lead wherever she had got to: she knows where the copter is. One already going up a trunk when time is called counts; one still running is let go.
- **The run's screen.** **MOXIE TREED *n* SQUIRRELS!** when both jobs were done in the time, ***n* TREED — *f* OF 5 ROCKS FLAGGED** when only hers was, or ***n* OF 20 SQUIRRELS TREED**; with the count by kind, the flags and the time.
- **Do it again.** If the run was completed in the time, **ONE MORE RUN, MOXIE?** is offered: fly up and do it once more, with new squirrels in the trees and new rocks to flag. After the second run, or a run that was not completed, Kai flies you both back to the resort, and the debrief gives the day's count.
- **Nothing else changes.** Moxie cannot be hurt, the lethal cliffs are where they were and squirrels keep off their edges and run-outs, and the guided trip, Keep Up with Tomas and the resort are untouched.

Measured in the sim (`tests/heli-moxie.spec.ts`), with scripted players at sixty frames a second:

| Player | Result |
|---|---|
| Moxie: at the nearest squirrel she knows of, round the trees, sprinting close in, nose down over a tunnel | 20 treed in about 2:30, 28 by 5:00 and 35 by 6:00 (seven of them in the last minute; 15 white, 11 gray, 9 brown; five of the white ones chased in off the snowfields); 210 chirps on the way; the AI Lead is at the copter with its five flags in about 3:05. The second run: 37 |
| Moxie sits at the summit for six minutes | 0 treed; the Lead flags five, waits, calls her at 6:00; no second run |
| The Lead rides the line slowly and sends Moxie; AI Moxie hunts | 20 treed in about 4:00, 25 by 5:00 and 32 by 6:00 |

Against the five-minute run these replace, the scripted Moxie reaches twenty at the same point (the chirps scatter what is near her, and the extra white ones and the further sight of moving ones make that up) and has a minute more; AI Moxie under a player Lead is about forty seconds slower to twenty than she was, with the same margin left at the end.

## Moxie Takes Point

Choose **Moxie Takes Point** on the scenario board (seed `HELI-DROP-POINT`). It is the same Wild Mountain and the same heli entrance, late in the afternoon with the snow coming in hard, and it is a rescue. Four snowboarders went up the Wild Mountain with no guide and no avalanche gear, and a slide just above the tree line has buried all four. **Rafe has a radio, Juno and Milo have whistles, and Tess can only shout.** Nobody under the snow has a transceiver, so nobody on two legs can find them. Moxie can. The party is the Lead, Tomas and Moxie, and **you start as Moxie**.

There are **ten minutes** from the moment the aircraft comes over the mountain to the moment the weather shuts it.

- **The helipad.** The panel has the call-out and who has what. Run Moxie to the helicopter (or press **Load up**): Tomas is at the door with the two rescue sleds and the Lead follows her in. There is no checklist, no briefing and no route board.
- **Find the slide from the copter.** Over the Wild Mountain the clock starts ("Find the slide · 9:56" in the top bar) and Kai runs the tree line. Nobody knows where on it the slide is: nothing is on the map or the minimap until the debris itself is in sight. Watch the open snow just above the trees for a torn slope with a fracture line across its top and a tongue of grey blocks at its foot, and **bark** when you see it (B on a keyboard, Y on a pad, or **Bark: there it is!** on the panel). Moxie can pick the debris out from 620 units, less as the snow thickens. A bark with nothing in sight is only a bark, and the panel says so; one just after flying over it still counts.
- **Why her bark matters.** The Lead and Tomas are looking through the snow for a whole mountain's worth of slope and fly straight over it. They pick it out for themselves only from close above (240 units) on the way back along the line, or at the end of it. In the measured plays below her bark puts the party on the snow 8 to 46 seconds sooner.
- **Down beside it.** Kai lands at a **landing site** beside the toe of the debris, flagged with an H. Everyone steps out and the search is Moxie's.
- **Her nose.** Each buried rider has a scent that only Moxie has. With her head up she has it from 60 units; with her **nose down** (RT on a pad, the nose key) from 115. A faint scent is only there; from 45% strength it has a direction; within 30 units, nose down, the ring and the panel read **Right under you!** A scent from far off seems to lie a little downhill of where it rises, because the cold air drains that way, and comes true as she closes.
- **Her ears.** The buried call for help in the way they have. In still air Moxie hears a whistle from 300 units, a shout from 150 and the crackle of the radio from 110; the Lead and Tomas hear a fifth of that. A sound gives her a bearing for five seconds and no distance ("WHISTLE · ahead"). Whoever shouts tires: the voice carries 40% as far by the end.
- **Marking one.** Right over someone, nose down, press **Investigate** (X on a pad, E on a keyboard): she digs in and barks, a flag goes in, and that one is found. Nobody else can do this. Played as the Lead with Moxie left sitting, nothing is ever found.
- **The Lead and Tomas dig where she marks.** Whoever is not under your hands goes to the nearest mark nobody has, digs, wraps the rider and straps them into a sled (they have **one sled each**), tows it to the landing site and comes back for the next. One pair of hands takes 100 seconds at an ordinary burial; the four lie at 0.85 to 1.25 of that. A second digger at the same hole adds 70%, and Moxie's paws add half a digger: once nobody is left to find, run her to a hole and press Investigate to help. Until anything is marked they keep up with her.
- **One at a time.** The aircraft takes one rider from the landing site to the aid tent at the valley pickup and comes straight back for the next. Whoever has waited longest goes first.
- **The bonus round.** With all four aboard and at least 40 seconds of the ten minutes left, Kai flies the fourth down like the others and comes back for the party, and what is left of the weather is Moxie's: **squirrels**, in the timber under the slide. Up to 26 of them (13 to 24 on the first eight plays), white, gray and brown, live along a line through the trees below the toe. They are the squirrels of [Moxie's Day Off](#moxies-day-off) and behave the same: they run, chirp, dive under the snow, and tree when she stays on one. There is no count to reach and no rocks to flag. Played as Moxie, run down into the trees and chase; her nose, the ring and her minimap are on squirrels now. Played as the Lead, walk down into the timber and she goes after what she can see near you, or press **Send Moxie** (Y on a pad) for one you can see. The Lead and Tomas otherwise wait at the landing site. The storm keeps building and the clock keeps running, and Kai calls the last minute.
- **How the bonus ends.** At 0:00: "The snow is too heavy: time to go", and everyone is called in. Or sooner: when every squirrel on the hill is up a tree; or when whoever is played has been down to the timber (more than 230 units from the landing site) and comes back to the helicopter once it is on the pad again. With less than 40 seconds left when the fourth is aboard there is no bonus, and the fourth goes out with the whole party as before.
- **Play the Lead whenever you like.** Switch at any moment on the debris. Standing the Lead at one of her marks is digging it (a quarter faster under your own hands than when left to it), standing there with the rider out is packing them, and walking to the landing site with a loaded sled is the tow. Moxie searches by herself meanwhile: she quarters the deposit row by row, follows what she smells and hears, and marks what she finds. The panel says plainly "You cannot find them: she can", with what your own ears have.
- **The storm.** It only ever gets worse. Scent and sound carry 28% as far at ten minutes as at the start, sight goes from 0.84 to 0.47, the wind from 22 to 48 km/h, and the light from late afternoon toward dusk. The picture fills with it: three times the falling flakes by the end, bigger, and blown snow streaming across everything. The panel names it (Snowing hard, Heavy snow, Very heavy snow, Near whiteout, Whiteout) and Kai calls five minutes, two and one.
- **The call.** At 0:00 the search is **called off**. A hole already being dug may be finished, for one minute more, and whoever is out of the snow or on a sled comes home with the party. Whoever is still under it is left to the storm, and the debrief says so by name.
- **The verdict.** **ALL FOUR SAVED — *m:ss* TO SPARE**, or how many were flown out and the search called off, with each rider's line: who, what they had, when found, when dug out, when aboard. The time to spare is read when the fourth is aboard; the bonus does not use it up. If there was a bonus round the screen and the debrief add **Bonus: squirrels treed**, with how long it ran, the kinds, and how it ended. Then Kai flies everyone back to the resort. There is no second drop on a call-out.
- **Somewhere else every time.** The Wild Mountain has more than a dozen slide paths along its tree line. A play takes the next one in an order that never uses the same place, or one within 600 units of the last, twice running; the four lie in new places in it, and who is under which is drawn separately. The aircraft comes in from a different side and distance. The count of plays is kept on the device (`powderhounds.heliDrop.pointPlays`), so **Fly again** is a new slide. Rafe's radio message says where he was among the four when it broke (highest, lowest, or with one above or below): it is the only thing anyone knows, and it is only about him.
- **On the snow and on the maps.** The slide is drawn on the mountain: the scoured path, the fracture line, the deposit and its blocks. Each mark is a flag with a ring that fills as the hole goes down. The Lead and Tomas are drawn digging, packing and hauling, and each sled is drawn empty or loaded. In the Follow camera her flags, the snow thrown out of each hole, and whoever has been dug out are solid things on the snow (see [The look of the Follow camera](#the-look-of-the-follow-camera)).
- **Digging.** A shovelful takes a little over a second: the blade is driven in with the knees bent, levered up with snow on it, thrown to one side and tipped, and the snow lands on one of two heaps beside the hole, which grow as the hole goes down. The Lead and Tomas face the hole while they dig and pack, whichever way they walked up to it. Moxie digs in a bow, forequarters down and tail up, raking with one forepaw and then the other, and the snow goes out behind her. Moxie's minimap has the deposit, the landing site, the marks, the Lead, Tomas and the aircraft, a fan for what her nose or ears have, and the clock. Her scent ring (see [Her nose, on the snow](play-as-moxie.md#her-nose-on-the-snow)) shows the same and no more.
- **Sound.** A whistle, a shout and a radio crackle are each played at the loudness the listener has them: Moxie's when she is played, a person's when the Lead is. A shovelful is a bite, a scrape and the load landing, no two quite alike; Moxie's digging is three quick rakes, lighter and higher. Her paws sound the same on a resort search.
- **Nothing else changes.** Moxie cannot be hurt, no order or probe is offered because there is no group and nothing to probe for, and the guided trip, Keep Up with Tomas, Moxie's Day Off and the resort are untouched.

Measured in the sim (`tests/heli-point.spec.ts` and a one-off run of the same scripted players over the first six plays), at thirty frames a second:

| Player | Result |
|---|---|
| Moxie: barks at the window, quarters the deposit at a run, nose down along a scent, toward a sound when that is all she has, helps dig once all four are marked | All four flown out on every one of six plays, between 5:32 and 6:21 on the ten-minute clock. The slide called from the air at 0:19 to 0:38 and the party on the snow 12 to 15 seconds later; all four marked by 1:04 to 1:38 on five plays and 4:08 on the sixth (a rider she passed wide of) |
| No bark from the aircraft | The crew call it at 0:29 to 1:03 and the party is on the snow at 0:43 to 1:17: 8 to 46 seconds later than with her |
| The Lead played (to her nearest mark, dig, pack, tow); AI Moxie searches | All four flown out on four plays of four, between 5:43 and 6:03 |
| Moxie left sitting on the debris | Nothing marked, nobody dug for, the search called off at 10:00 with none saved |
| The bonus round, after the first row's rescue (a one-off run over the first eight plays) | It starts with about 3:40 to 4:30 of the ten minutes left, with 13 to 24 squirrels in the timber. A chaser that always knows where the nearest one is trees every one of them in two to three and a half minutes on some plays and is stopped by the storm at 10:00 on the others. Left alone, nothing is treed and the storm ends it |
| Moxie finds one and is then left sitting | That one is flown out; the search for the rest is called off |

## The Valley Road Run

Choose **Valley Road Run** on the scenario board (seed `SNOWMOBILE-ROAD`). Four riders are down in tree wells at the foot of the Wild Mountain, near the Valley Pickup. They have no avalanche gear. **Rafe has a radio and a whistle; Juno, Milo and Tess have whistles.** The helicopter is grounded, Tomas is bringing the snowcat down the valley road, and it is **ten minutes** out. The Lead and Moxie go ahead on the resort's new high-speed snowmobile.

The day is four scenes with the play between them. A scene is a letterboxed picture with a title and two or three lines; **Enter**, **E**, **A** on a pad, or the **skip** button ends it.

- **The valley road (scene, then the drive).** The day opens on the sled already moving down the road, driven for you. When the bars lift the throttle is yours: **W** throttle, **S** brake, **A / D** steer, or the pad's triggers and stick, exactly as the resort's snowmobile. The clock started when the sled left.
- **The road.** A ploughed road from the resort to the Wild Mountain, about 37,370 units long, over hills and through timber. It is **144 units of packed snow wide** (twice what it was), with a soft shoulder and then deep snow in the trees. It crosses the **frozen creek six times**; an orange line across the road is each take-off, and the sled is thrown over the ice. The crests across the middle are low rollers. It is a new map of its own (the third region, `valley`), drawn in the Follow camera with its own solid trees and from above.
- **The banks.** The big jumps are **banks of ploughed snow along the sides of the road**, 32 of them, on alternate sides, 16 to 21 units high: a ramp up to a short level top from either direction. Hold the middle and you miss them all; move out to the side and a fast sled leaves the top and lands on the road beyond. Each has an orange lip.
- **After the first play (steering, jumps, creek, tells, scent colours, snow).** The fast sled's bars are slower and its turn wider at speed (`steerRate` 7, `yawResponse` 9, `radiusPerSpeed` 0.6); its springs are damped harder (`damping` 27), so a landing goes down once and comes back without rocking. **A jump stands across the way into each short cut**, at both ends: 13 units high, clear of the road's edge, and past it the short cut is **opened out to 2.7 times its width and built up 6 units** above the forest floor for about 500 units before it narrows to the tight track. The short cuts' bends are gentler (least radius about 210 units). **The creek is painted as water**: dark teal ice, black open leads down the middle and a ragged white rim, so it is not taken for a track. In the tree wells **two of the four left something showing above the snow** (ski tails, a board or a hand, different each, the same for a play): Moxie, or the Lead on foot, marks them by coming within 95 units in clear air, fewer as the snow thickens. The other two still need her nose. **Her ring is orange for a person and green for a squirrel**, the status line takes the same colour, and the words say "Squirrel, not a person". There are sixteen squirrels, as before. **A light snow streams past the sled** in the follow camera: dots at a standstill, streaks out of the middle of the picture that lengthen with speed and lengthen again while it is gaining speed (none of it with reduced motion, where a few flakes only sift down), and the road's readout has **a gauge of the sled's top speed** with a bright head that grows as it pulls.
- **After the first play on a phone (pedals, Moxie on the sled, wider short cuts, the search).** On a touchscreen the fast sled has **a Gas pedal and a Brake pedal** where the action buttons stood, each held with a thumb, and **the stick only steers** (left and right; a dead middle of 0.12 and a 1.7 curve so a small push is a small turn). There is no pace cap: the same check that reached 145 km/h (on the readout as it was then) on the old steer-toward-the-stick control reaches about 234 with the pedal held. Keys and controllers are as they were. **Moxie moves with the machine**: she leans into a turn with it (up to 0.3 rad from the bars, more with its roll), is pressed back as it pulls away and with the nose up, thrown forward under the brake, sits down into a landing with the springs and stretches up off the rack in the air (`src/game/chase/dog-ride.ts`; with reduced motion a small lean only). **A hard crash throws her off.** When the sled goes down or over at 150 units a second or more she is thrown clear, barks at the Lead, barks again from where she landed and runs back; she is back on after 3.2 s once the sled is upright, and the sled does not drive while it waits for her. She is not hurt. Each fall is a mark against the day: three dots on the road's readout fill in and the debrief counts them (`ROAD_RUN.toss`). On the third she will not get back on; what happens then is under *The squirrel break* below (it first ended the day; it no longer does). A slow tip-over or a bog does not throw her. **The short cuts are wider**: 50 units of packed snow (was 30), trees from 42 units either side of the middle (was 27), the wander of the track gentler, and the opening past each jump twice the track's width. **Searching the wells on a phone**: her nose is on from the moment the search starts, the big button turns to Investigate (and pulses) when she is over someone, her status strip gives way to the scent line when held sideways, and a small map of the site stands at the edge while the panel is folded.
- **After more play on a phone (Auto, the steering bar, Moxie's paws).** Driving the fast sled with a thumb on glass was still hard, so on a touchscreen the sled now has **Auto**, on from the start. With Auto on the **gas holds itself open**, lifts and touches the brake for a bend where the road's own driver would, and **the sled leans into the road's bends by itself**: as much as that driver would steer, never more than 70% of full lock, and less the further your thumb is over, so a thumb hard over is all yours. You steer **left and right** and press **Brake** when you want to. The stick is drawn as a **bar with an arrow at each end** and its knob only goes sideways. On the two short cuts (the trestle, the tunnel, the valley road's cuts through the timber) there is no lean: those are yours to drive, with the gas still held. A small **Auto** button above the pedals turns it off, and then the stick and the two pedals are as they were. Keyboard and controller are unchanged. And **Moxie's paws**: at a place already marked she could always dig beside the Lead by pressing Investigate, which nobody found. Now **standing still at a mark for 0.7 seconds is digging it**, the big button there reads **Dig** and then **Digging · Move to stop**, and the first time it happens a message says so. Moving off stops her. Her paws are worth half a pair of hands: beside the Lead the hole goes down half as fast again, and on her own she digs at half the Lead's pace. This is the same in the Valley Road Run, the Night Avalanche and Moxie Takes Point. With the Lead played, Moxie on her own still searches first and digs once everyone is found.
- **The squirrel break, squirrels on the road, and the sled's voice.** **The third fall no longer ends the day.** Thrown off a third time, Moxie barks and will not ride: **the player is switched to Moxie**, in the timber beside the road, and has to **tree three squirrels** (`ROAD_RUN.toss.chase`). Then she runs back and hops on, the count of falls starts again from none, and the Lead drives on. The sled waits, the snowcat's clock does not, and the readout says how many are treed and how long it has cost; the debrief counts the falls and the breaks. Switching back to the Lead is refused until it is done. **About 170 squirrels live along the valley road** (`ROAD_RUN.critters`), planted by the seed in the timber both sides. They forage as squirrels do. One the sled is bearing down on (within 130 units ahead plus 0.85 for each unit of speed, and 190 to the side) **bolts for a tree on its own side and goes up it**; every two to five seconds while the sled is moving **one is sat out on the road ahead, and darts off as it comes**; and they come down again once the sled is 700 units gone. None of that is counted for or against anyone. During the break they mind Moxie and not the sled, and the ones the sled had put up trees near her are brought down so there is something to chase, none of them within 150 units of her. **The fast sled has an engine sound** (`src/app/sled-sound.ts`, `Sound.setSledEngine`): two saws and a sub through a low-pass that idles at 44 Hz, quiet, with a nine-a-second lope in it; the note, loudness and brightness rise with the revs and the throttle; a turbo whistle spools up over about a second under load and dumps through a blow-off hiss on a lift; and **letting right off the throttle at speed fires two to five bangs out of the exhaust and then crackles while it coasts**, more and harder the faster it was going. It is heard only on the valley road, and stops with the pause and with sound off.
- **Riding by thumb (Keep Up with Tomas, First Tracks, and every heli descent).** A touchscreen had no way to jump: the pop, the jump-and-trick at a lip and a trick in the air were on keys and controllers only. The action button is now **Jump** whenever the Lead is riding and nothing else is offered. It fires on the touch, not the lift; it reads Trick in the air (the stick picks it), the scenario's own word at a jump or a log, and is dimmed with "Needs speed" below the pop speed. A held **Brake** stands beside it on the heli descents as it did at the resort. On a phone on its side over the Wild Mountain the speed readout sits under the folded panel, off the rider; upright it sits at the right edge over the buttons. First Tracks: the lines are three across on a phone on its side so all five show, the two bottom buttons are narrower upright so neither reaches under the stick, and the status bar's title is cut short before it runs under the clock.
- **The big hill, the overboost, and the sled's voice again.** **A big hill stands in the middle of the valley**, on the middle leg, about 340 units higher than the road at its foot; nothing else in the valley is half that. **The road goes round it**: the middle leg swings 850 units out to the west in one sweep about 3,530 units long, with its small bends taken out, gentle enough to hold the sled's fastest all the way round. **A way goes straight over the top**, about 3,060 units against the 3,530 round: it peels off the road where the sweep begins (no jump across it, no gap to find: carry straight on), climbs **a steep packed track** 116 units wide through the timber (up to about 1 in 2 for some 600 units, never steep enough to bury the sled), levels out on top, and at the far edge of the top is **the launch rock**: a ramp 12 units high with an orange lip and a drop behind it, 68 units wide, with room to drive round either side. Beyond it the hill falls away into **the pillow field**: 500 units wide, open, no trees, all powder (soft snow), with **25 pillows** in rows down it. A pillow is a boulder under a winter of snow: it runs out level from the hill behind it and drops off its downhill edge, 13 to 19 units high, so a sled is carried out onto each and falls off the end onto the next. The run-out at the bottom rejoins the road. Flat out, the scripted driver leaves the rock at about 400 units a second, is up to 100 units off the snow and lands some 500 units down the hill in the field; slower, it lands sooner and bounces off three to five pillows on the way down. No line or pace tried in the tests crashes. Held at part throttle off the packed track, the sled can bog on the climb and is stood back on the way like any stuck sled. The way works in both directions; on the road home it is a climb through the pillows and a descent of the steep track. **The overboost:** hold the fast sled's throttle wide open (95% or more) for **2 seconds** and its top speed climbs over the next 2.8 seconds to **a fifth more** (372 to 446 units a second, about 161 to 193 km/h on the readout, which is 100 to 120 mph); ease off and it is gone in under a second. The speed gauge's last sixth, past a white mark, is the overboost, and it reads **BOOST** and turns red while it is in. On the sweep round the hill the scripted driver holds more than 110% of top speed for over four and a half seconds. **The sound:** the turbo's whistle is now **a chirp of about a second as the turbo spools**, and silent once it is spun up, until the next lift and squeeze; at top speed there is **more of the octave under the engine's note and a fast low beat** in it; and in the overboost the note climbs a further 30% with **a thin whine** on top of it, loudest at the full fifth over. On the climb, where the hill holds the speed down, the overboost alone brings most of the whine on. **Moxie thrown off** was being drawn at the size she hunts at (54% of her size on the sled's rack) the moment she left it; she is now drawn full size for as long as she is off the sled beside it, and eases down to her hunting size over a second and a half only if she goes after squirrels.
- **The short cuts.** Two **tight tracks through the deep timber** cut across the inside of the two hairpins. Each is 50 units of packed snow wide, with trees from 42 units either side of its middle, and winds for about 2,400 and 2,900 units where the road round the hairpin is about 5,670. They leave the road through a gap in the ploughed edge. At about 215 units a second they are quicker than the road; flat out they are not survivable. A sled that goes down on one is stood back up on it, not on the road. Progress on the road bar carries on through them.
- **The sled.** The patrol snowmobile's physics with a new tuning (`sport`): a top speed of 372 units a second against 300, with more drive, grip and brake, and an overboost to 446 after two seconds flat out (see above). Flat out, the road takes **about two minutes**. It throws snow, slides wide on a bend taken too fast, and a tree at speed puts it down. A sled that has crashed, tipped, bogged or wedged in the timber is stood back on the road, stopped, after 2.4 seconds: the time is the price. Nothing on the road is fatal and Moxie cannot fall off.
- **Setting off.** Open the throttle wide from a standstill or a crawl and the fast sled's **nose comes up** (about 15°), it sits down on the back of its track, the **bars do about a third of what they usually do**, and snow pours off the track. The nose comes down as the sled gets up to speed (gone by 300 units a second). A gentle start (under 60% throttle) does not lift it. This is the fast sled's only: the patrol sleds set off as before (`noseUp`, `wheelieBelow`, `wheelieSteer` in `src/sim/snowmobile.ts`).
- **Landing.** Every landing now goes into the springs in proportion to how hard it meets the snow, not only the hard ones: the body drops on the track and the front shocks, rocks nose-down and back once, and settles. Each front shock has a coil spring that closes up as it does.
- **Over the picture while you drive:** the time until the snowcat, the road as a bar with the creek crossings ticked on it, and the speed. The camera pulls back as the sled gets faster.
- **The Wild Mountain (scene).** Near the end of the road the sled is slowed and stopped for you, and the picture cuts to the foot of the Wild Mountain with the sled parked at the landing site. **You are Moxie now.**
- **The tree wells.** The four lie beside four different trees, 240 to 620 units from the landing site, no two within 170 of each other, and in different trees on every play (the count is kept on the device). Her nose and ears work as in [Moxie Takes Point](#moxie-takes-point): head up or nose down, a whistle gives a bearing, right over someone **Investigate** digs and marks. There is no debris and no tow: the Lead digs where she marks, and whoever is out waits there wrapped up for the snowcat. A well is loose snow, so a dig is 0.78 to 1.0 of an ordinary burial. Tomas is in the snowcat, so there is one shovel.
- **Moxie's senses, her ears and the help she gets.** Nose down she smells a buried person from 165 units in still air (it was 115; head up it is still 60), and head up she hears a whistle, a shout or a radio crackle 1.45 times as far as with her nose in the snow (`POINT.scent.nose`, `POINT.hear.up`), on the slide of Moxie Takes Point as well as here: nose down to place someone, head up to find out which way to go. Her ears turn to what she is listening to (`HeliDropSim.moxieEars`): on a search, the last call she heard from someone under the snow; with nobody left to find, in the bonus round and on her day off, the squirrel her nose has or the nearest one chirping or on the move within 340 units. In the Follow camera the ears on her head swing round to it, up to 1.25 rad either side (`earTurn`, `DogPose.ears`); in both cameras a pair of ears stands on the ring round her on that side, orange for a person and green for a squirrel, because the 2-D map cannot turn the ears on her sprite. In the tree wells whoever is out of the snow helps (`friendHints`): each points at one friend nobody has found yet, a different one each while there are enough to go round, and says on the radio which way and roughly how far they last saw them riding. A teal broken ring 110 units in radius is drawn on the snow and on her map, with that friend somewhere inside it and never at its middle, and an arrow on the snow beside the one pointing. The ring goes when the friend is found and the one pointing turns to whoever is left. Left to herself with nothing on the air, Moxie works the nearest ring before she casts on through the timber. It only happens while somebody is out and somebody else is not yet found: a Moxie who finds all four before the first is dug out never sees it.
- **Squirrels.** Sixteen of them live in the same timber, darting between the trees. **Her nose has both scents and reports whichever is stronger.** When a squirrel's beats a person's (by 10%) the ring and the panel say **Squirrel!** and, if someone is on the air under it, "stay on the people". Turn away and cast on. A squirrel she trees while anyone is still under the snow counts for nothing: the Lead tells her to leave it, and the day's results count it as a squirrel chased while people were under.
- **Play the Lead whenever you like.** Moxie then searches by herself, row by row through the timber, and ignores the squirrels. Stand at a mark to dig.
- **Bonus.** Once all four are out of the snow, what is left of the ten minutes is hers, and squirrels treed now count.
- **The snowcat (scene).** At 0:00 the snowcat pulls in at the landing site, whoever has been found or not. Everyone who is out goes aboard, and so does anyone Moxie has marked: the snowcat's crew dig at her flag. Anyone she never found is not brought home, and the results say how many were.
- **Home (the drive, then a scene).** The Lead and Moxie take the sled back up the road the way they came, with no clock on it. The last scene is the resort, and then the day's results: the road out and home, top speed, jumps, spills, how many were out before the snowcat, squirrels chased while people were under, and the bonus.

Measured in the sim (`tests/road-run.spec.ts`, and a one-off run of the same scripted players over the first twelve plays), at thirty frames a second:

| Player | Result |
|---|---|
| The road's own driver, flat out (throttle off only for a bend it is too fast for) | 1:45 from leaving the resort to the scene at the Wild Mountain, with 8:15 left on the clock; one spill on the way, at the same place every time |
| Then the Lead played (to her nearest mark, dig), Moxie searching on her own | All four found between 2:39 and 3:41 on the clock and all four out of the snow between 5:42 and 6:50, on twelve plays of twelve; no squirrel chased |
| Moxie left sitting where she got off the sled | Nothing marked; the snowcat is in at 10:00 and takes nobody home |

## The Night Avalanche

Choose **Night Avalanche** on the scenario board (seed `SNOWMOBILE-NIGHT`). A slide has come down across the River Road, the mountain road to the resort, and taken **three cars** off it and down the grade toward the river, with **one to three people in each**. The helicopter is grounded, Tomas is bringing the snowcat up the road, and it is **ten minutes** out. The Lead and Moxie go ahead on the fast sled, Moxie on the back. The rules are the Valley Road Run's; what follows is what is different.

- **Dusk, then night.** The sled leaves in the last of the dusk. Twelve seconds in the light starts to go and by 95 seconds it is full night, which is about when a clean drive reaches the slide. The sky goes black, the ground keeps a little blue, and what you see is what a lamp reaches.
- **The headlight.** The fast sled carries a headlight: a pool of light on the road ahead of it that grows stronger as the night comes down. On foot the Lead and Moxie carry a smaller light. In the 2-D map view the night is a dark screen with a soft lit patch around whoever you are playing.
- **Snowing harder.** The weather starts as hard as the Valley Road's ends and builds faster from there.
- **The River Road.** A new map (the fourth region, `river`), about 34,400 units of road: about two minutes at the fast sled's top speed (95 seconds with the road's own driver in the sim). Going out, the **mountain is on the right and the drop to the river on the left**; orange posts mark the edge. A sled that goes off the edge or into the river is put back on the road and the time it cost is gone. Nobody on foot can walk into the river.
- **Two short cuts.** **The old trestle** cuts the first hairpin and **the spur tunnel** the second. Both are marked on the road bar, and a sled that takes both cleanly is at the slide about seven seconds sooner.
- **The old trestle has holes in it.** It is a narrow timber deck over the river with low rails, and in **four places the planks are gone on one side**: alternately left and right, about 300 units apart, each a hole 44 long from the rail to just past the middle of the deck. The other half of the deck is whole. An orange rag is tied to the rail before and after each hole, and through a hole you see the stringers and the river. **A sled whose runners are over a hole goes through it**: it drops nose first, the Lead calls it on the radio, and 2.4 seconds later it is stood back at the end of the trestle it came on by, with the clock still running. It counts as a spill on the road bar. Moxie is not thrown and it is not one of her three falls. A sled in the air over a hole (off a bump) clears it.
- **The spur tunnel has a roof.** Rock overhead from one mouth to the other, timber frames with a lamp on each, a rock face and a timber portal at each end, and snow lying on the mountain over it. The Follow camera comes down behind the sled before the mouth, stays inside with it and comes up again after the far end; the roof is solid to the camera. No snow falls inside. In the 2-D map view the roof is drawn see-through so you can see the sled.
- **What you hear.** The trestle's planks knock under the track, each plank its own note, and going through a hole is a crack, a thump and the river a moment later. The river is louder the nearer you are to it and shut out in the tunnel, where the engine comes back off the walls. At the slide, the pickup's **horn** is a car's horn (two notes together, two short blasts and a long one, muffled until the car is dug out), the hatchback's **phone** rings twice and stops, the people in the estate car **bang on the roof**, and close to the car with its lights going you hear the flasher relay tick.
- **The cars.** They lie under the slide, **all below the road and above the river**, in different places with different people in them every time. One has its **hazard lights** still blinking up through the snow: anybody who comes within sight of it in the dark marks it. In the Follow camera the lamps throw an **amber glow** on the snow over the car and on the snow falling through it, on for half of each 0.86 seconds; it is dim and narrow through the snow and gets wider and brighter as the car is dug out. With reduced motion on it is lit and does not flash. The other two only Moxie can find. One has a phone that got through to base, one is sounding its horn, and in one they are shouting.
- **Moxie finds, the Lead digs, and Moxie can dig too.** Played, stand her still at a marked car and she digs beside the Lead (or makes a start alone). As on the valley road: you start as Moxie at the slide, **Tab** swaps to the Lead, and whoever you are not playing gets on with their job. A car is a longer dig than a tree well, and when the door is open everybody in it comes out together. Squirrels are in the timber either side of the slide and on the road; they are hers once the people are out.
- **Ten minutes.** When the snowcat pulls in, time is up, whatever is going on. Everybody who is out rides home in it, and you drive the River Road home with Moxie on the back again, in the dark.
- **The results** count the cars open before the snowcat, the people out of the snow, the two drives and the squirrels.

## The Snowcat Night

Choose **Snowcat Night** on the scenario board (seed `SNOWCAT-NIGHT`); it comes before the two road chapters. The slope above the East Col top station on the Wild Mountain has let go on the four of the lift crew who were closing it for the storm. It is dark, it is a blizzard and nothing can fly. The Lead drives the **snowcat** from the valley road at the foot of the mountain, with Tomas and Moxie in the back.

- **Fifteen minutes.** The clock starts on the valley road. The snow, the wind and the cold only get worse the whole time (snowing hard and -14°C at the start, near whiteout and -36°C at the end) and at 15:00 the storm shuts the mountain, wherever the machine is.
- **The East Road.** A cut through the timber up the far right of the mountain, about 7 km of map, out onto the open snow under the East Col. No standing tree or boulder is in it; the trees either side are. The wind has laid about a dozen **drifts** across it, in the same places every time for a seed.
- **The blade (X, pad A, the Blade button on a touchscreen).** Down, the machine is slower (three quarters of its speed), lays corduroy and **cuts** a drift. Up, it is quick and **wallows** in the first drift it meets, down to a crawl until the blade goes down. So it is lifted between drifts and dropped for each one. The bar over the road has the clock, the cold, the speed, the blade and a tick for every drift.
- **The turbo.** Each time the machine pulls away from a stand, and each time it drives into a drift, the turbo comes in for **two seconds**: the bar says **TURBO**, it picks up harder, and for those two seconds it runs up to 30% over its pace (70% over in a drift, so a drift met with the blade down is punched through and one met with the blade up is a quicker wallow). To come in again on pulling away it has to have stood with the throttle let up. The numbers are `CAT_NIGHT.turbo`.
- **The driver's seat.** The drive starts in first person, in the seat, looking through the windscreen over the blade, as the snowcat does everywhere; **C** (a click of the right stick, the Camera button on a touchscreen) swaps it for the view from outside and back. At night the lamps light the road and the trees beside it and the timber behind is dark; the scenes are always shot from outside.
- **In the cab** the cowl has its instruments lit (two amber dials and a row of tell-tales either side, the radio's green display between them), the two **wipers** sweep the windscreen every 1.3 seconds for as long as it storms (parked with reduced motion), the diesel is the same engine behind the cab (low-passed and quieter), the wind is a moan through the seals, and the **radio** plays a small tune of its own on a loop.
- **The storm, all night.** It snows hard from the valley road on: nearly three times the flakes the other storms start with, bigger, and blown flat by a wind that goes from 34 to 78 km/h; snow streams across the picture from the first minute for anyone outside (less of it through the windscreen), until the morning. Outside, on foot or behind the machine, the wind **howls**: a roar with a howl in it that rises and falls, and gusts, louder and higher as the storm builds.
- **The diesel.** A big, low diesel: a slow knocking idle while it stands (and all through the rescue, quieter the further Moxie is from it), higher, louder and brighter with the pace and the throttle, **revving up in a drift** though it is hardly moving, and the turbo's whistle over it for its two seconds.
- **In the back, before the road.** After the opening scene on the valley road a second one is shot inside the machine: Moxie lying on the floor between the benches beside Tomas, on her chest with her forelegs out, head and ears up and watching, breathing, in her harness and booties; Tomas geared up for the storm on the bench beside her (shovel and probe in his pack beside him). They are the **same Moxie and the same people as on the snow** (the follow camera's dog and its solid figures, not stand-ins): the scene opens high at the bulkhead on her face, with Tomas on the bench behind her, then the camera steps a little way down the aisle (never over her) and turns, past Tomas, to the window slid open in the bulkhead and the Lead at the sticks, the dash lit and the wipers going. No snow falls in there, the dome lamp lights them warm, and the diesel and the radio are as from the seat.
- **A pine down across the East Road.** The storm has brought a tree down across the road between two fifths and half of the way up, in a **blowdown**: more trunks either side, so there is no way round it. The machine stops at it (the bar says *A tree across the way: send Tomas out (E)*). **E** puts **Tomas** out of the left door with the **chainsaw**: you play him on foot, never further than the lamps reach from the machine; Moxie **stays in the snowcat**, and there is no swapping to her while he is out. Each of the **three marks** on the trunk is a cut: stand at it and press **E** (the Cut button on a touchscreen) and hold still for **2.6 seconds**, the saw screaming, the kerf opening across the trunk, chips and puffs of sawdust flying and a pile of sawdust growing on the snow under the cut; a step off it takes the saw out of the trunk and the cut starts again. With the three through, the rounds are rolled off the way and **E** at the door puts him back in. The bar shows him, the saw and the cuts, and **the way back to the door**: an arrow and the distance to the lit door (a beacon flashes over it), then *At the door · E to get in*. He is out in the **same 3-D camera** behind him, not the map, and he **cannot walk through the machine**: its outline is solid to him and the helpers walk him round its corners; if he would come out on top of the trunk, the Lead backs it off first. The saw idles with a burble, screams higher and louder in a cut with the chain's chatter over it, **bogs down** in the middle of each cut and frees up as it comes through, and is quieter the further away you are.
- **The blade in the snow.** A drift is cut a stretch at a time as the blade goes in, not all at once: the swells go where the blade has been, windrows are left either side, and snow sprays off the blade's ends and rolls over its top while it is in. The **machine's own outline** (the whole hull and blade, not a point at its middle) is what meets the trunks and the blowdown logs either side, nosing in or turning on the spot.
- **The working cab.** From the seat the cowl is a **working dash**: a hooded binnacle on the left with a round **speedometer** that reads the machine's pace and a **rev counter** that reads the throttle (chrome bezels, lit ticks, red band, needles), six warning lamps under them; on the right fuel, coolant and oil dials, a lit bar for the blade's height and an hour meter; the radio head unit with its display, knobs and presets, a hand mic on a coiled cord, a row of toggle switches with their lamps and an inclinometer whose ball rolls with the machine. In the seat the HUD steps back off it: the flat dash and the controls hint are hidden, and the radio's chatter shrinks to its last line in a corner, so nothing is laid over the gauges. A lamp on the radio's housing says where the blade is: **green up, amber down, flashing** while it is on its way (and two marker lamps on the blade's wings do the same); the blade itself now swings up and down rather than jumping. And the windscreen **ices up** from the frame in as the snow builds on the machine: a ragged crust along the frame and fern-like fronds of frost growing in from it, everywhere but the two fans the wipers sweep; by the morning the heater has most of it off.
- **The slide.** Out of the trees there is a scene, the machine is parked with its engine running and its beacon turning, and the rescue is **Moxie Takes Point** in the dark: you are Moxie with her nose and ears, the Lead and Tomas dig where she marks (Tab swaps who you play), there are squirrels in the timber under the slide to be distracted by, and whoever is dug out is sledded to the **snowcat**, not to an aircraft.
- **The night.** When all four are aboard, or at 15:00, the screen goes to a scene: everybody who was found, the Lead, Tomas and Moxie shut in the snowcat while the storm buries it. Then **first light, in the back of the snowcat**: the lift crew who came out of the snow (however many that was, by the jackets they came up in) asleep sitting up along the benches with blankets round their shoulders and over their knees, heads dropped, Tomas dozing beside them and Moxie asleep on the floor with her chin down on her paws and her eyes shut (the same solid figures again), and the camera, from beside the bulkhead, turns from them past Tomas forward to the Lead, up first, a hand on the dash getting it ready. Then **early morning** outside: the camera starts far off across the slope with the machine a white speck high on the mountain, and comes round and in to its front quarter, a night of snow on it, lamps on and engine running: rounded **pillows** of snow over both roofs, the bonnet and the fenders, each curling over its edge and blown over to the lee in a little cornice, parted round the beacon (warm, it is running all night); a ridge along the blade's top; **drifts** banked up against the belts, deepest on the windward side and lying on the slope as it is; and **icicles** along the eaves and fender lips.
- **Home another way.** The East Road is drifted shut. The way down is up to the East Col, along the ridge under the summit and down the Glacier Bowl to the same valley road. **A band of rock lies across the ridge track**, fallen off the crest in the storm: boulders under their caps of snow, from the crest down to within a machine's width of the **Black Fang couloir**. Nothing cuts rock, so there is no saw for it (the bar says *Rock across the track: round its end on the Fang side, blade down, nose uphill*): the only way is **round its end**, on a **sidehill** that falls away to the couloir: across a slope that steep the belts let go and the machine **slips sideways down it** while it moves (the bar says so; the blade dug in holds most of it). Slipping into the couloir's lip, a cliff edge or rock is a **close call**: the machine is stopped there, never lost, and it is counted. On the steep the machine's weight is in it: with the blade up it **runs away** past what its drive can do, steering goes light and on the steepest of it locked belts still slide; with the blade down the blade holds it at a walk. The snow on the machine shakes off as it goes.
- **The night's snow comes off in the morning.** The machine sets off for home white with a night of snow. As soon as it moves, the snow slides off the roofs, the bonnet and the fenders in slabs: most of it in the first second and a half, with clods falling off the roof and Tomas calling it ("Mind your heads in the back!"). What is left in the corners wears off slowly on the drive (`CAT_NIGHT.shake`).
- **Two small cliff bands in the lower timber.** Lower down, in the trees near the foot of the way home, two small cliff bands cross the fall line. Each is a corniced lip over a short rock face, something a rider would huck but a snowcat cannot drive off. The way runs straight at them. The bar calls each one out (*Cliff band below: round its end through the trees*), and the only way past is round its open end, through a gap in the trees. In among the trunks the machine is held to a crawl (about four tenths of its pace) until it is out on the way again. Which end of each band is open, and how far, is chosen so the gap off it has the fewest trunks in it. Both bands are counted on the results (*2 gone round through the trees*).
- **A pine down across the gap.** A pine is down across the gap round the second band, its roots in the trees and its top on the band. As on the East Road, Tomas goes out with the saw, cuts it in three, and the machine drives on.
- **The fallen trees and the chainsaw, closer.** A fallen pine now has its limbs still on it. Limbs stand up off the top and splay out to the sides, dark with needles and with a little snow on them, so it reads as a tree from the cab and from behind the machine, not as a line in the snow. (Before, the follow camera filled its batch of solid figures with the drifts first and left the fallen tree's limbs and crown out; it now stands them up nearest first, and keeps room in the batch for the people.) Tomas carries a chainsaw you can see: an orange housing and cream cover, the muffler and pull grip, both handles and the hand guard, and the bar with its chain and teeth. In a cut he stands close in to the bark, bent to it with both hands on its handles. The bar sinks through the trunk as the cut goes on, and the saw judders. A rooster tail of chips (three kinds, some with bark on) is thrown out the far side of the trunk, with some back at his boots, plus puffs of sawdust and two-stroke smoke. Each cut is shot by **a camera of its own**: it stands across the trunk from him, facing him over it (straight across when it can), chosen once per cut, and it looks for a place with no boughs between it and him, the fallen pine's own limbs included. In the timber, where nowhere at its usual height sees him, it rises and looks down over the limbs. It keeps clear of the machine's whole outline (blade and wings included) and of the trees' crowns, and never looks through the machine. The trunk is limbed bare at each cut mark, so the boughs do not hide him; a short pine's crown ends short of its first mark, and the pine across the gap round the cliff band is cut a little nearer its middle so he stands clear of the band's cornice. Where a cut mark is at the edge of the road and he stands under a spruce's skirt, the boughs between the camera and him thin out, the way they do in front of Moxie in her follow camera. Cut, the trunk lies **in rounds**, as thick as the trunk was where they were cut, and the blade **shoves the rounds aside** as the machine drives through them. They never stop it.
- **The blade throws snow.** Down in the snow and moving, the blade throws snow off its ends: clods flung out and up with the pace. In a drift it throws **twice** as much, and snow rolls over the top; with the turbo in it throws **three times** as much (`bladeSpray`).
- **Squirrels in the forest.** Squirrels are out in the timber along the way, at night on the East Road and in the morning on the way home (`CAT_NIGHT.critters`). They forage by the trees, and as the machine comes by they bolt up the trunks.
- **A work machine.** Outside, the snowcat shows its years. There is grime along the cab sides with ragged tops, rust streaks under the window posts and along the blade's wings, a faded patch, scuffs on the doors and the nose, and a cream plate with the fleet number **07** on each side of the cab. An exhaust stack is sooted at its top (and puffs black when the turbo comes in). On the roof is a rack with jerry cans, a shovel, a rope drum, a toolbox and a strap. The blade's back carries hazard chevrons, and its cutting edge is scuffed. Under a full night of snow the lower grime and the rack are buried. In the cab, the dash also has a turbo lamp, a breaker panel, a GPS on an arm with its map lit, a clipboard with the run sheet, an ice scraper, a thermos in its holder, a grab handle on the pillar with a pine air freshener swinging from it, and wear on the cowl.
- **Tomas and the saw, easier to handle.** Tomas holds the saw higher, at chest height, out ahead of him. He and the fallen trunk now collide: he walks along it and round its cut ends, never through it (`offTheTrunk`). Leaning into it with the stick for a moment (`SAW_FOOT.lean`) makes him **climb over** it in a short hop, and he lands on the far side. E anywhere along the trunk **walks him to the next cut mark and starts the cut** there. In a cut he is held at his mark facing the bark, and a small nudge of the stick no longer ends it. Only a firm push held for `SAW_FOOT.pull` takes the saw out (*The saw is out of the trunk: E to go back in*). He can cut from either side of the trunk.
- **The cut snaps and shifts.** When the last cut of a round goes through, the round **snaps off** the stumps. It drops a little, turns, and settles a hand's width away from the machine over about half a second (`ROUND_SNAP`), with a crack of impact.
- **The cliff bands, rebuilt.** Each band is now faceted granite pillars leaning out over the drop, with steps, cracks and snow on the ledges, pillows of snow on top, a lumpy snow bank running up to the lip from above, and talus and snow heaps at the foot. It stands lower where it tapers out toward the open end. **Timber stands thick round both ends** (`BAND_TREES`), all solid to the machine, so it is plain that the only way past is the gap. The trees run along the band, across its closed end and below the gap. On the map they are dark green dots.
- **The drive line goes round the bands.** On the way down, the yellow line no longer runs through a cliff band or the ridge's rock band. It leaves the road before each band, swings through its gap and rejoins the road after it (`guideLine`).
- **More squirrels.** 26 squirrels on each leg now, up from 16.
- **The snowcat, upgraded.** It keeps the same shape, colours and job, but reads as a professional machine used daily and well kept. The **cab glass is lightly tinted**, a smoked blue-green, and gives back a little sky: brighter toward the top, with a soft streak slanting across each pane. It is still see-through to whoever is driving, and it is not drawn from the driver's seat. The **running gear is fuller**. Each belt has a rubber edge with thickness to it, and each bar's end is drawn on the outside, so the tread reads from the side. The road wheels have rubber tyres, pressed steel rims and hub caps, and each has a damper up to the frame. There are two return rollers under the top run. The drive sprocket has teeth that turn with the belt. **Fittings:** housings and visors round the roof work lamps, bezels round the headlamps and the rear lamp, glass in the mirrors, panel seams and a rain gutter, bonnet latches, door hinges, the rear door's bar handle, grab handles on the cabin, a fuel filler, and tread bars on both steps. **Wear:** paint chipped through to grey primer and bare metal on the corners and bottom edges, oil grime round the engine bay, road dirt streaked down the back, and snow packed hard into the corners of the steps and fenders. All of it is left out at low detail and in the driver's seat. The vertex budget rose to 15600 (`CAT_MAX_VERTICES`), and the triangle ceiling in the tests from 2400 to 3400.
- **If the storm catches the machine on the road** it stops where it is, the night is the same, and in the morning it goes back down the road it came up. Against a tree or a cliff edge, E backs it out.
- **The slide's panel** says who is **in the snowcat**, not flown out: nothing flies on this night.
- **Results:** the time up the road, the share of it groomed, drifts cut, wallows, **fallen trees** cut out, **the rock band** (driven round by the couloir), **the cliff bands** gone round through the trees, **close calls** on the sidehill, the time down, runaways and the fastest it went, and the rescue's own table.

The rules are in `src/sim/snowcat-night.ts` (the blade, drifts, the fallen trees and the saw, the sidehill, the hill, the storm, the pilot the checks drive with, `CAT_NIGHT.windfall` and `CAT_NIGHT.sidehill`) and `src/sim/cat-road.ts` (the road); the scenario's stages, Tomas out with the saw and the scenes are in `src/sim/heli-drop.ts`. The scene camera is `src/game/chase/cat-shot.ts` (`catShot` outside, `cabinShot` in the back, in the machine's own frame so it sits and leans with it); the back of the machine and the people and dog in it are the `cabin` view of `src/game/chase/snowcat.ts` (the belts are left out of that view to keep it inside the machine's vertex budget); the fallen trunks, rounds, sawdust and saw are in `src/game/chase/rescue-figures.ts` and `src/game/point-view.ts`; the saw's voice is `sawVoice` in `src/app/cat-sound.ts`; the snow on the machine is `snowLoad` in `src/game/chase/snowcat.ts`, and the bar and panels are `src/ui/cat-panel.ts`.

**Moxie's nose on this night.** The storm does not take it: the wind carries scent further than on a still day (`catStorm` gives her 1.5 times her reach at the start and never less than her full reach). With squirrels about, what her status line and the ring on the snow say is the **rescue's**: people, or a signal, or, with nothing on the air, *which way the debris lies and how far* (`The debris is north-east of here, 240 m`); a squirrel nearer than anyone buried is called a squirrel (`Squirrel! … Not who you are after`). Before this she was told *Nothing on the air · Head for the trees* over the top of everything she smelt: the squirrels' report was written after the rescue's each step, and the ring on the snow showed the squirrels.

**The drifts** are low, smooth swells run together across the road, half let into the snow so that their edges run out into it, the highest across the middle and the tails hardly standing above the road, and at night they are taken down to the brightness of the snow they lie on (`driftFigure` in `src/game/chase/rescue-figures.ts`). On the map they are soft-edged. A drift met with the blade down is now cut by driving **through** it: it used to count as cut the moment the blade touched its near edge.

What it sounds like is in `src/app/cat-sound.ts` as numbers (`catRev`, `catVoice`, `stormVoice`, `radioStep`), turned into sound by `setCatEngine`, `setStormWind` and `setCabRadio` in `src/app/audio.ts`; how hard it snows is `catSnow`, `catVeil` and `catBlow` in `src/game/chase/daylight.ts`; the instruments and wipers are in the cab of `src/game/chase/snowcat.ts`.

Cutting the road took the trees and fallen timber out of that strip of the Wild Mountain for every scenario. White squirrels are not planted on the cut or its verge.

## Titan Mountain — an extreme day with Tomas

Choose **Titan Mountain** on the scenario board (seed `HELI-DROP-TITAN`). It is the biggest map in the game, 6,600 × 15,000 world units: half as big again as the Wild Mountain each way (`TITAN` in `src/sim/titan-mountain.ts`).

### The mountain

- **The top third is Alaska.** Spines of snow run down from the summit with channels between them. Its cliff bands go from small to large (`TITAN_BANDS`, `TITAN_CLIFFS` in `src/sim/titan-hazards.ts`). The mean fall-line pitch up there is more than twice the pitch below it.
- **The forest starts about a third of the way down** (`titanTreeline`, at about 0.33 of the height). It is timber like the Wild Mountain's, with four **glades** (`TITAN_GLADES`) where the trees are less than half as dense and the tall old growth stands. A rider skis through the gaps and under the canopy.
- **Tree wells.** Small and medium spruce in the timber hold a well; the big old trees, the brush and the krummholz do not (`hasWell`). None is within 46 of one of Tomas's lines (see [The backcountry off his lines](#the-backcountry-off-his-lines)). The HUD warns of a well ahead. Riding into one puts the Lead in to the shoulders, and nobody gets out of one alone (see [Stuck in a tree well](#stuck-in-a-tree-well)).
- **The creek** starts as a trickle at the top of the forest and drains out through it, growing to a stream at the foot (`TITAN_CREEK`, `creekHalf`). Its banks are lined with brush and downfall. Where a line crosses it there is a snow bridge (`SNOW_BRIDGES`). Off a bridge, the open water puts the Lead in for 4 s, climbing out on the near bank.
  - **It runs in a ditch** (`creekDitch`, `TITAN_CREEK.ditch`): the water lies 7 below its banks at the top of the forest and 17 at the foot, with 30-wide walls, then the ditch fades out onto the valley floor. Under a snow bridge the snow has filled it level (`bridgeFill`); it opens again just past the bridge's ends.
  - **A creek jump on each line** where it crosses (`TITAN_CREEK_LIPS`, `CREEK_JUMP`): a 4.2-high lip in the bridge snow on the uphill bank, 6 short of the water, facing down the line. Ride it with A for a trick. From 150 up it carries a rider clear of the water to the far bank. At every speed from 80 to 210 the landing is under a Titan fall, never in the water and never into a tree. Slower, riders land on the bridge.
- **Small drops** (`TITAN_DROPS`) are pillows and rock steps of 4.5–6.5 in the timber, on or beside Tomas's lines. Tomas and the Lead send them where the slope below is steep enough to land on. On Titan a landing is ridden away from up to 1.6 times as hard as on the Wild Mountain (`TITAN_DAY.absorb`).
- **Titan Lodge** stands at the top of the tree line, on the only level spot on the mountain (`LODGE`). Beside it are the First Aid Station, the Snowcat Barn with its parking spot, and the Lodge Helipad.
- **Six pads** (`TITAN_PADS`): four on the steep top third to drop from (Titan Summit, West Shoulder, Glacier Col, Hanging Shelf), the lodge's, and Titan Base on the valley floor. The dawn wind can shut a pad. At first light on this seed the summit is over its 55 km/h limit, so the board says so and offers the others.
- **The snowcat road** switchbacks 12,980 units from the yard at the foot up to the barn at the lodge (`TITAN_ROAD`).

### The spines' toes

Carving down a line through the spines, each turn rides up onto the toe of the spine beside the channel and off it again: a small air, left and right in turn. **`TITAN_SPINE_TOES`** in `src/sim/titan-mountain.ts` (25 of them on this map) are low lips (rise 2.8) set every 190 down the four lines through the spines: 10 on the Summit Spines, 7 on the West Face Flutes, 5 on the Keyhole, 3 on the Hanging Shelf Ledges. Each sits 8 off the middle of its line, alternating sides, turned 0.4 rad back across the channel. The lodge's lines start below the spines and have none.

- **They are placed where an air off them lands.** A toe goes only where a flight straight down the line, from anywhere across its lip and at 100–200 speed, is forecast to come down no harder than 58 (`SPINE_TOES.impact`). That is short of the 72 that puts the Lead down with no trick (45 × `TITAN_DAY.absorb`). Where the snow below one would not take it, the spot is looked for up to 70 up or down the line. The forecast counts the powder moguls and the other toes a flight can come down on, and a final pass drops any toe that one placed below it spoiled.
- **Tomas and the Lead both air them.** Tomas pops off the ones on his line and tricks off some. The Lead with A gets a pop and a trick off each, landed. Without A, the Lead flat out still lands every one. The HUD offers them as "Jump + trick: the spines".
- **One jump per line.** A line's toes share `group: 'titan-spines-<line>'`, so matching Tomas off them counts once.
- **No braking for a trick on Titan.** When A asks for a trick off a jump, the Lead checks their speed to one that lands it clean (`trickSpeed`). That check now counts what a Titan landing is ridden away from (`TITAN_DAY.absorb`), on every Titan jump. Before, the Lead scrubbed from about 140 to 70 between two toes; now they go into each one at speed.
- They are drawn on the 2-D map as small white ticks, and in the Follow camera's snow as a bright rim with a blue shadow below.

### The cat road's berm

The road is cut across the slope, and the plow has thrown a **berm** along its low side (`TITAN_ROAD_BERM`, 288 lips). It sits at the bed's low edge on every traverse; none are on the valley floor, at the hairpins, at the lodge's level ground, at the yard or at the pads. The ground across it rises from the bed to a lip, then falls away steep through the fill into the trees.

Anyone riding down across the road goes off the berm and back into the timber:

- **Tomas** always throws a trick off it, and lands it (elsewhere he tricks most of the time, not always).
- **The Lead**: one A at the berm is a pop and a trick, landed (`landsTricks` on Titan). Played as Moxie, the AI Lead tricks off it too.
- **Moxie**, at the Lead's heel, leaps it and comes down on the fill. She no longer starts a powder dive with a lip she would leap just ahead (on every mountain). The berm's fill is marked `lee`, so her arc off it is looked at as far as an arc off a powder mogul. Sprinting flat out after a squirrel, her arc would carry her into the trees, so she runs down the fill instead.

The lips are one jump: they share `group: 'titan-road-berm'`, and `jumpKey` records, matches and shows them under that one name. Two lines cross the road and go off the berm:

- **The Keyhole** from Glacier Col crosses it on five legs of the switchbacks. Each time it runs square to the lips, and Tomas goes off it with a trick.
- **Cathedral Glades** from the lodge goes out past the barn and off the berm first.

### Tomas's ways down

Every pad Tomas drops from has two lines of his down the whole mountain (`TITAN_LINES`): the four on the top third and the lodge's. On the pad board the Lead picks the pad and which of the two lines (`chooseTitanPad(pad, line)`). Picked without a line, the two are taken turn and turn about, run by run (`titanLineFrom`), and the board stars the run's turn.

- **The first line from each top pad.** Above the trees the four are as they were. Below the trees each covers its own side of the mountain, west to east, about 950 apart on the average.
- **The second line from each top pad.** It runs down the first one's track off the pad and through the spines (`branch`; `TitanLine.shares` is how far), so the toes Tomas tricks off are on both. Then it leaves that track for ground none of the first lines ride: the far west timber, the creek's west bank, inside the cat road's bends, and the mountain's east edge. The four are again west to east, each well over from the next. Kickers, moguls and toes along a shared stretch are placed once, by the first line.
- **Between them they cover the mountain.** With only the first lines, a quarter of the timber is more than 600 from any of Tomas's lines; with the second lines too, under a twentieth.

Each goes jump to jump down its side:

- straight down into each pillow, drop and roll;
- a traverse to the next one;
- a kicker in the snow wherever the timber runs long between them.

| Pad | Line | Leaves the first line's track | Below the trees |
|---|---|---|---|
| West Shoulder | West Face Flutes | | Out west through the Ghost Pines, then over the creek low down |
| West Shoulder | Far West Timber | Below the Treeline Ledges | Way out west: the Hermit Pillow and the Sentinel Step, the Far West roll, then the lower west and over the creek at the bottom |
| Hanging Shelf | Hanging Shelf Ledges | | The Shelf pillow, the Ghost Pine roll and the creek, then away from its bank into the old growth |
| Hanging Shelf | West Bank Timber | Off the Shelf pillow | Down the creek's west bank: the Willow Pillow, across the Flutes' way home at the Beaver Step, and over the creek low down |
| Titan Summit | Summit Spines | | Down the middle: the Big Step, then every pillow in the Cathedral |
| Titan Summit | The Transept | Above the Lodge Parkland | Under the lodge, across the Cathedral's head, then inside the cat road's bends: the Transept Pillow, the Apse Step, the Cloister roll |
| Glacier Col | The Keyhole | | The east timber, off the cat road's berm on every leg it crosses |
| Glacier Col | The East Edge | Below the toe he tricks off on the Keyhole | Out past the road's bends to the mountain's east edge: the Lookout Pillow and the East Edge Step, then across the road's last bend but one, square to the berm |

Each of the eight has 13 or more jumps to send, more than either lodge line (the berm counted once). The Summit's pad is shut in the dawn wind on run 1, so its two are ridden on run 2.

- **Kickers** (`TITAN_KICKERS`, `KICKER` in `src/sim/titan-mountain.ts`). There are 79 of them, on every line, five or more to a line.
  - Each is a roll of snow 3.4 high, square across the line, about one every 650 down it in the trees, where nothing else to jump is within 250.
  - A kicker goes only where the line runs straight and near the fall line, and the snow below falls away at least as steeply as it comes in above.
  - Never by the road, the creek, the lodge, a cliff or a band.
  - Only where a flight straight off it at 60–210 comes down no harder than 62. A Titan landing takes 72.
  - A line's kickers are one jump of his, like the spines' toes. Each is named for its glade or its side of the timber: *Cathedral kicker*, *East Timber kicker*.
- **Rounded bends in the timber** (`roundBends`). Each corner of a line below the trees is a curve up to 220 round, with a straight run into and away from each jump. A rider looking a little ahead keeps to the lane rather than cutting the corner into the trees.
- **Tomas swishes.** He no longer rides his line like a rail:
  - His aim swings from one side of it to the other and back, a turn every 230 (`TITAN_DAY.swish`): 26 either side in the open on top, 14 in the trees.
  - It straightens out within 150 of every jump on his line, so he goes into each one square.
  - Down a run from the top he crosses his line 45–60 times and stays within about 30 of it in the trees, in its lane.
- **WHAAHOOO!** Once a run, off a toe of the spines on any line through them, Tomas throws a trick and shouts *"WHAAHOOO!"* on the radio (`TITAN_DAY.whoop`).
  - The first toe with air enough for a trick gets it: a grab where that fits, a shifty where only that does.
  - Off the berm he always tricks, as before. Elsewhere he tricks most of the time.

### The backcountry off his lines

**Follow Tomas through the forest and the timber is fair.** His line's lane is clear of trees within 34 and lighter out to 110. No tree well is within 46 of it (`OFF_LINE.wellsFrom`), and no downed timber lies across it. A Lead on his tail who hits his jumps and stays in his track does not go down.

**Making your own line is harder, but it can be done with care.**

- All the tree wells, over 3,000 of them, are off his lines.
- The downed timber lies thicker the further off any line it is: from 120 off, it thickens to 1.8 times as thick from 300 away (`OFF_LINE`). Per area it is about 2.6 times as dense far off his lines as just beside them.
- The creek bottom keeps its ditch, its open water and the brush and downfall on its banks.

Read the HUD's warning of a well ahead, brake, and hop the logs.

### The day

1. **The boarding.** A 17-second cut-scene on the resort pad at first light (`TITAN_BOARD` in `src/sim/titan-day.ts`):
   - The Lead and Tomas carry the skis and the board to the cargo basket on the aircraft's left skid. By 3.9 s they are strapped in.
   - Then Tomas climbs in, Moxie walks in at the Lead's heel, and the Lead follows.
   - Nobody goes through the basket or the gear in it:
     - they stand clear of the basket's frame to load it;
     - they walk round the front of it, past the ski tips, to the door;
     - they are drawn stepping up on the skid and up into the doorway as they cross it (`boardStepHeight` in `src/game/chase/titan-shot.ts`). The step is measured from the hull, not from the snow under each of them, and it holds wherever the copter is down on Titan: at the foot, at the lodge pad and at the pads up top, not only in this scene.
   - **Everyone in the cabin stands where the hull is drawn.** On a pad that is not level the skids stand on the highest snow under them, so the hull is raised by up to 8 over the snow under its middle. The seats, Moxie on the floor, the cabin camera and the step all go up with it (`craftFrame` in `src/game/chase/titan-shot.ts`, `aircraftBase` in `src/game/chase/aircraft.ts`). They had been drawn on the snow under the middle, so their legs went into the bench and the floor.
   - **The cabin is lined** just inside the hull: a headliner, walls and a floor, windows in both doors, and a real gap where the left door stands open (`src/game/chase/aircraft.ts`). The camera starts well inside it, clear of the walls, the roof and the floor.
   - **They sit on the bench, not in it.** Three across in a narrow cabin, the Lead and Tomas take the **aboard** pose: knees and boots together, hands on the thighs, elbows in. `cabinSeat` places each from their own body: back on the backrest, then thighs on the cushion or boots on the floor, whichever is higher. The bench sits low and forward, where the roof clears Tomas's helmet, and the places are 7 either side of the middle, inside the curve of the floor.
   - Moxie lies asleep straight down the middle of the floor, between their knees, clear of the bench, the walls and the pilot's seat (`AIRCRAFT_CABIN.dog`). She is longer, tail to nose, than the cabin is wide, so turned to the door she went through its side.
   - The belts click shut one at a time, Tomas, the Lead, then Moxie's harness, each with its own **buckle** sound. Then the door slides shut over a second on Kai's word.
   - The Follow camera films it in three shots: by the basket, at the door, and inside the cabin looking at the bench (`boardShot` in `src/game/chase/titan-shot.ts`).
   - **Skip** puts everyone straight in their seats, belted, and skips the flight too, to the pad board.
2. **The dawn flight.** At 6:21 (`TITAN_DAY.dawn`) Kai lifts off for Titan Mountain. Tomas talks over the headsets, and his lines are tagged **COMMS** on the panel:
   - to the Lead: *"Try to keep up with me today, Old Man!!"* (**Old Timer** for a female Lead, through `titanSays`);
   - then he laughs and turns to Moxie: *"And you, Moxie: when we get to the bottom you need to get those SQUIRRELS!"*
   - Then **THE DAY** card sets out the two missions.
   - **Skip** goes straight to the pad board.
3. **The pad board.** In the hover over the face, the Lead picks any open pad and one of Tomas's two lines down from it, each a button on the pad's card with where it goes. The run's turn of the two is starred (`titanLineFrom`).
   - **A brisk run in.** Kai flies across from the hover at 170 (`TITAN_DAY.padRun`), over the timber and clear of it, to 22 short of the pad. He brakes on a curve the aircraft can hold (`HELI.brake`, with `end` on the `fly` leg), so he comes in at the speed the landing takes up from there, with no lurch at the change. Then he sets down onto the pad as onto any other. Any pad is now 12 to 19 seconds from the board. It had been 49 to 84 seconds, at the crawl of the last of a landing (30) the whole way.
   - **The flight in swings round the copter.** Once a pad is picked, the flight camera orbits the aircraft all the way down to it, rather than looking at its tail (`titanOrbit` in `src/sim/titan-day.ts`, the orbit in `src/game/chase/heli-shot.ts`). It eases in from where it was, goes round at a full turn in about 18 seconds (slower with reduced motion), so most of a turn on the run in, and rises and dips as it goes. It keeps the copter in the middle of the picture, over a ridge too, and eases back behind the nose as the aircraft sets down.
   - **Out at the pad.** Each gets out of the door over the skid at the step and round the front of the basket to a place clear of it, Tomas first, then Moxie and the Lead (`titanDoorOut`, `TITAN_DOORWAY.out` in `src/sim/titan-day.ts`). Nobody goes under the hull or through the skis in the basket, and nobody is put down outside: the Lead walks out of the door too. Tomas, still in his seat waiting his turn at the door, is drawn aboard, not on the snow under it. The aircraft's own shot stays up until all three are clear of it (`heliShotOf` in `src/app/camera.ts`), because a camera behind the Lead walking out of the door would start out on the far side of the hull. Then the reveal, or the run.
4. **The reveal.** On a top pad, the group stands where they got out for 7.5 seconds (`TITAN_REVEAL`) while the camera takes in the face (`revealShot`):
   - it starts close behind the Lead, swings out over the fall line, drops below the pad and looks back up the face at the group, then comes in behind the Lead again;
   - the run and its clocks start only after that, with Tomas's count-down;
   - **Skip** cuts it short.
5. **Run 1: chase Tomas to the snowcat at the foot.** The Lead has to be there within five seconds of him (`TITAN_DAY.keepUp`: Titan keeps its own window, not Keep Up with Tomas's ten), hitting his jumps and the drops he sends. Each one matched counts, and he cheers it. Meanwhile Moxie trees **30 squirrels in 10 minutes**.
   - **Tomas slows only for the hero camera** (`tomasSeesReplay`), as on every Tomas day (see [Keep Up with Tomas](#keep-up-with-tomas)). A matched jump never eases him off. A landing the hero camera replays does: *"Huge! I saw that one. Okay, I'll ease off a bit."*
   - **An epic crash and he waits.** If the camera replays a crash and he is ahead of the Lead, he pulls up: *"Whoa! Epic wipeout! I'll wait: shake it off."* He waits, at most 30 s (`TOMAS.crashWait`), until the Lead is up and riding again at 6 or more, then *"There you go! Let's ride!"* The crew card reads *Pulled up, waiting for you*, and the chase panel says *Tomas waiting for you*.
   - Played as the Lead, Moxie hunts close round the Lead all the way down (`TITAN_DAY.leash`, 240).
   - Played as Moxie, the AI Lead chases Tomas at 95% of his pace (`TOMAS.aiShare`, as on the Wild Mountain). On each of Titan's eight lines open on run 1 it is at the snowcat 5.1–8.9 s behind him (it was 11.5–14.5 s at 85%), without a fall: closer, but on its own it still misses Titan's five seconds.
   - Most of her count is planted in the bottom 3,600 of the line (`TITAN_DAY.foot`), so a Lead who rides the top fast costs her nothing.
   - When her time runs short, the panel prompts **Play Moxie**. Once the Lead is down at the snowcat with her count still to make, the player is switched to Moxie automatically to finish it.
6. **At the foot, Moxie runs back.** Wherever she was played or left, the Lead calls her in ("Moxie! Here, girl!"):
   - From well up the mountain she comes down the line the run was skied at a flat-out 245 (`TITAN_DAY.runBack`). From nearby she comes in round the trunks.
   - Nothing moves until she is at the Lead's heel: the Follow camera runs with her, and the panel offers a **Skip** that puts her there.
   - She is never towed: when the party then goes to the aircraft, they skate across the snow together and wait out in front of the door, clear of the basket, while Tomas climbs in (`TITAN_DAY.skate`, `TITAN_DOORWAY.queue`).
   - **The way round to the door**, at the foot and at the lodge pad, from anywhere round the aircraft (`titanDoorStep`, `titanQueueStep`). From in front of the door they go to the step on the skid and in. From aft of it on the left they go out past the basket and forward round its front. From ahead of the nose they go out to the left side. From between the skids they go along them to their ends and out. From the right side they go out from it and round ahead of the nose. Nobody goes through the basket, the skis in it or the hull, and nobody crosses the skid except at the step. Each corner of the way counts as reached a little short of it (`TITAN_DOORWAY.near`), so a walker who ends a hair short of a corner after the turn into the aircraft's axes and back never stands there for good. Tomas had, at the step, after a failed first run and the flight home.
7. **The player's choice, after every run.** Whether both missions were met or not, Tomas states the way on, and the panel offers three (`titanOnwardRow`, `checkTitanOnward`, `titanOnward`):
   - Until the player chooses, the three of them wait at the foot, however long that takes. Nobody climbs into the copter on the pad beside them (`titanChoosing`).
   - **Snowcat to the lodge**: the snowcat waits in the yard at the foot from the start of each run. The Lead drives it up the road to the lodge, plowing as it goes, with Tomas and Moxie in the back. A toggles the blade, and the drive can be skipped. Kai flies up to the lodge pad alone to meet it: anyone in the aircraft is out of it first (`outOfAircraft`). After a run short of both, the snowcat is still the player's, and another try is flown or skied from the lodge.
   - **The copter for the next run**: another try after run 1 short of both, run 2 after run 1, or run 3 to the Summit after run 2 (see below). Kai is on the pad at the foot. Everyone boards, and he flies them to the pad board.
   - **The copter home.** Everyone climbs in first: the rotor spools on the pad until the last of them is aboard (`boardingHome`). On the way home the crew card says where each is now: the Lead and Moxie *In the copter*, Tomas *In the copter, buckled in*.
   - **Kai's fuel call.** When the tanks will not cover another lift and the flight home with the reserve left (`titanLowFuel`, the allowances in `TITAN_DAY.fuel`: 60 for a lift from the foot, 41 from the lodge pad, 18 home; with the brisk run in to the pad a lift measures 42 to 45 from the foot and 32 to 33 from the lodge pad, and two lifts still leave him short for the Summit), Kai radios the Lead: *"I'm low on fuel: not enough for the Summit and home. It's home now, or take the snowcat up to the lodge while I go and refuel, and I'll come back for you at the lodge pad."* The copter button is then refused with that reason, and the panel shows it.
   - **Refuelling.** Take the snowcat and Kai flies out to the resort pad (`planTitanRefuel`), tops up to full, radios *"Topped up at the resort. Heading back for you: the lodge pad"*, and flies back to the lodge pad to meet the snowcat (`titanRefuelled`).
8. **At the lodge**: **Ski down** from it (the other lodge line), **Fly to the top** (the pad board; **Fly to the Summit** for run 3), or **Fly home** (`flyHomeFromLodge`). A plan line says what the next run is. While Kai is away refuelling, flying waits for him to be back on the lodge pad.
   - **Lunch at the Après** is offered once a day. The Après Restaurant & Bar is a timber hall beside the lodge with a patio deck in front (`TITAN_APRES`).
   - The lunch is a 15-second cut-scene (`TITAN_LUNCH`): the Lead and Tomas sit across a patio table with a beer and a burger each, and the glasses clink. Moxie lies at their feet with a dog treat.
   - Then everyone is back out on the steps, and the choice to ski or fly is offered again.
9. **Run 2**: Tomas is faster again (pace 1.25 against 1.1), and Moxie needs **35 in 8 minutes**.
10. **Run 3: the Summit, open at last.** Both missions met on run 2 and the panel's heading is *BOTH MISSIONS DONE AGAIN — THE SUMMIT IS OPEN*. Run 3 is by copter only, from the foot or the lodge pad (`TITAN_DAY.finale`): the pad board offers only Titan Summit, with either of Tomas's two lines off it, and every other pad reads *run 3 is the Summit, open at last* (`titanPadsFor`). Tomas rides at pace 1.25, and Moxie must tree **35 squirrels in 8 minutes**. Then they fly home (*THE SUMMIT — TITAN MOUNTAIN THREE TIMES!*) and the debrief. Turn it down and they fly home after run 2.

Fail run 1 and another try is offered by copter or from the lodge, as long as the fuel covers it (`titanNext`). A run after the first that falls short ends the day: the snowcat or the copter home. The Lead or Moxie can be played at any time.

### Stuck in a tree well

A Lead who rides into a small spruce's well is in it to the shoulders: in the Follow camera only their head and shoulders show over the snow, the skis or the board are under it, and in First-Person their eyes are just over it. Nobody gets out of one alone (`stepTitanStuck`, `stepTitanWell`, `tomasToWell`, `moxieToWell` in `src/sim/heli-drop.ts`; `TITAN_DAY.well`).

1. **The call.** The Lead shouts *"Tree well! I'm stuck! Moxie! Tomas!"* and Tomas radios back *"Hold on, I'm coming back up to dig you out. Moxie, find the Lead!"* The panel's warning reads **TREE WELL** with what is needed now, and the prompt says *switch to Moxie to find the Lead*.
2. **Moxie has to find them.** Played, run her to the Lead; on her own, she leaves her squirrels and noses in to them round the trunks. Within 26 of the Lead (`find`) she has them: she barks, *"Woof! Woof!"*, the Lead calls *"Good girl, Moxie!"*, and she stays by the well until they are out. Until she does, nobody is dug out, whoever else is there.
3. **Tomas climbs back up.** He is out of his bindings and boot-packing back to the well at 22, faster from far off so the climb is never more than 25 s (`climb`, `climbMax`). From further off than 300, down at the snowcat say, his climb is taken up from 300 below the well, out of sight. The crew card counts the metres down.
4. **He digs them out.** Beside the well, with Moxie's find in, he digs: 3.2 s of shovelling (`seconds`), drawn with the shovel and a shovelful of snow every 0.55 s. Then *"There. Out you come! Give those small spruce room."* and the Lead is on the snow beside the tree, and Tomas back on his skis and away down his line.

Moxie's clock keeps running all the while: a well costs the time it takes. The Lead played as Moxie stays in the well too: they do not ride on out of it.

### Wind, snow and speed

- **Light snow, and wind on the summit.** Run 1 is *"First light, light snow, wind on the summit"*; run 2 is *"Light snow, the wind dropping"* (`titanSky`).
  - Both the wind and the snow are heaviest on top. `titanAir` in `src/sim/titan-air.ts` scales them with height: the full wind on the summit, 45% at the tree line and 16% at the foot. The snow is 2.6 times as thick on top as the day's rate, and 0.85 times as thick in the timber.
  - The wind gusts by up to a third, slowly (`titanGust`).
  - **The forest mutes the wind.** In a thick stand it is felt at 38% (`titanShelter`, from the trees round the ear). It is heard lower and duller too: in the trees the storm-wind sound loses most of its howl and is cut off at about 650 Hz (`stormVoice`'s `shelter`).
  - The Follow camera's flakes and the 2-D map's both follow the same air. The flakes thicken and blow harder on top.
- **Speed is felt, on every mountain.** Riding as the Lead on skis or a board in the Follow camera, on Titan, the Wild Mountain or anywhere else (a Lead flat out runs about 115–160 on the Wild Mountain, up to 230 on Titan):
  - **The camera comes in close.** From 80 up to 180 it closes in (`CLOSE_IN` in `src/game/chase/rig.ts`):
    - first it gives up the distance it used to stand back at speed, then comes in by up to 50% of the standing boom. At 140 it is already more than halfway in;
    - the lens widens by up to 0.2, and the Lead is drawn nearer the middle of the picture, so all of them still fits the clear part;
    - flat out the picture shivers as the skis chatter: a roll of up to 0.006 radians and a pitch of half that, on two shakes that never line up;
    - it comes in over about half a second and eases back out more slowly.
    - Reduced motion, a machine, a scene and Moxie are left as they were.
  - **The snow streaks past.** From 80 up to 165 the speed-snow overlay comes in (`SKI_SPEED_SNOW` in `src/game/speed-snow.ts`), streaking along the line of travel, until the Lead leaves the ground.
  - **The powder flies.** It is a powder day (`src/game/powder-plume.ts`):
    - a turn throws about half as much again as it did, and the puffs are bigger and hang longer;
    - running straight through fresh or deep powder from 50 up, the skis plough up a low wake behind them, up to 16 puffs a second;
    - takeoffs, landings and hard landings throw more, and Tomas throws 70% of the Lead's plume rather than half;
    - the pool of puffs is 240 on a desktop (64 on a touchscreen).
  - **The edges hiss, on every mountain.** A carving sound of filtered noise rises with speed from 60, is fullest from 210, is sharper and louder on a hard edge, softer in deep powder, and silent in the air (`carveVoice` in `src/app/titan-sound.ts`). The closer the camera has come in, the louder it is: at 30% far out, full when close. It is quiet while a replay plays.
- **Hero replays.** One big clean landing in four by the played Lead comes back as a replay (`REPLAY_RULES` in `src/sim/replay-rules.ts`):
  - It counts as worth one off a peak of 10 or more, off 2.5 or more with a trick brought round, or off a powder pillow of 6 or more with a trick (`heroWorthy`). It was a peak of 5 with a trick, and moguls never counted, so on the Wild Mountain, whose named jumps are 2 to 6 high and whose landings are mostly pillows, the hero camera almost never came up on Keep Up with Tomas.
  - The roll is the seed's, a quarter of the time, but never more than three landings worth a replay go by in a row without one (`heroDue`, `REPLAY_RULES.hero.dry`). Across seeds a replay comes up on 24–42% of worthy landings.
  - The Lead is seen riding away for 0.7 s, then the whole day holds still while the replay plays: the clock, the Lead, Tomas, Moxie, the squirrels and the hunt's countdown.
  - The clip runs from half a second before takeoff to 0.7 s after the landing, 2.2–2.8 s on screen, slowest round the peak.
  - The picture side keeps the last 5 s of the Lead on a tape, a frame at a time (`ReplayTape` in `src/game/replay.ts`). It cuts the clip from it and films it from one of three hero angles:
    - from the side, across the line, by the peak;
    - low from below the landing, looking back up;
    - orbiting the rider.
  - The angle that is picked is the first that can see the rider all the way through (`pickShot`), or else from high above.
  - Only the Lead is drawn: Tomas, Moxie and the other guests are not where they were then.
  - The replay is framed with letterbox bars and a **REPLAY** caption naming the trick and the lip. **A** goes straight back to the run.
  - With no 3-D picture to play it in, the day goes straight back.
- **Tumbles at speed.** Half of the crashes the played Lead has at 120 or faster are a tumble, replayed (`tumbleRoll`):
  - The tumble is one of four:
    - a cartwheel;
    - a tomahawk, head over heels;
    - a barrel roll, laid out;
    - a yard sale, which leaves the skis behind.
  - It lasts 1.5 s and carries them on down the snow, up to 0.42 of their speed, slowing (`stepLeadTumble`).
  - It wheels off round a trunk it goes into, never into it, never over a lethal cliff, to within 16 of a cliff's edge, or into the creek.
  - They bounce three times, each lower, with snow thrown up at each bounce, and end lying flat. They then get up as from any fall.
  - The replay begins 0.3 s after the heap is still: 3.2 s from a second before the crash. The figure is turned over whole about the hips (`FigureBatch.turnAbout`).
  - Slower crashes, and those the dice spare, are the plain fall they always were.
- **The creek is heard.** Within 560 of the water it is heard, rising to full at its bank, louder where it is wider (`creekLevel`). Aboard the aircraft or the snowcat it is not.
- On Titan, `titanSounds` in `src/app/app.ts` drives the wind, the creek and the carve each frame, from the played character's ears. The 2-D map, the minimap, the Follow camera's ground and the 3-D lodge, first-aid station and barn are drawn from the same sim data (`src/game/titan-view.ts`, `src/game/chase/titan-site.ts`, `raiseTitanBuildings`).

## Weather and flight limits

Each mountain has its own seeded weather profile through the morning: visibility, wind and cloud base. It is the same for the same seed. The trip runs on the game's accelerated clock, as the resort shift does: one simulated second is 20 seconds of trip time. The day starts at 09:00 and the last drop leaves at 15:00. The flight limits are **fictional game numbers**, not an operator's real minimums (`HELI_LIMITS`):

- 55 km/h of wind at a landing zone;
- visibility 0.45;
- a 150-unit ceiling margin;
- for the couloir, better than visibility 0.7 and less than 40 km/h of wind.

High, exposed landing zones close first in wind. The `HELI-DROP-STORM` seed starts on a hold, and the aircraft waits on the pad until the weather clears.

**On the snow, the Wild Mountain's weather changes the riding:**

- **Flat light changes the jump calls.** Every guest's landing limit drops by up to 10 impact units as visibility falls. Below visibility 0.35, nobody airs anything: "Flat light: cannot read the landing".
- **The cliff warnings reach further.** The warning band above a lethal lip grows from 70 units in clear weather to 130 in thick cloud. The red lip marks are on the maps whatever the weather, so **no cliff is ever invisible in fog**.
- **The Follow camera's sky and snowfall** come from the Wild Mountain's weather, not the resort's.

## Haptics

The aircraft adds these controller patterns:

- `heli-spool`
- `heli-liftoff`
- `heli-touchdown`
- `heli-skid`, for a touchdown on an exposed zone
- `heli-hold`
- `heli-downwash`
- `heli-shutdown`

Moxie's powder dive uses her existing patterns: going in is `dog-land`, and coming out is `dog-bound`.

On the Wild Mountain, a lethal-cliff warning is three short taps, with a 2.6 s cooldown. The Lead going over a cliff (`expedition-ended`) is a single 120 ms low pulse. Neither is a long or repeating rumble.

Each one sits below every alert in priority, so a guest separation or Moxie's alert always comes through over the rotor. They are played through the existing haptics service and its settings. `scripts/heli-check.mjs` checks that the game asks the Gamepad API's `vibrationActuator` for effects during the flight. **Physical Xbox vibration has not been verified on real hardware.**

## The look of the Follow camera

These apply wherever the Follow camera is used, on the resort and on the Wild Mountain.

**People are solid figures, like Moxie.** The Lead, Tomas and the guests were painted pictures stood up to face the camera, one of 32 fixed directions, repainted 12–20 times a second. Moxie was a lit solid. Now the people near the camera are built the same way she is (`src/game/chase/rider-mesh.ts`), each frame, from the pose the scene has just put them in:

- The solid is made from the same rig, garments and colours as the painted figure (`solidRider` in `src/game/characters/rider-art.ts`): jacket cuts, packs, helmet, goggles, boots, gloves, poles, the Lead's cross patches and the stitching. So everyone is who they were.
- Every pose comes with it: riding, carving, braking, the tuck, a push, the air and its tricks (grab, spread, tweak), a fall, standing, walking, the radio, the probe and the shovel.
- They are lit by the same sun and sky as Moxie and seen from wherever the camera is, and they move through a pose rather than stepping between painted frames.
- The ten people nearest the camera within 700 units are solid (five within 320 on low detail). Beyond that, in a chairlift's chair, or while fading in or out, a person is still the painted figure. Stitching and patches are left off a solid figure more than 300 units from the camera.
- Skis, boards, shadows and thrown snow are drawn as before.
- The view from above is unchanged: it still uses the painted figures.

One solid figure is about 5,200 vertices with its trim and takes about 1 ms to build here in the test runner while the suite was running, so ten is the cap.

**Trees near the camera are solid.** Every tree was a flat cutout turned to face the camera. Now the trees near whoever the camera is on are 3-D objects: a tapered trunk and tiers of eight drooping boughs, each bough a bowed ridge with a valley either side and, where the tree carries snow, a white pad lying along the top of it out to the tip (`src/game/chase/tree-mesh.ts`). One mesh is built per kind of tree (spruce, fir, pine, old spruce, young and alpine, two of each) from the same forms and greens the cutouts are painted from (`CROWN_FORMS` in `src/game/terrain3d/crowns.ts`), so a tree is the same size and colour whichever way it is drawn. Each tree stands its own way round and in its own shade of green, from where it stands.

- This is on **both mountains**: the resort's trees and the Wild Mountain's, in the Follow camera behind the Lead, Moxie, a machine or the helicopter.
- A tree is solid within 620 units of the camera's subject (380 on low detail, 300 on a software renderer) and a cutout beyond. Across the last 70 units the cutout thins out as the solid one fills in, so there is no pop.
- A solid tree is 300–530 triangles. The densest timber on the Wild Mountain puts about 430 trees and 190,000 triangles in reach at full detail; they are drawn instanced, one call per kind of tree.
- They are lit by the same sun as everything else, with dark undersides, and they thin to a lattice between the lens and Moxie exactly as the cutouts do, so she is not lost behind a trunk.
- The Classic map and the Dimensional Map are unchanged: seen from above a tree is still its painted picture.
- A squirrel up a tree sits on a real bough of that tree's mesh, on the side Moxie is on (`treePerch`, `squirrelInTree` in `src/game/hunt-view.ts`).

**Squirrels near the camera are solid.** On Moxie's day off the squirrels were small painted figures turned to the camera. Now the sixteen nearest whoever is played, within 460 units, are 3-D squirrels (`src/game/chase/squirrel-mesh.ts`): a body, haunches, four legs and feet, a head with a muzzle, a dark nose, eyes and two ears, and the brush of a tail, in the white, gray and brown coats the painted ones have, paler underneath.

- Four poses: **sat up** on its haunches with its forepaws at its chest and its tail curled up its back (watching, and scolding from a bough with the tail flicking); **running**, a bound in eight steps from gathered to stretched out with the tail streaming; **nose down** in the snow, feeding; and **climbing**, the bound stood on end with its belly to the bark and its head up.
- A pose is built once (about 1,900 vertices) and kept, then set down each frame where the squirrel is, turned the way it faces, in the same batch and with the same sun as the people (`FigureBatch.addMesh` in `src/game/chase/rider-mesh.ts`). So one running across you is seen side on, and one going away is seen from behind.
- On the snow each has a small soft shadow under it, which is most of what shows a white one against the snow. A chirp is drawn as three arcs by its head.
- Up a tree it climbs the trunk and sits on a bough of the solid tree, as before, now as a solid squirrel.
- Further off than that, and in the views from above, a squirrel is still its painted figure. Eight are solid on low detail.

**What is on the debris is solid.** On a Moxie Takes Point rescue her flags, the riders who have been dug out and the snow thrown out of each hole were painted pictures turned to the camera. In the Follow camera they are now 3-D figures (`src/game/chase/rescue-figures.ts`), set down in the same batch and under the same sun as the people:

- **A flag** is a wand 40 units of the figure's own tall with a knob on top and a little snow heaped at its foot, and a two-tone red pennant made fast down the top of it. The pennant waves in twelve steps, built once each; all the flags stream the same way, each a little out of step with the next, faster as the storm comes in, and still with reduced motion.
- **A rider just out of the hole** lies on a mat on their back under a gold foil blanket, boots out of the end of it, in their own jacket and hat. **A rider waiting at the landing site** sits up in a teal bivvy bag with two amber straps, facing the pad.
- **The snow out of a hole** is two lumpy white heaps beside it, which grow as the hole goes down.
- The flags by the rocks on Moxie's Day Off are the same solid flag.
- Seen from above (the Classic map and the Dimensional Map) these are still their painted pictures. The slide itself, the hole and its ring are painted on the snow in every view.

**A tree is there once, and nothing on the snow is drawn through what is in front of it.** Two faults in the Follow camera on the Wild Mountain are fixed:

- The Wild Mountain's painted trees and rocks were being stood up in the Follow camera as flat pictures as well as the solid trees and boulders that camera builds itself, at a slightly different size, so a painted tree showed in front of or through its solid one. The painted ones are now left out of that camera (`WildView.standing`).
- The scene told the Follow camera "this is a marker, draw it over everything" by a sprite's place in the draw order, with the line at 5,200. The resort is 4,800 tall, but the Wild Mountain is 10,000, so everything standing on its lower half (trees, rocks, flags, riders) was drawn with no regard for what was in front of it: over the helicopter, the sleds and Moxie. The line is now far above any map (`DEPTH` and `drawnOnTop` in `src/game/depth.ts`).

**Moxie is nine tenths of her old size** beside a person in the Follow camera (`FIGURE.dog` in `src/game/figure-scale.ts`). Her paws still meet the snow under them and her jump is the same height. **Her head has more to it** (`headAndNeck` in `src/game/chase/dog.ts`): the lighter insides of her ears, a round nose pad, a cream throat and cheek ruff, and a lower jaw that drops to show her tongue when she pants at a run or a climb, or barks. **Her eyes** were flat amber discs that stood out from her head with a pale spot over each, and looked wrong. They are now dark brown, set flush in the fur with a dark rim, a pupil and a small point of light. **She wears orange snow booties** on all four paws, for the snow and the ice: orange like her vest, each cinched above the paw with a dark strap, in every gait and every scenario. The painted Moxie of the views from above has the same booties and darker eyes (`src/game/characters/dog-art.ts`, and the small map figure in `src/game/art/atlas.ts`). Her body and tail are unchanged.

**The time of day on a Keep Up with Tomas day** (`src/game/chase/daylight.ts`). The first run is lit as morning: a warm low sun, blue in the shade, a little colour in the sky. Once the first run is finished the light turns, easing over ten to fifteen seconds, to a bright clear midday for every run after it: a whiter and stronger sun, a deeper blue overhead, and the eye carries about 30% further. A storm takes both away. The sun stays where the mountain's baked shadows have it, so only the colour and strength of the light change, not the direction of the shadows. The guided Heli-Drop trip and every other scenario are lit exactly as before.

**Moxie's paw marks.** In the Follow view a print is drawn the size of one of her paws as she is drawn there (`PAW_FOLLOW`, 1.7 units across), and left and right fall 2.3 units either side of her line, inside her own width. The elevated view keeps its enlarged marks, which are there to be read from above. Before this the Follow view drew each print about the size of her head.

## Architecture

- **`src/sim/region.ts`** holds the active region and the shape a region fills in (`RegionTerrain`). With no region entered, every query answers for the resort exactly as before. Region code wraps itself in `withRegion`.
- **The party's region for the whole frame.** `App.enterPartyRegion()` enters it at the start of each frame and again after the sim step, so the HUD's readouts, the scene's drawing and the input all answer for the mountain the party is on. `HeliDropSim.step` enters the party's region and puts back whatever the caller had.
- **`src/sim/wild-mountain.ts`** holds the Wild Mountain's geometry, routes, stops, landing zones, scenery stream and place names (`wildWhere`).
- **`src/sim/heli-drop-plan.ts`** holds the plan and its pure rules:
  - the guests and their kit;
  - the checks and their faults;
  - the helipad site and the departure order;
  - weather, flight limits, landing-zone holds and route eligibility;
  - the bonus drop's rules.
- **`src/sim/heli-drop.ts`** holds `HeliDropSim`, which extends `MissionSim`. Riding, Moxie, probing, digging, stabilising and the sled tow are the mission's own. Heli-Drop adds:
  - the helipad stage and the aircraft;
  - the guests and the descent;
  - the extraction and the end.
  
  A proxy runs each outside call inside the party's region, so the HUD, the app and the tests never see resort answers for Wild Mountain points. Resort-only tools (drone, snowcat, cannon, charges) are refused by the sim, not only greyed in the dock. Small hooks added to `mission.ts`: `resumePockets`, `stepInactiveLead`, `afterStabilized`.
- **App and UI:**
  - `src/app/app.ts` handles `heliCommand` and puts the panel on the pad when a choice appears.
  - `src/app/heli-store.ts` stores the learned explanations.
  - `src/ui/heli-panels.ts` draws the panel and the debrief.
  - The haptics live in `src/app/haptic-patterns.ts` and `src/app/haptic-events.ts`.
- **Drawing.** `src/game/wild-view.ts` paints the Wild Mountain's ground from its own terrain:
  - hillshade from its heights, and rock drawn with sharp, broken edges;
  - the timber floor and the couloir;
  - the guide lines and landing-zone pads.
  
  It also plants the Wild Mountain's own trees from its own scenery stream, adds the names, and adds live marks for landing zones the weather has closed and for the next stop. A hazards layer draws the downed timber, the cliff lips with their ticks and the drop chevrons. `WorldScene` switches mountains by the party's region. It puts the resort's art away while the Wild Mountain is shown and restores it exactly afterwards. Nothing of one mountain is moved or scaled onto the other. The trip's helicopter is mirrored into the shared aircraft state the views already draw.

- **Freeride:**
  - `src/sim/heli-freeride.ts`: the flight forecast, the guests' jump calls, the bypass and the leadership measures and score.
  - `src/sim/wild-hazards.ts`: the lethal cliffs (the face, the lip crossing, the warning band) and the small drops' ground.
  - `src/sim/tricks.ts`: the tricks, their phases, how a landing meets them and their score.
  - `src/sim/ride-air.ts`: `launchKick`, the one launch rule the riding model and the forecast share.
  - `src/sim/wild-mountain.ts`: the downed timber (`wildDebris`), raised into the region's obstacle grid.
- **The Follow camera:** `src/game/chase/wild-site.ts` and the per-region `SITES` in `src/game/chase/index.ts`. `src/game/terrain3d/structures.ts` lets a site have no lift, and `raiseBoulder` is shared.
- **The minimap:** `src/ui/wild-minimap.ts` makes the model, which decides what may be shown, and draws it. `src/ui/hud.ts` gives it a slot.
- **Moxie's Day Off:** `src/sim/squirrels.ts` holds the pure rules: the three kinds, where they are planted, how they forage, flee, tunnel, climb and stay treed, what Moxie's nose and anybody's eyes have, who she chases for herself, and the run's verdict. It asks the mountain only through `HuntWorld` (trees near a point, open ground, soft snow). In `heli-drop.ts`, `startHunt` plants a run, `stepHunt` runs the clock, the squirrels, the scent and the copter, `huntLead` rides the AI Lead to its rocks and on to the pickup, `quarryAnchor` points AI Moxie's heel at the squirrel she is after, and `flagRock`, `sendMoxie` and `loadUp` are the player's commands. `isMoxieDay` in `src/sim/scenario.ts` turns the day on from the seed. The panel's block is `hunt` in `src/ui/heli-panels.ts`; the minimap's part is `WildMinimapHunt` in `src/ui/wild-minimap.ts`; the squirrels, holes and flags are drawn by `src/game/hunt-view.ts` from sprites in the atlas. For the Follow camera `HuntView.solids` gives each drawn squirrel's place, heading, size and pose; `mirrorScene` in `src/game/WorldScene.ts` builds the nearest of them solid from `src/game/chase/squirrel-mesh.ts` and leaves their sprites out. The chirp and the last minute are `hunt` events (`chirp`, `frenzy`) that `src/app/app.ts` turns into sound (`src/app/audio.ts`).
- **Moxie Takes Point:** `src/sim/point-rescue.ts` holds the pure rules: every slide path the mountain has (`slideSites`), the order a seed plays them in (`siteOrder`, `pointSite`), where the four lie (`plantVictims`), the storm (`stormAt`), her nose and ears (`scentOf`, `stepSignals`, `pointer`), the dig (`digPace`), what the Lead and Tomas do (`stepRescuers`), who is lifted next, the line the aircraft searches along (`sweepPath`) and the verdict (`pointResult`). It asks the mountain only through `PointWorld` (the tree line, the slope, open snow, room for a helicopter, a step on foot). In `heli-drop.ts`, `beginAirSearch` starts the clock over the mountain, `stepPointClock` runs it, the storm and what is in sight, `spotSlide` is her bark, `startRescue` puts the party on the snow, `stepRescue` moves the Lead and Tomas, `stepPointMoxie` is her search when she is not played and her Investigate when she is, `stepLift` flies the shuttle, and `callOffSearch`, `stepWrapUp` and `boardRescue` end it. `isPointDay` in `src/sim/scenario.ts` turns the day on from the seed, and `nextPointPlay` in `src/app/heli-store.ts` counts the plays. The panel's blocks are `pointPad`, `pointAir` and `pointRescue` in `src/ui/heli-panels.ts`; the top bar's clock is in `src/ui/panels.ts`; the minimap's part is in `src/ui/wild-minimap.ts`; the ring's rescue mode is in `src/ui/scent-hud.ts`. `src/game/point-view.ts` draws the slide on the ground and the flags, the dug-out riders and the sleds; `src/game/vehicle-poses.ts` builds the sleds solid for the Follow camera. The light, the reach of the eye, the falling snow and the blown snow across the picture are `rescueDaylight`, `rescueSight`, `rescueSnow` and `rescueVeil` in `src/game/chase/daylight.ts`. The buried riders' whistle, shout and radio are `point` events that `src/app/app.ts` turns into sound at the loudness the listener has them. The bonus round is `startBonus`, `stepBonus` and `endBonus` in `heli-drop.ts`: it plants the Day Off's squirrels along `bonusLine` (in `point-rescue.ts`, with the bonus's numbers in `POINT.bonus`) and runs them through `stepQuarry`, the one squirrel-and-scent step the Day Off's `stepHunt` also uses; `atTheSlide` is true while the party is on the snow there (rescue, bonus, wrap-up). In the Follow camera the flags, the riders out of the snow and the heaps are the meshes of `src/game/chase/rescue-figures.ts` (`flagFigure`, `patientFigure`, `spoilFigure`), listed with their places by `PointView.solids` and added to the figure batch by `WorldScene.mirrorScene`; the bands of the draw order and `drawnOnTop` are in `src/game/depth.ts`. The shovel's stroke is `shovelStroke` in `src/game/characters/rider-art.ts`, Moxie's dig is the `dig` gait in `src/game/chase/dog.ts`, and the two digging sounds are `dig` and `paw-dig` in `src/app/audio.ts`.
- **Solid trees:** `src/game/chase/tree-mesh.ts` builds a tree's mesh and finds a perch in it; `TREE3D_VERT`/`TREE3D_FRAG` in `shaders.ts` draw it; `placeSolidTrees` in `renderer.ts` keeps the list of trees in reach, from a grid, and re-gathers it when the subject has moved about 65 units.
- **Keep Up with Tomas:** `src/sim/heli-tomas.ts` holds the pure rules: his lines, his pace, the jump speed he takes a lip at, how far behind the Lead is, and the verdict. In `heli-drop.ts`, `rideTomas` rides him, `chaseTomas` rides the AI Lead after him, `matchJump` counts a jump hit after him, and `stepKeepUp` keeps the gap and ends the lap at the copter. `isTomasDay` in `src/sim/scenario.ts` turns the day on from the seed; `heli-drop-plan.ts` gives it its one rider and its calm, stable snow. The panel's keep-up block, the lap screens and the day's debrief are in `src/ui/heli-panels.ts`; the minimap shows how far he is and no line for him.

## Tests

- **`tests/titan-doorway.spec.ts`** (10): in and out of the copter's door on Titan without walking through it.
  - The way to the door from more than 70 places all round the aircraft, near and far. The way to each of the two places to wait a turn, and from there in. The way out to each place to stand clear. None goes through the basket, the skis in it or the hull, or over the skid but at the step. All are walked exactly, and again with each step a hair or a little off.
  - From a hair short of any corner of the way, or a hair past it, there is somewhere else to go and the door is reached. With no margin at the corners (`TITAN_DOORWAY.near`) this fails at the step.
  - On a pad that is not level, at four headings: the cabin stands where the mesh draws the hull (the lift over 2), Moxie's floor with it, and 30 higher in the air. The step is on the snow out from the skid, at the skid's top over it, at the floor in the doorway, rises without a jump, and is nothing in the air.
  - Getting out at West Shoulder, Glacier Col, Hanging Shelf and the lodge pad, watched step by step (`tests/titan-walks.ts`). Tomas, the Lead and Moxie all get out and the run starts, with nobody under the hull, in the basket or the skis, or over a skid off the step, and a guest still in a seat counts as aboard.
- **`tests/titan-shot.spec.ts`** (5): Titan Mountain's scenes on camera, and Moxie in the cabin: every part of her inside the cabin's floor, in front of the bench, clear of the pilot's seat and of the Lead's and Tomas's boots, and all of her there.
- **`tests/replay.spec.ts`** (6): the replay's tape (it keeps 5 s, and starts again if the clock goes back), cutting a clip from it and a frame between two samples, how long a replay runs and its slow middle, and each hero angle: the side shot stands off the peak across the line, the low one is past the landing looking back up, the orbit goes round, and `pickShot` takes the next that can see the rider, or high above.
- **`tests/replay-rules.spec.ts`** (7): replays and tumbles.
  - The dice: about one landing in four replayed and one crash at speed in two a tumble, every kind of tumble and every angle coming up, the same seed rolling the same.
  - A tumble turns them over fast then slower, bounces lower each time, and ends lying flat.
  - On Titan:
    - a big clean landing is cued, ridden away from for 0.7 s, then replayed while the clock, the trip, the Lead and Tomas stand still, and the day goes on after;
    - A ends it at once;
    - a tumble off a trunk at 175 carries them on, round the trunk and never into one or back up the hill, then is replayed for about 3 s, and they get up;
    - a crash at speed the dice spare, and any slower crash, is a plain fall with no tumble and no replay;
    - with Moxie played the day is never held.
- **`tests/powder-plume.spec.ts`** (4): the wake behind a straight run (only in powder, from 50, less braking and on a hard edge), the carve's plume for skis and a board, the stop, and the snow thrown growing from a takeoff to a crash.
- **`tests/lead-momentum-camera.spec.ts`** adds two cases for the camera coming in on a fast Lead on Titan:
  - slow, without it asked for, with reduced motion or on a sled it changes nothing;
  - faster, the camera is ever nearer and the lens wider, and flat out it is nearer than with the Lead stood still;
  - it comes in over about half a second and goes back out more slowly.
- **`tests/titan-air.spec.ts`** (7): Titan Mountain's wind, snow and sounds.
  - The sky snows lightly.
  - The wind and the snow are stronger the higher up, and the trees shelter a rider from the wind, both felt and heard (lower, with less howl, muffled).
  - The gusts stay in their range and change slowly.
  - The carve rises with speed, is louder on an edge, softer in powder, silent in the air, and quieter with the camera far out.
  - The creek is heard from its bank and fades with distance.
  - The boarding shots: by the basket on the door's side, at the door, and inside the cabin looking at the bench.
  - The reveal: it goes more than 400 out from the pad, at least 14 over the snow all the way, looks back up the face from below the pad, and starts and ends close behind the Lead looking down the fall line.
  - Lunch: the shot looks across the patio at the table.
  - The Après: it is on the lodge's level ground, and the table, seats and Moxie's place are on its deck, out of the building.
- **`tests/aircraft-visual.spec.ts`** adds one case: the basket hangs off the left skid and nothing is added on the right, and the aircraft with its cabin open and its blades turning still fits its share of the buffer (`AIRCRAFT_MAX_VERTICES`, now 3,600).
- **`tests/titan-mountain.spec.ts`** (27): Titan Mountain's ground.
  - Half as big again as the Wild Mountain each way, steeper than twice the rest on its top third, and downhill from the summit to the lodge to the foot.
  - The bands high up, and drops of 4 to 6.5 in the timber.
  - The forest starts about a third of the way down, with nothing on the spines above it.
  - The glades are under 60% of the timber's density, each with its old growth (more old spruce than young in the Cathedral).
  - Wells round small and medium spruce only.
  - The creek starts by the tree line, is a trickle that grows to more than four times as wide, runs downhill, has open water with brush on its banks, and has bridges that are not water.
  - The creek's ditch: off the bridges, from the top of the forest to above the valley floor, the water is well below both banks, and deeper at the foot than at the top. Under each bridge it is filled level, and it is open again past the bridge's ends.
  - The creek jumps: one on each line that crosses, on the line, on the uphill bank short of the water, pointing across the creek, and raised by its height. From 80 to 210 none lands in the water or in anything, or harder than a Titan fall, and from 150 up each lands past the water on the far side.
  - Four pads on the top third, plus the lodge's and the base.
  - The lodge's ground is flatter everywhere than the flattest ground round the tree line, with its three buildings on it.
  - The road runs from the yard to the barn, switchbacks, and climbs all the way.
  - Every line runs from its pad to the foot, ten in all, two from every pad: the one picked, or else the two turn and turn about.
  - The berm: over 200 lips, all one jump. Every lip is at the bed's low edge facing out over ground below the bed, and none is at the lodge, the yard or a pad. Each lip rises off the bed and falls away below it. The Keyhole and the Cathedral both go off it. The Keyhole crosses it on five legs, each time within 30 of a lip and square to it.
  - The ways down from the top: on each run's turn, the four top pads' lines each cover their own side below the trees, over 700 from the next, all four more than 3,000 across. Each of the eight has 13 or more jumps, more than either lodge line.
  - A pad's two lines: the second runs in the first one's track for more than 1,500 off the pad, then, in the timber, keeps more than 250 off it for over 80% of the way.
  - The cover: with only the first lines (and the lodge's), more than a fifth of the timber is over 600 from a line; with all ten, under 6%.
  - The kickers: more than 30, five or more on every line, each on its line and square to it. They are in the trees above the valley floor, clear of the road, the creek, the lodge and every other jump, and raised by their height. Off every one at 60–210 the flight is never blocked, never into the water, in the air more than 0.2 s and lands no harder than 62.
  - The backcountry: no tree well within 46 of any of Tomas's lines, and over 2,000 off them, 300 of them within 200 of a line. No downed timber within 34 of a line. Far off the lines it lies more than 1.8 times as thick as close beside them.
  - The spines' toes: at least three down each of the four first lines through the spines, none on the lodge's lines, and any of a second line's own only below where it leaves the first one's track. All are above the tree line, 8 off the middle of the line, alternating sides, turned back across it, and clear of pads and drops. Each raises the snow at its lip, and its line rides over every one. Every air off one, straight down the line from anywhere across the lip at 100–200, forecasts a landing no harder than 58.
- **`tests/heli-titan.spec.ts`** (41): the Titan day through the sim, as a player plays it.
  - The card, opening on the boarding with Tomas and Moxie on the manifest. Skipping the boarding (everyone belted, the basket loaded) or the dawn flight goes to the board.
  - The boarding:
    - the basket is loaded before anyone climbs in;
    - Tomas, Moxie and then the Lead board at the door;
    - three buckle cues, all belted, and the door shut;
    - Moxie never moves faster than a walk, so she is never pulled across the pad;
    - nobody walks through the basket's frame or the skis in it, and each crosses the skid in the doorway, up the step.
  - The flight:
    - Tomas's headset lines, with the nickname for each Lead and the order to Moxie about the squirrels;
    - the day's brief;
    - the intercom cue.
  - The reveal on a top pad:
    - it holds the group still whatever the stick does;
    - **Skip** cuts it short;
    - the run's clock starts after it.
  - At the foot:
    - Moxie runs back no faster than her run, without standing still;
    - nothing moves on until she is at heel;
    - both choices are offered;
    - the copter boards everyone in under 20 seconds and flies them to run 2's board, with a count of 35;
    - on that boarding, and on the one at the lodge pad, nobody walks under the hull, through the basket or the skis, or over a skid off the step (`walkWatcher` in `tests/titan-walks.ts`).
  - The flight in from the board: at a frame at a time, to every open pad and the lodge pad, down in under 25 seconds, as fast as the approach speed at least, no change of speed faster than the aircraft can make it, never held up on the way, always clear of the trees, and on the pad picked. Without the run in, the aircraft is still on its way after 60 seconds.
  - Getting out at the pad: the trip's camera stage stays on the aircraft while the Lead is out and walking clear, then the snow once the run is on.
  - The pad board: shut pads say why, and the base is not offered. Two lines under every pad, and a line from another pad is refused. Run 1's line (his first from the pad, none picked), count and clock.
  - The snowcat idling in the yard from the start of the run.
  - Most of Moxie's count is in the bottom 3,600 of the line.
  - Tomas goes off the berm on the Keyhole with a trick and lands it. The Lead matches it with a trick landed, and both keep up.
  - Tomas's eight ways down from the top, both lines from each of the four top pads (the Summit's on a second run's board, its pad open), with the Lead on his tail:
    - he never goes down, and makes 12 or more airs off 8 or more different jumps (the moguls aside);
    - he swings from one side of his line to the other more than 30 times, never 40 off it in the trees;
    - he throws one trick off a toe of the spines with a WHAAHOOO! and lands it;
    - the Lead never goes down or into a tree well, and keeps up.
  - Out of the lodge, the Cathedral's first jump is the berm, with Tomas tricking and the Lead matching.
  - Moxie at heel leaps the berm.
  - Played as Moxie, the AI Lead matches the berm with a trick of its own.
  - Down the West Face Flutes, Tomas and the Lead each air at least three toes of the spines, and nobody falls. The HUD offers the trick, the toes are one jump matched once, the Lead's tricks off them land, and the Lead keeps up.
  - A at a toe is not braked for: on Titan the trick speed is never slower than elsewhere, and is faster for some toes. Pressing A at every toe flat out, each is taken above 90 and landed.
  - With no trick at all, the Lead flat out lands every toe, on the Flutes and on the Keyhole.
  - Moxie hunts within the leash of the Lead.
  - The Play Moxie prompt when time is short, and the switch to Moxie at the snowcat.
  - Two whole days, both missions both runs. The day that flies to the top again lands at the Summit with no line picked and rides its second line, the Transept, on run 2, with Tomas's WHAAHOOO! off its spines and no fall; the day off the lodge has no spines and no shout. At the foot they wait 30 s over the choice with nobody boarding the copter beside them, then take the snowcat: the Lead, Tomas and Moxie go up the road in it and nobody is left in the aircraft. The snowcat is driven by hand (blade down plows, blade up does not) and the drive skipped to the lodge. One day skis off the lodge, the other flies to the top again, then home to the debrief.
    - The day that skis has lunch at the Après first. The Lead and Tomas are seated across the table and Moxie is at their feet, with the cheers cue. Nothing else is offered during the scene. Afterwards everyone is back on the steps, and lunch is not offered again.
  - Run 2 is faster with a bigger count.
  - The retry offered only with the fuel for it.
  - A tree well and the creek each hold the Lead and let them out.
  - Reverting the AI Moxie unwedge (`stepSolid` in `src/sim/search.ts`) fails the ski-off-the-lodge day.

- **`tests/road-wide.spec.ts`** (13): the road's width and where the timber stands; the banks (on alternate sides, higher than anything in the middle, leaving the middle alone, a fast sled in the air off them and riding away); the short cuts (shorter than the road, tight, trees right up to them, drivable where the same distance from the road elsewhere is refused, counted as progress, and quicker than the road when both are driven to the wells); and the fast sled setting off (nose up, back down at speed, not for a gentle start, the bars doing far less) and landing (springs down, back and settled; drawn sat down with more snow thrown).
- **`tests/sled-sound.spec.ts`** (9): the engine's note at idle and through the revs, the turbo spooling and dumping, the whistle heard only as a chirp while it spools, the low rumble at top speed, the whine through the overboost and on a climb, and the bangs and crackle on the overrun (when, how many, how hard, and when not).
- **`tests/moxie-senses.spec.ts`** (9): a value eased toward a target reaches it and stays on it whatever the frame times (the step back off it was the shudder in Moxie's 2-D camera); nose down smells further than head up and head up hears further than nose down; the riders who are out each point at a different unfound friend, the friend is inside the area and off its middle, the same pair always gives the same area, and nobody points at someone who has been found; played through in the tree wells, the first rider out says where a friend was, Moxie on her own works that ground, and her ears are on people during the search and on squirrels after it; the ear turn is clamped and is zero facing the sound; the ring's model carries the ears.
- **`tests/road-hill.spec.ts`** (12): the overboost (in after two seconds flat out, gradually to a fifth over, gone within a second of a lift, never on part throttle, only on the fast sled); the road swept round the hill, clear of it and gentle enough for the overboost, and driven round on it both ways; the way over the top (on the road at both ends, shorter than the road round, a hill far higher than anything else, a steep packed climb that never buries, the launch rock with its drop, the open powder field and every pillow in it); driven flat out off the rock and into the field; fifteen lines and paces with no crash and the sled bounced down the pillows; the other way; and Moxie's size off the sled. In `tests/road-wide.spec.ts` the scripted driver now takes the two tight short cuts at 225 units a second rather than 215: with the overboost the road round a hairpin is quicker than it was, and at 215 the short cuts won by 3.9 seconds against the 4 the test asks for (6.6 before); the assertion is unchanged.
- **`tests/road-feedback.spec.ts`** (24; two more for the squirrels along the road: many, both sides, the same for a seed, bolting from the sled, sat on the road and darting off, down again behind it; and the third-fall test is now the squirrel break; the last eight are Moxie on the sled leaning, tipping and sitting into a landing, Moxie thrown by a fast crash and not by a slow one, back on after a few seconds, the day ended by the third fall, and the touch pedals with the steer-only stick): the fast sled's bars (a flick at top speed turns it less and slower than the other sleds, held over it still comes round, and the road's driver changes side hard less than once a second); the jump into each short cut (across the way in at all four ends, off the road, a sled turned in at speed thrown into the air and landing on packed snow on the built-up bench, the short cut opened out past it and tight in the middle); what is left showing above a tree well (two of four, different things, the same for a play, marked when Moxie comes within sight, drawn for the follow camera until they are out); her ring's colour by whose scent it is; and the light snow the sled drives into (dots at a standstill, longer streaks with speed and longer again while accelerating, still with reduced motion) with the speed gauge on the road's readout.
- **`tests/seed-names.spec.ts`** (7): seeds of their own for the scenarios where nothing flies. The Valley Road Run, the Night Avalanche and the Snowcat Night are on the board as `SNOWMOBILE-ROAD`, `SNOWMOBILE-NIGHT` and `SNOWCAT-NIGHT`, and no card with a `HELI-DROP` code is played on the sled or in the snowcat; all three are still played on the heli-drop rules with the helicopter grounded. The old names open the same scenarios under the new names, a seed made from one keeps what follows the name, and every other seed is left as it was. A new name draws the same numbers as its old one, and deals the riders, the cars and the lift crew in the same places on several plays and runs the same.
- **`tests/road-run.spec.ts`** (10): the Valley Road Run. The road is about two minutes long at the fast sled's top speed, runs the length of the valley, knows where on it anything is, and crosses the creek in order; the scenario is on the board with nobody on the manifest; it opens on a scene with the Lead driving, Moxie aboard, ten minutes on the clock and the helicopter grounded, nobody changes seats on the sled, and the scene can be skipped; the four are in tree wells near the landing site with one radio and three whistles, the same for a play and different for the next; a whole day played through (the road out, the search with the Lead digging at her marks, the bonus, the snowcat at ten minutes, all four aboard, the road home, the results); four other plays won the same way with no squirrel chased; the snowcat at ten minutes with nobody found; and a squirrel nearer than anyone under the snow filling her nose.
- **`tests/night-avalanche.spec.ts`** (19): the Night Avalanche. The River Road is about two minutes long with the mountain on one side and the river on the other, and its own driver gets a sled out and back without leaving it; the trestle and the tunnel are shorter than the road they cut and can be driven; three cars are planted below the road and out of the river with one to three people each, differently each play; the night comes down over the drive, the snow is harder than the valley road's, and the headlight and the torch grow with the dark; the car figures and the hazard lights are built; the scenario is on the board; a whole night is played through (drive, Moxie finding, the Lead digging, bonus, snowcat at ten minutes, the drive home, the results) with nobody in the river; time runs out on an unfinished rescue; a sled that takes both short cuts on the whole half of the trestle gets there more than four seconds sooner with no spill; a sled that holds the middle of the trestle goes through the first hole, costs the fall's time, is stood back at the end it came on by and keeps Moxie aboard; every hole leaves the other half of the deck whole and the road has none; the tunnel has rock over it from mouth to mouth and the trestle and the road have none; the Follow camera is warned before the roof and held down after it; the roof is built as a camera solid over every length of the tunnel and nothing solid is in the sled's way; and the Valley Road Run is unchanged.
- **`tests/snowcat-storm.spec.ts`** (21): the Snowcat Night's second pass. The storm leaves Moxie her nose all night; played, with squirrels in the timber, she is never told to head for the trees, is told where the debris is when nothing is on the air, her status says human scent and *right under you*, her nose's subject is a person, and she finds all four; beside a squirrel well clear of anyone it is called a squirrel. The turbo comes in for two seconds on pulling away, takes the machine further in three seconds than without it, needs a stand with the throttle up before it comes in again, and comes in again on driving into a drift, where it is faster than the blade alone. The engine as numbers: a low slow idle far under the fast sled's, up with pace and throttle, revving in a drift, the whistle only while the turbo is in, muffled and quieter from the seat, quieter with distance outside, and held to sense on nonsense. The wind louder, higher and gustier as the storm builds and a fraction of it in the cab; the radio's loop; the wipers' sweep; and that it snows hard from the start, harder all night, and is blown flat.
- **`tests/snowcat-cabin-cast.spec.ts`** (6): the Snowcat Night's scenes up close. Moxie lies down on her chest well under her standing height with her nose up, and asleep lower still with her nose down and no glint in her shut eyes, breathing either way; the Lead is seated at the sticks, Tomas and up to four of the crew on the benches facing across, hips on the cushions, and Moxie on the floor of the aisle; the people are built as the solid figures they are on the snow, and dozing ones lean back against the wall; with the scene drawing everyone the machine leaves its own stand-ins and its driver out and keeps a blanket for each of the crew. The night's snow piles up as rounded pillows deeper by morning, lower at the eaves than the crown, with the beacon still standing out of it, inside the vertex budget; drifts bank against the belts by morning, deepest to windward, lying on the slope as it is, and icicles hang only once the night has gone on.
- **`tests/snowcat-windfall.spec.ts`** (26): the Snowcat Night's third pass. A pine is down across the East Road on every attempt, on the road, clear of the drifts and solid from either side; the pilot stops at it, the saw is offered only once the machine stands, and Tomas goes out on foot while Moxie stays in and cannot be swapped to; each cut takes its 2.6 seconds held still, a nudge does not cancel it and a firm push held for `SAW_FOOT.pull` does; Tomas is kept off the trunk except while climbing over it when he leans into it, and E from along the trunk walks him to the next mark and cuts it; with three through the gap is open and the machine drives on unblocked. The ridge's rock band is the full hull's width from the couloir's lip at its open end, offers no saw, is driven round on a sidehill that slides the machine (the slip and the round are noted and counted, never blocked), and stood with the sticks let go it does not slide. The machine's whole outline meets the trunk blade-first and turning on the spot, and the blowdown logs from any side; Tomas is never inside the hull, is pushed out of it and walked round its corners, and the HUD points him to the door; a drift is carved progressively; stood at the trunk the bar says to send Tomas out; and on the way down a runaway is called before a slip. The speedometer reads the pace and the rev counter the throttle, and their needles move in the mesh; the blade lamp is green up, amber down, flashes while the blade travels and is dark with the lights off; the ice is not in the wipers' fans, grows with the storm and is only drawn from the seat. The two scenes in the back say what they show, follow the valley road and the night in order, tell the morning for nobody, one or four aboard and bring the grey light and the end of the storm; the back of the machine with everyone in it fits the vertex budget at both details; the camera stays inside it for the whole of each scene, on the people in the back and then turning forward to the Lead, never passing over Moxie or into the people on the benches. The saw idles low and quiet with a burble and screams higher, louder and rasping in a cut, bogging down mid-cut and freeing up through it, quieter further off; and the panel says what Tomas is doing.
- **`tests/snowcat-cliffs.spec.ts`** (22): the Snowcat Night's fourth pass. The two cliff bands lie across the way down where they should, their open ends a lip's width off it with the gap off each on the map and out of rock, the same every time, with a pine down across the second gap. A band is solid head-on. The whole way down, played by the scenario's own pilot and helpers, goes round both bands slowly through the trees (over the crawl only for the moment of coming down to it), cuts the pine into rounds and shoves every one of them aside. The night's snow comes off within five seconds of moving off, down to what lies in the corners and no further. There are squirrels in the forest on both legs, and some bolt up the trees. The blade throws snow once, twice in a drift and three times with the turbo. The rounds snap off where they were cut and settle a little way off it, turned, and are never inside the hull. Timber stands round both ends of each band, off the road and the drive line and out of rock, and the drive line crosses a band only in its gap. Drawn: the band's face is turned down the fall line, the fallen trunk has its limbs until it is cut, the saw sits on the bark and sinks through the trunk with chips flying mostly to the far side, the trunk is limbed bare at its cut marks and nothing (limb, crown or cliff lip) stands over any mark, the saw's camera stands across the trunk from him (straight across when it can), off every part of the machine and out of the trees' crowns, and looks at him through the bare round his mark, never through the fallen pine's own limbs, and Tomas is bent to the saw with both hands on it.
- **`tests/snowcat-night.spec.ts`** (21): the Snowcat Night. It is on the board before the road chapters and starts in the dark in a blizzard with the Lead at the sticks; the same seed is the same night; the East Road runs up the far right with nothing standing or lying in it and no ground the machine is kept off; the drifts are in the same places; the way home is a different way to the same valley road; blade down is slower and grooms, blade up wallows in a drift and blade down cuts it; X is the blade; on a steep the machine runs away with the blade up and the blade holds it; the storm and the cold only get worse for fifteen minutes; the whole night played by the scenario's own pilot and the game's own Lead and Tomas ends with all four in the snowcat and the machine on the valley road, with Moxie never spent; the seven scenes come in order (the valley road, the back of the machine, the slide, the night, waking in the back, the morning, the valley road); with nobody working the slide the storm ends the search at 15:00 and the night still plays out; a machine still on the road at 15:00 stops there and goes back down the road; and the scene camera stands on the snow looking at the machine, the morning's from far off to close. The driver's seat is the camera the machine starts with, the panel says how to swap it, and from the seat the lamps carry less far than from outside.
- **`tests/phone-drive.spec.ts`** (10): Auto on the fast sled and Moxie's paws. The gas is held with nothing pressed and the Brake pedal wins; Auto lifts and brakes where the road's driver would; the lean follows the road, stops at its limit and gives way to the thumb; on a short cut there is only the held gas, and with Auto off nothing is changed; a scripted thumb that looks six times a second and has three positions gets up the Valley Road and the River Road at night with the Gas never pressed, at most one spill and Moxie never thrown; stood still at a marked place Moxie starts digging by herself on the valley road and at the night avalanche, the dig goes on, and moving off stops her; her paws add to the Lead's pace and are half a pair of hands alone; and the prompt at a mark says to stay.
- **`tests/night-sound.spec.ts`** (13): the Night Avalanche's sounds as the numbers the audio is built from, and the hazard lights. The horn is two notes about a major third apart between 300 and 600 Hz, in two short blasts and a long one, muffled under the snow and open once dug out; the phone rings twice with a rising three-note figure and quiet between; the roof is banged three times and then twice; the relay clicks on and lower off; one knock for each plank crossed and the same plank always the same note; the fall is a crack, a thump and then the river; the river's level falls with distance to nothing; the tunnel's echo grows with how far under the roof the sled is and shuts the river out; the lights are on for about half of each flash with no hard cut; and their glow is dim through the snow, wider and brighter dug out, and nothing between flashes.
- **`tests/point-rescue.spec.ts`** (30): the rescue's rules, asked of the Wild Mountain. Every slide path is open snow just above the trees with a deposit, a landing site with room for the aircraft beside its toe and rows that cover the deposit; a seed plays them all before any comes round again and never two neighbours running; the four are in the deposit, apart, and somewhere else on another play; the radio's hint is true and only about its owner; the storm only worsens; the clock's text; her nose (further with it down, a direction only when strong, right under her only when close, less far late on, nobody already found); her ears against a person's; a sound is a bearing and fades; one, two and three sets of hands at a hole; the Lead and Tomas go to her marks, dig, pack, tow and come back, and do nothing with nothing marked; who is lifted first; the verdicts; the line the aircraft searches along; and the bonus round's rules: the party is "at the slide" through the rescue, the bonus and the wrap-up and at no other time, and the squirrels' line runs through the timber below every slide path, inside the mountain's bounds.
- **`tests/heli-point.spec.ts`** (24): Moxie Takes Point through the sim. It is on the board with Tomas and nobody else on the manifest; it starts as Moxie on the pad, late afternoon, the clock not yet running; no group orders, probe or transceiver search are offered. The clock starts over the mountain with nothing in sight, and a bark at nothing is only a bark; her bark with the debris in sight is the find; with no bark the crew go over it and call it on the way back, later; a bark just after going over it counts and one from far down the line does not. Played as Moxie she finds all four, the Lead and Tomas dig and sled them, the aircraft lifts them one at a time, and all are out inside the ten minutes with the weather worse than it started, then the flight home and the debrief. Left sitting, nobody else finds anyone. The panel, the minimap and the ring agree and say no more than she has; a whistle is a bearing and no distance. Either character is the player's on the debris and not in the aircraft; played as the Lead, standing at her marks digs, a loaded sled is hauled, and all four are saved. Ten minutes with nobody found is called off with none saved; one found is flown out and the rest called off; a hole being dug at time is finished. The slide and the four are elsewhere on every play, and the count of plays is kept. The light goes and the air fills as the ten minutes go. The bonus round: with all four aboard and time left the aircraft takes the fourth and comes back, the squirrels are in the timber below the toe, and the panel, the top bar, her minimap and her ring turn to them; chased down, every one is treed and the round ends there, with the count, the kinds and "every one on the hill" in the verdict under the rescue's own time; left alone it runs to 10:00 and the storm ends it; down to the timber and back to the helicopter ends it early; with under 40 seconds left there is none; and played as the Lead, Send Moxie works and walking back boards.
- **`tests/rescue-figures.spec.ts`** (11): what stands on the debris in the Follow camera. The draw order's bands sit above the tallest map and nothing standing on the snow counts as a marker; the flag is a wand with a red pennant that waves in cached steps; a rider out of the hole lies under gold foil and one at the landing site sits up in a teal bag, each in their own colours; the heaps are white and lumpy; a mesh lands where, as big and the way round it is put; `PointView.solids` lists a flag for every mark, heaps that grow with the hole, the lying and the sitting rider, nobody once flown out and nothing out of sight, holds still under reduced motion and waves faster in the storm; the shovel's stroke goes in, lifts, throws and tips, and takes about a second.
- **`tests/moxie-camera-tilt.spec.ts`** (11): Moxie's camera, tipped. In the sim the tilt starts level, moves with the stick at a steady rate, stops at its limits, stays where it is put, changes nothing else on the mountain and is not touched while the Lead is played. In the rig: left alone it is the camera it always was; tipped down it stands higher and looks down, with her where the picture holds her; tipped up the boom comes down and then the view tips, with the top of the picture well up the trees and her back and paws still on five sizes of screen; it moves with the hand; on a slope it is added to the look along the slope and the lens stays out of the hill; the Lead's camera ignores it; and it comes back level.
- **`tests/scent-hud.spec.ts`** (28): her nose on the snow. The memory keeps one sample to a patch, cold ground too, and forgets what is old, far, over its limit or from another shift. The reading of which way the scent grows says nothing from too little, points up the scent from a cast across it for four different sources, says only ahead or behind from a straight run, and goes by the fresher ground. The ring's model for a squirrel has the rules' direction, distance and words, is faint with nothing and gone when the run is over, marks one under the snow only close by, and keeps no memory. For a search it is absent nose up with nothing remembered, shows the trail with its age, pins the strongest patch, says Investigate and shows the pawing. A real patrol search on both shifts: cast across the debris, every reading it was sure of was within 60° of the scent (238 of 238 and 230 of 230), and nothing it held was where anyone lay. The painter draws nothing with nothing to show, keeps the words inside what the HUD leaves clear, stops at what is behind the lens, and holds still under reduced motion.
- **`tests/squirrels.spec.ts`** (32): the squirrels' rules on a made-up stand of timber. The three kinds differ as described; they are planted by trees either side of the line, the same for the same seed and run; left alone they forage round home and sometimes go under the snow; each kind sits up, runs, and never runs toward her; each kind, stayed on, is treed and does not come down however long she waits; one she does not stay on is not treed; gray ones give in before white ones; a dive tunnels it out somewhere else, in the timber; under the snow it is out of sight and in reach of her nose only close to and nose down; a dive beside a tunnel flushes it, and beside one on the snow scares it to a tree; she smells one long before she sees it, with the direction in words; seen, remembered for five seconds, and treed ones known for good; who she chooses and how far when sent; calling off; the verdict. The snowfields: white ones only are planted on open snow near timber, the same for the same seed, they feed out there, run for the trees when chased and are treed at one, and go back out when shaken off. Chirps: a spooked squirrel chirps, not more often than every three seconds; the ones near it dart, away from her, without it counting against their nerve; ones out of earshot, up trees or under the snow do not. The last minute: the clock is six minutes with the last sixty seconds marked; in it more of them are on the move, further from home, none digging, and they chatter; and a moving squirrel is seen from further.
- **`tests/heli-moxie.spec.ts`** (9): Moxie's Day Off through the sim. The scenario is listed, with nobody on the manifest; it starts as Moxie on the pad, and her run to the door (or Load up) loads them both; the flight goes straight to the summit and the timber line, with the squirrels at home by trees off the cliffs and the rocks near the line; played as Moxie, she trees twenty and more of all three kinds while the AI Lead flags five and waits at the copter, the squirrels chirp and the last minute is called once with its toast and panel, white ones are treed in off the snowfields, time is called at 6:00, the run is done, a second run is flown with new squirrels, and the day ends at the resort with its debrief; a run not done in the time is not flown again; her nose has them before her eyes do; played as the Lead, a rock is flagged by riding up to it, Moxie chases what she sees and what she is sent after, and they board at the copter; and who can send whom.
- **`tests/squirrel-mesh.spec.ts`** (8): the solid squirrels. A mesh for every coat in every pose, nine floats a vertex with unit normals; about thirty long, on its feet, the same either side, taller sat up and longest stretched out; a climbing one stood on end on the near side of the bark with its nose up; the coats are the painted ones'; a pose is built once, a bound in eight steps and a tail in five; set down in the riders' batch it stands where it is put, at the size asked, turned the way it faces, with its normals turned too; sixteen of them are under a third of the batch; and a full batch refuses one.
- **`tests/tree-mesh.spec.ts`** (6): the solid trees. A mesh for every kind of tree on either mountain, the size of its cutout, green with snow on it, unit normals, built the same every time; every tree the resort and the Wild Mountain stand up has one; each tree's turn and its crown's outline; the hand-over band in both tree shaders; a perch is on a bough on the side and at the height asked for; and a squirrel goes up the trunk on Moxie's side and out along a bough.
- **`tests/heli-tomas.spec.ts`** (13): Keep Up with Tomas. A trick off his jumps, smaller than Titan's, brings the hero camera up, never more than three worthy landings apart. On the way down Moxie sticks close to the Lead: ten or more squirrels close by his line, the HUD's count with no clock and the minimap's *On the way*; she trees at least seven and never more than ten, told as each goes up, each close by the Lead, chases nothing more of her own once she has ten, with the Lead's call to heel, never strays more than one and a half leashes from them, chases for under a minute, and the Lead flat out behind Tomas still keeps up, within half the ten seconds. At the foot Moxie has her job: thirty or more are planted round the pad, the fifteenth within 850, and what she treed on the way counts, said by the Lead and the card; once the Lead stops, the player is Moxie, behind her, with the Lead's and Kai's lines, the briefing card for its twelve seconds (her camera key V, or the right stick on a pad), then the panel's job in a line, and her minimap with the time she has taken and no flags; boarding is shut until fifteen are treed, she boards them by running to the door, and the lap keeps its verdict with her count beside it. The laps below each end with her fifteen. The scenario is listed and is Tomas alone, his kit already checked; every line is off the lethal cliffs, huck bands and rock and ends at the copter, and the three laps are three different lines; the ten-second rule (and Titan's own five) and the gap text; at the summit he picks the line and drops in first, and the panel shows the gap, the rule and no group orders; his jumps count once each, only after he has hit them, and are cheered on the radio without ever easing him off; a landing the hero camera replays eases him, and an epic crash it replays has him pull up within two seconds and wait, hardly moving, until the Lead is riding again, with the crew card and the panel saying so; a cautious Lead who skips his jumps does not keep up; a Lead who lets it run past him beats him; three laps on his tail at his pace, A at his jumps after him, keep up, and he never falls, with the lap screens, the one-more-lap offer and the day's debrief; and played as Moxie for all three laps, the AI Lead chases him down to the copter close behind him and keeps up on every lap, without a fall.

- **`tests/dog-tricks.spec.ts`** (10): Moxie's tricks and the Lead's style button. The stick against her facing picks her trick, whichever way she runs; only a trick there is air for is thrown, and a hop is kicked just high enough and never past the cap; played through the sim, each of her four is thrown, landed on her feet, counted and toasted, with her stamina and her landing spot as a hop leaves them, and B on the snow still sits her down; one trick a jump, none from a held button; the solid dog turns, flips and rolls about her own middle with unit normals and is exactly herself again at the end. The style button picks the twisted pose or a grabbed 360 by the same stick and leaves A's picks alone, and both show on the figure.

- **`tests/follow-look.spec.ts`** (17): the look of the Follow camera.
  - People: every rider builds solid in every pose and on every kind of gear, as whole triangles with unit normals; the figure stands on its anchor at the size and the way round asked for, where the rig has its joints; it wears the rider's own colours, and a grab folds the mesh as it folds the rig; far-off figures drop their trim; the buffer is never overrun.
  - The flight: against the rules' own flight over rough ground, the drawn path's sharpest swerve is under a fifth, the nose's under 35%, and the height's under half, and it rides up and down under 60% as much; it is never more than 260 units from the flown position or under 45% of its flown height; on the ground it is exactly as flown, and a change of mountain is not eased across; the camera rises for a ridge no later than it must and far more gently; `crossingAhead` counts down to the crossing and is null otherwise.
  - The light: morning for the first run and midday after; every other day unchanged; the morning warm with blue shade, midday brighter, whiter and clearer; a storm takes both away.
  - Moxie: nine tenths the size; dark brown eyes with a glint in each and no amber, and inner ears, all on her head; an orange bootie on every paw with a dark strap above it, in every gait; her tongue out at a run and a bark, and not standing.
- **`tests/heli-tricks.spec.ts`** (12): A at a jump is a trick off it, every time. The trick's pose eases in, holds and eases out. A grab, a spread, a tweak either way, a Shifty, a Method and a 360 each move the figure's joints as they should, and none of it shows on the snow. The trick picked fits the air: the stick's pick, else the grab, else a Shifty, else none. The speed checked to into every jump on the mountain lands clean either side of it and is never faster than the run-in. Fast at a mogul, A checks the speed late, lets the brake off for the takeoff, pops it and lands the trick clean. A little wide of a mogul, A holds the line onto it; without A the Lead runs past beside it. Turned off the jump after A, the trick and the check are let go. Off Glacier Step, A pops the ledge for real air and a trick, where rolling off barely leaves the snow. With nothing to jump, A is the skate-hop it was. Down his line on three days, A at every jump offered, at 60 and 30 frames a second: a trick off every air and nobody down.
- **`tests/heli-moguls.spec.ts`** (12): the ice's place and its snow; guests faster on the ice and slower below it; where moguls are placed and their humps; A pops the Lead higher than rolling over a mogul; guests launch, grab and land cleanly off moguls with no calls; the dive's phases and where a dive is allowed; following Moxie dives, surfaces and leaps in stride with the group; played Moxie dives on Sprint + Jump and leaps a mogul; she can leap most moguls, none toward a lethal cliff.
- **`tests/wild-mountain.spec.ts`** (11): region isolation, the resort unchanged, the Wild Mountain's vertical, collision, snow, scenery and routes.
- **`tests/heli-drop-plan.spec.ts`** (12): guests, checks, GPS ≠ transceiver, helipad site, weather determinism, holds, landing-zone wind closures, route and couloir eligibility, the bonus rules.
- **`tests/heli-drop.spec.ts`** (17): one test per behaviour:
  - the checklist blocks boarding;
  - learned explanations are skipped but the checks are not;
  - GPS starts at liftoff;
  - the aircraft's continuity across regions;
  - the skip matches a flown leg;
  - the cameras;
  - no recon closes the couloir;
  - the storm hold;
  - a clean trip with the bonus;
  - the whole rescue;
  - the AI Lead never enters the couloir.
- **`tests/heli-freeride.spec.ts`** (28):
  - the seed alias;
  - the cliffs: off every line, stop and landing zone; the face's height and steepness; the open, rideable safe side; only the face lethal and not its foot; a lip crossed in the air is lethal;
  - the drops: their shape (total fall, face steeper than the landing, landing steeper than the run-in) and a roll-off landing clean;
  - the timber: a log stops a rider on the snow and one in the air above it passes over;
  - the tricks: each rider kind's four; entry, execution, recovery and landing prep, with a trick finished in time landing clean and one held into the snow not; the score; A in the air is a trick;
  - the jump calls: from the forecast, every reason, the four experts' different calls at the same lip, the weather;
  - the flight forecast against the riding model;
  - the Lead going over a cliff ends the expedition at once; a guest's own path over a lip ends the tour, with nothing random putting them there; no false fatality riding along above a lip, or at the foot of a face; airing off a lip is the same as riding over it; Moxie stops at a lip;
  - the AI Lead: it carries on down the route at an expert's pace with the group (faster than 42, never faster than 60), no step longer than a rider's (no teleport), never onto a lethal cliff and with no jumps; switching back leaves the Lead where it rode to; it waits for the Lead's call at a decision point;
  - one at a time: a guest gathered in behind a stopped Lead counts as at the stop for the rider behind, so the group always closes up;
  - the leadership measures and score.
- **`tests/wild-minimap.spec.ts`** (3): the zooms, what is shown, and that a buried guest and an incident site stay hidden until they are located.
- **`tests/heli-app.spec.ts`** (12): the explanation store, the panels as the HUD renders them, the debrief (with every other scenario offered to play next), haptics mapping and priority, a trip's cues in order, resort tools refused, the shared aircraft, Wild Mountain place names.
- **`tests/hourglass.spec.ts`**: the scenario list includes the new seeds.
- **`tests/heli-expert-ride.spec.ts`** (8): hoppable logs exist; the Lead hops a log with A and strikes it without; hop timing and kick limits; guests hop the Lead's log with no strikes or incidents; the skate-hop on the flat beats gliding; no hop below hop speed; the expert tuck is faster; the resort and the helipad are unchanged.
- **`tests/heli-cliffs.spec.ts`** (6): the lethal cliffs are exactly three times their old heights; the Rim Cliffs are not lethal; their shape and lip tiling; landing them without a trick is a fall, not a death; a trick lands them; the guests go round.
- **`tests/heli-ride.spec.ts`** (5): the real ride in at 60 frames a second: the camera is never kicked up or down, the aircraft stays in the picture, the camera is never left far behind it, and the eased aircraft starts up early for a face ahead of it.
- **`tests/lift-shot.spec.ts`** (7): the chairlift camera on the real Summit Express: no dip at the towers, steady heading, clear of the snow and the towers, the rider in the picture, no lag on the climb.
- **`tests/heli-camera.spec.ts`** (8): the trip's camera stages, in order (pad, boarding, aboard, snow); the exterior shot behind the aircraft, swinging round behind a turn; never in the snow; the cabin seat ahead of the nose; the wide shot up the Wild Mountain's valley, with the aircraft low in the picture and the summit in it; closing in near the summit; the look down the mountain for the route board; and the real flight in, wide at the valley and close at the summit with no cut on the way.
- **`tests/chase-trunks.spec.ts`**: the Follow camera's tree solids are trunk-sized, and a blocked view dims and holds before it changes.
- **`tests/heli-group-flow.spec.ts`** (8): the couloir ridden as part of the Glacier Bowl route on its line, tucked and against one wall, each with no incident, fall or collision and never a guest within 170 under another; no guest stalls 3 s in the timber, even with the Lead off the line; a hard-riding guest hits no trees; the AI Lead is down Glacier Bowl and Timber Ghost quickly, faster than 45, airing a drop on the way with no incident; Moxie sweeps behind the last guest.
- **`tests/aircraft-visual.spec.ts`** (8): the helicopter mesh fits its buffer at both details, stands on its skids or flies at its height, turns with its heading and rotor, and has its own slot in the Follow camera and on the Dimensional Map, posed from Heli-Drop's aircraft.
- **`scripts/heli-check.mjs`**: a browser check played with a simulated Xbox pad through the standard Gamepad API. It drives the real HUD with the stick, the D-pad and A:
  - the stick walks the Lead to each guest (round the aid station when it is in the way), and each guest is checked in with one press on the panel;
  - boarding with one press: the briefing, Moxie's harness, and the walk aboard;
  - the pilot's question, the camera and the skip;
  - the route board and the drop;
  - **Hold** and **Follow me**;
  - riding to Bowl Rim with the stick, pushing with A and braking with LT;
  - the rim decision;
  - the Wild Mountain map;
  - the cameras: Follow is shown at the summit without being chosen, and R3 cycles to Elevated for the stick ride (which steers in map directions) and back to Follow after the map.

  It asserts that:
  - every check ends ready;
  - the controller was asked for rumble during the flight (the calls are recorded; no motor is involved);
  - the HUD names Wild Mountain places;
  - the Wild Mountain minimap reads the next regroup and the distance to the pickup in metres (`Bowl Rim · N m`, `To pickup`);
  - the ground readout at the pickup is the Wild Mountain's;
  - there are no page errors.

  `--rest` rides the remaining descent at simulation speed with the stick-and-brake driver from `tests/heli-drive.ts`. It then plays the pickup, completion, bonus decision and results with the pad. The page runs at `?speed=3`, because software WebGL draws only about ten frames a second here. `--captures DIR` saves the screenshots below. It needs the dev server for the fixture:

  ```bash
  node scripts/heli-check.mjs --url http://127.0.0.1:5173/powderhounds/ --captures docs/heli-drop --rest
  ```

  The last run passed in about 4 minutes here (251 s).
- **`scripts/titan-scenes-check.mjs`**: Titan Mountain's cut-scenes in the live game, through the dev fixture.
  - It plays the boarding through: the camera's subject is the scene, the Lead and Moxie are aboard, and the basket holds two.
  - It reads Tomas's headset lines and **THE DAY** card in the panel.
  - It plays the reveal at Glacier Col, then into the Follow camera.
  - On the top pad it reads the sky and the air: light snow, the snow thick and the wind hard up there.
  - It rides the Lead flat out down Tomas's line. Once past 185, the camera has come in to under 80% of its slow boom and the snow streaks past. Where the page has played sounds, the carve and the wind are among them.
  - It stands the Lead on the creek's bank in the timber: where sounds are played the creek is heard, and the wind there is lighter than on top.
  - It stages a lunch on the Après patio.
  - It asserts no page error, and captures each shot (`ts01`–`ts11`, with `ts09b` flat out and `ts09c` at the creek).

  ```bash
  node scripts/titan-scenes-check.mjs --url http://127.0.0.1:5173/powderhounds/ --captures DIR
  ```

- **`scripts/ride-feel-check.mjs`**: the feel of a run on skis in the live game, through the dev fixture.
  - On the Wild Mountain (Keep Up with Tomas), flat out past 150 behind the Lead, the camera has come in by more than half and the snow streams past.
  - On Titan, the next big landing is made a replay through the rules' own dice, and the Lead rides the Flutes until it plays. The picture is the replay's own camera with the caption up, the clock stands still under it, and then it is back to the run with the clock going again (`rf02`).
  - It sends the Lead flat out into a trunk with dice that make it a tumble. The figure is drawn going over (`rf03`), the crash is replayed for about 3 s with its speed in the caption (`rf04`), and the Lead gets up after.
  - It asserts no page error, and captures each (`rf01`–`rf04`).

  ```bash
  node scripts/ride-feel-check.mjs --url http://127.0.0.1:5173/powderhounds/ --captures DIR
  ```

- **`scripts/heli-titan-check.mjs`**: Titan Mountain's first run in the live game, through the dev fixture. It picks the card, skips the boarding (and with it the flight) and the reveal, and lands at Glacier Col from the pad board's button for the Keyhole. The Lead rides the Keyhole with the sim tests' stick, tuck and brake, on Tomas's tail, with A wherever the panel offers **Jump + trick**. It asserts:
  - the boarding with Tomas and Moxie on the manifest, and its Skip to the board;
  - the five pads, with some open, and two of Tomas's lines to land for under each;
  - the run's count of 30 on the panel;
  - a trick in the air off a toe of the spines, and then off the berm, each landed;
  - Tomas on the minimap;
  - the hand-over to Moxie at the snowcat;
  - both missions done;
  - Moxie back at heel, then ten seconds at the copter-or-snowcat choice with nobody boarding the copter, then the snowcat taken;
  - the blade button in the snowcat. Four seconds on the throttle (W) move it, with the Lead, Tomas and Moxie in it and nobody in the aircraft;
  - Skip to the lodge, and the lodge's two choices;
  - no page error.

  ```bash
  node scripts/heli-titan-check.mjs --url http://127.0.0.1:5173/powderhounds/ --captures DIR
  ```

  The last run passed in about 4 minutes here.

- **The aircraft, inside and out:**
  - **`tests/aircraft-visual.spec.ts`** (*a working aircraft, inside and out*, 5) checks:
    - the larger aircraft with its basket of skis and boards;
    - the patina and fittings;
    - the cockpit with Kai, every part of Kai inside the shell, and his hands at the stick and the lever;
    - that it still fits its share of the buffer, now 14,400 vertices.
  - **`tests/heli-camera.spec.ts`**: the cabin camera is in the cockpit, behind Kai, with the console and windscreen frame in front of it.
- **`tests/heli-sound.spec.ts`** (8): the rotor's sound.
  - The slap goes as fast as the blades pass.
  - The turbine leads the rotor up and lags it down.
  - The tail rotor and the wash are heard, the wash only near the snow.
  - Distance thins the high parts first and then the whole.
  - The cabin is muffled.
  - A stopped rotor is silent, and no aircraft is silent.
- **`tests/heli-dust.spec.ts`** (5): the dust-off.
  - It is thickest low down and climbing or settling hard, gone by about 110 up, a little at idle, and none with the rotor stopped.
  - Through a whole lift-off flown in the test, the snow comes up off the pad and is all down once it is high.
- **`tests/heli-duck.spec.ts`** (6):
  - the duck is lower than a walk, head forward, a hand on the helmet, and stepping;
  - the crouch is still;
  - a skier's crouch keeps both poles planted;
  - the atlas has both clips;
  - who counts as under the rotor: all round the disc, out to its edge, not with it stopped or idling slowly, and not with it high overhead.
- **`tests/heli-canopy.spec.ts`** (8): over the timber. See *Over the timber*.
- **`tests/heli-point.spec.ts`**: in the bonus round the test's Moxie now plays a little more like a player. Stopped dead against something with the stick held, she hops it, and if that does not free her she steps aside for a moment. With the flights over the timber the day runs about 17 s later. The run then put her nose-first into a dead end: a fallen trunk whose root end lies hard against a tree, too close for her to pass and with the stick held straight into it. She stood there until the weather shut. What the test asks of the bonus round is unchanged.
- **`scripts/heli-copter-check.mjs`**: the aircraft in the live game, through the dev fixture, on Keep Up with Tomas. It asserts:
  - someone crouches with the rotor turning over the pad, and stands again out from under it;
  - the rotor is heard turning on the pad and through the shell from the cabin;
  - the follow camera is on the aircraft as it lifts off, with snow torn up round it, and none once it is up over the timber;
  - the cabin camera;
  - the snow coming up again as it settles on the Wild Mountain;
  - no page error.

  It captures each step (`c01`–`c05`).

  ```bash
  node scripts/heli-copter-check.mjs --url http://127.0.0.1:5173/powderhounds/ --captures DIR
  ```

## Gameplay captures

The captures were taken from the live game by `scripts/heli-check.mjs` and are in `docs/heli-drop/`.

Each step through the descent complete screen was played with the simulated pad. `--rest` rode the remaining descent at simulation speed with the stick-and-brake driver from `tests/heli-drive.ts`.

| Capture | What it shows |
|---|---|
| `01-helipad.jpg` | The helipad on arrival: the aircraft on its pad by Base Aid Station, the guests arriving, the first explanation card. |
| `02-checklist.jpg` | The checklist mid-way. Faults found (Priya's transceiver in search, Jonas on channel 4) and fixed, with one line per guest. |
| `03-liftoff.jpg` | Lifting off. Everyone is aboard and nobody is drawn on the snow. GPS flight-following starts, with its own card. |
| `04-pilot-dialogue.jpg` | The pilot's question: recon pass or straight to the top. |
| `05-route-board.jpg` | Over the Wild Mountain after the recon: the route board, what was seen, and the refusals with their reasons. |
| `06-summit-drop.jpg` | Dropped at Summit Landing. The Wild Mountain's own ground and line, and its place names on the HUD. |
| `06b-summit-follow.jpg` | The Follow camera at the summit, shown without being chosen: the Wild Mountain's 3D ground and forest, with the group and Moxie. |
| `06c-summit-elevated.jpg` | R3 to the Elevated camera, used for the scripted ride, which steers in map directions. |
| `07-bowl-rim.jpg` | Ridden to Bowl Rim with the stick, A and LT. The group gathered and the next stop ringed. |
| `08-rim-decision.jpg` | The call at the rim: ski cut one at a time, or drop in together. |
| `09-wild-map.jpg` | The Wild Mountain's map: its legend (lethal cliffs, small drops, downed timber), its lines, its landing zones and its names. No resort art. |
| `09b-rim-follow.jpg` | Back in Follow at the rim after the map. |
| `10-valley-pickup.jpg` | Everyone at the valley pickup, the regroups on the way, and the board button. |
| `11-descent-complete.jpg` | **WILD MOUNTAIN — DESCENT COMPLETE!** with the run's measured numbers. |
| `12-no-second-drop.jpg` or `12-one-more-drop.jpg` | The bonus decision. This careful descent ran past the last drop time, so the pilot says why there is no second drop and flies home. A faster descent gets **ONE MORE HELI DROP?**, which `tests/heli-drop.spec.ts` flies, at most once. |
| `13-results.jpg` | Trip results and the debrief, with **Fly again** and **Show explanations again**. |

### Freeride captures

`scripts/heli-freeride-captures.mjs` takes these, in `docs/heli-drop/`, with the same simulated pad on `HELI-DROP-1201`. The trip is started and the checklist and flight are played on the HUD. On the Wild Mountain the Lead is then **placed** at each feature through the dev fixture, printed with its position. Each sequence is then played with the pad (see *Known limitations*).

| Capture | What it shows |
|---|---|
| `f01-summit-follow-minimap.jpg` | Follow at Summit Landing, with the Wild Mountain minimap: the line, the stops, the cliff lips, the next regroup and the distance to the pickup. |
| `f02-cliff-warning.jpg` | 30 units above the Glacier Bowl sidewall: the lip in the Follow view, **CLIFF AHEAD** at the top of the panel, and the lip's red ticks on the minimap. |
| `f03-drop-trick-air.jpg` | Off Apron Ledge: RT held, A popped at the lip and A again in the air for a Mute Grab, airborne. |
| `f04-drop-landing.jpg` | The landing: **Mute Grab · clean landing · 115 pts**, as the riding model judged it. |
| `f05-downed-timber.jpg` | Fallen trunks and the forest in the glades, in Follow and on the minimap. |
| `f06-moxie-ai-lead.jpg` | Playing Moxie: the AI Lead on the line, holding with the reason on the panel. |
| `f07-expedition-ended.jpg` | The Lead placed over the Glacier Bowl sidewall's lip: **EXPEDITION ENDED**, the one button, and the radio calls. The minimap steps aside. |

For the Apron Ledge sequence only, the sim's step is scaled to a quarter, as `?speed=0.25` does. At about ten frames a second, a normal step would be most of the drop's half-second flight. The physics and the pad input are unchanged.

```bash
node scripts/heli-freeride-captures.mjs --url http://127.0.0.1:5173/powderhounds/ --captures docs/heli-drop
```

### Keep Up with Tomas captures

Taken from the live game by `scripts/heli-tomas-check.mjs --captures DIR`, which also asserts each step. It also asserts that the flurry is up before the crossing and gone after it, that people are built solid in the Follow camera, and that the light is morning on the first run and midday after it. The descent is ridden by the same stick-and-brake driver as the sim tests, kept on Tomas's tail, with A wherever the panel offers **Jump + trick**.

| Capture | What it shows |
|---|---|
| `t01-helipad.jpg` | The helipad: Tomas already checked in by himself, and the next step is the helicopter. |
| `t01b-flurry.jpg` | The flight out, flown rather than skipped: the flurry before the crossing, at or near whiteout. |
| `t01c-flurry-clearing.jpg` | The Wild Mountain coming in as the flurry clears. |
| `t01d-over-the-wild.jpg` | Over the Wild Mountain in the first run's morning light. |
| `t02-drop-in.jpg` | The summit: Tomas on his line, about to drop in, and the keep-up block in place of the group orders. |
| `t03a-trick.jpg` | The Lead's first trick, held still mid-trick for the picture: in the air off one of the jumps, the trick's pose on the figure. The check then asserts it is landed and scored. |
| `t03-chasing.jpg` | After him down Glacier Bowl: the gap in seconds and metres, "chasing Tomas" on the Lead's card, and the minimap's distance to him. The Lead and Tomas are solid figures. |
| `t04-matched.jpg` | The Lead hit one of his jumps after him: he cheers it, and rides on fast. |
| `t05-as-moxie.jpg` | A turn as Moxie: the AI Lead chases him meanwhile. |
| `t06-copter.jpg` | Both at the copter: the lap's verdict on the radio. |
| `t07-lap-complete.jpg` | The lap screen: his line, the gap, kept up or not, and his jumps matched. |
| `t08-one-more-lap.jpg` | ONE MORE LAP WITH TOMAS? with the fuel, the hour and the weather. |
| `t08b-midday.jpg` | The same place a few seconds later: the first run done, the light has turned to midday. |
| `t09-debrief.jpg` | The day's debrief: laps kept up and his jumps matched, lap by lap. |

### Moxie's Day Off captures

Taken from the live game by `scripts/heli-moxie-check.mjs --captures DIR`, which also asserts each step (`--stop-after NAME` ends it once that picture is taken). Moxie is driven by the same bot as the sim tests, through her stick, sprint and nose; here it also keeps clear of the copter once the Lead is there, so that the run goes its whole six minutes. It asserts that the trees near her are solid and the rest cutouts, that squirrels and every flag are drawn and the squirrels near her are solid (seven of them set down in front of her, in all three coats, are seven solid figures), that there are chirps and squirrels darting at them, a white one running from her on a snowfield and treed at a tree, the panel's and the top bar's counts, both minimaps, the Lead waiting at the copter with its five flags, the last minute (the squirrels feeding near her and the Lead on the move for more than half of it, and more than before it; the top bar, panel and map saying so), the run's screen, the second run's offer and the debrief.

The run these pictures are from: 21 treed (12 white, 6 gray, 3 brown) with the twentieth ten seconds before time, four of them in the last minute; 214 chirps and 73 darts set off by them; the squirrels feeding within reach of Moxie or the Lead were moving 42% of the time before the last minute and 63% of the time in it. The bot is stopped for each picture and gives the Lead a turn, so it trees fewer here than in the sim tests.

| Capture | What it shows |
|---|---|
| `m01-helipad.jpg` | The helipad: you are Moxie, nobody to check in, and **Load up**. |
| `m02-drop.jpg` | The summit: the clock in the top bar, the run's block on the panel, and her own minimap with the Lead and the copter. |
| `m03-running.jpg` | In the timber: solid trees round her, a squirrel running from her, and the scent ahead. |
| `m04-treed.jpg` | Treed: Moxie under the tree it went up, on its side of it, and the count gone up. In thick timber the boughs of the trees round her fill much of the picture, thinned to a lattice where they are between the lens and her. |
| `m05-as-lead.jpg` | A turn as the Lead: **Send Moxie** and **Flag the rock** on the panel, rocks and flags on the Lead's minimap. |
| `m06-map.jpg` | The whole Wild Mountain on the map during the run. |
| `m07-lead-waiting.jpg` | The AI Lead at the copter with its five flags, waiting, with time on the clock. |
| `m08-run-complete.jpg` | Time: the run's screen with the count by kind, the flags and the time. |
| `m09-one-more-run.jpg` | ONE MORE RUN, MOXIE? after a run done in the time. |
| `m10-debrief.jpg` | The day's debrief. |
| `m11-squirrels.jpg` | The solid squirrels close to, in all three coats: a white one stretched out in a bound, a gray one gathered, a brown one in the air, a brown and a white one sat up and chirping (the arcs by their heads), a gray one sat up and a white one with its nose down. **This one is posed**: with the run stopped, the seven nearest squirrels were set down on the open snow in front of her for the picture and then put back. |
| `m12-snowfield.jpg` | Out on a snowfield after a white one, which is running for the trees. |
| `m13-last-minute.jpg` | The last minute: "Last minute" and the count in amber in the top bar, the chip on the panel, "last minute" on her map, and the Lead's call on the radio. |

### Moxie Takes Point captures

Taken from the live game by `scripts/heli-point-check.mjs --captures DIR`, which also asserts each step (`--stop-after NAME` ends it once that picture is taken, and `--play N` starts from the Nth play's slide). Moxie and the Lead are driven by the same bot as the sim tests, through her stick, sprint, nose and Investigate and the Lead's move target. It asserts that nothing of the slide is drawn until it is in sight and that a bark before then finds nothing; her bark with it in sight, and the landing beside it; the panel's four riders, the top bar's clock and count, and her minimap; the ring on a scent and its words; a thin veil of blown snow at the start; a find, flagged on the snow and on the minimap; a turn as the Lead digging at her mark with no ability offered, the tow with someone on the sled, and the lift taking one at a time with whoever is waiting drawn at the landing site; Moxie's paws at a hole once all four are marked; that her flags, the heaps and the riders out of the snow are solid in the Follow camera, that the Wild Mountain's painted trees are left out of it and that next to nothing is drawn over everything; the bonus round starting with all four aboard, a squirrel treed in it, and the same two counts down in the timber; all four saved, the run's screen with the bonus's line and the debrief with it. Then **Fly again**: the slide is somewhere else, she finds one and is left sitting, the last minute's weather is on the panel and the veil is many times what it was, the search is called off, the run's screen lists who was not reached, and the debrief says the search was called off. No page error is allowed anywhere in it.

```bash
node scripts/heli-point-check.mjs --url http://127.0.0.1:5173/powderhounds/ --captures docs/heli-drop
```

The run these pictures are from: the slide called by Moxie 0:20 in, all four marked by 1:12 and the last of them aboard at 5:46 of the ten minutes (4:15 to spare); in the bonus round nine squirrels treed (three of each coat) in 1:18 before the bot took her back to the helicopter, which ended it early; on the second play Juno flown out, the other three not reached, and the search called off. These are the pictures with Moxie's booties and darker eyes and the solid flags in them; the pictures of the other scenarios in this folder were taken before those and show her without booties.

| Capture | What it shows |
|---|---|
| `p01-helipad.jpg` | The helipad in the late afternoon: you are Moxie, the call-out, who has what, and **Load up**. |
| `p02-air-search.jpg` | Over the Wild Mountain: "Find the slide" and the clock running in the top bar, Kai running the tree line, and nothing on the snow yet. |
| `p03-slide-in-sight.jpg` | The debris in sight below the aircraft: the grey tongue and its blocks above the trees. Nobody has called it yet. |
| `p04-landed.jpg` | On the snow beside the toe of the debris: the four riders on the panel, none found, and her minimap with the deposit and the landing site. |
| `p05-on-scent.jpg` | Her nose has someone: the ring's fan along the scent and the plate's words and distance. |
| `p06-found.jpg` | A find: her flag on the snow, the ring round the mark, and the count gone up. |
| `p07-lead-digging.jpg` | A turn as the Lead, digging at her mark: the hole's ring filling, "You cannot find them: she can" on the panel, and the abilities locked. |
| `p08-sled.jpg` | The rider out, packed and on the Lead's sled, on the way to the landing site. |
| `p09-lift.jpg` | The landing site: the aircraft loading one rider, the Lead standing by. |
| `p10-map.jpg` | The whole Wild Mountain on the map during the rescue. |
| `p11-moxie-digs.jpg` | All four marked: Moxie at a hole with her paws, "DIGGING · move to stop" on the ring. |
| `p11b-bonus-start.jpg` | All four aboard: "Bonus: squirrels!", the weather left on the panel, and the aircraft away with the fourth. |
| `p11c-bonus-treed.jpg` | A squirrel treed in the bonus round: the count on the panel and in the top bar. |
| `p11d-bonus-timber.jpg` | Down in the timber under the slide during the bonus: solid trees, each one there once. |
| `p12-all-saved.jpg` | **ALL FOUR SAVED** with the time to spare, each rider's line, and the bonus's squirrels. |
| `p13-debrief.jpg` | The debrief of a rescue that got all four. |
| `p14-last-minute.jpg` | The second play, under a minute left: near whiteout, the blown snow across the picture, the clock in amber, and nothing on the air for her nose. The three time calls are stacked because the check ran the minutes before this at many times the usual speed. |
| `p15-called-off.jpg` | Time: the search called off. |
| `p16-search-over.jpg` | The run's screen for a search called off, with who was not reached. |
| `p17-debrief-called-off.jpg` | Its debrief. |

### Valley Road Run captures

Taken from the live game by `scripts/road-run-check.mjs --captures DIR`, which also asserts each step (`--stop-after NAME` ends it once that picture is taken). The sled is driven by the road's own driver and the Lead is walked to each mark, both through the dev fixture; the long waits (the rest of the road, the digging, the bonus) are run ahead of the wall clock. It asserts the scenario on the board; the opening scene and that Enter ends it; the sled fast and the Follow camera behind it; the clock, the bar and the speed; the top bar's name and "Helicopter grounded"; a creek jumped; the scene at the Wild Mountain and a road of about two minutes; the search as Moxie with squirrels about and the four on the panel; all four out before the snowcat and the bonus after; the snowcat's scene; all four aboard and the Lead driving again; the last scene and the results. No page error is allowed anywhere in it.

```bash
node scripts/road-run-check.mjs --url http://127.0.0.1:5173/powderhounds/ --captures docs/heli-drop
```

| Capture | What it shows |
|---|---|
| `r01-depart-scene.jpg` | The opening scene: the bars, **THE VALLEY ROAD**, and the sled already on the road. |
| `r02-on-the-road.jpg` | The drive: the time until the snowcat, the road bar with the creek ticks, and the speed. |
| `r03-over-the-creek.jpg` | In the air at a creek crossing: "Airborne!". |
| `r04-after-the-jump.jpg` | Down again on the far side. |
| `r05-arrive-scene.jpg` | The scene at the foot of the Wild Mountain, the sled pulling in. |
| `r06-moxie-at-the-wells.jpg` | You are Moxie beside the parked sled: the four on the panel, and what her nose has. |
| `r07-lead-digging.jpg` | A turn as the Lead, digging at her mark. |
| `r08-first-one-out.jpg` | The first rider out and wrapped up at the tree. |
| `r09-bonus-squirrels.jpg` | All four out: the bonus, and the squirrels hers. |
| `r10-snowcat-scene.jpg` | **TEN MINUTES**: the snowcat pulling in at the landing site. |
| `r11-road-home.jpg` | The road home. |
| `r12-home-scene.jpg` | The last scene, back at the resort. |
| `r13-results.jpg` | The day's results. |

### Night Avalanche captures

Taken from the live game by `scripts/night-run-check.mjs --captures DIR`, which also asserts each step. The sled is driven by the road's own driver on the road and by the script's own steering along the two short cuts (two steps of the rules to a drawn frame); the Lead is walked to Moxie's marks by the script. The check also asserts that the Follow camera stays up through the tunnel looking along it, that no snow is drawn under the roof, that the sled goes through the first hole when it is driven down the middle of the trestle, that the glow is brighter dug out than buried, and that the planks, the fall, the relay and a car horn were played (it reads a list of sounds played; it cannot hear). The hazard lights are held lit for their two pictures.

```bash
node scripts/night-run-check.mjs --url http://127.0.0.1:5173/powderhounds/ --captures docs/heli-drop
```

| Capture | What it shows |
|---|---|
| `n01-depart-scene.jpg` | The opening scene on the River Road at dusk. |
| `n02-dusk-on-the-road.jpg` | The drive in the last of the light: the road bar with the two short cuts ticked. |
| `n03-the-old-trestle.jpg` | On the trestle, on the whole half of the deck beside the first hole. |
| `n03b-through-the-planks.jpg` | Down the middle instead: the sled going through the hole, nose first. |
| `n04-the-spur-tunnel.jpg` | Coming up to the tunnel's mouth, the camera already down behind the sled. |
| `n04b-inside-the-tunnel.jpg` | Inside: the roof, the timber frames and their lamps, and no snow falling. |
| `n04c-out-of-the-tunnel.jpg` | Out of the far mouth. |
| `n05-night-headlight.jpg` | Full night at speed, the headlight on the road ahead, the river below on the left. |
| `n06-arrive-scene.jpg` | The scene at the slide. |
| `n07-moxie-at-the-slide.jpg` | You are Moxie beside the parked sled: the three cars on the panel. |
| `n08-hazard-lights.jpg` | The car with its hazard lights going, marked on sight: the two lamps and their glow through the snow. |
| `n09-first-car-open.jpg` | A turn as the Lead: the first car open, its roof showing in the hole. |
| `n10-classic-map-at-night.jpg` | The 2-D map view at night. |
| `n11-all-out-bonus.jpg` | All three cars open: the bonus. |
| `n11b-hazard-lights-dug-out.jpg` | The same car dug out: the amber on the snow round it and in the falling snow. |
| `n12-snowcat-scene.jpg` | **TEN MINUTES**: the snowcat at the slide. |
| `n13-road-home.jpg` | The road home in the dark. |
| `n14-results.jpg` | The night's results. |

### Snowcat Night captures

Taken from the live game by `scripts/snowcat-night-check.mjs --captures DIR`, which also asserts each step. The machine is driven by the scenario's own pilot through the dev fixture, well ahead of the clock on the wall, and the rescue is run by the game's own Lead, Tomas and Moxie; no hand was on a controller.

```bash
node scripts/snowcat-night-check.mjs --url http://127.0.0.1:5173/powderhounds/ --captures docs/heli-drop
```

| Capture | What it shows |
|---|---|
| `s01-depart-scene.jpg` | The opening scene: the snowcat on the valley road in the dark. |
| `s01b-aboard-tomas-and-moxie.jpg` | **IN THE BACK OF THE SNOWCAT**: Moxie, the follow camera's own dog, lying on her chest with her head and ears up beside Tomas geared up on the bench. |
| `s01c-aboard-the-lead-driving.jpg` | The same scene pushed in over Moxie's ears to the bulkhead window: the Lead at the sticks. |
| `s01a-turbo-pulling-away.jpg` | Pulling away from the valley road: **TURBO** on the bar. |
| `s02a-drivers-seat-night.jpg` | From the driver's seat at night: the road in the lamps through the windscreen, the working dash lit on the cowl with the HUD stepped back off it, the frost round the wipers' fans, snow in the air. |
| `s02b-wipers-1.jpg`, `s02b-wipers-2.jpg` | The same a third of a second apart: the wipers have moved. |
| `s02-east-road-blade-down.jpg` | On the East Road under its own lamps, blade down, corduroy behind it. |
| `s03-drift-across-the-road.jpg` | A drift across the road ahead. |
| `s04-wallowing-blade-up.jpg` | Into it with the blade up: wallowing. |
| `s05-cut-through.jpg` | Blade down: through it. |
| `s05a-pine-across-the-road.jpg` | The pine down across the East Road, the machine stopped at it. |
| `s05a2-tomas-out-in-3d.jpg` | Tomas out with the saw, in the 3-D camera behind him; the bar points him back to the lit door. |
| `s05b-tomas-cutting.jpg` | Tomas out with the chainsaw in a cut, Moxie in the snowcat; the bar is his. |
| `s05c-pine-cut-out.jpg` | The rounds off the road and the machine on through the gap. |
| `s06-arrive-scene.jpg` | The scene at the top of the road. |
| `s07-moxie-on-the-debris.jpg` | You are Moxie on the debris in the dark, the four of the lift crew on the panel. |
| `s07a-moxie-has-a-person.jpg` | Moxie steered by her nose: the ring on the snow and her status say human scent and which way. |
| `s08-digging-in-the-storm.jpg` | A dig under way. |
| `s09-hunker-scene.jpg` | **NOTHING MOVES TONIGHT**: the night in the snowcat. |
| `s09a-wake-everyone-asleep.jpg` | **FIRST LIGHT, IN THE BACK OF THE SNOWCAT**: the lift crew asleep sitting up in their blankets, Tomas dozing, Moxie asleep on the floor. |
| `s09b-wake-the-lead-readying.jpg` | The same scene turned forward: the Lead up first at the dash. |
| `s10-dawn-wide.jpg` | First light: the machine small on the mountain. |
| `s11-dawn-closer.jpg` | The camera coming round and in. |
| `s12-dawn-hero.jpg` | The end of the morning scene and the first of the drive home, the machine white with a night of snow. |
| `s12-shaking-off-the-snow.jpg` | Moving off in the morning: the night's snow coming off the roof. |
| `s12a-rock-band-on-the-ridge.jpg` | The rock band across the ridge track, the couloir beyond its open end. |
| `s12b-round-the-rock-band.jpg` | Driven round its end on the sidehill by the couloir. |
| `s13-under-the-summit.jpg` | On the ridge under the summit. |
| `s13a-drivers-seat-morning.jpg` | From the driver's seat in the morning, blade up over the nose. |
| `s14-running-away.jpg` | The steep of the Glacier Bowl with the blade up: running away. |
| `s15-blade-holds-the-steep.jpg` | Blade down: held. |
| `s15a-cliff-band-in-the-timber.jpg` | A small cliff band across the way down in the lower timber, called out on the bar. |
| `s15b-round-through-the-trees.jpg` | Round its end through the trees, slowly. |
| `s15c-pine-across-the-gap.jpg` | The pine down across the gap round the second band. |
| `s15d-tomas-sawing-the-pine.jpg` | Tomas sawing it, on the saw's own camera: the saw in his hands, the chips flying. |
| `s15e-the-pine-in-rounds.jpg` | The pine in rounds. |
| `s15f-the-blade-through-the-rounds.jpg` | The blade shoving the rounds aside. |
| `s16-the-valley-road.jpg` | The last scene, on the valley road. |
| `s17-results.jpg` | The results. |

## Performance findings

The numbers were measured in this repository's headless Chromium, with SwiftShader software WebGL, at 1280 × 800 and `?perf=1`. Software rendering makes every frame slow, so compare the rows with each other rather than reading them as real-hardware frame rates. `window.__powderhounds.fieldPerformance.wild` reports the Wild Mountain's numbers.

| Where | Median frame | 95th pct | Sim update | Trees drawn |
|---|---|---|---|---|
| Resort helipad (baseline) | 99.9 ms | 112.1 ms | 13.2 ms | — |
| Wild Mountain, Summit Landing | 78.3 ms | 88.7 ms | 10.1 ms | 1 of 3,797 |
| Wild Mountain, in the timber | 88.5 ms | 97.7 ms | 4.7 ms | 235 of 3,797 |
| Wild Mountain, whole map | 74.9 ms | 82.0 ms | 0.9 ms | 3,797 of 3,797 |

**The Follow camera on the Wild Mountain** (this change, same machine, from the browser check's camera readout at Summit Landing):

| Measure | Value |
|---|---|
| Median frame, Follow at the summit | about 88 ms (83–92 ms across runs), against 78 ms for the overhead view there before |
| Sim update | about 13.5 ms |
| Triangles drawn | 80,076, in 20 draw calls and 10 terrain chunks |
| Trees in the chase | 3,560 |
| Chase render resolution | 448 × 280 (scale 0.35, the software renderer's low detail) |
| Building the wild chase | about 1.4 s, during the flight in, where nothing is interactive |

- The Follow view costs about 10 ms a frame more than the overhead view on SwiftShader, which renders on the CPU. A GPU should take this in its stride, but **this has not been measured on real hardware**.
- `?chase-quality=full` runs at about one frame a second on SwiftShader, so the captures use the default quality.
- **Solid squirrels.** A pose is about 1,900 vertices, built once and kept (at most 3 coats × 22 poses). Sixteen of them are about 31,000 vertices (10,300 triangles) copied into the people's batch each frame and drawn in the same call. With all sixteen in reach and 56 solid trees round Moxie the Follow camera drew about 112,000 triangles, and its own draw call time read 1.1–1.3 ms on the software renderer. Not measured on real hardware.
- The wild chase is built once per trip and released on restart. The resort's chase is kept, so going back to the resort costs nothing.

**The overhead views** (from the first Heli-Drop pass, unchanged):

- **No regression against the resort.** On the Wild Mountain, a frame costs no more than at the resort. The resort's art is hidden rather than drawn underneath, so it costs nothing there.
- **The build is a one-off of about 1.5 s here.** It covers painting a 1,100 × 2,500 ground texture from 172,000 terrain samples and planting 3,797 props. It is not repeated, and it is released when the scenario ends.
  - The first version did the build on arrival, so a stall landed on the route board.
  - It now runs while the aircraft is between the mountains, where nothing is interactive.
- **Tree culling.** The trees are culled to the camera each frame, so in the field only the trees in view are drawn. The first browser run had 3,831 objects visible at the summit, before culling.
  - On the whole-mountain map every tree is drawn. It still measures the fastest here, because the ground texture dominates under SwiftShader.
  - On real GPUs, drawing the forest as masses on the overview, as the resort's overview painting does, would be the next step if the map is found to be slow.
- **Sim cost.** The Heli-Drop sim, with four guests riding the full riding model, Moxie, the aircraft and the weather, steps in 1–13 ms per frame. The figure is highest on the helipad, where the resort's own simulation also runs. Steering round a wall (`roundWall` in `src/sim/obstacles.ts`) works out each wall's corner-to-corner legs once and checks a leg only when the route would use it. It no longer searches every way round for a target inside the rock, which can never be reached. A guest riding the couloir hard against a wall once cost up to 4 s of CPU per simulated second; it now costs about 20 ms.
- **Ground resolution.** The first painting sampled the terrain every 16 units and smoothed it up, so rock outcrops were soft blurs at the field camera's zoom. Rock is now kept as a separate layer and thresholded per ground pixel with fixed-hash noise. Its edges are crisp and broken at no extra terrain-sampling cost.

## Known limitations and remaining work

These parts are not done, or are done only in part:

0. **Phones and tablets have been checked on an emulated touchscreen only.** The folded mission panel, the portraits that change who you play, the road bar and the tablet layouts (see *Phones and tablets: the picture first* in the README) were measured by `scripts/mobile-check.mjs` in headless Chromium with touch events. Nobody has held a real phone or tablet with it. Known rough edges there: on a phone held sideways the HUD still stands on up to 48% of the screen during Moxie Takes Point (her status card says much of what the scent strip says); the one-time *Touch controls* card comes up over the sled on the first drive until it is dismissed; and on the Valley Road a thumb held straight up drives straight on, so every bend has to be steered.
1. **The new look has only been seen on software rendering.** The solid people, Moxie's face, the morning and midday light, the eased flight and the flurry were checked in headless Chromium on SwiftShader, which draws the Follow camera at about a third of full resolution and about ten frames a second. The numbers in the tests say the flight is smoother; how it feels at 60 frames a second on a real GPU has not been seen. The cost of ten solid figures a frame (about 50,000 vertices, built on the CPU) has not been measured on a phone.
2. **Solid people are for the nearest ten.** A crowd at the base, and anyone riding a chair, is still painted. Up close the two can be told apart.
3. **The time of day does not move the sun.** Morning and midday change the light's colour, strength and the sky, not the direction of the shadows, which are baked into the mountain. The view from above is not tinted.
4. **Most tricks are held poses.** The 360 turns the figure frame by frame. The grabs, Spread Eagle, Tweak, Shifty and Method are each one pose, eased in and out, not a hand-animated movement.
5. **A Dimensional (3D) Wild Mountain map.** The Follow camera is 3D on the Wild Mountain, but the full map (**View**) there is the Classic, top-down map. The Dimensional Map's own renderer (`src/game/terrain3d/index.ts`) still reads the resort's bounds. The pieces it needs now exist: the region-aware heightfield and structures used by `wild-site.ts`.
6. **The helicopter is solid in the 3D views; the cabin has no interior.** The Follow camera, the flight camera and the Dimensional Map draw the helicopter as a solid aircraft (`src/game/chase/aircraft.ts`):
   - a rounded cabin in the operator's blue and white, with its glass nose;
   - the cowling, a four-blade main rotor and a tail rotor that turn with the rotor speed;
   - the boom, the fin and the skids;
   - a shadow on the snow that fades the higher it flies.

   The classic top-down map still uses the side-on sprite, now turned to face the way the aircraft flies. The cabin view is the front seat's eye line, just ahead of the nose glass. No seats, panel or other passengers are modelled inside the aircraft.
7. **Streaming the Wild Mountain's trees.** The Follow camera's 3,560 trees and the map's 3,797 props are each built at once, during the flight in. On a weak device, building them in chunks around the camera would spread the cost.
8. **Physical Xbox vibration** has not been verified on real hardware. The browser checks record the Gamepad API calls only.
9. **The freeride captures are set up by placement.** `scripts/heli-freeride-captures.mjs` puts the party at each feature (the Apron Ledge, a cliff lip, the timber) and then plays it with the simulated pad. The cliff, drop and trick physics are the game's own, but the run between them is not ridden. `scripts/heli-check.mjs --rest` rides the whole descent.
10. **Some long tests run close to vitest's 5 s limit.** On the container these changes were made in, these took 5.1–5.8 s, and so timed out, even run alone and on the commit before this change:
   - "from liftoff to the summit..." in `tests/heli-drop.spec.ts`;
   - "the guests pick up speed on it..." in `tests/heli-moguls.spec.ts`;
   - "down the Black Fang behind a Lead who commits..." and "a Lead who drops into the Black Fang..." in `tests/heli-freeride.spec.ts`;
   - "holding the pace down..." in `tests/riding.spec.ts`, when the full suite is running.

   They are timeouts, not failed assertions, and are unrelated to this change. Their limits and assertions were left as they were.
11. **Follow-camera performance on real GPUs** has not been measured; the figures above are SwiftShader's.
12. **Mogul tricks are the same held poses.** A guest's grab off a mogul is drawn with the same grab pose as the Lead's (see item 4).
13. **The `?speed=` debug multiplier can skip a mogul.** At three times speed one frame's step can carry Moxie past a lip's catch box, so she runs over it. At normal speed the steps are a few units and she leaps it.
14. **Small HUD wording while aboard.** The party cards on the left still describe the Lead as "On foot" while seated in the aircraft. The Flight card and the panel give the aircraft's state.
15. **Keep Up with Tomas: the same seed is the same day.** His three lines come from the seed, so `HELI-DROP-TOMAS` always rides the same three in the same order (Glacier Bowl, then Glacier Bowl to the Fang's foot, then Eagle Spine). Seeds such as `HELI-DROP-TOMAS-3` give other days.
16. **Keep Up with Tomas: only the Lead's arrival counts.** Playing Moxie, she can reach the copter first, but the lap ends when the Lead does. Moxie's part is matching his jumps, which gives the AI Lead time.
17. **Keep Up with Tomas: the balance was measured with scripted riders.** The table above comes from riders that read his line from the sim and steer by it, and press A at each of his jumps as the panel offers it. A player sees only him and the snow ahead, so the same speeds will feel harder. It has not been tuned against human play.
18. **Moxie's Day Off: balanced against scripted players, not people.** The twenty in six minutes is measured with a bot that goes straight at the nearest squirrel and never hesitates. It trees twenty in about two and a half minutes, which leaves room for a person. The run was lengthened from five minutes to six, with the snowfield squirrels, the chirps and the busy last minute added, after a person found twenty in five hard to find; the new balance has not itself been played by a person.
19. **Moxie's Day Off: she is loaded at 6:00 wherever she is.** When the Lead calls her at time, she is aboard with the Lead at once rather than run down the mountain to the door. With time still on the clock she boards by running to the aircraft.
20. **Moxie's Day Off: always the timber line.** Every run is Timber Ghost, where the trees are; the squirrels and the rocks asked about change from run to run and with the seed (`HELI-DROP-MOXIE-2` and so on are other days).
21. **Moxie's Day Off: squirrels are solid only near you, and only in the Follow camera.** The sixteen nearest within 460 units are 3-D; beyond that and from above they are the small painted figures, and a squirrel changes from one to the other without a fade. The solid ones are stylised (rounded lumps, four poses, a bound in eight steps), and have been looked at only on the software renderer the checks run on, at its low resolution. The climbing and treed poses are covered by the mesh tests and were looked at in a one-off close look (a gray one sat on a bough, a brown one head-up on a trunk), but the standing check's pictures show only the poses on the snow: from behind Moxie under a tree, a squirrel up it is small and often behind boughs. Their chirp and the last minute's chatter are synthesised tones; the checks run without sound, so they have been heard by nobody yet.
22. **Solid trees: seen only on software rendering here.** The hand-over range is the shortest one (300 units) on the software renderer the checks run on, so the 620-unit range, its 190,000 triangles in the densest timber and how it looks from further back have not been watched on a real GPU. `Terrain: Low` in the settings shortens it to 380.
23. **Solid trees: the Follow camera only.** The views from above still draw painted trees, which is what they are for; and a tree's solid shape is a stylised one with flat facets, not the painted cutout turned into a model, so up close the two differ in manner though not in size or colour.
24. **Solid trees on the resort: looked at, not covered by a standing check.** `scripts/chase-check.mjs --full`, the resort's own Follow-camera check, stops at its "Moxie is on screen" assertion with the same figures on this change and on the code before it, so it says nothing either way about the trees. They were confirmed there by a one-off look instead: Moxie stood in the timber below Spruce Line with the Follow camera up, 105 solid trees drawn around her, no page errors. `scripts/lead-follow-check.mjs` is in the same state: it stops where it expects the "No room for the follow camera" notice leaving Summit Station, on this change and on the code before it alike. Both checks want putting right on their own account; `heli-check.mjs --rest` and `heli-tomas-check.mjs` pass with the solid trees in.
25. **Moxie's camera tilt: a controller has not been held for it.** The right stick's tilt, the D-pad's distance and the Y inversion are covered by the input tests and by a simulated controller in `scripts/moxie-nose-check.mjs`; no physical Xbox pad was used. Looking up is limited by keeping her on the screen: the top of the picture reaches roughly 35–40° above level, so a squirrel high in a tree right over her is still out of it, and under a low camera the fan on the snow lies nearly edge on (the standing marker at its end is there for that). The tilt does not recentre by itself. There is no camera control for Moxie on a touchscreen, turn or tilt.
26. **The scent ring: seen only on software rendering, and in two of the places it serves.** The browser check covers Moxie's Day Off and the Stormline patrol search. The tours, the heli-drop slide and the day-off rescue use the same published strength and the same code, and were not looked at in a browser. In a search the pointer is a reading of her own samples: it needs a cast across the scent before it has a side, it is least use right at the source where the samples flatten, and it can be led by the patchiness the rules put in the scent on purpose. It is a full-screen canvas redrawn every frame while it shows; its cost on a real GPU has not been measured.
27. **Moxie Takes Point: balanced against scripted players, not people.** The ten minutes are measured with a bot that barks at the window all the way along the tree line, quarters the deposit row by row at a run and never hesitates. It has all four flown out in about five and a half to six and a half minutes on each of the first six plays, which leaves room for a person; nobody has played it by hand yet, and a person who walks the debris without a plan may well run out of time.
28. **Moxie Takes Point: nobody's condition changes while they wait.** A rider reached inside the ten minutes is alive, whatever the order and however long it took; the only thing that is lost is to the clock, when the search is called off. There is no first aid on the debris: out of the hole they are wrapped, strapped in and hauled.
29. **Moxie Takes Point: the look, on software rendering only.** The dusk, the closing-in of what can be seen, the falling snow and the blown snow across the picture were looked at in the check's pictures, on the software renderer the checks run on. That renderer draws about half the flakes a real GPU is given, so the storm will be heavier there than in these pictures, and its cost there has not been measured.
30. **Moxie Takes Point: the sounds have been heard by nobody.** The whistle, the shout and the radio crackle are synthesised, and played louder the nearer the listener is and the less the storm has taken. The checks run without sound.
31. **Moxie Takes Point: the slide is painted on the snow.** The sleds, the Lead, Tomas, Moxie, her flags, the snow out of each hole and the riders dug out are solid in the Follow camera. The slide itself (path, fracture line, deposit and blocks), the hole and the ring round it are painted on the snow rather than raised from it or cut into it, so a hole has heaps beside it and no depth. The slide appears whole when the aircraft comes within sight of it, without a fade. A buried rider is not drawn at all until dug out. The flag's pennant waves in twelve steps, which can be seen as steps close up.
32. **Moxie Takes Point: the valley end of the lift is not shown.** The aircraft flies each rider to the valley pickup and comes back; the camera stays on the debris with whoever is played, and there is no aid tent drawn in the valley.
33. **Moxie Takes Point: the count of plays is the device's.** Clearing the site's storage starts the order of slide paths again from its first. `HELI-DROP-POINT-2` and so on are other orders.
34. **Moxie Takes Point: the bonus round is measured with a bot.** How many squirrels there are, how long the round lasts and how many can be treed were measured with scripted players, one of which always knows where the nearest squirrel is. A person finishes the rescue later than the bot and so has less of the bonus, or none: under 40 seconds left when the fourth is aboard skips it. Nobody has played it. The squirrels are only in the timber under the slide, the white ones do not come out onto the debris, and the Lead flags no rocks in it. The storm is at its worst by then, so on the software renderer the squirrels are hard to see at any distance; her nose and ring are the way to them.
35. **The digging: looked at as pictures, heard by nobody.** The shovel's stroke and Moxie's dig were looked at in still pictures of the mesh and in the check's captures, not in motion by a person. The shovelful and her paws' sounds are synthesised and have been heard by nobody; the checks run without sound.
36. **Moxie's booties and eyes: looked at large, not at the size they are played.** The solid Moxie of the Follow camera was looked at from several sides and in the check's captures. The painted Moxie of the views from above was looked at once, drawn seven times its size in four poses; in the game she is small, and her booties and darker eyes there are a few pixels each. The small figure of her in the map atlas (`src/game/art/atlas.ts`) was not looked at.
37. **The Valley Road Run: driven by a script, seen on software rendering.** The road was driven end to end only by its own driver (`roadPilot`), in the sim tests and in the browser check; nobody has driven it by hand, with keys or a controller, so how the sled feels at speed, how hard the bends are and whether two minutes is the right length for a person are not known. The pictures are from headless Chromium on SwiftShader. The sled's sounds are the patrol snowmobile's and were heard by nobody.
38. **The Valley Road Run: the scenes are the game's own picture.** A scene is the live view with bars, a title and words over it, and the camera stays where the game's camera is: behind the sled on the road, and behind Moxie at the landing site when the snowcat pulls in. There are no drawn or filmed cut-scenes and no camera moves made for them. The Lead and Moxie are placed at the landing site at the cut to the snowcat's scene.
39. **The Valley Road Run: the valley is a road and trees.** It has no buildings at either end, no traffic, and the snowcat is not met on the road in either direction: it is at the Wild Mountain when the clock runs out and gone when the sled sets off home. The speed over the picture has the fast sled's own scale (`sledKmh` in `sim/units.ts`): its top speed reads 161 km/h (100 mph) and its overboost 193 km/h (120 mph), the top of what a real snowmobile does. On the mountain's usual scale those read 283 and 340, which no sled does. Only the readout changed; the sled is exactly as fast over the ground.
40. **The Valley Road Run: the road's own driver spills once.** On the way out it puts the sled down at one place every time and is stood back up, which is in its 1:45.
41. **The Valley Road Run: whoever Moxie never found is only counted.** If the snowcat pulls in with someone still unmarked, the results give the number brought home and nothing more is played for them.
42. **The Valley Road Run: the changes after the first play were not driven by hand.** The calmer steering, the softer landings and the jumps into the short cuts were measured in the sim and seen once each in headless Chromium on software rendering; nobody has felt them on keys or a controller. The jump into a short cut and the thing left showing above a tree well were not caught in a picture: the first is covered by sim tests, the second by a test of what the follow camera is given and by the sim marking the rider when Moxie was placed near. One of the four jumps in stands where the ground climbs, and a sled only skims off it.
43. **The Valley Road Run on a phone: the pedals, Moxie's falls and the wider short cuts were not played on a device.** They were checked with emulated touch in headless Chromium on software rendering (`scripts/mobile-check.mjs`, phone upright and sideways) and in the sim. Nobody has held the pedals on a real phone. Moxie's lean on the back of the sled is small from the follow camera's distance and was read from its numbers, not judged by eye.
44. **Keep Up with Tomas and First Tracks on a phone: checked by script, not by hand.** `scripts/mobile-check.mjs` (`--only tomas,tracks`) holds the stick by emulated touch, presses the thumb's Jump with the stick still held and sees the rider leave the snow, and checks that Jump and Brake are there, that nothing reaches under the stick and that the readout is off the middle of the picture. A whole lap of either was not ridden by touch, and tricks picked with the stick while in the air were not tried.
45. **The sled's sound has not been heard.** It is built and its numbers are tested, and the page ran with it in headless Chromium without an error, but nobody has listened to it: how loud the idle is against the bangs, and whether it reads as a turbo, want ears. **The squirrel break was played by script**, steering Moxie straight at the nearest squirrel; a person will take longer than the 10 to 20 seconds that took. **A squirrel darting off the road at speed was not caught in a clear picture**: the sim test sees them sit on the road and leave it, and the follow camera reported squirrels drawn.
46. **The big hill, the overboost and the new sound were driven by script and heard by nobody.** The hill was climbed, the rock left and the pillows come down by a scripted driver in the sim tests and once in headless Chromium on SwiftShader; nobody has driven it by hand, on keys, a controller or a phone, so whether the climb feels steep, the launch feels big and the pillows are fun rather than fiddly is not known. In the follow camera the hill, the rock's ramp and the pillows are shapes in the snow: the rock has no bare granite of its own there (it has on the map), and the pillows have no shading beyond the snow's. The whistle's length, the rumble and the whine are numbers that pass their tests; **nobody has listened to them**. Moxie's size beside the sled was looked at in one picture.
47. **Moxie's 2-D camera, her ears and the pointing riders were checked in headless Chromium only.** The shudder in her "Tactical, north up" camera was a blend between her and the Lead that stepped back off its target on alternate frames, so the picture lurched toward the Lead and back, worse the further apart they were. It was reproduced on Moxie's Day Off (96 of 298 moving frames went backwards) and is gone after the fix (0), at about 17 frames a second on a software renderer: nobody has watched it on a real screen. The riders who are out do not raise an arm: they lie wrapped up as before, and the pointing is an arrow on the snow beside them, the ring and the radio line. The ear turn on her 3-D head is small at the size she is drawn and was looked at in two captures, not judged in play. How much easier 165 units of nose and 1.45 times the hearing make the search has not been played by hand; the scripted Moxie already found all four in about 70 seconds before the change.
48. **The Night Avalanche was driven by script only.** Nobody has played it by hand. The whole night passes in the sim and in headless Chromium (`scripts/night-run-check.mjs`), where the sled is driven by the road's own driver on the road and steered by the script along the short cuts. The road's driver follows the road and does not take the short cuts itself. Whether the trestle's holes are fair to a person at speed (they are 44 long with half the deck left, and marked by rags) has not been judged by anyone driving it.
49. **The night, the headlight, the tunnel and the amber glow were looked at in software rendering only** (SwiftShader, captures above). How dark it reads on a real screen, whether the headlight is enough to drive by, and how strong the glow looks on a real GPU have not been judged on real hardware. The glow through the snow over a buried car is faint in the capture; dug out it is plain.
50. **The Night Avalanche's sounds have been played, not heard.** The horn, the phone, the banging, the relay, the planks, the fall, the river and the tunnel's echo are built from oscillators and filtered noise; the checks confirm they were started and the tests check their numbers. Nobody has listened to them, so whether the horn sounds like a horn is not known. The relay's tick runs on the app's clock and the lamps on the picture's, so the tick is not tied to the flash.
51. **The tunnel is dark only because the roof is drawn dark.** There is no shadow under it: at dusk the floor and the sled inside are still lit by the sky's light, and the frames' lamps do not light the walls. The glow of the hazard lights is a round patch on the screen over the car, not a light with shadows; a figure standing in front of it is tinted too.
52. **Going through the trestle is a reset, not a wreck.** The sled is put back at the end of the trestle after 2.4 seconds with no damage and Moxie still aboard; nobody is hurt and nothing has to be fetched out of the river. The results count it with the spills and do not name it.
53. **The Night Avalanche on a phone was not checked.** `scripts/mobile-check.mjs` does not start it.
54. **Auto on the fast sled was tuned against a scripted thumb, not a person.** The numbers (the lean up to 70% of lock, the brake touched for bends) were chosen so that a script standing in for a slow thumb reaches the rescue on both roads. Nobody has driven it on a real phone, so whether it now feels right, or too easy, is not known. With no thumb on the bar at all the sled follows the River Road to the slide in about 110 seconds in the sim (the road's own driver takes 95), and on the Valley Road it spills three times and throws Moxie twice. The bar, the Auto button and Moxie's Dig button were looked at in an emulated touchscreen in headless Chromium only.
55. **The Snowcat Night was driven by script only.** Nobody has played it by hand. The climb, the drifts, the rescue, the night and the way down pass in the sim and in headless Chromium (`scripts/snowcat-night-check.mjs`) with the scenario's own pilot at the sticks. How the blade, the drifts and the runaway feel under a real thumb or stick, and whether fifteen minutes is the right length for a person, are not known.
56. **The Snowcat Night on a phone was not checked.** The touch deck has Brake and Blade buttons for it, but `scripts/mobile-check.mjs` does not start this scenario and nothing was measured at phone or tablet sizes.
57. **The Snowcat Night's sounds have been played, not heard.** The diesel (idle, under load, in a drift), the turbo's whistle, the muffled engine and wind from the seat, the radio's tune and the howling wind outside are built from oscillators and filtered noise from the numbers in `src/app/cat-sound.ts`. The tests check those numbers and the browser check confirms each was started in headless Chromium; nobody has listened to them, so whether the engine sounds like a big-rig diesel, whether the wind howls or the radio's tune is pleasant, and how they sit together in loudness, is not known. The wallow, the cut and the runaway still fire the machine's impact, tracks and brake cues, and the turbo a short `cat-turbo` pattern, none of them felt on a real controller.
57a. **The drifts, the cab and the storm were looked at in headless Chromium only**, on its software renderer, in the captures above. The night shade the drifts are given is one figure for the whole night (`DRIFT_NIGHT`), judged by eye against those pictures, not measured against the terrain's light; under the machine's lamps a drift is a little duller than the lit snow round it. The instruments are flat lit panels, not working gauges, and the wipers clear nothing: no snow builds on the glass.
57a. **The chainsaw, the fallen trees and the sidehill were played by script only.** Tomas is walked to each mark (and round the machine) and the machine round the ridge's rock band by the scenario's own helpers (`catSawPilot`, `catPilot` with `round`), in the tests and the browser check. The saw's sound was started in headless Chromium, never listened to. Whether the 2.6-second cuts, the leash to the lamps and the slip on the sidehill feel right under a real hand is not known; nor were the new scenes in the back looked at on a phone.
57c. **The scenes in the back and the snowed-in machine were looked at as stills in headless Chromium only.** Moxie's lying and sleeping poses, the people seated and dozing on the benches, the blankets, the working dash, the frost, the sawdust and the snow load were judged by eye on the software renderer, in a few frames. The people are the follow camera's figures in a seated pose (a dozing one is the same with the chest back and the head dropped), so their hands rest in their laps rather than on Moxie; the blankets are the machine's, sized to them. How it all reads at a real frame rate and on a real GPU is not known.

57b. **Moxie's nose on the Snowcat Night was played by script, not by hand.** A scripted Moxie steered only by what her nose reports finds all four in the tests and the first in the browser check, and the status line and ring now report the rescue. Whether a person finds the debris and the four easily in the dark has not been tried.
58. **The scene camera knows the ground and not the trees.** It stands on the snow and looks over the hill between it and the machine, but a tree can still stand in front of the lens for part of a move. The yard at the foot of the road was cleared for the opening scene; the others are above the treeline for the slides this seed makes.
59. **There is no winch and no getting stuck for good.** A real machine on a slope like the Glacier Bowl would be on a winch line. Here the blade is the only anchor, a wallow always ends when the blade goes down, and E always backs the machine out of what stopped it.
60. **The night scene in the picture is wherever the camera had got to.** The pictures of the night and the morning were looked at as stills from one run; the moves were not watched as motion at a real frame rate (headless Chromium draws this in software, a few frames a second).
61. **The East Road changed the Wild Mountain for the other scenarios.** The trees and fallen timber in the cut are gone everywhere, which can move where squirrels live in the timber beside it on the other days. The existing tests of those scenarios pass unchanged.
62. **Titan Mountain in the browser: run 1 and the way up only, by script.** `scripts/heli-titan-check.mjs` plays the dawn flight's Skip, the pad board, the Keyhole from Glacier Col with a trick off a toe of the spines and off the berm, the hand-over to Moxie, both missions, the snowcat and the lodge's choice, with no page error (opening 3.4 s, Skip to the board 6.5 s, on headless software rendering). Not yet played in a browser: run 2 (off the lodge or from the top again), the snowcat driven by hand, and the trip home. The dawn light was looked at in the captures only. The top bar reads **Incident clock 0:00** on the pad board, before the run's clock starts.
63. **Tomas's ways down: tuned in the sim, one seen in a browser.** The eight routes from the top, the kickers, the swish and the WHAAHOOO! were measured in the sim and its tests. In a browser only the Keyhole was played, by `scripts/heli-titan-check.mjs`, with Tomas's WHAAHOOO! on the radio and no page error; the board's two lines under every pad were counted there. Nobody has ridden the routes by hand or watched the swish as motion. The backcountry is harder off his lines in its numbers (wells, downfall); how hard it feels to ride your own line there was not tried by hand.
64. **The full test suite times out now and then under load.** Two Wild Mountain tests (`heli-group-flow`'s Black Fang drop on its line and `heli-moguls`' ice at the Black Fang's foot) take 3.3–4.1 s alone against vitest's 5 s default. With the new Titan route tests running alongside, one to three of them timed out in two of three full runs on a 4-core machine; the third run passed all 2,558. Alone they pass, on this change and on the code before it. CI builds the Windows game and does not run this suite.
65. **The aircraft's sound has been played, not heard.** The blade slap, turbine, tail rotor and wash are built from oscillators and filtered noise, and the tests check their numbers. The browser check sees the sound notes but cannot hear them, and nobody has listened to it on speakers or a phone.
66. **The dust-off, the cockpit and the ducking were looked at on headless Chromium's software renderer only.** On it the dust cloud is sparse and dotted where a GPU would draw it soft. The crouch is checked by the pose the atlas draws; on the map it is too small to see.
67. **Over the timber is reckoned from the trees as they stand at the start.** The rules fly over every tree the follow camera draws. A tree that only the map draws, or one moved by a later change to the scenery, is not seen until `tests/heli-canopy.spec.ts` is run.
