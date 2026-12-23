// The snowcat and the rescue sleds in a picture, from one frame to the next. The scene hands over a pose for
// each; this keeps what a pose does not carry (how far each belt has run, where the springs are, how far a door
// has swung, the snow in the air) and turns the two into a mesh and its effects. It eases toward what it is given
// and never answers back: a machine goes where the rules put it.
// Pure numbers: no Phaser, no DOM, no WebGL.

import { AIRCRAFT, AIRCRAFT_MAX_VERTICES, AircraftMesh, type AircraftBuild, type AircraftPose } from './aircraft';
import { clamp, type SolidMachine } from './machine-mesh';
import { appearanceStamp, leadAppearance } from '../characters/appearance';
import { RESCUE_SLED, RESCUE_SLED_MAX_VERTICES, RescueSledMesh, rescueSledLook, type RescueSledBuild, type RescueSledPose } from './rescue-sled';
import { CAT_MAX_VERTICES, SNOWCAT, SnowcatMesh, type SnowcatBuild, type SnowcatPose } from './snowcat';
import { FX, FX_GROUND, FX_SHEET, FxTrace, SnowmobileEffects, type FxList, type FxShape, type FxSource } from './snowmobile-effects';
import { CRAFT } from '../../sim/craft';

/** The most drawn solid at once. Any more are left to the scene's sprites. */
export const MAX_SNOWCATS = 1;
export const MAX_RESCUE_SLEDS = 2;
export const MAX_AIRCRAFT = 1;
/** Beyond the first distance from the lens a machine is built at low detail; beyond the second it is not built. */
export const CAT_RANGE = { detail: 760, far: 3400 } as const;
export const RESCUE_SLED_RANGE = { detail: 380, far: 2200 } as const;
export const AIRCRAFT_RANGE = { detail: 900, far: 5200 } as const;

/** Where each machine's vertices start in the one buffer they share, and how many it may hold. */
export const MACHINE_SLOTS: readonly { first: number; capacity: number }[] = [
  ...Array.from({ length: MAX_SNOWCATS }, (_, i) => ({ first: i * CAT_MAX_VERTICES, capacity: CAT_MAX_VERTICES })),
  ...Array.from({ length: MAX_RESCUE_SLEDS }, (_, i) => ({ first: MAX_SNOWCATS * CAT_MAX_VERTICES + i * RESCUE_SLED_MAX_VERTICES, capacity: RESCUE_SLED_MAX_VERTICES })),
  ...Array.from({ length: MAX_AIRCRAFT }, (_, i) => ({ first: MAX_SNOWCATS * CAT_MAX_VERTICES + MAX_RESCUE_SLEDS * RESCUE_SLED_MAX_VERTICES + i * AIRCRAFT_MAX_VERTICES, capacity: AIRCRAFT_MAX_VERTICES })),
];
export const MACHINE_VERTICES = MAX_SNOWCATS * CAT_MAX_VERTICES + MAX_RESCUE_SLEDS * RESCUE_SLED_MAX_VERTICES + MAX_AIRCRAFT * AIRCRAFT_MAX_VERTICES;

/** One belt of the snowcat, as the snow it disturbs: thrown off the back of it, pushed aside at the front, pressed under it. */
export const CAT_SHAPE: FxShape = {
  rear: -72, front: 68, spread: 22, puff: 1.5,
  side: { ahead: 52, run: 14, out: 15 },
  trail: { half: SNOWCAT.track.half, ahead: -34, step: 16, kind: FX_GROUND.belt },
};
/** A rescue sled: a smooth groove, and a little snow off its tail. */
export const RESCUE_SLED_SHAPE: FxShape = {
  rear: -40, front: 40, spread: 12, puff: 0.7,
  side: { ahead: 24, run: 8, out: 10 },
  trail: { half: 10, ahead: -30, step: 11, kind: FX_GROUND.groove },
};

const TAU = Math.PI * 2;
const wrap = (a: number): number => {
  let r = (a + Math.PI) % TAU;
  if (r < 0) r += TAU;
  return r - Math.PI;
};
/** Eases toward a target and arrives, so a machine that has stopped changing stops being rebuilt. */
const toward = (value: number, target: number, k: number): number => {
  const next = value + (target - value) * k;
  return Math.abs(target - next) < 2e-4 ? target : next;
};

let versions = 0;

/** The snowcat, kept under its id while the scene goes on drawing it. */
export class SnowcatActor implements SolidMachine {
  id = '';
  readonly mesh = new SnowcatMesh();
  /** The snow each belt has thrown and pressed: left, then right. */
  readonly traces: readonly [FxTrace, FxTrace] = [new FxTrace(), new FxTrace()];
  /** Bumped whenever the mesh is rebuilt, so it is sent to the GPU only then. */
  version = 0;
  /** The point of the map it is over, the snow there, and the way it points. */
  x = 0;
  y = 0;
  ground = 0;
  heading = 0;
  /** The snow round it as a plane (rise east, rise south, height at its middle), and how much of it is packed on, how high. */
  readonly plane = new Float32Array(3);
  pack = 0;
  reach = 9;
  /** Eased toward the pose: what the mesh is built from. */
  pitch = 0;
  roll = 0;
  compression = 0;
  bob = 0;
  sink = 0;
  blade = 0;
  door = 0;
  rearDoor = 0;
  sway = 0;
  stickLeft = 0;
  stickRight = 0;
  /** Radians a second it is turning at, and how far each belt has run. */
  yawRate = 0;
  trackLeft = 0;
  trackRight = 0;
  /** Each belt's speed over the ground this frame. */
  readonly belts = { left: 0, right: 0 };
  lit = false;
  beacon = false;
  view: NonNullable<SnowcatPose['view']> = 'outside';
  /** As drawn, in the world: the operator's eyes, the tow pin, out through the windscreen and the cab's own up. */
  readonly eye = new Float64Array(3);
  readonly hitch = new Float64Array(3);
  readonly forward = new Float64Array(3);
  readonly up = new Float64Array(3);
  /** Where its lamps fall on the snow ahead: four corners, each x, y and height; and where the beacon is. */
  readonly beam = new Float32Array(12);
  readonly beaconAt = new Float64Array(3);
  beamed = false;
  glowing = false;
  seenAt = -Infinity;
  frame = -1;
  private fresh = true;
  private impact = 0;
  private hitAt = -Infinity;
  private kick = 0;
  private pace = 0;
  private surge = 0;
  private plough = 0;
  private flip = 1;
  private seed = 0x2c1b3c6d;
  private readonly built = new Float64Array(37).fill(NaN);
  private readonly now = new Float64Array(37);
  private readonly sources: readonly [FxSource, FxSource] = [
    { x: 0, y: 0, ground: 0, heading: 0, speed: 0, steer: 0, throttle: 0, powder: 0, air: 0, upright: true, trail: true, reduced: false, shape: CAT_SHAPE },
    { x: 0, y: 0, ground: 0, heading: 0, speed: 0, steer: 0, throttle: 0, powder: 0, air: 0, upright: true, trail: true, reduced: false, shape: CAT_SHAPE },
  ];
  /** What the mesh was last built from: read it, never write it. */
  readonly input: SnowcatBuild = {
    heading: 0, pitch: 0, roll: 0, compression: 0, bob: 0, trackLeft: 0, trackRight: 0, sink: 0, operator: null, stickLeft: 0, stickRight: 0, sway: 0,
    blade: 0, snow: 0, door: 0, rearDoor: 0, brake: 0, lights: false, beacon: false, spin: 0, patient: false, towing: false, view: 'outside', low: false, ground: () => 0,
  };

  take(id: string): void {
    this.id = id;
    this.fresh = true;
    this.trackLeft = this.trackRight = 0;
    this.pack = 0;
    this.kick = 0;
    this.plough = 0;
    this.traces[0].reset();
    this.traces[1].reset();
    this.built.fill(NaN);
  }

  private random(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  /** Moves it on to this frame's pose. True when the mesh had to be rebuilt. `effects` null draws the machine alone. */
  step(pose: SnowcatPose, dt: number, time: number, low: boolean, groundAt: (x: number, y: number) => number, effects: SnowmobileEffects | null): boolean {
    const jumped = Math.hypot(pose.x - this.x, pose.y - this.y) > 140;
    const fresh = this.fresh || jumped || time - this.seenAt > 1.5;
    if (fresh) {
      this.traces[0].reset();
      this.traces[1].reset();
    }
    this.fresh = false;
    this.seenAt = time;
    const ease = (rate: number): number => (fresh ? 1 : 1 - Math.exp(-dt * rate));
    const reduced = !!pose.reduced;

    // How it is turning: as the rules say, or else as its heading has changed since the last frame.
    const turned = fresh || dt <= 0 ? 0 : clamp(wrap(pose.heading - this.heading) / dt, -2.4, 2.4);
    this.yawRate = pose.yawRate ?? toward(this.yawRate, turned, ease(9));
    const x = (this.x = pose.x);
    const y = (this.y = pose.y);
    const heading = (this.heading = pose.heading);
    const base = (this.ground = groundAt(x, y));
    const cos = Math.cos(heading);
    const sin = Math.sin(heading);
    const pace = Math.abs(pose.speed);
    const fast = clamp(pace / 90, 0, 1);
    const powder = clamp(pose.powder ?? 0.35, 0, 1);
    const throttle = clamp(pose.throttle ?? fast * 0.7, 0, 1);
    const brake = clamp(pose.brake ?? 0, 0, 1);

    // Each belt runs with the ground its own side covers: the outside one of a turn runs the further.
    const left = pose.tracks?.left ?? pose.speed + this.yawRate * SNOWCAT.gauge;
    const right = pose.tracks?.right ?? pose.speed - this.yawRate * SNOWCAT.gauge;
    this.belts.left = left;
    this.belts.right = right;
    this.trackLeft += left * dt;
    this.trackRight += right * dt;

    // The snow under it, at the four ends of its belts.
    const T = SNOWCAT.track;
    const g = SNOWCAT.gauge;
    const under = (lx: number, ly: number): number => groundAt(x + lx * cos + ly * sin, y + lx * sin - ly * cos) - base;
    const fl = under(T.front, g);
    const fr = under(T.front, -g);
    const rl = under(T.rear, g);
    const rr = under(T.rear, -g);
    const span = T.front - T.rear;
    const climb = ((fl + fr) / 2 - (rl + rr) / 2) / span;
    const bank = (fl - fr + rl - rr) / (4 * g);
    this.plane[0] = climb * cos + bank * sin;
    this.plane[1] = climb * sin - bank * cos;
    this.plane[2] = (rl + rr) / 2 - climb * T.rear;

    // Given an attitude it takes it; left to itself it lies as the snow lies, and sits back a little as it pulls away.
    const gained = fresh || dt <= 0 ? 0 : clamp((pose.speed - this.pace) / dt, -160, 160);
    this.pace = pose.speed;
    this.surge = toward(this.surge, reduced ? 0 : gained / 160, ease(5));
    this.pitch = toward(this.pitch, pose.pitch ?? Math.atan(climb), ease(pose.pitch === undefined ? 7 : 24));
    this.roll = toward(this.roll, pose.roll ?? Math.atan(bank), ease(pose.roll === undefined ? 7 : 24));

    // A blow: the springs take it up and one ring of snow is thrown.
    const impact = clamp(pose.impact ?? 0, 0, 1);
    let hit = 0;
    if (!fresh && dt > 0 && time - this.hitAt > 0.3 && impact >= 0.12 && impact > this.impact + 0.04) hit = impact;
    this.impact = impact;
    this.compression = toward(this.compression, clamp(pose.suspension ?? 0, -1, 1), ease(reduced ? 20 : 12));
    if (hit > 0) {
      this.hitAt = time;
      this.compression = Math.max(this.compression, reduced ? 0.25 + 0.25 * hit : 0.3 + 0.6 * hit);
      this.kick = hit;
    }
    this.kick *= Math.exp(-dt * 4.5);

    const lights = pose.lights ?? !!pose.operator;
    const beacon = pose.beacon ?? (lights || pace > 2);
    this.lit = lights;
    this.beacon = beacon;
    this.view = pose.view ?? 'outside';
    this.sink = toward(this.sink, powder * 2.4, ease(5));
    // The rams take the blade down or up over most of a second, slow enough to be seen working.
    const bladeTo = clamp(pose.blade ?? 0, -1, 1);
    this.blade = toward(this.blade, bladeTo, ease(1.9));
    if (Math.abs(this.blade - bladeTo) < 0.004) this.blade = bladeTo;
    this.door = toward(this.door, clamp(pose.door ?? 0, 0, 1), ease(5));
    this.rearDoor = toward(this.rearDoor, clamp(pose.rearDoor ?? 0, 0, 1), ease(4));
    this.sway = toward(this.sway, pose.operator ? clamp(this.yawRate * fast * 0.2 - this.roll * 0.5, -0.35, 0.35) : 0, ease(5));
    this.stickLeft = toward(this.stickLeft, pose.operator ? clamp(left / 80, -1, 1) : 0, ease(8));
    this.stickRight = toward(this.stickRight, pose.operator ? clamp(right / 80, -1, 1) : 0, ease(8));
    const working = (0.28 + 0.72 * powder) * clamp(pace / 45 + throttle * 0.6, 0, 1);
    this.pack = toward(this.pack, 0.1 + 0.8 * working, ease(working > this.pack ? 1.4 : 0.3));
    this.reach = 9 + 9 * powder;
    // Under load the engine shakes the tub on its mounts; it dips onto its nose under the brake.
    const shake = reduced || (pace < 1 && throttle < 0.05) ? 0 : Math.sin(time * 31) * 0.2 * (0.35 + 0.65 * throttle);
    this.bob = shake - this.kick * 1.4;

    const b = this.input;
    b.heading = heading;
    b.pitch = this.pitch + this.surge * 0.035 - brake * fast * 0.02;
    b.roll = this.roll;
    b.compression = this.compression;
    b.bob = this.bob;
    b.trackLeft = this.trackLeft;
    b.trackRight = this.trackRight;
    b.sink = this.sink;
    b.operator = pose.operator ?? null;
    b.stickLeft = this.stickLeft;
    b.stickRight = this.stickRight;
    b.sway = this.sway;
    b.blade = this.blade;
    // In twenty steps: snow that builds over minutes does not rebuild the machine every frame.
    b.snow = Math.round(clamp(pose.snow ?? 0, 0, 1) * 20) / 20;
    // The wipers in twenty-four steps of their sweep, and parked with reduced motion.
    b.wiper = pose.wiper === null || pose.wiper === undefined || reduced ? null : Math.round(clamp(pose.wiper, 0, 1) * 24) / 24;
    // The dash: the speedometer in forty steps over its sweep, the rev counter in twenty-four, and the blade lamp,
    // green up and amber down, flashing four times a second while the blade is on its way.
    b.gauge = Math.round(clamp(pace / 150, 0, 1) * 40) / 40;
    b.rev = Math.round(clamp(0.12 + throttle * 0.55 + fast * 0.33, 0, 1) * 24) / 24;
    const travelling = Math.abs(this.blade - bladeTo) > 0.03;
    b.bladeLamp = !lights ? 0 : travelling && !reduced && Math.floor(time * 8) % 2 === 1 ? 0 : bladeTo < -0.5 ? 2 : 1;
    b.frost = Math.round(clamp(pose.frost ?? 0, 0, 1) * 10) / 10;
    b.turbo = !!pose.turbo && lights;
    b.cabin = pose.cabin ?? null;
    b.door = this.door;
    b.rearDoor = this.rearDoor;
    b.brake = brake;
    b.lights = lights;
    b.beacon = beacon;
    // The lamp in the beacon goes round in sixteen steps, so a machine standing with it lit is not rebuilt every frame.
    b.spin = !beacon ? 0 : reduced ? 0.6 : (Math.floor((time * 5.4) / (TAU / 16)) % 16) * (TAU / 16);
    b.patient = !!pose.patient;
    b.towing = !!pose.towing;
    b.view = this.view;
    b.low = low;
    b.ground = (dx, dy) => groundAt(x + dx, y + dy) - base;

    const now = this.now;
    now[0] = x; now[1] = y; now[2] = b.heading; now[3] = b.pitch; now[4] = b.roll; now[5] = b.compression; now[6] = b.bob; now[7] = b.trackLeft;
    now[8] = b.trackRight; now[9] = b.sink; now[10] = (b.operator === 'ines' ? 1 : b.operator === 'lead' ? (leadAppearance() === 'female' ? 2 : 3) : 0) + 4 * appearanceStamp(); now[11] = b.stickLeft; now[12] = b.stickRight;
    now[13] = b.sway; now[14] = b.blade; now[15] = b.door; now[16] = b.rearDoor; now[17] = b.brake; now[18] = b.lights ? 1 : 0; now[19] = b.beacon ? 1 : 0;
    now[20] = b.spin; now[21] = b.patient ? 1 : 0; now[22] = b.towing ? 1 : 0; now[23] = b.view === 'outside' ? 0 : b.view === 'cab' ? 1 : b.view === 'cabin' ? 3 : 2; now[24] = b.low ? 1 : 0;
    now[25] = base; now[26] = b.snow ?? 0; now[27] = b.wiper ?? -1; now[28] = b.gauge; now[29] = b.rev; now[30] = b.bladeLamp; now[31] = b.frost;
    const cabin = b.cabin;
    now[32] = cabin ? (cabin.lead === 'readying' ? 2 : 1) : 0; now[33] = cabin?.tomas ?? 0; now[34] = cabin?.moxie ?? 0;
    now[35] = cabin ? cabin.crew.reduce((sum, k, i) => sum + (k + 1) * 6 ** i, 0) : 0;
    now[36] = b.turbo ? 1 : 0;
    let same = true;
    for (let i = 0; i < now.length && same; i++) same = Math.abs(now[i] - this.built[i]) <= 1e-4;
    if (!same) {
      this.built.set(now);
      this.mesh.build(b);
      this.version = ++versions;
      const marks = this.mesh.marks;
      for (let k = 0; k < 3; k++) {
        const at = k === 0 ? x : k === 1 ? y : base;
        this.eye[k] = at + marks.eye[k];
        this.hitch[k] = at + marks.hitch[k];
        this.beaconAt[k] = at + marks.beacon[k];
        this.forward[k] = this.mesh.forward[k];
        this.up[k] = this.mesh.up[k];
      }
    }

    this.beamed = false;
    this.glowing = false;
    if (!effects || pose.effects === false) {
      this.traces[0].reset();
      this.traces[1].reset();
      return !same;
    }
    const upright = Math.abs(this.roll) < 0.9 && Math.abs(this.pitch) < 1;
    // From the seat the beacon is overhead and out of sight: its glow would only be a smear across the glass.
    this.glowing = beacon && this.view === 'outside';
    for (let k = 0; k < 2; k++) {
      const side = k === 0 ? 1 : -1;
      const s = this.sources[k];
      s.x = x + side * g * sin;
      s.y = y - side * g * cos;
      s.ground = groundAt(s.x, s.y);
      s.heading = heading;
      s.speed = k === 0 ? left : right;
      s.throttle = throttle;
      s.powder = powder;
      s.upright = upright;
      s.trail = pose.trail !== false;
      s.reduced = reduced;
      effects.feed(this.traces[k], s, dt, time, groundAt);
    }
    if (hit > 0) {
      const s = this.sources[0];
      effects.burst({ ...s, x, y, ground: base, speed: pose.speed }, hit, time, groundAt);
    }
    // With the blade down it rolls snow off both ends of it.
    const ploughing = this.blade < -0.5 && pose.speed > 8 && upright ? clamp(pose.speed / 60, 0, 1) * (0.4 + 0.6 * powder) : 0;
    this.plough = Math.min(3, this.plough + 16 * ploughing * (reduced ? 0.4 : 1) * dt);
    while (this.plough >= 1) {
      this.plough--;
      this.flip = -this.flip;
      const side = this.flip;
      const ahead = 88 + this.random() * 6;
      const out = side * (40 + this.random() * 8);
      const px = x + cos * ahead + sin * out;
      const py = y + sin * ahead - cos * out;
      const away = side * (26 + this.random() * 26);
      const along = pose.speed * 0.7;
      effects.puff(px, py, groundAt(px, py) + 4, cos * along + sin * away, sin * along - cos * away, 18 + this.random() * 24,
        0.5 + this.random() * 0.4, 6 + this.random() * 4, 2.4, 0.5 + 0.2 * powder, this.random() < 0.2);
    }
    // Where its lamps fall on the snow ahead of it.
    if (lights && upright) {
      const beam = this.beam;
      const corners = [[250, 62], [250, -62], [78, -30], [78, 30]] as const;
      for (let k = 0; k < 4; k++) {
        const bx = x + corners[k][0] * cos + corners[k][1] * sin;
        const by = y + corners[k][0] * sin - corners[k][1] * cos;
        beam[k * 3] = bx;
        beam[k * 3 + 1] = by;
        beam[k * 3 + 2] = groundAt(bx, by) + 0.5;
      }
      this.beamed = true;
    }
    return !same;
  }
}

/** One rescue sled, kept under its id while the scene goes on drawing it. */
export class RescueSledActor implements SolidMachine {
  id = '';
  readonly mesh = new RescueSledMesh();
  readonly trace = new FxTrace();
  version = 0;
  x = 0;
  y = 0;
  ground = 0;
  heading = 0;
  readonly plane = new Float32Array(3);
  pack = 0;
  reach = 4;
  pitch = 0;
  roll = 0;
  sink = 0;
  speed = 0;
  seenAt = -Infinity;
  frame = -1;
  private fresh = true;
  private readonly built = new Float64Array(16).fill(NaN);
  private readonly now = new Float64Array(16);
  private readonly source: FxSource = { x: 0, y: 0, ground: 0, heading: 0, speed: 0, steer: 0, throttle: 0, powder: 0, air: 0, upright: true, trail: true, reduced: false, shape: RESCUE_SLED_SHAPE };
  private readonly towed = { dx: 0, dy: 0, dz: 0, kind: 'rope' as 'bars' | 'rope' };
  private readonly input: RescueSledBuild = { heading: 0, pitch: 0, roll: 0, sink: 0, patient: null, tow: null, low: false, ground: () => 0 };

  take(id: string): void {
    this.id = id;
    this.fresh = true;
    this.pack = 0;
    this.trace.reset();
    this.built.fill(NaN);
  }

  step(pose: RescueSledPose, dt: number, time: number, low: boolean, groundAt: (x: number, y: number) => number, effects: SnowmobileEffects | null): boolean {
    const moved = Math.hypot(pose.x - this.x, pose.y - this.y);
    const fresh = this.fresh || moved > 120 || time - this.seenAt > 1.5;
    if (fresh) this.trace.reset();
    this.fresh = false;
    this.seenAt = time;
    const ease = (rate: number): number => (fresh ? 1 : 1 - Math.exp(-dt * rate));
    const cos = Math.cos(pose.heading);
    const sin = Math.sin(pose.heading);
    // Its speed: as the rules say, or else as it has moved along its own length since the last frame.
    const covered = fresh || dt <= 0 ? 0 : ((pose.x - this.x) * cos + (pose.y - this.y) * sin) / dt;
    this.speed = pose.speed ?? toward(this.speed, clamp(covered, -260, 260), ease(8));
    const x = (this.x = pose.x);
    const y = (this.y = pose.y);
    const heading = (this.heading = pose.heading);
    const base = (this.ground = groundAt(x, y));
    const powder = clamp(pose.powder ?? 0.35, 0, 1);
    const pace = Math.abs(this.speed);

    const under = (lx: number, ly: number): number => groundAt(x + lx * cos + ly * sin, y + lx * sin - ly * cos) - base;
    const nose = under(28, 0);
    const tail = under(-34, 0);
    const climb = (nose - tail) / 62;
    const bank = (under(-4, 9) - under(-4, -9)) / 18;
    this.plane[0] = climb * cos + bank * sin;
    this.plane[1] = climb * sin - bank * cos;
    this.plane[2] = (nose + tail) / 2 + climb * 3;
    this.pitch = toward(this.pitch, pose.pitch ?? Math.atan(climb), ease(pose.pitch === undefined ? 10 : 24));
    this.roll = toward(this.roll, pose.roll ?? Math.atan(bank), ease(pose.roll === undefined ? 10 : 24));
    this.sink = toward(this.sink, powder * 1.3, ease(5));
    const working = (0.2 + 0.8 * powder) * clamp(pace / 60, 0, 1);
    this.pack = toward(this.pack, 0.08 + 0.6 * working, ease(working > this.pack ? 1.6 : 0.3));
    this.reach = 3 + 3 * powder;

    const b = this.input;
    b.heading = heading;
    b.pitch = this.pitch;
    b.roll = this.roll;
    b.sink = this.sink;
    b.patient = rescueSledLook(pose.patient);
    if (pose.tow) {
      const t = this.towed;
      t.dx = pose.tow.x - x;
      t.dy = pose.tow.y - y;
      t.dz = pose.tow.z - base;
      t.kind = pose.tow.kind;
      b.tow = t;
    } else b.tow = null;
    b.low = low;
    b.ground = (dx, dy) => groundAt(x + dx, y + dy) - base;

    const now = this.now;
    const look = b.patient;
    now[0] = x; now[1] = y; now[2] = heading; now[3] = b.pitch; now[4] = b.roll; now[5] = b.sink; now[6] = base;
    now[7] = look ? 1 + look.hat[0] + look.hat[1] * 2 + look.hat[2] * 4 : 0;
    now[8] = look ? look.bag[0] + look.bag[1] * 2 + look.bag[2] * 4 : 0;
    now[9] = b.tow ? (b.tow.kind === 'bars' ? 1 : 2) : 0;
    now[10] = b.tow?.dx ?? 0; now[11] = b.tow?.dy ?? 0; now[12] = b.tow?.dz ?? 0;
    now[13] = b.low ? 1 : 0;
    let same = true;
    for (let i = 0; i < now.length && same; i++) same = Math.abs(now[i] - this.built[i]) <= 1e-4;
    if (!same) {
      this.built.set(now);
      this.mesh.build(b);
      this.version = ++versions;
    }

    if (!effects || pose.effects === false) this.trace.reset();
    else {
      const s = this.source;
      s.x = x; s.y = y; s.ground = base; s.heading = heading; s.speed = this.speed; s.powder = powder;
      s.upright = Math.abs(this.roll) < 0.9; s.reduced = !!pose.reduced;
      effects.feed(this.trace, s, dt, time, groundAt);
    }
    return !same;
  }
}

/**
 * The dust-off: the rotor's wash tearing the snow up under a helicopter. It reaches the snow from `reach` (its skids that
 * high over it) and is the more the lower it is; a climb or a descent at `rate` is all of it, hovering low a good part,
 * and sat on its skids with the rotor turning, `idle` of it. So it is thickest as it lifts off and as it settles.
 */
export const DUST_OFF = { reach: 110, rate: 40, hover: 0.75, idle: 0.35 } as const;

/** How much snow the rotor is throwing up (0..1), turning at `rotor` (0..1), `agl` over the snow and climbing at `climb` a second. */
export function dustOff(rotor: number, agl: number, climb: number): number {
  const D = DUST_OFF;
  const h = Math.max(0, Number.isFinite(agl) ? agl : Infinity);
  const near = h >= D.reach ? 0 : 1 - (h / D.reach) * (h / D.reach) * (3 - 2 * (h / D.reach));
  const moving = Math.max(clamp(Math.abs(Number.isFinite(climb) ? climb : 0) / D.rate, 0, 1), h > 2 ? D.hover : 0);
  const r = Number.isFinite(rotor) ? clamp(rotor, 0, 1) : 0;
  return r * r * near * (D.idle + (1 - D.idle) * moving);
}

/** The helicopter, kept under its id while the scene goes on drawing it. */
export class AircraftActor implements SolidMachine {
  id = '';
  readonly mesh = new AircraftMesh();
  version = 0;
  x = 0;
  y = 0;
  /** The snow under it: its shadow lies there, and its height is counted from there. */
  ground = 0;
  heading = 0;
  readonly plane = new Float32Array(3);
  readonly pack = 0;
  readonly reach = 1;
  agl = 0;
  pitch = 0;
  roll = 0;
  speed = 0;
  yawRate = 0;
  /** How far round the main and the tail rotors have turned, and how fast they turn now (0..1). */
  blades = 0;
  tail = 0;
  rotor = 0;
  /** How fast it is climbing (or, less than 0, coming down), and how much snow its rotor is throwing up now (see `dustOff`). */
  climb = 0;
  dust = 0;
  seenAt = -Infinity;
  frame = -1;
  private fresh = true;
  private readonly washed = new FxTrace();
  private readonly built = new Float64Array(16).fill(NaN);
  private readonly now = new Float64Array(16);
  private readonly input: AircraftBuild = { heading: 0, pitch: 0, roll: 0, agl: 0, blades: 0, tail: 0, rotor: 0, door: false, low: false, ground: () => 0 };

  take(id: string): void {
    this.id = id;
    this.fresh = true;
    this.built.fill(NaN);
  }

  /** Moves it on to this frame's pose. True when the mesh had to be rebuilt. With `effects` its rotor blows the snow up under it. */
  step(pose: AircraftPose, dt: number, time: number, low: boolean, groundAt: (x: number, y: number) => number, effects: SnowmobileEffects | null = null): boolean {
    const jumped = Math.hypot(pose.x - this.x, pose.y - this.y) > 600;
    const fresh = this.fresh || jumped || time - this.seenAt > 1.5;
    this.fresh = false;
    this.seenAt = time;
    const ease = (rate: number): number => (fresh ? 1 : 1 - Math.exp(-dt * rate));
    const cos = Math.cos(pose.heading);
    const sin = Math.sin(pose.heading);
    const covered = fresh || dt <= 0 ? 0 : ((pose.x - this.x) * cos + (pose.y - this.y) * sin) / dt;
    this.speed = pose.speed ?? toward(this.speed, clamp(covered, -600, 600), ease(4));
    const turned = fresh || dt <= 0 ? 0 : wrap(pose.heading - this.heading) / dt;
    this.yawRate = toward(this.yawRate, clamp(turned, -2, 2), ease(5));
    const x = (this.x = pose.x);
    const y = (this.y = pose.y);
    const heading = (this.heading = pose.heading);
    const base = (this.ground = groundAt(x, y));
    const was = this.agl;
    this.agl = Math.max(0, pose.agl);
    const flying = this.agl > 2;
    this.climb = fresh || dt <= 0 ? 0 : toward(this.climb, clamp((this.agl - was) / dt, -400, 400), ease(6));
    // Nose down as it goes forward, banked into a turn; level on its skids.
    this.pitch = toward(this.pitch, flying ? -clamp(this.speed / 1400, -0.06, 0.2) : 0, ease(3));
    this.roll = toward(this.roll, flying ? clamp(this.yawRate * 0.35 * clamp(Math.abs(this.speed) / 200, 0, 1), -0.35, 0.35) : 0, ease(3));
    this.rotor = toward(this.rotor, clamp(pose.rotor, 0, 1), ease(2.5));
    const turn = Math.PI * 2 * AIRCRAFT.spin * this.rotor * (pose.reduced ? 0.25 : 1) * Math.max(0, dt);
    this.blades = (this.blades + turn) % (Math.PI * 2);
    this.tail = (this.tail + turn * 3.2) % (Math.PI * 2);
    // The dust-off: snow torn up under the disc and blown out, low over the snow.
    this.dust = dustOff(this.rotor, this.agl, this.climb);
    if (effects && this.dust > 0.02) effects.wash(this.washed, x, y, AIRCRAFT.rotor * CRAFT.size, this.dust, !!pose.reduced, dt, groundAt);
    else this.washed.reset();
    // Its shadow lies on the snow under it.
    const under = (lx: number, ly: number): number => groundAt(x + lx * cos + ly * sin, y + lx * sin - ly * cos) - base;
    const climb = (under(40, 0) - under(-40, 0)) / 80;
    const bank = (under(0, 20) - under(0, -20)) / 40;
    this.plane[0] = climb * cos + bank * sin;
    this.plane[1] = climb * sin - bank * cos;
    this.plane[2] = 0;

    const b = this.input;
    b.heading = heading;
    // Held level for a camera riding in its cockpit, which keeps the horizon level: it is drawn round the camera.
    b.pitch = pose.cockpit ? 0 : this.pitch;
    b.roll = pose.cockpit ? 0 : this.roll;
    b.agl = this.agl;
    b.blades = this.blades;
    b.tail = this.tail;
    b.rotor = this.rotor;
    b.door = !!pose.door;
    b.interior = !!pose.interior;
    b.cockpit = !!pose.cockpit;
    b.slide = pose.slide;
    b.basket = pose.basket;
    b.low = low;
    b.ground = (dx, dy) => groundAt(x + dx, y + dy) - base;
    const now = this.now;
    now[0] = x; now[1] = y; now[2] = heading; now[3] = b.pitch; now[4] = b.roll; now[5] = b.agl; now[6] = base;
    now[7] = b.blades; now[8] = b.tail; now[9] = b.rotor; now[10] = b.door ? 1 : 0; now[11] = low ? 1 : 0;
    now[12] = b.interior ? 1 : 0; now[13] = b.basket ?? -1; now[14] = b.slide ?? -1; now[15] = b.cockpit ? 1 : 0;
    let same = true;
    for (let i = 0; i < now.length && same; i++) same = Math.abs(now[i] - this.built[i]) <= 1e-4;
    if (!same) {
      this.built.set(now);
      this.mesh.build(b);
      this.version = ++versions;
    }
    return !same;
  }
}

/** What a view asks of the machines it draws: where each is in its buffer, and the machine. */
export interface MachineDraw { slot: number; machine: SolidMachine }

export class MachineVisuals {
  /** A fixed place for each machine: the snowcats first, then the rescue sleds. Its index is its slot in `MACHINE_SLOTS`. */
  readonly cats: readonly SnowcatActor[] = Array.from({ length: MAX_SNOWCATS }, () => new SnowcatActor());
  readonly sleds: readonly RescueSledActor[] = Array.from({ length: MAX_RESCUE_SLEDS }, () => new RescueSledActor());
  /** The machines in this frame's picture. */
  readonly shown: MachineDraw[] = [];
  readonly shownCats: SnowcatActor[] = [];
  readonly shownSleds: RescueSledActor[] = [];
  readonly aircraft: readonly AircraftActor[] = Array.from({ length: MAX_AIRCRAFT }, () => new AircraftActor());
  readonly shownAircraft: AircraftActor[] = [];
  /** Their own snow, kept apart from the snowmobiles': neither can starve the other. Null draws them without any. */
  readonly effects: SnowmobileEffects | null;
  /** For the performance panel and the checks. */
  readonly stats = { snowcats: 0, rescueSleds: 0, vertices: 0, triangles: 0, rebuilt: 0, buildMs: 0, particles: 0, trail: 0, quads: 0 };
  private time = -1;
  private frame = 0;
  private readonly traces: FxTrace[] = [];

  constructor(effects = true) {
    this.effects = effects ? new SnowmobileEffects() : null;
  }

  /** The snowcat drawn under an id this frame, for whoever puts a camera in it or hangs something on its hitch. */
  snowcat(id: string): SnowcatActor | null {
    return this.shownCats.find((actor) => actor.id === id) ?? null;
  }

  flying(id: string): AircraftActor | null {
    return this.shownAircraft.find((actor) => actor.id === id) ?? null;
  }

  rescueSled(id: string): RescueSledActor | null {
    return this.shownSleds.find((actor) => actor.id === id) ?? null;
  }

  /**
   * Brings every machine up to `time`. Called again with the same time it changes nothing, so a frame can be
   * drawn twice. `eye` is where the camera is: far machines are built coarser, and very far ones not at all.
   * Left out, every machine is built as `low` says.
   */
  update(cats: readonly SnowcatPose[] | undefined, sleds: readonly RescueSledPose[] | undefined, time: number, low: boolean,
    groundAt: (x: number, y: number) => number, eye?: ArrayLike<number>, aircraft?: readonly AircraftPose[]): void {
    const started = performance.now();
    if (this.time >= 0 && time < this.time - 1e-6) this.reset();
    const dt = this.time < 0 ? 0 : clamp(time - this.time, 0, 0.1);
    this.time = time;
    const effects = this.effects;
    if (effects && effects.low !== low) {
      effects.low = low;
      effects.clear();
    }
    this.frame++;
    this.shown.length = 0;
    this.shownCats.length = 0;
    this.shownSleds.length = 0;
    this.shownAircraft.length = 0;
    this.traces.length = 0;
    let rebuilt = 0;
    let vertices = 0;
    const catCount = Math.min(MAX_SNOWCATS, cats?.length ?? 0);
    for (let i = 0; i < catCount; i++) {
      const pose = (cats as readonly SnowcatPose[])[i];
      if (!Number.isFinite(pose.x + pose.y + pose.heading + pose.speed)) continue;
      const away = eye ? Math.hypot(pose.x - eye[0], pose.y - eye[1]) : 0;
      if (away > CAT_RANGE.far) continue;
      const actor = claim(this.cats, pose.id, this.frame);
      if (!actor) continue;
      actor.frame = this.frame;
      if (actor.step(pose, dt, time, low || away > CAT_RANGE.detail, groundAt, effects)) rebuilt++;
      vertices += actor.mesh.count;
      this.shownCats.push(actor);
      this.shown.push({ slot: this.cats.indexOf(actor), machine: actor });
      this.traces.push(actor.traces[0], actor.traces[1]);
    }
    const sledCount = Math.min(MAX_RESCUE_SLEDS, sleds?.length ?? 0);
    for (let i = 0; i < sledCount; i++) {
      const pose = (sleds as readonly RescueSledPose[])[i];
      if (!Number.isFinite(pose.x + pose.y + pose.heading)) continue;
      const away = eye ? Math.hypot(pose.x - eye[0], pose.y - eye[1]) : 0;
      if (away > RESCUE_SLED_RANGE.far) continue;
      const actor = claim(this.sleds, pose.id, this.frame);
      if (!actor) continue;
      actor.frame = this.frame;
      if (actor.step(pose, dt, time, low || away > RESCUE_SLED_RANGE.detail, groundAt, effects)) rebuilt++;
      vertices += actor.mesh.count;
      this.shownSleds.push(actor);
      this.shown.push({ slot: MAX_SNOWCATS + this.sleds.indexOf(actor), machine: actor });
      this.traces.push(actor.trace);
    }
    const flown = Math.min(MAX_AIRCRAFT, aircraft?.length ?? 0);
    for (let i = 0; i < flown; i++) {
      const pose = (aircraft as readonly AircraftPose[])[i];
      if (!Number.isFinite(pose.x + pose.y + pose.heading + pose.agl)) continue;
      const away = eye ? Math.hypot(pose.x - eye[0], pose.y - eye[1]) : 0;
      if (away > AIRCRAFT_RANGE.far) continue;
      const actor = claim(this.aircraft, pose.id, this.frame);
      if (!actor) continue;
      actor.frame = this.frame;
      if (actor.step(pose, dt, time, low || away > AIRCRAFT_RANGE.detail, groundAt, effects)) rebuilt++;
      vertices += actor.mesh.count;
      this.shownAircraft.push(actor);
      this.shown.push({ slot: MAX_SNOWCATS + MAX_RESCUE_SLEDS + this.aircraft.indexOf(actor), machine: actor });
    }
    effects?.step(dt);
    const stats = this.stats;
    stats.snowcats = this.shownCats.length;
    stats.rescueSleds = this.shownSleds.length;
    stats.vertices = vertices;
    stats.triangles = vertices / 3;
    stats.rebuilt = rebuilt;
    stats.buildMs += (performance.now() - started - stats.buildMs) * 0.1;
  }

  /** This frame's thrown snow, pressed belts and lamplight, into the follow camera's sprite list. */
  draw(list: FxList, eye: ArrayLike<number>, forward: ArrayLike<number>, storm = 0): void {
    const effects = this.effects;
    if (!effects) return;
    const before = list.count;
    effects.draw(list, this.traces, this.time, eye, forward);
    for (const cat of this.shownCats) {
      // The light of its lamps on the snow ahead: stronger the darker the day is.
      if (cat.beamed) list.patch(FX_SHEET, cat.beam, 0, FX.pool[0], FX.pool[1], FX.pool[2], FX.pool[3], 0xffe6a8, 0.1 + 0.16 * clamp(storm, 0, 1));
      if (cat.glowing) {
        const pulse = 0.5 + 0.5 * Math.sin(this.time * 5.4);
        list.upright(FX_SHEET, cat.beaconAt[0], cat.beaconAt[1], cat.beaconAt[2], 30, 30, 0.5, 0.5, FX.puff[0], FX.puff[1], FX.puff[2], FX.puff[3], 0, 0xffb040, 0.2 + 0.22 * pulse, false);
      }
    }
    const stats = this.stats;
    stats.particles = effects.stats.particles;
    stats.trail = effects.stats.trail;
    stats.quads = list.count - before;
  }

  reset(): void {
    for (const actor of this.cats) actor.take('');
    for (const actor of this.sleds) actor.take('');
    for (const actor of this.aircraft) actor.take('');
    this.effects?.clear();
    this.shown.length = 0;
    this.shownCats.length = 0;
    this.shownSleds.length = 0;
    this.shownAircraft.length = 0;
    this.traces.length = 0;
    this.time = -1;
  }
}

interface Claimed { id: string; frame: number; seenAt: number; take(id: string): void }

/** The actor already drawn under an id, or else the one longest out of the picture. Null when every one is taken this frame. */
function claim<T extends Claimed>(actors: readonly T[], id: string, frame: number): T | null {
  let spare: T | null = null;
  for (const actor of actors) {
    if (actor.id === id) return actor.frame === frame ? null : actor;
    if (actor.frame !== frame && (!spare || actor.seenAt < spare.seenAt)) spare = actor;
  }
  spare?.take(id);
  return spare;
}

export { AIRCRAFT, RESCUE_SLED };
