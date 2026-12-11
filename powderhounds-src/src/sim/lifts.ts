import { add, dist, normalize, pointAlong, pointInPolygon, polylineLength, scale, sub } from './geometry';
import type { Vec } from './geometry';
import { elevation } from './relief';
import { ITINERARIES, LANDMARKS, LIFT, LIFT_TOWERS, walkable, zoneAt, ZONES } from './resort';
import type { ManagedZoneId, ZoneId } from './resort';
import type { DebrisField, ZoneState } from './types';

export type LiftId = 'summit-express' | 'kestrel-tow' | 'boulder-tow';
export type LiftStatus = 'closed' | 'ready' | 'running' | 'closing' | 'suspended' | 'out-of-service';
export type LiftRider = 'lead' | `tour:${number}` | `patrol:${number}`;

export interface LiftDefinition {
  id: LiftId;
  name: string;
  kind: 'chair' | 'tow';
  base: Vec;
  top: Vec;
  path: readonly Vec[];
  supports: readonly Vec[];
  profile: readonly { distance: number; elevation: number }[];
  length: number;
  capacity: number;
  speed: number;
  interval: number;
  duration: number;
  requiredZones: readonly ManagedZoneId[];
}

function define(id: LiftId, name: string, kind: LiftDefinition['kind'], path: readonly Vec[], supports: readonly Vec[], speed: number, interval: number, capacity: number, requiredZones: readonly ManagedZoneId[]): LiftDefinition {
  const length = polylineLength(path);
  const count = Math.ceil(length / 10);
  const profile = Array.from({ length: count + 1 }, (_, i) => {
    const distance = length * i / count;
    const p = pointAlong(path, distance);
    return { distance, elevation: elevation(p.x, p.y) };
  });
  const poles = kind === 'chair' ? supports : path.slice(1).flatMap((p, i) => {
    const a = path[i];
    const span = dist(a, p);
    const bays = Math.ceil(span / 125);
    return Array.from({ length: bays - (i === path.length - 2 ? 1 : 0) }, (_, n) => pointAlong([a, p], span * (n + 1) / bays));
  });
  return { id, name, kind, base: path[0], top: path[path.length - 1], path, supports: poles, profile, length, speed, interval, capacity, duration: length / speed, requiredZones };
}

/** Separate additions to the authored resort: the original corridor and landmarks remain authoritative. */
export const LIFTS: Record<LiftId, LiftDefinition> = {
  'summit-express': define('summit-express', 'Summit Express', 'chair', [LIFT.base, LIFT.top], LIFT_TOWERS.map((tower) => tower.pos), 200, 3.5, 4, []),
  'kestrel-tow': define('kestrel-tow', 'Kestrel Tow', 'tow', [{ x: 1985, y: 830 }, { x: 2050, y: 640 }, LANDMARKS['kestrel-notch'].pos], [], 82, 1.3, 1, ['kestrel-chutes']),
  'boulder-tow': define('boulder-tow', 'Boulder Tow', 'tow', [{ x: 1700, y: 800 }, { x: 1560, y: 620 }, LANDMARKS['bowl-shoulder'].pos], [], 82, 1.3, 1, ['north-bowl']),
};
export const LIFT_IDS = Object.keys(LIFTS) as LiftId[];
export const BOARD_RANGE = 70;

/** Authorized public descents, shared by operations, AI and guided route selection. */
export const LIFT_EXITS: Record<LiftId, readonly Vec[]> = {
  'summit-express': [LIFT.top, ...ITINERARIES[0].approach.slice(1)],
  'kestrel-tow': [LIFTS['kestrel-tow'].top, { x: 2300, y: 645 }, { x: 2450, y: 790 }, ...ITINERARIES.find((it) => it.id === 'kestrel-chutes')!.descent.slice(2)],
  'boulder-tow': [LIFTS['boulder-tow'].top, ...ITINERARIES.find((it) => it.id === 'north-bowl')!.descent.slice(1)],
};

export const LIFT_ACCESS: Record<LiftId, readonly Vec[]> = {
  'summit-express': [LIFT.base],
  'kestrel-tow': [LIFT.top, LIFTS['kestrel-tow'].base],
  'boulder-tow': [LIFT.top, LIFTS['boulder-tow'].base],
};

function corridorSamples(lift: LiftDefinition): Vec[] {
  const samples: Vec[] = [];
  for (const path of [LIFT_ACCESS[lift.id], lift.path, LIFT_EXITS[lift.id]]) {
    const length = polylineLength(path);
    for (let d = 0; d <= length + 8; d += 8) {
      samples.push(pointAlong(path, Math.min(d, length)));
    }
  }
  return samples;
}

const SAMPLES = Object.fromEntries(LIFT_IDS.map((id): [LiftId, readonly Vec[]] => [id, corridorSamples(LIFTS[id])])) as Record<LiftId, readonly Vec[]>;
const TERRAIN = Object.fromEntries(LIFT_IDS.map((id): [LiftId, readonly ZoneId[]] => [
  id, (Object.keys(ZONES) as ZoneId[]).filter((z) => LIFTS[id].requiredZones.some((required) => required === z)
    || SAMPLES[id].some((p) => pointInPolygon(p, ZONES[z].polygon))),
])) as Record<LiftId, readonly ZoneId[]>;

export function liftTerrainIssue(id: LiftId, zones: Record<ZoneId, ZoneState>, authorized?: ReadonlySet<ManagedZoneId>, debris?: readonly DebrisField[]): string | null {
  for (const zoneId of TERRAIN[id]) {
    if (ZONES[zoneId].kind === 'boundary') return `${ZONES[zoneId].name} is out of bounds`;
    if (authorized && !authorized.has(zoneId as ManagedZoneId)) return `${ZONES[zoneId].name} is not authorized for this party`;
    if (zones[zoneId].status !== 'open') return `${ZONES[zoneId].name} ${zones[zoneId].status === 'needs-recheck' ? 'needs recheck' : 'is not open'}`;
  }
  if (debris?.some((d) => d.coverage > 0.5 && SAMPLES[id].some((p) => pointInPolygon(p, d.polygon)))) return 'Lift access or exit crosses debris';
  return null;
}

export interface LiftPassenger {
  rider: LiftRider;
  slot: number;
  elapsed: number;
  returning: boolean;
}

export interface LiftOperation {
  status: LiftStatus;
  reason: string;
  queue: LiftRider[];
  passengers: LiftPassenger[];
  departureIn: number;
}
export type LiftOperations = Record<LiftId, LiftOperation>;

export type LiftEvent = {
  kind: 'lift';
  cue: 'boarded' | 'approaching' | 'unloaded' | 'queue-cleared' | 'cancelled';
  liftId: LiftId;
  rider: LiftRider;
  pos: Vec;
};

export function liftAccepting(op: LiftOperation): boolean {
  return op.status === 'ready' || op.status === 'running';
}

/**
 * A lift's state in a word or two, as the maps, the legend and the field view name it: Operating while it is taking
 * riders, and otherwise what has stopped it. The same rules decide it as decide boarding: this only words them.
 */
export function liftStatusWord(op: LiftOperation): string {
  if (liftAccepting(op)) return 'Operating';
  switch (op.status) {
    case 'closing': return 'Closing';
    case 'suspended': return 'On hold';
    case 'out-of-service': return 'Out of service';
    default: return 'Closed';
  }
}

/** Stations and all riders share the same world path. Chair seats are offset across the cable. */
export function liftPosition(lift: LiftDefinition, elapsed: number, slot = 0): Vec {
  const pos = pointAlong(lift.path, Math.max(0, Math.min(lift.length, elapsed * lift.speed)));
  if (lift.kind === 'tow') return pos;
  const f = normalize(sub(lift.top, lift.base));
  return add(pos, scale({ x: -f.y, y: f.x }, (slot - (lift.capacity - 1) / 2) * 9));
}

export function unloadPosition(lift: LiftDefinition, slot: number, terminal = lift.top): Vec {
  const f = normalize(sub(lift.top, lift.base));
  const pos = add(terminal, scale({ x: -f.y, y: f.x }, (slot - (lift.capacity - 1) / 2) * 18));
  return walkable(pos) && zoneAt(pos) === zoneAt(terminal) ? pos : { ...terminal };
}

export interface LiftPermission {
  status: 'closed' | 'suspended' | 'out-of-service';
  reason: string;
  /** If the upper terminal is not safe, recover the line to its lower terminal. */
  returnToBase?: boolean;
}

export function findLiftRider(operations: LiftOperations, rider: LiftRider): { id: LiftId; passenger: LiftPassenger | null } | null {
  for (const id of LIFT_IDS) {
    const op = operations[id];
    const passenger = op.passengers.find((p) => p.rider === rider);
    if (passenger || op.queue.includes(rider)) return { id, passenger: passenger ?? null };
  }
  return null;
}

/** Simulation-owned; no rendering, actor references, wall clock or random input. */
export class LiftNetwork {
  readonly operations = Object.fromEntries(LIFT_IDS.map((id): [LiftId, LiftOperation] => [id, {
    status: 'closed', reason: 'Not operating', queue: [], passengers: [], departureIn: 0,
  }])) as LiftOperations;

  locate(rider: LiftRider): { id: LiftId; passenger: LiftPassenger | null } | null {
    return findLiftRider(this.operations, rider);
  }

  join(id: LiftId, rider: LiftRider): boolean {
    const op = this.operations[id];
    if (!liftAccepting(op) || this.locate(rider)) return false;
    op.queue.push(rider);
    return true;
  }

  cancel(rider: LiftRider): boolean {
    const location = this.locate(rider);
    if (!location || location.passenger) return false;
    const queue = this.operations[location.id].queue;
    queue.splice(queue.indexOf(rider), 1);
    return true;
  }

  step(dt: number, permission: (id: LiftId) => LiftPermission | null, emit: (event: LiftEvent) => void, ready: (id: LiftId, rider: LiftRider) => boolean = () => true): void {
    for (const id of LIFT_IDS) {
      const lift = LIFTS[id];
      const op = this.operations[id];
      const stop = permission(id);
      op.reason = stop?.reason ?? '';
      op.departureIn = Math.max(0, op.departureIn - dt);
      if (stop) {
        const displaced = op.queue.splice(0);
        for (const rider of displaced) emit({ kind: 'lift', cue: 'queue-cleared', liftId: id, rider, pos: lift.base });
      }

      for (let i = op.passengers.length - 1; i >= 0; i--) {
        const p = op.passengers[i];
        const previous = p.elapsed;
        p.returning ||= !!stop?.returnToBase;
        p.elapsed = p.returning ? Math.max(0, previous - dt) : Math.min(lift.duration, previous + dt);
        const done = p.returning ? p.elapsed === 0 : p.elapsed === lift.duration;
        if (done) {
          op.passengers.splice(i, 1);
          emit({ kind: 'lift', cue: 'unloaded', liftId: id, rider: p.rider, pos: unloadPosition(lift, p.slot, p.returning ? lift.base : lift.top) });
        } else if (!p.returning && previous < lift.duration - 1.5 && p.elapsed >= lift.duration - 1.5) {
          emit({ kind: 'lift', cue: 'approaching', liftId: id, rider: p.rider, pos: liftPosition(lift, p.elapsed, p.slot) });
        }
      }

      const boarding = stop || op.departureIn > 0 || op.passengers.some((p) => p.returning)
        ? [] : op.queue.filter((rider) => ready(id, rider)).slice(0, lift.capacity);
      if (boarding.length) {
        op.departureIn = lift.interval;
        for (const [slot, rider] of boarding.entries()) {
          op.queue.splice(op.queue.indexOf(rider), 1);
          op.passengers.push({ rider, slot, elapsed: 0, returning: false });
          emit({ kind: 'lift', cue: 'boarded', liftId: id, rider, pos: liftPosition(lift, 0, slot) });
        }
      }
      op.status = stop ? (op.passengers.length > 0 ? 'closing' : stop.status)
        : op.passengers.some((p) => p.returning) ? 'closing' : op.passengers.length > 0 ? 'running' : 'ready';
    }
  }
}
