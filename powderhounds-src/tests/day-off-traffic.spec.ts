// The public on a day off: nobody until the Lead has had first chair and first tracks, then a bounded, staggered
// crowd on the lifts and lines the resort has open.

import { describe, expect, it } from 'vitest';
import { DayOffSim } from '../src/sim/day-off';
import { PUBLIC_TRAFFIC, lodgeDoor, trafficBound } from '../src/sim/day-off-traffic';
import type { Vec } from '../src/sim/geometry';
import { dist } from '../src/sim/geometry';
import { GUEST_COUNT } from '../src/sim/guests';
import { LIFT_IDS, LIFTS } from '../src/sim/lifts';
import { ITINERARIES, NODES, ZONES, inBuilding, walkable } from '../src/sim/resort';
import type { ZoneId } from '../src/sim/resort';

const MAIN = LIFTS['summit-express'];
const HOMEWARD = ITINERARIES[0];
const DT = 1 / 20;

type Each = (sim: DayOffSim) => void;

function until(sim: DayOffSim, condition: () => boolean, seconds: number, each?: Each): void {
  for (let i = 0; i < seconds / DT && !condition(); i++) {
    sim.step(DT);
    each?.(sim);
  }
  expect(condition(), `at ${JSON.stringify(sim.state.player.pos)} in ${sim.day.stage}`).toBe(true);
}

function wait(sim: DayOffSim, seconds: number, each?: Each): void {
  for (let i = 0; i < seconds / DT; i++) {
    sim.step(DT);
    each?.(sim);
  }
}

function chair(sim: DayOffSim, each?: Each): void {
  until(sim, () => sim.currentInteraction()?.ok === true, 20, each);
  expect(sim.interact().ok).toBe(true);
  until(sim, () => sim.day.stage === 'choose-line', 60, each);
}

function reach(sim: DayOffSim, target: Vec, range: number, seconds: number, each?: Each, orResult = false): void {
  expect(sim.setMoveTarget(target).ok).toBe(true);
  until(sim, () => {
    sim.strideToward(target);
    return dist(sim.state.player.pos, target) < range || (orResult && (sim.day.stage === 'run-complete' || sim.day.stage === 'finished'));
  }, seconds, each);
}

/** Homeward from the top, to a counted result. */
function descend(sim: DayOffSim, each?: Each): void {
  expect(sim.selectLine('homeward').ok).toBe(true);
  const previous = sim.day.results.length;
  for (const point of HOMEWARD.approach.slice(1)) {
    if (sim.day.results.length > previous) break;
    reach(sim, point, 30, 55, each, true);
  }
  expect(sim.day.results).toHaveLength(previous + 1);
}

/** Pull up in the loading area, so the next chair can be boarded. */
function toChair(sim: DayOffSim, each?: Each): void {
  reach(sim, MAIN.base, 60, 16, each);
  sim.setMoveTarget(null);
  sim.setBrake(true);
  until(sim, () => sim.currentInteraction()?.ok === true, 20, each);
  sim.setBrake(false);
}

function publicOnLifts(sim: DayOffSim): string[] {
  return LIFT_IDS.flatMap((id) => [...sim.state.lifts[id].queue, ...sim.state.lifts[id].passengers.map((p) => p.rider)])
    .filter((rider) => rider.startsWith('patrol:'));
}

/** Nobody but the Lead and Moxie: no riders drawn, queued, aboard or counted anywhere. */
const alone: Each = (sim) => {
  expect(sim.state.guests).toHaveLength(0);
  expect(publicOnLifts(sim)).toEqual([]);
  for (const id of Object.keys(ZONES) as ZoneId[]) expect(sim.state.zones[id].guestsInside).toBe(0);
};

/** A day that has had first chair and first tracks. */
function opened(): DayOffSim {
  const sim = new DayOffSim();
  chair(sim);
  descend(sim);
  return sim;
}

describe('Day Off public traffic', () => {
  it('keeps first chair, the wait at the top and the whole first descent to the Lead and Moxie', () => {
    const sim = new DayOffSim();
    alone(sim);
    wait(sim, 30, alone);
    chair(sim, alone);
    // However long the Lead looks at the view, the mountain stays empty.
    wait(sim, 90, alone);
    descend(sim, alone);
    expect(sim.day.results).toHaveLength(1);
    until(sim, () => sim.state.guests.length > 0, PUBLIC_TRAFFIC.opensAfter + 1);
  });

  it('ends first tracks when the Lead is back at the lodge, even with no counted run', () => {
    const sim = new DayOffSim();
    chair(sim, alone);
    // Down without choosing a line: nothing is recorded, but the first descent is over.
    sim.state.player.pos = { ...NODES.plaza };
    wait(sim, PUBLIC_TRAFFIC.opensAfter - 1, alone);
    expect(sim.day.results).toHaveLength(0);
    until(sim, () => sim.state.guests.length > 0, 2);
  });

  it('brings riders out of the lodge one at a time on a seeded, uneven schedule', () => {
    const sim = opened();
    const openedAt = sim.state.clock.shift;
    const out: number[] = [];
    wait(sim, 200, () => {
      if (sim.state.guests.length > out.length) {
        const g = sim.state.guests[out.length];
        expect(g.id).toBe(out.length);
        expect(g.state).toBe('waiting');
        expect(dist(g.pos, lodgeDoor(g.id))).toBeLessThan(5);
        expect(walkable(g.pos) && !inBuilding(g.pos, 6)).toBe(true);
        out.push(sim.state.clock.shift);
      }
      expect(sim.state.guests.length).toBeLessThanOrEqual(out.length);
    });
    expect(out).toHaveLength(trafficBound(1));
    expect(out[0] - openedAt).toBeGreaterThanOrEqual(PUBLIC_TRAFFIC.opensAfter - DT);
    expect(out[0] - openedAt).toBeLessThan(PUBLIC_TRAFFIC.opensAfter + 2 * DT);
    const gaps = out.slice(1).map((at, i) => at - out[i]);
    for (const gap of gaps) {
      expect(gap).toBeGreaterThanOrEqual(PUBLIC_TRAFFIC.gap[0]);
      expect(gap).toBeLessThanOrEqual(PUBLIC_TRAFFIC.gap[1] + DT);
    }
    expect(new Set(gaps.map((gap) => Math.round(gap))).size).toBeGreaterThan(1);
  });

  it('bounds the crowd by the Lead’s runs and never exceeds the roster', () => {
    expect(trafficBound(0)).toBe(PUBLIC_TRAFFIC.opening);
    expect(trafficBound(1)).toBe(PUBLIC_TRAFFIC.opening + PUBLIC_TRAFFIC.perRun);
    expect(trafficBound(40)).toBe(GUEST_COUNT);
    const sim = opened();
    const bounded: Each = () => expect(sim.state.guests.length).toBeLessThanOrEqual(trafficBound(sim.day.results.length));
    // Standing at the lodge all morning does not fill the mountain.
    wait(sim, 240, bounded);
    expect(sim.state.guests).toHaveLength(trafficBound(1));
    for (let run = 2; run <= 3; run++) {
      toChair(sim, bounded);
      chair(sim, bounded);
      descend(sim, bounded);
      wait(sim, 80, bounded);
      expect(sim.state.guests).toHaveLength(trafficBound(run));
    }
  });

  it('keeps the public lapping on its own clock while the Lead stands still', () => {
    const sim = opened();
    const boarded: number[] = [];
    let aboard = new Set<string>();
    const laps = (): number[] => (sim as unknown as { guestBrains: { laps: number }[] }).guestBrains.map((b) => b.laps);
    wait(sim, 300, () => {
      const now = new Set(sim.state.lifts[MAIN.id].passengers.map((p) => p.rider));
      for (const rider of now) if (!aboard.has(rider)) boarded.push(sim.state.clock.shift);
      aboard = now;
    });
    expect(sim.day.results).toHaveLength(1);
    expect(laps().slice(0, trafficBound(1)).every((n) => n >= 2)).toBe(true);
    expect(new Set(laps().slice(0, trafficBound(1))).size).toBeGreaterThan(1);
    // Chairs leave when riders reach them, not on a shared beat.
    const chairs = [...new Set(boarded)];
    const beats = new Set(chairs.slice(1).map((at, i) => Math.round((at - chairs[i]) * 10)));
    expect(beats.size).toBeGreaterThan(chairs.length / 3);
  });

  it('replays the same traffic from the same play', () => {
    const play = (): unknown => {
      const sim = opened();
      wait(sim, 150);
      return JSON.parse(JSON.stringify(sim.state.guests));
    };
    const first = play();
    expect((first as unknown[]).length).toBe(trafficBound(1));
    expect(play()).toEqual(first);
  });
});
