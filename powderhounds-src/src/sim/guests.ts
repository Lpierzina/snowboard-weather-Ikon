// Guests: ambient skiers who ride the chair and choose a way down. They respect
// closures, which is what makes a closure matter: a guest in a zone blocks
// control work there, and an open zone that slides can catch them.

import type { Vec } from './geometry';
import { dist, normalize, pointAlong, pointInPolygon, polylineLength, sub } from './geometry';
import type { Itinerary, ManagedZoneId, ZoneId } from './resort';
import { ITINERARIES, LIFT, NODES, ZONES } from './resort';
import type { Rng } from './rng';
import type { GuestState, ZoneState } from './types';

export const GUEST_COUNT = 12;
const LIFT_SPEED = 200;
const FIRST_CHAIR_DELAY = 4;
const CHAIR_SPACING = 3.5;
const WEIGHTS: Record<Itinerary['id'], number> = { homeward: 0.25, 'north-bowl': 0.3, 'kestrel-chutes': 0.25, 'spruce-glades': 0.2 };

export interface GuestBrain {
  path: readonly Vec[];
  travelled: number;
  speed: number;
  itinerary: Itinerary;
  stage: 'lift' | 'approach' | 'descent' | 'bypass';
  boardAt: number;
  shakenFor: number;
}

const LIFT_PATH: readonly Vec[] = [LIFT.base, LIFT.top];

function queueSpot(id: number): Vec {
  const base = NODES['lift-base'];
  return { x: base.x - 46 + (id % 4) * 30, y: base.y + 34 + Math.floor(id / 4) * 26 };
}

export function createGuests(rng: Rng): { guests: GuestState[]; brains: GuestBrain[] } {
  const guests: GuestState[] = [];
  const brains: GuestBrain[] = [];
  for (let i = 0; i < GUEST_COUNT; i++) {
    guests.push({ id: i, pos: queueSpot(i), state: 'waiting', variant: i % 5, facing: { x: 0, y: -1 } });
    brains.push({
      path: LIFT_PATH,
      travelled: 0,
      speed: rng.range(150, 190),
      itinerary: ITINERARIES[0],
      stage: 'lift',
      boardAt: FIRST_CHAIR_DELAY + i * CHAIR_SPACING,
      shakenFor: 0,
    });
  }
  return { guests, brains };
}

function chooseItinerary(rng: Rng, zones: Record<ZoneId, ZoneState>, liftRunning: boolean): Itinerary {
  const options = ITINERARIES.filter((it) => it.zoneId === null || (liftRunning && zones[it.zoneId].status === 'open'));
  const total = options.reduce((sum, it) => sum + WEIGHTS[it.id], 0);
  let roll = rng.next() * total;
  for (const it of options) {
    roll -= WEIGHTS[it.id];
    if (roll <= 0) return it;
  }
  return options[0];
}

export function stepGuests(
  guests: GuestState[],
  brains: GuestBrain[],
  zones: Record<ZoneId, ZoneState>,
  rng: Rng,
  shiftClock: number,
  liftRunning: boolean,
  dt: number,
): void {
  for (let i = 0; i < guests.length; i++) {
    const g = guests[i];
    const b = brains[i];

    if (g.state === 'waiting' || g.state === 'held') {
      if (liftRunning && shiftClock >= b.boardAt) {
        g.state = 'lift';
        b.stage = 'lift';
        b.path = LIFT_PATH;
        b.travelled = 0;
      } else {
        g.state = liftRunning ? 'waiting' : 'held';
        g.pos = queueSpot(g.id);
      }
      continue;
    }

    if (g.state === 'shaken') {
      b.shakenFor -= dt;
      if (b.shakenFor <= 0) g.state = 'skiing';
      continue;
    }

    const speed = b.stage === 'lift' ? LIFT_SPEED : b.speed;
    b.travelled += speed * dt;
    const before = g.pos;
    g.pos = pointAlong(b.path, b.travelled);
    if (dist(before, g.pos) > 0.01) g.facing = normalize(sub(g.pos, before));

    if (b.travelled < polylineLength(b.path)) continue;

    if (b.stage === 'lift') {
      b.itinerary = chooseItinerary(rng, zones, liftRunning);
      b.stage = 'approach';
      b.path = b.itinerary.approach;
      b.travelled = 0;
      g.state = 'skiing';
    } else if (b.stage === 'approach' && b.itinerary.zoneId) {
      // The gate decision: a rope across the gate sends them round.
      const open = zones[b.itinerary.zoneId].status === 'open';
      b.stage = open ? 'descent' : 'bypass';
      b.path = open ? b.itinerary.descent : b.itinerary.bypass;
      b.travelled = 0;
    } else {
      g.state = liftRunning ? 'waiting' : 'held';
      g.pos = queueSpot(g.id);
      b.boardAt = shiftClock + 1.5 + (g.id % 4) * 0.8;
    }
  }
}

export function countGuestsIn(guests: readonly GuestState[], zoneId: ZoneId): number {
  const polygon = ZONES[zoneId].polygon;
  let count = 0;
  for (const g of guests) {
    if ((g.state === 'skiing' || g.state === 'shaken') && pointInPolygon(g.pos, polygon)) count++;
  }
  return count;
}

/** A natural release in an open zone shakes up whoever is in it. Nobody is buried. */
export function shakeGuestsIn(guests: GuestState[], brains: GuestBrain[], zoneId: ManagedZoneId): number {
  const polygon = ZONES[zoneId].polygon;
  let caught = 0;
  for (let i = 0; i < guests.length; i++) {
    if (guests[i].state === 'skiing' && pointInPolygon(guests[i].pos, polygon)) {
      guests[i].state = 'shaken';
      brains[i].shakenFor = 7;
      caught++;
    }
  }
  return caught;
}

export function guestsNear(guests: readonly GuestState[], point: Vec, radius: number): number {
  let count = 0;
  for (const g of guests) {
    if (g.state !== 'waiting' && g.state !== 'held' && g.state !== 'lift' && dist(g.pos, point) < radius) count++;
  }
  return count;
}
