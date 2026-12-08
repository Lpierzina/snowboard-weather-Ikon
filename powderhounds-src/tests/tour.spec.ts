import { describe, expect, test } from 'vitest';
import { Autopilot } from '../src/sim/autopilot';
import { AID_UNLOAD } from '../src/sim/evacuation';
import { dist, pointInPolygon } from '../src/sim/geometry';
import { MissionSim } from '../src/sim/mission';
import { LANDMARKS, NODES, ZONES } from '../src/sim/resort';
import { ALTERNATE_SEED, DEFAULT_SEED, SCENARIOS, TOUR_FIVE_SEED, TOUR_LOADED_SEED, TOUR_SEED, TOUR_TEN_SEED, scenarioKind, tourGroupSize } from '../src/sim/scenario';
import { TourSim, isTour } from '../src/sim/tour';
import { TOUR_FEATURES, TOUR_PRESETS, TOUR_START, featureCovered, rideableSpot } from '../src/sim/tour-terrain';
import type { TourGuestStatus } from '../src/sim/types';
import type { TourPlan, TourRun } from './tour';
import { finishTour, gatherAndGo, moveUntil, musterTour, planTour, rejoinGroup, respondToAlert, rideLine, startTour, tourOf } from './tour';

const fresh = (seed: string): TourRun => {
  const sim = new TourSim(seed);
  return { sim, pilot: new Autopilot(sim) };
};

function playClean(seed: string, plan: TourPlan = {}): TourRun {
  const run = startTour(seed, plan);
  if (!rideLine(run, plan)) throw new Error(`the ride stopped in ${run.sim.state.phase}`);
  if (!finishTour(run)) throw new Error('no debrief');
  return run;
}

const statuses = (run: TourRun): TourGuestStatus[] => tourOf(run.sim).guests.map((g) => g.status);

describe('scenario registry', () => {
  test('the tour sits beside the two shifts, which are untouched, and ahead of the advanced tour', () => {
    expect(SCENARIOS.map((s) => s.seed).slice(0, 3)).toEqual([DEFAULT_SEED, ALTERNATE_SEED, TOUR_SEED]);
    expect(DEFAULT_SEED).toBe('STORMLINE-0412');
    expect(ALTERNATE_SEED).toBe('CLEARING-0907');
    expect(TOUR_SEED).toBe('KESTREL-TOUR-0601');
    expect(scenarioKind(DEFAULT_SEED)).toBe('shift');
    expect(scenarioKind(ALTERNATE_SEED)).toBe('shift');
    expect(scenarioKind(TOUR_SEED)).toBe('tour');
    expect(scenarioKind('kestrel-tour-0601')).toBe('tour');
    expect(scenarioKind('ANYTHING-ELSE')).toBe('shift');
  });

  test('a shift seed still builds a patrol shift with no tour state', () => {
    for (const seed of [DEFAULT_SEED, ALTERNATE_SEED]) {
      const sim = new MissionSim(seed);
      expect(sim.state.tour).toBeNull();
      expect(isTour(sim)).toBe(false);
      expect(sim.state.phase).toBe('briefing');
      expect(sim.checkHeadOut()).not.toBe('Meet the group at Summit Station instead');
    }
  });

  test('group size is seeded and stays between five and ten', () => {
    expect(tourGroupSize(TOUR_FIVE_SEED)).toBe(5);
    expect(tourGroupSize(TOUR_TEN_SEED)).toBe(10);
    for (let i = 0; i < 40; i++) {
      const n = tourGroupSize(`KESTREL-TOUR-${i}`);
      expect(n).toBeGreaterThanOrEqual(5);
      expect(n).toBeLessThanOrEqual(10);
      expect(tourGroupSize(`KESTREL-TOUR-${i}`)).toBe(n);
    }
  });
});

describe('planning the tour', () => {
  test('the briefing opens on a connected starter line through closed Kestrel Chutes', () => {
    const { sim } = fresh(TOUR_SEED);
    const t = tourOf(sim);
    expect(sim.state.phase).toBe('briefing');
    expect(t.stage).toBe('plan');
    expect(t.route[0].name).toBe('Summit Station');
    expect(t.route[t.route.length - 1].name).toBe('Base Lodge');
    expect(t.check.connected).toBe(true);
    expect(t.check.ok).toBe(false);
    expect(t.check.issues.every((i) => i.kind === 'closed')).toBe(true);
    expect(t.check.zones).toEqual(['kestrel-chutes', 'spruce-glades']);
    expect(sim.state.zones['kestrel-chutes'].status).toBe('closed');
    expect(sim.state.zones['spruce-glades'].status).toBe('open');
  });

  test('every starter line follows rideable ground through the named landmarks', () => {
    const { sim } = fresh(TOUR_SEED);
    const t = tourOf(sim);
    for (const preset of TOUR_PRESETS) {
      expect(sim.applyPreset(preset.id).ok).toBe(true);
      expect(t.check.connected, preset.id).toBe(true);
      expect(t.check.issues.filter((i) => i.kind !== 'closed'), preset.id).toEqual([]);
      for (const p of t.route) expect(rideableSpot(p.pos), `${preset.id}: ${p.name}`).toBe(true);
      // Summit Station, Spruce Glades, the Cache Road turn, Cache Road and Base Lodge are all on it.
      const near = (node: keyof typeof NODES): boolean => t.route.some((p) => dist(p.pos, NODES[node]) < 1);
      expect(near('glades-gate') && near('cache-turn') && near('junction') && near('tower-three') && near('plaza'), preset.id).toBe(true);
      // The line starts on the summit flat, a few turns from the top of the chair and clear of the station itself.
      expect(t.route[0].name).toBe('Summit Station');
      expect(dist(t.route[0].pos, TOUR_START)).toBeLessThan(1);
      expect(dist(TOUR_START, NODES.summit)).toBeLessThan(200);
      expect(t.check.zones.includes('spruce-glades'), preset.id).toBe(true);
    }
    expect(sim.applyPreset('homeward').ok).toBe(true);
    expect(t.check.ok).toBe(true);
  });

  test('markers can be placed, moved and removed, and the line is rechecked each time', () => {
    const { sim } = fresh(TOUR_SEED);
    const t = tourOf(sim);
    sim.applyPreset('homeward');
    const before = t.route.length;
    expect(sim.placeMarker('waypoint', { x: 2020, y: 1380 }).ok).toBe(true);
    expect(t.route.length).toBe(before + 1);
    expect(t.check.ok).toBe(true);
    const added = t.route.find((p) => dist(p.pos, { x: 2020, y: 1380 }) < 1)!;
    expect(added.regroup).toBe(false);
    expect(sim.toggleRegroup(added.id).ok).toBe(true);
    expect(added.regroup).toBe(true);

    // Onto rock: refused. Into the trees: the check says so and the group cannot be met.
    expect(sim.moveMarker(added.id, { x: 2262, y: 760 }).ok).toBe(false);
    expect(sim.moveMarker(added.id, { x: 2020, y: 1380 }).ok).toBe(true);
    expect(sim.placeMarker('waypoint', { x: 200, y: 200 }).ok).toBe(false);

    const hazards = t.hazards.length;
    expect(sim.placeMarker('cliff', { x: 2725, y: 1110 }).ok).toBe(true);
    expect(sim.placeMarker('no-entry', { x: 2610, y: 2690 }).ok).toBe(true);
    expect(t.hazards.length).toBe(hazards + 2);
    expect(t.guideNotes.find((n) => n.id === 'east-pocket')!.covered).toBe(true);
    expect(t.guideNotes.find((n) => n.id === 'glade-wells')!.covered).toBe(true);
    const cliff = t.hazards.find((h) => h.kind === 'cliff')!;
    expect(sim.moveMarker(cliff.id, { x: 1200, y: 3000 }).ok).toBe(true);
    expect(t.guideNotes.find((n) => n.id === 'east-pocket')!.covered).toBe(false);
    expect(sim.removeMarker(cliff.id).ok).toBe(true);
    expect(t.hazards.some((h) => h.id === cliff.id)).toBe(false);

    // The two ends are fixed.
    expect(sim.removeMarker(t.route[0].id).ok).toBe(false);
    expect(sim.moveMarker(t.route[t.route.length - 1].id, { x: 1500, y: 4000 }).ok).toBe(false);
    expect(sim.removeMarker(added.id).ok).toBe(true);
    expect(t.route.length).toBe(before);
  });

  test('a line broken by timber cannot be led', () => {
    const { sim } = fresh(TOUR_SEED);
    const t = tourOf(sim);
    sim.applyPreset('homeward');
    const gate = t.route.find((p) => p.name === 'Glades Gate')!;
    const turn = t.route.find((p) => p.name === 'Cache Road turn')!;
    for (const p of t.route.filter((q) => q.id !== gate.id && q.id !== turn.id && !q.fixed && q.pos.y > 2000 && q.pos.y < 2600)) sim.removeMarker(p.id);
    expect(sim.removeMarker(turn.id).ok).toBe(true);
    expect(t.check.connected).toBe(false);
    expect(t.check.issues.some((i) => i.kind === 'timber')).toBe(true);
    expect(sim.checkMeetGroup()).toMatch(/break/);
    expect(sim.meetGroup().ok).toBe(false);
  });

  test('the Ridge Cannon is the existing game action, and a quiet result does not open the terrain by itself', () => {
    const run = fresh(TOUR_SEED);
    const { sim, pilot } = run;
    const t = tourOf(sim);
    expect(sim.checkCannon('north-bowl')).toMatch(/not on today/);
    expect(sim.checkCharge()).toMatch(/hut/);
    expect(sim.fireCannon('kestrel-chutes').ok).toBe(true);
    pilot.run(8);
    const k = sim.state.zones['kestrel-chutes'];
    expect(k.status).toBe('needs-recheck');
    expect(k.released).toBeNull();
    expect(t.check.ok).toBe(false);
    expect(sim.reopenZone('kestrel-chutes').ok).toBe(false);
    expect(sim.sendTomas('kestrel-chutes').ok).toBe(true);
    expect(pilot.runUntil(() => k.status === 'rechecked', 400)).toBe(true);
    expect(t.check.ok).toBe(false);
    expect(sim.reopenZone('kestrel-chutes').ok).toBe(true);
    pilot.run(1);
    expect(t.check.ok).toBe(true);
    // The cannon moved no cliffs: the guide's notes still want their markers.
    expect(t.guideNotes.filter((n) => !n.covered).map((n) => n.id)).toEqual(['east-pocket', 'glade-wells']);
    expect(sim.state.zones['north-bowl'].status).toBe('closed');
    expect(sim.reopenZone('north-bowl').ok).toBe(false);
  });

  test('when the cannon releases Kestrel Chutes the main line stays shut and a reroute is offered', () => {
    const run = fresh(TOUR_LOADED_SEED);
    const { sim, pilot } = run;
    const t = tourOf(sim);
    expect(sim.fireCannon('kestrel-chutes').ok).toBe(true);
    pilot.run(8);
    const k = sim.state.zones['kestrel-chutes'];
    expect(k.released).toBe('controlled');
    expect(sim.sendTomas('kestrel-chutes').ok).toBe(true);
    expect(pilot.runUntil(() => k.status === 'rechecked', 400)).toBe(true);
    expect(sim.reopenZone('kestrel-chutes').ok).toBe(true);
    pilot.run(1);
    // Open, but the debris still lies across the main chute.
    expect(t.check.ok).toBe(false);
    expect(t.check.issues.some((i) => i.kind === 'debris')).toBe(true);

    // Hold at the summit: the group can be met, but not led onto that line.
    musterTour(run);
    expect(sim.checkLeadOut()).toMatch(/Reroute, or hold here/);
    expect(sim.leadOut().ok).toBe(false);
    expect(sim.applyPreset('homeward').ok).toBe(true);
    expect(t.check.ok).toBe(true);
    expect(sim.leadOut().ok).toBe(true);
    expect(rideLine(run)).toBe(true);
    expect(finishTour(run)).toBe(true);
    expect(statuses(run).every((s) => s === 'at-lodge')).toBe(true);
    expect(t.incidents).toEqual([]);
    expect(t.stats.closedSeconds).toBe(0);
  });
});

describe('meeting the group', () => {
  test('the Lead stands in front, the guests behind, and Moxie behind the last guest', () => {
    const run = fresh(TOUR_SEED);
    const { sim, pilot } = run;
    const t = tourOf(sim);
    planTour(run);
    expect(sim.state.guests.every((g) => g.state === 'away')).toBe(true);
    expect(sim.checkLeadOut()).toMatch(/Meet the group/);
    expect(sim.meetGroup().ok).toBe(true);
    expect(sim.state.phase).toBe('muster');
    pilot.run(2);

    const lead = sim.state.player;
    expect(dist(lead.pos, TOUR_START)).toBeLessThan(1);
    expect(dist(lead.pos, LANDMARKS['summit-station'].pos)).toBeLessThan(200);
    expect(lead.mode).toBe('ski');
    const along = (p: { x: number; y: number }): number => (p.x - lead.pos.x) * lead.facing.x + (p.y - lead.pos.y) * lead.facing.y;
    const behind = sim.state.guests.map((g) => along(g.pos));
    expect(behind.every((d) => d < -30)).toBe(true);
    expect(sim.state.guests.every((g) => dist(g.pos, NODES.summit) < 260)).toBe(true);
    expect(along(sim.state.moxie.pos)).toBeLessThan(Math.min(...behind));

    // A roster of distinct people, each with a beacon once it has been checked. Nobody is tracked.
    expect(new Set(t.guests.map((g) => g.name)).size).toBe(t.guests.length);
    expect(new Set(t.guests.map((g) => g.outfit)).size).toBe(t.guests.length);
    expect(new Set(t.guests.map((g) => g.kind)).size).toBe(2);
    expect(t.guests.some((g) => g.confidence > 0.7 && g.follow < 0.5)).toBe(true);
    expect(t.guests.some((g) => g.confidence < 0.4)).toBe(true);
    expect(t.guests.some((g) => g.ability < 0.3)).toBe(true);
    expect(t.guests.every((g) => !g.beacon)).toBe(true);
    expect(sim.checkLeadOut()).toMatch(/beacon/);
    expect(sim.confirmBeacons().ok).toBe(true);
    expect(t.guests.every((g) => g.beacon)).toBe(true);
    expect(t.beaconsChecked).toBe(true);

    // Nothing moves until the Lead chooses to go.
    const spots = sim.state.guests.map((g) => ({ ...g.pos }));
    sim.setMoveInput({ x: 0, y: 1 });
    pilot.run(4);
    sim.setMoveInput({ x: 0, y: 0 });
    expect(sim.state.phase).toBe('muster');
    expect(dist(lead.pos, TOUR_START)).toBeLessThan(1);
    sim.state.guests.forEach((g, i) => expect(dist(g.pos, spots[i])).toBeLessThan(0.01));
    expect(sim.leadOut().ok).toBe(true);
    expect(sim.state.phase).toBe('tour');
  });
});

describe('a clean run', () => {
  test('ends on a full headcount at Base Lodge with nothing forced on it', { timeout: 30000 }, () => {
    const run = playClean(TOUR_SEED);
    const { sim } = run;
    const t = tourOf(sim);
    expect(sim.state.phase).toBe('debrief');
    expect(statuses(run).every((s) => s === 'at-lodge')).toBe(true);
    expect(t.headcount).toMatchObject({ total: 7, atLodge: 7, handedOff: 0, separated: 0, awaitingRescue: 0 });
    expect(t.incidents).toEqual([]);
    expect(t.stats.warnings).toBe(0);
    expect(t.stats.falls).toBe(0);
    expect(t.stats.closedSeconds).toBe(0);
    expect(t.stats.exit).toBe('cache-road');
    expect(t.stats.regroupsSkipped).toEqual([]);
    expect(t.stats.regroupsGathered).toContain('Cache Road turn');
    expect(t.stats.powderTurns).toBeGreaterThan(30);
    expect(sim.state.zones['kestrel-chutes'].released).toBeNull();

    const d = sim.state.debrief!;
    expect(d.tour).toBeDefined();
    expect(d.tour!.headcount.length).toBe(7);
    expect(d.tour!.outcome).toMatch(/Clean run: all 7/);
    expect(d.tour!.incidents).toEqual([]);
    expect(d.rank).toBe('Lead Guide');
    expect(d.scores.map((s) => s.key)).toEqual(['plan', 'pace', 'group', 'response', 'headcount']);
    expect(d.scores.find((s) => s.key === 'headcount')!.score).toBe(100);
    // No line of the debrief is about how quickly anyone got down.
    for (const s of d.scores) for (const l of s.lines) expect(l.text).not.toMatch(/fast|quick|speed|record time/i);
  });

  test('is repeatable: the same seed and the same inputs give the same debrief', { timeout: 30000 }, () => {
    const a = playClean(TOUR_SEED);
    const b = playClean(TOUR_SEED);
    expect(b.sim.state.debrief).toEqual(a.sim.state.debrief);
    expect(tourOf(b.sim).guests).toEqual(tourOf(a.sim).guests);
  });

  test('the guests carve behind the Lead instead of sliding, with room between them', { timeout: 30000 }, () => {
    const run = startTour(TOUR_SEED);
    const { sim, pilot } = run;
    const t = tourOf(sim);
    gatherAndGoAt(run, 'Kestrel entrance');
    let leaned = 0;
    let closest = Infinity;
    let samples = 0;
    const until = (): boolean => {
      // Riding, not walking the climb to the entrance with their gear on a shoulder.
      const riding = sim.state.guests.filter((g) => g.state === 'skiing' && !g.hiking);
      for (const g of riding) if (Math.abs(g.lean) > 0.3) leaned++;
      samples += riding.length;
      for (let i = 0; i < riding.length; i++) for (let j = i + 1; j < riding.length; j++) closest = Math.min(closest, dist(riding[i].pos, riding[j].pos));
      return t.route.find((p) => p.name === 'Kestrel runout')!.reached;
    };
    rideLine(run, {}, until);
    expect(samples).toBeGreaterThan(200);
    expect(leaned / samples).toBeGreaterThan(0.4);
    expect(sim.state.guests.every((g) => g.edge > 2)).toBe(true);
    expect(closest).toBeGreaterThan(6);
    // Everyone is on snow, and nobody is ahead of the Lead.
    for (const g of sim.state.guests) expect(rideableSpot(g.pos)).toBe(true);
    pilot.run(0.1);
    expect(t.spread).toBeGreaterThan(40);
  });
});

function gatherAndGoAt(run: TourRun, name: string): void {
  const t = tourOf(run.sim);
  const point = t.route.find((p) => p.name === name && p.regroup)!;
  rideLine(run, {}, () => point.reached);
  expect(point.reached).toBe(true);
  expect(t.order).toBe('hold');
  expect(gatherAndGo(run)).toBe(true);
}

describe('group sizes', () => {
  for (const [seed, size] of [
    [TOUR_FIVE_SEED, 5],
    [TOUR_TEN_SEED, 10],
  ] as const) {
    test(`a group of ${size} musters, rides and is counted home`, { timeout: 30000 }, () => {
      const run = playClean(seed);
      const t = tourOf(run.sim);
      expect(t.guests.length).toBe(size);
      expect(run.sim.state.guests.length).toBe(size);
      expect(new Set(t.guests.map((g) => g.outfit)).size).toBe(size);
      expect(t.guests.filter((g) => g.kind === 'ski').length).toBeGreaterThanOrEqual(2);
      expect(t.guests.filter((g) => g.kind === 'board').length).toBeGreaterThanOrEqual(2);
      expect(t.headcount).toMatchObject({ total: size, atLodge: size, handedOff: 0 });
      expect(t.incidents).toEqual([]);
      expect(t.stats.falls).toBe(0);
      expect(run.sim.state.debrief!.tour!.headcount.length).toBe(size);
      expect(run.sim.state.debrief!.rank).toBe('Lead Guide');
    });
  }
});

describe('Hold / Regroup and Follow Me', () => {
  test('guests stop at a regroup point instead of chasing the Lead into the next sector', { timeout: 30000 }, () => {
    const run = startTour(TOUR_SEED);
    const { sim, pilot } = run;
    const t = tourOf(sim);
    const entrance = t.route.find((p) => p.name === 'Kestrel entrance')!;
    rideLine(run, {}, () => entrance.reached);
    expect(t.order).toBe('hold');
    expect(t.hold!.name).toBe('Kestrel entrance');
    // The Lead rides on into the chutes without a word.
    const runout = t.route.find((p) => p.name === 'Kestrel runout')!;
    moveUntil(run, t.route[t.route.indexOf(entrance) + 2].pos, 30, () => false);
    pilot.run(6);
    expect(t.hold!.gathered).toBe(t.hold!.of);
    for (const g of sim.state.guests) {
      expect(dist(g.pos, entrance.pos)).toBeLessThan(170);
      expect(pointInPolygon(g.pos, ZONES['kestrel-chutes'].polygon) && g.pos.y > 760).toBe(false);
    }
    expect(runout.reached).toBe(false);
    // Called on, they come.
    expect(sim.follow().ok).toBe(true);
    expect(t.order).toBe('follow');
    pilot.run(4);
    expect(sim.state.guests.some((g) => g.state === 'skiing')).toBe(true);
    expect(sim.hold().ok).toBe(true);
    expect(t.order).toBe('hold');
    expect(t.stats.holds).toBe(1);
    pilot.run(8);
    expect(sim.state.guests.every((g) => g.state === 'waiting')).toBe(true);
  });

  test('pushing the pace past the regroup points strings the group out and the slowest rider falls behind', { timeout: 30000 }, () => {
    const run = startTour(TOUR_SEED);
    const t = tourOf(run.sim);
    const slowest = [...t.guests].sort((a, b) => a.ability - b.ability)[0];
    let warned = false;
    rideLine(run, { regroup: false }, () => {
      warned ||= t.warnings.some((w) => w.kind === 'lagging' && w.guestId === slowest.id);
      return run.sim.state.phase !== 'tour';
    });
    expect(warned).toBe(true);
    expect(t.stats.regroupsSkipped.length).toBeGreaterThan(3);
    if (run.sim.state.phase === 'tour') finishTour(run, 300);
    const clean = playClean(TOUR_SEED);
    if (run.sim.state.debrief) expect(run.sim.state.debrief.total).toBeLessThan(clean.sim.state.debrief!.total);
  });
});

describe('a guest who misses the Cache Road turn', () => {
  function toTheTurn(mark?: TourPlan['mark']): TourRun {
    const run = fresh(TOUR_SEED);
    const t = tourOf(run.sim);
    planTour(run, { mark });
    // The Lead decides not to stop the group at the turn.
    const turn = t.route.find((p) => p.name === 'Cache Road turn')!;
    run.sim.toggleRegroup(turn.id);
    musterTour(run);
    run.sim.leadOut();
    rideLine(run, {}, () => t.warnings.some((w) => w.kind === 'missed-turn'));
    return run;
  }

  test('is telegraphed first, and one call brings them back', { timeout: 30000 }, () => {
    const run = toTheTurn();
    const { sim, pilot } = run;
    const t = tourOf(sim);
    const warning = t.warnings.find((w) => w.kind === 'missed-turn')!;
    expect(warning).toBeDefined();
    const guest = t.guests[warning.guestId];
    expect(guest.follow).toBe(Math.min(...t.guests.map((g) => g.follow)));
    expect(guest.status).toBe('with-group');
    expect(sim.state.phase).toBe('tour');
    expect(sim.state.moxie.cue).toMatch(/watching/);

    expect(sim.checkHold()).toBeNull();
    expect(sim.hold().ok).toBe(true);
    expect(t.warnings).toEqual([]);
    expect(t.stats.callBacks).toBe(1);
    pilot.run(12);
    expect(guest.status).toBe('with-group');
    expect(sim.follow().ok).toBe(true);
    expect(rideLine(run)).toBe(true);
    expect(finishTour(run)).toBe(true);
    expect(statuses(run).every((s) => s === 'at-lodge')).toBe(true);
    expect(t.incidents).toEqual([]);
  });

  test('is not silently counted: left alone they are lost, Moxie alerts, and the Lead brings them back', { timeout: 30000 }, () => {
    const run = toTheTurn();
    const { sim, pilot } = run;
    const t = tourOf(sim);
    const guest = t.guests[t.warnings.find((w) => w.kind === 'missed-turn')!.guestId];
    rideLine(run);
    expect(sim.state.phase).toBe('incident');
    expect(guest.status).toBe('separated');
    expect(t.alert!.guestIds).toEqual([guest.id]);
    expect(sim.state.radio.some((m) => m.from === 'Moxie' && m.text.includes(guest.name))).toBe(true);
    // The public state says where they were last seen, not where they are.
    expect(guest.lastSeen).not.toBeNull();
    expect(sim.state.guests[guest.id].state).toBe('away');
    expect(dist(sim.state.guests[guest.id].pos, guest.lastSeen!)).toBeLessThan(1);
    expect(dist(sim.debugReveal().people![0].buried, guest.lastSeen!)).toBeGreaterThan(100);

    // The Lead reaching the lodge alone finishes nothing.
    expect(t.headcount.separated).toBe(1);
    expect(sim.checkFollow()).toMatch(/Finish here first/);

    respondToAlert(run);
    expect(guest.status).toBe('with-group');
    expect(guest.incident).toBe('lost');
    expect(sim.state.phase).toBe('tour');
    rejoinGroup(run);
    expect(rideLine(run)).toBe(true);
    expect(finishTour(run)).toBe(true);
    pilot.run(0.1);
    expect(statuses(run).every((s) => s === 'at-lodge')).toBe(true);
    const d = sim.state.debrief!;
    expect(d.tour!.incidents.length).toBe(1);
    expect(d.tour!.headcount.find((h) => h.name === guest.name)!.how).toMatch(/found and brought back/);
    const clean = playClean(TOUR_SEED).sim.state.debrief!;
    expect(d.total).toBeLessThan(clean.total);
    // The best outcome is a clean run: bringing someone back is credited, and it is not that.
    expect(clean.rank).toBe('Lead Guide');
    expect(d.rank).not.toBe('Lead Guide');
  });
});

describe('a tree-well rescue', () => {
  test('Moxie locates, the Lead and Tomas rescue, and the handoff at the Base Aid Station counts the guest', { timeout: 30000 }, () => {
    const run = fresh(TOUR_SEED);
    const { sim, pilot } = run;
    const t = tourOf(sim);
    // The tree wells below the turn are left off the map, and the group is not stopped at the turn.
    planTour(run, { mark: ['east-pocket', 'chute-rib'] });
    sim.toggleRegroup(t.route.find((p) => p.name === 'Cache Road turn')!.id);
    musterTour(run);
    sim.leadOut();
    rideLine(run);
    expect(sim.state.phase).toBe('incident');
    const guest = t.guests[t.alert!.guestIds[0]];
    expect(guest.status).toBe('separated');
    expect(t.transport).toBeNull();
    const held = sim.state.guests.filter((g) => g.state !== 'away').map((g) => ({ ...g.pos }));

    // Moxie has already broken formation: she is not at heel.
    pilot.run(1);
    expect(['ranging', 'clue', 'interest', 'alert']).toContain(sim.state.moxie.state);

    const seen: TourGuestStatus[] = [guest.status];
    const step = sim.step.bind(sim);
    sim.step = (dt: number): void => {
      step(dt);
      if (seen[seen.length - 1] !== guest.status) seen.push(guest.status);
    };
    respondToAlert(run);
    expect(guest.incident).toBe('tree-well');
    expect(sim.state.phase).toBe('tour');
    expect(t.transport!.carrier).toBe('sled');
    expect(sim.state.tomas.state).toBe('transport');
    expect(sim.state.facts.moxieAlertAt).not.toBeNull();

    // The rest of the group stayed where they were told to wait.
    const now = sim.state.guests.filter((g) => g.state !== 'away' && g.id !== guest.id);
    // The file was walking the cat road, a little longer than it rides: closing up on the Lead is as far as anyone moved.
    now.forEach((g, i) => expect(dist(g.pos, held[i])).toBeLessThan(140));

    rejoinGroup(run);
    expect(rideLine(run)).toBe(true);
    expect(finishTour(run, 600)).toBe(true);
    expect(seen).toEqual(['separated', 'located', 'awaiting-rescue', 'handed-off']);
    expect(t.transport!.carrier).toBe('delivered');
    expect(dist(t.transport!.pos, NODES.aid)).toBeLessThan(1);
    expect(t.headcount).toMatchObject({ atLodge: t.guests.length - 1, handedOff: 1 });
    const d = sim.state.debrief!;
    expect(d.tour!.headcount.find((h) => h.name === guest.name)!.status).toBe('handed-off');
    expect(d.tour!.outcome).toMatch(/1 handed off at the Base Aid Station/);
    expect(d.rank).not.toBe('Lead Guide');
  });

  test('the debrief does not end while the patient is still on the sled', { timeout: 30000 }, () => {
    const run = fresh(TOUR_SEED);
    const { sim, pilot } = run;
    const t = tourOf(sim);
    planTour(run, { mark: ['east-pocket', 'chute-rib'] });
    sim.toggleRegroup(t.route.find((p) => p.name === 'Cache Road turn')!.id);
    musterTour(run);
    sim.leadOut();
    rideLine(run);
    respondToAlert(run, { snowcat: true });
    expect(sim.state.cat.state === 'enroute' || sim.state.cat.state === 'waiting').toBe(true);
    rejoinGroup(run);
    rideLine(run);
    // Whoever gets down first, the day is not over until both counts are in.
    let early = false;
    pilot.runUntil(() => {
      if (sim.state.phase === 'debrief' && t.headcount.handedOff + t.headcount.atLodge < t.headcount.total) early = true;
      return sim.state.phase === 'debrief';
    }, 900);
    expect(early).toBe(false);
    expect(sim.state.phase).toBe('debrief');
    expect(t.headcount.handedOff).toBe(1);
    expect(sim.state.facts.evacMode).toBe('snowcat');
    expect(sim.state.facts.cat.loadedWhere).not.toBeNull();
    // Ines pulled up in the marked bay out on the approach, clear of the building, and the guest was handed over at the door.
    expect(sim.state.cat).toMatchObject({ state: 'parked', at: 'aid', status: 'Snowcat at the Base Aid Station' });
    expect(dist(sim.state.cat.pos, AID_UNLOAD.center)).toBeLessThan(1e-6);
    expect(dist(sim.state.cat.pos, NODES.aid)).toBeGreaterThan(300);
    expect(t.transport).toMatchObject({ carrier: 'delivered', pos: NODES.aid });
  });
});

describe('an avalanche with more than one guest caught', () => {
  test('keeps the multi-person rescue flow, with Moxie ranging out again for the next one', { timeout: 60000 }, () => {
    const run = fresh(TOUR_LOADED_SEED);
    const { sim } = run;
    const t = tourOf(sim);
    // Opened on a recheck, against what the recheck said, with no cannon shot.
    planTour(run, { kestrel: 'recheck-only' });
    expect(sim.state.zones['kestrel-chutes'].estimate.min).toBeGreaterThanOrEqual(2);
    musterTour(run);
    sim.leadOut();
    rideLine(run);
    expect(sim.state.phase).toBe('incident');
    expect(t.alert!.kind).toBe('avalanche');
    expect(t.alert!.guestIds.length).toBeGreaterThan(1);
    expect(sim.state.people.length).toBe(t.alert!.guestIds.length);
    expect(sim.state.zones['kestrel-chutes'].released).toBe('natural');
    expect(sim.state.zones['kestrel-chutes'].status).toBe('closed');
    const caught = t.alert!.guestIds.map((id) => t.guests[id]);
    expect(caught.every((g) => g.status === 'separated')).toBe(true);

    respondToAlert(run);
    expect(sim.state.facts.rescues.length).toBe(caught.length);
    expect(sim.state.facts.moxieResumes).toBeGreaterThanOrEqual(1);
    expect(caught.every((g) => g.incident === 'avalanche')).toBe(true);
    expect(sim.state.phase).toBe('tour');

    // The way out does not cross the debris. Patrol flags the west chute and the marked line moves to it.
    const debris = ZONES['kestrel-chutes'].debrisPolygon;
    expect(t.check.ok).toBe(true);
    expect(t.check.issues).toEqual([]);
    expect(t.route.some((p) => p.name === 'Below the west chute' && p.regroup)).toBe(true);
    expect(t.route.filter((p) => !p.reached).some((p) => pointInPolygon(p.pos, debris))).toBe(false);
    expect(sim.state.radio.some((m) => m.from === 'Tomas' && /flagged the way out/.test(m.text))).toBe(true);
    // The group was held on a regroup point of its own, above the debris, not sent down through it.
    expect(t.incidents[0].heldAt).toMatch(/Kestrel Chutes/);
    expect(pointInPolygon(t.hold!.pos, debris)).toBe(false);

    rejoinGroup(run);
    let crossed = false;
    const step = sim.step.bind(sim);
    sim.step = (dt: number): void => {
      step(dt);
      if (sim.state.phase === 'tour' && sim.state.guests.some((g) => g.state !== 'away' && pointInPolygon(g.pos, debris))) crossed = true;
    };
    rideLine(run);
    expect(finishTour(run, 600)).toBe(true);
    expect(crossed).toBe(false);
    expect(t.stats.closedSeconds).toBe(0);
    expect(caught.every((g) => g.status === 'handed-off')).toBe(true);
    expect(t.headcount.handedOff).toBe(caught.length);
    expect(t.headcount.atLodge).toBe(t.guests.length - caught.length);
    const d = sim.state.debrief!;
    expect(d.tour!.incidents[0]).toMatch(/released under the group/);
    expect(d.suggestion.title).toMatch(/Test Kestrel Chutes/);
    expect(['Tail Guide', 'Trainee Guide']).toContain(d.rank);
  });

  test('leaves a line that was already clear of the debris as the Lead marked it', { timeout: 60000 }, () => {
    const run = fresh(TOUR_LOADED_SEED);
    const { sim } = run;
    const t = tourOf(sim);
    planTour(run, { preset: 'west-chute', kestrel: 'recheck-only' });
    musterTour(run);
    sim.leadOut();
    rideLine(run);
    expect(sim.state.phase).toBe('incident');
    expect(t.alert!.kind).toBe('avalanche');
    const ahead = t.route.filter((p) => !p.reached).map((p) => p.name);
    respondToAlert(run);
    expect(t.check.ok).toBe(true);
    expect(t.route.filter((p) => !p.reached).map((p) => p.name)).toEqual(ahead);
    expect(sim.state.radio.some((m) => m.from === 'Tomas' && /Your marked line stays clear/.test(m.text))).toBe(true);
    rejoinGroup(run);
    rideLine(run);
    expect(finishTour(run, 600)).toBe(true);
    expect(t.stats.closedSeconds).toBe(0);
    expect(t.headcount.atLodge + t.headcount.handedOff).toBe(t.guests.length);
  });

  test('never happens on a slope the cannon and the recheck cleared', { timeout: 30000 }, () => {
    const run = playClean(TOUR_SEED);
    expect(run.sim.state.zones['kestrel-chutes'].released).toBeNull();
    expect(tourOf(run.sim).incidents).toEqual([]);
  });
});

describe('hazards the plan leaves unmarked', () => {
  test('a confident guest drifts toward the untracked pocket, and can be called back', { timeout: 30000 }, () => {
    const run = startTour(TOUR_SEED, { mark: ['chute-rib', 'glade-wells'] });
    const { sim, pilot } = run;
    const t = tourOf(sim);
    expect(featureCovered(TOUR_FEATURES[0], t.hazards)).toBe(false);
    rideLine(run, {}, () => t.warnings.some((w) => w.kind === 'drifting'));
    const warning = t.warnings.find((w) => w.kind === 'drifting')!;
    expect(warning).toBeDefined();
    const guest = t.guests[warning.guestId];
    expect(guest.confidence).toBeGreaterThan(0.6);
    expect(sim.hold().ok).toBe(true);
    pilot.run(10);
    expect(guest.status).toBe('with-group');
    expect(t.warnings).toEqual([]);
    expect(sim.state.phase).toBe('tour');
  });

  test('ignored, the drift ends over the drop: an injury Tomas takes down by sled', { timeout: 30000 }, () => {
    const run = startTour(TOUR_SEED, { mark: ['chute-rib', 'glade-wells'] });
    const { sim } = run;
    const t = tourOf(sim);
    rideLine(run);
    expect(sim.state.phase).toBe('incident');
    const guest = t.guests[t.alert!.guestIds[0]];
    respondToAlert(run);
    expect(guest.incident).toBe('injury');
    rejoinGroup(run);
    rideLine(run);
    expect(finishTour(run, 600)).toBe(true);
    expect(guest.status).toBe('handed-off');
    expect(sim.state.debrief!.connections.some((c) => c.effect.includes(guest.name))).toBe(true);
  });

  test('marking the hazards is what stops it', { timeout: 30000 }, () => {
    const run = playClean(TOUR_SEED);
    expect(tourOf(run.sim).stats.warnings).toBe(0);
  });
});

describe('closed terrain', () => {
  test('the careful guests stop at the rope and the tour scores nothing for going in', { timeout: 30000 }, () => {
    const run = fresh(TOUR_SEED);
    const { sim, pilot } = run;
    const t = tourOf(sim);
    // Plan round the chutes, then ride for them anyway.
    planTour(run, { preset: 'homeward', kestrel: 'none' });
    musterTour(run);
    expect(sim.leadOut().ok).toBe(true);
    const chute = TOUR_PRESETS[0].points;
    for (const p of chute.slice(1, 4)) moveUntil(run, p.pos, 30, () => false);
    pilot.run(2);
    // Off the marked line: someone careful has stopped rather than guess, and Moxie is watching them.
    const stopped = t.guests.filter((g) => g.trouble === 'stopped');
    expect(stopped.length).toBeGreaterThan(0);
    expect(stopped.every((g) => g.confidence < 0.4)).toBe(true);
    expect(t.offRoute).toBe(true);
    // A call gets them moving, and the Lead goes under the rope.
    expect(sim.follow().ok).toBe(true);
    expect(t.guests.some((g) => g.trouble === 'stopped')).toBe(false);
    for (const p of chute.slice(4, 6)) moveUntil(run, p.pos, 30, () => false);
    // The way to the rope climbs, and the guests walk it: give the careful ones time to get there and stop.
    for (let i = 0; i < 60 && t.guests.some((g) => g.confidence < 0.5 && g.trouble === null); i++) pilot.run(1);
    pilot.run(8);
    expect(sim.state.zones['kestrel-chutes'].status).toBe('closed');
    expect(t.stats.closedSeconds).toBeGreaterThan(1);
    const careful = t.guests.filter((g) => g.confidence < 0.5);
    expect(careful.length).toBeGreaterThan(0);
    for (const g of careful) {
      expect(['refusing', 'stopped']).toContain(g.trouble);
      expect(pointInPolygon(sim.state.guests[g.id].pos, ZONES['kestrel-chutes'].polygon)).toBe(false);
    }
    // Nothing is earned in there: the same plan ridden as marked scores higher.
    const inside = t.stats.closedSeconds;
    const marked = playClean(TOUR_SEED, { preset: 'homeward', kestrel: 'none' });
    expect(tourOf(marked.sim).stats.closedSeconds).toBe(0);
    expect(inside).toBeGreaterThan(0);
    expect(marked.sim.state.debrief!.scores.find((c) => c.key === 'group')!.score).toBe(100);
  });
});
