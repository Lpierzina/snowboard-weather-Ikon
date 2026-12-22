// What stands and lies on the snow of a rescue, as solid figures for the follow camera: the red pennant on its wand
// that marks where Moxie says to dig (and the Lead's flags by the rocks on her day off), whoever has been dug out and
// lies wrapped by the hole, whoever waits at the landing site in a bivvy bag, and the snow thrown out of a hole.
// Like Moxie, the riders and the squirrels they are lit triangles, seen from wherever the camera stands, so a flag
// is a flag from behind it and a patient is somebody lying there, not a card turned to the lens.
//
// Each is built in its own space: +x the way it faces (a pennant streams along +x, someone lying has their head at
// +x, someone sitting looks along +x), +y across, +z up, the snow at z 0, in the units the painted figures are drawn
// in (a standing person is about fifty tall). Each look is built once and kept; the scene sets it down where it is.
// Pure numbers: no Phaser, no DOM, no WebGL.

/** Position, normal and colour: nine floats a vertex, the same layout as the dog's, the riders' and the squirrels'. */
export const RESCUE_FIGURE_VERTEX = 9;

export interface SolidFigure {
  data: Float32Array;
  /** Vertices. */
  count: number;
}

type RGB = readonly [number, number, number];
type P = readonly [number, number, number];
const rgb = (hex: string): RGB => [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255];
const rgbOf = (n: number): RGB => [((n >> 16) & 255) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
const mix = (a: RGB, b: RGB, k: number): RGB => [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k];
const TAU = Math.PI * 2;

const SNOW = rgb('#f4f8ff');
const SNOW_SHADE = rgb('#c3d0e6');
const WAND = rgb('#f2f4f8');
const INK = rgb('#1b2233');
const RED = rgb('#e5484d');
const RED_DEEP = rgb('#b8323a');
const SKIN = rgb('#e9b48f');
const SKIN_DEEP = rgb('#c98f6b');
const EYE = rgb('#14121a');
const MAT = rgb('#2a3446');
const MAT_EDGE = rgb('#3d4c66');
const FOIL = rgb('#f2c94e');
const FOIL_DEEP = rgb('#c8862a');
const TROUSER = rgb('#2c3a55');
const BOOT = rgb('#1b2233');
const BAG = rgb('#1f9d8b');
const BAG_DEEP = rgb('#167565');
const STRAP = rgb('#ffb02e');

/** The jackets the four came up the mountain in. */
const JACKETS = [rgb('#8d5bd6'), rgb('#2f7fd0'), rgb('#d6475b'), rgb('#3aa66a'), rgb('#e58a2e')] as const;
/** Their hats, the same ones the sled shows them in (vehicle-poses.ts). */
const HATS = [0xf2c14e, 0xe8eef6, 0x5b6f96, 0x3f6ea8, 0x22324e, 0xe58fb1, 0xe5484d, 0xff9ec2, 0x2a3550, 0x49d6c4].map(rgbOf);
const pick = <T>(list: readonly T[], n: number): T => list[((Math.round(n) % list.length) + list.length) % list.length];

type Paint = (nx: number, ny: number, nz: number) => RGB;

class Build {
  readonly out: number[] = [];

  private vertex(p: P, nx: number, ny: number, nz: number, c: RGB): void {
    this.out.push(p[0], p[1], p[2], nx, ny, nz, c[0], c[1], c[2]);
  }

  /**
   * A rounded lump: `rx` along its own length, `ry` across, `rz` deep, its length tipped up by `tilt` radians from
   * level. `paint` is asked for a colour by which way a face looks in the lump's own space.
   */
  blob(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, tilt: number, paint: Paint, segs = 8, lats = 6): void {
    const ct = Math.cos(tilt);
    const st = Math.sin(tilt);
    const ring = (i: number, j: number): number[] => {
      const phi = -Math.PI / 2 + (Math.PI * i) / lats;
      const theta = (TAU * j) / segs;
      const ux = Math.sin(phi);
      const uy = Math.cos(phi) * Math.cos(theta);
      const uz = Math.cos(phi) * Math.sin(theta);
      const px = ux * rx;
      const pz = uz * rz;
      let nx = ux / rx;
      let ny = uy / ry;
      let nz = uz / rz;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      return [cx + px * ct - pz * st, cy + uy * ry, cz + px * st + pz * ct, nx * ct - nz * st, ny, nx * st + nz * ct, nx, ny, nz];
    };
    for (let i = 0; i < lats; i++) {
      for (let j = 0; j < segs; j++) {
        const a = ring(i, j);
        const b = ring(i, j + 1);
        const c = ring(i + 1, j + 1);
        const d = ring(i + 1, j);
        const face = (p: number[], q: number[], r: number[]): void => {
          const colour = paint((p[6] + q[6] + r[6]) / 3, (p[7] + q[7] + r[7]) / 3, (p[8] + q[8] + r[8]) / 3);
          for (const v of [p, q, r]) this.vertex([v[0], v[1], v[2]], v[3], v[4], v[5], colour);
        };
        if (i > 0) face(a, b, c);
        if (i < lats - 1) face(a, c, d);
      }
    }
  }

  /** A round bar from `a` to `b`, `ra` thick at one end and `rb` at the other, closed at both. */
  tube(a: P, b: P, ra: number, rb: number, colour: RGB, sides = 6): void {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const len = Math.hypot(dx, dy, dz);
    if (len < 1e-6) return;
    const d: P = [dx / len, dy / len, dz / len];
    const up: P = Math.abs(d[2]) < 0.9 ? [0, 0, 1] : [1, 0, 0];
    let u: P = [d[1] * up[2] - d[2] * up[1], d[2] * up[0] - d[0] * up[2], d[0] * up[1] - d[1] * up[0]];
    const ul = Math.hypot(u[0], u[1], u[2]);
    u = [u[0] / ul, u[1] / ul, u[2] / ul];
    const v: P = [d[1] * u[2] - d[2] * u[1], d[2] * u[0] - d[0] * u[2], d[0] * u[1] - d[1] * u[0]];
    const at = (end: P, r: number, k: number): { p: P; n: P } => {
      const t = (TAU * k) / sides;
      const c = Math.cos(t), s = Math.sin(t);
      const n: P = [u[0] * c + v[0] * s, u[1] * c + v[1] * s, u[2] * c + v[2] * s];
      return { p: [end[0] + n[0] * r, end[1] + n[1] * r, end[2] + n[2] * r], n };
    };
    for (let k = 0; k < sides; k++) {
      const a0 = at(a, ra, k), a1 = at(a, ra, k + 1), b0 = at(b, rb, k), b1 = at(b, rb, k + 1);
      for (const q of [a0, a1, b1, a0, b1, b0]) this.vertex(q.p, q.n[0], q.n[1], q.n[2], colour);
      this.vertex(a, -d[0], -d[1], -d[2], colour);
      this.vertex(a1.p, -d[0], -d[1], -d[2], colour);
      this.vertex(a0.p, -d[0], -d[1], -d[2], colour);
      this.vertex(b, d[0], d[1], d[2], colour);
      this.vertex(b0.p, d[0], d[1], d[2], colour);
      this.vertex(b1.p, d[0], d[1], d[2], colour);
    }
  }

  /**
   * A sheet of cloth through four corners, `thick` through: two faces a hair apart, each lit from its own side, so
   * whichever side the camera is on it sees a lit face and never the back of the other one.
   */
  sheet(a: P, b: P, c: P, d: P, colour: RGB, thick: number): void {
    const tri = (p: P, q: P, r: P): void => {
      const ux = q[0] - p[0], uy = q[1] - p[1], uz = q[2] - p[2];
      const vx = r[0] - p[0], vy = r[1] - p[1], vz = r[2] - p[2];
      let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz);
      if (len < 1e-7) return;
      nx /= len; ny /= len; nz /= len;
      for (const side of [1, -1]) {
        const o = side * thick * 0.5;
        for (const w of side > 0 ? [p, q, r] : [p, r, q]) this.vertex([w[0] + nx * o, w[1] + ny * o, w[2] + nz * o], nx * side, ny * side, nz * side, colour);
      }
    };
    tri(a, b, c);
    tri(a, c, d);
  }

  /** A slab lying on the snow: `x0..x1` by `y0..y1`, `z0..z1` thick. */
  slab(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, top: RGB, edge: RGB): void {
    const q = (a: P, b: P, c: P, d: P, n: P, colour: RGB): void => {
      for (const w of [a, b, c, a, c, d]) this.vertex(w, n[0], n[1], n[2], colour);
    };
    q([x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1], [0, 0, 1], top);
    q([x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1], [0, -1, 0], edge);
    q([x0, y1, z0], [x1, y1, z0], [x1, y1, z1], [x0, y1, z1], [0, 1, 0], edge);
    q([x0, y0, z0], [x0, y1, z0], [x0, y1, z1], [x0, y0, z1], [-1, 0, 0], edge);
    q([x1, y0, z0], [x1, y1, z0], [x1, y1, z1], [x1, y0, z1], [1, 0, 0], edge);
  }

  done(): SolidFigure {
    return { data: new Float32Array(this.out), count: this.out.length / RESCUE_FIGURE_VERTEX };
  }
}

/** The same builder, for the other solid props built in the figures' units (titan-props.ts). */
export { Build as FigureBuild };

const plain = (c: RGB): Paint => () => c;
/** Lit from above: the colour on top, a deeper one underneath. */
const shaded = (top: RGB, under: RGB): Paint => (_x, _y, nz) => (nz > -0.15 ? top : under);

/** The wand stands this tall, and the pennant on it is this long: in the painted figures' units. */
export const FLAG = { wand: 40, pennant: 24, steps: 12 } as const;

function buildFlag(phase: number): SolidFigure {
  const b = new Build();
  // A little snow heaped at its foot, where it was pushed in.
  b.blob(0, 0, 0.3, 2.8, 2.8, 1.4, 0, shaded(SNOW, SNOW_SHADE), 7, 4);
  b.tube([0, 0, 0], [0, 0, FLAG.wand], 0.66, 0.5, WAND, 6);
  b.blob(0, 0, FLAG.wand + 0.2, 0.95, 0.95, 0.95, 0, plain(INK), 5, 3);
  // The pennant: made fast down the top of the wand, and flying from there in the wind. The wave runs out along it,
  // small at the wand and widest at the point; a whole number of them goes by in a cycle, so the cycle has no seam.
  const n = 8;
  const tall = 6.7;
  const at = (i: number, edge: number): P => {
    const s = i / n;
    const wave = Math.sin(TAU * (phase - 1.15 * s)) * 2.5 * s + Math.sin(TAU * (2 * phase - 2.3 * s)) * 0.8 * s * s;
    return [0.5 + FLAG.pennant * s, wave, FLAG.wand - 0.9 - tall - 1.7 * s * s + edge * tall * (1 - s)];
  };
  for (let i = 0; i < n; i++) {
    b.sheet(at(i, 1), at(i + 1, 1), at(i + 1, 0), at(i, 0), RED, 0.34);
    b.sheet(at(i, 0), at(i + 1, 0), at(i + 1, -1), at(i, -1), RED_DEEP, 0.34);
  }
  return b.done();
}

const flags = new Map<number, SolidFigure>();

/** A red pennant on a wand, `phase` (0..1) through the wave that runs along it. */
export function flagFigure(phase: number): SolidFigure {
  const step = ((Math.round(phase * FLAG.steps) % FLAG.steps) + FLAG.steps) % FLAG.steps;
  let mesh = flags.get(step);
  if (!mesh) {
    mesh = buildFlag(step / FLAG.steps);
    flags.set(step, mesh);
  }
  return mesh;
}

/** What is left showing above a tree well, by kind: the scene asks for it by who it belongs to, so the colours are theirs. */
export type TellKind = 'hand' | 'skis' | 'board' | 'lights';

const AMBER = rgb('#ffb02e');
const AMBER_OFF = rgb('#7a5a2a');
const GLASS = rgb('#1c2a3c');
const TYRE = rgb('#15171c');

/** A car's hazard lights, showing through the snow over it: two amber lamps a car's width apart, on or off. */
function buildLights(on: boolean): SolidFigure {
  const b = new Build();
  b.blob(0, 0, 0.4, 16, 22, 3.2, 0, shaded(SNOW, SNOW_SHADE), 10, 4);
  for (const side of [-1, 1]) {
    b.blob(9, side * 15, 3.4, 3.2, 2.6, 1.9, 0, plain(on ? AMBER : AMBER_OFF), 7, 4);
    if (on) b.blob(9, side * 15, 3.6, 5.6, 4.8, 1.2, 0, plain(mix(AMBER, SNOW, 0.55)), 7, 3);
  }
  return b.done();
}

const cars = new Map<number, SolidFigure>();

/**
 * A car in the hole that was dug down to it, nose along +x: the roof, the glass and the top of the bonnet clear of
 * the snow, a door stood open, and snow still on it. `paint` is its colour.
 */
export function carFigure(paint: number): SolidFigure {
  let mesh = cars.get(paint);
  if (mesh) return mesh;
  const b = new Build();
  const body = rgbOf(paint);
  const deep = mix(body, INK, 0.4);
  // The body to the sills, sunk in what is left of the snow round it.
  b.slab(-56, 56, -23, 23, -4, 15, body, deep);
  // Glass all round, and the roof on it.
  b.slab(-34, 22, -20, 20, 15, 29, GLASS, GLASS);
  b.slab(-36, 24, -21.5, 21.5, 29, 32, body, deep);
  // Snow the slide left on the roof and the bonnet.
  b.blob(-8, 2, 33, 22, 16, 3.2, 0, shaded(SNOW, SNOW_SHADE), 9, 4);
  b.blob(40, -3, 16, 13, 17, 2.6, 0, shaded(SNOW, SNOW_SHADE), 8, 4);
  // The driver's door, open against the side of the hole.
  b.sheet([6, 23, -2], [6, 50, -2], [6, 50, 27], [6, 23, 27], body, 2.2);
  b.sheet([5, 27, 15], [5, 47, 15], [5, 47, 26], [5, 27, 26], GLASS, 0.8);
  // Lamps: head and tail, and the hazards still going.
  for (const side of [-1, 1]) {
    b.blob(56, side * 16, 9, 1.6, 4.2, 2.6, 0, plain(rgb('#fff3c4')), 6, 4);
    b.blob(-56, side * 16, 10, 1.6, 4, 2.4, 0, plain(RED), 6, 4);
    b.blob(52, side * 22.5, 8, 2.4, 1.4, 1.8, 0, plain(AMBER), 5, 3);
    b.blob(34, side * 23, 0, 9, 3, 9, 0, plain(TYRE), 8, 5);
    b.blob(-36, side * 23, 0, 9, 3, 9, 0, plain(TYRE), 8, 5);
  }
  mesh = b.done();
  cars.set(paint, mesh);
  return mesh;
}

function buildTell(kind: TellKind, outfit: number): SolidFigure {
  if (kind === 'lights') return buildLights(outfit % 2 === 1);
  const b = new Build();
  const jacket = pick(JACKETS, outfit);
  const bright = pick([rgb('#ff7a1a'), rgb('#19c2d8'), rgb('#f2d21b'), rgb('#e23c8f')] as const, outfit);
  // The snow they went in through: a hollow's rim, heaped a little round whatever stands in it.
  b.blob(0, 0, 0.2, 7.5, 6.5, 1.6, 0, shaded(SNOW, SNOW_SHADE), 8, 4);
  if (kind === 'skis') {
    // Two ski tails, crossed, standing out of the snow at a lean: bright on top, dark underneath, a heel binding on one.
    const ski = (side: number, lean: number): void => {
      const foot: P = [side * 2.4, side * 2.2, 0];
      const top: P = [side * 2.4 + lean * 9, side * 2.2 - side * 6.5, 25];
      const w = 2.1;
      b.sheet([foot[0] - w, foot[1], foot[2]], [foot[0] + w, foot[1], foot[2]], [top[0] + w, top[1], top[2]], [top[0] - w, top[1], top[2]], bright, 0.5);
      b.blob(top[0], top[1], top[2], w, 0.5, 1.1, 0, plain(INK), 5, 3);
      b.blob(foot[0] + (top[0] - foot[0]) * 0.3, foot[1] + (top[1] - foot[1]) * 0.3 + 0.9, 7.5, 1.7, 1.2, 1.9, 0, plain(INK), 5, 3);
    };
    ski(1, 0.6);
    ski(-1, -0.3);
  } else if (kind === 'board') {
    // The tail of a snowboard, stood up out of the snow at a lean, with the back binding just clear of it.
    const w = 5.2;
    const top: P = [5, -3, 21];
    b.sheet([-w, 0, 0], [w, 0, 0], [top[0] + w, top[1], top[2]], [top[0] - w, top[1], top[2]], bright, 0.7);
    b.blob(top[0], top[1], top[2], w, 0.7, 2.4, 0, plain(bright), 7, 4);
    b.blob(1.6, 0.5, 7, 4.2, 1.5, 2.4, 0, plain(INK), 6, 4);
    b.sheet([-w, -0.5, 9], [w, -0.5, 9], [w + 1.2, -1.3, 11.5], [-w + 1.2, -1.3, 11.5], mix(bright, INK, 0.55), 0.3);
  } else {
    // A forearm in their own jacket, up out of the snow, with a mitt on it.
    b.tube([0, 0, 0], [1.5, -1, 10.5], 2.5, 2.2, jacket, 7);
    b.blob(1.5, -1, 10.6, 2.5, 2.4, 1, 0, plain(mix(jacket, INK, 0.4)), 6, 3);
    b.blob(2.2, -1.5, 13.6, 2.9, 2.5, 3.3, 0, shaded(bright, mix(bright, INK, 0.4)), 7, 5);
    b.blob(4.4, -0.4, 12.6, 1.2, 1.1, 1.7, 0, plain(mix(bright, INK, 0.3)), 5, 3);
  }
  return b.done();
}

const tells = new Map<string, SolidFigure>();

/** What someone in a tree well left showing above the snow: a mitt, their ski tails, the end of their board. */
export function tellFigure(kind: TellKind, outfit: number): SolidFigure {
  const key = `${kind}:${outfit}`;
  let mesh = tells.get(key);
  if (!mesh) {
    mesh = buildTell(kind, outfit);
    tells.set(key, mesh);
  }
  return mesh;
}

/**
 * - `lying`: just out of the hole, on a mat on their back, a foil blanket over them: head at +x.
 * - `sheltered`: at the landing site in a bivvy bag, sat up with their knees out in front, looking along +x.
 */
export type PatientStance = 'lying' | 'sheltered';

/** A head: a hat over the crown and the back of it, the face on the side `face` looks out of. */
function head(b: Build, x: number, y: number, z: number, hat: RGB, face: 'up' | 'ahead'): void {
  const r = 4.3;
  const paint: Paint = face === 'up'
    ? (nx, _ny, nz) => (nx > 0.28 || nz < -0.3 ? hat : nz > 0.72 ? SKIN : SKIN_DEEP)
    : (nx, _ny, nz) => (nz > 0.42 || nx < -0.2 ? hat : nx > 0.7 ? SKIN : SKIN_DEEP);
  b.blob(x, y, z, r, r * 0.96, r, 0, paint, 10, 7);
  // The roll of the hat's brim, and a bobble on top of it.
  if (face === 'up') {
    b.blob(x + 1.5, y, z + 0.4, 1.2, r * 1.02, r * 0.96, 0, plain(mix(hat, INK, 0.25)), 8, 4);
    b.blob(x + r + 0.6, y, z, 1.3, 1.3, 1.3, 0, plain(mix(hat, SNOW, 0.5)), 5, 4);
    for (const side of [-1, 1]) b.blob(x - 0.6, y + side * 1.55, z + r * 0.93, 0.55, 0.55, 0.4, 0, plain(EYE), 4, 3);
    b.blob(x - 1.7, y, z + r * 0.97, 0.8, 0.7, 0.7, 0, plain(SKIN_DEEP), 4, 3);
  } else {
    b.blob(x, y, z + 1.6, r * 1.02, r * 1.0, 1.2, 0, plain(mix(hat, INK, 0.25)), 8, 4);
    b.blob(x, y, z + r + 0.6, 1.3, 1.3, 1.3, 0, plain(mix(hat, SNOW, 0.5)), 5, 4);
    for (const side of [-1, 1]) b.blob(x + r * 0.93, y + side * 1.55, z + 0.3, 0.4, 0.55, 0.55, 0, plain(EYE), 4, 3);
    b.blob(x + r * 0.98, y, z - 0.9, 0.7, 0.7, 0.8, 0, plain(SKIN_DEEP), 4, 3);
  }
}

function buildPatient(stance: PatientStance, outfit: number): SolidFigure {
  const b = new Build();
  const jacket = pick(JACKETS, outfit);
  const jacketDeep = mix(jacket, INK, 0.35);
  const hat = pick(HATS, outfit);
  if (stance === 'lying') {
    // The mat they were lifted onto, so they are off the snow.
    b.slab(-29, 25, -8.6, 8.6, 0, 1.1, MAT, MAT_EDGE);
    // Boots out of the end of the blanket.
    for (const side of [-1, 1]) b.blob(-27, side * 2.9, 4.4, 2.7, 2.3, 3.6, 0, plain(BOOT), 6, 4);
    b.blob(-17, 0, 4.2, 9.5, 5.4, 3.2, 0, plain(TROUSER), 8, 5);
    // The jacket, arms down their sides, mitts on.
    b.blob(5.5, 0, 5.6, 10.5, 6.9, 4.5, 0, shaded(jacket, jacketDeep), 10, 6);
    for (const side of [-1, 1]) {
      b.tube([11.5, side * 6.9, 5.9], [0.5, side * 7.5, 4.9], 2.1, 1.9, jacketDeep, 6);
      b.blob(-0.6, side * 7.5, 4.8, 2.3, 2.1, 2.1, 0, plain(TROUSER), 6, 4);
    }
    // A foil blanket over them from the chest down, tucked in at the sides: bright on top, gold in the folds.
    b.blob(-9.5, 0, 5.2, 16.5, 7.4, 4.3, 0, (_x, ny, nz) => (nz > 0.5 ? FOIL : Math.abs(ny) > 0.75 ? FOIL_DEEP : mix(FOIL, FOIL_DEEP, 0.5)), 10, 6);
    b.blob(15, 0, 5.4, 2.4, 5.2, 3.5, 0, plain(jacketDeep), 8, 4);
    head(b, 20.2, 0, 5.9, hat, 'up');
  } else {
    // A pad under them, and the bag: legs out in front, sat up in it, zipped to the chin.
    b.slab(-11, 24, -8.6, 8.6, 0, 1.0, MAT, MAT_EDGE);
    b.blob(8.5, 0, 4.6, 13.5, 6.3, 3.9, 0, shaded(BAG, BAG_DEEP), 10, 6);
    b.blob(20.2, 0, 5.8, 3.0, 5.0, 4.6, 0, shaded(BAG, BAG_DEEP), 8, 5);
    b.blob(-4.6, 0, 12.4, 10, 6.8, 5.7, 1.34, shaded(BAG, BAG_DEEP), 10, 6);
    // Arms folded inside it, and the two straps it is cinched with.
    for (const side of [-1, 1]) b.blob(-1.4, side * 5.4, 13.2, 3.1, 2.7, 4.6, 0, plain(BAG_DEEP), 6, 4);
    b.blob(6, 0, 4.9, 1.1, 6.5, 4.0, 0, plain(STRAP), 8, 4);
    b.blob(-4.2, 0, 14.2, 6.0, 7.0, 1.1, 0.2, plain(STRAP), 8, 4);
    b.blob(-3.9, 0, 20.4, 3.6, 6.2, 2.5, 0, plain(BAG_DEEP), 8, 4);
    head(b, -3.2, 0, 25.4, hat, 'ahead');
  }
  return b.done();
}

const patients = new Map<string, SolidFigure>();

/** Whoever has been dug out, in the hat and jacket `outfit` gives them. */
export function patientFigure(stance: PatientStance, outfit: number): SolidFigure {
  const key = `${stance}:${Math.round(outfit)}`;
  let mesh = patients.get(key);
  if (!mesh) {
    mesh = buildPatient(stance, outfit);
    patients.set(key, mesh);
  }
  return mesh;
}

const SPOIL_KINDS = 3;
const spoil: SolidFigure[] = [];

/**
 * A heap of the snow thrown out of a hole: one across (so the scene sets it down at the size the heap is), lumpy,
 * `kind` picking one of a few shapes so two heaps side by side are not the same heap.
 */
export function spoilFigure(kind: number): SolidFigure {
  const k = ((Math.round(kind) % SPOIL_KINDS) + SPOIL_KINDS) % SPOIL_KINDS;
  let mesh = spoil[k];
  if (!mesh) {
    const b = new Build();
    const paint = shaded(SNOW, SNOW_SHADE);
    const lit: Paint = (nx, ny, nz) => (nz > 0.55 ? SNOW : nx + ny > 0.5 ? SNOW_SHADE : paint(nx, ny, nz));
    b.blob(0, 0, 0.02, 0.5, 0.46, 0.3, 0, lit, 9, 5);
    // Clods on it and round it, where the shovelfuls landed.
    const lumps = [[0.22, 0.12, 0.2, 0.2], [-0.2, -0.14, 0.2, 0.19], [0.05, -0.26, 0.12, 0.16], [-0.3, 0.2, 0.08, 0.15], [0.36, -0.1, 0.06, 0.13], [-0.04, 0.33, 0.07, 0.14]];
    lumps.forEach(([x, y, z, r], i) => {
      const turn = k * 2.1 + i * 0.4;
      const c = Math.cos(turn), s = Math.sin(turn);
      b.blob(x * c - y * s, x * s + y * c, z, r, r * 0.9, r * 0.62, 0, lit, 6, 4);
    });
    mesh = spoil[k] = b.done();
  }
  return mesh;
}

const DRIFT_KINDS = 3;
const drift = new Map<number, SolidFigure>();
/**
 * What the night does to the snow on the ground against a figure standing on it: the ground has lost its sun and
 * most of its sky, a figure only the colour of the hour. A drift is ground, so it is taken down by this at night.
 */
const DRIFT_NIGHT: RGB = [0.3, 0.33, 0.45];
export const DRIFT_SHADES = 4;

/**
 * One swell of a drift the wind has laid across a road: one across, low and smooth, half of it under the snow it
 * lies on so that its edge runs out into the road and does not stand on it, and the colour of that snow all over
 * but for the steepest of its lee side. A drift is a row of these run together.
 */
export function driftFigure(kind: number, dark = 0): SolidFigure {
  const k = ((Math.round(kind) % DRIFT_KINDS) + DRIFT_KINDS) % DRIFT_KINDS;
  const level = Math.round(Math.max(0, Math.min(1, dark)) * DRIFT_SHADES);
  const key = k + level * DRIFT_KINDS;
  let mesh = drift.get(key);
  if (!mesh) {
    const b = new Build();
    const d = level / DRIFT_SHADES;
    const soft: Paint = (_x, _y, nz) => {
      const t = Math.max(0, Math.min(1, (nz - 0.1) / 0.5));
      return [0, 1, 2].map((i) => (SNOW_SHADE[i] + (SNOW[i] - SNOW_SHADE[i]) * t) * (1 + (DRIFT_NIGHT[i] - 1) * d)) as unknown as RGB;
    };
    const turn = k * 2.1;
    b.blob(0, 0, -0.11, 0.5, 0.46, 0.22, 0, soft, 14, 7);
    // The crest the wind has pulled to one side of it, and the tail it has drawn out down wind.
    b.blob(0.1 * Math.cos(turn), 0.1 * Math.sin(turn), -0.1, 0.33, 0.3, 0.235, 0, soft, 12, 6);
    b.blob(-0.2 * Math.cos(turn), -0.2 * Math.sin(turn), -0.09, 0.3, 0.26, 0.15, 0, soft, 10, 5);
    mesh = b.done();
    drift.set(key, mesh);
  }
  return mesh;
}

// --- the Snowcat Night's fallen trees, and Tomas's chainsaw ---------------------------------------------------------
// Unlike the figures above these are in world units, the snowcat's own: a fallen trunk is as long as it lies.

const BARK = rgb('#5d4130');
const BARK_DEEP = rgb('#3a281c');
const WOOD = rgb('#e6c994');
const NEEDLE = rgb('#2f5b40');
const NEEDLE_DEEP = rgb('#1d3c2b');
const EARTH = rgb('#4b3a2d');
const SAWDUST = rgb('#ecd29c');
const SAW_ORANGE = rgb('#f07a1c');
const SAW_GREY = rgb('#9aa2ac');
const SAW_DARK = rgb('#25282e');
const TREE_SHADES = 4;

/** The colour `c` as the night has it, `level` of TREE_SHADES dark. */
function night(c: RGB, level: number): RGB {
  const d = level / TREE_SHADES;
  return [c[0] * (1 + (DRIFT_NIGHT[0] - 1) * d), c[1] * (1 + (DRIFT_NIGHT[1] - 1) * d), c[2] * (1 + (DRIFT_NIGHT[2] - 1) * d)];
}
const shadeLevel = (dark: number): number => Math.round(Math.max(0, Math.min(1, dark)) * TREE_SHADES);

const trees = new Map<string, SolidFigure>();
function kept(key: string, build: () => SolidFigure): SolidFigure {
  let mesh = trees.get(key);
  if (!mesh) {
    mesh = build();
    trees.set(key, mesh);
  }
  return mesh;
}

/**
 * A length of fallen trunk lying along +x about its middle, `length` long, `ra` thick at its -x end and `rb` at its
 * +x end, half sunk in the snow it fell into, a line of snow along its top, broken branch stubs, and the pale face
 * of a saw cut at either end that has one.
 */
export function logFigure(length: number, ra: number, rb: number, dark = 0, cut: { a?: boolean; b?: boolean } = {}): SolidFigure {
  const L = Math.round(length / 4) * 4;
  const A = Math.round(ra);
  const B = Math.round(rb);
  const level = shadeLevel(dark);
  return kept(`log:${L}:${A}:${B}:${level}:${cut.a ? 1 : 0}${cut.b ? 1 : 0}`, () => {
    const b = new Build();
    const bark = night(BARK, level);
    const deep = night(BARK_DEEP, level);
    const snow = night(SNOW, level);
    const shade = night(SNOW_SHADE, level);
    const z = (A + B) * 0.5 * 0.62;
    const x0 = -L / 2;
    const x1 = L / 2;
    b.tube([x0, 0, z], [x1, 0, z], A, B, bark, 9);
    // Snow along the top of it, and drifted against its windward side.
    b.blob(0, 0, z + (A + B) * 0.42, L * 0.48, (A + B) * 0.34, (A + B) * 0.16, 0, shaded(snow, shade), 10, 4);
    b.blob(0, -(A + B) * 0.5, 0.5, L * 0.46, (A + B) * 0.45, (A + B) * 0.3, 0, shaded(snow, shade), 10, 4);
    // Branch stubs, snapped off in the fall.
    for (let x = x0 + 22, i = 0; x < x1 - 14; x += 31, i++) {
      const r = A + ((B - A) * (x - x0)) / L;
      const side = i % 2 ? 1 : -1;
      const up = i % 3 === 0 ? 0.9 : 0.35;
      b.tube([x, side * r * 0.6, z + r * up * 0.5], [x + 6, side * (r + 9), z + r * up + 7], 1.6, 0.8, deep, 5);
    }
    const face = (x: number, r: number, dir: number): void => {
      b.tube([x, 0, z], [x + dir * 0.6, 0, z], r * 0.96, r * 0.96, night(WOOD, level), 9);
    };
    if (cut.a) face(x0 - 0.2, A, -1);
    if (cut.b) face(x1 + 0.2, B, 1);
    return b.done();
  });
}

/** The crown of a fallen conifer, crushed onto the snow: its tip at x 0, the boughs back along +x for `length`. */
export function crownFigure(length: number, dark = 0): SolidFigure {
  const L = Math.round(length / 10) * 10;
  const level = shadeLevel(dark);
  return kept(`crown:${L}:${level}`, () => {
    const b = new Build();
    const needle = night(NEEDLE, level);
    const deep = night(NEEDLE_DEEP, level);
    const snow = night(SNOW, level);
    const shade = night(SNOW_SHADE, level);
    const wood = night(BARK, level);
    b.tube([0, 0, 3], [L, 0, 7], 1.2, 5, wood, 6);
    const tiers = Math.max(4, Math.round(L / 22));
    for (let i = 0; i < tiers; i++) {
      const x = (L * (i + 0.6)) / (tiers + 0.4);
      const reach = 12 + (x / L) * 46;
      for (const [dy, dz] of [[1, 0.15], [-1, 0.1], [0.35, 0.9], [-0.4, 0.75]] as const) {
        const tip: P = [x - reach * 0.35, dy * reach, 4 + dz * reach * 0.8];
        b.tube([x, 0, 5], tip, 1.6, 0.6, wood, 4);
        b.blob((x + tip[0]) / 2, tip[1] * 0.6, tip[2] * 0.6 + 2, reach * 0.42, reach * 0.3, 4 + reach * 0.12, 0, (_x, _y, nz) => (nz > 0.55 ? snow : nz > -0.1 ? needle : deep), 7, 4);
      }
    }
    b.blob(L * 0.5, 0, 1, L * 0.55, 34, 6, 0, shaded(snow, shade), 9, 3);
    return b.done();
  });
}

/** A root plate torn out of the ground and standing on its edge, facing along -x: earth and roots, snow on top. */
export function rootFigure(dark = 0): SolidFigure {
  const level = shadeLevel(dark);
  return kept(`root:${level}`, () => {
    const b = new Build();
    const earth = night(EARTH, level);
    const wood = night(BARK_DEEP, level);
    const snow = night(SNOW, level);
    b.blob(0, 0, 34, 7, 50, 40, 0, (_x, _y, nz) => (nz > 0.6 ? snow : earth), 12, 7);
    for (let i = 0; i < 9; i++) {
      const t = (TAU * i) / 9;
      const r = 38 + (i % 3) * 7;
      b.tube([-2, Math.cos(t) * 20, 34 + Math.sin(t) * 16], [-10 - (i % 2) * 6, Math.cos(t) * r, 34 + Math.sin(t) * r * 0.8], 2.4, 0.7, wood, 4);
    }
    b.blob(-4, 0, 1, 18, 46, 6, 0, plain(snow), 8, 3);
    return b.done();
  });
}

/**
 * The limbs of a fallen conifer along a length of its trunk, for the trunk `logFigure` lies along +x about its middle,
 * `r` thick: the boughs on its top side standing up off it like a row of small trees, those on its sides splayed out
 * and down into the snow, all of them thick with needles and loaded with snow. A tree down across the way reads as a
 * tree from the cab, not a dark line in the snow. `seed` varies the run of them.
 */
/** How far either side of a cut mark the trunk is limbed bare. */
export const BOUGH_LIMBED = 36;

export function boughsFigure(length: number, r: number, dark = 0, seed = 0, limbed: readonly number[] = []): SolidFigure {
  const L = Math.round(length / 4) * 4;
  const R = Math.round(r);
  const level = shadeLevel(dark);
  const k = ((Math.round(seed) % 5) + 5) % 5;
  const bare = limbed.map((x) => Math.round(x / 4) * 4).filter((x) => Math.abs(x) < L / 2 + BOUGH_LIMBED);
  return kept(`boughs:${L}:${R}:${level}:${k}:${bare.join(',')}`, () => {
    const b = new Build();
    const wood = night(BARK_DEEP, level);
    const needle = night(NEEDLE, level);
    const deep = night(NEEDLE_DEEP, level);
    const snow = night(SNOW, level);
    const z = R * 0.62;
    const clump: Paint = (_x, _y, nz) => (nz > 0.75 ? snow : nz > 0 ? needle : deep);
    for (let x = -L / 2 + 7 + k * 2, i = k; x < L / 2 - 4; x += 13, i++) {
      const h = Math.sin(i * 12.9898 + k * 4.1) * 43758.5453;
      const f = h - Math.floor(h);
      const kind = i % 3;
      // Limbed off where it is to be cut, so the sawyer and the saw stand clear of the boughs there.
      if (bare.some((c) => Math.abs(x - c) < BOUGH_LIMBED)) continue;
      // Up off the top of the trunk, standing well clear of the snow so the tree reads as a tree from the cab; or out
      // to one side, splayed up as they were when it stood.
      const side = kind === 0 ? 0 : kind === 1 ? 1 : -1;
      const reach = side === 0 ? 30 + f * 26 : 22 + f * 18;
      const base: P = [x, side * R * 0.7, z + (side === 0 ? R : R * 0.4)];
      const tip: P = side === 0 ? [x - 5 - f * 8, (f - 0.5) * 14, z + R + reach] : [x - 7, side * (R + reach), z + 6 + f * 14];
      b.tube(base, tip, 1.8, 0.6, wood, 4);
      const mid: P = [(base[0] + tip[0]) / 2, (base[1] + tip[1]) / 2, (base[2] + tip[2]) / 2];
      // Needles in clumps along the limb, dark against the snow, a little snow lying on their tops.
      b.blob(mid[0], mid[1], mid[2], 9 + f * 4, side === 0 ? 9 : 11 + f * 4, side === 0 ? 12 + f * 4 : 6, 0, clump, 6, 4);
      b.blob(tip[0], tip[1], tip[2] - 3, 7, side === 0 ? 7 : 8, side === 0 ? 9 : 5, 0, clump, 6, 3);
      b.blob(mid[0], mid[1], mid[2] + (side === 0 ? 7 : 5), 5 + f * 2, side === 0 ? 5 : 7, 2.2, 0, plain(snow), 6, 3);
    }
    return b.done();
  });
}

/**
 * A stretch of a small cliff band in the timber, `length` along +x about its middle, its drop on the +y side: a wall of
 * faceted granite blocks `height` high, each leaning a little out over the drop, with ledges stepping down its face and
 * snow on them, a pillow of snow capping each block and curling over the lip, the snow drifted up in a lumpy bank
 * against its uphill side, and talus and spilled snow heaped at its foot. Something a rider would send; nothing a
 * snowcat goes over. `kind` varies the rock.
 */
export function cliffFigure(length: number, height: number, dark = 0, kind = 0): SolidFigure {
  const L = Math.round(length / 4) * 4;
  const H = Math.round(height / 2) * 2;
  const level = shadeLevel(dark);
  const k = ((Math.round(kind) % ROCK_KINDS) + ROCK_KINDS) % ROCK_KINDS;
  return kept(`cliff:${L}:${H}:${level}:${k}`, () => {
    const b = new Build();
    const snow = night(SNOW, level);
    const shade = night(SNOW_SHADE, level);
    const cap = shaded(snow, shade);
    // Few rings, so the blocks read as broken faces: lit where they face up and out, dark in the cracks.
    const rock: Paint = (_x, _y, nz) => {
      const t = Math.max(0, Math.min(1, (nz + 0.2) / 1.1));
      return night(nz < -0.15 ? GRANITE_DEEP : mix(GRANITE, GRANITE_LIT, t * t), level);
    };
    const hash = (i: number, j: number): number => {
      const h = Math.sin(i * 12.9898 + j * 78.233 + k * 37.719) * 43758.5453;
      return h - Math.floor(h);
    };
    // Blocks of uneven width and height: a few tall buttresses, lower broken stretches between, so no two reaches
    // of the band look alike and it never reads as a fence.
    const widths: number[] = [];
    for (let left = L, i = 0; left > 4; i++) {
      const w = Math.min(left, 8 + hash(i, 9) * 14);
      widths.push(w);
      left -= w;
    }
    let at = -L / 2;
    for (let i = 0; i < widths.length; i++) {
      const f = hash(i, 1);
      const g = hash(i, 2);
      const half = widths[i] * 0.5 + 1.6;
      const x = at + widths[i] * 0.5;
      at += widths[i];
      const tall = f > 0.62;
      const h = H * (tall ? 0.92 + 0.12 * g : 0.5 + 0.34 * f);
      const lean = (g - 0.5) * 0.22;
      // The block: a pillar sat down in the snow, its top leaning out over the drop, grey rock on every side.
      b.blob(x, 4 + f * 3, h * 0.48, half, 8 + g * 4, h * 0.56, lean, rock, 6, 4);
      // A lower step on the face, and a dark crack down to the snow between this block and the next.
      b.blob(x + (g - 0.5) * 5, 12 + f * 3, h * 0.2, half * 0.9, 6.5 + f * 2, h * 0.3, 0, rock, 5, 3);
      if (i > 0) b.blob(x - half + 1, 6, h * 0.5, 1.2, 9, h * 0.5, 0, plain(night(GRANITE_DEEP, level)), 4, 3);
      // A tall buttress breaks the skyline with a spire or two of bare rock standing out of its snow.
      if (tall) b.blob(x + (f - 0.62) * 8, 3, h * 1.02, half * 0.42, 4.5, h * 0.2, -lean, rock, 5, 3);
      // Snow only where it can sit: a pillow on part of the top, set back from the lip, and a little on a ledge.
      // The rest of the top is wind-scoured rock.
      const capped = hash(i, 5);
      if (capped > 0.28) {
        const wide = half * (0.45 + 0.4 * capped);
        b.blob(x + (g - 0.5) * half * 0.6, -3 + f * 2, h * 0.97, wide, 7 + g * 2, 2.4 + g * 1.8, 0, cap, 7, 3);
      }
      if (hash(i, 6) > 0.55) b.blob(x + (f - 0.5) * 3, 15 + f * 3, h * 0.4, half * 0.5, 3, 1.4, 0, plain(snow), 6, 3);
    }
    // Uphill: snow drifted against its back, low enough that the rock stands up out of it.
    for (let x = -L / 2 + 5, i = 0; x < L / 2 + 2; x += 15, i++) {
      const f = hash(i, 3);
      b.blob(x, -15 - f * 4, H * 0.14, 12 + f * 4, 15, H * 0.26 + f * 3, 0, cap, 7, 3);
    }
    // Downhill: talus off the face and the snow that has come off it heaped at its foot.
    for (let x = -L / 2 + 8, i = 0; x < L / 2; x += 19, i++) {
      const f = hash(i, 4);
      b.blob(x, 26 + f * 4, -3, 12 + f * 3, 9, 6.5, 0, cap, 7, 3);
      b.blob(x + 7, 21 + f * 5, 2, 3.4 + f * 2.4, 2.8 + f * 1.8, 2.6 + f * 1.6, f * 2, rock, 5, 3);
    }
    return b.done();
  });
}

/**
 * A spruce standing in the snow: a dark trunk and tiers of boughs narrowing up to its tip, snow lying on each tier,
 * about `height` tall. `kind` varies it.
 */
export function pineFigure(kind: number, dark = 0): SolidFigure {
  const k = ((Math.round(kind) % 4) + 4) % 4;
  const level = shadeLevel(dark);
  return kept(`pine:${k}:${level}`, () => {
    const b = new Build();
    const H = 92 + k * 7;
    const wood = night(BARK, level);
    const snow = night(SNOW, level);
    const tier: Paint = (_x, _y, nz) => night(nz > 0.72 ? SNOW : nz > -0.1 ? NEEDLE : NEEDLE_DEEP, level);
    b.tube([0, 0, -2], [0, 0, H * 0.9], 4.2, 1.2, wood, 6);
    const tiers = 6;
    for (let i = 0; i < tiers; i++) {
      const t = i / (tiers - 1);
      const z = H * (0.14 + 0.74 * t);
      const r = (24 - 4 * (k % 2)) * (1 - t * 0.82) + 3;
      const turn = i * 0.9 + k;
      b.blob(0, 0, z, r, r * 0.94, H * 0.085, 0, tier, 7, 3);
      // Snow lying along the tier's top, a little off its middle as the wind left it.
      b.blob(Math.cos(turn) * r * 0.2, Math.sin(turn) * r * 0.2, z + H * 0.05, r * 0.66, r * 0.6, 1.8, 0, plain(snow), 7, 3);
    }
    b.blob(0, 0, H * 0.97, 2.2, 2.2, H * 0.06, 0, tier, 5, 3);
    return b.done();
  });
}

/** Sawdust on the snow where a cut went through. */
export function sawdustFigure(dark = 0): SolidFigure {
  const level = shadeLevel(dark);
  return kept(`dust:${level}`, () => {
    const b = new Build();
    b.blob(0, 0, 0, 13, 9, 1.6, 0, plain(night(SAWDUST, level)), 8, 3);
    return b.done();
  });
}

const GRANITE = rgb('#5f646d');
const GRANITE_LIT = rgb('#8c919a');
const GRANITE_DEEP = rgb('#34373e');
const ROCK_KINDS = 5;

/**
 * A boulder of the ridge's rock band, in world units, about `size` across: angular and dark, the wind having stripped
 * all but a rind of snow out of its lee and a cap on the flattest of its top. Five shapes, each a few lumps run together.
 */
export function boulderFigure(kind: number, size: number, dark = 0): SolidFigure {
  const k = ((Math.round(kind) % ROCK_KINDS) + ROCK_KINDS) % ROCK_KINDS;
  const S = Math.max(10, Math.round(size / 6) * 6);
  const level = shadeLevel(dark);
  return kept(`boulder:${k}:${S}:${level}`, () => {
    const b = new Build();
    const rock: Paint = (_x, _y, nz) => {
      const t = Math.max(0, Math.min(1, (nz + 0.2) / 1.1));
      return night(nz < -0.1 ? GRANITE_DEEP : mix(GRANITE, GRANITE_LIT, t * t), level);
    };
    const r = S / 2;
    const turn = k * 1.3;
    // The main block, sat down in the snow, and two or three lumps off it: few rings, so the faces read as facets.
    b.blob(0, 0, r * 0.28, r, r * (0.7 + 0.06 * k), r * (0.62 + 0.05 * (k % 3)), turn * 0.2, rock, 6, 4);
    b.blob(r * 0.55 * Math.cos(turn), r * 0.55 * Math.sin(turn), r * 0.18, r * 0.62, r * 0.5, r * 0.46, turn, rock, 5, 3);
    if (k % 2 === 0) b.blob(-r * 0.6 * Math.cos(turn + 0.8), -r * 0.6 * Math.sin(turn + 0.8), r * 0.1, r * 0.5, r * 0.44, r * 0.36, -turn, rock, 5, 3);
    if (k > 2) b.blob(r * 0.1, -r * 0.5, r * 0.62, r * 0.42, r * 0.36, r * 0.4, turn * 2, rock, 5, 3);
    // What snow the wind left: a cap on top, and a tail drifted in its lee.
    b.blob(r * 0.08, 0, r * 0.28 + r * (0.6 + 0.05 * (k % 3)), r * 0.5, r * 0.4, r * 0.12, 0, shaded(night(SNOW, level), night(SNOW_SHADE, level)), 8, 3);
    b.blob(-r * 0.9, r * 0.2, 0.2, r * 0.8, r * 0.55, r * 0.22, 0, shaded(night(SNOW, level), night(SNOW_SHADE, level)), 8, 3);
    return b.done();
  });
}

const BEACON = rgb('#ffc14a');
const BEACON_HOT = rgb('#fff1c4');

/**
 * Where to get back in: a ring of lamp-bright marks on the snow under the snowcat's door, and a chevron over it pointing
 * down at it. Lit in its own colours, not the night's: it is meant to be seen through the storm.
 */
export function doorBeaconFigure(): SolidFigure {
  return kept('door-beacon', () => {
    const b = new Build();
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * TAU;
      b.blob(Math.cos(a) * 15, Math.sin(a) * 15, 0.6, 2.6, 1.6, 0.8, a, plain(i % 2 ? BEACON : BEACON_HOT), 6, 3);
    }
    // The chevron, standing up across the way he walks to it, its point down at the ring.
    for (const side of [-1, 1]) {
      b.tube([0, side * 9, 30], [0, 0, 20], 1.5, 1.5, BEACON, 6);
      b.tube([0, side * 9, 36], [0, 0, 26], 1.1, 1.1, BEACON_HOT, 6);
    }
    return b.done();
  });
}

/**
 * The cut the chain is making in a trunk of radius `r`, `k` of the way through, top down: the fresh pale wood of the
 * kerf's two faces showing in the bark, a lip of dust on the bark either side of it. Set down where the trunk lies,
 * turned the way it runs.
 */
export function kerfFigure(r: number, k: number, dark = 0): SolidFigure {
  const R = Math.round(r);
  const step = Math.max(1, Math.min(8, Math.round(k * 8)));
  const level = shadeLevel(dark);
  return kept(`kerf:${R}:${step}:${level}`, () => {
    const b = new Build();
    const z = R * 0.62;
    const depth = (2 * R * step) / 8;
    const top = z + R + 0.4;
    // Narrower at the bottom of a round trunk than at its middle: the slot follows the trunk's own section.
    const bottom = top - depth;
    const mid = Math.max(bottom, z);
    const half = Math.sqrt(Math.max(0, R * R - (mid - z) * (mid - z))) * 0.98 + 0.4;
    b.slab(-0.9, 0.9, -half, half, bottom, top, night(WOOD, level), night(SAWDUST, level));
    for (const side of [-1, 1]) b.blob(side * 2.2, 0, top - 0.6, 1.6, R * 0.5, 0.9, 0, plain(night(SAWDUST, level)), 6, 3);
    return b.done();
  });
}

/** A clod of snow thrown off the end of the blade as it carves a drift, about `size` across. */
export function snowClodFigure(): SolidFigure {
  return kept('snow-clod', () => {
    const b = new Build();
    b.blob(0, 0, 0, 5, 4.4, 3.8, 0, shaded(SNOW, SNOW_SHADE), 6, 4);
    return b.done();
  });
}

/** A puff of fine dust off the chain, drifting on the wind. */
export function dustPuffFigure(): SolidFigure {
  return kept('dust-puff', () => {
    const b = new Build();
    b.blob(0, 0, 0, 2.6, 2.6, 2.2, 0, plain(mix(SAWDUST, SNOW, 0.45)), 6, 4);
    return b.done();
  });
}

/** A chip thrown off the chain: pale wood, some with a curl of dark bark on them. */
export function chipFigure(kind = 0): SolidFigure {
  const k = Math.abs(Math.round(kind)) % 3;
  return kept(`chip:${k}`, () => {
    const b = new Build();
    b.blob(0, 0, 0, 2.6 - k * 0.4, 1.5, 0.7, 0.4 + k * 0.5, plain(k === 2 ? mix(WOOD, SAWDUST, 0.5) : SAWDUST), 5, 3);
    if (k === 1) b.blob(0.6, 0, 0.5, 1.6, 1.2, 0.4, 0.4, plain(BARK), 5, 2);
    return b.done();
  });
}

const SAW_COVER = rgb('#f1ede4');
const SAW_METAL = rgb('#c9ced6');
const SAW_TOOTH = rgb('#eef2f6');

/**
 * Tomas's chainsaw, in the painted figures' units, about the middle of its body: the orange housing with its pale top
 * cover, the cylinder's fins and the muffler, the rear handle with its trigger, the front handle bar arched over it
 * and the hand guard ahead of that, and the long bar out along +x with the chain's teeth along both edges and round
 * the nose. `pitch` tips the bar down into a cut (radians, nose down), in steps so each look is built once.
 */
export function sawFigure(pitch = 0): SolidFigure {
  const step = Math.max(0, Math.min(8, Math.round(pitch / 0.09)));
  return kept(`saw:${step}`, () => {
    const b = new Build();
    const a = step * 0.09;
    const c = Math.cos(a);
    const sn = Math.sin(a);
    // Nose down about the body: +x tips toward -z.
    const R = (x: number, y: number, z: number): P => [x * c + z * sn, y, z * c - x * sn];
    const tube = (p: readonly number[], q: readonly number[], ra: number, rb: number, colour: RGB, sides = 6): void => b.tube(R(p[0], p[1], p[2]), R(q[0], q[1], q[2]), ra, rb, colour, sides);
    const blob = (x: number, y: number, z: number, rx: number, ry: number, rz: number, tilt: number, paint: Paint, segs = 7, lats = 4): void => {
      const [px, py, pz] = R(x, y, z);
      b.blob(px, py, pz, rx, ry, rz, tilt + a, paint, segs, lats);
    };
    // The housing, the pale cover over the engine, and the dark fins of the cylinder showing at its side.
    blob(0, 0, 0, 6.2, 3.4, 3.6, 0, shaded(SAW_ORANGE, SAW_DARK), 9, 5);
    blob(0.6, 0, 2.6, 4.6, 2.6, 1.6, 0, shaded(SAW_COVER, SAW_GREY), 8, 4);
    for (let i = 0; i < 4; i++) tube([-1.6 + i * 1.3, -3.5, -1.2], [-1.6 + i * 1.3, -3.5, 1.6], 0.35, 0.35, SAW_DARK, 4);
    blob(3.6, 2.6, -1.2, 1.6, 1.2, 1.2, 0, plain(SAW_DARK), 6, 3);
    // The starter's pull grip on the left, and the fuel cap on the back.
    blob(-1, -3.9, 1.4, 1.1, 0.6, 0.6, 0, plain(SAW_DARK), 5, 3);
    blob(-5.2, 1.4, 1.6, 0.8, 0.8, 0.5, 0, plain(SAW_COVER), 5, 3);
    // The rear handle: a closed loop off the back, the trigger under it.
    tube([-4.6, 0, 3], [-11, 0, 3.4], 0.85, 0.85, SAW_DARK, 6);
    tube([-11, 0, 3.4], [-11.4, 0, -0.6], 0.85, 0.85, SAW_DARK, 6);
    tube([-11.4, 0, -0.6], [-5, 0, -1.8], 0.85, 0.85, SAW_DARK, 6);
    blob(-7.4, 0, 1.6, 1.2, 0.45, 0.9, 0, plain(SAW_ORANGE), 5, 3);
    // The front handle bar arched up over the body from one side to the other, and the hand guard ahead of it.
    tube([2.2, -4.2, -1.6], [1.4, -4.2, 5.6], 0.75, 0.75, SAW_DARK, 6);
    tube([1.4, -4.2, 5.6], [1.4, 3.2, 5.6], 0.75, 0.75, SAW_DARK, 6);
    tube([1.4, 3.2, 5.6], [2.4, 3.6, 1.6], 0.75, 0.75, SAW_DARK, 6);
    b.sheet(R(4.2, -3.4, 0.8), R(4.2, 3.4, 0.8), R(3.6, 3.2, 7.2), R(3.6, -3.2, 7.2), SAW_DARK, 0.5);
    // The bar, flat and long, with its rounded nose; the chain dark along both edges, its teeth bright on them.
    const L = 30;
    b.sheet(R(5.5, 0, 1.7), R(L, 0, 1.3), R(L, 0, -1.3), R(5.5, 0, -1.7), SAW_METAL, 1.1);
    blob(L, 0, 0, 1.6, 0.6, 1.5, 0, plain(SAW_METAL), 7, 3);
    tube([5.5, 0, 2.1], [L, 0, 1.7], 0.42, 0.42, SAW_DARK, 4);
    tube([5.5, 0, -2.1], [L, 0, -1.7], 0.42, 0.42, SAW_DARK, 4);
    for (let x = 6.5; x < L; x += 2.1) {
      const k = (x - 5.5) / (L - 5.5);
      blob(x, 0, 2.2 - 0.4 * k, 0.55, 0.45, 0.4, 0, plain(SAW_TOOTH), 4, 2);
      blob(x + 1, 0, -2.2 + 0.4 * k, 0.55, 0.45, 0.4, 0, plain(SAW_TOOTH), 4, 2);
    }
    for (let i = 0; i < 5; i++) {
      const t = -Math.PI / 2 + (Math.PI * i) / 4;
      blob(L + Math.cos(t) * 2, 0, Math.sin(t) * 2, 0.5, 0.45, 0.45, 0, plain(SAW_TOOTH), 4, 2);
    }
    return b.done();
  });
}
