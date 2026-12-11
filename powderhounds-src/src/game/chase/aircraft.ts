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
export const AIRCRAFT_MAX_VERTICES = 2400;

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

/** x, half width, half height and middle of the cabin there: the tail cone to the nose. */
const CABIN: readonly (readonly number[])[] = [
  [-34, 6, 7, 33], [-24, 13, 13, 30], [-10, 17.5, 17, 28], [10, 18, 17.5, 27.5], [26, 16.5, 16, 26], [38, 12, 12.5, 24], [46, 6.5, 7.5, 22], [50, 1, 1.5, 21],
];
/** From here forward the upper half of the cabin is its glass. */
const GLASS_FROM = 22;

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
  low: boolean;
  /** The snow at a map offset from its middle, relative to the snow under it. */
  ground(dx: number, dy: number): number;
}

export class AircraftMesh extends MachineMesh {
  /** The hub of the main rotor as built, as a map offset from the snow under it. */
  readonly marks = { hub: new Float64Array(3) };

  constructor() {
    super(AIRCRAFT_MAX_VERTICES);
  }

  build(b: AircraftBuild): void {
    this.begin(b.heading, b.pitch, b.roll);
    // On the ground it stands on its skids wherever the snow under them is highest; in the air at its height.
    let lift = -Infinity;
    for (const [x, y] of [[40, 16], [40, -16], [-24, 16], [-24, -16]]) lift = Math.max(lift, this.clearance(x, y, 0, b.ground));
    this.raise(Math.max(lift, 0) + Math.max(0, b.agl));
    this.cabin(b);
    this.boom(b);
    this.skids(b);
    this.head(b);
    this.tailRotor(b);
    this.mark(this.marks.hub, AIRCRAFT.hub.x, 0, AIRCRAFT.hub.z);
    this.opaque = this.count;
    // Turning fast, the blades are a blur: a disc of glass over the cabin.
    if (b.rotor > 0.35) this.disc(b);
    this.measure();
  }

  /** The cabin, face by face: the glass across the top of the nose, the white band and the dark belly under the blue. */
  private cabin(b: AircraftBuild): void {
    const a = this.ringA;
    const c = this.ringB;
    const sides = b.low ? 8 : 12;
    const step = 12 / sides;
    for (let i = 0; i < CABIN.length; i++) {
      const [x, hw, hh, z] = CABIN[i];
      this.ring(i % 2 ? c : a, x, 0, z, 0, hw, 0, 0, 0, hh);
      if (i === 0) continue;
      const from = i % 2 ? a : c;
      const to = i % 2 ? c : a;
      const front = (CABIN[i - 1][0] + x) / 2 >= GLASS_FROM;
      for (let f = 0; f < sides; f++) {
        const k0 = Math.round(f * step) % 12;
        const k1 = Math.round((f + 1) * step) % 12;
        // How high the face is round the cabin: 1 the top, -1 the belly.
        const v = Math.sin(((k0 + k1 + (k1 < k0 ? 12 : 0)) / 2 / 12) * Math.PI * 2);
        if (front && v > -0.05) this.paint(GLASS, FINISH.glass);
        else if (v < -0.55) this.paint(BLUE_DEEP, FINISH.paint);
        else if (v < -0.3) this.paint(WHITE, FINISH.paint);
        else this.paint(BLUE, FINISH.paint);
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
