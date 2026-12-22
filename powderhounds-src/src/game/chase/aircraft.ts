// The helicopter as a solid figure: a rounded cabin in the operator's blue with its white band, the glass of the
// nose, the engine cowling and mast, four main blades and the tail rotor, the boom, the fin and the skids. It
// flies where the rules put it: the pose says where it is and how high, the mesh only shows it.
// The same vertex layout as the other machines.
// Pure numbers: no Phaser, no DOM, no WebGL.

import { FINISH, MACHINE_VERTEX, MachineMesh, clamp, rgb } from './machine-mesh';

/** One aircraft for one frame. Angles are radians; lengths are world units. */
export interface AircraftPose {
  /** Names it from frame to frame. */
  id: string;
  /** The point of the map under it. */
  x: number;
  y: number;
  /** Map angle its nose points along: 0 east, +pi/2 south. */
  heading: number;
  /** Height of its skids over the snow under it. 0 on the ground. */
  agl: number;
  /** 0 the rotor stopped to 1 at flying speed. */
  rotor: number;
  /** Along its heading, in world units a second. Left out, it is taken from how it has moved. */
  speed?: number;
  /** The cabin door slid open. */
  door?: boolean;
  /** Titan Mountain: the cabin's inside drawn for a camera in it (the bench, the harnesses, the headsets). */
  interior?: boolean;
  /**
   * Seen from inside, how far the left door stands open as it slides shut: 1 wide open, 0 shut. Left out, `door`
   * says. The gap is a real gap then: the pad and the snow are seen through it.
   */
  slide?: number;
  /** Titan Mountain: how many pairs of skis or boards are in the basket on the left skid (0 to 2). */
  basket?: number;
  reduced?: boolean;
}

/** Its own measurements, in its own axes: x toward the nose, z up from the bottom of the skids. */
export const AIRCRAFT = {
  /** Nose to the tail rotor, and the main rotor's radius. */
  length: 168,
  rotor: 74,
  /** The hub of the main rotor over the skids. */
  hub: { x: 6, z: 56 },
  /** A sphere that holds the cabin and the boom (not the blades). */
  bound: { radius: 90, height: 34 },
  /** How many turns a second the main rotor makes at flying speed, as drawn. */
  spin: 5,
} as const;

export const AIRCRAFT_VERTEX = MACHINE_VERTEX;
export const AIRCRAFT_MAX_VERTICES = 4800;

// In the colours of its sprite (art/atlas.ts, art/palette.ts).
const BLUE = rgb('#2f5d9b');
const BLUE_DEEP = rgb('#1d3d6b');
const WHITE = rgb('#f2f5fa');
const GLASS = rgb('#6f9fc8');
const INK = rgb('#0f1a2c');
const STEEL = rgb('#9aa6b8');
const BLADE = rgb('#2a2f38');
const TEAL = rgb('#1f9d8b');
const BLUR = rgb('#3a4250');
const LAMP = rgb('#ff4a3a');
// The cabin's lining, seen from inside: a pale headliner, grey walls, and daylight in the door windows.
const HEADLINER = rgb('#8a93a1');
const WALL = rgb('#4b5667');
const WINDOW = rgb('#c3d6ea');
const FLOOR = rgb('#2c333f');
const CLOTH = rgb('#3c4656');
const CLOTH_DEEP = rgb('#2a3240');
const HARNESS = rgb('#ff8a2a');
const BUCKLE = rgb('#c8ccd4');
const HEADSET = rgb('#15181f');
const CUSHION = rgb('#e5484d');
const SKI = rgb('#e5484d');
const SKI_TIP = rgb('#f2f5fa');
const BOARD = rgb('#1f9d8b');
const BOARD_EDGE = rgb('#14524a');

/** Inside the cabin, in its own axes: the floor, the bench across the back facing the nose, and its three places. */
export const AIRCRAFT_CABIN = {
  floor: 15,
  /**
   * The bench: its box from `x0` to `x1` up to `top`, a `cushion` that thick and `half` wide either side of each
   * place, and the backrest from `back` forward `rest`. Low enough that a seated rider's boots reach the floor with
   * their thighs on the cushion, and as far forward as the roof is high enough over the tallest of them.
   */
  bench: { x0: -20.6, x1: -12, top: 20.5, cushion: 0.8, half: 3.3, back: -20.6, rest: 2.5 },
  /**
   * A rider seated aboard (the 'aboard' pose), in units of the art (see `cabinSeat`): how far their thighs reach
   * under the hips, and their back behind them, the shoulder straps on the backrest included. Measured off the
   * figures; the tests hold them to it.
   */
  seat: { thigh: 3.6, back: 8.5 },
  /**
   * Across the bench (+y is the aircraft's left, the door's side): the Lead by the door, the middle, Tomas. The cabin
   * is narrow low down, where its sides curve in to the floor: seated knees together, their boots are inside it at
   * these places, and their shoulders clear of each other's.
   */
  places: [7, 0, -7],
  lead: 7,
  tomas: -7,
  /**
   * Moxie lies on the floor in the middle, settled with her chin on her paws between the Lead's boots and Tomas's:
   * she is longer, tail to nose, than the cabin is wide, so turned to the door she would go through its side and
   * across both their legs, and facing the nose she would fill the camera at the front. Her head down, the camera
   * over her at the front sees her on the floor before the bench, not standing up against its edge. Her tail lies
   * along the floor toward the pilot's seat, short of it. `heading` is her turn from the aircraft's own, the way the
   * map turns: round to face the bench, straight down the middle between their knees.
   */
  dog: { x: 6, y: 0, heading: Math.PI, gait: 'sleep' },
  /** The floor's own edges, and how far forward a seated rider's boots reach: what she has to keep inside and clear of. */
  room: { y: 15.5, boots: -2, pilot: { x: 24, y: 3 } },
  /** The basket on the outside of the left skid. */
  basket: { x: -16, y: 23 },
  /** The sliding door on either side, along the cabin and up from its floor; it slides aft to open. */
  door: { x0: -6, x1: 14, z0: 16, z1: 36 },
  /** The headsets' hooks over each place, low enough to stay under the curve of the roof. */
  hooks: { z0: 33, z1: 36.5 },
  /** The window in each door, along the door from its back edge, and up. */
  window: { from: 3, to: 17, z0: 26, z1: 34 },
  /**
   * The lining inside the hull, from the bulkhead to the dash: the hull's own section drawn this much smaller round its
   * middle, so whatever is inside is seen against the cabin's walls and roof, never the inside of its paint.
   */
  lining: { scale: 0.98, x1: 34 },
} as const;

/** x, half width, half height and middle of the cabin there: the tail cone to the nose. */
const CABIN: readonly (readonly number[])[] = [
  [-34, 6, 7, 33], [-24, 13, 13, 30], [-10, 17.5, 17, 28], [10, 18, 17.5, 27.5], [26, 16.5, 16, 26], [38, 12, 12.5, 24], [46, 6.5, 7.5, 22], [50, 1, 1.5, 21],
];
/** From here forward the upper half of the cabin is its glass. */
const GLASS_FROM = 22;

/** The hull's section at `x` along it: half width, half height and middle, straight between the stations of CABIN. */
export function cabinSection(x: number): [number, number, number] {
  let i = 1;
  while (i < CABIN.length - 1 && x > CABIN[i][0]) i++;
  const [x0, w0, h0, z0] = CABIN[i - 1];
  const [x1, w1, h1, z1] = CABIN[i];
  const k = clamp((x - x0) / (x1 - x0), 0, 1);
  return [w0 + (w1 - w0) * k, h0 + (h1 - h0) * k, z0 + (z1 - z0) * k];
}

/**
 * How far out from the middle the cabin's lining is at `x` along it and `z` up: its inside face, where a wall or the
 * roof is. 0 above the roof or under the belly.
 */
export function liningHalfWidth(x: number, z: number): number {
  return sectionHalfWidth(x, z, AIRCRAFT_CABIN.lining.scale);
}

/** How far out from the middle the cabin's twelve faces are at `x` and `z`, drawn `s` times its size: 1 the hull. */
export function sectionHalfWidth(x: number, z: number, s: number): number {
  const [hw, hh, mid] = cabinSection(x);
  // Round the twelve faces of one side, from under the belly to over the roof.
  for (let k = -3; k < 3; k++) {
    const a0 = (k / 12) * Math.PI * 2;
    const a1 = ((k + 1) / 12) * Math.PI * 2;
    const y0 = hw * s * Math.cos(a0);
    const z0 = mid + hh * s * Math.sin(a0);
    const y1 = hw * s * Math.cos(a1);
    const z1 = mid + hh * s * Math.sin(a1);
    if (z >= z0 && z <= z1) return y0 + ((y1 - y0) * (z - z0)) / Math.max(1e-9, z1 - z0);
  }
  return 0;
}

/**
 * Where a seated rider's hips go on their place of the bench, in the cabin's axes, for a figure drawn at `size`
 * (world units to one unit of the art) whose boot soles are `sole` units of the art under its hips: back against the
 * backrest, and thighs on the cushion or boots on the floor, whichever puts the hips higher, so neither goes into
 * the bench or the floor. The other sits a little clear of it: the Lead's boots off the floor, Tomas's thighs off the
 * cushion, by about a finger.
 */
export function cabinSeat(place: number, sole: number, size: number): [number, number, number] {
  const C = AIRCRAFT_CABIN;
  const B = C.bench;
  const x = B.back + B.rest + C.seat.back * size;
  const z = Math.max(B.top + B.cushion + C.seat.thigh * size, C.floor + sole * size);
  return [x, place, z];
}

/** The open part of the left door, along the cabin: it slides aft to open, so the gap closes from the back. */
export function doorGap(open: number): [number, number] | null {
  const D = AIRCRAFT_CABIN.door;
  const k = clamp(open, 0, 1);
  if (k <= 1e-3) return null;
  return [D.x1 - (D.x1 - D.x0) * k, D.x1];
}

/** Everything the mesh is drawn from. The same numbers give the same mesh. */
export interface AircraftBuild {
  heading: number;
  pitch: number;
  roll: number;
  /** Skids over the snow under its middle. */
  agl: number;
  /** Where the main and the tail rotors have turned to, and how fast they turn (0..1). */
  blades: number;
  tail: number;
  rotor: number;
  door: boolean;
  interior?: boolean;
  /** See AircraftPose.slide. */
  slide?: number;
  basket?: number;
  low: boolean;
  /** The snow at a map offset from its middle, relative to the snow under it. */
  ground(dx: number, dy: number): number;
}

export class AircraftMesh extends MachineMesh {
  /** The hub of the main rotor as built, as a map offset from the snow under it. */
  readonly marks = { hub: new Float64Array(3) };
  /** The stations a skin is drawn through: CABIN's, or the lining's, with the edges of the door's gap put in. */
  private readonly stations: number[][] = [];

  constructor() {
    super(AIRCRAFT_MAX_VERTICES);
  }

  build(b: AircraftBuild): void {
    this.begin(b.heading, b.pitch, b.roll);
    // On the ground it stands on its skids wherever the snow under them is highest; in the air at its height.
    let lift = -Infinity;
    for (const [x, y] of [[40, 16], [40, -16], [-24, 16], [-24, -16]]) lift = Math.max(lift, this.clearance(x, y, 0, b.ground));
    this.raise(Math.max(lift, 0) + Math.max(0, b.agl));
    // From inside, the left door's gap is a gap in the hull and in its lining.
    const gap = b.interior && b.door ? doorGap(b.slide ?? 1) : null;
    this.cabin(b, gap);
    if (b.interior) this.inside(gap);
    this.boom(b);
    this.skids(b);
    if (b.basket !== undefined) this.basket(b.basket);
    this.head(b);
    this.tailRotor(b);
    this.mark(this.marks.hub, AIRCRAFT.hub.x, 0, AIRCRAFT.hub.z);
    this.opaque = this.count;
    // Turning fast, the blades are a blur: a disc of glass over the cabin.
    if (b.rotor > 0.35) this.disc(b);
    this.measure();
  }

  /**
   * The stations from `x0` to `x1` a skin is drawn through: CABIN's own between them, the ends, and the edges of the
   * door's gap, each with the hull's section there. Put between CABIN's stations, a ring falls on the hull's own faces.
   */
  private stationsFor(x0: number, x1: number, gap: [number, number] | null): number[][] {
    const xs = [x0, x1, ...CABIN.map((r) => r[0]).filter((x) => x > x0 && x < x1)];
    if (gap) for (const x of gap) if (x > x0 && x < x1) xs.push(x);
    xs.sort((p, q) => p - q);
    const out = this.stations;
    out.length = 0;
    for (const x of xs) if (!out.length || x - out[out.length - 1][0] > 1e-6) out.push([x, ...cabinSection(x)]);
    return out;
  }

  /**
   * Joins the rings at `stations`, face by face, painted by `tint` (by how high the face is round the cabin, 1 the
   * top and -1 the belly, and whether it is in the glass at the front); a face it paints nothing is left out. The left
   * door's gap is left open on the left.
   */
  private skinThrough(stations: readonly (readonly number[])[], sides: number, scale: number, gap: [number, number] | null, tint: (v: number, front: boolean) => boolean): void {
    const a = this.ringA;
    const c = this.ringB;
    const step = 12 / sides;
    for (let i = 0; i < stations.length; i++) {
      const [x, hw, hh, z] = stations[i];
      this.ring(i % 2 ? c : a, x, 0, z, 0, hw * scale, 0, 0, 0, hh * scale);
      if (i === 0) continue;
      const from = i % 2 ? a : c;
      const to = i % 2 ? c : a;
      const front = (stations[i - 1][0] + x) / 2 >= GLASS_FROM;
      const open = !!gap && stations[i - 1][0] >= gap[0] - 1e-6 && x <= gap[1] + 1e-6;
      for (let f = 0; f < sides; f++) {
        const k0 = Math.round(f * step) % 12;
        const k1 = Math.round((f + 1) * step) % 12;
        // The two faces either side of the middle of the left: the door's height.
        if (open && (k0 === 11 || k0 === 0) && sides === 12) continue;
        // How high the face is round the cabin: 1 the top, -1 the belly.
        const v = Math.sin(((k0 + k1 + (k1 < k0 ? 12 : 0)) / 2 / 12) * Math.PI * 2);
        if (!tint(v, front)) continue;
        const p = k0 * 6;
        const q = k1 * 6;
        this.put(from[p], from[p + 1], from[p + 2], from[p + 3], from[p + 4], from[p + 5]);
        this.put(to[p], to[p + 1], to[p + 2], to[p + 3], to[p + 4], to[p + 5]);
        this.put(to[q], to[q + 1], to[q + 2], to[q + 3], to[q + 4], to[q + 5]);
        this.put(from[p], from[p + 1], from[p + 2], from[p + 3], from[p + 4], from[p + 5]);
        this.put(to[q], to[q + 1], to[q + 2], to[q + 3], to[q + 4], to[q + 5]);
        this.put(from[q], from[q + 1], from[q + 2], from[q + 3], from[q + 4], from[q + 5]);
      }
    }
  }

  /** The cabin, face by face: the glass across the top of the nose, the white band and the dark belly under the blue. */
  private cabin(b: AircraftBuild, gap: [number, number] | null): void {
    // From inside it is drawn whole, every face, so no gap opens between it and the lining.
    const sides = b.low && !b.interior ? 8 : 12;
    const stations = b.interior ? this.stationsFor(CABIN[0][0], CABIN[CABIN.length - 1][0], gap) : CABIN;
    this.skinThrough(stations, sides, 1, gap, (v, front) => {
      if (front && v > -0.05) this.paint(GLASS, FINISH.glass);
      else if (v < -0.55) this.paint(BLUE_DEEP, FINISH.paint);
      else if (v < -0.3) this.paint(WHITE, FINISH.paint);
      else this.paint(BLUE, FINISH.paint);
      return true;
    });
    // The tail cone closed off where the boom comes out of it.
    const [tx, tw, th, tz] = CABIN[0];
    this.paint(BLUE_DEEP, FINISH.paint);
    this.quad(tx, tw, tz - th, tx, -tw, tz - th, tx, -tw, tz + th, tx, tw, tz + th);
    // The frame between the windscreens, and the sliding door on either side: open, a dark hole; shut, its outline.
    this.paint(INK, FINISH.rubber);
    this.box(38, -0.8, 27, 47, 0.8, 34);
    for (const side of [1, -1]) {
      const y = side * 17.9;
      if (b.door) {
        if (b.interior) continue;
        this.paint(INK, FINISH.cloth);
        this.quad(-6, y, 16, 14, y, 16, 14, y, 36, -6, y, 36);
      } else if (!b.low) {
        this.paint(BLUE_DEEP, FINISH.paint);
        this.box(-6, y - side * 0.2, 16, 14, y + side * 0.5, 17);
        this.box(-6, y - side * 0.2, 35, 14, y + side * 0.5, 36);
        this.box(13, y - side * 0.2, 16, 14, y + side * 0.5, 36);
      }
      // The operator's mark: a teal cross on a white square, behind the door.
      if (!b.low) {
        this.paint(WHITE, FINISH.paint);
        this.box(-21, y - side * 2.6, 22, -11, y + side * 0.6, 32);
        this.paint(TEAL, FINISH.paint);
        this.box(-17.2, y + side * 0.5, 23.5, -14.8, y + side * 0.9, 30.5);
        this.box(-19.5, y + side * 0.5, 25.8, -12.5, y + side * 0.9, 28.2);
      }
    }
    // The engine cowling on the roof, and its exhaust.
    this.paint(BLUE_DEEP, FINISH.paint);
    this.box(-16, -9, 42, 18, 9, 49);
    if (!b.low) {
      this.paint(INK, FINISH.metal);
      this.box(-20, -4, 42.5, -16, 4, 47.5);
    }
  }

  /**
   * The inside of the cabin for a camera in it: the lining round it (a pale headliner, grey walls, a window in each
   * door, the left one's gap open while it is), a dark floor, the bench across the back facing the nose with its
   * back on the bulkhead, an orange four-point harness at each place, headsets on their hooks over them, and the
   * pilot's seat and the dash at the front.
   */
  private inside(gap: [number, number] | null): void {
    const C = AIRCRAFT_CABIN;
    const B = C.bench;
    // The lining, from the bulkhead to the dash; the windscreen is left as it is, to be looked out through.
    this.skinThrough(this.stationsFor(B.back, C.lining.x1, gap), 12, C.lining.scale, gap, (v, front) => {
      if (front && v > -0.05) return false;
      if (v > 0.55) this.paint(HEADLINER, FINISH.cloth);
      else if (v > -0.55) this.paint(WALL, FINISH.cloth);
      else this.paint(FLOOR, FINISH.rubber);
      return true;
    });
    // A window in each door. The left door slides aft to open, its window with it, behind the cabin's side.
    const D = C.door;
    const W = C.window;
    for (const side of [1, -1]) {
      const edge = side > 0 && gap ? gap[0] : D.x1;
      const x0 = Math.max(D.x0, edge - (D.x1 - D.x0) + W.from);
      const x1 = edge - (D.x1 - D.x0) + W.to;
      if (x1 - x0 < 0.5) continue;
      this.paint(INK, FINISH.rubber);
      this.onWall(side, x0 - 0.8, x1 + 0.8, W.z0 - 0.8, W.z1 + 0.8, 0.08);
      this.paint(WINDOW, FINISH.lamp);
      this.onWall(side, x0, x1, W.z0, W.z1, 0.16);
    }
    this.paint(FLOOR, FINISH.rubber);
    this.box(-24, -15.5, C.floor - 1.2, 36, 15.5, C.floor);
    // The bulkhead behind the bench, and the bench.
    this.paint(CLOTH_DEEP, FINISH.cloth);
    this.box(B.back - 1.5, -13, C.floor, B.back, 13, 44);
    this.paint(CLOTH, FINISH.cloth);
    this.box(B.x0, -13, C.floor, B.x1, 13, B.top);
    this.box(B.back, -13, B.top + B.cushion, B.back + B.rest, 13, 40);
    for (const y of C.places) {
      // A cushion each, and the harness: two shoulder straps down from the bulkhead, the lap belt, the buckle.
      this.paint(CUSHION, FINISH.cloth);
      this.box(B.x0 + B.rest, y - B.half, B.top, B.x1 - 0.5, y + B.half, B.top + B.cushion);
      this.paint(HARNESS, FINISH.cloth);
      const rest = B.back + B.rest;
      for (const dy of [-2.4, 2.4]) this.box(rest, y + dy - 0.6, B.top + 2, rest + 0.4, y + dy + 0.6, C.hooks.z0 - 0.5);
      this.box(rest, y - B.half + 0.2, B.top + B.cushion, rest + 1, y + B.half - 0.2, B.top + B.cushion + 1);
      this.paint(BUCKLE, FINISH.metal);
      this.box(rest, y - 1, B.top + B.cushion + 0.2, rest + 0.8, y + 1, B.top + B.cushion + 2.2);
      // The headset on its hook over the place, under the curve of the roof, the cord down to the jack.
      const H = C.hooks;
      this.paint(HEADSET, FINISH.plastic);
      this.box(B.back + B.rest, y - 2.2, H.z1 - 2, B.back + B.rest + 2, y + 2.2, H.z1);
      this.box(B.back + B.rest, y - 2.6, H.z0, B.back + B.rest + 2.5, y - 1.6, H.z1 - 1.5);
      this.box(B.back + B.rest, y + 1.6, H.z0, B.back + B.rest + 2.5, y + 2.6, H.z1 - 1.5);
    }
    // The pilot's seat on the right at the front, and the dash under the windscreen.
    this.paint(CLOTH_DEEP, FINISH.cloth);
    this.box(24, 3, C.floor, 31, 13, 23);
    this.box(22, 3, 23, 24.5, 13, 37);
    this.paint(HEADSET, FINISH.plastic);
    this.box(34, -12, 20, 40, 12, 27);
    this.paint(GLASS, FINISH.lamp);
    this.box(33.6, -8, 22.5, 34.2, 8, 25.5);
  }

  /**
   * A panel laid on the lining's wall on one side (`side` 1 the left), from `x0` to `x1` along it and `z0` to `z1` up,
   * `inset` in from it: broken where the wall's faces meet, so it lies on them.
   */
  private onWall(side: number, x0: number, x1: number, z0: number, z1: number, inset: number): void {
    const [, hh, mid] = cabinSection((x0 + x1) / 2);
    const s = AIRCRAFT_CABIN.lining.scale;
    const zs = [z0];
    for (let k = -2; k <= 2; k++) {
      const z = mid + hh * s * Math.sin((k / 12) * Math.PI * 2);
      if (z > z0 + 0.05 && z < z1 - 0.05) zs.push(z);
    }
    zs.push(z1);
    const y = (x: number, z: number): number => side * Math.max(0, liningHalfWidth(x, z) - inset);
    for (let i = 1; i < zs.length; i++) {
      const za = zs[i - 1];
      const zb = zs[i];
      this.quad(x0, y(x0, za), za, x1, y(x1, za), za, x1, y(x1, zb), zb, x0, y(x0, zb), zb);
    }
  }

  /**
   * The basket on the outside of the left skid that the skis and the boards ride in: a steel frame, and in it a pair
   * of red skis and then a teal board, as they are loaded.
   */
  private basket(n: number): void {
    const y = AIRCRAFT_CABIN.basket.y;
    this.paint(STEEL, FINISH.metal);
    this.box(-28, y - 3.5, 4.5, -4, y + 3.5, 5.3);
    for (const x of [-28, -4]) this.box(x - 0.4, y - 3.5, 5.3, x + 0.4, y + 3.5, 9);
    this.box(-28, y - 3.9, 8.6, -4, y - 3.1, 9.2);
    this.box(-28, y + 3.1, 8.6, -4, y + 3.9, 9.2);
    // Its arms in to the cross tubes of the skid.
    for (const x of [-24, -8]) this.box(x - 0.5, 17, 4.6, x + 0.5, y - 3.5, 5.4);
    if (n >= 1) {
      for (const dy of [-1.4, 1.4]) {
        this.paint(SKI, FINISH.plastic);
        this.box(-38, y + dy - 0.9, 5.6, 2, y + dy + 0.9, 6.4);
        this.paint(SKI_TIP, FINISH.plastic);
        this.box(2, y + dy - 0.9, 5.8, 6, y + dy + 0.9, 7.6);
      }
    }
    if (n >= 2) {
      this.paint(BOARD, FINISH.plastic);
      this.box(-34, y - 2.6, 6.6, -2, y + 2.6, 7.4);
      this.paint(BOARD_EDGE, FINISH.plastic);
      this.box(-30, y - 1.8, 7.4, -26, y + 1.8, 8.6);
      this.box(-12, y - 1.8, 7.4, -8, y + 1.8, 8.6);
    }
  }

  /** The boom to the tail, the fin, the small wing across it, and the lamp on top. */
  private boom(b: AircraftBuild): void {
    const sides = b.low ? 5 : 8;
    this.paint(BLUE, FINISH.paint);
    this.tube([-30, 0, 34, -80, 0, 38, -112, 0, 41], [6.4, 4.4, 3.2], sides);
    this.paint(WHITE, FINISH.paint);
    this.tube([-60, 0, 36.4, -64, 0, 36.8], [5.4, 5.3], sides);
    // The fin, swept back, and the stabiliser.
    this.paint(BLUE_DEEP, FINISH.paint);
    this.quad(-104, 1.2, 38, -114, 1.2, 38, -124, 1.2, 66, -116, 1.2, 66);
    this.quad(-104, -1.2, 38, -114, -1.2, 38, -124, -1.2, 66, -116, -1.2, 66);
    this.quad(-104, 1.2, 38, -104, -1.2, 38, -116, -1.2, 66, -116, 1.2, 66);
    this.quad(-114, 1.2, 38, -114, -1.2, 38, -124, -1.2, 66, -124, 1.2, 66);
    this.quad(-90, 16, 38.5, -98, 16, 38.5, -98, -16, 38.5, -90, -16, 38.5);
    if (!b.low) {
      this.paint(LAMP, FINISH.lamp);
      this.box(-123, -1.6, 65.5, -119, 1.6, 68);
    }
  }

  /** Two skids on their cross tubes, turned up at the front. */
  private skids(b: AircraftBuild): void {
    const sides = b.low ? 3 : 5;
    this.paint(STEEL, FINISH.metal);
    for (const side of [1, -1]) {
      const y = side * 17;
      this.tube([-28, y, 1.2, -6, y, 1.2, 34, y, 1.2, 42, y, 4.4, 46, y, 9], [1.3, 1.3, 1.3, 1.3, 1.2], sides);
      for (const x of [-12, 24]) this.tube([x, y, 1.2, x + 1, side * 14, 9, x + 2, side * 9, 13], [1.1, 1.1, 1.1], sides);
    }
  }

  /** The mast and the main rotor's head, and its four blades as far round as they have turned. */
  private head(b: AircraftBuild): void {
    const H = AIRCRAFT.hub;
    this.paint(INK, FINISH.metal);
    this.tube([H.x, 0, 48, H.x, 0, H.z], [2.4, 2], b.low ? 4 : 6);
    this.box(H.x - 4, -4, H.z - 1, H.x + 4, 4, H.z + 2);
    // Each blade droops a little toward its tip when it turns slowly.
    const droop = (1 - clamp(b.rotor, 0, 1)) * 0.05;
    this.paint(BLADE, FINISH.plastic);
    for (let k = 0; k < 4; k++) {
      this.push();
      this.translate(H.x, 0, H.z + 0.6);
      this.rotZ(b.blades + (k * Math.PI) / 2);
      this.rotY(-droop);
      this.box(3, -2.4, -0.35, AIRCRAFT.rotor, 2.4, 0.35);
      this.pop();
    }
  }

  /** The tail rotor on the left of the fin, turned as far as it has gone. */
  private tailRotor(b: AircraftBuild): void {
    this.paint(INK, FINISH.metal);
    this.box(-114, 1, 47, -110, 4, 51);
    this.paint(BLADE, FINISH.plastic);
    for (let k = 0; k < 2; k++) {
      this.push();
      this.translate(-112, 4.6, 49);
      // Its axle is across the aircraft: the blades turn in the plane of the fin.
      this.basis(0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -1, 0);
      this.rotZ(b.tail + k * Math.PI);
      this.box(0, -1.4, -0.3, 13, 1.4, 0.3);
      this.pop();
    }
  }

  /** The main rotor turning: a thin grey disc the light goes through. */
  private disc(b: AircraftBuild): void {
    const H = AIRCRAFT.hub;
    const r = AIRCRAFT.rotor;
    const sides = b.low ? 12 : 24;
    this.paint(BLUR, FINISH.glass);
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const c = ((k + 1) / sides) * Math.PI * 2;
      this.tri(H.x, 0, H.z + 0.4, H.x + Math.cos(a) * r, Math.sin(a) * r, H.z + 0.2, H.x + Math.cos(c) * r, Math.sin(c) * r, H.z + 0.2);
    }
  }
}
