// Guests: skiers and snowboarders who ride the chair and choose a way down. They
// respect closures, which is what makes a closure matter: a guest in a zone
// blocks control work there, and an open zone that slides can catch them.
//
// Each rider follows the centre line of a run and links turns across it. The
// room for those turns is measured from the resort itself (route corridors,
// zone outlines, rock, buildings and the cleared lanes through the glades), so
// a carve never leaves the run, enters terrain the centre line is not in, or
// passes through timber.

import type { Vec } from './geometry';
import { add, clamp, dist, normalize, pointAlong, pointInPolygon, polylineLength, roundCorners, scale, smoothstep, sub } from './geometry';
import { liftAccepting, liftPosition, LIFT_ACCESS, LIFT_EXITS, LIFTS } from './lifts';
import type { LiftEvent, LiftId, LiftNetwork, LiftRider } from './lifts';
import type { Itinerary, ManagedZoneId, ZoneId } from './resort';
import { ITINERARIES, NODES, ZONES, inBuilding, inRock, openSnow, walkable, zoneAt } from './resort';
import type { Rng } from './rng';
import type { GuestState, RiderKind, ZoneState } from './types';

export const GUEST_COUNT = 12;
/** How fast someone shuffles through a lift line or across the base on their skis or board. */
export const QUEUE_SPEED = 70;
const FIRST_CHAIR_DELAY = 4;
const CHAIR_SPACING = 3.5;
const WEIGHTS: Record<Itinerary['id'], number> = { homeward: 0.25, 'north-bowl': 0.3, 'kestrel-chutes': 0.25, 'spruce-glades': 0.2 };

/** Both kinds are on the hill every shift, mixed through the lift queue. */
const KINDS: readonly RiderKind[] = ['ski', 'board', 'ski', 'board', 'board', 'ski', 'ski', 'board', 'ski', 'board', 'board', 'ski'];

/**
 * How each kind turns. Skiers make tighter, quicker turns; snowboarders link
 * wider heel-to-toe carves. Lengths are metres along the run for one full S.
 */
export const CARVE = {
  ski: { wavelength: [235, 300], amplitude: [28, 40] },
  board: { wavelength: [370, 470], amplitude: [50, 66] },
  /** Riders keep this far from timber, rock and the edge of the run. */
  clearance: 30,
  /** The widest a line may swing from the centre of a run, however open the terrain. */
  maxHalfWidth: 84,
  /** Turns ease in and out over this distance at each end of a line, so joins are seamless. */
  taper: 90,
  /** Fraction of full lean at which the new edge bites and throws snow. */
  biteAt: 0.34,
  /** Radians per second a rider can swing their heading. Nobody turns on the spot. */
  turnRate: 5.5,
  /** Share of a bend's radius a rider may swing wide of the centre line, so a turn never whips round a corner. */
  bendShare: 0.3,
} as const;

/** Metres between the points of a rider's line. The last point closes the line and may sit nearer. */
export const LINE_SAMPLE = 10;
const SAMPLE = LINE_SAMPLE;

/** A run's centre line, resampled, with the room for turns on either side of it. */
export interface RiderLine {
  points: Vec[];
  tangents: Vec[];
  /** Room toward the rider's left and right, in metres, already net of clearance. */
  left: number[];
  right: number[];
  length: number;
}

export interface GuestBrain {
  line: RiderLine | null;
  travelled: number;
  speed: number;
  itinerary: Itinerary;
  stage: 'lift' | 'approach' | 'descent' | 'bypass' | 'tow-access' | 'tow-return';
  liftId: LiftId;
  arrival: LiftId | null;
  laps: number;
  boardAt: number;
  shakenFor: number;
  /** Where in the S the rider is. One full turn pair per 2π. */
  phase: number;
  wavelength: number;
  amplitude: number;
  /** Which side of the run this rider favours, -1..1. */
  bias: number;
  /** Where the rider actually was when they picked up this line, relative to its start. Eased out over the first turn. */
  join: Vec;
  /** Metres held off their own line to pass someone standing in it, positive toward the rider's right. Never beyond the room for turns. */
  dodge?: number;
}

function queueSpot(id: number): Vec {
  const base = NODES['lift-base'];
  return { x: base.x - 46 + (id % 4) * 30, y: base.y + 34 + Math.floor(id / 4) * 26 };
}

function nearRock(p: Vec, margin: number): boolean {
  return inRock(p) || inRock({ x: p.x + margin, y: p.y }) || inRock({ x: p.x - margin, y: p.y }) || inRock({ x: p.x, y: p.y + margin }) || inRock({ x: p.x, y: p.y - margin });
}

/** Whether a rider on a line through `zoneId` (or through no zone) may put a turn here. */
export function rideable(p: Vec, zoneId: ZoneId | null): boolean {
  if (!walkable(p) || inBuilding(p, CARVE.clearance) || nearRock(p, CARVE.clearance)) return false;
  if ((zoneAt(p)?.id ?? null) !== zoneId) return false;
  return openSnow(p, CARVE.clearance);
}

/** The room for turns may only open or close this many metres per sample, so a line narrows ahead of a pinch and never jumps. */
const ROOM_GRADE = 3;

function settle(values: number[]): number[] {
  const out = [...values];
  for (let i = 1; i < out.length; i++) out[i] = Math.min(out[i], out[i - 1] + ROOM_GRADE);
  for (let i = out.length - 2; i >= 0; i--) out[i] = Math.min(out[i], out[i + 1] + ROOM_GRADE);
  return out;
}

export function buildRiderLine(path: readonly Vec[]): RiderLine {
  const rounded = roundCorners(path, 70, 6);
  const length = polylineLength(rounded);
  const points: Vec[] = [];
  for (let s = 0; s < length; s += SAMPLE) points.push(pointAlong(rounded, s));
  points.push({ ...rounded[rounded.length - 1] });
  const tangents = points.map((_, i) => normalize(sub(points[Math.min(points.length - 1, i + 1)], points[Math.max(0, i - 1)])));

  const left: number[] = [];
  const right: number[] = [];
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    const zoneId = zoneAt(p)?.id ?? null;
    const normal = { x: -tangents[i].y, y: tangents[i].x };
    const room = (side: number): number => {
      if (!rideable(p, zoneId)) return 0;
      let reach = 0;
      for (let d = 6; d <= CARVE.maxHalfWidth; d += 6) {
        if (!rideable(add(p, scale(normal, side * d)), zoneId)) break;
        reach = d;
      }
      return reach;
    };
    // On a bend the outside of a swing covers more ground than the centre line, so tight corners get narrow turns.
    const a = tangents[Math.max(0, i - 1)];
    const b = tangents[Math.min(points.length - 1, i + 1)];
    const bend = Math.acos(clamp(a.x * b.x + a.y * b.y, -1, 1)) / (2 * SAMPLE);
    const widest = bend > 1e-4 ? CARVE.bendShare / bend : CARVE.maxHalfWidth;
    right.push(Math.min(room(1), widest));
    left.push(Math.min(room(-1), widest));
  }
  return { points, tangents, left: settle(left), right: settle(right), length };
}

/**
 * A closed gate turns a rider back the way they came. Rather than spin on the
 * spot they hook round beside the rope, on whichever side is open and outside the zone.
 */
function withHook(approach: readonly Vec[], onward: readonly Vec[]): readonly Vec[] {
  if (approach.length < 2 || onward.length < 2) return onward;
  const gate = onward[0];
  const incoming = normalize(sub(approach[approach.length - 1], approach[approach.length - 2]));
  const outgoing = normalize(sub(onward[1], gate));
  if (incoming.x * outgoing.x + incoming.y * outgoing.y > -0.1) return onward;
  const side = { x: -incoming.y, y: incoming.x };
  // As wide a turn as the cleared snow at the gate allows; a narrow spur gets a tight one.
  for (const reach of [40, 28, 18]) {
    for (const sign of [1, -1]) {
      const p = add(add(gate, scale(side, sign * reach)), scale(incoming, 6));
      if (walkable(p) && !inBuilding(p, 20) && zoneAt(p) === null && openSnow(p, 14)) return [gate, p, ...onward.slice(1)];
    }
  }
  return onward;
}

const lines = new Map<string, RiderLine>();

/** The line a rider follows for one stage of a lap. Built once per run and shared by every rider and every shift. */
export function riderLine(itinerary: Itinerary, stage: 'approach' | 'descent' | 'bypass'): RiderLine {
  const key = `${itinerary.id}/${stage}`;
  let line = lines.get(key);
  if (!line) {
    const path = stage === 'bypass' ? withHook(itinerary.approach, itinerary.bypass) : itinerary[stage];
    line = buildRiderLine(path);
    lines.set(key, line);
  }
  return line;
}

interface LineSample {
  point: Vec;
  tangent: Vec;
  left: number;
  right: number;
}

function sampleLine(line: RiderLine, travelled: number): LineSample {
  const last = line.points.length - 1;
  const at = clamp(travelled / SAMPLE, 0, last);
  const i = Math.min(last - 1, Math.floor(at));
  const t = at - i;
  // The final sample closes the line and may sit closer than a full step.
  const j = i + 1;
  const mix = (a: number, b: number): number => a + (b - a) * t;
  return {
    point: { x: mix(line.points[i].x, line.points[j].x), y: mix(line.points[i].y, line.points[j].y) },
    tangent: normalize({ x: mix(line.tangents[i].x, line.tangents[j].x), y: mix(line.tangents[i].y, line.tangents[j].y) }),
    left: mix(line.left[i], line.left[j]),
    right: mix(line.right[i], line.right[j]),
  };
}

export function createGuests(rng: Rng, riders: Rng): { guests: GuestState[]; brains: GuestBrain[] } {
  const guests: GuestState[] = [];
  const brains: GuestBrain[] = [];
  for (let i = 0; i < GUEST_COUNT; i++) {
    const kind = KINDS[i % KINDS.length];
    const style = CARVE[kind];
    guests.push({ id: i, pos: queueSpot(i), state: 'waiting', variant: i % 5, facing: { x: 0, y: -1 }, kind, lean: 0, carve: 0, edge: 0 });
    brains.push({
      line: null,
      travelled: 0,
      speed: rng.range(150, 190),
      itinerary: ITINERARIES[0],
      stage: 'lift',
      liftId: 'summit-express',
      arrival: null,
      laps: 0,
      boardAt: FIRST_CHAIR_DELAY + i * CHAIR_SPACING,
      shakenFor: 0,
      join: { x: 0, y: 0 },
      phase: riders.range(0, Math.PI * 2),
      wavelength: riders.range(style.wavelength[0], style.wavelength[1]),
      amplitude: riders.range(style.amplitude[0], style.amplitude[1]),
      bias: riders.range(-0.45, 0.45),
    });
  }
  return { guests, brains };
}

function chooseItinerary(rng: Rng, zones: Record<ZoneId, ZoneState>, liftRunning: boolean, offered?: GuestWorld['offered']): Itinerary {
  const options = ITINERARIES.filter((it) => it.zoneId === null || (liftRunning && zones[it.zoneId].status === 'open' && (offered?.(it) ?? true)));
  const total = options.reduce((sum, it) => sum + WEIGHTS[it.id], 0);
  let roll = rng.next() * total;
  for (const it of options) {
    roll -= WEIGHTS[it.id];
    if (roll <= 0) return it;
  }
  return options[0];
}

/** Swing a heading toward where the rider is actually going, no faster than a body can turn. */
export function turnToward(facing: Vec, wanted: Vec, maxRadians: number): Vec {
  const from = Math.atan2(facing.y, facing.x);
  let delta = Math.atan2(wanted.y, wanted.x) - from;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  const angle = from + clamp(delta, -maxRadians, maxRadians);
  return { x: Math.cos(angle), y: Math.sin(angle) };
}

function ride(g: GuestState, b: GuestBrain, line: RiderLine, dt: number): void {
  // Quickest through the edge change, when the board or skis run flat; slowest at the apex of the turn.
  const ramp = b.stage === 'approach' || b.stage === 'tow-access' || b.stage === 'tow-return'
    ? 0.64 + 0.36 * smoothstep(0, 150, b.travelled) : 1;
  const pace = b.speed * ramp * (1 + 0.1 * Math.cos(2 * b.phase));
  const wasEngaged = Math.abs(Math.sin(b.phase)) >= CARVE.biteAt;
  b.travelled += pace * dt;
  b.phase += (Math.PI * 2 * pace * dt) / b.wavelength;

  const at = sampleLine(line, b.travelled);
  const room = Math.min(at.left, at.right);
  const ease = smoothstep(0, CARVE.taper, b.travelled) * smoothstep(0, CARVE.taper, line.length - b.travelled);
  const centre = b.bias * Math.max(0, room - 14);
  const swing = Math.max(0, Math.min(b.amplitude, room - Math.abs(centre)));
  const wave = Math.sin(b.phase);
  const own = (centre + swing * wave) * ease;
  const offset = b.dodge ? clamp(own + b.dodge, Math.min(own, -at.left), Math.max(own, at.right)) : own;

  const before = g.pos;
  const joining = 1 - smoothstep(0, Math.min(line.length, Math.max(CARVE.taper, Math.hypot(b.join.x, b.join.y) * 3)), b.travelled);
  g.pos = add(add(at.point, scale({ x: -at.tangent.y, y: at.tangent.x }, offset)), scale(b.join, joining));
  if (dist(before, g.pos) > 0.01) g.facing = turnToward(g.facing, sub(g.pos, before), CARVE.turnRate * dt);

  // A rider at the outside of a turn is curving back toward the centre, so the lean is opposite the offset.
  g.carve = clamp(swing / (b.amplitude * 0.6), 0, 1) * ease;
  g.lean = -wave * g.carve;
  if (!wasEngaged && Math.abs(wave) >= CARVE.biteAt && g.carve > 0.35) g.edge++;
}

/** What one rider is told about the mountain for a step. */
export interface GuestWorld {
  zones: Record<ZoneId, ZoneState>;
  rng: Rng;
  shiftClock: number;
  liftRunning: boolean;
  network: LiftNetwork;
  /** Whether a line through open terrain is on offer just now. An alpine line on a wind hold is not. Absent, every open line is. */
  offered?: (itinerary: Itinerary) => boolean;
}

/** One rider, one step. Nothing here reads or moves any other rider. */
export function stepGuest(g: GuestState, b: GuestBrain, world: GuestWorld, dt: number): void {
  const { zones, rng, shiftClock, liftRunning, network } = world;
  const rider = patrolRider(g.id);
  const op = network.operations[b.liftId];
  if (b.arrival) {
    const arrived = b.arrival;
    b.arrival = null;
    if (arrived !== 'summit-express') {
      enterLine(g, b, 'descent', towLine(arrived, 'exit'));
      return;
    }
    b.laps++;
    // Only a few riders on each lap take a side trip; keep the original variety of runs and patrol traffic.
    const tow = (g.id + b.laps * 2) % 12;
    const next = tow < 4 ? (tow % 2 === 0 ? 'kestrel-tow' : 'boulder-tow') : null;
    if (next && liftAccepting(network.operations[next])) {
      b.liftId = next;
      enterLine(g, b, 'tow-access', towLine(next, 'access'));
    } else {
      b.itinerary = chooseItinerary(rng, zones, liftRunning, world.offered);
      enterLine(g, b, 'approach', riderLine(b.itinerary, 'approach'));
    }
    if (b.line) g.facing = { ...b.line.tangents[0] };
    return;
  }

  if (g.state === 'lift') {
    const p = network.locate(rider)?.passenger;
    if (p) {
      const next = liftPosition(LIFTS[b.liftId], p.elapsed, p.slot);
      if (dist(g.pos, next) > 0.001) g.facing = normalize(sub(next, g.pos));
      g.pos = next;
    }
    return;
  }

  if (g.state === 'waiting' || g.state === 'held') {
    g.lean = 0;
    g.carve = 0;
    const accepting = liftRunning && liftAccepting(op);
    if (!accepting && b.liftId !== 'summit-express') {
      enterLine(g, b, 'tow-return', towLine(b.liftId, 'return'));
      return;
    }
    g.state = accepting ? 'waiting' : 'held';
    if (accepting && shiftClock >= b.boardAt && !network.locate(rider)) network.join(b.liftId, rider);
    const queueIndex = op.queue.indexOf(rider);
    const base = LIFTS[b.liftId].base;
    const staging = b.liftId === 'summit-express' ? queueSpot(g.id)
      : add(base, scale(normalize(sub(LIFTS['summit-express'].top, base)), Math.min(42, 12 * (1 + queueIndex))));
    const capacity = LIFTS[b.liftId].capacity;
    const spot = queueIndex >= 0 && queueIndex < capacity
      ? add(base, { x: (queueIndex - (capacity - 1) / 2) * 6, y: 0 }) : staging;
    const gap = dist(g.pos, spot);
    if (gap <= QUEUE_SPEED * dt) g.pos = spot;
    else {
      const toward = normalize(sub(spot, g.pos));
      g.facing = turnToward(g.facing, toward, CARVE.turnRate * dt);
      g.pos = add(g.pos, scale(toward, QUEUE_SPEED * dt));
    }
    return;
  }

  if (g.state === 'shaken') {
    g.lean = 0;
    g.carve = 0;
    b.shakenFor -= dt;
    if (b.shakenFor <= 0) g.state = 'skiing';
    return;
  }

  if (!b.line) return;
  ride(g, b, b.line, dt);
  if (b.travelled < b.line.length) return;

  if (b.stage === 'tow-access') {
    standInQueue(g, b, b.liftId, shiftClock + 0.35 + (g.id % 3) * 0.35);
  } else if (b.stage === 'approach' && b.itinerary.zoneId) {
    // The gate decision: a rope across the gate sends them round.
    const open = zones[b.itinerary.zoneId].status === 'open' && (world.offered?.(b.itinerary) ?? true);
    const stage = open ? 'descent' : 'bypass';
    enterLine(g, b, stage, riderLine(b.itinerary, stage));
  } else {
    standInQueue(g, b, 'summit-express', shiftClock + 1.5 + (g.id % 4) * 0.8);
  }
}

export function stepGuests(
  guests: GuestState[],
  brains: GuestBrain[],
  zones: Record<ZoneId, ZoneState>,
  rng: Rng,
  shiftClock: number,
  liftRunning: boolean,
  network: LiftNetwork,
  dt: number,
): void {
  const world: GuestWorld = { zones, rng, shiftClock, liftRunning, network };
  for (let i = 0; i < guests.length; i++) stepGuest(guests[i], brains[i], world, dt);
}

export function patrolRider(id: number): LiftRider {
  return `patrol:${id}`;
}

function enterLine(g: GuestState, b: GuestBrain, stage: GuestBrain['stage'], line: RiderLine): void {
  b.stage = stage;
  b.line = line;
  b.travelled = 0;
  b.join = sub(g.pos, line.points[0]);
  g.state = 'skiing';
}

function standInQueue(g: GuestState, b: GuestBrain, id: LiftId, boardAt: number): void {
  g.state = 'waiting';
  g.lean = 0;
  g.carve = 0;
  b.stage = 'lift';
  b.line = null;
  b.liftId = id;
  b.boardAt = boardAt;
}

function towLine(id: LiftId, kind: 'exit' | 'access' | 'return'): RiderLine {
  const key = `${id}/${kind}`;
  let line = lines.get(key);
  if (!line) {
    const path = kind === 'exit' ? LIFT_EXITS[id] : kind === 'access' ? LIFT_ACCESS[id]
      : [...[...LIFT_ACCESS[id]].reverse(), ...LIFT_EXITS['summit-express'].slice(1)];
    line = buildRiderLine(path);
    lines.set(key, line);
  }
  return line;
}

export function patrolLiftEvent(g: GuestState, b: GuestBrain, event: LiftEvent): void {
  if (event.cue === 'boarded') {
    g.state = 'lift';
    g.pos = { ...event.pos };
  } else if (event.cue === 'unloaded') {
    g.pos = { ...event.pos };
    if (dist(g.pos, LIFTS[event.liftId].base) < 70) g.state = 'held';
    else b.arrival = event.liftId;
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
