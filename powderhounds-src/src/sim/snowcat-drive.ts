// How the evacuation snowcat drives once the Lead has the sticks: two belts that are driven apart to turn it, a
// little weight to get moving and to shed, a hill and soft snow that take some of its pace, and roads it is kept
// to. It is the machine and nothing else. It does not know the mountain, the closures or the patient in the back:
// whoever steps it hands over a `SnowcatWorld` that answers four questions.
//
//   heightAt(x, y)     how high the snow is. Read under the nose and the tail, and under each belt.
//   depthAt(x, y)      how soft the snow is: 0 packed hard to 1 deep and loose.
//   confine(from, to)  may it make that move? If not, where the move may end instead, and why.
//   solid(from, to)    did that move run into something solid, and which way does it face?
//
// Coordinates and angles are the ones the rest of the rules use: world units, +y down the map, `heading` in
// radians with 0 east and a quarter turn straight down the map, positive steering toward the driver's right.
//
// It is deliberately a forgiving machine. It cannot roll, bog or crash, it holds itself on any hill it is parked
// on, and a wall only stops it. The worst that happens is that it is `blocked`: pushed against the edge of its
// road, a wall or a closure for long enough that it says so. It can always be driven back out, and whoever owns it
// may put it back on its road with `recoverSnowcatMotion`. Nothing here reads a clock or rolls a die, and a frame
// is stepped in slices no longer than `SNOWCAT_DRIVE.step`, so a long frame and a short one cover the same ground.

import type { Vec } from './geometry';

/** What the driver is asking for. Used as sent, apart from clamping: anything that is not a number counts as 0. */
export interface SnowcatDriveInput {
  /** -1..1, positive toward the driver's right. The belts are driven apart: with no throttle it turns on the spot. */
  steer: number;
  /** 0..1. */
  throttle: number;
  /**
   * 0..1. Slows the machine while it is going forward. Held at a standstill it selects reverse after
   * `SNOWCAT_DRIVE.reverseDelay` and backs up for as long as it is held; letting go stops it and takes it out of reverse.
   */
  brake: number;
}

/**
 * - `driving`: under the driver's hands, moving or not.
 * - `blocked`: held against the edge of its road, a closure or something solid, or standing somewhere it may not
 *   be. It still answers the controls, and goes back to `driving` once it has travelled clear.
 */
export type SnowcatDriveStatus = 'driving' | 'blocked';

/** Something solid in the way. */
export interface SnowcatSolid {
  /** Out of what was hit, toward the machine. Need not be unit length; if it is missing the machine's own line is used. */
  normal: Vec;
  /** The caller's own words for it (`a lift tower`, `Base Aid Station`), handed back in the `impact` event. */
  kind: string;
}

/** Everything the machine needs to know about where it is. The caller owns all of it. */
export interface SnowcatWorld {
  heightAt(x: number, y: number): number;
  /** 0 packed hard to 1 deep and loose, at a point. */
  depthAt(x: number, y: number): number;
  /**
   * Authorization. Asked for every slice of the machine's path. Return null when it may end the move at `to`, or
   * where the move may end instead (`from` to stop it dead, a point along an edge to let it slide) and a short
   * reason. It is also asked about a point on its own (`from` and `to` the same): a machine that is already
   * somewhere refused is `blocked`, and is still let drive so that it can get out.
   */
  confine?(from: Vec, to: Vec): { pos: Vec; reason: string } | null;
  /** Collision for a movement or a turn on the spot, after each small physics slice. */
  solid?(from: Vec, to: Vec, headings?: { from: number; to: number }): SnowcatSolid | null;
}

/** The whole machine while it is driven, as plain data: safe to copy, compare and keep in the shared state. */
export interface SnowcatMotion {
  status: SnowcatDriveStatus;
  /** Why it is blocked. Null while driving. */
  reason: string | null;
  x: number;
  y: number;
  /** Radians, world axes: 0 is east, a quarter turn is straight down the map. */
  heading: number;
  /** Along the heading, in world units a second. Negative backing up. */
  speed: number;
  /** Radians a second, positive toward the right. */
  yawRate: number;
  /** Each belt's own speed over the snow. They differ by the turn, and run against each other in a turn on the spot. */
  tracks: { left: number; right: number };
  /** The controls after smoothing. `brake` is what the tail lamps show: it is the drive too while reverse is selected. */
  steer: number;
  throttle: number;
  brake: number;
  /** The brake is on hard with the machine at pace: it is dipping onto its nose. Said once, by the `brake` event. */
  braking: boolean;
  /** Reverse is selected, and the seconds the brake has been held at a standstill toward selecting it. */
  reverse: boolean;
  shift: number;
  /** 0..1: how hard the engine is working, for sound. */
  engine: number;
  /** The slope along the heading, positive downhill, and across it, positive where the snow falls away to the right. */
  grade: number;
  sideGrade: number;
  /** The snow under the belts: 0 packed hard to 1 deep and loose. */
  depth: number;
  /** 0..1: a blow, set by a hit and fading in under a second. */
  impact: number;
  /**
   * It is against something solid, or was a moment ago: the seconds of that moment left. A blow is reported when
   * contact starts, not for as long as it lasts, and nudging back into the same wall is not a new one.
   */
  touching: number;
  /** Seconds it has been pushing against something without getting anywhere, and what it was. */
  stall: number;
  pressed: string | null;
  /** Units travelled freely since it was last held, toward no longer being blocked. */
  clear: number;
  /** Belt travel, turning on the spot included: the grain of the `tracks` cue. */
  odometer: number;
}

/**
 * What happened in a step, in the order it happened.
 * - `tracks`: the belts are working in soft snow, on a steep pitch or through a turn on the spot. `strength` 0..1.
 * - `brake`: the brake came on hard at pace. Once per time it is put on. `strength` is the pace it is taking off.
 * - `impact`: it ran into something solid. `strength` is the closing speed as a share of its top speed.
 * - `blocked`: it has been held for `blockAfter` seconds, or is standing somewhere refused. Once per time it is held.
 * - `freed`: it has travelled clear and is `driving` again.
 * - `recovered`: `recoverSnowcatMotion` put it back on its road.
 */
export type SnowcatDriveEvent =
  | { kind: 'tracks'; at: Vec; strength: number }
  | { kind: 'brake'; at: Vec; strength: number }
  | { kind: 'impact'; at: Vec; strength: number; what: string }
  | { kind: 'blocked'; at: Vec; strength: number; reason: string }
  | { kind: 'freed'; at: Vec; strength: number }
  | { kind: 'recovered'; at: Vec; strength: number };

export interface SnowcatDriveStep {
  events: SnowcatDriveEvent[];
  /** Units travelled over the ground this step. */
  moved: number;
}

/** Tunable. Speeds are world units a second, rates are per second, angles radians. */
export const SNOWCAT_DRIVE = {
  /** The longest slice a step is cut into. */
  step: 1 / 30,
  /** Flat out on a packed, level road, and backing up. */
  topSpeed: 85,
  reverseSpeed: 34,
  /** Getting up to speed, giving it back with nothing held, and what a full brake adds to that. */
  accel: 52,
  coast: 46,
  brake: 150,
  /** Braking hard: this much brake with at least this much pace on. It is over once the pedal is let up to `brakeRelease`. */
  brakeHard: 0.6,
  brakeFrom: 28,
  brakeRelease: 0.25,
  /** Slower than this it counts as standing: reverse can be selected and the brake has nothing left to do. */
  standstill: 3,
  reverseDelay: 0.45,
  /** How fast it comes round: on the spot, and flat out. Between the two it eases from one to the other. */
  pivotYaw: 1.05,
  cruiseYaw: 0.62,
  /** How quickly the turn, and each control, follows what is asked. */
  yawEase: 6,
  steerEase: 9,
  throttleRise: 7,
  throttleFall: 12,
  brakeEase: 14,
  /** The share of its pace a full turn costs: the inside belt is slowed to make it. */
  turnLoss: 0.28,
  /** Soft snow: the share of top speed, of pick-up and of turn it takes at full depth, and the drag it adds to a coast. */
  depthLoss: 0.32,
  depthDrag: 0.35,
  depthYaw: 0.3,
  depthCoast: 0.6,
  /** The slope that counts as all of a hill, the pace it gives going down and takes going up, and what it does to pick-up and coast. */
  gradeFull: 0.7,
  downhillGain: 0.1,
  uphillLoss: 0.3,
  uphillDrag: 0.35,
  slopeCoast: 0.3,
  /** Half the distance between the middles of the belts, and how far ahead and behind the slope is read. */
  gauge: 31,
  reach: 24,
  /** How fast a square push into the edge of its road, and against a wall, sheds its speed, a second. */
  fenceGrip: 12,
  wallGrip: 14,
  /** The share of its speed a square hit on a wall takes off at the moment of the blow. */
  wallScrub: 0.96,
  /** A hit slower than this is a nudge and is not reported, and how long contact is remembered after it is lost. */
  impactSpeed: 10,
  contactMemory: 0.5,
  impactFade: 2.2,
  /** Held for this long with less than `pressShare` of the ground it asked for, it is blocked; this far clear, it is not. */
  blockAfter: 1.2,
  pressShare: 0.35,
  freeAfter: 14,
  /** Belt travel per `tracks` cue, and where soft snow and a steep pitch start to be felt. */
  grain: 36,
  roughFrom: 0.42,
  steepFrom: 0.5,
  /** Driving it for the driver from a direction or a destination. See `snowcatAssist`. */
  assistSteer: 2.4,
  assistPivot: 0.9,
  assistCorner: 0.7,
  assistStop: 0.4,
  assistDecel: 70,
  assistShort: 8,
  assistCreep: 10,
} as const;

const TAU = Math.PI * 2;
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const num = (v: number, lo: number, hi: number): number => (typeof v === 'number' && Number.isFinite(v) ? clamp(v, lo, hi) : 0);
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

function wrap(a: number): number {
  let r = (a + Math.PI) % TAU;
  if (r < 0) r += TAU;
  return r - Math.PI;
}

/** `v` moved toward `to` at an exponential `rate`, and landed on it once it is close. */
function ease(v: number, to: number, rate: number, h: number): number {
  const next = to + (v - to) * Math.exp(-rate * h);
  return Math.abs(next - to) < 1e-3 ? to : next;
}

/** `v` moved toward `to` by no more than `by`. */
function approach(v: number, to: number, by: number): number {
  return v < to ? Math.min(to, v + by) : Math.max(to, v - by);
}

/** Something is being asked of the machine: a pedal down or the sticks off centre. */
export const snowcatEngaged = (input: SnowcatDriveInput | null): boolean => !!input && Math.max(input.throttle, input.brake, Math.abs(input.steer)) > 0.01;

export const snowcatHeading = (facing: Vec): number => Math.atan2(facing.y, facing.x);
export const snowcatFacing = (m: Pick<SnowcatMotion, 'heading'>): Vec => ({ x: Math.cos(m.heading), y: Math.sin(m.heading) });

/** A machine standing at `at`, pointed along `heading`, with nothing held. */
export function newSnowcatMotion(at: Vec, heading = -Math.PI / 2): SnowcatMotion {
  return {
    status: 'driving',
    reason: null,
    x: at.x,
    y: at.y,
    heading: wrap(num(heading, -1e6, 1e6)),
    speed: 0,
    yawRate: 0,
    tracks: { left: 0, right: 0 },
    steer: 0,
    throttle: 0,
    brake: 0,
    braking: false,
    reverse: false,
    shift: 0,
    engine: 0,
    grade: 0,
    sideGrade: 0,
    depth: 0,
    impact: 0,
    touching: 0,
    stall: 0,
    pressed: null,
    clear: 0,
    odometer: 0,
  };
}

/** Stop it where it stands: the belts still, the controls let go. Where it is and what state it is in are kept. */
export function haltSnowcat(m: SnowcatMotion): void {
  m.speed = 0;
  m.yawRate = 0;
  m.tracks.left = 0;
  m.tracks.right = 0;
  m.steer = 0;
  m.throttle = 0;
  m.brake = 0;
  m.braking = false;
  m.reverse = false;
  m.shift = 0;
}

/** Put it somewhere, standing: used when whoever owns it has moved it by hand. */
export function seatSnowcat(m: SnowcatMotion, at: Vec, heading: number = m.heading): void {
  haltSnowcat(m);
  m.x = at.x;
  m.y = at.y;
  m.heading = wrap(num(heading, -1e6, 1e6));
  m.status = 'driving';
  m.reason = null;
  m.stall = 0;
  m.pressed = null;
  m.clear = 0;
  m.impact = 0;
  m.touching = 0;
}

/** Put a blocked machine back on its road at `at`, standing and pointed along `heading`. Whoever is aboard stays aboard. */
export function recoverSnowcatMotion(m: SnowcatMotion, at: Vec, heading: number): SnowcatDriveEvent {
  seatSnowcat(m, at, heading);
  return { kind: 'recovered', at: { x: m.x, y: m.y }, strength: 1 };
}

function block(m: SnowcatMotion, reason: string, out: SnowcatDriveStep): void {
  if (m.status === 'blocked') return;
  m.status = 'blocked';
  m.reason = reason;
  m.clear = 0;
  out.events.push({ kind: 'blocked', at: { x: m.x, y: m.y }, strength: 1, reason });
}

function slice(m: SnowcatMotion, p: SnowcatDriveInput, world: SnowcatWorld, h: number, refused: boolean, out: SnowcatDriveStep): void {
  const T = SNOWCAT_DRIVE;
  m.steer = ease(m.steer, p.steer, T.steerEase, h);
  m.throttle = ease(m.throttle, p.throttle, p.throttle > m.throttle ? T.throttleRise : T.throttleFall, h);
  m.brake = ease(m.brake, p.brake, T.brakeEase, h);
  m.impact = Math.max(0, m.impact - T.impactFade * h);

  // Reverse is the brake held at a standstill, and only for as long as it is held.
  if (p.brake > 0.05 && p.throttle <= 0.05 && (m.reverse || Math.abs(m.speed) < T.standstill)) {
    m.shift = Math.min(T.reverseDelay, m.shift + h);
    if (m.shift >= T.reverseDelay) m.reverse = true;
  } else {
    m.shift = 0;
    m.reverse = false;
  }

  // Hard on the brake at pace: said once, when it comes on.
  if (!m.reverse && m.brake >= T.brakeHard && m.speed > T.brakeFrom) {
    if (!m.braking) {
      m.braking = true;
      out.events.push({ kind: 'brake', at: { x: m.x, y: m.y }, strength: clamp((m.brake * m.speed) / T.topSpeed, 0, 1) });
    }
  } else if (m.brake < T.brakeRelease || m.speed <= T.standstill) m.braking = false;

  // The hill and the snow under it.
  const fx = Math.cos(m.heading);
  const fy = Math.sin(m.heading);
  const ahead = world.heightAt(m.x + fx * T.reach, m.y + fy * T.reach);
  const behind = world.heightAt(m.x - fx * T.reach, m.y - fy * T.reach);
  const left = world.heightAt(m.x + fy * T.gauge, m.y - fx * T.gauge);
  const right = world.heightAt(m.x - fy * T.gauge, m.y + fx * T.gauge);
  m.grade = num((behind - ahead) / (2 * T.reach), -4, 4);
  m.sideGrade = num((left - right) / (2 * T.gauge), -4, 4);
  m.depth = num(world.depthAt(m.x, m.y), 0, 1);

  // What it is asked to do, and what the hill, the snow and the turn leave of it.
  const gear = m.reverse ? -1 : 1;
  const down = clamp((m.grade * gear) / T.gradeFull, -1, 1);
  const slope = down >= 0 ? 1 + T.downhillGain * down : 1 + T.uphillLoss * down;
  const top = (m.reverse ? T.reverseSpeed : T.topSpeed) * slope * (1 - T.depthLoss * m.depth) * (1 - T.turnLoss * Math.abs(m.steer));
  const want = m.reverse ? -m.brake * top : p.brake > 0.02 ? 0 : m.throttle * top;

  let rate: number;
  if (want * m.speed < 0 || Math.abs(want) < Math.abs(m.speed)) {
    // Giving speed back: the drive holds it against the hill, the snow drags, and a pedal against the travel stops it.
    const falling = clamp((m.grade * Math.sign(m.speed)) / T.gradeFull, -1, 1);
    const against = m.speed > 0 ? m.brake : m.reverse ? 0 : Math.max(m.throttle, m.brake);
    rate = T.coast * (1 + T.depthCoast * m.depth) * (1 - T.slopeCoast * falling) + T.brake * against;
  } else {
    rate = T.accel * (1 - T.depthDrag * m.depth) * (down < 0 ? 1 + T.uphillDrag * down : 1);
  }
  m.speed = approach(m.speed, want, rate * h);

  // The belts are driven apart to turn it: all of the turn at a standstill, less of it at speed and in soft snow.
  const pace = clamp(Math.abs(m.speed) / T.topSpeed, 0, 1);
  const yawMax = (T.pivotYaw + (T.cruiseYaw - T.pivotYaw) * pace) * (1 - T.depthYaw * m.depth);
  m.yawRate = ease(m.yawRate, m.steer * yawMax, T.yawEase, h);
  const from = { x: m.x, y: m.y };
  const previous = m.heading;
  m.heading = wrap(m.heading + m.yawRate * h);
  let held: string | null = null;
  let touching = false;
  if (m.heading !== previous) {
    const hit = world.solid?.(from, from, { from: previous, to: m.heading });
    if (hit) {
      m.heading = previous;
      m.yawRate = 0;
      touching = true;
      held = `Against ${hit.kind}`;
    }
  }

  const hx = Math.cos(m.heading);
  const hy = Math.sin(m.heading);
  const heading = { from: m.heading, to: m.heading };
  let to = { x: m.x + hx * m.speed * h, y: m.y + hy * m.speed * h };
  if (Math.abs(m.speed) * h <= 1e-7) to = from;
  else {
    const kept = world.confine?.(from, to);
    if (kept) {
      const ox = to.x - kept.pos.x;
      const oy = to.y - kept.pos.y;
      const o = Math.hypot(ox, oy);
      // Square on to the edge it is soon stopped; along it, it keeps most of its pace and slides.
      const into = o > 1e-9 ? clamp(((hx * ox + hy * oy) / o) * Math.sign(m.speed), 0, 1) : 1;
      m.speed *= Math.exp(-T.fenceGrip * into * into * h);
      to = { x: kept.pos.x, y: kept.pos.y };
      held = kept.reason;
    }
    const hit = world.solid?.(from, to, heading);
    if (hit) {
      const length = Math.hypot(hit.normal?.x ?? 0, hit.normal?.y ?? 0);
      const travel = Math.sign(m.speed) || 1;
      const nx = length > 1e-9 ? hit.normal.x / length : -hx * travel;
      const ny = length > 1e-9 ? hit.normal.y / length : -hy * travel;
      const closing = -(hx * nx + hy * ny) * m.speed;
      if (closing > 0) {
        // Along the wall if there is room, otherwise it stays where it was.
        const dn = (to.x - from.x) * nx + (to.y - from.y) * ny;
        let slid = { x: to.x - nx * dn, y: to.y - ny * dn };
        const again = world.confine?.(from, slid);
        if (again) slid = { x: again.pos.x, y: again.pos.y };
        to = Math.hypot(slid.x - from.x, slid.y - from.y) > 1e-5 && !world.solid?.(from, slid, heading) ? slid : from;
        const share = clamp(closing / Math.max(Math.abs(m.speed), 1e-6), 0, 1);
        if (m.touching <= 0 && closing > T.impactSpeed) {
          const strength = clamp(closing / T.topSpeed, 0.12, 1);
          m.impact = Math.max(m.impact, strength);
          out.events.push({ kind: 'impact', at: { ...from }, strength, what: hit.kind });
          m.speed *= 1 - T.wallScrub * share * share;
        } else m.speed *= Math.exp(-T.wallGrip * share * share * h);
        touching = true;
        held = `Against ${hit.kind}`;
      }
    }
  }
  m.touching = touching ? T.contactMemory : Math.max(0, m.touching - h);

  const made = Math.hypot(to.x - from.x, to.y - from.y);
  m.x = to.x;
  m.y = to.y;
  out.moved += made;
  m.tracks.left = m.speed + m.yawRate * T.gauge;
  m.tracks.right = m.speed - m.yawRate * T.gauge;
  const turning = Math.abs(m.yawRate) * T.gauge;
  m.engine = ease(m.engine, clamp(0.16 + 0.5 * Math.max(m.throttle, m.reverse ? m.brake : 0) + 0.24 * pace + 0.2 * Math.abs(m.steer), 0, 1), 5, h);

  // The belts working: soft snow, a steep pitch, or scrubbing round on the spot.
  const before = Math.floor(m.odometer / T.grain);
  m.odometer += (Math.abs(m.tracks.left) + Math.abs(m.tracks.right)) * 0.5 * h;
  if (Math.floor(m.odometer / T.grain) !== before) {
    const rough = Math.max(
      smooth(T.roughFrom, 1, m.depth),
      smooth(T.steepFrom, 0.9, Math.abs(m.grade)) * pace,
      pace < 0.25 ? 0.6 * clamp(turning / (T.pivotYaw * T.gauge), 0, 1) : 0,
    );
    if (rough > 0.2) out.events.push({ kind: 'tracks', at: { x: m.x, y: m.y }, strength: clamp(rough, 0, 1) });
  }

  // Held against something and getting nowhere, for long enough to say so.
  const asked = Math.abs(want);
  if (held && asked > T.standstill && made < asked * h * T.pressShare) {
    m.stall += h;
    m.pressed = held;
    m.clear = 0;
  } else {
    m.stall = Math.max(0, m.stall - h * 2);
    if (!held) m.clear += made;
  }
  if (m.status === 'driving' && m.stall >= T.blockAfter) block(m, m.pressed ?? held ?? 'Blocked', out);
  else if (m.status === 'blocked' && !refused && m.clear >= T.freeAfter) {
    m.status = 'driving';
    m.reason = null;
    m.stall = 0;
    m.pressed = null;
    out.events.push({ kind: 'freed', at: { x: m.x, y: m.y }, strength: 1 });
  }
}

/**
 * Drive the machine for `dt` seconds. The same state, the same input and the same world give the same drive.
 * A `dt` that is not a positive number does nothing.
 */
export function stepSnowcatDrive(m: SnowcatMotion, input: SnowcatDriveInput, world: SnowcatWorld, dt: number): SnowcatDriveStep {
  const out: SnowcatDriveStep = { events: [], moved: 0 };
  if (!(dt > 0) || !Number.isFinite(dt)) return out;
  const p: SnowcatDriveInput = { steer: num(input?.steer, -1, 1), throttle: num(input?.throttle, 0, 1), brake: num(input?.brake, 0, 1) };
  // Standing somewhere it may not be, because a closure moved or it was put there: it says so, and may still drive out.
  const here = { x: m.x, y: m.y };
  const refusal = world.confine?.(here, here) ?? null;
  if (refusal) block(m, refusal.reason, out);
  let remaining = Math.min(dt, 1);
  while (remaining > 1e-9) {
    const h = Math.min(remaining, SNOWCAT_DRIVE.step);
    slice(m, p, world, h, !!refusal, out);
    remaining -= h;
  }
  return out;
}

/**
 * The pedals and sticks for a driver who only says which way to go: a direction held on keys, a thumbstick or a
 * touch stick (`input`, in world axes, its length under 1 a share of the pace), or a destination on the road
 * (`target`). It turns on the spot toward a line well off its nose, slows into a bend, and pulls up on a
 * destination unless `through` says more of the route follows. With neither it brings the machine to a stand.
 */
export function snowcatAssist(pos: Vec, heading: number, speed: number, input: Vec, target: Vec | null, through: boolean, backOut = false): SnowcatDriveInput {
  const T = SNOWCAT_DRIVE;
  const push = Math.hypot(input.x, input.y);
  const byHand = push > 0.01;
  const dx = byHand ? input.x : target ? target.x - pos.x : 0;
  const dy = byHand ? input.y : target ? target.y - pos.y : 0;
  const gap = Math.hypot(dx, dy);
  // Rolling backward it is only let go: a brake held there is what backs it up.
  if (gap < 0.01) return { throttle: 0, brake: speed > T.standstill ? T.assistStop : 0, steer: 0 };
  const fx = Math.cos(heading);
  const fy = Math.sin(heading);
  const angle = Math.atan2(fx * dy - fy * dx, fx * dx + fy * dy);
  const turn = Math.abs(angle);
  // The Lodge approach can be driven out of in reverse; a full pivot in the
  // layby would swing the blade under the neighboring lift canopy.
  if (!byHand && backOut && turn > 2.25) {
    const reverseError = angle - Math.sign(angle) * Math.PI;
    return { throttle: 0, brake: through ? 0.8 : clamp(gap / 42, 0.3, 0.8), steer: clamp(reverseError * T.assistSteer, -1, 1) };
  }
  if (turn > T.assistPivot) return { throttle: 0, brake: speed > 8 ? 0.7 : 0, steer: Math.sign(angle) };
  let pace = T.topSpeed * (byHand ? clamp(push, 0, 1) : 1) * (1 - T.assistCorner * clamp(turn / T.assistPivot, 0, 1));
  if (!byHand && !through) pace = Math.min(pace, Math.max(T.assistCreep, Math.sqrt(2 * T.assistDecel * Math.max(0, gap - T.assistShort))));
  return {
    throttle: clamp(pace / T.topSpeed, 0, 1),
    brake: speed > pace + 6 ? clamp((speed - pace) / 45, 0.15, 0.9) : 0,
    steer: clamp(angle * T.assistSteer, -1, 1),
  };
}
