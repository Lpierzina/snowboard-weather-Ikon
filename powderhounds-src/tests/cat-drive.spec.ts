import { describe, expect, it } from 'vitest';
import type { App } from '../src/app/app';
import {
  CAT_STANDING, CatGauge, catCompassMove, catEngaged, catMotion, compassCatInput, padCatInput, sendCatInput, type SnowcatInput,
} from '../src/app/cat-drive';
import { actionLabel } from '../src/app/touch';
import { MissionSim } from '../src/sim/mission';
import { DEFAULT_SEED } from '../src/sim/scenario';
import type { Interaction, MissionState } from '../src/sim/types';
import { catDash } from '../src/ui/cat-panels';
import { catPadRows } from '../src/ui/gamepad-panels';

const REST = { x: 0, y: 0 };

describe("the snowcat's controls on a controller", () => {
  it('steers with the left stick, drives on the right trigger, brakes and backs up on the left one', () => {
    expect(padCatInput({ left: { x: -0.6, y: 0.9 }, rt: 0.75, lt: 0 })).toEqual({ steer: -0.6, throttle: 0.75, brake: 0 });
    expect(padCatInput({ left: REST, rt: 0, lt: 1 })).toEqual({ steer: 0, throttle: 0, brake: 1 });
    // The stick's forward and back are nothing to the machine: the triggers are its pedals.
    expect(catEngaged(padCatInput({ left: { x: 0, y: -1 }, rt: 0, lt: 0 }))).toBe(false);
  });

  it('keeps what it sends inside what the machine takes', () => {
    expect(padCatInput({ left: { x: 3, y: 0 }, rt: 2, lt: -1 })).toEqual({ steer: 1, throttle: 1, brake: 0 });
    expect(padCatInput({ left: { x: NaN, y: 0 }, rt: NaN, lt: NaN })).toEqual({ steer: 0, throttle: 0, brake: 0 });
  });
});

describe("the snowcat's controls on the keys and a thumbstick, from its own cameras", () => {
  it('reads up as the throttle, down as the brake and reverse, left and right as the steering', () => {
    expect(compassCatInput({ x: 0, y: -1 })).toEqual({ steer: 0, throttle: 1, brake: 0 });
    expect(compassCatInput({ x: 0, y: 1 })).toEqual({ steer: 0, throttle: 0, brake: 1 });
    expect(compassCatInput({ x: 1, y: -1 })).toEqual({ steer: 1, throttle: 1, brake: 0 });
    expect(compassCatInput({ x: -1, y: 0 })).toEqual({ steer: -1, throttle: 0, brake: 0 });
  });

  it('brakes on the brake key whatever else is held', () => {
    expect(compassCatInput({ x: 0, y: -1 }, true)).toEqual({ steer: 0, throttle: 1, brake: 1 });
    expect(compassCatInput(REST, true)).toEqual({ steer: 0, throttle: 0, brake: 1 });
  });

  it('asks nothing with nothing held, so a route being followed is left alone', () => {
    expect(catEngaged(null)).toBe(false);
    expect(catEngaged(compassCatInput(REST))).toBe(false);
    expect(catEngaged({ steer: 0.005, throttle: 0, brake: 0.004 })).toBe(false);
    expect(catEngaged({ steer: 0, throttle: 0, brake: 0.2 })).toBe(true);
    expect(catEngaged({ steer: -0.3, throttle: 0, brake: 0 })).toBe(true);
  });
});

describe('handing the controls to the rules', () => {
  it('gives the rules the input as it is, and null to hand the machine back', () => {
    const got: (SnowcatInput | null)[] = [];
    const sim = { setSnowcatInput(input: SnowcatInput | null) { got.push(input); } };
    expect(sendCatInput(sim, { steer: 0.4, throttle: 1, brake: 0 })).toBe(true);
    expect(sendCatInput(sim, null)).toBe(true);
    expect(sendCatInput(sim, { steer: -9, throttle: 9, brake: -9 })).toBe(true);
    expect(got).toEqual([{ steer: 0.4, throttle: 1, brake: 0 }, null, { steer: -1, throttle: 1, brake: 0 }]);
  });

  it('calls the setter as a method of the rules, not loose', () => {
    class Rules {
      last: SnowcatInput | null = null;
      setSnowcatInput(input: SnowcatInput | null): void { this.last = input; }
    }
    const sim = new Rules();
    sendCatInput(sim, { steer: 0, throttle: 0.5, brake: 0 });
    expect(sim.last).toEqual({ steer: 0, throttle: 0.5, brake: 0 });
  });

  it('says so where the rules keep no direct controls, and drives by direction instead', () => {
    expect(sendCatInput({}, { steer: 0, throttle: 1, brake: 0 })).toBe(false);
    const east = { x: 1, y: 0 };
    expect(catCompassMove({ steer: 0, throttle: 1, brake: 0 }, east)).toEqual({ x: 1, y: 0 });
    // A turn to the right is toward the south for a machine facing east: y runs down the map.
    const right = catCompassMove({ steer: 1, throttle: 1, brake: 0 }, east);
    expect(right.x).toBeGreaterThan(0);
    expect(right.y).toBeGreaterThan(0.5);
    const left = catCompassMove({ steer: -1, throttle: 0.5, brake: 0 }, { x: 0, y: 1 });
    expect(left.x).toBeGreaterThan(0);
    expect(Math.hypot(left.x, left.y)).toBeCloseTo(0.5);
    // No throttle, the brake down, or nobody at the controls: it stands.
    expect(catCompassMove({ steer: 1, throttle: 0, brake: 0 }, east)).toEqual(REST);
    expect(catCompassMove({ steer: 0, throttle: 1, brake: 1 }, east)).toEqual(REST);
    expect(catCompassMove(null, east)).toEqual(REST);
    expect(catCompassMove({ steer: 0, throttle: 1, brake: 0 }, REST)).toEqual(REST);
  });

  it('drives the real rules through whichever of the two they have', () => {
    const sim = new MissionSim(DEFAULT_SEED);
    const direct = typeof (sim as unknown as { setSnowcatInput?: unknown }).setSnowcatInput === 'function';
    expect(sendCatInput(sim, null)).toBe(direct);
    expect(sendCatInput(sim, { steer: 0, throttle: 0, brake: 0 })).toBe(direct);
    sendCatInput(sim, null);
  });
});

type CatState = Pick<MissionState, 'cat' | 'clock'>;

function state(x: number, shift: number, motion?: unknown, facing = { x: 1, y: 0 }): CatState {
  return { cat: { pos: { x, y: 0 }, facing, ...(motion === undefined ? {} : { motion }) }, clock: { shift } } as unknown as CatState;
}

describe("the snowcat's dash", () => {
  it('reads the speed and the direction the rules give, where they give one', () => {
    const gauge = new CatGauge();
    gauge.step(state(0, 0, { speed: 62, yawRate: 0.2, brake: 0 }));
    expect(gauge.speed).toBe(62);
    expect(gauge.gear).toBe('F');
    gauge.step(state(0, 0.016, { speed: -18, brake: 0.3 }));
    expect(gauge.gear).toBe('R');
    expect(gauge.brake).toBe(0.3);
    gauge.step(state(0, 0.032, { speed: 0.4, brake: 1 }));
    expect(gauge.gear).toBe('N');
    // Reverse shows once it is selected, before the machine has moved; and what it is held against is passed on.
    gauge.step(state(0, 0.048, { speed: 0, brake: 1, reverse: true, status: 'blocked', reason: 'Road closed' }));
    expect(gauge.gear).toBe('R');
    expect(gauge.blocked).toBe(true);
    expect(gauge.reason).toBe('Road closed');
    gauge.step(state(0, 0.064, { speed: 30, reverse: false, status: 'driving', reason: null }));
    expect(gauge.gear).toBe('F');
    expect(gauge.blocked).toBe(false);
    expect(catMotion(state(0, 0, { speed: 62, yawRate: 0.2, impact: 'hard', tracks: { left: 60, right: 64 }, status: 'driving', reason: null })))
      .toEqual({ speed: 62, yawRate: 0.2, tracks: { left: 60, right: 64 } });
    expect(catMotion(state(0, 0, { speed: 0, status: 'blocked', reason: 'Road closed', reverse: true, tracks: { left: 'x' } })))
      .toEqual({ speed: 0, blocked: true, reason: 'Road closed', reverse: true });
    expect(catMotion(state(0, 0))).toBeNull();
    expect(catMotion(state(0, 0, 'moving'))).toBeNull();
  });

  it('measures them from where the machine was, where the rules say nothing', () => {
    const gauge = new CatGauge();
    let x = 0;
    let t = 0;
    for (let i = 0; i < 90; i++) gauge.step(state((x += 80 / 60), (t += 1 / 60)));
    expect(gauge.speed).toBeCloseTo(80, 0);
    expect(gauge.gear).toBe('F');
    // Backing up: the machine still faces east and travels west.
    for (let i = 0; i < 90; i++) gauge.step(state((x -= 30 / 60), (t += 1 / 60)));
    expect(gauge.speed).toBeCloseTo(-30, 0);
    expect(gauge.gear).toBe('R');
    for (let i = 0; i < 90; i++) gauge.step(state(x, (t += 1 / 60)));
    expect(Math.abs(gauge.speed)).toBeLessThan(CAT_STANDING);
    expect(gauge.gear).toBe('N');
  });

  it('holds its reading through a pause and does not read a jump in place as speed', () => {
    const gauge = new CatGauge();
    let x = 0;
    let t = 0;
    for (let i = 0; i < 60; i++) gauge.step(state((x += 1), (t += 1 / 60)));
    const moving = gauge.speed;
    for (let i = 0; i < 30; i++) gauge.step(state(x, t));
    expect(gauge.speed).toBe(moving);
    gauge.step(state(x + 900, t + 1 / 60));
    expect(gauge.speed).toBe(0);
    gauge.reset();
    expect(gauge.gear).toBe('N');
  });

  it('says how fast, which way, and at most one thing more', () => {
    expect(catDash({ speed: 80, gear: 'F' })).toMatchObject({ speed: 36, gear: 'F', word: 'Forward', status: '', tone: 'plain' });
    expect(catDash({ speed: -30, gear: 'R', patient: true })).toMatchObject({ speed: 14, gear: 'R', word: 'Reverse', status: 'Patient aboard' });
    expect(catDash({ speed: 0, gear: 'N', brake: 1, patient: true })).toMatchObject({ speed: 0, word: 'Stopped', status: 'Brake held' });
    expect(catDash({ speed: 0, gear: 'N', brake: 1, blocked: true, patient: true })).toMatchObject({ status: 'Blocked', tone: 'warn' });
    expect(catDash({ speed: 0, gear: 'N', blocked: true, reason: 'Road closed' })).toMatchObject({ status: 'Blocked: Road closed', tone: 'warn' });
  });
});

const offer = (id: string, label: string): Interaction => ({ id, label, ok: true, reason: '' }) as unknown as Interaction;

describe('what the action button and the controller say at the snowcat', () => {
  const s = new MissionSim(DEFAULT_SEED).state;

  it('names taking the sticks and getting the machine going again', () => {
    expect(actionLabel(offer('drive-snowcat', 'Drive Evacuation Snowcat'), s)).toEqual({ title: 'Drive', note: 'Snowcat' });
    expect(actionLabel(offer('recover-snowcat', 'Recover Snowcat'), s)).toEqual({ title: 'Recover', note: 'Snowcat' });
    // Something the rules offer that has no name here yet still says what it is.
    expect(actionLabel(offer('tow-snowcat', 'Tow Snowcat'), s)).toEqual({ title: 'Tow Snowcat', note: '' });
    // The ones that were there are as they were.
    expect(actionLabel(offer('load-snowcat', 'Load'), s)).toEqual({ title: 'Load Patient', note: 'Snowcat' });
    expect(actionLabel(offer('deliver-snowcat', 'Unload'), s)).toEqual({ title: 'Unload', note: 'Aid Station' });
    expect(actionLabel(null, s)).toEqual({ title: 'No action', note: 'Nothing in reach' });
  });

  const pad = (shown: 'cab' | 'exterior' | null, action: Interaction | null): Record<string, string> =>
    Object.fromEntries(catPadRows({ sim: { state: s, currentInteraction: () => action }, catViewShown: shown } as unknown as App));

  it('lists the machine’s own controls, and names the camera a click of the right stick goes to', () => {
    const cab = pad('cab', null);
    expect(cab).toMatchObject({ LS: 'Steer', RT: 'Throttle', LT: 'Brake / Reverse', RS: 'Glance', R3: 'Outside', A: 'Interact', View: 'Map', Menu: 'Pause' });
    expect(cab['A/X']).toBeUndefined();
    expect(pad('exterior', null)).toMatchObject({ RS: 'Look', R3: 'Cab' });
    expect(pad(null, null)).toMatchObject({ R3: 'Camera' });
  });

  it('says what A will do here, and that X frees a machine that is held as well', () => {
    expect(pad('cab', offer('deliver-snowcat', 'Unload')).A).toBe('Unload');
    const held = pad('cab', offer('recover-snowcat', 'Recover Snowcat'));
    expect(held['A/X']).toBe('Recover');
    expect(held.A).toBeUndefined();
  });
});
