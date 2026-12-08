// A scripted patroller that plays the shift through the same public commands a
// person uses: movement input, ability calls and the interact key. It never
// reads the hidden truth. The automated tests use it to play whole shifts, and
// the browser check uses the same route planning to decide which keys to hold.

import { AID_UNLOAD, endAtAidBay } from './evacuation';
import type { Vec } from './geometry';
import { closestPointOnPolyline, dist, pointInPolygon, polylineLength } from './geometry';
import type { MissionSim } from './mission';
import type { ManagedZoneId, NodeId, TravelMode } from './resort';
import { EDGES, NODES, ZONES, edgeAllows } from './resort';
import { findRoute } from './routes';
import type { PlayerMode } from './types';

/** Polyline from an arbitrary spot on the network to a route node. */
export function planDrive(from: Vec, to: NodeId, mode: TravelMode, avoid?: ReadonlySet<string>): Vec[] {
  let best: { points: Vec[]; length: number } | null = null;
  let nearest = Infinity;
  const candidates = EDGES.filter((e) => edgeAllows(e, mode) && !avoid?.has(e.id)).map((e) => ({ e, hit: closestPointOnPolyline(from, e.points) }));
  for (const c of candidates) nearest = Math.min(nearest, c.hit.distance);
  for (const { e, hit } of candidates) {
    if (hit.distance > nearest + 30) continue;
    const before: Vec[] = [];
    const after: Vec[] = [];
    let travelled = 0;
    for (let i = 0; i < e.points.length; i++) {
      if (i > 0) travelled += dist(e.points[i - 1], e.points[i]);
      if (travelled <= hit.along) before.push(e.points[i]);
      else after.push(e.points[i]);
    }
    const viaA = findRoute(e.a, to, mode, avoid);
    const viaB = findRoute(e.b, to, mode, avoid);
    // A snowmobile already in the lane can merge toward the next point. Forcing it to cross
    // the shoulder perpendicularly can point it up a surveyed bank on Ridge Road.
    const join = mode === 'snowmobile' && hit.distance <= 50 ? [] : [hit.point];
    if (viaA) {
      const lead = [...join, ...[...before].reverse()];
      const points = [...lead, ...viaA.points.slice(1)];
      const total = mode === 'snowmobile' ? polylineLength([from, ...points]) : polylineLength(points);
      if (!best || total < best.length) best = { points, length: total };
    }
    if (viaB) {
      const lead = [...join, ...after];
      const points = [...lead, ...viaB.points.slice(1)];
      const total = mode === 'snowmobile' ? polylineLength([from, ...points]) : polylineLength(points);
      if (!best || total < best.length) best = { points, length: total };
    }
  }
  return best ? best.points : [{ ...NODES[to] }];
}

/** The snowcat's road from where it stands down to the marked unloading bay at the Base Aid Station, ending in the middle of it. */
export function planDriveToBay(from: Vec, avoid?: ReadonlySet<string>): Vec[] {
  if (avoid?.has(AID_UNLOAD.road)) return [];
  return endAtAidBay(planDrive(from, 'aid', 'snowcat', avoid));
}

/** Walking line from Rope Gate or Hourglass Toe onto the debris, clear of the rock. */
export const DEBRIS_ENTRY = {
  'rope-gate': [NODES['rope-gate'], { x: 585, y: 1340 }, { x: 520, y: 1360 }],
  toe: [NODES['hourglass-toe'], { x: 560, y: 2185 }, { x: 500, y: 2080 }],
} as const;

export class Autopilot {
  readonly dt: number;
  /** Seconds of simulation this pilot has run. */
  elapsed = 0;

  constructor(
    readonly sim: MissionSim,
    dt = 1 / 30,
  ) {
    this.dt = dt;
  }

  run(seconds: number): void {
    const steps = Math.ceil(seconds / this.dt);
    for (let i = 0; i < steps; i++) {
      this.sim.step(this.dt);
      this.elapsed += this.dt;
    }
  }

  runUntil(done: () => boolean, maxSeconds = 600): boolean {
    const steps = Math.ceil(maxSeconds / this.dt);
    for (let i = 0; i < steps; i++) {
      if (done()) return true;
      this.sim.step(this.dt);
      this.elapsed += this.dt;
    }
    return done();
  }

  private get pos(): Vec {
    return this.sim.state.player.pos;
  }

  /** Hold a movement input toward a point until close. Returns false on timeout. */
  moveTo(target: Vec, tolerance = 14, maxSeconds = 120): boolean {
    if (this.mode() === 'snowmobile') return this.sledTo(target, tolerance, maxSeconds);
    let lastGap = Infinity;
    let stalled = 0;
    const ok = this.runUntilWith(
      () => {
        const gap = dist(this.pos, target);
        if (gap <= tolerance) return true;
        stalled = gap > lastGap - 0.01 ? stalled + 1 : 0;
        lastGap = gap;
        this.sim.setMoveInput({ x: target.x - this.pos.x, y: target.y - this.pos.y });
        return stalled > 90;
      },
      maxSeconds,
    );
    this.sim.setMoveInput({ x: 0, y: 0 });
    return ok && dist(this.pos, target) <= tolerance;
  }

  private sledTo(target: Vec, tolerance: number, maxSeconds: number, through = false): boolean {
    this.sim.setMoveInput({ x: 0, y: 0 });
    if (!this.sim.setMoveTarget(target, through).ok) return false;
    let best = Infinity;
    let stalled = 0;
    this.runUntilWith(() => {
      const gap = dist(this.pos, target);
      if (gap <= tolerance) return true;
      if (gap < best - 1) {
        best = gap;
        stalled = 0;
      }
      const motion = this.sim.state.snowmobile.motion;
      if (motion?.status === 'tipped' || motion?.status === 'bogged' || motion?.status === 'crashed') {
        if (this.sim.recoverSnowmobile().ok) this.sim.setMoveTarget(target, through);
      }
      if (motion && motion.fenced > 0 && motion.speed < 9 && this.sim.snowmobileDebrisAhead(target)) return true;
      return ++stalled > 4 / this.dt;
    }, maxSeconds);
    this.sim.setMoveTarget(null);
    return dist(this.pos, target) <= tolerance;
  }

  private runUntilWith(tick: () => boolean, maxSeconds: number): boolean {
    const steps = Math.ceil(maxSeconds / this.dt);
    for (let i = 0; i < steps; i++) {
      if (tick()) return true;
      this.sim.step(this.dt);
      this.elapsed += this.dt;
    }
    return false;
  }

  follow(points: readonly Vec[], tolerance = 22): boolean {
    for (const p of points) {
      if (!this.moveTo(p, tolerance)) return false;
    }
    return true;
  }

  private mode(): PlayerMode {
    return this.sim.state.player.mode;
  }

  mount(): boolean {
    if (this.mode() === 'snowmobile') return true;
    if (!this.moveTo(this.sim.state.snowmobile.pos, 40)) return false;
    return this.sim.interact().ok && this.mode() === 'snowmobile';
  }

  dismount(): boolean {
    if (this.mode() !== 'snowmobile') return true;
    this.parkSled();
    // The interact key prefers an inspection when one is on offer, so only
    // press it when it really means "dismount".
    if (this.sim.currentInteraction()?.id !== 'dismount') return false;
    return this.sim.interact().ok;
  }

  /** Ride to a route node. Finish a steep inspection approach on foot, like the patrol. */
  rideTo(node: NodeId, avoid?: ReadonlySet<string>): boolean {
    if (!this.mount()) return false;
    const route = planDrive(this.pos, node, 'snowmobile', avoid);
    const reached = route.every((point, i) => {
      const next = route[i + 1];
      const a = { x: point.x - this.pos.x, y: point.y - this.pos.y };
      const b = next && { x: next.x - point.x, y: next.y - point.y };
      const through = !!b && a.x * b.x + a.y * b.y > .9 * Math.hypot(a.x, a.y) * Math.hypot(b.x, b.y);
      return this.sledTo(point, next ? 24 : Math.max(24, this.sim.snowmobileTargetRange(point)), 120, through);
    });
    this.parkSled();
    const inspection = this.sim.snowmobileTargetRange(NODES[node]);
    if (!reached && inspection > 10 && dist(this.pos, NODES[node]) < 240 && this.dismount()) {
      return this.moveTo(NODES[node], inspection);
    }
    return reached;
  }

  private parkSled(): void {
    this.sim.setSnowmobileControls({ throttle: 0, brake: 1, steer: 0 });
    this.runUntil(() => (this.sim.state.snowmobile.motion?.speed ?? 0) <= 12, 4);
    this.sim.setSnowmobileControls(null);
  }

  /** Take the sticks of the snowcat the patient is secured in. The pilot must be standing beside it. */
  takeSnowcat(): boolean {
    if (this.mode() === 'snowcat') return true;
    if (this.sim.currentInteraction()?.id !== 'drive-snowcat') return false;
    return this.sim.interact().ok && this.mode() === 'snowcat';
  }

  /**
   * Drive the snowcat to a route node along the roads open to it, the way a click on the map does: one point of
   * the route after another, passed through at pace, and pulled up on the last. Returns once it is standing.
   * The Base Aid Station is reached in its marked unloading bay, which is as near as the machine goes.
   */
  driveTo(node: NodeId): boolean {
    if (node === 'aid') return this.driveToBay();
    if (this.mode() !== 'snowcat') return false;
    const route = planDrive(this.pos, node, 'snowcat', this.sim.blockedSnowcatEdges());
    const reached = route.every((point, i) => this.catTo(point, i < route.length - 1));
    this.parkSnowcat();
    return reached && dist(this.pos, NODES[node]) <= 24;
  }

  /** Drive the snowcat down the roads open to it into the marked unloading bay at the Base Aid Station, and stand there. */
  driveToBay(): boolean {
    if (this.mode() !== 'snowcat') return false;
    const route = planDriveToBay(this.pos, this.sim.blockedSnowcatEdges());
    const reached = route.every((point, i) => this.catTo(point, i < route.length - 1));
    this.parkSnowcat();
    return reached && dist(this.pos, AID_UNLOAD.center) <= AID_UNLOAD.radius;
  }

  private catTo(target: Vec, through: boolean): boolean {
    if (!this.sim.setMoveTarget(target, through).ok) return false;
    let best = Infinity;
    let stalled = 0;
    this.runUntilWith(() => {
      if (this.sim.state.player.moveTarget === null) return true;
      const gap = dist(this.pos, target);
      if (gap < best - 0.5) {
        best = gap;
        stalled = 0;
      }
      if (this.sim.state.cat.motion?.status === 'blocked' && this.sim.recoverSnowcat().ok) this.sim.setMoveTarget(target, through);
      return ++stalled > 8 / this.dt;
    }, 240);
    const reached = this.sim.state.player.moveTarget === null;
    this.sim.setMoveTarget(null);
    return reached;
  }

  /** Let go of everything and wait for the snowcat to stand. */
  parkSnowcat(): boolean {
    this.sim.setMoveTarget(null);
    this.sim.setMoveInput({ x: 0, y: 0 });
    this.sim.setSnowcatInput(null);
    return this.runUntil(() => Math.abs(this.sim.state.cat.motion?.speed ?? 0) < 1, 8);
  }

  /** Stand still and let a channelled action finish. */
  waitForChannel(): void {
    this.runUntil(() => this.sim.state.player.channel === null, 30);
  }

  /** Inspect a zone from its control point. The pilot must already be there. */
  recheckHere(): boolean {
    const action = this.sim.currentInteraction();
    if (action?.id !== 'recheck') return false;
    if (!this.sim.interact().ok) return false;
    this.waitForChannel();
    return true;
  }

  /** Probe ping, waiting out the cooldown first. */
  ping(): number {
    this.runUntil(() => this.sim.state.search.pingCooldown <= 0, 5);
    this.sim.ping();
    return this.sim.state.search.lastReading?.bars ?? 0;
  }

  /**
   * Home in on a signal using only what the probe reports. If the player took
   * over outside signal range, walk to Moxie's public alert area first.
   */
  homeIn(maxPings = 80): boolean {
    const headings: Vec[] = [
      { x: 0, y: 1 },
      { x: 1, y: 0 },
      { x: 0, y: -1 },
      { x: -1, y: 0 },
    ];
    let stride = 34;
    let heading = 0;
    let failures = 0;
    if (this.ping() === 0 && !this.sim.state.search.strike && this.sim.state.control.owner === 'lead') {
      const { search, people } = this.sim.state;
      const alert = [...search.markers].reverse().find((m) =>
        m.kind === 'alert' && m.personId !== undefined && !people[m.personId]?.excavated);
      if (alert && dist(this.pos, alert.center) > 24) {
        this.moveTo(alert.center, 18, 30);
        this.ping();
      }
    }
    for (let i = 0; i < maxPings && !this.sim.state.search.strike; i++) {
      const origin = { ...this.pos };
      const h = headings[heading];
      this.moveTo({ x: origin.x + h.x * stride, y: origin.y + h.y * stride }, 4, 6);
      this.ping();
      const reading = this.sim.state.search.lastReading;
      if (this.sim.state.search.strike) break;
      if (reading && reading.trend === 'closer') {
        failures = 0;
        continue;
      }
      this.moveTo(origin, 4, 6);
      this.ping();
      heading = (heading + 1) % headings.length;
      failures++;
      if (failures >= headings.length) {
        failures = 0;
        stride = Math.max(8, stride * 0.55);
      }
    }
    return !!this.sim.state.search.strike;
  }

  /** Walk a coarse grid over the search area until the probe hears anything. */
  sweepForSignal(): boolean {
    const area = this.sim.state.incident?.searchArea;
    if (!area) return false;
    const debris = ZONES.hourglass.debrisPolygon;
    const spots: Vec[] = [];
    for (let y = area.center.y - area.radius; y <= area.center.y + area.radius; y += 150) {
      const row: Vec[] = [];
      for (let x = area.center.x - area.radius; x <= area.center.x + area.radius; x += 150) {
        const p = { x, y };
        if (dist(p, area.center) <= area.radius && pointInPolygon(p, debris)) row.push(p);
      }
      spots.push(...(spots.length % 2 === 0 ? row : row.reverse()));
    }
    for (const spot of spots) {
      this.moveTo(spot, 10, 40);
      if (this.ping() > 0) return true;
    }
    return false;
  }

  dig(): boolean {
    return this.runUntilWith(() => {
      if (this.sim.state.patient) return true;
      if (this.sim.currentInteraction()?.id === 'dig') this.sim.interact();
      return false;
    }, 60);
  }

  /** Stabilise whoever was just dug out. True once they count as rescued, whether or not anyone else is still missing. */
  stabilize(): boolean {
    const id = this.sim.state.patient?.personId;
    if (id === undefined) return false;
    for (let i = 0; i < 6 && this.sim.state.patient && !this.sim.state.patient.stabilized; i++) {
      if (this.sim.currentInteraction()?.id === 'stabilize') this.sim.interact();
      this.waitForChannel();
      this.run(0.1);
    }
    return this.sim.state.people[id].status === 'rescued';
  }

  /** Close a zone and wait for any guests inside to ski out. */
  closeAndClear(zoneId: ManagedZoneId): void {
    this.sim.closeZone(zoneId);
    this.runUntil(() => this.sim.state.zones[zoneId].guestsInside === 0, 60);
  }
}
