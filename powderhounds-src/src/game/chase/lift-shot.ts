// The camera that rides a chairlift with the Lead in the 3D picture: behind the chair and a little above it, off to
// the side the towers are not on, looking up the line past the rider.
//
// A chair hangs from a rope that sags between its towers and kinks over each one, and the towers stand on the line the
// camera travels. The Lead's own follow camera, which is built to keep a rider on the snow in view round trees and
// rocks, read every one of those as something to get out of the way of: it tipped up and came back down at each tower,
// all the way up the hill. This one does not look for obstructions. It knows where the chair is going, stands clear of
// the towers to begin with, and lets the chair rise and settle a little in the picture as the rope kinks, so the
// mountain behind it does not.
// Pure numbers: no Phaser, no DOM, no WebGL. The scene hands the result to `ChaseRig.seat`.

import type { HeightAt } from './rig';

export interface LiftShotInput {
  dt: number;
  /** The rider on their seat, on the map. */
  x: number;
  y: number;
  /**
   * How high the rider is (the middle of them, not their boots) where they are, and where they will be and were: at a
   * distance along the line from where they are now, ahead of them or (negative) behind.
   */
  height: (along: number) => number;
  /** The way the chair travels (map angle), and how fast along the line. */
  heading: number;
  speed: number;
  /** The side of the line the towers are not on, as seen from the chair: 1 to the left of travel, -1 to the right. */
  out: 1 | -1;
  ground: HeightAt;
  /** Width over height of the picture. */
  aspect: number;
  /** How big people are drawn (see figure-scale.ts): the camera stands in by as much. */
  figure?: number;
}

export const LIFT_SHOT = {
  /** Behind the chair, above the rider, and out from the line of towers. */
  back: 210,
  above: 62,
  out: 46,
  /** It looks at a point this far up the line from the rider. */
  ahead: 190,
  /**
   * The height it looks at there is the rope's this share of the way to that point: all the way and the rider drops to
   * the bottom of the picture on a steep pull; none of it and the camera looks down at the snow under the chair.
   */
  up: 0.4,
  /**
   * The camera's height is the chair's taken over this much of the line either side of it, and the height it looks at
   * over a shorter stretch. The rope's kink at a tower comes through as a swell that long, with the chair rising and
   * settling a little in the picture over it; on a steady pull between towers nothing lags.
   */
  reach: 170,
  look: 90,
  samples: 16,
  /** How firmly the camera is held to that height, per second, and how far apart the two points its rate of climb is read from are. */
  firm: 7,
  step: 6,
  /** Never closer to the snow than this, and it starts to rise this much earlier than it has to. */
  clearance: 34,
  swell: 26,
  far: 9000,
} as const;

/** A critically damped spring: no overshoot, no sudden start. Returns the new [value, rate]. */
function settle(value: number, rate: number, target: number, omega: number, dt: number): [number, number] {
  const d = value - target;
  const e = Math.exp(-omega * dt);
  const t = (rate + omega * d) * dt;
  return [target + (d + t) * e, (rate - omega * t) * e];
}

export class LiftShot {
  readonly eye = new Float64Array(3);
  readonly forward = new Float64Array(3);
  fov = 0.9;
  readonly far: number = LIFT_SHOT.far;
  private ready = false;
  /** The camera's height and the height it looks at, each held to the rope's by a spring, with their rates. */
  private ez = 0;
  private vez = 0;
  private lz = 0;
  private vlz = 0;
  /** How far the camera is being held up over the snow, eased. */
  private lift = 0;
  private vlift = 0;

  /** Forget the last frame: the next step frames the shot at once, with nothing easing in. */
  snap(): void {
    this.ready = false;
  }

  /** The chair's height taken over `reach` of the line either side of it: the middle counts most, the ends least. */
  static level(height: (along: number) => number, reach: number): number {
    const n = LIFT_SHOT.samples;
    let sum = 0;
    let weight = 0;
    for (let i = -n; i <= n; i++) {
      const w = 1 - Math.abs(i) / (n + 1);
      sum += height((i / n) * reach) * w;
      weight += w;
    }
    return sum / weight;
  }

  step(input: LiftShotInput): void {
    const S = LIFT_SHOT;
    const dt = Math.max(0, input.dt);
    const k = Math.max(0.2, Math.min(1, input.figure ?? 1));
    const cos = Math.cos(input.heading);
    const sin = Math.sin(input.heading);
    // Left of travel is (-sin, cos).
    const ox = -sin * input.out;
    const oy = cos * input.out;
    const ex = input.x - cos * S.back * k + ox * S.out * k;
    const ey = input.y - sin * S.back * k + oy * S.out * k;
    const lx = input.x + cos * S.ahead * k;
    const ly = input.y + sin * S.ahead * k;
    // Taken along the rope the height has no lag, but it is a sum of points, and it changes its rate by a hair as the
    // kink passes each one. A stiff spring takes those out; what a spring hangs back by on a climb is given back to it.
    const speed = Math.max(0, input.speed);
    const levelOf = (reach: number, from: number): [number, number] => {
      const at = LiftShot.level((d) => input.height(d + from), reach);
      const rate = ((LiftShot.level((d) => input.height(d + from + S.step), reach) - LiftShot.level((d) => input.height(d + from - S.step), reach)) / (2 * S.step)) * speed;
      return [at, rate];
    };
    const [eyeAt, eyeRate] = levelOf(S.reach, 0);
    // It looks at the rope where the chair will be: up the hill with the lift, not down at the snow under it.
    const [lookAt, lookRate] = levelOf(S.look, S.ahead * k * S.up);
    if (!this.ready) {
      this.ez = eyeAt; this.vez = eyeRate;
      this.lz = lookAt; this.vlz = lookRate;
    } else if (dt > 0) {
      [this.ez, this.vez] = settle(this.ez, this.vez, eyeAt + (2 * eyeRate) / S.firm, S.firm, dt);
      [this.lz, this.vlz] = settle(this.lz, this.vlz, lookAt + (2 * lookRate) / S.firm, S.firm, dt);
    }
    const wantEye = this.ez + S.above * k;
    const wantLook = this.lz;
    // The snow the camera is over and is about to be over: it rises for it early and comes back down slowly.
    let need = 0;
    for (let i = 0; i <= 4; i++) {
      const t = i / 4;
      const room = S.clearance + S.swell * (1 - t);
      need = Math.max(need, input.ground(ex + cos * S.back * k * t, ey + sin * S.back * k * t) + room - wantEye);
    }
    if (!this.ready) {
      this.ready = true;
      this.lift = need; this.vlift = 0;
    } else if (dt > 0) {
      [this.lift, this.vlift] = settle(this.lift, this.vlift, need, need > this.lift ? 3.2 : 1.1, dt);
    }
    const e = this.eye;
    e[0] = ex;
    e[1] = ey;
    e[2] = wantEye + Math.max(0, this.lift);
    const f = this.forward;
    let fx = lx - ex;
    let fy = ly - ey;
    let fz = wantLook - e[2];
    const n = Math.hypot(fx, fy, fz) || 1;
    fx /= n; fy /= n; fz /= n;
    f[0] = fx; f[1] = fy; f[2] = fz;
    // As wide as the Lead's own follow camera at a walk: wide enough on a tall phone, not stretched on a wide desktop.
    this.fov = Math.max(0.86, Math.min(1.3, 2 * Math.atan(Math.tan(0.4) / Math.min(1.9, Math.max(0.3, input.aspect))) * 1.02));
  }
}
