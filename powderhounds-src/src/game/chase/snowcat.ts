// Ines's snowcat as a solid figure: two belts on their wheels, each run by itself, a tub between them, a cab
// forward with its glass, its lamps and whoever is driving, a rear cabin for whoever is being carried out, a
// blade on its arms in front and a hitch behind. Lofted into one small mesh that is rebuilt as it moves, in the
// vertex layout the snowmobile uses, so the follow camera and the Dimensional Map both draw it with what they
// have. Nothing here decides where the machine goes: it is drawn from a pose the rules publish.
// Pure numbers: no Phaser, no DOM, no WebGL.

import { FINISH, MACHINE_VERTEX, MachineMesh, clamp, mix, rgb, type RGB } from './machine-mesh';

export type SnowcatOperator = 'ines' | 'lead';
/**
 * How much of the cab is drawn. `outside` is the whole machine. `cab` is for a lens at the operator's eyes: no
 * glass, no operator and no seat, and the cab's own panels in their inside trim. `cab-open` leaves the cab out
 * altogether, for a picture that brings an interior of its own.
 */
export type SnowcatView = 'outside' | 'cab' | 'cab-open';

/**
 * The snowcat for one frame, as a view is asked to draw it. Angles are radians; lengths are world units. Only
 * `id`, the position, `heading` and `speed` are needed: everything left out is read off the snow under it and
 * off how it has moved.
 */
export interface SnowcatPose {
  /** Names the machine from frame to frame: its belts, its springs and the snow it has thrown carry on under it. */
  id: string;
  /** The point of the map under the middle of the machine. */
  x: number;
  y: number;
  /** Map angle it points along, in the convention of `control.moxie.heading`: 0 east, +pi/2 south. */
  heading: number;
  /** Along its heading, in world units a second. Negative backing up. */
  speed: number;
  /** Radians a second, positive toward the right. Left out, it is taken from how the heading has changed. */
  yawRate?: number;
  /** Each belt's own speed over the ground. Left out: `speed` plus and minus what the turn asks of each side. */
  tracks?: { left: number; right: number };
  /** Positive nose up. Left out, it follows the snow under its tracks. */
  pitch?: number;
  /** Lean, positive with the right side down. Left out, it lies as the snow under it lies. */
  roll?: number;
  /** The springs: -1 hanging at full reach, 0 standing at rest, 1 bottomed. */
  suspension?: number;
  /** 0..1. Left out, it is guessed from the speed. */
  throttle?: number;
  /** 0..1: the tail lamps brighten. */
  brake?: number;
  /** The snow under it: 0 packed hard, 1 deep and loose. It sits deeper, and throws more, in soft snow. */
  powder?: number;
  /** 0..1, a blow this frame. A rise in it throws one burst of snow and takes up the springs. */
  impact?: number;
  /** Who is in the seat. Null or left out, the cab is empty. */
  operator?: SnowcatOperator | null;
  /** Someone is loaded in the rear cabin: its lamp is lit and they can be seen through its windows. */
  patient?: boolean;
  /** Head, work and tail lamps lit. Left out, they are lit while someone is driving. */
  lights?: boolean;
  /** The roof beacon turning. Left out, it turns while the machine is lit or moving. */
  beacon?: boolean;
  /** The blade: -1 down on the snow, 0 carried, 1 raised. */
  blade?: number;
  /** 0..1: snow lying on it, from a dusting on the roof to a machine that has stood out a night of storm. */
  snow?: number;
  /** The windscreen wipers: null or left out, parked; 0..1, where they are in their sweep (see wiperSweep). */
  wiper?: number | null;
  /** The cab door on the left: 0 shut to 1 open, for someone boarding. */
  door?: number;
  /** The rear cabin's door: 0 shut to 1 open, for loading. */
  rearDoor?: number;
  /** Something is on the hitch: its pin is dropped. */
  towing?: boolean;
  view?: SnowcatView;
  /** False draws the machine alone: no thrown snow, no belts pressed into the snow, no light on it. */
  effects?: boolean;
  /** False leaves out only the track pressed into the snow, for a scene that already draws one there. */
  trail?: boolean;
  /** The player has asked for less motion: the springs settle sooner, less snow is thrown, the beacon holds steady. */
  reduced?: boolean;
}

/** The machine's own measurements, in its own axes: x forward, y to its left, z up from the snow it stands on. */
export const SNOWCAT = {
  /** Blade to hitch, across the blade, and snow to the top of the cab roof (the whip aerial stands a little higher). */
  length: 188,
  width: 96,
  height: 102,
  /** A sphere that holds the whole machine, for whoever frames it. */
  bound: { radius: 124, height: 46 },
  /** Half the distance between the middles of its two belts. */
  gauge: 31,
  /** Each belt where it lies on the snow, and half its width. */
  track: { front: 60, rear: -64, half: 13 },
  /** The operator's eyes: the seat is in the middle of the cab. */
  eye: { x: 22, y: 0, z: 78 },
  seat: { x: 14, y: 0, z: 52 },
  /** The sill of the cab door, on the left: where someone boards. */
  door: { x: 25, y: 29, z: 30 },
  /** The sill of the rear cabin's door: where someone is loaded. */
  rearDoor: { x: -78, y: 0, z: 30 },
  /** The tow pin. */
  hitch: { x: -88.5, y: 0, z: 18.5 },
} as const;

type Local = { readonly x: number; readonly y: number; readonly z: number };

/**
 * Where a point of the machine is on the mountain, with the machine as the pose has it. `ground` is the height of
 * the snow under the middle of it. A pose without `pitch` or `roll` is taken as standing level.
 */
export function snowcatPoint(pose: Pick<SnowcatPose, 'x' | 'y' | 'heading' | 'pitch' | 'roll'>, ground: number, local: Local): { x: number; y: number; z: number } {
  const cp = Math.cos(pose.pitch ?? 0);
  const sp = Math.sin(pose.pitch ?? 0);
  const cr = Math.cos(pose.roll ?? 0);
  const sr = Math.sin(pose.roll ?? 0);
  // Right side down, then nose up: the order the mesh is turned in.
  const y1 = local.y * cr - local.z * sr;
  const z1 = local.z * cr + local.y * sr;
  const along = local.x * cp - z1 * sp;
  const up = z1 * cp + local.x * sp;
  const ch = Math.cos(pose.heading);
  const sh = Math.sin(pose.heading);
  return { x: pose.x + ch * along + sh * y1, y: pose.y + sh * along - ch * y1, z: ground + up };
}
type Posed = Pick<SnowcatPose, 'x' | 'y' | 'heading' | 'pitch' | 'roll'>;
export const snowcatEye = (pose: Posed, ground: number): { x: number; y: number; z: number } => snowcatPoint(pose, ground, SNOWCAT.eye);
export const snowcatHitch = (pose: Posed, ground: number): { x: number; y: number; z: number } => snowcatPoint(pose, ground, SNOWCAT.hitch);
export const snowcatDoor = (pose: Posed, ground: number): { x: number; y: number; z: number } => snowcatPoint(pose, ground, SNOWCAT.door);
export const snowcatRearDoor = (pose: Posed, ground: number): { x: number; y: number; z: number } => snowcatPoint(pose, ground, SNOWCAT.rearDoor);

export const CAT_VERTEX = MACHINE_VERTEX;
export const CAT_MAX_VERTICES = 9600;

// The machine, in the colours of its sprite (art/atlas.ts) and of Ines's own jacket.
const ORANGE = rgb('#ef7d22');
const ORANGE_DEEP = rgb('#b9530f');
const AMBER = rgb('#f0a52e');
const CREAM = rgb('#f6f9ff');
const SNOW = rgb('#f4f8ff');
const INK = rgb('#0f1a2c');
const CHARCOAL = rgb('#273142');
const TRIM = rgb('#1b2433');
const STEEL = rgb('#8a97ab');
const STEEL_DEEP = rgb('#566178');
const BELT = rgb('#161c27');
const GROUSER = rgb('#a9b4c4');
const SEAT = rgb('#1d2638');
const GLASS: RGB = [0.74, 0.88, 1];
const LAMP_LIT = rgb('#fff0b8');
const LAMP_DARK = rgb('#b9b6a2');
const TAIL_LIT: RGB = [1, 0.2, 0.14];
const TAIL_DARK: RGB = [0.42, 0.07, 0.06];
const BEACON_LIT = rgb('#ffc24a');
const BEACON_DIM = rgb('#b9741c');
const SCREEN: RGB = [0.35, 0.86, 0.78];
const DIAL: RGB = [1, 0.66, 0.22];
const TELL_GREEN: RGB = [0.3, 0.95, 0.4];
const TELL_BLUE: RGB = [0.35, 0.6, 1];
const RADIO_GLOW: RGB = [0.45, 1, 0.6];
const RED = rgb('#d8452e');
const BAG = rgb('#1f9d8b');
const SKIN = rgb('#d9a488');
const BOOT = rgb('#243245');
const GLOVE = rgb('#172535');

interface Outfit { shell: RGB; dark: RGB; pants: RGB; helmet: RGB; lens: RGB; trim: RGB; skin: RGB }
// The operators, in the colours of their own rigs (characters/rider-art.ts).
const OUTFITS: Record<SnowcatOperator, Outfit> = {
  ines: { shell: rgb('#efa833'), dark: rgb('#a35b22'), pants: rgb('#26303c'), helmet: rgb('#273f51'), lens: rgb('#dc8a47'), trim: rgb('#ffe2a1'), skin: rgb('#d29578') },
  lead: { shell: rgb('#e94539'), dark: rgb('#8f252b'), pants: rgb('#212b3c'), helmet: rgb('#e9eef3'), lens: rgb('#eca148'), trim: rgb('#fff3de'), skin: rgb('#e9b48f') },
};

export const CAT = {
  /** How far a belt's bottom run moves against the tub, bottomed and hanging; and each road wheel either side of that. */
  travel: { up: 4, down: 3.5 },
  wheel: { up: 4, down: 3.5 },
  /** Where the road wheels stand along each belt, back to front. */
  wheels: [-56, -30, -4, 22, 48],
  /** Bars round each belt, at full detail and at low, and the length of a belt at rest. */
  grousers: { high: 34, low: 17 },
  round: 338,
  /** The cab door's and the rear door's swing, fully open, in radians. */
  swing: { door: 1.25, rear: 1.45 },
  /** How high the blade's edge is carried: down, at rest, raised. */
  blade: { down: 0, carry: 8, up: 18 },
} as const;

/** Everything the mesh is drawn from. The same numbers give the same mesh. */
export interface SnowcatBuild {
  heading: number;
  pitch: number;
  roll: number;
  /** The springs as they stand this frame: -1 hanging, 0 at rest, 1 bottomed. */
  compression: number;
  /** The tub's own movement on its springs over the belts, in world units: the engine's shake, a dip under braking. */
  bob: number;
  /** How far each belt has run, in world units. */
  trackLeft: number;
  trackRight: number;
  /** How far the belts have settled into the snow. */
  sink: number;
  operator: SnowcatOperator | null;
  /** The two sticks, -1 pulled back to 1 pushed forward, and the operator's sway, positive to the right. */
  stickLeft: number;
  stickRight: number;
  sway: number;
  /** -1 down, 0 carried, 1 raised. */
  blade: number;
  /** 0..1: the snow lying on it. Left out, none. */
  snow?: number;
  /** The wipers: null or left out, parked; 0..1 across their sweep. */
  wiper?: number | null;
  /** 0 shut to 1 open. */
  door: number;
  rearDoor: number;
  brake: number;
  lights: boolean;
  /** The beacon lit, and how far round its lamp has turned, in radians. */
  beacon: boolean;
  spin: number;
  patient: boolean;
  towing: boolean;
  view: SnowcatView;
  low: boolean;
  /** The snow at a map offset from the machine, relative to the snow under it. */
  ground(dx: number, dy: number): number;
}

const LOOP = 17;

export class SnowcatMesh extends MachineMesh {
  /**
   * Points of the machine as built, as map offsets from the snow under it (east, south, up): the operator's eyes,
   * the hitch, the door sills, the beacon, the lamps, the middle of the blade's edge and the ends of each belt.
   */
  readonly marks = {
    eye: new Float64Array(3), hitch: new Float64Array(3), door: new Float64Array(3), rearDoor: new Float64Array(3), beacon: new Float64Array(3),
    lampLeft: new Float64Array(3), lampRight: new Float64Array(3), blade: new Float64Array(3), nose: new Float64Array(3), tail: new Float64Array(3),
    frontLeft: new Float64Array(3), frontRight: new Float64Array(3), rearLeft: new Float64Array(3), rearRight: new Float64Array(3),
    handLeft: new Float64Array(3), handRight: new Float64Array(3), stickLeft: new Float64Array(3), stickRight: new Float64Array(3), helmet: new Float64Array(3),
    doorEdge: new Float64Array(3), rearDoorEdge: new Float64Array(3), roof: new Float64Array(3),
  };
  /** Out through the windscreen, and the cab's own up, as the map sees them. */
  readonly forward = new Float64Array(3);
  readonly up = new Float64Array(3);
  /** Each bar's place on its belt, along the machine and up: the left belt's, then the right's. For the checks. */
  readonly grousers: [number[], number[]] = [[], []];
  /** Each road wheel's height against the tub, left belt then right, back to front. */
  readonly wheels = new Float64Array(CAT.wheels.length * 2);

  private readonly loop = new Float64Array(LOOP * 2);
  private readonly spans = new Float64Array(LOOP);
  private readonly sticks = new Float64Array(6);

  constructor() {
    super(CAT_MAX_VERTICES);
  }

  build(b: SnowcatBuild): void {
    this.begin(b.heading, b.pitch, b.roll);
    this.grousers[0].length = 0;
    this.grousers[1].length = 0;

    // It stands on its belts: raised until the highest snow under the four ends of them is touched.
    const c = clamp(b.compression, -1, 1);
    const belt = c >= 0 ? c * CAT.travel.up : c * CAT.travel.down;
    const T = SNOWCAT.track;
    let lift = -Infinity;
    for (const side of [1, -1]) {
      for (const x of [T.front, T.rear]) lift = Math.max(lift, this.clearance(x, side * SNOWCAT.gauge, belt, b.ground));
    }
    lift -= b.sink;
    this.raise(lift);

    this.track(b, 1, belt, b.trackLeft);
    this.track(b, -1, belt, b.trackRight);

    this.push();
    this.translate(0, 0, b.bob);
    this.chassis(b);
    this.rearCabin(b);
    this.blade(b);
    const cab = b.view !== 'cab-open';
    if (cab) this.cab(b);
    if (cab && b.view === 'outside' && b.operator) this.operator(b, OUTFITS[b.operator]);
    else {
      this.mark(this.marks.helmet, SNOWCAT.eye.x - 5, 0, SNOWCAT.eye.z + 4);
      this.mark(this.marks.handLeft, 0, 0, 0);
      this.mark(this.marks.handRight, 0, 0, 0);
    }
    if (cab && b.view === 'outside' && (b.snow ?? 0) > 0.02) this.snowLoad(b);
    this.mark(this.marks.eye, SNOWCAT.eye.x, SNOWCAT.eye.y, SNOWCAT.eye.z);
    this.mark(this.marks.hitch, SNOWCAT.hitch.x, SNOWCAT.hitch.y, SNOWCAT.hitch.z);
    this.mark(this.marks.door, SNOWCAT.door.x, SNOWCAT.door.y, SNOWCAT.door.z);
    this.mark(this.marks.rearDoor, SNOWCAT.rearDoor.x, SNOWCAT.rearDoor.y, SNOWCAT.rearDoor.z);
    this.mark(this.marks.roof, 26, 0, 93.5);
    this.mark(this.marks.nose, 63.4, 0, 44);
    this.mark(this.marks.tail, -76.4, 0, 57);
    this.aim(this.forward, 1, 0, 0);
    this.aim(this.up, 0, 0, 1);

    this.opaque = this.count;
    this.glass(b, cab && b.view === 'outside');
    this.pop();
    this.measure();
  }

  /**
   * Snow lying on the machine as it is seen from outside: a cap on both roofs, on the bonnet and the blade and along
   * the tops of the belts, deeper as `snow` goes to 1, and by then banked up its sides and over its lamps' brows.
   */
  private snowLoad(b: SnowcatBuild): void {
    const k = clamp(b.snow ?? 0, 0, 1);
    const deep = 1.5 + 12 * k;
    this.paint(SNOW, FINISH.paint);
    // The cab roof and the cabin roof behind it, each with a softer, narrower crown on top.
    this.box(3, -24.5, 90, 51, 24.5, 90 + deep);
    this.box(9, -19, 90 + deep, 45, 19, 90 + deep * 1.55);
    this.box(-76, -25, 68, 2, 25, 68 + deep * 1.15);
    this.box(-68, -19, 68 + deep * 1.15, -6, 19, 68 + deep * 1.75);
    // The nose under the windscreen.
    this.box(52, -26, 56, 63.5, 26, 56 + deep * 0.6);
    // Along the top of each belt.
    for (const side of [1, -1]) this.box(-60, side * (SNOWCAT.gauge - 11), 27, 56, side * (SNOWCAT.gauge + 11), 27 + deep * 0.7);
    if (k > 0.45) {
      // A night's worth: banked against the sides to the sills, and a drift across the back step.
      const bank = (k - 0.45) / 0.55;
      for (const side of [1, -1]) this.box(-70, side * 27, 8, 50, side * (30 + 12 * bank), 16 + 26 * bank);
      this.box(-92, -24, 8, -76, 24, 14 + 22 * bank);
      this.box(63, -30, 4, 76, 30, 10 + 14 * bank);
    }
  }

  // --- the belts -------------------------------------------------------------

  /** One belt: round its wheels, its bars moving with the ground it has covered, each road wheel on the snow under it. */
  private track(b: SnowcatBuild, side: number, belt: number, travel: number): void {
    const y = side * SNOWCAT.gauge;
    const half = SNOWCAT.track.half;
    const W = CAT.wheels;
    const at = side > 0 ? 0 : W.length;
    const wheels = this.wheels;
    const upright = this.upright;
    for (let i = 0; i < W.length; i++) {
      // Each wheel on the snow under it, as far as its arm will reach.
      const snow = !b.low && upright > 0.3 ? (this.clearance(W[i], y, 0, b.ground) - b.sink - this.lift) / upright : belt;
      wheels[at + i] = clamp(snow, belt - CAT.wheel.down, belt + CAT.wheel.up);
    }
    // Along the bottom over the road wheels, up round the idler, back over the top, down round the sprocket.
    const loop = this.loop;
    let n = 0;
    const to = (x: number, z: number): void => { loop[n++] = x; loop[n++] = z; };
    to(-62, wheels[at]);
    for (let i = 0; i < W.length; i++) to(W[i], wheels[at + i]);
    to(58, wheels[at + W.length - 1]);
    for (const a of [-1.05, -0.35, 0.35, 1.05, Math.PI / 2]) to(64 + Math.cos(a) * 11, belt + 13 + Math.sin(a) * 11);
    for (const a of [Math.PI / 2, 2.27, 2.97, 3.67, 4.36]) to(-68 + Math.cos(a) * 12, belt + 14 + Math.sin(a) * 12);
    let round = 0;
    this.paint(BELT, FINISH.rubber);
    for (let i = 0; i < LOOP; i++) {
      const k = (i + 1) % LOOP;
      const length = Math.hypot(loop[k * 2] - loop[i * 2], loop[k * 2 + 1] - loop[i * 2 + 1]);
      this.spans[i] = length;
      round += length;
      this.quad(loop[i * 2], y + half, loop[i * 2 + 1], loop[i * 2], y - half, loop[i * 2 + 1], loop[k * 2], y - half, loop[k * 2 + 1], loop[k * 2], y + half, loop[k * 2 + 1]);
    }

    // The bars stay where they are on the snow, so on the machine the bottom run goes backwards as it goes forwards.
    const bars = b.low ? CAT.grousers.low : CAT.grousers.high;
    const pitch = round / bars;
    // Measured in turns of the belt, so the bars do not jump as the wheels change the length of the loop.
    const turns = -travel / CAT.round;
    const phase = (turns - Math.floor(turns)) * round;
    const tall = b.low ? 1.7 : 2.3;
    const thick = b.low ? 1.5 : 1.1;
    const seen = this.grousers[side > 0 ? 0 : 1];
    this.paint(GROUSER, FINISH.metal);
    for (let i = 0; i < bars; i++) {
      let s = (phase + i * pitch) % round;
      let k = 0;
      while (s > this.spans[k] && k < LOOP - 1) s -= this.spans[k++];
      const q = (k + 1) % LOOP;
      const span = this.spans[k] || 1;
      const t = s / span;
      const tx = (loop[q * 2] - loop[k * 2]) / span;
      const tz = (loop[q * 2 + 1] - loop[k * 2 + 1]) / span;
      const x = mix(loop[k * 2], loop[q * 2], t);
      const h = mix(loop[k * 2 + 1], loop[q * 2 + 1], t);
      seen.push(x, h);
      // Outward from the loop: square to the run, away from the wheels.
      const ox = tz * tall;
      const oz = -tx * tall;
      const ax = x - tx * thick;
      const az = h - tz * thick;
      const bx = x + tx * thick;
      const bz = h + tz * thick;
      this.quad(ax + ox, y + half, az + oz, ax + ox, y - half, az + oz, bx + ox, y - half, bz + oz, bx + ox, y + half, bz + oz);
      if (b.low) continue;
      this.quad(ax, y + half, az, ax, y - half, az, ax + ox, y - half, az + oz, ax + ox, y + half, az + oz);
      this.quad(bx, y + half, bz, bx, y - half, bz, bx + ox, y - half, bz + oz, bx + ox, y + half, bz + oz);
    }

    // What the belt runs on: the wheels are seen from outside, between the bars.
    const out = y + side * (half - 3.2);
    const sides = b.low ? 5 : 7;
    this.paint(STEEL_DEEP, FINISH.metal);
    this.wheel(64, out, belt + 13, 9.6, 2.4, sides, side);
    this.paint(ORANGE_DEEP, FINISH.paint);
    this.wheel(-68, out, belt + 14, 10.6, 2.4, sides, side);
    if (!b.low) {
      this.paint(STEEL_DEEP, FINISH.metal);
      for (let i = 0; i < W.length; i++) this.wheel(W[i], out, wheels[at + i] + 7.4, 6.6, 2.2, 6, side);
      this.paint(INK, FINISH.metal);
      for (let i = 0; i < W.length; i++) this.wheel(W[i], out + side * 0.5, wheels[at + i] + 7.4, 2.2, 2.2, 4, side);
    }
    // The beam the wheels hang from, and the fender over the top run with its lip.
    this.paint(CHARCOAL, FINISH.metal);
    this.box(-64, y - 4, belt + 11, 60, y + 4, belt + 16);
    const inner = side * 17;
    const outer = side * 46;
    this.paint(CHARCOAL, FINISH.plastic);
    this.quad(-82, inner, 30.5, 68, inner, 30.5, 68, outer, 30.5, -82, outer, 30.5);
    this.quad(68, inner, 30.5, 79, inner, 22.5, 79, outer, 22.5, 68, outer, 30.5);
    this.paint(ORANGE, FINISH.paint);
    this.quad(-82, outer, 27.4, 68, outer, 27.4, 68, outer, 30.5, -82, outer, 30.5);
    this.quad(68, outer, 27.4, 79, outer, 19.4, 79, outer, 22.5, 68, outer, 30.5);

    this.mark(side > 0 ? this.marks.frontLeft : this.marks.frontRight, SNOWCAT.track.front, y, wheels[at + W.length - 1]);
    this.mark(side > 0 ? this.marks.rearLeft : this.marks.rearRight, SNOWCAT.track.rear, y, wheels[at]);
  }

  // --- the body --------------------------------------------------------------

  /** The tub between the belts, the step at the back of it and the hitch. */
  private chassis(b: SnowcatBuild): void {
    this.paint(CHARCOAL, FINISH.metal);
    this.box(-74, -17, 9, 62, 17, 30);
    // The step across the back, and the hitch under it.
    this.paint(STEEL_DEEP, FINISH.metal);
    this.box(-83, -21, 19.5, -76, 21, 21.5);
    this.box(-88, -2.6, 15.5, -74, 2.6, 20.5);
    if (b.towing) {
      this.paint(STEEL, FINISH.metal);
      this.tube([SNOWCAT.hitch.x, 0, 12.5, SNOWCAT.hitch.x, 0, 24.5], [1.1, 1.1], 4);
      this.paint(AMBER, FINISH.paint);
      this.box(SNOWCAT.hitch.x - 1.6, -1.6, 24.5, SNOWCAT.hitch.x + 1.6, 1.6, 26.1);
    } else if (!b.low) {
      // The pin, stowed in its keeper beside the receiver.
      this.paint(STEEL, FINISH.metal);
      this.tube([-80, 4.4, 15, -80, 4.4, 24], [0.9, 0.9], 4);
    }
    if (!b.low) {
      // Grab rails up either side of the rear door.
      this.paint(AMBER, FINISH.paint);
      for (const side of [1, -1]) this.tube([-76.4, side * 17, 34, -78.6, side * 17, 36, -78.6, side * 17, 58, -76.4, side * 17, 60], [0.65, 0.65, 0.65, 0.65], 4);
    }
  }

  /** The cabin behind the cab: where a patient rides out, with its windows, its door at the back and its lamps. */
  private rearCabin(b: SnowcatBuild): void {
    const x0 = -76;
    const x1 = 2;
    for (const side of [1, -1]) {
      const lo = side * 26;
      const hi = side * 24;
      const at = (z: number): number => mix(lo, hi, (z - 30) / 38);
      this.paint(ORANGE_DEEP, FINISH.paint);
      this.quad(x0, at(30), 30, x1, at(30), 30, x1, at(45), 45, x0, at(45), 45);
      this.paint(AMBER, FINISH.paint);
      this.quad(x0, at(45), 45, x1, at(45), 45, x1, at(48.5), 48.5, x0, at(48.5), 48.5);
      this.paint(ORANGE, FINISH.paint);
      this.quad(x0, at(62), 62, x1, at(62), 62, x1, at(68), 68, x0, at(68), 68);
      // The posts between its windows.
      for (const [from, to] of [[x0, -69], [-41, -36], [-9, x1]]) this.quad(from, at(48.5), 48.5, to, at(48.5), 48.5, to, at(62), 62, from, at(62), 62);
      if (!b.low) {
        // The rescue cross under the windows.
        const y = at(38) + side * 0.35;
        this.paint(CREAM, FINISH.paint);
        this.quad(-45, y, 33, -33, y, 33, -33, y, 43, -45, y, 43);
        this.paint(RED, FINISH.paint);
        const proud = y + side * 0.3;
        this.quad(-40.4, proud, 34, -37.6, proud, 34, -37.6, proud, 42, -40.4, proud, 42);
        this.quad(-43.6, proud, 36.6, -34.4, proud, 36.6, -34.4, proud, 39.4, -43.6, proud, 39.4);
      }
    }
    // Its roof, with snow-white on top as the sprite has it.
    this.paint(CREAM, FINISH.paint);
    this.box(x0 - 1.2, -25, 68, x1, 25, 70.6);

    // The back of it: a panel each side of the door, the tail lamps, a work lamp over the door.
    this.paint(ORANGE, FINISH.paint);
    for (const side of [1, -1]) this.quad(x0, side * 14, 30, x0, side * 26, 30, x0, side * 24, 68, x0, side * 14, 68);
    this.quad(x0, -14, 64, x0, 14, 64, x0, 14, 68, x0, -14, 68);
    const glow = clamp(b.brake, 0, 1);
    for (const side of [1, -1]) {
      if (b.lights) this.paint([mix(0.62, TAIL_LIT[0], glow), mix(0.1, TAIL_LIT[1], glow), mix(0.08, TAIL_LIT[2], glow)], FINISH.lamp);
      else if (glow > 0.05) this.paint([mix(TAIL_DARK[0], TAIL_LIT[0], glow), mix(TAIL_DARK[1], TAIL_LIT[1], glow), mix(TAIL_DARK[2], TAIL_LIT[2], glow)], FINISH.lamp);
      else this.paint(TAIL_DARK, FINISH.plastic);
      this.box(x0 - 0.9, side * 20 - 2.6, 53, x0, side * 20 + 2.6, 60);
    }
    this.paint(b.lights ? LAMP_LIT : LAMP_DARK, b.lights ? FINISH.lamp : FINISH.paint);
    this.box(x0 - 1.4, -3, 65, x0, 3, 67.4);

    // The door, hung on its right edge.
    const open = clamp(b.rearDoor, 0, 1) * CAT.swing.rear;
    this.push();
    this.translate(x0 - 0.3, -14, 0);
    this.rotZ(-open);
    this.paint(ORANGE_DEEP, FINISH.paint);
    this.quad(0, 0, 31, 0, 28, 31, 0, 28, 49, 0, 0, 49);
    this.quad(0, 0, 62, 0, 28, 62, 0, 28, 64, 0, 0, 64);
    this.quad(0, 0, 49, 0, 5, 49, 0, 5, 62, 0, 0, 62);
    this.quad(0, 23, 49, 0, 28, 49, 0, 28, 62, 0, 23, 62);
    this.paint(STEEL, FINISH.metal);
    this.box(-0.9, 23.4, 44, 0, 26.4, 46);
    this.mark(this.marks.rearDoorEdge, 0, 28, 46);
    this.pop();

    // The floor, and whoever is loaded: the lamp over them is lit.
    this.paint(TRIM, FINISH.plastic);
    this.quad(x0, -25.6, 30.2, x1, -25.6, 30.2, x1, 25.6, 30.2, x0, 25.6, 30.2);
    if (b.patient) {
      this.paint(LAMP_LIT, FINISH.lamp);
      this.box(-46, -5, 66.6, -30, 5, 67.6);
      if (!b.low) {
        this.paint(STEEL, FINISH.metal);
        this.box(-70, -8.5, 40, -8, 8.5, 41.2);
        this.paint(BAG, FINISH.cloth);
        this.box(-66, -7, 41.2, -24, 7, 47.6);
        this.paint(AMBER, FINISH.cloth);
        this.box(-54, -7.2, 41.2, -51, 7.2, 47.8);
        this.box(-38, -7.2, 41.2, -35, 7.2, 47.8);
        this.paint(SKIN, FINISH.cloth);
        this.box(-22, -3.6, 42, -15, 3.6, 48.6);
      }
    }
  }

  /** The blade on its two arms and its ram: carried, down on the snow, or raised. */
  private blade(b: SnowcatBuild): void {
    const set = clamp(b.blade, -1, 1);
    const z = set < 0 ? mix(CAT.blade.carry, CAT.blade.down, -set) : mix(CAT.blade.carry, CAT.blade.up, set);
    const x = 80;
    // The arms and the ram, from the tub out to the back of it.
    this.paint(CHARCOAL, FINISH.metal);
    for (const side of [1, -1]) this.tube([61, side * 14, 13, x + 1, side * 14, z + 9], [2, 2], b.low ? 4 : 5);
    this.paint(ORANGE_DEEP, FINISH.paint);
    this.tube([62.6, 0, 33, mix(62.6, x, 0.55), 0, mix(33, z + 24, 0.55)], [2.3, 2.3], b.low ? 4 : 5);
    this.paint(STEEL, FINISH.metal);
    this.tube([mix(62.6, x, 0.55), 0, mix(33, z + 24, 0.55), x + 1.4, 0, z + 24], [1.2, 1.2], 4);

    this.push();
    this.translate(x, 0, z);
    this.rotY(set * 0.12);
    // Up its face: the cutting edge, the curve of it, the lip. Across it: the middle, and a wing swept forward each side.
    const face: readonly (readonly [number, number])[] = [[6, 0], [2, 11], [2.6, 24], [8, 33]];
    const across: readonly (readonly [number, number])[] = [[48, 9], [30, 0], [-30, 0], [-48, 9]];
    for (let j = 1; j < across.length; j++) {
      const [ya, fa] = across[j - 1];
      const [yb, fb] = across[j];
      for (let i = 1; i < face.length; i++) {
        const [xa, za] = face[i - 1];
        const [xb, zb] = face[i];
        this.paint(i === 3 ? ORANGE : i === 1 ? STEEL_DEEP : STEEL, i === 3 ? FINISH.paint : FINISH.metal);
        this.quad(xa + fa, ya, za, xa + fb, yb, za, xb + fb, yb, zb, xb + fa, ya, zb);
      }
    }
    this.paint(ORANGE_DEEP, FINISH.paint);
    this.box(-1.5, -26, 5, 1.6, 26, 21);
    if (!b.low) {
      for (const side of [1, -1]) this.box(-1.5, side * 12 - 2, 21, 2.2, side * 12 + 2, 29);
    }
    this.mark(this.marks.blade, 7, 0, 0);
    this.pop();
  }

  /** The cab: its panels, pillars and roof, the lamps, the beacon, the door, and what is inside it. */
  private cab(b: SnowcatBuild): void {
    const inside = b.view === 'cab';
    const shell = inside ? TRIM : ORANGE;
    const finish = inside ? FINISH.plastic : FINISH.paint;
    const wide = (z: number): number => (z <= 56 ? mix(27, 28, (z - 30) / 26) : mix(28, 24, (z - 56) / 34));
    const front = (z: number): number => (z <= 56 ? mix(62, 63, (z - 30) / 26) : mix(63, 51, (z - 56) / 34));

    // The nose under the windscreen, with the grille and the two lamps.
    this.paint(shell, finish);
    this.quad(front(30), -wide(30), 30, front(30), wide(30), 30, front(56), wide(56), 56, front(56), -wide(56), 56);
    if (!inside) {
      this.paint(TRIM, FINISH.plastic);
      this.quad(63.2, -9, 36, 63.2, 9, 36, 63.5, 9, 50, 63.5, -9, 50);
      for (const side of [1, -1]) {
        this.paint(b.lights ? LAMP_LIT : LAMP_DARK, b.lights ? FINISH.lamp : FINISH.paint);
        this.box(62.6, side * 13.5, 40, 64, side * 22.5, 48);
        this.mark(side > 0 ? this.marks.lampLeft : this.marks.lampRight, 64, side * 18, 44);
      }
    } else {
      this.mark(this.marks.lampLeft, 64, 18, 44);
      this.mark(this.marks.lampRight, 64, -18, 44);
    }

    // The right side has no door: a panel under its glass and a post behind it. The left has the door in it.
    for (const side of [1, -1]) {
      const y = (z: number): number => side * wide(z);
      this.paint(shell, finish);
      // Behind the door, and ahead of it.
      this.quad(2, y(30), 30, 10, y(30), 30, 10, y(90), 90, 2, y(90), 90);
      this.quad(40, y(30), 30, front(30), y(30), 30, front(56), y(56), 56, 40, y(56), 56);
      if (side < 0) this.quad(10, y(30), 30, 40, y(30), 30, 40, y(56), 56, 10, y(56), 56);
      // The post at the front of the door, and the pillar the windscreen is set in.
      this.paint(inside ? TRIM : ORANGE_DEEP, finish);
      this.quad(38.4, y(56), 56, 41.4, y(56), 56, 39.6, y(90), 90, 36.6, y(90), 90);
      this.tube([front(56), y(56), 56, front(90), y(90), 90], [1.5, 1.5], b.low ? 4 : 5);
    }
    // The back of it, over the rear cabin's roof, and the header over the windscreen.
    this.paint(shell, finish);
    this.quad(2, -wide(30), 30, 2, wide(30), 30, 2, wide(72), 72, 2, -wide(72), 72);
    this.quad(2, -wide(86), 86, 2, wide(86), 86, 2, wide(90), 90, 2, -wide(90), 90);
    for (const side of [1, -1]) this.quad(2, side * wide(72), 72, 2, side * (wide(72) - 3), 72, 2, side * (wide(86) - 3), 86, 2, side * wide(86), 86);

    // The roof: a liner under it, white over it, standing out over the windscreen.
    this.paint(inside ? TRIM : CREAM, inside ? FINISH.cloth : FINISH.paint);
    this.quad(2, -24, 90, 51, -24, 90, 51, 24, 90, 2, 24, 90);
    if (!inside) {
      this.paint(CREAM, FINISH.paint);
      this.box(0, -25.5, 90, 55, 25.5, 93.5);
      // Work lamps along the front of it, the beacon, and the whip aerial.
      for (const y of b.low ? [-14, 14] : [-19, -8, 8, 19]) {
        this.paint(b.lights ? LAMP_LIT : LAMP_DARK, b.lights ? FINISH.lamp : FINISH.paint);
        this.box(54.4, y - 3, 90.4, 56.2, y + 3, 93.1);
      }
      this.paint(CHARCOAL, FINISH.plastic);
      this.box(22.4, -4.2, 93.5, 29.6, 4.2, 94.6);
      const sides = b.low ? 4 : 6;
      this.drum(26, 0, 94.6, 101, 3.3, sides, (k) => {
        if (!b.beacon) return this.paint(BEACON_DIM, FINISH.plastic);
        // The lamp goes round inside it: the facets it faces are the bright ones.
        const facing = Math.cos(((k + 0.5) / sides) * Math.PI * 2 - b.spin);
        const lit = clamp(facing * 0.75 + 0.45, 0.25, 1);
        this.paint([BEACON_LIT[0] * lit + 0.0, BEACON_LIT[1] * lit, BEACON_LIT[2] * lit], FINISH.lamp);
      });
      if (!b.low) {
        this.paint(INK, FINISH.metal);
        this.tube([5, -19, 93.5, 3, -19, 106], [0.45, 0.3], 3);
        // The mirrors, out on their arms.
        for (const side of [1, -1]) {
          this.paint(CHARCOAL, FINISH.metal);
          this.tube([62, side * 27.6, 60, 66, side * 36, 66.5], [0.7, 0.7], 4);
          this.paint(TRIM, FINISH.plastic);
          this.box(65.4, side * 36 - 3.2, 62, 66.8, side * 36 + 3.2, 71.5);
        }
      }
    }
    this.mark(this.marks.beacon, 26, 0, 98);

    // The door on the left, hung at its front edge: a panel with the patrol's diamond on it, a frame for its glass.
    this.push();
    this.translate(40, wide(43) + 0.3, 0);
    this.rotZ(clamp(b.door, 0, 1) * CAT.swing.door);
    const lean = (z: number): number => wide(z) - wide(43);
    this.paint(shell, finish);
    this.quad(-30, lean(30), 30.6, 0, lean(30), 30.6, 0, lean(56), 56, -30, lean(56), 56);
    this.paint(inside ? TRIM : ORANGE_DEEP, finish);
    this.quad(-30, lean(86.5), 86.5, 0, lean(86.5), 86.5, 0, lean(90), 90, -30, lean(90), 90);
    this.quad(-30, lean(56), 56, -27.6, lean(56), 56, -27.6, lean(86.5), 86.5, -30, lean(86.5), 86.5);
    if (!inside) {
      const out = lean(43) + 0.4;
      this.paint(CREAM, FINISH.paint);
      this.quad(-15, out, 35.5, -8.4, out, 42.6, -15, out, 49.7, -21.6, out, 42.6);
      if (!b.low) {
        this.paint(INK, FINISH.paint);
        this.quad(-18.6, out + 0.2, 41.2, -15, out + 0.2, 44.8, -15, out + 0.2, 46.8, -18.6, out + 0.2, 43.2);
        this.quad(-11.4, out + 0.2, 41.2, -15, out + 0.2, 44.8, -15, out + 0.2, 46.8, -11.4, out + 0.2, 43.2);
      }
      this.paint(STEEL, FINISH.metal);
      this.box(-28.6, out - 0.2, 50.6, -24.6, out + 0.8, 52.4);
    }
    this.mark(this.marks.doorEdge, -30, lean(43), 43);
    this.pop();
    if (!inside && !b.low) {
      // The way up: a step hung under the fender, and a rail beside the door.
      this.paint(STEEL_DEEP, FINISH.metal);
      this.box(13, 46, 18.6, 35, 51.5, 20.2);
      for (const x of [14.2, 33.8]) this.tube([x, 47.2, 20, x, 46.6, 27.6], [0.6, 0.6], 4);
      this.paint(AMBER, FINISH.paint);
      this.tube([6, wide(52) + 0.2, 50, 6, wide(54) + 2.4, 52.4, 6, wide(74) + 2.4, 74, 6, wide(76) + 0.2, 76.4], [0.65, 0.65, 0.65, 0.65], 4);
    }

    // Inside: the cowl with its screen and instruments, the two sticks on their rests, the wipers, the seat.
    this.paint(CHARCOAL, FINISH.plastic);
    this.box(46, -23, 30.4, 58.5, 23, 57.4);
    this.quad(46, -23, 57.4, 46, 23, 57.4, 61.6, 26.4, 56.2, 61.6, -26.4, 56.2);
    this.paint(TRIM, FINISH.plastic);
    this.box(42, -6.5, 51, 46, 6.5, 60);
    this.paint(b.lights ? SCREEN : STEEL_DEEP, b.lights ? FINISH.lamp : FINISH.plastic);
    this.quad(41.8, -5.4, 52.4, 41.8, 5.4, 52.4, 41.8, 5.4, 58.8, 41.8, -5.4, 58.8);
    // The instruments, in a strip along the cowl under the windscreen: dials lit amber and a row of tell-tales
    // either side, and the radio between them.
    this.paint(TRIM, FINISH.plastic);
    for (const side of [1, -1]) this.box(53.6, side * 7.5, 56.6, 56.8, side * 21.5, 62.8);
    this.box(53.6, -7.5, 56.6, 56.8, 7.5, 60.8);
    const lit = !!b.lights;
    const face = (y0: number, y1: number, z0: number, z1: number, colour: RGB): void => {
      this.paint(lit ? colour : STEEL_DEEP, lit ? FINISH.lamp : FINISH.plastic);
      this.quad(53.5, y0, z0, 53.5, y1, z0, 53.5, y1, z1, 53.5, y0, z1);
    };
    for (const side of [1, -1]) {
      // Two dials, each with its needle across it.
      for (const [k, turn] of [[0, 0.5], [1, -0.4]] as const) {
        const y = side * (10.2 + k * 4.6);
        face(y - 1.6, y + 1.6, 58.6, 61.8, DIAL);
        this.paint(INK, FINISH.rubber);
        this.quad(53.4, y - 0.22, 59, 53.4, y + 0.22, 59, 53.4, y + 0.22 + turn * side, 61.4, 53.4, y - 0.22 + turn * side, 61.4);
      }
      // Tell-tales, one over the other at the end of the strip.
      const tells: readonly RGB[] = side > 0 ? [TELL_GREEN, DIAL, TELL_BLUE] : [TELL_GREEN, TAIL_LIT, DIAL];
      for (let i = 0; i < tells.length; i++) face(side * 19 - 0.7, side * 19 + 0.7, 58.4 + i * 1.3, 59.3 + i * 1.3, tells[i]);
    }
    // The radio: its display, and a knob either side of it.
    face(-4.4, 4.4, 58.2, 59.9, RADIO_GLOW);
    this.paint(STEEL, FINISH.plastic);
    this.box(53, -6.6, 58.4, 53.6, -5.4, 59.6);
    this.box(53, 5.4, 58.4, 53.6, 6.6, 59.6);
    // The wipers: parked along the foot of the screen, or part of the way through their sweep up it.
    this.paint(INK, FINISH.rubber);
    const sweep = b.wiper === null || b.wiper === undefined ? 0.1 : 0.1 + clamp(b.wiper, 0, 1) * 1.55;
    for (const pivot of [-17, 5]) {
      // Up the glass is back and up: the screen leans in to the roof.
      const out = Math.cos(sweep) * 21;
      const up = Math.sin(sweep) * 21;
      this.tube([62.2, pivot, 57.8, 62.2 - up * 0.353 - 0.5, pivot + out, 57.8 + up * 0.936], [0.6, 0.5], 3);
    }
    for (const side of [1, -1]) {
      this.paint(TRIM, FINISH.plastic);
      this.box(17, side * 8 - 2.4, 50, 32, side * 8 + 2.4, 56);
      const push = clamp(side > 0 ? b.stickLeft : b.stickRight, -1, 1) * 0.3;
      const tx = 30 + Math.sin(push) * 7.6;
      const tz = 56 + Math.cos(push) * 7.6;
      this.paint(INK, FINISH.rubber);
      this.tube([30, side * 8, 56, tx, side * 8, tz], [0.8, 1.1], 4);
      this.sticks.set([tx, side * 8, tz + 0.6], side > 0 ? 0 : 3);
      this.mark(side > 0 ? this.marks.stickLeft : this.marks.stickRight, tx, side * 8, tz + 0.6);
    }
    if (!inside) {
      this.paint(SEAT, FINISH.cloth);
      this.box(5.6, -9, 45, 21.6, 9, 52);
      this.box(4, -9, 52, 8.4, 9, 75);
      if (!b.low) this.box(4.6, -4.6, 75, 7.8, 4.6, 82);
      this.paint(TRIM, FINISH.plastic);
      this.box(9, -5, 30.4, 19, 5, 45);
    }
  }

  /** Everything seen through: the rear cabin's windows and its door's, then the cab's own when it is seen from outside. */
  private glass(b: SnowcatBuild, cab: boolean): void {
    this.paint(GLASS, FINISH.glass);
    for (const side of [1, -1]) {
      const at = (z: number): number => side * mix(26, 24, (z - 30) / 38);
      for (const [from, to] of [[-69, -41], [-36, -9]]) this.quad(from, at(48.5), 48.5, to, at(48.5), 48.5, to, at(62), 62, from, at(62), 62);
    }
    this.push();
    this.translate(-76.3, -14, 0);
    this.rotZ(-clamp(b.rearDoor, 0, 1) * CAT.swing.rear);
    this.quad(0, 5, 49, 0, 23, 49, 0, 23, 62, 0, 5, 62);
    this.pop();
    if (!cab) return;
    const wide = (z: number): number => (z <= 56 ? mix(27, 28, (z - 30) / 26) : mix(28, 24, (z - 56) / 34));
    const front = (z: number): number => mix(63, 51, (z - 56) / 34);
    // The windscreen, the back light, and down each side ahead of the door.
    this.quad(front(56), -wide(56), 56, front(56), wide(56), 56, front(90), wide(90), 90, front(90), -wide(90), 90);
    this.quad(2, -(wide(72) - 3), 72, 2, wide(72) - 3, 72, 2, wide(86) - 3, 86, 2, -(wide(86) - 3), 86);
    for (const side of [1, -1]) {
      const y = (z: number): number => side * wide(z);
      this.quad(41.4, y(56), 56, front(56), y(56), 56, front(90), y(90), 90, 39.6, y(90), 90);
      if (side < 0) this.quad(10, y(56), 56, 38.4, y(56), 56, 36.6, y(90), 90, 10, y(90), 90);
    }
    this.push();
    this.translate(40, wide(43) + 0.3, 0);
    this.rotZ(clamp(b.door, 0, 1) * CAT.swing.door);
    const lean = (z: number): number => wide(z) - wide(43);
    this.quad(-27.6, lean(56), 56, -1.6, lean(56), 56, -3.4, lean(86.5), 86.5, -27.6, lean(86.5), 86.5);
    this.pop();
  }

  // --- the operator ----------------------------------------------------------

  /** Seated in the middle of the cab, a hand on each stick and boots on the floor, swaying with the machine. */
  private operator(b: SnowcatBuild, o: Outfit): void {
    const sway = clamp(b.sway, -0.4, 0.4);
    const px = 12.5;
    const py = -sway * 3;
    const pz = 52.6;
    const forward = 0.14;
    // Up the spine, across the shoulders, and out of the chest.
    const tx = Math.sin(forward) * Math.cos(sway);
    const ty = -Math.sin(sway);
    const tz = Math.cos(forward) * Math.cos(sway);
    let ax = 0;
    let ay = Math.cos(sway);
    let az = Math.sin(sway);
    const along = ax * tx + ay * ty + az * tz;
    ax -= tx * along; ay -= ty * along; az -= tz * along;
    const al = Math.hypot(ax, ay, az) || 1;
    ax /= al; ay /= al; az /= al;
    const dx = ay * tz - az * ty;
    const dy = az * tx - ax * tz;
    const dz = ax * ty - ay * tx;
    const sides = b.low ? 5 : 8;

    this.push();
    this.basis(px, py, pz, dx, dy, dz, ax, ay, az, tx, ty, tz);
    const torso: readonly (readonly [number, number, number, RGB])[] = [
      [-1.5, 6, 4.4, o.pants], [4.6, 5.6, 4, o.dark], [11, 6.6, 4.5, o.shell], [15.4, 7, 3.9, o.shell], [17.6, 2.9, 2.7, o.trim],
    ];
    for (let i = 0; i < torso.length; i++) {
      const [z, hw, hd] = torso[i];
      this.ring(i % 2 ? this.ringB : this.ringA, i === 3 ? 0.4 : 0, 0, z, 0, hw, 0, hd, 0, 0);
      if (i > 0) {
        this.paint(torso[i][3], FINISH.cloth);
        this.skin(i % 2 ? this.ringA : this.ringB, i % 2 ? this.ringB : this.ringA, sides);
      }
    }
    // Head: a face under a cap or a helmet, and its lens.
    this.translate(0.6, 0, 22.6);
    const skull: readonly (readonly [number, number, RGB])[] = [[-4.6, 2.4, o.skin], [-1.8, 4.3, o.skin], [1.2, 4.6, o.helmet], [3.6, 3.4, o.helmet], [4.8, 0.5, o.helmet]];
    for (let i = 0; i < skull.length; i++) {
      const [z, r] = skull[i];
      this.ring(i % 2 ? this.ringB : this.ringA, 0.3, 0, z, 0, r * 0.95, 0, r * 1.06, 0, 0);
      if (i > 0) {
        this.paint(skull[i][2], i > 1 ? FINISH.paint : FINISH.cloth);
        this.skin(i % 2 ? this.ringA : this.ringB, i % 2 ? this.ringB : this.ringA, b.low ? 5 : 7);
      }
    }
    this.paint(o.lens, FINISH.glass);
    this.box(3.4, -3.4, -0.6, 5.2, 3.4, 1.8);
    this.mark(this.marks.helmet, 0, 0, 4.8);
    this.pop();

    // Arms, from the shoulders to wherever the sticks are.
    const limbSides = b.low ? 4 : 5;
    for (const side of [1, -1]) {
      const g = side > 0 ? 0 : 3;
      const gx = this.sticks[g];
      const gy = this.sticks[g + 1];
      const gz = this.sticks[g + 2];
      const sx = px + tx * 14.8 + ax * side * 6.4;
      const sy = py + ty * 14.8 + ay * side * 6.4;
      const sz = pz + tz * 14.8 + az * side * 6.4;
      const e = this.bend(sx, sy, sz, gx, gy, gz, 10.4, 10.8, ax * side * 0.7, ay * side * 0.7, az * side * 0.7 - 0.8);
      this.limb([sx, sy, sz, e[0], e[1], e[2], mix(e[0], gx, 0.82), mix(e[1], gy, 0.82), mix(e[2], gz, 0.82), gx, gy, gz], [2.4, 2, 1.7, 1.8], limbSides, [o.shell, o.shell, o.dark, GLOVE], FINISH.cloth);
      this.mark(side > 0 ? this.marks.handLeft : this.marks.handRight, gx, gy, gz);
    }
    // Legs, from the hips to the floor ahead of the seat.
    for (const side of [1, -1]) {
      const hx = px + 1 + ax * side * 3.5;
      const hy = py + ay * side * 3.5;
      const hz = pz - 1.2 + az * side * 3.5;
      const fx = 33;
      const fy = side * 6;
      const fz = 33.6;
      const k = this.bend(hx, hy, hz, fx, fy, fz, 15.6, 14.6, 0.3, side * 0.2, 1);
      this.limb([hx, hy, hz, k[0], k[1], k[2], fx, fy, fz], [3.1, 2.6, 2], limbSides, [o.pants, o.pants, o.pants], FINISH.cloth);
      this.limb([fx - 0.4, fy, fz + 0.4, fx - 0.4, fy, 31.6, fx + 4.6, fy, 31.4], [1.9, 2.1, 1.4], limbSides, [BOOT, BOOT, BOOT], FINISH.cloth);
    }
  }
}

/** Where the wipers are in their sweep `time` seconds in, 0 parked to 1 right over and back: once every 1.3 seconds. */
export function wiperSweep(time: number): number {
  return 0.5 - 0.5 * Math.cos((time / 1.3) * Math.PI * 2);
}
