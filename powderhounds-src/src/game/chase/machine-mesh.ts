// What the snowcat and the rescue sled are lofted with: a small mesh builder that writes the same ten floats a
// vertex the snowmobile's does (position, normal, colour, finish), so every solid machine is drawn by one program.
// Positions are map offsets (east, south, up) from the snow under the middle of the machine.
// Pure numbers: no Phaser, no DOM, no WebGL.

/** Position, normal, colour and finish: ten floats a vertex. The same layout as `SLED_VERTEX`. */
export const MACHINE_VERTEX = 10;

export type RGB = readonly [number, number, number];
export const rgb = (hex: string): RGB => [parseInt(hex.slice(1, 3), 16) / 255, parseInt(hex.slice(3, 5), 16) / 255, parseInt(hex.slice(5, 7), 16) / 255];
export const rgbOf = (hex: number): RGB => [((hex >> 16) & 255) / 255, ((hex >> 8) & 255) / 255, (hex & 255) / 255];

/**
 * How a surface takes the light: 0 matt to 1 polished; 2 is a lamp, drawn as bright as it is painted. `rime` is ice
 * on glass: matt, near opaque on the glass pass, and catching what light there is in the cab, so it reads pale at night.
 */
export const FINISH = { cloth: 0.06, rubber: 0.14, plastic: 0.42, metal: 0.68, paint: 0.92, glass: 1, rime: 1.25, lamp: 2 } as const;

export const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;

/** What the renderers need of a machine to draw it: its mesh, where it stands, and the snow packed onto it. */
export interface SolidMachine {
  readonly mesh: { readonly data: Float32Array; readonly count: number; readonly opaque: number };
  /** Bumped whenever the mesh is rebuilt, so it is sent to the GPU only then. */
  readonly version: number;
  readonly x: number;
  readonly y: number;
  readonly ground: number;
  readonly heading: number;
  readonly pack: number;
  readonly reach: number;
  readonly plane: Float32Array;
}

const SIDES = 12;

export class MachineMesh {
  readonly data: Float32Array;
  /** Vertices written by the last build, and how many of them, from the start, are not glass. */
  count = 0;
  opaque = 0;
  /** How far the body was raised to stand on its snow, and its lowest, highest and farthest points, for the checks. */
  lift = 0;
  readonly extent = { low: 0, high: 0, reach: 0 };

  protected readonly m = new Float64Array(12);
  private readonly saved = new Float64Array(12 * 8);
  /** What `grow` had made of the normals at each saved place, given back with it. */
  private readonly savedNormal = new Float64Array(8);
  private depth = 0;
  private r = 0;
  private g = 0;
  private b = 0;
  private finish = 0;
  /** What a normal is shortened by when the machine is drawn bigger or smaller than its own numbers (see `grow`). */
  private normal = 1;
  protected readonly ringA = new Float64Array(SIDES * 6);
  protected readonly ringB = new Float64Array(SIDES * 6);
  private readonly joint = new Float64Array(3);

  constructor(readonly capacity: number) {
    this.data = new Float32Array(capacity * MACHINE_VERTEX);
  }

  /** Starts a mesh: the machine's axes (forward, left, up) onto the map's (east, south, up), then its pitch and its lean. */
  protected begin(heading: number, pitch: number, roll: number): void {
    this.count = 0;
    this.opaque = 0;
    this.depth = 0;
    this.normal = 1;
    const m = this.m;
    const ch = Math.cos(heading);
    const sh = Math.sin(heading);
    m[0] = ch; m[1] = sh; m[2] = 0; m[3] = 0;
    m[4] = sh; m[5] = -ch; m[6] = 0; m[7] = 0;
    m[8] = 0; m[9] = 0; m[10] = 1; m[11] = 0;
    this.rotY(pitch);
    this.rotX(roll);
  }

  /**
   * Draws everything from here on `k` times as big as its own numbers say: the whole machine grown, its normals
   * still unit length. Straight after `begin` for the whole machine, or between `push` and `pop` for a part of it
   * drawn in units of its own (a person in it).
   */
  protected grow(k: number): void {
    const m = this.m;
    for (const i of [0, 1, 2, 4, 5, 6, 8, 9, 10]) m[i] *= k;
    this.normal /= k;
  }

  /** Raises the body by `lift` along the map's up. */
  protected raise(lift: number): void {
    this.lift = lift;
    this.m[11] = lift;
  }

  /** How high the snow at a machine point stands over that point as the body is now turned, before it is raised. */
  protected clearance(x: number, y: number, z: number, ground: (dx: number, dy: number) => number): number {
    const m = this.m;
    return ground(m[0] * x + m[1] * y + m[2] * z, m[4] * x + m[5] * y + m[6] * z) - (m[8] * x + m[9] * y + m[10] * z);
  }

  /** The map offset of a machine point, for sampling the snow under it. */
  protected offset(x: number, y: number, z: number, out: Float64Array): void {
    const m = this.m;
    out[0] = m[0] * x + m[1] * y + m[2] * z;
    out[1] = m[4] * x + m[5] * y + m[6] * z;
    out[2] = m[8] * x + m[9] * y + m[10] * z + m[11];
  }

  /** The body's own up, as the map sees it: 1 standing square. */
  protected get upright(): number {
    return this.m[10];
  }

  /** Lowest, highest and farthest points of what was built. */
  protected measure(): void {
    let low = Infinity;
    let high = -Infinity;
    let far = 0;
    const d = this.data;
    for (let i = 0; i < this.count; i++) {
      const at = i * MACHINE_VERTEX;
      const z = d[at + 2];
      if (z < low) low = z;
      if (z > high) high = z;
      const out = d[at] * d[at] + d[at + 1] * d[at + 1];
      if (out > far) far = out;
    }
    this.extent.low = this.count ? low : 0;
    this.extent.high = this.count ? high : 0;
    this.extent.reach = Math.sqrt(far);
  }

  // --- paint and place -------------------------------------------------------

  protected paint(colour: RGB, finish: number): void {
    this.r = colour[0];
    this.g = colour[1];
    this.b = colour[2];
    this.finish = finish;
  }

  protected push(): void {
    this.savedNormal[this.depth] = this.normal;
    this.saved.set(this.m, this.depth++ * 12);
  }

  protected pop(): void {
    const at = --this.depth * 12;
    for (let i = 0; i < 12; i++) this.m[i] = this.saved[at + i];
    this.normal = this.savedNormal[this.depth];
  }

  protected translate(x: number, y: number, z: number): void {
    const m = this.m;
    m[3] += m[0] * x + m[1] * y + m[2] * z;
    m[7] += m[4] * x + m[5] * y + m[6] * z;
    m[11] += m[8] * x + m[9] * y + m[10] * z;
  }

  /** Turn to the right, seen from above. */
  protected rotZ(a: number): void {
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
  protected rotY(a: number): void {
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
  protected rotX(a: number): void {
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
  protected basis(ox: number, oy: number, oz: number, fx: number, fy: number, fz: number, lx: number, ly: number, lz: number, ux: number, uy: number, uz: number): void {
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

  /** Where a point of the frame now set is, as a map offset from the snow under the machine. */
  protected mark(out: Float64Array, x: number, y: number, z: number): void {
    const m = this.m;
    out[0] = m[0] * x + m[1] * y + m[2] * z + m[3];
    out[1] = m[4] * x + m[5] * y + m[6] * z + m[7];
    out[2] = m[8] * x + m[9] * y + m[10] * z + m[11];
  }

  /** A direction of the frame now set, as the map sees it. */
  protected aim(out: Float64Array, x: number, y: number, z: number): void {
    const m = this.m;
    out[0] = m[0] * x + m[1] * y + m[2] * z;
    out[1] = m[4] * x + m[5] * y + m[6] * z;
    out[2] = m[8] * x + m[9] * y + m[10] * z;
  }

  /** The other way: a map offset from the snow under the machine, as a point of the frame now set. */
  protected unmap(out: Float64Array, east: number, south: number, up: number): void {
    const m = this.m;
    const e = east - m[3];
    const s = south - m[7];
    const u = up - m[11];
    out[0] = m[0] * e + m[4] * s + m[8] * u;
    out[1] = m[1] * e + m[5] * s + m[9] * u;
    out[2] = m[2] * e + m[6] * s + m[10] * u;
  }

  // --- shapes ----------------------------------------------------------------

  protected put(x: number, y: number, z: number, nx: number, ny: number, nz: number): void {
    if (this.count >= this.capacity) return;
    const m = this.m;
    const d = this.data;
    const at = this.count++ * MACHINE_VERTEX;
    d[at] = m[0] * x + m[1] * y + m[2] * z + m[3];
    d[at + 1] = m[4] * x + m[5] * y + m[6] * z + m[7];
    d[at + 2] = m[8] * x + m[9] * y + m[10] * z + m[11];
    const k = this.normal;
    d[at + 3] = (m[0] * nx + m[1] * ny + m[2] * nz) * k;
    d[at + 4] = (m[4] * nx + m[5] * ny + m[6] * nz) * k;
    d[at + 5] = (m[8] * nx + m[9] * ny + m[10] * nz) * k;
    d[at + 6] = this.r;
    d[at + 7] = this.g;
    d[at + 8] = this.b;
    d[at + 9] = this.finish;
  }

  protected tri(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number): void {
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
  protected quad(ax: number, ay: number, az: number, bx: number, by: number, bz: number, cx: number, cy: number, cz: number, dx: number, dy: number, dz: number): void {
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

  protected box(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): void {
    this.quad(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1);
    this.quad(x0, y0, z0, x1, y0, z0, x1, y1, z0, x0, y1, z0);
    this.quad(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1);
    this.quad(x0, y1, z0, x1, y1, z0, x1, y1, z1, x0, y1, z1);
    this.quad(x0, y0, z0, x0, y1, z0, x0, y1, z1, x0, y0, z1);
    this.quad(x1, y0, z0, x1, y1, z0, x1, y1, z1, x1, y0, z1);
  }

  /** A wheel on an axle across the machine: its tread, and the face on the side `face` points to (0 for both). */
  protected wheel(cx: number, cy: number, cz: number, radius: number, half: number, sides: number, face = 0): void {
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
      for (const side of [-1, 1]) {
        if (face !== 0 && side !== face) continue;
        this.put(cx, cy + side * half, cz, 0, side, 0);
        this.put(cx + ax * radius, cy + side * half, cz + az * radius, 0, side, 0);
        this.put(cx + bx * radius, cy + side * half, cz + bz * radius, 0, side, 0);
      }
    }
  }

  /** An upright drum: its wall, and a cap on top. `tint` may repaint each facet of the wall as it goes round. */
  protected drum(cx: number, cy: number, z0: number, z1: number, radius: number, sides: number, tint?: (k: number) => void): void {
    for (let k = 0; k < sides; k++) {
      const a = (k / sides) * Math.PI * 2;
      const c = ((k + 1) / sides) * Math.PI * 2;
      const ax = Math.cos(a);
      const ay = Math.sin(a);
      const bx = Math.cos(c);
      const by = Math.sin(c);
      tint?.(k);
      this.quad(cx + ax * radius, cy + ay * radius, z0, cx + bx * radius, cy + by * radius, z0, cx + bx * radius, cy + by * radius, z1, cx + ax * radius, cy + ay * radius, z1);
      this.tri(cx, cy, z1, cx + ax * radius, cy + ay * radius, z1, cx + bx * radius, cy + by * radius, z1);
    }
  }

  /** A ring of points round a centre: `u` is the half axis across, `v` the other. Position then outward normal. */
  protected ring(out: Float64Array, cx: number, cy: number, cz: number, ux: number, uy: number, uz: number, vx: number, vy: number, vz: number): void {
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
  protected skin(a: Float64Array, c: Float64Array, sides: number): void {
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
  protected tube(pts: readonly number[], radii: readonly number[], sides: number): void {
    this.limb(pts, radii, sides, null, 0);
  }

  /** The same with a colour for each length of it: an arm, a leg. */
  protected limb(pts: readonly number[], radii: readonly number[], sides: number, coat: readonly RGB[] | null, finish: number): void {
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
        if (coat) this.paint(coat[i], finish);
        this.skin(i % 2 ? this.ringA : this.ringB, ring, sides);
      }
    }
  }

  /** Where an elbow or a knee is: two bones of given lengths between two points, bent toward a hint. */
  protected bend(ax: number, ay: number, az: number, bx: number, by: number, bz: number, upper: number, lower: number, hx: number, hy: number, hz: number): Float64Array {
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
