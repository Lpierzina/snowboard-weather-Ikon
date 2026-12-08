// The evacuation snowcat on a patrol shift: the patient is secured, the Lead takes the sticks as a step of their
// own, the machine is driven on its roads and nowhere else, and it is stopped in the marked bay to unload.
// Played through the same public commands a person uses. The machine alone is in snowcat-drive.spec.ts.

import { describe, expect, test } from 'vitest';
import { Autopilot, planDrive, planDriveToBay } from '../src/sim/autopilot';
import { STRUCTURE_PLANS, TERMINAL_PLANS, aidReceiving, buildingPlan, massRect } from '../src/sim/buildings';
import { AID_UNLOAD, EVAC, VITALITY, catParkingSpot, endAtAidBay } from '../src/sim/evacuation';
import type { Vec } from '../src/sim/geometry';
import { closestPointOnPolyline, dist, normalize, pointAlong, pointInPolygon, sub } from '../src/sim/geometry';
import { LIFT_ROPE, liftProfile } from '../src/sim/lift-profile';
import { MissionSim } from '../src/sim/mission';
import { allObstacles, inWall, obstaclesIn } from '../src/sim/obstacles';
import { PlaygroundSim } from '../src/sim/playground';
import { EDGES, LANDMARKS, LIFT, LIFT_TOWERS, NODES, edgeAllows, nearestOnNetwork, walkable } from '../src/sim/resort';
import { ALTERNATE_SEED, DEFAULT_SEED, PLAYGROUND_SEED, TOUR_SEED } from '../src/sim/scenario';
import { CAT_VERTEX, SNOWCAT, SnowcatMesh } from '../src/game/chase/snowcat';
import { SnowcatActor } from '../src/game/chase/machine-visuals';
import { SNOWCAT_DRIVE } from '../src/sim/snowcat-drive';
import { CAT_BAY_END, CAT_HULL, CAT_ROAD, catAim, catAllowed, catBayFor, catBypasses, catConfine, catDepth, catInSolid, catOverhead, catReach, catRecoverySpot, catRoadShut, catRoads, catSolid, shutCatRoads } from '../src/sim/snowcat-ground';
import { sledGroundHeight } from '../src/sim/snowmobile-ground';
import { TourSim } from '../src/sim/tour';
import type { DebrisField, SimEvent } from '../src/sim/types';
import { routeClosures, signposts } from '../src/sim/wayfinding';
import { briefing, opening, playShift, rescueEveryone, respond, towToBench } from './shift';
import type { ShiftPlan, ShiftRun } from './shift';

const DT = 1 / 30;
const STORM: ShiftPlan = { stageCat: true, evac: 'snowcat' };
const CLEARING: ShiftPlan = { stageCat: true, evac: 'snowcat', recon: [{ kind: 'field', zoneId: 'kestrel-chutes' }], close: ['kestrel-chutes'], cannonAndRecheck: 'kestrel-chutes' };

/** A shift played up to the patient packaged in the sled and towed to Bowl Bench. */
function toBench(seed: string, plan: ShiftPlan): ShiftRun {
  const sim = new MissionSim(seed);
  const run: ShiftRun = { sim, pilot: new Autopilot(sim) };
  briefing(sim, plan);
  opening(run, plan);
  const approach = respond(run, plan);
  rescueEveryone(run, plan);
  towToBench(run, approach);
  return run;
}

/** The same, with the snowcat waiting there and the sled beside it. */
function atSnowcat(seed = DEFAULT_SEED, plan = STORM): ShiftRun {
  const run = toBench(seed, plan);
  if (!run.pilot.runUntil(() => run.sim.state.cat.state === 'waiting', 240)) throw new Error('the snowcat never arrived');
  run.pilot.moveTo(run.sim.state.cat.pos, 60, 60);
  run.sim.drainEvents();
  return run;
}

/** The patient secured and the Lead at the sticks. */
function driving(seed = DEFAULT_SEED, plan = STORM): ShiftRun {
  const run = atSnowcat(seed, plan);
  expect(run.sim.interact()).toEqual({ ok: true });
  expect(run.sim.interact()).toEqual({ ok: true });
  expect(run.sim.state.player.mode).toBe('snowcat');
  run.sim.drainEvents();
  return run;
}

/** Stand the machine somewhere by hand, as a fixture does: the rules take the Lead's position as the authority. */
function place(sim: MissionSim, at: Vec, toward: Vec): void {
  const s = sim.state;
  s.player.pos = { ...at };
  s.cat.pos = { ...at };
  s.cat.facing = normalize(sub(toward, at));
  sim.setSnowcatInput(null);
  sim.setMoveInput({ x: 0, y: 0 });
  sim.step(DT);
}

function hold(sim: MissionSim, seconds: number, each?: () => void): SimEvent[] {
  const events: SimEvent[] = [];
  for (let i = 0; i < Math.round(seconds / DT); i++) {
    sim.step(DT);
    events.push(...sim.drainEvents());
    each?.();
  }
  return events;
}

const cues = (events: readonly SimEvent[]): string[] => events.flatMap((e) => (e.kind === 'snowcat' ? [e.cue] : []));
const toasts = (events: readonly SimEvent[]): string[] => events.flatMap((e) => (e.kind === 'toast' ? [e.text] : []));
const offRoad = (p: Vec): number => nearestOnNetwork(p, 'snowcat')?.distance ?? Infinity;
const HOMEWARD_MID = EDGES.find((e) => e.id === 'homeward-mid')!;
const AID_ROAD = EDGES.find((e) => e.id === AID_UNLOAD.road)!;
const HUT_ROAD = EDGES.find((e) => e.id === 'base-flats-hut')!;
const BAY = AID_UNLOAD.center;
/** How far down its approach road from the junction the bay is, and where the machine's road ends on the far side of it. */
const BAY_ALONG = AID_UNLOAD.along;
const BAY_END = BAY_ALONG + CAT_ROAD.bayEnd;
const alongApproach = (p: Vec): number => closestPointOnPolyline(p, AID_ROAD.points).along;
const offBox = (p: Vec, r: { minX: number; maxX: number; minY: number; maxY: number }): number => Math.hypot(Math.max(r.minX - p.x, 0, p.x - r.maxX), Math.max(r.minY - p.y, 0, p.y - r.maxY));
/** How far a point is from the nearest wall of a building, as it is drawn. */
const offBuilding = (p: Vec, id: string): number => {
  const plan = STRUCTURE_PLANS.find((b) => b.id === id)!;
  return Math.min(...plan.masses.map((mass) => offBox(p, massRect(plan, mass))));
};

test('a loaded snowcat drives the lower crossing with moving occupied chairs clear of its tilted roof', () => {
  const { sim, pilot } = driving();
  const lodgeArm = EDGES.find((e) => e.id === 'homeward-base')!;
  place(sim, lodgeArm.points[0], lodgeArm.points[1]);
  const lift = liftProfile(sledGroundHeight);
  const cat = new SnowcatActor();
  const mesh = cat.mesh;
  let clearance = Infinity, onSlope = 0, under = 0, closest = '';
  const step = sim.step.bind(sim);
  sim.step = (dt) => {
    step(dt);
    const m = sim.state.cat.motion!;
    if (m.y > 3860 || m.y < 3520 || Math.abs(m.x - LIFT.base.x) > 160) return;
    const height = sledGroundHeight(m.x, m.y);
    cat.step({ id: 'cat', x: m.x, y: m.y, heading: m.heading, speed: m.speed, yawRate: m.yawRate,
      tracks: m.tracks, throttle: m.throttle, brake: m.brake, powder: m.depth, impact: m.impact,
      operator: 'lead', patient: true, view: 'outside' }, dt, sim.state.clock.shift, false, sledGroundHeight, null);
    // Conservatively bound each actual chassis triangle, not a 102-unit roof suspended above the blade.
    // Sample all phases of the uphill occupied chairs and the returning empty chairs over each triangle.
    const data = mesh.data;
    for (let i = 0; i < mesh.count * CAT_VERTEX; i += 3 * CAT_VERTEX) {
      const j = i + CAT_VERTEX, k = j + CAT_VERTEX;
      const left = m.x + Math.min(data[i], data[j], data[k]), right = m.x + Math.max(data[i], data[j], data[k]);
      const roof = height + Math.max(data[i + 2], data[j + 2], data[k + 2]);
      const first = Math.max(LIFT.top.y, m.y + Math.min(data[i + 1], data[j + 1], data[k + 1]));
      const last = Math.min(LIFT.base.y, m.y + Math.max(data[i + 1], data[j + 1], data[k + 1]));
      for (let y = first; y <= last; y = Math.min(last, y + 3)) {
        for (const side of [-1, 1]) {
          const [x, , grip] = lift.cable(y, side);
          if (x + 23 < left || x - 23 > right) continue;
          const gap = grip - (side === -1 ? LIFT_ROPE.carrier : LIFT_ROPE.chair) - roof;
          if (gap < clearance) {
            clearance = gap;
            closest = `cat (${Math.round(m.x)},${Math.round(m.y)}) under rope ${Math.round(y)}`;
          }
          under++;
          if (Math.abs(m.grade) > .035 || Math.abs(m.sideGrade) > .035) onSlope++;
        }
        if (y === last) break;
      }
    }
  };
  expect(pilot.driveTo('plaza')).toBe(true);
  expect(under).toBeGreaterThan(30);
  expect(onSlope).toBeGreaterThan(30);
  expect(clearance, closest).toBeGreaterThan(8);
  expect(sim.state.patient?.carrier).toBe('snowcat');
  expect(sim.state.facts.deliveredAt).toBeNull();
});

describe('loading secures the patient; driving is a step of its own', () => {
  test('load, then Drive Evacuation Snowcat', () => {
    const { sim } = atSnowcat();
    const s = sim.state;
    expect(s.player.mode).toBe('towing');
    expect(sim.currentInteraction()).toMatchObject({ id: 'load-snowcat', ok: true });
    const catAt = { ...s.cat.pos };
    const leadAt = { ...s.player.pos };

    expect(sim.interact()).toEqual({ ok: true });
    expect(s.player.mode).toBe('foot');
    expect(s.player.pos).toEqual(leadAt);
    expect(s.patient).toMatchObject({ carrier: 'snowcat', pos: catAt });
    expect(s.cat.state).toBe('waiting');
    expect(s.cat.pos).toEqual(catAt);
    expect(s.cat.motion).toBeUndefined();
    expect(s.cat.status).toMatch(/secured/i);
    expect(s.facts.cat.loadedAt).toBe(s.clock.shift);
    expect(s.facts.cat.loadedWhere).toBe('Bowl Bench');
    const loaded = sim.drainEvents();
    expect(loaded).toContainEqual({ kind: 'vehicle', what: 'cat-loaded' });
    expect(cues(loaded)).toEqual(['secured']);
    expect(s.timeline.some((t) => /Patient loaded into the snowcat at Bowl Bench/.test(t.text))).toBe(true);

    // On the snow beside it, with the patient aboard: the one thing on offer is the sticks.
    expect(sim.currentInteraction()).toEqual({ id: 'drive-snowcat', label: 'Drive Evacuation Snowcat', ok: true, reason: '' });
    expect(sim.checkCallSnowcat()).not.toBeNull();
    expect(sim.checkCallHelicopter()).not.toBeNull();
    expect(sim.characterSwitchBlock()).toBe('Finish transporting the patient first');
    // The machine's controls mean nothing until they are taken.
    sim.setSnowcatInput({ steer: 0, throttle: 1, brake: 0 });
    hold(sim, 1);
    expect(s.cat.pos).toEqual(catAt);
    expect(s.cat.motion).toBeUndefined();

    expect(sim.interact()).toEqual({ ok: true });
    expect(s.player.mode).toBe('snowcat');
    expect(s.cat.state).toBe('driven');
    expect(s.player.pos).toEqual(catAt);
    expect(s.cat.motion).toMatchObject({ status: 'driving', x: catAt.x, y: catAt.y, speed: 0, yawRate: 0, brake: 0, impact: 0 });
    expect(cues(sim.drainEvents())).toEqual(['engine']);
    expect(sim.currentInteraction()).toBeNull();
    // Nothing was held: it stands where it was loaded until it is driven.
    hold(sim, 1);
    expect(s.cat.pos).toEqual(catAt);
    expect(s.patient?.pos).toEqual(catAt);
  });

  test('walked away from, the secured patient stays with the machine and the sticks are only offered beside it', () => {
    const { sim, pilot } = atSnowcat();
    const s = sim.state;
    sim.interact();
    const catAt = { ...s.cat.pos };
    const before = s.patient!.vitality;
    const t0 = s.clock.shift;
    pilot.moveTo({ x: catAt.x + 200, y: catAt.y - 40 }, 14, 30);
    expect(dist(s.player.pos, catAt)).toBeGreaterThan(EVAC.loadRange);
    expect(sim.currentInteraction()?.id).not.toBe('drive-snowcat');
    expect(s.patient).toMatchObject({ carrier: 'snowcat', pos: catAt });
    // Aboard, they are sheltered: only the snowcat's own slow drain runs.
    expect(s.patient!.vitality).toBeCloseTo(before - VITALITY.snowcatPerSecond * (s.clock.shift - t0), 6);
    expect(sim.checkCallSnowcat()).toBe('Already waiting at Bowl Bench');
    pilot.moveTo(catAt, 60, 30);
    expect(sim.currentInteraction()?.id).toBe('drive-snowcat');
    expect(pilot.takeSnowcat()).toBe(true);
  });

  test('the snowcat is not loaded while it is still rolling', () => {
    const run = toBench(DEFAULT_SEED, { stageCat: false, evac: 'snowcat' });
    const { sim, pilot } = run;
    const s = sim.state;
    expect(s.cat.state).toBe('enroute');
    // Walk to meet it on the road: beside it, but it has not stopped.
    pilot.runUntil(() => {
      sim.setMoveInput({ x: s.cat.pos.x - s.player.pos.x, y: s.cat.pos.y - s.player.pos.y });
      return dist(s.player.pos, s.cat.pos) < EVAC.loadRange - 20 || s.cat.state !== 'enroute';
    }, 200);
    sim.setMoveInput({ x: 0, y: 0 });
    expect(s.cat.state).toBe('enroute');
    expect(sim.currentInteraction()).toMatchObject({ id: 'load-snowcat', ok: false, reason: 'The snowcat is still rolling' });
    expect(sim.interact().ok).toBe(false);
    expect(s.player.mode).toBe('towing');
    expect(s.patient?.carrier).toBe('sled');
  });

  test('a snowcat that was never called is still loaded where it is parked, and driven down from there', () => {
    const run = toBench(DEFAULT_SEED, { stageCat: true, evac: 'sled' });
    const { sim, pilot } = run;
    const s = sim.state;
    expect(s.facts.cat.calledAt).toBeNull();
    expect(s.cat.state).toBe('parked');
    pilot.follow(planDrive(s.player.pos, 'cache', 'snowcat'), 24);
    pilot.moveTo(s.cat.pos, 60, 60);
    expect(sim.currentInteraction()).toMatchObject({ id: 'load-snowcat', ok: true });
    expect(sim.interact()).toEqual({ ok: true });
    expect(s.cat.state).toBe('parked');
    expect(s.patient?.carrier).toBe('snowcat');
    // With the patient aboard it is no longer Ines's to send up the mountain.
    expect(sim.checkCallSnowcat()).toBe('Patient is already aboard the snowcat');
    expect(sim.callSnowcat().ok).toBe(false);
    expect(pilot.takeSnowcat()).toBe(true);
    expect(pilot.driveTo('aid')).toBe(true);
    expect(sim.interact()).toEqual({ ok: true });
    pilot.runUntil(() => s.phase === 'debrief', 30);
    expect(s.facts.evacMode).toBe('snowcat');
    expect(s.facts.cat.calledAt).toBeNull();
    expect(s.facts.cat.loadedWhere).toBe('Timberline Cache');
    expect(s.debrief!.connections[0].effect).toMatch(/You never called it\. You towed the sled \d+ m to the cat at Timberline Cache and drove down from there/);
  });
});

describe('the sticks and pedals', () => {
  const onHomeward = (): ShiftRun => {
    const run = driving();
    place(run.sim, HOMEWARD_MID.points[0], HOMEWARD_MID.points[1]);
    return run;
  };

  test('setSnowcatInput drives it: momentum, a signed speed, the brake, and reverse', () => {
    const { sim } = onHomeward();
    const s = sim.state;
    const start = { ...s.cat.pos };
    const drove = s.facts.cat.driveDistance;
    expect(s.cat.motion).toMatchObject({ x: start.x, y: start.y, speed: 0 });

    sim.setSnowcatInput({ steer: 0, throttle: 1, brake: 0 });
    hold(sim, 0.5);
    const early = s.cat.motion!.speed;
    expect(early).toBeGreaterThan(5);
    expect(early).toBeLessThan(EVAC.catDriveSpeed * 0.45);
    expect(s.player.moving).toBe(true);
    // The input is kept until it is set again.
    hold(sim, 3);
    expect(s.cat.motion!.speed).toBeGreaterThan(EVAC.catDriveSpeed * 0.8);
    expect(s.cat.motion!.speed).toBeLessThan(EVAC.catDriveSpeed * (1 + SNOWCAT_DRIVE.downhillGain) + 0.01);
    expect(s.cat.motion!.throttle).toBeCloseTo(1, 2);
    expect(s.player.pos).toEqual(s.cat.pos);
    expect(s.patient?.pos).toEqual(s.cat.pos);
    expect(s.player.facing).toEqual(s.cat.facing);
    expect(s.facts.cat.driveDistance - drove).toBeCloseTo(dist(start, s.cat.pos), 0);
    expect(offRoad(s.cat.pos)).toBeLessThan(10);

    sim.setSnowcatInput({ steer: 0, throttle: 0, brake: 1 });
    hold(sim, 0.2);
    expect(s.cat.motion!.brake).toBeGreaterThan(0.8);
    expect(s.cat.motion!.speed).toBeGreaterThan(0);
    hold(sim, 4);
    // Held on after it stands, the brake backs it up: the speed goes negative, the facing does not turn round.
    expect(s.cat.motion!.speed).toBeLessThan(-10);
    expect(s.cat.motion!.reverse).toBe(true);
    const down = normalize(sub(HOMEWARD_MID.points[1], HOMEWARD_MID.points[0]));
    expect(s.cat.facing.x * down.x + s.cat.facing.y * down.y).toBeGreaterThan(0.99);

    // Handed back while it is still backing up, it stops: nothing is driving it.
    sim.setSnowcatInput(null);
    hold(sim, 2);
    expect(s.cat.motion!.speed).toBe(0);
    expect(s.cat.motion!.reverse).toBe(false);
    expect(s.player.moving).toBe(false);
    const stood = { ...s.cat.pos };
    hold(sim, 1);
    expect(s.cat.pos).toEqual(stood);
    // The same with the hands resting on the controls: all three at nothing.
    sim.setSnowcatInput({ steer: 0, throttle: 1, brake: 0 });
    hold(sim, 2);
    sim.setSnowcatInput({ steer: 0, throttle: 0, brake: 0 });
    hold(sim, 3);
    expect(s.cat.motion!.speed).toBe(0);
    expect(s.cat.motion!.brake).toBe(0);
  });

  test('hard on the brake at pace is reported once, as the tail lamps come on, and easing off is not', () => {
    const { sim } = onHomeward();
    const s = sim.state;
    sim.setSnowcatInput({ steer: 0, throttle: 1, brake: 0 });
    expect(cues(hold(sim, 3.5))).not.toContain('brake');
    const pace = s.cat.motion!.speed;
    const vitality = s.patient!.vitality;
    const t0 = s.clock.shift;
    sim.setSnowcatInput({ steer: 0, throttle: 0, brake: 1 });
    let lamps = 0;
    const events = hold(sim, 1, () => {
      if (s.cat.motion!.braking) lamps = Math.max(lamps, s.cat.motion!.brake);
    });
    const braked = events.flatMap((e) => (e.kind === 'snowcat' && e.cue === 'brake' ? [e] : []));
    expect(braked).toHaveLength(1);
    expect(braked[0].strength).toBeGreaterThan(0.5);
    expect(braked[0].strength).toBeLessThanOrEqual(pace / SNOWCAT_DRIVE.topSpeed + 1e-9);
    expect(offRoad(braked[0].at)).toBeLessThan(10);
    expect(lamps).toBeGreaterThanOrEqual(SNOWCAT_DRIVE.brakeHard);
    // It is the machine that is braked: the patient is no worse for it.
    expect(s.patient!.vitality).toBeCloseTo(vitality - VITALITY.snowcatPerSecond * (s.clock.shift - t0), 6);
    expect(toasts(events)).toEqual([]);

    sim.setSnowcatInput(null);
    hold(sim, 2);
    sim.setSnowcatInput({ steer: 0, throttle: 1, brake: 0 });
    hold(sim, 3.5);
    sim.setSnowcatInput({ steer: 0, throttle: 0, brake: 0 });
    expect(cues(hold(sim, 3))).not.toContain('brake');
    expect(s.cat.motion!.speed).toBe(0);
  });

  test('the sticks turn it on the spot and through a bend, and the turn is there to be drawn', () => {
    const { sim } = onHomeward();
    const s = sim.state;
    const at = { ...s.cat.pos };
    const before = Math.atan2(s.cat.facing.y, s.cat.facing.x);
    sim.setSnowcatInput({ steer: 1, throttle: 0, brake: 0 });
    hold(sim, 1);
    const m = s.cat.motion!;
    expect(dist(s.cat.pos, at)).toBeLessThan(0.01);
    expect(m.yawRate).toBeGreaterThan(0.6);
    expect(m.tracks.left).toBeGreaterThan(0);
    expect(m.tracks.right).toBeLessThan(0);
    expect(s.player.moving).toBe(true);
    expect(Math.atan2(s.cat.facing.y, s.cat.facing.x)).toBeGreaterThan(before + 0.5);
    sim.setSnowcatInput({ steer: -1, throttle: 0, brake: 0 });
    hold(sim, 1);
    expect(m.yawRate).toBeLessThan(-0.6);
  });

  test('the controls are refused when they are not the Lead’s to use', () => {
    const { sim } = onHomeward();
    const s = sim.state;
    const at = { ...s.cat.pos };
    sim.setPaused(true);
    sim.setSnowcatInput({ steer: 0, throttle: 1, brake: 0 });
    sim.setPaused(false);
    hold(sim, 1);
    expect(s.cat.pos).toEqual(at);
    // Nonsense is held at nothing rather than passed on.
    sim.setSnowcatInput({ steer: NaN, throttle: Infinity, brake: -3 });
    hold(sim, 1);
    expect(s.cat.pos).toEqual(at);
    expect(Number.isFinite(s.cat.motion!.speed)).toBe(true);
  });

  test('a machine stood somewhere by hand starts from there, standing', () => {
    const { sim } = driving();
    const s = sim.state;
    sim.setSnowcatInput({ steer: 0, throttle: 1, brake: 0 });
    hold(sim, 1);
    sim.setSnowcatInput(null);
    const spot = HOMEWARD_MID.points[1];
    s.player.pos = { ...spot };
    hold(sim, DT);
    expect(s.cat.pos).toEqual(spot);
    expect(s.cat.motion).toMatchObject({ x: spot.x, y: spot.y, speed: 0, status: 'driving' });
  });
});

describe('route following and the directional fallback', () => {
  test('a place it is sent to is driven to along the road and pulled up on', () => {
    const { sim } = driving();
    const s = sim.state;
    const goal = NODES['bowl-gate'];
    expect(sim.setMoveTarget(goal).ok).toBe(true);
    let top = 0;
    let worst = 0;
    let turned = false;
    for (let i = 0; i < 60 / DT && s.player.moveTarget; i++) {
      sim.step(DT);
      top = Math.max(top, s.cat.motion!.speed);
      worst = Math.max(worst, offRoad(s.cat.pos));
      // It arrived facing up the mountain: it turns round where it stands before it sets off.
      if (Math.abs(s.cat.motion!.yawRate) > 0.5 && Math.abs(s.cat.motion!.speed) < 5) turned = true;
    }
    expect(s.player.moveTarget).toBeNull();
    expect(turned).toBe(true);
    expect(top).toBeGreaterThan(60);
    expect(worst).toBeLessThan(EVAC.catCorridor);
    hold(sim, 2);
    expect(s.cat.motion!.speed).toBe(0);
    expect(dist(s.cat.pos, goal)).toBeLessThan(20);
    expect(cues(sim.drainEvents())).not.toContain('blocked');
  });

  test('a whole route is passed through at pace, point after point', () => {
    const { sim, pilot } = driving();
    const s = sim.state;
    const slowest: number[] = [];
    const route = planDrive(s.player.pos, 'cache', 'snowcat');
    expect(route.length).toBeGreaterThan(3);
    route.forEach((point, i) => {
      sim.setMoveTarget(point, i < route.length - 1);
      let low = Infinity;
      pilot.runUntil(() => {
        low = Math.min(low, s.cat.motion!.speed);
        return s.player.moveTarget === null;
      }, 120);
      // The first leg that goes anywhere starts with turning round where it stands.
      if (dist(point, NODES['bowl-bench']) > 400 && i < route.length - 1) slowest.push(low);
    });
    // Once it is under way it never drops to a crawl between the points of the route.
    expect(slowest.length).toBeGreaterThanOrEqual(2);
    expect(Math.min(...slowest)).toBeGreaterThan(25);
    pilot.parkSnowcat();
    expect(dist(s.cat.pos, NODES.cache)).toBeLessThan(24);
  });

  test('a held direction drives it with no pedals at all, and letting go stops it', () => {
    const { sim } = driving();
    const s = sim.state;
    const start = { ...s.cat.pos };
    const toward = NODES['bowl-gate'];
    for (let i = 0; i < 7 / DT; i++) {
      sim.setMoveInput({ x: toward.x - s.cat.pos.x, y: toward.y - s.cat.pos.y });
      sim.step(DT);
    }
    expect(dist(s.cat.pos, start)).toBeGreaterThan(150);
    expect(dist(s.cat.pos, toward)).toBeLessThan(dist(start, toward) - 150);
    expect(offRoad(s.cat.pos)).toBeLessThan(EVAC.catCorridor);
    sim.setMoveInput({ x: 0, y: 0 });
    hold(sim, 2.5);
    expect(s.cat.motion!.speed).toBe(0);
    // A light touch on a stick is a slower pace.
    const on = NODES.cache;
    for (let i = 0; i < 6 / DT; i++) {
      const d = normalize(sub(on, s.cat.pos));
      sim.setMoveInput({ x: d.x * 0.4, y: d.y * 0.4 });
      sim.step(DT);
    }
    expect(s.cat.motion!.speed).toBeGreaterThan(15);
    expect(s.cat.motion!.speed).toBeLessThan(EVAC.catDriveSpeed * 0.55);
  });

  test('taking the sticks drops the place it was sent to; resting hands leave it', () => {
    const { sim } = driving();
    const s = sim.state;
    sim.setMoveTarget(NODES['bowl-gate']);
    sim.setSnowcatInput({ steer: 0, throttle: 0, brake: 0 });
    hold(sim, 0.5);
    expect(s.player.moveTarget).not.toBeNull();
    sim.setSnowcatInput({ steer: 0.5, throttle: 0, brake: 0 });
    expect(s.player.moveTarget).toBeNull();
  });
});

describe('roads, closures and getting stuck', () => {
  test('driven off the end of its road it is held at the edge, says so, and the patient is unharmed', () => {
    const { sim } = driving();
    const s = sim.state;
    const t0 = s.clock.shift;
    const v0 = s.patient!.vitality;
    // It arrived pointing up the mountain, past the end of the road.
    sim.setSnowcatInput({ steer: 0, throttle: 1, brake: 0 });
    const events = hold(sim, 6);
    expect(offRoad(s.cat.pos)).toBeLessThanOrEqual(EVAC.catCorridor + 1e-6);
    expect(dist(s.cat.pos, NODES['bowl-bench'])).toBeLessThanOrEqual(EVAC.catCorridor + 1e-6);
    expect(s.cat.motion).toMatchObject({ status: 'blocked', reason: 'Off the snowcat road' });
    expect(cues(events).filter((c) => c === 'blocked')).toHaveLength(1);
    expect(toasts(events).some((t) => /Off the snowcat road\. Back out, or recover the snowcat\./.test(t))).toBe(true);
    expect(s.cat.status).toMatch(/Off the snowcat road/);
    expect(s.patient).toMatchObject({ carrier: 'snowcat', pos: s.cat.pos });
    expect(s.patient!.vitality).toBeCloseTo(v0 - VITALITY.snowcatPerSecond * (s.clock.shift - t0), 6);
    expect(sim.currentInteraction()).toEqual({ id: 'recover-snowcat', label: 'Recover Snowcat', ok: true, reason: '' });
  });

  test('recovering puts it back on the road, standing, with the patient still aboard and no time charged', () => {
    const { sim, pilot } = driving();
    const s = sim.state;
    expect(sim.recoverSnowcat()).toEqual({ ok: false, reason: 'The snowcat does not need recovery' });
    sim.setSnowcatInput({ steer: 0, throttle: 1, brake: 0 });
    hold(sim, 6);
    expect(s.cat.motion!.status).toBe('blocked');
    const clock = s.clock.shift;
    const vitality = s.patient!.vitality;
    const drove = s.facts.cat.driveDistance;

    expect(sim.interact()).toEqual({ ok: true });
    const events = sim.drainEvents();
    expect(cues(events)).toEqual(['recovered']);
    expect(toasts(events)).toContain('Snowcat back on the road. The patient is secure.');
    expect(offRoad(s.cat.pos)).toBeLessThan(0.01);
    expect(s.player.pos).toEqual(s.cat.pos);
    expect(s.cat.motion).toMatchObject({ status: 'driving', reason: null, speed: 0, yawRate: 0 });
    expect(s.clock.shift).toBe(clock);
    expect(s.patient).toMatchObject({ carrier: 'snowcat', vitality, pos: s.cat.pos });
    expect(s.facts.cat.driveDistance).toBe(drove);
    expect(s.player.mode).toBe('snowcat');
    expect(sim.currentInteraction()).toBeNull();
    // The held throttle went with it: it does not drive straight back off.
    hold(sim, 1);
    expect(s.cat.motion!.status).toBe('driving');
    expect(s.cat.motion!.speed).toBe(0);
    expect(sim.recoverSnowcat().ok).toBe(false);

    // And the evacuation goes on from there.
    expect(pilot.driveTo('aid')).toBe(true);
    expect(sim.interact()).toEqual({ ok: true });
    expect(s.facts.evacMode).toBe('snowcat');
  });

  test('backing out on its own power frees it just the same', () => {
    const { sim } = driving();
    const s = sim.state;
    sim.setSnowcatInput({ steer: 0, throttle: 1, brake: 0 });
    hold(sim, 6);
    expect(s.cat.motion!.status).toBe('blocked');
    sim.setSnowcatInput({ steer: 0, throttle: 0, brake: 1 });
    hold(sim, 3);
    expect(s.cat.motion!.status).toBe('driving');
    expect(sim.currentInteraction()).toBeNull();
    expect(s.cat.status).toMatch(/You are driving/);
  });

  test('the end of the unloading bay stops it with a blow to the machine and none to the patient, nowhere near the Aid Station', () => {
    const { sim } = driving();
    const s = sim.state;
    // On the straight run into the bay, pointed along the road.
    place(sim, pointAlong(AID_ROAD.points, BAY_ALONG - 130), BAY);
    const t0 = s.clock.shift;
    const v0 = s.patient!.vitality;
    sim.setSnowcatInput({ steer: 0, throttle: 1, brake: 0 });
    let peak = 0;
    let furthest = 0;
    const events = hold(sim, 4, () => {
      peak = Math.max(peak, s.cat.motion!.impact);
      furthest = Math.max(furthest, alongApproach(s.cat.pos));
    });
    // Held at the far side of the bay: the door it used to be driven at is most of the approach away.
    expect(furthest).toBeLessThanOrEqual(BAY_END + 1e-6);
    expect(furthest).toBeGreaterThan(BAY_END - 3);
    expect(dist(s.cat.pos, NODES.aid)).toBeGreaterThan(300);
    expect(cues(events).filter((c) => c === 'impact')).toHaveLength(1);
    expect(peak).toBeGreaterThan(0.3);
    expect(toasts(events)).toContain('This is as near the Base Aid Station as the snowcat goes. Stop in the marked bay to unload.');
    expect(toasts(events).some((t) => /steer round|Back out/.test(t))).toBe(false);
    expect(s.cat.motion!.reason).toBe(`Against ${CAT_BAY_END}`);
    expect(s.patient!.vitality).toBeCloseTo(v0 - VITALITY.snowcatPerSecond * (s.clock.shift - t0), 6);
    expect(s.patient!.carrier).toBe('snowcat');
    // Driven in until it stops, it is standing in the bay: it is unloaded there, not recovered.
    sim.setSnowcatInput(null);
    hold(sim, 1);
    expect(dist(s.cat.pos, BAY)).toBeLessThanOrEqual(AID_UNLOAD.radius);
    expect(sim.currentInteraction()).toMatchObject({ id: 'deliver-snowcat', ok: true });
    expect(s.facts.deliveredAt).toBeNull();
    // Held on against it, it is told where it is, not to back out of somewhere it is stuck.
    sim.setSnowcatInput({ steer: 0, throttle: 1, brake: 0 });
    const pressed = hold(sim, 4);
    expect(alongApproach(s.cat.pos)).toBeLessThanOrEqual(BAY_END + 1e-6);
    if (cues(pressed).includes('blocked')) expect(toasts(pressed)).toContain('That is the end of the unloading bay. Ease off and stop in the bay to unload.');
    expect(toasts(pressed).some((t) => /recover the snowcat/.test(t))).toBe(false);
    expect(sim.currentInteraction()).toMatchObject({ id: 'deliver-snowcat' });
  });

  test('nothing built is driven through, the middle of a road included, and nothing beside a road reaches its middle', () => {
    const rounded = new Map(catBypasses().map((way) => [way.edge.id, `the ${way.round}`]));
    const builtOn = new Set<string>();
    for (const edge of catRoads()) {
      for (let along = 0; along <= edge.length; along += 6) {
        const at = pointAlong(edge.points, along);
        const inside = catInSolid(at);
        // The approach to the Base Aid Station is the machine's road as far as the end of its bay, and not beyond.
        if (edge.id === AID_ROAD.id && along > BAY_END) {
          expect(inside, `${edge.id} at ${along}`).toBe(CAT_BAY_END);
          continue;
        }
        const overhead = catOverhead(at);
        if (overhead) {
          expect(edge.id).toBe('homeward-summit');
          expect(inside, `${edge.id} at ${along}`).not.toBeNull();
          continue;
        }
        // The only thing that stands on the middle of a road is a building that road has a way round.
        if (inside) {
          expect(inside, `${edge.id} at ${along}`).toBe(rounded.get(edge.id));
          builtOn.add(edge.id);
          continue;
        }
        const way = normalize(sub(pointAlong(edge.points, Math.min(edge.length, along + 6)), pointAlong(edge.points, Math.max(0, along - 6))));
        for (const side of [1, -1]) {
          const beside = { x: at.x - way.y * side * (CAT_ROAD.lane - 0.5), y: at.y + way.x * side * (CAT_ROAD.lane - 0.5) };
          const what = catInSolid(beside);
          if (what) expect(what, `beside ${edge.id} at ${along}`).toBe(catOverhead(beside) ?? rounded.get(edge.id));
        }
      }
    }
    expect([...builtOn].sort()).toEqual([...rounded.keys()].sort());

    // Every wall that is drawn is solid over the whole of it, and is met from outside at least a body off it.
    for (const plan of STRUCTURE_PLANS) {
      for (const mass of plan.masses) {
        const r = massRect(plan, mass);
        for (let i = 0; i <= 8; i++) {
          for (let j = 0; j <= 8; j++) {
            const p = { x: r.minX + ((r.maxX - r.minX) * i) / 8, y: r.minY + ((r.maxY - r.minY) * j) / 8 };
            expect(catInSolid(p), `${plan.name} at ${p.x},${p.y}`).not.toBeNull();
          }
        }
        const mx = (r.minX + r.maxX) / 2;
        const my = (r.minY + r.maxY) / 2;
        const near = CAT_ROAD.body - 1;
        const far = CAT_ROAD.hull + 30;
        const sides: [Vec, Vec][] = [
          [{ x: r.minX - far, y: my }, { x: r.minX - near, y: my }],
          [{ x: r.maxX + far, y: my }, { x: r.maxX + near, y: my }],
          [{ x: mx, y: r.minY - far }, { x: mx, y: r.minY - near }],
          [{ x: mx, y: r.maxY + far }, { x: mx, y: r.maxY + near }],
        ];
        for (const [from, to] of sides) expect(catSolid(from, to), `${plan.name} from ${from.x},${from.y}`).not.toBeNull();
      }
    }
    // The same for every leg of a lift terminal and every lift tower.
    const posts: [Vec, string][] = [
      ...TERMINAL_PLANS.flatMap((t) => t.legs.map((leg): [Vec, string] => [{ x: t.anchor.x + leg.x, y: t.anchor.y + leg.y }, `a leg of the ${t.name}`])),
      ...LIFT_TOWERS.map((t): [Vec, string] => [t.pos, 'a lift tower']),
    ];
    expect(posts.length).toBeGreaterThanOrEqual(8);
    for (const [pos, kind] of posts) {
      expect(catInSolid(pos), kind).not.toBeNull();
      // Meet the post from its road or from clear ground outside the terminal canopy.
      const nearest = nearestOnNetwork(pos, 'snowcat')!;
      const reach = Math.min(CAT_ROAD.post + CAT_ROAD.hull, Math.max(CAT_ROAD.post + CAT_ROAD.body, nearest.distance - CAT_ROAD.lane)) - 1;
      const approaches = [nearest.point, ...[8, 24, 48, 96].flatMap((extra) => Array.from({ length: 16 }, (_, i) => ({
        x: pos.x + Math.cos(i * Math.PI / 8) * (reach + extra),
        y: pos.y + Math.sin(i * Math.PI / 8) * (reach + extra),
      })))];
      const road = approaches.find((from) => {
        if (catInSolid(from)) return false;
        const out = normalize(sub(from, pos));
        const at = { x: pos.x + out.x * reach, y: pos.y + out.y * reach };
        const back = { x: at.x + out.x * 3, y: at.y + out.y * 3 };
        // A departure step must not back into a different leg of the same terminal.
        return posts.every(([other]) => other === pos || dist(back, other) >= CAT_ROAD.post + CAT_ROAD.hull || dist(back, other) >= dist(at, other));
      })!;
      expect(road, kind).toBeDefined();
      const out = normalize(sub(road, pos));
      const at = { x: pos.x + out.x * reach, y: pos.y + out.y * reach };
      expect(catInSolid(road), kind).toBeNull();
      const hit = catSolid(road, at)!;
      expect(hit, kind).toMatchObject({ kind });
      expect(hit.normal.x * out.x + hit.normal.y * out.y).toBeGreaterThan(0);
      expect(catSolid(at, { x: at.x + out.x * 3, y: at.y + out.y * 3 })?.kind, kind).not.toBe(kind);
    }

    const lodge = LANDMARKS['base-lodge'].pos;
    expect(catSolid({ x: lodge.x, y: lodge.y - 140 }, { x: lodge.x, y: lodge.y - 60 })).toMatchObject({ normal: { x: 0, y: -1 }, kind: 'the Base Lodge' });
    // Already against it, a move that takes it out is always allowed.
    expect(catSolid({ x: lodge.x, y: lodge.y - 60 }, { x: lodge.x, y: lodge.y - 70 })).toBeNull();
  });

  test('the approach beyond the bay is not the machine’s road, so nothing of it comes near the Base Aid Station', () => {
    const { plan, door, unload } = aidReceiving();
    const wall = massRect(plan, plan.masses[0]);
    // The receiving door, the `aid` node and the landmark are unchanged; the handoff is still at that node.
    expect(door.y).toBe(wall.minY);
    expect(unload).toBe(NODES.aid);
    expect(NODES.aid).toEqual({ x: 1880, y: 4392 });
    expect(AID_UNLOAD.handoff).toBe(NODES.aid);
    expect(LANDMARKS['aid-station'].pos).toEqual({ x: 1930, y: 4460 });
    expect(AID_ROAD.points.at(0)).toEqual(NODES['homeward-low']);
    expect(AID_ROAD.points.at(-1)).toEqual(NODES.aid);
    expect(closestPointOnPolyline(NODES['lift-base'], AID_ROAD.points).distance).toBeGreaterThan(CAT_HULL.swing + CAT_ROAD.corridor);
    expect(AID_ROAD).toMatchObject({ id: 'aid-station-y', a: 'homeward-low', b: 'aid', kind: 'groomed' });
    expect(edgeAllows(AID_ROAD, 'snowcat')).toBe(true);
    expect(AID_UNLOAD.road).toBe(AID_ROAD.id);

    // Its road is open to the end of the bay and shut from there to the door.
    const rules = { shut: new Set<string>(), debris: () => false };
    for (let along = 0; along <= BAY_END - 0.5; along += 0.5) expect(catInSolid(pointAlong(AID_ROAD.points, along)), `at ${along}`).toBeNull();
    for (let along = BAY_END + 0.5; along <= AID_ROAD.length; along += 2) expect(catInSolid(pointAlong(AID_ROAD.points, along)), `at ${along}`).toBe(CAT_BAY_END);
    // The building itself is still the building.
    expect(catInSolid(LANDMARKS['aid-station'].pos)).toBe('the Base Aid Station');
    // Met from the bay it is a stop that faces whatever is driven into it; out of it again is always allowed.
    const past = pointAlong(AID_ROAD.points, BAY_ALONG + AID_UNLOAD.radius);
    const stop = catSolid(BAY, past)!;
    expect(stop.kind).toBe(CAT_BAY_END);
    expect(stop.normal.x).toBeCloseTo(-Math.cos(AID_UNLOAD.heading), 6);
    expect(stop.normal.y).toBeCloseTo(-Math.sin(AID_UNLOAD.heading), 6);
    expect(catSolid(past, BAY)).toBeNull();
    // A machine saved beyond the end of the bay can only come back up.
    const parked = pointAlong(AID_ROAD.points, BAY_END + 30);
    expect(alongApproach(parked)).toBeGreaterThan(BAY_END);
    expect(catInSolid(parked)).toBe(CAT_BAY_END);
    expect(catSolid(parked, pointAlong(AID_ROAD.points, alongApproach(parked) - 6))).toBeNull();
    expect(catSolid(parked, pointAlong(AID_ROAD.points, alongApproach(parked) + 6))).toMatchObject({ kind: CAT_BAY_END });

    // The other roads are untouched by it, to the edges of their corridors.
    for (const edge of catRoads()) {
      if (edge === AID_ROAD) continue;
      for (let along = 0; along <= edge.length; along += 5) {
        const at = pointAlong(edge.points, along);
        const way = normalize(sub(pointAlong(edge.points, Math.min(edge.length, along + 5)), pointAlong(edge.points, Math.max(0, along - 5))));
        for (const off of [-CAT_ROAD.corridor, -20, 0, 20, CAT_ROAD.corridor]) {
          const p = { x: at.x - way.y * off, y: at.y + way.x * off };
          if (nearestOnNetwork(p, 'snowcat')!.edge !== AID_ROAD) expect(catInSolid(p), `${edge.id} at ${along} off ${off}`).not.toBe(CAT_BAY_END);
        }
      }
    }

    // So wherever the machine may stand, the Aid Station is far beyond the swing of its hull.
    let nearest = Infinity;
    let stood = 0;
    for (let x = 1300; x <= 2300; x += 6) {
      for (let y = 4000; y <= 4700; y += 6) {
        const p = { x, y };
        if (!catAllowed(p, rules) || catInSolid(p)) continue;
        stood++;
        nearest = Math.min(nearest, offBuilding(p, 'aid-station'));
      }
    }
    expect(stood).toBeGreaterThan(500);
    expect(nearest).toBeGreaterThan(CAT_HULL.swing + 150);

    // Anywhere it is sent beyond the bay resolves to the bay: the node, door, landmark and road.
    for (const place of [NODES.aid, door, LANDMARKS['aid-station'].pos, pointAlong(AID_ROAD.points, BAY_END + 60), parked, past]) {
      expect(catBayFor(place)).toEqual(BAY);
      expect(catReach(place, rules)).toEqual(BAY);
      expect(catAim(pointAlong(AID_ROAD.points, BAY_ALONG - 60), catReach(place, rules), rules)).toEqual(BAY);
    }
    for (const place of [BAY, NODES.plaza, pointAlong(HUT_ROAD.points, 120), pointAlong(AID_ROAD.points, BAY_END - 1)]) {
      expect(catBayFor(place)).toBeNull();
      expect(catReach(place, rules)).toEqual(place);
    }
    expect(catAllowed(NODES['lift-base'], rules)).toBe(false);
    // And a machine recovered from down there is put back on its road, short of the end of the bay.
    for (const from of [NODES.aid, parked, past, BAY]) {
      const spot = catRecoverySpot(from, AID_UNLOAD.heading, rules)!;
      expect(catInSolid(spot.pos)).toBeNull();
      expect(offRoad(spot.pos)).toBeLessThan(1e-6);
      if (nearestOnNetwork(spot.pos, 'snowcat')!.edge === AID_ROAD) expect(alongApproach(spot.pos)).toBeLessThanOrEqual(BAY_END);
      expect(dist(spot.pos, BAY)).toBeLessThanOrEqual(AID_UNLOAD.radius);
    }
  });

  test('the shoulder of a road and a storm both make for softer going', () => {
    const mid = HOMEWARD_MID.points[1];
    expect(catDepth(mid, 'groomed', 0)).toBeCloseTo(0.08, 6);
    expect(catDepth(mid, 'groomed', 1)).toBeGreaterThan(catDepth(mid, 'groomed', 0.1) + 0.2);
    expect(catDepth(mid, 'deep', 0)).toBe(1);
    const a = HOMEWARD_MID.points[1];
    const b = HOMEWARD_MID.points[2];
    const along = normalize(sub(b, a));
    const out = { x: (a.x + b.x) / 2 - along.y * (CAT_ROAD.corridor - 2), y: (a.y + b.y) / 2 + along.x * (CAT_ROAD.corridor - 2) };
    const centre = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    expect(catDepth(out, 'groomed', 0)).toBeGreaterThan(catDepth(centre, 'groomed', 0) + 0.3);
  });
});

describe('Cache Road goes round the Patrol Hut', () => {
  const ROAD = EDGES.find((e) => e.id === 'cache-road-lower')!;
  const HUT = buildingPlan('patrol-hut');
  const WALL = massRect(HUT, HUT.masses[0]);
  const OPEN = { shut: new Set<string>(), debris: () => false };
  const fromHut = (p: Vec): number => Math.hypot(Math.max(WALL.minX - p.x, 0, p.x - WALL.maxX), Math.max(WALL.minY - p.y, 0, p.y - WALL.maxY));
  const way = (): Vec[] => [...catBypasses().find((w) => w.edge.id === ROAD.id)!.points];

  /** Follow somewhere it was sent until it gets there, watching every step of the way. */
  function follow(sim: MissionSim, target: Vec, limit = 60): { events: SimEvent[]; seconds: number; nearest: number; inside: number; off: number } {
    const s = sim.state;
    expect(sim.setMoveTarget(target, false)).toEqual({ ok: true });
    const out = { events: [] as SimEvent[], seconds: 0, nearest: Infinity, inside: 0, off: 0 };
    while (s.player.moveTarget && out.seconds < limit) {
      sim.step(DT);
      out.seconds += DT;
      out.events.push(...sim.drainEvents());
      out.nearest = Math.min(out.nearest, fromHut(s.cat.pos));
      if (catInSolid(s.cat.pos)) out.inside++;
      if (!catAllowed(s.cat.pos, OPEN)) out.off++;
    }
    return out;
  }

  test('the road runs into the hut, and the hut is there', () => {
    let under = 0;
    for (let along = 0; along <= ROAD.length; along += 2) {
      const at = pointAlong(ROAD.points, along);
      if (at.x > WALL.minX && at.x < WALL.maxX && at.y > WALL.minY && at.y < WALL.maxY) under += 2;
    }
    expect(under).toBeGreaterThan(60);
    expect(catBypasses().map((w) => [w.edge.id, w.round])).toEqual([[ROAD.id, 'Patrol Hut']]);
    // The planner still routes over it: the road is the route, as it always was.
    expect(planDrive(NODES.hut, 'tower-three', 'snowcat').length).toBeGreaterThan(1);
  });

  test('the way round is part of the road: on open ground, a hull clear of the hut, wide enough to steer on', () => {
    const points = way();
    expect(closestPointOnPolyline(points[0], ROAD.points).distance).toBeLessThan(1e-6);
    expect(closestPointOnPolyline(points[points.length - 1], ROAD.points).distance).toBeLessThan(1e-6);
    expect(points[0]).toEqual(NODES.hut);
    let total = 0;
    for (let i = 1; i < points.length; i++) total += dist(points[i - 1], points[i]);
    let beyond = 0;
    for (let along = 0; along <= total; along += 4) {
      const at = pointAlong(points, along);
      expect(catInSolid(at), `${at.x},${at.y}`).toBeNull();
      expect(catAllowed(at, OPEN)).toBe(true);
      expect(walkable(at)).toBe(true);
      expect(inWall(at, CAT_ROAD.shoulder)).toBe(false);
      // Side on, the whole width of the machine passes the hut.
      expect(fromHut(at)).toBeGreaterThanOrEqual(CAT_ROAD.hull);
      if (offRoad(at) > CAT_ROAD.corridor) beyond++;
    }
    // Part of it is ground the road's own corridor never reached: that is the shoulder this adds.
    expect(beyond).toBeGreaterThan(5);
    const xs = points.map((p) => p.x);
    const ys = points.map((p) => p.y);
    const pad = CAT_ROAD.shoulder + 20;
    for (const o of obstaclesIn(Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad)) {
      expect(closestPointOnPolyline(o.pos, points).distance, `${o.kind} at ${o.pos.x},${o.pos.y}`).toBeGreaterThan(CAT_ROAD.shoulder + o.r);
    }
    // Beside the east wall there is room to steer: forty across, clear of the wall and on its road.
    const y = (WALL.minY + WALL.maxY) / 2;
    let room = 0;
    for (let x = WALL.maxX; x < WALL.maxX + 160; x++) if (!catInSolid({ x, y }) && catAllowed({ x, y }, OPEN)) room++;
    expect(room).toBeGreaterThanOrEqual(40);
    // The other side of the hut is not a road.
    expect(catAllowed({ x: WALL.minX - CAT_ROAD.hull, y }, OPEN)).toBe(false);
  });

  test('it is shut when the road is, by the same rule', () => {
    const [, south, north] = way();
    // Beside the hut's east wall, past the edge of every road's own corridor.
    const beside = { x: (south.x + north.x) / 2, y: (WALL.minY + WALL.maxY) / 2 };
    expect(offRoad(beside)).toBeGreaterThan(CAT_ROAD.corridor + 5);
    expect(catAllowed(beside, OPEN)).toBe(true);
    expect(catConfine(beside, beside, OPEN)).toBeNull();
    const shut = { shut: new Set([ROAD.id]), debris: () => false };
    expect(catAllowed(beside, shut)).toBe(false);
    expect(catConfine(beside, beside, shut)).toMatchObject({ pos: beside });
    // The corner to steer for from the hut's door is the first of the way round.
    expect(catAim(NODES.hut, ROAD.points[1], OPEN)).toEqual(south);
    expect(catAim(south, ROAD.points[1], OPEN)).toEqual(ROAD.points[1]);
    expect(catAim(ROAD.points[1], NODES.hut, OPEN)).toEqual(south);
    // Dense debris on the way round is refused like debris on any road.
    expect(catAllowed(beside, { shut: new Set(), debris: (p) => dist(p, beside) < 20 })).toBe(false);
  });

  test('sent up Cache Road and back, it goes round the hut both ways and never touches it', () => {
    const { sim } = driving();
    const s = sim.state;
    place(sim, NODES.hut, { x: NODES.hut.x - 60, y: NODES.hut.y });
    sim.drainEvents();
    const up = follow(sim, ROAD.points[1]);
    expect(s.player.moveTarget).toBeNull();
    expect(dist(s.cat.pos, ROAD.points[1])).toBeLessThan(13);
    expect(up.seconds).toBeLessThan(20);
    const down = follow(sim, NODES.hut);
    expect(s.player.moveTarget).toBeNull();
    expect(dist(s.cat.pos, NODES.hut)).toBeLessThan(13);
    expect(down.seconds).toBeLessThan(20);
    for (const trip of [up, down]) {
      expect(cues(trip.events).filter((c) => c === 'impact' || c === 'blocked')).toEqual([]);
      expect(trip.inside).toBe(0);
      expect(trip.off).toBe(0);
      // The line it takes leaves the width of the machine clear of the wall.
      expect(trip.nearest).toBeGreaterThanOrEqual(CAT_ROAD.hull);
    }
    hold(sim, 2);
    expect(s.cat.motion).toMatchObject({ status: 'driving', speed: 0 });
    expect(dist(s.cat.pos, NODES.hut)).toBeLessThan(13);
    expect(s.patient).toMatchObject({ carrier: 'snowcat', pos: s.cat.pos });
  });

  test('sent to a place the hut stands on, it pulls up beside the hut', () => {
    const { sim } = driving();
    const s = sim.state;
    place(sim, { x: 1200, y: 4372 }, NODES.hut);
    sim.drainEvents();
    // Where the app sends it for a tap on the hut: the nearest point of its road, which is under the roof.
    const tapped = nearestOnNetwork(LANDMARKS['patrol-hut'].pos, 'snowcat')!.point;
    expect(catInSolid(tapped)).toBe('the Patrol Hut');
    const stand = catReach(tapped, OPEN);
    expect(catInSolid(stand)).toBeNull();
    expect(catAllowed(stand, OPEN)).toBe(true);
    expect(catReach(stand, OPEN)).toBe(stand);
    const trip = follow(sim, tapped);
    expect(s.player.moveTarget).toBeNull();
    expect(trip.seconds).toBeLessThan(20);
    expect(dist(s.cat.pos, stand)).toBeLessThan(13);
    expect(cues(trip.events).filter((c) => c === 'impact' || c === 'blocked')).toEqual([]);
    expect(trip.inside).toBe(0);
    expect(s.cat.motion!.status).toBe('driving');
  });

  test('driven at the hut by hand it meets the wall, is recovered outside it, and is steered round on the shoulder', () => {
    const { sim } = driving();
    const s = sim.state;
    place(sim, NODES.hut, { x: NODES.hut.x, y: NODES.hut.y - 100 });
    sim.drainEvents();
    sim.setSnowcatInput({ steer: 0, throttle: 1, brake: 0 });
    const events = hold(sim, 4);
    expect(cues(events).filter((c) => c === 'impact')).toHaveLength(1);
    expect(cues(events).filter((c) => c === 'blocked')).toHaveLength(1);
    expect(s.cat.motion).toMatchObject({ status: 'blocked', reason: 'Against the Patrol Hut' });
    expect(toasts(events)).toContain('Against the Patrol Hut. Back out, or recover the snowcat.');
    expect(s.cat.pos.y).toBeGreaterThan(WALL.maxY + CAT_ROAD.body);
    expect(catInSolid(s.cat.pos)).toBeNull();
    expect(s.patient!.carrier).toBe('snowcat');

    expect(sim.interact()).toEqual({ ok: true });
    expect(s.cat.motion).toMatchObject({ status: 'driving', speed: 0 });
    expect(catInSolid(s.cat.pos)).toBeNull();
    expect(offRoad(s.cat.pos)).toBeLessThan(1e-6);
    sim.drainEvents();

    // No route and no pedals: a direction held east along the front of the hut, then north up its side.
    const corner = way()[1];
    const seen: SimEvent[] = [];
    let seconds = 0;
    while (s.cat.pos.y > WALL.minY - 80 && seconds < 40) {
      sim.setMoveInput(s.cat.pos.x < corner.x - 6 && s.cat.pos.y > WALL.maxY ? { x: 1, y: 0 } : { x: 0, y: -1 });
      sim.step(DT);
      seconds += DT;
      seen.push(...sim.drainEvents());
      expect(catInSolid(s.cat.pos)).toBeNull();
    }
    sim.setMoveInput({ x: 0, y: 0 });
    expect(s.cat.pos.y).toBeLessThanOrEqual(WALL.minY - 80);
    expect(cues(seen).filter((c) => c === 'blocked')).toEqual([]);
    expect(s.cat.motion!.status).toBe('driving');
    expect(catAllowed(s.cat.pos, OPEN)).toBe(true);
  });

  test('a stuck machine is never put back inside a building', () => {
    const rules = { shut: new Set<string>(), debris: () => false };
    for (let along = 0; along <= 260; along += 5) {
      const under = pointAlong(ROAD.points, along);
      for (const heading of [-Math.PI / 2, Math.PI / 2]) {
        const spot = catRecoverySpot(under, heading, rules)!;
        expect(catInSolid(spot.pos), `from ${along}`).toBeNull();
        expect(offRoad(spot.pos)).toBeLessThan(1e-6);
      }
    }
  });

  test.each([
    ['the storm', DEFAULT_SEED, STORM],
    ['the clearing', ALTERNATE_SEED, CLEARING],
  ] as const)('in %s the planned route over Cache Road is driven to the hut and on to the bay, the same way every time', (_name, seed, plan) => {
    const play = (): { at: Vec; clock: number; drove: number; hits: string[]; nearest: number } => {
      const { sim, pilot } = driving(seed, plan);
      const s = sim.state;
      const seen: SimEvent[] = [];
      let nearest = Infinity;
      const watch = (): void => {
        seen.push(...sim.drainEvents());
        nearest = Math.min(nearest, fromHut(s.cat.pos));
      };
      // To the top of Cache Road by the planner's own route, then down the whole of it to the hut's door.
      expect(pilot.driveTo('tower-three')).toBe(true);
      watch();
      const route = planDrive(s.cat.pos, 'hut', 'snowcat', sim.blockedSnowcatEdges());
      expect(route.some((p) => p.x === ROAD.points[1].x && p.y === ROAD.points[1].y)).toBe(true);
      for (let i = 0; i < route.length; i++) {
        expect(sim.setMoveTarget(route[i], i < route.length - 1)).toEqual({ ok: true });
        for (let n = 0; n < 60 / DT && s.player.moveTarget; n++) {
          sim.step(DT);
          watch();
          expect(catInSolid(s.cat.pos)).toBeNull();
        }
        expect(s.player.moveTarget).toBeNull();
      }
      expect(dist(s.cat.pos, NODES.hut)).toBeLessThan(13);
      const hits = cues(seen).filter((c) => c === 'impact' || c === 'blocked');
      expect(pilot.driveTo('aid'), `${s.cat.status} at ${s.cat.pos.x.toFixed(1)},${s.cat.pos.y.toFixed(1)}`).toBe(true);
      expect(sim.currentInteraction()).toMatchObject({ id: 'deliver-snowcat', ok: true });
      expect(sim.interact()).toEqual({ ok: true });
      expect(s.facts.evacMode).toBe('snowcat');
      return { at: { ...s.cat.pos }, clock: s.clock.shift, drove: s.facts.cat.driveDistance, hits, nearest };
    };
    const first = play();
    expect(first.hits).toEqual([]);
    expect(first.nearest).toBeGreaterThanOrEqual(CAT_ROAD.hull);
    expect(play()).toEqual(first);
  });
});

describe('what the signposts say is shut, the snowcat will not take', () => {
  const catRoadIds = new Set(EDGES.filter((e) => edgeAllows(e, 'snowcat')).map((e) => e.id));
  const signed = (sim: MissionSim): Set<string> => new Set(routeClosures(sim.state, (id) => sim.isRestricted(id)).filter((c) => catRoadIds.has(c.edgeId)).map((c) => c.edgeId));
  const burial = (at: Vec): DebrisField => ({
    zoneId: 'spruce-glades',
    kind: 'natural',
    coverage: 0.9,
    polygon: [{ x: at.x - 90, y: at.y - 90 }, { x: at.x + 90, y: at.y - 90 }, { x: at.x + 90, y: at.y + 90 }, { x: at.x - 90, y: at.y + 90 }],
  });

  test('the roads it cannot be routed over are exactly the snowcat roads the signs mark shut', () => {
    const { sim } = driving();
    const s = sim.state;
    expect(sim.blockedSnowcatEdges()).toEqual(signed(sim));
    // The morning's debris is on Bowl Traverse, which no snowcat fits on anyway.
    expect(routeClosures(s, (id) => sim.isRestricted(id)).length).toBeGreaterThan(0);
    expect([...sim.blockedSnowcatEdges()]).toEqual([]);

    s.debris.push(burial(HOMEWARD_MID.points[1]));
    expect([...signed(sim)]).toEqual(['homeward-mid']);
    expect(sim.blockedSnowcatEdges()).toEqual(signed(sim));
    // Debris that has not built up to dense closes nothing, on the sign or under the belts.
    s.debris[s.debris.length - 1].coverage = 0.4;
    expect(sim.blockedSnowcatEdges()).toEqual(signed(sim));
    expect([...sim.blockedSnowcatEdges()]).toEqual([]);
  });

  test('a zone closure shuts a snowcat road by the same rule the signs use', () => {
    for (const closed of [() => true, () => false, (id: string) => id === 'north-bowl']) {
      const signs = new Set(routeClosures({ zones: {} as never, debris: [] }, closed as never).filter((c) => catRoadIds.has(c.edgeId)).map((c) => c.edgeId));
      expect(shutCatRoads(closed as never)).toEqual(signs);
      for (const edge of EDGES) expect(catRoadShut(edge, closed as never)).toBe(!!edge.zoneId && (closed as (id: string) => boolean)(edge.zoneId));
    }
  });

  test('a shut road is not part of what it may drive on: it may only leave it, and is recovered off it', () => {
    const rules = { shut: new Set(['homeward-mid']), debris: () => false };
    const a = HOMEWARD_MID.points[1];
    const b = HOMEWARD_MID.points[2];
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    expect(catConfine(mid, mid, { shut: new Set(), debris: () => false })).toBeNull();
    expect(catConfine(mid, mid, rules)).toEqual({ pos: mid, reason: 'Homeward is closed' });
    const open = nearestOnNetwork(mid, 'snowcat', rules.shut)!.point;
    const toward = normalize(sub(open, mid));
    expect(catConfine(mid, { x: mid.x + toward.x * 3, y: mid.y + toward.y * 3 }, rules)).toBeNull();
    expect(catConfine(mid, { x: mid.x - toward.x * 3, y: mid.y - toward.y * 3 }, rules)).toEqual({ pos: mid, reason: 'Homeward is closed' });
    const spot = catRecoverySpot(mid, 0, rules)!;
    expect(dist(spot.pos, open)).toBeLessThan(1e-6);
    expect(nearestOnNetwork(spot.pos, 'snowcat', rules.shut)!.distance).toBeLessThan(1e-6);
    // From an open road, the way on to the shut one is the edge of the corridor.
    const from = HOMEWARD_MID.points[0];
    const into = normalize(sub(HOMEWARD_MID.points[1], from));
    const far = { x: from.x + into.x * (CAT_ROAD.corridor + 30), y: from.y + into.y * (CAT_ROAD.corridor + 30) };
    const kept = catConfine({ x: from.x + into.x * 40, y: from.y + into.y * 40 }, far, rules)!;
    expect(kept.reason).toBe('Homeward is closed');
    expect(nearestOnNetwork(kept.pos, 'snowcat', rules.shut)!.distance).toBeCloseTo(CAT_ROAD.corridor, 6);
  });

  test('dense debris across the road stops it short, and it is recovered clear of it', () => {
    const { sim } = driving();
    const s = sim.state;
    const field = burial(HOMEWARD_MID.points[1]);
    s.debris.push(field);
    place(sim, HOMEWARD_MID.points[0], HOMEWARD_MID.points[1]);
    const v0 = s.patient!.vitality;
    const t0 = s.clock.shift;
    sim.setSnowcatInput({ steer: 0, throttle: 1, brake: 0 });
    let inside = false;
    const events = hold(sim, 12, () => (inside ||= pointInPolygon(s.cat.pos, field.polygon)));
    expect(inside).toBe(false);
    expect(dist(s.cat.pos, HOMEWARD_MID.points[0])).toBeGreaterThan(200);
    expect(s.cat.motion).toMatchObject({ status: 'blocked', reason: 'Dense debris across the road' });
    expect(toasts(events).some((t) => /Dense debris across the road/.test(t))).toBe(true);
    expect(s.patient!.vitality).toBeCloseTo(v0 - VITALITY.snowcatPerSecond * (s.clock.shift - t0), 6);
    expect(sim.currentInteraction()?.id).toBe('recover-snowcat');
    expect(sim.interact()).toEqual({ ok: true });
    expect(pointInPolygon(s.cat.pos, field.polygon)).toBe(false);
    expect(offRoad(s.cat.pos)).toBeLessThan(0.01);
    expect(s.patient!.carrier).toBe('snowcat');
  });

  test('a route planned round what is shut gets it to the aid station without touching the debris', () => {
    const { sim, pilot } = driving();
    const s = sim.state;
    const field = burial(HOMEWARD_MID.points[1]);
    s.debris.push(field);
    const route = planDrive(s.player.pos, 'aid', 'snowcat', sim.blockedSnowcatEdges());
    for (const p of route) expect(closestPointOnPolyline(p, HOMEWARD_MID.points).distance > 1 || HOMEWARD_MID.points.some((end) => dist(end, p) < 1)).toBe(true);
    let inside = false;
    const step = sim.step.bind(sim);
    sim.step = (dt: number): void => {
      step(dt);
      inside ||= pointInPolygon(s.cat.pos, field.polygon);
    };
    expect(pilot.driveTo('aid'), `${s.cat.status} at ${s.cat.pos.x.toFixed(1)},${s.cat.pos.y.toFixed(1)}`).toBe(true);
    sim.step = step;
    expect(inside).toBe(false);
    expect(sim.interact()).toEqual({ ok: true });
    expect(s.facts.evacMode).toBe('snowcat');
  });
});

describe('the unloading bay is at the head of the approach, clear of everything that stands', () => {
  const masses = STRUCTURE_PLANS.flatMap((plan) => plan.masses.map((mass) => ({ name: plan.name, rect: massRect(plan, mass) })));
  const posts: Vec[] = [...TERMINAL_PLANS.flatMap((t) => t.legs.map((leg) => ({ x: t.anchor.x + leg.x, y: t.anchor.y + leg.y }))), ...LIFT_TOWERS.map((t) => t.pos)];
  const trees = allObstacles();
  const signs = signposts().map((sign) => sign.pos);
  const rules = { shut: new Set<string>(), debris: () => false };
  /** How much room there is round a point: to the nearest wall, trunk, boulder, terminal leg, tower or signpost. */
  const room = (p: Vec): number => {
    let least = Infinity;
    for (const { rect } of masses) least = Math.min(least, offBox(p, rect));
    for (const post of posts) least = Math.min(least, dist(p, post) - CAT_ROAD.post);
    for (const tree of trees) least = Math.min(least, dist(p, tree.pos) - tree.r);
    for (const sign of signs) least = Math.min(least, dist(p, sign));
    return least;
  };
  /** Everywhere in the bay the middle of the machine can stand. */
  const stands: Vec[] = [];
  for (let dx = -AID_UNLOAD.radius; dx <= AID_UNLOAD.radius; dx += 2) {
    for (let dy = -AID_UNLOAD.radius; dy <= AID_UNLOAD.radius; dy += 2) {
      const p = { x: BAY.x + dx, y: BAY.y + dy };
      if (Math.hypot(dx, dy) <= AID_UNLOAD.radius && !catInSolid(p) && catAllowed(p, rules)) stands.push(p);
    }
  }
  /** The outline of the machine from above, a point every few units round it: 188 long, 96 across. */
  const outline = (at: Vec, heading: number): Vec[] => {
    const out: Vec[] = [];
    const fx = Math.cos(heading);
    const fy = Math.sin(heading);
    const half = { l: CAT_HULL.length / 2, w: CAT_HULL.width / 2 };
    const put = (along: number, across: number): void => void out.push({ x: at.x + fx * along - fy * across, y: at.y + fy * along + fx * across });
    for (let t = -1; t <= 1; t += 1 / 12) {
      put(t * half.l, half.w);
      put(t * half.l, -half.w);
      put(half.l, t * half.w);
      put(-half.l, t * half.w);
    }
    return out;
  };

  test('it is on the middle of the new approach road, well back from a door, a node and a landmark that have not moved', () => {
    const hit = closestPointOnPolyline(BAY, AID_ROAD.points);
    expect(hit.distance).toBeLessThan(1e-9);
    expect(hit.along).toBeCloseTo(BAY_ALONG, 6);
    expect(BAY).toEqual(pointAlong(AID_ROAD.points, AID_UNLOAD.along));
    expect(offRoad(BAY)).toBeLessThan(1e-9);
    expect(AID_UNLOAD.setback).toBeCloseTo(AID_ROAD.length - BAY_ALONG, 9);
    expect(dist(BAY, NODES.aid)).toBeGreaterThan(300);
    expect(dist(BAY, NODES.aid)).toBeGreaterThan(EVAC.deliverRange + AID_UNLOAD.radius);
    // It lies along the road, pointed down it toward the door: the way a machine in it is stood.
    const way = normalize(sub(pointAlong(AID_ROAD.points, BAY_ALONG + 1), BAY));
    expect(Math.cos(AID_UNLOAD.heading)).toBeCloseTo(way.x, 9);
    expect(Math.sin(AID_UNLOAD.heading)).toBeCloseTo(way.y, 9);
    expect(AID_UNLOAD.handoff).toBe(NODES.aid);
    expect(aidReceiving().unload).toBe(NODES.aid);
    expect(AID_UNLOAD.radius).toBeLessThan(EVAC.catCorridor);
    expect(AID_UNLOAD.radius).toBeLessThan(EVAC.deliverRange);
    // The whole of it is on the approach, past the junction, and its far side is where the machine's road ends.
    expect(BAY_ALONG).toBeGreaterThanOrEqual(AID_UNLOAD.radius);
    expect(catInSolid(BAY)).toBeNull();
    expect(catAllowed(BAY, rules)).toBe(true);
    expect(stands.length).toBeGreaterThan(180);
    const reach = Math.max(...stands.map((p) => (p.x - BAY.x) * Math.cos(AID_UNLOAD.heading) + (p.y - BAY.y) * Math.sin(AID_UNLOAD.heading)));
    expect(reach).toBeLessThanOrEqual(CAT_ROAD.bayEnd + 1e-6);
    expect(reach).toBeGreaterThan(CAT_ROAD.bayEnd - 2);
    expect(CAT_ROAD.bayEnd).toBeLessThan(AID_UNLOAD.radius - 4);
  });

  test('the hull the rules keep clear is the machine that is drawn', () => {
    expect(CAT_HULL.length).toBe(SNOWCAT.length);
    expect(CAT_HULL.width).toBe(SNOWCAT.width);
    expect(Math.hypot(CAT_HULL.length / 2, CAT_HULL.width / 2)).toBeLessThan(CAT_HULL.swing);
    // The mesh itself, blade carried as it is always driven, doors shut and open: nothing of it is further from its middle.
    for (const doors of [{ door: 0, rearDoor: 0 }, { door: 0, rearDoor: 1 }, { door: 1, rearDoor: 1 }]) {
      for (const heading of [0, 0.7, AID_UNLOAD.heading, Math.PI]) {
        const mesh = new SnowcatMesh();
        mesh.build({
          heading, pitch: 0, roll: 0, compression: 0, bob: 0, trackLeft: 0, trackRight: 0, sink: 0, operator: 'ines', stickLeft: 0, stickRight: 0, sway: 0,
          blade: 0, brake: 0, lights: true, beacon: true, spin: 0, patient: true, towing: false, view: 'outside', low: false, ground: () => 0, ...doors,
        });
        let swing = 0;
        for (let i = 0; i < mesh.count; i++) swing = Math.max(swing, Math.hypot(mesh.data[i * CAT_VERTEX], mesh.data[i * CAT_VERTEX + 1]));
        expect(swing).toBeGreaterThan(CAT_HULL.length / 2);
        expect(swing).toBeLessThanOrEqual(CAT_HULL.swing);
      }
    }
  });

  test('from anywhere it can stand in the bay, turned any way at all, no part of it reaches a building, a terminal, a tower, a tree or a signpost', () => {
    const least = (of: (at: Vec) => number): number => stands.reduce((low, at) => Math.min(low, of(at)), Infinity);
    for (const { name, rect } of masses) expect(least((at) => offBox(at, rect)), name).toBeGreaterThanOrEqual(CAT_HULL.swing);
    expect(least((at) => posts.reduce((low, post) => Math.min(low, dist(at, post) - CAT_ROAD.post), Infinity))).toBeGreaterThanOrEqual(CAT_HULL.swing);
    expect(least((at) => trees.reduce((low, tree) => Math.min(low, dist(at, tree.pos) - tree.r), Infinity))).toBeGreaterThan(CAT_HULL.swing + 60);
    expect(least((at) => signs.reduce((low, sign) => Math.min(low, dist(at, sign)), Infinity))).toBeGreaterThanOrEqual(CAT_HULL.swing);
    expect(least(room)).toBeGreaterThanOrEqual(CAT_HULL.swing);
    // The same thing the long way: the 188 by 96 outline, turned through a full circle on every one of those spots.
    const inside = (p: Vec): string | null => masses.find(({ rect }) => p.x >= rect.minX && p.x <= rect.maxX && p.y >= rect.minY && p.y <= rect.maxY)?.name ?? null;
    const around = obstaclesIn(BAY.x - 400, BAY.y - 400, BAY.x + 400, BAY.y + 400);
    expect(around.length).toBeGreaterThan(3);
    let checked = 0;
    let hit: string | null = null;
    for (const at of stands.filter((p, i) => i % 3 === 0 || dist(p, BAY) > AID_UNLOAD.radius - 3)) {
      for (let turn = 0; turn < 72; turn++) {
        for (const p of outline(at, (turn * Math.PI) / 36)) {
          hit ??= inside(p) ?? (inWall(p) ? 'a wall' : null) ?? (around.some((tree) => dist(p, tree.pos) <= tree.r) ? 'a tree' : null);
          checked++;
        }
      }
    }
    expect(hit).toBeNull();
    expect(checked).toBeGreaterThan(100000);
    // The new bay stays outside the lodge plaza and chair loading area, even at its nearest usable edge.
    expect(least((at) => offBuilding(at, 'base-lodge'))).toBeGreaterThan(CAT_HULL.swing + 100);
    expect(least((at) => dist(at, NODES['lift-base']))).toBeGreaterThan(CAT_HULL.swing + 95);
    expect(least((at) => offBuilding(at, 'aid-station'))).toBeGreaterThan(280);
  });

  test('nowhere further down the approach is a legal turning area, and the door has no room', () => {
    const here = room(BAY);
    expect(here).toBeGreaterThanOrEqual(CAT_HULL.swing + AID_UNLOAD.radius);
    for (let along = BAY_END + 0.5; along <= AID_ROAD.length; along += 2) expect(catInSolid(pointAlong(AID_ROAD.points, along)), `at ${along}`).toBe(CAT_BAY_END);
    expect(room(NODES.aid)).toBeLessThan(CAT_HULL.swing);
    // Where the road ends, the machine laid along it is through the receiving wall: this is why the bay is not there.
    const wall = massRect(aidReceiving().plan, aidReceiving().plan.masses[0]);
    expect(wall.minY - NODES.aid.y).toBeLessThan(CAT_HULL.width / 2);
    const tail = sub(NODES.aid, AID_ROAD.points.at(-2)!);
    const nose = outline(NODES.aid, Math.atan2(tail.y, tail.x));
    expect(nose.some((p) => p.x >= wall.minX && p.x <= wall.maxX && p.y >= wall.minY && p.y <= wall.maxY)).toBe(true);
    expect(catInSolid(NODES.aid)).toBe(CAT_BAY_END);
  });
});

describe('unloading at the marked bay', () => {
  /** The way in from upper Homeward to the signed Y and on down the approach. */
  const WAY_IN: Vec[] = [HOMEWARD_MID.points.at(-2)!, ...AID_ROAD.points];
  const JUNCTION = dist(WAY_IN[0], WAY_IN[1]);
  /** On Homeward, pointed at the junction: well short of the bay. */
  const nearAid = (): ShiftRun => {
    const run = driving();
    place(run.sim, pointAlong(WAY_IN, JUNCTION - 220), NODES['homeward-low']);
    return run;
  };
  /** Driven by hand down the middle of the road until `until` says stop. */
  const downApproach = (sim: MissionSim, throttle: number, until: () => boolean, seen: SimEvent[] = []): SimEvent[] => {
    const s = sim.state;
    for (let i = 0; i < 30 / DT && !until(); i++) {
      const ahead = pointAlong(WAY_IN, closestPointOnPolyline(s.cat.pos, WAY_IN).along + 50);
      const m = s.cat.motion!;
      const turn = Math.atan2(Math.cos(m.heading) * (ahead.y - s.cat.pos.y) - Math.sin(m.heading) * (ahead.x - s.cat.pos.x), Math.cos(m.heading) * (ahead.x - s.cat.pos.x) + Math.sin(m.heading) * (ahead.y - s.cat.pos.y));
      sim.setSnowcatInput({ steer: Math.max(-1, Math.min(1, turn * 2.4)), throttle, brake: 0 });
      seen.push(...hold(sim, DT));
    }
    return seen;
  };

  test('it has to be in the bay, and it has to be stopped', () => {
    const { sim } = nearAid();
    const s = sim.state;
    expect(dist(s.cat.pos, BAY)).toBeGreaterThan(EVAC.deliverRange);
    expect(sim.currentInteraction()).toBeNull();
    expect(sim.interact().ok).toBe(false);

    const seen = downApproach(sim, 0.6, () => dist(s.cat.pos, BAY) <= AID_UNLOAD.radius + 12);
    // Close, still outside the paint.
    expect(dist(s.cat.pos, BAY)).toBeGreaterThan(AID_UNLOAD.radius);
    expect(sim.currentInteraction()).toEqual({ id: 'deliver-snowcat', label: 'Unload at the Base Aid Station', ok: false, reason: 'Pull into the marked unloading bay first' });
    expect(sim.interact()).toEqual({ ok: false, reason: 'Pull into the marked unloading bay first' });

    downApproach(sim, 0.6, () => dist(s.cat.pos, BAY) <= AID_UNLOAD.radius - 4, seen);
    // In the bay and still rolling.
    expect(Math.abs(s.cat.motion!.speed)).toBeGreaterThan(EVAC.unloadSpeed);
    expect(sim.currentInteraction()).toEqual({ id: 'deliver-snowcat', label: 'Unload at the Base Aid Station', ok: false, reason: 'Stop the snowcat before unloading' });
    expect(sim.interact()).toEqual({ ok: false, reason: 'Stop the snowcat before unloading' });
    expect(s.facts.deliveredAt).toBeNull();
    expect(cues(seen)).not.toContain('parked');

    sim.setSnowcatInput({ steer: 0, throttle: 0, brake: 1 });
    while (s.cat.motion!.speed > 1) seen.push(...hold(sim, DT));
    sim.setSnowcatInput(null);
    seen.push(...hold(sim, 0.5));
    expect(dist(s.cat.pos, BAY)).toBeLessThanOrEqual(AID_UNLOAD.radius);
    expect(cues(seen).filter((c) => c === 'parked')).toHaveLength(1);
    expect(cues(seen)).not.toContain('impact');
    expect(s.cat.status).toBe('Stopped in the unloading bay');
    expect(sim.currentInteraction()).toEqual({ id: 'deliver-snowcat', label: 'Unload at the Base Aid Station', ok: true, reason: '' });
    // Standing there is not unloading: nothing happens until it is asked for.
    hold(sim, 3);
    expect(s.facts.deliveredAt).toBeNull();
    expect(s.patient).toMatchObject({ carrier: 'snowcat', pos: s.cat.pos });

    const vitality = s.patient!.vitality;
    expect(sim.interact()).toEqual({ ok: true });
    expect(s.facts).toMatchObject({ deliveredAt: s.clock.shift, evacMode: 'snowcat', vitalityAtDelivery: vitality });
    expect(sim.drainEvents()).toContainEqual({ kind: 'delivered', mode: 'snowcat' });
    // Handed over: the machine stays in its bay, whatever is held, and the patient is at the receiving door's anchor.
    const at = { ...s.cat.pos };
    sim.setSnowcatInput({ steer: 0, throttle: 1, brake: 0 });
    hold(sim, 1);
    expect(s.cat.pos).toEqual(at);
    expect(dist(s.cat.pos, BAY)).toBeLessThanOrEqual(AID_UNLOAD.radius);
    expect(s.cat.status).toBe('Unloaded in the bay at the Base Aid Station');
    expect(s.patient!.pos).toEqual(NODES.aid);
    expect(s.patient!.pos).toEqual(aidReceiving().unload);
    expect(s.timeline.filter((l) => /medical team met the snowcat in the unloading bay/.test(l.text))).toHaveLength(1);
    expect(s.timeline.some((l) => /delivered to the Base Aid Station by snowcat/.test(l.text))).toBe(true);
    expect(sim.currentInteraction()).toBeNull();
  });

  test('what is said about unloading goes by how far the bay is, not the building', () => {
    const { sim } = nearAid();
    const s = sim.state;
    const said = new Set<string>();
    for (let along = JUNCTION - 220; along <= JUNCTION + BAY_END; along += 4) {
      const at = pointAlong(WAY_IN, along);
      place(sim, at, pointAlong(WAY_IN, along + 10));
      const offered = sim.currentInteraction();
      const gap = dist(at, BAY);
      if (gap <= AID_UNLOAD.radius) expect(offered).toMatchObject({ id: 'deliver-snowcat', ok: true });
      else if (gap < EVAC.deliverRange) expect(offered).toMatchObject({ id: 'deliver-snowcat', ok: false, reason: 'Pull into the marked unloading bay first' });
      else expect(offered).toBeNull();
      said.add(offered ? offered.reason || 'unload' : 'nothing');
    }
    expect([...said].sort()).toEqual(['Pull into the marked unloading bay first', 'nothing', 'unload']);
    // In front of the receiving door is not the bay any more. A machine stood there by hand is told nothing about unloading...
    expect(dist(NODES.aid, BAY)).toBeGreaterThan(EVAC.deliverRange);
    place(sim, NODES.aid, { x: NODES.aid.x, y: NODES.aid.y + 100 });
    expect(sim.currentInteraction()).toBeNull();
    expect(sim.interact().ok).toBe(false);
    expect(s.facts.deliveredAt).toBeNull();
    // ...and one that is driven cannot get there to be told otherwise.
    place(sim, BAY, pointAlong(AID_ROAD.points, BAY_ALONG + 40));
    sim.setSnowcatInput({ steer: 0, throttle: 1, brake: 0 });
    let nearest = Infinity;
    hold(sim, 6, () => (nearest = Math.min(nearest, dist(s.cat.pos, NODES.aid))));
    expect(nearest).toBeGreaterThan(300);
    expect(s.facts.deliveredAt).toBeNull();
  });

  test('driven into the bay at pace, nothing is unloaded: it is stopped by the end of the bay and waits to be asked', () => {
    const { sim } = nearAid();
    const s = sim.state;
    let refused = 0;
    const seen = downApproach(sim, 0.8, () => {
      if (dist(s.cat.pos, BAY) <= AID_UNLOAD.radius && Math.abs(s.cat.motion!.speed) > EVAC.unloadSpeed) {
        expect(sim.interact()).toEqual({ ok: false, reason: 'Stop the snowcat before unloading' });
        refused++;
      }
      return s.cat.motion!.touching > 0 && Math.abs(s.cat.motion!.speed) < 1;
    });
    expect(refused).toBeGreaterThan(0);
    expect(cues(seen)).toContain('impact');
    expect(s.facts.deliveredAt).toBeNull();
    expect(s.patient?.carrier).toBe('snowcat');
    expect(alongApproach(s.cat.pos)).toBeLessThanOrEqual(BAY_END + 1e-6);
    sim.setSnowcatInput(null);
    hold(sim, 2);
    expect(s.facts.deliveredAt).toBeNull();
    expect(dist(s.cat.pos, BAY)).toBeLessThanOrEqual(AID_UNLOAD.radius);
    expect(sim.currentInteraction()).toEqual({ id: 'deliver-snowcat', label: 'Unload at the Base Aid Station', ok: true, reason: '' });
  });

  test('a place tapped at the Aid Station, its door or the end of its road is driven to as the bay, and it is stood square in it', () => {
    for (const tapped of [NODES.aid, LANDMARKS['aid-station'].pos, aidReceiving().door]) {
      const { sim } = nearAid();
      const s = sim.state;
      expect(sim.setMoveTarget(tapped)).toEqual({ ok: true });
      let widest = 0;
      let furthest = 0;
      const seen: SimEvent[] = [];
      for (let i = 0; i < 40 / DT && s.player.moveTarget; i++) {
        seen.push(...hold(sim, DT));
        widest = Math.max(widest, offRoad(s.cat.pos));
        furthest = Math.max(furthest, alongApproach(s.cat.pos));
      }
      seen.push(...hold(sim, 2));
      expect(s.player.moveTarget).toBeNull();
      expect(widest).toBeLessThan(12);
      expect(furthest).toBeLessThan(BAY_END);
      expect(cues(seen)).not.toContain('impact');
      expect(cues(seen)).not.toContain('blocked');
      expect(cues(seen).filter((c) => c === 'parked')).toHaveLength(1);
      // Pulled up in the middle of the bay, turned to lie along the approach, and left for the driver to unload.
      expect(dist(s.cat.pos, BAY)).toBeLessThan(AID_UNLOAD.radius / 2);
      const off = Math.atan2(Math.sin(s.cat.motion!.heading - AID_UNLOAD.heading), Math.cos(s.cat.motion!.heading - AID_UNLOAD.heading));
      expect(Math.abs(off)).toBeLessThan(0.1);
      expect(s.cat.motion!.speed).toBe(0);
      expect(s.facts.deliveredAt).toBeNull();
      expect(sim.currentInteraction()).toEqual({ id: 'deliver-snowcat', label: 'Unload at the Base Aid Station', ok: true, reason: '' });
    }
  });

  test('coming down Homeward it turns into the bay at the junction and squares up, with nothing in reach the whole way round', () => {
    const { sim, pilot } = driving();
    const s = sim.state;
    const homeward = EDGES.find((e) => e.id === 'homeward-base')!;
    place(sim, pointAlong(homeward.points, homeward.length - 260), NODES.plaza);
    const came = s.cat.motion!.heading;
    let least = Infinity;
    let turned = 0;
    const step = sim.step.bind(sim);
    sim.step = (dt: number): void => {
      step(dt);
      if (dist(s.cat.pos, BAY) > AID_UNLOAD.radius) return;
      // In the bay, at whatever angle it has got to: the nearest wall and the nearest trunk against the swing of the hull.
      least = Math.min(least, offBuilding(s.cat.pos, 'base-lodge'), ...obstaclesIn(s.cat.pos.x - 300, s.cat.pos.y - 300, s.cat.pos.x + 300, s.cat.pos.y + 300).map((tree) => dist(s.cat.pos, tree.pos) - tree.r));
      turned = Math.max(turned, Math.abs(Math.atan2(Math.sin(s.cat.motion!.heading - came), Math.cos(s.cat.motion!.heading - came))));
    };
    expect(pilot.driveToBay(), `${s.cat.status} at ${s.cat.pos.x.toFixed(1)},${s.cat.pos.y.toFixed(1)}`).toBe(true);
    sim.step = step;
    const prior = normalize(sub(AID_ROAD.points[0], HOMEWARD_MID.points.at(-2)!));
    const approachTurn = Math.acos(prior.x * Math.cos(AID_UNLOAD.heading) + prior.y * Math.sin(AID_UNLOAD.heading));
    expect(approachTurn).toBeGreaterThan(0.15);
    expect(turned).toBeGreaterThan(approachTurn * .8);
    expect(least).toBeGreaterThanOrEqual(CAT_HULL.swing);
    const off = Math.atan2(Math.sin(s.cat.motion!.heading - AID_UNLOAD.heading), Math.cos(s.cat.motion!.heading - AID_UNLOAD.heading));
    expect(Math.abs(off)).toBeLessThan(0.1);
    expect(dist(s.cat.pos, BAY)).toBeLessThan(AID_UNLOAD.radius / 2);
    expect(s.cat.status).toBe('Stopped in the unloading bay');
    expect(s.facts.deliveredAt).toBeNull();
  });

  test('the planned road, the pilot and the route helper all end in the bay', () => {
    const { sim, pilot } = driving();
    const s = sim.state;
    const whole = planDrive(s.cat.pos, 'aid', 'snowcat', sim.blockedSnowcatEdges());
    const route = planDriveToBay(s.cat.pos, sim.blockedSnowcatEdges());
    expect(whole[whole.length - 1]).toEqual(NODES.aid);
    expect(route[route.length - 1]).toEqual(BAY);
    expect(route).toContainEqual(NODES['homeward-low']);
    expect(route).not.toContainEqual(NODES.plaza);
    expect(route.slice(0, -1)).toEqual(whole.slice(0, route.length - 1));
    for (const p of route) expect(catInSolid(p)).toBeNull();
    // A road that never comes to the bay is the bay; one that runs on past it is cut off there.
    expect(endAtAidBay([NODES.aid])).toEqual([BAY]);
    expect(endAtAidBay([])).toEqual([BAY]);
    const toBay = AID_ROAD.points.filter((p) => alongApproach(p) < BAY_ALONG - 0.5);
    expect(endAtAidBay(AID_ROAD.points)).toEqual([...toBay, BAY]);
    expect(endAtAidBay(WAY_IN)).toEqual([WAY_IN[0], ...toBay, BAY]);

    expect(pilot.driveToBay()).toBe(true);
    expect(dist(s.cat.pos, BAY)).toBeLessThanOrEqual(AID_UNLOAD.radius);
    expect(s.cat.status).toBe('Stopped in the unloading bay');
    expect(sim.currentInteraction()).toMatchObject({ id: 'deliver-snowcat', ok: true });
    // Asked for the Aid Station by its node, the pilot stops in the same place.
    expect(pilot.driveTo('aid')).toBe(true);
    expect(dist(s.cat.pos, BAY)).toBeLessThanOrEqual(AID_UNLOAD.radius);
  });

  test('loaded where it is parked at the base, it has to take Homeward to the connector to unload', () => {
    const run = toBench(DEFAULT_SEED, { stageCat: false, evac: 'sled' });
    const { sim, pilot } = run;
    const s = sim.state;
    expect(s.facts.cat.calledAt).toBeNull();
    expect(s.cat.pos).toEqual(catParkingSpot('plaza'));
    pilot.follow(planDrive(s.player.pos, 'plaza', 'snowcat'), 24);
    pilot.moveTo(s.cat.pos, 60, 60);
    expect(sim.interact()).toEqual({ ok: true });
    expect(s.patient?.carrier).toBe('snowcat');
    expect(pilot.takeSnowcat()).toBe(true);
    expect(dist(s.cat.pos, BAY)).toBeGreaterThan(EVAC.deliverRange);
    expect(sim.currentInteraction()?.id).not.toBe('deliver-snowcat');
    expect(sim.interact().ok).toBe(false);
    let nearestFork = Infinity;
    const step = sim.step.bind(sim);
    sim.step = (dt: number): void => {
      step(dt);
      nearestFork = Math.min(nearestFork, dist(s.cat.pos, NODES['homeward-low']));
    };
    expect(pilot.driveToBay(), `${s.cat.status} at ${s.cat.pos.x.toFixed(1)},${s.cat.pos.y.toFixed(1)}`).toBe(true);
    sim.step = step;
    expect(nearestFork).toBeLessThan(CAT_ROAD.corridor);
    expect(sim.currentInteraction()).toMatchObject({ id: 'deliver-snowcat', ok: true });
    expect(sim.interact()).toEqual({ ok: true });
    expect(s.facts.evacMode).toBe('snowcat');
    expect(s.patient!.pos).toEqual(NODES.aid);
  });

  test('a sled towed by hand is still delivered at the door, where it always was', () => {
    const run = toBench(DEFAULT_SEED, { stageCat: false, evac: 'sled' });
    const { sim, pilot } = run;
    const s = sim.state;
    pilot.follow(planDrive(s.player.pos, 'aid', 'snowcat'), 24);
    expect(s.player.mode).toBe('towing');
    expect(dist(s.player.pos, NODES.aid)).toBeLessThan(EVAC.deliverRange);
    expect(dist(s.player.pos, BAY)).toBeGreaterThan(EVAC.deliverRange);
    expect(sim.currentInteraction()).toEqual({ id: 'deliver-sled', label: 'Deliver to the Base Aid Station', ok: true, reason: '' });
    expect(sim.interact()).toEqual({ ok: true });
    expect(s.facts.evacMode).toBe('sled');
  });
});

describe('whole shifts, both weathers and both parking spots', () => {
  const runs = [
    { name: 'storm, staged at Timberline Cache', seed: DEFAULT_SEED, plan: STORM },
    { name: 'storm, from the plaza', seed: DEFAULT_SEED, plan: { stageCat: false, evac: 'snowcat' } as ShiftPlan },
    { name: 'clearing, staged at Timberline Cache', seed: ALTERNATE_SEED, plan: CLEARING },
    { name: 'clearing, from the plaza', seed: ALTERNATE_SEED, plan: { ...CLEARING, stageCat: false } },
  ].map((r) => ({ ...r, run: playShift(r.seed, r.plan) }));

  test.each(runs)('$name: loaded, driven by its own controls and unloaded standing in the bay', ({ run }) => {
    const s = run.sim.state;
    expect(s.phase).toBe('debrief');
    expect(s.facts.evacMode).toBe('snowcat');
    expect(s.patient?.carrier).toBe('snowcat');
    expect(s.facts.cat.driveDistance).toBeGreaterThan(3000);
    expect(s.facts.cat.driveDistance).toBeLessThan(4600);
    // Standing in the bay out on the approach, the whole machine clear of the Aid Station; the patient is at its door.
    expect(dist(s.cat.pos, BAY)).toBeLessThanOrEqual(AID_UNLOAD.radius);
    expect(offBuilding(s.cat.pos, 'aid-station')).toBeGreaterThan(280);
    expect(offBuilding(s.cat.pos, 'base-lodge')).toBeGreaterThan(CAT_HULL.swing);
    const off = Math.atan2(Math.sin(s.cat.motion!.heading - AID_UNLOAD.heading), Math.cos(s.cat.motion!.heading - AID_UNLOAD.heading));
    expect(Math.abs(off)).toBeLessThan(0.1);
    expect(s.patient!.pos).toEqual(NODES.aid);
    expect(s.debrief!.timeline.some((t) => /delivered to the Base Aid Station by snowcat/.test(t.text))).toBe(true);
    expect(s.cat.motion).toMatchObject({ status: 'driving', speed: 0 });
    expect(s.player.mode).toBe('snowcat');
    const drive = s.facts.deliveredAt! - s.facts.cat.loadedAt!;
    // No quicker than flat out the whole way, and not a crawl.
    expect(drive).toBeGreaterThan(s.facts.cat.driveDistance / (EVAC.catDriveSpeed * (1 + SNOWCAT_DRIVE.downhillGain)));
    expect(drive).toBeLessThan(80);
  });

  test('the same road is slower going in the storm than under a clearing sky', () => {
    const drive = (i: number): number => runs[i].run.sim.state.facts.deliveredAt! - runs[i].run.sim.state.facts.cat.loadedAt!;
    expect(drive(0)).toBeGreaterThan(drive(2) + 1);
    expect(drive(1)).toBeGreaterThan(drive(3) + 1);
  });

  test('the helicopter evacuation never touches the snowcat', () => {
    const air = playShift(ALTERNATE_SEED, { stageCat: false, evac: 'helicopter', recon: [{ kind: 'field', zoneId: 'kestrel-chutes' }], close: ['kestrel-chutes'], cannonAndRecheck: 'kestrel-chutes' });
    const s = air.sim.state;
    expect(s.facts.evacMode).toBe('helicopter');
    expect(s.patient?.carrier).toBe('helicopter');
    expect(s.facts.heli.handoffAt).toBe(s.facts.deliveredAt);
    expect(s.cat.motion).toBeUndefined();
    expect(s.cat.state).toBe('parked');
    expect(s.facts.cat.loadedAt).toBeNull();
    expect(s.facts.cat.driveDistance).toBe(0);
    expect(s.player.mode).toBe('foot');
  });
});

describe('tours and the playground have no driven snowcat', () => {
  test.each([
    ['a guided tour', (): MissionSim => new TourSim(TOUR_SEED)],
    ['the playground', (): MissionSim => new PlaygroundSim(PLAYGROUND_SEED)],
  ])('%s', (_name, make) => {
    const sim = make();
    const s = sim.state;
    const at = { ...s.cat.pos };
    sim.setSnowcatInput({ steer: 0, throttle: 1, brake: 0 });
    for (let i = 0; i < 90; i++) sim.step(DT);
    expect(s.cat.motion).toBeUndefined();
    expect(s.cat.pos).toEqual(at);
    expect(s.player.mode).not.toBe('snowcat');
    expect(['drive-snowcat', 'recover-snowcat', 'load-snowcat']).not.toContain(sim.currentInteraction()?.id);
    expect(sim.recoverSnowcat().ok).toBe(false);
    expect(sim.characterSwitchBlock()).not.toBe('Finish transporting the patient first');
  });
});
