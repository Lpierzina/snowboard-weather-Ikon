// The patrol snowmobile as a solid figure for the follow camera: tunnel, track, skis on their arms, hood, seat,
// bars and whoever is driving, lofted into one small mesh that is rebuilt as it moves. The track runs with the
// ground it covers, the skis turn with the bars and each stands on the snow under it, the body leans, pitches
// and rides its springs. Nothing here decides where the machine goes: it is drawn from a pose the rules publish.
// Pure numbers: no Phaser, no DOM, no WebGL.

import { TOW } from '../../sim/snowmobile-recovery';
import { goggles, leadAppearance, lensShades } from '../characters/appearance';

export type SnowmobileRider = 'lead' | 'tomas';

/**
 * One snowmobile for one frame, as the follow camera is asked to draw it. Angles are radians; lengths are world
 * units. Only `id`, the position and `heading` are needed: everything left out is read off the snow under it.
 */
export interface SnowmobilePose {
  /** Names the machine from frame to frame: its track, its springs and the snow it has thrown carry on under it. */
  id: string;
  /** The point of the map under the middle of the machine. */
  x: number;
  y: number;
  /** Map angle it points along, in the convention of `control.moxie.heading`: 0 east, +pi/2 south. */
  heading: number;
  /** Along its heading, in world units a second. Negative backing up. */
  speed: number;
  /** Lean, positive with the rider's right side down. Left out, it lies as the snow under it lies and leans into its turn. */
  roll?: number;
  /** Positive nose up. Left out, it follows the snow under its skis and track. */
  pitch?: number;
  /** The springs: -1 hanging at full reach, 0 standing at rest, 1 bottomed. In the air they hang whatever this says. */
  suspension?: number;
  /** The bars: -1 hard left to 1 hard right. A right turn is one that increases `heading`. */
  steering?: number;
  /** Clear air under the track, in world units. */
  airHeight?: number;
  /** 0..1. Left out, it is guessed from the speed. */
  throttle?: number;
  /** 0..1: the tail lamp brightens. */
  brake?: number;
  /** The snow under it: 0 packed hard, 1 deep and loose. It sits deeper, and throws more, in soft snow. */
  powder?: number;
  /** 0..1, a landing or a blow this frame. A rise in it throws one burst of snow and takes up the springs. Left out, a drop back onto the snow is taken for one. */
  impact?: number;
  /** 0..1: how much of the drive the track is throwing away as spin. The belt runs ahead of the ground and throws more. */
  spin?: number;
  /** 0..1: setting off flat out, nose up, with the snow going out the back. */
  wheelie?: number;
  /** 0..1: how far the track has dug itself in. The back of the machine settles into the snow. */
  bog?: number;
  /** Who is driving. Null or left out, it is standing empty. */
  rider?: SnowmobileRider | null;
  /** A gear bag strapped to the rack. Leave it off when something else is drawn riding there. */
  cargo?: boolean;
  /** A rescue sled is on the hitch: the hitch and its pin are drawn under the rear bumper. */
  tow?: boolean;
  /** Head and tail lamps lit. Left out, they are lit while someone is driving. */
  lights?: boolean;
  /** False draws the machine alone: no thrown snow, no track behind it, no mark where it lands. */
  effects?: boolean;
  /** False leaves out only the track pressed into the snow, for a scene that already draws one there. */
  trail?: boolean;
  /** The player has asked for less motion: the springs settle sooner and less snow is thrown. */
  reduced?: boolean;
}

/** The machine's own measurements, in its own axes: x forward, z up from the snow it stands on. */
export const SNOWMOBILE = {
  length: 100,
  width: 40,
  /** A sphere that holds the machine and its driver, for whoever frames it. */
  bound: { radius: 54, height: 30 },
  /** The middle of the rack behind the driver, where a passenger is drawn. */
  rack: { x: -38, z: 17.4 },
  /** Where the driver's helmet is with the machine at rest. */
  helmet: { x: -4, z: 53 },
  /** The tow pin under the rear bumper, where a rescue sled's bars are made fast. */
  hitch: { x: -TOW.pin, z: 12.4 },
} as const;

/**
 * Where something riding the rack is drawn: the point of the map it is over and its height, with the machine as
 * the pose has it. `ground` is the height of the snow under the machine.
 */
export function snowmobileRack(pose: Pick<SnowmobilePose, 'x' | 'y' | 'heading' | 'airHeight' | 'pitch'>, ground: number): { x: number; y: number; z: number } {
  const pitch = pose.pitch ?? 0;
  const along = SNOWMOBILE.rack.x * Math.cos(pitch) - SNOWMOBILE.rack.z * Math.sin(pitch);
  const up = SNOWMOBILE.rack.z * Math.cos(pitch) + SNOWMOBILE.rack.x * Math.sin(pitch);
  return { x: pose.x + Math.cos(pose.heading) * along, y: pose.y + Math.sin(pose.heading) * along, z: ground + up + Math.max(0, pose.airHeight ?? 0) };
}

/** Where a towed sled's bars meet the machine: the point of the map the hitch is over and its height, as `snowmobileRack` gives the rack. */
export function snowmobileHitch(pose: Pick<SnowmobilePose, 'x' | 'y' | 'heading' | 'airHeight' | 'pitch'>, ground: number): { x: number; y: number; z: number } {
  return snowmobileAnchor(pose, ground, SNOWMOBILE.hitch.x, SNOWMOBILE.hitch.z);
}

/** Recovery eye on the nose of the towed snowmobile. */
export function snowmobileTowEye(pose: Pick<SnowmobilePose, 'x' | 'y' | 'heading' | 'airHeight' | 'pitch'>, ground: number): { x: number; y: number; z: number } {
  return snowmobileAnchor(pose, ground, TOW.bumper, 9.5);
}

function snowmobileAnchor(pose: Pick<SnowmobilePose, 'x' | 'y' | 'heading' | 'airHeight' | 'pitch'>, ground: number, x: number, z: number) {
  const pitch = pose.pitch ?? 0;
  const along = x * Math.cos(pitch) - z * Math.sin(pitch);
  const up = z * Math.cos(pitch) + x * Math.sin(pitch);
  return { x: pose.x + Math.cos(pose.heading) * along, y: pose.y + Math.sin(pose.heading) * along, z: ground + up + Math.max(0, pose.airHeight ?? 0) };
}

/** Position, normal, colour and finish: ten floats a vertex, relative to the snow under the machine. */
export const SLED_VERTEX = 10;
export const SLED_MAX_VERTICES = 7200;

type RGB = readonly [number, number, number];
const rgb = (hex: string): RGB => [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255];

// The machine, in the colours of its sprite (art/atlas.ts).
const RED = rgb('#d8452e');
const RED_DEEP = rgb('#9c2a1c');
const AMBER = rgb('#ffb02e');
const SEAT = rgb('#1d2638');
const INK = rgb('#0f1a2c');
const CHARCOAL = rgb('#273142');
const STEEL = rgb('#8a97ab');
const STEEL_DEEP = rgb('#566178');
const BELT = rgb('#141a24');
const LUG = rgb('#2c3545');
const CREAM = rgb('#fff3de');
const GLASS: RGB = [0.76, 0.89, 1];
const LAMP_LIT = rgb('#fff0b8');
const LAMP_DARK = rgb('#b9b6a2');
const TAIL_LIT: RGB = [1, 0.2, 0.14];
const TAIL_DARK: RGB = [0.42, 0.07, 0.06];
const BOOT = rgb('#243245');
const GLOVE = rgb('#172535');
const BUFF = rgb('#2c3846');
/** The female Lead's long hair, loose from under the back of her helmet and down her back, in two lengths. */
const HAIR = rgb('#2a1c17');
const HAIR_ENDS = rgb('#33231c');
/** The frame of the patrol's goggles, round the lens. */
const GOGGLE_FRAME = rgb('#222b36');
/** A patrol lens with `coat` its wearer's mirror colour, tinted as Settings have it (characters/appearance.ts). */
const lensFor = (coat: RGB): RGB => rgb(lensShades(`#${coat.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`).face);
/** Each driver's face, for when their goggles are up on the helmet (characters/appearance.ts). */
const FACE = { female: rgb('#d59d80'), male: rgb('#c98f72'), tomas: rgb('#a8694d') } as const;

// How a surface takes the light: 0 matt to 1 polished; 2 is a lamp, drawn as bright as it is painted.
const CLOTH = 0.06;
const RUBBER = 0.14;
const PLASTIC = 0.42;
const METAL = 0.68;
const PAINT = 0.92;
const LAMP = 2;

interface Outfit { shell: RGB; dark: RGB; pants: RGB; helmet: RGB; lens: RGB; trim: RGB; pack: RGB; patch: RGB; width: number }
// The riders, in the colours of their own rigs (characters/rider-art.ts).
const OUTFITS: Record<SnowmobileRider, Outfit> = {
  lead: { shell: rgb('#e94539'), dark: rgb('#8f252b'), pants: rgb('#212b3c'), helmet: rgb('#e9eef3'), lens: rgb('#eca148'), trim: rgb('#fff3de'), pack: rgb('#25374d'), patch: rgb('#d44a3a'), width: 1 },
  tomas: { shell: rgb('#347cbe'), dark: rgb('#1e4476'), pants: rgb('#202e42'), helmet: rgb('#e5a84b'), lens: rgb('#eac06d'), trim: rgb('#89c9e6'), pack: rgb('#31465f'), patch: rgb('#c4904e'), width: 1.1 },
};

/** x, then half width and height of the belly, the belt line, the shoulder and the crown of the hood there. */
const HOOD: readonly (readonly number[])[] = [
  [10, 7.5, 8.5, 12.5, 14, 11.5, 24, 6.5, 30],
  [16, 8, 8, 13.5, 14, 12.5, 23.5, 7, 29.5],
  [24, 8, 8.5, 13, 14, 11.5, 21.5, 6.5, 25.5],
  [31, 6.5, 10, 10.5, 14.5, 9, 19, 5, 21.5],
  [36.5, 4, 12, 6.5, 14.5, 5.5, 16.5, 3, 17.5],
];
/** x, half width, underside and top of the seat there; the last two are the tank it runs into. */
const BENCH: readonly (readonly number[])[] = [
  [-25, 6.2, 16.5, 23.2], [-21, 7, 16.5, 25.8], [-16, 6.8, 16.5, 24.2], [-6, 6.2, 16.5, 23.6], [1, 5.4, 16.5, 24.4], [5, 4.8, 15, 26.4], [10, 8, 12, 29.6],
];
/** The ski from the side: along it and up, tail to tip. */
const SKI: readonly (readonly number[])[] = [[-17, 1.1], [-14.5, 0], [14, 0], [18.5, 1.3], [21.5, 3.6], [23, 6.2]];

export const SLED = {
  /** How far the track's bottom run moves against the tunnel, bottomed and hanging. */
  travel: { up: 5, down: 4 },
  /** How far a ski moves against the body either side of rest. */
  ski: { up: 5, down: 6.5 },
  /** Full lock of the skis and of the bars, in radians. */
  lock: { ski: 0.5, bars: 0.55 },
  /** Where each ski's leg meets it, and the track's four corners on the snow. */
  spindle: { x: 24, y: 17 },
  track: { front: -2, rear: -45, half: 7.5 },
  /** Lugs round the belt, at full detail and at low, and the length of the belt at rest. */
  lugs: { high: 24, low: 12 },
  round: 128,
} as const;

/** The coil spring over each front shock: where along the shock it starts and ends, its turns, and its size. */
const COIL = { from: 0.3, to: 0.97, turns: 4, around: 4, radius: 2.3, wire: 0.45 } as const;

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** Everything the mesh is drawn from. The same numbers give the same mesh. */
export interface SnowmobileBuild {
  heading: number;
  pitch: number;
  roll: number;
  /** The springs as they stand this frame: -1 hanging, 0 at rest, 1 bottomed. */
  compression: number;
  /** -1..1, as the bars are held. */
  steer: number;
  air: number;
  /** How far the belt has run, in world units. */
  track: number;
  /** How far the track and skis have settled into the snow. */
  sink: number;
  rider: SnowmobileRider | null;
  /** The driver's lean against the machine, positive to the right, and how far forward over the bars, 0..1. */
  lean: number;
  crouch: number;
  /** The snow flap's swing, 0 hanging to 1 streaming. */
  flap: number;
  brake: number;
  lights: boolean;
  cargo: boolean;
  /** The hitch is in use: it is drawn with its pin dropped. */
  tow?: boolean;
  low: boolean;
  /** The snow at a map offset from the machine, relative to the snow under it. */
  ground(dx: number, dy: number): number;
}

const SIDES = 12;

export class SnowmobileMesh {
  readonly data = new Float32Array(SLED_MAX_VERTICES * SLED_VERTEX);
  /** Vertices written by the last build, and how many of them, from the start, are not glass. */
  count = 0;
  opaque = 0;
  /** How far the body was raised to stand on its snow, and its lowest and highest points, for the checks. */
  lift = 0;
  readonly extent = { low: 0, high: 0, reach: 0 };
  /**
   * Points of the machine as built, as map offsets from the snow under it (east, south, up): the helmet's crown,
   * the bar ends, the ski tips, the nose, the rear lamp and the middle of the rack.
   */
  readonly marks = {
    helmet: new Float64Array(3), gripLeft: new Float64Array(3), gripRight: new Float64Array(3), handLeft: new Float64Array(3), handRight: new Float64Array(3),
    skiLeft: new Float64Array(3), skiRight: new Float64Array(3), tipLeft: new Float64Array(3), tipRight: new Float64Array(3),
    nose: new Float64Array(3), tail: new Float64Array(3), rack: new Float64Array(3), seat: new Float64Array(3), hitch: new Float64Array(3),
  };
  /** Each lug's place on the belt, along the machine and up, for the checks. */
  readonly lugs: number[] = [];

  private readonly m = new Float64Array(12);
  private readonly saved = new Float64Array(12 * 6);
  private depth = 0;
  private r = 0;
  private g = 0;
  private b = 0;
  private finish = 0;
  private readonly ringA = new Float64Array(SIDES * 6);
  private readonly ringB = new Float64Array(SIDES * 6);
  private readonly joint = new Float64Array(3);
  private readonly loop = new Float64Array(10 * 2);
  private readonly spans = new Float64Array(10);
  /** The grips in the machine's own axes, left then right, as the bars were last set. */
  private readonly grips = new Float64Array(6);

  build(b: SnowmobileBuild): void {
    this.count = 0;
    this.depth = 0;
    this.lugs.length = 0;
    const m = this.m;
    const ch = Math.cos(b.heading);
    const sh = Math.sin(b.heading);
    // The machine's axes (forward, left, up) onto the map's (east, south, up), then its pitch and its lean.
    m[0] = ch; m[1] = sh; m[2] = 0; m[3] = 0;
    m[4] = sh; m[5] = -ch; m[6] = 0; m[7] = 0;
    m[8] = 0; m[9] = 0; m[10] = 1; m[11] = 0;
    this.rotY(b.pitch);
    this.rotX(b.roll);

    // It stands on its track: raised until the lowest corner of the bottom run is on the snow under that corner.
    const c = clamp(b.compression, -1, 1);
    const belt = c >= 0 ? c * SLED.travel.up : c * SLED.travel.down;
    const T = SLED.track;
    let lift = -Infinity;
    const rest = (x: number, y: number, z: number): void => {
      const dz = m[8] * x + m[9] * y + m[10] * z;
      const h = b.ground(m[0] * x + m[1] * y + m[2] * z, m[4] * x + m[5] * y + m[6] * z) - dz;
      if (h > lift) lift = h;
    };
    for (const side of [1, -1]) {
      rest(T.front, side * 6.5, belt);
      rest(T.rear, side * 6.5, belt);
    }
    if (Math.abs(b.roll) > 0.5 || Math.abs(b.pitch) > 0.6) {
      // Over on its side it lies on whatever touches first: a ski, the hood, a bar end, the screen.
      for (const side of [1, -1]) {
        rest(SLED.spindle.x, side * 19, 2);
        rest(16, side * 13.5, 14);
        rest(5, side * 11, 35);
        rest(-21, side * 7, 25);
      }
      rest(12, 0, 42);
      rest(37, 0, 15);
      rest(-54, 0, 17);
    }
    const air = Math.max(0, b.air);
    lift += air - b.sink;
    this.lift = lift;
    m[11] = lift;
    const aloft = clamp(air / 4, 0, 1);

    this.chassis(b);
    this.belt(b, belt);
    this.steering(b);
    const upright = m[10];
    for (const side of [1, -1]) {
      // Each ski on the snow under it, as far as its leg will reach; off the snow it hangs, tip up.
      const S = SLED.spindle;
      const dx = m[0] * S.x + m[1] * side * S.y;
      const dy = m[4] * S.x + m[5] * side * S.y;
      const dz = m[8] * S.x + m[9] * side * S.y;
      const under = b.ground(dx, dy);
      const snow = upright > 0.3 ? (under - b.sink * 0.6 - dz - lift) / upright : -SLED.ski.down;
      const z = clamp(snow, -SLED.ski.down, SLED.ski.up);
      let tilt = 0;
      if (!b.low && upright > 0.3) {
        const tx = S.x + 18;
        const tip = b.ground(m[0] * tx + m[1] * side * S.y, m[4] * tx + m[5] * side * S.y);
        tilt = clamp(Math.atan2(tip - under, 18) - b.pitch, -0.32, 0.32);
      }
      this.ski(b, side, z, mix(tilt, 0.14, aloft));
    }
    if (b.rider) this.driver(b, OUTFITS[b.rider], b.rider === 'lead' && leadAppearance() === 'female');
    else {
      this.mark(this.marks.helmet, SNOWMOBILE.helmet.x, 0, SNOWMOBILE.helmet.z);
      this.mark(this.marks.handLeft, 0, 0, 0);
      this.mark(this.marks.handRight, 0, 0, 0);
    }
    this.opaque = this.count;
    this.screen();
    this.mark(this.marks.nose, 38, 0, 15);
    this.mark(this.marks.rack, SNOWMOBILE.rack.x, 0, SNOWMOBILE.rack.z);
    this.mark(this.marks.seat, -11, 0, 24);

    let low = Infinity;
    let high = -Infinity;
    let far = 0;
    const d = this.data;
    for (let i = 0; i < this.count; i++) {
      const at = i * SLED_VERTEX;
      const z = d[at + 2];
      if (z < low) low = z;
      if (z > high) high = z;
      const out = d[at] * d[at] + d[at + 1] * d[at + 1];
      if (out > far) far = out;
    }
    this.extent.low = low;
    this.extent.high = high;
    this.extent.reach = Math.sqrt(far);
  }

  // --- the machine -----------------------------------------------------------

  /** Everything bolted to the tunnel: the tunnel itself, boards, seat, tank, hood, rack, bumpers and lamps. */
  private chassis(b: SnowmobileBuild): void {
    // The tunnel over the track, and the rack on the back of it.
    this.paint(STEEL_DEEP, METAL);
    this.box(-52, -9, 10.2, 8, 9, 16.5);
    this.paint(CHARCOAL, CLOTH);
    this.box(-51.5, -8.8, 16.5, -26, 8.8, 17.4);
    if (!b.low) {
      this.paint(STEEL, METAL);
      for (const side of [1, -1]) this.tube([-26.5, side * 8.6, 17, -27.5, side * 8.6, 20.6, -50, side * 8.6, 20.6, -51.4, side * 8.6, 17], [0.6, 0.6, 0.6, 0.6], 4);
      this.tube([-50, -8.6, 20.6, -50, 8.6, 20.6], [0.6, 0.6], 4);
      // The bumper round the back.
      this.tube([-40, 9.9, 14.6, -52, 9.9, 16.6, -54.6, 6.4, 17.2, -54.6, -6.4, 17.2, -52, -9.9, 16.6, -40, -9.9, 14.6], [0.75, 0.75, 0.75, 0.75, 0.75, 0.75], 4);
    }
    if (b.cargo) {
      // The patrol's gear bag, strapped down.
      this.paint(RED_DEEP, CLOTH);
      this.box(-48.5, -7.4, 17.4, -29.5, 7.4, 23.2);
      this.paint(CREAM, CLOTH);
      this.box(-44.5, -7.6, 17.4, -42.9, 7.6, 23.4);
      this.box(-35.1, -7.6, 17.4, -33.5, 7.6, 23.4);
    }

    // Running boards, and the kick plate each foot is braced against.
    for (const side of [1, -1]) {
      this.paint(STEEL_DEEP, METAL);
      this.box(-27, side * 9, 8.4, 13, side * 15.2, 9.4);
      this.paint(CHARCOAL, PLASTIC);
      this.quad(13, side * 9, 9.4, 13, side * 15.2, 9.4, 17.5, side * 14.6, 15, 17.5, side * 9, 15);
      this.quad(-27, side * 9, 9.4, -27, side * 15.2, 9.4, -33, side * 9.4, 13.4, -33, side * 9, 13.4);
    }

    // The seat, running forward into the tank.
    for (let i = 1; i < BENCH.length; i++) {
      const tank = i >= BENCH.length - 2;
      this.bench(BENCH[i - 1], BENCH[i], tank ? RED : SEAT, tank ? RED_DEEP : SEAT, tank ? PAINT : CLOTH);
    }
    this.paint(SEAT, CLOTH);
    const back = BENCH[0];
    this.fan(back[0], back[2], back[3], back[1]);

    // The hood: crown and shoulders in patrol red, an amber flash down each flank, a dark pan under it.
    for (let i = 1; i < HOOD.length; i++) {
      const a = HOOD[i - 1];
      const z = HOOD[i];
      for (let k = 0; k < 8; k++) {
        const flank = k === 1 || k === 5;
        const pan = k === 0 || k === 6;
        if (k === 7) this.paint(INK, RUBBER);
        else if (pan) this.paint(CHARCOAL, PLASTIC);
        else if (flank) this.paint(i >= 3 ? AMBER : RED_DEEP, PAINT);
        else this.paint(k === 3 && i === 2 ? RED_DEEP : RED, PAINT);
        const n = (k + 1) % 8;
        this.quad(a[0], hoodY(a, k), hoodZ(a, k), z[0], hoodY(z, k), hoodZ(z, k), z[0], hoodY(z, n), hoodZ(z, n), a[0], hoodY(a, n), hoodZ(a, n));
      }
    }
    const nose = HOOD[HOOD.length - 1];
    const dash = HOOD[0];
    for (let k = 0; k < 8; k++) {
      const n = (k + 1) % 8;
      this.paint(k === 7 || k === 0 || k === 6 ? CHARCOAL : RED, k === 7 ? RUBBER : PAINT);
      this.tri(nose[0], hoodY(nose, k), hoodZ(nose, k), nose[0], hoodY(nose, n), hoodZ(nose, n), 38.4, 0, 15);
      this.paint(CHARCOAL, PLASTIC);
      this.tri(dash[0], hoodY(dash, k), hoodZ(dash, k), dash[0], hoodY(dash, n), hoodZ(dash, n), dash[0] - 0.4, 0, 19);
    }
    if (!b.low) {
      this.paint(STEEL_DEEP, METAL);
      this.tube([29, 11.6, 12.4, 36.6, 7.4, 13, 39.6, 2.6, 13.3, 39.6, -2.6, 13.3, 36.6, -7.4, 13, 29, -11.6, 12.4], [0.8, 0.8, 0.8, 0.8, 0.8, 0.8], 4);
    }

    // Lamps: one in the nose, one on the back of the rack.
    this.paint(b.lights ? LAMP_LIT : LAMP_DARK, b.lights ? LAMP : PAINT);
    this.quad(31.9, 4, 21.5, 31.9, -4, 21.5, 35.9, -2.8, 18.5, 35.9, 2.8, 18.5);
    const glow = clamp(b.brake, 0, 1);
    if (b.lights) this.paint([mix(0.62, TAIL_LIT[0], glow), mix(0.1, TAIL_LIT[1], glow), mix(0.08, TAIL_LIT[2], glow)], LAMP);
    else this.paint(TAIL_DARK, PLASTIC);
    this.box(-52.6, -3.6, 16.5, -51.8, 3.6, 18.9);
    this.mark(this.marks.tail, -52.6, 0, 17.7);

    // The hitch: a tongue out from under the bumper, and the pin through it when something is made fast.
    const H = SNOWMOBILE.hitch;
    if (b.tow) {
      this.paint(STEEL_DEEP, METAL);
      this.box(-52, -2.2, H.z - 1.3, H.x + 2.2, 2.2, H.z + 1.1);
      this.paint(STEEL, METAL);
      this.tube([H.x, 0, H.z - 3.4, H.x, 0, H.z + 3.6], [0.8, 0.8], 4);
      this.paint(AMBER, PAINT);
      this.box(H.x - 1.2, -1.2, H.z + 3.6, H.x + 1.2, 1.2, H.z + 4.8);
    }
    this.mark(this.marks.hitch, H.x, 0, H.z);

    // The snow flap, streaming back as it gathers speed.
    const swing = 0.16 + 0.75 * clamp(b.flap, 0, 1);
    this.paint(INK, RUBBER);
    const fx = -52 - Math.sin(swing) * 11.5;
    const fz = 15.4 - Math.cos(swing) * 11.5;
    this.quad(-52, 8.6, 15.4, -52, -8.6, 15.4, fx, -8.6, fz, fx, 8.6, fz);
  }

  /** The track: the belt round its wheels, the lugs moving with the ground covered, and the skid it runs on. */
  private belt(b: SnowmobileBuild, z: number): void {
    const T = SLED.track;
    const loop = this.loop;
    // Along the bottom, up round the drive wheel, back inside the tunnel, down round the idlers.
    const path = [T.rear, z, T.front, z, 7, 6.04, 8.94, 8.8, 8.06, 12.07, 5, 13.5, T.rear, z + 9, T.rear - 3.18, z + 7.68, T.rear - 4.5, z + 4.5, T.rear - 3.18, z + 1.32];
    for (let i = 0; i < 20; i++) loop[i] = path[i];
    let round = 0;
    for (let i = 0; i < 10; i++) {
      const n = (i + 1) % 10;
      const length = Math.hypot(loop[n * 2] - loop[i * 2], loop[n * 2 + 1] - loop[i * 2 + 1]);
      this.spans[i] = length;
      round += length;
      this.paint(BELT, RUBBER);
      this.quad(loop[i * 2], T.half, loop[i * 2 + 1], loop[i * 2], -T.half, loop[i * 2 + 1], loop[n * 2], -T.half, loop[n * 2 + 1], loop[n * 2], T.half, loop[n * 2 + 1]);
    }
    // The lugs stay where they are on the snow, so on the machine the bottom run goes backwards as it goes forwards.
    const lugs = b.low ? SLED.lugs.low : SLED.lugs.high;
    const pitch = round / lugs;
    // Measured in turns of the belt, so the lugs do not jump as the springs change the length of the loop.
    const turns = -b.track / SLED.round;
    const phase = (turns - Math.floor(turns)) * round;
    const tall = 1.7;
    const half = b.low ? 1 : 0.75;
    this.paint(LUG, RUBBER);
    for (let i = 0; i < lugs; i++) {
      let s = (phase + i * pitch) % round;
      let k = 0;
      while (s > this.spans[k] && k < 9) s -= this.spans[k++];
      const n = (k + 1) % 10;
      const t = s / (this.spans[k] || 1);
      const tx = (loop[n * 2] - loop[k * 2]) / (this.spans[k] || 1);
      const tz = (loop[n * 2 + 1] - loop[k * 2 + 1]) / (this.spans[k] || 1);
      const x = mix(loop[k * 2], loop[n * 2], t);
      const h = mix(loop[k * 2 + 1], loop[n * 2 + 1], t);
      this.lugs.push(x, h);
      // Outward from the loop: square to the run, away from the wheels.
      const ox = tz * tall;
      const oz = -tx * tall;
      const ax = x - tx * half;
      const az = h - tz * half;
      const bx = x + tx * half;
      const bz = h + tz * half;
      this.quad(ax + ox, T.half, az + oz, ax + ox, -T.half, az + oz, bx + ox, -T.half, bz + oz, bx + ox, T.half, bz + oz);
      this.quad(ax, T.half, az, ax, -T.half, az, ax + ox, -T.half, az + oz, ax + ox, T.half, az + oz);
      this.quad(bx, T.half, bz, bx, -T.half, bz, bx + ox, -T.half, bz + oz, bx + ox, T.half, bz + oz);
    }

    // What the belt runs on.
    const idler = b.low ? 6 : 10;
    for (const side of [1, -1]) {
      this.paint(CHARCOAL, PLASTIC);
      this.wheel(T.rear, side * 5, z + 4.5, 4.05, 1.1, idler);
      if (b.low) continue;
      for (const x of [-34, -23, -12]) this.wheel(x, side * 4.3, z + 2.9, 2.5, 0.8, 6);
      this.paint(STEEL_DEEP, METAL);
      this.box(T.rear, side * 4.3 - 0.45, z + 0.9, -4, side * 4.3 + 0.45, z + 2.2);
      this.tube([-4, side * 4.3, 12.5, -13, side * 4.3, z + 2.2], [0.8, 0.8], 4);
      this.tube([-24, side * 4.3, 13, -38, side * 4.3, z + 2.2], [0.8, 0.8], 4);
    }
    if (!b.low) {
      this.paint(AMBER, PAINT);
      this.tube([-14, 0, 13.4, -30, 0, z + 2.6], [1.3, 1.3], 5);
    }
  }

  /** A ski on the end of its leg: the arms and the shock up to the body, and the ski itself turned with the bars. */
  private ski(b: SnowmobileBuild, side: number, z: number, tilt: number): void {
    const S = SLED.spindle;
    const y = side * S.y;
    // Arms and shock, from the body out to the leg.
    this.paint(STEEL_DEEP, METAL);
    if (b.low) this.tube([23, side * 6.5, 11, S.x, y - side * 0.8, z + 4.2], [1, 1], 4);
    else {
      this.tube([19, side * 6.5, 10.6, S.x, y - side * 0.8, z + 4.2], [0.85, 0.85], 4);
      this.tube([28, side * 6.5, 10.6, S.x, y - side * 0.8, z + 4.2], [0.85, 0.85], 4);
      this.tube([21, side * 7, 16.4, S.x - 0.6, y - side * 1.2, z + 9.6], [0.75, 0.75], 4);
    }
    const sx = S.x;
    const sy = y - side * 2.4;
    const sz = z + 5;
    const hx = 22;
    const hy = side * 8.6;
    const hz = 21.6;
    this.paint(AMBER, PAINT);
    this.tube([hx, hy, hz, mix(hx, sx, 0.62), mix(hy, sy, 0.62), mix(hz, sz, 0.62)], [1.55, 1.55], b.low ? 4 : 6);
    this.paint(STEEL, METAL);
    this.tube([mix(hx, sx, 0.62), mix(hy, sy, 0.62), mix(hz, sz, 0.62), sx, sy, sz], [0.9, 0.9], 4);
    if (!b.low) {
      // The coil over the shock, from its collar to the leg: it closes up as the ski comes up under the body.
      const ax = sx - hx;
      const ay = sy - hy;
      const az = sz - hz;
      const len = Math.hypot(ax, ay, az) || 1;
      const ux = ax / len, uy = ay / len, uz = az / len;
      // Two directions square to the shock.
      let px = uy, py = -ux, pz = 0;
      const pl = Math.hypot(px, py) || 1;
      px /= pl; py /= pl;
      const qx = uy * pz - uz * py, qy = uz * px - ux * pz, qz = ux * py - uy * px;
      const coil: number[] = [];
      const radii: number[] = [];
      const turns = COIL.turns * COIL.around;
      for (let i = 0; i <= turns; i++) {
        const t = mix(COIL.from, COIL.to, i / turns);
        const a = (i / COIL.around) * Math.PI * 2;
        const c = Math.cos(a) * COIL.radius;
        const k = Math.sin(a) * COIL.radius;
        coil.push(hx + ax * t + px * c + qx * k, hy + ay * t + py * c + qy * k, hz + az * t + pz * c + qz * k);
        radii.push(COIL.wire);
      }
      this.paint(RED_DEEP, PAINT);
      this.tube(coil, radii, 3);
    }
    this.paint(CHARCOAL, METAL);
    this.tube([S.x, y, z + 1, S.x - 0.8, y - side * 0.8, z + 10.6], [1.3, 1.1], b.low ? 4 : 6);

    this.push();
    this.translate(S.x, y, z);
    this.rotZ(clamp(b.steer, -1, 1) * SLED.lock.ski);
    this.rotY(tilt);
    const half = 2.8;
    for (let i = 1; i < SKI.length; i++) {
      const a = SKI[i - 1];
      const c = SKI[i];
      // The deck in red, the sole and the edges dark.
      this.paint(i === 2 ? RED_DEEP : INK, PLASTIC);
      this.quad(a[0], half, a[1] + 1, a[0], -half, a[1] + 1, c[0], -half, c[1] + 1, c[0], half, c[1] + 1);
      this.paint(INK, PLASTIC);
      this.quad(a[0], half, a[1], a[0], half, a[1] + 1, c[0], half, c[1] + 1, c[0], half, c[1]);
      this.quad(a[0], -half, a[1], a[0], -half, a[1] + 1, c[0], -half, c[1] + 1, c[0], -half, c[1]);
      if (!b.low) this.quad(a[0], half, a[1], a[0], -half, a[1], c[0], -half, c[1], c[0], half, c[1]);
    }
    this.paint(CHARCOAL, PLASTIC);
    this.box(-4, -1.6, 1, 4, 1.6, 2.4);
    if (!b.low) {
      this.paint(STEEL, METAL);
      this.tube([11, 0, 1.6, 17, 0, 5.4, 22.6, 0, 6.6], [0.7, 0.7, 0.7], 4);
    }
    this.mark(side > 0 ? this.marks.skiLeft : this.marks.skiRight, 0, 0, 0);
    this.mark(side > 0 ? this.marks.tipLeft : this.marks.tipRight, 23, 0, 6.2);
    this.pop();
  }

  /** The bars on their post, turned as they are held. */
  private steering(b: SnowmobileBuild): void {
    const turn = clamp(b.steer, -1, 1) * SLED.lock.bars;
    this.paint(CHARCOAL, METAL);
    const base = this.bar(turn, 0, 0, 0);
    const top = this.bar(turn, 0, 0, 7.6);
    this.tube([base[0], base[1], base[2], top[0], top[1], top[2]], [1.1, 0.9], 5);
    const run: number[] = [];
    for (const y of [-10.6, -8, -3, 3, 8, 10.6]) {
      const at = this.bar(turn, Math.abs(y) > 5 ? -1.6 : 0, y, 7.6 + (Math.abs(y) > 5 ? 0.5 : 0));
      run.push(at[0], at[1], at[2]);
    }
    this.paint(STEEL_DEEP, METAL);
    this.tube(run.slice(3, 15), [0.8, 0.8, 0.8, 0.8], b.low ? 4 : 5);
    this.paint(INK, RUBBER);
    this.tube(run.slice(0, 6), [1.15, 1.15], b.low ? 4 : 5);
    this.tube(run.slice(12, 18), [1.15, 1.15], b.low ? 4 : 5);
    const left = this.bar(turn, -1.6, 9.3, 8.1);
    const right = this.bar(turn, -1.6, -9.3, 8.1);
    this.grips.set(left, 0);
    this.grips.set(right, 3);
    this.mark(this.marks.gripLeft, left[0], left[1], left[2]);
    this.mark(this.marks.gripRight, right[0], right[1], right[2]);
  }

  /** A point of the bars in the machine's axes: `x`, `y`, `z` are along, across and up the raked post. */
  private bar(turn: number, x: number, y: number, z: number): [number, number, number] {
    const c = Math.cos(turn);
    const s = Math.sin(turn);
    const ax = x * c + y * s;
    const ay = -x * s + y * c;
    const rake = 0.43;
    const cr = Math.cos(rake);
    const sr = Math.sin(rake);
    return [9 + ax * cr - z * sr, ay, 28.4 + z * cr + ax * sr];
  }

  /** The windscreen: three panes of glass, drawn after everything solid. */
  private screen(): void {
    this.paint(GLASS, 1);
    this.quad(20.4, 5, 28.2, 20.4, -5, 28.2, 12.6, -4.4, 42, 12.6, 4.4, 42);
    for (const side of [1, -1]) this.quad(20.4, side * 5, 28.2, 16.4, side * 10.6, 25, 10, side * 8.4, 39.4, 12.6, side * 4.4, 42);
  }

  // --- the driver ------------------------------------------------------------

  /** Seated, hands on the grips and boots on the boards, leaning with the turn and over the bars with the speed. */
  private driver(b: SnowmobileBuild, o: Outfit, long = false): void {
    const lean = clamp(b.lean, -0.6, 0.6);
    const crouch = clamp(b.crouch, 0, 1);
    const stand = clamp(b.air / 8, 0, 1);
    const forward = 0.24 + 0.26 * crouch;
    const px = -11 + 1.6 * crouch;
    const py = -lean * 5;
    const pz = 26 + 2.6 * stand + 1.1 * crouch;
    // Up her spine, across her shoulders, and out of her chest.
    let tx = Math.sin(forward) * Math.cos(lean);
    let ty = -Math.sin(lean);
    let tz = Math.cos(forward) * Math.cos(lean);
    let ax = 0;
    let ay = Math.cos(lean);
    let az = Math.sin(lean);
    const along = ax * tx + ay * ty + az * tz;
    ax -= tx * along; ay -= ty * along; az -= tz * along;
    const al = Math.hypot(ax, ay, az) || 1;
    ax /= al; ay /= al; az /= al;
    const tl = Math.hypot(tx, ty, tz) || 1;
    tx /= tl; ty /= tl; tz /= tl;
    const dx = ay * tz - az * ty;
    const dy = az * tx - ax * tz;
    const dz = ax * ty - ay * tx;
    const sides = b.low ? 6 : 10;

    this.push();
    this.basis(px, py, pz, dx, dy, dz, ax, ay, az, tx, ty, tz);
    // Hips to collar.
    const w = o.width;
    const torso: readonly (readonly [number, number, number, RGB])[] = [
      [-1.5, 6.1, 4.5, o.pants], [4.6, 5.6 * w, 4, o.dark], [11, 6.7 * w, 4.6, o.shell], [15.4, 7.3 * w, 4, o.shell], [17.6, 2.9, 2.7, o.trim],
    ];
    for (let i = 0; i < torso.length; i++) {
      const [z, hw, hd] = torso[i];
      this.ring(i % 2 ? this.ringB : this.ringA, i === 3 ? 0.4 : 0, 0, z, 0, hw, 0, hd, 0, 0);
      if (i > 0) {
        this.paint(torso[i][3], CLOTH);
        this.skin(i % 2 ? this.ringA : this.ringB, i % 2 ? this.ringB : this.ringA, sides);
      }
    }
    // The pack on her back, with its patch.
    this.paint(o.pack, CLOTH);
    this.box(-8.2, -4.7 * w, 5.2, -3.6, 4.7 * w, 15.4);
    this.paint(o.patch, CLOTH);
    this.box(-8.7, -3.3, 7.4, -8.2, 3.3, 13.6);
    if (!b.low) {
      this.paint(o.trim, CLOTH);
      this.box(-9, -0.8, 8.2, -8.7, 0.8, 12.8);
      this.box(-9, -2.4, 9.8, -8.7, 2.4, 11.2);
    }
    this.pop();

    // Head: held nearer level than her back, and turned into the corner she is steering for.
    const ux = tx * 0.5;
    const uy = ty * 0.6;
    const uz = tz * 0.5 + 0.5;
    const ul = Math.hypot(ux, uy, uz) || 1;
    const hux = ux / ul;
    const huy = uy / ul;
    const huz = uz / ul;
    let fx = dx;
    let fy = dy;
    let fz = dz;
    const fa = fx * hux + fy * huy + fz * huz;
    fx -= hux * fa; fy -= huy * fa; fz -= huz * fa;
    const fl = Math.hypot(fx, fy, fz) || 1;
    fx /= fl; fy /= fl; fz /= fl;
    const lx = huy * fz - huz * fy;
    const ly = huz * fx - hux * fz;
    const lz = hux * fy - huy * fx;
    const nx = px + tx * 18.4;
    const ny = py + ty * 18.4;
    const nz = pz + tz * 18.4;
    this.push();
    this.basis(nx + hux * 4.4, ny + huy * 4.4, nz + huz * 4.4, fx, fy, fz, lx, ly, lz, hux, huy, huz);
    this.rotZ(clamp(b.steer, -1, 1) * 0.3);
    const skull: readonly (readonly [number, number, RGB])[] = b.low
      ? [[-4.6, 2.3, BUFF], [-1.6, 4.5, o.helmet], [1.8, 4.5, o.helmet], [4.6, 1.6, o.helmet]]
      : [[-4.8, 2.3, BUFF], [-2.9, 3.9, BUFF], [-0.4, 4.75, o.helmet], [2.4, 4.3, o.helmet], [4.2, 2.6, o.helmet], [4.9, 0.4, o.helmet]];
    for (let i = 0; i < skull.length; i++) {
      const [z, r] = skull[i];
      this.ring(i % 2 ? this.ringB : this.ringA, 0.3, 0, z, 0, r * 0.95, 0, r * 1.08, 0, 0);
      if (i > 0) {
        this.paint(skull[i][2], i > 1 || b.low ? PAINT : CLOTH);
        this.skin(i % 2 ? this.ringA : this.ringB, i % 2 ? this.ringB : this.ringA, b.low ? 6 : 8);
      }
    }
    // The goggles, a dark frame round a lens that stands out past it: down over the eyes, or with goggles off
    // (characters/appearance.ts) up on the front of the helmet, and the face under the brim.
    if (goggles() === 'off') {
      this.paint(FACE[b.rider === 'tomas' ? 'tomas' : leadAppearance()], CLOTH);
      this.box(3.2, -3.0, -1.7, 4.9, 3.0, 1.5);
      this.paint(GOGGLE_FRAME, CLOTH);
      this.box(2.6, -3.9, 2.1, 4.6, 3.9, 4.1);
      this.paint(lensFor(o.lens), 1);
      this.box(2.9, -3.4, 2.5, 5.1, 3.4, 3.7);
    } else {
      this.paint(GOGGLE_FRAME, CLOTH);
      this.box(3.3, -4.0, -1.4, 5.5, 4.0, 2.1);
      this.paint(lensFor(o.lens), 1);
      this.box(3.5, -3.5, -0.9, 6.0, 3.5, 1.7);
    }
    if (!b.low) {
      this.paint(o.helmet, PAINT);
      this.box(3.4, -3.3, 1.7, 6.1, 3.3, 2.3);
    }
    if (long) {
      this.paint(HAIR, CLOTH);
      this.box(-5.4, -2.7, -4.6, -3.4, 2.7, 0.6);
      this.paint(HAIR_ENDS, CLOTH);
      this.box(-6.0, -2.2, -9.2, -4.0, 2.2, -4.4);
    }
    this.mark(this.marks.helmet, 0, 0, 4.9);
    this.pop();

    // Arms, from her shoulders to wherever the grips are.
    for (const side of [1, -1]) {
      const gx = this.grips[side > 0 ? 0 : 3];
      const gy = this.grips[side > 0 ? 1 : 4];
      const gz = this.grips[side > 0 ? 2 : 5];
      const reach = 6.7 * w;
      const sx = px + tx * 14.8 + ax * side * reach;
      const sy = py + ty * 14.8 + ay * side * reach;
      const sz = pz + tz * 14.8 + az * side * reach;
      const e = this.bend(sx, sy, sz, gx, gy, gz, 10.4, 10.8, ax * side * 0.75 - dx * 0.2, ay * side * 0.75 - dy * 0.2, az * side * 0.75 - 0.75);
      const wx = mix(e[0], gx, 0.82);
      const wy = mix(e[1], gy, 0.82);
      const wz = mix(e[2], gz, 0.82);
      this.limb([sx, sy, sz, e[0], e[1], e[2], wx, wy, wz, gx, gy, gz], [2.5, 2.1, 1.7, 1.9], b.low ? 4 : 6, [o.shell, o.shell, o.dark, GLOVE]);
      this.mark(side > 0 ? this.marks.handLeft : this.marks.handRight, gx, gy, gz);
    }

    // Legs, from her hips to the boards.
    for (const side of [1, -1]) {
      const hx = px + 1 + ax * side * 3.5;
      const hy = py + ay * side * 3.5;
      const hz = pz - 1.2 + az * side * 3.5;
      const fx2 = 7;
      const fy2 = side * 12;
      const fz2 = 12.8;
      const k = this.bend(hx, hy, hz, fx2, fy2, fz2, 15.6, 14.6, 0.2, side * 0.32, 1);
      this.limb([hx, hy, hz, k[0], k[1], k[2], fx2, fy2, fz2], [3.2, 2.7, 2.1], b.low ? 4 : 6, [o.pants, o.pants, o.pants]);
      this.limb([fx2 - 0.4, fy2, fz2 + 0.6, fx2 - 0.6, fy2, 11, fx2 + 4.6, fy2, 10.7], [2, 2.25, 1.5], b.low ? 4 : 6, [BOOT, BOOT, BOOT]);
    }
  }

  // --- shapes ----------------------------------------------------------------

  private paint(colour: RGB, finish: number): void {
    this.r = colour[0];
    this.g = colour[1];
    this.b = colour[2];
    this.finish = finish;
  }

  private push(): void {
    this.saved.set(this.m, this.depth++ * 12);
  }

  private pop(): void {
    const at = --this.depth * 12;
    for (let i = 0; i < 12; i++) this.m[i] = this.saved[at + i];
  }

  private translate(x: number, y: number, z: number): void {
    const m = this.m;
    m[3] += m[0] * x + m[1] * y + m[2] * z;
    m[7] += m[4] * x + m[5] * y + m[6] * z;
    m[11] += m[8] * x + m[9] * y + m[10] * z;
  }

  /** Turn to the right, seen from above. */
  private rotZ(a: number): void {
    const c = Math.cos(a);
    const s = Math.sin(a);
    const m = this.m;
    for (let row = 0; row < 12; row += 4) {
      const x = m[row];
      const y = m[row + 1];
      m[row] = x * c - y * s;
      m[row + 1] = x * s + y * c;
    }
  }

  /** Nose up. */
  private rotY(a: number): void {
    const c = Math.cos(a);
    const s = Math.sin(a);
    const m = this.m;
    for (let row = 0; row < 12; row += 4) {
      const x = m[row];
      const z = m[row + 2];
      m[row] = x * c + z * s;
      m[row + 2] = z * c - x * s;
    }
  }

  /** Right side down. */
  private rotX(a: number): void {
    const c = Math.cos(a);
    const s = Math.sin(a);
    const m = this.m;
    for (let row = 0; row < 12; row += 4) {
      const y = m[row + 1];
      const z = m[row + 2];
      m[row + 1] = y * c + z * s;
      m[row + 2] = z * c - y * s;
    }
  }

  /** Axes of its own at a point: forward, left and up, each a unit vector of the frame it is set in. */
  private basis(ox: number, oy: number, oz: number, fx: number, fy: number, fz: number, lx: number, ly: number, lz: number, ux: number, uy: number, uz: number): void {
    const m = this.m;
    for (let row = 0; row < 12; row += 4) {
      const a = m[row];
      const b = m[row + 1];
      const c = m[row + 2];
      m[row + 3] += a * ox + b * oy + c * oz;
      m[row] = a * fx + b * fy + c * fz;
      m[row + 1] = a * lx + b * ly + c * lz;
      m[row + 2] = a * ux + b * uy + c * uz;
    }
  }

  private mark(out: Float64Array, x: number, y: number, z: number): void {
    const m = this.m;
    out[0] = m[0] * x + m[1] * y + m[2] * z + m[3];
    out[1] = m[4] * x + m[5] * y + m[6] * z + m[7];
    out[2] = m[8] * x + m[9] * y + m[10] * z + m[11];
  }

  private put(x: number, y: number, z: number, nx: number, ny: number, nz: number): void {
    if (this.count >= SLED_MAX_VERTICES) return;
    const m = this.m;
    const d = this.data;
    const at = this.count++ * SLED_VERTEX;
    d[at] = m[0] * x + m[1] * y + m[2] * z + m[3];
    d[at + 1] = m[4] * x + m[5] * y + m[6] * z + m[7];
    d[at + 2] = m[8] * x + m[9] * y + m[10] * z + m[11];
    d[at + 3] = m[0] * nx + m[1] * ny + m[2] * nz;
    d[at + 4] = m[4] * nx + m[5] * ny + m[6] * nz;
    d[at + 5] = m[8] * nx + m[9] * ny + m[10] * nz;
    d[at + 6] = this.r;
    d[at + 7] = this.g;
    d[at + 8] = this.b;
    d[at + 9] = this.finish;
  }

  private tri(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number): void {
    let nx = (by - ay) * (cz - az) - (bz - az) * (cy - ay);
    let ny = (bz - az) * (cx - ax) - (bx - ax) * (cz - az);
    let nz = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
    const n = Math.hypot(nx, ny, nz);
    if (n < 1e-9) return;
    nx /= n; ny /= n; nz /= n;
    this.put(ax, ay, az, nx, ny, nz);
    this.put(bx, by, bz, nx, ny, nz);
    this.put(cx, cy, cz, nx, ny, nz);
  }

  /** A flat panel. Either side of it is lit when seen, so the order of its corners does not matter. */
  private quad(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, dx: number, dy: number, dz: number): void {
    let nx = (cy - ay) * (dz - bz) - (cz - az) * (dy - by);
    let ny = (cz - az) * (dx - bx) - (cx - ax) * (dz - bz);
    let nz = (cx - ax) * (dy - by) - (cy - ay) * (dx - bx);
    const n = Math.hypot(nx, ny, nz);
    if (n < 1e-9) return;
    nx /= n; ny /= n; nz /= n;
    this.put(ax, ay, az, nx, ny, nz);
    this.put(bx, by, bz, nx, ny, nz);
    this.put(cx, cy, cz, nx, ny, nz);
    this.put(ax, ay, az, nx, ny, nz);
    this.put(cx, cy, cz, nx, ny, nz);
    this.put(dx, dy, dz, nx, ny, nz);
  }

  private box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    this.quad(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1);
    this.quad(x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0);
    this.quad(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1);
    this.quad(x0, y1, z0, x1, y1, z0, x1, y1, z1, x0, y1, z1);
    this.quad(x0, y0, z0, x0, y1, z0, x0, y1, z1, x0, y0, z1);
    this.quad(x1, y0, z0, x1, y1, z0, x1, y1, z1, x1, y0, z1);
  }

  /** One length of the seat between two of its sections: top, bevels and sides. */
  private bench(a: readonly number[], c: readonly number[], top: RGB, side: RGB, finish: number): void {
    for (let k = 0; k < 5; k++) {
      this.paint(k === 2 ? top : k === 1 || k === 3 ? top : side, finish);
      this.quad(a[0], benchY(a, k), benchZ(a, k), c[0], benchY(c, k), benchZ(c, k), c[0], benchY(c, k + 1), benchZ(c, k + 1), a[0], benchY(a, k + 1), benchZ(a, k + 1));
    }
  }

  /** The end of the seat: a flat face across the machine at `x`. */
  private fan(x: number, z0: number, z1: number, half: number): void {
    this.quad(x, half, z0, x, -half, z0, x, -half, z1 - 1.6, x, half, z1 - 1.6);
    this.quad(x, half, z1 - 1.6, x, -half, z1 - 1.6, x, -(half - 1.8), z1, x, half - 1.8, z1);
  }

  /** A wheel on an axle across the machine. */
  private wheel(cx: number, cy: number, cz: number, radius: number, half: number, sides: number): void {
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const c = ((k + 1) / sides) * Math.PI * 2;
      const ax = Math.cos(a);
      const az = Math.sin(a);
      const bx = Math.cos(c);
      const bz = Math.sin(c);
      this.put(cx + ax * radius, cy - half, cz + az * radius, ax, 0, az);
      this.put(cx + bx * radius, cy - half, cz + bz * radius, bx, 0, bz);
      this.put(cx + bx * radius, cy + half, cz + bz * radius, bx, 0, bz);
      this.put(cx + ax * radius, cy - half, cz + az * radius, ax, 0, az);
      this.put(cx + bx * radius, cy + half, cz + bz * radius, bx, 0, bz);
      this.put(cx + ax * radius, cy + half, cz + az * radius, ax, 0, az);
      for (const face of [-1, 1]) {
        this.put(cx, cy + face * half, cz, 0, face, 0);
        this.put(cx + ax * radius, cy + face * half, cz + az * radius, 0, face, 0);
        this.put(cx + bx * radius, cy + face * half, cz + bz * radius, 0, face, 0);
      }
    }
  }

  /** A ring of points round a centre: `u` is the half axis across, `v` the other. Position then outward normal. */
  private ring(out: Float64Array, cx: number, cy: number, cz: number, ux: number, uy: number, uz: number, vx: number, vy: number, vz: number): void {
    const lu = ux * ux + uy * uy + uz * uz || 1e-6;
    const lv = vx * vx + vy * vy + vz * vz || 1e-6;
    for (let k = 0; k < SIDES; k++) {
      const a = (k / SIDES) * Math.PI * 2;
      const ca = Math.cos(a);
      const sa = Math.sin(a);
      const o = k * 6;
      out[o] = cx + ux * ca + vx * sa;
      out[o + 1] = cy + uy * ca + vy * sa;
      out[o + 2] = cz + uz * ca + vz * sa;
      const nx = (ux * ca) / lu + (vx * sa) / lv;
      const ny = (uy * ca) / lu + (vy * sa) / lv;
      const nz = (uz * ca) / lu + (vz * sa) / lv;
      const n = Math.hypot(nx, ny, nz) || 1;
      out[o + 3] = nx / n; out[o + 4] = ny / n; out[o + 5] = nz / n;
    }
  }

  /** Joins two rings with `sides` faces, in the paint that is set. */
  private skin(a: Float64Array, c: Float64Array, sides: number): void {
    const step = SIDES / sides;
    for (let i = 0; i < sides; i++) {
      const k0 = (Math.round(i * step) % SIDES) * 6;
      const k1 = (Math.round((i + 1) * step) % SIDES) * 6;
      this.put(a[k0], a[k0 + 1], a[k0 + 2], a[k0 + 3], a[k0 + 4], a[k0 + 5]);
      this.put(c[k0], c[k0 + 1], c[k0 + 2], c[k0 + 3], c[k0 + 4], c[k0 + 5]);
      this.put(c[k1], c[k1 + 1], c[k1 + 2], c[k1 + 3], c[k1 + 4], c[k1 + 5]);
      this.put(a[k0], a[k0 + 1], a[k0 + 2], a[k0 + 3], a[k0 + 4], a[k0 + 5]);
      this.put(c[k1], c[k1 + 1], c[k1 + 2], c[k1 + 3], c[k1 + 4], c[k1 + 5]);
      this.put(a[k1], a[k1 + 1], a[k1 + 2], a[k1 + 3], a[k1 + 4], a[k1 + 5]);
    }
  }

  /** A bar or a strut through a run of points, round in section, in the paint that is set. */
  private tube(pts: readonly number[], radii: readonly number[], sides: number): void {
    this.limb(pts, radii, sides, null);
  }

  /** The same with a colour for each length of it: an arm, a leg. */
  private limb(pts: readonly number[], radii: readonly number[], sides: number, coat: readonly RGB[] | null): void {
    const n = radii.length;
    for (let i = 0; i < n; i++) {
      const p = Math.max(0, i - 1) * 3;
      const q = Math.min(n - 1, i + 1) * 3;
      let dx = pts[q] - pts[p];
      let dy = pts[q + 1] - pts[p + 1];
      let dz = pts[q + 2] - pts[p + 2];
      const d = Math.hypot(dx, dy, dz) || 1;
      dx /= d; dy /= d; dz /= d;
      // Across: level and square to the run. Up: square to both.
      let ux = -dy;
      let uy = dx;
      let lu = Math.hypot(ux, uy);
      if (lu < 0.2) { ux = 0; uy = 1; lu = 1; }
      ux /= lu; uy /= lu;
      const vx = uy * dz;
      const vy = -ux * dz;
      const vz = ux * dy - uy * dx;
      const r = radii[i];
      const ring = i % 2 ? this.ringB : this.ringA;
      this.ring(ring, pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2], ux * r, uy * r, 0, vx * r, vy * r, vz * r);
      if (i > 0) {
        if (coat) this.paint(coat[i], CLOTH);
        this.skin(i % 2 ? this.ringA : this.ringB, ring, sides);
      }
    }
  }

  /** Where an elbow or a knee is: two bones of given lengths between two points, bent toward a hint. */
  private bend(ax: number, ay: number, az: number, bx: number, by: number, bz: number, upper: number, lower: number, hx: number, hy: number, hz: number): Float64Array {
    let dx = bx - ax;
    let dy = by - ay;
    let dz = bz - az;
    const far = Math.hypot(dx, dy, dz) || 1e-3;
    dx /= far; dy /= far; dz /= far;
    const d = clamp(far, Math.abs(upper - lower) + 0.2, upper + lower - 0.05);
    const along = (upper * upper - lower * lower + d * d) / (2 * d);
    const out = Math.sqrt(Math.max(0, upper * upper - along * along));
    const h = hx * dx + hy * dy + hz * dz;
    hx -= dx * h; hy -= dy * h; hz -= dz * h;
    const hl = Math.hypot(hx, hy, hz) || 1;
    const j = this.joint;
    j[0] = ax + dx * along + (hx / hl) * out;
    j[1] = ay + dy * along + (hy / hl) * out;
    j[2] = az + dz * along + (hz / hl) * out;
    return j;
  }
}

/** A corner of the hood's section, round from the left of its belly: across the machine, and up. */
function hoodY(s: readonly number[], k: number): number {
  const half = k === 0 || k === 7 ? s[1] : k === 1 || k === 6 ? s[3] : k === 2 || k === 5 ? s[5] : s[7];
  return k < 4 ? half : -half;
}
function hoodZ(s: readonly number[], k: number): number {
  return k === 0 || k === 7 ? s[2] : k === 1 || k === 6 ? s[4] : k === 2 || k === 5 ? s[6] : s[8];
}
function benchY(s: readonly number[], k: number): number {
  const half = k === 0 || k === 1 || k === 4 || k === 5 ? s[1] : s[1] - 1.8;
  return k < 3 ? half : -half;
}
function benchZ(s: readonly number[], k: number): number {
  return k === 0 || k === 5 ? s[2] : k === 1 || k === 4 ? s[3] - 1.6 : s[3];
}
