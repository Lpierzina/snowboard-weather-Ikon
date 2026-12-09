import { describe, expect, it } from 'vitest';
import { DAY_OFF_LIMIT, DayOffSim } from '../src/sim/day-off';
import { dist, normalize, sub } from '../src/sim/geometry';
import { findLiftRider, LIFTS } from '../src/sim/lifts';
import { ITINERARIES, NODES, zoneAt } from '../src/sim/resort';
import { createScenario, FIRST_TRACKS_SEED, scenarioKind, SCENARIOS } from '../src/sim/scenario';
import { TourWeather } from '../src/sim/weather';
import type { Vec } from '../src/sim/geometry';

const MAIN = LIFTS['summit-express'];
const HOMEWARD = ITINERARIES[0];
const DT = 1 / 20;

function until(sim: DayOffSim, condition: () => boolean, seconds: number): void {
  for (let i = 0; i < seconds / DT && !condition(); i++) sim.step(DT);
  expect(condition(), `at ${JSON.stringify(sim.state.player.pos)} in ${sim.day.stage}`).toBe(true);
}

function chair(sim: DayOffSim): void {
  const action = sim.currentInteraction();
  expect(action, action?.reason).toMatchObject({ id: 'board-lift', ok: true });
  expect(sim.interact().ok).toBe(true);
  until(sim, () => sim.day.stage === 'choose-line', 40);
}

function reach(sim: DayOffSim, target: Vec, range: number, seconds: number, finishAccepted = false): void {
  expect(sim.setMoveTarget(target).ok).toBe(true);
  until(sim, () => {
    sim.strideToward(target);
    return dist(sim.state.player.pos, target) < range || (finishAccepted && (sim.day.stage === 'run-complete' || sim.day.stage === 'finished'));
  }, seconds);
}

function lap(sim: DayOffSim): void {
  expect(sim.selectLine('homeward').ok).toBe(true);
  const previous = sim.day.results.length;
  for (const point of HOMEWARD.approach.slice(1)) {
    if (sim.day.results.length > previous) break;
    reach(sim, point, 30, 55, true);
  }
  expect(sim.day.results).toHaveLength(previous + 1);
}

describe('Day Off & First Tracks', () => {
  it('registers First Tracks, spawns both characters by a ready lift and starts without patrol work', () => {
    expect(SCENARIOS[4]).toMatchObject({ seed: FIRST_TRACKS_SEED, kind: 'day-off' });
    expect(scenarioKind(FIRST_TRACKS_SEED)).toBe('day-off');
    expect(createScenario(FIRST_TRACKS_SEED).name).toBe('Day Off & First Tracks');
    const sim = new DayOffSim();
    expect(sim.state.phase).toBe('day-off');
    expect(dist(sim.state.player.pos, MAIN.base)).toBeLessThan(60);
    expect(dist(sim.state.moxie.pos, sim.state.player.pos)).toBeLessThan(60);
    expect(sim.state.lifts[MAIN.id].status).toBe('ready');
    expect(sim.state.tour).toBeNull();
    expect(sim.state.incident).toBeNull();
    expect(sim.abilities()).toEqual([]);
    expect(sim.state.zones.hourglass.status).toBe('closed');
  });

  it('uses the lift and shuttle, prevents double boarding, and keeps the mountain empty until first tracks are made', () => {
    const sim = new DayOffSim();
    expect(sim.interact().ok).toBe(true);
    expect(sim.interact().ok).toBe(false);
    until(sim, () => !!findLiftRider(sim.state.lifts, 'lead')?.passenger, 5);
    expect(sim.state.moxie).toMatchObject({ aboard: true, shuttle: true });
    expect(sim.switchCharacter().ok).toBe(false);
    expect(sim.finishDay().ok).toBe(false);
    expect(sim.state.guests).toHaveLength(0);
    until(sim, () => sim.day.stage === 'choose-line', 40);
    expect(dist(sim.state.moxie.pos, sim.state.player.pos)).toBeLessThan(70);
    expect(dist(sim.state.player.pos, MAIN.top)).toBeLessThan(30);
    expect(sim.state.moxie).toMatchObject({ aboard: false, shuttle: false });
    expect(sim.state.guests).toHaveLength(0);
    expect(sim.day.results).toHaveLength(0);
    // The reunion no longer opens the resort: first tracks come first.
    for (let i = 0; i < 30 / DT; i++) sim.step(DT);
    expect(sim.state.guests).toHaveLength(0);
    lap(sim);
    until(sim, () => sim.state.lifts[MAIN.id].passengers.some((p) => p.rider.startsWith('patrol:')), 20);
    expect(sim.state.guests.length).toBeLessThanOrEqual(3);
    expect(sim.day.results).toHaveLength(1);
  });

  it('keeps Lead safely parked while a playable Moxie jumps, and refuses a closed route', () => {
    const sim = new DayOffSim();
    chair(sim);
    sim.state.zones['north-bowl'].status = 'needs-recheck';
    expect(sim.selectLine('north-bowl')).toEqual({ ok: false, reason: 'North Bowl needs recheck' });
    expect(sim.selectLine('homeward').ok).toBe(true);
    expect(sim.switchCharacter().ok).toBe(true);
    const at = { ...sim.state.player.pos };
    sim.setDogInput({ x: 0, y: 1, sprint: true, jump: true });
    sim.step(0.1);
    expect(sim.state.control.moxie.jumpHeight).toBeGreaterThan(0);
    expect(sim.state.player.pos).toEqual(at);
    expect(sim.day.current?.distance).toBe(0);
  });

  it('blocks actual motion into a closed polygon', () => {
    const sim = new DayOffSim();
    const closed = sim.state.zones['north-bowl'];
    const start = { x: 1712, y: 795 };
    const inside = { x: 1450, y: 938 };
    expect(zoneAt(start)?.id).not.toBe(closed.id);
    expect(zoneAt(inside)?.id).toBe(closed.id);
    closed.status = 'closed';
    sim.state.player.pos = start;
    const dir = normalize(sub(inside, start));
    sim.setMoveInput(dir);
    for (let i = 0; i < 80; i++) {
      sim.step(DT);
      expect(zoneAt(sim.state.player.pos)?.id).not.toBe(closed.id);
    }
    expect(dist(sim.state.player.pos, start)).toBeGreaterThan(5);
  });

  it.each(ITINERARIES.slice(1).map((itinerary) => [itinerary.id, itinerary] as const))(
    'can ride %s from Summit Station through to the lodge', (id, itinerary) => {
      const sim = new DayOffSim();
      chair(sim);
      expect(sim.selectLine(id).ok).toBe(true);
      const points = [...itinerary.approach.slice(1, -1), ...itinerary.descent];
      for (const point of points) {
        if (sim.day.results.length) break;
        reach(sim, point, 30, 55, true);
      }
      expect(sim.day.results[0]?.line).toBe(id);
    },
  );

  it('counts ten real downhill laps, never counts the lift or a mid-run stop, and then ends the session', () => {
    const sim = new DayOffSim();
    const weather = new Set<string>();
    for (let i = 0; i < DAY_OFF_LIMIT; i++) {
      chair(sim);
      expect(sim.day.results).toHaveLength(i);
      expect(sim.selectLine('homeward').ok).toBe(true);
      sim.step(0.5);
      expect(sim.day.results).toHaveLength(i);
      lap(sim);
      const last = sim.day.results.at(-1)!;
      expect(last.distance).toBeGreaterThan(900);
      expect(last.topSpeed).toBeGreaterThan(0);
      weather.add(last.weather);
      if (i === DAY_OFF_LIMIT - 1) break;
      reach(sim, MAIN.base, 60, 16);
      sim.setMoveTarget(null);
      sim.setBrake(true);
      until(sim, () => sim.currentInteraction()?.ok === true, 12);
      sim.setBrake(false);
    }
    expect(weather.size).toBeGreaterThan(1);
    expect(sim.day.stage).toBe('finished');
    expect(sim.state.phase).toBe('debrief');
    expect(sim.interact().ok).toBe(false);
    expect(sim.state.liftRunning).toBe(false);
  });

  it('lets the player finish voluntarily at the lodge and uses deterministic weather', () => {
    const sim = new DayOffSim();
    const replay = new TourWeather(createScenario(FIRST_TRACKS_SEED));
    sim.step(0.3);
    expect(sim.state.weather).toEqual(replay.sample(0));
    const other = new DayOffSim();
    chair(other);
    const same = new DayOffSim();
    chair(same);
    expect(other.state.weather).toEqual(same.state.weather);
    expect(dist(sim.state.player.pos, NODES.plaza)).toBeLessThan(167);
    expect(sim.finishDay().ok).toBe(true);
    expect(sim.day.results).toEqual([]);
    expect(sim.state.phase).toBe('debrief');
  });
});
