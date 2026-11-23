// A scripted Lead for the guided tour, played through the public command
// surface: map markers, the summit checks, movement input, Hold / Regroup,
// Follow Me, the Echo Probe and the interact key. It never reads the hidden truth.

import { Autopilot } from '../src/sim/autopilot';
import type { Vec } from '../src/sim/geometry';
import { dist } from '../src/sim/geometry';
import { wayAround } from '../src/sim/obstacles';
import { elevation } from '../src/sim/relief';
import { TourSim } from '../src/sim/tour';
import type { TourHazardKind, TourState } from '../src/sim/types';

export interface TourPlan {
  /** Which starter line to ride. Default: the one the briefing opens with. */
  preset?: string;
  /** Guide's-notes hazards to mark, by id. Default: every note the line has. */
  mark?: string[];
  /**
   * Control work before meeting the group, on the sector the tour does it for: Kestrel Chutes on Kestrel to
   * the Cache, North Bowl on the Hourglass Traverse. Default: cannon, recheck, and reopen if it held.
   */
  kestrel?: 'cannon' | 'recheck-only' | 'leave-closed' | 'none';
  /** Reopen the sector after the recheck even if the cannon released it. The line has to stay off the debris. */
  reopenAfterRelease?: boolean;
  /** Wait for the whole group at each regroup point. Default true. */
  regroup?: boolean;
  /** Regroup points to ride straight through. */
  skip?: string[];
}

export interface TourRun {
  sim: TourSim;
  pilot: Autopilot;
}

export const tourOf = (sim: TourSim): TourState => sim.state.tour as TourState;

const must = (result: { ok: boolean; reason?: string }, what: string): void => {
  if (!result.ok) throw new Error(`${what} failed: ${result.reason ?? ''}`);
};

/** Lay the plan out on the operations map. */
export function planTour(run: TourRun, plan: TourPlan = {}): void {
  const { sim, pilot } = run;
  const def = sim.tourDef;
  if (plan.preset) must(sim.applyPreset(plan.preset), 'preset');
  for (const id of plan.mark ?? tourOf(sim).guideNotes.map((n) => n.id)) {
    const feature = def.features.find((f) => f.id === id)!;
    if (tourOf(sim).guideNotes.find((n) => n.id === id)?.covered) continue;
    must(sim.placeMarker(feature.kind as TourHazardKind, { x: feature.pos.x + 12, y: feature.pos.y - 10 }), `hazard marker ${id}`);
  }
  const zone = def.controlZone;
  const kestrel = plan.kestrel ?? 'cannon';
  if (kestrel === 'cannon') {
    must(sim.fireCannon(zone), 'cannon');
    pilot.run(8);
  }
  if (kestrel === 'cannon' || kestrel === 'recheck-only') {
    must(sim.sendTomas(zone), 'post Tomas');
    if (!pilot.runUntil(() => sim.state.zones[zone].status === 'rechecked', 600)) throw new Error(`Tomas never rechecked ${zone}`);
    if (!sim.state.zones[zone].released || plan.reopenAfterRelease) must(sim.reopenZone(zone), 'reopen');
    pilot.run(1);
  }
}

export function musterTour(run: TourRun): void {
  const { sim } = run;
  must(sim.meetGroup(), 'meet the group');
  must(sim.confirmBeacons(), 'beacon check');
}

/** Wait at a regroup point until everyone is in, then call them on. */
export function gatherAndGo(run: TourRun, maxSeconds = 240): boolean {
  const { sim, pilot } = run;
  const t = tourOf(sim);
  const all = pilot.runUntil(() => sim.state.phase !== 'tour' || (!!t.hold && t.hold.gathered >= t.hold.of), maxSeconds);
  if (sim.state.phase !== 'tour') return false;
  if (t.order === 'hold') must(sim.follow(), 'Follow Me');
  return all;
}

/**
 * Ride the marked line from wherever the Lead is, stopping at regroup points.
 * Returns early (false) if an incident starts or `until` says to stop.
 */
export function rideLine(run: TourRun, plan: TourPlan = {}, until?: () => boolean): boolean {
  const { sim } = run;
  const t = tourOf(sim);
  const wait = plan.regroup ?? true;
  for (let i = 1; i < t.route.length; i++) {
    const point = t.route[i];
    if (point.reached) continue;
    const last = i === t.route.length - 1;
    // A marker is passed by riding by it: the Lead does not climb back to touch one it carried a little speed past.
    const below = (): boolean => !last && point.reached && elevation(sim.state.player.pos.x, sim.state.player.pos.y) < elevation(point.pos.x, point.pos.y) - 2;
    const arrived = moveUntil(run, point.pos, last ? 60 : 30, () => sim.state.phase !== 'tour' || !!until?.() || below(), 240, wait);
    if (sim.state.phase !== 'tour' || until?.()) return false;
    if (!arrived && !point.reached) throw new Error(`could not reach ${point.name} from ${Math.round(sim.state.player.pos.x)},${Math.round(sim.state.player.pos.y)}`);
    if (last) break;
    if (t.order === 'hold') {
      if (wait && !plan.skip?.includes(point.name)) gatherAndGo(run);
      else must(sim.follow(), 'Follow Me');
      if (sim.state.phase !== 'tour') return false;
    }
  }
  return true;
}

/** Hold a movement input toward a point until close, or until `stop` says so. */
export function moveUntil(run: TourRun, target: Vec, tolerance: number, stop: () => boolean, maxSeconds = 240, gather = true): boolean {
  const { sim, pilot } = run;
  let stalled = 0;
  let lastGap = Infinity;
  const steps = Math.ceil(maxSeconds / pilot.dt);
  for (let i = 0; i < steps; i++) {
    const pos = sim.state.player.pos;
    const gap = dist(pos, target);
    if (gap <= tolerance || stop()) break;
    stalled = gap > lastGap - 0.01 ? stalled + 1 : 0;
    lastGap = gap;
    if (stalled > 90) break;
    // On skis the scripted Lead looks where it is going, as a player does: round the end of a rib, to one side of a trunk.
    const aim = sim.state.player.mode === 'ski' || sim.state.player.hike ? wayAround(pos, target) : target;
    // And does what a player does where the line climbs: out of momentum, step out and walk it; back on the snow
    // where it points downhill again.
    sim.strideToward(aim, gather);
    // At the top of a climb with the group still walking up it, wait for them.
    if (sim.crestWait()) {
      sim.setMoveInput({ x: 0, y: 0 });
      pilot.run(pilot.dt);
      lastGap = Infinity;
      continue;
    }
    sim.setMoveInput({ x: aim.x - pos.x, y: aim.y - pos.y });
    pilot.run(pilot.dt);
  }
  sim.setMoveInput({ x: 0, y: 0 });
  return dist(sim.state.player.pos, target) <= tolerance;
}

/** Finish at the lodge: wait for the headcount. */
export function finishTour(run: TourRun, maxSeconds = 300): boolean {
  return run.pilot.runUntil(() => run.sim.state.phase === 'debrief', maxSeconds);
}

export function startTour(seed: string, plan: TourPlan = {}): TourRun {
  const sim = new TourSim(seed);
  const run: TourRun = { sim, pilot: new Autopilot(sim) };
  planTour(run, plan);
  musterTour(run);
  must(sim.leadOut(), 'lead out');
  return run;
}

/** Walk back up the Lead's own line to a point, by way of the route markers already passed. */
export function walkBackTo(run: TourRun, target: Vec, tolerance = 40): boolean {
  const { sim } = run;
  const t = tourOf(sim);
  const here = sim.state.player.pos;
  // Retrace the marked line between here and there rather than cutting across rock or timber.
  const passed = t.route.filter((p) => p.reached);
  let nearHere = 0;
  let nearThere = 0;
  passed.forEach((p, i) => {
    if (dist(p.pos, here) < dist(passed[nearHere].pos, here)) nearHere = i;
    if (dist(p.pos, target) < dist(passed[nearThere].pos, target)) nearThere = i;
  });
  const step = nearThere >= nearHere ? 1 : -1;
  for (let i = nearHere; i !== nearThere + step; i += step) {
    if (dist(sim.state.player.pos, target) <= tolerance) return true;
    moveUntil(run, passed[i].pos, 24, () => dist(sim.state.player.pos, target) <= tolerance, 120);
  }
  return moveUntil(run, target, tolerance, () => false, 120);
}

/**
 * Deal with whoever Moxie has just said is missing: hold the group, go back, let her
 * narrow it down, then bring them back or dig them out and hand them to Tomas.
 */
export function respondToAlert(run: TourRun, options: { hold?: boolean; snowcat?: boolean } = {}): void {
  const { sim, pilot } = run;
  const t = tourOf(sim);
  const s = sim.state;
  if (s.phase !== 'incident') throw new Error('no alert to respond to');
  if ((options.hold ?? true) && sim.checkHold() === null) must(sim.hold(), 'Hold / Regroup');

  for (let n = 0; s.people.some((p) => p.status !== 'rescued'); n++) {
    if (n > s.people.length + 1) throw new Error('more rescues than people');
    // Head back toward where they were last seen while Moxie works.
    const missing = t.guests.find((g) => g.status === 'separated' || g.status === 'located');
    const visible = (): boolean => !!s.patient || t.guests.some((g) => g.status === 'located');
    if (missing?.lastSeen && !visible()) {
      const target = missing.lastSeen;
      walkBackTo(run, target, 60);
    }
    if (!pilot.runUntil(visible, 240)) throw new Error('nobody was located');

    const found = (): boolean => !!s.patient || t.guests.some((g) => g.status === 'located' && g.incident === 'lost');
    if (!found()) {
      // Moxie has narrowed it to an area. Walk in: someone on the surface is seen before the probe is needed.
      const person = s.people.find((p) => p.status === 'located');
      const marker = s.search.markers.find((m) => m.kind === 'alert' && m.personId === person?.id);
      if (!marker) throw new Error('no alert marker to follow');
      moveUntil(run, marker.center, 12, found, 120);
    }
    const lost = t.guests.find((g) => g.status === 'located' && g.incident === 'lost');
    if (lost) {
      moveUntil(run, s.guests[lost.id].pos, 40, () => false, 120);
      if (sim.currentInteraction()?.id !== 'rejoin') throw new Error(`cannot bring ${lost.name} back: ${sim.currentInteraction()?.id ?? 'nothing in reach'}`);
      must(sim.interact(), 'rejoin');
      continue;
    }
    if (!s.patient) {
      if (!pilot.homeIn()) throw new Error('probe never struck');
      if (options.snowcat && sim.checkCallSnowcat() === null) must(sim.callSnowcat(), 'snowcat');
      if (!pilot.dig()) throw new Error('dig never finished');
    }
    if (s.patient) moveUntil(run, s.patient.pos, 30, () => sim.currentInteraction()?.id === 'stabilize', 60);
    if (!pilot.stabilize()) throw new Error(`stabilise never finished: ${sim.currentInteraction()?.id ?? 'nothing in reach'} ${sim.currentInteraction()?.reason ?? ''}`);
  }

  if (t.guests.some((g) => g.status === 'awaiting-rescue' && !t.transport?.guestIds.includes(g.id))) {
    if (options.snowcat && sim.checkCallSnowcat() === null) must(sim.callSnowcat(), 'snowcat');
    if (!pilot.runUntil(() => sim.currentInteraction()?.id === 'handover' && !!sim.currentInteraction()?.ok, 400)) {
      throw new Error(`Tomas never arrived for the handover: ${s.tomas.status}`);
    }
    must(sim.interact(), 'handover');
  }
  if ((s.phase as string) !== 'tour') throw new Error(`still in ${s.phase} after the rescue`);
}

/** Go back to the waiting group and call them on. */
export function rejoinGroup(run: TourRun): void {
  const { sim } = run;
  const t = tourOf(sim);
  if (t.hold && sim.checkFollow() !== null) {
    // All the way back to where they are standing: the line on from there is the marked one.
    walkBackTo(run, t.hold.pos, 60);
    moveUntil(run, t.hold.pos, 60, () => sim.checkFollow() === null, 240);
  }
  if (t.order === 'hold') must(sim.follow(), 'Follow Me');
}

/**
 * Ride the whole marked line the way a careful Lead would: Slow the Pace once the group is out of bounds,
 * a word for anyone who stops above a pitch, and every alert answered before the group moves on.
 */
export function guideDown(run: TourRun, plan: TourPlan = {}, options: { slow?: boolean; snowcat?: boolean; onAlert?: () => void } = {}): void {
  const { sim } = run;
  const t = tourOf(sim);
  const slow = options.slow ?? true;
  for (let n = 0; n < 40; n++) {
    const word = (): boolean => t.guests.some((g) => g.trouble === 'hesitating') || (slow && t.committed && t.pace === 'normal');
    if (rideLine(run, plan, word)) return;
    if (sim.state.phase === 'incident') {
      options.onAlert?.();
      respondToAlert(run, { snowcat: options.snowcat });
      rejoinGroup(run);
      continue;
    }
    if (sim.state.phase !== 'tour') return;
    if (slow && t.committed && t.pace === 'normal') must(sim.slow(), 'Slow the Pace');
    else must(sim.follow(), 'Follow Me');
  }
  throw new Error('the group never reached the lodge');
}
