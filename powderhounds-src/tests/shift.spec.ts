import { describe, expect, test } from 'vitest';
import { Autopilot, DEBRIS_ENTRY } from '../src/sim/autopilot';
import { CAT_BASE_NODE, CAT_STAGED_NODE, EVAC, catRouteLength } from '../src/sim/evacuation';
import { dist, pointInPolygon } from '../src/sim/geometry';
import { MissionSim, TUNING } from '../src/sim/mission';
import { EDGES, LANDMARKS, NODES, ZONES, nearestOnNetwork } from '../src/sim/resort';
import { ALTERNATE_SEED, DEFAULT_SEED, patternForSeed } from '../src/sim/scenario';
import { PHASE_TRANSITIONS } from '../src/sim/types';
import type { Phase, ScoreCard } from '../src/sim/types';
import { briefing, evacuate, opening, playShift, respond, rescue, search } from './shift';
import { toMetres } from '../src/sim/units';

const BOWL_TRAVERSE = EDGES.find((e) => e.id === 'bowl-traverse')!.points;
const score = (sim: MissionSim, key: ScoreCard['key']): number => sim.state.debrief!.scores.find((s) => s.key === key)!.score;

describe('the morning snowcat decision pays off in the rescue', () => {
  const staged = playShift(DEFAULT_SEED, { stageCat: true, evac: 'snowcat' });
  const base = playShift(DEFAULT_SEED, { stageCat: false, evac: 'snowcat' });
  const a = staged.sim.state;
  const b = base.sim.state;

  test('the helicopter grounds in both runs and both runs are won', () => {
    for (const s of [a, b]) {
      expect(s.phase).toBe('debrief');
      expect(s.weather.ceiling).toBe('grounded');
      expect(s.heli.state).toBe('grounded');
      expect(s.facts.heliGroundedAt).not.toBeNull();
      expect(s.facts.heliFlyable).toBe(false);
      expect(s.facts.evacMode).toBe('snowcat');
      expect(s.patient?.carrier).toBe('snowcat');
      expect(s.facts.deliveredAt).not.toBeNull();
      expect(s.debrief).not.toBeNull();
    }
    expect(staged.sim.checkCallHelicopter()).toMatch(/Grounded|Already|over/);
  });

  test('everything before the call is identical: only the staging input differed', () => {
    expect(a.facts.strikeAt).toBe(b.facts.strikeAt);
    expect(a.facts.excavatedAt).toBe(b.facts.excavatedAt);
    expect(a.facts.stabilizedAt).toBe(b.facts.stabilizedAt);
    expect(a.facts.pings).toBe(b.facts.pings);
    expect(a.facts.cat.calledAt).toBe(b.facts.cat.calledAt);
    expect(a.facts.vitalityAtStabilized).toBe(b.facts.vitalityAtStabilized);
    expect(a.facts.recon).toEqual(b.facts.recon);
  });

  test('the staged cat is physically at Timberline Cache and has a much shorter climb', () => {
    const fresh = new MissionSim(DEFAULT_SEED);
    fresh.decideSnowcat(true);
    expect(dist(fresh.state.cat.pos, NODES.cache)).toBeLessThan(20);
    expect(dist(fresh.state.cat.pos, LANDMARKS['timberline-cache'].pos)).toBeLessThan(160);
    fresh.decideSnowcat(false);
    expect(dist(fresh.state.cat.pos, NODES.plaza)).toBeLessThan(90);

    expect(a.facts.cat.from).toBe(CAT_STAGED_NODE);
    expect(b.facts.cat.from).toBe(CAT_BASE_NODE);
    expect(a.facts.cat.routeLength).toBeCloseTo(catRouteLength(CAT_STAGED_NODE), 5);
    expect(b.facts.cat.routeLength).toBeCloseTo(catRouteLength(CAT_BASE_NODE), 5);
    expect(b.facts.cat.routeLength - a.facts.cat.routeLength).toBeGreaterThan(2000);
  });

  test('staging measurably shortens the ground evacuation and the patient arrives in better shape', () => {
    const climbA = a.facts.cat.arrivedAt! - a.facts.cat.calledAt!;
    const climbB = b.facts.cat.arrivedAt! - b.facts.cat.calledAt!;
    expect(climbA).toBeCloseTo(a.facts.cat.routeLength / EVAC.catClimbSpeed, 0);
    expect(climbB).toBeCloseTo(b.facts.cat.routeLength / EVAC.catClimbSpeed, 0);
    expect(climbB - climbA).toBeGreaterThan(40);

    const evacA = a.facts.deliveredAt! - a.facts.stabilizedAt!;
    const evacB = b.facts.deliveredAt! - b.facts.stabilizedAt!;
    expect(evacB - evacA).toBeGreaterThan(20);
    expect(a.clock.incident!).toBeLessThan(b.clock.incident! - 20);
    expect(a.facts.vitalityAtDelivery!).toBeGreaterThan(b.facts.vitalityAtDelivery! + 3);
    // The staged cat was waiting; the base cat kept the patient waiting.
    expect(a.facts.cat.arrivedAt!).toBeLessThan(a.facts.cat.patientAtPickupAt!);
    expect(b.facts.cat.arrivedAt!).toBeGreaterThan(b.facts.cat.patientAtPickupAt!);
  });

  test('the debrief names the actual difference, with numbers from this run', () => {
    const lineA = a.debrief!.connections[0];
    const lineB = b.debrief!.connections[0];
    expect(lineA.cause).toMatch(/staging the snowcat at Timberline Cache/);
    expect(lineB.cause).toMatch(/left the snowcat at Base Lodge/);
    expect(lineA.effect).toContain('Called from Timberline Cache');
    expect(lineB.effect).toContain('Called from Base Lodge');
    expect(lineA.effect).toMatch(/already waiting when you towed the sled in/);
    expect(lineB.effect).toMatch(/the patient waited \d:\d\d in the open/);
    expect(lineA.effect).not.toBe(lineB.effect);
    // The climb distance printed is the one the cat drove.
    const printed = (text: string): number => Number(/climbed (\d+) m/.exec(text)![1]);
    expect(Math.abs(printed(lineA.effect) - toMetres(a.facts.cat.routeLength))).toBeLessThan(10);
    expect(Math.abs(printed(lineB.effect) - toMetres(b.facts.cat.routeLength))).toBeLessThan(10);
    // Staging is not a hidden bonus: it only shows up through delivery, and it costs an observation.
    expect(score(staged.sim, 'delivery')).toBeGreaterThan(score(base.sim, 'delivery'));
    expect(score(staged.sim, 'decisions')).toBe(score(base.sim, 'decisions'));
    expect(score(staged.sim, 'rescue')).toBe(score(base.sim, 'rescue'));
    expect(b.debrief!.suggestion.title).toBe('Stage the snowcat at Timberline Cache');
    expect(b.debrief!.suggestion.text).toMatch(/waited \d:\d\d on the open sled/);
    expect(a.debrief!.suggestion.title).not.toBe(b.debrief!.suggestion.title);
  });

  test('the debrief timeline runs from the briefing choice to the delivery', () => {
    const texts = a.debrief!.timeline.map((t) => t.text);
    const order = [/Snowcat staged at Timberline Cache/, /Ridge Cannon on North Bowl: release/, /Helicopter grounded/, /Dispatch: burial reported/, /Moxie alerted/, /Echo Probe strike/, /Snowcat called from Timberline Cache/, /delivered to the Base Aid Station by snowcat/];
    let cursor = -1;
    for (const pattern of order) {
      const index = texts.findIndex((t, i) => i > cursor && pattern.test(t));
      expect(index, `${pattern} after entry ${cursor}`).toBeGreaterThan(cursor);
      cursor = index;
    }
    expect(a.debrief!.scores.map((s) => s.key)).toEqual(['preparedness', 'decisions', 'crew', 'rescue', 'delivery']);
    expect(a.debrief!.suggestion.text.length).toBeGreaterThan(40);
  });
});

describe('every evacuation path is playable', () => {
  test('the hand-towed sled down the groomed route works with no vehicle at all, and is the slowest ground option', () => {
    const sled = playShift(DEFAULT_SEED, { stageCat: false, evac: 'sled' });
    const cat = playShift(DEFAULT_SEED, { stageCat: true, evac: 'snowcat' });
    expect(sled.sim.state.phase).toBe('debrief');
    expect(sled.sim.state.facts.evacMode).toBe('sled');
    expect(sled.sim.state.facts.cat.calledAt).toBeNull();
    expect(sled.sim.state.facts.towDistance).toBeGreaterThan(4000);
    const sledEvac = sled.sim.state.facts.deliveredAt! - sled.sim.state.facts.stabilizedAt!;
    const catEvac = cat.sim.state.facts.deliveredAt! - cat.sim.state.facts.stabilizedAt!;
    expect(sledEvac).toBeGreaterThan(catEvac + 20);
    expect(sled.sim.state.debrief!.connections[0].effect).toMatch(/towed the sled \d+ m by hand/);
  });

  test('the alternate seed has flyable weather and completes an airlift from the landing zone', () => {
    expect(patternForSeed(ALTERNATE_SEED)).toBe('clearing');
    const air = playShift(ALTERNATE_SEED, {
      stageCat: false,
      evac: 'helicopter',
      recon: [{ kind: 'field', zoneId: 'kestrel-chutes' }],
      close: ['kestrel-chutes'],
      cannonAndRecheck: 'kestrel-chutes',
    });
    const s = air.sim.state;
    expect(s.phase).toBe('debrief');
    expect(s.weather.ceiling).toBe('flyable');
    expect(s.facts.heliFlyable).toBe(true);
    expect(s.facts.evacMode).toBe('helicopter');
    expect(s.facts.heli.landedAt).not.toBeNull();
    expect(s.facts.heli.handoffAt).toBe(s.facts.deliveredAt);
    expect(s.patient?.carrier).toBe('helicopter');
    expect(s.debrief!.headline).toMatch(/flown out from Bench Landing Zone/);
    expect(s.debrief!.connections[0].effect).toMatch(/helicopter was flying/);
  });

  test('the alternate seed can still go by ground', () => {
    const ground = playShift(ALTERNATE_SEED, { stageCat: true, evac: 'snowcat', recon: [{ kind: 'field', zoneId: 'kestrel-chutes' }], close: ['kestrel-chutes'], cannonAndRecheck: 'kestrel-chutes' });
    expect(ground.sim.state.phase).toBe('debrief');
    expect(ground.sim.state.facts.evacMode).toBe('snowcat');
    const sled = playShift(ALTERNATE_SEED, { stageCat: false, evac: 'sled', close: [], cannonAndRecheck: null, recon: [] });
    expect(sled.sim.state.facts.evacMode).toBe('sled');
  });

  test('the helicopter needs weather, a confirmed patient and a clear pad', () => {
    const sim = new MissionSim(ALTERNATE_SEED);
    expect(sim.checkCallHelicopter()).toBe('The helicopter launches for a confirmed patient');
    const plan = { stageCat: false, evac: 'helicopter' as const, close: [], cannonAndRecheck: null, recon: [] };
    briefing(sim, plan);
    const run = { sim, pilot: new Autopilot(sim) };
    opening(run, plan);
    expect(sim.checkCallHelicopter()).toBe('The helicopter launches once a location is confirmed');
    respond(run, plan);
    search(run, plan);
    expect(sim.checkCallHelicopter()).toBeNull();
    // A snowcat parked on the pad makes the site unusable.
    const parked = { ...sim.state.cat.pos };
    sim.state.cat.pos = { ...LANDMARKS['bench-lz'].pos };
    expect(sim.checkCallHelicopter()).toBe('Landing zone not clear: snowcat on the pad');
    sim.state.cat.pos = parked;
    rescue(run, plan);
    expect(sim.state.heli.state).toBe('inbound');
    expect(sim.checkCallHelicopter()).toBe('Already inbound');
  });

  test('the snowmobile cannot cross dense debris or carry a patient; the snowcat cannot leave its roads', () => {
    const sim = new MissionSim(DEFAULT_SEED);
    const plan = { stageCat: true, evac: 'snowcat' as const };
    briefing(sim, plan);
    const run = { sim, pilot: new Autopilot(sim) };
    opening(run, plan);
    // North Bowl was cannoned: its debris lies across Bowl Traverse.
    run.pilot.rideTo('bowl-gate');
    const reached = run.pilot.rideTo('rope-gate');
    expect(reached).toBe(false);
    expect(sim.state.player.mode).toBe('snowmobile');
    expect(pointInPolygon(sim.state.player.pos, ZONES['north-bowl'].debrisPolygon)).toBe(false);
    expect(sim.drainEvents().some((e) => e.kind === 'toast' && /Dense debris/.test(e.text))).toBe(true);

    const approach = respond(run, plan);
    expect(approach).toBe('rope-gate');
    search(run, plan);
    rescue(run, plan);
    expect(sim.state.player.mode).toBe('towing');
    // Tow back out past the parked snowmobile: it will not take the sled.
    run.pilot.follow([...DEBRIS_ENTRY['rope-gate']].reverse(), 16);
    run.pilot.follow(BOWL_TRAVERSE.filter((p) => p.x < sim.state.snowmobile.pos.x - 10), 16);
    run.pilot.moveTo(sim.state.snowmobile.pos, 14, 60);
    expect(dist(sim.state.player.pos, sim.state.snowmobile.pos)).toBeLessThan(TUNING.mountRange);
    expect(sim.currentInteraction()).toMatchObject({ id: 'mount', ok: false, reason: 'The snowmobile cannot carry a patient' });
    expect(sim.interact().ok).toBe(false);
    expect(sim.state.player.mode).toBe('towing');

    // Load the cat and try to drive it off the road toward the gully.
    run.pilot.follow(BOWL_TRAVERSE.filter((p) => p.x > sim.state.player.pos.x + 10), 16);
    run.pilot.moveTo(NODES['bowl-bench'], 30, 200);
    run.pilot.runUntil(() => sim.state.cat.state === 'waiting', 240);
    run.pilot.moveTo(sim.state.cat.pos, 60, 60);
    expect(sim.currentInteraction()).toMatchObject({ id: 'load-snowcat', ok: true });
    expect(sim.interact()).toEqual({ ok: true });
    // Loading secures the patient. Driving is a second, explicit step from the snow beside the machine.
    expect(sim.state.player.mode).toBe('foot');
    expect(sim.state.patient?.carrier).toBe('snowcat');
    expect(sim.currentInteraction()).toMatchObject({ id: 'drive-snowcat', label: 'Drive Evacuation Snowcat', ok: true });
    expect(sim.interact()).toEqual({ ok: true });
    expect(sim.state.player.mode).toBe('snowcat');
    const start = { ...sim.state.player.pos };
    run.pilot.moveTo(NODES['hourglass-toe'], 20, 20);
    expect(dist(sim.state.player.pos, NODES['bowl-bench'])).toBeLessThan(EVAC.catCorridor + 5);
    // Held toward the gully for as long as it takes to turn round and run out of road: it reaches the edge and no farther.
    const toe = NODES['hourglass-toe'];
    const gap = dist(start, toe);
    for (let i = 0; i < 20 * 30; i++) {
      sim.setMoveInput({ x: toe.x - sim.state.player.pos.x, y: toe.y - sim.state.player.pos.y });
      sim.step(1 / 30);
    }
    sim.setMoveInput({ x: 0, y: 0 });
    expect(dist(sim.state.player.pos, toe)).toBeLessThan(gap - 20);
    expect(dist(sim.state.player.pos, NODES['bowl-bench'])).toBeLessThan(EVAC.catCorridor + 5);
    expect(nearestOnNetwork(sim.state.player.pos, 'snowcat')?.distance).toBeLessThan(EVAC.catCorridor + 1);
    expect(sim.state.cat.pos).toEqual(sim.state.player.pos);
    expect(sim.state.patient?.carrier).toBe('snowcat');
  });
});

describe('scoring follows what happened', () => {
  test('control work that was not needed is not rewarded', () => {
    const plan = { stageCat: true, evac: 'snowcat' as const };
    const clean = playShift(DEFAULT_SEED, plan);

    const sim = new MissionSim(DEFAULT_SEED);
    briefing(sim, plan);
    const run = { sim, pilot: new Autopilot(sim) };
    sim.closeZone('kestrel-chutes');
    sim.fireCannon('kestrel-chutes');
    expect(sim.state.facts.mitigations[0].released).toBe(false);
    sim.reportTerrainSet();
    run.pilot.runUntil(() => sim.state.phase === 'incident', 30);
    const approach = respond(run, plan);
    search(run, plan);
    rescue(run, plan);
    evacuate(run, plan, approach);

    expect(sim.state.phase).toBe('debrief');
    expect(score(sim, 'decisions')).toBeLessThan(score(clean.sim, 'decisions'));
    const kestrel = sim.state.debrief!.scores.find((s) => s.key === 'decisions')!.lines[1];
    expect(kestrel.text).toMatch(/Kestrel Chutes: Ridge Cannon got no result because the slope was Low/);
    expect(kestrel.points).toBeLessThan(kestrel.max / 2);
    expect(sim.state.debrief!.suggestion.title).toBe('Look at Kestrel Chutes before spending control work');
  });

  test('a shortcut through restricted terrain is recorded and scores worse', () => {
    // Standing by at Bowl Gate, the closed bowl is the direct line to the gully.
    const plan = { stageCat: true, evac: 'snowcat' as const, cannonAndRecheck: null, standby: 'bowl-gate' as const };
    const safe = playShift(DEFAULT_SEED, plan);
    const shortcut = playShift(DEFAULT_SEED, { ...plan, approach: 'rope-gate' });
    expect(safe.sim.state.facts.response.entry).toBe('toe');
    expect(shortcut.sim.state.facts.response.entry).toBe('rope-gate');
    expect(safe.sim.state.facts.restricted.length).toBe(0);
    expect(shortcut.sim.state.facts.restricted.length).toBeGreaterThan(0);
    expect(shortcut.sim.state.facts.restrictedSeconds).toBeGreaterThan(2);
    expect(score(shortcut.sim, 'crew')).toBeLessThan(score(safe.sim, 'crew') - 30);
    expect(shortcut.sim.state.debrief!.total).toBeLessThan(safe.sim.state.debrief!.total);
    expect(shortcut.sim.state.debrief!.connections[1].effect).toMatch(/cut through restricted terrain/);
    // Keeping North Bowl closed all shift was a valid decision.
    expect(safe.sim.state.debrief!.scores.find((s) => s.key === 'decisions')!.lines[0].text).toMatch(/closure held/);
    expect(score(safe.sim, 'decisions')).toBe(100);
  });

  test('riding the ridge roads to either control point past closed terrain is never logged as entering it', () => {
    const bowl = playShift(DEFAULT_SEED, { stageCat: true, evac: 'snowcat' });
    const chutes = playShift(ALTERNATE_SEED, {
      stageCat: false,
      recon: [{ kind: 'field', zoneId: 'kestrel-chutes' }],
      close: ['kestrel-chutes'],
      cannonAndRecheck: 'kestrel-chutes',
      evac: 'helicopter',
    });
    for (const run of [bowl, chutes]) {
      expect(run.sim.state.facts.rechecks.length).toBe(1);
      expect(run.sim.state.facts.restricted).toEqual([]);
      expect(score(run.sim, 'crew')).toBe(100);
    }
  });

  test('a morning drone photo of Hourglass tightens the first search area', () => {
    const blind = playShift(DEFAULT_SEED, { stageCat: true, evac: 'snowcat', recon: [{ kind: 'field', zoneId: 'north-bowl' }] });
    const intel = playShift(DEFAULT_SEED, { stageCat: true, evac: 'snowcat', recon: [{ kind: 'drone', zoneId: 'hourglass' }, { kind: 'drone', zoneId: 'spruce-glades' }] });
    expect(blind.sim.state.facts.searchRadius).toBe(300);
    expect(intel.sim.state.facts.searchRadius).toBe(210);
    expect(intel.sim.debugReveal().buried).toEqual(blind.sim.debugReveal().buried);
    expect(intel.sim.state.debrief!.connections.some((c) => /search area instead of 60 m/.test(c.effect))).toBe(true);
  });
});

describe('replay, pause and state machine', () => {
  test('the same seed with the same inputs replays identically', () => {
    const plan = { stageCat: true, evac: 'snowcat' as const };
    const one = playShift(DEFAULT_SEED, plan);
    const two = playShift(DEFAULT_SEED, plan);
    expect(JSON.stringify(two.sim.state)).toBe(JSON.stringify(one.sim.state));
    expect(two.sim.debugReveal()).toEqual(one.sim.debugReveal());
    const other = playShift(ALTERNATE_SEED, { stageCat: true, evac: 'snowcat', close: [], cannonAndRecheck: null, recon: [] });
    expect(other.sim.debugReveal().buried).not.toEqual(one.sim.debugReveal().buried);
  });

  test('pausing freezes the clocks, the weather, Moxie, the snowcat and every cooldown', () => {
    const sim = new MissionSim(DEFAULT_SEED);
    const plan = { stageCat: true, evac: 'snowcat' as const };
    briefing(sim, plan);
    const run = { sim, pilot: new Autopilot(sim) };
    sim.fireCannon('north-bowl');
    run.pilot.run(2);
    sim.setPaused(true);
    let frozen = JSON.stringify(sim.state);
    run.pilot.run(30);
    expect(JSON.stringify(sim.state)).toBe(frozen);
    expect(sim.state.cannonCooldown).toBeGreaterThan(TUNING.cannonCooldown - 3);
    expect(sim.state.slides[0].progress).toBeLessThan(0.5);
    // Commands are refused while paused, with a reason.
    expect(sim.closeZone('kestrel-chutes')).toEqual({ ok: false, reason: 'Paused' });
    expect(sim.interact()).toEqual({ ok: false, reason: 'Paused' });
    expect(sim.abilities().every((ab) => !ab.ok && ab.reason === 'Paused')).toBe(true);
    sim.setPaused(false);
    run.pilot.run(1);
    expect(JSON.stringify(sim.state)).not.toBe(frozen);

    // Mid-search: Moxie, the incident clock and the buried guest's reserve all stop.
    sim.reportTerrainSet();
    run.pilot.runUntil(() => sim.state.phase === 'incident', 30);
    respond(run, plan);
    sim.sendMoxieTo(sim.state.incident!.searchArea.center);
    run.pilot.run(1);
    sim.setPaused(true);
    frozen = JSON.stringify(sim.state);
    const clock = sim.state.clock.incident;
    run.pilot.run(60);
    expect(JSON.stringify(sim.state)).toBe(frozen);
    expect(sim.state.clock.incident).toBe(clock);
    expect(sim.state.weather.label).toBe('Whiteout pulse');
    sim.setPaused(false);

    // Mid-evacuation: the snowcat stops climbing.
    search(run, plan);
    rescue(run, plan);
    run.pilot.run(3);
    expect(sim.state.cat.state).toBe('enroute');
    sim.setPaused(true);
    const remaining = sim.state.cat.remaining;
    const vitality = sim.state.patient!.vitality;
    run.pilot.run(60);
    expect(sim.state.cat.remaining).toBe(remaining);
    expect(sim.state.patient!.vitality).toBe(vitality);
    expect(sim.state.facts.pausedCount).toBe(3);
  });

  test('weather changes on the simulation clock, not the wall clock', () => {
    const sim = new MissionSim(DEFAULT_SEED);
    sim.decideSnowcat(false);
    sim.headOut();
    expect(sim.state.weather.label).toBe('Storm lull');
    sim.setPaused(true);
    for (let i = 0; i < 400; i++) sim.step(1);
    expect(sim.state.weather.label).toBe('Storm lull');
    expect(sim.state.clock.openingRemaining).toBe(TUNING.openingSeconds);
    sim.setPaused(false);
    const pilot = new Autopilot(sim);
    pilot.run(TUNING.openingSeconds * 0.6);
    expect(sim.state.weather.label).toBe('Wind building');
    expect(sim.state.heli.state).toBe('standby');
    pilot.run(TUNING.openingSeconds * 0.4 + 1);
    expect(sim.state.phase).toBe('storm');
    expect(sim.state.weather.label).toBe('Whiteout pulse');
    expect(sim.state.heli.state).toBe('grounded');
    expect(sim.state.liftRunning).toBe(false);
  });

  test('phases only ever move forward through the declared transitions', () => {
    const order: Phase[] = ['briefing', 'opening', 'storm', 'incident', 'evacuation', 'debrief'];
    for (let i = 0; i < order.length; i++) expect(PHASE_TRANSITIONS[order[i]]).toEqual(i + 1 < order.length ? [order[i + 1]] : []);

    const sim = new MissionSim(DEFAULT_SEED);
    const seen: Phase[] = [sim.state.phase];
    const plan = { stageCat: true, evac: 'snowcat' as const };
    briefing(sim, plan);
    const run = { sim, pilot: new Autopilot(sim) };
    const watch = (): void => {
      for (const e of sim.drainEvents()) if (e.kind === 'phase') seen.push(e.phase);
    };
    watch();
    opening(run, plan);
    watch();
    expect(sim.headOut().ok).toBe(false);
    expect(sim.checkReport()).toBe('Nothing to report yet');
    expect(seen).toEqual(['briefing', 'opening', 'storm', 'incident']);
  });

  test('all seven tools do real work somewhere across the two documented seeds', () => {
    const def = playShift(DEFAULT_SEED, { stageCat: true, evac: 'snowcat', recon: [{ kind: 'drone', zoneId: 'hourglass' }, { kind: 'drone', zoneId: 'spruce-glades' }] });
    const alt = playShift(ALTERNATE_SEED, { stageCat: false, evac: 'helicopter', recon: [{ kind: 'field', zoneId: 'kestrel-chutes' }], close: ['kestrel-chutes'], cannonAndRecheck: 'kestrel-chutes' });
    const d = def.sim.state;
    const a = alt.sim.state;
    // Snowmobile: the response covered far more ground than walking allows in the time.
    expect(d.facts.response.distance / (d.facts.response.arrivedAt! - d.facts.dispatchAt!)).toBeGreaterThan(TUNING.speedFootPacked);
    // Snowcat
    expect(d.facts.cat.driveDistance).toBeGreaterThan(3000);
    // Moxie
    expect(d.facts.moxieAlertAt).not.toBeNull();
    // Drone
    expect(d.facts.recon.filter((r) => r.kind === 'drone').length).toBe(2);
    expect(d.facts.intel).toBe(true);
    // Ridge Cannon
    expect(d.facts.mitigations.some((m) => m.tool === 'ridge-cannon' && m.released)).toBe(true);
    // Helicopter
    expect(a.facts.evacMode).toBe('helicopter');
    // Patrol Charge, on the alternate seed's loaded zone.
    const sim = new MissionSim(ALTERNATE_SEED);
    sim.decideSnowcat(false);
    sim.closeZone('kestrel-chutes');
    sim.headOut();
    const pilot = new Autopilot(sim);
    expect(pilot.rideTo('kestrel-notch')).toBe(true);
    expect(sim.useCharge().ok).toBe(true);
    expect(sim.state.facts.mitigations[0]).toMatchObject({ tool: 'patrol-charge', zoneId: 'kestrel-chutes', released: true });
    expect(sim.state.zones['kestrel-chutes'].status).toBe('needs-recheck');
  });

  test('every ability reports a short reason whenever it is unavailable', () => {
    const sim = new MissionSim(DEFAULT_SEED);
    const check = (): void => {
      for (const ab of sim.abilities(null)) {
        if (!ab.ok) {
          expect(ab.reason.length, ab.id).toBeGreaterThan(3);
          expect(ab.reason.length, `${ab.id}: ${ab.reason}`).toBeLessThan(90);
        } else {
          expect(ab.reason).toBe('');
        }
      }
    };
    check();
    const plan = { stageCat: true, evac: 'snowcat' as const };
    briefing(sim, plan);
    const run = { sim, pilot: new Autopilot(sim) };
    check();
    opening(run, plan);
    check();
    respond(run, plan);
    check();
    search(run, plan);
    check();
    rescue(run, plan);
    check();
    expect(sim.abilities().find((ab) => ab.id === 'helicopter')!.reason).toBe('Grounded: ceiling below minimums');
    expect(sim.abilities().find((ab) => ab.id === 'drone')!.reason).toBe('Nothing left to scout');
  });
});
