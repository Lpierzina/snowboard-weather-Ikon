// Evacuation: the patient's abstract condition, the snowcat, the helicopter
// and the hand-towed sled. No medical content: "vitality" is a game reserve
// that drains with time and exposure.

import type { Vec } from './geometry';
import { closestPointOnPolyline, dist, lerp, pointAlong, polylineLength } from './geometry';
import type { NodeId, RouteEdge } from './resort';
import { AID_BAY, EDGES, LANDMARKS, NODES } from './resort';
import { findRoute, followPath, remainingPath } from './routes';
import type { Condition, HelicopterState, PatientState, SnowcatState, Weather } from './types';
import { metresText } from './units';

export const EVAC = {
  /** Ines climbing to a pickup in storm conditions. */
  catClimbSpeed: 45,
  /** The player driving the loaded cat downhill. */
  catDriveSpeed: 85,
  catCorridor: 52,
  towSpeedPacked: 45,
  towSpeedDeep: 36,
  loadRange: 115,
  deliverRange: 120,
  /** The driven snowcat counts as stopped, for unloading, under this speed. */
  unloadSpeed: 6,
  /** Where the snowcat always answers a call to. */
  pickupNode: 'bowl-bench' as NodeId,
  heliEta: 30,
  heliDepart: 6,
  lzRadius: 90,
  handoffRange: 110,
} as const;

/** The road a snowcat comes in to the Base Aid Station on: the Aid Station Y, from the fork at Lower Homeward down to the `aid` node, in front of the receiving door. */
const AID_APPROACH = EDGES.find((edge) => edge.id === AID_BAY.road) as RouteEdge;

/** How far down that road from the fork the marked bay is. */
const AID_BAY_ALONG = AID_BAY.along;

/**
 * The marked unloading bay for a snowcat at the Base Aid Station: where the driven machine is stopped to hand the
 * patient over. It is on the middle of the Aid Station Y, well up it from the door, on the groomed width of that
 * road and in the clearing cut for it (`AID_BAY.clearing`), so a machine 188 long and 96 across can be turned right
 * round, from anywhere inside `radius`, with nothing in reach: not the Aid Station, not the lift terminal, not a
 * tree. Further down, the road ends 24 from the receiving wall, which is no place to park one.
 *
 * `radius` is how far from `center` the middle of the machine may stand, not the size of the machine: the paint
 * for a bay it fits in is its hull, laid along `heading`, the way the road runs there toward the door.
 *
 * `handoff` is where the patient is handed to the medical team: the `aid` node, as it always was, and where a sled
 * towed by hand is still delivered. They meet the machine in the bay and take the patient the rest of the way.
 */
export const AID_UNLOAD: {
  readonly center: Vec;
  readonly radius: number;
  /** The road it is on, how far down it from the fork, and how far that leaves to the end of it. */
  readonly road: string;
  readonly along: number;
  readonly setback: number;
  readonly heading: number;
  readonly handoff: Vec;
} = (() => {
  const center = pointAlong(AID_APPROACH.points, AID_BAY_ALONG);
  const ahead = pointAlong(AID_APPROACH.points, AID_BAY_ALONG + 1);
  return {
    center,
    radius: 18,
    road: AID_APPROACH.id,
    along: AID_BAY_ALONG,
    setback: AID_APPROACH.length - AID_BAY_ALONG,
    heading: Math.atan2(ahead.y - center.y, ahead.x - center.x),
    handoff: NODES.aid,
  };
})();

/**
 * A snowcat's road to the Base Aid Station, ended in the marked bay instead of at the door. A road that does not
 * pass through the bay (the machine is already beyond it) is the bay itself.
 */
export function endAtAidBay(points: readonly Vec[]): Vec[] {
  const bay = { ...AID_UNLOAD.center };
  if (points.length === 0) return [bay];
  const hit = closestPointOnPolyline(bay, points);
  if (hit.distance > 1) return [bay];
  const out: Vec[] = [];
  let travelled = 0;
  for (let i = 0; i < points.length; i++) {
    if (i > 0) travelled += dist(points[i - 1], points[i]);
    if (travelled >= hit.along - 0.5) break;
    out.push({ ...points[i] });
  }
  out.push(bay);
  return out;
}

export const CAT_BASE_NODE: NodeId = 'plaza';
export const CAT_STAGED_NODE: NodeId = 'cache';

export const VITALITY = {
  start: 100,
  floor: 5,
  buriedPerSecond: 0.2,
  exposedPerSecond: 0.35,
  sledCalmPerSecond: 0.14,
  sledStormExtraPerSecond: 0.16,
  snowcatPerSecond: 0.04,
} as const;

export function conditionOf(vitality: number): Condition {
  if (vitality >= 70) return 'Stable';
  if (vitality >= 45) return 'Guarded';
  if (vitality >= 22) return 'Serious';
  return 'Critical';
}

export function drainPerSecond(patient: PatientState, weather: Weather): number {
  switch (patient.carrier) {
    case 'snow':
      return patient.stabilized ? VITALITY.sledCalmPerSecond : VITALITY.exposedPerSecond;
    case 'sled':
      return VITALITY.sledCalmPerSecond + VITALITY.sledStormExtraPerSecond * weather.snowRate;
    case 'snowcat':
      return VITALITY.snowcatPerSecond;
    default:
      return 0;
  }
}

export function drainPatient(patient: PatientState, weather: Weather, dt: number): void {
  patient.vitality = Math.max(VITALITY.floor, patient.vitality - drainPerSecond(patient, weather) * dt);
  patient.condition = conditionOf(patient.vitality);
}

/** Where the cat parks beside a route node, so it never sits on the road centre. */
export function catParkingSpot(node: NodeId): Vec {
  const p = NODES[node];
  if (node === CAT_STAGED_NODE) return { x: p.x - 4, y: p.y + 6 };
  // Beside the junction on Base Flats, far enough west of the canopy to turn the full machine while pulling out.
  if (node === CAT_BASE_NODE) return { x: p.x - 50, y: p.y + 17 };
  return { x: p.x, y: p.y };
}

export function newSnowcat(): SnowcatState {
  return {
    pos: catParkingSpot(CAT_BASE_NODE),
    facing: { x: 0, y: -1 },
    state: 'parked',
    staged: false,
    at: CAT_BASE_NODE,
    path: [],
    pathIndex: 0,
    status: 'Snowcat at Base Lodge',
    remaining: 0,
  };
}

export function placeSnowcat(cat: SnowcatState, staged: boolean): void {
  cat.staged = staged;
  cat.at = staged ? CAT_STAGED_NODE : CAT_BASE_NODE;
  cat.pos = catParkingSpot(cat.at);
  cat.status = staged ? 'Staged at Timberline Cache' : 'Snowcat at Base Lodge';
}

/** Ground distance the snowcat has to cover from a morning spot to the pickup. */
export function catRouteLength(from: NodeId): number {
  const route = findRoute(from, EVAC.pickupNode, 'snowcat');
  return route ? polylineLength([catParkingSpot(from), ...route.points.slice(1)]) : 0;
}

export function callSnowcat(cat: SnowcatState): number {
  const route = findRoute(cat.at, EVAC.pickupNode, 'snowcat');
  if (!route) return 0;
  cat.state = 'enroute';
  cat.path = [...route.points.slice(1)];
  cat.pathIndex = 0;
  cat.remaining = remainingPath(cat);
  cat.status = `Climbing to ${LANDMARKS['bowl-bench'].name}`;
  return cat.remaining;
}

/** Returns true on the tick the cat reaches the pickup. */
export function stepSnowcat(cat: SnowcatState, dt: number): boolean {
  if (cat.state !== 'enroute') return false;
  const arrived = followPath(cat, EVAC.catClimbSpeed, dt);
  cat.remaining = remainingPath(cat);
  cat.status = `Climbing: ${metresText(cat.remaining)} to ${LANDMARKS['bowl-bench'].name}`;
  if (arrived) {
    cat.state = 'waiting';
    cat.at = EVAC.pickupNode;
    cat.status = `Waiting at ${LANDMARKS['bowl-bench'].name}`;
    return true;
  }
  return false;
}

/** Where the medevac stands by in the valley, and comes in from. */
export const HELI_HOME: Vec = { x: 2780, y: 4640 };

export function newHelicopter(): HelicopterState {
  return { state: 'standby', pos: { ...HELI_HOME }, altitude: 1, timer: 0, status: 'On standby in the valley' };
}

export type HeliTick = 'landed' | 'departed' | null;

export function stepHelicopter(heli: HelicopterState, weather: Weather, dt: number): HeliTick {
  const pad = LANDMARKS['bench-lz'].pos;
  switch (heli.state) {
    case 'standby':
    case 'grounded':
      heli.state = weather.ceiling === 'grounded' ? 'grounded' : 'standby';
      heli.status =
        weather.ceiling === 'grounded' ? 'Grounded: ceiling below minimums' : weather.ceiling === 'flyable' ? 'Flyable: on standby in the valley' : 'On standby: ceiling marginal';
      return null;
    case 'inbound': {
      heli.timer += dt;
      const t = Math.min(1, heli.timer / EVAC.heliEta);
      // Over the timber at full height all the way to the pad, then straight down into the clearing: never down
      // through the trees on a slant.
      heli.pos = lerp(HELI_HOME, pad, Math.min(1, t / 0.8));
      heli.altitude = t < 0.8 ? 1 : 1 - (t - 0.8) / 0.2;
      heli.status = `Inbound: ${Math.max(0, Math.ceil(EVAC.heliEta - heli.timer))} s to the landing zone`;
      if (t >= 1) {
        heli.state = 'landed';
        heli.altitude = 0;
        heli.timer = 0;
        heli.status = 'On the pad, rotors turning';
        return 'landed';
      }
      return null;
    }
    case 'departing': {
      heli.timer += dt;
      const t = Math.min(1, heli.timer / EVAC.heliDepart);
      // Straight up out of the clearing to full height, and only then away over the timber.
      heli.altitude = Math.min(1, t * 2.5);
      const away = Math.max(0, (t - 0.4) / 0.6);
      heli.pos = lerp(pad, HELI_HOME, away * away * 0.35);
      heli.status = 'Lifting off with the patient';
      if (t >= 1) {
        heli.state = 'gone';
        heli.status = 'Patient delivered by air';
        return 'departed';
      }
      return null;
    }
    default:
      return null;
  }
}

export function distanceToPad(p: Vec): number {
  return dist(p, LANDMARKS['bench-lz'].pos);
}
