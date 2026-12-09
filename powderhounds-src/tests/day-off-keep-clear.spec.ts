// The public and a rescue on a day off: loading stops, nobody rides into the room the rescue has asked for, anyone
// caught in it gets out of the way, and the mountain starts again one rider at a time.

import { describe, expect, it } from 'vitest';
import { KEEP_CLEAR, clearanceRoom } from '../src/sim/day-off-traffic';
import type { TrafficClearance } from '../src/sim/day-off-traffic';
import type { Vec } from '../src/sim/geometry';
import { dist, lerp } from '../src/sim/geometry';
import { GUEST_COUNT, riderLine } from '../src/sim/guests';
import { ITINERARIES, NODES } from '../src/sim/resort';
import type { Day } from './day-off-play';
import { DT, HOMEWARD, busy, publicAboard, publicOnLifts, until, wait } from './day-off-play';

const LONG = 30_000;
const BOWL = ITINERARIES.find((it) => it.id === 'north-bowl')!;

/** The point `metres` along a path, and what is left of the path from there. */
function along(path: readonly Vec[], metres: number): { at: Vec; rest: Vec[] } {
  let left = metres;
  for (let i = 1; i < path.length; i++) {
    const length = dist(path[i - 1], path[i]);
    if (left <= length) {
      const at = lerp(path[i - 1], path[i], length > 0 ? left / length : 0);
      return { at, rest: [at, ...path.slice(i)] };
    }
    left -= length;
  }
  const end = path[path.length - 1];
  return { at: end, rest: [end] };
}

function lengthOf(path: readonly Vec[]): number {
  return path.slice(1).reduce((sum, p, i) => sum + dist(path[i], p), 0);
}

interface Watch {
  /** Riders who rode or walked from outside the room into it. */
  entered: number;
  /** Riders already in the room who went further in. */
  deeper: number;
  /** Riders riding a line inside the room. */
  ridingInside: number;
  /** Riders who got on a lift, or into a line for one. */
  boarded: number;
  queued: number;
  /** The nearest anyone on the snow came to the casualty or a rescuer, once they had had time to move. */
  nearest: number;
}

/**
 * One step of a day with a rescue in it, checked against what the rescue asked for on that step. `settled` is
 * whether riders caught in the room have had time to get out of it.
 */
function stepWatched(sim: Day, clearance: TrafficClearance, seen: Watch, settled: boolean): void {
  sim.clearance = clearance;
  const before = new Map(sim.onSnow.map((g) => [g.id, clearanceRoom(clearance, g.pos)]));
  const aboard = new Set(publicAboard(sim));
  sim.step(DT);
  for (const g of sim.onSnow) {
    const was = before.get(g.id);
    if (was === undefined) continue;
    const now = clearanceRoom(clearance, g.pos);
    if (was >= 0 && now < 0) seen.entered++;
    if (was < 0 && now < was - 1e-6) seen.deeper++;
    if (now < 0 && g.state === 'skiing') seen.ridingInside++;
    if (settled) {
      for (const at of [clearance.site, ...(clearance.responders ?? [])]) seen.nearest = Math.min(seen.nearest, dist(g.pos, at));
    }
  }
  for (const rider of publicAboard(sim)) if (!aboard.has(rider)) seen.boarded++;
  seen.queued += publicOnLifts(sim).length - publicAboard(sim).length;
  expect(sim.report.inKeepClear).toBe(sim.onSnow.filter((g) => clearanceRoom(clearance, g.pos) < 0).length);
}

const nothing = (): Watch => ({ entered: 0, deeper: 0, ridingInside: 0, boarded: 0, queued: 0, nearest: Infinity });

describe('Day Off public traffic round a rescue', () => {
  it('measures the room a rescue asks for', () => {
    const site = { x: 2000, y: 2000 };
    expect(clearanceRoom({ site }, site)).toBe(-KEEP_CLEAR.site);
    expect(clearanceRoom({ site }, { x: 2000 + KEEP_CLEAR.site + 25, y: 2000 })).toBeCloseTo(25);
    // Every casualty is handed over at the Base Aid Station, so its door is kept clear from the start.
    expect(clearanceRoom({ site }, NODES.aid)).toBe(-KEEP_CLEAR.aid);
    // A way in or out is a corridor, and a rescuer has room wherever they are, on a way or off it.
    const route = [{ x: 2000, y: 2000 }, { x: 2000, y: 3000 }];
    expect(clearanceRoom({ site, routes: [route] }, { x: 2030, y: 2600 })).toBeCloseTo(30 - KEEP_CLEAR.corridor);
    expect(clearanceRoom({ site, routes: [route] }, { x: 2000 + KEEP_CLEAR.corridor + 10, y: 2600 })).toBeCloseTo(10);
    expect(clearanceRoom({ site, responders: [{ x: 2600, y: 2600 }] }, { x: 2600, y: 2640 })).toBeCloseTo(40 - KEEP_CLEAR.responder);
    expect(clearanceRoom({ site, routes: [[]] }, { x: 2600, y: 2600 })).toBeGreaterThan(0);
  });

  it('stops loading and holds the hill the moment a rescue starts', () => {
    const sim = busy(5);
    const descent = riderLine(BOWL, 'descent').points;
    const site = descent[Math.floor(descent.length / 2)];
    // It starts with riders on lifts, on runs, and on their way to the gate of the line it is on.
    until(sim, () => publicAboard(sim).length >= 2 && sim.state.guests.some((g) => sim.brains[g.id].itinerary === BOWL
      && sim.brains[g.id].stage === 'approach' && g.state === 'skiing'), 400);
    const laps = sim.brains.map((b) => b.laps);
    const seen = nothing();
    let stages = sim.brains.map((b) => b.stage);
    const started: string[] = [];
    for (let i = 0; i < 240 / DT; i++) {
      stepWatched(sim, { site }, seen, i * DT > 30);
      sim.brains.forEach((b, id) => {
        if (b.stage !== stages[id]) started.push(`${stages[id]}>${b.stage}:${b.itinerary.id}`);
      });
      stages = sim.brains.map((b) => b.stage);
    }
    expect(seen).toMatchObject({ entered: 0, deeper: 0, ridingInside: 0, boarded: 0, queued: 0 });
    expect(seen.nearest).toBeGreaterThanOrEqual(KEEP_CLEAR.site);
    // Whoever was on a lift rode it out and is waiting at the top; nobody set off on a new run.
    expect(publicAboard(sim)).toEqual([]);
    expect(started.filter((change) => /^lift>/.test(change))).toEqual([]);
    expect(sim.brains.map((b) => b.laps)).toEqual(laps);
    expect(sim.brains.filter((b) => b.arrival).length).toBeGreaterThanOrEqual(2);
    // The line the rescue is on was not offered at its gate: riders on their way to it were sent round.
    expect(started).not.toContain('approach>descent:north-bowl');
    expect(started).toContain('approach>bypass:north-bowl');
    // Everyone is still out, standing: on the hill, at the top, or by the chair.
    expect(sim.state.guests.filter((g) => g.state === 'skiing')).toEqual([]);
    expect(sim.report).toMatchObject({ out: GUEST_COUNT, inside: 0, inKeepClear: 0 });
    expect(sim.report.standing).toBeGreaterThan(0);
    expect(sim.day.results).toHaveLength(5);
  }, LONG);

  it('gives way to a rescue on the move: the ride in, the scene, and the sled down to the Aid Station', () => {
    const sim = busy(5);
    wait(sim, 45);
    const line = riderLine(HOMEWARD, 'approach').points;
    const at = Math.floor(line.length * 0.4);
    const site = line[at];
    const wayIn = line.slice(0, at + 1);
    const wayOut = [...line.slice(at), NODES.aid];
    const speedIn = 160;
    const speedOut = 110;
    const rideIn = lengthOf(wayIn) / speedIn;
    const scene = 40;
    const sledDown = lengthOf(wayOut) / speedOut;
    const seen = nothing();
    let caught = 0;
    for (let i = 0; i < (rideIn + scene + sledDown) / DT; i++) {
      const t = i * DT;
      let clearance: TrafficClearance;
      if (t < rideIn) {
        const rescuer = along(wayIn, t * speedIn);
        clearance = { site, routes: [rescuer.rest, wayOut], responders: [rescuer.at] };
      } else if (t < rideIn + scene) {
        clearance = { site, routes: [wayOut], responders: [site] };
      } else {
        const sled = along(wayOut, (t - rideIn - scene) * speedOut);
        clearance = { site: sled.at, routes: [sled.rest], responders: [sled.at] };
      }
      stepWatched(sim, clearance, seen, t > 20);
      caught = Math.max(caught, sim.report.inKeepClear);
    }
    // Nobody rode into the rescue's room or got on a lift. Riders it came to pulled up and moved away from it.
    expect(seen).toMatchObject({ entered: 0, ridingInside: 0, boarded: 0, queued: 0 });
    expect(caught).toBeGreaterThan(0);
    expect(caught).toBeLessThanOrEqual(3);
    // The corridor was empty before anyone came down it.
    expect(seen.nearest).toBeGreaterThan(KEEP_CLEAR.corridor);
    expect(sim.report.inKeepClear).toBe(0);
  }, LONG);

  it('starts again one rider at a time once the rescue is over', () => {
    const sim = busy(5);
    const line = riderLine(HOMEWARD, 'approach').points;
    const site = line[Math.floor(line.length * 0.5)];
    sim.clearance = { site };
    wait(sim, 120);
    const stopped = sim.report.standing;
    expect(stopped).toBeGreaterThan(4);
    expect(publicOnLifts(sim)).toEqual([]);
    const laps = sim.brains.map((b) => b.laps);

    sim.clearance = null;
    const released = sim.state.clock.shift;
    const setOff: number[] = [];
    const boarded: number[] = [];
    let standing = stopped;
    let aboard = new Set<string>();
    wait(sim, 240, () => {
      if (sim.report.standing < standing) setOff.push(sim.state.clock.shift - released);
      expect(standing - sim.report.standing).toBeLessThanOrEqual(1);
      standing = sim.report.standing;
      const now = new Set(publicAboard(sim));
      for (const rider of now) if (!aboard.has(rider)) boarded.push(sim.state.clock.shift - released);
      aboard = now;
    });
    // Stopped riders set off in turn, never two together.
    expect(setOff).toHaveLength(stopped);
    for (let i = 1; i < setOff.length; i++) expect(setOff[i] - setOff[i - 1]).toBeGreaterThanOrEqual(KEEP_CLEAR.restart - DT - 1e-6);
    // The chair does not take the whole line at once either.
    expect(boarded[0]).toBeGreaterThan(1.5);
    const firstMinute = boarded.filter((at) => at < 60);
    expect(new Set(firstMinute.map((at) => Math.round(at))).size).toBeGreaterThan(firstMinute.length / 2);
    // And then it is an ordinary day again: everyone lapping, nobody left standing.
    expect(sim.report).toMatchObject({ out: GUEST_COUNT, standing: 0, inKeepClear: 0 });
    expect(sim.brains.every((b, id) => b.laps > laps[id])).toBe(true);
  }, LONG);

  it('replays the same rescue from the same play', () => {
    const play = (): unknown => {
      const sim = busy(3);
      const line = riderLine(HOMEWARD, 'approach').points;
      sim.clearance = { site: line[Math.floor(line.length * 0.5)], routes: [[...line.slice(Math.floor(line.length * 0.5)), NODES.aid]] };
      wait(sim, 60);
      sim.clearance = null;
      wait(sim, 60);
      return JSON.parse(JSON.stringify({ guests: sim.state.guests, lifts: sim.state.lifts, report: sim.report }));
    };
    expect(play()).toEqual(play());
  }, LONG);
});
