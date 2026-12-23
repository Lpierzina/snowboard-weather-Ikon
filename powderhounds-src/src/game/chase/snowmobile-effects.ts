// The snow a snowmobile disturbs, for the follow camera: what its track throws up behind it, what a ski pushes
// aside in a turn, the burst where it lands, and the track it presses into the snow. Everything is held in small
// fixed pools, so however long it is ridden and however hard, the cost of it has a ceiling.
// Pure numbers: no Phaser, no DOM, no WebGL. The renderer draws these with the scene's own sprites.

/** The sheet of the follow camera's sprite list these are cut from. */
export const FX_SHEET = 3;
const SIZE = 128;
const CELL = 64;
const cut = (cx: number, cy: number): readonly [number, number, number, number] =>
  [(cx * CELL + 0.5) / SIZE, (cy * CELL + 0.5) / SIZE, ((cx + 1) * CELL - 0.5) / SIZE, ((cy + 1) * CELL - 0.5) / SIZE];
/** Where each picture is on the sheet: a soft puff, a thrown clod, a soft-edged pool, a length of pressed track. */
export const FX = { size: SIZE, puff: cut(0, 0), clod: cut(1, 0), pool: cut(0, 1), track: cut(1, 1) } as const;
const within = (cell: readonly number[], u0: number, v0: number, u1: number, v1: number): readonly [number, number, number, number] =>
  [cell[0] + (cell[2] - cell[0]) * u0, cell[1] + (cell[3] - cell[1]) * v0, cell[0] + (cell[2] - cell[0]) * u1, cell[1] + (cell[3] - cell[1]) * v1];
/** Cut from the middle of the pressed track: a belt's barred print on its own, and one row of it for a smooth runner's groove. */
export const FX_BELT = within(FX.track, 0.3, 0, 0.7, 1);
export const FX_GROOVE = within(FX.track, 0.3, 0.03, 0.7, 0.03);
/** What a length of ground is: a snowmobile's track, the hollow of a landing, one belt of a snowcat, a sled's groove. */
export const FX_GROUND = { track: 0, hollow: 1, belt: 2, groove: 3 } as const;
const GROUND_CELL = [FX.track, FX.pool, FX_BELT, FX_GROOVE] as const;

const smooth = (a: number, b: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/**
 * The sheet itself, already multiplied through by its alpha. Built once. The ground marks are white, to be tinted;
 * thrown snow is white on top and the blue of snow in shade underneath, so it reads as a body against lit snow.
 */
export function fxPixels(): Uint8Array {
  const out = new Uint8Array(SIZE * SIZE * 4);
  const hash = (x: number, y: number): number => {
    const v = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return v - Math.floor(v);
  };
  const noise = (x: number, y: number): number => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const fx = x - i;
    const fy = y - j;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const a = hash(i, j);
    const b = hash(i + 1, j);
    const c = hash(i, j + 1);
    const d = hash(i + 1, j + 1);
    return a + (b - a) * sx + (c - a + (a - b - c + d) * sx) * sy;
  };
  const clods = [0.5, 0.5, 0.3, 0.33, 0.36, 0.2, 0.66, 0.4, 0.21, 0.4, 0.68, 0.2, 0.62, 0.64, 0.19, 0.5, 0.26, 0.14];
  for (let j = 0; j < SIZE; j++) {
    for (let i = 0; i < SIZE; i++) {
      const u = ((i % CELL) + 0.5) / CELL;
      const v = ((j % CELL) + 0.5) / CELL;
      const r = Math.hypot(u - 0.5, v - 0.5) * 2;
      let a: number;
      if (j < CELL && i < CELL) a = (1 - smooth(0.34, 1, r)) * (0.74 + 0.26 * noise(u * 7, v * 7));
      else if (j < CELL) {
        a = 0;
        for (let k = 0; k < clods.length; k += 3) a = Math.max(a, 1 - smooth(0.55, 1, Math.hypot(u - clods[k], v - clods[k + 1]) / clods[k + 2]));
        a *= 1 - smooth(0.8, 1, r);
      } else if (i < CELL) a = 1 - smooth(0.3, 1, r);
      else {
        // Across it: a ski's groove at each edge and the belt's width between them. Along it: the lugs' bars.
        const groove = Math.max(1 - smooth(0.4, 1, Math.abs(u - 0.075) / 0.045), 1 - smooth(0.4, 1, Math.abs(u - 0.925) / 0.045)) * 0.85;
        const band = 1 - smooth(0.165, 0.2, Math.abs(u - 0.5));
        const bar = 0.5 + 0.5 * smooth(0.12, 0.2, Math.abs(((v * 4) % 1) - 0.5));
        a = Math.max(groove, band * bar);
      }
      const at = (j * SIZE + i) * 4;
      const alpha = clamp(a, 0, 1) * 255;
      const shade = j < CELL ? smooth(0.3, 0.86, v + (u - 0.5) * 0.18) : 0;
      out[at] = Math.round(alpha * (1 - 0.4 * shade));
      out[at + 1] = Math.round(alpha * (1 - 0.29 * shade));
      out[at + 2] = Math.round(alpha * (1 - 0.12 * shade));
      out[at + 3] = Math.round(alpha);
    }
  }
  return out;
}

/** What the effects ask of the sprite list they are drawn into: the follow camera's own (renderer.ts). */
export interface FxList {
  count: number;
  upright(sheet: number, x: number, y: number, height: number, w: number, h: number, ox: number, oy: number, u0: number, v0: number, u1: number, v1: number,
    rotation: number, tint: number, alpha: number, top: boolean, aside?: number): void;
  patch(sheet: number, corners: ArrayLike<number>, at: number, u0: number, v0: number, u1: number, v1: number, tint: number, alpha: number): void;
}

/** How much the pools hold, at full detail and at low. */
export const FX_BUDGET = {
  high: { particles: 72, trail: 64, roost: 40, spray: 22, burst: 12, life: 16, wash: 34 },
  low: { particles: 28, trail: 24, roost: 15, spray: 8, burst: 6, life: 9, wash: 12 },
} as const;

/** Where on a machine the snow comes from, in its own axes, for one that is not a snowmobile. */
export interface FxShape {
  /** Where its track throws snow from going forward and backing up, how far across that is spread, and how big the puffs are against a snowmobile's. */
  rear: number;
  front: number;
  spread: number;
  puff: number;
  /** Where the snow it pushes aside in a turn or through deep snow leaves it: how far ahead, over what length, how far out. */
  side: { ahead: number; run: number; out: number };
  /** The track it presses: half its width, how far ahead of its middle the newest of it is, the length of a section, and which picture (`FX_GROUND`). */
  trail: { half: number; ahead: number; step: number; kind: number };
}
/** The snowmobile: one belt between two skis. */
export const SLED_SHAPE: FxShape = { rear: -47, front: 6, spread: 13, puff: 1, side: { ahead: 22, run: 16, out: 18 }, trail: { half: 20, ahead: 4, step: 13, kind: 0 } };

/** One machine as the effects need it this frame. */
export interface FxSource {
  x: number;
  y: number;
  /** The snow under it. */
  ground: number;
  heading: number;
  speed: number;
  steer: number;
  throttle: number;
  powder: number;
  air: number;
  /** False while it is on its side or upside down: nothing is driven into the snow. */
  upright: boolean;
  trail: boolean;
  reduced: boolean;
  /** How many times the usual snow comes off the back of the track: more than 1 setting off flat out. */
  roost?: number;
  /** Left out, it is a snowmobile. */
  shape?: FxShape;
}

/** What each machine carries between frames: snow owed to its plumes, and the end of the track it has laid. */
export class FxTrace {
  roost = 0;
  spray = 0;
  /** The last section of track laid: left edge, middle, right edge, each x, y, height. */
  readonly laid = new Float32Array(9);
  readonly head = new Float32Array(9);
  laying = false;
  strength = 0;
  flip = 1;
  /** Which picture the track it is laying is cut from (`FX_GROUND`). */
  kind = 0;

  reset(): void {
    this.roost = this.spray = 0;
    this.laying = false;
  }
}

const PARTICLE = 12;
const SEGMENT = 21;
const SNOW = 0xf3f7fd;
const PRESSED = 0x9db1cf;
const GRAVITY = 150;

export class SnowmobileEffects {
  /** x, y, z, vx, vy, vz, age, life, size, growth, alpha, kind (0 puff, 1 clod, 2 powder blown on the air). */
  private readonly particles = new Float32Array(FX_BUDGET.high.particles * PARTICLE);
  /** Six points (left, middle, right at the old end, then at the new), when it was laid, how strongly, and its kind (`FX_GROUND`). */
  private readonly segments = new Float32Array(FX_BUDGET.high.trail * SEGMENT);
  private laid = 0;
  private seed = 0x9e3779b9;
  private readonly corners = new Float32Array(12);
  private readonly near = new Float32Array(9);
  private readonly far = new Float32Array(9);
  low = false;
  /** Live puffs and lengths of track after the last step, and the most there have ever been at once. */
  readonly stats = { particles: 0, trail: 0, peak: 0, quads: 0 };

  private random(): number {
    this.seed = (Math.imul(this.seed, 1664525) + 1013904223) >>> 0;
    return this.seed / 4294967296;
  }

  private get budget(): (typeof FX_BUDGET)['high' | 'low'] {
    return this.low ? FX_BUDGET.low : FX_BUDGET.high;
  }

  clear(): void {
    this.particles.fill(0);
    this.segments.fill(0);
    this.laid = 0;
    this.stats.particles = this.stats.trail = this.stats.quads = 0;
  }

  /** A puff into the pool. When the pool is full it takes the place of the one nearest its end. */
  /** One puff of snow thrown by something the feeds do not know of: a blade, a door of snow off a roof. */
  puff(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, growth: number, alpha: number, clod = false): void {
    this.spawn(x, y, z, vx, vy, vz, life, size, growth, alpha, clod ? 1 : 0);
  }

  private spawn(x: number, y: number, z: number, vx: number, vy: number, vz: number, life: number, size: number, growth: number, alpha: number, kind: number): void {
    const p = this.particles;
    const cap = this.budget.particles;
    let at = -1;
    let least = Infinity;
    for (let i = 0; i < cap; i++) {
      const o = i * PARTICLE;
      const left = p[o + 7] - p[o + 6];
      if (left <= 0) { at = o; break; }
      if (left < least) { least = left; at = o; }
    }
    if (at < 0) return;
    p[at] = x; p[at + 1] = y; p[at + 2] = z;
    p[at + 3] = vx; p[at + 4] = vy; p[at + 5] = vz;
    p[at + 6] = 0; p[at + 7] = life; p[at + 8] = size; p[at + 9] = growth; p[at + 10] = alpha; p[at + 11] = kind;
  }

  /**
   * What one machine throws this frame. The track's plume is fed by how hard the belt is working and how loose the
   * snow is; a ski's by how hard it is turned. Nothing is thrown from the air.
   */
  feed(trace: FxTrace, s: FxSource, dt: number, time: number, groundAt: (x: number, y: number) => number): void {
    const budget = this.budget;
    const shape = s.shape ?? SLED_SHAPE;
    const cos = Math.cos(s.heading);
    const sin = Math.sin(s.heading);
    const pace = Math.abs(s.speed);
    const calm = s.reduced ? 0.4 : 1;
    const onSnow = s.air < 1.5 && s.upright;
    const loose = 0.28 + 0.72 * s.powder;
    const dir = s.speed < -1 ? -1 : 1;

    const churn = onSnow && (pace > 6 || s.throttle > 0.25) ? clamp((pace / 170) * 0.55 + s.throttle * 0.75, 0, 1) * loose : 0;
    trace.roost = Math.min(3 * (s.roost ?? 1), trace.roost + budget.roost * churn * calm * (s.roost ?? 1) * dt);
    while (trace.roost >= 1) {
      trace.roost--;
      const across = (this.random() - 0.5) * shape.spread;
      const clod = this.random() < 0.22;
      // Up and back off the end of the track, fanning out, and carried along a little by the machine.
      const back = (30 + 70 * s.throttle + 0.15 * pace) * (clod ? 1.25 : 1);
      const side = (this.random() - 0.5) * 2 * (16 + 30 * s.powder) + across * 1.6;
      const along = s.speed * 0.38 - dir * back;
      // Off the back of the track going forward; out from under the front of it backing up.
      const from = dir > 0 ? shape.rear : shape.front;
      this.spawn(
        s.x + cos * from + sin * across, s.y + sin * from - cos * across, s.ground + 2.5,
        cos * along + sin * side, sin * along - cos * side, 28 + 52 * s.throttle * (0.4 + 0.6 * s.powder) + this.random() * 22,
        clod ? 0.42 + this.random() * 0.2 : 0.46 + this.random() * 0.38 + 0.25 * s.powder,
        (clod ? 2.6 + this.random() * 1.8 : 5.2 + this.random() * 3.6) * shape.puff * (1 + 0.3 * ((s.roost ?? 1) - 1)), clod ? 0.2 : 2.2 + s.powder, clod ? 0.9 : 0.6 + 0.25 * s.powder, clod ? 1 : 0,
      );
    }

    const carve = onSnow ? clamp(Math.abs(s.steer) * 1.4 - 0.25, 0, 1) * clamp(pace / 120, 0, 1) * (0.35 + 0.65 * s.powder) : 0;
    const bow = onSnow ? clamp((s.powder - 0.45) * 1.8, 0, 1) * clamp(pace / 140, 0, 1) * 0.7 : 0;
    trace.spray = Math.min(3, trace.spray + budget.spray * Math.max(carve, bow) * calm * dt);
    while (trace.spray >= 1) {
      trace.spray--;
      // The loaded ski is the outside one; ploughing straight through deep snow, each in turn.
      trace.flip = -trace.flip;
      const side = carve >= bow ? (s.steer > 0 ? 1 : -1) : trace.flip;
      const ahead = shape.side.ahead + this.random() * shape.side.run;
      const out = (24 + 42 * Math.max(carve, bow)) * (0.7 + 0.6 * this.random());
      const along = s.speed * 0.5;
      this.spawn(
        s.x + cos * ahead + sin * side * shape.side.out, s.y + sin * ahead - cos * side * shape.side.out, s.ground + 1.5,
        cos * along + sin * side * out, sin * along - cos * side * out, 16 + 26 * s.powder + this.random() * 12,
        0.34 + this.random() * 0.3 + 0.2 * s.powder, (3.4 + this.random() * 2.4) * shape.puff, 2 + s.powder, 0.46 + 0.22 * s.powder, 0,
      );
    }

    // The track it leaves: a strip of the snow's own surface, laid a length at a time behind the skis.
    if (!s.trail || !onSnow) {
      trace.laying = false;
      return;
    }
    const head = trace.head;
    const TRAIL = shape.trail;
    trace.kind = TRAIL.kind;
    const cx = s.x + cos * TRAIL.ahead;
    const cy = s.y + sin * TRAIL.ahead;
    for (let k = 0; k < 3; k++) {
      const across = (1 - k) * TRAIL.half;
      const x = cx + sin * across;
      const y = cy - cos * across;
      head[k * 3] = x;
      head[k * 3 + 1] = y;
      head[k * 3 + 2] = groundAt(x, y) + 0.4;
    }
    trace.strength = 0.26 + 0.46 * s.powder;
    if (!trace.laying) {
      trace.laid.set(head);
      trace.laying = true;
      return;
    }
    const moved = Math.hypot(head[3] - trace.laid[3], head[4] - trace.laid[4]);
    if (moved > 80) trace.laid.set(head);
    else if (moved >= TRAIL.step + pace * 0.03) {
      this.lay(trace.laid, head, time, trace.strength, TRAIL.kind);
      trace.laid.set(head);
    }
  }

  private lay(from: ArrayLike<number>, to: ArrayLike<number>, time: number, strength: number, kind: number): void {
    const cap = this.budget.trail;
    const at = (this.laid++ % cap) * SEGMENT;
    const g = this.segments;
    for (let k = 0; k < 9; k++) {
      g[at + k] = from[k];
      g[at + 9 + k] = to[k];
    }
    g[at + 18] = time;
    g[at + 19] = strength;
    g[at + 20] = kind;
  }

  /**
   * A helicopter's rotor wash on the snow under it (see `dustOff`): snow torn up from under its disc, `radius` round
   * (x, y), and blown out and up in a low billowing ring, as much of it as `strength` (0..1) says. What is owed to it
   * between frames is kept on `trace`.
   */
  wash(trace: FxTrace, x: number, y: number, radius: number, strength: number, reduced: boolean, dt: number, groundAt: (x: number, y: number) => number): void {
    const k = clamp(strength, 0, 1);
    trace.roost = Math.min(4, trace.roost + this.budget.wash * k * (reduced ? 0.4 : 1) * Math.max(0, dt));
    while (trace.roost >= 1) {
      trace.roost--;
      const a = this.random() * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      const r = radius * (0.2 + 0.65 * this.random());
      const px = x + c * r;
      const py = y + s * r;
      const out = (60 + 120 * k) * (0.7 + 0.6 * this.random());
      this.spawn(
        px, py, groundAt(px, py) + 3, c * out, s * out, 10 + (14 + 26 * this.random()) * k,
        1.1 + this.random() * 0.8, 8 + this.random() * 6, 3.4, 0.3 + 0.32 * k, 2,
      );
    }
  }

  /** A landing or a blow: one ring of snow thrown outward, and the hollow it leaves. `groundAt` is asked four times. */
  burst(s: FxSource, strength: number, time: number, groundAt: (x: number, y: number) => number): void {
    const budget = this.budget;
    const cos = Math.cos(s.heading);
    const sin = Math.sin(s.heading);
    const hard = clamp(strength, 0, 1);
    const count = Math.round(budget.burst * (0.5 + 0.5 * hard) * (s.reduced ? 0.5 : 1));
    for (let i = 0; i < count; i++) {
      const a = ((i + this.random()) / count) * Math.PI * 2;
      const along = Math.cos(a) * (26 + this.random() * 16);
      const across = Math.sin(a) * (13 + this.random() * 8);
      const out = (34 + 50 * hard) * (0.6 + 0.6 * this.random());
      const ox = Math.cos(a) * out;
      const oy = Math.sin(a) * out;
      this.spawn(
        s.x + cos * along + sin * across, s.y + sin * along - cos * across, s.ground + 2,
        cos * ox + sin * oy + cos * s.speed * 0.3, sin * ox - cos * oy + sin * s.speed * 0.3, 26 + 40 * hard + this.random() * 16,
        0.5 + this.random() * 0.4, 5 + this.random() * 4 + 3 * hard, 2.6, 0.62, i % 4 === 3 ? 1 : 0,
      );
    }
    const from = this.near;
    const to = this.far;
    const reachX = 44 + 14 * hard;
    const reachY = 26 + 8 * hard;
    for (let k = 0; k < 3; k++) {
      const across = (1 - k) * reachY;
      for (const [out, along] of [[from, -reachX], [to, reachX]] as const) {
        const x = s.x + cos * along + sin * across;
        const y = s.y + sin * along - cos * across;
        out[k * 3] = x;
        out[k * 3 + 1] = y;
        out[k * 3 + 2] = groundAt(x, y) + 0.45;
      }
    }
    this.lay(from, to, time, 0.3 + 0.35 * hard, FX_GROUND.hollow);
  }

  /** Moves the snow in the air on by `dt`. */
  step(dt: number): void {
    const p = this.particles;
    let live = 0;
    if (dt > 0) {
      const drag = Math.exp(-dt * 1.9);
      for (let o = 0; o < p.length; o += PARTICLE) {
        if (p[o + 7] <= 0) continue;
        p[o + 6] += dt;
        if (p[o + 6] >= p[o + 7]) {
          p[o + 7] = 0;
          continue;
        }
        // A clod falls hard; snow blown up by a rotor hangs on the air.
        const heavy = p[o + 11] === 1 ? 1.5 : p[o + 11] === 2 ? 0.06 : 1;
        p[o + 5] -= GRAVITY * heavy * dt;
        p[o + 3] *= drag;
        p[o + 4] *= drag;
        p[o] += p[o + 3] * dt;
        p[o + 1] += p[o + 4] * dt;
        p[o + 2] += p[o + 5] * dt;
        live++;
      }
    } else {
      for (let o = 0; o < p.length; o += PARTICLE) if (p[o + 7] > 0) live++;
    }
    this.stats.particles = live;
    if (live > this.stats.peak) this.stats.peak = live;
  }

  /**
   * Puts this frame's snow into the sprite list: the track on the ground first, then what is in the air.
   * `eye` and `forward` are the camera's, so snow thrown at the lens thins out before it can fill the picture.
   */
  draw(list: FxList, traces: readonly FxTrace[], time: number, eye: ArrayLike<number>, forward: ArrayLike<number>): void {
    const before = list.count;
    const budget = this.budget;
    const g = this.segments;
    const cap = budget.trail;
    const total = Math.min(this.laid, FX_BUDGET.high.trail);
    let shown = 0;
    for (let n = 0; n < total; n++) {
      // Newest first: the oldest lengths fade out before the pool comes round to them again.
      const index = this.laid - 1 - n;
      if (n >= cap || index < 0) break;
      const at = (index % cap) * SEGMENT;
      const age = time - g[at + 18];
      if (age < 0) continue;
      const hollow = g[at + 20] === 1;
      const life = hollow ? 3.2 : budget.life;
      const alpha = g[at + 19] * (1 - smooth(0.5, 1, age / life)) * clamp((cap - n) / (cap * 0.3), 0, 1);
      if (alpha < 0.012) continue;
      this.strip(list, g, at, g, at + 9, GROUND_CELL[g[at + 20]] ?? FX.track, alpha);
      shown++;
    }
    for (const trace of traces) {
      if (!trace.laying) continue;
      if (Math.hypot(trace.head[3] - trace.laid[3], trace.head[4] - trace.laid[4]) < 0.5) continue;
      this.strip(list, trace.laid, 0, trace.head, 0, GROUND_CELL[trace.kind] ?? FX.track, trace.strength);
    }
    this.stats.trail = shown;

    const p = this.particles;
    for (let o = 0; o < p.length; o += PARTICLE) {
      const life = p[o + 7];
      if (life <= 0) continue;
      const t = p[o + 6] / life;
      const depth = (p[o] - eye[0]) * forward[0] + (p[o + 1] - eye[1]) * forward[1] + (p[o + 2] - eye[2]) * forward[2];
      const clod = p[o + 11] === 1;
      const alpha = p[o + 10] * (1 - t) * (1 - t * 0.5) * Math.min(1, p[o + 6] / 0.05) * smooth(16, 64, depth);
      if (alpha < 0.012) continue;
      const size = p[o + 8] * (1 + p[o + 9] * t);
      const cell = clod ? FX.clod : FX.puff;
      list.upright(FX_SHEET, p[o], p[o + 1], p[o + 2], size * 2, size * 2, 0.5, 0.5, cell[0], cell[1], cell[2], cell[3], ((o * 0.37) % 1.1) - 0.55, SNOW, alpha, false);
    }
    this.stats.quads = list.count - before;
  }

  /** One length of ground between two sections, as its left and right halves. */
  private strip(list: FxList, a: ArrayLike<number>, ao: number, b: ArrayLike<number>, bo: number, cell: readonly number[], alpha: number): void {
    const c = this.corners;
    const mid = (cell[0] + cell[2]) / 2;
    for (let half = 0; half < 2; half++) {
      const l = half * 3;
      const r = l + 3;
      // As the picture has them: top left, top right, bottom right, bottom left. The newer end is the top.
      c[0] = b[bo + l]; c[1] = b[bo + l + 1]; c[2] = b[bo + l + 2];
      c[3] = b[bo + r]; c[4] = b[bo + r + 1]; c[5] = b[bo + r + 2];
      c[6] = a[ao + r]; c[7] = a[ao + r + 1]; c[8] = a[ao + r + 2];
      c[9] = a[ao + l]; c[10] = a[ao + l + 1]; c[11] = a[ao + l + 2];
      list.patch(FX_SHEET, c, 0, half ? mid : cell[0], cell[1], half ? cell[2] : mid, cell[3], PRESSED, alpha);
    }
  }
}
