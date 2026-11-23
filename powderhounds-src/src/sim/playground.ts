// The Riding Playground: the mountain with nobody to look after. No shift, no
// group, no incident, no score. The rider is set down at a station, rides, and
// the playground measures what happened: speed, turn radius, stopping distance,
// a timed run of linked turns.
//
// It runs on the same ride model, the same snow, the same trees and rocks and the
// same world coordinates as every scenario, so a number tuned here is the number
// the tours ride on.

import type { Vec } from './geometry';
import { add, dist, normalize, pointAlong, scale, sub } from './geometry';
import { countGuestsIn, stepGuests } from './guests';
import { MissionSim } from './mission';
import { nearestClear } from './obstacles';
import { slopeAt } from './relief';
import type { ZoneId } from './resort';
import { EDGES, MANAGED_ZONE_IDS, ZONES } from './resort';
import type { TurnPhase } from './riding';
import { haltRide } from './riding';
import { stepMoxie } from './search';
import type { AbilityStatus, Interaction, PlaygroundState, PracticeGate, Result, StationId } from './types';
import { OK, no } from './types';

/** Tunable: the course, the stopping area and what counts as a measurement. */
export const PLAYGROUND = {
  /** The run the course is set on, and how far down it the first gate, each next gate and the stop line are. */
  run: 'homeward-summit',
  firstGate: 230,
  gateSpacing: 150,
  gates: 6,
  /** Each gate sits this far to one side of the run and then the other, and is this wide between its poles. */
  gateOffset: 30,
  gateWidth: 64,
  stopLine: 1075,
  stopWidth: 150,
  stopLength: 150,
  /** Going at least this fast over the stop line, or onto the brake, starts a stopping measurement. */
  measureFrom: 24,
  stopped: 1.5,
  /** Standing-start timing runs to this speed. */
  toSpeed: 60,
  /** A turn only counts toward the radius readout when it is turning at least this fast, at least this quick. */
  turning: 0.12,
  turnSpeed: 26,
  /** Where Moxie is put when the rider is set down: this far behind. */
  moxieBehind: 34,
} as const;

export interface Station {
  id: StationId;
  name: string;
  /** What it is for, in a line. */
  text: string;
  pos: Vec;
}

const RUN = EDGES.find((e) => e.id === PLAYGROUND.run)!.points;

/** Where the rider can be set down. Every one of them is plain world coordinates on the existing mountain. */
export const STATIONS: readonly Station[] = [
  { id: 'groomed', name: 'Groomed run', text: 'Upper Homeward: wide corduroy for speed, braking and clean arcs.', pos: pointAlong(RUN, 70) },
  { id: 'turns', name: 'Linked turns', text: 'Six gates down Homeward, timed. Ride between each pair of poles.', pos: pointAlong(RUN, PLAYGROUND.firstGate - 110) },
  { id: 'stop', name: 'Stopping area', text: 'Cross the line at speed and stop. The distance is measured.', pos: pointAlong(RUN, PLAYGROUND.stopLine - 260) },
  { id: 'powder', name: 'Fresh powder', text: 'The open east face: soft snow, big plumes, room for long turns.', pos: { x: 2640, y: 1490 } },
  { id: 'deep', name: 'Deep powder', text: 'North Bowl, loaded deep: slow to turn, a board floats, skis sink.', pos: { x: 1240, y: 860 } },
  { id: 'wind', name: 'Wind-pack', text: 'Kestrel Chutes, scoured hard: fast, chattery, little spray.', pos: { x: 2500, y: 760 } },
  { id: 'trees', name: 'Trees', text: 'Spruce Glades: weave between trunks. Brush a branch and it sheds its snow.', pos: { x: 2270, y: 2640 } },
  { id: 'rocks', name: 'Rocks', text: 'Boulders below the summit: a glancing touch is a bump, a square hit is a tumble.', pos: { x: 2080, y: 740 } },
];

export function stationOf(id: StationId): Station {
  return STATIONS.find((s) => s.id === id) ?? STATIONS[0];
}

/** The tangent of the run at a distance down it. */
function runDir(d: number): Vec {
  return normalize(sub(pointAlong(RUN, d + 12), pointAlong(RUN, d - 12)));
}

function makeGates(): PracticeGate[] {
  const gates: PracticeGate[] = [];
  for (let i = 0; i < PLAYGROUND.gates; i++) {
    const d = PLAYGROUND.firstGate + i * PLAYGROUND.gateSpacing;
    const dir = runDir(d);
    const across = { x: -dir.y, y: dir.x };
    const centre = add(pointAlong(RUN, d), scale(across, (i % 2 === 0 ? -1 : 1) * PLAYGROUND.gateOffset));
    gates.push({
      left: add(centre, scale(across, -PLAYGROUND.gateWidth / 2)),
      right: add(centre, scale(across, PLAYGROUND.gateWidth / 2)),
      state: 'ahead',
    });
  }
  return gates;
}

/** How far past a gate's line a point is, measured down the run: negative above it, positive below. */
function pastGate(gate: PracticeGate, p: Vec): number {
  const across = normalize(sub(gate.right, gate.left));
  const down = { x: -across.y, y: across.x };
  const mid = scale(add(gate.left, gate.right), 0.5);
  const sign = down.y >= 0 ? 1 : -1;
  return ((p.x - mid.x) * down.x + (p.y - mid.y) * down.y) * sign;
}

function betweenPoles(gate: PracticeGate, p: Vec): boolean {
  const across = normalize(sub(gate.right, gate.left));
  const mid = scale(add(gate.left, gate.right), 0.5);
  return Math.abs((p.x - mid.x) * across.x + (p.y - mid.y) * across.y) <= dist(gate.left, gate.right) / 2;
}

export class PlaygroundSim extends MissionSim {
  private lastPos: Vec;
  private braking: { from: number; at: number } | null = null;
  private launch: number | null = 0;
  private stopFrom: Vec | null = null;

  constructor(seed: string) {
    super(seed);
    const s = this.state;
    for (const id of MANAGED_ZONE_IDS) s.zones[id].status = 'open';
    s.phase = 'practice';
    s.liftRunning = false;
    s.radio.length = 0;
    s.player.mode = 'ski';

    const dir = runDir(PLAYGROUND.stopLine);
    const across = { x: -dir.y, y: dir.x };
    const mid = pointAlong(RUN, PLAYGROUND.stopLine);
    s.playground = {
      station: 'groomed',
      gates: makeGates(),
      course: { state: 'ready', time: 0, cleared: 0, missed: 0, best: null },
      stop: {
        a: add(mid, scale(across, -PLAYGROUND.stopWidth / 2)),
        b: add(mid, scale(across, PLAYGROUND.stopWidth / 2)),
        length: PLAYGROUND.stopLength,
        state: 'ready',
        from: 0,
        distance: null,
      },
      traffic: false,
      readout: { topSpeed: 0, tightest: null, radius: null, brakeFrom: null, brakeDistance: null, toSpeed: null },
    };
    this.lastPos = { ...s.player.pos };
    this.place('groomed');
  }

  private get pg(): PlaygroundState {
    return this.state.playground as PlaygroundState;
  }

  /** Set the rider down at a station, standing still and pointed down the hill, with Moxie behind. */
  goStation(id: StationId): Result {
    if (this.state.paused) return no('Paused');
    this.place(id);
    return OK;
  }

  private place(id: StationId): void {
    const s = this.state;
    const p = s.player;
    const at = nearestClear(stationOf(id).pos);
    const fall = id === 'groomed' || id === 'turns' || id === 'stop' ? runDir(id === 'groomed' ? 70 : id === 'turns' ? PLAYGROUND.firstGate - 110 : PLAYGROUND.stopLine - 260) : slopeAt(at).fall;
    p.pos = { ...at };
    p.facing = { ...fall };
    p.moveTarget = null;
    p.channel = null;
    p.moving = false;
    p.mode = 'ski';
    this.mount();
    if (p.ride) haltRide(p.ride);
    s.moxie.pos = nearestClear(sub(at, scale(fall, PLAYGROUND.moxieBehind)));
    s.moxie.facing = { ...fall };
    s.moxie.moving = false;
    this.pg.station = id;
    this.lastPos = { ...at };
    this.resetCourse();
    this.resetStop();
    this.pg.readout = { topSpeed: 0, tightest: null, radius: null, brakeFrom: null, brakeDistance: null, toSpeed: null };
    this.braking = null;
    this.launch = 0;
  }

  /** Put guests on the lift and the runs, or send them home. */
  setTraffic(on: boolean): Result {
    this.pg.traffic = on;
    this.state.liftRunning = on;
    return OK;
  }

  private resetCourse(): void {
    const pg = this.pg;
    for (const g of pg.gates) g.state = 'ahead';
    pg.course = { state: 'ready', time: 0, cleared: 0, missed: 0, best: pg.course.best };
  }

  private resetStop(): void {
    const stop = this.pg.stop;
    stop.state = 'ready';
    stop.from = 0;
    stop.distance = null;
    this.stopFrom = null;
  }

  // Nothing on a patrol shift applies here: no vehicles to board, no tools to use.
  override currentInteraction(): Interaction | null {
    return null;
  }

  override interact(): Result {
    return no('Nothing to do here but ride');
  }

  override abilities(): AbilityStatus[] {
    return [];
  }

  protected override tick(dt: number): void {
    const s = this.state;
    s.clock.shift += dt;
    s.clock.phaseElapsed += dt;

    // Walk / Hike: the skis or the board carried, for getting back up to a gate or the top of a pitch.
    if (s.player.hike) this.hikePlayer(dt);
    else this.ridePlayer(dt);
    this.measure(dt);

    if (this.pg.traffic) stepGuests(s.guests, this.guestBrains, s.zones, this.guestRng, s.clock.shift, s.liftRunning, dt);
    for (const id of Object.keys(ZONES) as ZoneId[]) s.zones[id].guestsInside = countGuestsIn(s.guests, id);

    stepMoxie(
      s.moxie,
      this.moxieBrain,
      {
        playerPos: s.player.pos,
        playerFacing: s.player.facing,
        playerMode: 'foot',
        catPos: s.cat.pos,
        truth: null,
        emit: (e) => this.emit(e),
        say: () => undefined,
        mark: () => undefined,
        onAlert: () => undefined,
        onInterest: () => undefined,
      },
      dt,
    );
    this.lastPos = { ...s.player.pos };
  }

  /** Everything the playground reads off the ride: the course, the stop line and the readouts. */
  private measure(dt: number): void {
    const pg = this.pg;
    const ride = this.state.player.ride;
    if (!ride) return;
    const at = ride.pos;
    const from = this.lastPos;
    const out = pg.readout;

    out.topSpeed = Math.max(out.topSpeed, ride.speed);
    const turning = Math.abs(ride.turnRate) >= PLAYGROUND.turning && ride.speed >= PLAYGROUND.turnSpeed && ride.down <= 0;
    out.radius = turning ? ride.speed / Math.abs(ride.turnRate) : null;
    if (out.radius !== null && ride.phase === 'carve') out.tightest = out.tightest === null ? out.radius : Math.min(out.tightest, out.radius);

    // Standing start: the clock runs from the first movement to `toSpeed`.
    if (ride.speed < PLAYGROUND.stopped) this.launch = 0;
    else if (this.launch !== null) {
      this.launch += dt;
      if (ride.speed >= PLAYGROUND.toSpeed) {
        out.toSpeed = this.launch;
        this.launch = null;
      }
    }

    // A hard stop, from the moment the brake goes on to standing.
    if (this.brake && !this.braking && ride.speed >= PLAYGROUND.measureFrom) this.braking = { from: ride.speed, at: ride.odometer };
    if (this.braking) {
      if (ride.speed < PLAYGROUND.stopped) {
        out.brakeFrom = this.braking.from;
        out.brakeDistance = ride.odometer - this.braking.at;
        this.braking = null;
      } else if (!this.brake) this.braking = null;
    }

    // The gates, in order. The clock starts at the first and stops at the last.
    const course = pg.course;
    const first = pg.gates[0];
    if (course.state !== 'ready' && pastGate(first, at) < -40) this.resetCourse();
    if (course.state === 'running') course.time += dt;
    for (let i = 0; i < pg.gates.length; i++) {
      const gate = pg.gates[i];
      if (gate.state !== 'ahead') continue;
      if (!(pastGate(gate, from) < 0 && pastGate(gate, at) >= 0)) break;
      const made = betweenPoles(gate, at);
      gate.state = made ? 'cleared' : 'missed';
      if (made) course.cleared++;
      else course.missed++;
      if (i === 0) {
        course.state = 'running';
        course.time = 0;
      }
      if (i === pg.gates.length - 1 && course.state === 'running') {
        course.state = 'done';
        if (course.missed === 0) {
          const best = course.best === null || course.time < course.best;
          if (best) course.best = course.time;
          this.toast(`Clean run: ${course.time.toFixed(1)} s${best ? ', your best' : ''}`, 'good');
        } else {
          this.toast(`${course.cleared} of ${pg.gates.length} gates in ${course.time.toFixed(1)} s`, 'info');
        }
      }
    }

    // The stop line: over it at speed, then how far to standing.
    const stop = pg.stop;
    const line: PracticeGate = { left: stop.a, right: stop.b, state: 'ahead' };
    const before = pastGate(line, from);
    const after = pastGate(line, at);
    if (after < -30 && stop.state !== 'ready') this.resetStop();
    if (stop.state === 'ready' && before < 0 && after >= 0 && betweenPoles(line, at) && ride.speed >= PLAYGROUND.measureFrom) {
      stop.state = 'stopping';
      stop.from = ride.speed;
      this.stopFrom = { ...at };
    } else if (stop.state === 'stopping' && this.stopFrom && ride.speed < PLAYGROUND.stopped) {
      stop.state = 'stopped';
      stop.distance = dist(this.stopFrom, at);
      const inside = stop.distance <= stop.length;
      this.toast(`Stopped in ${Math.round(stop.distance)} m${inside ? ', inside the box' : ', past the box'}`, inside ? 'good' : 'info');
    }
  }
}

/** Where a turn is in its cycle, in words. */
export function carveWords(phase: TurnPhase, side: number): string {
  const edge = side < 0 ? 'left' : side > 0 ? 'right' : 'flat';
  if (phase === 'initiate') return `Tipping in, ${edge} edge`;
  if (phase === 'engage') return `Edge biting, ${edge}`;
  if (phase === 'carve') return `Carving, ${edge} edge`;
  if (phase === 'release') return 'Releasing the edge';
  if (phase === 'transition') return 'Changing edges';
  if (phase === 'brake') return 'Braking';
  return 'Gliding';
}
