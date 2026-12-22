// The light snow on the Valley Road, as the rider on the sled sees it: flakes hanging in the air ahead, which the
// sled drives into. Standing still they sift down. The faster it goes the faster they come out of the middle of the
// picture and the longer they smear, and while it is gaining speed they smear longer again, so the pull of the
// throttle is something seen and not only a number going up.
//
// A canvas laid over the follow camera's picture. Decoration only: nothing in the game reads it. What it would draw
// is worked out in `step`, in plain numbers a test can read; `draw` only paints them.

export const SPEED_SNOW = {
  /** How many flakes: a light fall. Fewer with reduced motion, and they only sift. */
  flakes: 84,
  still: 26,
  /** How near a flake comes before it is past the rider, as a share of how far off it starts. */
  near: 0.07,
  /** Depths a second toward the rider: standing, and added at the sled's top speed. */
  drift: 0.035,
  rush: 1.7,
  /** How fast they sift down, standing, in picture-heights a second at the far end. */
  fall: 0.07,
  /** How long a flake is smeared for, in seconds: at a steady pace, and added at full acceleration. */
  shutter: 0.028,
  surge: 0.05,
  /** The acceleration, in world units a second each second, that counts as full. */
  hard: 110,
  /** How far the middle the flakes come out of moves across the picture for each radian the camera looks off the sled's heading. */
  swing: 0.55,
} as const;

/**
 * On skis, on any mountain, the same snow rushes past the Lead: it comes in from `from` and is all there by `to`,
 * in world units a second, and `top` counts as the sled's top speed does on the road. A Lead flat out on the Wild
 * Mountain runs about 115–160, on Titan Mountain up to 230.
 */
export const SKI_SPEED_SNOW = { from: 80, to: 165, top: 210 } as const;

export interface SpeedSnowInput {
  /** The sled's speed as a share of its top speed, 0..1. */
  pace: number;
  /** How hard it is gaining speed, in world units a second each second. Slowing counts as none. */
  accel: number;
  /** The way the sled is heading less the way the camera looks, in radians. */
  off: number;
  /** How much of it to show, 0..1. */
  show: number;
  reduced: boolean;
}

export interface SpeedStreak {
  /** From and to, in shares of the picture: 0..1 across and down. */
  x0: number; y0: number; x1: number; y1: number;
  /** How thick, in shares of the picture's height, and how solid. */
  size: number;
  alpha: number;
}

interface Flake { x: number; y: number; z: number; size: number }

const clamp01 = (v: number): number => (v > 0 ? (v < 1 ? v : 1) : 0);

export class SpeedSnow {
  private readonly flakes: Flake[] = [];
  private seed = 20231;
  /** What the last step would draw. */
  readonly streaks: SpeedStreak[] = [];
  /** The longest streak of the last step, in shares of the picture's height. */
  longest = 0;

  constructor() {
    for (let i = 0; i < SPEED_SNOW.flakes; i++) this.flakes.push(this.spawn(this.roll()));
  }

  /** A cheap repeatable roll: the same fall every time, and nothing in the game's own dice is touched. */
  private roll(): number {
    this.seed = (this.seed * 1103515245 + 12345) & 0x7fffffff;
    return this.seed / 0x7fffffff;
  }

  private spawn(z: number): Flake {
    return { x: this.roll() * 2 - 1, y: this.roll() * 2 - 1, z: SPEED_SNOW.near + (1 - SPEED_SNOW.near) * z, size: 0.6 + this.roll() * 0.9 };
  }

  step(dt: number, input: SpeedSnowInput): void {
    const S = SPEED_SNOW;
    this.streaks.length = 0;
    this.longest = 0;
    const show = clamp01(input.show);
    if (show <= 0) return;
    const pace = input.reduced ? 0 : clamp01(input.pace);
    const surge = input.reduced ? 0 : clamp01(input.accel / S.hard);
    const rate = S.drift + S.rush * pace;
    const shutter = S.shutter + S.surge * surge;
    const count = input.reduced ? S.still : S.flakes;
    // The middle they come out of: where the sled is going, which is off to one side when the camera looks across it.
    const cx = 0.5 + Math.max(-0.42, Math.min(0.42, Math.tan(Math.max(-1.2, Math.min(1.2, input.off))) * S.swing));
    const cy = 0.44;
    for (let i = 0; i < count; i++) {
      let f = this.flakes[i];
      f.z -= rate * dt;
      f.y += S.fall * f.z * dt * (input.reduced ? 0.5 : 1);
      if (f.z <= S.near || f.y > 1.2) f = this.flakes[i] = this.spawn(f.z <= S.near ? 1 : this.roll());
      const x1 = cx + (f.x * 0.5) / f.z * S.near * 7;
      const y1 = cy + (f.y * 0.5) / f.z * S.near * 7;
      if (x1 < -0.1 || x1 > 1.1 || y1 < -0.1 || y1 > 1.1) {
        // Gone past the edge of the picture: it is behind the rider now.
        if (pace > 0.02) this.flakes[i] = this.spawn(1);
        continue;
      }
      // Where it was a shutter ago: further off, so nearer the middle.
      const zb = f.z + rate * shutter;
      const x0 = cx + (f.x * 0.5) / zb * S.near * 7;
      const y0 = cy + (f.y * 0.5) / zb * S.near * 7;
      const near = 1 - f.z;
      const length = Math.hypot(x1 - x0, y1 - y0);
      if (length > this.longest) this.longest = length;
      this.streaks.push({ x0, y0, x1, y1, size: f.size * (0.0022 + 0.0042 * near), alpha: show * (0.35 + 0.55 * near) * (1 - 0.3 * Math.min(1, length * 9)) });
    }
  }

  draw(ctx: CanvasRenderingContext2D, w: number, h: number): void {
    ctx.clearRect(0, 0, w, h);
    ctx.strokeStyle = '#ffffff';
    ctx.lineCap = 'round';
    for (const s of this.streaks) {
      ctx.globalAlpha = clamp01(s.alpha);
      ctx.lineWidth = Math.max(1, s.size * h);
      ctx.beginPath();
      ctx.moveTo(s.x0 * w, s.y0 * h);
      // A flake that has not moved is still a flake: a round dot.
      ctx.lineTo(s.x1 * w + 0.01, s.y1 * h);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  }
}
