// How a rider comes down the hill: momentum, a turn that takes time to make, an
// edge that bites, and snow and slope that change all three. Skis and a board
// read different columns of the same table, so they ride differently by the
// numbers and not by the sprite.
//
// Speed is a balance of forces along the rider's heading: the hill's pull down
// its own gradient, the snow's friction, drag that grows with speed, the scrub
// of a hard carve, and a small push of the rider's own that only works at low
// speed. Pointed uphill the pull is against the rider, so momentum is spent and
// nothing gives it back: the way up is on foot (see `hikeSpeed`).
//
// Every number here is a tunable gameplay parameter, and none of it reads a
// clock: the same inputs give the same run at any frame rate.
//
// A controller adds three analog inputs to the keys, and none of them is a new
// way to ride: a carve axis that picks the same line the keys pick, a brake
// that can be held part of the way, and a tuck that takes some of the air's
// drag off and nothing else. What a stick or a trigger sends is used as it is
// sent: whatever smooths a thumb belongs to the thing reading the controller.

import type { Vec } from './geometry';
import { clamp, smoothstep } from './geometry';
import { crossedFeature, featureAhead, featureById } from './natural-features';
import type { Hit } from './obstacles';
import { OBSTACLE, clearAt, moveThrough, nearestObstacle, wayAround } from './obstacles';
import { slopeAt } from './relief';
import { AIR_GRAVITY, HOP_SPEED, POP_SPEED, groundAt, groundGrade, judgeLanding, launchRide, mogulPopKick, MOGUL_POP, type AirborneRide, type RideLanding } from './ride-air';
import { advanceTrick, trickAtTouchdown, type TrickLanding, type TrickState } from './tricks';
import type { SnowField, Surface, SurfaceFeel } from './snow';
import { SNOW } from './snow';
import type { RiderKind } from './types';

export interface RideTuning {
  /**
   * Terminal speed straight down an ordinary pitch, where the hill's pull and the drag balance, and the speed a rider
   * holds themselves to across the hill, in metres a second.
   */
  down: number;
  across: number;
  /**
   * The rider's own push from a standstill, in metres a second squared: skating and poling on skis, a scoot on a
   * board. It fades to nothing by `pushTo` metres a second, and by an uphill grade of `climbGrade`.
   */
  push: number;
  pushTo: number;
  climbGrade: number;
  /** What the hill adds, or takes, per unit of pitch along the rider's heading, in metres a second squared. */
  gravity: number;
  /** What sliding on snow costs at any speed, in metres a second squared. Soft snow multiplies it. */
  friction: number;
  /** What a hard carve scrubs at full lean and full speed, in metres a second squared. */
  carve: number;
  /** How much a steeper or flatter pitch than `REFERENCE_PITCH` changes the speed a rider holds down the fall line. */
  pitchGain: number;
  /** Extra glide in deep powder: a board floats where skis sink. */
  float: number;
  /** Speed lost each second: carrying too much for the line, letting the run go, and braking hard. */
  drag: number;
  settle: number;
  brake: number;
  /** The share of the air's drag a full tuck takes off. It is all a tuck does: nothing here pushes. */
  tuck: number;
  /** Turn radius, in metres: this at a standstill plus `radiusPerSpeed` for every metre a second. */
  radius: number;
  radiusPerSpeed: number;
  /** Below `pivotBelow` the rider can step round on the spot at `pivotRate` radians a second; by `pivotAbove` they have to carve. */
  pivotRate: number;
  pivotBelow: number;
  pivotAbove: number;
  /** How quickly the turn answers the input, per second. Low is a slow, committed roll from edge to edge. */
  response: number;
  /** How hard the rider steers for a given angle off their line. */
  steerGain: number;
  /** Sideways pull, in metres a second squared, that puts the rider at full lean; and how fast the lean follows. */
  leanAt: number;
  leanRate: number;
  /** Asked to turn further than `skidFrom` radians at speed, the rider throws the skis or the board sideways. */
  skidFrom: number;
  skidTurn: number;
  /** Following a line on its own: how far each side of it the rider swings, in radians, and how long each pair of turns is. */
  weave: number;
  weaveLength: number;
}

/** The pitch the cruising speeds are quoted at. */
export const REFERENCE_PITCH = 0.45;

/** Tunable. The two columns are the whole difference between skiing and snowboarding in the rules. */
export const RIDE: Record<RiderKind, RideTuning> = {
  // Skis: quick edge to edge, tight radius, speed checked by turning. They hold a traverse, skate the flat and can
  // shuffle up a gentle grade.
  ski: {
    down: 110,
    across: 90,
    push: 34,
    pushTo: 46,
    climbGrade: 0.16,
    gravity: 120,
    friction: 3.6,
    carve: 12,
    pitchGain: 0.22,
    float: 0,
    drag: 42,
    settle: 150,
    brake: 300,
    tuck: 0.42,
    radius: 22,
    radiusPerSpeed: 0.17,
    pivotRate: 8.5,
    pivotBelow: 16,
    pivotAbove: 54,
    response: 10,
    steerGain: 5.5,
    leanAt: 330,
    leanRate: 9,
    skidFrom: 1.75,
    skidTurn: 1.7,
    weave: 0.4,
    weaveLength: 150,
  },
  // A board: slower to roll over, a much wider arc, deeper lean, and it floats in deep snow. It keeps its speed well
  // pointed down the hill, has next to no push of its own, and none at all uphill. Standing sideways, its rider has
  // less to gain from a tuck.
  board: {
    down: 112,
    across: 86,
    push: 20,
    pushTo: 22,
    climbGrade: 0.02,
    gravity: 128,
    friction: 4.2,
    carve: 9,
    pitchGain: 0.24,
    float: 0.07,
    drag: 34,
    settle: 130,
    brake: 260,
    tuck: 0.3,
    radius: 38,
    radiusPerSpeed: 0.27,
    pivotRate: 6.5,
    pivotBelow: 14,
    pivotAbove: 48,
    response: 5,
    steerGain: 4.5,
    leanAt: 185,
    leanRate: 5.5,
    skidFrom: 1.9,
    skidTurn: 1.5,
    weave: 0.56,
    weaveLength: 240,
  },
};

/** The table as shipped, so the Riding Playground can change a number and put it back. */
const RIDE_DEFAULTS: Record<RiderKind, RideTuning> = { ski: { ...RIDE.ski }, board: { ...RIDE.board } };

/** The numbers the Riding Playground offers for tuning, with how far one press moves each and where it stops. */
export const TUNABLE: readonly { key: keyof RideTuning; label: string; unit: string; step: number; min: number; max: number }[] = [
  { key: 'down', label: 'Top speed', unit: 'm/s', step: 5, min: 60, max: 180 },
  { key: 'push', label: 'Push from a standstill', unit: 'm/s²', step: 4, min: 0, max: 90 },
  { key: 'gravity', label: 'Pull of the hill', unit: 'm/s²', step: 8, min: 24, max: 200 },
  { key: 'friction', label: 'Snow friction', unit: 'm/s²', step: 1, min: 1, max: 20 },
  { key: 'brake', label: 'Braking', unit: 'm/s²', step: 20, min: 80, max: 520 },
  { key: 'settle', label: 'Glide to a stop', unit: 'm/s²', step: 10, min: 40, max: 300 },
  { key: 'radius', label: 'Turn radius', unit: 'm', step: 2, min: 8, max: 80 },
  { key: 'radiusPerSpeed', label: 'Radius per m/s', unit: 'm', step: 0.02, min: 0.05, max: 0.6 },
  { key: 'response', label: 'Edge response', unit: '/s', step: 0.5, min: 2, max: 16 },
  { key: 'leanAt', label: 'Pull for full lean', unit: 'm/s²', step: 15, min: 90, max: 520 },
];

/** Move one number of one column by one press, up or down. Returns the value it now has. */
export function tuneRide(kind: RiderKind, key: keyof RideTuning, direction: -1 | 1): number {
  const spec = TUNABLE.find((t) => t.key === key);
  if (!spec) return RIDE[kind][key];
  const next = clamp(RIDE[kind][key] + direction * spec.step, spec.min, spec.max);
  RIDE[kind][key] = Math.round(next * 1000) / 1000;
  return RIDE[kind][key];
}

/** Put every number back to the shipped table. Every scenario starts by calling this. */
export function resetRideTuning(): void {
  for (const kind of ['ski', 'board'] as const) Object.assign(RIDE[kind], RIDE_DEFAULTS[kind]);
}

export function rideTuned(): boolean {
  return (['ski', 'board'] as const).some((kind) => TUNABLE.some((t) => RIDE[kind][t.key] !== RIDE_DEFAULTS[kind][t.key]));
}

/** Tunable, and the same for both: edges, hits and the sustained-turn check. */
export const RIDE_RULES = {
  /** Lean at which an edge counts as biting, and the lean it has to drop under before the next one can. */
  biteAt: 0.34,
  rearmAt: 0.16,
  /** How long after an edge lets go the next turn still counts as linked to it, in seconds. */
  linkWindow: 0.45,
  /**
   * Asking for a line back up the hill: none of it while the line asked for falls at least `uphillAskFrom` (a little
   * uphill of straight across), all of it by `uphillAskTo`. Only such a line can throw the skis or board sideways or
   * strain the rider; a turn from one traverse to the other through the fall line is carved and keeps its momentum.
   */
  uphillAskFrom: -0.12,
  uphillAskTo: -0.42,
  /** Holding a turn the rider cannot make sheds speed until they can: off the line by more than `strainFrom` radians, fully by `strainTo`. */
  strainFrom: 0.55,
  strainTo: 1.45,
  strainRate: 2.6,
  strainScrub: 0.66,
  /** A touch of analog stick is a gentle turn at part speed. */
  analogFloor: 0.45,
  /**
   * A controller's carve axis: inside `carveDead` it is centred, and hard over is a line `carveReach` radians off
   * straight down the map, a traverse that still falls a little.
   */
  carveDead: 0.01,
  carveReach: 1.5,
  /**
   * With a carve axis centred, or a tuck held and nothing steered, a rider going at least this fast runs on. Any
   * slower and a centred axis is what letting go of the keys is: they pull up, and stand until they are steered.
   */
  standBelow: 14,
  /**
   * A trigger's travel to braking: the first part of the squeeze checks speed, the rest stops. All the way is all of
   * it whatever this is. And how much of the brake has to be on before the rider is skidding to a stop, not riding.
   */
  brakeCurve: 1.6,
  brakeSkid: 0.5,
  /** A tuck is for running straight: it starts to come up at this much lean and is gone by this much. */
  tuckLeanFrom: 0.3,
  tuckLeanTo: 0.75,
  /** Going into something this fast, square on, puts the rider on the snow for `tumbleTime` seconds. Slower or glancing is a bump. */
  tumbleAt: 72,
  tumbleTime: 1.25,
  /** Going into something at least this fast is a bump worth hearing; and the share of speed a scrape takes on top of what the hit stops. */
  bumpAt: 14,
  bumpScrub: 0.5,
  /** Seconds clear of everything before the next touch counts as a new bump. */
  touchGap: 0.3,
  /** Riding to a spot, the rider starts braking early enough to stop on it; passing through one counts from this far. */
  arriveBrake: 150,
  arriveAt: 8,
  passAt: 26,
  /** The rider only swings off a line on their own when it is this far to its end, pointed this much downhill, and moving. */
  weaveFrom: 70,
  weaveDownhill: 0.35,
  /** Riding to a spot with trunks this close ahead, a rider holds to this speed: under what a trunk would punish. */
  tightLook: 34,
  tightSpeed: 62,
  /** Under this speed with nothing left to push with, a rider asking to go on is out of momentum. */
  stallBelow: 4,
  /** Stepping out to walk needs the rider nearly stopped. */
  hikeBelow: 14,
  /**
   * A line followed on the rider's behalf changes to walking after this long out of momentum, or as soon as what
   * they carried in is spent on ground that is quicker walked.
   */
  stallFor: 0.35,
  /**
   * Ground that would carry a rider at less than `walkBelow` of a walk's pace is quicker on foot; ground that
   * carries them at `rideAbove` of it or better is worth clipping back in for. Between the two, nobody changes over.
   */
  walkBelow: 0.62,
  rideAbove: 0.92,
  /** Largest slice the ride is stepped in, in seconds. */
  step: 1 / 120,
} as const;

/** A deliberate pole plant or one-foot kick, separate from the small skating/scooting effort in steering. */
export const RIDER_PUSH = {
  ski: { speed: 47, impulse: 13, uphill: 0.115, cooldown: 0.65 },
  board: { speed: 33, impulse: 11, uphill: 0.045, cooldown: 0.75 },
} as const;
export const PUSH_POSE_SECONDS = 0.44;

export function canPushRide(kind: RiderKind, speed: number, grade: number): boolean {
  const push = RIDER_PUSH[kind];
  return speed < push.speed - 3 && grade > -push.uphill && grade < 0.17;
}

/** Where a turn has got to. `brake` is a skidded stop, not part of the cycle. */
export type TurnPhase = 'glide' | 'initiate' | 'engage' | 'carve' | 'release' | 'transition' | 'brake';

export interface RideState {
  kind: RiderKind;
  pos: Vec;
  /** Radians, world axes: 0 is east, a quarter turn is straight down the map. */
  heading: number;
  speed: number;
  /** Radians a second, positive toward the rider's right. */
  turnRate: number;
  /** -1..1: how far over the rider is, positive toward their right. */
  lean: number;
  phase: TurnPhase;
  /** Seconds since the phase changed. */
  phaseTime: number;
  /** Which edge is in the snow: -1 left, 1 right, 0 flat. */
  side: -1 | 0 | 1;
  /** Counts up each time a new edge bites. */
  edge: number;
  /** 0..1: how hard the turn is, from lean and speed together. Drives spray and trench depth. */
  intensity: number;
  /** 0..1: how hard the rider is skidding to slow down. */
  braking: number;
  /** 0..1: how far down in a tuck the rider is, after what an edge, a skid or the brake stands them up by. */
  tuck: number;
  pushPose: number;
  pushCooldown: number;
  pushSide: -1 | 1;
  air: AirborneRide | null;
  /** A trick under way in the air, if one was asked for. Always null on the snow. */
  trick: TrickState | null;
  compression: number;
  lastLanding: RideLanding['quality'] | null;
  /** The snow and the pitch under the rider, and the grade along their heading: positive downhill, negative uphill. */
  surface: Surface;
  pitch: number;
  grade: number;
  /** Seconds the rider has been asking to go on with no momentum left and no push that will take them there. */
  stalled: number;
  /** Seconds left sitting in the snow after a hard hit. */
  down: number;
  /** Counts bumps and tumbles, with what was last hit. `touching` is the seconds until a touch counts as a new one. */
  bumps: number;
  touching: number;
  tumbles: number;
  lastHit: Hit | null;
  /** The last tree or boulder brushed past, and a count, so a view can shake it once. */
  brushed: number | null;
  brushes: number;
  /** Metres ridden, and the low-passed angle between where the rider is pointed and where they are asked to go. */
  odometer: number;
  strain: number;
  /** Seconds since the last edge let go; and whether the next bite is armed. */
  sinceRelease: number;
  armed: boolean;
}

export interface RideInput {
  /** Where the rider is asked to go, in world axes. Longer than 1 is treated as 1; shorter is a lighter touch. */
  steer: Vec;
  /**
   * A controller's carve axis, for a rider steered on one axis: -1 is hard over to the left of the map, 1 hard over
   * to the right, and 0 is straight down it. It picks a line the way `steer` does (see `carveLine`) and is read only
   * while `steer` is at rest. Centred, a rider at `standBelow` or faster runs straight on, so a turn can pass through
   * the middle without pulling up; any slower they stand. Left out or null there is no such axis.
   */
  carve?: number | null;
  brake: boolean;
  /** How hard the brake is on while it is held, 0..1, for a trigger. Left out, a held brake is all of it. */
  brakeAmount?: number;
  /**
   * 0..1: how far down in a tuck the rider is asked to get. It takes drag off and nothing else: no push and no pull,
   * so it is worth the most where the hill is steep and nothing standing still. It never starts a ride. Held with
   * nothing steered, a rider already going holds their line.
   */
  tuck?: number;
  /** Hold for rhythmic low-speed pole plants or one-foot kicks. */
  push?: boolean;
  pop?: boolean;
  /**
   * A hop this frame: off the snow with this much upward speed, from as slow as `HOP_SPEED`. A hop over a log is
   * sized to clear it; a skate-hop on open snow is small. Left out, nothing hops.
   */
  hop?: number;
  /** Speed a hop adds as the rider springs off a skate, up to `hopTo`. */
  hopBoost?: number;
  hopTo?: number;
  /**
   * How much more of the air's drag a tuck sheds than `RIDE[kind].tuck`: an expert's tuck is tighter. 1 or left out
   * is the tuck every rider has.
   */
  tuckBoost?: number;
  naturalJumps?: boolean;
  /**
   * 0..1: how well the rider brings their skis or board to the slope they are about to land on while in the air.
   * Left out, the attitude follows the flight alone, as it always has.
   */
  spot?: number;
  /**
   * How much harder a landing this rider rides away from than most: the impact that makes one rough or a fall is
   * this many times the usual. An expert on big steep ground (the Lead and Tomas on Titan Mountain) lands a cliff
   * drop onto a steep face that would put anyone else down. 1 or left out is everyone's.
   */
  absorb?: number;
  /**
   * A trick under way at touchdown is brought round and landed, whatever it was doing: the Lead and Tomas on Titan
   * Mountain. Left out, a trick not finished meets the snow badly (see `trickAtTouchdown`).
   */
  landsTricks?: boolean;
  /** Applies just as strictly to a swept airborne path as to a ground approach. */
  allowed?: (pos: Vec) => boolean;
  /** A spot to ride to when nothing is being steered, and whether it is passed through or stopped on. */
  target: Vec | null;
  through: boolean;
  /** A share of cruising speed, for a Lead holding the pace down. */
  pace: number;
}

export interface RideResult {
  moved: number;
  /** The last thing hit this step, if anything. */
  hit: Hit | null;
  tumbled: boolean;
  /** The target was reached and should be dropped. */
  arrived: boolean;
  pushed?: boolean;
  launched?: boolean;
  landing?: RideLanding;
  /** The trick that was under way at touchdown, and what it did to the landing. */
  trick?: TrickLanding;
  impact?: number;
  closed?: boolean;
}

export function newRide(kind: RiderKind, pos: Vec, facing: Vec = { x: 0, y: 1 }): RideState {
  return {
    kind,
    pos: { ...pos },
    heading: Math.atan2(facing.y, facing.x),
    speed: 0,
    turnRate: 0,
    lean: 0,
    phase: 'glide',
    phaseTime: 0,
    side: 0,
    edge: 0,
    intensity: 0,
    braking: 0,
    tuck: 0,
    pushPose: 0,
    pushCooldown: 0,
    pushSide: -1,
    air: null,
    trick: null,
    compression: 0,
    lastLanding: null,
    surface: 'groomed',
    pitch: 0,
    grade: 0,
    stalled: 0,
    down: 0,
    bumps: 0,
    touching: 0,
    tumbles: 0,
    lastHit: null,
    brushed: null,
    brushes: 0,
    odometer: 0,
    strain: 0,
    sinceRelease: 9,
    armed: true,
  };
}

export const headingVec = (r: RideState): Vec => ({ x: Math.cos(r.heading), y: Math.sin(r.heading) });

function wrap(a: number): number {
  let v = a;
  while (v > Math.PI) v -= Math.PI * 2;
  while (v < -Math.PI) v += Math.PI * 2;
  return v;
}

/** The tightest turn a rider can hold at a speed on a surface, in radians a second. */
export function turnLimit(kind: RiderKind, speed: number, feel: SurfaceFeel = SNOW.groomed): number {
  const T = RIDE[kind];
  const slow = 1 - smoothstep(T.pivotBelow, T.pivotAbove, speed);
  const carve = speed / (T.radius + T.radiusPerSpeed * speed);
  return (T.pivotRate * slow + carve * (1 - slow)) * feel.grip;
}

/**
 * The speed a rider holds themselves to on a heading: `downhill` is 1 pointed straight down the fall line, 0 across
 * it. It is a ceiling the rider keeps under by checking their speed, never a speed they are given: what they actually
 * carry comes from `rideAccel`, and pointed back up the hill that is less every moment.
 */
export function cruiseSpeed(kind: RiderKind, downhill: number, pitch: number, feel: SurfaceFeel, surface: Surface): number {
  const T = RIDE[kind];
  const base = T.across + (T.down - T.across) * Math.max(0, downhill);
  const steep = clamp((pitch - REFERENCE_PITCH) / REFERENCE_PITCH, -1, 1.2);
  return base * (1 + steep * T.pitchGain * Math.max(0, downhill)) * (feel.glide + (surface === 'deep' ? T.float : 0));
}

/** Drag per (metre a second) squared: set so the hill's pull and the drag balance at `down` on the reference pitch. */
function dragOf(T: RideTuning, top: number = T.down): number {
  return Math.max(1, T.gravity * REFERENCE_PITCH - T.friction) / (top * top);
}

/** What sliding costs on a surface. A board's float takes some of the weight out of deep snow. */
function frictionOf(T: RideTuning, feel: SurfaceFeel, surface: Surface): number {
  return T.friction * feel.drag * (surface === 'deep' ? 1 - 2 * T.float : 1);
}

/** Split the reference-speed loss between air and snow shear. Snow shear grows steeply at race speed;
 * it shouldn't feel like another layer of air drag while crossing a flat at half that speed. */
const AERO_SHARE = 0.82;
function speedResistance(T: RideTuning, speed: number, reach: number, glide: number, tuck: number): number {
  const reference = dragOf(T, reach) * (speed / glide) ** 2;
  const shear = clamp(speed / reach, 0, 1) ** 3;
  return reference * (AERO_SHARE * Math.max(0.1, 1 - T.tuck * tuck) + (1 - AERO_SHARE) * shear);
}

/** The rider's own push at a speed and an uphill grade: all of it standing still on the flat, none of it at speed or on a climb. */
export function pushOf(kind: RiderKind, speed: number, grade: number): number {
  const T = RIDE[kind];
  const climb = Math.max(0, -grade);
  return T.push * clamp(1 - speed / T.pushTo, 0, 1) * clamp(1 - climb / T.climbGrade, 0, 1);
}

/**
 * Metres a second squared along a rider's heading, before anything they do about it. `grade` is the pitch times how
 * far the heading points down the fall line: positive downhill, negative uphill, 0 across the hill or on the flat.
 * `lean` is 0..1, how hard they are carving. `top` stands in for `down` for a guest with their own top speed.
 *
 * Gravity along the heading, less friction, less drag that grows with the square of speed, less the scrub of a
 * carve. With `pushing`, the rider's own push is added. Nothing here caps the speed: uphill, the sum is negative.
 *
 * `tuck` is 0..1, how far down the rider is. It takes `RIDE[kind].tuck` of the air's drag off at most and touches
 * nothing else: not the pull, the push, the friction or the scrub. Standing still there is no drag to take off, so
 * it gives nothing, and on the flat or uphill it only loses speed a little more slowly.
 */
export function rideAccel(kind: RiderKind, speed: number, grade: number, surface: Surface, lean = 0, pushing = true, top?: number, tuck = 0): number {
  const T = RIDE[kind];
  const feel = SNOW[surface];
  const glide = feel.glide + (surface === 'deep' ? T.float : 0);
  const reach = top ?? T.down;
  const drag = speedResistance(T, speed, reach, glide, tuck);
  const scrub = T.carve * lean * lean * clamp(speed / reach, 0, 1.2);
  const resist = frictionOf(T, feel, surface) + drag + scrub;
  const own = pushing ? pushOf(kind, speed, grade) : 0;
  const drive = T.gravity * grade + own;
  // Standing still, friction holds a rider against any pull it is a match for, and nobody slides backwards.
  if (speed <= 0.01) return Math.max(0, drive - frictionOf(T, feel, surface));
  const a = drive - resist;
  return a;
}

/**
 * The speed a rider settles at on a grade if they simply hold their line: where `rideAccel` comes to nothing. 0 where
 * the ground will not carry them at all. `top` as in `rideAccel`.
 */
export function steadySpeed(kind: RiderKind, grade: number, surface: Surface, top?: number): number {
  const T = RIDE[kind];
  const feel = SNOW[surface];
  const reach = top ?? T.down;
  const glide = feel.glide + (surface === 'deep' ? T.float : 0);
  const a = dragOf(T, reach) / (glide * glide);
  const pull = T.gravity * grade - frictionOf(T, feel, surface);
  const push = T.push * clamp(1 - Math.max(0, -grade) / T.climbGrade, 0, 1);
  if (pull + push <= 0) return 0;
  // Solve the brace-free quadratic first, then correct for speed-dependent snow shear.
  const b = push / T.pushTo;
  const coast = pull > 0 ? Math.sqrt(pull / a) : 0;
  let speed = coast >= T.pushTo ? coast : 2 * (pull + push) / (b + Math.sqrt(b * b + 4 * a * (pull + push)));
  for (let i = 0; i < 5; i++) {
    const ratio = speed / reach;
    const aero = AERO_SHARE;
    const shear = (1 - aero) * Math.min(ratio, 1) ** 3;
    const pushing = speed < T.pushTo;
    const force = pull + (pushing ? push - b * speed : 0) - a * speed * speed * (aero + shear);
    if (Math.abs(force) < 0.0001) break;
    const derivative = a * speed * (2 * aero + (ratio < 1 ? 5 : 2) * shear) + (pushing ? b : 0);
    speed += force / derivative;
  }
  return speed;
}

/**
 * How much faster a tuck lets a rider run where the hill is doing the work: the speed at which the pull and the
 * drag balance goes up as the drag comes down, and the speed the rider holds themselves to goes up by the same
 * share. 1 standing up; about 1.23 on skis and 1.15 on a board all the way down.
 */
export function tuckGain(kind: RiderKind, tuck: number, boost = 1): number {
  const off = AERO_SHARE * Math.min(0.9, RIDE[kind].tuck * boost) * clamp(tuck, 0, 1);
  return off > 0 ? 1 / Math.sqrt(1 - Math.min(off, 0.9)) : 1;
}

/**
 * The line a controller's carve axis asks for, in world axes: straight down the map with the axis centred, swinging
 * toward the right of the map as it goes to 1 and the left as it goes to -1, as far as `carveReach`. The mountain
 * falls down the map everywhere, so the middle is always downhill and hard over is always across it. It is a
 * direction for `steer`, a unit long: the rider turns to it no faster than their edge allows, like any other.
 */
export function carveLine(axis: number): Vec {
  const a = (Number.isFinite(axis) ? clamp(axis, -1, 1) : 0) * RIDE_RULES.carveReach;
  return { x: Math.sin(a), y: Math.cos(a) };
}

/**
 * How much of the brake is on, 0..1: none let go, all of it held with no amount given, and for a trigger its travel
 * through `brakeCurve`, so a light squeeze checks speed and a full one is the same stop the key makes.
 */
export function brakeShare(held: boolean, amount?: number): number {
  if (!held) return 0;
  if (amount === undefined || !Number.isFinite(amount) || amount >= 1) return 1;
  return amount <= 0 ? 0 : Math.pow(amount, RIDE_RULES.brakeCurve);
}

/** The steepest uphill grade a rider can still creep up under their own push, as a pitch along the heading. 0 for none. */
export function climbLimit(kind: RiderKind): number {
  const T = RIDE[kind];
  // push * (1 - g / climbGrade) = gravity * g + friction
  const g = (T.push - T.friction) / (T.gravity + T.push / T.climbGrade);
  return Math.max(0, g);
}

/** Tunable. Walking in boots, carrying the skis or the board: slow on the flat, slower the steeper it climbs. */
export const HIKE = {
  /** Metres a second on flat, firm snow. */
  flat: 36,
  /** How quickly a climb slows the walk, and a descent on foot: speed is `flat / (1 + k * grade)`. */
  climb: 3.2,
  descend: 0.9,
  /** Soft snow is slower going on foot. */
  surface: { groomed: 1, tracked: 0.96, 'wind-packed': 0.94, powder: 0.84, deep: 0.7, icy: 0.9 } as Record<Surface, number>,
  /** Effort, 0..1: full at this uphill grade. */
  hardAt: 0.6,
  /** The slowest a stick pushed a little way walks anyone, as a share of the pace the ground allows. */
  creep: 0.25,
} as const;

/**
 * The share of their pace someone on foot, or driving, makes for a movement input `push` long. Keys and a thumbstick
 * hold a direction a unit long or longer, and that is the whole pace, as is walking to a spot with nothing held. A
 * controller's stick pushed part of the way is that part of it, down to `HIKE.creep`. Nothing makes it more than 1.
 */
export function walkShare(push: number): number {
  // A unit direction worked out from two numbers can come a hair short of 1: that is still all of it.
  if (!(push >= 0.01) || push > 1 - 1e-6) return 1;
  return Math.max(push, HIKE.creep);
}

/**
 * Walking speed for a heading. `grade` as in `rideAccel`: negative is uphill. Much slower than riding, and it never
 * gets faster for holding a key: on a steep climb it is a crawl.
 */
export function hikeSpeed(grade: number, surface: Surface): number {
  const k = grade < 0 ? HIKE.climb * -grade : HIKE.descend * grade;
  return (HIKE.flat * HIKE.surface[surface]) / (1 + k);
}

/** 0..1: how hard a walk up this grade is, for a readout. */
export function hikeEffort(grade: number, surface: Surface): number {
  const soft = 1 - HIKE.surface[surface];
  return clamp(Math.max(0, -grade) / HIKE.hardAt + soft, 0, 1);
}

/**
 * How a guest's own top speed changes with the ground: the same pitch and snow terms as `cruiseSpeed`, as a factor
 * around 1. `comfort` is 0..1: how much of soft snow's drag a rider shrugs off.
 */
export function paceFactor(kind: RiderKind, downhill: number, pitch: number, surface: Surface, comfort: number): number {
  const T = RIDE[kind];
  const feel = SNOW[surface];
  const steep = clamp((pitch - REFERENCE_PITCH) / REFERENCE_PITCH, -1, 1.2);
  const glide = feel.glide + (surface === 'deep' ? T.float : 0);
  const soft = glide < 1 ? 1 - (1 - glide) * (1.6 - 1.2 * clamp(comfort, 0, 1)) : glide;
  return (1 + steep * T.pitchGain * Math.max(0, downhill)) * soft;
}

function fly(r: RideState, input: RideInput, dt: number, out: RideResult): void {
  const air = r.air!;
  const stick = Math.hypot(input.steer.x, input.steer.y) >= 0.01 ? input.steer
    : input.carve != null && Math.abs(input.carve) > RIDE_RULES.carveDead ? carveLine(input.carve) : null;
  const aim = stick ? wrap(Math.atan2(stick.y, stick.x) - r.heading) : 0;
  r.heading = wrap(r.heading + clamp(aim * 1.4, -0.5, 0.5) * dt);
  const d = headingVec(r);
  const speed = r.speed;
  r.speed = Math.max(0, speed - Math.min(7, speed * 0.07) * dt);
  const to = { x: r.pos.x + d.x * r.speed * dt, y: r.pos.y + d.y * r.speed * dt };
  // Air clears snow, not closures, trees, cliff bands, buildings or boundary walls.
  if (input.allowed && !input.allowed(to)) {
    out.closed = true;
    haltRide(r);
    return;
  }
  // Whatever lies lower than the rider is under them, not in the way.
  const res = moveThrough(r.pos, to, OBSTACLE.rider, true, air.height);
  const moved = Math.hypot(res.pos.x - r.pos.x, res.pos.y - r.pos.y);
  r.pos = res.pos;
  r.odometer += moved;
  out.moved += moved;
  air.z += (air.vertical - AIR_GRAVITY * dt / 2) * dt;
  air.vertical -= AIR_GRAVITY * dt;
  air.duration += dt;
  air.height = air.z - groundAt(r.pos);
  air.peak = Math.max(air.peak, air.height);
  const pitch = Math.atan2(air.vertical, Math.max(r.speed, 1));
  air.pitch += (clamp(pitch, -0.7, 0.5) - air.pitch) * (1 - Math.exp(-5 * dt));
  // A rider who spots the landing brings their attitude round to the slope below them, as far as they are able.
  if (input.spot && input.spot > 0 && air.vertical < 0) {
    const slope = Math.atan(groundGrade(r.pos, d));
    air.pitch += (slope - air.pitch) * (1 - Math.exp(-4 * clamp(input.spot, 0, 1) * dt));
  }
  if (r.trick) advanceTrick(r.trick, dt);
  if (air.height > 0 && !res.hit) return;

  const sideImpact = res.hit ? speed * Math.max(0, -d.x * res.hit.normal.x - d.y * res.hit.normal.y) : 0;
  if (res.hit) {
    r.lastHit = out.hit = res.hit;
    out.impact = sideImpact;
    if (r.touching <= 0 && sideImpact > RIDE_RULES.bumpAt) r.bumps++;
    r.touching = RIDE_RULES.touchGap;
  }
  const landing = judgeLanding(air, r.speed, groundGrade(r.pos, d), sideImpact, groundAt(r.pos), input.absorb);
  if (res.hit && landing.quality === 'clean') landing.quality = 'rough';
  if (r.trick) {
    // A rotation not brought round, or a grab still held, meets the snow badly whatever the flight was. A rider who
    // lands whatever they start brings it round in time: the trick is done and costs the landing nothing.
    const trick = trickAtTouchdown(r.trick, r.kind);
    if (input.landsTricks && !res.hit) {
      trick.completed = true;
      trick.penalty = 0;
      trick.why = '';
      trick.twist = 0;
      // Set up for the landing by the trick itself, a hit short of the very hardest is ridden away from.
      if (landing.quality === 'fall' && landing.impact <= 45 * (input.absorb ?? 1) * 1.6) landing.quality = 'rough';
      if (landing.quality === 'rough' && landing.impact <= 35 * (input.absorb ?? 1) * 1.25) landing.quality = 'clean';
    }
    if (trick.penalty === 2) landing.quality = 'fall';
    else if (trick.penalty === 1 && landing.quality === 'clean') landing.quality = 'rough';
    out.trick = trick;
    r.trick = null;
  }
  // Off a lip whose landing needs a trick, a rider with none done and brought round has nothing to land it with.
  if (featureById(air.feature)?.trickToLand && !out.trick?.completed) {
    landing.quality = 'fall';
    landing.noTrick = true;
  }
  out.landing = landing;
  r.air = null;
  r.lastLanding = landing.quality;
  r.compression = clamp(0.35 + landing.impact / 48, 0.35, 1);
  if (landing.quality === 'fall') {
    r.tumbles++;
    r.down = RIDE_RULES.tumbleTime;
    r.speed = 0;
    out.tumbled = true;
  } else {
    r.speed *= landing.quality === 'clean' ? 0.97 : res.hit ? 0.28 : 0.64;
  }
}

function substep(r: RideState, input: RideInput, snow: SnowField, dt: number, out: RideResult, pop: boolean): void {
  const T = RIDE[r.kind];
  const slope = slopeAt(r.pos);
  const surface = snow.surfaceAt(r.pos);
  const feel = SNOW[surface];
  r.surface = surface;
  r.pitch = slope.pitch;
  r.phaseTime += dt;
  r.sinceRelease += dt;
  r.pushPose = Math.max(0, r.pushPose - dt);
  r.pushCooldown = Math.max(0, r.pushCooldown - dt);
  r.compression = Math.max(0, r.compression - dt * 3);

  if (r.air) {
    fly(r, input, dt, out);
    return;
  }

  if (r.down > 0) {
    r.down = Math.max(0, r.down - dt);
    r.speed = Math.max(0, r.speed - T.brake * dt);
    r.turnRate = 0;
    r.lean += (0 - r.lean) * (1 - Math.exp(-8 * dt));
    r.intensity = 0;
    r.braking = 0;
    r.tuck = 0;
    r.pushPose = 0;
    r.side = 0;
    r.stalled = 0;
    return;
  }

  // What is being asked: a direction, how firmly, and whether to stop.
  let wx = input.steer.x;
  let wy = input.steer.y;
  let touch = Math.min(1, Math.hypot(wx, wy));
  let limit = Infinity;
  // A controller's carve axis counts only with no direction held, and a tuck only as far as it is asked for.
  const axis = touch < 0.01 && typeof input.carve === 'number' && Number.isFinite(input.carve) ? clamp(input.carve, -1, 1) : null;
  const crouch = typeof input.tuck === 'number' && Number.isFinite(input.tuck) ? clamp(input.tuck, 0, 1) : 0;
  // 0 with the brake off, 1 with it hard on, and between the two for a trigger part of the way in.
  const brake = brakeShare(input.brake, input.brakeAmount);
  // Running on with nothing steered: no line of the rider's own choosing, and no push.
  let coasting = false;
  if (axis !== null && Math.abs(axis) >= RIDE_RULES.carveDead) {
    // Off centre the axis is a line across the hill, steered for like any other.
    const line = carveLine(axis);
    wx = line.x;
    wy = line.y;
    touch = 1;
  } else if (touch < 0.01 && input.target) {
    const dx = input.target.x - r.pos.x;
    const dy = input.target.y - r.pos.y;
    const gap = Math.hypot(dx, dy);
    if (gap < (input.through ? RIDE_RULES.passAt : RIDE_RULES.arriveAt)) {
      out.arrived = true;
    } else {
      // Riding to a spot, the rider looks where they are going: round the end of a rib, to one side of a trunk.
      const aim = wayAround(r.pos, input.target);
      const reach = Math.hypot(aim.x - r.pos.x, aim.y - r.pos.y) || 1;
      wx = (aim.x - r.pos.x) / reach;
      wy = (aim.y - r.pos.y) / reach;
      touch = 1;
      if (!input.through) limit = Math.sqrt(2 * RIDE_RULES.arriveBrake * Math.max(0, gap - RIDE_RULES.arriveAt * 0.5)) + 6;
      // With trunks or boulders close ahead a rider checks their speed and makes short turns between them.
      const ahead = RIDE_RULES.tightLook;
      if (r.speed > RIDE_RULES.tightSpeed * 0.5 && nearestObstacle({ x: r.pos.x + wx * ahead, y: r.pos.y + wy * ahead }, ahead)) limit = Math.min(limit, RIDE_RULES.tightSpeed);
      // Nobody rides a marked line ruler-straight: with room and a hill under them, a rider links turns down it.
      const along = wx * slope.fall.x + wy * slope.fall.y;
      if (gap > RIDE_RULES.weaveFrom && along > RIDE_RULES.weaveDownhill && r.speed > T.pivotAbove * 0.6) {
        const fade = smoothstep(RIDE_RULES.weaveFrom, RIDE_RULES.weaveFrom + 90, gap) * smoothstep(RIDE_RULES.weaveDownhill, 0.75, along);
        const swing = T.weave * fade * Math.sin((r.odometer / T.weaveLength) * Math.PI * 2);
        const c = Math.cos(swing);
        const s = Math.sin(swing);
        const sx = wx * c - wy * s;
        const sy = wx * s + wy * c;
        const probe = T.weaveLength * 0.22;
        if (clearAt({ x: r.pos.x + sx * probe, y: r.pos.y + sy * probe }, OBSTACLE.rider + 2)) {
          wx = sx;
          wy = sy;
        }
      }
    }
  } else if (touch < 0.01 && brake < 1 && (input.push || (r.speed >= RIDE_RULES.standBelow && (axis !== null || crouch >= 0.01)))) {
    // Nothing steered, and going: a centred axis is straight down the map, the middle of every turn, and a tuck
    // on its own holds the line the rider is on. Neither lets the run go, and neither is a push. Any slower, or
    // with the brake hard on, this is what letting go of the keys is.
    wx = axis !== null && !input.push ? 0 : Math.cos(r.heading);
    wy = axis !== null && !input.push ? 1 : Math.sin(r.heading);
    touch = 1;
    coasting = true;
  }
  const steering = touch >= 0.01;
  const riding = steering && brake < 1;

  // Turning. The rider steers toward the line asked for, no faster than the edge will hold at this speed.
  const off = steering ? wrap(Math.atan2(wy, wx) - r.heading) : 0;
  // Where the line asked for runs on the hill: 1 straight down it, 0 across it, -1 straight back up it. Swinging from
  // one traverse to the other is a turn carved through the fall line, however far the stick goes over: it keeps its
  // momentum. Only a line pointed back up the hill is checking speed: asked too sharply it throws the skis or the
  // board sideways, and held against what the edge can make it strains the rider, as far as it points uphill.
  const ask = steering ? (wx * slope.fall.x + wy * slope.fall.y) / (Math.hypot(wx, wy) || 1) : 1;
  const climbing = slope.pitch > 0.02 ? smoothstep(RIDE_RULES.uphillAskFrom, RIDE_RULES.uphillAskTo, ask) : 1;
  const skid = steering && Math.abs(off) > T.skidFrom && r.speed > T.pivotBelow && climbing > 0;
  const firm = RIDE_RULES.analogFloor + (1 - RIDE_RULES.analogFloor) * touch;
  const most = turnLimit(r.kind, r.speed, feel) * (skid ? T.skidTurn : 1);
  // The harder the brake is on, the less of the edge is left to turn with: none at all with it hard on.
  const steered = riding ? clamp(off * T.steerGain, -most, most) * firm : 0;
  const wanted = brake > 0 ? steered * (1 - brake) : steered;
  // Stepping round on the spot answers at once; a carve rolls on to its edge at the rider's own rate.
  const slow = 1 - smoothstep(T.pivotBelow, T.pivotAbove, r.speed);
  const answer = (T.response + (30 - T.response) * slow) * (1 - r.tuck * 0.22);
  r.turnRate += (wanted - r.turnRate) * (1 - Math.exp(-answer * dt));
  let turn = r.turnRate * dt;
  if (steering && Math.abs(turn) > Math.abs(off) && turn * off > 0) {
    turn = off;
    r.turnRate = off / dt;
  }
  r.heading = wrap(r.heading + turn);
  r.strain += ((steering ? Math.abs(off) * climbing : 0) - r.strain) * (1 - Math.exp(-RIDE_RULES.strainRate * dt));

  // Speed. The hill pulls along the heading: with the rider pointed down it, against them pointed up it. Friction and
  // drag take a share whatever the heading, a hard carve scrubs a little more, and the rider's own push only counts
  // from a crawl on easy ground. Nothing gives speed to a rider pointed uphill, so momentum runs out there.
  const hx = Math.cos(r.heading);
  const hy = Math.sin(r.heading);
  const downhill = hx * slope.fall.x + hy * slope.fall.y;
  const grade = slope.pitch * downhill;
  r.grade = grade;
  // A tuck is a way of running straight at speed. An edge set hard, a skid, the brake, a pace being held down or a
  // crawl all stand the rider up out of it.
  const tucked =
    crouch > 0 && riding && brake <= 0 && !skid && input.pace >= 1
      ? crouch * (1 - smoothstep(RIDE_RULES.tuckLeanFrom, RIDE_RULES.tuckLeanTo, Math.abs(r.lean))) * smoothstep(RIDE_RULES.standBelow * 0.5, RIDE_RULES.standBelow * 1.5, r.speed) * (r.pushPose > 0 ? 0 : 1)
      : 0;
  r.tuck = tucked;
  if (input.push && !input.target && brake <= 0 && !skid && r.pushCooldown <= 0 && canPushRide(r.kind, r.speed, grade)) {
    const push = RIDER_PUSH[r.kind];
    r.speed = Math.min(push.speed, r.speed + push.impulse * clamp(1 + grade / push.uphill, 0, 1) / Math.sqrt(feel.drag));
    r.pushSide = r.kind === 'ski' && r.pushSide === 1 ? -1 : 1;
    r.pushPose = PUSH_POSE_SECONDS;
    r.pushCooldown = push.cooldown;
    out.pushed = true;
  }
  let hold = riding ? cruiseSpeed(r.kind, downhill, slope.pitch, feel, surface) * input.pace * firm : 0;
  // Holding the pace down means down from what this ground gives, not from a speed it never would: easing off shows
  // on a gentle run as it does on a steep one.
  if (input.pace < 1 && hold > 0 && grade > 0) hold = Math.min(hold, Math.max(steadySpeed(r.kind, grade, surface), T.pushTo) * input.pace ** 1.1 * firm);
  hold *= 1 - RIDE_RULES.strainScrub * smoothstep(RIDE_RULES.strainFrom, RIDE_RULES.strainTo, r.strain);
  // Down in a tuck the rider lets it run as much faster as the drag they have shed allows, and no faster.
  const tuckBoost = Math.max(1, input.tuckBoost ?? 1);
  if (tucked > 0) hold *= tuckGain(r.kind, tucked, tuckBoost);
  hold = Math.min(hold, limit);
  const before = r.speed;
  const hard = T.brake * Math.sqrt(feel.drag);
  const climb = T.gravity * Math.max(0, -grade);
  if (!riding) {
    // Stopping on purpose: the rider's own edges do the work, and a climb helps. Letting the run go on a steep
    // pitch still slides further than on the flat. A brake part of the way on stops it that much sooner.
    const ease = 1 - 0.35 * slope.pitch * Math.max(0, downhill);
    const letGo = T.settle * feel.drag * ease;
    const shed = brake >= 1 ? hard : brake > 0 ? Math.max(letGo, letGo + (hard - letGo) * brake) : letGo;
    r.speed = Math.max(0, r.speed - (shed + climb) * dt);
  } else {
    // Running on with nothing steered, nobody pushes.
    let v = r.speed + rideAccel(r.kind, r.speed, grade, surface, Math.abs(r.lean), !coasting, undefined, tucked * tuckBoost) * dt;
    if (r.speed > hold) {
      // Carrying more than the rider wants for this line: they check it, and never gain on it.
      const checking = limit < Infinity || input.pace < 1;
      const shed = skid ? T.brake * 0.7 : checking ? RIDE_RULES.arriveBrake * 1.25
        : T.drag * feel.drag * smoothstep(RIDE_RULES.strainFrom, RIDE_RULES.strainTo, r.strain);
      v = Math.min(v, Math.max(hold, r.speed - shed * dt));
    } else {
      v = Math.min(v, hold);
    }
    // The brake part of the way on: that share of what a full stop takes off, and the rest of what the ride would
    // have done. A light squeeze settles at a lower speed on a pitch that would carry more; a firm one stops, later
    // than the brake hard on would.
    if (brake > 0) v = r.speed + (v - r.speed) * (1 - brake) - (hard + climb) * brake * dt;
    r.speed = Math.max(0, v);
  }
  // Asking for speed the ground will not give: pointed up or across, losing speed or stood still with no push left.
  const spent = riding && brake <= 0 && r.speed < RIDE_RULES.stallBelow && r.speed <= before + 1e-9 && pushOf(r.kind, r.speed, grade) + T.gravity * grade < frictionOf(T, feel, surface) + 0.5;
  r.stalled = spent ? r.stalled + dt : 0;
  // Skidding to slow down: all of it thrown sideways or with the brake hard on, and as much as the brake is on short of that.
  const skidding = skid ? 1 : brake;
  r.braking += ((skidding > 0 ? clamp(r.speed / 60, 0, 1) * skidding : 0) - r.braking) * (1 - Math.exp(-12 * dt));

  // Lean follows the sideways pull of the turn.
  const pullSide = clamp((r.turnRate * r.speed) / T.leanAt, -1, 1);
  r.lean += (pullSide - r.lean) * (1 - Math.exp(-T.leanRate * dt));
  const lean = Math.abs(r.lean);
  const rising = Math.abs(pullSide) > lean + 0.03 && pullSide * r.lean >= 0;
  const falling = Math.abs(pullSide) < lean - 0.03 || pullSide * r.lean < 0;
  const side: -1 | 0 | 1 = lean < 0.1 ? 0 : r.lean > 0 ? 1 : -1;
  if (side === 0 && r.side !== 0) r.sinceRelease = 0;
  r.side = side;
  if (lean < RIDE_RULES.rearmAt) r.armed = true;
  if (r.armed && lean >= RIDE_RULES.biteAt && r.speed > 12) {
    r.armed = false;
    r.edge++;
  }
  let phase: TurnPhase;
  if ((brake >= RIDE_RULES.brakeSkid || skid) && r.speed > 10) phase = 'brake';
  else if (side === 0) phase = r.sinceRelease < RIDE_RULES.linkWindow && r.speed > 20 ? 'transition' : 'glide';
  else if (rising) phase = lean < 0.3 ? 'initiate' : lean < 0.58 ? 'engage' : 'carve';
  else if (falling) phase = 'release';
  else phase = lean < 0.3 ? 'initiate' : 'carve';
  if (phase !== r.phase) {
    r.phase = phase;
    r.phaseTime = 0;
  }
  r.intensity = clamp(lean * (0.35 + 0.65 * clamp(r.speed / T.down, 0, 1.2)), 0, 1);

  // Moving, and whatever is in the way.
  const stride = r.speed * dt;
  if (stride <= 1e-6) return;
  const from = r.pos;
  const to = { x: from.x + hx * stride, y: from.y + hy * stride };
  if (input.allowed && !input.allowed(to)) {
    out.closed = true;
    haltRide(r);
    return;
  }
  // A hop: over a log, or a skate-hop on open snow, from much slower than a pop. Its kick is the one asked for, and
  // a skate-hop springs the rider on as it lifts them.
  if (pop && input.hop && r.speed >= HOP_SPEED && !out.landing && !input.target && clearAt(to)) {
    const air = launchRide(from, { x: hx, y: hy }, r.speed, null, input.hop);
    if (air) {
      r.air = air;
      if (input.hopBoost) r.speed = Math.max(r.speed, Math.min(input.hopTo ?? Infinity, r.speed + input.hopBoost));
      r.tuck = r.lean = r.intensity = r.braking = r.turnRate = 0;
      r.side = 0;
      r.phase = 'glide';
      out.launched = true;
      fly(r, input, dt, out);
      return;
    }
  }
  if (r.speed >= POP_SPEED && !out.landing && !input.target && brake < 0.12 && !skid && Math.abs(r.lean) < 0.58 && r.pushPose <= 0) {
    const facing = { x: hx, y: hy };
    const crossed = input.naturalJumps ? crossedFeature(from, to, facing, r.speed) : null;
    // A powder mogul is ridden over, the legs taking the hump, unless it is popped: only a pop takes off from one.
    const feature = crossed?.mogul && !pop ? null : crossed;
    // Popped at a powder mogul's lip: a pop off the mogul, the spring of the pop and of the hump together. Only a
    // mogul's: popping at any other lip is as it always was.
    const near = pop && input.naturalJumps && !feature ? featureAhead(from, facing, MOGUL_POP.reach) : null;
    const mogul = pop && (feature?.mogul ? feature : near?.mogul ? near : null);
    if ((pop || feature) && clearAt(to)) {
      r.air = launchRide(from, facing, r.speed, mogul || feature, mogul ? mogulPopKick(r.speed, mogul) : undefined);
      if (r.air) {
        r.tuck = r.lean = r.intensity = r.braking = r.turnRate = 0;
        r.side = 0;
        r.phase = 'glide';
        out.launched = true;
        fly(r, input, dt, out);
        return;
      }
    }
  }
  const res = moveThrough(from, to, OBSTACLE.rider, true);
  if (res.hit) {
    const n = res.hit.normal;
    const square = Math.max(0, -(hx * n.x + hy * n.y));
    const impact = r.speed * square;
    out.impact = Math.max(out.impact ?? 0, impact);
    r.lastHit = res.hit;
    out.hit = res.hit;
    // Sliding along something is one touch, however long it lasts.
    if (r.touching <= 0 && impact > RIDE_RULES.bumpAt) r.bumps++;
    r.touching = RIDE_RULES.touchGap;
    if (impact > RIDE_RULES.tumbleAt && res.hit.kind !== 'edge') {
      r.down = RIDE_RULES.tumbleTime;
      r.tumbles++;
      r.speed = 0;
      out.tumbled = true;
    } else {
      // What was going into it is lost; what was going along it is kept, less a little for the scrape.
      r.speed *= Math.sqrt(Math.max(0, 1 - square * square)) * (1 - RIDE_RULES.bumpScrub * square * square);
      // Glance off along whatever was hit, so the rider slides past it and does not grind against it.
      const tx = hx - (hx * n.x + hy * n.y) * n.x;
      const ty = hy - (hx * n.x + hy * n.y) * n.y;
      if (Math.hypot(tx, ty) > 0.15 && square < 0.9) {
        const along = Math.atan2(ty, tx);
        r.heading = wrap(r.heading + wrap(along - r.heading) * Math.min(1, 14 * dt + square * 0.5));
      }
    }
  }
  else r.touching = Math.max(0, r.touching - dt);
  const moved = Math.hypot(res.pos.x - from.x, res.pos.y - from.y);
  snow.ride(from, res.pos);
  r.pos = res.pos;
  r.odometer += moved;
  out.moved += moved;

  if (r.speed > 24) {
    const near = nearestObstacle(r.pos, OBSTACLE.brush);
    const prop = near && near.obstacle.prop >= 0 && near.obstacle.kind !== 'boulder' ? near.obstacle.prop : null;
    if (prop !== null && prop !== r.brushed) r.brushes++;
    r.brushed = prop;
  } else {
    r.brushed = null;
  }
}

/**
 * Advance a ride by `dt` seconds. Stepped in slices no longer than `RIDE_RULES.step`, so the run is the same
 * whether the frame that asked for it was long or short.
 */
export function stepRide(r: RideState, input: RideInput, snow: SnowField, dt: number): RideResult {
  const out: RideResult = { moved: 0, hit: null, tumbled: false, arrived: false };
  if (dt <= 0) return out;
  const n = Math.max(1, Math.ceil(dt / RIDE_RULES.step - 1e-9));
  const h = dt / n;
  for (let i = 0; i < n; i++) substep(r, input, snow, h, out, i === 0 && (!!input.pop || !!input.hop));
  return out;
}

/** Stop a rider where they stand: for a hand-over to walking, or a gathered group. */
export function haltRide(r: RideState): void {
  r.speed = 0;
  r.turnRate = 0;
  r.lean = 0;
  r.intensity = 0;
  r.braking = 0;
  r.tuck = 0;
  r.pushPose = r.pushCooldown = 0;
  r.air = null;
  r.trick = null;
  r.compression = 0;
  r.lastLanding = null;
  r.side = 0;
  r.strain = 0;
  r.stalled = 0;
  r.phase = 'glide';
}
