import { describe, expect, it } from 'vitest';
import { boardText, bladeStyle, BLADE_STYLE } from '../src/game/sign-boards';
import { DAY_OFF_LINES, DayOffSim } from '../src/sim/day-off';
import { closestPointOnPolyline, dist, pointAlong } from '../src/sim/geometry';
import type { Vec } from '../src/sim/geometry';
import { LIFTS } from '../src/sim/lifts';
import { MissionSim } from '../src/sim/mission';
import { EDGES, ITINERARIES, LANDMARKS, NODES, ZONES, zoneAt } from '../src/sim/resort';
import type { ZoneId } from '../src/sim/resort';
import { DEFAULT_SEED, FIRST_TRACKS_SEED, PLAYGROUND_SEED, TOUR_SEED } from '../src/sim/scenario';
import {
  TIMBERLINE, TIMBERLINE_APPROACH, TIMBERLINE_CONNECTORS, TIMBERLINE_ID, TIMBERLINE_RETURN, TIMBERLINE_STATUS_WORDS,
  atTimberlineFinish, holdTimberline, onTimberline, recordTimberlineInspection, requireTimberlineRecheck,
  timberlineLine, timberlineNotice, timberlineShut, timberlineStart,
} from '../src/sim/timberline';
import type { SimEvent } from '../src/sim/types';
import { TourSim } from '../src/sim/tour';
import { bladeStatus, navigate, routeClosures, signpostAt } from '../src/sim/wayfinding';

// Hourglass Timberline's gate, its signs and an off-duty day on it. Where the run lies is in
// tests/timberline-geometry.spec.ts; the guided tour's use of it is in tests/timberline-tour.spec.ts.

const DT = 1 / 20;
const MAIN = LIFTS['summit-express'];
const ZONE_IDS = Object.keys(ZONES) as ZoneId[];
const statuses = (sim: MissionSim): string => ZONE_IDS.map((id) => `${id}:${sim.state.zones[id].status}`).join(' ');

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

interface Ride {
  events: SimEvent[];
  /** Furthest the Lead got from the run's line while between its gate and its foot. */
  off: number;
}

/** Steer the Lead at each point in turn, as a player holding the stick toward it would. */
function ride(sim: DayOffSim, points: readonly Vec[], range: number, log: Ride, done: () => boolean = () => false): boolean {
  for (const target of points) {
    if (done()) return true;
    expect(sim.setMoveTarget(target).ok).toBe(true);
    let arrived = false;
    for (let i = 0; i < 60 / DT && !arrived && !done(); i++) {
      sim.strideToward(target);
      sim.step(DT);
      log.events.push(...sim.drainEvents());
      const hit = closestPointOnPolyline(sim.state.player.pos, TIMBERLINE.line);
      if (hit.along > TIMBERLINE.gateAlong && hit.along < TIMBERLINE.footAlong && hit.distance < 60) log.off = Math.max(log.off, hit.distance);
      arrived = dist(sim.state.player.pos, target) < range;
    }
    if (!arrived && !done()) return false;
  }
  return true;
}

const everyMetres = (step: number, from = TIMBERLINE.gateAlong): Vec[] => {
  const out: Vec[] = [];
  for (let along = from; along < TIMBERLINE.length; along += step) out.push(pointAlong(TIMBERLINE.line, along));
  return out;
};
const knocks = (log: Ride): SimEvent[] => log.events.filter((e) => e.kind === 'ride' && (e.cue === 'bump' || e.cue === 'tumble'));

describe('the Timberline gate', () => {
  it('is the run from the route network, with a gate below the Toe clearing and a foot above the hut', () => {
    const edge = EDGES.find((e) => e.id === TIMBERLINE_ID)!;
    expect(TIMBERLINE.line).toBe(edge.points);
    expect(TIMBERLINE.name).toBe('Hourglass Timberline');
    expect(TIMBERLINE.finish).toEqual(LANDMARKS['patrol-hut'].pos);
    expect(TIMBERLINE.gateAlong).toBeGreaterThan(120);
    expect(TIMBERLINE.footAlong).toBeGreaterThan(TIMBERLINE.gateAlong + 1800);
    // What the gate controls is its own snow only: not the Toe, not Tower Trail, not Cache Road, not the hut's yard.
    expect(onTimberline(pointAlong(TIMBERLINE.line, 1200))).toBe(true);
    expect(onTimberline(pointAlong(TIMBERLINE.line, TIMBERLINE.gateAlong + 5))).toBe(true);
    expect(onTimberline(LANDMARKS['hourglass-toe'].pos)).toBe(false);
    expect(onTimberline(pointAlong(TIMBERLINE.line, 60))).toBe(false);
    expect(onTimberline(pointAlong(TIMBERLINE.line, TIMBERLINE.footAlong + 60))).toBe(false);
    expect(onTimberline(NODES.hut)).toBe(false);
    const tower = EDGES.find((e) => e.id === 'tower-trail')!;
    for (let d = 0; d <= tower.length; d += 20) expect(onTimberline(pointAlong(tower.points, d))).toBe(false);
    const road = EDGES.find((e) => e.id === 'cache-road-lower')!;
    for (let d = 0; d <= road.length; d += 20) expect(onTimberline(pointAlong(road.points, d))).toBe(false);
    for (const id of ZONE_IDS) for (let d = TIMBERLINE.gateAlong; d < TIMBERLINE.footAlong; d += 20) expect(zoneAt(pointAlong(TIMBERLINE.line, d))?.id).not.toBe(id);
    expect(atTimberlineFinish(NODES.hut)).toBe(true);
    expect(atTimberlineFinish(TIMBERLINE.gate)).toBe(false);
  });

  it('has five postings, and a hold and a recheck are neither open nor an ordinary closure', () => {
    const gate = timberlineStart();
    expect(gate).toMatchObject({ status: 'pending-inspection', access: 'closed', hold: null });
    expect(timberlineShut(gate)).toBe(true);
    expect(timberlineNotice(gate)).toBe('Hourglass Timberline closed: patrol has not inspected it yet today');

    recordTimberlineInspection(gate, true);
    expect(gate).toMatchObject({ status: 'open', access: 'open', reason: '' });
    expect(timberlineShut(gate)).toBe(false);
    expect(timberlineNotice(gate)).toBe('');
    expect(timberlineLine(gate)).toBe('Hourglass Timberline: Open. Double black, strong riders only.');

    holdTimberline(gate, 'the visibility in the timber is too poor');
    expect(gate).toMatchObject({ status: 'hold', access: 'closed', reason: 'the visibility in the timber is too poor' });
    expect(timberlineNotice(gate)).toBe('Hourglass Timberline on hold: the visibility in the timber is too poor');
    expect(timberlineLine(gate)).toBe('Hourglass Timberline: On hold. The visibility in the timber is too poor.');

    // The hold coming off does not open the run. It needs a recheck, and says so.
    holdTimberline(gate, null);
    expect(gate).toMatchObject({ status: 'needs-recheck', access: 'closed', hold: null });
    expect(timberlineShut(gate)).toBe(true);
    expect(timberlineNotice(gate)).toBe('Hourglass Timberline needs recheck: patrol rechecks it now the hold is off (the visibility in the timber is too poor)');
    expect(timberlineLine(gate)).toMatch(/^Hourglass Timberline: Needs recheck\. /);

    recordTimberlineInspection(gate, true);
    expect(gate.status).toBe('open');

    requireTimberlineRecheck(gate, 'patrol rechecks it after the new snow');
    expect(gate).toMatchObject({ status: 'needs-recheck', access: 'closed', reason: 'patrol rechecks it after the new snow' });
    recordTimberlineInspection(gate, false, 'patrol found open tree wells on the lower pitches');
    expect(gate).toMatchObject({ status: 'closed', access: 'closed' });
    expect(timberlineNotice(gate)).toBe('Hourglass Timberline closed: patrol found open tree wells on the lower pitches');

    // Closed is closed: a hold going on and off, or a recheck being asked for, does not move it.
    holdTimberline(gate, 'wind');
    expect(gate.status).toBe('closed');
    holdTimberline(gate, null);
    expect(gate.status).toBe('closed');
    requireTimberlineRecheck(gate, 'anything');
    expect(gate.status).toBe('closed');
    // A pass while a hold is still on is a run on hold, not an open one.
    holdTimberline(gate, 'wind');
    recordTimberlineInspection(gate, true);
    expect(gate.status).toBe('hold');
    expect(new Set(Object.values(TIMBERLINE_STATUS_WORDS)).size).toBe(5);
  });

  it('is not operated on a patrol shift, a Kestrel tour or the playground: nothing is posted and nothing is shut', () => {
    for (const sim of [new MissionSim(DEFAULT_SEED), new MissionSim(PLAYGROUND_SEED), new TourSim(TOUR_SEED)]) {
      expect(sim.state.timberline).toBeNull();
      expect(timberlineShut(sim.state.timberline)).toBe(false);
      expect(routeClosures(sim.state).filter((c) => c.edgeId === TIMBERLINE_ID)).toEqual([]);
      expect(sim.inspectTimberline(true)).toEqual({ ok: false, reason: 'Hourglass Timberline is not operated today' });
      expect(sim.holdTimberline('wind').ok).toBe(false);
      expect(sim.recheckTimberline(true).ok).toBe(false);
      expect(sim.requireTimberlineRecheck('snow').ok).toBe(false);
      expect(sim.state.timberline).toBeNull();
    }
  });

  it('opens and shuts by itself: no sector moves it and it moves no sector, gate or other trail', () => {
    const sim = new DayOffSim();
    const before = statuses(sim);
    const others = (): string => routeClosures(sim.state).filter((c) => c.edgeId !== TIMBERLINE_ID).map((c) => c.text).join('|');
    const otherClosures = others();
    const mine = (): ReturnType<typeof routeClosures> => routeClosures(sim.state).filter((c) => c.edgeId === TIMBERLINE_ID);

    expect(sim.state.timberline?.status).toBe('pending-inspection');
    expect(mine()).toHaveLength(1);
    expect(mine()[0]).toMatchObject({ reason: 'run', zoneId: null, status: 'pending-inspection', trail: 'Hourglass Timberline', at: TIMBERLINE.gate });

    expect(sim.inspectTimberline(true).ok).toBe(true);
    expect(mine()).toEqual([]);
    expect(sim.recheckTimberline(true)).toEqual({ ok: false, reason: 'Hourglass Timberline is not waiting on a recheck' });
    expect(sim.holdTimberline('patrol is clearing a fallen spruce off the line').ok).toBe(true);
    expect(mine()[0]).toMatchObject({ status: 'hold', text: 'Hourglass Timberline on hold: patrol is clearing a fallen spruce off the line' });
    expect(sim.holdTimberline(null).ok).toBe(true);
    expect(mine()[0]).toMatchObject({ status: 'needs-recheck' });
    expect(mine()[0].text).toMatch(/^Hourglass Timberline needs recheck: /);
    expect(sim.recheckTimberline(false, 'patrol found a hung-up tree over the dogleg').ok).toBe(true);
    expect(mine()[0]).toMatchObject({ status: 'closed', text: 'Hourglass Timberline closed: patrol found a hung-up tree over the dogleg' });
    expect(sim.requireTimberlineRecheck('snow')).toEqual({ ok: false, reason: 'Hourglass Timberline has not passed an inspection today' });
    // Through all of that every sector stayed as it was posted, and so did every other trail.
    expect(statuses(sim)).toBe(before);
    expect(others()).toBe(otherClosures);

    // And the other way: every sector shut, with debris or without, and the Timberline gate is still what patrol posted.
    expect(sim.inspectTimberline(true).ok).toBe(true);
    for (const id of ZONE_IDS) sim.state.zones[id].status = 'closed';
    expect(sim.state.timberline).toMatchObject({ status: 'open', access: 'open' });
    expect(mine()).toEqual([]);
    for (const id of ZONE_IDS) sim.state.zones[id].status = 'needs-recheck';
    expect(sim.state.timberline?.status).toBe('open');
    for (const id of ZONE_IDS) sim.state.zones[id].status = 'open';
    expect(sim.holdTimberline('wind').ok).toBe(true);
    expect(routeClosures(sim.state).map((c) => c.edgeId)).toEqual([TIMBERLINE_ID]);
    // Hourglass Gully's own posting is the boundary's, and was never the run's.
    expect(EDGES.find((e) => e.id === TIMBERLINE_ID)!.zoneId).toBeUndefined();
  });
});

describe('Timberline on the signs and the maps', () => {
  it('has a black double-black board at Hourglass Toe and at the Patrol Hut, and no machine is sent down it', () => {
    const toe = signpostAt('hourglass-toe')!;
    const hut = signpostAt('hut')!;
    const down = toe.blades.find((b) => b.edgeId === TIMBERLINE_ID)!;
    const up = hut.blades.find((b) => b.edgeId === TIMBERLINE_ID)!;
    expect(down.rating).toBe('double-black');
    expect(boardText(down)).toEqual({ title: 'PATROL HUT', sub: 'HOURGLASS TIMBERLINE · 2.4 km · DOUBLE BLACK' });
    expect(boardText(up).title).toBe('HOURGLASS TOE');
    expect(boardText(up).sub).toMatch(/ · DOUBLE BLACK$/);
    // It points down the hill from the Toe, between the Toe Trail's board and the Tower Trail's.
    expect(down.dir.y).toBeGreaterThan(0.8);
    expect(bladeStyle(down).board).toBe('#141a26');
    expect(bladeStyle(down)).not.toEqual(BLADE_STYLE.trail);
    // Every other board is what it was.
    for (const blade of [...toe.blades, ...hut.blades]) {
      if (blade.edgeId === TIMBERLINE_ID) continue;
      expect(blade.rating).toBeNull();
      expect(bladeStyle(blade)).toBe(BLADE_STYLE[blade.kind]);
    }
    expect(boardText(toe.blades.find((b) => b.edgeId === 'tower-trail')!).sub).toMatch(/ · SKI TRAIL$/);
    expect(bladeStatus(down, [], 'snowcat')).toBe('no-snowcat');
    expect(bladeStatus(down, [], 'snowmobile')).toBe('no-snowcat');
    // A machine sent from the Toe to the hut is never routed down it, open or shut.
    for (const mode of ['snowcat', 'snowmobile'] as const) {
      const nav = navigate({ pos: NODES['tower-three'], facing: { x: 0, y: 1 }, mode, target: { name: 'Patrol Hut', pos: NODES.hut, node: 'hut' } });
      expect(nav.reachable).toBe(true);
      expect(nav.edges).not.toContain(TIMBERLINE_ID);
    }
  });

  it('hangs CLOSED on those boards for a hold, a recheck and a closure alike, and takes it down when the run opens', () => {
    const sim = new DayOffSim();
    const board = signpostAt('hourglass-toe')!.blades.find((b) => b.edgeId === TIMBERLINE_ID)!;
    const tower = signpostAt('hourglass-toe')!.blades.find((b) => b.edgeId === 'tower-trail')!;
    const posted = (): string => bladeStatus(board, routeClosures(sim.state), 'snowmobile');
    expect(posted()).toBe('closed');
    sim.inspectTimberline(true);
    expect(posted()).toBe('no-snowcat');
    sim.holdTimberline('wind');
    expect(posted()).toBe('closed');
    sim.holdTimberline(null);
    expect(posted()).toBe('closed');
    expect(bladeStatus(tower, routeClosures(sim.state), 'snowmobile')).not.toBe('closed');
    sim.recheckTimberline(true);
    expect(posted()).toBe('no-snowcat');
  });
});

describe('Timberline on a day off', () => {
  it('is a fifth line to pick, and none of the four itineraries changed', () => {
    expect(Object.keys(DAY_OFF_LINES)).toEqual(['homeward', 'north-bowl', 'kestrel-chutes', 'spruce-glades', TIMBERLINE_ID]);
    expect(ITINERARIES.map((it) => it.id)).toEqual(['homeward', 'north-bowl', 'kestrel-chutes', 'spruce-glades']);
    expect(DAY_OFF_LINES[TIMBERLINE_ID]).toEqual({ name: 'Hourglass Timberline', detail: 'Double black · tight timber from Hourglass Toe to the Patrol Hut' });
    expect(new DayOffSim().state.seed).toBe(FIRST_TRACKS_SEED);
  });

  it('is inspected while first chair goes up, and can be picked from the top once it has passed', { timeout: 60000 }, () => {
    const sim = new DayOffSim();
    expect(sim.state.timberline?.status).toBe('pending-inspection');
    expect(sim.checkLine(TIMBERLINE_ID)).toBe('Ride to an upper station first');
    chair(sim);
    expect(sim.state.timberline).toMatchObject({ status: 'open', access: 'open' });
    expect(sim.state.radio.some((r) => r.from === 'Patrol' && r.text === 'Hourglass Timberline is inspected and open. Double black: strong riders only. It comes out at the Patrol Hut.')).toBe(true);
    // The gully beside it is still outside the resort and still shut: the run's gate is not the gully's.
    expect(sim.state.zones.hourglass.status).toBe('closed');
    expect(sim.checkLine(TIMBERLINE_ID)).toBeNull();
    expect(sim.selectLine(TIMBERLINE_ID).ok).toBe(true);
    expect(sim.day).toMatchObject({ stage: 'riding', line: TIMBERLINE_ID, lineReached: false });
    // The way there is given a place at a time, starting with the first one below.
    expect(sim.state.waypoint).toMatchObject({ pos: TIMBERLINE_CONNECTORS[0].pos, landmarkId: 'bowl-gate' });
    // Another line can still be picked instead, until the gate is behind.
    expect(sim.selectLine('homeward').ok).toBe(true);
    expect(sim.selectLine(TIMBERLINE_ID).ok).toBe(true);
  });

  for (const [how, range, spacing] of [['held to the line', 14, 40], ['steered marker to marker', 30, 0]] as const) {
    it(`rides from Summit Station to the Patrol Hut without touching a tree, ${how}`, { timeout: 60000 }, () => {
      const sim = new DayOffSim();
      chair(sim);
      expect(sim.selectLine(TIMBERLINE_ID).ok).toBe(true);
      const top = { ...sim.state.player.pos };
      const log: Ride = { events: [], off: 0 };
      const done = (): boolean => sim.day.stage === 'run-complete';

      // No sector is needed on the way: the approach is outside every one of them, on any day.
      for (const id of ZONE_IDS) sim.state.zones[id].status = 'closed';
      expect(ride(sim, TIMBERLINE_APPROACH.slice(1, -1), 30, log)).toBe(true);
      expect(dist(sim.state.player.pos, LANDMARKS['hourglass-toe'].pos)).toBeLessThan(40);
      expect(sim.state.waypoint).toMatchObject({ pos: TIMBERLINE.gate, label: 'Hourglass Timberline · gate' });
      expect(sim.day.lineReached).toBe(false);
      expect(knocks(log)).toEqual([]);

      const points = spacing ? everyMetres(spacing) : TIMBERLINE.line.slice(1);
      expect(ride(sim, points, range, log, done), `stopped at ${JSON.stringify(sim.state.player.pos)}`).toBe(true);
      expect(done()).toBe(true);
      // Nothing hit, nothing brushed hard enough to knock the Lead: the whole way down.
      expect(knocks(log)).toEqual([]);
      expect(log.off).toBeLessThan(spacing ? 8 : 15);
      expect(sim.day.results).toHaveLength(1);
      const run = sim.day.results[0];
      expect(run).toMatchObject({ line: TIMBERLINE_ID, falls: 0, snow: 'deep' });
      expect(run.distance).toBeGreaterThan(TIMBERLINE.length);
      expect(top.y).toBeLessThan(900);
      // It finishes in the Patrol Hut's yard, not at Base Lodge, and the way back to the chair is given.
      expect(atTimberlineFinish(sim.state.player.pos)).toBe(true);
      expect(dist(sim.state.player.pos, NODES.plaza)).toBeGreaterThan(400);
      expect(sim.state.waypoint?.label).toBe('Summit Express · along Base Flats');
      expect(sim.checkFinishDay()).toBe('Return to Base Lodge to finish the day');

      // Along Base Flats to the lodge, and the next chair is there to be taken.
      expect(ride(sim, TIMBERLINE_RETURN.slice(1), 60, log)).toBe(true);
      expect(ride(sim, [MAIN.base], 40, log)).toBe(true);
      expect(sim.checkFinishDay()).toBeNull();
      until(sim, () => !!sim.currentInteraction()?.ok, 30);
      chair(sim);
      expect(sim.day).toMatchObject({ stage: 'choose-line', line: null });
      expect(sim.day.results).toHaveLength(1);
    });
  }

  it('turns the Lead back at a shut gate, whichever way it is shut, and lets the line be picked again once it opens', { timeout: 60000 }, () => {
    for (const shut of ['hold', 'needs-recheck', 'closed'] as const) {
      const sim = new DayOffSim();
      chair(sim);
      if (shut === 'hold') sim.holdTimberline('patrol is clearing a fallen spruce off the line');
      else if (shut === 'needs-recheck') sim.requireTimberlineRecheck('patrol rechecks it after the new snow');
      else sim.inspectTimberline(false, 'patrol found open tree wells on the lower pitches');
      sim.step(DT);
      expect(sim.state.timberline?.status).toBe(shut);
      expect(sim.checkLine(TIMBERLINE_ID)).toBe(timberlineNotice(sim.state.timberline!));
      expect(sim.selectLine(TIMBERLINE_ID).ok).toBe(false);
      // Every other line is as open as it was.
      expect(sim.checkLine('homeward')).toBeNull();
      expect(sim.checkLine('north-bowl')).toBeNull();

      expect(sim.selectLine('homeward').ok).toBe(true);
      const log: Ride = { events: [], off: 0 };
      expect(ride(sim, TIMBERLINE_APPROACH.slice(1, -1), 30, log)).toBe(true);
      // Straight at the rope and on down the line: the Lead is stopped at it and never gets inside.
      ride(sim, everyMetres(40).slice(0, 6), 14, log);
      expect(onTimberline(sim.state.player.pos), shut).toBe(false);
      expect(closestPointOnPolyline(sim.state.player.pos, TIMBERLINE.line).along, shut).toBeLessThan(TIMBERLINE.gateAlong + 6);
      expect(log.events.some((e) => e.kind === 'toast' && e.text === 'Closed terrain: take an open line')).toBe(true);
      // The Toe clearing and the Tower Trail out of it are not the run's, and stay open.
      expect(ride(sim, [{ x: 800, y: 2338 }], 30, log)).toBe(true);

      if (shut === 'hold') {
        sim.holdTimberline(null);
        expect(sim.state.timberline?.status).toBe('needs-recheck');
        expect(sim.recheckTimberline(true).ok).toBe(true);
      } else if (shut === 'needs-recheck') expect(sim.recheckTimberline(true).ok).toBe(true);
      else expect(sim.inspectTimberline(true).ok).toBe(true);
      expect(sim.state.timberline?.status).toBe('open');
    }
  });

  it('lets a rider who is already below the gate ride out when it shuts behind them, and counts the run', { timeout: 60000 }, () => {
    const sim = new DayOffSim();
    chair(sim);
    expect(sim.selectLine(TIMBERLINE_ID).ok).toBe(true);
    const log: Ride = { events: [], off: 0 };
    expect(ride(sim, TIMBERLINE_APPROACH.slice(1), 30, log)).toBe(true);
    expect(ride(sim, everyMetres(40).slice(0, 12), 14, log)).toBe(true);
    expect(onTimberline(sim.state.player.pos)).toBe(true);
    expect(sim.day.lineReached).toBe(true);
    expect(sim.state.waypoint).toMatchObject({ landmarkId: 'patrol-hut' });

    expect(sim.holdTimberline('the visibility in the timber is too poor').ok).toBe(true);
    const done = (): boolean => sim.day.stage === 'run-complete';
    expect(ride(sim, everyMetres(40).slice(12), 14, log, done)).toBe(true);
    expect(done()).toBe(true);
    expect(sim.day.results[0]).toMatchObject({ line: TIMBERLINE_ID, falls: 0 });
    expect(log.events.some((e) => e.kind === 'toast' && e.text === 'The gate has closed behind you: ride on out to the Patrol Hut')).toBe(true);
    expect(sim.day.line).toBe(TIMBERLINE_ID);
  });

  it('drops the pick when the gate shuts before the Lead has reached it', { timeout: 60000 }, () => {
    const sim = new DayOffSim();
    chair(sim);
    expect(sim.selectLine(TIMBERLINE_ID).ok).toBe(true);
    expect(sim.requireTimberlineRecheck('patrol rechecks it after the new snow').ok).toBe(true);
    sim.step(DT);
    expect(sim.day).toMatchObject({ stage: 'choose-line', line: null });
    expect(sim.state.waypoint).toBeNull();
    expect(sim.state.radio[sim.state.radio.length - 1]).toMatchObject({ from: 'Patrol', tone: 'warn' });
    expect(sim.state.radio[sim.state.radio.length - 1].text).toMatch(/^Hourglass Timberline needs recheck: patrol rechecks it after the new snow\./);
    expect(sim.selectLine('homeward').ok).toBe(true);
  });

  it('goes on hold when the weather closes in on the timber, then needs a recheck, then reopens: in that order', { timeout: 60000 }, () => {
    const sim = new DayOffSim();
    chair(sim);
    const zonesBefore = statuses(sim);
    const seen: string[] = [sim.state.timberline!.status];
    const lowest = { open: 1, shut: 1 };
    for (let i = 0; i < 420 / DT && seen.length < 4; i++) {
      sim.step(DT);
      const gate = sim.state.timberline!;
      if (gate.status !== seen[seen.length - 1]) seen.push(gate.status);
      const key = gate.status === 'open' ? 'open' : 'shut';
      lowest[key] = Math.min(lowest[key], sim.state.weather.visibility);
    }
    expect(seen).toEqual(['open', 'hold', 'needs-recheck', 'open']);
    // Open down to the hold's line and never below it.
    expect(lowest.open).toBeGreaterThanOrEqual(0.62);
    expect(lowest.shut).toBeLessThan(0.62);
    const said = sim.state.radio.filter((r) => r.from === 'Patrol').map((r) => r.text);
    expect(said).toEqual([
      'Hourglass Timberline is inspected and open. Double black: strong riders only. It comes out at the Patrol Hut.',
      'Hourglass Timberline on hold: the visibility in the timber is too poor. The gate is roped, and patrol rechecks the run before it reopens.',
      'Hourglass Timberline needs recheck: patrol rechecks it now the hold is off (the visibility in the timber is too poor). The gate stays roped until that is done.',
      'Hourglass Timberline is rechecked and open again. Double black: strong riders only. It comes out at the Patrol Hut.',
    ]);
    // The weather that held the run moved no sector, and the tows held or ran by their own rule.
    expect(statuses(sim)).toBe(zonesBefore);
  });
});
