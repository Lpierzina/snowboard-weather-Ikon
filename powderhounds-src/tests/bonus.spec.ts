import { describe, expect, it } from 'vitest';
import { add, dist, normalize, scale, sub } from '../src/sim/geometry';
import { LIFTS } from '../src/sim/lifts';
import type { LiftId } from '../src/sim/lifts';
import { HOURGLASS_SEED, TOUR_SEED } from '../src/sim/scenario';
import { finishTour, guideDown, moveUntil, rideLine, startTour, tourOf } from './tour';
import type { TourRun } from './tour';

function original(seed = TOUR_SEED, preset?: string, mark?: string[]): TourRun {
  const run = startTour(seed, { preset, mark });
  expect(run.sim.acceptBonus().ok).toBe(false);
  guideDown(run);
  expect(finishTour(run)).toBe(true);
  expect(tourOf(run.sim).bonus?.stage).toBe('offered');
  return run;
}

function board(run: TourRun, id: LiftId): void {
  const { sim, pilot } = run;
  const lift = LIFTS[id];
  const stage = id === 'summit-express' ? 'summit' : 'tow-top';
  expect(moveUntil(run, lift.base, 16, () => false, 40)).toBe(true);
  expect(pilot.runUntil(() => sim.currentInteraction()?.ok === true, 30), JSON.stringify(tourOf(sim).bonus)).toBe(true);
  expect(sim.interact().ok).toBe(true);
  expect(pilot.runUntil(() => sim.state.lifts[id].passengers.length > 0, 5)).toBe(true);
  expect(pilot.runUntil(() => !!sim.state.moxie.shuttle, 5)).toBe(true);
  expect(pilot.runUntil(() => tourOf(sim).bonus?.stage === stage, 50), JSON.stringify(sim.state.lifts[id])).toBe(true);
  expect(tourOf(sim).bonus?.gathered).toBe(sim.state.guests.length);
  expect(sim.state.guests.every((g) => dist(g.pos, lift.top) < 70)).toBe(true);
  expect(new Set(sim.state.guests.map((g) => JSON.stringify(g.pos))).size).toBe(sim.state.guests.length);
  expect(dist(sim.state.moxie.pos, lift.top)).toBeLessThan(80);
  expect(sim.state.moxie.aboard).toBe(false);
}

describe('one more ride after the guided tour', () => {
  it('only offers the bonus after the booked tour is complete and preserves the original result on decline', () => {
    const { sim } = original();
    const earned = sim.state.debrief;
    expect(tourOf(sim).bonus?.total).toBe(tourOf(sim).headcount.atLodge);
    expect(sim.declineBonus().ok).toBe(true);
    expect(sim.state.debrief).toBe(earned);
    expect(sim.acceptBonus().ok).toBe(false);
  });

  it('records a clean original result and explains why a blocked return lift cannot be used', () => {
    const run = startTour(TOUR_SEED);
    guideDown(run);
    run.sim.state.debris.push({
      zoneId: 'north-bowl', kind: 'natural', coverage: 1,
      polygon: [{ x: 1680, y: 1980 }, { x: 1820, y: 1980 }, { x: 1820, y: 2020 }, { x: 1680, y: 2020 }],
    });
    expect(finishTour(run)).toBe(true);
    expect(tourOf(run.sim).headcount.atLodge).toBe(run.sim.state.guests.length);
    expect(tourOf(run.sim).bonus).toMatchObject({ stage: 'unavailable', note: expect.stringMatching(/debris/i) });
    expect(run.sim.state.debrief?.tour).toBeDefined();
    expect(run.sim.acceptBonus().ok).toBe(false);
  });

  it('boards the outside guest in the back row of the Summit Express queue', () => {
    const run = original();
    const { sim, pilot } = run;
    const lift = LIFTS['summit-express'];
    expect(sim.acceptBonus().ok).toBe(true);
    expect(moveUntil(run, lift.base, 16, () => false, 40)).toBe(true);
    expect(pilot.runUntil(() => sim.currentInteraction()?.ok === true, 30)).toBe(true);
    expect(sim.interact().ok).toBe(true);
    const up = normalize(sub(lift.top, lift.base));
    const outside = normalize(add(scale(up, -29), scale({ x: -up.y, y: up.x }, -22)));
    // At this side of the queue, a guest can settle within 2 m of their place but be 38 m from the gate.
    sim.state.guests[3].pos = add(lift.base, scale(outside, 38.2));
    expect(pilot.runUntil(() => tourOf(sim).bonus?.stage === 'summit', 50), JSON.stringify(sim.state.lifts[lift.id])).toBe(true);
    expect(tourOf(sim).bonus?.gathered).toBe(sim.state.guests.length);
  });

  it.each(['summit-express', 'kestrel-tow'] as const)('leads the whole original Kestrel party home again via %s', (route) => {
    const run = route === 'kestrel-tow' ? original(TOUR_SEED, 'homeward', []) : original();
    const { sim } = run;
    const originalResult = structuredClone(sim.state.debrief);
    const ids = sim.state.guests.map((g) => [g.id, g.kind, g.variant]);
    expect(sim.acceptBonus().ok).toBe(true);
    expect(sim.acceptBonus().ok).toBe(false);
    board(run, 'summit-express');
    expect(sim.chooseBonusRoute('boulder-tow').ok).toBe(false);
    expect(sim.chooseBonusRoute(route).ok).toBe(true);
    if (route !== 'summit-express') {
      board(run, route);
      // The rope can stop taking passengers in high wind without closing the separate ski-out.
      sim.state.weather.windKmh = 45;
      expect(sim.bonusOptions().find((o) => o.id === route)?.reason).toMatch(/wind/);
      expect(sim.checkLeadBonusOut()).toBeNull();
      expect(sim.leadBonusOut().ok).toBe(true);
      expect(tourOf(sim).hazards).toContainEqual(expect.objectContaining({ name: expect.stringMatching(/^Patrol marker:.*east pocket/) }));
      expect(sim.slow().ok).toBe(true);
    }
    expect(tourOf(sim).check.ok).toBe(true);
    expect(rideLine(run)).toBe(true);
    expect(finishTour(run)).toBe(true);
    expect(tourOf(sim).bonus).toMatchObject({ stage: 'complete', route, gathered: ids.length });
    expect(sim.state.guests.map((g) => [g.id, g.kind, g.variant])).toEqual(ids);
    expect(sim.state.debrief).toEqual(originalResult);
    expect(sim.acceptBonus().ok).toBe(false);
  });

  it('takes Boulder Tow after an authorized Hourglass tour and refuses it while North Bowl needs recheck', () => {
    const run = original(HOURGLASS_SEED, 'ridge-homeward');
    const { sim } = run;
    expect(sim.acceptBonus().ok).toBe(true);
    board(run, 'summit-express');
    sim.state.zones['north-bowl'].status = 'needs-recheck';
    expect(sim.chooseBonusRoute('boulder-tow')).toMatchObject({ ok: false, reason: expect.stringMatching(/recheck/) });
    sim.state.zones['north-bowl'].status = 'open';
    expect(sim.chooseBonusRoute('boulder-tow').ok).toBe(true);
    board(run, 'boulder-tow');
    expect(sim.leadBonusOut().ok).toBe(true);
    expect(rideLine(run)).toBe(true);
    expect(finishTour(run)).toBe(true);
    expect(tourOf(sim).bonus?.stage).toBe('complete');
  });

  it.each(['summit-express', 'kestrel-tow', 'boulder-tow'] as const)('locks ownership during %s travel and restores it on the authorized descent', (route) => {
    const run = route === 'boulder-tow' ? original(HOURGLASS_SEED, 'ridge-homeward') : original(TOUR_SEED, 'homeward', []);
    const { sim, pilot } = run;
    const dog = sim.state.moxie;
    const lead = sim.state.player;
    const originalResult = sim.state.debrief;
    expect(sim.acceptBonus().ok).toBe(true);
    expect(sim.switchCharacter()).toMatchObject({ ok: false, reason: expect.stringMatching(/lift travel/i) });
    board(run, 'summit-express');
    expect(sim.switchCharacter().ok).toBe(true);
    expect(sim.chooseBonusRoute(route)).toMatchObject({ ok: false, reason: expect.stringMatching(/switch to the lead/i) });
    expect(sim.switchCharacter().ok).toBe(true);
    if (route === 'boulder-tow') sim.state.zones['north-bowl'].status = 'open';
    expect(sim.chooseBonusRoute(route).ok).toBe(true);
    if (route !== 'summit-express') {
      board(run, route);
      expect(sim.switchCharacter().ok).toBe(true);
      expect(sim.leadBonusOut()).toMatchObject({ ok: false, reason: expect.stringMatching(/switch to the lead/i) });
      expect(sim.switchCharacter().ok).toBe(true);
      expect(sim.leadBonusOut().ok).toBe(true);
    }

    expect(sim.switchCharacter().ok).toBe(true);
    expect(sim.state.control.owner).toBe('moxie');
    expect(sim.state.moxie).toBe(dog);
    expect(sim.state.player).toBe(lead);
    expect(sim.interact().ok).toBe(false);
    expect(pilot.runUntil(() => sim.state.phase === 'debrief', 180), sim.state.control.leadStatus).toBe(true);
    expect(tourOf(sim).bonus).toMatchObject({ stage: 'complete', route, gathered: sim.state.guests.length });
    expect(sim.state.control.owner).toBe('lead');
    expect(sim.state.debrief).toBe(originalResult);
  });

  it('reunites a party split between tow terminals when the authorized exit shuts', () => {
    const run = original();
    const { sim, pilot } = run;
    expect(sim.acceptBonus().ok).toBe(true);
    board(run, 'summit-express');
    expect(sim.chooseBonusRoute('kestrel-tow').ok).toBe(true);
    const lift = LIFTS['kestrel-tow'];
    const summit = LIFTS['summit-express'].top;
    expect(sim.state.waypoint?.pos).toEqual(lift.base);
    expect(sim.setMoveTarget(lift.base).ok).toBe(true);
    sim.state.zones['kestrel-chutes'].status = 'needs-recheck';
    pilot.runUntil(() => sim.state.waypoint?.label === 'Summit Station', 2);
    expect(sim.state.waypoint?.pos).toEqual(summit);
    expect(sim.state.player.moveTarget).toBeNull();
    sim.state.zones['kestrel-chutes'].status = 'open';
    expect(pilot.runUntil(() => sim.state.waypoint?.label === 'Kestrel Tow loading', 2)).toBe(true);
    expect(sim.state.waypoint?.pos).toEqual(lift.base);
    expect(moveUntil(run, lift.base, 16, () => false, 40)).toBe(true);
    expect(pilot.runUntil(() => sim.currentInteraction()?.ok === true, 30)).toBe(true);
    expect(sim.interact().ok).toBe(true);
    expect(pilot.runUntil(() => dist(sim.state.player.pos, lift.top) < 20 && sim.state.lifts[lift.id].passengers.length > 0, 25)).toBe(true);
    sim.state.zones['kestrel-chutes'].status = 'needs-recheck';
    expect(pilot.runUntil(() => dist(sim.state.player.pos, lift.base) < 28
      && sim.state.guests.every((g) => g.state !== 'lift' && dist(g.pos, lift.base) < 85)
      && !sim.state.moxie.aboard, 30)).toBe(true);
    expect(sim.state.lifts[lift.id].queue).toEqual([]);
    expect(tourOf(sim).bonus?.stage).toBe('transfer');
    expect(pilot.runUntil(() => sim.state.waypoint?.label === 'Summit Station', 2)).toBe(true);
    expect(sim.leadBonusOut().ok).toBe(false);
    expect(sim.state.lifts['summit-express'].status).toBe('ready');
  });

  it('evacuates a group already regrouped at the tow top if the ski-out closes', () => {
    const run = original();
    const { sim, pilot } = run;
    expect(sim.acceptBonus().ok).toBe(true);
    board(run, 'summit-express');
    expect(sim.chooseBonusRoute('kestrel-tow').ok).toBe(true);
    board(run, 'kestrel-tow');
    sim.state.zones['kestrel-chutes'].status = 'closed';
    expect(sim.leadBonusOut().ok).toBe(false);
    expect(sim.switchCharacter().ok).toBe(true);
    expect(sim.state.control.owner).toBe('moxie');
    const lift = LIFTS['kestrel-tow'];
    expect(pilot.runUntil(() => dist(sim.state.player.pos, lift.base) < 28
      && sim.state.guests.every((g) => dist(g.pos, lift.base) < 85)
      && !sim.state.moxie.aboard, 30)).toBe(true);
    expect(tourOf(sim).bonus?.stage).toBe('transfer');
    expect(sim.state.control.owner).toBe('lead');
    expect(pilot.runUntil(() => sim.state.waypoint?.label === 'Summit Station', 2)).toBe(true);
    expect(sim.checkCancelBonus()).toMatch(/Regroup.*Summit Station/);
    const summit = LIFTS['summit-express'].top;
    expect(moveUntil(run, summit, 16, () => false, 40)).toBe(true);
    expect(pilot.runUntil(() => sim.state.guests.every((g) => dist(g.pos, summit) < 95), 20)).toBe(true);
    expect(sim.checkCancelBonus()).toBeNull();
    expect(sim.cancelBonus().ok).toBe(true);
    expect(rideLine(run)).toBe(true);
    expect(finishTour(run)).toBe(true);
    expect(tourOf(sim).bonus?.stage).toBe('returned');
  });
});
