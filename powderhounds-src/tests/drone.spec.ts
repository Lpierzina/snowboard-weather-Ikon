// The drone flight: one mission state from pad to sector and back, shared by
// every view, with the scan revealed as the camera passes and not before.

import { describe, expect, test } from 'vitest';
import { Autopilot } from '../src/sim/autopilot';
import { DRONE, DRONE_STAGE_LABEL, droneAirborne, droneStatus, flightProgress, planFlight, sweepPath } from '../src/sim/drone';
import { ENCOUNTER_FIXTURES } from '../src/sim/fixtures';
import type { Vec } from '../src/sim/geometry';
import { dist, pointAlong, pointInPolygon } from '../src/sim/geometry';
import { MissionSim } from '../src/sim/mission';
import type { ZoneId } from '../src/sim/resort';
import { DRONE_PAD, LANDMARKS, MANAGED_ZONE_IDS, ZONES, inBuilding, walkable } from '../src/sim/resort';
import { ALTERNATE_SEED, DEFAULT_SEED } from '../src/sim/scenario';
import type { DroneStage } from '../src/sim/types';
import type { ShiftRun } from './shift';
import { respond } from './shift';

const DT = 1 / 30;

interface Flown {
  stages: DroneStage[];
  path: { stage: DroneStage; pos: Vec; altitude: number; progress: number; coverage: number }[];
  seconds: number;
}

/** Step until the drone is back on the pad and ready, recording every frame of the flight. */
function fly(sim: MissionSim, each?: () => void): Flown {
  const flown: Flown = { stages: [], path: [], seconds: 0 };
  for (let i = 0; i < 90 / DT && sim.state.drone.flight; i++) {
    sim.step(DT);
    const drone = sim.state.drone;
    if (!drone.flight) break;
    flown.seconds += DT;
    if (flown.stages[flown.stages.length - 1] !== drone.flight.stage) flown.stages.push(drone.flight.stage);
    flown.path.push({ stage: drone.flight.stage, pos: { ...drone.pos }, altitude: drone.altitude, progress: flightProgress(drone.flight), coverage: drone.flight.coverage });
    each?.();
  }
  expect(sim.state.drone.flight).toBeNull();
  return flown;
}

/** On the hill during opening, with a zone the wind lets the drone fly. */
function opening(seed = ALTERNATE_SEED): { sim: MissionSim; pilot: Autopilot; zone: ZoneId } {
  const sim = new MissionSim(seed);
  sim.decideSnowcat(false);
  sim.headOut();
  const zone = MANAGED_ZONE_IDS.find((id) => sim.checkDrone(id) === null);
  if (!zone) throw new Error('no zone the drone can fly on this seed');
  return { sim, pilot: new Autopilot(sim), zone };
}

/** On the debris with the incident running. */
function onDebris(seed: string): ShiftRun {
  const sim = new MissionSim(seed);
  sim.decideSnowcat(false);
  sim.headOut();
  const pilot = new Autopilot(sim);
  sim.reportTerrainSet();
  pilot.runUntil(() => sim.state.phase === 'incident', 30);
  respond({ sim, pilot }, { stageCat: false, evac: 'snowcat' });
  return { sim, pilot };
}

describe('the patrol base', () => {
  test('the pad is a real place beside the Patrol Hut, on ground a person can stand on', () => {
    expect(DRONE_PAD.name).toBe(LANDMARKS['patrol-hut'].name);
    expect(dist(DRONE_PAD.pos, LANDMARKS['patrol-hut'].pos)).toBeLessThan(140);
    expect(inBuilding(DRONE_PAD.pos, 6)).toBe(false);
    expect(walkable(DRONE_PAD.pos)).toBe(true);
  });

  test('the drone sits on the pad whenever it is not flying', () => {
    const sim = new MissionSim(DEFAULT_SEED);
    expect(sim.state.drone.flight).toBeNull();
    expect(sim.state.drone.pos).toEqual(DRONE_PAD.pos);
    expect(sim.state.drone.altitude).toBe(0);
    expect(droneAirborne(sim.state.drone)).toBe(false);
    expect(droneStatus(sim.state.drone)).toBe('On the pad at Patrol Hut');
  });
});

describe('one flight, one state', () => {
  test('Launching, En route, Scanning, Returning, Landed: in that order, from the pad and back to it', () => {
    const { sim, zone } = opening();
    expect(sim.launchDrone(zone).ok).toBe(true);
    const flight = sim.state.drone.flight!;
    expect(flight.stage).toBe('launching');
    expect(flight.base).toEqual(DRONE_PAD.pos);
    expect(sim.state.drone.pos).toEqual(DRONE_PAD.pos);

    const flown = fly(sim);
    expect(flown.stages).toEqual(['launching', 'en-route', 'scanning', 'returning', 'landed']);
    expect(Object.keys(DRONE_STAGE_LABEL)).toEqual(['launching', 'en-route', 'scanning', 'returning', 'landed']);

    // Climbs off the pad without drifting, and settles back onto the same spot.
    const launching = flown.path.filter((p) => p.stage === 'launching');
    expect(launching.every((p) => dist(p.pos, DRONE_PAD.pos) < 0.01)).toBe(true);
    expect(launching[0].altitude).toBeLessThan(0.1);
    expect(launching[launching.length - 1].altitude).toBeGreaterThan(0.9);
    const landed = flown.path.filter((p) => p.stage === 'landed');
    expect(landed.length).toBeGreaterThan(10);
    expect(landed.every((p) => dist(p.pos, DRONE_PAD.pos) < 0.01 && p.altitude === 0)).toBe(true);
    expect(sim.state.drone.pos).toEqual(DRONE_PAD.pos);
    expect(sim.state.drone.altitude).toBe(0);

    // It flies the whole way: no frame moves further than cruise speed allows.
    for (let i = 1; i < flown.path.length; i++) expect(dist(flown.path[i].pos, flown.path[i - 1].pos)).toBeLessThanOrEqual(DRONE.cruiseSpeed * DT + 0.01);
    // It only comes down over the pad.
    for (const p of flown.path) if (p.altitude < 1) expect(dist(p.pos, DRONE_PAD.pos)).toBeLessThan(0.6);
  });

  test('the sweep is short, stays over the selected sector, and the footprint covers it', () => {
    const { sim, zone } = opening();
    sim.launchDrone(zone);
    const flight = sim.state.drone.flight!;
    expect(flight.zoneId).toBe(zone);
    expect(flight.footprint).toBe(DRONE.footprint);
    const flown = fly(sim);
    const scanning = flown.path.filter((p) => p.stage === 'scanning');
    expect(scanning.length * DT).toBeGreaterThan(2);
    expect(scanning.length * DT).toBeLessThan(12);
    for (const p of scanning) expect(dist(p.pos, ZONES[zone].anchor)).toBeLessThan(DRONE.zoneSector * 1.5);
    // Coverage only ever grows, from nothing to all of it.
    expect(scanning[0].coverage).toBeLessThan(0.05);
    for (let i = 1; i < scanning.length; i++) expect(scanning[i].coverage).toBeGreaterThanOrEqual(scanning[i - 1].coverage);
    expect(flown.path.filter((p) => p.stage === 'returning').every((p) => p.coverage === 1)).toBe(true);
    // Every point of the sector box passes under the camera at some moment.
    const anchor = ZONES[zone].anchor;
    for (let x = anchor.x - DRONE.zoneSector + 40; x <= anchor.x + DRONE.zoneSector - 40; x += 40) {
      for (let y = anchor.y - DRONE.zoneSector + 40; y <= anchor.y + DRONE.zoneSector - 40; y += 40) {
        expect(scanning.some((p) => dist(p.pos, { x, y }) <= DRONE.footprint + 12), `${x},${y}`).toBe(true);
      }
    }
  });

  test('progress runs 0 to 1 without going backwards, and reads without any animation', () => {
    const { sim, zone } = opening();
    sim.launchDrone(zone);
    const statuses = new Set<string>();
    const flown = fly(sim, () => statuses.add(droneStatus(sim.state.drone).replace(/\d+%/, 'N%')));
    for (let i = 1; i < flown.path.length; i++) expect(flown.path[i].progress).toBeGreaterThanOrEqual(flown.path[i - 1].progress);
    expect(flown.path[0].progress).toBeLessThan(0.05);
    expect(flown.path[flown.path.length - 1].progress).toBe(1);
    const name = ZONES[zone].name;
    expect([...statuses]).toEqual(['Launching from Patrol Hut', `En route to ${name}`, `Scanning ${name}: N% covered`, 'Returning to Patrol Hut', 'Landed at Patrol Hut']);
    expect(flown.seconds).toBeGreaterThan(8);
    expect(flown.seconds).toBeLessThan(30);
  });

  test('the flight is plain data in the shared state, so every view reads the same one', () => {
    const { sim, pilot, zone } = opening();
    sim.launchDrone(zone);
    pilot.run(3);
    const copy = JSON.parse(JSON.stringify(sim.state.drone)) as typeof sim.state.drone;
    expect(copy).toEqual(sim.state.drone);
    expect(copy.flight!.sweep.length).toBeGreaterThanOrEqual(4);
    // Reading it changes nothing: abilities, status and progress are pure.
    const before = JSON.stringify(sim.state.drone);
    sim.abilities(zone);
    droneStatus(sim.state.drone);
    flightProgress(sim.state.drone.flight!);
    expect(JSON.stringify(sim.state.drone)).toBe(before);
  });

  test('a second launch is refused while it is airborne, and again until the battery is swapped', () => {
    const { sim, pilot, zone } = opening();
    const batteries = sim.state.drone.batteries;
    expect(sim.launchDrone(zone).ok).toBe(true);
    expect(sim.state.drone.batteries).toBe(batteries - 1);
    const first = sim.state.drone.flight;
    for (const stage of ['launching', 'en-route', 'scanning', 'returning'] as const) {
      expect(pilot.runUntil(() => sim.state.drone.flight?.stage === stage, 40)).toBe(true);
      for (const id of MANAGED_ZONE_IDS) {
        expect(sim.checkDrone(id)).toBe('Drone is already in the air');
        expect(sim.launchDrone(id).ok).toBe(false);
      }
      expect(sim.state.drone.flight).toBe(first);
      expect(sim.state.drone.batteries).toBe(batteries - 1);
      const ability = sim.abilities(zone).find((a) => a.id === 'drone')!;
      expect(ability.active).toBe(true);
      expect(ability.reason).toBe('Drone is already in the air');
    }
    pilot.runUntil(() => sim.state.drone.flight?.stage === 'landed', 40);
    expect(sim.checkDrone(zone)).toBe('Drone just landed: swapping the battery');
    expect(sim.abilities(zone).find((a) => a.id === 'drone')!.active).toBe(false);
    pilot.runUntil(() => sim.state.drone.flight === null, 10);
    expect(sim.state.drone.batteries).toBe(batteries - 1);
  });

  test('the player keeps the controls for the whole flight', () => {
    const { sim, zone } = opening();
    sim.launchDrone(zone);
    const start = { ...sim.state.player.pos };
    let mounted = false;
    sim.setMoveInput({ x: 1, y: 0 });
    fly(sim, () => {
      // Steer, then walk to the snowmobile and get on it, all while the drone is out.
      if (!mounted && sim.state.clock.shift > 2) {
        sim.setMoveInput({ x: 0, y: 0 });
        sim.setMoveTarget(sim.state.snowmobile.pos);
        if (sim.currentInteraction()?.id === 'mount') mounted = sim.interact().ok;
      }
    });
    expect(dist(sim.state.player.pos, start)).toBeGreaterThan(30);
    expect(mounted).toBe(true);
    expect(sim.state.player.mode).toBe('snowmobile');
    expect(sim.state.paused).toBe(false);
  });

  test('pausing freezes the flight where it is; it carries on from there', () => {
    const { sim, pilot, zone } = opening();
    sim.launchDrone(zone);
    pilot.runUntil(() => sim.state.drone.flight?.stage === 'scanning', 30);
    pilot.run(0.5);
    sim.setPaused(true);
    const held = JSON.stringify(sim.state.drone);
    for (let i = 0; i < 90; i++) sim.step(DT);
    expect(JSON.stringify(sim.state.drone)).toBe(held);
    sim.setPaused(false);
    sim.step(DT);
    expect(JSON.stringify(sim.state.drone)).not.toBe(held);
    expect(sim.state.drone.flight!.stage).toBe('scanning');
  });
});

describe('the briefing look', () => {
  test('the flight runs during the briefing while the shift clock stays at zero, and files its look when the sweep ends', () => {
    const sim = new MissionSim(ALTERNATE_SEED);
    const zone = MANAGED_ZONE_IDS.find((id) => sim.checkRecon('drone', id) === null)!;
    const used = sim.state.briefing.budgetUsed;
    const looks = (): number => sim.state.zones[zone].observations.filter((o) => o.source === 'drone').length;
    expect(sim.recon('drone', zone).ok).toBe(true);
    // The time and the battery are spent at launch; what it saw is not known yet.
    expect(sim.state.briefing.budgetUsed).toBeGreaterThan(used);
    expect(looks()).toBe(0);
    expect(sim.state.zones[zone].inspected).toBe(false);
    let filedDuring: DroneStage | null = null;
    fly(sim, () => {
      if (filedDuring === null && looks() > 0) filedDuring = sim.state.drone.flight!.stage;
      expect(sim.state.clock.shift).toBe(0);
      expect(sim.state.phase).toBe('briefing');
    });
    expect(filedDuring).toBe('returning');
    expect(looks()).toBe(1);
    expect(sim.state.zones[zone].inspected).toBe(true);
  });

  test('heading out with the drone still up does not restart or lose the flight', () => {
    const sim = new MissionSim(ALTERNATE_SEED);
    const zone = MANAGED_ZONE_IDS.find((id) => sim.checkRecon('drone', id) === null)!;
    sim.recon('drone', zone);
    for (let i = 0; i < 60; i++) sim.step(DT);
    const flight = sim.state.drone.flight!;
    const elapsed = flight.elapsed;
    sim.decideSnowcat(false);
    expect(sim.headOut().ok).toBe(true);
    expect(sim.state.drone.flight).toBe(flight);
    expect(flight.elapsed).toBe(elapsed);
    const flown = fly(sim);
    expect(flown.stages[flown.stages.length - 1]).toBe('landed');
    expect(sim.state.zones[zone].observations.filter((o) => o.source === 'drone')).toHaveLength(1);
  });
});

describe('over the debris', () => {
  test.each([DEFAULT_SEED, ALTERNATE_SEED, ENCOUNTER_FIXTURES.two, ENCOUNTER_FIXTURES.three])('%s: surface clues show up as the camera passes over them, not when the button is pressed', (seed) => {
    const { sim } = onDebris(seed);
    const s = sim.state;
    if (sim.checkDrone('hourglass') !== null) {
      // Too windy for the drone on this seed: nothing to fly, and nothing is revealed.
      expect(sim.checkDrone('hourglass')).toMatch(/Wind over/);
      expect(sim.launchDrone('hourglass').ok).toBe(false);
      expect(s.search.spottedClues).toEqual([]);
      return;
    }
    const truth = sim.debugReveal();
    expect(sim.launchDrone('hourglass').ok).toBe(true);
    expect(s.search.spottedClues).toEqual([]);
    const statusBefore = s.people.map((p) => p.status).join();
    const markersBefore = s.search.markers.length;

    const firstSeenAt = new Map<number, { stage: DroneStage; gap: number }>();
    const flown = fly(sim, () => {
      for (const clue of s.search.spottedClues) {
        if (!firstSeenAt.has(clue.id)) firstSeenAt.set(clue.id, { stage: s.drone.flight!.stage, gap: dist(s.drone.pos, clue.pos) });
      }
      if (s.drone.flight!.stage === 'launching' || s.drone.flight!.stage === 'en-route') expect(s.search.spottedClues).toEqual([]);
    });
    expect(flown.stages).toEqual(['launching', 'en-route', 'scanning', 'returning', 'landed']);

    // Seen one at a time, each while it was under the footprint.
    expect(s.search.spottedClues.length).toBeGreaterThan(0);
    for (const seen of firstSeenAt.values()) {
      expect(seen.stage).toBe('scanning');
      expect(seen.gap).toBeLessThanOrEqual(DRONE.footprint + DRONE.scanSpeed * DT + 0.01);
    }
    for (const clue of s.search.spottedClues) expect(truth.clues.some((c) => dist(c, clue.pos) < 0.01)).toBe(true);

    // The camera cannot see under the snow: nobody is located, rescued or marked by the flight.
    expect(s.people.map((p) => p.status).join()).toBe(statusBefore);
    expect(s.search.markers.length).toBe(markersBefore);
    expect(s.search.strike).toBeNull();
    expect(s.patient).toBeNull();
    const text = JSON.stringify(s);
    for (const person of truth.people) {
      expect(text.includes(String(person.buried.x))).toBe(false);
      expect(text.includes(String(person.buried.y))).toBe(false);
      for (const clue of s.search.spottedClues) expect(dist(clue.pos, person.buried)).toBeGreaterThan(30);
    }

    // One pass is all there is to see.
    expect(sim.checkDrone('hourglass')).toBe('Debris already photographed');
  });

  test('the debris sector runs from the last-seen point down through the search area', () => {
    const { sim } = onDebris(ALTERNATE_SEED);
    const s = sim.state;
    expect(sim.launchDrone('hourglass').ok).toBe(true);
    const flight = s.drone.flight!;
    const ys = flight.sweep.map((p) => p.y);
    const area = s.incident!.searchArea;
    expect(Math.min(...ys) - DRONE.footprint).toBeLessThanOrEqual(s.incident!.lastKnown.y);
    expect(Math.max(...ys) + DRONE.footprint).toBeGreaterThanOrEqual(area.center.y + area.radius - 1);
    for (const p of flight.sweep) expect(Math.abs(p.x - area.center.x)).toBeLessThan(area.radius + 1);
    expect(dist(flight.target, area.center)).toBeLessThan(area.radius);
  });

  test('the search goes on underneath it: Moxie works and the probe pings while the drone is up', () => {
    const { sim } = onDebris(ALTERNATE_SEED);
    const s = sim.state;
    expect(sim.launchDrone('hourglass').ok).toBe(true);
    expect(sim.sendMoxieTo(s.incident!.searchArea.center).ok).toBe(true);
    let pinged = 0;
    let ranged = false;
    fly(sim, () => {
      if (s.moxie.state === 'ranging') ranged = true;
      if (sim.checkPing() === null && sim.ping().ok) pinged++;
    });
    expect(ranged).toBe(true);
    expect(pinged).toBeGreaterThan(3);
  });
});

describe('flight planning', () => {
  test('rows cross the fall line, overlap, and start at the end nearest the pad', () => {
    const from = { x: 866, y: 4404 };
    for (const radius of [120, 210, 300, 420]) {
      const center = { x: 1500, y: 1400 };
      const path = sweepPath(center, radius, null, from);
      expect(path.length % 2).toBe(0);
      const rows = path.length / 2;
      for (let r = 0; r < rows; r++) expect(path[r * 2].y).toBe(path[r * 2 + 1].y);
      for (let r = 1; r < rows; r++) expect(Math.abs(path[r * 2].y - path[(r - 1) * 2].y)).toBeLessThan(DRONE.footprint * 2);
      // The pad is below the sector, so the first row is the lowest one.
      expect(path[0].y).toBeGreaterThan(path[path.length - 1].y);
      // Consecutive rows join end to end: no flying back across between passes.
      for (let r = 1; r < rows; r++) expect(path[r * 2].x).toBe(path[r * 2 - 1].x);
    }
  });

  test('every zone can be flown out and back in a reasonable time', () => {
    for (const id of Object.keys(ZONES) as ZoneId[]) {
      const flight = planFlight(id, 'opening', null);
      expect(flight.duration).toBeGreaterThan(6);
      expect(flight.duration).toBeLessThan(26);
      expect(flight.sweepLength).toBeGreaterThan(300);
      const mid = pointAlong(flight.sweep, flight.sweepLength / 2);
      expect(dist(mid, ZONES[id].anchor)).toBeLessThan(DRONE.zoneSector * 1.5);
      expect(pointInPolygon(flight.target, ZONES[id].polygon) || dist(flight.target, ZONES[id].anchor) < 1).toBe(true);
    }
  });
});

describe('cleaning up', () => {
  test('a restart mid-flight gives a new mission with the drone on its pad', () => {
    const { sim, pilot, zone } = opening();
    sim.launchDrone(zone);
    pilot.runUntil(() => sim.state.drone.flight?.stage === 'scanning', 30);
    // The app restarts by building a new mission: nothing of the old flight can carry over.
    const fresh = new MissionSim(sim.state.seed);
    expect(fresh.state.drone.flight).toBeNull();
    expect(fresh.state.drone.pos).toEqual(DRONE_PAD.pos);
    expect(fresh.state.drone.altitude).toBe(0);
    expect(fresh.checkDrone(zone)).not.toBe('Drone is already in the air');
    // And the old one is untouched by the new one.
    expect(sim.state.drone.flight!.stage).toBe('scanning');
  });

  test('the same seed flies the same flight', () => {
    const a = opening();
    const b = opening();
    a.sim.launchDrone(a.zone);
    b.sim.launchDrone(b.zone);
    expect(b.sim.state.drone.flight).toEqual(a.sim.state.drone.flight);
    const fa = fly(a.sim);
    const fb = fly(b.sim);
    expect(fb.path).toEqual(fa.path);
  });
});
