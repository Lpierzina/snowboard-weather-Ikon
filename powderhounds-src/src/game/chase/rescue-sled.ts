// The patrol's rescue sled as a solid figure: a shell with an upturned nose, the handles at its tail, and whoever
// is packaged in it: bagged to the chin, strapped down three times, head blocked either side. What pulls it is
// part of the pose: two rigid bars to a machine's hitch, or a rope to the hand of whoever is hauling it.
// The same vertex layout as the other machines; it goes where the rules put it.
// Pure numbers: no Phaser, no DOM, no WebGL.

import { FINISH, MACHINE_VERTEX, MachineMesh, clamp, mix, rgb, rgbOf, type RGB } from './machine-mesh';

/** One rescue sled for one frame. Angles are radians; lengths are world units. */
export interface RescueSledPose {
  /** Names the sled from frame to frame. */
  id: string;
  /** The point of the map under the middle of it. */
  x: number;
  y: number;
  /** Map angle its nose points along: 0 east, +pi/2 south. */
  heading: number;
  /** Along its heading, in world units a second. Left out, it is taken from how it has moved. */
  speed?: number;
  /** Left out, it lies as the snow under it lies. */
  pitch?: number;
  roll?: number;
  /**
   * Who is packaged in it: the colours of their hat and of the bag they are in, as 0xRRGGBB. Null or left out,
   * it is empty: the bag rolled, the straps buckled over it.
   */
  patient?: { hat?: number; bag?: number } | null;
  /**
   * What is pulling it: a point of the world its nose is made fast to. `bars` are the two rigid shafts that go
   * on a machine's hitch; `rope` is a line to a hand. Null or left out, the bars are folded back along it.
   */
  tow?: { x: number; y: number; z: number; kind: 'bars' | 'rope' } | null;
  /**
   * Whoever or whatever it is made fast to, as a place on the map. Only a view that draws its figures larger
   * than life reads it (the Dimensional Map): the sled keeps its distance from this point as everything grows.
   */
  anchor?: { x: number; y: number } | null;
  /** The snow under it: 0 packed hard, 1 deep and loose. */
  powder?: number;
  /** False draws the sled alone: nothing pressed into the snow behind it. */
  effects?: boolean;
  reduced?: boolean;
}

/** The sled's own measurements, in its own axes: x toward the nose, z up from the snow. */
export const RESCUE_SLED = {
  length: 80,
  width: 24,
  /** A sphere that holds the sled and whoever is in it (not what pulls it). */
  bound: { radius: 46, height: 9 },
  /** The ring on the nose that the bars and the rope are made fast to, and the bar across the tail handles. */
  nose: { x: 38, y: 0, z: 9 },
  handle: { x: -41, y: 0, z: 20 },
  /** How long the bars are: what a hitch holds the nose off by. */
  bars: 30,
} as const;

/** Where the sled's nose ring is on the mountain. `ground` is the snow under the middle of the sled. */
export function rescueSledNose(pose: Pick<RescueSledPose, 'x' | 'y' | 'heading'>, ground: number): { x: number; y: number; z: number } {
  return { x: pose.x + Math.cos(pose.heading) * RESCUE_SLED.nose.x, y: pose.y + Math.sin(pose.heading) * RESCUE_SLED.nose.x, z: ground + RESCUE_SLED.nose.z };
}

export const RESCUE_SLED_VERTEX = MACHINE_VERTEX;
export const RESCUE_SLED_MAX_VERTICES = 2700;

// In the colours of its sprite (art/atlas.ts).
const SHELL = rgb('#e8641f');
const SHELL_DEEP = rgb('#a8420f');
const DECK = rgb('#2a3446');
const STEEL = rgb('#9aa6b8');
const STEEL_DEEP = rgb('#566178');
const INK = rgb('#0f1a2c');
const STRAP = rgb('#ffb02e');
const BAG = rgb('#1f9d8b');
const HAT = rgb('#8d5bd6');
const SKIN = rgb('#e9b48f');
const PAD = rgb('#fff3de');
const PACK = rgb('#b7362a');
const ROPE = rgb('#18222f');

/** x, half width, the keel and the rim there: tail to nose. */
const HULL: readonly (readonly number[])[] = [
  [-39, 8.6, 1.4, 7.2], [-31, 11, 0, 7.6], [8, 11.4, 0, 7.8], [25, 9.8, 0.5, 8.2], [34, 6.4, 3, 9.2], [39.4, 2.8, 6.6, 10],
];
/** x, half width, half height and middle of the bag there: feet to collar. */
const COCOON: readonly (readonly number[])[] = [
  [-31, 1, 1, 8.2], [-28.5, 5.6, 4, 8.4], [-10, 8, 5, 9.2], [5, 8.6, 5.3, 9.5], [12.5, 7.4, 4.7, 9.3], [16, 3.8, 3.2, 9.1],
];

/** Everything the mesh is drawn from. The same numbers give the same mesh. */
export interface RescueSledBuild {
  heading: number;
  pitch: number;
  roll: number;
  /** How far it has settled into the snow. */
  sink: number;
  patient: { hat: RGB; bag: RGB } | null;
  /** What pulls it, as a map offset (east, south, up) from the snow under the middle of the sled. */
  tow: { dx: number; dy: number; dz: number; kind: 'bars' | 'rope' } | null;
  low: boolean;
  /** The snow at a map offset from the sled, relative to the snow under it. */
  ground(dx: number, dy: number): number;
}

export class RescueSledMesh extends MachineMesh {
  /** Points of the sled as built, as map offsets from the snow under it: the nose ring, the handle bar, the head, and where the tow ends. */
  readonly marks = { nose: new Float64Array(3), handle: new Float64Array(3), head: new Float64Array(3), towEnd: new Float64Array(3) };
  private readonly to = new Float64Array(3);

  constructor() {
    super(RESCUE_SLED_MAX_VERTICES);
  }

  build(b: RescueSledBuild): void {
    this.begin(b.heading, b.pitch, b.roll);
    // It lies on its keel: raised until the snow under its nose, its tail and its sides is touched.
    let lift = -Infinity;
    for (const [x, y] of [[26, 0], [-34, 0], [-6, 9], [-6, -9]]) lift = Math.max(lift, this.clearance(x, y, 0, b.ground));
    this.raise(lift - b.sink);

    this.hull(b);
    if (b.patient) this.packaged(b, b.patient);
    else this.stowed(b);
    this.handles(b);
    this.tow(b);
    this.mark(this.marks.nose, RESCUE_SLED.nose.x, 0, RESCUE_SLED.nose.z);
    this.mark(this.marks.handle, RESCUE_SLED.handle.x, 0, RESCUE_SLED.handle.z);
    this.opaque = this.count;
    this.measure();
  }

  /** The shell: keel, sides and rim, a deck inside it, runners under it. */
  private hull(b: RescueSledBuild): void {
    for (let i = 1; i < HULL.length; i++) {
      const a = HULL[i - 1];
      const c = HULL[i];
      const ka = Math.max(0.6, a[1] - 2.6);
      const kc = Math.max(0.6, c[1] - 2.6);
      this.paint(SHELL_DEEP, FINISH.plastic);
      this.quad(a[0], ka, a[2], a[0], -ka, a[2], c[0], -kc, c[2], c[0], kc, c[2]);
      for (const side of [1, -1]) {
        this.paint(SHELL, FINISH.paint);
        this.quad(a[0], side * ka, a[2], c[0], side * kc, c[2], c[0], side * c[1], c[3], a[0], side * a[1], a[3]);
      }
      this.paint(DECK, FINISH.rubber);
      this.quad(a[0], a[1] - 0.8, a[3] - 2.4, a[0], -(a[1] - 0.8), a[3] - 2.4, c[0], -(c[1] - 0.8), c[3] - 2.4, c[0], c[1] - 0.8, c[3] - 2.4);
    }
    const tail = HULL[0];
    this.paint(SHELL, FINISH.paint);
    this.quad(tail[0], tail[1], tail[3], tail[0], -tail[1], tail[3], tail[0], -(tail[1] - 2.6), tail[2], tail[0], tail[1] - 2.6, tail[2]);
    if (!b.low) {
      // The two runners it tracks on, and the rail round its rim.
      this.paint(STEEL_DEEP, FINISH.metal);
      for (const side of [1, -1]) this.box(-30, side * 6 - 0.5, -1.1, 22, side * 6 + 0.5, 0.2);
      this.paint(STEEL, FINISH.metal);
      for (const side of [1, -1]) this.tube([-38, side * 9.4, 7.6, -31, side * 11.6, 8, 8, side * 12, 8.2, 25, side * 10.4, 8.6, 34, side * 6.8, 9.6], [0.55, 0.55, 0.55, 0.55, 0.55], 3);
    }
  }

  /** Someone in it: bagged to the chin, three straps over them, their head between its blocks. */
  private packaged(b: RescueSledBuild, look: { hat: RGB; bag: RGB }): void {
    const sides = b.low ? 5 : 8;
    for (let i = 0; i < COCOON.length; i++) {
      const [x, hw, hh, z] = COCOON[i];
      this.ring(i % 2 ? this.ringB : this.ringA, x, 0, z, 0, hw, 0, 0, 0, hh);
      if (i > 0) {
        this.paint(look.bag, FINISH.cloth);
        this.skin(i % 2 ? this.ringA : this.ringB, i % 2 ? this.ringB : this.ringA, sides);
      }
    }
    // The straps, standing a little proud of the bag, each with its buckle.
    for (const x of b.low ? [-3] : [-21, -3, 9.5]) {
      const t = clamp((x + 28.5) / 41, 0, 1);
      const hw = mix(6.4, 8.9, Math.min(1, t * 2.2));
      const hh = mix(4.5, 5.6, Math.min(1, t * 2.2));
      this.paint(STRAP, FINISH.cloth);
      this.ring(this.ringA, x - 1.3, 0, 9.3, 0, hw + 0.25, 0, 0, 0, hh + 0.25);
      this.ring(this.ringB, x + 1.3, 0, 9.3, 0, hw + 0.25, 0, 0, 0, hh + 0.25);
      this.skin(this.ringA, this.ringB, b.low ? 5 : 6);
      if (b.low) continue;
      this.paint(STEEL, FINISH.metal);
      this.box(x - 1.5, -1.5, 9.3 + hh + 0.1, x + 1.5, 1.5, 9.3 + hh + 0.9);
    }
    // The head: a face, a hat pulled down, and a block either side so it cannot roll.
    const head: readonly (readonly [number, number, RGB])[] = [[16.4, 2.6, SKIN], [18.6, 4, SKIN], [22, 4.3, SKIN], [23, 4.5, look.hat], [26.6, 3.6, look.hat], [28, 0.7, look.hat]];
    for (let i = 0; i < head.length; i++) {
      const [x, r] = head[i];
      this.ring(i % 2 ? this.ringB : this.ringA, x, 0, 10.4, 0, r, 0, 0, 0, r * 0.94);
      if (i > 0) {
        this.paint(head[i][2], FINISH.cloth);
        this.skin(i % 2 ? this.ringA : this.ringB, i % 2 ? this.ringB : this.ringA, b.low ? 5 : 7);
      }
    }
    this.paint(PAD, FINISH.cloth);
    for (const side of [1, -1]) this.box(17, side * 5.2, 5.6, 27, side * 8.4, 12.4);
    this.mark(this.marks.head, 23, 0, 14.6);
  }

  /** Nobody in it: the bag rolled at the tail, the patrol's pack ahead of it, the straps buckled flat across. */
  private stowed(b: RescueSledBuild): void {
    this.paint(BAG, FINISH.cloth);
    this.ring(this.ringA, -27, 0, 8.6, 0, 8.4, 0, 0, 0, 3.4);
    this.ring(this.ringB, -17, 0, 8.6, 0, 8.4, 0, 0, 0, 3.4);
    this.skin(this.ringA, this.ringB, b.low ? 5 : 8);
    this.quad(-27, 8.4, 8.6, -27, 0, 12, -27, -8.4, 8.6, -27, 0, 5.2);
    this.quad(-17, 8.4, 8.6, -17, 0, 12, -17, -8.4, 8.6, -17, 0, 5.2);
    this.paint(PACK, FINISH.cloth);
    this.box(-8, -7, 5.4, 8, 7, 11.4);
    this.paint(PAD, FINISH.cloth);
    this.box(-1.4, -7.2, 5.4, 1.4, 7.2, 11.6);
    if (!b.low) {
      this.paint(STRAP, FINISH.cloth);
      for (const x of [-22, 14]) this.box(x - 1.2, -10, 5.2, x + 1.2, 10, x < 0 ? 12.3 : 6);
    }
    this.mark(this.marks.head, 23, 0, 9);
  }

  /** The handles at the tail, for whoever steadies it from behind. */
  private handles(b: RescueSledBuild): void {
    this.paint(STEEL, FINISH.metal);
    const sides = b.low ? 3 : 4;
    const H = RESCUE_SLED.handle;
    for (const side of [1, -1]) this.tube([-33, side * 9.6, 7.4, -38, side * 9, 13, H.x, side * 8.4, H.z], [0.8, 0.8, 0.8], sides);
    this.tube([H.x, -8.4, H.z, H.x, 8.4, H.z], [0.8, 0.8], sides);
    if (!b.low) {
      this.paint(INK, FINISH.rubber);
      this.tube([H.x, -5.5, H.z, H.x, 5.5, H.z], [1.15, 1.15], 4);
    }
  }

  /** What it is pulled by: two shafts to a hitch, a rope to a hand, or the shafts folded back when it stands alone. */
  private tow(b: RescueSledBuild): void {
    const N = RESCUE_SLED.nose;
    const sides = b.low ? 3 : 4;
    this.paint(STEEL_DEEP, FINISH.metal);
    this.box(N.x - 1.6, -1.4, N.z - 1.2, N.x + 1, 1.4, N.z + 1.2);
    const to = this.to;
    if (!b.tow) {
      // Folded back along the rim, and lashed.
      this.paint(STEEL, FINISH.metal);
      for (const side of [1, -1]) this.tube([N.x - 5, side * 5.4, N.z + 1.4, 8, side * 12.6, 10.4], [0.7, 0.7], sides);
      this.mark(this.marks.towEnd, N.x, 0, N.z);
      return;
    }
    this.unmap(to, b.tow.dx, b.tow.dy, b.tow.dz);
    // Never drawn back through the sled: whatever pulls it is ahead of its nose.
    const tx = Math.max(N.x + 4, to[0]);
    const ty = to[1];
    const tz = to[2];
    if (b.tow.kind === 'bars') {
      this.paint(STEEL, FINISH.metal);
      for (const side of [1, -1]) this.tube([N.x - 5, side * 5.4, N.z + 0.6, mix(N.x, tx, 0.82), mix(side * 5.4, ty + side * 1.6, 0.82), mix(N.z, tz, 0.82), tx, ty, tz], [0.8, 0.8, 0.8], sides);
      this.paint(STRAP, FINISH.paint);
      this.box(tx - 1.6, ty - 1.8, tz - 1.2, tx + 1.2, ty + 1.8, tz + 1.2);
    } else {
      // A rope hangs: lower in the middle the slacker it is.
      const far = Math.hypot(tx - N.x, ty, tz - N.z);
      const sag = clamp((RESCUE_SLED.bars * 1.5 - far) * 0.16, 0.6, 5);
      this.paint(ROPE, FINISH.cloth);
      this.tube([N.x, 0, N.z, mix(N.x, tx, 0.5), ty * 0.5, mix(N.z, tz, 0.5) - sag, tx, ty, tz], [0.5, 0.5, 0.5], 3);
    }
    this.mark(this.marks.towEnd, tx, ty, tz);
  }
}

/** The colours of whoever is in the sled, from a pose. */
export function rescueSledLook(patient: RescueSledPose['patient']): { hat: RGB; bag: RGB } | null {
  if (!patient) return null;
  return { hat: patient.hat === undefined ? HAT : rgbOf(patient.hat), bag: patient.bag === undefined ? BAG : rgbOf(patient.bag) };
}
