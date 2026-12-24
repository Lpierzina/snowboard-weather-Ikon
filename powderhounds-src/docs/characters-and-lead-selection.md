# Characters and Lead selection

This round brings the playable cast closer to the PowderHounds character sheets: the Female Lead and the Male Lead, Tomas and Moxie. It also lets the player choose which Lead they play. The character sheets were used as a visual target for colour, gear and silhouette. Nothing from them is drawn in the game: every character is still built in code from the same rigs as before, so the figures keep animating, turning in the light and being seen from any side.

## What the player gets

- **Choose Your Lead** on the title screen: two cards, *Female Lead* and *Male Lead*, each with a portrait drawn by the game's own character painter. The chosen card is marked in amber with a check mark. **Start Patrol** is the Continue button: it opens the scenario board with the chosen Lead. On the board, and in *Play another scenario* on every results screen, one click on a scenario's card starts that scenario. The board's **Open the operations map** button starts the one already dealt.
- **Start Patrol on an upright phone.** Held upright, the title is the picture with the copy under it, and with the kit rows added it ran past the foot of most phones once the browser's bars were counted: Start Patrol was below the fold, under the browser's own bar. On an upright phone under 860 px tall the kit now folds to one line of chips (as on a phone on its side), the picture gives up height down to 40% of the screen, and under 640 px the line under the tagline goes. Start Patrol is held at the foot of the screen, clear of the home bar, over a dark band, so it is never scrolled out of reach. Measured whole on the screen, with nothing over it, at 360 × 640, 375 × 553 (Safari with its bars), 375 × 667, 390 × 664, 393 × 740, 412 × 915 and 430 × 830, and on its side at 844 × 390 and 667 × 375 (`title.css`).
- **Start Patrol stays on screen.** In a short or zoomed browser window the kit rows would push Start Patrol off the bottom of the title. The title measures itself on load, on resize and once the fonts are in, and lifts the poster (the Powderhounds copy, the cards and the kit) by just the overflow plus a margin: 6% of the window, at least 24 px, and never more than a fifth of its height. The backdrop runs on under the lifted poster (`src/ui/title.ts`, `title.css`).
- **Settings → Lead Appearance: Female / Male**, available during play. Changing it redraws the Lead everywhere at once: the field figure, the follow camera's 3D figure, the snowmobile and snowcat drivers, the cut-scenes and the HUD portrait. A short message confirms the change.
- **Ride: Skis / Snowboard**, **Lens** and **Goggles** rows under the cards on the title screen, the same choices as Settings. See [first-person.md](first-person.md) for how the lens and the goggles look from the Lead's own eyes.
- **Settings → Goggles: Down / Up / Auto** for the Leads and Tomas (and Ines). **Down** is the default: the patrol work out in the snow, so the goggles are over the eyes all the time. **Auto** has them down to ride, drive or saw and up on the helmet the rest of the time. **Up** keeps them up on the helmet. **O** steps through the three mid-run. (The saved values are still `on`, `off` and `auto`.)
- **Settings → Lens: Mirror / Dark / Photochromic / Ice Blue**, the tint of those goggles:
  - **Mirror** (the default) is dark smoke with a mirror coat in each wearer's colour: the Lead's orange to pink, Tomas's gold.
  - **Dark** is plain smoke.
  - **Photochromic** is dark smoke in bright sun and clears to pale amber in flat light, a storm or the dark.
  - **Ice Blue** is cool blue under an ice-blue mirror.
- All of these choices are saved and come back after a reload. `?lead=`, `?goggles=` and `?lens=` set them for one visit without saving, for the browser checks.

| Input | Title screen |
| --- | --- |
| Mouse | Click a card to choose it, then Start Patrol. |
| Keyboard | Tab to the cards. Left/Right (or Up/Down) move between the cards and choose the one they land on. Enter or Space chooses the focused card. Escape goes back to Start Patrol. Each kit row (Ride, Lens, Goggles) is one more Tab stop, on its chosen chip, between the cards and Start Patrol, and the arrows choose along it the same way. |
| Touch | Tap a card or a chip. The cards are at least 48 px tall on touch screens, and they stay above Start Patrol on a phone held either way. On a phone on its side, and on an upright phone under 860 px tall, the kit is one line, each row showing its chosen chip, and a tap steps it on to the next choice. |
| Controller | D-pad or stick Up from Start Patrol climbs the Goggles, Lens and Ride rows, one stop a row on its chosen chip, to the chosen card. Left/Right move along a row or between the cards, A chooses, and B goes back to Start Patrol. A on Start Patrol continues. |

The cards are a `radiogroup` of two `radio` buttons with a roving `tabindex`, and so is each kit row. The controller's focus mover (`app/gamepad-ui.ts`) reaches a radio whose `tabindex` is −1, as a keyboard user does with the arrow keys. Up and down treat a radio group laid out in one row as one stop and land on its checked option (`stepOverRows`), so climbing from Start Patrol to the cards takes four presses, not ten.

## What the choice changes, and what it does not

The choice changes how the Lead looks and nothing else.

- **Female Lead:**
  - long dark hair, loose from under the back of the helmet down over the pack, with a side-swept fringe and a long lock either side of her face;
  - a finer jaw, fuller lips and lashes;
  - a little shorter and slighter (height 0.965, width 0.97 against the male Lead's 1.02 and 1.02), with the jacket and trousers cut to her figure through the bust, waist, hips and thighs.
- **Male Lead:** short dark hair and stubble.
- **Both:** the same uniform. White helmet, goggles, red rescue jacket with white crosses and reflective bands, dark pants, black gloves, and a red and black pack.

Both Leads are built by the same rig code from the same poses. Her measurements make every joint a little lower and closer in, but the poses do not change. Her feet are on the snow exactly where his are, and her skis or board are identical. She moves the same way through every pose: her joints' displacement over a pose's cycle points the same way as his (cosine above 0.95) at 0.78 to 1.1 of his size. Her head is about 5% lower. No joint is more than 3 units from his. Equipment, collision and every simulation rule are the same for both. `src/sim/` never imports the appearance module, and a test fails if any file there mentions it. The scenario seed, difficulty, mission rules, guest behaviour, rescue abilities and progression do not read it. The same seed, played the same way, gives identical simulation state with either Lead (a 900-step `MissionSim` run is compared byte for byte in `tests/lead-appearance.spec.ts`).

## Faces

The patrol's heads (the Leads, Tomas and Ines) use a ring layout of their own, `FACE_RING`. It has the same eight sides as every garment, but the front side is turned out to 34° either side of the middle instead of 22.5°. The face is a broad, flat plane, not the front of a ball, and the ring fronts are drawn out by `FACE_FORE` (1.1) to keep it as far forward as before. On that plane:

- the eyes sit a third of the head's width apart, about an eye's width between them (2.94 to 2.99 units between their middles, up from about 1.55);
- the eyes are open: whites, iris, pupil, a catch-light, the upper lid and a faint line under the eye;
- the nose is a piece of its own (`drawNose`), standing out of the face with its bridge, tip, underside and nostrils, finer on the female Lead;
- the chin and jaw are squarer, under broad cheekbones.

Guests are unchanged: their faces are mostly hidden by goggles and a scarf or gaiter.

## Goggles and lenses

The patrol's goggles (`drawPatrolGoggles`) are a 3D piece standing off the face, not paint on it. It is five short bars round the head's own section at eye height: temple, side, front, side, temple. Each bar is built as a garment with a thick dark frame, a curved lens, its rim, the notch over the nose and the light across it. Down, the lens stands most of a unit proud of the face. Up, the same piece sits on the front of the helmet and lies back with its slope. The strap round the back is on the helmet. On a flat drawing (portraits, field sprites) each bar is drawn over the head where it faces the camera and under it on the far side.

`gogglesDown(pose)` decides whether they are down: always with **On**, never with **Off**, and on **Auto** for `ready`, `ride`, `tuck`, `push`, `kick`, `air`, `turn`, `carve`, `brake`, `stop`, `fall`, `recover` and `saw`. The snowmobile and snowcat drivers have a frame box and a lens box that stands out past it. With goggles off the lens goes up on the helmet, and the snowmobile driver's face shows under the brim.

`lensShades(coat)` gives each lens its face, sky, foot and glint shades. A photochromic lens follows `lensLight()`, which the follow camera sets every frame from `lensGlare(daylight, storm)` in `chase/daylight.ts`:

| Light | Glare |
| --- | --- |
| Clear midday | 1 |
| Morning | 0.78 |
| An ordinary day | 0.9 |
| Dusk | Less, as the light goes |
| Night | 0 |
| A storm | Up to 60% less |

The value is kept in quarters and moves only once the light is 0.18 past the current step, so a lens never flickers between two. Only a photochromic lens is drawn again when it moves. In the field view the lens keeps the last light it had. It starts at full sun.

## Where it lives

| Piece | File |
| --- | --- |
| The choices: Lead appearance (default `female`), goggles (default `on`), lens (default `mirror`) and the light a photochromic lens has; validation, the shared change stamp, `drawnAs` for drawing the other Lead without changing the choice, `lensShades` | `src/game/characters/appearance.ts` (pure, no DOM) |
| Saved settings `leadLook`, `goggles` and `lens` in `powderhounds.settings.v1`; `chooseLead()`, `chooseGoggles()`, `chooseLens()`; `?lead=`, `?goggles=`, `?lens=` for browser checks (this visit only, not saved) | `src/app/app.ts` |
| The light for a photochromic lens | `lensGlare` in `src/game/chase/daylight.ts`, set each frame in `src/game/WorldScene.ts` |
| Title cards | `index.html` (`.title__leads`), `src/ui/title.ts`, `src/ui/title.css` |
| Settings pickers | `src/ui/panels.ts` (`leadLookPicker`, `gogglesPicker`, `lensPicker`), click handlers `lead-look`, `goggles` and `lens` in `src/ui/hud.ts` |
| HUD portrait refresh on change | `src/ui/hud.ts` (repaints `--portrait-lead`, `--portrait-tomas` and `--portrait-ines` when `appearanceStamp()` moves) |
| Human painter (2D sprite and 3D solid figure from one source) | `src/game/characters/rider-art.ts` |
| Field sprite atlas and portraits | `src/game/characters/atlas.ts` |
| Machine drivers | `src/game/chase/snowmobile.ts`, `src/game/chase/snowcat.ts` |
| Moxie, 3D | `src/game/chase/dog.ts` |
| Moxie, 2D | `src/game/characters/dog-art.ts` |

Invalid saved values fall back to the defaults: a missing key, `null`, a number, `"MALE"`, `"robot"` or a corrupt settings file gives the female Lead, goggles On and a Mirror lens. Saving only ever writes one of the listed values.

## Asset formats

There are no bitmap or imported model files for the cast. Each character is a procedural rig drawn by code, and the same code serves every view.

- **Humans:** `rider-art.ts` builds a rig (joints from pose, phase, lean and angle), then garments as lofted rings of 8 sides (the patrol's heads on `FACE_RING`). `drawRider` paints them to a 2D canvas, and `solidRider` sends the same rings to a `SolidSink` as lit triangles for the follow camera. All of these are rings and their trim panels: faces, noses, goggles, the female Lead's long hair, Tomas's beard, his harness, radio and carabiners, the reflective bands and gloves.
- **Field sprites:** `atlas.ts` paints every posed figure into one shared 648 × 808 RGBA atlas of 160 × 200 texel tiles, with the origin at (0.50, 0.69). See `character-pipeline.md` for the slot and cadence rules, which are unchanged. The slot stamp now includes the Lead's appearance, and the goggles and lens when they are not the defaults (`lookStamp`), so a change repaints a slot once.
- **Portraits:** 96 × 96 PNG data URLs painted from the same rig, cached by `lookStamp`: for example `lead-female`, `lead-male`, `tomas`, `tomas-goggles-off`, `lead-female-lens-dark` or `lead-male-lens-photochromic-0.5`. The title cards and the HUD share this cache.
- **3D figures:** 9 floats a vertex (position, normal, colour) in `FigureBatch` (people, up to 96,000 vertices) and `DogMesh` (Moxie, up to 9,000 vertices). Both are rebuilt each frame from the current pose.
- **Machine drivers:** the snowmobile and snowcat draw their driver from lit boxes in the machine's own mesh. For the female Lead each adds her long hair (two boxes). The snowcat's operator takes each Lead's skin tone. The goggles are a frame box and a lens box tinted by the Lens setting. With goggles off they move up the helmet, and the snowmobile driver gets a face box under the brim. Each machine's change key includes the appearance stamp, so it is rebuilt when any of these settings change.

**Patrol Camera stills.** The Patrol Camera's stills (`src/assets/camera/lead-*.webp`) are illustrations, not gameplay assets. They show the Lead from a distance in goggles and a face mask, so they read as either Lead and are used for both.

## Animation compatibility

There is one human rig and one dog rig. No animation state, clip, frame range or timing was added, removed or changed.

- Both Leads run the same `riderJoints` code (hips, chest, head, soles, knees, hands, pole tips) from the same poses, with her measurements. The test covers 3 equipment types (foot, ski, board), 17 poses, 4 facing angles and 3 phases. For each it checks:
  - soles on the same snow;
  - skis and board identical;
  - joints within 3 units;
  - motion through a pose in the same direction (cosine above 0.95);
  - her head 3 to 8% lower.
- The goggles, nose and lens never move a joint, and the goggles up or down leave the top of the helmet where it is. The long hair hangs from the head and lies on the back, and the goggles and nose turn with the head. All of them follow every pose, trick and fall, and none of them adds anything to collision.
- Moxie's joints, gaits, ear turns, tail extent and booties are unchanged. The pinned body figures in `tests/lead-momentum-camera.spec.ts` changed only where the new surface detail adds vertices: the vertex count and the vertex sums. Every figure that measures her body's pose and position is unchanged.

## Level of detail

The follow camera's existing limits apply unchanged. It builds at most 10 people solid (5 on Low graphics) within 700 world units (320 on Low). People within 300 units are built with trim: stitching, patches, lenses, reflective panels and face detail. People further away are built as plain garments. Moxie is a single mesh at all ranges.

## Performance

Mesh build cost in Node 22 on this VM, the median of three timed runs, taken twice. "Before" is the commit this branch started from (`4a13230`). "After" is this branch with the female figure, the 3D goggles and nose, and the broader faces.

| Figure | Before | After |
| --- | ---: | ---: |
| Moxie, running: vertices / build | 3,978 / 136–140 µs | 6,282 / 209–223 µs |
| Moxie, standing | 3,918 / 132–133 µs | 6,222 / 215–222 µs |
| Lead, near (with trim): triangles / build | 1,801 / 288–382 µs | female 2,532 / 502–607 µs; male 2,226 / 336–449 µs |
| Lead, far (no trim) | 1,360 / 153–182 µs | female 1,840 / 219–271 µs; male 1,600 / 165–220 µs |
| Tomas, near | 1,833 / 344–390 µs | 2,429 / 413–491 µs |
| Tomas, far | 1,424 / 171–181 µs | 1,808 / 201–227 µs |

A near figure costs about 0.1 to 0.25 ms more CPU per frame. The worst case, 10 near figures, is about 2 ms more per frame on this machine. Moxie costs about 0.08 ms more. Ten near figures at the largest new size (2,532 triangles, about 7,600 vertices each) still fit under `FigureBatch`'s 87,000-vertex cut-off, and Moxie's 6,282 vertices fit within her 9,000.

Whole-frame timing in the built game: Chromium with SwiftShader (software WebGL), 1280 × 800, follow camera, 3 × 90-frame samples each, median shown. The "after" runs are the final build of this branch: goggles On, Mirror lens.

| Scene | Before: frame p50 / p95, 3D draw | After (female) | After (male) |
| --- | ---: | ---: | ---: |
| Keep Up with Tomas, helipad (2 people + Moxie) | 101 / 140 ms, 0.81 ms | 94 / 114 ms, 0.74 ms | 93 / 103 ms, 0.67 ms |
| Heli-Drop briefing (6 people + Moxie) | 110 / 140 ms, 0.81 ms | 98 / 107 ms, 0.75 ms | 100 / 127 ms, 0.79 ms |

The scene triangle count at the helipad went from 80,351 to 82,458 (female) or 82,152 (male). Frame time on this host is set by software rendering of the whole scene, and an earlier repeat of one build varied by as much as these runs differ. These runs show no measurable regression. They are not a GPU benchmark. There is no hardware GPU, phone or console measurement.

## Tests and checks

- `tests/lead-appearance.spec.ts`:
  - the Lead appearance: validation, the default, the change stamp, `drawnAs` restoring the choice, portrait keys;
  - the two Leads on one rig: the same snow, gear and motion, she a little shorter;
  - her look: more triangles, a lower helmet top; Tomas unaffected by the choice;
  - goggles: validation and the default `on`; the Auto rules; drawn up or down on the Leads and Tomas with the same lens either way; standing most of a unit off the face down and off the helmet up; the skeleton untouched;
  - faces: the eyes' middles 2.6 to 3.4 units apart; the nose tip standing out past the mouth;
  - lenses: validation and the default `mirror`; each tint's shades; a photochromic lens darker in brighter light; the light kept in quarters with only a photochromic lens redrawn; guests and the skeleton untouched; cache keys;
  - nothing in `src/sim/` reads any of these, and the same seed gives identical simulation runs for either Lead.
- `tests/lens-glare.spec.ts`: the light a photochromic lens takes from midday, morning, an ordinary day, the dusk, the night and a storm.
- `tests/snowmobile-visual.spec.ts`:
  - the female Lead driving is the male Lead plus her hair;
  - goggles off move the frame and lens up the helmet and add the face;
  - the lens tint recolours the lens box and nothing else.
- `tests/snowcat-cabin-cast.spec.ts`: the same goggles and lens checks for the snowcat operator.
- `tests/lead-momentum-camera.spec.ts`: Moxie's pinned mesh rows were updated for the added detail. The body-pose figures are unchanged.
- `npm run lead-select-check` (`scripts/lead-select-check.mjs`), 38 checks. It covers:
  - the title cards by keyboard, mouse, simulated controller and touch, on a desktop, a phone on its side and an upright phone;
  - a click on the Lead already in use still saving it as the choice;
  - the choice surviving a reload;
  - a corrupt saved value falling back to the female Lead;
  - the Settings switch during play, with the HUD portrait changing to match;
  - the Goggles and Lens pickers in Settings: their defaults, each saved and redrawn on the HUD portraits, surviving a reload, and corrupt values falling back;
  - no page errors.

  It drives a real Chromium. The controller is simulated through the browser's Gamepad API; no physical controller was used.
- `npm run lead-acceptance-check` (`scripts/lead-acceptance-check.mjs`), 21 checks: the acceptance walk-through on one profile.
  1. Start with no Lead saved and choose the Female Lead.
  2. Play First Tracks with her: the female figure and the female HUD portrait.
  3. Switch to the Male Lead in Settings during play: the male portrait at once, and the same shift carrying on.
  4. Play as Moxie and back.
  5. After a reload each time, play Moxie Takes Point (with Tomas), the Valley Road Run (snowmobile), Snowcat Night (the Lead at the snowcat's controls) and Heli-Drop. In each, the Male Lead is still chosen and drawn, with his portrait.
  6. Reload once more: the Male Lead is still chosen.

  Every HUD portrait is compared with the title card's portrait for that Lead. `--shots` writes a picture of each step to `e2e-output/`.

## Captures

The pictures are in [`docs/characters/`](characters/).

| File | What it shows |
| --- | --- |
| `01-title-cards.png` | The Choose Your Lead cards on the title screen, the Female Lead selected. Each card's portrait is drawn by the game from that Lead. |
| `02-female-lead-field.jpg` | Keep Up with Tomas at the helipad with the female Lead. Her HUD portrait and the figure on the snow match; Tomas and Moxie are in the shot. |
| `03-male-lead-field.jpg` | The same scene with the male Lead: his portrait and his figure. |
| `04-patrol.png` | The female Lead, the male Lead and Tomas, with goggles on (the default) and off. |
| `05-faces.png` | The faces before and after this change, with close-ups. |
| `06-lenses.png` | The lens settings on all three: Mirror, Dark, and Photochromic in bright sun and in flat light. |
| `07-moxie.png` | Moxie standing (three-quarter view), then standing and running (side view). |

`01` to `03` are screenshots of the built game in headless Chromium, rendered in software (SwiftShader). `04` to `07` are close-ups of the game's own meshes: the triangles that `solidRider` and `DogMesh` produce, drawn by a small offline rasteriser with flat lighting. They show the models' shape and colour, not the game's snow lighting or its camera.

![The female Lead, the male Lead and Tomas, goggles on and off](characters/04-patrol.png)

![The lens settings](characters/06-lenses.png)

![Moxie](characters/07-moxie.png)
