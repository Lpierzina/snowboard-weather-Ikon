// The helicopter as a solid figure: a rounded cabin in the operator's blue with its white band, the glass of the
// nose, the engine cowling and mast, four main blades and the tail rotor, the boom, the fin and the skids. It
// flies where the rules put it: the pose says where it is and how high, the mesh only shows it.
// The same vertex layout as the other machines.
// Pure numbers: no Phaser, no DOM, no WebGL.

import { CRAFT } from '../../sim/craft';
import { FINISH, MACHINE_VERTEX, MachineMesh, clamp, mix, rgb, type RGB } from './machine-mesh';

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
  /** The cabin's inside drawn for a camera in it (the bench, the harnesses, the headsets, the cockpit, Kai flying). */
  interior?: boolean;
  /**
   * Seen from the cockpit, looking forward over the console: the windscreen left open to be looked out through (its
   * frame still there), and the aircraft held level for the camera riding in it. With `interior`.
   */
  cockpit?: boolean;
  /**
   * Seen from inside, how far the left door stands open as it slides shut: 1 wide open, 0 shut. Left out, `door`
   * says. The gap is a real gap then: the pad and the snow are seen through it.
   */
  slide?: number;
  /** Titan Mountain: how many pairs of skis or boards are in the basket on the left skid (0 to 2). */
  basket?: number;
  reduced?: boolean;
}

/**
 * Its own measurements, in its own axes and units: x toward the nose, z up from the bottom of the skids. It is drawn
 * CRAFT.size times these on the map (sim/craft.ts), and so is everything else here measured in the aircraft's axes.
 */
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

/** Where it stands on its skids, in its own axes: it sits on the highest snow under these. */
export const AIRCRAFT_FEET: readonly (readonly [number, number])[] = [[40, 16], [40, -16], [-24, 16], [-24, -16]];

/**
 * Ducking under the blades: anyone on foot under the main rotor's disc, out to `reach` times its radius, while it turns
 * faster than `rotor` with its skids under `agl` over the snow (so the disc is not far over their heads) goes low.
 */
export const DUCK = { reach: 1.15, rotor: 0.25, agl: 40 } as const;

/** One aircraft as `underRotor` needs it: where its middle is on the map, its heading, its skids over the snow, its rotor 0..1. */
export interface TurningRotor { x: number; y: number; heading: number; agl: number; rotor: number }

/** Whether (x, y) on the map is under the turning rotor of any of `craft`, near enough the snow to duck under (see `DUCK`). */
export function underRotor(x: number, y: number, craft: readonly TurningRotor[]): boolean {
  const reach = AIRCRAFT.rotor * CRAFT.size * DUCK.reach;
  for (const c of craft) {
    if (!(c.rotor > DUCK.rotor) || !(c.agl < DUCK.agl)) continue;
    const hub = AIRCRAFT.hub.x * CRAFT.size;
    if (Math.hypot(x - (c.x + Math.cos(c.heading) * hub), y - (c.y + Math.sin(c.heading) * hub)) < reach) return true;
  }
  return false;
}

/**
 * How far over the snow under its middle it stands on its skids, heading `heading` with the snow at a map offset from
 * its middle `ground` (relative to the snow there): as `AircraftMesh` stands it, for a camera riding in it.
 */
export function aircraftLift(heading: number, ground: (dx: number, dy: number) => number): number {
  const c = Math.cos(heading) * CRAFT.size;
  const s = Math.sin(heading) * CRAFT.size;
  let lift = 0;
  for (const [x, y] of AIRCRAFT_FEET) lift = Math.max(lift, ground(c * x + s * y, s * x - c * y));
  return lift;
}

/**
 * The height its skids stand at, at (x, y) heading `heading`: on the highest snow under them (aircraftLift), and `agl`
 * up from there in the air. Whatever is placed in or on it (the bench and who sits on it, Moxie on the floor, the
 * step up at the door, a camera in the cabin) goes on this, where the hull is drawn, not on the snow under its middle.
 */
export function aircraftBase(x: number, y: number, heading: number, agl: number, groundAt: (x: number, y: number) => number): number {
  const base = groundAt(x, y);
  return base + aircraftLift(heading, (dx, dy) => groundAt(x + dx, y + dy) - base) + Math.max(0, agl);
}

export const AIRCRAFT_VERTEX = MACHINE_VERTEX;
export const AIRCRAFT_MAX_VERTICES = 14400;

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
// Fittings: the lights, the tips of the blades, the gear's bindings, the rack's aluminium and the cabin's kit.
const LAMP_WHITE = rgb('#fff4d6');
const NAV_GREEN = rgb('#3cf07a');
const TIP = rgb('#f2c14e');
const RACK = rgb('#b4bcc7');
const RACK_DEEP = rgb('#6d7784');
const BINDING = rgb('#20252e');
const POLE = rgb('#3a3f48');
const RED = rgb('#d8342c');
const NET = rgb('#2b2f36');
const GAUGE = rgb('#11151b');
const NEEDLE = rgb('#f2f5fa');
const GLOW = rgb('#9fe8c0');
const SCREEN = rgb('#3b8fd0');
const SNOW = rgb('#aeb9c6');
// Kai: a flight suit, black gloves and boots, a white helmet with its smoked visor.
const SUIT = rgb('#34445e');
const SUIT_DEEP = rgb('#243146');
const KAI_SKIN = rgb('#b98262');
const VISOR = rgb('#1a2230');
const GLOVE_BLACK = rgb('#15181e');
const BOOT_BLACK = rgb('#1c2129');
// A working aircraft: sun on the roof, soot from the exhaust, oil from the gearbox, paint chipped to the metal where
// boots and gear knock it, grime thrown up under the belly, the skid shoes scuffed bright.
const BLUE_FADED = rgb('#4a73a3');
const SOOT = rgb('#15171b');
const SOOT_EDGE = rgb('#2b3442');
const BLUE_SOOT = rgb('#24395a');
const OIL = rgb('#191c21');
const PRIMER = rgb('#c3c9d1');
const GRIME = rgb('#2b2c30');
const GRIME_LIGHT = rgb('#3a3a3c');
const SCUFF = rgb('#d4d8de');
const BRONZE = rgb('#7d5c3e');
// A cowling panel put on from another aircraft, not quite its blue; the white gone yellow aft by the exhaust; speed
// tape over a repair; snow packed onto the skids.
const BLUE_ODD = rgb('#3b6aa1');
const YELLOWED = rgb('#ddd3b8');
const YELLOWED_LIGHT = rgb('#e8e3d4');
const TAPE = rgb('#c4cbd4');
const PACKED = rgb('#e6edf5');
const RIVET = rgb('#22334f');
// The mirrors at the nose: silvered, the sky in them.
const MIRROR = rgb('#c7d4e2');

/** Inside the cabin, in its own axes: the floor, the bench across the back facing the nose, and its three places. */
export const AIRCRAFT_CABIN = {
  floor: 15,
  /**
   * The bench: its box from `x0` to `x1` up to `top`, a `cushion` that thick and `half` wide either side of each
   * place, and the backrest from `back` forward `rest`. Low enough that a seated rider's boots reach the floor with
   * their thighs on the cushion, and as far forward as the roof is high enough over the tallest of them.
   */
  bench: { x0: -20.6, x1: -12, top: 19.6, cushion: 0.8, half: 3.3, back: -20.6, rest: 2.5 },
  /**
   * A rider seated aboard (the 'aboard' pose), in units of the art (see `cabinSeat`, `cabinScale`): how far their thighs reach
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
  /**
   * The floor's own edges, and how far forward a seated rider's boots reach: what she has to keep inside and clear of;
   * and the console between the front seats, from `x` forward, `y` either side of the middle, up to `z`.
   */
  room: { y: 15.5, boots: -2, pilot: { x: 24, y: 3 }, console: { x: 26, y: 2.5, z: 21 } },
  /**
   * The ski basket on the outside of the left skid: its middle, its frame (`x0` to `x1` along, `half` either side of
   * the middle, `low` to `high` up off the snow), and how far the gear in it reaches (the ski tips out past its front,
   * the tails out past its back), `wide` either side of the middle. Whoever walks round it keeps clear of both.
   */
  basket: { x: -16, y: 23, x0: -28, x1: -4, half: 3.9, low: 4.6, high: 10.2, gear: { x0: -38, x1: 6, wide: 2.6 } },
  /**
   * Kai in the pilot's seat (on the left, the door's side): the hips (`x`, `y`, `z`), leaning `lean` forward, drawn
   * `size` of the aircraft's units to a unit of a figure, as a rider in the back is (see `cabinScale`); the grips of
   * the stick between the knees and of the lever beside the seat, and the pedals (`x`, either foot's `y`).
   */
  pilot: { x: 26.9, y: 6.5, z: 24.4, lean: 0.02, size: 0.5, stick: [30.9, 6.5, 24.2], lever: [30, 11.7, 22.4], pedals: { x: 32.4, y: [8, 5] } },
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
/** Its registration, on the boom from `REGISTRATION_AT` back, in letters of 3 by 5 blocks, top row first. */
const REGISTRATION = 'PWDR';
const REGISTRATION_AT = -37;
const GLYPHS: Record<string, readonly string[]> = {
  P: ['111', '101', '111', '100', '100'],
  W: ['101', '101', '111', '111', '101'],
  D: ['110', '101', '101', '101', '110'],
  R: ['110', '101', '110', '101', '101'],
};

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
 * Where a seated rider's hips go on their place of the bench, in the cabin's axes and units, for a figure drawn at
 * `size` (world units to one unit of the art) whose boot soles are `sole` units of the art under its hips: back
 * against the backrest, and thighs on the cushion or boots on the floor, whichever puts the hips higher, so neither
 * goes into the bench or the floor. The other sits a little clear of it: the Lead's boots off the floor, Tomas's
 * thighs off the cushion, by about a finger. People are the size they are, the aircraft CRAFT.size times its own
 * units: in its units they are that much smaller (see `cabinScale`).
 */
export function cabinSeat(place: number, sole: number, size: number): [number, number, number] {
  const C = AIRCRAFT_CABIN;
  const B = C.bench;
  const k = cabinScale(size);
  const x = B.back + B.rest + C.seat.back * k;
  const z = Math.max(B.top + B.cushion + C.seat.thigh * k, C.floor + sole * k);
  return [x, place, z];
}

/** Anyone drawn at `size` on the map (a rider, Moxie), as the cabin measures them: in the aircraft's own units. */
export function cabinScale(size: number): number {
  return size / CRAFT.size;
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
  /** See AircraftPose.cockpit. */
  cockpit?: boolean;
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
    this.grow(CRAFT.size);
    // On the ground it stands on its skids wherever the snow under them is highest; in the air at its height.
    let lift = -Infinity;
    for (const [x, y] of AIRCRAFT_FEET) lift = Math.max(lift, this.clearance(x, y, 0, b.ground));
    this.raise(Math.max(lift, 0) + Math.max(0, b.agl));
    // From inside, the left door's gap is a gap in the hull and in its lining.
    const gap = b.interior && b.door ? doorGap(b.slide ?? 1) : null;
    this.cabin(b, gap);
    if (!b.low) this.fittings(b);
    // Its wear is seen from outside, and the most of what is fitted to it; from inside the cabin is seen instead.
    if (!b.low && !b.interior) {
      this.details();
      this.patina();
    }
    if (b.interior) this.inside(b, gap);
    this.boom(b);
    this.skids(b);
    if (b.basket !== undefined) this.basket(b.basket, b.low);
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
      if (front && v > -0.05) {
        // From the cockpit the windscreen is looked out through.
        if (b.cockpit) return false;
        this.paint(GLASS, FINISH.glass);
      }
      // The belly dark, and the white band round the lower sides over it: the faces either side of the belly's, on
      // the eight-sided far one and the twelve-sided near one alike.
      else if (v < -0.9) this.paint(BLUE_DEEP, FINISH.paint);
      else if (v < -0.45) this.paint(WHITE, FINISH.paint);
      // The roof, where the sun has been at it for years: faded.
      else if (v > 0.8 && !b.low) this.paint(BLUE_FADED, FINISH.paint);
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
    if (b.cockpit) this.windscreenFrame();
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
  private inside(b: AircraftBuild, gap: [number, number] | null): void {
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
    this.box(24, 3, C.floor, 31, 11, 22.6);
    this.box(22, 3, 22.6, 24.5, 11, 34);
    this.paint(HEADSET, FINISH.plastic);
    this.box(34, -12, 20, 40, 12, 27);
    this.paint(GLASS, FINISH.lamp);
    this.box(33.6, -8, 22.5, 34.2, 8, 25.5);
    this.cockpit(gap);
    this.pilot(b);
  }

  /**
   * The front of the cabin and what is fitted round it: the glare shield over the dash, its dials either side of the
   * screens (the moving map on one, the horizon on the other), the console down between the front seats with the
   * radios in it, the pilot's stick and lever and pedals and harness, the panel of switches overhead; the dome light,
   * a grab handle over each door, the handle inside each door, a cargo net on the right wall behind the bench, the
   * first-aid kit, the fire extinguisher behind the pilot's seat, the rails along the floor to tie loads to, and
   * snow trodden in off boots.
   */
  private cockpit(gap: [number, number] | null): void {
    const C = AIRCRAFT_CABIN;
    const F = C.floor;
    const P = C.room.console;
    const hash = (n: number): number => ((Math.imul(n * 2654435761 + 1013904223, 2246822519) >>> 0) % 10007) / 10007;
    this.paint(HEADSET, FINISH.plastic);
    this.box(33.2, -12.4, 27, 38, 12.4, 27.8);
    // Dials: two each side of the screens, their needles at their own angles.
    for (const y of [10, -10]) {
      for (const z of [22, 25]) {
        this.paint(INK, FINISH.plastic);
        this.box(33.75, y - 1.35, z - 1.35, 34, y + 1.35, z + 1.35);
        this.paint(GAUGE, FINISH.glass);
        this.box(33.6, y - 1.05, z - 1.05, 33.75, y + 1.05, z + 1.05);
        this.paint(NEEDLE, FINISH.lamp);
        const a = 0.6 + 4 * hash(Math.round(y * 3 + z));
        this.quad(33.55, y - 0.12, z, 33.55, y + 0.12, z, 33.55, y + 0.12 + 0.9 * Math.cos(a), z + 0.9 * Math.sin(a), 33.55, y - 0.12 + 0.9 * Math.cos(a), z + 0.9 * Math.sin(a));
      }
    }
    // The moving map on the right-hand screen, the horizon on the left.
    this.paint(SCREEN, FINISH.lamp);
    this.box(33.5, 0.6, 22.8, 33.6, 7.5, 25.2);
    this.paint(GLOW, FINISH.lamp);
    for (const [y0, y1, z] of [[1.2, 4.4, 23.6], [3.2, 6.8, 24.4], [2, 5.6, 23.2]] as const) this.box(33.45, y0, z, 33.5, y1, z + 0.18);
    this.paint(BLUE, FINISH.lamp);
    this.box(33.5, -7.5, 24, 33.6, -0.6, 25.2);
    this.paint(BRONZE, FINISH.lamp);
    this.box(33.5, -7.5, 22.8, 33.6, -0.6, 24);
    this.paint(NEEDLE, FINISH.lamp);
    this.box(33.45, -5.4, 23.94, 33.5, -2.6, 24.06);
    // The console between the front seats, sloping up to the dash, its radios.
    this.paint(HEADSET, FINISH.plastic);
    this.box(P.x, -P.y, F, 34, P.y, P.z);
    this.paint(GAUGE, FINISH.plastic);
    for (let i = 0; i < 3; i++) {
      const x = P.x + 1 + i * 2.4;
      this.box(x, -P.y + 0.4, P.z, x + 2, P.y - 0.4, P.z + 0.15);
      this.paint(GLOW, FINISH.lamp);
      this.box(x + 0.3, -1.2, P.z + 0.15, x + 0.8, 0.6, P.z + 0.2);
      this.paint(NEEDLE, FINISH.plastic);
      for (const y of [1.1, 1.7]) this.box(x + 0.9, y - 0.2, P.z + 0.15, x + 1.4, y + 0.2, P.z + 0.45);
      this.paint(GAUGE, FINISH.plastic);
    }
    // The pilot's stick before the seat, the lever beside it, the pedals under the dash, the harness on the seat.
    this.paint(INK, FINISH.metal);
    const [cx, cy, cz] = C.pilot.stick;
    this.tube([cx + 0.6, cy, F, cx, cy, cz - 1.6], [0.45, 0.35], 4);
    this.paint(HEADSET, FINISH.rubber);
    this.box(cx - 0.5, cy - 0.6, cz - 1.6, cx + 0.6, cy + 0.6, cz + 0.6);
    this.paint(INK, FINISH.metal);
    const [lx, ly, lz] = C.pilot.lever;
    this.tube([24.2, ly, 17.6, lx - 0.4, ly, lz - 0.6], [0.35, 0.3], 4);
    this.paint(HEADSET, FINISH.rubber);
    this.box(lx - 1, ly - 0.35, lz - 0.8, lx + 0.9, ly + 0.35, lz + 0.5);
    this.paint(STEEL, FINISH.metal);
    const D = C.pilot.pedals;
    for (const y of D.y) this.box(D.x - 0.7, y - 0.55, F + 0.6, D.x + 0.7, y + 0.55, F + 2.6);
    this.paint(HARNESS, FINISH.cloth);
    for (const y of [4.6, 8.6]) this.box(24.5, y - 0.6, 24, 24.9, y + 0.6, 33.5);
    this.box(24.5, 3.4, 22.6, 25.2, 10.6, 23.6);
    this.paint(BUCKLE, FINISH.metal);
    this.box(24.7, 5.6, 22.8, 25.4, 7.4, 24.6);
    // Overhead, the panel of switches; the dome light over the bench.
    this.paint(HEADSET, FINISH.plastic);
    this.box(22.6, -3, 39.4, 27, 3, 40.5);
    this.paint(GLOW, FINISH.lamp);
    for (let i = 0; i < 4; i++) this.box(23 + i * 1.0, -2.2, 39.25, 23.5 + i * 1.0, -1.6, 39.4);
    this.paint(NEEDLE, FINISH.plastic);
    for (let i = 0; i < 4; i++) this.box(23 + i * 1.0, 1, 38.9, 23.3 + i * 1.0, 1.4, 39.4);
    this.paint(LAMP_WHITE, FINISH.lamp);
    this.box(-8, -1.6, 43.6, -4.4, 1.6, 44.3);
    // A grab handle over each door, standing off the wall on two brackets; the handle inside each door.
    for (const side of [1, -1]) {
      const off = (x: number, z: number, inset: number): number => side * (liningHalfWidth(x, z) - inset);
      this.paint(INK, FINISH.plastic);
      this.tube([-1, off(-1, 38.4, 1), 38.4, 9, off(9, 38.4, 1), 38.4], [0.35, 0.35], 4);
      for (const x of [-1, 9]) this.tube([x, off(x, 38.4, 0.1), 38.4, x, off(x, 38.4, 1), 38.4], [0.3, 0.3], 4);
      if (side > 0 && gap) continue;
      this.paint(STEEL, FINISH.metal);
      this.box(11.2, off(12, 25, 0.9), 24.6, 13, off(12, 25, 0.3), 25.4);
    }
    // The cargo net on the right wall behind the bench: its cords across and up, in from the wall.
    this.paint(NET, FINISH.cloth);
    for (let x = -19.5; x <= -12.4; x += 1.4) this.onWall(-1, x, x + 0.22, 29, 38, 0.35);
    for (let z = 29; z <= 38.1; z += 1.5) this.onWall(-1, -19.5, -12.2, z, z + 0.22, 0.38);
    // The first-aid kit on the right wall in front of the bench, its cross.
    this.paint(RED, FINISH.plastic);
    this.onWall(-1, -11, -7.6, 25.4, 29.4, 0.9);
    this.paint(WHITE, FINISH.plastic);
    this.onWall(-1, -9.65, -8.95, 26.1, 28.7, 0.95);
    this.onWall(-1, -10.4, -8.2, 27.05, 27.75, 0.95);
    // The fire extinguisher, in its bracket on the back of the pilot's seat.
    this.paint(RED, FINISH.paint);
    this.drum(21.6, 9, F + 1, F + 7.4, 1.1, 8);
    this.paint(INK, FINISH.plastic);
    this.drum(21.6, 9, F + 7.4, F + 8.2, 0.5, 6);
    this.box(21.2, 8.2, F + 8.2, 22.4, 9.4, F + 8.6);
    this.paint(STEEL, FINISH.metal);
    for (const z of [F + 2.2, F + 5.8]) this.box(22.6, 7.6, z, 23.9, 10.4, z + 0.5);
    // Rails along the floor to tie loads to, and snow trodden in by the door and under the bench.
    this.paint(RACK_DEEP, FINISH.metal);
    for (const y of [8.6, -8.6]) this.box(-10, y - 0.22, F, 22, y + 0.22, F + 0.1);
    // Trodden-in snow, grey with the floor's dirt: clumps off the boots by the door and under the bench.
    this.paint(SNOW, FINISH.cloth);
    for (let i = 0; i < 12; i++) {
      const x = -10 + 20 * hash(i * 17 + 3);
      const y = (i % 3 === 2 ? -1 : 1) * (2 + 8 * hash(i * 29 + 5));
      const w = 0.35 + 0.7 * hash(i * 31 + 7);
      const l = 0.35 + 0.7 * hash(i * 37 + 9);
      this.box(x, y - l, F, x + w, y + l, F + 0.05);
    }
  }

  /**
   * The windscreen's frame, for a camera looking out through it: round its back edge over the roof, along its top, and
   * along its bottom edge either side, on the hull's own faces.
   */
  private windscreenFrame(): void {
    const at = (x: number, a: number): [number, number, number] => {
      const [hw, hh, mid] = cabinSection(x);
      return [x, hw * Math.cos(a), mid + hh * Math.sin(a)];
    };
    this.paint(INK, FINISH.rubber);
    const arch: number[] = [];
    for (let k = 0; k <= 6; k++) arch.push(...at(26, (k / 12) * Math.PI * 2));
    this.tube(arch, [0.7, 0.7, 0.7, 0.7, 0.7, 0.7, 0.7], 4);
    for (const a of [Math.PI / 2, 0, Math.PI]) {
      const run: number[] = [];
      for (const x of [26, 32, 38, 44, 49]) run.push(...at(x, a));
      this.tube(run, [0.6, 0.6, 0.6, 0.5, 0.4], 4);
    }
  }

  /**
   * Kai in the pilot's seat: a flight suit, gloves on the stick and the lever, boots on the pedals, a white helmet
   * with its smoked visor down and the headset's microphone at the mouth. Drawn in the units of a figure (`size` of
   * the aircraft's own), leaning a little into the flying.
   */
  private pilot(b: AircraftBuild): void {
    const P = AIRCRAFT_CABIN.pilot;
    const k = P.size;
    const tx = Math.sin(P.lean);
    const tz = Math.cos(P.lean);
    const sides = b.low ? 5 : 8;
    this.push();
    // Chest forward, across to the left, up the spine.
    this.basis(P.x, P.y, P.z, tz, 0, -tx, 0, 1, 0, tx, 0, tz);
    this.grow(k);
    const torso: readonly (readonly [number, number, number, RGB])[] = [
      [-1.5, 6, 4.4, SUIT], [4.6, 5.6, 4, SUIT], [11, 6.6, 4.5, SUIT], [15.4, 7, 3.9, SUIT_DEEP], [17.6, 2.9, 2.7, SUIT_DEEP],
    ];
    for (let i = 0; i < torso.length; i++) {
      const [z, hw, hd] = torso[i];
      this.ring(i % 2 ? this.ringB : this.ringA, 0, 0, z, 0, hw, 0, hd, 0, 0);
      if (i > 0) {
        this.paint(torso[i][3], FINISH.cloth);
        this.skin(i % 2 ? this.ringA : this.ringB, i % 2 ? this.ringB : this.ringA, sides);
      }
    }
    // A patch on the left shoulder, and the radio's cord down the chest.
    this.paint(HARNESS, FINISH.cloth);
    this.box(-1, 6.4, 11.5, 2.4, 7, 13.6);
    this.paint(HEADSET, FINISH.plastic);
    this.box(4.3, -2.2, 6, 4.8, -1.6, 16);
    this.translate(0.6, 0, 22.6);
    const skull: readonly (readonly [number, number, RGB])[] = [[-4.6, 2.4, KAI_SKIN], [-1.8, 4.3, KAI_SKIN], [1.2, 4.8, WHITE], [3.6, 3.6, WHITE], [5, 0.6, WHITE]];
    for (let i = 0; i < skull.length; i++) {
      const [z, r] = skull[i];
      this.ring(i % 2 ? this.ringB : this.ringA, 0.3, 0, z, 0, r * 0.95, 0, r * 1.06, 0, 0);
      if (i > 0) {
        this.paint(skull[i][2], i > 1 ? FINISH.paint : FINISH.cloth);
        this.skin(i % 2 ? this.ringA : this.ringB, i % 2 ? this.ringB : this.ringA, b.low ? 5 : 7);
      }
    }
    // The visor down over the eyes, the ear cups, the microphone round to the mouth.
    this.paint(VISOR, FINISH.glass);
    this.box(3.6, -3.3, -1.2, 5.4, 3.3, 2.4);
    this.paint(HEADSET, FINISH.plastic);
    for (const side of [1, -1]) this.box(-1.4, side * 4.3, -2, 1.4, side * 5.4, 1);
    this.tube([0.6, -5, -1.4, 3.4, -4, -3.2, 5.4, -1.4, -3.4], [0.35, 0.3, 0.45], 4);
    this.pop();

    const limbs = b.low ? 4 : 5;
    const ax = 0;
    const ay = 1;
    const az = 0;
    for (const side of [1, -1]) {
      // The left hand on the lever by the seat, the right on the stick between the knees.
      const [gx, gy, gz] = side > 0 ? P.lever : P.stick;
      const sx = P.x + tx * 14.8 * k + ax * side * 6.4 * k;
      const sy = P.y + ay * side * 6.4 * k;
      const sz = P.z + tz * 14.8 * k + az * side * 6.4 * k;
      const e = this.bend(sx, sy, sz, gx, gy, gz, 10.4 * k, 10.8 * k, ax * side * 0.7, ay * side * 0.7, az * side * 0.7 - 0.8);
      this.limb([sx, sy, sz, e[0], e[1], e[2], mix(e[0], gx, 0.82), mix(e[1], gy, 0.82), mix(e[2], gz, 0.82), gx, gy, gz], [2.4 * k, 2 * k, 1.7 * k, 1.8 * k], limbs, [SUIT, SUIT, SUIT, GLOVE_BLACK], FINISH.cloth);
    }
    // Legs, from the hips to the boots on the pedals.
    for (const [i, side] of [[0, 1], [1, -1]] as const) {
      const hx = P.x + 1 * k;
      const hy = P.y + side * 3.5 * k;
      const hz = P.z - 1.2 * k;
      const fx = P.pedals.x - 0.6;
      const fy = P.pedals.y[i];
      const fz = AIRCRAFT_CABIN.floor + 2.4;
      const knee = this.bend(hx, hy, hz, fx, fy, fz, 15.6 * k, 14.6 * k, 0.3, side * 0.2, 1);
      this.limb([hx, hy, hz, knee[0], knee[1], knee[2], fx, fy, fz], [3.1 * k, 2.6 * k, 2 * k], limbs, [SUIT, SUIT, SUIT], FINISH.cloth);
      this.limb([fx - 0.2, fy, fz + 0.2, fx - 0.2, fy, fz - 1.4, fx + 1.8, fy, fz - 1.2], [1.9 * k, 2.1 * k, 1.4 * k], limbs, [BOOT_BLACK, BOOT_BLACK, BOOT_BLACK], FINISH.cloth);
    }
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
   * The ski basket on the outside of the left skid: an aluminium frame of tubes on two arms off the skid, braced up to
   * its top rail, a floor of slats, mesh along its outer side and across its ends. In it, as they are loaded, a pair
   * of red skis with their bindings and a pair of poles beside them, then a teal board with its bindings and their
   * highbacks, the ski tips standing out past its front, and the lot strapped down.
   */
  private basket(n: number, low: boolean): void {
    const K = AIRCRAFT_CABIN.basket;
    const G = K.gear;
    const y0 = K.y - K.half;
    const y1 = K.y + K.half;
    const sides = low ? 3 : 4;
    const mid = (K.x0 + K.x1) / 2;
    this.paint(RACK, FINISH.metal);
    if (low) {
      this.box(K.x0, y0, K.low - 0.4, K.x1, y1, K.low + 0.4);
      for (const x of [K.x0, K.x1]) this.box(x - 0.4, y0, K.low, x + 0.4, y1, K.high);
      this.box(K.x0, y0 - 0.4, K.high - 0.6, K.x1, y0 + 0.4, K.high);
      this.box(K.x0, y1 - 0.4, K.high - 0.6, K.x1, y1 + 0.4, K.high);
    } else {
      // Rails along both sides at the top and the bottom, posts at its corners and its middle, the ends across.
      for (const y of [y0, y1]) for (const z of [K.low, K.high]) this.tube([K.x0, y, z, K.x1, y, z], [0.42, 0.42], sides);
      for (const x of [K.x0, mid, K.x1]) for (const y of [y0, y1]) this.tube([x, y, K.low, x, y, K.high], [0.38, 0.38], sides);
      for (const x of [K.x0, K.x1]) for (const z of [K.low, K.high]) this.tube([x, y0, z, x, y1, z], [0.38, 0.38], sides);
      // The floor: slats across, and a spine along the middle.
      this.paint(RACK_DEEP, FINISH.metal);
      for (let i = 1; i < 7; i++) {
        const x = K.x0 + ((K.x1 - K.x0) * i) / 7;
        this.box(x - 0.5, y0, K.low - 0.25, x + 0.5, y1, K.low + 0.2);
      }
      this.box(K.x0, K.y - 0.6, K.low - 0.3, K.x1, K.y + 0.6, K.low + 0.15);
      // Mesh: wires up the outer side, a rail along its middle, and wires across each end.
      this.paint(RACK, FINISH.metal);
      for (let x = K.x0 + 2; x < K.x1 - 0.5; x += 2) this.quad(x - 0.12, y1, K.low, x + 0.12, y1, K.low, x + 0.12, y1, K.high, x - 0.12, y1, K.high);
      this.tube([K.x0, y1, (K.low + K.high) / 2, K.x1, y1, (K.low + K.high) / 2], [0.25, 0.25], 3);
      for (const x of [K.x0, K.x1]) for (let y = y0 + 1.6; y < y1 - 0.5; y += 1.6) this.quad(x, y - 0.12, K.low, x, y + 0.12, K.low, x, y + 0.12, K.high, x, y - 0.12, K.high);
    }
    // Its arms off the skid, and the braces from the skid up to its inner top rail.
    this.paint(RACK_DEEP, FINISH.metal);
    for (const x of [K.x0 + 4, K.x1 - 4]) {
      this.tube([x, 17, 1.6, x, y0, K.low], [0.55, 0.5], sides);
      if (!low) this.tube([x - 2, 17.2, 2.2, x + 1, y0, K.high], [0.4, 0.4], sides);
    }
    if (n >= 1) {
      for (const dy of [-1.4, 1.4]) {
        this.paint(SKI, FINISH.plastic);
        this.box(G.x0, K.y + dy - 0.9, 5.6, G.x1 - 4, K.y + dy + 0.9, 6.4);
        this.paint(SKI_TIP, FINISH.plastic);
        this.box(G.x1 - 4, K.y + dy - 0.9, 5.8, G.x1, K.y + dy + 0.9, 7.6);
        if (low) continue;
        // Toe piece and heel piece.
        this.paint(BINDING, FINISH.plastic);
        this.box(-21, K.y + dy - 0.7, 6.4, -18.5, K.y + dy + 0.7, 7.5);
        this.box(-13.5, K.y + dy - 0.7, 6.4, -10.5, K.y + dy + 0.7, 7.7);
      }
      if (!low) {
        this.paint(POLE, FINISH.metal);
        for (const dy of [-0.3, 0.3]) this.tube([K.x0 + 1, K.y + 2.9 + dy, 6.2, K.x1 - 0.5, K.y + 2.9 + dy, 6.6], [0.22, 0.2], 3);
      }
    }
    if (n >= 2) {
      this.paint(BOARD, FINISH.plastic);
      this.box(-34, K.y - 2.6, 6.6, -2, K.y + 2.6, 7.4);
      this.paint(BOARD_EDGE, FINISH.plastic);
      for (const x of [-30, -12]) {
        this.box(x, K.y - 1.8, 7.4, x + 4, K.y + 1.8, 8.6);
        // The highback, up off the binding's heel.
        if (!low) this.quad(x, K.y - 1.8, 7.4, x, K.y + 1.8, 7.4, x - 0.6, K.y + 1.8, 9.8, x - 0.6, K.y - 1.8, 9.8);
      }
    }
    if (n >= 1 && !low) {
      // Strapped down across the top, a buckle on each strap.
      const top = n >= 2 ? 8.7 : 7.8;
      for (const x of [-25, -8]) {
        this.paint(HARNESS, FINISH.cloth);
        this.box(x, y0 + 0.2, top, x + 1.2, y1 - 0.2, top + 0.35);
        this.paint(BUCKLE, FINISH.metal);
        this.box(x - 0.2, y1 - 1.8, top + 0.3, x + 1.4, y1 - 0.6, top + 0.7);
      }
    }
  }

  /**
   * What is fitted to its outside: the seam where the tail cone joins the cabin, the outline of each pilot's door, the
   * door handles, the antennas (a blade on the cowling, another under the belly, a whip back on the boom, the GPS dome),
   * the lights (a red beacon on the cowling and another under the tail cone, the landing light under the nose, red on
   * the left of the tail's wing and green on its right, white at the tail), the engine's intakes, the pitot tube, the
   * wire cutters over and under the windscreen, the tail skid, the cargo hook, and its registration on the boom.
   */
  private fittings(b: AircraftBuild): void {
    this.paint(INK, FINISH.rubber);
    this.skinThrough([[-24.3, ...cabinSection(-24.3)], [-23.7, ...cabinSection(-23.7)]], 12, 1.012, null, () => true);
    for (const side of [1, -1]) {
      this.paint(INK, FINISH.rubber);
      this.onHull(side, 30.4, 31, 14.6, 27, 0.12);
      this.onHull(side, 15, 31, 14.6, 15.2, 0.12);
      this.paint(STEEL, FINISH.metal);
      // The sliding door's handle, near its front edge (not while it is open), and the pilot's door's.
      for (const [x, z] of [[11.2, 25], [28, 21.5]] as const) {
        if (x < 14 && b.door) continue;
        const w = sectionHalfWidth(x + 1, z + 0.45, 1);
        this.box(x, side * (w - 0.1), z, x + 2.2, side * (w + 0.55), z + 0.9);
      }
    }
    this.paint(INK, FINISH.plastic);
    this.quad(17, 0, 49, 19.2, 0, 49, 15.2, 0, 54, 13.8, 0, 54);
    this.quad(2, 0, 10.7, -1, 0, 10.7, -3, 0, 6.6, -1.4, 0, 6.6);
    this.tube([-72, 0, 41.6, -76, 0, 49.5], [0.32, 0.18], 3);
    this.paint(WHITE, FINISH.plastic);
    this.drum(-10, 0, 49, 50.1, 1.6, 6);
    this.paint(LAMP, FINISH.lamp);
    this.drum(12, 0, 49, 50.7, 1.1, 6);
    this.box(-31.5, -1, 21.8, -29.5, 1, 23.2);
    this.paint(INK, FINISH.metal);
    this.box(41.5, -2.6, 13.2, 45.5, 2.6, 14.6);
    this.paint(LAMP_WHITE, FINISH.lamp);
    this.box(42, -2, 12.8, 45, 2, 13.2);
    // A small fin at each tip of the tail's wing, with its light: red on the left, green on the right.
    this.paint(BLUE_DEEP, FINISH.paint);
    for (const side of [1, -1]) this.quad(-89, side * 16, 35.5, -99.5, side * 16, 36.5, -100, side * 16, 42.5, -93, side * 16, 42);
    this.paint(LAMP, FINISH.lamp);
    this.box(-91.5, 16, 38.8, -89.5, 16.9, 40);
    this.paint(NAV_GREEN, FINISH.lamp);
    this.box(-91.5, -16.9, 38.8, -89.5, -16, 40);
    this.paint(LAMP_WHITE, FINISH.lamp);
    this.box(-116.4, -0.7, 39.4, -114.4, 0.7, 40.6);
    // The engine breathes through a grille each side of the cowling and the mouth at its front.
    for (const side of [1, -1]) {
      this.paint(INK, FINISH.rubber);
      this.quad(2, side * 9.06, 43.4, 14, side * 9.06, 43.4, 14, side * 9.06, 47.6, 2, side * 9.06, 47.6);
      this.paint(STEEL, FINISH.metal);
      for (const z of [44.3, 45.4, 46.5]) this.quad(2.4, side * 9.12, z, 13.6, side * 9.12, z, 13.6, side * 9.12, z + 0.38, 2.4, side * 9.12, z + 0.38);
    }
    this.paint(INK, FINISH.rubber);
    this.box(17.6, -6, 45.6, 19, 6, 48.4);
    this.paint(STEEL, FINISH.metal);
    this.tube([37, -4.5, 35.6, 49.5, -4.5, 35.6], [0.34, 0.26], 4);
    this.quad(39, 0, 36.6, 40.6, 0, 36.6, 35.6, 0, 44.6, 34.4, 0, 44.6);
    this.quad(45, 0, 14.4, 46.4, 0, 14.4, 41.6, 0, 6.8, 40.4, 0, 6.8);
    this.tube([-100, 0, 36.8, -106, 0, 31.5, -112, 0, 30.6], [0.6, 0.6, 0.5], 4);
    this.paint(INK, FINISH.metal);
    this.box(2, -1.4, 9.6, 5.4, 1.4, 10.9);
    this.box(3.3, -0.4, 8.2, 4.1, 0.4, 9.6);
    this.registration();
  }

  /**
   * Its registration in white block letters along each side of the boom, laid on the boom's own faces: from the nose
   * back on the left, and from the tail forward on the right, so it reads from either side.
   */
  private registration(): void {
    const px = 0.7;
    const letters = REGISTRATION.length * 4 - 1;
    this.paint(WHITE, FINISH.paint);
    for (const side of [1, -1]) {
      for (let i = 0; i < REGISTRATION.length; i++) {
        const glyph = GLYPHS[REGISTRATION[i]];
        for (let row = 0; row < 5; row++) {
          // From -1.4 to 2.1 over the boom's middle: no row across the edge between its faces at the middle.
          const z1 = 2.1 - row * px;
          const z0 = z1 - px;
          let c = 0;
          while (c < 3) {
            if (glyph[row][c] !== '1') {
              c++;
              continue;
            }
            let e = c;
            while (e < 3 && glyph[row][e] === '1') e++;
            // Columns counted along the way it reads.
            const a = i * 4 + c;
            const z = e - c;
            const at = (k: number): number => (side > 0 ? REGISTRATION_AT - k * px : REGISTRATION_AT - letters * px + k * px);
            const xa = at(a);
            const xb = at(a + z);
            this.quad(xa, this.boomSide(side, xa, z0), this.boomMiddle(xa) + z0, xb, this.boomSide(side, xb, z0), this.boomMiddle(xb) + z0, xb, this.boomSide(side, xb, z1), this.boomMiddle(xb) + z1, xa, this.boomSide(side, xa, z1), this.boomMiddle(xa) + z1);
            c = e;
          }
        }
      }
    }
  }

  /** The boom's middle `x` along it, between its first two rings (see `boom`). */
  private boomMiddle(x: number): number {
    return 34 + 4 * clamp((-30 - x) / 50, 0, 1);
  }

  /**
   * How far out the boom's own faces are on one side (`side` 1 the left), at `x` along it and `dz` over its middle,
   * just off them: its eight faces are not a circle, and not the same either side (see `tube`).
   */
  private boomSide(side: number, x: number, dz: number): number {
    const r = 6.4 - 2 * clamp((-30 - x) / 50, 0, 1);
    const out = side > 0 ? (dz >= 0 ? r - 0.577 * dz : r + 0.268 * dz) : dz >= 0 ? r - 0.268 * dz : r + 0.577 * dz;
    return side * (out + 0.07);
  }

  /**
   * Years of work on it, seen from outside: the exhaust's mouth burnt bronze and soot laid back from it over the roof
   * and along the top of the boom, oil weeping down both sides from under the gearbox, the paint chipped to the metal
   * low on the doors where boots and gear knock it and under the nose, and grime thrown up along the belly.
   */
  private patina(): void {
    const hash = (n: number): number => ((Math.imul(n * 2654435761 + 1013904223, 2246822519) >>> 0) % 10007) / 10007;
    this.paint(BRONZE, FINISH.metal);
    this.box(-21, -4.3, 42.2, -19.8, 4.3, 47.8);
    // Soot on the roof behind the exhaust, darkest nearest it, and on along the top of the boom.
    const roof = (x: number, k: number, side: number): [number, number, number] => {
      const [hw, hh, mid] = cabinSection(x);
      return [x, side * k * 0.5 * hw, mid + hh * (1 - k * 0.134) + 0.08];
    };
    for (const [x0, x1, k, colour] of [[-19.5, -24, 0.9, SOOT], [-24, -29, 0.75, SOOT_EDGE], [-29, -34, 0.5, BLUE_SOOT]] as const) {
      this.paint(colour, FINISH.paint);
      for (const side of [1, -1]) {
        const a = roof(x0, 0, side);
        const b = roof(x1, 0, side);
        const c = roof(x1, k * 0.8, side);
        const d = roof(x0, k, side);
        this.quad(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2]);
      }
    }
    const top = (x: number, k: number): [number, number, number] => {
      const r = 6.4 - 2 * clamp((-30 - x) / 50, 0, 1);
      // The boom's top faces either side of its top edge (see `boomSide`): not the same either side.
      return [x, k * r, this.boomMiddle(x) + r * (k >= 0 ? 1 - 0.27 * k : 1 + 0.577 * k) + 0.07];
    };
    for (const [x0, x1, colour] of [[-33, -38, SOOT_EDGE], [-38, -46, BLUE_SOOT]] as const) {
      this.paint(colour, FINISH.paint);
      for (const k of [0.3, -0.3]) {
        const a = top(x0, 0);
        const b = top(x1, 0);
        const c = top(x1, k * 0.7);
        const d = top(x0, k);
        this.quad(a[0], a[1], a[2], b[0], b[1], b[2], c[0], c[1], c[2], d[0], d[1], d[2]);
      }
    }
    for (const side of [1, -1]) {
      this.paint(OIL, FINISH.plastic);
      for (const [x, n] of [[-3, 1], [7, 2], [13, 3]] as const) {
        if (x === 13 && side > 0) continue;
        this.onHull(side, x, x + 0.6 + 0.3 * hash(n * 7 + side), 32 + 3 * hash(n + 11 * side), 40.6, 0.1);
      }
      // Chipped to the metal: low on the doors, and under the nose.
      this.paint(PRIMER, FINISH.metal);
      for (let i = 0; i < 6; i++) {
        const x = -5 + i * 3.2 + 1.6 * hash(i * 5 + side * 3);
        const z = 17.6 + 2.2 * hash(i * 3 + 40 + side);
        const w = 0.6 + 0.8 * hash(i + 90 + side);
        this.onHull(side, x, x + w, z, z + 0.4 + 0.5 * hash(i + 70), 0.11);
      }
      for (let i = 0; i < 3; i++) {
        const x = 43 + 1.6 * i + hash(i + 120 + side);
        const z = 15.5 + 2 * hash(i + 130 + side);
        this.onHull(side, x, x + 0.7, z, z + 0.5, 0.11);
      }
      // Grime thrown up along the belly, a ragged top to it.
      for (let i = 0; i < 6; i++) {
        const x = -20 + i * 9;
        const t = 14.4 + 1.6 * hash(i * 13 + side * 5);
        this.paint(i % 2 ? GRIME : GRIME_LIGHT, FINISH.paint);
        this.onHull(side, x, x + 9, 12.6, t, 0.09);
      }
      // The white band gone yellow aft, nearest the exhaust and the weather, fading forward.
      const [, bh, bm] = cabinSection(-16);
      this.paint(YELLOWED, FINISH.paint);
      this.onHull(side, -24, -15, bm - bh * 0.84, bm - bh * 0.52, 0.06);
      this.paint(YELLOWED_LIGHT, FINISH.paint);
      this.onHull(side, -15, -8, bm - bh * 0.84, bm - bh * 0.52, 0.06);
      // Scratched bright along the rails the door slides back on, and greyed by hands round its handle.
      this.paint(SCUFF, FINISH.metal);
      for (const [z, n] of [[35.2, 0], [16.4, 1]] as const) {
        for (let i = 0; i < 4; i++) {
          const x = -21 + i * 4 + 2 * hash(i * 17 + n * 31 + side);
          this.onHull(side, x, x + 1.6 + 1.4 * hash(i + n * 9 + side * 2), z, z + 0.16, 0.115);
        }
      }
      this.paint(GRIME_LIGHT, FINISH.paint);
      this.onHull(side, 9.6, 14, 23.6, 27.4, 0.085);
      // Dirt streaked back along the underside of the boom in the slipstream.
      this.paint(GRIME, FINISH.paint);
      for (const [x0, x1, dz] of [[-31, -52, -4.2], [-34, -64, -3.4], [-40, -58, -5]] as const) {
        const a0 = this.boomSide(side, x0, dz);
        const a1 = this.boomSide(side, x1, dz);
        const z0 = this.boomMiddle(x0) + dz;
        const z1 = this.boomMiddle(x1) + dz;
        this.quad(x0, a0, z0, x1, a1, z1, x1, a1, z1 + 0.35, x0, a0, z0 + 0.5);
      }
      // Snow packed onto the skid, round the cross tubes and on the shoes.
      this.paint(PACKED, FINISH.rime);
      for (const [x, w] of [[-13.5, 4], [22.6, 4.4], [-22, 2.6], [3, 2.2], [30, 3]] as const) {
        const y = side * 17;
        this.block(x, y - 1.45, 0.3, x + w, y + 1.45, 2.1 + 0.4 * hash(Math.round(x * 3) + side));
      }
    }
    // Speed tape over a repair on the fin's leading edge, and oil weeping down the fin from the tail rotor's gearbox.
    this.paint(TAPE, FINISH.metal);
    for (const side of [1, -1]) this.quad(-104.6, side * 1.26, 41, -106.4, side * 1.26, 41, -110.4, side * 1.26, 52, -108.6, side * 1.26, 52);
    this.paint(OIL, FINISH.plastic);
    this.quad(-111.2, 1.27, 40.5, -112.2, 1.27, 40.5, -112.4, 1.27, 47, -111.4, 1.27, 47);
  }

  /** A box from one corner to the other, whichever way round they are given, so its faces look out. */
  private block(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    this.box(Math.min(x0, x1), Math.min(y0, y1), Math.min(z0, z1), Math.max(x0, x1), Math.max(y0, y1), Math.max(z0, z1));
  }

  /**
   * More of what a working aircraft has on it, seen from outside: the rescue hoist over the right-hand door, the
   * mirrors on their stalks at the nose for Kai to see the skids and the hook, the searchlight under the chin, panel
   * seams and their rivets on the cabin and along the boom, an access panel on each side of the cowling with its
   * fasteners (the left one a replacement, not quite the same blue), and the warning stripes round the boom by the
   * tail rotor.
   */
  private details(): void {
    // The hoist: two struts off the roof over the right door, the hoist on them with its drum, the cable and hook.
    const right = -1;
    this.paint(STEEL, FINISH.metal);
    for (const x of [-1, 8]) {
      const w = sectionHalfWidth(x, 39, 1);
      this.tube([x, right * (w - 0.6), 39, x + 0.6, right * 21.2, 40.6], [0.5, 0.42], 4);
    }
    this.paint(INK, FINISH.metal);
    this.block(-2, right * 23.4, 39.4, 11, right * 19.8, 42.2);
    this.paint(STEEL, FINISH.metal);
    this.block(3.6, right * 23.6, 39.2, 6.4, right * 19.6, 42.4);
    this.paint(LAMP, FINISH.paint);
    this.block(-2.2, right * 23.5, 41.6, 0.2, right * 19.7, 42.3);
    this.paint(BLADE, FINISH.metal);
    this.block(10, right * 21.8, 35.4, 10.5, right * 21.3, 39.4);
    this.paint(STEEL, FINISH.metal);
    this.block(9.4, right * 22.3, 34.2, 11.1, right * 20.8, 35.4);
    // The mirrors on their stalks either side of the nose, and the searchlight under the chin on the right.
    for (const side of [1, -1]) {
      const w = sectionHalfWidth(41, 21, 1);
      this.paint(INK, FINISH.metal);
      this.tube([41, side * (w - 0.4), 21, 46.5, side * 14.2, 24.2], [0.32, 0.28], 4);
      this.block(46, side * 12.4, 23, 47, side * 16.4, 26.4);
      this.paint(MIRROR, FINISH.metal);
      this.block(47, side * 12.7, 23.3, 47.25, side * 16.1, 26.1);
    }
    this.paint(INK, FINISH.metal);
    this.drum(34, -6, 8.4, 11.4, 2, 8);
    this.paint(LAMP_WHITE, FINISH.lamp);
    this.drum(34, -6, 8.1, 8.4, 1.6, 8);
    // Panel seams on the cabin's sides: where the tail cone joins, either side of the door, and before the nose.
    for (const side of [1, -1]) {
      this.paint(INK, FINISH.rubber);
      for (const x of [-14, 15.5, 31]) this.onHull(side, x, x + 0.22, 12.8, 37, 0.1);
      // Rivets along the seams, and along the top of the white band.
      this.paint(RIVET, FINISH.metal);
      for (const x of [-14, 15.5]) for (let z = 15; z <= 35; z += 2.4) this.onHull(side, x - 0.55, x - 0.15, z, z + 0.4, 0.12);
      for (let x = -22; x <= 36; x += 2.6) {
        if (x > -7 && x < 15 && side > 0) continue;
        const [, hh, mid] = cabinSection(x);
        const z = mid - hh * 0.5 + 0.4;
        this.onHull(side, x, x + 0.4, z, z + 0.4, 0.12);
      }
      // The access panel on the side of the cowling, behind the grille: the left one a replacement, a shade off.
      const y = side * 9.09;
      if (side > 0) {
        this.paint(BLUE_ODD, FINISH.paint);
        this.quad(-14, y, 43.2, 0.5, y, 43.2, 0.5, y, 48, -14, y, 48);
      }
      this.paint(INK, FINISH.rubber);
      const y2 = side * 9.12;
      this.quad(-14, y2, 43, 0.6, y2, 43, 0.6, y2, 43.25, -14, y2, 43.25);
      this.quad(-14, y2, 47.95, 0.6, y2, 47.95, 0.6, y2, 48.2, -14, y2, 48.2);
      this.quad(-14, y2, 43, -13.75, y2, 43, -13.75, y2, 48.2, -14, y2, 48.2);
      this.quad(0.35, y2, 43, 0.6, y2, 43, 0.6, y2, 48.2, 0.35, y2, 48.2);
      this.paint(STEEL, FINISH.metal);
      for (const [x, z] of [[-13, 43.7], [-0.4, 43.7], [-13, 47.2], [-0.4, 47.2], [-6.7, 43.7], [-6.7, 47.2]] as const) {
        this.quad(x, y2 + side * 0.02, z, x + 0.5, y2 + side * 0.02, z, x + 0.5, y2 + side * 0.02, z + 0.5, x, y2 + side * 0.02, z + 0.5);
      }
      // A row of rivets along the middle of the boom.
      this.paint(RIVET, FINISH.metal);
      for (let x = -33; x >= -100; x -= 3.4) {
        if (side > 0 && x < REGISTRATION_AT + 1 && x > REGISTRATION_AT - 16) continue;
        if (side < 0 && x < REGISTRATION_AT + 1 && x > REGISTRATION_AT - 16) continue;
        const a = this.boomSide(side, x, -2.6);
        const z = this.boomMiddle(x) - 2.6;
        this.quad(x, a, z, x - 0.45, a, z, x - 0.45, a, z + 0.45, x, a, z + 0.45);
      }
    }
    // Warning stripes round the boom before the tail rotor: red, white, red.
    const along = (x: number): [number, number] => [38 + (3 * (-80 - x)) / 32, 4.4 - (1.2 * (-80 - x)) / 32 + 0.08];
    for (const [x0, x1, colour] of [[-92, -94.5, RED], [-94.5, -97, WHITE], [-97, -99.5, RED]] as const) {
      const [z0, r0] = along(x0);
      const [z1, r1] = along(x1);
      this.paint(colour, FINISH.paint);
      this.tube([x0, 0, z0, x1, 0, z1], [r0, r1], 8);
    }
  }

  /**
   * A panel laid on the hull's skin on one side (`side` 1 the left), from `x0` to `x1` along it and `z0` to `z1` up,
   * `out` off it: broken where the skin's faces meet, so it lies on them.
   */
  private onHull(side: number, x0: number, x1: number, z0: number, z1: number, out: number): void {
    const [, hh, mid] = cabinSection((x0 + x1) / 2);
    const zs = [z0];
    for (let k = -2; k <= 2; k++) {
      const z = mid + hh * Math.sin((k / 12) * Math.PI * 2);
      if (z > z0 + 0.05 && z < z1 - 0.05) zs.push(z);
    }
    zs.push(z1);
    const y = (x: number, z: number): number => side * (sectionHalfWidth(x, z, 1) + out);
    for (let i = 1; i < zs.length; i++) {
      const za = zs[i - 1];
      const zb = zs[i];
      this.quad(x0, y(x0, za), za, x1, y(x1, za), za, x1, y(x1, zb), zb, x0, y(x0, zb), zb);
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

  /**
   * Two skids on their cross tubes, turned up at the front; on each a snow shoe under each cross tube, worn bright on
   * top, and a step by the door where whoever climbs in puts a boot.
   */
  private skids(b: AircraftBuild): void {
    const sides = b.low ? 3 : 5;
    for (const side of [1, -1]) {
      const y = side * 17;
      this.paint(STEEL, FINISH.metal);
      this.tube([-28, y, 1.2, -6, y, 1.2, 34, y, 1.2, 42, y, 4.4, 46, y, 9], [1.3, 1.3, 1.3, 1.3, 1.2], sides);
      for (const x of [-12, 24]) this.tube([x, y, 1.2, x + 1, side * 14, 9, x + 2, side * 9, 13], [1.1, 1.1, 1.1], sides);
      if (b.low) continue;
      this.paint(RACK_DEEP, FINISH.metal);
      for (const x of [-17, 19]) this.box(x, side * 14.2, 0, x + 10, side * 19.8, 0.7);
      this.paint(SCUFF, FINISH.metal);
      for (const x of [-17, 19]) this.box(x + 1, side * 15, 0.7, x + 9, side * 19, 0.78);
      this.paint(STEEL, FINISH.metal);
      this.box(7, y, 2.2, 13, side * 20.6, 2.7);
      for (const x of [7.4, 11.8]) this.box(x, side * 17.6, 0.9, x + 0.8, side * 18.4, 2.2);
    }
  }

  /**
   * The mast and the main rotor's head: the swashplate on the mast and the cap over the hub, and its four blades as
   * far round as they have turned, each in its grip with a pitch link down to the swashplate, the steel strip along
   * its leading edge, and its tip painted.
   */
  private head(b: AircraftBuild): void {
    const H = AIRCRAFT.hub;
    const R = AIRCRAFT.rotor;
    this.paint(INK, FINISH.metal);
    this.tube([H.x, 0, 48, H.x, 0, H.z], [2.4, 2], b.low ? 4 : 6);
    this.box(H.x - 4, -4, H.z - 1, H.x + 4, 4, H.z + 2);
    if (!b.low) {
      this.paint(STEEL, FINISH.metal);
      this.drum(H.x, 0, 50.4, 51.4, 4, 8);
      this.paint(INK, FINISH.metal);
      this.drum(H.x, 0, H.z + 2, H.z + 3.2, 2.6, 6);
    }
    // Each blade droops a little toward its tip when it turns slowly.
    const droop = (1 - clamp(b.rotor, 0, 1)) * 0.05;
    for (let k = 0; k < 4; k++) {
      this.push();
      this.translate(H.x, 0, H.z + 0.6);
      this.rotZ(b.blades + (k * Math.PI) / 2);
      this.rotY(-droop);
      this.paint(BLADE, FINISH.plastic);
      if (b.low) this.box(3, -2.4, -0.35, R, 2.4, 0.35);
      else {
        this.box(8, -2.4, -0.35, R - 5, 2.4, 0.35);
        this.paint(TIP, FINISH.paint);
        this.box(R - 5, -2.4, -0.36, R, 2.4, 0.36);
        // It turns toward its left (+y): that edge leads.
        this.paint(STEEL, FINISH.metal);
        this.box(14, 2, -0.4, R - 5, 2.55, 0.4);
        this.box(2.5, -2.9, -0.9, 8, 2.9, 0.9);
        this.tube([3, 2, 51.4 - (H.z + 0.6), 5, 2.6, -0.8], [0.35, 0.35], 3);
      }
      this.pop();
    }
  }

  /** The tail rotor on the left of the fin, turned as far as it has gone: its tips painted red and white, and its hub. */
  private tailRotor(b: AircraftBuild): void {
    this.paint(INK, FINISH.metal);
    this.box(-114, 1, 47, -110, 4, 51);
    for (let k = 0; k < 2; k++) {
      this.push();
      this.translate(-112, 4.6, 49);
      // Its axle is across the aircraft: the blades turn in the plane of the fin.
      this.basis(0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -1, 0);
      this.rotZ(b.tail + k * Math.PI);
      this.paint(BLADE, FINISH.plastic);
      if (b.low) this.box(0, -1.4, -0.3, 13, 1.4, 0.3);
      else {
        this.box(0, -1.4, -0.3, 11, 1.4, 0.3);
        this.paint(RED, FINISH.paint);
        this.box(11, -1.4, -0.31, 12, 1.4, 0.31);
        this.paint(WHITE, FINISH.paint);
        this.box(12, -1.4, -0.31, 13, 1.4, 0.31);
      }
      this.pop();
    }
    if (!b.low) {
      this.push();
      this.translate(-112, 4.6, 49);
      this.basis(0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -1, 0);
      this.paint(STEEL, FINISH.metal);
      this.drum(0, 0, -1.4, 0.2, 1.3, 6);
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
