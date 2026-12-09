// A day off played through its public command surface, with the two seams a test may hold: the weather and the
// room a rescue asks the public for.

import { expect } from 'vitest';
import { DayOffSim } from '../src/sim/day-off';
import type { PublicTraffic, TrafficClearance, TrafficReport } from '../src/sim/day-off-traffic';
import type { Vec } from '../src/sim/geometry';
import { dist } from '../src/sim/geometry';
import type { GuestBrain } from '../src/sim/guests';
import { patrolRider } from '../src/sim/guests';
import { LIFT_IDS, LIFTS } from '../src/sim/lifts';
import type { LiftNetwork } from '../src/sim/lifts';
import { ITINERARIES } from '../src/sim/resort';
import type { GuestState, Weather } from '../src/sim/types';

export const DT = 1 / 20;
export const MAIN = LIFTS['summit-express'];
export const HOMEWARD = ITINERARIES[0];

/** A day off whose rescue hook is the test's to set. Left null, it is the day every player gets. */
export class Day extends DayOffSim {
  clearance: TrafficClearance | null = null;

  protected override trafficClearance(): TrafficClearance | null {
    return this.clearance;
  }

  get brains(): GuestBrain[] {
    return this.guestBrains;
  }

  get network(): LiftNetwork {
    return this.liftNetwork;
  }

  get report(): TrafficReport {
    return (this as unknown as { traffic: PublicTraffic }).traffic.report;
  }

  /** Hold the weather where it is, changed as given, in place of the day's forecast. */
  holdWeather(change: Partial<Weather> = {}): void {
    const weather = { ...this.state.weather, ...change };
    (this as unknown as { changingWeather: { sample(): Weather } }).changingWeather = { sample: () => ({ ...weather }) };
  }

  aboard(g: GuestState): boolean {
    return !!this.liftNetwork.locate(patrolRider(g.id))?.passenger;
  }

  /** Riders standing or riding on the snow: not in the lodge and not on a lift. */
  get onSnow(): GuestState[] {
    return this.state.guests.filter((g) => g.state !== 'away' && !this.aboard(g));
  }
}

export type Each = (sim: Day) => void;

export function until(sim: Day, condition: () => boolean, seconds: number, each?: Each): void {
  for (let i = 0; i < seconds / DT && !condition(); i++) {
    sim.step(DT);
    each?.(sim);
  }
  expect(condition(), `at ${JSON.stringify(sim.state.player.pos)} in ${sim.day.stage}`).toBe(true);
}

export function wait(sim: Day, seconds: number, each?: Each): void {
  for (let i = 0; i < seconds / DT; i++) {
    sim.step(DT);
    each?.(sim);
  }
}

export function chair(sim: Day, each?: Each): void {
  until(sim, () => sim.currentInteraction()?.ok === true, 30, each);
  expect(sim.interact().ok).toBe(true);
  until(sim, () => sim.day.stage === 'choose-line', 60, each);
}

export function reach(sim: Day, target: Vec, range: number, seconds: number, each?: Each, orResult = false): void {
  expect(sim.setMoveTarget(target).ok).toBe(true);
  until(sim, () => {
    sim.strideToward(target);
    return dist(sim.state.player.pos, target) < range || (orResult && (sim.day.stage === 'run-complete' || sim.day.stage === 'finished'));
  }, seconds, each);
}

/** Homeward from the top, to a counted result. */
export function descend(sim: Day, each?: Each): void {
  expect(sim.selectLine('homeward').ok).toBe(true);
  const previous = sim.day.results.length;
  for (const point of HOMEWARD.approach.slice(1)) {
    if (sim.day.results.length > previous) break;
    reach(sim, point, 30, 55, each, true);
  }
  expect(sim.day.results).toHaveLength(previous + 1);
}

/** Pull up in the loading area, so the next chair can be boarded. */
export function toChair(sim: Day, each?: Each): void {
  reach(sim, MAIN.base, 60, 16, each);
  sim.setMoveTarget(null);
  sim.setBrake(true);
  until(sim, () => sim.currentInteraction()?.ok === true, 30, each);
  sim.setBrake(false);
}

/** From the top, part way down Homeward, and stop there. */
export function parkOnHomeward(sim: Day): void {
  expect(sim.selectLine('homeward').ok).toBe(true);
  reach(sim, HOMEWARD.approach[2], 30, 55);
  sim.setMoveTarget(null);
  sim.setBrake(true);
  wait(sim, 5);
}

export function publicOnLifts(sim: Day): string[] {
  return LIFT_IDS.flatMap((id) => [...sim.state.lifts[id].queue, ...sim.state.lifts[id].passengers.map((p) => p.rider)])
    .filter((rider) => rider.startsWith('patrol:'));
}

export function publicAboard(sim: Day): string[] {
  return LIFT_IDS.flatMap((id) => sim.state.lifts[id].passengers.map((p) => p.rider)).filter((rider) => rider.startsWith('patrol:'));
}

/** A day that has had first chair and first tracks: under the sky it opened with, unless it keeps its forecast. */
export function opened(forecast = false): Day {
  const sim = new Day();
  if (!forecast) sim.holdWeather();
  chair(sim);
  descend(sim);
  return sim;
}

/** A day with this many of the Lead's runs behind it and every rider those runs allow out on the mountain. */
export function busy(runs: number): Day {
  const sim = opened();
  for (let run = 1; run < runs; run++) {
    toChair(sim);
    chair(sim);
    descend(sim);
  }
  until(sim, () => sim.report.out === sim.report.bound && sim.report.inside === 0, 500);
  return sim;
}
