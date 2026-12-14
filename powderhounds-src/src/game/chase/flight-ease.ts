// The helicopter as the follow camera draws it in the air: the same flight the rules fly, with the corners taken out.
// The rules fly it straight from waypoint to waypoint at a fixed height over whatever snow is under it, so drawn as
// flown it turns on the spot at each waypoint and rides every ridge and gully like a cart on a track. Here its path
// is rounded through the turns, its nose comes round the way a pilot brings it, and it holds a height over the lie of
// the country rather than over each bump of it. On the ground and close to it, it is exactly where the rules have it:
// it lands, loads and lifts on the spot they say.
// Nothing here is read back by the rules. Pure numbers: no Phaser, no DOM, no WebGL.

export interface FlownCraft {
  x: number;
  y: number;
  heading: number;
  /** Skids over the snow under it. */
  agl: number;
}

export const FLIGHT_EASE = {
  /** How firmly the drawn aircraft is held to the flown path, its nose to the flown heading and its height to the eased height, per second. */
  path: 2.6,
  turn: 2.2,
  height: 1.2,
  /** The country its height is held over: this far ahead of and behind it, sampled `samples` times. */
  window: 600,
  samples: 9,
  /** Never less than this share of its flown height over the snow right under it. */
  floor: 0.45,
  /**
   * It looks this many seconds up its way, to `most` at the furthest, for snow that would bring it under that floor,
   * and starts up for it with `spare` to spare.
   */
  ahead: { seconds: 3, most: 700, samples: 10, spare: 6 },
  /** Below `from` over the snow it is drawn exactly as flown; by `full` the easing is all in. */
  from: 8,
  full: 60,
  /** Moved further than this in a frame, it has changed mountains: start again from where it is. */
  jump: 500,
} as const;

const wrap = (a: number): number => {
  let w = a % (Math.PI * 2);
  if (w > Math.PI) w -= Math.PI * 2;
  if (w < -Math.PI) w += Math.PI * 2;
  return w;
};
const smooth = (t: number): number => {
  const x = t < 0 ? 0 : t > 1 ? 1 : t;
  return x * x * (3 - 2 * x);
};

/** A critically damped spring: no overshoot, no sudden start. Returns the new [value, rate]. */
function settle(value: number, rate: number, target: number, omega: number, dt: number): [number, number] {
  const d = value - target;
  const e = Math.exp(-omega * dt);
  const t = (rate + omega * d) * dt;
  return [target + (d + t) * e, (rate - omega * t) * e];
}

export class FlightEase implements FlownCraft {
  x = 0;
  y = 0;
  heading = 0;
  agl = 0;
  private sx = 0;
  private sy = 0;
  private vx = 0;
  private vy = 0;
  private sh = 0;
  private vh = 0;
  private alt = 0;
  private va = 0;
  private lastX = 0;
  private lastY = 0;
  private ready = false;

  /** Forget the last frame: the next step starts from where the aircraft is. */
  snap(): void {
    this.ready = false;
  }

  step(dt: number, craft: FlownCraft, ground: (x: number, y: number) => number): this {
    const E = FLIGHT_EASE;
    const cos = Math.cos(craft.heading);
    const sin = Math.sin(craft.heading);
    const under = ground(craft.x, craft.y);
    // The lie of the country along its way: the snow under it weighs most, the far ends of the window least.
    let sum = 0;
    let weight = 0;
    for (let i = 0; i < E.samples; i++) {
      const k = (i / (E.samples - 1)) * 2 - 1;
      const w = 1 - Math.abs(k) * 0.75;
      sum += ground(craft.x + cos * k * E.window, craft.y + sin * k * E.window) * w;
      weight += w;
    }
    // The snow it is flying at: whatever stands higher than its floor over the next couple of seconds of its way is
    // climbed for now, while there is time to do it gently. Left until it was underneath, a steep face came as a kick.
    const moved = this.ready && dt > 0 ? Math.hypot(craft.x - this.lastX, craft.y - this.lastY) : 0;
    const pace = this.ready && dt > 0 && moved < E.jump ? moved / dt : 0;
    const way = pace > 1 ? Math.atan2(craft.y - this.lastY, craft.x - this.lastX) : craft.heading;
    this.lastX = craft.x;
    this.lastY = craft.y;
    let rising = under + craft.agl * E.floor;
    const reach = Math.min(E.ahead.most, pace * E.ahead.seconds);
    if (reach > 1) {
      const wc = Math.cos(way);
      const ws = Math.sin(way);
      for (let i = 1; i <= E.ahead.samples; i++) {
        const d = (i / E.ahead.samples) * reach;
        rising = Math.max(rising, ground(craft.x + wc * d, craft.y + ws * d) + craft.agl * E.floor + E.ahead.spare);
      }
    }
    const wantAlt = Math.max(sum / weight + craft.agl, rising);
    if (!this.ready || Math.hypot(craft.x - this.sx, craft.y - this.sy) > E.jump) {
      this.ready = true;
      this.sx = craft.x; this.sy = craft.y; this.vx = this.vy = 0;
      this.sh = craft.heading; this.vh = 0;
      this.alt = wantAlt; this.va = 0;
    } else if (dt > 0) {
      [this.sx, this.vx] = settle(this.sx, this.vx, craft.x, E.path, dt);
      [this.sy, this.vy] = settle(this.sy, this.vy, craft.y, E.path, dt);
      let turn: number;
      [turn, this.vh] = settle(0, this.vh, wrap(craft.heading - this.sh), E.turn, dt);
      this.sh = wrap(this.sh + turn);
      [this.alt, this.va] = settle(this.alt, this.va, wantAlt, E.height, dt);
    }
    // Close to the snow it is where the rules have it.
    const k = smooth((craft.agl - E.from) / (E.full - E.from));
    this.x = craft.x + (this.sx - craft.x) * k;
    this.y = craft.y + (this.sy - craft.y) * k;
    this.heading = craft.heading + wrap(this.sh - craft.heading) * k;
    const here = ground(this.x, this.y);
    const flown = here + craft.agl;
    const eased = Math.max(this.alt, here + craft.agl * E.floor);
    this.agl = Math.max(0, flown + (eased - flown) * k - here);
    return this;
  }
}
