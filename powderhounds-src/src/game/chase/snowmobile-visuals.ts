// The snowmobiles in the follow camera's picture, from one frame to the next. The scene hands over a pose for
// each; this keeps what a pose does not carry (how far the belt has run, where the springs are, how the driver
// is sitting, the snow in the air) and turns the two into a mesh and its effects. It eases toward what it is
// given and never answers back: the machine goes where the rules put it.
// Pure numbers: no Phaser, no DOM, no WebGL.

import { SNOWMOBILE as SLED_PHYSICS, type SnowmobileState } from '../../sim/snowmobile';
import { SnowmobileMesh, type SnowmobileBuild, type SnowmobilePose } from './snowmobile';
import { FxTrace, SnowmobileEffects, type FxList, type FxSource } from './snowmobile-effects';
import { appearanceStamp, leadAppearance } from '../characters/appearance';

/** The most machines drawn solid at once: the Lead's, Tomas's and one standing parked. Any more are left to the scene's sprites. */
export const MAX_SLEDS = 3;
/** Beyond the first distance from the lens a machine is built at low detail; beyond the second it is not built. */
export const SLED_RANGE = { detail: 520, far: 2600 } as const;

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
/** How far a full landing puts the nose down, in radians. It comes back up once and stays there. */
const NOD = { deep: 0.06 } as const;

/** Match the rendered suspension and track load to the Lead sled's simulated state. */
export function leadSnowmobileLoad(
  motion: Pick<SnowmobileState, 'suspension' | 'spin' | 'bog'> | undefined,
  mounted: boolean,
  cleared = 0,
): Pick<SnowmobilePose, 'suspension' | 'spin' | 'bog'> {
  const rest = SLED_PHYSICS.suspensionRest;
  const travel = mounted ? (motion?.suspension ?? rest) - rest : 0;
  return {
    suspension: clamp(travel / (travel < 0 ? rest : 1 - rest), -1, 1),
    spin: mounted ? (motion?.spin ?? 0) : 0,
    // A dismounted sled can still be bogged, but its belt has stopped.
    bog: (motion?.bog ?? 0) * (1 - 0.6 * clamp(cleared, 0, 1)),
  };
}

/** Eases toward a target and arrives, so a machine that has stopped changing stops being rebuilt. */
const toward = (value: number, target: number, k: number): number => {
  const next = value + (target - value) * k;
  return Math.abs(target - next) < 2e-4 ? target : next;
};

let versions = 0;

/** One machine, kept under its id while the scene goes on drawing it. */
export class SnowmobileActor {
  id = '';
  readonly mesh = new SnowmobileMesh();
  readonly trace = new FxTrace();
  /** Bumped whenever the mesh is rebuilt, so it is sent to the GPU only then. */
  version = 0;
  /** The point of the map it is over, the snow there, and the way it points. */
  x = 0;
  y = 0;
  ground = 0;
  heading = 0;
  air = 0;
  /** The snow round it as a plane (rise east, rise south, height at its middle), and how much of it is packed on, how high. */
  readonly plane = new Float32Array(3);
  pack = 0;
  reach = 6;
  /** Eased toward the pose: what the mesh is built from. */
  pitch = 0;
  roll = 0;
  compression = 0;
  steer = 0;
  lean = 0;
  crouch = 0;
  flap = 0;
  sink = 0;
  /** How far the back of it has dug in, 0..1. */
  dug = 0;
  track = 0;
  seenAt = -Infinity;
  frame = -1;
  private fresh = true;
  private impact = 0;
  private peak = 0;
  private hitAt = -Infinity;
  private kick = 0;
  private readonly built = new Float64Array(19).fill(NaN);
  private readonly now = new Float64Array(19);
  private readonly source: FxSource = { x: 0, y: 0, ground: 0, heading: 0, speed: 0, steer: 0, throttle: 0, powder: 0, air: 0, upright: true, trail: true, reduced: false, roost: 1 };
  private readonly input: SnowmobileBuild = {
    heading: 0, pitch: 0, roll: 0, compression: 0, steer: 0, air: 0, track: 0, sink: 0, rider: null, lean: 0, crouch: 0, flap: 0, brake: 0,
    lights: false, cargo: false, low: false, ground: () => 0,
  };

  take(id: string): void {
    this.id = id;
    this.fresh = true;
    this.track = 0;
    this.pack = 0;
    this.kick = 0;
    this.trace.reset();
    this.built.fill(NaN);
  }

  /** Moves it on to this frame's pose. True when the mesh had to be rebuilt. */
  step(pose: SnowmobilePose, dt: number, time: number, low: boolean, groundAt: (x: number, y: number) => number, effects: SnowmobileEffects): boolean {
    const jumped = Math.hypot(pose.x - this.x, pose.y - this.y) > 90;
    const fresh = this.fresh || jumped || time - this.seenAt > 1.5;
    if (fresh) this.trace.reset();
    this.fresh = false;
    this.seenAt = time;
    const ease = (rate: number): number => (fresh ? 1 : 1 - Math.exp(-dt * rate));
    const x = (this.x = pose.x);
    const y = (this.y = pose.y);
    const heading = (this.heading = pose.heading);
    const base = (this.ground = groundAt(x, y));
    const cos = Math.cos(heading);
    const sin = Math.sin(heading);
    const reduced = !!pose.reduced;
    const pace = Math.abs(pose.speed);
    const fast = clamp(pace / 170, 0, 1);
    const air = Math.max(0, pose.airHeight ?? 0);
    const flying = air > 1;
    const powder = clamp(pose.powder ?? 0.35, 0, 1);
    const throttle = clamp(pose.throttle ?? fast * 0.7, 0, 1);

    // The snow under it, where its skis and the back of its track stand.
    const under = (lx: number, ly: number): number => groundAt(x + lx * cos + ly * sin, y + lx * sin - ly * cos) - base;
    const fl = under(24, 17);
    const fr = under(24, -17);
    const rl = under(-40, 7);
    const rr = under(-40, -7);
    const climb = ((fl + fr) / 2 - (rl + rr) / 2) / 64;
    const bank = ((fl - fr) / 34 + (rl - rr) / 14) / 2;
    this.plane[0] = climb * cos + bank * sin;
    this.plane[1] = climb * sin - bank * cos;
    this.plane[2] = (rl + rr) / 2 + climb * 40;

    this.steer = toward(this.steer, clamp(pose.steering ?? 0, -1, 1), ease(reduced ? 8 : 12));
    // Given an attitude it takes it; left to itself it lies as the snow lies, leans into its turn, and holds what it had in the air.
    const pitchTo = pose.pitch ?? (flying ? this.pitch : Math.atan(climb));
    const rollTo = pose.roll ?? (flying ? this.roll * 0.9 : Math.atan(bank) + this.steer * fast * 0.14);
    this.pitch = toward(this.pitch, pitchTo, ease(pose.pitch === undefined ? 9 : 24));
    this.roll = toward(this.roll, rollTo, ease(pose.roll === undefined ? 8 : 24));
    const upright = Math.abs(this.roll) < 0.9 && Math.abs(this.pitch) < 1;

    // A landing or a blow: the rules' own, or a drop back onto the snow where they do not say.
    const impact = clamp(pose.impact ?? 0, 0, 1);
    let hit = 0;
    if (!fresh && dt > 0 && time - this.hitAt > 0.22) {
      if (impact >= 0.12 && impact > this.impact + 0.04) hit = impact;
      else if (pose.impact === undefined && this.air > 2.5 && air <= 0.6) hit = clamp(this.peak / 24, 0.25, 1);
    }
    this.impact = impact;
    this.peak = air > 0.6 ? Math.max(this.peak, air) : 0;
    this.air = air;
    // Setting off flat out it sits down on the back of its track; given the rules' own springs it follows them
    // closely enough that a landing is seen to go down, come back and settle.
    const wheelie = clamp(pose.wheelie ?? 0, 0, 1);
    const squat = reduced ? 0.25 * wheelie : 0.55 * wheelie;
    this.compression = toward(this.compression, flying ? -1 : clamp((pose.suspension ?? 0) + squat, -1, 1), ease(flying ? 9 : reduced ? 22 : pose.suspension === undefined ? 14 : 26));
    if (hit > 0) {
      this.hitAt = time;
      this.compression = Math.max(this.compression, reduced ? 0.3 + 0.3 * hit : 0.3 + 0.7 * hit);
      this.kick = hit;
    }
    this.kick *= Math.exp(-dt * 4.5);

    // The belt runs with the ground covered, and ahead of it where it is spinning: as the rules say it is, or
    // else as an open throttle in soft snow or in the air would have it.
    const bog = clamp(pose.bog ?? 0, 0, 1);
    const spin = pose.spin === undefined ? clamp(throttle - pace / 150, 0, 1) * (flying ? 1 : 0.2 + 0.8 * powder) : clamp(pose.spin, 0, 1);
    const slip = spin * 150 * Math.max(throttle, 0.3);
    this.track += (pose.speed + (pose.speed < -1 ? -slip : slip)) * dt;
    this.sink = toward(this.sink, flying ? 0 : powder * 1.8, ease(6));
    this.dug = toward(this.dug, flying ? 0 : bog, ease(4));
    this.lean = toward(this.lean, pose.rider ? clamp(this.steer * fast * 0.34 - this.roll * 0.45, -0.5, 0.5) : 0, ease(6));
    this.crouch = toward(this.crouch, pose.rider ? clamp(throttle * 0.4 + fast * 0.45 + (flying ? 0.25 : 0) + this.kick * 0.5 + wheelie * 0.45, 0, 1) : 0, ease(5 + 4 * wheelie));
    this.flap = toward(this.flap, fast, ease(6));
    const working = upright && !flying ? (0.28 + 0.72 * powder) * clamp(pace / 60 + throttle + bog, 0, 1) : 0;
    this.pack = toward(this.pack, 0.1 + 0.8 * working, ease(working > this.pack ? 1.6 : 0.3));
    this.reach = 5 + 6 * powder;

    if (pose.effects === false) this.trace.reset();
    else {
      const s = this.source;
      s.x = x; s.y = y; s.ground = base; s.heading = heading; s.speed = pose.speed; s.steer = this.steer; s.throttle = Math.max(throttle, spin * 0.8, wheelie); s.powder = Math.max(powder, 0.85 * wheelie); s.roost = 1 + (reduced ? 0.6 : 2.2) * wheelie;
      s.air = air; s.upright = upright; s.trail = pose.trail !== false; s.reduced = reduced;
      if (hit > 0) effects.burst(s, hit, time, groundAt);
      effects.feed(this.trace, s, dt, time, groundAt);
    }

    const b = this.input;
    b.heading = heading;
    // Dug in, it sits down at the back: the track in its own hole, the skis still on top of the snow.
    // A landing puts the nose down and lets it come back up, once: it does not rock.
    b.pitch = this.pitch + this.dug * 0.13 - (reduced || this.kick < 1e-3 ? 0 : NOD.deep * this.kick);
    b.roll = this.roll;
    b.compression = this.compression;
    b.steer = this.steer;
    b.air = air;
    b.track = this.track;
    b.sink = this.sink + this.dug * 2.4;
    b.rider = pose.rider ?? null;
    b.lean = this.lean;
    b.crouch = this.crouch;
    b.flap = clamp(this.flap + (reduced ? 0 : Math.sin(time * 21) * 0.05 * fast), 0, 1);
    b.brake = clamp(pose.brake ?? 0, 0, 1);
    b.lights = pose.lights ?? !!pose.rider;
    b.cargo = !!pose.cargo;
    b.tow = !!pose.tow;
    b.low = low;
    b.ground = (dx, dy) => groundAt(x + dx, y + dy) - base;

    const now = this.now;
    now[0] = x; now[1] = y; now[2] = b.heading; now[3] = b.pitch; now[4] = b.roll; now[5] = b.compression; now[6] = b.steer; now[7] = b.air;
    now[8] = b.track; now[9] = b.sink; now[10] = b.lean; now[11] = b.crouch; now[12] = b.flap; now[13] = b.brake;
    now[14] = b.lights ? 1 : 0; now[15] = b.cargo ? 1 : 0; now[16] = (b.rider === 'lead' ? (leadAppearance() === 'female' ? 1 : 3) : b.rider === 'tomas' ? 2 : 0) + 4 * appearanceStamp(); now[17] = b.low ? 1 : 0; now[18] = b.tow ? 1 : 0;
    let same = true;
    for (let i = 0; i < now.length && same; i++) same = Math.abs(now[i] - this.built[i]) <= 1e-4;
    if (same) return false;
    this.built.set(now);
    this.mesh.build(b);
    this.version = ++versions;
    return true;
  }
}

export class SnowmobileVisuals {
  /** A fixed place for each machine: its index here is its place in the renderer's buffer. */
  readonly actors: readonly SnowmobileActor[] = Array.from({ length: MAX_SLEDS }, () => new SnowmobileActor());
  /** The machines in this frame's picture. */
  readonly shown: SnowmobileActor[] = [];
  readonly effects = new SnowmobileEffects();
  /** For the performance panel and the checks: machines drawn, their vertices, meshes rebuilt this frame and the time that took. */
  readonly stats = { vehicles: 0, vertices: 0, triangles: 0, rebuilt: 0, buildMs: 0, particles: 0, trail: 0, quads: 0 };
  private time = -1;
  private frame = 0;
  private readonly traces: FxTrace[] = [];

  /** The actor drawn under an id this frame, for whoever wants to hang something on the machine. */
  find(id: string): SnowmobileActor | null {
    return this.shown.find((actor) => actor.id === id) ?? null;
  }

  /**
   * Brings every machine up to `time`. Called again with the same time it changes nothing, so a frame can be
   * drawn twice. `eye` is where the camera is: far machines are built coarser, and very far ones not at all.
   * Left out, every machine is built as `low` says.
   */
  update(poses: readonly SnowmobilePose[] | undefined, time: number, low: boolean, groundAt: (x: number, y: number) => number, eye?: ArrayLike<number>): void {
    const started = performance.now();
    const rewound = this.time >= 0 && time < this.time - 1e-6;
    if (rewound) this.reset();
    const dt = this.time < 0 ? 0 : clamp(time - this.time, 0, 0.1);
    this.time = time;
    if (this.effects.low !== low) {
      this.effects.low = low;
      this.effects.clear();
    }
    this.frame++;
    this.shown.length = 0;
    this.traces.length = 0;
    let rebuilt = 0;
    let vertices = 0;
    const count = Math.min(MAX_SLEDS, poses?.length ?? 0);
    for (let i = 0; i < count; i++) {
      const pose = (poses as readonly SnowmobilePose[])[i];
      if (!Number.isFinite(pose.x + pose.y + pose.heading + pose.speed)) continue;
      const away = eye ? Math.hypot(pose.x - eye[0], pose.y - eye[1]) : 0;
      if (away > SLED_RANGE.far) continue;
      const actor = this.claim(pose.id);
      if (!actor) continue;
      actor.frame = this.frame;
      if (actor.step(pose, dt, time, low || away > SLED_RANGE.detail, groundAt, this.effects)) rebuilt++;
      vertices += actor.mesh.count;
      this.shown.push(actor);
      this.traces.push(actor.trace);
    }
    this.effects.step(dt);
    const stats = this.stats;
    stats.vehicles = this.shown.length;
    stats.vertices = vertices;
    stats.triangles = vertices / 3;
    stats.rebuilt = rebuilt;
    stats.buildMs += (performance.now() - started - stats.buildMs) * 0.1;
  }

  /** This frame's thrown snow and pressed track, into the follow camera's sprite list. */
  draw(list: FxList, eye: ArrayLike<number>, forward: ArrayLike<number>): void {
    this.effects.draw(list, this.traces, this.time, eye, forward);
    const stats = this.stats;
    stats.particles = this.effects.stats.particles;
    stats.trail = this.effects.stats.trail;
    stats.quads = this.effects.stats.quads;
  }

  reset(): void {
    for (const actor of this.actors) actor.take('');
    this.effects.clear();
    this.shown.length = 0;
    this.traces.length = 0;
    this.time = -1;
  }

  private claim(id: string): SnowmobileActor | null {
    let spare: SnowmobileActor | null = null;
    for (const actor of this.actors) {
      if (actor.id === id) return actor.frame === this.frame ? null : actor;
      if (actor.frame !== this.frame && (!spare || actor.seenAt < spare.seenAt)) spare = actor;
    }
    spare?.take(id);
    return spare;
  }
}
