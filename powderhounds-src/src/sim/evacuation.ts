// Evacuation: the patient's abstract condition, the snowcat, the helicopter
// and the hand-towed sled. No medical content: "vitality" is a game reserve
// that drains with time and exposure.

import type { Vec } from './geometry';
import { dist, lerp } from './geometry';
import type { NodeId } from './resort';
import { LANDMARKS, NODES } from './resort';
import { findRoute, followPath, remainingPath } from './routes';
import type { Condition, HelicopterState, PatientState, SnowcatState, Weather } from './types';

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
  /** Where the snowcat always answers a call to. */
  pickupNode: 'bowl-bench' as NodeId,
  heliEta: 30,
  heliDepart: 6,
  lzRadius: 90,
  handoffRange: 110,
} as const;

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
  if (node === CAT_BASE_NODE) return { x: p.x + 70, y: p.y + 12 };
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
  return findRoute(from, EVAC.pickupNode, 'snowcat')?.length ?? 0;
}

export function callSnowcat(cat: SnowcatState): number {
  const route = findRoute(cat.at, EVAC.pickupNode, 'snowcat');
  if (!route) return 0;
  cat.state = 'enroute';
  cat.path = [...route.points.slice(1)];
  cat.pathIndex = 0;
  cat.remaining = route.length;
  cat.status = `Climbing to ${LANDMARKS['bowl-bench'].name}`;
  return route.length;
}

/** Returns true on the tick the cat reaches the pickup. */
export function stepSnowcat(cat: SnowcatState, dt: number): boolean {
  if (cat.state !== 'enroute') return false;
  const arrived = followPath(cat, EVAC.catClimbSpeed, dt);
  cat.remaining = remainingPath(cat);
  cat.status = `Climbing: ${Math.round(cat.remaining)} m to ${LANDMARKS['bowl-bench'].name}`;
  if (arrived) {
    cat.state = 'waiting';
    cat.at = EVAC.pickupNode;
    cat.status = `Waiting at ${LANDMARKS['bowl-bench'].name}`;
    return true;
  }
  return false;
}

const HELI_HOME: Vec = { x: 2780, y: 4640 };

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
      heli.pos = lerp(HELI_HOME, pad, t);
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
      heli.altitude = Math.min(1, t * 2.5);
      heli.pos = lerp(pad, HELI_HOME, t * t * 0.35);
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
