# PowderHounds on an Xbox controller

The browser build uses the Gamepad API's `standard` layout. Connect an Xbox Series X|S or Xbox One controller by USB or Bluetooth, focus the game tab, and press a button. `Xbox Controller Connected — Ready to Ride` means the game received usable input. Chrome and Edge may withhold a controller until the tab is focused and a button is pressed. A connected device is not necessarily a device with working vibration.

## Controls

| Input | Field | Operations Map |
|---|---|---|
| Left stick | X carves on skis/board; both axes move while walking, hiking or driving | Pan |
| Right stick | Third-Person Follow: turn and tip the camera round the Lead. It stays where you leave it and goes back behind them once you are moving. From above: look ahead, and release to recenter | Aim the map cursor |
| LT / RT | Progressive brake / tuck: less drag where the hill is pulling, never a push of its own. The rider folds down and the ride readout says **TUCK — Reduced Drag** | Zoom out / in |
| A | Interact or use the selected tool; in a search, ping the Echo Probe (below); hold to dig when prompted. Riding with nothing to interact with: hold at low speed for a pole push (skis) or a one-foot kick (snowboard), tap at speed to jump. The prompt bar names which (`Hold: Pole push`, `Hold: Kick push` or `Jump`) before you press | Open the aimed feature, place an armed marker, or confirm a target |
| B | Back/cancel; with nothing to cancel, browse HUD controls | Back, cancel an armed tool, close the selected feature, or return to the field |
| X / Y | Hold / Regroup; Follow Me | Browse HUD controls; set waypoint at cursor (when not targeting/placing a marker) |
| LB / RB | Previous / next equipment; A uses it | Previous / next marker tool during route editing; otherwise Fit Resort / switch map style |
| D-pad | Up: group/headcount and Moxie menu. Down: Slow the Pace when offered. Left/right: inspect the previous/next guest | Snap to a nearby selectable feature in that direction |
| Left stick click (L3) | Walk / Hike or clip back in, where available | — |
| Right stick click (R3) | Click for the next camera: Third-Person Follow, Elevated Guided View, Tactical Top-Down. If the right stick has left the view turned, the first click puts it back behind the Lead. Hold to look behind for as long as it is held; from either view above, hold to go straight to Third-Person Follow | Return to the field |
| View / Menu | Operations Map / pause | Field / pause |

Use the **D-pad**, **A**, and **B** in menus and while browsing HUD controls. Up/down moves through controls, left/right adjusts sliders, and the **right stick** scrolls read-only text. To pick a route preset, inspect the zone you selected, or select `Meet the Group`, open HUD controls with **X** on the map. **B** puts the focus back on the map without changing the route. `Classic 2D` is always the fallback when the Dimensional Map cannot show the ground under a ridge.

At the muster point, use **B** to browse the HUD and select `Check beacons`, then `Proceed`/`Lead Out`. In the field, **D-pad Up** opens the guest roster and quick commands, including `Ride the Line`, `Moxie: Search`, `Moxie: Recall`, and `Echo Probe`. Aim the map cursor after choosing Search. **View** brings you back to the field for on-the-snow interactions. **X**, **Y** and the quick commands are requests: the tour can still refuse to release the group before a regroup, an inspection, or a required route check. Ines's existing assignments are snowcat staging and pickup; there is no separate advance-guide order to issue.

### Riding: tuck, push and jump

- **RT** is a tuck, not a throttle. It takes drag off, so it pays most on a long steep pitch and does nothing standing still or going uphill. Held with nothing steered, a rider already moving keeps their line.
- **A** keeps every context action it had (boarding, rescue steps, tools) first. With none in reach it is the rider's own: held below push speed on near-flat snow it plants the poles on skis or kicks with the back foot on a board, each with its own pose, snow and vibration; tapped at riding speed it jumps. On First Tracks **RB** also jumps.
- The first run of **Day Off & First Tracks** with a controller shows a riding card (LS, RT, LT, A, RB, R3, L3) over the field. It does not stop play; **B** puts it away and it is not shown again (`padRideHintSeen` in the saved settings).
- Vibration on the ride: a light tick per carved edge and a heavier one laid right over, a faint settle once as a tuck goes in, a light tick for a pole push, a low shove on the heavy motor for a board kick, a lift for takeoff, a firm landing and a heavier hard landing. Boarding and leaving a chair have their own pulses. All of them sit under guest, Moxie, rescue and avalanche alerts, which cut through them.

On a clean tour debrief, select **Take Another Run** with **A**, or use **B** to finish the original tour. Approach the loading area on the left stick, or use **D-pad Up → Ride the Line**. When the group is in and the **Board** prompt is ready, press **A**. **B** can leave the queue before boarding. Once aboard, the right stick moves the camera, **View** toggles the map, and **Menu** pauses the lift with the rest of the game. Use **D-pad** and **A** at Summit Station to select an available route, and **A** on **Lead Out** after a tow's upper-terminal headcount.

### Snowmobile recovery

- **RT / LT / LS** drive, brake or reverse, and steer. Ease off the throttle if a spinning track starts to dig in.
- When **Low Traction** appears, tap **B** to rock the machine. Give the suspension a moment to settle between taps. At normal speed **B** retains its regular HUD/back behavior.
- Hold **X** and steer left or right to pivot at a crawl, if the skis and track have room to move. A tipped snowmobile still uses **X** to right it.
- If the track is buried, stop and dismount with **A**, use **A** to take the vehicle shovel, then walk to the highlighted area and press **A** to dig. Hold still to finish. This does not consume your rescue shovel or advance a patient dig.
- **D-pad Up → Call Tomas — Vehicle Recovery** requests a tow to the nearest reachable authorized groomed trail. A rescue or critical assignment takes precedence. If the machine cannot be reached without crossing dangerous or closed ground, continue on foot or dig it out where safe.
- On keyboard, use **Z** to rock, hold **X** while steering to pivot, and use **E** for the shovel interactions. The radio prompt also works with a mouse or touch.

### Echo Probe

In a search, once the Lead is within the probe's range of the search area on the map (or of an area Moxie has alerted on), the Echo Probe is in hand without being picked. A card under the alerts names the tool, what **A** does, the last answer and the next step, and the legend's **A** reads `Ping`. **A** pings where the Lead stands, on foot, whenever nothing else is offering itself to **A**: an interaction on offer still comes first and the card says which. A tool picked with **LB / RB** or from the **D-pad Up** commands also still comes first, and the probe picked that way works anywhere, as before. Nothing about the search itself is different: the same ping, the same settle time, on foot only, and the same distance for a strike.

| Answer | On the card | Felt |
|---|---|---|
| No signal | ● grey: `No signal` | None |
| Weak or fading | ● grey: `Weak signal` or `Signal fading` | One light tick |
| Steady: a signal, no better than the last | ■ amber: the signal's strength | One fuller pulse |
| Improving | ▲ teal: `Signal improving` | A rising double pulse |
| Confirmed | ✓ green, heavier border: `Strike confirmed`, then `Hold A to dig` | A solid thump |
| Refused: still settling, not on foot, nothing to search for | ✕ red, dashed border, with the reason | The double knock of any refused press |

Each new answer flashes the card once; Reduced motion turns the flash off and leaves the mark, colour and words. The first time, a short tutorial sits under the card. It does not stop play; **B** puts it away and it is not shown again (`probePadHintSeen` in the saved settings). Vibration follows the vibration settings and is never the only signal: the card and the reading strip carry the same answer.

### Driving the snowcat

At the snowcat's sticks the camera is the machine's own, whichever of the Lead's three is picked, and it opens in the **Driver's Seat**: the lens at the operator's eyes, looking out through the windscreen. The seat is bolted to the cab, so the picture stays put while the machine backs up or stands. Stepping down, the camera is the Lead's again, the one that was picked.

| Input | Snowcat |
|---|---|
| Left stick | Steer. With no throttle it turns on the spot |
| RT / LT | Throttle / brake. LT held at a standstill backs it up |
| Right stick | Driver's Seat: glance left, right, up or down; let go and the eyes come back to the road. Exterior Follow: turn and tip the camera round the machine, as round the Lead |
| Right stick click (R3) | Click to change between the Driver's Seat and Exterior Follow. Hold to look behind for as long as it is held. Neither changes the Lead's camera |
| A | Interact: unload at the Base Aid Station, or put a blocked snowcat back on its road (**X** does that too) |
| View / Menu | Operations Map / pause |

On the keyboard, from either of the snowcat's cameras, **W** is the throttle, **S** the brake and reverse, **A** / **D** steer, **C** changes camera and **J** looks behind. A touchscreen's stick is the same controls, and its **Camera** button changes between the two. With nothing held, a route being followed (**G**, Follow Route, a tap on the snow) goes on being followed. A small dash above the prompts reads the speed, **F** / **N** / **R**, and one thing more when there is one: `Blocked`, `Brake held`, `Patient aboard`. Where WebGL 2 is missing the view from above stands in and the keys point the way on the map. Software WebGL draws the same cab and exterior views at reduced resolution. The snowcat's camera is kept in the saved settings (`catCamera`).

### Playing as Moxie

Hold **D-pad Left** in the field to switch between Moxie and the Lead. Tapping still inspects the previous guest when playing the Lead. Both characters keep their place on the mountain, and the inactive character is driven by AI. Switching is temporarily unavailable during transport and some in-progress interactions.

| Input | Moxie in the field |
|---|---|
| Left stick | Move |
| Right stick | Look around: turn the follow camera, and tip it up into the trees or down over the snow round her. The tilt stays where you leave it; camera Y inversion applies |
| D-pad Down / Right (hold) | Follow camera further out / closer in |
| RT / LT | Sprint / focus and check scent |
| A | Jump, or investigate while focusing |
| X / Y | Investigate / bark and alert the Lead |
| B | Cancel an investigation, or sit and stand |
| LB / RB / R3 | Follow or Tactical camera |
| View / Menu | Operations Map / pause |

Moxie can mark a find, but the Lead still needs to check it, operate human equipment, and decide how to help. See [Play as Moxie](docs/play-as-moxie.md) for a guided example and the browser exercise.

Pause → Settings has the three cameras under **Camera**. Pause → Settings → Gamepad has sensitivity, both dead zones, camera Y and X inversion, automatic recentring of the follow camera, bumper swap, vibration levels, a test pulse, and Reset. Turning controller input off requires keyboard, mouse or touch to turn it on again. Turning vibration off leaves on-screen and audio alerts enabled. Browser autoplay settings may require a browser gesture or explicit site sound permission before Web Audio can play.

## What the integration reuses

- Phaser renders and ticks `App.frame`; keyboard input is handled by `App`, not Phaser's input plugin. Pointer/touch gestures share the scene's world projection, hit test and `App.worldClick`. Touch buttons and desktop panels share the HUD action dispatcher; the controller also activates these controls.
- WASD/arrows move, B brakes, V switches Walk / Hike, E interacts (hold for digging), and U switches between Auto/Riding and full HUD. R/T/Y request Hold, Follow and Slow respectively on tours. M switches map/field; F fits, P changes map style, G follows the route, Space pauses, and 1–8 use the existing equipment.
- **C** steps through the Lead's cameras (Third-Person Follow, Elevated Guided View, Tactical Top-Down), **K** goes straight to Third-Person Follow and back, and **J** looks behind: a tap for a glance, held for as long as you want to look. The gear swap that used to be on **C** is on **N**. The touch HUD has **Camera** and **Look behind** buttons, and Pause → Settings has all three cameras. Third-Person Follow is what a new game opens on; a camera you picked before is kept.
- In Third-Person Follow a rider is seen from up the hill, and anyone walking, hiking or driving is seen from behind whichever way they are going. A direction is read against the picture on screen when you first hold it and keeps that meaning while it is held, so the camera turning, a rear glance, the right stick or a change of camera never turns the Lead under you; the next direction you take is read against the picture as it is by then. The right stick's sensitivity and both inversions apply to follow look.
- Controller input selects the same zones, places the same marker types, and invokes the same abilities and simulation checks. It does not create patrol tools, search locations, mission gates or guest behavior. Analog riding uses the same ski and snowboard model; option changes do not change keyboard bindings.

## Windows acceptance

1. In a checkout with Node installed, run `npm ci` and `npm run dev` in `powderhounds-src`. Open `http://localhost:5173/powderhounds/` in Chrome or Edge. Test both a fresh tab with the pad already connected and plugging the pad in after the tab is open. Repeat with Bluetooth if you normally play wirelessly.
2. With the pad only, start patrol, select `HOURGLASS-TOUR-0801`, review the briefing, select a permitted route and complete the beacon check. Verify a closed route is refused. Guide the eight guests home, use the roster and Moxie menu, stop at regroup points, and navigate the debrief back to the scenario board. Repeat planning and authorized rescue equipment checks on `STORMLINE-0412`, `CLEARING-0907`, and `KESTREL-TOUR-0601`.
3. Use the Riding Playground to compare a small stick input to a full carve, partial LT to full LT, and RT on a downhill slope versus the flat. Switch between skis and a snowboard. Walk back uphill and check the camera comes round behind the Lead, clip back in, turn the view with the right stick, let it go, and check it stays put standing still and goes back behind once you ride. Click R3 through all three cameras and hold it to look behind. Check that the Lead stays visible and that left and right never swap as speed and camera mode change.
4. Test vibration in Settings before testing gameplay. Compare gentle and aggressive carves, rough snow and impacts. In a tour that develops an actual guest warning, check for two pulses, the named alert, and its recommended response. In a rescue, compare Moxie's three quick pulses to her find confirmation. Run a slide scenario and check the interrupted active-avalanche burst. The simulation does not emit a predicted slide warning or a physical impact on the Lead, so those two patterns are available for diagnostics only. A storm forecast or being inside a zone polygon does not count as either event. Vibration should never be needed to see the warning or know who needs help.
5. In Vite development mode, add `?haptics=1` to open the pattern test panel (append `&haptics=1` when there is already a query). Request Carving, then Active Avalanche immediately; the critical pattern should interrupt riding feedback. Check Diagnostics for request and API result. An accepted API result means the browser accepted the request; it does not prove the motors moved.
6. During an active ride, hold steering or brake and disconnect. Check the game pauses and rumble stops; reconnect, release held controls and resume. Repeat with focus loss, and turn vibration off mid-pattern. Confirm keyboard and touch still work with gamepad input disabled.
7. During the Hourglass descent, tap D-pad Left to inspect a guest, then hold it until Moxie takes over. Check that the Lead keeps guiding, the camera follows the dog, and RT, LT, A, X, Y, and B are distinct. Switch back while the stick is held: the Lead should resume at the same place and should not receive that input until the stick is centered. While a lift has the party in transit, check that the switch is refused. At the top, once everyone is in, select **Play as Moxie** while the Lead waits for the route choice.

Automated browser tests drive simulated standard Gamepad snapshots, not Windows Xbox drivers or physical vibration. Set `CHROME` to your Chromium executable (or install Playwright's Chromium), then run `npm run gamepad-check` after `npm run build`. `npm run probe-pad-check -- --url http://localhost:5173/powderhounds/` checks the Echo Probe card, tutorial and pulses against the Vite dev server. Add `-- --finish-hourglass` to run the full controller-only Hourglass completion path, `-- --only KESTREL-TOUR-0601 --bonus kestrel-tow` for the controller-only lift and bonus-run path, or `-- --map dimensional` to exercise the 3D projection on a machine with WebGL. `--canvas` runs the Classic map without WebGL; `--trace` reports the Lead and regroup positions on the completion path. For a test with an actual actuator, use the Windows checks above.
