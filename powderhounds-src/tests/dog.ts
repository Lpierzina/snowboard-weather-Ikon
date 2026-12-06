// A scripted player for Moxie, for the Play as Moxie tests. It holds the dog's stick and presses her buttons through
// the same public surface a person uses: switchCharacter, characterSwitchBlock and setDogInput. Where it reads the
// hidden truth it says so: that is the test knowing where to walk her, never the simulation telling a view.

import type { DogInput } from '../src/sim/control';
import type { Vec } from '../src/sim/geometry';
import { dist } from '../src/sim/geometry';
import type { MissionSim } from '../src/sim/mission';
import { wayAround } from '../src/sim/obstacles';
import { MOXIE } from '../src/sim/search';
import type { MissionState } from '../src/sim/types';

/** The frame the browser steps the simulation at, and the one every scripted pilot in these tests uses. */
export const DT = 1 / 30;

export const DOG_GAITS = ['idle', 'walk', 'trot', 'run', 'sprint', 'bound', 'jump', 'climb', 'sniff', 'dig', 'bark', 'sit'] as const;

export type DogButton = 'jump' | 'investigate' | 'bark' | 'cancel';
export type DogHeld = Partial<Pick<DogInput, 'sprint' | 'focus'>>;

export const STILL: DogInput = { x: 0, y: 0 };

export const controlOf = (sim: MissionSim): MissionState['control'] => sim.state.control;
export const dogOf = (sim: MissionSim): MissionState['control']['moxie'] => sim.state.control.moxie;

/** Hand the controls to Moxie. Throws with the game's own reason when it will not. */
export function playMoxie(sim: MissionSim): void {
  if (sim.state.control.owner === 'moxie') return;
  const result = sim.switchCharacter();
  if (!result.ok) throw new Error(`could not switch to Moxie: ${result.reason}`);
  if (controlOf(sim).owner !== 'moxie') throw new Error('the switch said ok and Moxie is not the one being played');
}

/** Hand the controls back to the Lead. */
export function playLead(sim: MissionSim): void {
  if (sim.state.control.owner === 'lead') return;
  const result = sim.switchCharacter();
  if (!result.ok) throw new Error(`could not switch to the Lead: ${result.reason}`);
  if (controlOf(sim).owner !== 'lead') throw new Error('the switch said ok and the Lead is not the one being played');
}

/** Hold one input for a while, sent again every frame the way an input layer sends it. `each` runs after every frame. */
export function dogHold(sim: MissionSim, input: DogInput, seconds: number, each?: () => void): void {
  const frames = Math.ceil(seconds / DT);
  for (let i = 0; i < frames; i++) {
    sim.setDogInput(input);
    sim.step(DT);
    each?.();
  }
}

/** Press a button for one frame and let it go, with whatever else is held. A press is the edge, not the hold. */
export function dogTap(sim: MissionSim, button: DogButton, held: DogInput = STILL): void {
  sim.setDogInput({ ...held, [button]: false });
  sim.setDogInput({ ...held, [button]: true });
  sim.step(DT);
  sim.setDogInput({ ...held, [button]: false });
}

/** Let go of the stick and wait for her to come to a stand. */
export function dogSettle(sim: MissionSim, held: DogHeld = {}, maxSeconds = 4): boolean {
  const frames = Math.ceil(maxSeconds / DT);
  for (let i = 0; i < frames; i++) {
    if (dogOf(sim).speed < 1 && dogOf(sim).jumpHeight === 0) return true;
    sim.setDogInput({ ...STILL, ...held });
    sim.step(DT);
  }
  return dogOf(sim).speed < 1 && dogOf(sim).jumpHeight === 0;
}

export interface DogTrip {
  /** How close counts as there. */
  tolerance?: number;
  maxSeconds?: number;
  /** Nose down once she is within this of the target. Left out, she never sniffs on the way. */
  focusWithin?: number;
  sprint?: boolean;
  /** Stop early when this says so. */
  stop?: () => boolean;
  /** Runs after every frame. */
  each?: () => void;
}

/**
 * Take Moxie to a point the way a player does: stick toward it, round the trunks, easing off as she arrives. Where
 * a bank stops her she is given a jump at it, and where that does not carry it she goes round by one side and then
 * the other. Returns whether she got there.
 */
export function dogTo(sim: MissionSim, target: Vec, trip: DogTrip = {}): boolean {
  const tolerance = trip.tolerance ?? 10;
  const frames = Math.ceil((trip.maxSeconds ?? 90) / DT);
  const m = sim.state.moxie;
  let best = Infinity;
  let stalled = 0;
  let tries = 0;
  let detour: { point: Vec; frames: number } | null = null;
  let jump = false;
  for (let i = 0; i < frames; i++) {
    const gap = dist(m.pos, target);
    if (gap <= tolerance || trip.stop?.()) break;
    if (gap < best - 0.5) {
      best = gap;
      stalled = 0;
    } else stalled++;

    if (detour && (--detour.frames <= 0 || dist(m.pos, detour.point) < 8)) {
      detour = null;
      best = Infinity;
      stalled = 0;
    }
    jump = false;
    if (!detour && stalled >= 18) {
      stalled = 0;
      tries++;
      if (tries % 3 !== 0) jump = true;
      else {
        // Round by the side: left, right, then wider each time.
        const n = tries / 3;
        const side = n % 2 === 1 ? 1 : -1;
        const reach = 45 + 30 * Math.floor((n - 1) / 2);
        const to = { x: (target.x - m.pos.x) / (gap || 1), y: (target.y - m.pos.y) / (gap || 1) };
        detour = { point: { x: m.pos.x - to.y * side * reach - to.x * 12, y: m.pos.y + to.x * side * reach - to.y * 12 }, frames: Math.ceil(2.5 / DT) };
      }
    }

    const goal = detour ? detour.point : target;
    const aim = wayAround(m.pos, goal, MOXIE.girth);
    const dx = aim.x - m.pos.x;
    const dy = aim.y - m.pos.y;
    const d = Math.hypot(dx, dy) || 1;
    // A stick eased off on the way in, so she arrives at a walk and not past the mark.
    const push = detour ? 1 : Math.max(0.3, Math.min(1, dist(m.pos, target) / 55));
    const focus = !jump && !detour && trip.focusWithin !== undefined && gap <= trip.focusWithin;
    sim.setDogInput({ x: (dx / d) * push, y: (dy / d) * push, focus, sprint: !!trip.sprint && !focus, jump });
    sim.step(DT);
    trip.each?.();
  }
  sim.setDogInput(STILL);
  return dist(m.pos, target) <= tolerance;
}
