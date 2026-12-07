// The camera that follows Moxie at ground level. Pure numbers: no Phaser, no DOM, no WebGL, so the framing,
// the terrain clearance and the screen/world mapping are tested without a browser.
//
// World points are (x east, y south, h up), in the world units the rules use. The view direction is an angle in
// the map's own plane, the same convention as `control.moxie.heading`: 0 looks east (+x), +pi/2 looks south (+y).
// The camera sits behind Moxie on that line, raised by a pitch, and looks at a point over her back.

export interface V2 { x: number; y: number }
export type HeightAt = (x: number, y: number) => number;

/** Moxie as the camera needs her: a sphere that holds the whole dog, nose to tail tip and paws to ears. */
export const DOG_BOUND = { radius: 31, height: 18 } as const;
/**
 * The contract's `cameraDistance` is in the simulation's own small units (18..60, 34 unless set). The dog is about
 * 58 world units from nose to tail tip, so the boom is that figure times this.
 */
export const BOOM_SCALE = 4.4;
export const BOOM = { fallback: 34, min: 70, max: 290 } as const;
const PITCH = { rest: 0.4, min: 0.1, steep: 1.3, max: 1.42 } as const;
const NEAR = 4;
const FAR = 9000;
const TOP_YAW = -Math.PI / 2;

export interface RigInput {
  dt: number;
  /** The drawing surface, in CSS pixels, and the part of it the HUD leaves clear. */
  width: number;
  height: number;
  clear: { l: number; t: number; r: number; b: number };
  pos: V2;
  heading: number;
  speed: number;
  jump: number;
  /** `control.moxie.cameraYaw`: how far the player has turned the camera from directly behind her. */
  orbit: number;
  /** `control.moxie.cameraDistance`, or undefined for the default. */
  distance: number | undefined;
  reduced: boolean;
  /** 0 is the field view's own top-down picture, 1 is the follow camera. */
  swoop: number;
  /** The field camera this one rises to and comes down from. */
  field: { x: number; y: number; zoom: number };
}

export const wrap = (a: number): number => {
  let r = (a + Math.PI) % (Math.PI * 2);
  if (r < 0) r += Math.PI * 2;
  return r - Math.PI;
};
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export interface Projected { x: number; y: number; depth: number; visible: boolean }

export class ChaseRig {
  /** Where the camera looks, as a map angle, and the part of it that follows her heading. */
  yaw = TOP_YAW;
  /** The angle the picture is actually drawn at: `yaw`, or on the way to it from north-up while the view comes down. */
  viewYaw = TOP_YAW;
  private follow = TOP_YAW;
  pitch: number = PITCH.rest;
  boom: number = BOOM.fallback * BOOM_SCALE;
  fov = 0.87;
  readonly eye = new Float64Array(3);
  readonly focus = new Float64Array(3);
  readonly right = new Float64Array(3);
  readonly up = new Float64Array(3);
  readonly forward = new Float64Array(3);
  /** World to clip space, column-major. Translation is relative to `origin`, so 32-bit floats keep their precision. */
  readonly matrix = new Float32Array(16);
  readonly origin = new Float64Array(3);
  width = 1;
  height = 1;
  /** Where Moxie is held on the screen, in CSS pixels. */
  readonly anchor = { x: 0, y: 0 };
  near = NEAR;
  far = FAR;
  /** The lens: focal scale across and up, and where on the picture (-1..1) the line of sight lands. */
  readonly lens = { sx: 1, sy: 1, ox: 0, oy: 0 };
  private grade = 0;
  private focusH = 0;
  private kick = 0;
  private ready = false;

  constructor(
    /** The ground under any point, exactly as the rules have it. */
    private readonly ground: HeightAt,
    /** A cheaper ground for long rays. */
    private readonly coarse: HeightAt = ground,
    /** True where solid scenery stands: the camera does not go inside it. */
    private readonly blocked: (x: number, y: number) => boolean = () => false,
  ) {}

  /** Forget the last frame: the next step starts from behind her, with nothing easing in. */
  snap(): void {
    this.ready = false;
  }

  static boomFor(distance: number | undefined): number {
    const d = Number.isFinite(distance) ? (distance as number) : BOOM.fallback;
    return clamp(d * BOOM_SCALE, BOOM.min, BOOM.max);
  }

  step(input: RigInput): void {
    const { dt, pos, reduced } = input;
    const ease = (rate: number): number => (this.ready ? 1 - Math.exp(-dt * rate) : 1);
    const w = (this.width = Math.max(1, input.width));
    const h = (this.height = Math.max(1, input.height));
    const aspect = w / h;

    // Wide enough across on a tall phone, without stretching the edges on a wide desktop.
    const base = clamp(2 * Math.atan(Math.tan(0.4) / Math.min(1.9, aspect)) * 1.02, 0.86, 1.3);
    const sprint = reduced ? 0 : 0.07 * smooth(120, 205, input.speed);
    this.kick += (sprint - this.kick) * ease(2.5);
    const fov = base + this.kick;

    // The camera swings round behind her as she turns. Running straight at it she is left to come: the stick is
    // read against this view, so a view that turned to get behind her would turn her with it, round and round.
    const delta = wrap(input.heading - this.follow);
    let rate = reduced ? 2.3 : 4.2;
    rate *= 1 - smooth(2.0, 2.9, Math.abs(delta));
    if (input.speed < 1) rate *= 0.35;
    this.follow = this.ready ? wrap(this.follow + delta * ease(rate)) : input.heading;
    const yaw = wrap(this.follow + input.orbit);

    const c = input.clear;
    const usable = c.r - c.l >= 80 && c.b - c.t >= 80 ? c : { l: 0, t: 0, r: w, b: h };
    const ax = (usable.l + usable.r) / 2;
    const ay = usable.t + (usable.b - usable.t) * 0.6;

    // Far enough back that all of her is inside what the HUD leaves clear.
    const focal = h / 2 / Math.tan(fov / 2);
    const room = Math.max(40, Math.min(ax - usable.l, usable.r - ax, ay - usable.t, usable.b - ay) - 10);
    const fit = (DOG_BOUND.radius * focal) / room;
    let want = Math.max(ChaseRig.boomFor(input.distance), fit);

    const ground = this.ground(pos.x, pos.y);
    const fh = ground + DOG_BOUND.height + input.jump * (reduced ? 0.25 : 0.55);
    this.focusH = this.ready && Math.abs(fh - this.focusH) < 160 ? this.focusH + (fh - this.focusH) * ease(reduced ? 7 : 13) : fh;

    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    // The hill along the line of sight: the camera rides parallel to it, so a descent is seen down the slope.
    const grade = (this.ground(pos.x + cy * 40, pos.y + sy * 40) - this.ground(pos.x - cy * 40, pos.y - sy * 40)) / 80;
    this.grade += (grade - this.grade) * ease(3.2);
    let pitch = clamp(PITCH.rest - Math.atan(this.grade) * 0.9, PITCH.min, PITCH.steep);

    // Retract on contact; ease back out when the ground behind her clears.
    const obstructed = (distance: number, tilt: number) => {
      const reach = distance * Math.cos(tilt);
      return this.blocked(pos.x - cy * reach, pos.y - sy * reach);
    };
    for (let i = 0; i < 6 && want > BOOM.min * 0.6; i++) {
      if (!obstructed(want, pitch)) break;
      want *= 0.82;
    }
    if (want < this.boom && obstructed(this.boom, pitch)) this.boom = want;
    else this.boom += (want - this.boom) * ease(want < this.boom ? 9 : 4);
    // The fit is a promise, not a preference.
    if (this.boom < fit) this.boom = fit;

    // Not under the snow, and not with a ridge between the lens and the dog.
    while (pitch < PITCH.max && !this.clear(pos, this.focusH, cy, sy, pitch, this.boom, 1)) pitch += 0.05;
    this.pitch += (pitch - this.pitch) * ease(pitch > this.pitch ? 14 : 2.2);
    let shown = this.pitch;
    while (shown < PITCH.max && (!this.clear(pos, this.focusH, cy, sy, shown, this.boom, 0.45) || obstructed(this.boom, shown))) shown += 0.03;
    this.pitch = shown;
    this.yaw = yaw;
    this.fov = fov;
    this.ready = true;

    // The way in and out: up to where the field view looks straight down, north at the top, and back.
    const e = smooth(0, 1, input.swoop);
    const top = e < 1;
    const fieldFocal = h / 2 / Math.tan(base / 2);
    const high = fieldFocal / Math.max(0.05, input.field.zoom);
    const fx = top ? input.field.x + (pos.x - input.field.x) * e : pos.x;
    const fy = top ? input.field.y + (pos.y - input.field.y) * e : pos.y;
    const fz = top ? this.ground(input.field.x, input.field.y) * (1 - e) + this.focusH * e : this.focusH;
    const dist = top ? Math.exp(Math.log(high) * (1 - e) + Math.log(this.boom) * e) : this.boom;
    const p = top ? Math.PI / 2 + (shown - Math.PI / 2) * e : shown;
    const y = top ? TOP_YAW + wrap(yaw - TOP_YAW) * e : yaw;
    const f = top ? base + (fov - base) * e : fov;
    this.anchor.x = top ? w / 2 + (ax - w / 2) * e : ax;
    this.anchor.y = top ? h / 2 + (ay - h / 2) * e : ay;
    this.place(fx, fy, fz, y, p, dist, f, aspect);
  }

  /** The boom from the dog to the lens stays this far above the snow all the way along. */
  private clear(pos: V2, focusH: number, cy: number, sy: number, pitch: number, boom: number, margin: number): boolean {
    const flat = Math.cos(pitch);
    const rise = Math.sin(pitch);
    for (let i = 1; i <= 10; i++) {
      const t = i / 10;
      const d = boom * t;
      const hh = focusH + rise * d;
      const need = (2 + 7 * t) * margin + 1.5;
      if (hh < this.ground(pos.x - cy * flat * d, pos.y - sy * flat * d) + need) return false;
    }
    return true;
  }

  private place(fx: number, fy: number, fz: number, yaw: number, pitch: number, dist: number, fov: number, aspect: number): void {
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const f = this.forward;
    const r = this.right;
    const u = this.up;
    f[0] = cp * cy; f[1] = cp * sy; f[2] = -sp;
    r[0] = -sy; r[1] = cy; r[2] = 0;
    u[0] = sp * cy; u[1] = sp * sy; u[2] = cp;
    this.focus[0] = fx; this.focus[1] = fy; this.focus[2] = fz;
    this.viewYaw = yaw;
    const e = this.eye;
    e[0] = fx - f[0] * dist; e[1] = fy - f[1] * dist; e[2] = fz - f[2] * dist;

    const t = Math.tan(fov / 2);
    const lens = this.lens;
    lens.sy = 1 / t;
    lens.sx = 1 / (t * aspect);
    lens.ox = (this.anchor.x / this.width) * 2 - 1;
    lens.oy = 1 - (this.anchor.y / this.height) * 2;
    // Deep valleys far below a high camera need the far plane further off.
    this.near = clamp(dist * 0.03, NEAR, 40);
    this.far = FAR + dist * 2;
    const o = this.origin;
    o[0] = Math.round(fx); o[1] = Math.round(fy); o[2] = Math.round(fz);
    const a = (this.far + this.near) / (this.far - this.near);
    const b = (-2 * this.far * this.near) / (this.far - this.near);
    const m = this.matrix;
    const ex = e[0] - o[0];
    const ey = e[1] - o[1];
    const ez = e[2] - o[2];
    for (let i = 0; i < 3; i++) {
      m[i * 4] = lens.sx * r[i] + lens.ox * f[i];
      m[i * 4 + 1] = lens.sy * u[i] + lens.oy * f[i];
      m[i * 4 + 2] = a * f[i];
      m[i * 4 + 3] = f[i];
    }
    m[12] = -(m[0] * ex + m[4] * ey + m[8] * ez);
    m[13] = -(m[1] * ex + m[5] * ey + m[9] * ez);
    m[14] = -(m[2] * ex + m[6] * ey + m[10] * ez) + b;
    m[15] = -(m[3] * ex + m[7] * ey + m[11] * ez);
  }

  /** A world point on the screen, in CSS pixels. Behind the lens it is put off the edge it lies toward. */
  project(x: number, y: number, h: number, out: Projected = { x: 0, y: 0, depth: 0, visible: false }): Projected {
    const dx = x - this.eye[0];
    const dy = y - this.eye[1];
    const dz = h - this.eye[2];
    const vx = dx * this.right[0] + dy * this.right[1] + dz * this.right[2];
    const vy = dx * this.up[0] + dy * this.up[1] + dz * this.up[2];
    const vz = dx * this.forward[0] + dy * this.forward[1] + dz * this.forward[2];
    out.depth = vz;
    if (vz < this.near * 0.5) {
      const n = Math.hypot(vx, vy) || 1;
      out.x = this.anchor.x + (vx / n) * this.width * 4;
      out.y = this.anchor.y + Math.max(0.35, -vy / n) * this.height * 4;
      out.visible = false;
      return out;
    }
    const nx = (vx * this.lens.sx) / vz + this.lens.ox;
    const ny = (vy * this.lens.sy) / vz + this.lens.oy;
    out.x = (nx * 0.5 + 0.5) * this.width;
    out.y = (0.5 - ny * 0.5) * this.height;
    out.visible = nx > -1.05 && nx < 1.05 && ny > -1.05 && ny < 1.05;
    return out;
  }

  /** How many CSS pixels a world unit covers at a depth in front of the lens. */
  pixelsPerUnit(depth: number): number {
    return (this.lens.sy * this.height * 0.5) / Math.max(this.near, depth);
  }

  /** The snow under a point of the screen: the first ground the line of sight meets. Null in the sky. */
  unproject(sx: number, sy: number, reach = 7000): V2 | null {
    const nx = (sx / this.width) * 2 - 1;
    const ny = 1 - (sy / this.height) * 2;
    const a = (nx - this.lens.ox) / this.lens.sx;
    const b = (ny - this.lens.oy) / this.lens.sy;
    let dx = this.forward[0] + this.right[0] * a + this.up[0] * b;
    let dy = this.forward[1] + this.right[1] * a + this.up[1] * b;
    let dz = this.forward[2] + this.right[2] * a + this.up[2] * b;
    const n = Math.hypot(dx, dy, dz);
    dx /= n; dy /= n; dz /= n;
    const [ex, ey, ez] = this.eye;
    let last = 0;
    let t = 0;
    while (t < reach) {
      // Short steps close in, where the exact ground matters, and longer ones out toward the horizon.
      const near = t < 420;
      t += near ? Math.max(1.5, t * 0.03) : Math.max(6, t * 0.02);
      const x = ex + dx * t;
      const y = ey + dy * t;
      const g = (near ? this.ground : this.coarse)(x, y);
      if (ez + dz * t <= g) {
        let lo = last;
        let hi = t;
        for (let i = 0; i < 10; i++) {
          const mid = (lo + hi) / 2;
          if (ez + dz * mid <= (near ? this.ground : this.coarse)(ex + dx * mid, ey + dy * mid)) hi = mid;
          else lo = mid;
        }
        return { x: ex + dx * hi, y: ey + dy * hi };
      }
      last = t;
    }
    return null;
  }

  /**
   * A direction on the mountain as it lies on the screen: the angle of a map direction as the player sees it, with
   * 0 pointing right and +pi/2 pointing down the screen, as a top-down map has them.
   */
  screenAngle(mapAngle: number): number {
    return wrap(mapAngle - this.viewYaw - Math.PI / 2);
  }
}
