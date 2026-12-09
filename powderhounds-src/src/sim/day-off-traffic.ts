// The public on a day off. First chair and first tracks are the Lead's alone; after that descent the resort opens
// and riders come out of the Base Lodge a few at a time.
//
// Riders use only what the patrol shifts' riders use: the lift network, the itineraries and the gate decisions in
// guests.ts. This module decides who is on the mountain, how fast they come up behind someone, which open lines are
// on offer, and who stands still or steps aside while a rescue is working. It never draws a line of its own.

import { buildingPlan, entranceApron } from './buildings';
import type { Vec } from './geometry';
import { add, closestPointOnPolyline, dist, lerp, normalize, scale, smoothstep, sub } from './geometry';
import { CARVE, GUEST_COUNT, LINE_SAMPLE, QUEUE_SPEED, patrolRider, riderLine, stepGuest, turnToward } from './guests';
import type { GuestBrain, GuestWorld } from './guests';
import { LIFT_IDS, LIFTS, liftAccepting } from './lifts';
import type { LiftNetwork } from './lifts';
import { NODES, inBuilding, openSnow, walkable, zoneAt } from './resort';
import type { Itinerary, ZoneId } from './resort';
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
  /** Visibility at and above which the whole crowd is out, and at and below which only `stormCrowd` of it is. */
  clearVisibility: 0.85,
  stormVisibility: 0.5,
  stormCrowd: 4,
  /** A rider's pace in the poorest visibility, as a share of their own. */
  stormPace: 0.7,
  /** Nobody steps out of the lodge within this far of someone already standing at the door. */
  doorRoom: 12,
} as const;

/** How a rider comes up behind someone: easing off from `reach` metres, down to `floor` of their pace at `close`. */
export const SPACING = {
  reach: 38,
  close: 12,
  floor: 0.3,
  /** Cosine of the half angle ahead that counts as in the way. Someone alongside is not. */
  cone: 0.5,
  /** Someone standing in a rider's line within `look` metres is passed `pass` metres to one side, where the run has the room. */
  look: 240,
  pass: 20,
  /** People standing within this far of each other along a line are passed in one move. */
  together: 60,
  /** Metres a second a rider moves across the run to do it, and back afterwards. */
  across: 70,
} as const;

/** How much room the public gives a rescue, in metres, and how it starts again afterwards. */
export const KEEP_CLEAR = {
  site: 150,
  /** Either side of a way rescuers are using, and round a rescuer wherever they are. */
  corridor: 55,
  responder: 55,
  /** Round the Base Aid Station's receiving door, where every casualty is handed over. */
  aid: 110,
  /** A step is checked this often along its length, so nobody skips across a narrow corridor. */
  sample: 6,
  /** Riders stopped on the hill stand at least this far apart. */
  standoff: 16,
  /** Seconds between one stopped rider setting off again and the next. */
  restart: 2.5,
  /** Seconds between riders rejoining the lift line once loading resumes. */
  reload: 3.5,
} as const;

/** Rescue work in progress that the public has to keep clear of. Read afresh every step, so it can move. */
export interface TrafficClearance {
  /** Where the casualty is now. */
  site: Vec;
  /** The ways rescuers are using, in and out: whatever is still to be travelled. */
  routes?: readonly (readonly Vec[])[];
  /** Where rescuers and their machines are now. */
  responders?: readonly Vec[];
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

export interface TrafficReport {
  /** How many riders the mountain takes just now: the Lead's runs and the weather. */
  bound: number;
  /** Riders out of the lodge: in line, on a lift or on a run. */
  out: number;
  /** Riders who have gone in out of the weather. */
  inside: number;
  /** Riders stopped on the hill for a rescue, or waiting their turn to set off again after one. */
  standing: number;
  /** Riders on the snow inside the room a rescue asked for. */
  inKeepClear: number;
}

const LODGE = buildingPlan('base-lodge');
const LODGE_DOOR = entranceApron(LODGE, LODGE.entrances[0]);
const DOOR_SPOTS = 6;

/** Where riders step out of the Base Lodge: the slope-side door, three abreast and two deep. */
export function lodgeDoor(spot: number): Vec {
  const n = ((spot % DOOR_SPOTS) + DOOR_SPOTS) % DOOR_SPOTS;
  return { x: LODGE_DOOR.x + ((n % 3) - 1) * 16, y: LODGE_DOOR.y - Math.floor(n / 3) * 14 };
}

/** How many riders the mountain takes after this many of the Lead's runs. */
export function trafficBound(runs: number): number {
  return Math.min(PUBLIC_TRAFFIC.max, PUBLIC_TRAFFIC.opening + PUBLIC_TRAFFIC.perRun * runs);
}

function clearing(weather: Weather): number {
  return smoothstep(PUBLIC_TRAFFIC.stormVisibility, PUBLIC_TRAFFIC.clearVisibility, weather.visibility);
}

/** How many riders stay out in this weather. The rest go in until it lifts. */
export function weatherCrowd(weather: Weather): number {
  return Math.round(PUBLIC_TRAFFIC.stormCrowd + (PUBLIC_TRAFFIC.max - PUBLIC_TRAFFIC.stormCrowd) * clearing(weather));
}

/** The share of their own pace riders keep in this weather. */
export function weatherPace(weather: Weather): number {
  return PUBLIC_TRAFFIC.stormPace + (1 - PUBLIC_TRAFFIC.stormPace) * clearing(weather);
}

/** Whether the surface lifts that serve a line's terrain are taking riders. A line no lift serves is not held with one. */
export function liftsServe(itinerary: Itinerary, network: LiftNetwork): boolean {
  const zone = itinerary.zoneId;
  return zone === null || LIFT_IDS.every((id) => !LIFTS[id].requiredZones.includes(zone) || liftAccepting(network.operations[id]));
}

/** The room a rescue has asked for: round the casualty, the rescuers and the Aid Station door, and along their ways. */
interface Keep {
  rounds: { at: Vec; radius: number }[];
  routes: readonly (readonly Vec[])[];
}

function keepOf(clearance: TrafficClearance): Keep {
  return {
    rounds: [
      { at: clearance.site, radius: KEEP_CLEAR.site },
      { at: NODES.aid, radius: KEEP_CLEAR.aid },
      ...(clearance.responders ?? []).map((at) => ({ at, radius: KEEP_CLEAR.responder })),
    ],
    routes: (clearance.routes ?? []).filter((route) => route.length > 0),
  };
}

/** The nearest thing a rescue wants room round, and how far outside that room `p` is. Negative inside it. */
function nearest(keep: Keep, p: Vec): { room: number; from: Vec } {
  let best = { room: Infinity, from: p };
  for (const round of keep.rounds) {
    const room = dist(p, round.at) - round.radius;
    if (room < best.room) best = { room, from: round.at };
  }
  for (const route of keep.routes) {
    const hit = closestPointOnPolyline(p, route);
    if (hit.distance - KEEP_CLEAR.corridor < best.room) best = { room: hit.distance - KEEP_CLEAR.corridor, from: hit.point };
  }
  return best;
}

/** Metres between `p` and the room a rescue has asked for. Negative inside it. */
export function clearanceRoom(clearance: TrafficClearance, p: Vec): number {
  return nearest(keepOf(clearance), p).room;
}

/** Whether a step from outside that room stays outside it. Checked along its length, so nobody skips across a corridor. */
function staysClear(keep: Keep, from: Vec, to: Vec): boolean {
  const steps = Math.max(1, Math.ceil(dist(from, to) / KEEP_CLEAR.sample));
  for (let i = 1; i <= steps; i++) if (nearest(keep, lerp(from, to, i / steps)).room < 0) return false;
  return true;
}

/** Someone a rider may come up behind. `facing` is null for the Lead and Moxie, who are given room whichever way they face. */
interface Body {
  id: number;
  pos: Vec;
  facing: Vec | null;
  standing: boolean;
}

type Whereabouts = 'out' | 'going-in' | 'inside';

export class PublicTraffic {
  private readonly doors: Rng;
  private nextOut = Infinity;
  private holding = false;
  private readonly where: Whereabouts[];
  /** Stopped on the hill for a rescue. `anchor` is the place on their line they stopped at. */
  private readonly standing: boolean[];
  private readonly anchor: (Vec | null)[];
  /** When the next stopped rider may set off again. */
  private nextStart = 0;
  private last: TrafficReport = { bound: 0, out: 0, inside: 0, standing: 0, inKeepClear: 0 };

  /** `roster` and `brains` are the riders every mission makes from its seed, index for index. */
  constructor(seed: string, private readonly roster: readonly GuestState[], private readonly brains: readonly GuestBrain[]) {
    this.doors = stream(seed, 'day-off-traffic');
    this.where = roster.map(() => 'out');
    this.standing = roster.map(() => false);
    this.anchor = roster.map(() => null);
  }

  get report(): TrafficReport {
    return this.last;
  }

  step(input: TrafficInput, dt: number): void {
    if (!input.firstTracksDone) return;
    const { clock, guests } = input;
    if (this.nextOut === Infinity) this.nextOut = clock + PUBLIC_TRAFFIC.opensAfter;
    const keep = input.clearance ? keepOf(input.clearance) : null;
    const bound = Math.min(trafficBound(input.runs), weatherCrowd(input.weather));
    if (keep) this.stopLoading(input);
    else {
      if (this.holding) this.restart(input);
      this.manageCrowd(input, bound);
    }
    this.holding = !!keep;

    const world: GuestWorld = {
      zones: input.zones, rng: input.rng, shiftClock: clock, network: input.network,
      liftRunning: input.liftRunning && !keep,
      offered: (itinerary) => liftsServe(itinerary, input.network)
        && (!keep || riderLine(itinerary, 'descent').points.every((p) => nearest(keep, p).room >= CARVE.maxHalfWidth)),
    };
    // Everyone is placed from where the others were at the start of the step, so the order riders move in changes nothing.
    const bodies = this.bodies(input);
    const pace = weatherPace(input.weather);
    for (const g of guests) {
      if (keep) this.stepClear(g, input, world, keep, bodies, pace, dt);
      else this.stepOpen(g, input, world, bodies, pace, dt);
    }

    const count = (test: (g: GuestState) => boolean): number => guests.reduce((n, g) => n + (test(g) ? 1 : 0), 0);
    this.last = {
      bound,
      out: count((g) => this.where[g.id] === 'out'),
      inside: count((g) => this.where[g.id] === 'inside'),
      standing: count((g) => this.standing[g.id]),
      inKeepClear: keep ? count((g) => this.where[g.id] !== 'inside' && !this.aboard(g, input) && nearest(keep, g.pos).room < 0) : 0,
    };
  }

  private aboard(g: GuestState, input: TrafficInput): boolean {
    return !!input.network.locate(patrolRider(g.id))?.passenger;
  }

  private bodies(input: TrafficInput): Body[] {
    const bodies: Body[] = [];
    for (const g of input.guests) {
      if (this.where[g.id] !== 'out' || (g.state !== 'skiing' && !this.standing[g.id])) continue;
      bodies.push({ id: g.id, pos: { ...g.pos }, facing: { ...g.facing }, standing: this.standing[g.id] });
    }
    if (!input.network.locate('lead')?.passenger) bodies.push({ id: -1, pos: { ...input.lead }, facing: null, standing: false });
    bodies.push({ id: -2, pos: { ...input.moxie }, facing: null, standing: false });
    return bodies;
  }

  /** The share of their pace a rider keeps with these people ahead: nobody rides through anybody from behind. */
  private spacing(g: GuestState, bodies: readonly Body[]): number {
    let pace = 1;
    for (const other of bodies) {
      if (other.id === g.id) continue;
      const gap = dist(g.pos, other.pos);
      if (gap >= SPACING.reach || gap < 1e-6) continue;
      const ahead = ((other.pos.x - g.pos.x) * g.facing.x + (other.pos.y - g.pos.y) * g.facing.y) / gap;
      if (ahead < SPACING.cone) continue;
      // Someone coming the other way on a two-way track is past in a moment; slowing for them only prolongs it.
      if (other.facing && !other.standing && other.facing.x * g.facing.x + other.facing.y * g.facing.y <= 0) continue;
      pace = Math.min(pace, SPACING.floor + (1 - SPACING.floor) * smoothstep(SPACING.close, SPACING.reach, gap));
    }
    return pace;
  }

  /**
   * How far off their own line a rider wants to be to pass whoever is standing in it: the Lead, Moxie, or a rider
   * stopped for a rescue. Their own turns are known all the way down the line, so the pass is planned where it happens.
   */
  private wayRound(b: GuestBrain, bodies: readonly Body[]): number {
    const line = b.line;
    if (!line) return 0;
    const last = line.points.length - 1;
    const reach = CARVE.maxHalfWidth + SPACING.pass;
    // Someone is in the way from when they come within the look-ahead until the rider is past them.
    const from = Math.max(0, Math.ceil((b.travelled - SPACING.pass) / LINE_SAMPLE));
    const to = Math.min(last, Math.floor((b.travelled + SPACING.look) / LINE_SAMPLE));
    // Searched wider than that, to tell someone abreast of the line there from someone further along it.
    const first = Math.max(0, from - Math.ceil(reach / LINE_SAMPLE));
    const end = Math.min(last, to + Math.ceil(reach / LINE_SAMPLE));
    const inWay: { at: number; lo: number; hi: number; least: number; most: number }[] = [];
    for (const other of bodies) {
      if (other.facing && !other.standing) continue;
      let i = -1;
      let gap = reach;
      for (let k = first; k <= end; k++) {
        const d = dist(other.pos, line.points[k]);
        if (d < gap) {
          gap = d;
          i = k;
        }
      }
      if (i < from || i > to) continue;
      const t = line.tangents[i];
      const side = (other.pos.x - line.points[i].x) * -t.y + (other.pos.y - line.points[i].y) * t.x;
      const at = Math.min(i * LINE_SAMPLE, line.length);
      const room = Math.min(line.left[i], line.right[i]);
      const centre = b.bias * Math.max(0, room - 14);
      const swing = Math.max(0, Math.min(b.amplitude, room - Math.abs(centre)));
      const ease = smoothstep(0, CARVE.taper, at) * smoothstep(0, CARVE.taper, line.length - at);
      const own = (centre + swing * Math.sin(b.phase + (Math.PI * 2 * (at - b.travelled)) / b.wavelength)) * ease;
      inWay.push({ at, lo: side - SPACING.pass - own, hi: side + SPACING.pass - own, least: -line.left[i] - own, most: line.right[i] - own });
    }
    if (inWay.length === 0) return 0;
    // One pass at a time: whoever is nearest, and anyone standing with them. The next is planned once these are behind.
    const nearest = Math.min(...inWay.map((o) => o.at));
    const group = inWay.filter((o) => o.at - nearest <= SPACING.together);
    const least = Math.max(...group.map((o) => o.least));
    const most = Math.min(...group.map((o) => o.most));
    const clear = (shift: number): boolean => group.every((o) => shift <= o.lo || shift >= o.hi);
    // The least change from what the rider is already doing that clears them: a side, once picked, is kept.
    const now = b.dodge ?? 0;
    let best: number | null = null;
    for (const shift of [0, ...group.flatMap((o) => [o.lo, o.hi])]) {
      if (best !== null && Math.abs(shift - now) >= Math.abs(best - now)) continue;
      if ((shift === 0 || (shift >= least && shift <= most)) && clear(shift)) best = shift;
    }
    if (best !== null) return best;
    // No room to pass properly: as wide as the run allows, on the side with more of it.
    const miss = (shift: number): number => Math.min(...group.map((o) => Math.abs(shift - (o.lo + o.hi) / 2)));
    return miss(least) > miss(most) ? least : most;
  }

  /** A rider's step along their line: eased off behind anyone ahead, and round anyone standing in the way. */
  private ride(g: GuestState, world: GuestWorld, bodies: readonly Body[], pace: number, dt: number): void {
    const b = this.brains[g.id];
    const want = this.wayRound(b, bodies);
    const now = b.dodge ?? 0;
    b.dodge = now + Math.max(-SPACING.across * dt, Math.min(SPACING.across * dt, want - now));
    stepGuest(g, b, world, dt * pace * this.spacing(g, bodies));
  }

  private riding(g: GuestState): boolean {
    return g.state === 'skiing' && !!this.brains[g.id].line && !this.standing[g.id];
  }

  // -------------------------------------------------------------------------
  // An ordinary day
  // -------------------------------------------------------------------------

  private stepOpen(g: GuestState, input: TrafficInput, world: GuestWorld, bodies: readonly Body[], pace: number, dt: number): void {
    const b = this.brains[g.id];
    if (this.where[g.id] === 'inside') return;
    if (this.where[g.id] === 'going-in') {
      if (this.walk(g, lodgeDoor(g.id), dt)) {
        g.state = 'away';
        this.where[g.id] = 'inside';
      }
      return;
    }
    if (this.standing[g.id]) {
      // Anyone who stepped aside walks back to where they left their line before setting off down it.
      const anchor = this.anchor[g.id];
      if (anchor && !this.walk(g, anchor, dt)) return;
      // One at a time, however long each took to get back.
      if (input.clock < this.nextStart) return;
      this.nextStart = input.clock + KEEP_CLEAR.restart;
      this.standing[g.id] = false;
      this.anchor[g.id] = null;
      if (b.line && !b.arrival) g.state = 'skiing';
    }
    if (this.riding(g)) this.ride(g, world, bodies, pace, dt);
    else stepGuest(g, b, world, dt);
  }

  /** Riders in and out of the lodge: up to the bound one at a time, and in again when the weather shrinks it. */
  private manageCrowd(input: TrafficInput, bound: number): void {
    const { clock, guests } = input;
    const out = guests.filter((g) => this.where[g.id] === 'out');
    if (out.length > bound) {
      // Whoever has just come off a run and not yet joined the line calls it, last out first.
      const done = [...out].reverse().find((g) => g.state === 'waiting' && this.brains[g.id].stage === 'lift'
        && this.brains[g.id].liftId === 'summit-express' && !input.network.locate(patrolRider(g.id)));
      if (done) this.where[done.id] = 'going-in';
      return;
    }
    if (out.length === bound || clock < this.nextOut) return;
    const back = guests.find((g) => this.where[g.id] === 'inside');
    const g = back ?? (guests.length < this.roster.length ? this.roster[guests.length] : null);
    if (!g) return;
    const spot = this.freeDoor(g.id, input);
    // Someone is standing in the doorway: wait for them rather than step out through them.
    if (!spot) return;
    this.comeOut(g, spot, clock);
    if (!back) guests.push(g);
    this.nextOut = clock + this.doors.range(PUBLIC_TRAFFIC.gap[0], PUBLIC_TRAFFIC.gap[1]);
  }

  /** A place at the lodge door with nobody on it: this rider's own if it is free, else the next along. */
  private freeDoor(id: number, input: TrafficInput): Vec | null {
    const taken = [input.lead, input.moxie, ...input.guests.filter((g) => this.where[g.id] !== 'inside').map((g) => g.pos)];
    for (let i = 0; i < DOOR_SPOTS; i++) {
      const spot = lodgeDoor(id + i);
      if (taken.every((at) => dist(at, spot) >= PUBLIC_TRAFFIC.doorRoom)) return spot;
    }
    return null;
  }

  private comeOut(g: GuestState, spot: Vec, clock: number): void {
    const b = this.brains[g.id];
    g.pos = { ...spot };
    g.facing = normalize(sub(LIFTS['summit-express'].base, g.pos));
    g.state = 'waiting';
    g.lean = 0;
    g.carve = 0;
    b.stage = 'lift';
    b.liftId = 'summit-express';
    b.line = null;
    b.arrival = null;
    b.boardAt = clock;
    this.where[g.id] = 'out';
  }

  /** On foot toward a place, at a lift-line shuffle. True once there. */
  private walk(g: GuestState, to: Vec, dt: number): boolean {
    const gap = dist(g.pos, to);
    if (gap <= QUEUE_SPEED * dt) {
      g.pos = { ...to };
      return true;
    }
    const toward = normalize(sub(to, g.pos));
    g.facing = turnToward(g.facing, toward, CARVE.turnRate * dt);
    g.pos = add(g.pos, scale(toward, QUEUE_SPEED * dt));
    g.state = 'waiting';
    return false;
  }

  // -------------------------------------------------------------------------
  // While a rescue is working
  // -------------------------------------------------------------------------

  /** No public loading: anyone in a line steps out of it. Riders already on a lift ride it out. */
  private stopLoading(input: TrafficInput): void {
    for (const g of input.guests) input.network.cancel(patrolRider(g.id));
  }

  private stepClear(g: GuestState, input: TrafficInput, world: GuestWorld, keep: Keep, bodies: readonly Body[], pace: number, dt: number): void {
    const b = this.brains[g.id];
    if (this.where[g.id] === 'inside') return;
    if (this.aboard(g, input)) {
      stepGuest(g, b, world, dt);
      return;
    }
    // Nobody starts a descent during a rescue: off the lift, they wait at the top.
    if (b.arrival && !this.standing[g.id]) this.stand(g, null);
    if (nearest(keep, g.pos).room < 0) {
      // Caught where the rescue needs the room, or it has come to them: pull up and get out of the way.
      if (this.riding(g)) this.stand(g, { ...g.pos });
      this.stepAside(g, input, keep, dt);
      return;
    }
    if (this.standing[g.id] || this.where[g.id] === 'going-in') return;

    // Take the step, then take it back if it went where a rescue needs the room or into the back of a stopped rider.
    const riding = this.riding(g);
    const before = { ...g, pos: { ...g.pos }, facing: { ...g.facing } };
    const brain = { ...b, join: { ...b.join } };
    if (riding) this.ride(g, world, bodies, pace, dt);
    else stepGuest(g, b, world, dt);
    const blocked = !staysClear(keep, before.pos, g.pos) || (riding && bodies.some((other) => other.standing && other.id !== g.id
      && dist(g.pos, other.pos) < KEEP_CLEAR.standoff && dist(g.pos, other.pos) < dist(before.pos, other.pos)));
    if (!blocked) return;
    Object.assign(g, before);
    Object.assign(b, brain);
    if (riding) this.stand(g, { ...g.pos });
  }

  private stand(g: GuestState, anchor: Vec | null): void {
    this.standing[g.id] = true;
    this.anchor[g.id] = anchor;
    g.state = 'held';
    g.lean = 0;
    g.carve = 0;
  }

  /** Shuffle directly away from whatever is nearest, as far as there is open snow to stand on. */
  private stepAside(g: GuestState, input: TrafficInput, keep: Keep, dt: number): void {
    const here = nearest(keep, g.pos);
    const off = sub(g.pos, here.from);
    const away = Math.hypot(off.x, off.y) > 1e-6 ? normalize(off) : { x: 1, y: 0 };
    const to = add(g.pos, scale(away, QUEUE_SPEED * dt));
    if (nearest(keep, to).room <= here.room || !this.standable(to, g.pos, input.zones)) return;
    g.facing = turnToward(g.facing, away, CARVE.turnRate * dt);
    g.pos = to;
  }

  private standable(to: Vec, from: Vec, zones: Record<ZoneId, ZoneState>): boolean {
    if (!walkable(to) || inBuilding(to, 8) || !openSnow(to, 8)) return false;
    const zone = zoneAt(to);
    return !zone || zone.id === zoneAt(from)?.id || (zone.kind !== 'boundary' && zones[zone.id].status === 'open');
  }

  /** The rescue is over. Stopped riders set off one after another, and the lift line refills the same way. */
  private restart(input: TrafficInput): void {
    const { clock } = input;
    let queued = 0;
    for (const g of input.guests) {
      const b = this.brains[g.id];
      if (!this.standing[g.id] && this.where[g.id] === 'out' && b.stage === 'lift' && !this.aboard(g, input)) b.boardAt = clock + 1.5 + KEEP_CLEAR.reload * queued++;
    }
    this.nextStart = clock;
    this.nextOut = Math.max(this.nextOut, clock + this.doors.range(PUBLIC_TRAFFIC.gap[0], PUBLIC_TRAFFIC.gap[1]));
  }
}
