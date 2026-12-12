# Build prompt: SpaceWaste Racer, browser prototype (Steam-ready)

Copy everything below the line into a new Claude Code session.

---

Build a playable first version of **SpaceWaste Racer**, a 3D arcade space racing game. It must run in a web browser now so I can test it. Later it will ship on **Steam** (Windows, macOS, Linux and Steam Deck), so build it with an architecture that can be packaged as a desktop app without a rewrite.

## The game
SpaceWaste Racer is a galactic racer where every track runs through the debris left by old space battles. Players win races and complete missions to earn credits (₡), then spend them on ship parts.

World background: twelve years ago the Coalition fleet and the Thrask Hegemony fought to a stalemate at the Battle of Lyra's Veil, and nobody claimed the wreckage. Salvagers began racing for claim rights ("first ship to the wreck owns it"), and that is how wreck racing started.

## Concept art and lore (read these first)
The folder `spacewaste-racer/` holds the concept work. Copy it into the new project as `docs/concept/`:
- `images/hero.png`: in-race view. Use it as the visual target for the camera, gates, debris and HUD.
- `images/trackmap.png`: Track 01 layout, track sections, hazards, prize money and missions.
- `images/racers.png` and `images/racer-*.png`: the four racers, their ships, stats and perks.
- `concept/lore.js`: racer profiles. `concept/ships.js`: ship colors and details.
Match their color palette: a purple and pink nebula, cyan gates and HUD, orange and gold for credits and fire.

## Tech stack (required)
- **TypeScript + Vite + Three.js**, with strict TypeScript.
- Use no game engine beyond Three.js. Cannon-es or Rapier is fine if you need physics, but simple custom collision (spheres and capsules against the track tube) is preferred.
- **Steam path:** keep every platform-specific feature behind interfaces in `src/platform/`:
  - `SaveStore`: localStorage in the browser, files on desktop, Steam Cloud later.
  - `Achievements`: no-op in the browser, Steamworks later.
  - `PlatformInfo`
  
  Add an `electron/` folder with a minimal Electron main process that loads the built game. Add a `steamworks.js` adapter stub that is not wired up yet, so that `npm run desktop` opens the game in a desktop window. The game code must never call browser-only or Steam-only APIs directly.
- Make game data data-driven: put racers, ships, parts, tracks and missions in JSON or TS data files in `src/data/`, not hard-coded in logic.
- Load no assets from external sites. Generate everything in code or bundle it, so the game works fully offline.

## Scope of this first version
1. **Main menu:** Race, Garage, Missions, Settings, Quit (Quit only on desktop).
2. **Racer select:** the 4 racers from the concept art. Each has their ship, stats (Speed, Armor, Handling, Boost) and perk:
   - Vex Corrado, Scrap Comet. *Salvage Magnet:* +25% credits from pickups.
   - Nyla Vos, Pink Phantom. *Slipstream:* boost recharges while drafting behind another ship.
   - Grokk Marr, Iron Hauler. *Ram Plow:* small debris causes no hull damage.
   - K-7, Echo Drone. *Ghost Line:* shows the ideal racing line for 5 seconds, once per lap.
3. **Track 01: The Veil Graveyard** (Lyra Nebula). The track is a closed 3D spline "tube" through a debris field, following the shape in `trackmap.png`. It has these sections:
   - Start/Finish.
   - Shard Rapids: dense debris.
   - Dauntless Tunnel: the track passes through the inside of a broken capital ship.
   - Pink Veil: a gas cloud where fog thickens and the HUD flickers.
   - Ion Rail: a chain of boost pads.
   - Live Reactor shortcut: a risky shortcut that drains hull health over time.
   
   Glowing cyan ring gates mark the route. The skybox is a procedural purple and pink nebula with a starfield, plus a large wreck silhouette, as in `hero.png`.
4. **Flight model:** arcade, not simulation.
   - The ship moves forward along the track and can steer freely left, right, up and down within the tube.
   - Controls: throttle, brake, roll, and boost.
   - Missing a gate costs a 2-second time penalty.
   - Speed lines, camera shake on hits, and a camera field of view that widens during boost.
5. **Debris:** a mix of static and slowly drifting/rotating chunks, plates and girders, using instanced meshes for performance.
   - Collisions damage the hull, scaled by impact speed.
   - At 0% hull the ship respawns at the last gate after 3 seconds.
6. **AI racers:** the other 3 racers (7 opponents is a stretch goal).
   - They follow a racing line with per-racer skill values and avoid debris.
   - Use light rubber-banding only.
   - They must be beatable but not trivial.
7. **Race flow:** 3–2–1 countdown, 3 laps, then a results screen with times and places.
   - HUD: position, lap, lap time, speed, credits, boost meter, hull meter, and a minimap of the track.
8. **Economy:**
   - Prize money: 1st ₡5,000, 2nd ₡3,000, 3rd ₡1,500, 4th ₡250.
   - Salvage pods along the track give credits.
   - The **Garage** sells parts in tiers I–III: Engine, Thrusters (handling), Armor Plating, Boost Capacitor and Hull Repair. Parts change stats in visible ways. Show the stat change before the player buys.
9. **Missions** (from the track map), with progress saved:
   - Black Box Hunt: collect 3 flight recorders inside the Dauntless Tunnel. Reward ₡2,000 + Shield Mk II.
   - Scavenger: collect 10 salvage pods in one race. Reward ₡1,200.
   - Clean Run: finish top 3 with hull above 50%. Unlocks a Pink Veil night variant (optional).
   - Hot Lap: take the reactor shortcut 3 times. Reward ₡800 + Rad Plating.
10. **Save/load:** credits, owned parts, mission progress and best lap times, through `SaveStore`. Include a version number in the save format.
11. **Settings:**
    - Master, music and sound-effects volume.
    - Graphics quality (low/medium/high) and resolution scale.
    - Fullscreen toggle, camera shake on/off, and invert Y.
12. **Audio:** procedural Web Audio for engine hum (pitch follows speed), boost, impacts, pickups, countdown beeps and a simple synth music loop. No external audio files are needed for now.

## Steam and Steam Deck requirements (build these in now)
- **Gamepad first:** full play and all menu navigation with a controller (Gamepad API), with no mouse required. Keyboard is also supported (WASD/arrows, Shift = boost, Space = brake, Esc = pause).
  - Show on-screen button prompts that switch between keyboard and gamepad icons based on the last input used.
- Resolution-independent UI that works at **1280×800 (16:10, Steam Deck)**, 1920×1080 and ultrawide screens. Text must be readable on the Deck's 7" screen.
- Hold **60 FPS on Steam Deck-class hardware** at Medium settings. Use instancing, pooled objects and no per-frame allocations in hot loops. Add an FPS/frame-time overlay toggled with F3.
- Pause when the window loses focus. This matters for the Steam overlay.
- Record achievement events through the `Achievements` interface. Examples: first win, first part bought, all missions complete, a race without hitting debris.
- No network calls, telemetry or accounts.

## Code structure
```
src/
  main.ts            boot, game loop (fixed-timestep simulation, interpolated rendering)
  core/              input (keyboard+gamepad mapping), audio, events, save schema
  game/              race state, ship physics, AI, collisions, track spline, missions, economy
  render/            scene, nebula skybox, ships (procedural low-poly meshes), debris, effects, post-processing (bloom)
  ui/                menus, HUD, garage, results (HTML/CSS overlay over the canvas)
  data/              racers, ships, parts, track01, missions
  platform/          SaveStore, Achievements, PlatformInfo (web implementations + desktop stubs)
electron/            main.ts, preload.ts, steam adapter stub
docs/concept/        copied concept art + lore
```
- Ship meshes: build procedural low-poly models that match each ship's top-down silhouette and colors in the concept sheets:
  - Scrap Comet: rusty orange with mismatched wings.
  - Pink Phantom: magenta needle.
  - Iron Hauler: olive brick with a hazard-striped plow.
  - Echo Drone: black delta with cyan lines.
- Use bloom post-processing for engines, gates and boost pads.

## Quality bar
- `npm run dev` starts the browser build, `npm run build` passes with no TypeScript errors, and `npm run desktop` opens the Electron window.
- Write unit tests (Vitest) for game logic that doesn't need rendering: economy and purchases, mission progress, lap and gate tracking, save migration, and race placement ordering.
- Include a `README.md` with controls, how to run, project structure, and a "Path to Steam" section. That section should list the remaining steps: wiring steamworks.js, Steam Cloud saves, the Steam Input config, Deck verification checklist and store assets.

## How to work
Build in this order and commit after each step. Each step should be playable before you move on:
1. Fly a ship through the track tube and gates, with the camera and skybox.
2. Debris and collisions, plus hull damage and respawn.
3. Laps, timing, HUD and results.
4. AI racers.
5. Menus, racer select and settings.
6. Garage, economy and saving.
7. Missions.
8. Audio and visual polish.
9. Electron wrapper, Steam interfaces and Deck checks.

When something in this spec is ambiguous, choose the option that is most fun to play and keeps the code simple, and note the choice in the README. At the end, list what is done, what is stubbed and what is still needed for a Steam release.
