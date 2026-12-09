// Hourglass Timberline as the Hourglass Traverse's expert exit: optional, offered at the Toe to a gathered group of
// strong riders while the run's own gate is open, with the Tower Trail left as the way down in every other case.
// Everything here goes through the public command surface.

import { describe, expect, test } from 'vitest';
import { Autopilot } from '../src/sim/autopilot';
import { dist } from '../src/sim/geometry';
import { NODES } from '../src/sim/resort';
import { fixtureSeed } from '../src/sim/fixtures';
import { HOURGLASS_CLOSED_SEED, HOURGLASS_EXPERT_SEED, HOURGLASS_FIVE_SEED, HOURGLASS_SEED, TOUR_SEED, hourglassConditions, tourGroupSize } from '../src/sim/scenario';
import { TIMBERLINE, onTimberline, timberlineConditions } from '../src/sim/timberline';
import { TourSim } from '../src/sim/tour';
import { HOURGLASS_TOUR } from '../src/sim/tour-hourglass';
import { KESTREL_TOUR } from '../src/sim/tour-terrain';
import type { TimberlineStatus } from '../src/sim/timberline';
import type { TourPlan, TourRun } from './tour';
import { finishTour, guideDown, moveUntil, rejoinGroup, respondToAlert, rideLine, startTour, tourOf } from './tour';

const TOE = NODES['hourglass-toe'];

/** Lead the marked line as far as the Toe and wait there until the whole group has gathered. */
function toTheToe(run: TourRun, plan: TourPlan = {}): void {
  const { sim, pilot } = run;
  const t = tourOf(sim);
  const there = (): boolean => t.order === 'hold' && !!t.hold && dist(t.hold.pos, TOE) < 140;
  for (let n = 0; n < 40 && !there(); n++) {
    const word = (): boolean => there() || t.guests.some((g) => g.trouble === 'hesitating') || (t.committed && t.pace === 'normal');
    if (rideLine(run, plan, word)) throw new Error('rode past the Toe');
    if (there()) break;
    if (sim.state.phase === 'incident') {
      respondToAlert(run);
      rejoinGroup(run);
    } else if (t.committed && t.pace === 'normal') sim.slow();
    else sim.follow();
  }
  if (!there()) throw new Error('never held at the Toe');
  if (!pilot.runUntil(() => !!t.hold && t.hold.gathered >= t.hold.of, 240)) throw new Error('the group never gathered at the Toe');
}

/** Ride whatever line is marked from here to the lodge, with a word for anyone who stops. */
function rideOut(run: TourRun, plan: TourPlan = {}): void {
  const { sim } = run;
  for (let n = 0; n < 40; n++) {
    if (rideLine(run, plan)) return;
    if (sim.state.phase === 'incident') {
      respondToAlert(run);
      rejoinGroup(run);
    } else if (sim.state.phase !== 'tour') return;
    else sim.follow();
  }
  throw new Error('the group never reached the lodge');
}

/** Push the Lead at a spot for a while, as a player holding the stick toward it would. */
function push(run: TourRun, target: { x: number; y: number }, seconds: number): void {
  const { sim, pilot } = run;
  for (let left = seconds; left > 0; left -= pilot.dt) {
    const pos = sim.state.player.pos;
    if (dist(pos, target) < 8) break;
    sim.setMoveInput({ x: target.x - pos.x, y: target.y - pos.y });
    pilot.run(pilot.dt);
  }
  sim.setMoveInput({ x: 0, y: 0 });
}

const logged = (sim: TourSim, text: string): boolean => sim.state.timeline.some((e) => e.text.includes(text));

describe('the expert group', () => {
  test('is an authored seed and a fixture: five guests, every one a strong rider', () => {
    expect(fixtureSeed('hourglass-expert')).toBe(HOURGLASS_EXPERT_SEED);
    expect(tourGroupSize(HOURGLASS_EXPERT_SEED)).toBe(5);
    const t = tourOf(new TourSim(HOURGLASS_EXPERT_SEED));
    expect(t.guests).toHaveLength(5);
    for (const g of t.guests) {
      expect(g.ability).toBeGreaterThan(TIMBERLINE.minAbility);
      expect(g.note).toMatch(/^Strong /);
    }
    // Its gully is posted as on any open day: the seed changes who is booked, not the hill.
    expect(hourglassConditions(HOURGLASS_EXPERT_SEED)).toEqual(hourglassConditions(HOURGLASS_SEED));
  });

  test('every other Hourglass group has someone the run is not for', () => {
    for (const seed of [HOURGLASS_SEED, HOURGLASS_FIVE_SEED, HOURGLASS_CLOSED_SEED, 'HOURGLASS-TOUR-0001', 'HOURGLASS-TOUR-0002']) {
      const t = tourOf(new TourSim(seed));
      expect(t.guests.some((g) => g.ability <= TIMBERLINE.minAbility), seed).toBe(true);
    }
  });
});

describe('what the tour is told about the run', () => {
  test('the conditions board carries the run on a line of its own, after the gully and the bowl', () => {
    const sim = new TourSim(HOURGLASS_EXPERT_SEED);
    const board = tourOf(sim).conditions;
    expect(board[board.length - 1]).toBe('Hourglass Timberline: Open. Double black, strong riders only.');
    expect(sim.state.timberline?.status).toBe('open');
    expect(sim.expertExitOffer()).toMatchObject({ name: 'Hourglass Timberline', at: 'Hourglass Toe', fallback: 'Tower Trail', status: board[board.length - 1] });
  });

  test('Kestrel to the Cache has no such run and no such exit', () => {
    const sim = new TourSim(TOUR_SEED);
    expect(KESTREL_TOUR.expertExit).toBeNull();
    expect(sim.state.timberline).toBeNull();
    expect(sim.expertExitOffer()).toBeNull();
    expect(sim.checkExpertExit()).toBe('This tour has no expert exit');
    expect(sim.takeExpertExit().ok).toBe(false);
    expect(tourOf(sim).conditions.some((line) => line.includes('Timberline'))).toBe(false);
  });

  test('the run is posted from a stream of its own: every posting turns up, whatever the gully gates are doing', { timeout: 60000 }, () => {
    const seen = new Map<TimberlineStatus, string>();
    const mixed = { gullyOpenRunShut: false, gullyShutRunOpen: false };
    for (let i = 0; i < 400; i++) {
      const seed = `HOURGLASS-TOUR-${1000 + i}`;
      const run = timberlineConditions(seed);
      expect(timberlineConditions(seed)).toEqual(run);
      if (!seen.has(run.status)) seen.set(run.status, seed);
      const gully = hourglassConditions(seed);
      const gullyOpen = gully.ropeGate || gully.upperEntry;
      if (gullyOpen && run.status !== 'open') mixed.gullyOpenRunShut = true;
      if (!gullyOpen && run.status === 'open') mixed.gullyShutRunOpen = true;
    }
    expect([...seen.keys()].sort()).toEqual(['closed', 'hold', 'needs-recheck', 'open']);
    expect(mixed).toEqual({ gullyOpenRunShut: true, gullyShutRunOpen: true });

    // Each posting reads differently on the board and at the offer, and none of them is plain "closed" but closed.
    const words: Record<string, RegExp> = { hold: /^Hourglass Timberline on hold: /, 'needs-recheck': /^Hourglass Timberline needs recheck: /, closed: /^Hourglass Timberline closed: / };
    for (const status of ['hold', 'needs-recheck', 'closed'] as const) {
      const sim = new TourSim(seen.get(status)!);
      expect(sim.state.timberline?.status).toBe(status);
      expect(sim.checkExpertExit()).toMatch(words[status]);
      expect(sim.checkExpertExit()).toMatch(/\. Tower Trail is the way down$/);
      expect(sim.takeExpertExit().ok).toBe(false);
    }
  });

  test('the authored gully days leave the run open: with both gully gates shut it is still posted open', () => {
    const sim = new TourSim(HOURGLASS_CLOSED_SEED);
    expect(hourglassConditions(HOURGLASS_CLOSED_SEED)).toMatchObject({ ropeGate: false, upperEntry: false });
    expect(sim.state.timberline?.status).toBe('open');
  });
});

describe('the offer at Hourglass Toe', () => {
  test('is not made before the tour, on the way down, or until the whole group has gathered at the Toe', { timeout: 60000 }, () => {
    const sim = new TourSim(HOURGLASS_EXPERT_SEED);
    expect(sim.checkExpertExit()).toBe('Offered at Hourglass Toe, once the whole group has gathered there');
    const run = startTour(HOURGLASS_EXPERT_SEED, { preset: 'rope-gate' });
    expect(run.sim.checkExpertExit()).toBe('Gather the whole group at Hourglass Toe first');
    expect(run.sim.takeExpertExit()).toMatchObject({ ok: false, reason: 'Gather the whole group at Hourglass Toe first' });
    const before = tourOf(run.sim).route.map((p) => p.id);
    toTheToe(run, { preset: 'rope-gate' });
    expect(tourOf(run.sim).route.map((p) => p.id)).toEqual(before);
    expect(run.sim.checkExpertExit()).toBeNull();
  });

  test('is refused while the run is on hold, needs a recheck or is closed, each in its own words, and made again once patrol passes it', { timeout: 60000 }, () => {
    const run = startTour(HOURGLASS_EXPERT_SEED, { preset: 'rope-gate' });
    const { sim, pilot } = run;
    toTheToe(run, { preset: 'rope-gate' });
    const zones = JSON.stringify(sim.state.zones);
    const check = JSON.stringify(tourOf(sim).check);

    expect(sim.holdTimberline('a fallen spruce across the line').ok).toBe(true);
    expect(sim.state.timberline?.status).toBe('hold');
    expect(sim.checkExpertExit()).toBe('Hourglass Timberline on hold: a fallen spruce across the line. Tower Trail is the way down');
    expect(sim.takeExpertExit().ok).toBe(false);

    // Lifting the hold does not open the run: it waits on a recheck, and says so.
    expect(sim.holdTimberline(null).ok).toBe(true);
    expect(sim.state.timberline?.status).toBe('needs-recheck');
    expect(sim.checkExpertExit()).toMatch(/^Hourglass Timberline needs recheck: .*\. Tower Trail is the way down$/);
    expect(sim.takeExpertExit().ok).toBe(false);

    expect(sim.recheckTimberline(false, 'open tree wells below the dogleg').ok).toBe(true);
    expect(sim.state.timberline?.status).toBe('closed');
    expect(sim.checkExpertExit()).toBe('Hourglass Timberline closed: open tree wells below the dogleg. Tower Trail is the way down');
    expect(sim.recheckTimberline(true).ok).toBe(false);

    expect(sim.inspectTimberline(true).ok).toBe(true);
    expect(sim.state.timberline?.status).toBe('open');
    pilot.run(1);
    expect(sim.checkExpertExit()).toBeNull();

    // None of it touched a sector or a gate into the gully.
    expect(JSON.stringify(sim.state.zones)).toBe(zones);
    expect(JSON.stringify(tourOf(sim).check)).toBe(check);
  });

  test('is refused for an ordinary group, who ride the Tower Trail home as marked', { timeout: 60000 }, () => {
    const plan = { preset: 'rope-gate' };
    const run = startTour(HOURGLASS_FIVE_SEED, plan);
    const { sim } = run;
    const t = tourOf(sim);
    toTheToe(run, plan);
    expect(sim.state.timberline?.status).toBe('open');
    expect(sim.checkExpertExit()).toMatch(/not (a )?strong enough riders? for a double black\. Tower Trail is the way down$/);
    const before = t.route.map((p) => p.id);
    expect(sim.takeExpertExit().ok).toBe(false);
    expect(t.route.map((p) => p.id)).toEqual(before);

    guideDown(run, plan);
    expect(finishTour(run)).toBe(true);
    expect(t.stats.exit).toBe('glades-runout');
    expect(t.stats.regroupsGathered).toContain('Tower Three');
    expect(t.stats.decisions.some((d) => d.kind === 'expert-exit')).toBe(false);
    expect(t.stats.closedSeconds).toBe(0);
    expect(t.guests.every((g) => g.status === 'at-lodge')).toBe(true);
    expect(sim.state.guests.some((g) => onTimberline(g.pos))).toBe(false);
  });
});

describe('down Hourglass Timberline with the expert group', () => {
  for (const preset of ['rope-gate', 'upper-entry']) {
    test(`from the ${preset} line: gathered at the Toe, down the run with two stops, and home along Base Flats`, { timeout: 60000 }, () => {
      const plan = { preset };
      const run = startTour(HOURGLASS_EXPERT_SEED, plan);
      const { sim } = run;
      const t = tourOf(sim);
      toTheToe(run, plan);
      expect(sim.takeExpertExit()).toEqual({ ok: true });
      expect(sim.checkExpertExit()).toBe('Your line is already on Hourglass Timberline');
      expect(sim.takeExpertExit().ok).toBe(false);

      // The marked line now goes down the run, and the route check has nothing against it.
      expect(t.check.ok).toBe(true);
      expect(t.check.issues).toEqual([]);
      const ahead = t.route.filter((p) => !p.reached);
      expect(ahead.filter((p) => p.regroup).map((p) => p.name)).toEqual(['Timberline dogleg', 'Foot of Timberline', 'Patrol Hut', 'Base Lodge']);
      expect(ahead.filter((p) => onTimberline(p.pos)).length).toBeGreaterThanOrEqual(10);

      let rode = 0;
      const step = sim.step.bind(sim);
      sim.step = (dt: number): void => {
        step(dt);
        if (sim.state.guests.every((g) => onTimberline(g.pos, 12))) rode += dt;
      };
      rideOut(run, plan);
      expect(finishTour(run)).toBe(true);

      expect(rode).toBeGreaterThan(20);
      expect(t.stats.exit).toBe('timberline');
      expect(t.stats.falls).toBe(0);
      expect(t.stats.closedSeconds).toBe(0);
      expect(t.stats.warnings).toBe(0);
      expect(t.incidents).toEqual([]);
      expect(t.guests.every((g) => g.status === 'at-lodge')).toBe(true);
      for (const name of ['Hourglass Toe', 'Timberline dogleg', 'Foot of Timberline', 'Patrol Hut']) expect(t.stats.regroupsGathered).toContain(name);
      expect(t.stats.regroupsSkipped).toEqual([]);

      const debrief = sim.state.debrief!;
      expect(debrief.tour!.decisions!.some((line) => line.startsWith('Took the expert exit at Hourglass Toe: Hourglass Timberline to the Patrol Hut'))).toBe(true);
      expect(debrief.tour!.route.some((line) => line.startsWith('Down Hourglass Timberline from the Toe to the Patrol Hut'))).toBe(true);
      expect(debrief.total).toBeGreaterThanOrEqual(90);
    });
  }
});

describe('the rope', () => {
  const SIDE = { x: 800, y: 2338 };
  const bars: [string, string, (sim: TourSim) => void, string][] = [
    ['an ordinary group, with the run open', HOURGLASS_FIVE_SEED, () => undefined, 'which is a double black: '],
    ['the expert group, with the run on hold', HOURGLASS_EXPERT_SEED, (sim) => void sim.holdTimberline('a fallen spruce across the line'), 'which is on hold: a fallen spruce across the line'],
    ['the expert group, with the run waiting on a recheck', HOURGLASS_EXPERT_SEED, (sim) => void sim.requireTimberlineRecheck('patrol rechecks it after the wind'), 'which needs a recheck: patrol rechecks it after the wind'],
    ['the expert group, with the run closed', HOURGLASS_EXPERT_SEED, (sim) => void sim.inspectTimberline(false, 'open tree wells below the dogleg'), 'which is closed: open tree wells below the dogleg'],
  ];

  for (const [who, seed, shut, words] of bars) {
    test(`stops ${who}: riding at the gate, hiking at it, and in from the timber beside it`, { timeout: 60000 }, () => {
      const plan = { preset: 'rope-gate' };
      const run = startTour(seed, plan);
      const { sim } = run;
      const t = tourOf(sim);
      toTheToe(run, plan);
      shut(sim);
      expect(sim.takeExpertExit().ok).toBe(false);
      const marked = t.route.map((p) => p.id);
      sim.follow();

      let entered = false;
      const step = sim.step.bind(sim);
      sim.step = (dt: number): void => {
        step(dt);
        if (onTimberline(sim.state.player.pos) || sim.state.guests.some((g) => onTimberline(g.pos))) entered = true;
      };

      // Riding: straight at the gate and on down the line.
      for (const pos of TIMBERLINE.line.slice(1, 4)) moveUntil(run, pos, 30, () => sim.state.phase !== 'tour', 30, false);
      expect(entered).toBe(false);
      expect(dist(sim.state.player.pos, TIMBERLINE.gate)).toBeLessThan(60);
      expect(logged(sim, `Stopped at the rope of Hourglass Timberline, ${words}`)).toBe(true);

      // On foot with the skis carried: the same rope.
      expect(sim.setHiking(true).ok).toBe(true);
      push(run, TIMBERLINE.line[2]!, 20);
      expect(entered).toBe(false);
      expect(sim.setHiking(false).ok).toBe(true);

      // Round by the Tower Trail and in through the trees beside the run, well below the gate.
      moveUntil(run, SIDE, 30, () => sim.state.phase !== 'tour', 60, false);
      push(run, TIMBERLINE.line[2]!, 30);
      push(run, TIMBERLINE.line[3]!, 30);
      expect(entered).toBe(false);

      expect(sim.state.phase).toBe('tour');
      expect(t.stats.closedSeconds).toBe(0);
      expect(t.route.map((p) => p.id)).toEqual(marked);
    });
  }

  test('shut before the group is on the run: the marked line goes back to the Tower Trail and they ride that home', { timeout: 60000 }, () => {
    const plan = { preset: 'rope-gate' };
    const run = startTour(HOURGLASS_EXPERT_SEED, plan);
    const { sim, pilot } = run;
    const t = tourOf(sim);
    toTheToe(run, plan);
    const marked = t.route.map((p) => p.id);
    expect(sim.takeExpertExit().ok).toBe(true);
    expect(t.route.map((p) => p.id)).not.toEqual(marked);

    sim.holdTimberline('a fallen spruce across the line');
    pilot.run(1);
    expect(t.route.map((p) => p.id)).toEqual(marked);
    expect(t.check.ok).toBe(true);
    expect(sim.state.radio.some((m) => m.text === 'Hourglass Timberline on hold: a fallen spruce across the line. Your line is back on the Tower Trail.')).toBe(true);
    // Lifting the hold does not put the offer back: the run waits on its recheck.
    sim.holdTimberline(null);
    pilot.run(1);
    expect(sim.checkExpertExit()).toMatch(/^Hourglass Timberline needs recheck: /);

    let entered = false;
    const step = sim.step.bind(sim);
    sim.step = (dt: number): void => {
      step(dt);
      if (onTimberline(sim.state.player.pos) || sim.state.guests.some((g) => onTimberline(g.pos))) entered = true;
    };
    rideOut(run, plan);
    expect(finishTour(run)).toBe(true);
    expect(entered).toBe(false);
    expect(t.stats.exit).toBe('glades-runout');
    expect(t.stats.closedSeconds).toBe(0);
    expect(t.guests.every((g) => g.status === 'at-lodge')).toBe(true);
  });

  test('shut with the whole group below it: they ride on out, and it is not time in closed terrain', { timeout: 60000 }, () => {
    const plan = { preset: 'rope-gate' };
    const run = startTour(HOURGLASS_EXPERT_SEED, plan);
    const { sim } = run;
    const t = tourOf(sim);
    toTheToe(run, plan);
    expect(sim.takeExpertExit().ok).toBe(true);
    const everyoneIn = (): boolean => onTimberline(sim.state.player.pos) && sim.state.guests.every((g) => onTimberline(g.pos));
    for (let n = 0; n < 10 && !everyoneIn(); n++) {
      if (rideLine(run, plan, everyoneIn)) break;
      if (!everyoneIn()) sim.follow();
    }
    expect(everyoneIn()).toBe(true);
    const marked = t.route.map((p) => p.id);

    sim.holdTimberline('the visibility in the timber is too poor');
    run.pilot.run(1);
    expect(t.route.map((p) => p.id)).toEqual(marked);
    expect(t.check.ok).toBe(true);
    expect(sim.state.radio.some((m) => m.text.startsWith('Hourglass Timberline on hold: the visibility in the timber is too poor. You are below the rope'))).toBe(true);

    rideOut(run, plan);
    expect(finishTour(run)).toBe(true);
    expect(t.stats.exit).toBe('timberline');
    expect(t.stats.closedSeconds).toBe(0);
    expect(t.stats.falls).toBe(0);
    expect(t.guests.every((g) => g.status === 'at-lodge')).toBe(true);
    expect(sim.state.timberline?.status).toBe('hold');
  });

  test('shut with the Lead below it and guests still above: nobody else comes under the rope', { timeout: 60000 }, () => {
    const plan = { preset: 'rope-gate' };
    const run = startTour(HOURGLASS_EXPERT_SEED, plan);
    const { sim, pilot } = run;
    const t = tourOf(sim);
    toTheToe(run, plan);
    expect(sim.takeExpertExit().ok).toBe(true);
    sim.follow();
    const split = (): boolean => onTimberline(sim.state.player.pos) && sim.state.guests.some((g) => !onTimberline(g.pos, 12));
    for (const pos of TIMBERLINE.line.slice(1, 5)) if (!split()) moveUntil(run, pos, 30, split, 60, false);
    expect(split()).toBe(true);
    const above = sim.state.guests.filter((g) => !onTimberline(g.pos, 12)).map((g) => g.id);
    expect(above.length).toBeGreaterThan(0);

    sim.requireTimberlineRecheck('patrol rechecks it after the wind');
    let crossed = false;
    const step = sim.step.bind(sim);
    sim.step = (dt: number): void => {
      step(dt);
      if (above.some((id) => onTimberline(sim.state.guests[id]!.pos))) crossed = true;
    };
    // The Lead rides on down, as the gate shutting behind them allows; the track they leave goes under the rope.
    for (const pos of TIMBERLINE.line.slice(4, 7)) moveUntil(run, pos, 30, () => sim.state.phase !== 'tour', 40, false);
    pilot.run(10);
    expect(onTimberline(sim.state.player.pos)).toBe(true);
    expect(dist(sim.state.player.pos, TIMBERLINE.gate)).toBeGreaterThan(300);
    expect(crossed).toBe(false);
    for (const id of above) {
      expect(t.guests[id]!.trouble).toBe('refusing');
      expect(t.guests[id]!.line).toBe('Stopped at the rope: Hourglass Timberline needs a recheck: patrol rechecks it after the wind');
    }
    expect(t.stats.closedSeconds).toBe(0);
  });
});

describe('the rest of the Hourglass Traverse', () => {
  test('still has its marked exits and its two alternates; the expert exit is a third thing', () => {
    expect(HOURGLASS_TOUR.alternates.map((a) => a.id)).toEqual(['bowl-exit', 'ridge-homeward']);
    expect(HOURGLASS_TOUR.expertExit).toMatchObject({ name: 'Hourglass Timberline', atName: 'Hourglass Toe', fallback: 'Tower Trail' });
    const sim = new TourSim(HOURGLASS_SEED);
    const run: TourRun = { sim, pilot: new Autopilot(sim) };
    expect(run.sim.applyPreset('rope-gate').ok).toBe(true);
    // No starter line goes near the run.
    expect(tourOf(sim).route.some((p) => onTimberline(p.pos, 40))).toBe(false);
  });
});
