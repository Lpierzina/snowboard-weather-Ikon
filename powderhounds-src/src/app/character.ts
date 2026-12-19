// Playing as Moxie: what the hands mean while she is the one being driven, with no DOM in it. The keys, the
// controller, the thumbs and the camera all end in one `DogInput` for the simulation, which owns everything she
// then does. App reads the devices and calls these; the HUD words its hints from the same tables; the specs test them.

import type { ControlOwnership, DogGait, DogInput } from '../sim/control';
import type { Vec } from '../sim/geometry';
import { XB } from './gamepad';

/** Seconds D-pad Left is held before the Lead and Moxie change places. A tap is still the guest inspector's. */
export const SWITCH_HOLD = 0.45;
/** How far a trigger is pulled before it counts as held: Moxie sprints or noses down, she does not half do either. */
export const DOG_TRIGGER = 0.3;
/** How far the stick is pushed before a pulled RT is her sprint and no longer her nose. */
export const DOG_SNIFF_STICK = 0.5;

export type DogAction = 'jump' | 'investigate' | 'bark' | 'cancel';
export type DogHold = 'sprint' | 'focus';
export const DOG_ACTIONS: readonly DogAction[] = ['jump', 'investigate', 'bark', 'cancel'];

/** What the hands are asking of Moxie. `move` is in screen axes: up the screen is -y, whichever way the camera faces. */
export interface DogIntent {
  move: Vec;
  sprint: boolean;
  focus: boolean;
  jump: boolean;
  investigate: boolean;
  bark: boolean;
  cancel: boolean;
  /** -1..1: turn the follow camera left or right. */
  orbit: number;
  /** -1..1: bring the follow camera in (negative) or let it out. */
  zoom: number;
  /** -1..1: tip the follow camera up (negative), to look up and around, or down on her from higher. */
  tilt: number;
}

export function dogIdle(): DogIntent {
  return { move: { x: 0, y: 0 }, sprint: false, focus: false, jump: false, investigate: false, bark: false, cancel: false, orbit: 0, zoom: 0, tilt: 0 };
}

const unit = (n: number): number => (Number.isFinite(n) ? Math.min(1, Math.max(-1, n)) : 0);

// --- keyboard ----------------------------------------------------------------

/**
 * The keys held for Moxie, by `KeyboardEvent.code`. Movement is the Lead's own WASD and arrows. Tab switches, Space
 * pauses and M opens the map for both of them, so none of those is here. Esc is her cancel, pressed, not held. B is
 * the Lead's brake and E the Lead's interact: neither means anything to the Lead while Moxie has the keys.
 */
export const DOG_KEYS = {
  sprint: ['ShiftLeft', 'ShiftRight'],
  focus: ['KeyQ'],
  jump: ['KeyX'],
  investigate: ['KeyE'],
  bark: ['KeyB'],
  orbitLeft: ['KeyZ'],
  orbitRight: ['KeyC'],
  zoomIn: ['Equal', 'NumpadAdd'],
  zoomOut: ['Minus', 'NumpadSubtract'],
  tiltUp: ['PageUp', 'BracketRight'],
  tiltDown: ['PageDown', 'BracketLeft'],
} as const;

export const DOG_HELD_KEYS: ReadonlySet<string> = new Set(Object.values(DOG_KEYS).flat());

export function keyDogIntent(keys: ReadonlySet<string>, move: Vec): DogIntent {
  const held = (codes: readonly string[]): boolean => codes.some((code) => keys.has(code));
  const K = DOG_KEYS;
  return {
    move: { x: move.x, y: move.y },
    sprint: held(K.sprint),
    focus: held(K.focus),
    jump: held(K.jump),
    investigate: held(K.investigate),
    bark: held(K.bark),
    cancel: false,
    orbit: (held(K.orbitRight) ? 1 : 0) - (held(K.orbitLeft) ? 1 : 0),
    zoom: (held(K.zoomOut) ? 1 : 0) - (held(K.zoomIn) ? 1 : 0),
    tilt: (held(K.tiltDown) ? 1 : 0) - (held(K.tiltUp) ? 1 : 0),
  };
}

// --- controller --------------------------------------------------------------

/** The part of `XboxInput` this reads. */
export interface DogPad {
  left: Vec;
  right: Vec;
  lt: number;
  rt: number;
  down(button: number): boolean;
}

export interface DogPadSettings {
  cameraSensitivity: number;
  invertY: boolean;
}

/**
 * Left stick moves, right stick turns the camera and tips it up and down (pushed away looks up, unless the camera's
 * Y is inverted), D-pad Down and Right let it out and bring it in, RT sprints with the stick pushed to run
 * and puts her nose down with it at rest or only leaned, LT puts her nose down at any pace, X
 * investigates, Y barks and B is her cancel. A jumps; pressed with her nose down, where she cannot jump, it
 * investigates instead. What A means is settled when it goes down, so pulling LT under a held A presses nothing.
 */
export class DogPadReader {
  private a: 'jump' | 'investigate' | null = null;

  reset(): void {
    this.a = null;
  }

  read(pad: DogPad, settings: DogPadSettings): DogIntent {
    // RT is her nose while the stick is at rest or only leaned, and her sprint once it is pushed to run.
    const pulled = pad.rt >= DOG_TRIGGER;
    const sniff = pulled && Math.hypot(pad.left.x, pad.left.y) < DOG_SNIFF_STICK;
    const focus = pad.lt >= DOG_TRIGGER || sniff;
    if (!pad.down(XB.a)) this.a = null;
    else this.a ??= focus ? 'investigate' : 'jump';
    return {
      move: { x: pad.left.x, y: pad.left.y },
      sprint: pulled && !sniff,
      focus,
      jump: this.a === 'jump',
      investigate: this.a === 'investigate' || pad.down(XB.x),
      bark: pad.down(XB.y),
      cancel: pad.down(XB.b),
      orbit: unit(pad.right.x * settings.cameraSensitivity),
      zoom: (pad.down(XB.down) ? 1 : 0) - (pad.down(XB.right) ? 1 : 0),
      tilt: unit(pad.right.y * settings.cameraSensitivity * (settings.invertY ? -1 : 1)),
    };
  }
}

// --- touch -------------------------------------------------------------------

/** The thumbstick and the two held buttons. Jump, Investigate and Bark are taps, added with `withTaps`. */
export function touchDogIntent(stick: Vec, holds: Readonly<Record<DogHold, boolean>>): DogIntent {
  return { ...dogIdle(), move: { x: stick.x, y: stick.y }, sprint: holds.sprint, focus: holds.focus };
}

/** On-screen presses, each good for one frame: the simulation takes the edge. */
export function withTaps(intent: DogIntent, taps: Readonly<Partial<Record<DogAction, boolean>>>): DogIntent {
  const out = { ...intent };
  for (const action of DOG_ACTIONS) if (taps[action]) out[action] = true;
  return out;
}

// --- camera ------------------------------------------------------------------

/**
 * Angles are world angles, atan2 of y over x with y down the map, the same as `control.moxie.heading`: -PI/2 looks
 * up the map. That is the way the tactical camera and the operations map always face, and the Lead's camera too.
 */
export const NORTH = -Math.PI / 2;

/**
 * How fast the follow camera comes round behind Moxie: the share of the angle left that it closes each second.
 * `reverse` is how much of that is held back as she runs straight at the lens, between the two angles of `turnback`.
 */
export const CHASE = { rate: 4.2, reduced: 2.3, reverse: 0.82, turnback: [2, 3], standing: 0.35 } as const;

const wrap = (a: number): number => Math.atan2(Math.sin(a), Math.cos(a));
const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/**
 * Where the follow camera looks, along the snow, when the scene has not said where its own is looking. It sits
 * behind Moxie, turned by the orbit the simulation keeps (`cameraYaw`), and it comes round behind her as she runs and
 * not the instant she turns: she turns faster than a picture can, and a stick read against her own nose would chase
 * itself in circles. Running straight at the camera she is left to come, so pulling back on the stick brings her
 * toward it and does not whip the view round through her. This is the law the scene's own chase camera keeps
 * (`ChaseRig` in game/chase/rig.ts), so the stick and the picture agree before the scene reports a frame.
 */
export class ChaseFrame {
  private behind: number | null = null;

  reset(): void {
    this.behind = null;
  }

  update(control: ControlOwnership, dt: number, reduced = false): number {
    const dog = control.moxie;
    if (this.behind === null) this.behind = dog.heading;
    else {
      const delta = wrap(dog.heading - this.behind);
      let rate = (reduced ? CHASE.reduced : CHASE.rate) * (1 - CHASE.reverse * smooth(CHASE.turnback[0], CHASE.turnback[1], Math.abs(delta)));
      if (dog.speed < 1) rate *= CHASE.standing;
      this.behind = wrap(this.behind + delta * (1 - Math.exp(-Math.max(0, dt) * rate)));
    }
    return wrap(this.behind + dog.cameraYaw);
  }
}

/**
 * Screen axes to world axes for a camera facing `facing`: up on the stick is away from the camera, right is to its
 * right. Facing north the two are the same axes, which is how the Lead has always been driven.
 */
export function toWorld(v: Vec, facing: number): Vec {
  if (facing === NORTH) return { x: v.x, y: v.y };
  const c = Math.cos(facing);
  const s = Math.sin(facing);
  return { x: -v.x * s - v.y * c, y: v.x * c - v.y * s };
}

export function dogInput(intent: DogIntent, facing: number): DogInput {
  const move = toWorld(intent.move, facing);
  return {
    x: move.x,
    y: move.y,
    sprint: intent.sprint,
    focus: intent.focus,
    jump: intent.jump,
    investigate: intent.investigate,
    bark: intent.bark,
    cancel: intent.cancel,
    orbit: intent.orbit,
    zoom: intent.zoom,
    tilt: intent.tilt,
  };
}

// --- hold to switch ----------------------------------------------------------

/** A button held long enough to mean it. Fires once for each hold and not again until the button has come up. */
export class HoldSwitch {
  private held = 0;
  private fired = false;

  constructor(private readonly seconds = SWITCH_HOLD) {}

  /** 0..1 of the way there, for the ring the HUD draws. 0 once it has fired. */
  get progress(): number {
    return this.fired ? 0 : Math.min(1, this.held / this.seconds);
  }

  reset(): void {
    this.held = 0;
    this.fired = false;
  }

  update(down: boolean, dt: number): boolean {
    if (!down) {
      this.reset();
      return false;
    }
    if (this.fired) return false;
    this.held += Math.max(0, dt);
    if (this.held < this.seconds) return false;
    this.fired = true;
    return true;
  }
}

// --- words -------------------------------------------------------------------

export const GAIT_WORD: Record<DogGait, string> = {
  idle: 'Standing',
  walk: 'Walking',
  trot: 'Trotting',
  run: 'Running',
  sprint: 'Sprinting',
  bound: 'Bounding through powder',
  jump: 'In the air',
  climb: 'Climbing',
  sniff: 'Nose down',
  dig: 'Pawing at the snow',
  bark: 'Barking',
  sit: 'Sitting',
  down: 'Lying down, watching',
  sleep: 'Asleep',
};

export const SCENT_BARS = 5;

/** The scent she has, as bars: none with no scent, and at least one for any trace of it. */
export function scentBars(clue: number): number {
  if (!(clue > 0)) return 0;
  return Math.max(1, Math.min(SCENT_BARS, Math.round(clue * SCENT_BARS)));
}

export function scentWord(clue: number, focus: boolean): string {
  if (!focus) return 'Nose up';
  const bars = scentBars(clue);
  return bars === 0 ? 'No scent' : bars <= 2 ? 'Trace scent' : bars === 3 ? 'Scent' : 'Strong scent';
}

export type InputKind = 'keyboard' | 'touch' | 'gamepad';

/** How to change places, in a few words, for the input in the player's hands. */
export function switchHint(input: InputKind): string {
  return input === 'gamepad' ? 'hold D-pad Left' : input === 'touch' ? 'tap Lead' : 'press Tab';
}

/** The refusal a patrol tool gives while Moxie is being played. The simulation says the first half itself. */
export function leadOnlyReason(input: InputKind): string {
  return `Switch to the Lead to do that: ${switchHint(input)}`;
}

// --- the controls, as the help lists them ------------------------------------

export type ControlRow = readonly [string, string];

export const SWITCH_KEY: ControlRow = ['Tab', 'Field view: change places between the Lead and Moxie. Whoever you leave carries on by themselves. On the map, in a menu, and once the focus is on a HUD button, Tab moves the focus as it always has; Esc hands the keys back to the game'];
export const SWITCH_TOUCH: ControlRow = ['Play as Moxie', 'At the foot of the Tools tray. Change places with Moxie. Lead, among her buttons, changes back'];
export const SWITCH_PAD: ControlRow = ['D-pad ← (hold)', 'Field: change places between the Lead and Moxie. A tap still inspects the previous guest. Also in the D-pad ↑ commands'];

export const MOXIE_KEYS: readonly ControlRow[] = [
  ['W A S D / arrows', 'Run. With the follow camera, up is away from the camera'],
  ['Shift (hold)', 'Sprint. It costs stamina'],
  ['Q (hold)', 'Nose down: slow, and she reads the scent under her. The meter shows what she has'],
  ['X', 'Jump'],
  ['E', 'Investigate where the scent is strong: she paws at the snow, and a real find becomes her alert'],
  ['B', 'Bark. Beside someone lying on the snow, or a guest in trouble, it tells the Lead'],
  ['Esc', 'Stop pawing; otherwise sit, or stand again'],
  ['Z / C', 'Turn the camera. It comes back behind her as she runs'],
  ['PgUp / PgDn, or ] / [', 'Tip the follow camera: up to look into the trees and up the slope, down to look over the snow round her. It stays where it is put'],
  ['− / =', 'Camera further out / closer in'],
  ['V', 'Camera: Follow, behind her, or Tactical, from above with north up'],
  ['M / Space', 'Operations map / pause, as for the Lead'],
  ['1 – 8, G, R, T', 'Patrol tools and group commands belong to the Lead. Pressed here they say so, and nothing is used'],
];

export const MOXIE_PAD: readonly ControlRow[] = [
  ['Left stick', 'Run. With the follow camera, up is away from the camera'],
  ['Right stick', 'Look around: turn the camera, and tip it up into the trees or down over the snow round her. The tilt stays where it is put'],
  ['D-pad ↓ / →', 'Hold: camera further out / closer in'],
  ['RT', 'Sprint while she runs. Standing or walking, nose down to smell'],
  ['LT', 'Nose down to read the scent, at any pace'],
  ['Run, A, then RT', 'In soft snow: a dive into the powder (as RT + A is)'],
  ['A in the air', 'A trick, picked by the stick. B: Barrel Roll'],
  ['A', 'Jump. With her nose down, Investigate'],
  ['X / Y', 'Investigate / Bark'],
  ['B', 'Stop pawing; otherwise sit, or stand again'],
  ['LB / RB / R3', 'Camera: Follow or Tactical'],
  ['D-pad ↑', 'Moxie commands, with the way back to the Lead'],
  ['View / Menu', 'Operations Map / Pause, as for the Lead'],
];

export const MOXIE_TOUCH: readonly ControlRow[] = [
  ['Stick, lower left', 'Run. With the follow camera, up is away from the camera'],
  ['Jump', 'The big button. With Nose on it reads Investigate, and while she paws, Stop'],
  ['Sprint', 'Hold to sprint. It costs stamina'],
  ['Nose', 'Tap to put her nose down and read the scent; tap again to lift it'],
  ['Bark', 'Tells the Lead about someone lying on the snow, or a guest in trouble'],
  ['Lead', 'Change places back to the Lead'],
];
