// The hands on Moxie, with no browser: what the keys, the controller and the thumbs ask of her, how a stick is read
// against the follow camera, the hold that changes places, and what the controller plays for it all.

import { describe, expect, it } from 'vitest';
import {
  ChaseFrame, DOG_HELD_KEYS, DOG_KEYS, DogPadReader, HoldSwitch, MOXIE_KEYS, MOXIE_PAD, MOXIE_TOUCH, NORTH, SCENT_BARS, SWITCH_HOLD,
  dogIdle, dogInput, keyDogIntent, leadOnlyReason, scentBars, switchHint, toWorld, touchDogIntent, withTaps,
} from '../src/app/character';
import type { DogPad } from '../src/app/character';
import { XB } from '../src/app/gamepad';
import type { HapticCue, HapticSink } from '../src/app/haptic-events';
import { SimHaptics } from '../src/app/haptic-events';
import { HAPTIC_PATTERNS } from '../src/app/haptic-patterns';
import type { PlayOptions, PlayResult } from '../src/app/haptics';
import { newControlOwnership } from '../src/sim/control';
import { MissionSim } from '../src/sim/mission';
import { DEFAULT_SEED } from '../src/sim/scenario';
import type { MissionState, SimEvent } from '../src/sim/types';

const pad = (over: Partial<Omit<DogPad, 'down'>> & { held?: number[] } = {}): DogPad => ({
  left: over.left ?? { x: 0, y: 0 },
  right: over.right ?? { x: 0, y: 0 },
  lt: over.lt ?? 0,
  rt: over.rt ?? 0,
  down: (button) => (over.held ?? []).includes(button),
});
const SETTINGS = { cameraSensitivity: 1, invertY: false };

describe('changing places with a held D-pad Left', () => {
  it('leaves a tap to the guest inspector and fires once for a hold', () => {
    const hold = new HoldSwitch();
    for (let t = 0; t < 0.11; t += 1 / 60) expect(hold.update(true, 1 / 60)).toBe(false);
    expect(hold.progress).toBeGreaterThan(0);
    expect(hold.update(false, 1 / 60)).toBe(false);
    expect(hold.progress).toBe(0);

    let fired = 0;
    for (let t = 0; t < 2; t += 1 / 60) if (hold.update(true, 1 / 60)) fired++;
    expect(fired).toBe(1);
    expect(hold.progress).toBe(0);
    hold.update(false, 1 / 60);
    for (let t = 0; t < SWITCH_HOLD + 0.05; t += 1 / 60) if (hold.update(true, 1 / 60)) fired++;
    expect(fired).toBe(2);
  });

  it('is short enough to mean it and long enough not to be a tap', () => {
    expect(SWITCH_HOLD).toBeGreaterThanOrEqual(0.3);
    expect(SWITCH_HOLD).toBeLessThanOrEqual(0.7);
  });
});

describe('the controller, as Moxie', () => {
  it('puts movement on the left stick, the camera on the right, and sprint and focus on the triggers', () => {
    const intent = new DogPadReader().read(pad({ left: { x: 0.5, y: -1 }, right: { x: 0.6, y: -0.4 }, rt: 0.9, lt: 0.1 }), SETTINGS);
    // The right stick looks around: across turns the camera, pushed away tips it up. It no longer brings it in and out.
    expect(intent).toMatchObject({ move: { x: 0.5, y: -1 }, sprint: true, focus: false, orbit: 0.6, tilt: -0.4, zoom: 0 });
    expect(new DogPadReader().read(pad({ lt: 0.8 }), SETTINGS)).toMatchObject({ sprint: false, focus: true });
  });

  it('RT is her nose with the stick at rest or only leaned, and her sprint once it is pushed to run', () => {
    expect(new DogPadReader().read(pad({ rt: 0.9 }), SETTINGS)).toMatchObject({ sprint: false, focus: true });
    expect(new DogPadReader().read(pad({ left: { x: 0.3, y: 0.2 }, rt: 0.9 }), SETTINGS)).toMatchObject({ sprint: false, focus: true });
    expect(new DogPadReader().read(pad({ left: { x: 0, y: -0.8 }, rt: 0.9 }), SETTINGS)).toMatchObject({ sprint: true, focus: false });
    // A with her nose down that way investigates, as it does under LT.
    expect(new DogPadReader().read(pad({ rt: 0.9, held: [XB.a] }), SETTINGS)).toMatchObject({ jump: false, investigate: true });
  });

  it('scales and inverts the camera stick by the gamepad settings, and never past full', () => {
    const read = (s: typeof SETTINGS) => new DogPadReader().read(pad({ right: { x: 0.8, y: 0.5 } }), s);
    expect(read({ cameraSensitivity: 2, invertY: false })).toMatchObject({ orbit: 1, tilt: 1 });
    expect(read({ cameraSensitivity: 0.5, invertY: true })).toMatchObject({ orbit: 0.4, tilt: -0.25 });
  });

  it('lets the camera out with a held D-pad Down and brings it in with D-pad Right', () => {
    const read = (held: number[]) => new DogPadReader().read(pad({ held }), SETTINGS);
    expect(read([XB.down])).toMatchObject({ zoom: 1, tilt: 0, orbit: 0 });
    expect(read([XB.right])).toMatchObject({ zoom: -1 });
    expect(read([XB.down, XB.right])).toMatchObject({ zoom: 0 });
    // D-pad Up is her commands and a held D-pad Left changes places: neither moves the camera.
    expect(read([XB.up, XB.left])).toMatchObject({ zoom: 0, tilt: 0 });
  });

  it('gives X investigate, Y bark and B cancel, with A as the jump', () => {
    const reader = new DogPadReader();
    expect(reader.read(pad({ held: [XB.a] }), SETTINGS)).toMatchObject({ jump: true, investigate: false });
    expect(reader.read(pad({ held: [XB.x] }), SETTINGS)).toMatchObject({ jump: false, investigate: true });
    expect(reader.read(pad({ held: [XB.y] }), SETTINGS)).toMatchObject({ bark: true, cancel: false });
    expect(reader.read(pad({ held: [XB.b] }), SETTINGS)).toMatchObject({ bark: false, cancel: true });
  });

  it('makes A the context action while her nose is down, settled when it is pressed', () => {
    const reader = new DogPadReader();
    expect(reader.read(pad({ lt: 1, held: [XB.a] }), SETTINGS)).toMatchObject({ jump: false, investigate: true });
    // Letting the trigger go under a held A does not turn the press into a jump.
    expect(reader.read(pad({ held: [XB.a] }), SETTINGS)).toMatchObject({ jump: false, investigate: true });
    reader.read(pad(), SETTINGS);
    expect(reader.read(pad({ held: [XB.a] }), SETTINGS)).toMatchObject({ jump: true, investigate: false });
    // Nor does pulling it under a held jump start an investigation.
    expect(reader.read(pad({ lt: 1, held: [XB.a] }), SETTINGS)).toMatchObject({ jump: true, investigate: false });
  });

  it('forgets a held A when the hands come off her', () => {
    const reader = new DogPadReader();
    reader.read(pad({ lt: 1, held: [XB.a] }), SETTINGS);
    reader.reset();
    expect(reader.read(pad({ held: [XB.a] }), SETTINGS)).toMatchObject({ jump: true, investigate: false });
  });
});

describe('the keyboard and the thumbs, as Moxie', () => {
  it('reads her held keys, and none of them is one both characters share', () => {
    const keys = new Set(['ShiftLeft', 'KeyQ', 'KeyX', 'KeyE', 'KeyB', 'KeyC', 'Minus']);
    expect(keyDogIntent(keys, { x: 0, y: -1 })).toEqual({
      move: { x: 0, y: -1 }, sprint: true, focus: true, jump: true, investigate: true, bark: true, cancel: false, orbit: 1, zoom: 1, tilt: 0,
    });
    expect(keyDogIntent(new Set(['KeyZ', 'Equal']), { x: 0, y: 0 })).toMatchObject({ orbit: -1, zoom: -1 });
    // Page Up and ] look up; Page Down and [ look down on her from higher. Both at once is neither.
    expect(keyDogIntent(new Set(['PageUp']), { x: 0, y: 0 })).toMatchObject({ tilt: -1 });
    expect(keyDogIntent(new Set(['BracketRight']), { x: 0, y: 0 })).toMatchObject({ tilt: -1 });
    expect(keyDogIntent(new Set(['PageDown']), { x: 0, y: 0 })).toMatchObject({ tilt: 1 });
    expect(keyDogIntent(new Set(['BracketLeft']), { x: 0, y: 0 })).toMatchObject({ tilt: 1 });
    expect(keyDogIntent(new Set(['PageUp', 'PageDown']), { x: 0, y: 0 })).toMatchObject({ tilt: 0 });
    expect(keyDogIntent(new Set(), { x: 0, y: 0 })).toEqual(dogIdle());
    for (const shared of ['Tab', 'Space', 'KeyM', 'Escape', 'KeyW', 'KeyA', 'KeyS', 'KeyD', 'KeyV', 'KeyH', 'KeyP'])
      expect(DOG_HELD_KEYS.has(shared), shared).toBe(false);
    expect(new Set(Object.values(DOG_KEYS).flat()).size).toBe(Object.values(DOG_KEYS).flat().length);
  });

  it('adds a thumb press to whatever is held, for the frame it is pressed', () => {
    const held = touchDogIntent({ x: 0.3, y: 0.4 }, { sprint: true, focus: false });
    expect(held).toMatchObject({ move: { x: 0.3, y: 0.4 }, sprint: true, focus: false, jump: false, bark: false });
    expect(withTaps(held, { bark: true })).toMatchObject({ sprint: true, bark: true, jump: false });
    expect(withTaps(held, {})).toEqual(held);
    expect(held.bark).toBe(false);
  });
});

describe('the stick against the camera', () => {
  it('is the map itself when the camera faces north, as the Lead has always been driven', () => {
    expect(toWorld({ x: 0.3, y: -0.8 }, NORTH)).toEqual({ x: 0.3, y: -0.8 });
    expect(dogInput({ ...dogIdle(), move: { x: 1, y: 0 }, sprint: true }, NORTH)).toMatchObject({ x: 1, y: 0, sprint: true, jump: false });
  });

  it('runs her away from the camera on stick up, and to its right on stick right', () => {
    for (const facing of [NORTH + 1e-9, 0, Math.PI / 2, Math.PI, 0.7, -2.1]) {
      const up = toWorld({ x: 0, y: -1 }, facing);
      expect(up.x).toBeCloseTo(Math.cos(facing), 6);
      expect(up.y).toBeCloseTo(Math.sin(facing), 6);
      const right = toWorld({ x: 1, y: 0 }, facing);
      expect(right.x).toBeCloseTo(Math.cos(facing + Math.PI / 2), 6);
      expect(right.y).toBeCloseTo(Math.sin(facing + Math.PI / 2), 6);
    }
  });

  it('keeps the length of the push, so a half stick is still a walk', () => {
    const v = toWorld({ x: 0.3, y: -0.4 }, 1.9);
    expect(Math.hypot(v.x, v.y)).toBeCloseTo(0.5, 6);
  });

  it('starts behind her and comes round as she runs, not the instant she turns', () => {
    const control = newControlOwnership();
    const chase = new ChaseFrame();
    control.moxie.heading = 0.4;
    control.moxie.speed = 80;
    expect(chase.update(control, 1 / 60)).toBeCloseTo(0.4, 6);
    control.moxie.heading = 1.6;
    const first = chase.update(control, 1 / 60);
    expect(first).toBeGreaterThan(0.4);
    expect(first).toBeLessThan(0.6);
    let facing = first;
    for (let i = 0; i < 240; i++) facing = chase.update(control, 1 / 60);
    expect(facing).toBeCloseTo(1.6, 2);
  });

  it('adds the orbit the simulation keeps, and is slow to swing when she runs at the lens', () => {
    const control = newControlOwnership();
    const chase = new ChaseFrame();
    control.moxie.heading = 0;
    control.moxie.speed = 80;
    control.moxie.cameraYaw = 0.5;
    expect(chase.update(control, 1 / 60)).toBeCloseTo(0.5, 6);

    control.moxie.cameraYaw = 0;
    const side = new ChaseFrame();
    side.update(control, 1 / 60);
    const back = new ChaseFrame();
    back.update(control, 1 / 60);
    control.moxie.heading = 1.5;
    const turned = Math.abs(side.update(control, 0.1));
    control.moxie.heading = 3.1;
    const reversed = Math.abs(back.update(control, 0.1));
    expect(reversed).toBeLessThan(turned);
  });

  it('starts again from behind her after a reset', () => {
    const control = newControlOwnership();
    const chase = new ChaseFrame();
    control.moxie.heading = 0;
    chase.update(control, 1 / 60);
    control.moxie.heading = 2;
    chase.reset();
    expect(chase.update(control, 1 / 60)).toBeCloseTo(2, 6);
  });
});

describe('what the HUD says', () => {
  it('fills the scent meter from nothing to all of it', () => {
    expect(scentBars(0)).toBe(0);
    expect(scentBars(0.01)).toBe(1);
    expect(scentBars(0.5)).toBe(Math.ceil(0.5 * SCENT_BARS));
    expect(scentBars(1)).toBe(SCENT_BARS);
    expect(scentBars(7)).toBe(SCENT_BARS);
    expect(scentBars(Number.NaN)).toBe(0);
  });

  it('names the way back to the Lead for the hands in use', () => {
    expect(switchHint('keyboard')).toMatch(/Tab/);
    expect(switchHint('gamepad')).toMatch(/D-pad Left/);
    for (const input of ['keyboard', 'gamepad', 'touch'] as const) expect(leadOnlyReason(input)).toContain(switchHint(input));
  });

  it('documents every control once for each way of playing', () => {
    for (const rows of [MOXIE_KEYS, MOXIE_PAD, MOXIE_TOUCH]) {
      expect(rows.length).toBeGreaterThan(4);
      expect(new Set(rows.map(([name]) => name)).size).toBe(rows.length);
      for (const [name, what] of rows) expect(name.length && what.length).toBeGreaterThan(0);
    }
    const padText = MOXIE_PAD.map((row) => row.join(' ')).join(' ');
    for (const control of ['Left stick', 'Right stick', 'RT', 'LT', 'A', 'X', 'Y', 'B', 'LB / RB', 'View', 'Menu']) expect(padText).toContain(control);
  });
});

// ---------------------------------------------------------------------------
// What the controller plays
// ---------------------------------------------------------------------------

class Sink implements HapticSink {
  plays: { id: string; options?: PlayOptions }[] = [];
  play(id: string, options?: PlayOptions): PlayResult {
    this.plays.push({ id, options });
    return { ok: true, voice: this.plays.length };
  }
  cancelPattern(): number {
    return 0;
  }
}

const event = (e: Record<string, unknown>): SimEvent => e as unknown as SimEvent;

function rig(owner: 'lead' | 'moxie' = 'lead'): { state: MissionState; haptics: SimHaptics; sink: Sink; frame: () => HapticCue[] } {
  const state = new MissionSim(DEFAULT_SEED).state;
  state.phase = 'storm';
  state.control.owner = owner;
  const sink = new Sink();
  const haptics = new SimHaptics(sink);
  haptics.observe(state);
  return { state, haptics, sink, frame: () => haptics.observe(state) };
}
const ids = (cues: HapticCue[]): string[] => cues.map((c) => c.pattern);

describe('haptics while the characters change places', () => {
  it('plays a different switch for each direction, once, from the state', () => {
    const { state, frame } = rig();
    expect(ids(frame())).not.toContain('switch-to-moxie');
    state.control.owner = 'moxie';
    expect(frame()).toContainEqual(expect.objectContaining({ pattern: 'switch-to-moxie', source: 'state' }));
    expect(ids(frame())).not.toContain('switch-to-moxie');
    state.control.owner = 'lead';
    expect(frame()).toContainEqual(expect.objectContaining({ pattern: 'switch-to-lead', source: 'state' }));
  });

  it('says nothing about a shift that starts with the Lead, or is loaded with Moxie already played', () => {
    expect(ids(rig('lead').frame())).toEqual([]);
    expect(ids(rig('moxie').frame())).toEqual([]);
  });

  it('feels the jump when she leaves the snow, and only while she is played', () => {
    const { state, frame } = rig('moxie');
    state.control.moxie.jumpHeight = 0.3;
    expect(ids(frame())).toEqual(['dog-jump']);
    state.control.moxie.jumpHeight = 0.9;
    expect(ids(frame())).toEqual([]);
    state.control.moxie.jumpHeight = 0;
    expect(ids(frame())).toEqual([]);

    const lead = rig('lead');
    lead.state.control.moxie.jumpHeight = 0.5;
    expect(ids(lead.frame())).toEqual([]);
  });

  it('feels her paws, her landing and the scent through the events of her own movement', () => {
    const { state, haptics, frame, sink } = rig('moxie');
    state.control.moxie.clue = 1;
    for (const cue of ['bound', 'land', 'scent', 'guest']) haptics.handleEvent(event({ kind: 'moxie-motion', cue }), state);
    expect(ids(frame())).toEqual(['dog-bound', 'dog-land', 'moxie-scent', 'moxie-find']);
    const scent = sink.plays.find((p) => p.id === 'moxie-scent');
    expect(scent?.options?.gain).toBeCloseTo(1, 6);

    sink.plays.length = 0;
    state.control.moxie.clue = 0;
    haptics.handleEvent(event({ kind: 'moxie-motion', cue: 'scent' }), state);
    const faint = sink.plays.find((p) => p.id === 'moxie-scent')?.options?.gain ?? 1;
    expect(faint).toBeLessThan(0.5);
    expect(faint).toBeGreaterThan(0);
  });

  it('feels her bark and her digging in the hand only when she is the one being played', () => {
    const played = rig('moxie');
    played.haptics.handleEvent(event({ kind: 'moxie', cue: 'bark' }), played.state);
    played.haptics.handleEvent(event({ kind: 'moxie', cue: 'dig' }), played.state);
    expect(ids(played.frame())).toEqual(['dog-bark', 'dog-dig']);

    const watched = rig('lead');
    watched.haptics.handleEvent(event({ kind: 'moxie', cue: 'bark' }), watched.state);
    watched.haptics.handleEvent(event({ kind: 'moxie', cue: 'dig' }), watched.state);
    expect(ids(watched.frame())).toEqual([]);
  });

  it('keeps the Lead’s board out of the hand while Moxie is played', () => {
    const { state, haptics, frame } = rig('moxie');
    haptics.handleEvent(event({ kind: 'ride', cue: 'land', strength: 1 }), state);
    haptics.handleEvent(event({ kind: 'ride', cue: 'wipeout', strength: 1 }), state);
    expect(ids(frame())).toEqual([]);
  });

  it('feels a refusal, from the input and not from the rules', () => {
    const { haptics, frame } = rig('moxie');
    haptics.input('control-denied');
    expect(frame()).toEqual([expect.objectContaining({ pattern: 'control-denied', source: 'input' })]);
  });

  it('ranks her own movement under what she finds, and both under a switch, a refusal and any alarm', () => {
    const p = (id: keyof typeof HAPTIC_PATTERNS): number => HAPTIC_PATTERNS[id].priority;
    for (const id of ['dog-bound', 'dog-jump', 'dog-land', 'dog-dig', 'dog-bark'] as const) {
      expect(p(id), id).toBeLessThan(p('moxie-scent'));
      expect(p(id), id).toBeLessThan(p('moxie-find'));
    }
    expect(p('moxie-scent')).toBeLessThan(p('moxie-find'));
    for (const id of ['switch-to-moxie', 'switch-to-lead', 'control-denied'] as const) {
      expect(p('moxie-scent'), id).toBeLessThan(p(id));
      expect(p(id), id).toBeLessThan(p('avalanche-active'));
    }
    expect(p('dog-bound')).toBeLessThan(p('dog-land'));
  });
});
