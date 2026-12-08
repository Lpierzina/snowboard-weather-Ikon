// A whole scripted shift, played through the public command surface.

import { Autopilot, DEBRIS_ENTRY, planDrive } from '../src/sim/autopilot';
import type { Vec } from '../src/sim/geometry';
import { dist, pointInPolygon } from '../src/sim/geometry';
import { MissionSim } from '../src/sim/mission';
import type { ManagedZoneId, NodeId, ZoneId } from '../src/sim/resort';
import { EDGES, LANDMARKS, NODES, ZONES } from '../src/sim/resort';

export interface ShiftPlan {
  stageCat: boolean;
  recon?: { kind: 'field' | 'drone'; zoneId: ZoneId }[];
  close?: ManagedZoneId[];
  /** Cannon the zone, ride to its control point and recheck it. */
  cannonAndRecheck?: ManagedZoneId | null;
  evac: 'snowcat' | 'sled' | 'helicopter';
  useMoxie?: boolean;
  /** Where to wait out the opening window once the terrain is set. */
  standby?: NodeId;
  /** Force the way into the gully. Default: the crew-safe one. */
  approach?: 'rope-gate' | 'toe';
}

export interface ShiftRun {
  sim: MissionSim;
  pilot: Autopilot;
}

const BOWL_TRAVERSE = EDGES.find((e) => e.id === 'bowl-traverse')!.points;
const TOE_TRAIL = EDGES.find((e) => e.id === 'toe-trail')!.points;

export function briefing(sim: MissionSim, plan: ShiftPlan): void {
  sim.markZone('north-bowl');
  sim.setWaypointToLandmark('north-bowl');
  for (const r of plan.recon ?? [{ kind: 'field', zoneId: 'north-bowl' }]) {
    const result = sim.recon(r.kind, r.zoneId);
    if (!result.ok) throw new Error(`recon failed: ${result.reason}`);
    // A drone look is a real flight: it has to come home before the next one can go.
    if (r.kind === 'drone') flyDrone(sim);
  }
  const staged = sim.decideSnowcat(plan.stageCat);
  if (!staged.ok) throw new Error(`staging failed: ${staged.reason}`);
  for (const id of plan.close ?? ['north-bowl']) sim.closeZone(id);
  const out = sim.headOut();
  if (!out.ok) throw new Error(`head out failed: ${out.reason}`);
}

/** Let a launched drone fly its sector and land back on the pad. */
export function flyDrone(sim: MissionSim): void {
  if (!new Autopilot(sim).runUntil(() => sim.state.drone.flight === null, 90)) throw new Error('the drone never came home');
}

export function opening(run: ShiftRun, plan: ShiftPlan): void {
  const { sim, pilot } = run;
  const target = plan.cannonAndRecheck === undefined ? 'north-bowl' : plan.cannonAndRecheck;
  if (target) {
    const fired = sim.fireCannon(target);
    if (!fired.ok) throw new Error(`cannon failed: ${fired.reason}`);
    pilot.run(6);
    const cp = ZONES[target].controlPoint!;
    if (!pilot.rideTo(cp as 'bowl-shoulder')) throw new Error('could not reach the control point');
    if (!pilot.recheckHere()) throw new Error('recheck did not start');
  }
  if (plan.standby && !pilot.rideTo(plan.standby)) throw new Error(`could not reach ${plan.standby}`);
  sim.reportTerrainSet();
  if (!pilot.runUntil(() => sim.state.phase === 'incident', 30)) throw new Error('incident never dispatched');
}

function sendTargets(center: Vec): Vec[] {
  const debris = ZONES.hourglass.debrisPolygon;
  const offsets: Vec[] = [
    { x: 0, y: 0 },
    { x: 0, y: 190 },
    { x: 0, y: -190 },
    { x: 120, y: 90 },
    { x: -120, y: -90 },
  ];
  return offsets.map((o) => ({ x: center.x + o.x, y: center.y + o.y })).filter((p) => pointInPolygon(p, debris));
}

export function respond(run: ShiftRun, plan: ShiftPlan): 'rope-gate' | 'toe' {
  const { sim, pilot } = run;
  const nb = sim.state.zones['north-bowl'];
  const safe = sim.isRestricted('north-bowl') ? 'toe' : 'rope-gate';
  const approach = plan.approach ?? safe;

  if (approach === 'toe') {
    if (!pilot.rideTo('hourglass-toe', new Set(['bowl-traverse']))) throw new Error('could not ride to the toe');
    pilot.dismount();
    pilot.follow(DEBRIS_ENTRY.toe, 16);
  } else {
    if (!pilot.rideTo('bowl-gate')) throw new Error('could not ride to Bowl Gate');
    if (nb.released) {
      // Debris sits on Bowl Traverse: ride until it stops the machine, then walk.
      pilot.follow(planDrive(sim.state.player.pos, 'rope-gate', 'snowmobile'), 24);
      pilot.dismount();
      const ahead = BOWL_TRAVERSE.filter((p) => p.x < sim.state.player.pos.x - 10);
      pilot.follow(ahead, 16);
    } else {
      pilot.rideTo('rope-gate');
      pilot.dismount();
    }
    pilot.follow(DEBRIS_ENTRY['rope-gate'], 16);
  }
  return approach;
}

export function search(run: ShiftRun, plan: ShiftPlan): void {
  const { sim, pilot } = run;
  const area = sim.state.incident!.searchArea;

  if (plan.useMoxie === false) {
    if (!pilot.sweepForSignal()) throw new Error('manual sweep found no signal');
  } else {
    // If she is already out working, let her finish: an alert she has given is never given twice.
    const working = (): boolean => ['ranging', 'clue', 'interest'].includes(sim.state.moxie.state);
    pilot.runUntil(() => !working(), 60);
    let alerted = sim.state.search.markers.some((m) => m.kind === 'alert');
    for (const target of alerted ? [] : sendTargets(area.center)) {
      // Get within earshot, then send her.
      pilot.runUntil(() => sim.checkMoxieSearch(null) === null, 60);
      if (dist(sim.state.player.pos, target) > 500) pilot.moveTo(target, 420, 60);
      const sent = sim.sendMoxieTo(target);
      if (!sent.ok) throw new Error(`send failed: ${sent.reason}`);
      pilot.runUntil(() => sim.state.moxie.state === 'alert' || sim.state.moxie.state === 'heel' || sim.state.moxie.state === 'recovering', 60);
      if (sim.state.moxie.state === 'alert') {
        alerted = true;
        break;
      }
    }
    if (!alerted) throw new Error('Moxie never alerted');
    const marker = sim.state.search.markers.find((m) => m.kind === 'alert')!;
    pilot.moveTo(marker.center, 10, 60);
  }

  if (!pilot.homeIn()) throw new Error('probe never struck');
}

export function rescue(run: ShiftRun, plan: ShiftPlan): void {
  const { sim, pilot } = run;
  if (plan.evac === 'snowcat') {
    const called = sim.callSnowcat();
    if (!called.ok) throw new Error(`snowcat call failed: ${called.reason}`);
  }
  if (plan.evac === 'helicopter') {
    const called = sim.callHelicopter();
    if (!called.ok) throw new Error(`helicopter call failed: ${called.reason}`);
  }
  if (!pilot.dig()) throw new Error('dig never finished');
  if (!pilot.stabilize()) throw new Error('stabilise never finished');
}

/**
 * Find, dig out and stabilise everyone the slide caught. Moxie is sent for the first
 * person only: after each rescue that leaves someone missing she ranges out by herself,
 * and the pilot waits for her alert before following it up with the probe.
 */
export function rescueEveryone(run: ShiftRun, plan: ShiftPlan, afterEach?: (rescued: number) => void): void {
  const { sim, pilot } = run;
  search(run, plan);
  rescue(run, plan);
  afterEach?.(1);
  for (let n = 2; sim.state.people.some((p) => p.status !== 'rescued'); n++) {
    if (n > sim.state.people.length) throw new Error('more rescues than people');
    const next = (): number => sim.state.people.findIndex((p) => p.status === 'located');
    if (!pilot.runUntil(() => next() >= 0, 300)) throw new Error('Moxie never found the next person');
    const marker = sim.state.search.markers.find((m) => m.kind === 'alert' && m.personId === next());
    if (!marker) throw new Error('no alert marker for the next person');
    pilot.moveTo(marker.center, 10, 90);
    if (!pilot.homeIn()) throw new Error('probe never struck on the next person');
    if (!pilot.dig()) throw new Error('dig never finished');
    if (!pilot.stabilize()) throw new Error('stabilise never finished');
    afterEach?.(n);
  }
}

/** Tow the packaged patient back out of the gully the way the pilot came in, to Bowl Bench. */
export function towToBench(run: ShiftRun, approach: 'rope-gate' | 'toe'): void {
  const { pilot } = run;
  if (approach === 'rope-gate') {
    pilot.follow([...DEBRIS_ENTRY['rope-gate']].reverse(), 16);
    pilot.follow([...BOWL_TRAVERSE].reverse(), 16);
  } else {
    pilot.follow([...DEBRIS_ENTRY.toe].reverse(), 16);
    pilot.follow([...TOE_TRAIL].reverse(), 16);
  }
  pilot.moveTo(NODES['bowl-bench'], 30, 120);
}

export function evacuate(run: ShiftRun, plan: ShiftPlan, approach: 'rope-gate' | 'toe'): void {
  const { sim, pilot } = run;
  towToBench(run, approach);

  if (plan.evac === 'snowcat') {
    pilot.runUntil(() => sim.state.cat.state === 'waiting', 240);
    pilot.moveTo(sim.state.cat.pos, 60, 60);
    const loaded = sim.interact();
    if (!loaded.ok) throw new Error(`load failed: ${loaded.reason}`);
    // Loading secures the patient and nothing more: the Lead is still on the snow, and takes the sticks as a step of its own.
    if (sim.state.player.mode !== 'foot' || sim.state.patient?.carrier !== 'snowcat') throw new Error('loading should secure the patient and leave the Lead beside the snowcat');
    if (!pilot.takeSnowcat()) throw new Error(`could not take the snowcat's sticks: ${sim.currentInteraction()?.reason ?? 'not offered'}`);
    // Down the road into the marked bay on the approach to the Aid Station: as near the building as the machine goes.
    if (!pilot.driveToBay()) throw new Error('could not drive to the unloading bay at the aid station');
    const bay = sim.currentInteraction();
    if (bay?.id !== 'deliver-snowcat' || !bay.ok) throw new Error(`stopped in the unloading bay, but unloading is not offered: ${bay ? `${bay.id} ${bay.reason}` : 'nothing'}`);
    const done = sim.interact();
    if (!done.ok) throw new Error(`unload failed: ${done.reason}`);
  } else if (plan.evac === 'helicopter') {
    pilot.moveTo(LANDMARKS['bench-lz'].pos, 40, 120);
    pilot.runUntil(() => sim.state.heli.state === 'landed', 120);
    const done = sim.interact();
    if (!done.ok) throw new Error(`handoff failed: ${done.reason}`);
  } else {
    pilot.follow(planDrive(sim.state.player.pos, 'aid', 'snowcat'), 24);
    const done = sim.interact();
    if (!done.ok) throw new Error(`delivery failed: ${done.reason}`);
  }
  if (!pilot.runUntil(() => sim.state.phase === 'debrief', 30)) throw new Error('no debrief');
}

export function playShift(seed: string, plan: ShiftPlan): ShiftRun {
  const sim = new MissionSim(seed);
  const run: ShiftRun = { sim, pilot: new Autopilot(sim) };
  briefing(sim, plan);
  opening(run, plan);
  const approach = respond(run, plan);
  rescueEveryone(run, plan);
  evacuate(run, plan, approach);
  return run;
}
