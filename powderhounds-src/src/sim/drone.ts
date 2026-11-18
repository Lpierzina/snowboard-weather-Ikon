// The patrol drone: one flight at a time, from the pad at the Patrol Hut and
// back to it. A flight is plain data in the shared state, so the field view, the
// operations map and the HUD all show the same stage of the same flight, and
// none of them owns it. What the camera sees is decided by the mission, not here.

import type { Vec } from './geometry';
import { add, clamp, dist, normalize, pointAlong, polylineLength, scale, sub } from './geometry';
import type { ZoneId } from './resort';
import { DRONE_PAD, ZONES } from './resort';
import type { DroneFlight, DroneStage, DroneState } from './types';

export const DRONE = {
  /** Seconds to climb off the pad, and to settle back onto it. */
  climbSeconds: 1.3,
  landSeconds: 1.3,
  cruiseSpeed: 680,
  scanSpeed: 270,
  /** Radius of ground under the camera. */
  footprint: 130,
  /** Half-width of the box flown over a zone that has no search area. */
  zoneSector: 250,
  /** How long "Landed" stays up before the drone is ready again. */
  landedSeconds: 2,
} as const;

export const DRONE_STAGE_LABEL: Record<DroneStage, string> = {
  launching: 'Launching',
  'en-route': 'En route',
  scanning: 'Scanning',
  returning: 'Returning',
  landed: 'Landed',
};

export function newDrone(batteries: number): DroneState {
  return { batteries, flight: null, pos: { ...DRONE_PAD.pos }, altitude: 0 };
}

/**
 * A short back-and-forth across the fall line that puts the whole sector under
 * the camera. Rows are close enough that neighbouring passes overlap.
 */
export function sweepPath(center: Vec, radius: number, bounds: { minX: number; maxX: number } | null, from: Vec): Vec[] {
  const rows = Math.max(2, Math.ceil((radius * 0.95) / DRONE.footprint));
  let x0 = center.x - radius;
  let x1 = center.x + radius;
  if (bounds) {
    x0 = Math.max(x0, bounds.minX - 20);
    x1 = Math.min(x1, bounds.maxX + 20);
  }
  // The camera sees past the end of each row, so the turn can come in early.
  const inset = Math.min(DRONE.footprint * 0.7, Math.max(0, (x1 - x0) / 2 - 20));
  x0 += inset;
  x1 -= inset;
  const ys: number[] = [];
  for (let k = 0; k < rows; k++) ys.push(center.y - radius + (2 * radius * (k + 0.5)) / rows);
  if (Math.abs(from.y - ys[0]) > Math.abs(from.y - ys[rows - 1])) ys.reverse();
  let west = Math.abs(from.x - x0) <= Math.abs(from.x - x1);
  const path: Vec[] = [];
  for (const y of ys) {
    path.push({ x: west ? x0 : x1, y }, { x: west ? x1 : x0, y });
    west = !west;
  }
  return path;
}

export function planFlight(zoneId: ZoneId, purpose: DroneFlight['purpose'], sector: { center: Vec; radius: number } | null): DroneFlight {
  const base = { ...DRONE_PAD.pos };
  const target = sector ? { ...sector.center } : { ...ZONES[zoneId].anchor };
  let bounds: { minX: number; maxX: number } | null = null;
  if (sector) {
    const xs = ZONES[zoneId].debrisPolygon.map((p) => p.x);
    bounds = { minX: Math.min(...xs), maxX: Math.max(...xs) };
  }
  const sweep = sweepPath(target, sector ? sector.radius : DRONE.zoneSector, bounds, base);
  const sweepLength = polylineLength(sweep);
  const duration =
    DRONE.climbSeconds + dist(base, sweep[0]) / DRONE.cruiseSpeed + sweepLength / DRONE.scanSpeed + dist(sweep[sweep.length - 1], base) / DRONE.cruiseSpeed + DRONE.landSeconds;
  return { zoneId, purpose, stage: 'launching', stageElapsed: 0, elapsed: 0, duration, base, target, sweep, sweepLength, swept: 0, coverage: 0, footprint: DRONE.footprint };
}

/** In the air, as opposed to sitting on the pad with "Landed" still showing. */
export function droneAirborne(drone: DroneState): boolean {
  return !!drone.flight && drone.flight.stage !== 'landed';
}

/** 0..1 through the whole flight, for a progress bar that needs no animation to read. */
export function flightProgress(flight: DroneFlight): number {
  return flight.stage === 'landed' ? 1 : clamp(flight.elapsed / flight.duration, 0, 0.99);
}

function enter(flight: DroneFlight, stage: DroneStage): void {
  flight.stage = stage;
  flight.stageElapsed = 0;
}

function flyToward(drone: DroneState, target: Vec, distance: number): boolean {
  const gap = dist(drone.pos, target);
  if (gap <= distance) {
    drone.pos = { ...target };
    return true;
  }
  drone.pos = add(drone.pos, scale(normalize(sub(target, drone.pos)), distance));
  return false;
}

/**
 * Advance the flight. Returns the stages entered during this step, in order, so
 * the mission can act on "scan finished" or "touched down" exactly once.
 */
export function stepDroneFlight(drone: DroneState, dt: number): DroneStage[] {
  const flight = drone.flight;
  if (!flight) return [];
  const entered: DroneStage[] = [];
  flight.stageElapsed += dt;
  if (flight.stage !== 'landed') flight.elapsed += dt;

  switch (flight.stage) {
    case 'launching':
      drone.pos = { ...flight.base };
      drone.altitude = clamp(flight.stageElapsed / DRONE.climbSeconds, 0, 1);
      if (flight.stageElapsed >= DRONE.climbSeconds) {
        enter(flight, 'en-route');
        entered.push('en-route');
      }
      break;
    case 'en-route':
      drone.altitude = 1;
      if (flyToward(drone, flight.sweep[0], DRONE.cruiseSpeed * dt)) {
        enter(flight, 'scanning');
        entered.push('scanning');
      }
      break;
    case 'scanning':
      flight.swept = Math.min(flight.sweepLength, flight.swept + DRONE.scanSpeed * dt);
      flight.coverage = flight.sweepLength > 0 ? flight.swept / flight.sweepLength : 1;
      drone.pos = pointAlong(flight.sweep, flight.swept);
      if (flight.swept >= flight.sweepLength) {
        flight.coverage = 1;
        enter(flight, 'returning');
        entered.push('returning');
      }
      break;
    case 'returning':
      if (dist(drone.pos, flight.base) > 0.5) {
        // Hold the descent until it is over the pad.
        if (flyToward(drone, flight.base, DRONE.cruiseSpeed * dt)) flight.stageElapsed = 0;
        break;
      }
      drone.altitude = clamp(1 - flight.stageElapsed / DRONE.landSeconds, 0, 1);
      if (flight.stageElapsed >= DRONE.landSeconds) {
        drone.altitude = 0;
        drone.pos = { ...flight.base };
        enter(flight, 'landed');
        entered.push('landed');
      }
      break;
    case 'landed':
      drone.altitude = 0;
      if (flight.stageElapsed >= DRONE.landedSeconds) drone.flight = null;
      break;
  }
  return entered;
}

/** One line for any panel: what the drone is doing and how far along it is. */
export function droneStatus(drone: DroneState): string {
  const flight = drone.flight;
  if (!flight) return drone.batteries > 0 ? `On the pad at ${DRONE_PAD.name}` : `On the pad at ${DRONE_PAD.name}, batteries flat`;
  const zone = ZONES[flight.zoneId].name;
  switch (flight.stage) {
    case 'launching':
      return `Launching from ${DRONE_PAD.name}`;
    case 'en-route':
      return `En route to ${zone}`;
    case 'scanning':
      return `Scanning ${zone}: ${Math.round(flight.coverage * 100)}% covered`;
    case 'returning':
      return `Returning to ${DRONE_PAD.name}`;
    case 'landed':
      return `Landed at ${DRONE_PAD.name}`;
  }
}
