// Ines's snowcat as a solid figure: two belts on their wheels, each run by itself, a tub between them, a cab
// forward with its glass, its lamps and whoever is driving, a rear cabin for whoever is being carried out, a
// blade on its arms in front and a hitch behind. Lofted into one small mesh that is rebuilt as it moves, in the
// vertex layout the snowmobile uses, so the follow camera and the Dimensional Map both draw it with what they
// have. Nothing here decides where the machine goes: it is drawn from a pose the rules publish.
// Pure numbers: no Phaser, no DOM, no WebGL.

import { FINISH, MACHINE_VERTEX, MachineMesh, clamp, mix, rgb, type RGB } from './machine-mesh';
import { goggles, leadAppearance, lensShades } from '../characters/appearance';

export type SnowcatOperator = 'ines' | 'lead';
/**
 * How much of the cab is drawn. `outside` is the whole machine. `cab` is for a lens at the operator's eyes: no
 * glass, no operator and no seat, and the cab's own panels in their inside trim. `cab-open` leaves the cab out
 * altogether, for a picture that brings an interior of its own.
 */
export type SnowcatView = 'outside' | 'cab' | 'cab-open' | 'cabin';

/**
 * Who is in the back, for a scene inside it (`view` 'cabin'): the night going up, or the morning after. The camera
 * is in the back with them, looking forward through the window in the bulkhead to the Lead at the sticks.
 */
export interface SnowcatCabin {
  /** 0 awake and watching to 1 asleep. */
  tomas: number;
  moxie: number;
  /** The lift crew aboard, each by the jacket they came up the mountain in; all asleep under blankets. */
  crew: readonly number[];
  /** At the sticks driving, or reaching for the dash to get it going. */
  lead: 'driving' | 'readying';
  /**
   * Everyone aboard is drawn by the scene as its own solid figure, the same Moxie (dog.ts) and the same people
   * (rider-mesh.ts) as on the snow, at the places `cabinCast` gives: the machine leaves them out and keeps their
   * benches, packs and blankets.
   */
  figures?: boolean;
}

/** Where one of those aboard is, in the machine's own frame (x forward, y left, z up), for the scene to draw. */
export interface CabinSeat {
  who: 'lead' | 'tomas' | 'crew';
  /** The crew member's jacket, as in `SnowcatCabin.crew`. */
  crew?: number;
  /** Where the hips are, and the way the figure faces: radians from the machine's forward, toward its left. */
  hips: Local;
  yaw: number;
  pose: 'drive' | 'seated' | 'doze';
}
export interface CabinDog {
  /** Under her chest, on the floor, and the way her nose points (as `CabinSeat.yaw`). */
  at: Local;
  yaw: number;
  gait: 'down' | 'sleep';
}
/** The size the figures in the back are drawn at, as world units to one of their art's: the bench is their scale. */
export const CABIN_FIGURE = { size: 0.9, floor: 30.2 } as const;
/** The benches: Tomas on the right-hand one, the crew three down the left and one at the back of the right. */
const CABIN_BENCH = { tomas: -30, crew: [[-21, 1], [-38, 1], [-55, 1], [-55, -1]] as readonly (readonly [number, number])[], back: 20.2 } as const;

/**
 * Who is where in the back, and how: the Lead at the sticks, Tomas on his bench, the crew on theirs, and Moxie on
 * the floor between the benches with her nose to the cab, lying up and watching, or asleep with her chin on her paws.
 */
export function cabinCast(c: SnowcatCabin, sway = 0): { seats: CabinSeat[]; dog: CabinDog } {
  const seats: CabinSeat[] = [{ who: 'lead', hips: { x: 12.5, y: -clamp(sway, -0.4, 0.4) * 3, z: 52.6 }, yaw: 0, pose: 'drive' }];
  const hipZ = CABIN_FIGURE.floor + 12.2;
  seats.push({ who: 'tomas', hips: { x: CABIN_BENCH.tomas, y: -CABIN_BENCH.back, z: hipZ }, yaw: Math.PI / 2, pose: c.tomas > 0.5 ? 'doze' : 'seated' });
  for (let i = 0; i < Math.min(c.crew.length, CABIN_BENCH.crew.length); i++) {
    const [x, side] = CABIN_BENCH.crew[i];
    seats.push({ who: 'crew', crew: c.crew[i], hips: { x, y: side * CABIN_BENCH.back, z: hipZ }, yaw: -side * Math.PI / 2, pose: 'doze' });
  }
  const asleep = c.moxie > 0.5;
  return { seats, dog: { at: { x: asleep ? -43 : -42, y: -1.2, z: CABIN_FIGURE.floor }, yaw: asleep ? 0.12 : 0.05, gait: asleep ? 'sleep' : 'down' } };
}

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
  /** 0..1: ice on the windscreen, everywhere but where the wipers keep it clear. Seen from the seat. */
  frost?: number;
  /** The turbo is in: its lamp lit on the dash, and black smoke off the stack. */
  turbo?: boolean;
  /** Who is in the back, for a scene inside it. */
  cabin?: SnowcatCabin | null;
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
/**
 * Whether a point of the windscreen (across it, and its height) is in a wiper's path: within an arm's length of its
 * pivot and inside the fan it goes over. Kept clear of ice.
 */
export function wiperSwept(y: number, z: number): boolean {
  for (const pivot of [-17, 5]) {
    const dy = y - pivot;
    const up = (z - 57.8) / 0.936;
    const r = Math.hypot(dy, up);
    const a = Math.atan2(up, dy);
    if (r > 2.5 && r < 22 && a > 0.02 && a < 1.72) return true;
  }
  return false;
}

type Posed = Pick<SnowcatPose, 'x' | 'y' | 'heading' | 'pitch' | 'roll'>;
export const snowcatEye = (pose: Posed, ground: number): { x: number; y: number; z: number } => snowcatPoint(pose, ground, SNOWCAT.eye);
export const snowcatHitch = (pose: Posed, ground: number): { x: number; y: number; z: number } => snowcatPoint(pose, ground, SNOWCAT.hitch);
export const snowcatDoor = (pose: Posed, ground: number): { x: number; y: number; z: number } => snowcatPoint(pose, ground, SNOWCAT.door);
export const snowcatRearDoor = (pose: Posed, ground: number): { x: number; y: number; z: number } => snowcatPoint(pose, ground, SNOWCAT.rearDoor);

export const CAT_VERTEX = MACHINE_VERTEX;
export const CAT_MAX_VERTICES = 15600;

// The machine, in the colours of its sprite (art/atlas.ts) and of Ines's own jacket.
const ORANGE = rgb('#ef7d22');
const ORANGE_DEEP = rgb('#b9530f');
/** The wear on a working machine: grime and road dirt low down, rust weeping from its seams, paint the sun has had. */
const GRIME = rgb('#4a3b30');
const GRIME_LIGHT = rgb('#7a5a40');
const RUST = rgb('#8c4a22');
const FADED = rgb('#f2a25e');
const SCUFF = rgb('#c9b9a4');
const SOOT = rgb('#15171b');
const JERRY = rgb('#b3261e');
const OLIVE = rgb('#4f5a35');
const ROPE = rgb('#d7c08a');
const PAPER = rgb('#ece6d6');
const PINE = rgb('#2e8a4c');
const AMBER = rgb('#f0a52e');
const CREAM = rgb('#f6f9ff');
const SNOW = rgb('#f4f8ff');
/** Snow in the shade of itself: the undersides of a cornice, the lee of a drift. */
const SNOW_SHADE = rgb('#d3def0');
const ICICLE = rgb('#cfe9fb');
const INK = rgb('#0f1a2c');
const CHARCOAL = rgb('#273142');
const TRIM = rgb('#1b2433');
const STEEL = rgb('#8a97ab');
const STEEL_DEEP = rgb('#566178');
const BELT = rgb('#161c27');
const GROUSER = rgb('#a9b4c4');
const SEAT = rgb('#1d2638');
/** Lightly tinted, a smoked blue-green: the cab reads as glass from outside, and whoever is in it still shows. */
const GLASS: RGB = [0.44, 0.58, 0.66];
const MIRROR: RGB = [0.62, 0.72, 0.84];
const PRIMER = rgb('#6b6f72');
const SEAM = rgb('#3a2416');
const OIL = rgb('#2a2622');
const RUBBER_EDGE = rgb('#2b323d');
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
/** The blade lamp on the dash: green with the blade up, amber with it down. And the ice on the windscreen. */
const BLADE_UP: RGB = [0.25, 1, 0.42];
const BLADE_DOWN: RGB = [1, 0.62, 0.12];
const FROST: RGB = [0.86, 0.93, 1];
const DIAL_FACE = rgb('#0b0f15');
const CHROME_DIM = rgb('#8a94a3');
const NEEDLE: RGB = [1, 0.36, 0.1];
const SCREEN_DIM: RGB = [0.22, 0.5, 0.42];
const RADIO_INK: RGB = [0.1, 0.36, 0.2];
const GLASS_TUBE = rgb('#5d6c7c');
const FROST_THICK: RGB = [0.95, 0.98, 1];
const RED = rgb('#d8452e');
const BAG = rgb('#1f9d8b');
const SKIN = rgb('#d9a488');
const BOOT = rgb('#243245');
const GLOVE = rgb('#172535');

interface Outfit { shell: RGB; dark: RGB; pants: RGB; helmet: RGB; lens: RGB; trim: RGB; skin: RGB }
// The operators, in the colours of their own rigs (characters/rider-art.ts).
/** Tomas, geared up for the storm (characters/rider-art.ts), and the lift crew under their blankets. */
const TOMAS: Outfit = { shell: rgb('#347cbe'), dark: rgb('#1e4476'), pants: rgb('#202e42'), helmet: rgb('#e5a84b'), lens: rgb('#eac06d'), trim: rgb('#89c9e6'), skin: rgb('#e2ad8c') };
const CREW_JACKETS: readonly RGB[] = [rgb('#8d5bd6'), rgb('#2f7fd0'), rgb('#d6475b'), rgb('#3aa66a'), rgb('#e58a2e')];
const CREW_HATS: readonly RGB[] = [rgb('#f2c14e'), rgb('#e8eef6'), rgb('#5b6f96'), rgb('#e58fb1')];
const CREW_SKIN: readonly RGB[] = [rgb('#e9b48f'), rgb('#c98f6b'), rgb('#f0c4a4'), rgb('#a8724f')];
const BLANKETS: readonly RGB[] = [rgb('#f2c94e'), rgb('#7a4b4b'), rgb('#5d6b80'), rgb('#f2c94e')];
/** Moxie, in her own colours (dog.ts), and her orange booties. */
const DOG_TAN = rgb('#d9984f');
const DOG_TAN_DEEP = rgb('#b96e3e');
const DOG_CREAM = rgb('#f1d9ae');
const DOG_SABLE = rgb('#3b3431');
const DOG_MASK = rgb('#2a2325');
const DOG_BOOT = rgb('#f87424');
/** The Lead at the sticks, as chosen: the same uniform either way, and the female Lead's long hair down her back. */
const LEAD_SKIN = { female: rgb('#d59d80'), male: rgb('#c98f72') } as const;
const HAIR = rgb('#2a1c17');
const HAIR_ENDS = rgb('#33231c');
/** The frame of the patrol's goggles, round the lens. */
const GOGGLE_FRAME = rgb('#222b36');
/** A patrol lens with `coat` its wearer's mirror colour, tinted as Settings have it (characters/appearance.ts). */
const lensFor = (coat: RGB): RGB => rgb(lensShades(`#${coat.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('')}`).face);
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
  /** The dash: the speedometer's and the rev counter's needles, 0..1 of their sweep. Left out, at rest. */
  gauge?: number;
  rev?: number;
  /** The blade lamp: 0 dark (flashing off while the blade moves), 1 green for up, 2 amber for down. */
  bladeLamp?: number;
  /** 0..1: ice on the windscreen, drawn from the seat. */
  frost?: number;
  /** The turbo's lamp on the dash. */
  turbo?: boolean;
  /** Who is in the back, with the view 'cabin'. */
  cabin?: SnowcatCabin | null;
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
  /** How far the machine has settled into the snow and been lifted off it this frame, for setting drifts on the snow. */
  private settle = 0;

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

    // From a seat in the back the belts are under the floor: a scene in there leaves them out.
    if (b.view !== 'cabin') {
      this.track(b, 1, belt, b.trackLeft);
      this.track(b, -1, belt, b.trackRight);
    }

    this.push();
    this.translate(0, 0, b.bob);
    this.chassis(b);
    this.rearCabin(b);
    this.blade(b);
    const cab = b.view !== 'cab-open';
    if (cab) this.cab(b);
    if (cab && (b.view === 'outside' || (b.view === 'cabin' && !b.cabin?.figures)) && b.operator) this.operator(b, b.operator === 'lead' ? { ...OUTFITS.lead, skin: LEAD_SKIN[leadAppearance()] } : OUTFITS[b.operator], b.operator === 'lead' && leadAppearance() === 'female');
    else {
      this.mark(this.marks.helmet, SNOWCAT.eye.x - 5, 0, SNOWCAT.eye.z + 4);
      this.mark(this.marks.handLeft, 0, 0, 0);
      this.mark(this.marks.handRight, 0, 0, 0);
    }
    if (cab && b.view === 'outside' && !b.low) this.patina(b);
    if (cab && b.view === 'outside' && !b.low) this.workDetail(b);
    if (cab && b.view === 'outside' && (b.snow ?? 0) > 0.02) this.snowLoad(b);
    if (b.view === 'cabin') this.cabin(b);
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
    this.glass(b, cab && (b.view === 'outside' || b.view === 'cabin'));
    this.pop();
    this.measure();
  }

  /**
   * A working machine, seen from outside: grime and road dirt up the lower panels and along the fender lips, rust
   * weeping from the window posts and the seams, the paint on the nose and the door faded and scuffed where boots and
   * branches have been at it, its unit number on the cab, an exhaust stack sooted at its top, black smoke off it with
   * the turbo in, and a rack on the cabin roof with the jerry cans, a shovel, a coil of rope and a toolbox strapped on.
   */
  private patina(b: SnowcatBuild): void {
    const hash = (n: number): number => ((Math.imul(n * 2654435761 + 1013904223, 2246822519) >>> 0) % 10007) / 10007;
    // By morning the drifts are banked up its sides and the cabin roof is under a pillow: what they bury is left out.
    const buried = (b.snow ?? 0) > 0.5;
    for (const side of [1, -1]) {
      if (buried) continue;
      // The rear cabin: dirt splashed up from the belts, a ragged top to it; the darkest of it along the bottom.
      const at = (z: number): number => side * (mix(26, 24, (z - 30) / 38) + 0.22);
      for (let x = -76, i = 0; x < 2; x += 13, i++) {
        const xb = Math.min(2, x + 13);
        const ta = 33 + 4 * hash(i * 3 + (side > 0 ? 1 : 2));
        const tb = 33 + 4 * hash(i * 3 + 3 + (side > 0 ? 1 : 2));
        this.paint(GRIME_LIGHT, FINISH.paint);
        this.quad(x, at(30.2), 30.2, xb, at(30.2), 30.2, xb, at(tb), tb, x, at(ta), ta);
        this.paint(GRIME, FINISH.paint);
        this.quad(x, at(30.1) + side * 0.05, 30.1, xb, at(30.1) + side * 0.05, 30.1, xb, at(32) + side * 0.05, 32 + hash(i + 9), x, at(32) + side * 0.05, 32 + hash(i + 7));
      }
    }
    for (const side of [1, -1]) {
      const at = (z: number): number => side * (mix(26, 24, (z - 30) / 38) + 0.22);
      // Rust weeping down from under each window post, and from the seam at the cabin's front.
      this.paint(RUST, FINISH.paint);
      for (const [x, len] of [[-69.6, 7], [-41.6, 5.5], [-35.4, 8], [-9.6, 6], [1.2, 9]] as const) {
        const w = 0.5 + 0.4 * hash(Math.round(x * 3) + side);
        this.quad(x - w, at(48.4) + side * 0.06, 48.4, x + w, at(48.4) + side * 0.06, 48.4, x + w * 0.4, at(48.4 - len) + side * 0.06, 48.4 - len, x - w * 0.4, at(48.4 - len) + side * 0.06, 48.4 - len);
      }
      // The fender lip: caked along its face.
      const outer = side * 46.25;
      this.paint(GRIME, FINISH.paint);
      if (!buried) for (let x = -82, i = 0; x < 68; x += 30, i++) this.quad(x, outer, 27.5, x + 30, outer, 27.5, x + 30, outer, 28.2 + 1.4 * hash(i + 40), x, outer, 28.2 + 1.4 * hash(i + 39));
      // The cab ahead of the door: faded where the sun sits on it, scuffed along the bottom, the unit number on a plate.
      const wide = (z: number): number => (z <= 56 ? mix(27, 28, (z - 30) / 26) : mix(28, 24, (z - 56) / 34));
      const cy = (z: number): number => side * (wide(z) + 0.24);
      this.paint(FADED, FINISH.paint);
      this.quad(44, cy(46), 46, 58, cy(46), 46, 59, cy(55), 55, 43, cy(55), 55);
      this.paint(GRIME_LIGHT, FINISH.paint);
      if (!buried) this.quad(40, cy(30.2), 30.2, 62, cy(30.2), 30.2, 62, cy(33.4), 33.4, 40, cy(32.2), 32.2);
      this.paint(CREAM, FINISH.paint);
      const ny = (z: number): number => cy(z) + side * 0.06;
      this.quad(45, ny(35), 35, 55, ny(35), 35, 55, ny(43), 43, 45, ny(43), 43);
      // "07": a nought and a seven in block strokes on the plate.
      this.paint(INK, FINISH.paint);
      const d = (z: number): number => ny(z) + side * 0.06;
      const stroke = (x0: number, z0: number, x1: number, z1: number): void => this.quad(x0, d(z0), z0, x1, d(z0), z0, x1, d(z1), z1, x0, d(z1), z1);
      const nought = side > 0 ? 46.4 : 50.4;
      const seven = side > 0 ? 50.4 : 46.4;
      stroke(nought, 36, nought + 3.2, 36.9); stroke(nought, 41.1, nought + 3.2, 42); stroke(nought, 36, nought + 0.9, 42); stroke(nought + 2.3, 36, nought + 3.2, 42);
      stroke(seven, 41.1, seven + 3.2, 42); stroke(seven + 1.4, 36, seven + 2.3, 41.1);
    }
    // Scuffs on the door where boots go in and out, and along the nose where the branches reach it.
    this.paint(SCUFF, FINISH.paint);
    for (let i = 0; i < (buried ? 0 : 4); i++) {
      const x = 14 + i * 4.6 + 2 * hash(i + 60);
      const z = 32 + 6 * hash(i + 61);
      const y = 27.3 + 0.32;
      this.quad(x, y, z, x + 3.2, y, z + 0.9, x + 3.2, y, z + 1.3, x, y, z + 0.4);
    }
    for (let i = 0; i < 4; i++) {
      const y = -16 + i * 10 + 3 * hash(i + 70);
      const z = 31 + 2.5 * hash(i + 71);
      this.quad(62.3, y, z, 62.3, y + 4, z + 0.5, 62.3, y + 4, z + 1, 62.3, y, z + 0.5);
    }
    // The exhaust stack up behind the cab on the right, its rain cap, and the soot it has left on the cab's back.
    this.paint(STEEL_DEEP, FINISH.metal);
    this.tube([-0.6, -20.5, 68, -0.6, -20.5, 101], [1.5, 1.4], 6);
    this.paint(SOOT, FINISH.metal);
    this.tube([-0.6, -20.5, 97, -0.6, -20.5, 101.6], [1.6, 1.6], 6);
    this.box(-2.6, -22.5, 101.6, 1.4, -18.5, 102.2);
    this.quad(2.1, -23.5, 88, 2.1, -17.5, 88, 2.1, -17.5, 91, 2.1, -23.5, 91);
    if (b.turbo) {
      // A puff of black off the stack, standing on it: the engine pulling hard.
      this.paint(SOOT, FINISH.plastic);
      this.box(-3.2, -23, 103, 2, -18, 107);
      this.box(-5, -24.5, 107, 1, -17.5, 111);
    }
    if (buried) return;
    // The roof rack over the cabin: two rails stood off the roof, a bar across, and what is strapped to it.
    this.paint(CHARCOAL, FINISH.metal);
    for (const y of [-19, 19]) this.tube([-72, y, 71.4, -70, y, 73.4, -8, y, 73.4, -6, y, 71.4], [0.55, 0.55, 0.55, 0.55], 4);
    this.tube([-44, -19, 73.4, -44, 19, 73.4], [0.45, 0.45], 4);
    // Two jerry cans, red for petrol for the saw and olive for diesel, upright at the back.
    this.paint(JERRY, FINISH.paint);
    this.box(-71, 6, 70.6, -64, 15, 80);
    this.paint(OLIVE, FINISH.paint);
    this.box(-71, -4, 70.6, -64, 5, 80);
    // A shovel along the rack, blade aft; a coil of rope; the toolbox; a strap over the lot.
    this.paint(SOOT, FINISH.plastic);
    this.tube([-60, -14, 74.2, -18, -14, 74.2], [0.5, 0.5], 4);
    this.paint(STEEL, FINISH.metal);
    this.box(-66, -17.5, 73.8, -60, -10.5, 74.6);
    this.paint(ROPE, FINISH.cloth);
    this.drum(-46, 6, 70.6, 73.6, 5.4, 8, () => this.paint(ROPE, FINISH.cloth));
    this.paint(RED, FINISH.metal);
    this.box(-36, -8, 70.6, -20, 2, 76.6);
    this.paint(AMBER, FINISH.cloth);
    this.box(-50.4, -19.4, 73.4, -49, 19.4, 81.6);
  }

  /**
   * What makes it a working machine looked after every day, seen from outside: panel seams and hinges, latches on the
   * bonnet, a filler cap; housings round the work lamps with their visors and brackets, bezels round the headlamps;
   * glass in the mirrors; tread on the steps; and the honest wear of the job, paint chipped to primer on the corners
   * boots and branches find, oil grime round the engine bay, dirt streaked down the back from the rack, and snow
   * packed hard into the corners of the steps and fenders.
   */
  private workDetail(b: SnowcatBuild): void {
    const hash = (n: number): number => ((Math.imul(n * 2654435761 + 1013904223, 2246822519) >>> 0) % 10007) / 10007;
    const buried = (b.snow ?? 0) > 0.5;
    const wide = (z: number): number => (z <= 56 ? mix(27, 28, (z - 30) / 26) : mix(28, 24, (z - 56) / 34));
    const rear = (z: number): number => mix(26, 24, (z - 30) / 38);

    // Work-lamp housings along the cab roof: a box behind each lamp, a visor over it and a bracket down to the roof.
    for (const y of [-19, -8, 8, 19]) {
      this.paint(CHARCOAL, FINISH.metal);
      this.box(51.8, y - 3.6, 90.1, 54.5, y + 3.6, 93.6);
      this.paint(SOOT, FINISH.plastic);
      this.quad(53.2, y - 3.8, 94, 57.6, y - 3.8, 93.6, 57.6, y + 3.8, 93.6, 53.2, y + 3.8, 94);
    }
    // Bezels round the headlamps and the rear work lamp.
    this.paint(SOOT, FINISH.plastic);
    for (const side of [1, -1]) this.box(62.1, side * 18 - 5.4, 39.2, 62.7, side * 18 + 5.4, 48.8);
    this.box(-76.1, -3.8, 64.4, -75.7, 3.8, 68);
    this.box(-77.6, -3.4, 67.4, -75.9, 3.4, 68);
    // Glass in the mirrors, facing the driver.
    this.paint(MIRROR, FINISH.glass);
    for (const side of [1, -1]) this.quad(65.3, side * 36 - 2.7, 62.5, 65.3, side * 36 + 2.7, 62.5, 65.3, side * 36 + 2.7, 71, 65.3, side * 36 - 2.7, 71);

    // Seams: where the panels meet on the cab and the cabin, a dark line pressed into the paint.
    this.paint(SEAM, FINISH.paint);
    for (const side of [1, -1]) {
      const cy = (z: number): number => side * (wide(z) + 0.2);
      const ry = (z: number): number => side * (rear(z) + 0.18);
      // Cab: under the glass, and up the panel behind the door.
      this.quad(41.6, cy(55.4), 55.4, 61.6, cy(55.4), 55.4, 61.6, cy(56), 56, 41.6, cy(56), 56);
      this.quad(9.4, cy(30.5), 30.5, 10, cy(30.5), 30.5, 10, cy(89), 89, 9.4, cy(89), 89);
      // Cabin: two panel joints down the lower side, and the rain gutter over the windows.
      for (const x of [-58, -20]) this.quad(x - 0.3, ry(30.5), 30.5, x + 0.3, ry(30.5), 30.5, x + 0.3, ry(44.6), 44.6, x - 0.3, ry(44.6), 44.6);
      this.paint(CHARCOAL, FINISH.metal);
      this.quad(-76, ry(62.4) + side * 0.6, 62.4, 2, ry(62.4) + side * 0.6, 62.4, 2, ry(63.4) + side * 0.6, 63.4, -76, ry(63.4) + side * 0.6, 63.4);
      this.paint(SEAM, FINISH.paint);
    }
    // The nose: the bonnet's line across it, its two latches, and the hinges of both doors.
    this.quad(62.4, -26, 50.4, 62.4, 26, 50.4, 62.5, 26, 51, 62.5, -26, 51);
    this.paint(SOOT, FINISH.rubber);
    for (const side of [1, -1]) this.box(62.4, side * 24 - 1.2, 49, 63.6, side * 24 + 1.2, 52.4);
    this.paint(STEEL_DEEP, FINISH.metal);
    for (const z of [36, 58]) this.box(-77, -15.2, z, -76, -12.8, z + 3.2);
    for (const z of [34, 50]) this.box(39.2, wide(z) + 0.2, z, 41.4, wide(z) + 1.2, z + 3);
    // The rear door's handle, a bar the gloves can find, and the cabin's side grab handles.
    this.paint(CHROME_DIM, FINISH.metal);
    this.tube([-77, 7, 44, -77.8, 7, 45, -77.8, 11, 45, -77, 11, 44], [0.45, 0.45, 0.45, 0.45], 4);
    for (const side of [1, -1]) {
      const ry = side * (rear(40) + 0.5);
      this.tube([-6, ry, 38, -6, ry + side * 1.2, 39, -6, ry + side * 1.2, 46, -6, ry, 47], [0.45, 0.45, 0.45, 0.45], 4);
    }
    // The fuel filler on the tub's right side, its cap on a chain.
    this.paint(SOOT, FINISH.rubber);
    this.drum(-50, -17.2, 24, 25.8, 2.2, 6, () => this.paint(SOOT, FINISH.rubber));
    // Tread on the cab step and the rear step: raised bars across them.
    this.paint(STEEL, FINISH.metal);
    for (let x = 15; x < 34; x += 4) this.quad(x, 46.4, 20.5, x + 1.4, 46.4, 20.5, x + 1.4, 51.2, 20.5, x, 51.2, 20.5);
    for (let y = -19; y < 20; y += 5) this.quad(-82.6, y, 21.8, -76.4, y, 21.8, -76.4, y + 1.4, 21.8, -82.6, y + 1.4, 21.8);

    // Wear: paint chipped through to grey primer and bare metal on the corners, worst where it is knocked most.
    const chip = (x: number, y: number, z: number, nx: number, ny: number, size: number, k: number): void => {
      const w = size * (0.6 + 0.6 * hash(k));
      const h = size * (0.4 + 0.5 * hash(k + 1));
      this.paint(hash(k + 2) > 0.55 ? PRIMER : STEEL_DEEP, FINISH.metal);
      const ox = ny !== 0 ? w : 0;
      const oy = nx !== 0 ? w : 0;
      this.quad(x - ox, y - oy, z - h, x + ox, y + oy, z - h * 0.6, x + ox * 0.7, y + oy * 0.7, z + h, x - ox * 0.8, y - oy * 0.8, z + h * 0.7);
    };
    for (const side of [1, -1]) {
      const cy = side * (wide(34) + 0.3);
      const ry = side * (rear(34) + 0.3);
      // Along the bottom edges, where the belts throw ice and the boots kick.
      for (let i = 0; i < 6; i++) chip(-72 + i * 12.5 + 5 * hash(i + side * 30), ry, 31.4 + 1.6 * hash(i + 90), 0, side, 1.1, i * 7 + (side > 0 ? 1 : 3));
      for (let i = 0; i < 3; i++) chip(44 + i * 6 + 3 * hash(i + 120), cy, 31.6 + 2 * hash(i + 121), 0, side, 1, i * 11 + (side > 0 ? 5 : 9));
      // The rear corners, and the cabin's front corner where it meets the cab.
      for (let i = 0; i < 3; i++) chip(-75.4, side * (rear(40 + i * 8) + 0.3), 40 + i * 8 + 3 * hash(i + 140), 0, side, 0.8, i * 13 + (side > 0 ? 2 : 6));
    }
    if (!buried) {
      // Oil grime round the engine bay, under the bonnet's line and down the nose's lower corners.
      this.paint(OIL, FINISH.plastic);
      for (const side of [1, -1]) {
        this.quad(62.7, side * 9.5, 30.4, 62.7, side * 26.5, 30.4, 62.7, side * 26.5, 33 + 1.5 * hash(side + 200), 62.7, side * 9.5, 31.6);
      }
      // Road dirt streaked down the back from the rack and the door, in runs where the melt has carried it.
      this.paint(GRIME_LIGHT, FINISH.paint);
      for (let i = 0; i < 6; i++) {
        const y = (i < 3 ? -24 : 15) + (i % 3) * 3 + 2 * hash(i + 210);
        const top = 66 - 6 * hash(i + 211);
        const len = 8 + 14 * hash(i + 212);
        const w = 0.35 + 0.35 * hash(i + 213);
        this.quad(-76.15, y - w, top, -76.15, y + w, top, -76.15, y + w * 0.5, top - len, -76.15, y - w * 0.5, top - len);
      }
      // Snow packed hard into the corners of the steps and the fender ends, where nothing reaches to brush it out.
      this.paint(SNOW_SHADE, FINISH.cloth);
      this.box(13.2, 46.2, 20.6, 15, 51.4, 21.6);
      this.box(33, 46.2, 20.6, 34.8, 51.4, 22.2);
      for (const side of [1, -1]) {
        this.box(-82, side * 19 - side * 3, 21.9, -79.6, side * 21, 23);
        this.box(66, side * 40, 30.5, 70, side * 46, 31.8 + hash(side + 230));
        this.box(-82, side * 38, 30.5, -76, side * 46, 31.4 + hash(side + 231));
      }
    }
  }

  /**
   * Snow lying on the machine as it is seen from outside, deeper as `snow` goes to 1: soft pillows rounded over both
   * roofs, the bonnet and the tops of the belts, each lip curled out over its edge and blown over toward the lee side
   * in a little cornice; snow in the blade's curve and along its top; and by morning drifts banked up its sides and
   * across its back, deepest on the windward side, with icicles along every eave where the cab's warmth has dripped.
   * The beacon and the work lamps stay clear: the machine has been running all night.
   */
  private snowLoad(b: SnowcatBuild): void {
    const k = clamp(b.snow ?? 0, 0, 1);
    this.settle = b.sink + this.lift;
    const low = b.low;
    // The wind has come over the left side all night: the cornices lean right, the deep drifts are on the left.
    const lee = -1;
    const deep = 1.2 + 13 * k;
    // The cab roof: kept off the lamps along its front, and parted round the beacon, whose warmth keeps a hollow.
    this.pillow(0.5, 21.5, -25.5, 25.5, 93.5, deep * 0.62, [0.6, 2.6, 2.2, 1.4 + 2.6 * k], lee * 0.4, low);
    this.pillow(30.5, 52.5, -25.5, 25.5, 93.5, deep * 0.5, [0.6, 0.4, 2.2, 1.4 + 2.6 * k], lee * 0.4, low);
    this.pillow(21, 31, -25.5, -6, 93.5, deep * 0.3, [0, 0, 0, 1.4 + 2.6 * k], lee * 0.2, low);
    this.pillow(21, 31, 6, 25.5, 93.5, deep * 0.3, [0, 0, 2.2, 0], lee * 0.2, low);
    // The cabin roof behind it, lower and longer, carrying the most.
    this.pillow(-76, 1, -25, 25, 68, deep * 1.25, [1.2, 2.8, 2.4, 1.8 + 3.4 * k], lee * 0.65, low);
    // The bonnet under the windscreen, the wipers having swept a little of it off.
    this.pillow(51, 63.5, -26, 26, 56, deep * 0.55, [1.6, 0.2, 1.4, 1.6], lee * 0.3, low);
    // Along the fender over each belt.
    for (const side of [1, -1]) {
      this.pillow(-80, 66, side > 0 ? 18 : -46, side > 0 ? 46 : -18, 30.5, deep * (side > 0 ? 0.75 : 0.55), [1.6, 1.6, side > 0 ? 2.2 : 0.6, side > 0 ? 0.6 : 2.2], lee * 0.2, low);
    }
    // The blade: a ridge along its top edge and a heap in the curve of its face.
    const set = clamp(b.blade, -1, 1);
    const bz = set < 0 ? mix(CAT.blade.carry, CAT.blade.down, -set) : mix(CAT.blade.carry, CAT.blade.up, set);
    this.pillow(84.5, 90, -40, 40, bz + 33, 1 + 2.6 * k, [0.6, 0.4, 3, 3], 0, low);
    if (k > 0.4) {
      const bank = (k - 0.4) / 0.6;
      // Banked against the belts, sloping away to the snow: deep on the windward side, a skirt on the lee.
      this.bank(1, -84, 72, 46, 18 + 30 * bank, 6 + 22 * bank, low, b.ground);
      this.bank(-1, -84, 72, 46, 12 + 16 * bank, 6 + 16 * bank, low, b.ground);
      // Across the back step, and a little heap against the front of the blade.
      this.pillow(-98, -78, -30, 30, this.clearance(-88, 0, 0, b.ground) - this.settle - 1.5, 6 + 16 * bank, [4, 0, 2, 2], lee * 0.4, low);
      // Icicles where the roofs drip: along each eave of the cabin and the cab, and under the fender lips.
      this.paint(ICICLE, FINISH.rime);
      const eaves: readonly (readonly [number, number, number, number, number])[] = [
        [-74, -2, 25 + 2.6, 68, 1], [-74, -2, -(25 + 1.8 + 3.4 * k), 68, -1], [4, 50, 25.5 + 2.2, 93.5, 1], [4, 50, -(25.5 + 1.4 + 2.6 * k), 93.5, -1],
        [-78, 64, 46.6, 27.4, 1], [-78, 64, -46.6, 27.4, -1],
      ];
      for (const [x0, x1, y, z, side] of eaves) {
        const n = Math.round((low ? 3 : 7) * bank + 1);
        for (let i = 0; i < n; i++) {
          const h = Math.abs(Math.sin((x0 + i * 13.7 + y * 3.1) * 12.9898) * 43758.5453) % 1;
          const x = mix(x0, x1, (i + 0.5 + (h - 0.5) * 0.6) / n);
          this.icicle(x, y + side * 0.4, z, (2.5 + 7 * h) * (0.5 + 0.5 * bank), 0.55 + 0.35 * h);
        }
      }
    }
  }

  /**
   * A pillow of snow on a flat top from (x0, y0) to (x1, y1) at height `z`, `deep` at its crown: rounded at its
   * corners and over its edges, its lip out over each edge by `over` (front, back, left, right) and curled down under
   * itself, and its crown blown `lee` of its middle (positive to the left). Shaded under the lip.
   */
  private pillow(x0: number, x1: number, y0: number, y1: number, z: number, deep: number, over: readonly [number, number, number, number], lee: number, low: boolean): void {
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    const hx = (x1 - x0) / 2;
    const hy = (y1 - y0) / 2;
    const least = Math.min(hx, hy);
    // Up the lip and over the crown: how high, how far out (a share of the lip, then in from the edge), how round.
    const layers: readonly (readonly [number, number, number])[] = low
      ? [[-0.25, 0.6, 0.3], [0.2, 1, 0.35], [0.8, -0.12, 0.5], [1, -0.55, 0.7]]
      : [[-0.32, 0.55, 0.28], [0.05, 0.98, 0.32], [0.4, 0.82, 0.38], [0.74, -0.06, 0.5], [0.92, -0.3, 0.62], [1, -0.62, 0.75]];
    const per = low ? 2 : 3;
    const n = 4 * per;
    const rings: number[][] = [];
    for (let l = 0; l < layers.length; l++) {
      const [up, out, round] = layers[l];
      const ring: number[] = [];
      const t = Math.max(0, up);
      for (let q = 0; q < 4; q++) {
        const sx = q === 0 || q === 3 ? 1 : -1;
        const sy = q < 2 ? 1 : -1;
        const gx = out > 0 ? out * over[sx > 0 ? 0 : 1] : out * least;
        const gy = out > 0 ? out * over[sy > 0 ? 2 : 3] : out * least;
        const ex = Math.max(0.3, hx + gx);
        const ey = Math.max(0.3, hy + gy);
        const r = Math.min(ex, ey) * round;
        for (let j = 0; j < per; j++) {
          const a = (q + j / (per - 1)) * Math.PI / 2;
          // A little unevenness, so it is snow and not a moulding.
          const wob = 1 + 0.05 * Math.sin(a * 5 + l * 1.7 + x0 * 0.13);
          ring.push(cx + sx * (ex - r) + Math.cos(a) * r * wob, cy + sy * (ey - r) + Math.sin(a) * r * wob + lee * deep * t * t, z + up * deep);
        }
      }
      rings.push(ring);
    }
    for (let l = 1; l < rings.length; l++) {
      const a = rings[l - 1];
      const c = rings[l];
      this.paint(l === 1 ? SNOW_SHADE : SNOW, FINISH.paint);
      for (let i = 0; i < n; i++) {
        const j = (i + 1) % n;
        this.quad(a[i * 3], a[i * 3 + 1], a[i * 3 + 2], a[j * 3], a[j * 3 + 1], a[j * 3 + 2], c[j * 3], c[j * 3 + 1], c[j * 3 + 2], c[i * 3], c[i * 3 + 1], c[i * 3 + 2]);
      }
    }
    // The crown, and under the lip back to the top it lies on.
    const top = rings[rings.length - 1];
    const ty = cy + lee * deep;
    this.paint(SNOW, FINISH.paint);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      this.tri(cx, ty, z + deep * 1.06, top[i * 3], top[i * 3 + 1], top[i * 3 + 2], top[j * 3], top[j * 3 + 1], top[j * 3 + 2]);
    }
    const lip = rings[0];
    this.paint(SNOW_SHADE, FINISH.paint);
    for (let i = 0; i < n; i++) {
      const j = (i + 1) % n;
      const ix = (x: number): number => cx + (x - cx) * 0.9;
      const iy = (y: number): number => cy + (y - cy) * 0.9;
      this.quad(lip[i * 3], lip[i * 3 + 1], lip[i * 3 + 2], lip[j * 3], lip[j * 3 + 1], lip[j * 3 + 2], ix(lip[j * 3]), iy(lip[j * 3 + 1]), z, ix(lip[i * 3]), iy(lip[i * 3 + 1]), z);
    }
  }

  /**
   * A drift banked against one side (`side` 1 the left) from `x0` to `x1`: up against the belt at `y` to `tall` and
   * rounding away over `wide` to the snow, highest in the middle and tapering to each end.
   */
  private bank(side: number, x0: number, x1: number, y: number, wide: number, tall: number, low: boolean, ground: (dx: number, dy: number) => number): void {
    const along = low ? 5 : 9;
    const across: readonly (readonly [number, number])[] = low
      ? [[0, 1], [0.45, 0.8], [1, 0]]
      : [[0, 1], [0.18, 0.97], [0.42, 0.82], [0.7, 0.45], [1, 0]];
    const at = (i: number, j: number): [number, number, number] => {
      const u = i / along;
      const taper = Math.sqrt(Math.max(0, Math.sin(Math.PI * u)));
      const wob = 1 + 0.08 * Math.sin(u * 17 + side * 2.3);
      const [w, h] = across[j];
      const x = mix(x0, x1, u);
      const out = side * (y - 1 + w * wide * (0.4 + 0.6 * taper) * wob);
      // On the snow it lies on, wherever that is under the machine as it sits on the slope.
      const floor = this.clearance(x, out, 0, ground) - this.settle - 1.5;
      return [x, out, floor + Math.max(0, tall * h * taper * wob)];
    };
    for (let i = 0; i < along; i++) {
      for (let j = 1; j < across.length; j++) {
        const a = at(i, j - 1);
        const b2 = at(i + 1, j - 1);
        const c = at(i + 1, j);
        const d = at(i, j);
        this.paint(side < 0 && j === across.length - 1 ? SNOW_SHADE : SNOW, FINISH.paint);
        this.quad(a[0], a[1], a[2], b2[0], b2[1], b2[2], c[0], c[1], c[2], d[0], d[1], d[2]);
      }
    }
  }

  /** An icicle hanging from (x, y, z): three facets tapering to a point `long` below, `thick` across at the root. */
  private icicle(x: number, y: number, z: number, long: number, thick: number): void {
    const p: number[] = [];
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + x;
      p.push(x + Math.cos(a) * thick, y + Math.sin(a) * thick);
    }
    for (let i = 0; i < 3; i++) {
      const j = (i + 1) % 3;
      this.tri(p[i * 2], p[i * 2 + 1], z, p[j * 2], p[j * 2 + 1], z, x, y, z - long);
    }
  }

  // --- the belts -------------------------------------------------------------

  /** A flat round face at `cy`, square to y and facing `face`: a rim or a cap laid over a wheel's own face. */
  private disc(cx: number, cy: number, cz: number, radius: number, sides: number, face: number): void {
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const c = ((k + 1) / sides) * Math.PI * 2;
      if (face > 0) this.tri(cx, cy, cz, cx + Math.cos(c) * radius, cy, cz + Math.sin(c) * radius, cx + Math.cos(a) * radius, cy, cz + Math.sin(a) * radius);
      else this.tri(cx, cy, cz, cx + Math.cos(a) * radius, cy, cz + Math.sin(a) * radius, cx + Math.cos(c) * radius, cy, cz + Math.sin(c) * radius);
    }
  }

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
    if (!b.low) {
      // The belt's outer edge has a thickness to it: a wall of rubber round the loop, in toward the wheels.
      const edge = y + side * half;
      this.paint(RUBBER_EDGE, FINISH.rubber);
      for (let i = 0; i < LOOP; i++) {
        const k = (i + 1) % LOOP;
        const span = this.spans[i] || 1;
        const nx = (loop[k * 2 + 1] - loop[i * 2 + 1]) / span;
        const nz = -(loop[k * 2] - loop[i * 2]) / span;
        const t = -1.6;
        this.quad(loop[i * 2], edge, loop[i * 2 + 1], loop[k * 2], edge, loop[k * 2 + 1], loop[k * 2] + nx * t, edge, loop[k * 2 + 1] + nz * t, loop[i * 2] + nx * t, edge, loop[i * 2 + 1] + nz * t);
      }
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
      // The bar's end, on the outside: its profile, so the tread reads from the side.
      const e = y + side * (half + 0.05);
      this.quad(ax, e, az, bx, e, bz, bx + ox, e, bz + oz, ax + ox, e, az + oz);
    }

    // What the belt runs on: the wheels are seen from outside, between the bars.
    const out = y + side * (half - 3.2);
    const sides = b.low ? 5 : 7;
    this.paint(STEEL_DEEP, FINISH.metal);
    this.wheel(64, out, belt + 13, 9.6, 2.4, sides, side);
    this.paint(ORANGE_DEEP, FINISH.paint);
    this.wheel(-68, out, belt + 14, 10.6, 2.4, sides, side);
    if (!b.low) {
      // The road wheels: a rubber tyre, a pressed steel rim and the hub's cap.
      this.paint(SOOT, FINISH.rubber);
      for (let i = 0; i < W.length; i++) this.wheel(W[i], out, wheels[at + i] + 7.4, 6.6, 2.2, 6, side);
      this.paint(STEEL, FINISH.metal);
      for (let i = 0; i < W.length; i++) this.disc(W[i], out + side * 2.45, wheels[at + i] + 7.4, 4.8, 6, side);
      this.paint(INK, FINISH.metal);
      for (let i = 0; i < W.length; i++) this.disc(W[i], out + side * 2.6, wheels[at + i] + 7.4, 1.9, 5, side);
      // Each wheel's damper, from its hub up to the frame: the suspension the belt rides on.
      const arm = out + side * 2.9;
      this.paint(ORANGE_DEEP, FINISH.paint);
      for (let i = 0; i < W.length; i++) {
        const hub = wheels[at + i] + 7.4;
        this.tube([W[i] + 1.6, arm, hub + 1.2, W[i] + 5.4, arm, hub + 5.2, W[i] + 8.6, arm, belt + 19.2], [1.2, 1.1, 0.55], 3);
      }
      // Two return rollers under the top run, carrying it clear of the wheels.
      this.paint(STEEL_DEEP, FINISH.metal);
      for (const x of [-18, 32]) this.disc(x, out + side * 2.2, belt + 20.6, 3.1, 6, side);
      // The drive sprocket at the back: teeth round its rim into the belt.
      this.paint(STEEL, FINISH.metal);
      const face = out + side * 2.5;
      for (let k = 0; k < 9; k++) {
        const a = (k / 9) * Math.PI * 2 + travel / 12;
        const c = Math.cos(a);
        const s2 = Math.sin(a);
        const w = 1.5;
        const cx = -68;
        const cz = belt + 14;
        this.quad(cx + c * 8.8 - s2 * w, face, cz + s2 * 8.8 + c * w, cx + c * 8.8 + s2 * w, face, cz + s2 * 8.8 - c * w, cx + c * 11.6 + s2 * w * 0.6, face, cz + s2 * 11.6 - c * w * 0.6, cx + c * 11.6 - s2 * w * 0.6, face, cz + s2 * 11.6 + c * w * 0.6);
      }
      this.paint(SOOT, FINISH.metal);
      this.disc(-68, out + side * 2.7, belt + 14, 4.2, 6, side);
      this.paint(INK, FINISH.metal);
      this.disc(64, out + side * 2.7, belt + 13, 3.4, 6, side);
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
      if (!b.low && b.view !== 'cabin') {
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
      // Hazard chevrons on the back of it, where the driver sees them; scraped bright along its cutting edge, and
      // rust come through where the paint is worn off its wings.
      this.paint(AMBER, FINISH.paint);
      this.quad(-1.62, -25, 7, -1.62, 25, 7, -1.62, 25, 19, -1.62, -25, 19);
      this.paint(INK, FINISH.paint);
      for (let y = -27; y < 25; y += 9) {
        const ya = clamp(y, -25, 25);
        const yb = clamp(y + 4, -25, 25);
        const yc = clamp(y + 9.5, -25, 25);
        const yd = clamp(y + 5.5, -25, 25);
        this.quad(-1.7, ya, 7, -1.7, yb, 7, -1.7, yc, 19, -1.7, yd, 19);
      }
      this.paint(SCUFF, FINISH.metal);
      this.quad(6.05, -30, 0.2, 6.05, 30, 0.2, 5.1, 30, 2.6, 5.1, -30, 2.6);
      this.paint(RUST, FINISH.paint);
      for (const side of [1, -1]) {
        this.quad(8.3, side * 34, 31.2, 8.3, side * 40, 31.6, 8.3, side * 40, 33.4, 8.3, side * 34, 33);
        this.quad(2.7, side * 22, 14, 2.7, side * 25, 13.6, 2.7, side * 25, 18, 2.7, side * 22, 18.6);
      }
    }
    if (!b.low) {
      for (const side of [1, -1]) this.box(-1.5, side * 12 - 2, 21, 2.2, side * 12 + 2, 29);
    }
    // The marker lamps on the blade's wings: lit in the blade lamp's colour, so whoever is out on the snow sees which
    // way it is, and flashing with it while it moves.
    const lamp = b.bladeLamp ?? 0;
    this.paint(lamp === 0 ? STEEL_DEEP : lamp === 1 ? BLADE_UP : BLADE_DOWN, lamp === 0 ? FINISH.plastic : FINISH.lamp);
    for (const side of [1, -1]) this.box(6.4, side * 44 - 2, 33, 9.6, side * 44 + 2, 36);
    this.mark(this.marks.blade, 7, 0, 0);
    this.pop();
  }

  /** The cab: its panels, pillars and roof, the lamps, the beacon, the door, and what is inside it. */
  private cab(b: SnowcatBuild): void {
    const inside = b.view === 'cab';
    const shell = inside || b.view === 'cabin' ? TRIM : ORANGE;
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
    if (b.view === 'cabin') {
      // From the back: a window slid open in the bulkhead, the Lead's back and the windscreen through it.
      this.quad(2, -wide(30), 30, 2, wide(30), 30, 2, wide(44), 44, 2, -wide(44), 44);
      this.quad(2, -wide(67), 67, 2, wide(67), 67, 2, wide(72), 72, 2, -wide(72), 72);
      for (const side of [1, -1]) this.quad(2, side * 16, 44, 2, side * wide(44), 44, 2, side * wide(67), 67, 2, side * 16, 67);
    } else this.quad(2, -wide(30), 30, 2, wide(30), 30, 2, wide(72), 72, 2, -wide(72), 72);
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
    // From the driver's seat, the instrument panel in full (see `instruments`). From anywhere else, through the glass
    // or the bulkhead, a strip along the cowl under the windscreen: dials lit amber and a row of tell-tales either
    // side, and the radio between them.
    if (inside) this.instruments(b);
    else this.instrumentStrip(b);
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
      if (b.view === 'cabin') {
        // Seen from the back through the bulkhead: the seat's frame, and the Lead's back in it.
        this.paint(STEEL, FINISH.metal);
        for (const side of [1, -1]) this.tube([6.2, side * 8.4, 52, 6.2, side * 8.4, 74], [0.7, 0.7], 4);
        this.tube([6.2, -8.4, 74, 6.2, 8.4, 74], [0.7, 0.7], 4);
      } else {
        this.box(4, -9, 52, 8.4, 9, 75);
        if (!b.low) this.box(4.6, -4.6, 75, 7.8, 4.6, 82);
      }
      this.paint(TRIM, FINISH.plastic);
      this.box(9, -5, 30.4, 19, 5, 45);
    }
  }

  /** The instrument strip as it is seen from outside the cab or from the back: simple faces, a lamp each. */
  private instrumentStrip(b: SnowcatBuild): void {
    this.paint(TRIM, FINISH.plastic);
    for (const side of [1, -1]) this.box(53.6, side * 7.5, 56.6, 56.8, side * 21.5, 62.8);
    this.box(53.6, -7.5, 56.6, 56.8, 7.5, 60.8);
    const lit = !!b.lights;
    const face = (y0: number, y1: number, z0: number, z1: number, colour: RGB): void => {
      this.paint(lit ? colour : STEEL_DEEP, lit ? FINISH.lamp : FINISH.plastic);
      this.quad(53.5, y0, z0, 53.5, y1, z0, 53.5, y1, z1, 53.5, y0, z1);
    };
    for (const side of [1, -1]) {
      // Two dials, each with its needle across it. On the left the speedometer and the rev counter, working: each
      // needle swings from its stop low on the left, over the top, to low on the right as the driver sees it.
      for (const [k, turn] of [[0, 0.5], [1, -0.4]] as const) {
        const y = side * (10.2 + k * 4.6);
        face(y - 1.6, y + 1.6, 58.6, 61.8, DIAL);
        this.paint(INK, FINISH.rubber);
        if (side > 0) {
          const share = clamp((k === 0 ? b.gauge : b.rev) ?? 0, 0, 1);
          const a = -2.1 + 4.2 * share;
          const ty = y - Math.sin(a) * 1.4;
          const tz = 60.2 + Math.cos(a) * 1.4;
          const ny = Math.cos(a) * 0.2;
          const nz = Math.sin(a) * 0.2;
          this.quad(53.4, y - ny, 60.2 - nz, 53.4, y + ny, 60.2 + nz, 53.4, ty + ny * 0.5, tz + nz * 0.5, 53.4, ty - ny * 0.5, tz - nz * 0.5);
        } else this.quad(53.4, y - 0.22, 59, 53.4, y + 0.22, 59, 53.4, y + 0.22 + turn * side, 61.4, 53.4, y - 0.22 + turn * side, 61.4);
      }
      // Tell-tales, one over the other at the end of the strip.
      const tells: readonly RGB[] = side > 0 ? [TELL_GREEN, DIAL, TELL_BLUE] : [TELL_GREEN, TAIL_LIT, DIAL];
      for (let i = 0; i < tells.length; i++) face(side * 19 - 0.7, side * 19 + 0.7, 58.4 + i * 1.3, 59.3 + i * 1.3, tells[i]);
    }
    // The radio: its display, and a knob either side of it.
    face(-4.4, 4.4, 58.2, 59.9, RADIO_GLOW);
    // The blade lamp, on top of the radio's housing where the driver cannot miss it: green up, amber down, and
    // flashing while the rams are moving it.
    const lamp = b.bladeLamp ?? 0;
    this.paint(lamp === 0 ? STEEL_DEEP : lamp === 1 ? BLADE_UP : BLADE_DOWN, lamp === 0 ? FINISH.plastic : FINISH.lamp);
    this.box(53.4, -2.8, 60.8, 55.4, 2.8, 62.6);
    this.paint(STEEL, FINISH.plastic);
    this.box(53, -6.6, 58.4, 53.6, -5.4, 59.6);
    this.box(53, 5.4, 58.4, 53.6, 6.6, 59.6);
  }

  /**
   * The instrument panel as the driver sees it. Over the cowl on the left a hooded binnacle with the two working
   * dials, the speedometer and the rev counter, each a round black face in a steel bezel with its scale lit amber, a
   * red band at the top of the revs and a lit needle; a row of warning lamps under them. On the right three small
   * dials (fuel, coolant, oil), the blade's angle on a lit bar and the hour meter. In the middle the radio, its
   * display and its knobs and preset buttons, the hand mic hung off it on its coiled lead, and the blade lamp on top.
   * Across the cowl's face below, a row of toggle switches each with its lamp; on top of it by the glass, the
   * inclinometer, its ball rolling with the machine.
   */
  private instruments(b: SnowcatBuild): void {
    // Set down below the glass's lower edge, so all of the windscreen stays the driver's to look through.
    this.push();
    this.translate(0, 0, -2.6);
    this.gauges(b);
    this.pop();
  }

  private gauges(b: SnowcatBuild): void {
    const lit = !!b.lights;
    const X = 53.5;
    const face = (y0: number, y1: number, z0: number, z1: number, colour: RGB, x = X): void => {
      this.paint(lit ? colour : STEEL_DEEP, lit ? FINISH.lamp : FINISH.plastic);
      this.quad(x, y0, z0, x, y1, z0, x, y1, z1, x, y0, z1);
    };
    // A round dial facing the driver: bezel, black face, the scale's ticks round its arc, a needle at `share`.
    const dial = (y: number, z: number, r: number, share: number, ticks: number, red: boolean): void => {
      const sides = b.low ? 10 : 14;
      const at = (a: number, rr: number, x = X): [number, number, number] => [x, y + Math.cos(a) * rr, z + Math.sin(a) * rr];
      this.paint(CHROME_DIM, FINISH.metal);
      for (let i = 0; i < sides; i++) {
        const a0 = (i / sides) * Math.PI * 2;
        const a1 = ((i + 1) / sides) * Math.PI * 2;
        const [, ya, za] = at(a0, r * 1.18, X + 0.25);
        const [, yb, zb] = at(a1, r * 1.18, X + 0.25);
        const [, yc, zc] = at(a1, r, X + 0.05);
        const [, yd, zd] = at(a0, r, X + 0.05);
        this.quad(X + 0.25, ya, za, X + 0.25, yb, zb, X + 0.05, yc, zc, X + 0.05, yd, zd);
      }
      this.paint(DIAL_FACE, FINISH.plastic);
      for (let i = 0; i < sides; i++) {
        const [, ya, za] = at((i / sides) * Math.PI * 2, r, X + 0.08);
        const [, yb, zb] = at(((i + 1) / sides) * Math.PI * 2, r, X + 0.08);
        this.tri(X + 0.08, y, z, X + 0.08, ya, za, X + 0.08, yb, zb);
      }
      // The scale runs from low on the left, over the top, to low on the right as the driver sees it: +y is his left.
      const angle = (t: number): number => Math.PI / 2 - 2.1 + 4.2 * t;
      for (let i = 0; i <= ticks; i++) {
        const t = i / ticks;
        const a = angle(t);
        const hot = red && t > 0.8;
        this.paint(lit ? (hot ? TAIL_LIT : DIAL) : STEEL, lit ? FINISH.lamp : FINISH.plastic);
        const long = i % 2 === 0 ? 0.3 : 0.18;
        const [, y0, z0] = at(a, r * (0.92 - long));
        const [, y1, z1] = at(a, r * 0.92);
        const w = 0.08 * r;
        this.quad(X, y0 - Math.sin(a) * w, z0 + Math.cos(a) * w, X, y1 - Math.sin(a) * w, z1 + Math.cos(a) * w, X, y1 + Math.sin(a) * w, z1 - Math.cos(a) * w, X, y0 + Math.sin(a) * w, z0 - Math.cos(a) * w);
      }
      const a = angle(clamp(share, 0, 1));
      const [, ty, tz] = at(a, r * 0.86, X - 0.1);
      const [, sy, sz] = at(a + Math.PI, r * 0.18, X - 0.1);
      const w = 0.09 * r;
      this.paint(lit ? NEEDLE : STEEL, lit ? FINISH.lamp : FINISH.plastic);
      this.quad(X - 0.1, sy - Math.sin(a) * w, sz + Math.cos(a) * w, X - 0.1, sy + Math.sin(a) * w, sz - Math.cos(a) * w, X - 0.1, ty, tz, X - 0.1, ty, tz);
      this.paint(CHROME_DIM, FINISH.metal);
      this.box(X - 0.4, y - r * 0.12, z - r * 0.12, X - 0.1, y + r * 0.12, z + r * 0.12);
    };

    // The binnacle on the left: its housing, a hood over it, the two working dials, and a row of lamps under them.
    this.paint(TRIM, FINISH.plastic);
    this.box(53.6, 7.2, 56.4, 57, 21.8, 64.4);
    this.paint(CHARCOAL, FINISH.plastic);
    this.quad(52.2, 7.2, 64.9, 52.2, 21.8, 64.9, 57, 21.8, 64.4, 57, 7.2, 64.4);
    for (const y of [7.2, 21.8]) this.quad(52.2, y, 64.9, 57, y, 64.4, 57, y, 62.4, 53.6, y, 62.4);
    dial(17.7, 60.9, 2.75, b.gauge ?? 0, 12, false);
    dial(11.4, 60.9, 2.75, b.rev ?? 0, 10, true);
    const warn: readonly RGB[] = [TELL_GREEN, TELL_BLUE, DIAL, TAIL_LIT, TELL_GREEN, DIAL];
    for (let i = 0; i < warn.length; i++) {
      const y = 19.8 - i * 2.2;
      const on = i === 0 ? lit : i === 1 ? !!b.beacon : i === 2 ? (b.bladeLamp ?? 0) === 2 : i === 4;
      this.paint(on && lit ? warn[i] : STEEL_DEEP, on && lit ? FINISH.lamp : FINISH.plastic);
      this.quad(X, y - 0.7, 57.2, X, y + 0.7, 57.2, X, y + 0.7, 57.9, X, y - 0.7, 57.9);
    }

    // On the right: fuel, coolant and oil, the blade's angle and the hour meter.
    this.paint(TRIM, FINISH.plastic);
    this.box(53.6, -21.8, 56.4, 57, -7.2, 63.4);
    this.paint(CHARCOAL, FINISH.plastic);
    this.quad(52.6, -21.8, 63.8, 52.6, -7.2, 63.8, 57, -7.2, 63.4, 57, -21.8, 63.4);
    dial(-10.2, 61.3, 1.55, 0.68, 4, false);
    dial(-14.2, 61.3, 1.55, 0.46, 4, true);
    dial(-18.2, 61.3, 1.55, 0.55, 4, false);
    // The blade bar: lit from the bottom up as far as the blade is raised.
    const raised = clamp(((b.blade ?? 0) + 1) / 2, 0, 1);
    face(-21.2, -20.0, 57.2, 59.6, STEEL_DEEP);
    face(-21.0, -20.2, 57.3, 57.3 + 2.2 * Math.max(0.1, raised), raised > 0.5 ? BLADE_UP : BLADE_DOWN, X - 0.05);
    face(-18.6, -9.6, 57.3, 58.7, SCREEN_DIM);
    this.paint(INK, FINISH.plastic);
    for (let i = 0; i < 5; i++) this.quad(X - 0.05, -17.8 + i * 1.6, 57.6, X - 0.05, -16.9 + i * 1.6, 57.6, X - 0.05, -16.9 + i * 1.6, 58.4, X - 0.05, -17.8 + i * 1.6, 58.4);

    // The radio in the middle: the head unit, its display with a station's name on it, two knobs and the presets.
    this.paint(TRIM, FINISH.plastic);
    this.box(53.6, -7.2, 56.4, 57, 7.2, 61);
    face(-4.6, 4.6, 58.4, 60.2, RADIO_GLOW);
    this.paint(lit ? RADIO_INK : INK, FINISH.plastic);
    for (let i = 0; i < 7; i++) this.quad(X - 0.05, 3.6 - i * 1.1, 58.9, X - 0.05, 2.9 - i * 1.1, 58.9, X - 0.05, 2.9 - i * 1.1, 59.7, X - 0.05, 3.6 - i * 1.1, 59.7);
    this.paint(CHROME_DIM, FINISH.metal);
    for (const y of [-5.9, 5.9]) this.box(52.6, y - 0.8, 58.5, 53.6, y + 0.8, 60.1);
    this.paint(STEEL, FINISH.plastic);
    for (let i = 0; i < 6; i++) this.box(53.1, -4.4 + i * 1.5, 57, 53.6, -3.4 + i * 1.5, 57.8);
    // The blade lamp, on top of the radio's housing where the driver cannot miss it: green up, amber down, and
    // flashing while the rams are moving it.
    const lamp = b.bladeLamp ?? 0;
    this.paint(lamp === 0 ? STEEL_DEEP : lamp === 1 ? BLADE_UP : BLADE_DOWN, lamp === 0 ? FINISH.plastic : FINISH.lamp);
    this.box(53.4, -2.8, 61, 55.4, 2.8, 62.8);
    // The hand mic on its hook at the radio's left, its coiled lead looping down to it.
    this.paint(INK, FINISH.rubber);
    this.box(52.4, 7.6, 55.2, 53.4, 9.6, 58.4);
    this.tube([53, 8.6, 55.2, 52.4, 8.2, 53.8, 53.2, 7.4, 52.6, 52.4, 6.6, 51.4, 53.2, 5.8, 50.2, 53.6, 5, 49.6], [0.3, 0.3, 0.3, 0.3, 0.3, 0.3], 3);

    // The switch row along the cowl's face: a toggle and its lamp each, the lights, beacon and wipers among them on.
    for (let i = 0; i < 8; i++) {
      const y = (i < 4 ? 20 : -6.4) - (i % 4) * 4.2;
      const on = lit && (i === 0 || (i === 1 && !!b.beacon) || i === 2 || i === 5);
      this.paint(STEEL_DEEP, FINISH.plastic);
      this.box(45.6, y - 1.2, 53.4, 46.1, y + 1.2, 55.4);
      this.paint(CHROME_DIM, FINISH.metal);
      this.tube([45.6, y, 54.4, 44.6, y, on ? 55.6 : 53.2], [0.28, 0.22], 3);
      this.paint(on ? TELL_GREEN : STEEL_DEEP, on ? FINISH.lamp : FINISH.plastic);
      this.box(45.5, y - 0.45, 55.8, 45.8, y + 0.45, 56.3);
    }

    // The inclinometer on top of the cowl by the glass: a curved tube with its ball, rolled the way the machine is.
    const cx = 59.4;
    const cy = -1;
    const cz = 57.2;
    this.paint(CHARCOAL, FINISH.plastic);
    this.box(cx - 0.6, cy - 3.6, cz - 1.4, cx + 0.6, cy + 3.6, cz - 0.8);
    this.paint(GLASS_TUBE, FINISH.metal);
    const arc: number[] = [];
    for (let i = 0; i <= 6; i++) {
      const a = -0.9 + (1.8 * i) / 6;
      arc.push(cx, cy + Math.sin(a) * 3.4, cz + 2.2 - Math.cos(a) * 3.4 + 1.2);
    }
    this.tube(arc, arc.filter((_, i) => i % 3 === 0).map(() => 0.42), 4);
    const tilt = clamp((b.roll ?? 0) * 3, -0.85, 0.85);
    this.paint(lit ? DIAL : INK, lit ? FINISH.lamp : FINISH.plastic);
    const by = cy + Math.sin(tilt) * 3.4;
    const bz = cz + 2.2 - Math.cos(tilt) * 3.4 + 1.2;
    this.box(cx - 0.3, by - 0.32, bz - 0.32, cx + 0.3, by + 0.32, bz + 0.32);
    this.cabClutter(b);
  }

  /**
   * What a working cab gathers: the turbo's lamp by the revs, lit while it is in; a breaker panel under the switches;
   * a GPS on its arm off the binnacle with the map lit; the run sheet on a clipboard and a scraper on the cowl; a
   * thermos in the holder by the sticks; scuffs worn pale into the cowl's top; and the grab handle on the pillar with
   * a pine air freshener hanging off it, swinging with the machine.
   */
  private cabClutter(b: SnowcatBuild): void {
    const lit = !!b.lights;
    const X = 53.5;
    // The turbo lamp, at the top of the binnacle beside the rev counter.
    this.paint(b.turbo ? TAIL_LIT : STEEL_DEEP, b.turbo ? FINISH.lamp : FINISH.plastic);
    this.quad(X - 0.06, 7.6, 63, X - 0.06, 9.4, 63, X - 0.06, 9.4, 64.1, X - 0.06, 7.6, 64.1);
    // The breaker panel: a row of white buttons under the switches on the right.
    this.paint(TRIM, FINISH.plastic);
    this.box(45.4, -21, 49.6, 46, -5, 52.4);
    this.paint(CREAM, FINISH.plastic);
    for (let i = 0; i < 8; i++) this.box(45.1, -20 + i * 1.9, 50.4, 45.4, -19 + i * 1.9, 51.4);
    // The GPS on its arm, off the left of the binnacle, its map lit green and blue.
    this.paint(INK, FINISH.metal);
    this.tube([55, 22, 60, 54, 24.6, 62], [0.4, 0.4], 3);
    this.paint(TRIM, FINISH.plastic);
    this.box(53.4, 23.6, 59.8, 54.4, 29.2, 64.6);
    this.paint(lit ? TELL_GREEN : STEEL_DEEP, lit ? FINISH.lamp : FINISH.plastic);
    this.quad(53.3, 24.2, 60.4, 53.3, 28.6, 60.4, 53.3, 28.6, 64, 53.3, 24.2, 64);
    if (lit) {
      this.paint(TELL_BLUE, FINISH.lamp);
      this.quad(53.25, 26.6, 60.4, 53.25, 27.4, 60.4, 53.25, 25.4, 64, 53.25, 24.6, 64);
      this.paint(DIAL, FINISH.lamp);
      this.box(53.1, 26, 61.9, 53.25, 26.7, 62.6);
    }
    // The run sheet on its clipboard, lying on the cowl's top on the right, and an ice scraper beside it.
    this.paint(STEEL_DEEP, FINISH.plastic);
    this.quad(48, -21, 57.5, 55, -21, 57.0, 55, -13, 57.0, 48, -13, 57.5);
    this.paint(PAPER, FINISH.cloth);
    this.quad(48.6, -20.4, 57.6, 54.4, -20.4, 57.15, 54.4, -13.6, 57.15, 48.6, -13.6, 57.6);
    this.paint(INK, FINISH.cloth);
    for (let i = 0; i < 5; i++) this.quad(49.6 + i * 0.9, -19.6, 57.68, 50, -19.6 + 0, 57.66, 50 + i * 0.9 - 0.4, -15, 57.4, 49.6 + i * 0.9 - 0.4, -15, 57.42);
    this.paint(CHROME_DIM, FINISH.metal);
    this.box(54.2, -18.4, 57, 55.4, -15.6, 57.8);
    this.paint(TELL_BLUE, FINISH.plastic);
    this.box(48, -6, 57.5, 51, 4, 58.1);
    // Worn pale in the cowl's top where hands and gloves have gone for years.
    this.paint(SCUFF, FINISH.plastic);
    this.quad(46.6, 2, 57.45, 50.4, 2, 57.25, 50.4, 6, 57.25, 46.6, 6, 57.45);
    // The thermos in its holder beside the left stick.
    this.paint(CHARCOAL, FINISH.plastic);
    this.box(22, 12.2, 44, 27, 17.2, 50);
    this.paint(RED, FINISH.metal);
    this.drum(24.5, 14.7, 50, 58.5, 1.9, 8, () => this.paint(RED, FINISH.metal));
    this.paint(STEEL, FINISH.metal);
    this.drum(24.5, 14.7, 58.5, 60.4, 1.6, 8, () => this.paint(STEEL, FINISH.metal));
    // The grab handle on the left pillar, and the mirror at the top of the glass with its air freshener.
    this.paint(INK, FINISH.rubber);
    this.tube([55.6, 26.6, 62, 54.2, 25.6, 66, 52.6, 25, 72], [0.5, 0.5, 0.5], 4);
    // A pine air freshener hung off the handle's top, out of the glass, swinging with the machine.
    const swing = clamp((b.roll ?? 0) * 4 + (b.sway ?? 0) * 0.3, -0.7, 0.7);
    const ty = 25 + Math.sin(swing) * 4;
    const tz = 72 - Math.cos(swing) * 4;
    this.paint(INK, FINISH.cloth);
    this.tube([52.6, 25, 72, 52.6, ty, tz], [0.1, 0.1], 3);
    this.paint(PINE, FINISH.cloth);
    this.tri(52.4, ty, tz, 52.4, ty - 1.3, tz - 3.4, 52.4, ty + 1.3, tz - 3.4);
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
    if (!cab) {
      if (b.view === 'cab' && (b.frost ?? 0) > 0.02) this.frost(b);
      return;
    }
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

  /**
   * Ice on the windscreen as the driver sees it, thickening with `frost`: a crust along the frame and up under the
   * roof, and out of it the feathered fronds ice grows across cold glass, a stem with its barbs off either side and
   * twigs off those, longer the harder the night. Nothing grows in the two fans the wipers sweep: the ice stops at
   * their edge.
   */
  private frost(b: SnowcatBuild): void {
    const k = clamp(b.frost ?? 0, 0, 1);
    const wide = (z: number): number => (z <= 56 ? 28 : mix(28, 24, (z - 56) / 34));
    const z0 = 56.4;
    const z1 = 89.6;
    // A point on the glass from across it (y) and up it (z), set just inside it.
    const on = (y: number, z: number): [number, number, number] => [mix(63, 51, (z - 56) / 34) + 0.35, y, z];
    const inGlass = (y: number, z: number): boolean => z > z0 && z < z1 && Math.abs(y) < wide(z) * 0.985;
    const clear = (y: number, z: number): boolean => inGlass(y, z) && !wiperSwept(y, z);
    const hash = (n: number): number => ((Math.imul(n * 2654435761 + 1013904223, 2246822519) >>> 0) % 10007) / 10007;

    // The crust: along the frame and under the roof, a band that widens as the ice builds.
    this.paint(FROST_THICK, FINISH.rime);
    const band = 1.2 + 3.4 * k;
    const rows = b.low ? 5 : 9;
    for (let j = 0; j < rows; j++) {
      const za = mix(z0, z1, j / rows);
      const zb = mix(z0, z1, (j + 1) / rows);
      for (const side of [-1, 1]) {
        // Ragged, but one edge: each row's inner edge meets the next one's.
        const ragged = (n: number): number => band * (0.6 + 0.8 * hash(n * 7 + (side > 0 ? 3 : 0)));
        const [xa] = on(0, za);
        const [xb] = on(0, zb);
        const ya = side * wide(za) * 0.985;
        const yb = side * wide(zb) * 0.985;
        this.quad(xa, ya, za, xb, yb, zb, xb, yb - side * ragged(j + 1), zb, xa, ya - side * ragged(j), za);
      }
    }
    const cols = b.low ? 10 : 18;
    for (let i = 0; i < cols; i++) {
      const ya = mix(-wide(z1), wide(z1), i / cols) * 0.985;
      const yb = mix(-wide(z1), wide(z1), (i + 1) / cols) * 0.985;
      const drop = (n: number): number => band * (0.7 + 0.9 * hash(n * 13 + 5));
      const [xt] = on(0, z1);
      const da = drop(i);
      const db = drop(i + 1);
      this.quad(xt, ya, z1, xt, yb, z1, on(0, z1 - db)[0], yb, z1 - db, on(0, z1 - da)[0], ya, z1 - da);
    }

    // The fronds. A needle is one thin triangle from `a` to `b`, `w` wide at its root.
    const needle = (ay: number, az: number, by: number, bz: number, w: number): boolean => {
      if (!clear(by, bz) || !clear((ay + by) / 2, (az + bz) / 2)) return false;
      const len = Math.hypot(by - ay, bz - az) || 1;
      const ny = (-(bz - az) / len) * w * 0.5;
      const nz = ((by - ay) / len) * w * 0.5;
      const [xa] = on(ay, az);
      const [xb] = on(by, bz);
      this.tri(xa, ay - ny, az - nz, xa, ay + ny, az + nz, xb, by, bz);
      return true;
    };
    // More of them as the night goes on, as well as longer.
    const fronds = Math.ceil((b.low ? 14 : 30) * (0.3 + 0.7 * k));
    const steps = b.low ? 3 : 4;
    for (let f = 0; f < fronds; f++) {
      const r = hash(f * 31 + 7);
      // Where it roots: up either side of the frame, along under the roof, or in a bottom corner.
      let y: number;
      let z: number;
      let dir: number;
      if (f % 3 === 0) {
        z = mix(z0 + 2, z1 - 2, r);
        y = -wide(z) * 0.985 + band * 0.6;
        dir = mix(-0.7, 0.7, hash(f * 5 + 1));
      } else if (f % 3 === 1) {
        z = mix(z0 + 2, z1 - 2, r);
        y = wide(z) * 0.985 - band * 0.6;
        dir = Math.PI + mix(-0.7, 0.7, hash(f * 5 + 1));
      } else {
        z = z1 - band * 0.6;
        y = mix(-wide(z1), wide(z1), r) * 0.9;
        dir = -Math.PI / 2 + mix(-0.8, 0.8, hash(f * 5 + 1));
      }
      const length = (3 + 7 * hash(f * 11 + 3)) * (0.35 + 0.65 * k);
      const seg = length / steps;
      this.paint(f % 4 === 0 ? FROST_THICK : FROST, FINISH.rime);
      for (let s = 0; s < steps; s++) {
        const bend = (hash(f * 17 + s) - 0.5) * 0.5;
        dir += bend;
        const ny = y + Math.cos(dir) * seg;
        const nz = z + Math.sin(dir) * seg;
        if (!needle(y, z, ny, nz, 0.55 * (1 - s / (steps + 1)))) break;
        // Barbs off either side at each joint, shorter toward the tip, and a twig off each barb.
        const barb = seg * (1.15 - s * 0.22);
        for (const side of [-1, 1]) {
          const a = dir + side * 1.0;
          const by = ny + Math.cos(a) * barb;
          const bz = nz + Math.sin(a) * barb;
          if (needle(ny, nz, by, bz, 0.32) && !b.low) {
            const t = a - side * 0.55;
            needle(by, bz, by + Math.cos(t) * barb * 0.45, bz + Math.sin(t) * barb * 0.45, 0.2);
          }
        }
        y = ny;
        z = nz;
      }
    }
  }

  // --- the back, for a scene in it -------------------------------------------

  /**
   * The rear cabin as its own people see it: a bench down each side, the dome lamp, the packs, and whoever is in it.
   * Going up in the night Tomas sits geared up for the storm with Moxie lying at his boots, head up, watching the
   * Lead; the morning after, the lift crew who came out of the snow sleep under their blankets, and so do the two of them.
   */
  private cabin(b: SnowcatBuild): void {
    const c = b.cabin;
    if (!c) return;
    for (const side of [1, -1]) {
      this.paint(SEAT, FINISH.cloth);
      this.box(-70, side * 14, 30.2, -4, side * 23.6, 39.6);
      this.paint(TRIM, FINISH.plastic);
      this.box(-70, side * 23, 39.6, -4, side * 24.6, 60);
    }
    this.paint(LAMP_LIT, FINISH.lamp);
    this.box(-46, -5, 66.6, -30, 5, 67.6);
    // Tomas's pack on the bench beside him, the shovel's handle out of it, and the probe.
    this.paint(BAG, FINISH.cloth);
    this.box(-50, -22.6, 39.6, -40, -15, 52);
    this.paint(STEEL, FINISH.metal);
    this.tube([-45, -18.6, 50, -45.6, -18.2, 61], [0.7, 0.7], 4);
    this.paint(AMBER, FINISH.paint);
    this.tube([-42.4, -16, 50, -41.4, -15.4, 63], [0.4, 0.4], 3);
    if (c.figures) {
      // The people are the scene's own figures; their blankets are the machine's, over each sleeper's lap and shoulders.
      const { seats } = cabinCast(c, b.sway);
      let n = 0;
      for (const seat of seats) if (seat.who === 'crew') this.blanket(b, seat.hips.x, seat.hips.y > 0 ? 1 : -1, BLANKETS[n++ % BLANKETS.length]);
      return;
    }
    const awake = 1 - clamp(c.tomas, 0, 1);
    // Tomas: on the right-hand bench, his right hand down on Moxie's back while she is awake.
    this.passenger(b, -30, -1, TOMAS, c.tomas, null, true, 1, awake > 0.5 ? [13, -12, -1] : null);
    // The crew: three along the left bench and one at the back of the right.
    const seats: readonly (readonly [number, number])[] = [[-21, 1], [-38, 1], [-55, 1], [-55, -1]];
    for (let i = 0; i < Math.min(c.crew.length, seats.length); i++) {
      const k = c.crew[i];
      const o: Outfit = { shell: CREW_JACKETS[k % CREW_JACKETS.length], dark: CREW_JACKETS[(k + 2) % CREW_JACKETS.length], pants: rgb('#2c3a55'), helmet: CREW_HATS[k % CREW_HATS.length], lens: CREW_SKIN[k % CREW_SKIN.length], trim: CREW_HATS[(k + 1) % CREW_HATS.length], skin: CREW_SKIN[k % CREW_SKIN.length] };
      this.passenger(b, seats[i][0], seats[i][1], o, 1, BLANKETS[i % BLANKETS.length], false, i % 2 ? 1 : -1, null);
    }
    this.dog(b, -21, -2.4, 0.18, c.moxie);
  }

  /**
   * A blanket round someone asleep on a bench (`side` 1 the left), drawn for the scene's own figure of them: over the
   * shoulders and down the back, and a fold over the lap and the knees, with its edge turned back.
   */
  private blanket(b: SnowcatBuild, x: number, side: number, wrap: RGB): void {
    const sides = b.low ? 6 : 9;
    const s = CABIN_FIGURE.size;
    this.push();
    // Facing across the cabin: +x the way they face, the wall behind them, the floor at z 0.
    this.translate(x, side * CABIN_BENCH.back, CABIN_FIGURE.floor);
    this.rotZ(-side * Math.PI / 2);
    this.paint(wrap, FINISH.cloth);
    // Round the shoulders: from the seat up the back to the nape, set back so the jacket shows at the front, and a
    // lighter stripe woven across it near the hem.
    const light: RGB = [Math.min(1, wrap[0] * 1.3 + 0.08), Math.min(1, wrap[1] * 1.3 + 0.08), Math.min(1, wrap[2] * 1.3 + 0.08)];
    const shawl: readonly (readonly [number, number, number, number, RGB])[] = [
      [-3, 13.4 * s, 7 * s, 4.6 * s, wrap], [-2.8, 16 * s, 7.2 * s, 4.7 * s, wrap], [-2.7, 17.4 * s, 7.3 * s, 4.8 * s, light], [-2.4, 19.4 * s, 7.4 * s, 4.9 * s, wrap],
      [-1.8, 26.4 * s, 7.8 * s, 5 * s, wrap], [-1, 30.6 * s, 7 * s, 4.2 * s, wrap], [-0.6, 32.6 * s, 3.6 * s, 3 * s, wrap],
    ];
    for (let i = 0; i < shawl.length; i++) {
      const [cx, z, hw, hd] = shawl[i];
      this.ring(i % 2 ? this.ringB : this.ringA, cx, 0, z, 0, hw, 0, hd, 0, 0);
      if (i > 0) {
        this.paint(shawl[i][4] === light || shawl[i - 1][4] === light ? light : wrap, FINISH.cloth);
        this.skin(i % 2 ? this.ringA : this.ringB, i % 2 ? this.ringB : this.ringA, sides);
      }
    }
    this.paint(wrap, FINISH.cloth);
    // Over the lap to the knees and hanging down the shins, its turned-back edge a shade lighter.
    this.box(-1.5 * s, -7.8 * s, 14.4 * s, 11.6 * s, 7.8 * s, 18.4 * s);
    this.box(9.6 * s, -7.9 * s, 6 * s, 12.2 * s, 7.9 * s, 18.2 * s);
    this.paint([Math.min(1, wrap[0] * 1.25), Math.min(1, wrap[1] * 1.25), Math.min(1, wrap[2] * 1.25)], FINISH.cloth);
    this.box(10.8 * s, -8.1 * s, 5.2 * s, 12.6 * s, 8.1 * s, 7.2 * s);
    this.pop();
  }

  /**
   * Someone sitting on a bench in the back, facing across it: `x` along the machine, `side` the bench (1 the left),
   * `sleep` 0 sitting up to 1 asleep against the wall, wrapped in `wrap` if they have a blanket, `gear` the storm kit
   * (goggles down, a lamp on the helmet, the radio on the chest), and a hand out to `reach` in their own frame.
   */
  private passenger(b: SnowcatBuild, x: number, side: number, o: Outfit, sleep: number, wrap: RGB | null, gear: boolean, loll: number, reach: readonly number[] | null): void {
    const k = clamp(sleep, 0, 1);
    const sides = b.low ? 5 : 7;
    this.push();
    this.translate(x, side * 18.6, 40.8);
    this.rotZ(-side * Math.PI / 2);
    // Up the spine, across the shoulders, out of the chest: sitting up, or slumped back against the wall asleep.
    const forward = mix(0.08, -0.2, k);
    const sway = k * 0.22 * loll;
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
    this.push();
    this.basis(0, 0, 0, dx, dy, dz, ax, ay, az, tx, ty, tz);
    const torso: readonly (readonly [number, number, number, RGB])[] = [
      [-1.5, 5.6, 4.2, o.pants], [4.4, 5.2, 3.8, o.dark], [10.4, 6.2, 4.3, o.shell], [14.6, 6.6, 3.7, o.shell], [16.8, 2.8, 2.6, o.trim],
    ];
    for (let i = 0; i < torso.length; i++) {
      const [z, hw, hd] = torso[i];
      this.ring(i % 2 ? this.ringB : this.ringA, i === 3 ? 0.4 : 0, 0, z, 0, hw, 0, hd, 0, 0);
      if (i > 0) {
        this.paint(torso[i][3], FINISH.cloth);
        this.skin(i % 2 ? this.ringA : this.ringB, i % 2 ? this.ringB : this.ringA, sides);
      }
    }
    if (wrap) {
      // The blanket round the shoulders and down over the lap.
      const cloak: readonly (readonly [number, number, number])[] = [[0.5, 6.8, 5.2], [8, 7, 5], [15.4, 7.4, 4.6], [17.4, 3.6, 3.4]];
      for (let i = 0; i < cloak.length; i++) {
        const [z, hw, hd] = cloak[i];
        this.ring(i % 2 ? this.ringB : this.ringA, 0.3, 0, z, 0, hw, 0, hd, 0, 0);
        if (i > 0) {
          this.paint(wrap, FINISH.cloth);
          this.skin(i % 2 ? this.ringA : this.ringB, i % 2 ? this.ringB : this.ringA, sides);
        }
      }
    }
    if (gear) {
      // The radio on his chest harness.
      this.paint(INK, FINISH.plastic);
      this.box(4.2, -2.2, 9, 6.4, 2.2, 13.4);
      this.paint(AMBER, FINISH.paint);
      this.box(4.1, -2.4, 12.6, 6.5, 2.4, 13.2);
    }
    // The head: asleep it drops forward and over.
    this.translate(0.6 + k * 2.2, 0, 21.4 - k * 1.4);
    const skull: readonly (readonly [number, number, RGB])[] = [[-4.4, 2.3, o.skin], [-1.7, 4.1, o.skin], [1.1, 4.4, o.helmet], [3.4, 3.2, o.helmet], [4.6, 0.5, o.helmet]];
    for (let i = 0; i < skull.length; i++) {
      const [z, r] = skull[i];
      this.ring(i % 2 ? this.ringB : this.ringA, 0.3, 0, z, 0, r * 0.95, 0, r * 1.06, 0, 0);
      if (i > 0) {
        this.paint(skull[i][2], i > 1 ? FINISH.paint : FINISH.cloth);
        this.skin(i % 2 ? this.ringA : this.ringB, i % 2 ? this.ringB : this.ringA, b.low ? 5 : 7);
      }
    }
    if (gear) {
      // Goggles down over his eyes, and his helmet lamp lit while he is awake.
      this.paint(o.lens, FINISH.glass);
      this.box(3.3, -3.3, -0.6, 5, 3.3, 1.8);
      this.paint(k < 0.5 ? LAMP_LIT : STEEL_DEEP, k < 0.5 ? FINISH.lamp : FINISH.plastic);
      this.box(4.4, -1, 2.6, 5.4, 1, 3.8);
    } else if (!b.low) {
      // Eyes: shut, asleep.
      this.paint(INK, FINISH.rubber);
      for (const e of [1, -1]) this.box(4.1, e * 1.6 - 0.7, -1.2, 4.5, e * 1.6 + 0.7, -0.9);
    }
    this.pop();

    const limbSides = b.low ? 4 : 5;
    // Arms: from the shoulders to the lap, or one of them out to `reach`.
    for (const arm of [1, -1]) {
      const sx = tx * 14 + ax * arm * 6;
      const sy = ty * 14 + ay * arm * 6;
      const sz = tz * 14 + az * arm * 6;
      const out = reach && arm < 0;
      const gx = out ? reach[0] : 9.5;
      const gy = out ? reach[1] : arm * 3.4;
      const gz = out ? reach[2] : 1.6;
      const e = this.bend(sx, sy, sz, gx, gy, gz, 10, 10.4, ax * arm * 0.7, ay * arm * 0.7, az * arm * 0.7 - 0.8);
      this.limb([sx, sy, sz, e[0], e[1], e[2], mix(e[0], gx, 0.82), mix(e[1], gy, 0.82), mix(e[2], gz, 0.82), gx, gy, gz], [2.2, 1.9, 1.6, 1.7], limbSides,
        [wrap ?? o.shell, wrap ?? o.shell, o.dark, GLOVE], FINISH.cloth);
    }
    // Legs: forward off the bench and down to the floor.
    for (const leg of [1, -1]) {
      const hy = leg * 3.3;
      const ky = leg * 4;
      this.limb([1, hy, -0.4, 12, ky, 0.6, 14.2, ky + leg * 0.5, -8.6], [2.9, 2.5, 1.9], limbSides, [o.pants, o.pants, o.pants], FINISH.cloth);
      this.limb([14.2, ky + leg * 0.5, -8.4, 14.4, ky + leg * 0.5, -10.3, 18.6, ky + leg * 0.5, -10.4], [1.8, 2, 1.3], limbSides, [BOOT, BOOT, BOOT], FINISH.cloth);
    }
    if (wrap) {
      this.paint(wrap, FINISH.cloth);
      this.box(-0.5, -7.4, 0.4, 14.8, 7.4, 3.4);
    }
    this.pop();
  }

  /** Moxie lying on the floor of the back, her nose toward the cab: head up and ears up, or her chin on her paws asleep. */
  private dog(b: SnowcatBuild, x: number, y: number, yaw: number, sleep: number): void {
    const k = clamp(sleep, 0, 1);
    const sides = b.low ? 5 : 8;
    this.push();
    this.translate(x, y, 30.4);
    this.rotZ(yaw);
    // The body along +x, rump to chest, a ring at each and the coat between: the sable saddle over the back.
    const body: readonly (readonly [number, number, number, number, RGB])[] = [
      [-13.6, 4, 0.8, 0.8, DOG_TAN], [-12, 4.2, 2.8, 2.6, DOG_TAN], [-8, 4.8, 4.6, 4.2, DOG_TAN], [-2.5, 5.1, 5, 4.6, DOG_SABLE], [3, 5.5, 4.8, 4.8, DOG_TAN], [7.2, 5.9, 4, 4.8, DOG_CREAM], [9, 6.1, 1.6, 1.8, DOG_CREAM],
    ];
    for (let i = 0; i < body.length; i++) {
      const [bx, bz, hw, hz] = body[i];
      this.ring(i % 2 ? this.ringB : this.ringA, bx, 0, bz, 0, hw, 0, 0, 0, hz);
      if (i > 0) {
        this.paint(body[i][4], FINISH.cloth);
        this.skin(i % 2 ? this.ringA : this.ringB, i % 2 ? this.ringB : this.ringA, sides);
      }
    }
    const limbSides = b.low ? 4 : 5;
    // Haunches folded under her, forelegs out in front, booties on.
    for (const side of [1, -1]) {
      this.paint(DOG_TAN_DEEP, FINISH.cloth);
      this.box(-12, side * 2.6, 0.2, -4.4, side * 6, 5.4);
      this.limb([5.4, side * 2.7, 3, 10.6, side * 2.9, 1.6, 15, side * 3, 1.4], [1.7, 1.4, 1.3], limbSides, [DOG_CREAM, DOG_CREAM, DOG_CREAM], FINISH.cloth);
      this.limb([14.6, side * 3, 1.4, 17.6, side * 3, 1.3], [1.55, 1.5], limbSides, [DOG_BOOT, DOG_BOOT], FINISH.cloth);
      this.limb([-9, side * 5, 1.2, -5.2, side * 5.4, 0.9], [1.4, 1.4], limbSides, [DOG_BOOT, DOG_BOOT], FINISH.cloth);
    }
    // The tail, laid round on the floor.
    this.limb([-13, 0, 3.6, -16, 2.6, 1.6, -13.4, 7, 0.9], [1.5, 1.2, 0.8], limbSides, [DOG_TAN, DOG_TAN, DOG_CREAM], FINISH.cloth);
    // Neck and head: up and watching, or down on her paws.
    const hx = mix(12.4, 15.4, k);
    const hz = mix(15.4, 4.4, k);
    this.limb([6.6, 0, 7.6, mix(10, 12.4, k), 0, mix(12, 5.6, k)], [3.4, 2.9], limbSides, [DOG_CREAM, DOG_TAN], FINISH.cloth);
    this.push();
    this.translate(hx, 0, hz);
    this.rotY(mix(0.12, -0.05, k));
    const skull: readonly (readonly [number, number, number, RGB])[] = [[-2.6, 1.6, 1.6, DOG_TAN], [-1, 3.1, 3, DOG_TAN], [1.4, 3.1, 2.8, DOG_TAN], [3.4, 2.1, 1.9, DOG_MASK], [5.6, 1.3, 1.2, DOG_MASK], [6.5, 0.6, 0.6, INK]];
    // The back of her skull, closed.
    this.paint(DOG_TAN, FINISH.cloth);
    this.box(-3.4, -1.7, -1.7, -1.4, 1.7, 1.7);
    for (let i = 0; i < skull.length; i++) {
      const [sx, hw, h2] = skull[i];
      this.ring(i % 2 ? this.ringB : this.ringA, sx, 0, i >= 3 ? -0.9 : 0, 0, hw, 0, 0, 0, h2);
      if (i > 0) {
        this.paint(skull[i][3], FINISH.cloth);
        this.skin(i % 2 ? this.ringA : this.ringB, i % 2 ? this.ringB : this.ringA, b.low ? 5 : 7);
      }
    }
    // Ears pricked up while she watches, laid back asleep; eyes open and bright, or shut.
    for (const side of [1, -1]) {
      this.paint(DOG_SABLE, FINISH.cloth);
      if (k < 0.5) this.tri(-0.4, side * 1.4, 2.2, 0.9, side * 2.8, 1.8, -0.2, side * 2.4, 7);
      else this.tri(-0.4, side * 1.6, 2, 0.8, side * 2.8, 1.6, -3.6, side * 3, 2.6);
      this.paint(INK, k < 0.5 ? FINISH.glass : FINISH.rubber);
      if (k < 0.5) this.box(2.4, side * 1.7 - 0.55, 0.6, 3.2, side * 1.7 + 0.55, 1.6);
      else this.box(2.4, side * 1.7 - 0.6, 0.7, 3, side * 1.7 + 0.6, 0.95);
    }
    this.pop();
    this.pop();
  }

  // --- the operator ----------------------------------------------------------

  /** Seated in the middle of the cab, a hand on each stick and boots on the floor, swaying with the machine. */
  private operator(b: SnowcatBuild, o: Outfit, long = false): void {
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
    // The goggles, a dark frame round a lens that stands out past it: down over the eyes, or with goggles off
    // (characters/appearance.ts) up on the front of the helmet.
    const up = goggles() === 'off';
    this.paint(GOGGLE_FRAME, FINISH.cloth);
    if (up) this.box(2.5, -3.8, 2.0, 4.5, 3.8, 3.9);
    else this.box(3.2, -3.9, -1.1, 5.2, 3.9, 2.2);
    this.paint(lensFor(o.lens), FINISH.glass);
    if (up) this.box(2.8, -3.3, 2.4, 5.0, 3.3, 3.5);
    else this.box(3.4, -3.4, -0.6, 5.7, 3.4, 1.8);
    if (long) {
      this.paint(HAIR, FINISH.cloth);
      this.box(-5.3, -2.6, -4.4, -3.3, 2.6, 1.2);
      this.paint(HAIR_ENDS, FINISH.cloth);
      this.box(-5.8, -2.1, -8.6, -3.9, 2.1, -4.2);
    }
    this.mark(this.marks.helmet, 0, 0, 4.8);
    this.pop();

    // Arms, from the shoulders to wherever the sticks are.
    const limbSides = b.low ? 4 : 5;
    for (const side of [1, -1]) {
      const g = side > 0 ? 0 : 3;
      // Getting it going in the morning, the left hand is up at the dash.
      const dash = side > 0 && b.cabin?.lead === 'readying';
      const gx = dash ? 49 : this.sticks[g];
      const gy = dash ? 9.5 : this.sticks[g + 1];
      const gz = dash ? 60.4 : this.sticks[g + 2];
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
