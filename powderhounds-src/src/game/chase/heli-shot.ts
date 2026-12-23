// The camera that rides with Heli-Drop's helicopter in the 3D picture: outside it, a little behind and above, or in
// the cabin behind the front seats, looking out through the windscreen past Kai flying it. Coming in to the Wild Mountain from far down its valley it
// stands well back, with the whole mountain rising beyond the aircraft, and closes in as the summit comes nearer.
// Pure numbers: no Phaser, no DOM, no WebGL. The scene hands the result to `ChaseRig.seat`.

import { CRAFT } from '../../sim/craft';
import { aircraftLift } from './aircraft';
import type { HeightAt, V2 } from './rig';

export type HeliShotMode = 'exterior' | 'cabin';

export interface HeliShotInput {
  dt: number;
  mode: HeliShotMode;
  /** The point of the map under the aircraft, the way its nose points (map angle) and its skids over the snow. */
  x: number;
  y: number;
  heading: number;
  agl: number;
  ground: HeightAt;
  /**
   * The top of the mountain being flown in to, for the wide shot on the way in. Null when there is no wide shot to
   * take: on the resort, on the way home, or once the summit has been reached.
   */
  peak: V2 | null;
  /**
   * Hovering over the summit while the line is picked: the camera swings round over the aircraft to look down the
   * mountain (south, down the fall line), higher and further out, so the lines to choose between are in the picture.
   */
  overlook?: boolean;
  /**
   * Flying in to a pad that has been picked: the camera goes round the aircraft as it flies, out at the side, ahead,
   * the other side and behind again, rising and dipping as it goes, so the flight shows the aircraft and the mountain
   * from every side. Eased in from where the camera is, and back out behind the nose when it ends.
   */
  orbit?: boolean;
  /** Fewer things moving: the orbit goes round slower. */
  reduced?: boolean;
}

export const HELI_SHOT = {
  /**
   * Behind the aircraft and a little above it, looking far out ahead and a little below its height: the aircraft
   * sits just under the middle of the picture with the country it is flying over, and the sky, beyond it.
   */
  back: 300,
  above: 70,
  ahead: 700,
  below: 40,
  fov: 0.9,
  /**
   * How firmly the camera's height is held to the aircraft's, per second. Left behind by `slack` times how far above
   * the aircraft it rides, it is held `catch` times more firmly again, and more the further it is left.
   */
  follow: 2.2,
  slack: 1.6,
  catch: 0.6,
  /** How quickly the camera swings round behind the nose after a turn, per second. */
  turn: 1.3,
  /** The middle of the cabin over the bottom of the skids, in the aircraft's own units (times CRAFT.size on the map). */
  body: 28,
  /** Never closer to the snow than this. */
  clearance: 40,
  /** It starts to rise this far before it would have to, and settles back slowly. */
  swell: 45,
  /** How many points of the snow ahead of it, on the way to the aircraft, it rises for. */
  lookahead: 5,
  far: 15000,
  /**
   * The wide shot: full from `far` out from the summit, gone by `near`. The camera stands `back` behind the aircraft
   * on the line from the summit, `above` it, and tips its view `frame` of the way from the aircraft up to the
   * summit, so the aircraft sits low in the picture and the mountain fills the rest. `haze` carries the eye further.
   */
  grand: { near: 2600, far: 5600, back: 900, above: 380, frame: 0.45, fov: 1.05, haze: 2.4, ease: 0.6, peakAbove: 150 },
  /** Looking down the mountain from over the summit: behind the aircraft (uphill of it), well above, looking far down. */
  overlook: { yaw: Math.PI / 2, back: 420, above: 600, ahead: 1500, below: 950, ease: 0.8, haze: 2.4 },
  /**
   * Round the aircraft on the way in to a pad: `radius` out, `above` it give or take `swoop` as it goes round, a full
   * turn every `turn` seconds, looking at the aircraft with the country beyond; `lead` of the way from behind it
   * toward its side when the turn starts. `ease` is how fast it comes in and goes out, per second.
   */
  orbit: { radius: 250, above: 55, swoop: 45, turn: 18, reduced: 0.35, lead: 0.4, ease: 0.9, fov: 0.95 },
  /**
   * In the cabin behind the front seats, on the right of the console, at a seated rider's eye: `ahead` of its middle,
   * `across` it (+ its left, where Kai sits), `up` from the bottom of its skids, looking out through the windscreen
   * and a little down, over the dash. In the aircraft's own units, as `body` is.
   */
  cabin: { ahead: 16, across: -2, up: 35, pitch: -0.2, fov: 1.15 },
} as const;

const smooth = (t: number): number => {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
};
const wrap = (a: number): number => {
  let w = a % (Math.PI * 2);
  if (w > Math.PI) w -= Math.PI * 2;
  if (w < -Math.PI) w += Math.PI * 2;
  return w;
};

export class HeliShot {
  /** The way the outside camera looks, eased round behind the nose. */
  yaw = 0;
  /** How much of the wide shot is in the picture, 0..1, eased. */
  grand = 0;
  /** How much of the look down the mountain is in the picture, 0..1, eased. */
  over = 0;
  /** How much of the orbit round the aircraft is in the picture, 0..1, eased, and how far round it has gone. */
  round = 0;
  spin = 0;
  readonly eye = new Float64Array(3);
  readonly forward = new Float64Array(3);
  fov: number = HELI_SHOT.fov;
  far: number = HELI_SHOT.far;
  /** How much further than usual the eye carries in this shot. */
  haze = 1;
  private ready = false;
  /** The height the outside camera takes the aircraft to be at, held softly to where it is, and its rate. */
  private rides = 0;
  private climb = 0;
  /** How far the camera is being held up over a ridge, eased. */
  private lift = 0;
  private liftWant = 0;

  /** Forget the last frame: the next step frames the shot at once, with nothing easing in. */
  snap(): void {
    this.ready = false;
  }

  step(input: HeliShotInput): void {
    const { dt, ground } = input;
    const fresh = !this.ready;
    this.ready = true;
    const ease = (rate: number): number => (fresh ? 1 : 1 - Math.exp(-Math.max(0, dt) * rate));
    const ax = input.x;
    const ay = input.y;
    const az = ground(ax, ay) + Math.max(0, input.agl) + HELI_SHOT.body * CRAFT.size;
    const e = this.eye;
    const f = this.forward;
    this.far = HELI_SHOT.far;

    if (input.mode === 'cabin') {
      const c = HELI_SHOT.cabin;
      const cos = Math.cos(input.heading);
      const sin = Math.sin(input.heading);
      // The aircraft's own +y is the map's turned the other way (see MachineMesh.begin).
      e[0] = ax + (cos * c.ahead + sin * c.across) * CRAFT.size;
      e[1] = ay + (sin * c.ahead - cos * c.across) * CRAFT.size;
      // Riding in it, as it stands: on its skids on the highest snow under them, or in the air over the snow there.
      const base = ground(ax, ay);
      const lift = aircraftLift(input.heading, (dx, dy) => ground(ax + dx, ay + dy) - base);
      e[2] = base + lift + Math.max(0, input.agl) + c.up * CRAFT.size;
      f[0] = cos * Math.cos(c.pitch);
      f[1] = sin * Math.cos(c.pitch);
      f[2] = Math.sin(c.pitch);
      this.yaw = input.heading;
      this.grand = 0;
      this.over = 0;
      this.round = 0;
      this.fov = c.fov;
      this.haze = 1;
      return;
    }

    // The camera's own height is held to the aircraft's softly. Flying up a mountain the aircraft climbs in surges, and
    // a camera bolted to it took the whole picture up and down with every one. Held softly, the aircraft rises and
    // settles a little in the picture and the mountain behind it keeps still. It still looks where the aircraft is.
    if (fresh) {
      this.rides = az;
      this.climb = 0;
    } else if (dt > 0) {
      const d = this.rides - az;
      // The further behind it is left, the harder it is pulled: over country that throws the aircraft about it keeps
      // up, without ever being stopped short.
      const most = HELI_SHOT.above * HELI_SHOT.slack;
      const w = HELI_SHOT.follow * (1 + HELI_SHOT.catch * (d / most) ** 2);
      const k = Math.exp(-w * dt);
      const t = (this.climb + w * d) * dt;
      this.rides = az + (d + t) * k;
      this.climb = (this.climb - w * t) * k;
    }
    const rides = this.rides;
    this.over += ((input.overlook ? 1 : 0) - this.over) * ease(HELI_SHOT.overlook.ease);
    const o = smooth(this.over);
    const want = o > 0.5 ? HELI_SHOT.overlook.yaw : input.heading;
    this.yaw = wrap(this.yaw + wrap(want - this.yaw) * ease(HELI_SHOT.turn));
    const peak = input.peak;
    const off = peak ? Math.hypot(ax - peak.x, ay - peak.y) : 0;
    const wide = peak ? smooth((off - HELI_SHOT.grand.near) / (HELI_SHOT.grand.far - HELI_SHOT.grand.near)) : 0;
    this.grand += (wide - this.grand) * ease(HELI_SHOT.grand.ease);
    const k = smooth(this.grand);

    // Behind and above the aircraft, looking just ahead of it.
    const cy = Math.cos(this.yaw);
    const sy = Math.sin(this.yaw);
    const L = HELI_SHOT.overlook;
    const back = HELI_SHOT.back + (L.back - HELI_SHOT.back) * o;
    const above = HELI_SHOT.above + (L.above - HELI_SHOT.above) * o;
    const ahead = HELI_SHOT.ahead + (L.ahead - HELI_SHOT.ahead) * o;
    const below = HELI_SHOT.below + (L.below - HELI_SHOT.below) * o;
    const nx = ax - cy * back;
    const ny = ay - sy * back;
    const nz = rides + above;
    let fx = ax + cy * ahead - nx;
    let fy = ay + sy * ahead - ny;
    let fz = az - below - nz;
    let n = Math.hypot(fx, fy, fz) || 1;
    fx /= n; fy /= n; fz /= n;

    let ex = nx;
    let ey = ny;
    let ez = nz;
    if (k > 0 && peak) {
      // The wide shot: back down the line from the summit, the aircraft below the middle and the mountain above it.
      const g = HELI_SHOT.grand;
      const ux = off > 1 ? (ax - peak.x) / off : -cy;
      const uy = off > 1 ? (ay - peak.y) / off : -sy;
      const gx = ax + ux * g.back;
      const gy = ay + uy * g.back;
      const gz = rides + g.above;
      const peakZ = ground(peak.x, peak.y) + g.peakAbove;
      const toCraft = Math.atan2(az - gz, g.back);
      const toPeak = Math.atan2(peakZ - gz, off + g.back);
      const pitch = toCraft + (toPeak - toCraft) * g.frame;
      const wx = -ux * Math.cos(pitch);
      const wy = -uy * Math.cos(pitch);
      const wz = Math.sin(pitch);
      ex += (gx - ex) * k;
      ey += (gy - ey) * k;
      ez += (gz - ez) * k;
      fx += (wx - fx) * k;
      fy += (wy - fy) * k;
      fz += (wz - fz) * k;
      n = Math.hypot(fx, fy, fz) || 1;
      fx /= n; fy /= n; fz /= n;
    }
    // Round the aircraft on the way in to a pad: from where the camera is, on round the side and ahead of it.
    const O = HELI_SHOT.orbit;
    const wasRound = this.round;
    this.round += ((input.orbit ? 1 : 0) - this.round) * ease(O.ease);
    if (!input.orbit && this.round < 1e-3) this.round = 0;
    if (wasRound <= 1e-3 && this.round > 1e-3) this.spin = this.yaw;
    const r = smooth(this.round);
    if (r > 0) {
      this.spin = wrap(this.spin + ((Math.PI * 2) / O.turn) * (input.reduced ? O.reduced : 1) * Math.max(0, dt) * smooth(this.round * 1.6));
      // Where it is round the aircraft, measured from behind it: it sets off toward the side as it comes in.
      const at = this.spin + O.lead * Math.PI * r;
      const ox = ax - Math.cos(at) * O.radius;
      const oy = ay - Math.sin(at) * O.radius;
      const oz = rides + O.above + O.swoop * Math.sin(at * 2 + 0.6);
      // Looking at the aircraft, a little over it, so the snow beyond fills the picture behind it.
      let wx = ax - ox;
      let wy = ay - oy;
      let wz = az + 8 - oz;
      const m = Math.hypot(wx, wy, wz) || 1;
      wx /= m; wy /= m; wz /= m;
      ex += (ox - ex) * r;
      ey += (oy - ey) * r;
      ez += (oz - ez) * r;
      fx += (wx - fx) * r;
      fy += (wy - fy) * r;
      fz += (wz - fz) * r;
      n = Math.hypot(fx, fy, fz) || 1;
      fx /= n; fy /= n; fz /= n;
    }
    // Never in the snow: over a ridge behind the aircraft the camera rises with it.
    // It is lifted clear early and let down slowly, so a ridge passing under the camera is a swell and not a bump: the
    // snow it is about to be over (the way to the aircraft is the way it is going) counts before it gets there.
    let need = 0;
    for (let i = 0; i <= HELI_SHOT.lookahead; i++) {
      const t = (i / HELI_SHOT.lookahead) * 0.8;
      const room = HELI_SHOT.clearance + HELI_SHOT.swell * (1 - 0.75 * (i / HELI_SHOT.lookahead));
      need = Math.max(need, ground(ex + (ax - ex) * t, ey + (ay - ey) * t) + room - ez);
    }
    this.liftWant = fresh ? need : this.liftWant + (need - this.liftWant) * ease(need > this.liftWant ? 6 : 0.9);
    this.lift = fresh ? need : this.lift + (this.liftWant - this.lift) * ease(7);
    ez += this.lift;
    ez = Math.max(ez, ground(ex, ey) + HELI_SHOT.clearance, ground((ex + ax) / 2, (ey + ay) / 2) + HELI_SHOT.clearance);
    // Going round, lifted over a ridge it still looks at the aircraft, so it stays in the middle of the picture.
    if (r > 0) {
      let wx = ax - ex;
      let wy = ay - ey;
      let wz = az + 8 - ez;
      const m = Math.hypot(wx, wy, wz) || 1;
      wx /= m; wy /= m; wz /= m;
      fx += (wx - fx) * r;
      fy += (wy - fy) * r;
      fz += (wz - fz) * r;
      n = Math.hypot(fx, fy, fz) || 1;
      fx /= n; fy /= n; fz /= n;
    }
    e[0] = ex; e[1] = ey; e[2] = ez;
    f[0] = fx; f[1] = fy; f[2] = fz;
    this.fov = HELI_SHOT.fov + (HELI_SHOT.grand.fov - HELI_SHOT.fov) * k + (O.fov - HELI_SHOT.fov) * r;
    this.haze = Math.max(1 + (HELI_SHOT.grand.haze - 1) * k, 1 + (L.haze - 1) * o);
  }
}
