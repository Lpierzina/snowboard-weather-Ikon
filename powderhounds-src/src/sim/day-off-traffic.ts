// The public on a day off. First chair and first tracks are the Lead's alone; after that descent the resort opens
// and riders come out of the Base Lodge a few at a time.
//
// Riders use only what the patrol shifts' riders use: the lift network, the itineraries and the gate decisions in
// guests.ts. This module decides who is on the mountain and when, never where a rider may go.

import { buildingPlan, entranceApron } from './buildings';
import type { Vec } from './geometry';
import { normalize, sub } from './geometry';
import { GUEST_COUNT, stepGuest } from './guests';
import type { GuestBrain, GuestWorld } from './guests';
import { LIFTS } from './lifts';
import type { LiftNetwork } from './lifts';
import type { ZoneId } from './resort';
import type { Rng } from './rng';
import { stream } from './rng';
import type { GuestState, Weather, ZoneState } from './types';

export const PUBLIC_TRAFFIC = {
  /** Seconds between the end of the Lead's first descent and the first rider out of the lodge. */
  opensAfter: 8,
  /** Seconds from one rider coming out to the next. Drawn from the seed, so arrivals never keep a beat. */
  gap: [21, 37],
  /** Riders the mountain takes once it opens, and how many more each of the Lead's runs brings. */
  opening: 3,
  perRun: 2,
  /** Never more than the roster. */
  max: GUEST_COUNT,
} as const;

/** Rescue work in progress that the public has to keep clear of. */
export interface TrafficClearance {
  /** Where the casualty is. */
  site: Vec;
  /** The ways rescuers are using, in and out. */
  routes?: readonly (readonly Vec[])[];
}

/** What the day tells its traffic each step. Everything is read; only `guests` and the riders in it are written. */
export interface TrafficInput {
  /** Shift clock, seconds. */
  clock: number;
  /** The Lead has had first chair and finished the first descent. Nobody is released before this. */
  firstTracksDone: boolean;
  /** The Lead's completed runs. */
  runs: number;
  /** The riders on the mountain: a growing prefix of the roster, in roster order. */
  guests: GuestState[];
  zones: Record<ZoneId, ZoneState>;
  weather: Weather;
  liftRunning: boolean;
  network: LiftNetwork;
  /** The same stream the riders' own choices have always drawn from. */
  rng: Rng;
  lead: Vec;
  moxie: Vec;
  clearance: TrafficClearance | null;
}

const LODGE = buildingPlan('base-lodge');
const LODGE_DOOR = entranceApron(LODGE, LODGE.entrances[0]);

/** Where a rider steps out of the Base Lodge: the slope-side door, a few abreast. */
export function lodgeDoor(id: number): Vec {
  return { x: LODGE_DOOR.x + ((id % 3) - 1) * 14, y: LODGE_DOOR.y - Math.floor((id % 6) / 3) * 10 };
}

/** How many riders the mountain takes after this many of the Lead's runs. */
export function trafficBound(runs: number): number {
  return Math.min(PUBLIC_TRAFFIC.max, PUBLIC_TRAFFIC.opening + PUBLIC_TRAFFIC.perRun * runs);
}

export class PublicTraffic {
  private readonly doors: Rng;
  private nextOut = Infinity;

  /** `roster` and `brains` are the riders every mission makes from its seed, index for index. */
  constructor(seed: string, private readonly roster: readonly GuestState[], private readonly brains: readonly GuestBrain[]) {
    this.doors = stream(seed, 'day-off-traffic');
  }

  /** Shift-clock second the next rider may come out. Infinite until the mountain opens. */
  get nextRelease(): number {
    return this.nextOut;
  }

  step(input: TrafficInput, dt: number): void {
    if (!input.firstTracksDone) return;
    const { clock, guests } = input;
    if (this.nextOut === Infinity) this.nextOut = clock + PUBLIC_TRAFFIC.opensAfter;
    if (guests.length < Math.min(this.roster.length, trafficBound(input.runs)) && clock >= this.nextOut) {
      this.release(guests, clock);
      this.nextOut = clock + this.doors.range(PUBLIC_TRAFFIC.gap[0], PUBLIC_TRAFFIC.gap[1]);
    }

    const world: GuestWorld = {
      zones: input.zones, rng: input.rng, shiftClock: clock, liftRunning: input.liftRunning, network: input.network,
    };
    for (const g of guests) stepGuest(g, this.brains[g.id], world, dt);
  }

  /** One rider at a time, in roster order, out of the lodge door and across to the chair. */
  private release(guests: GuestState[], clock: number): void {
    const g = this.roster[guests.length];
    const b = this.brains[g.id];
    g.pos = lodgeDoor(g.id);
    g.facing = normalize(sub(LIFTS['summit-express'].base, g.pos));
    g.state = 'waiting';
    b.stage = 'lift';
    b.liftId = 'summit-express';
    b.line = null;
    b.arrival = null;
    b.boardAt = clock;
    guests.push(g);
  }
}
