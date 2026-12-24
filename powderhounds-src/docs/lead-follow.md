# Lead follow camera

The Lead has four cameras, stepped through in this order with one control:

| Camera | What it is |
|---|---|
| **Third-Person Follow** | Down on the snow behind the Lead, drawn in the mountain's own relief. What a new game opens on. |
| **Elevated Guided View** | From above, north up, looking ahead of a rider and easing back with speed. |
| **Tactical Top-Down** | From above, north up, fixed on the Lead and pulled back to show the ground round them. |
| **First-Person** | Through the Lead's own goggles, with the in-goggle HUD. See [first-person.md](first-person.md). |

| | Next camera | Look behind | Turn the view | Put it back |
|---|---|---|---|---|
| Keyboard | **C** (**K**: straight to Follow and back) | **J**: tap for a glance, hold to keep looking | — | — |
| Xbox | click **R3** | hold **R3** (from above, a hold goes straight to Follow) | right stick | click **R3** once |
| Touch | **Camera**, top of the field view | **Look behind**, beside it | — | — |

On a phone on its side, riding, **Camera**, **Look behind** and **Goggles** stand in a row between the stick and the deck. Where that row is wider than the room (a 667 px phone in First-Person), it wraps onto a second line instead of running under **Tools** and the jump button. A riding check at that size found it covering both.

Pause → Settings → **Camera** has all four. Each change shows one line, `Camera: <name>`, replacing the last. The Operations Map (**M**, **View**) and Moxie's own camera are separate from these. The gear swap that used to be on **C** is on **N**.

## What is saved, and what an older save gets

The choice is saved with the other settings. A save that shows a camera the player picked comes back with it: Third-Person Follow, the top-down classic camera (now Tactical Top-Down), and anything picked since this change, which is recorded as a choice (`cameraChosen`). One case is not kept. Every older save wrote `leadView: "elevated"` with the riding camera untouched, whether or not anyone had picked it, because it was the default; that pair says nothing about what the player wants, so it gets the new default once. Picking the Elevated Guided View again keeps it from then on.

Where Third-Person Follow or First-Person cannot be drawn (no WebGL 2, or a lost context) the view from above last in use stands in for it, and the choice is not forgotten. Where WebGL runs on the processor, with no graphics hardware, the game does not open on Third-Person Follow by itself: it is still there to be picked, and is kept once picked. `?camera=follow|elevated|tactical|first` opens on that camera for a check or a screenshot.

## Which way the camera looks

A rider is seen from up the hill: the camera looks down the fall line and swings part of the way with their line as they pick up speed. Anyone walking, hiking or on the snowmobile is seen from behind whichever way they are going, so a Lead climbing back up the hill is not walking at the lens. On foot the camera follows a direction the Lead is actually walking in, and is held back when they turn straight round at it, so it comes round and does not whip through them. Behind the snowmobile it stands further back and lower, with more of the lens at speed. `LeadFollowRig` in `src/app/camera.ts` works this out once a frame; the scene draws from it.

The right stick turns and tips the view and leaves it where it is let go. Standing still it stays there. Once the Lead is moving and the stick has been at rest for a moment it goes back behind them, sooner at speed; **Recenter the follow camera** under Gamepad settings turns that off, and a click of R3 puts it back at any time. Camera sensitivity and both inversions apply. A rear glance swings round the shorter way and back to where the view was.

## Which way the controls steer

A direction on the stick or the keys is read against the picture on screen at the moment it is first held, and keeps that meaning for as long as it is held. Under either view from above that is north up. Under Third-Person Follow it is down the hill for a rider, and the way the camera faces for anyone on foot or steering the snowmobile with the touch stick. The right stick's turn and a rear glance are never part of it. A direction that changes by more than about a third of a right angle, a second key going down or the stick swung round, is a new direction and is read against the picture as it is by then (`ControlFrame`).

So the camera coming round behind a walker, a change of camera, a glance behind, or the view from above standing in for a moment never turns the Lead under a held direction, and the controls cannot stay a mirror image of the screen: the next thing the hands do agrees with what the eyes see. The snowmobile's own throttle, brake and handlebar are the sled's and are not read against any camera.

## The group, obstructions and stand-ins

The camera widens moderately for nearby riders, with a small framing bias toward the visible group. Off-screen text describes known group members beyond the frame, not missing victims; terrain and solid geometry can suppress a cue. A glance behind does not reframe the group.

The camera pulls in round obstructions and seeks a higher shot. A slow or standing Lead with no room straight behind gets a camera swung to one side, the nearest side with room, which comes back once behind is clear. If there is still no safe shot, the view from above stands in and a line under the HUD says so; the follow camera comes back down once there has been room for a moment, and does not blink in and out. A trunk passing behind a rider at speed is over in a frame or two: the camera pulls in for it and neither swings aside nor hands over for long. The view from above also stands in on a lift and in the snowcat, with a line saying the follow camera is back when the Lead steps off. Reduced Motion removes banking and speed-driven widening, cuts wide camera turns, and skips the camera's animated descent.

## Coordinating a rescue

While playing Moxie, hold **Q** or **LT** and pause on strong scent. After half a second on a strong reading, the Lead radios back and checks an approach near where Moxie was standing. The Lead doesn't see the buried person or follow the scent meter from step to step. The Lead stops short of the search area so Moxie can keep looking. A marked alert takes precedence over the scent point.

On a tour, the Lead first stops and counts the guests. The Lead either stays within earshot of the whole held group or waits until Tomas is actually there to take over. If the hold or approach is unsafe, the HUD and radio explain the delay. The AI won't open terrain, cross the resort boundary, or probe, excavate, treat, or evacuate a patient. Switch back to the Lead to do those things from the Lead's current position.

The route check allows a direct approach or one detour on open ground. Switch back to Lead if a longer or player-authorized approach is needed. The live browser rescue checks use the same controller inputs for Moxie as an Xbox pad: `npm run moxie-check -- --url http://127.0.0.1:5173/powderhounds/ --exercise` for a controlled Hourglass separation, or replace `--exercise` with `--rescue --seed STORMLINE-0412` or `--rescue --seed CLEARING-0907` for the patrol scenarios.

## Browser checks and rendering cost

Run `npm run lead-follow-check` from `powderhounds-src` with the Vite game running. `npm run lead-follow-check -- --low --reduced` exercises Low detail with reduced motion. `--captures <directory>` saves gameplay screenshots and a short MP4 using system `ffmpeg`.

A headless Chrome run at a 1200×760 viewport used ANGLE/SwiftShader (software WebGL). The perspective renderer's adaptive resolution was 600×380 in the High capture. For each setting, the check sampled 32 consecutive callbacks in the same Hourglass standstill, first elevated and then in steady follow. The scene's measured frame time is a rolling average; the table summarizes that metric, not individual raw GPU frames:

| Settings | Elevated median | Follow median | Follow rig median / p95 | Follow draw submission median |
|---|---:|---:|---:|---:|
| High, normal motion | 74.6 ms | 137.0 ms | 0.1 / 0.4 ms | 0.44 ms |
| Low, reduced motion | 94.2 ms | 132.0 ms | 0.2 / 0.3 ms | 0.44 ms |

The shared terrain renderer took about 0.6 seconds of build work spread over its first use. These results show that full perspective rendering costs more on this software path, while the camera calculations themselves are small. GPU timer queries were unavailable; the table does not estimate discrete-GPU or Windows/Steam performance.
