// How a snowmobile drives: a throttle and a brake that come on smoothly, momentum that has to be spent, a hill that
// pulls on it, snow that grips or does not, and a track that digs in when it is asked to climb out of deep powder.
//
// This module is the sled and nothing else. It does not know the mountain, the closures or the trees: whoever
// steps it hands over a `SnowmobileWorld` that answers four questions.
//
//   heightAt(x, y)     how high the snow is. The authority for altitude, pitch, roll and every slope force.
//   snowAt(x, y)       packed, soft or deep.
//   solid(from, to)    did a short straight move hit something solid, and which way does it face?
//   blocked(from, to)  is the sled not allowed to make that move, and why?
//
// Coordinates and angles are the ones the rest of the rules use: world units, +y down the map, `heading` in
// radians with 0 east and a quarter turn straight down the map, positive steering toward the rider's right.
//
// Every number here is a tunable gameplay parameter. Nothing reads a clock or rolls a die: the same state, the
// same inputs and the same world give the same drive, and a frame is stepped in slices no longer than
// `SNOWMOBILE.step`, so a long frame and a short one cover the same ground.
//
// Two ways to drive it, picked by `state.mode` and changeable at any time:
//
//   arcade    quick controls, a sled that goes where it is pointed, holds a sidehill, never rolls over, shrugs
//             off all but the hardest hits and landings, and rocks out of a bog in three shoves.
//   sim-lite  more weight in everything: a slower throttle, wider turns, a sled that slides off a steep soft
//             sidehill and can be rolled on one, lower crash speeds, and a bog that takes patience.

import type { Vec } from './geometry';
import type { Surface } from './snow';

export type SnowmobileMode = 'arcade' | 'sim-lite';

/** What the track is on. Packed is a groomed or wind-hardened surface; deep is untracked snow a sled can sink in. */
export type SnowmobileSnow = 'packed' | 'soft' | 'deep';

/**
 * - `riding`: on the snow and under the rider's control, moving or not.
 * - `airborne`: off the snow. Nothing drives or brakes it until it lands.
 * - `bogged`: the track has dug itself in. It does not travel until it is rocked free or recovered.
 * - `crashed`: stopped by a hard hit or a hard landing. It gets going again on its own after `down` seconds.
 * - `tipped`: on its side on a sidehill (sim-lite only). Righted on its own after `down` seconds.
 */
export type SnowmobileStatus = 'riding' | 'airborne' | 'bogged' | 'crashed' | 'tipped';

/** What the rider is asking for. Used as sent, apart from clamping: anything that is not a number counts as 0. */
export interface SnowmobileInput {
  /** 0..1. */
  throttle: number;
  /**
   * 0..1. Slows the sled while it is going forward. Held at a standstill it selects reverse after
   * `SNOWMOBILE.reverseDelay` and then backs the sled up; the throttle stops it and takes it forward again.
   */
  brake: number;
  /** -1..1, positive toward the rider's right. */
  steer: number;
  /** Compass and marked-route assistance only: make a low-speed alignment before opening the throttle. */
  assistHeading?: number;
}

/** Something solid in the way. */
export interface SnowmobileSolid {
  /** Out of what was hit, toward the sled. Need not be unit length; if it is missing the sled's own line is used. */
  normal: Vec;
  /** The caller's own word for it (`tree`, `building`...), handed back in the `impact` event. */
  kind: string;
}

/** Everything the sled needs to know about where it is. The caller owns all of it. */
export interface SnowmobileWorld {
  /** Height of the snow at a point, in world units. Sampled under the sled and a few metres around it. */
  heightAt(x: number, y: number): number;
  /** The snow at a point. */
  snowAt(x: number, y: number): SnowmobileSnow;
  /**
   * Collision. Asked for every piece of the sled's path, each a straight move no longer than
   * `SNOWMOBILE.sweep`, so nothing thicker than that can be stepped over at any speed or frame length.
   * Return what `to` runs into, or null. A hit taken faster than the mode's `crashSpeed` is a crash; a slower
   * one is a bump the sled slides off. A hit whose normal the sled is already moving along is ignored.
   */
  solid?(from: Vec, to: Vec): SnowmobileSolid | null;
  /**
   * Permission. Asked for the same pieces, before `solid`. Return a short reason the sled may not go from
   * `from` to `to` (a closure, the edge of the map), or null when it may. A refusal is a fence and never a
   * crash: the sled is turned along it, or stopped at it, and is never moved from allowed ground to a refused
   * point. It is also asked about a point on its own (`from` and `to` the same): a sled that is already
   * somewhere refused, because the line moved or it was put there, is let drive so that it can get out.
   */
  blocked?(from: Vec, to: Vec): string | null;
}

/** The whole sled, as plain data: safe to copy, compare and keep in a shared state. */
export interface SnowmobileState {
  mode: SnowmobileMode;
  status: SnowmobileStatus;
  x: number;
  y: number;
  /** Altitude of the sled. Exactly the caller's `heightAt` while it is on the snow; never under it. */
  z: number;
  /** The snow's height under the sled, as last sampled, and how far the sled is above it. */
  ground: number;
  clearance: number;
  /** Radians, world axes: 0 is east, a quarter turn is straight down the map. */
  heading: number;
  /** Velocity over the ground in world units a second, and its length. */
  vx: number;
  vy: number;
  speed: number;
  /** Vertical speed: the rate the snow is rising or falling under the sled, or its own in the air. */
  vz: number;
  /** Speed along the heading, negative backing up, and across it, positive toward the right. */
  forward: number;
  slip: number;
  /** Radians a second, positive toward the right. */
  yawRate: number;
  /** Radians. Nose up is positive pitch; right side down is positive roll. Both follow the snow and ease in the air. */
  pitch: number;
  roll: number;
  /** 0 fully extended to 1 bottomed out, and its rate of change. Rest is `SNOWMOBILE.suspensionRest`. */
  suspension: number;
  suspensionRate: number;
  /** The controls after smoothing. `throttle` is drive in whichever gear is selected; `brake` is what slows it. */
  steer: number;
  throttle: number;
  brake: number;
  /** Reverse is selected, and the seconds the brake has been held at a standstill toward selecting it. */
  reverse: boolean;
  shift: number;
  /** 0..1: how hard the engine is working, for sound. */
  engine: number;
  /** 0..1: how much of the drive the track is throwing away as spin. */
  spin: number;
  /** Seconds off the snow: 0 on it. */
  air: number;
  /** The snow under the track. */
  snow: SnowmobileSnow;
  /** The slope along the heading, positive downhill, and across it, positive where the snow falls away to the right. */
  grade: number;
  sideGrade: number;
  /** 0..1: how far the track has dug in. At 1 the sled is bogged. */
  bog: number;
  /** While bogged, 0..1: how far it has been rocked free, the pedal the last shove was made with, and the seconds since it. */
  rock: number;
  rockDir: -1 | 0 | 1;
  rockBeat: number;
  /** Seconds after getting free in which the track does not dig in again. */
  firm: number;
  /** 0..1: how close a sidehill is to rolling the sled (sim-lite), and the side it went over on. */
  tilt: number;
  tipped: -1 | 0 | 1;
  /** Seconds left before a crashed or tipped sled is back on its track. */
  down: number;
  /** Seconds before another touch of a solid, a refusal or a jolt counts as a new one. */
  touching: number;
  fenced: number;
  jolted: number;
  /** Latches so a held throttle or a long slide gives one cue, not one a frame. */
  revved: boolean;
  loose: boolean;
  /** World units driven, and counts a view can watch for a change. */
  odometer: number;
  bumps: number;
  crashes: number;
  jumps: number;
}

interface Cue {
  /** Where the sled was. */
  at: Vec;
  /** 0..1. */
  strength: number;
}

/**
 * What happened during a step, in order. Each is reported once, when it happens.
 *
 * - `engine`: the throttle was opened from idle (`rev`), or a gear was selected.
 * - `traction`: the track broke loose (`spin`) or the sled started to slide sideways (`slide`).
 * - `rough`: a jolt through the suspension without leaving the snow.
 * - `launch`: the sled has left the snow for more than a hop.
 * - `landing`: back on the snow after `air` seconds. `hard` bottoms the suspension; `crash` stops the sled.
 * - `impact`: something solid. `crash` is true when it was hit fast enough to stop the sled.
 * - `blocked`: the caller refused a move. One per approach to the same fence.
 * - `tip`: rolled onto `side` on a sidehill.
 * - `bog`: the track has dug in and the sled is stuck.
 * - `rock`: a shove that counted toward getting free: `dir` is 1 for the throttle and -1 for the brake.
 * - `recovered`: free of a bog, or back on the track after a crash or a roll.
 */
export type SnowmobileEvent =
  | (Cue & { kind: 'engine'; what: 'rev' | 'reverse' | 'forward' })
  | (Cue & { kind: 'traction'; what: 'spin' | 'slide' })
  | (Cue & { kind: 'rough' })
  | (Cue & { kind: 'launch' })
  | (Cue & { kind: 'landing'; air: number; hard: boolean; crash: boolean })
  | (Cue & { kind: 'impact'; what: string; normal: Vec; crash: boolean })
  | (Cue & { kind: 'blocked'; reason: string })
  | (Cue & { kind: 'tip'; side: -1 | 1 })
  | (Cue & { kind: 'bog' })
  | (Cue & { kind: 'rock'; dir: -1 | 1 })
  | (Cue & { kind: 'recovered'; from: 'bogged' | 'crashed' | 'tipped' });

export interface SnowmobileStep {
  events: SnowmobileEvent[];
  /** World units travelled over the ground. */
  moved: number;
}

export interface SnowmobileSnowFeel {
  label: string;
  /** The share of the sled's traction this snow gives: drive, braking and holding a line all scale with it. */
  grip: number;
  /** The share of the turn rate the skis get. */
  steer: number;
  /** What moving through it costs at any speed, in world units a second squared. */
  drag: number;
  /** The share of top speed the sled reaches on the flat. */
  top: number;
  /** How readily a working track digs in at a crawl: 0 never. */
  sink: number;
}

/** Tunable. The three snows are the whole difference the surface makes. */
export const SNOWMOBILE_SNOW: Record<SnowmobileSnow, SnowmobileSnowFeel> = {
  packed: { label: 'Packed', grip: 1, steer: 1, drag: 14, top: 1, sink: 0 },
  soft: { label: 'Soft', grip: 0.78, steer: 0.86, drag: 34, top: 0.82, sink: 0.1 },
  deep: { label: 'Deep', grip: 0.5, steer: 0.66, drag: 62, top: 0.6, sink: 1 },
};

const SNOW_FOR: Record<Surface, SnowmobileSnow> = {
  groomed: 'packed',
  'wind-packed': 'packed',
  tracked: 'soft',
  powder: 'soft',
  deep: 'deep',
};

/** The sled's snow for one of the riding surfaces in snow.ts. A caller is free to decide it some other way. */
export function snowmobileSnow(surface: Surface): SnowmobileSnow {
  return SNOW_FOR[surface];
}

export interface SnowmobileTuning {
  label: string;
  /** Speed on flat packed snow with the throttle open, and the most it backs up at, in world units a second. */
  topSpeed: number;
  reverseSpeed: number;
  /** What the engine gives from a standstill, and the most the track can put down on packed flat snow. */
  accel: number;
  traction: number;
  /** Full braking, and what a shut throttle takes off a moving sled, in world units a second squared. */
  brake: number;
  coast: number;
  /** What holds a stopped sled on a hill with the throttle shut. It fades out by `SNOWMOBILE.holdFade`. */
  hold: number;
  /** How quickly the controls answer, per second. */
  throttleUp: number;
  throttleDown: number;
  brakeUp: number;
  steerRate: number;
  yawResponse: number;
  /** Turn radius at a crawl, and what each unit of speed adds to it. */
  radius: number;
  radiusPerSpeed: number;
  /** Sideways hold on packed flat snow, in world units a second squared. Asked for more, the sled slides. */
  sideGrip: number;
  /** Radians a second of yaw the rider can put in off the snow. */
  airSteer: number;
  /** The closing speed with the snow that bottoms the suspension, the one that is a crash, and the speed a full hard landing costs. */
  hardLanding: number;
  crashLanding: number;
  landScrub: number;
  /** The closing speed with something solid that is a crash, and how long a crash keeps the sled down. */
  crashSpeed: number;
  crashSeconds: number;
  /** The sidehill, as rise over run, that starts to roll the sled, and how long a roll keeps it down. */
  tipAt: number;
  tipSeconds: number;
  /**
   * The track only digs in under this speed (a `SNOWMOBILE.reverseShare` of it backing up); how fast it does at a
   * standstill in deep snow with the throttle open, per second.
   */
  bogSpeed: number;
  bogRate: number;
  /**
   * What each shove adds toward getting free, what holding one adds a second, and the speed it comes out with. A
   * shove is the other pedal, or the same one let go and pressed again; the pedal that dug it in is not one.
   */
  rockGain: number;
  rockHold: number;
  rockKick: number;
  /** Seconds after getting free before the track can dig in again. */
  firm: number;
}

/** Tunable. The two columns are the whole difference between the two ways to drive. */
export const SNOWMOBILE_MODE: Record<SnowmobileMode, SnowmobileTuning> = {
  arcade: {
    label: 'Arcade',
    topSpeed: 300,
    reverseSpeed: 80,
    accel: 260,
    traction: 300,
    brake: 340,
    coast: 46,
    hold: 230,
    throttleUp: 7,
    throttleDown: 9,
    brakeUp: 12,
    steerRate: 9,
    yawResponse: 10,
    radius: 14,
    radiusPerSpeed: 0.5,
    sideGrip: 520,
    airSteer: 0.9,
    hardLanding: 230,
    crashLanding: 400,
    landScrub: 0.12,
    crashSpeed: 170,
    crashSeconds: 0.9,
    tipAt: Infinity,
    tipSeconds: 1.2,
    bogSpeed: 14,
    bogRate: 0.55,
    rockGain: 0.34,
    rockHold: 0.14,
    rockKick: 44,
    firm: 2.5,
  },
  'sim-lite': {
    label: 'Simulation Lite',
    topSpeed: 300,
    reverseSpeed: 60,
    accel: 205,
    traction: 250,
    brake: 270,
    coast: 24,
    hold: 80,
    throttleUp: 4,
    throttleDown: 6,
    brakeUp: 8,
    steerRate: 6,
    yawResponse: 6,
    radius: 38,
    radiusPerSpeed: 0.62,
    sideGrip: 300,
    airSteer: 0.25,
    hardLanding: 180,
    crashLanding: 290,
    landScrub: 0.3,
    crashSpeed: 110,
    crashSeconds: 1.8,
    tipAt: 0.85,
    tipSeconds: 2.6,
    bogSpeed: 24,
    bogRate: 0.9,
    rockGain: 0.21,
    rockHold: 0.08,
    rockKick: 30,
    firm: 1.5,
  },
};

/** Tunable rules that hold in both modes. */
export const SNOWMOBILE = {
  /** Largest slice the sled is stepped in, and the longest frame it will make up for, in seconds. */
  step: 1 / 120,
  maxFrame: 0.25,
  /** Longest straight move handed to `solid` and `blocked`, in world units. */
  sweep: 4,
  /** How far ahead, behind and to each side the snow's height is read to find the slope under the sled. */
  stencil: 12,
  /** The steepest slope the sled will believe, as rise over run. */
  maxGradient: 4,
  /** What the hill adds, or takes, on a sheer slope, in world units a second squared. */
  gravity: 280,
  /** What pulls the sled down out of the air. Heavier than the hill's pull, so a hop is short. */
  airGravity: 520,
  /** Drag that grows with the square of speed. */
  airDrag: 0.0009,
  /** No sled goes faster than this over the ground, whatever the hill. */
  maxSpeed: 480,
  /** A pedal further in than this is being asked for. */
  pedal: 0.1,
  /** Reverse, and forward again, can only be selected under this speed; the brake has to be held this long first. */
  reverseBelow: 10,
  reverseDelay: 0.25,
  /** The share of the engine's push available backing up. */
  reverseShare: 0.55,
  /** How quickly a released brake lets go, per second. */
  brakeDown: 14,
  /** The share of the track's grip the brake can use. */
  brakeGrip: 1.4,
  /** A shut throttle holds a stopped sled on a hill; by this speed it has let go. */
  holdFade: 24,
  /** Under this speed, a sled with nothing pushing it harder than the snow holds it is stopped. */
  rest: 0.5,
  /** Sideways slip bleeds off at this rate a second even where the snow cannot hold the sled. */
  sideDrag: 1.5,
  /** Sideways pull that puts the rider at full lean into a turn, and the lean itself, in radians. */
  leanAt: 420,
  lean: 0.2,
  /** How quickly pitch and roll follow the snow, and the flight path in the air, per second. */
  attitude: 12,
  airAttitude: 4,
  airPitch: 0.5,
  /** Suspension: where it rests on the snow and in the air, its spring and damping, and what jolts and landings add. */
  suspensionRest: 0.3,
  suspensionAir: 0.05,
  spring: 220,
  damping: 17,
  joltKick: 5,
  joltScale: 120,
  landKick: 11,
  /** A change in the snow's vertical speed this sharp is a jolt worth a cue, and how long before the next one. */
  roughAt: 45,
  roughQuiet: 0.35,
  /**
   * The sled leaves the snow when the snow drops away this much faster than the sled can fall, and only above
   * `airSpeed`. An acceleration test, so it is the same crest at any frame length.
   */
  liftoff: 30,
  airSpeed: 40,
  /** The most vertical speed the snow can give the sled, and the fastest it falls. */
  maxVertical: 320,
  maxFall: 620,
  /** The sled is never further above the snow than this, nor off it for longer than this. */
  maxClearance: 160,
  maxAir: 4,
  /** Air shorter than this is a hop: no launch or landing cue unless it lands hard. */
  hop: 0.12,
  /** A closing speed with the snow under this is not a landing worth mentioning. */
  softLanding: 40,
  /** Snow that rises more than `stepUp` in one move, steeper than `wallGrade`, is a wall and not a slope. */
  // The authored Ridge Road crosses a ~4-unit seam in the mountain heightfield.
  // Treat it as a bump; real walls still exceed this threshold or hit the solid geometry first.
  stepUp: 7,
  wallGrade: 3,
  /** A bump: what bounces back, what a full-strength scrape costs, and the slowest touch worth a cue. */
  bounce: 0.2,
  scrape: 0.35,
  bumpSpeed: 8,
  touchQuiet: 0.3,
  /** The most straight pieces one slice of travel is cut into. */
  pieces: 8,
  /**
   * A refusal: how finely the line is looked for along the refused move, how far to each side the sled feels for a
   * way along it and at which angles, what the turn costs, and how long before another cue.
   */
  fenceSearch: 5,
  fenceProbe: 1,
  fenceAngles: [Math.PI / 6, Math.PI / 3, (4 * Math.PI) / 9],
  fenceScrub: 0.1,
  fenceQuiet: 0.6,
  /**
   * How quickly a sled pressed against a wall or a fence swings round to run along it, per second. A wall met
   * squarer than `squareOn` does not turn it: it stops there until it is backed away.
   */
  swing: 6,
  squareOn: 0.2,
  /** The track does not dig at all under `bogFrom` of the throttle, and digs in full from `bogFull`. */
  bogFrom: 0.3,
  bogFull: 0.7,
  /** How much a dug-in track adds to the snow's drag and takes off its grip, and how fast it clears once moving. */
  bogDrag: 0.8,
  bogGrip: 0.35,
  bogEase: 0.5,
  /** What is left of the bog when the sled gets free. */
  bogAfter: 0.3,
  /**
   * A shove is a pedal pressed past `rockPress` the other way from the last one, or pressed again after being let
   * go, and no sooner than `rockBeat` after the last. With no pedal the rocking dies away at `rockEase` a second.
   */
  rockPress: 0.5,
  rockBeat: 0.18,
  rockEase: 0.04,
  /** Cornering counts this much toward a roll; the meter fills and empties at these rates. */
  tipCorner: 0.5,
  tipRate: 4,
  tipEase: 2,
  tipRoll: 1.3,
  /** The track is spinning, or the sled sliding, enough to say so; and little enough to say so again. */
  spinCue: 0.3,
  spinQuiet: 0.1,
  slideCue: 60,
  slideQuiet: 20,
  /** The throttle opened this far from below `revOff` is a rev. */
  revOn: 0.6,
  revOff: 0.2,
} as const;

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const share = (v: number): number => (Number.isFinite(v) ? clamp(v, 0, 1) : 0);
const axis = (v: number): number => (Number.isFinite(v) ? clamp(v, -1, 1) : 0);
const wrap = (a: number): number => (a > Math.PI ? a - 2 * Math.PI : a < -Math.PI ? a + 2 * Math.PI : a);
const smooth = (t: number): number => {
  const u = clamp(t, 0, 1);
  return u * u * (3 - 2 * u);
};

/** Move `v` toward `to` at `rate` a second: the same curve however the time is sliced. */
function ease(v: number, to: number, rate: number, h: number): number {
  const next = to + (v - to) * Math.exp(-rate * h);
  return Math.abs(next - to) < 1e-5 ? to : next;
}

function heightOf(world: SnowmobileWorld, x: number, y: number, fallback: number): number {
  const h = world.heightAt(x, y);
  return Number.isFinite(h) ? h : fallback;
}

function snowOf(world: SnowmobileWorld, x: number, y: number): SnowmobileSnow {
  const snow = world.snowAt(x, y);
  return snow === 'soft' || snow === 'deep' ? snow : 'packed';
}

const tuningOf = (s: SnowmobileState): SnowmobileTuning => SNOWMOBILE_MODE[s.mode] ?? SNOWMOBILE_MODE.arcade;
const here = (s: SnowmobileState): Vec => ({ x: s.x, y: s.y });

/** The heading for a facing vector, in the sled's own units. */
export const snowmobileHeading = (facing: Vec): number => Math.atan2(facing.y, facing.x);

/** Unit vector the sled is pointed along. */
export const snowmobileFacing = (s: SnowmobileState): Vec => ({ x: Math.cos(s.heading), y: Math.sin(s.heading) });

/**
 * A parked sled at `at`, pointed along `heading`. Its altitude is 0 until it is stepped or seated: call
 * `seatSnowmobile` to put it on the snow straight away.
 */
export function newSnowmobile(at: Vec, heading = -Math.PI / 2, mode: SnowmobileMode = 'arcade'): SnowmobileState {
  return {
    mode,
    status: 'riding',
    x: at.x,
    y: at.y,
    z: 0,
    ground: 0,
    clearance: 0,
    heading: wrap(Number.isFinite(heading) ? Math.atan2(Math.sin(heading), Math.cos(heading)) : 0),
    vx: 0,
    vy: 0,
    speed: 0,
    vz: 0,
    forward: 0,
    slip: 0,
    yawRate: 0,
    pitch: 0,
    roll: 0,
    suspension: SNOWMOBILE.suspensionRest,
    suspensionRate: 0,
    steer: 0,
    throttle: 0,
    brake: 0,
    reverse: false,
    shift: 0,
    engine: 0,
    spin: 0,
    air: 0,
    snow: 'packed',
    grade: 0,
    sideGrade: 0,
    bog: 0,
    rock: 0,
    rockDir: 0,
    rockBeat: 0,
    firm: 0,
    tilt: 0,
    tipped: 0,
    down: 0,
    touching: 0,
    fenced: 0,
    jolted: 0,
    revved: false,
    loose: false,
    odometer: 0,
    bumps: 0,
    crashes: 0,
    jumps: 0,
  };
}

/** Stop the sled where it is, on its track and out of any trouble: for a dismount or a hand-over. It keeps its place and heading. */
export function haltSnowmobile(s: SnowmobileState): void {
  s.status = 'riding';
  s.vx = s.vy = s.vz = s.speed = s.forward = s.slip = s.yawRate = 0;
  s.steer = s.throttle = s.brake = s.engine = s.spin = 0;
  s.reverse = false;
  s.shift = s.air = s.clearance = 0;
  s.z = s.ground;
  s.bog = s.rock = s.rockBeat = s.firm = s.tilt = s.down = 0;
  s.rockDir = s.tipped = 0;
  s.touching = s.fenced = s.jolted = 0;
  s.revved = s.loose = false;
  s.suspension = SNOWMOBILE.suspensionRest;
  s.suspensionRate = 0;
}

interface Slope {
  /** Rise over run ahead and to the right, and the cosine of the slope's angle. */
  ahead: number;
  right: number;
  level: number;
}

function slopeUnder(s: SnowmobileState, world: SnowmobileWorld, fx: number, fy: number): Slope {
  const d = SNOWMOBILE.stencil;
  const g = SNOWMOBILE.maxGradient;
  const front = heightOf(world, s.x + fx * d, s.y + fy * d, s.ground);
  const back = heightOf(world, s.x - fx * d, s.y - fy * d, s.ground);
  const right = heightOf(world, s.x - fy * d, s.y + fx * d, s.ground);
  const left = heightOf(world, s.x + fy * d, s.y - fx * d, s.ground);
  const ahead = clamp((front - back) / (2 * d), -g, g);
  const across = clamp((right - left) / (2 * d), -g, g);
  return { ahead, right: across, level: 1 / Math.sqrt(1 + ahead * ahead + across * across) };
}

/**
 * Put a stopped sled on the snow where it stands, level with the slope: after it is created, moved by hand
 * or mounted. Give `at` or `heading` to move or turn it first.
 */
export function seatSnowmobile(s: SnowmobileState, world: SnowmobileWorld, at?: Vec, heading?: number): void {
  if (at) {
    s.x = at.x;
    s.y = at.y;
  }
  if (heading !== undefined && Number.isFinite(heading)) s.heading = wrap(Math.atan2(Math.sin(heading), Math.cos(heading)));
  haltSnowmobile(s);
  s.ground = heightOf(world, s.x, s.y, Number.isFinite(s.ground) ? s.ground : 0);
  s.z = s.ground;
  const slope = slopeUnder(s, world, Math.cos(s.heading), Math.sin(s.heading));
  s.pitch = Math.atan(slope.ahead);
  s.roll = Math.atan(-slope.right);
  s.grade = -slope.ahead;
  s.sideGrade = -slope.right;
  s.snow = snowOf(world, s.x, s.y);
}

function upright(s: SnowmobileState, from: 'bogged' | 'crashed' | 'tipped'): SnowmobileEvent {
  const firm = tuningOf(s).firm;
  s.status = 'riding';
  s.vx = s.vy = s.vz = s.yawRate = 0;
  s.z = s.ground;
  s.air = 0;
  s.down = s.tilt = s.rock = s.rockBeat = 0;
  s.tipped = s.rockDir = 0;
  s.bog = Math.min(s.bog, SNOWMOBILE.bogAfter);
  s.firm = firm;
  s.shift = 0;
  s.revved = s.throttle >= SNOWMOBILE.revOff;
  return { kind: 'recovered', from, at: here(s), strength: 1 };
}

/**
 * Get a stuck sled going by hand, at once: dug out of a bog, or put back on its track after a crash or a roll.
 * It stays where it is, stopped. Returns the `recovered` event, or null when there was nothing to recover from.
 */
export function recoverSnowmobile(s: SnowmobileState): SnowmobileEvent | null {
  if (s.status !== 'bogged' && s.status !== 'crashed' && s.status !== 'tipped') return null;
  const from = s.status;
  if (from === 'bogged') s.bog = 0;
  s.reverse = false;
  return upright(s, from);
}

function crash(s: SnowmobileState, T: SnowmobileTuning): void {
  s.status = 'crashed';
  s.down = T.crashSeconds;
  s.vx = s.vy = 0;
  s.yawRate = 0;
  s.crashes++;
}

/** Turn the sled toward the line it is being carried along, whichever end of it is nearer that line. */
function swing(s: SnowmobileState, ux: number, uy: number, h: number): void {
  const way = Math.cos(s.heading) * ux + Math.sin(s.heading) * uy < 0 ? -1 : 1;
  const off = wrap(Math.atan2(uy * way, ux * way) - s.heading);
  s.heading = wrap(s.heading + off * (1 - Math.exp(-SNOWMOBILE.swing * h)));
}

/** Something solid at the end of a move. True when it stopped the move. */
function strike(s: SnowmobileState, T: SnowmobileTuning, hit: SnowmobileSolid, h: number, out: SnowmobileStep): boolean {
  const R = SNOWMOBILE;
  const speed = Math.hypot(s.vx, s.vy);
  let nx = hit.normal ? hit.normal.x : Number.NaN;
  let ny = hit.normal ? hit.normal.y : Number.NaN;
  const len = Math.hypot(nx, ny);
  if (Number.isFinite(len) && len > 1e-6) {
    nx /= len;
    ny /= len;
  } else if (speed > 1e-9) {
    nx = -s.vx / speed;
    ny = -s.vy / speed;
  } else {
    return true;
  }
  const closing = -(s.vx * nx + s.vy * ny);
  // Already moving clear of it, or along it: let the sled go, so it can always back out of an overlap.
  if (closing <= 0) return false;
  const what = typeof hit.kind === 'string' ? hit.kind : 'solid';
  if (closing >= T.crashSpeed) {
    crash(s, T);
    out.events.push({ kind: 'impact', what, normal: { x: nx, y: ny }, crash: true, at: here(s), strength: 1 });
    return true;
  }
  const strength = closing / T.crashSpeed;
  const keep = 1 - R.scrape * strength;
  s.vx = (s.vx + (1 + R.bounce) * closing * nx) * keep;
  s.vy = (s.vy + (1 + R.bounce) * closing * ny) * keep;
  if (s.touching <= 0 && closing >= R.bumpSpeed) {
    s.bumps++;
    out.events.push({ kind: 'impact', what, normal: { x: nx, y: ny }, crash: false, at: here(s), strength });
  }
  s.touching = R.touchQuiet;
  // Glanced off, the sled comes round to run along what it hit.
  if (Math.abs(Math.sin(s.heading) * nx - Math.cos(s.heading) * ny) >= R.squareOn) swing(s, -ny, nx, h);
  return true;
}

/**
 * A refused move. The sled goes as far along it as it may, which finds the line; then it is turned along the line
 * if either side is open, or stopped where it is. Returns how far it went.
 */
function fence(s: SnowmobileState, world: SnowmobileWorld, T: SnowmobileTuning, from: Vec, dx: number, dy: number, reason: string, t: number, out: SnowmobileStep): number {
  const R = SNOWMOBILE;
  const refused = (a: Vec, b: Vec): boolean => typeof world.blocked?.(a, b) === 'string';
  const len = Math.hypot(dx, dy);
  const speed = Math.hypot(s.vx, s.vy);
  if (s.fenced <= 0) out.events.push({ kind: 'blocked', reason, at: here(s), strength: clamp(speed / T.topSpeed, 0, 1) });
  s.fenced = R.fenceQuiet;
  // A sled already where it may not be, because the line moved or it was put there, is let go so that it can leave.
  if (refused(from, from)) {
    if (world.solid?.(from, { x: from.x + dx, y: from.y + dy })) {
      s.vx = s.vy = 0;
      return 0;
    }
    s.x = from.x + dx;
    s.y = from.y + dy;
    return len;
  }
  let reach = 0;
  for (let i = 0, span = 0.5; i < R.fenceSearch; i++, span /= 2) {
    const to = { x: from.x + dx * (reach + span), y: from.y + dy * (reach + span) };
    if (!refused(from, to) && !world.solid?.(from, to)) reach += span;
  }
  const at = { x: from.x + dx * reach, y: from.y + dy * reach };
  s.x = at.x;
  s.y = at.y;
  // The side the rider is steering for is tried first; with the bars straight, the right.
  const first = s.steer < 0 ? -1 : 1;
  for (const angle of R.fenceAngles) {
    for (const side of [first, -first]) {
      const c = Math.cos(angle);
      const k = Math.sin(angle) * side;
      const ux = (dx * c - dy * k) / len;
      const uy = (dx * k + dy * c) / len;
      if (refused(at, { x: at.x + ux * R.fenceProbe, y: at.y + uy * R.fenceProbe })) continue;
      const slide = len * (1 - reach) * c;
      const to = { x: at.x + ux * slide, y: at.y + uy * slide };
      if (refused(at, to) || world.solid?.(at, to)) continue;
      const kept = speed * c * (1 - R.fenceScrub);
      s.vx = ux * kept;
      s.vy = uy * kept;
      s.x = to.x;
      s.y = to.y;
      swing(s, ux, uy, t);
      return len * reach + slide;
    }
  }
  // Square on, or in a corner: it stops at the line.
  s.vx = s.vy = 0;
  return len * reach;
}

/**
 * Carry the sled along its velocity for one slice, a short piece at a time, asking the caller about each. A bump
 * costs no time: what is left of the slice is spent on the line the sled was knocked onto, so it slides along a
 * wall instead of stopping against it.
 */
function travel(s: SnowmobileState, world: SnowmobileWorld, T: SnowmobileTuning, h: number, out: SnowmobileStep): number {
  const R = SNOWMOBILE;
  const status = s.status;
  let left = h;
  let moved = 0;
  let knocks = 0;
  for (let piece = 0; piece < R.pieces && left > 1e-12; piece++) {
    const speed = Math.hypot(s.vx, s.vy);
    if (speed < 1e-9) break;
    const t = Math.min(left, R.sweep / speed);
    const from = here(s);
    const to = { x: s.x + s.vx * t, y: s.y + s.vy * t };
    const reason = world.blocked ? world.blocked(from, to) : null;
    if (typeof reason === 'string') {
      moved += fence(s, world, T, from, s.vx * t, s.vy * t, reason, t, out);
      left -= t;
      continue;
    }
    const hit = world.solid ? world.solid(from, to) : null;
    if (hit && strike(s, T, hit, h, out)) {
      if (s.status !== status || ++knocks > 1) break;
      continue;
    }
    s.x = to.x;
    s.y = to.y;
    moved += speed * t;
    left -= t;
  }
  return moved;
}

/** Crashed or on its side: nothing drives it. It finishes falling if it was hit in the air, then waits out `down`. */
function lie(s: SnowmobileState, h: number, out: SnowmobileStep): void {
  const R = SNOWMOBILE;
  s.vx = s.vy = 0;
  s.yawRate = 0;
  s.throttle = ease(s.throttle, 0, R.brakeDown, h);
  s.brake = ease(s.brake, 0, R.brakeDown, h);
  s.steer = ease(s.steer, 0, R.brakeDown, h);
  s.spin = ease(s.spin, 0, R.brakeDown, h);
  s.engine = ease(s.engine, 0.12, 8, h);
  if (s.z > s.ground) {
    s.vz = Math.max(-R.maxFall, s.vz - R.airGravity * h);
    s.z = Math.max(s.ground, s.z + s.vz * h);
    s.air += h;
  }
  if (s.z <= s.ground) {
    s.z = s.ground;
    s.vz = 0;
    s.air = 0;
  }
  if (s.tipped !== 0) s.roll = ease(s.roll, s.tipped * R.tipRoll, R.airAttitude, h);
  s.down -= h;
  if (s.down <= 0 && s.z <= s.ground) out.events.push(upright(s, s.status === 'tipped' ? 'tipped' : 'crashed'));
}

/** Bogged: the sled goes nowhere. Shoves one way and then the other rock it free; so, slowly, does holding one. */
function rockFree(s: SnowmobileState, p: SnowmobileInput, T: SnowmobileTuning, h: number, out: SnowmobileStep): void {
  const R = SNOWMOBILE;
  s.vx = s.vy = s.vz = 0;
  s.yawRate = 0;
  s.z = s.ground;
  const push: -1 | 0 | 1 = p.throttle >= R.rockPress ? 1 : p.brake >= R.rockPress ? -1 : 0;
  s.rockBeat += h;
  if (push === 0 && s.rockBeat >= R.rockBeat) s.rockDir = 0;
  if (push !== 0) {
    if (push !== s.rockDir && s.rockBeat >= R.rockBeat) {
      s.rockDir = push;
      s.rockBeat = 0;
      s.rock += T.rockGain;
      s.suspensionRate += R.joltKick * 0.5;
      out.events.push({ kind: 'rock', dir: push, at: here(s), strength: clamp(s.rock, 0, 1) });
    }
    s.rock += T.rockHold * h;
  } else {
    s.rock = Math.max(0, s.rock - R.rockEase * h);
  }
  s.throttle = ease(s.throttle, push !== 0 ? 1 : 0, T.throttleUp, h);
  s.brake = ease(s.brake, 0, R.brakeDown, h);
  s.steer = ease(s.steer, p.steer, T.steerRate, h);
  s.spin = ease(s.spin, push !== 0 ? 0.85 : 0, 10, h);
  s.engine = ease(s.engine, 0.12 + 0.88 * s.throttle, 8, h);
  if (s.rock < 1 || push === 0) return;
  out.events.push(upright(s, 'bogged'));
  s.reverse = push < 0;
  s.vx = Math.cos(s.heading) * push * T.rockKick;
  s.vy = Math.sin(s.heading) * push * T.rockKick;
}

/** On the snow or in the air, and under the rider's control. */
function ride(s: SnowmobileState, p: SnowmobileInput, world: SnowmobileWorld, T: SnowmobileTuning, h: number, out: SnowmobileStep): void {
  const R = SNOWMOBILE;
  const grounded = s.status === 'riding';
  let fx = Math.cos(s.heading);
  let fy = Math.sin(s.heading);
  let vf = s.vx * fx + s.vy * fy;
  let vl = -s.vx * fy + s.vy * fx;

  // The gears. The brake held at a standstill becomes reverse; the throttle at a standstill takes it back.
  const stopped = grounded && Math.abs(vf) < R.reverseBelow;
  if (!s.reverse) {
    if (p.assistHeading === undefined && stopped && p.brake > R.pedal && p.throttle < R.pedal) {
      s.shift += h;
      if (s.shift >= R.reverseDelay) {
        s.reverse = true;
        s.shift = 0;
        out.events.push({ kind: 'engine', what: 'reverse', at: here(s), strength: p.brake });
      }
    } else {
      s.shift = 0;
    }
  } else if (stopped && p.throttle > R.pedal && p.brake < R.pedal) {
    s.reverse = false;
    s.shift = 0;
    out.events.push({ kind: 'engine', what: 'forward', at: here(s), strength: p.throttle });
  }
  const go = s.reverse ? p.brake : p.throttle;
  const stop = s.reverse ? p.throttle : p.brake;
  s.throttle = ease(s.throttle, go, go > s.throttle ? T.throttleUp : T.throttleDown, h);
  s.brake = ease(s.brake, stop, stop > s.brake ? T.brakeUp : R.brakeDown, h);
  s.steer = ease(s.steer, p.steer, T.steerRate, h);
  if (go >= R.revOn && !s.revved) {
    s.revved = true;
    out.events.push({ kind: 'engine', what: 'rev', at: here(s), strength: go });
  } else if (go <= R.revOff) {
    s.revved = false;
  }

  const slope = slopeUnder(s, world, fx, fy);
  const kind = snowOf(world, s.x, s.y);
  const snow = SNOWMOBILE_SNOW[kind];
  s.snow = kind;
  s.grade = -slope.ahead;
  s.sideGrade = -slope.right;
  // The same slope in world axes, for meeting the snow again after the sled has turned or been knocked off its line.
  const slopeX = slope.ahead * fx - slope.right * fy;
  const slopeY = slope.ahead * fy + slope.right * fx;
  const dir = s.reverse ? -1 : 1;
  let lateral = 0;

  if (grounded) {
    // Steering. The sled turns about its skis, so it needs to be moving, and backing up it turns the other way.
    const yaw = p.assistHeading !== undefined && Math.abs(vf) < 70
      ? clamp(wrap(p.assistHeading - s.heading) * 6, -3.2, 3.2)
      : (s.steer * snow.steer * vf) / (T.radius + Math.abs(vf) * T.radiusPerSpeed);
    s.yawRate = ease(s.yawRate, yaw, T.yawResponse, h);
    const turn = s.yawRate * h;
    // The snow carries the sled's momentum round with the skis as far as it can hold; the rest goes straight on
    // and shows up as slip.
    // At a crawl the Arcade skis can hold a prepared sidehill; this does not increase
    // longitudinal thrust or high-speed cornering grip, or change the terrain wall test.
    const edgeHold = s.mode === 'arcade' && kind === 'packed' ? 390 * (1 - smooth(Math.abs(vf) / 55)) : 0;
    const budget = (T.sideGrip + edgeHold) * snow.grip * slope.level;
    lateral = vf * s.yawRate;
    const need = Math.abs(lateral);
    const held = need > budget ? budget / need : 1;
    s.heading = wrap(s.heading + turn);
    fx = Math.cos(s.heading);
    fy = Math.sin(s.heading);
    const lost = turn * (1 - held);
    if (lost !== 0) {
      const c = Math.cos(lost);
      const k = Math.sin(lost);
      const f = vf * c + vl * k;
      vl = -vf * k + vl * c;
      vf = f;
    }

    // Across the heading: the hill pulls the sled down a sidehill and whatever grip the turn has not used holds it.
    const pull = -R.gravity * slope.right * slope.level;
    const spare = Math.max(0, budget - need);
    if (need <= budget && Math.abs(vl) < R.rest && Math.abs(pull) <= spare) {
      vl = 0;
    } else {
      vl += pull * h;
      const cut = spare * h;
      vl = Math.abs(vl) <= cut ? 0 : vl - Math.sign(vl) * cut;
      vl *= Math.exp(-R.sideDrag * h);
    }

    // Along the heading: the hill, the engine through whatever the track can put down, and everything that slows it.
    const top = (s.reverse ? T.reverseSpeed : T.topSpeed) * snow.top;
    const u = Math.max(0, (vf * dir) / top);
    const atTop = snow.drag + R.airDrag * top * top;
    const power = (s.reverse ? R.reverseShare : 1) * T.accel;
    // Full push from a standstill, falling off to exactly what the snow and the air take at top speed.
    const asked = s.throttle * Math.max(0, power * (1 - u * u) + atTop * u * u);
    const limit = T.traction * snow.grip * slope.level * (1 - R.bogGrip * s.bog);
    const thrust = Math.min(asked, limit);
    s.spin = ease(s.spin, asked > 1e-6 ? 1 - thrust / asked : 0, 14, h);
    const push = -R.gravity * slope.ahead * slope.level + dir * thrust;
    const shut = 1 - s.throttle;
    const resist = snow.drag * (1 + R.bogDrag * s.bog)
      + R.airDrag * vf * vf
      + shut * T.coast + T.hold * (1 - smooth(s.throttle / .28)) * (1 - smooth(Math.abs(vf) / R.holdFade))
      + s.brake * Math.min(T.brake, T.traction * snow.grip * slope.level * R.brakeGrip);
    if (Math.abs(vf) < R.rest && Math.abs(push) <= resist) {
      vf = 0;
    } else {
      // What slows the sled can stop it within a slice but never send it the other way.
      const v = vf + push * h;
      const cut = resist * h;
      vf = Math.abs(v) <= cut ? 0 : v - Math.sign(v) * cut;
    }

    // A working track at a crawl digs in. Speed keeps it on top, and packed snow gives it nothing to dig into.
    // A sled held at a line it may not cross is not punished twice: it does not dig in there.
    // Nor does an idling one, or one being eased along on a little throttle: it takes a track that is really working.
    const crawl = 1 - clamp(Math.abs(vf) / (T.bogSpeed * (s.reverse ? R.reverseShare : 1)), 0, 1);
    const working = Math.max(s.throttle, s.spin) * smooth((s.throttle - R.bogFrom) / (R.bogFull - R.bogFrom));
    const digging = s.firm > 0 || s.fenced > 0 ? 0 : snow.sink * working * crawl * T.bogRate;
    s.bog = clamp(s.bog + (digging > 0 ? digging : -R.bogEase) * h, 0, 1);

    // A sidehill steep enough rolls a sled that sits on it; cornering away from the hill makes it worse.
    const over = -slope.right - (R.tipCorner * lateral) / R.gravity;
    if (Math.abs(over) > T.tipAt) s.tilt = Math.min(1, s.tilt + (Math.abs(over) - T.tipAt) * R.tipRate * h);
    else s.tilt = Math.max(0, s.tilt - R.tipEase * h);
    if (s.tilt >= 1) {
      s.status = 'tipped';
      s.tipped = over > 0 ? 1 : -1;
      s.down = T.tipSeconds;
      s.vx = s.vy = 0;
      s.crashes++;
      out.events.push({ kind: 'tip', side: s.tipped, at: here(s), strength: 1 });
      return;
    }
  } else {
    // Off the snow the rider can only swing the sled a little; it flies where it was going.
    const turn = s.steer * T.airSteer * h;
    s.yawRate = s.steer * T.airSteer;
    s.heading = wrap(s.heading + turn);
    fx = Math.cos(s.heading);
    fy = Math.sin(s.heading);
    const c = Math.cos(turn);
    const k = Math.sin(turn);
    const f = vf * c + vl * k;
    vl = -vf * k + vl * c;
    vf = f;
    s.spin = ease(s.spin, 0, 14, h);
  }

  const pace = Math.hypot(vf, vl);
  if (pace > R.maxSpeed) {
    vf *= R.maxSpeed / pace;
    vl *= R.maxSpeed / pace;
  }
  s.vx = fx * vf - fy * vl;
  s.vy = fy * vf + fx * vl;

  // Over the ground, with the caller's say on every piece of the way.
  const fromX = s.x;
  const fromY = s.y;
  const was = s.status;
  let moved = travel(s, world, T, h, out);
  let under = heightOf(world, s.x, s.y, s.ground);
  // Snow that stands up in front of the sled like a wall is one, whatever the caller's `solid` says.
  if (under - s.z > R.stepUp && under - s.z > R.wallGrade * moved && moved > 0) {
    const run = Math.hypot(s.x - fromX, s.y - fromY) || 1;
    const normal = { x: (fromX - s.x) / run, y: (fromY - s.y) / run };
    s.x = fromX;
    s.y = fromY;
    moved = 0;
    under = s.ground;
    strike(s, T, { normal, kind: 'terrain' }, h, out);
  }
  out.moved += moved;
  s.odometer += moved;
  const speed = Math.hypot(s.vx, s.vy);
  if (s.status !== was) {
    // Stopped dead by something solid. If that was in the air, `lie` brings it down.
    s.ground = under;
    if (grounded) s.z = under;
    return;
  }

  // Up and down. On the snow the sled is at the caller's height, exactly; it leaves when the snow drops away
  // faster than it can fall, and comes back when it meets the snow again.
  if (grounded) {
    const follow = clamp((under - s.z) / h, -R.maxVertical, R.maxVertical);
    const free = s.vz - R.airGravity * h;
    if (follow < free - R.liftoff && speed > R.airSpeed) {
      s.status = 'airborne';
      s.air = 0;
      s.vz = free;
      s.z = clamp(s.z + s.vz * h, under, under + R.maxClearance);
      s.yawRate = 0;
    } else {
      const jolt = follow - s.vz;
      s.vz = follow;
      s.z = under;
      s.suspensionRate += clamp(jolt / R.joltScale, -1, 1) * R.joltKick;
      if (Math.abs(jolt) >= R.roughAt && s.jolted <= 0) {
        s.jolted = R.roughQuiet;
        out.events.push({ kind: 'rough', at: here(s), strength: clamp(Math.abs(jolt) / (R.joltScale * 2), 0, 1) });
      }
    }
  } else {
    const before = s.air;
    s.air += h;
    s.vz = Math.max(-R.maxFall, s.vz - R.airGravity * h);
    let z = s.z + s.vz * h;
    if (z - under > R.maxClearance) {
      z = under + R.maxClearance;
      s.vz = Math.min(s.vz, 0);
    }
    if (before < R.hop && s.air >= R.hop) {
      s.jumps++;
      out.events.push({ kind: 'launch', at: here(s), strength: clamp(speed / T.topSpeed, 0, 1) });
    }
    const overdue = s.air >= R.maxAir;
    if (z <= under || overdue) {
      // How hard it meets the snow: the sled's fall against the slope it lands on, so a landing down a slope is soft.
      const rising = slopeX * s.vx + slopeY * s.vy;
      let closing = Math.max(0, (rising - s.vz) * slope.level);
      if (overdue) closing = Math.min(closing, T.hardLanding);
      const air = s.air;
      const hard = closing >= T.hardLanding;
      const wrecked = closing >= T.crashLanding;
      const strength = clamp((closing - R.softLanding) / (T.hardLanding - R.softLanding), 0, 1);
      s.status = 'riding';
      s.air = 0;
      s.z = under;
      s.vz = clamp(rising, -R.maxVertical, R.maxVertical);
      s.suspensionRate += strength * R.landKick;
      const keep = 1 - T.landScrub * strength;
      s.vx *= keep;
      s.vy *= keep;
      if (wrecked) crash(s, T);
      if (wrecked || air >= R.hop || closing >= R.softLanding) {
        out.events.push({ kind: 'landing', air, hard, crash: wrecked, at: here(s), strength });
      }
    } else {
      s.z = z;
    }
  }
  s.ground = under;

  // Attitude and the cues that come from how it is going.
  if (s.status === 'airborne') {
    s.pitch = ease(s.pitch, Math.atan2(s.vz, Math.max(speed, R.airSpeed)) * R.airPitch, R.airAttitude, h);
    s.roll = ease(s.roll, 0, R.airAttitude, h);
  } else {
    s.pitch = ease(s.pitch, Math.atan(slope.ahead), R.attitude, h);
    s.roll = ease(s.roll, Math.atan(-slope.right) + clamp(lateral / R.leanAt, -1, 1) * R.lean, R.attitude, h);
  }
  s.engine = ease(s.engine, 0.12 + 0.88 * Math.max(s.throttle, 0.75 * Math.min(1, speed / T.topSpeed)), 8, h);
  const sliding = Math.abs(-s.vx * Math.sin(s.heading) + s.vy * Math.cos(s.heading));
  if (s.status === 'riding') {
    if (!s.loose && (s.spin >= R.spinCue || sliding >= R.slideCue)) {
      s.loose = true;
      const spinning = s.spin >= R.spinCue;
      out.events.push({ kind: 'traction', what: spinning ? 'spin' : 'slide', at: here(s), strength: spinning ? s.spin : clamp(sliding / (R.slideCue * 2), 0, 1) });
    } else if (s.loose && s.spin <= R.spinQuiet && sliding <= R.slideQuiet) {
      s.loose = false;
    }
    if (s.bog >= 1) {
      s.status = 'bogged';
      s.vx = s.vy = s.vz = 0;
      s.yawRate = 0;
      s.rock = 0;
      // The pedal that dug it in is not a shove: the first one is letting go and trying again, or the other pedal.
      s.rockDir = p.throttle >= R.rockPress ? 1 : p.brake >= R.rockPress ? -1 : 0;
      s.rockBeat = 0;
      out.events.push({ kind: 'bog', at: here(s), strength: 1 });
    }
  }
}

function slice(s: SnowmobileState, p: SnowmobileInput, world: SnowmobileWorld, h: number, out: SnowmobileStep): void {
  const R = SNOWMOBILE;
  const T = tuningOf(s);
  s.touching = Math.max(0, s.touching - h);
  s.fenced = Math.max(0, s.fenced - h);
  s.jolted = Math.max(0, s.jolted - h);
  s.firm = Math.max(0, s.firm - h);
  if (s.status === 'crashed' || s.status === 'tipped') lie(s, h, out);
  else if (s.status === 'bogged') rockFree(s, p, T, h, out);
  else ride(s, p, world, T, h, out);

  const rest = s.status === 'airborne' ? R.suspensionAir : R.suspensionRest;
  s.suspensionRate += (-R.spring * (s.suspension - rest) - R.damping * s.suspensionRate) * h;
  s.suspension += s.suspensionRate * h;
  if (s.suspension <= 0) {
    s.suspension = 0;
    s.suspensionRate = Math.max(0, s.suspensionRate);
  } else if (s.suspension >= 1) {
    s.suspension = 1;
    s.suspensionRate = Math.min(0, s.suspensionRate);
  }

  const fx = Math.cos(s.heading);
  const fy = Math.sin(s.heading);
  s.forward = s.vx * fx + s.vy * fy;
  s.slip = -s.vx * fy + s.vy * fx;
  s.speed = Math.hypot(s.vx, s.vy);
  s.clearance = Math.max(0, s.z - s.ground);
}

/** Anything that is not a number is put right before it can spread: a sled is always somewhere, going some speed. */
function mend(s: SnowmobileState): void {
  if (!Number.isFinite(s.heading)) s.heading = 0;
  if (!Number.isFinite(s.vx) || !Number.isFinite(s.vy)) s.vx = s.vy = 0;
  if (!Number.isFinite(s.vz)) s.vz = 0;
  if (!Number.isFinite(s.ground)) s.ground = 0;
  if (!Number.isFinite(s.z)) s.z = s.ground;
  if (!Number.isFinite(s.pitch)) s.pitch = 0;
  if (!Number.isFinite(s.roll)) s.roll = 0;
  if (!Number.isFinite(s.suspension) || !Number.isFinite(s.suspensionRate)) {
    s.suspension = SNOWMOBILE.suspensionRest;
    s.suspensionRate = 0;
  }
}

/**
 * Advance the sled by `dt` seconds. Stepped in slices no longer than `SNOWMOBILE.step`, so the drive is the
 * same whether the frame that asked for it was long or short; a frame longer than `SNOWMOBILE.maxFrame` is
 * cut to that. The state is changed in place. A sled the caller has moved by hand is picked up where it now
 * is; one whose position is not a number is left alone.
 */
export function stepSnowmobile(s: SnowmobileState, input: SnowmobileInput, world: SnowmobileWorld, dt: number): SnowmobileStep {
  const out: SnowmobileStep = { events: [], moved: 0 };
  if (!(dt > 0) || !Number.isFinite(s.x) || !Number.isFinite(s.y)) return out;
  mend(s);
  const pedals: SnowmobileInput = { throttle: share(input.throttle), brake: share(input.brake), steer: axis(input.steer),
    assistHeading: input.assistHeading !== undefined && Number.isFinite(input.assistHeading) ? input.assistHeading : undefined };
  const span = Math.min(dt, SNOWMOBILE.maxFrame);
  const n = Math.max(1, Math.ceil(span / SNOWMOBILE.step - 1e-9));
  const h = span / n;
  s.ground = heightOf(world, s.x, s.y, s.ground);
  if (s.status === 'riding' || s.status === 'bogged' || s.z < s.ground) s.z = s.ground;
  for (let i = 0; i < n; i++) slice(s, pedals, world, h, out);
  return out;
}
