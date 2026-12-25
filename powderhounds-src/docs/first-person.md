# First-Person, goggles and Moxie's eyes

The Lead and Moxie can each be played from their own eyes. Third-Person Follow is still what a new game opens on. The two views from above come next, then First-Person.

## The rider setup

The title screen has three rows of choices under the Lead cards. Settings has the same choices during play.

| Row | Choices | Default |
|---|---|---|
| **Ride** | Skis, Snowboard | Skis |
| **Lens** | Mirror, Dark, Photochromic, Ice Blue | Mirror |
| **Goggles** | Down, Up, Auto | Down |

- **Down:** the goggles are over the eyes all the time.
- **Up:** they sit on the helmet, and the rider's eyes are open to the wind and snow.
- **Auto:** they are down to ride, drive or saw, and up the rest of the time.

Every choice is saved and comes back after a reload. Each row is a `radiogroup`, so arrow keys, a controller and touch all work as they do on the Lead cards.

**Goggles on the go.** Mid-run, **O** steps the goggles Down → Up → Auto → Down, whoever is being played. On a touchscreen or a controller, the camera strip has a **Goggles** button; on a controller press B for the field HUD, then Goggles. Each change shows one line, for example `Goggles: Up · up on the helmet: your eyes are open to the wind and snow · O to change`.

## The Lead's cameras

**C** (and R3 on a controller) now steps through four cameras:

1. Third-Person Follow (the default)
2. Elevated Guided View
3. Tactical Top-Down
4. First-Person

Then it goes back to Third-Person. First-Person is drawn in the same WebGL picture as Third-Person Follow. Without WebGL 2, the view from above stands in for it and the choice is kept. `?camera=first` opens on it for a check.

First-Person puts the lens at the Lead's eyes (`src/game/chase/eyes.ts`):

- **Height:** head height over the snow, lower in a tuck, and with the rider through the air. It is 37 follow-size units upright and 25 in a full tuck (`EYES.lead`), a fifth higher than the 31 and 21 it began at: a play-test on a phone found the first view too low, with too little of the snow ahead in it.
- **Looking down the slope:** the view tips down the slope, so the snow about to be ridden is in view. In the air it holds level.
- **Into a carve:** it rolls a little, never more than 0.2 rad, and not at all with reduced motion.
- **Speed:** the lens widens a little with speed.

The Lead's own figure and shadow are not drawn. Their skis or board are, at the foot of the view (`drawTips` and `tipsLayout` in `goggle-view.ts`):

- **Skis** (the default): two ski tips come up from the bottom of the view, one each side of the middle, a boot's width apart and closing toward their tips. Each has a white topsheet, a red stripe, a dark shovel at the tip and the binding's toe at the foot.
- **Board:** one red patrol board crosses the bottom of the view, with its tail off to one side and its nose up on the other. It has the white patrol cross and the front binding's straps. The Lead rides regular, so the nose is on the left.
- **Moving with the ride:**
  - The tips come up in a tuck and in the air.
  - In a carve they swing to the outside of the view, because the eyes look into the turn ahead of the skis, and the inside ski leads.
  - They chatter a little above 150 units a second, but not with reduced motion.
- **Sizes:** everything is sized on the short side of the screen, so the skis look the same on a phone held either way and on a desktop.
- **Lens colour:** with the goggles down the skis take the lens's colour, as the snow does. With the goggles up they are drawn under bare eyes, untinted.

A play-test on a phone in first person found skis showing as a snowboard. No tips were drawn at all. The goggles' nose bridge was sized on the screen's height, so on an upright phone it stood up as a tall dark point in the middle of the foot of the view, which read as the nose of a board. The bridge is now a low, wide bump sized on the short side (`BRIDGE`), and the skis stand either side of it and reach well past it.

The view stays First-Person while the Lead is riding or walking. It gives way to the usual camera:

- in the copter, on a lift or driving;
- for a crash tumble;
- for a hero replay or a cut-scene.

### The view through the goggles

With the goggles down, the picture is seen through the lens:

- **Tint:** the lens colour is laid over the picture (`lensView(tint).multiply`, 72% strength). Mirror is rose, Dark is grey, Ice Blue is blue, and Photochromic goes from pale amber to brown as the light grows.
- **Frame:** a dark goggle frame, a nose bridge, and a rim catching the light in the lens colour.

With the goggles up there is no tint and no frame.

**The HUD moves into the goggles.** In First-Person, the field HUD steps back. The panels, the dock and the camera strip fade away; the status bar and the top buttons stay faint; the radio stays readable. The goggles carry the rest (`src/game/chase/goggle-marks.ts`, drawn by `drawGoggles` in `goggle-view.ts`):

| Mark | What it shows |
|---|---|
| **Tree well** (amber ring) | Wells round trees ahead, up to 4, within 170 units. Titan's wells come from the rules (`titanWellsNear`), the same ones that catch a rider. |
| **Downfall** (amber diamond) | Logs, leaning trees and branches across the way, and buried logs still standing 1.2 units or more. Stumps and buried logs that are covered do not count. |
| **Cliff · N m · too big** (red dashed line) | The walls nobody survives (`cliffsHere()`), with their height. The small cliffs the run allows are not marked. |
| **Jump call** (brackets on the lip, with a lamp) | Lips ahead that the Lead is coming at from the run-in. **Green light** (a pulsing green lamp) when the speed and line suit a clean landing (`forecastFlight` against `CLEAN_IMPACT`). Otherwise it says what is wrong: **Too slow · N km/h**, **Too hot · check speed**, **Square up**, or **Trick to land**. A run of lips is called once. On a Tomas day a jump he has hit says so: **· Tomas's jump**. |
| **Pillow** (small brackets) | The next powder pillow (mogul) ahead, up to 160 units, with the same call, smaller. Most of the Wild Mountain's landings are pillows, and before they were left out, so on Keep Up with Tomas the lens marked a jump only now and then. |
| **⚠ … · in your line** (orange triangle) | A trunk, krummholz, boulder, log, stump or rock band that the way the Lead is heading passes through or close by, in the next 1.8 seconds (60 to 260 units out). What is off to one side, or low enough to ride over, is not marked (`inTheLine`). |
| **Speed** | km/h at the lower left of the lens, with **AIR** beside it in the air and **TUCK** down in a tuck. |
| **Tomas, The bottom** | Chevrons with metres. When off the lens, a pointer at its edge. |

Marks look only ahead, in a cone of about 60° each side, and are worked out 8 times a second. Labels that would overlap are moved clear of each other.

The U toggle (the whole HUD) still works. When something urgent comes up (a fall, a pause, a prompt), or the HUD is woken by a hover or a button, the full HUD comes back as before.

### Tucking

A tuck crouches the rider low over their skis or board. It takes some of the air's drag off and does nothing else, so it is worth the most where the hill is pulling, and it never starts a ride. Held with nothing steered, a rider already going runs straight on instead of gliding to a stop. It works in every camera, not only First-Person:

- **Phone or tablet:** hold **Tuck**, the teal button beside **Brake** on the touch deck. It appears once the Lead is going, and stays under a thumb that is holding it as the speed drops. It lights while held, or while the Lead is down in a tuck.
- **Keyboard:** hold **Shift**. That matches the controller, where RT is the Lead's tuck and Moxie's sprint, as Shift is Moxie's sprint.
- **Controller:** RT, as far as it is pulled.

In First-Person a tuck shows three ways: the eye drops from 37 to 25 units, the ski tips rise in the view, and the lens says **TUCK** beside the speed. The ride readout says **TUCK — Reduced Drag**, and the riding hint names the button.

A play-test on a phone, in First-Person on Keep Up with Tomas, could not find how to tuck. A tuck was only ever a controller's RT, with nothing for a thumb or a keyboard. `holdTuck` and `tuckHeld()` in `app.ts` send a held tuck as a full one (`{ carve: null, tuck: 1 }`), the same input RT sends when pulled all the way. On the Tomas run, 8 s down the same line with a tuck held reaches about 151 units a second against 104 standing up. With the stick let go, the tucked rider runs on at about 160 while the upright one stops.

### Goggles up: hard to see

With the goggles up, riding the Lead (on skis, a board or a sled) is hard to see out of in **every** camera, not only First-Person. `bareEyes()` in `goggle-view.ts` works out how bad it is:

- It starts at 0.32 once moving.
- Speed adds up to 0.45 (most at 170 units/s and over).
- Wind adds up to 0.22 (from 12 to 55 km/h). On Titan this is the wind where the Lead is. Elsewhere it is the scenario's wind plus its gusts.
- Falling snow adds up to 0.28. On Titan it is heavier toward the top.

The total is capped at 1. It comes on fast and clears more slowly. It is 0 with the goggles down, or when the Lead is standing, walking or aboard something.

At full strength:

- the picture goes up to 50% white and is blurred by up to 4.2 px (a CSS `backdrop-filter` over the game);
- the edges whiten;
- flakes fly at the eyes, which reduced motion turns off.

Playing Moxie clears it at once: it is the Lead's eyes.

## Moxie's eyes

Moxie's camera key is **V** (RB on a controller), as before. It now steps through three views:

1. Behind her (Follow)
2. From above (Tactical, north up)
3. Her eyes

Then it goes back to Follow. **C** and **Z** still turn her camera. Her eyes are saved as the `moxieEyes` setting, and on a touchscreen her **Camera** button, in the same place as the Lead's, follows the same steps and names the view on screen.

Her eyes are low over the snow and forward on her head. The look follows her heading and the stick, and tips up and down as before. Her figure and shadow are not drawn. In the view:

- **Her nose.** Her muzzle and nose are at the foot of the view: shaded, with nostrils and a twitch.
- **Almost no human HUD.** The status bar and the radio go nearly clear, her scent strip stays faint, and the rest steps back.
- **Her senses** (`src/game/chase/dog-sense.ts`, drawn by `drawDogEyes`):
  - **Squirrels:** up to 6 at once, within 760 units, those still on the snow before those treed. Each has scent rings, or a pointer at the edge when it is off to one side.
  - **People buried in the snow:** those not all the way under, the ones the rules say are showing (`tell`), up to 4, within 1000 units. Someone completely buried is left to her nose, as before.
  - **The Lead, Tomas and the bottom:** always shown, with metres, or a pointer at the edge.
  - **The squirrel to go after:** the nearest still on the snow, one ahead of her before one a little nearer behind. It is ringed brightest, with a second ring breathing out, a dashed line to where it is running and the tree it wants, and it is pointed at from the edge however far off it is.
  - **What she hears:** a chirp, a whistle, a shout or a radio comes in as waves from its bearing.
  - **The scent of someone under the snow:** it warms the edges of her view, the stronger the warmer. Once the rules give it a bearing it lies out across the snow as a drifting plume. It says warmer or colder as she goes, and "dig" when she is right over them.

  Sounds and scent are drawn only along the bearing the rules already give her, a set way out, never at the place itself.

**Steady eyes.** Her eye bob used to be read off the clock, so every change of speed jumped it, more the longer she ran. It now runs on from frame to frame at her pace, and is smaller. Her eyes also ride on springs with no bounce in them (`SteadyEyes` and `STEADY` in `src/game/chase/eyes.ts`): the turn, her head's height over a bump in the snow, and the tip of her head. Nothing swings past, her eyes are never under the snow, and they keep within 4 units of her head however sharp a hop. With reduced motion they snap, as before. The Lead's eyes are unchanged.

## Architecture

| Piece | File |
|---|---|
| Camera order, `onTheSnow`, saved choice | `src/app/camera.ts` |
| Goggle choice on the go (`nextGoggles`), lens colours (`lensView`), Ice Blue | `src/game/characters/appearance.ts` |
| O key, toast, `moxieEyes`, `toggleDogCamera`, `eyesView`, `bareEyes` | `src/app/app.ts` |
| The eye: where it is and where it looks (pure) | `src/game/chase/eyes.ts` |
| What the goggles pick out, jump calls (pure) | `src/game/chase/goggle-marks.ts` |
| What Moxie senses (pure) | `src/game/chase/dog-sense.ts` |
| Bare eyes (pure), the lens, nose and pointer drawing (canvas) | `src/game/chase/goggle-view.ts` |
| Seating the rig, hiding the rider, tint/blur/lens layers, `drawEyes` | `src/game/WorldScene.ts` |
| HUD stepping back (`hud--eyes`, `hud--eyes-dog`), Goggles button | `src/ui/hud.ts`, `src/ui/hud.css`, `src/ui/panels.ts` |
| Titan's wells near a point | `src/sim/titan-mountain.ts` (`titanWellsNear`) |

Nothing here changes the rules. The marks read the same features, debris, cliffs, wells, squirrels and victims the rules use. The jump call uses the rules' own flight forecast. Bare eyes is only a picture: it does not make the Lead ride worse.

The debug API has `window.__powderhounds.eyes`, which returns `{ view, bare, lens, sense }`. `fieldPerformance.chase` reports `eyes` and the eye's position, pitch, roll and field of view.

## Tests and checks

- `tests/first-person.spec.ts` (35 tests):
  - the eye's height, tuck, air, slope tip, roll limit and widening with speed;
  - Moxie's eye;
  - jump calls for each case;
  - wells, downfall and cliffs marked ahead only, nearest first, so many of each;
  - jumps called only from the run-in and once per run of lips;
  - what stands in the line being ridden (a trunk, a boulder, rock), and not what is off to one side or low;
  - the next pillow called, small, and on a Tomas day which jumps were his;
  - Titan's wells against the rules;
  - Moxie's squirrels (on the snow first, so many), victims (showing only), and the Lead, Tomas and the bottom;
  - the squirrel she should go after, sounds and scent drawn on their bearing only, never at the place;
  - Down → Up → Auto;
  - bare eyes: 0 with goggles down or standing, and worse with speed, wind and snow;
  - lens colours;
  - edge pointers and labels kept apart;
  - the Lead's own skis or board: two tips either side of the middle with skis, one board with its nose to one side, the nose bridge kept low under the tips on an upright phone, the tips moving with a tuck, the air and a carve without crossing, and the lens colour over them with goggles down.
- `tests/moxie-eyes.spec.ts` (4 tests): the bob keeps its stride through a change of speed; a bump in the snow is taken by her neck, never under the snow; a turn starts gently and settles without swinging past; reduced motion snaps.
- `tests/lead-follow.spec.ts`: updated for the fourth camera. It checks the order, the step over both cameras on the snow without WebGL, and saving and restoring First-Person.
- `scripts/first-person-check.mjs` (`npm run first-person-check -- --url …`), in headless Chromium on HELI-DROP-TITAN. It checks:
  - C steps all four cameras, and First-Person puts the eye at the Lead;
  - riding with goggles down: the tint is shown and the HUD has stepped back;
  - a tree well, downfall and the 30 m cliff (too big) are each marked;
  - Ice Blue from Settings;
  - O to Up: no tint, blur on;
  - Third-Person with goggles up is still hazed;
  - O steps to Auto, then Down;
  - Tab to Moxie, then V steps behind, above, her eyes;
  - her senses include the Lead and the bottom;
  - the HUD steps back for her;
  - no page errors;
  - on a phone held upright, by touch only, on Keep Up with Tomas: First-Person by the Camera button, ski tips drawn with skis on, no Tuck standing still, Tuck beside Brake once going, a second thumb holding Tuck while the first steers puts the Lead in a full tuck with the button lit, and letting go stands them up.
- `tests/tuck.spec.ts` (5 tests): the Tuck button is there going on skis or a board, on a tour, a shift or a heli day; it is lit while held or tucked; it is gone standing, hiking, on foot, on a sled, on the map and for Moxie; it stays under a finger as the speed goes. On the Tomas run, a tuck held by hand crouches the Lead and runs faster than standing up, and with the stick let go runs on rather than stopping.
- `scripts/lead-select-check.mjs` covers the title rows and the four lenses.
- `scripts/heli-tomas-check.mjs` rides Keep Up with Tomas in First-Person for a stretch and checks that the lens marks his jumps or the pillows on the Wild Mountain.

## Known limitations

- The ski and board tips in First-Person are drawn flat on the lens canvas, not modelled in the 3-D picture. They do not dip into powder or hide behind a mogul.
- Tomas's goggles follow the same Down/Up/Auto choice, but only the Lead's eyes are ever looked through.
- Moxie's victim marks need a victim the rules say is showing. In a scenario without victims she senses only squirrels and the three guides.
- Bare eyes is a picture over the screen. It does not change what the rules let the Lead do, so a rider with goggles up is not slowed or made to fall.
