// The camera that follows Moxie at ground level. Pure numbers: no Phaser, no DOM, no WebGL, so the framing,
// the terrain clearance and the screen/world mapping are tested without a browser.
//
// World points are (x east, y south, h up), in the world units the rules use. The view direction is an angle in
// the map's own plane, the same convention as `control.moxie.heading`: 0 looks east (+x), +pi/2 looks south (+y).
// The camera sits behind Moxie on that line, raised by a pitch, and looks at a point over her back.

import { CAMERA_SOLID_PAD, CROWN_PAD } from './collision';

export interface V2 { x: number; y: number }
export type HeightAt = (x: number, y: number) => number;
/** True where solid scenery stands. `wood` false leaves standing trees out of it: only the ground's own rock and what is built or fallen answers. */
export type SolidAt = (x: number, y: number, h: number, margin: number, wood?: boolean) => boolean;

/** Moxie as the camera needs her: a sphere that holds the whole dog, nose to tail tip and paws to ears. */
export const DOG_BOUND = { radius: 31, height: 18 } as const;
export const LEAD_BOUND = { radius: 48, height: 33 } as const;
/** The Lead on the snowmobile: longer than a standing rider, and seated lower. */
export const SLED_BOUND = { radius: 62, height: 29 } as const;
/**
 * With the boom pinned straight behind and no higher shot to be had, the camera swings round the Lead to the first
 * of these that gives it room: a turn each way, nearest first. It comes back once straight behind is clear again.
 * Only for a Lead going slower than `below`: at speed whatever is behind them is gone in a frame or two, and a
 * camera that jumped aside for every trunk would be worse than one that pulled in for it.
 */
const ESCAPE = { turns: [0.5, 1, 1.5, 2], pinned: 28, enough: 0.6, clear: 0.72, back: 2.2, below: 14 } as const;
/**
 * The contract's `cameraDistance` is in the simulation's own small units (18..60, 34 unless set). The dog is about
 * 58 world units from nose to tail tip, so the boom is that figure times this.
 */
export const BOOM_SCALE = 4.4;
export const BOOM = { fallback: 34, min: 70, max: 290 } as const;
const PITCH = { rest: 0.4, min: 0.1, steep: 1.3, max: 1.42 } as const;
/**
 * Moxie's camera tipped up by the player. The boom comes down behind her as far as `PITCH.min`, skimming the snow;
 * past that the lens has nowhere lower to go, so the view itself tips up from where it stands, up to `most`, and
 * she is carried down the picture as it does: only until her paws are `foot` of the picture's height above its
 * bottom edge. That is the whole screen and not only what the HUD leaves clear: looking up is a look at the
 * trees, and the middle of the bottom edge is where the HUD has least.
 * `step` is the most the player's hand moves the boom in one frame without easing.
 */
export const TIP = { most: 0.34, rate: 14, foot: 0.03, step: 0.2 } as const;
/**
 * A Lead on skis or a board carrying real speed. `rush` is the range of speed past where the ordinary pace framing
 * has given all it has: over it the camera stands a little further back, opens the lens a little more and leaves
 * more of the picture above the rider. A hop up to `hop` high lifts the focus as far as it always did; above that
 * the focus goes up with the rider, so a long drop is followed and not left behind. `tuck` and `dip` are how far
 * the focus comes down with a rider folded into a tuck and with one landing.
 */
const MOMENTUM = { rush: [104, 172], boom: 30, lens: 0.035, above: 0.03, lag: 0.45, still: 0.75, hop: 36, tuck: 4, dip: 4.5 } as const;
/**
 * Riding fast on skis or a board, on any mountain (`lead.close`): between `from` and `to` the camera comes in on the
 * Lead instead of standing back. It gives up the distance that speed adds, then comes in by up to `boom` of the
 * standing boom, nearer than with the Lead stood still. The Lead is drawn nearer the `middle` of the picture, from low
 * in it, so they still fit. The lens opens by up to `lens` radians, so speed is felt as the snow rushing past close in.
 * It comes in over about half a second and goes back out more slowly. Flat out the picture shivers as the skis
 * chatter: up to `chatter` radians of roll and half that of pitch, `rate` times a second; none with reduced motion.
 * A Lead flat out on the Wild Mountain runs about 115–160, on Titan Mountain up to 230.
 */
export const CLOSE_IN = { from: 80, to: 180, boom: 0.5, lens: 0.2, middle: 0.6, in: 2.4, out: 1.3, chatter: 0.006, rate: 13 } as const;
/**
 * The snow the Lead is riding into, `seconds` ahead at their speed and never nearer than `near` nor further than
 * `far`. When a roll or a lip between the lens and that snow hides it, the shot is raised a `step` at a time, no
 * more than `steps` of them, until the line to it clears the snow between by `over` at each of `samples` places;
 * `up` and `down` are how fast that comes in and goes again.
 */
const SIGHT = { from: 22, seconds: 0.95, near: 60, far: 180, clear: 5, over: 3, samples: 16, step: 0.07, steps: 4, up: 5, down: 1.6, facing: 0.25 } as const;
const NEAR = 4;
const FAR = 9000;
const TOP_YAW = -Math.PI / 2;
/**
 * The lens in a seat. `across` is half the angle the picture covers from side to side, where the screen is wide
 * enough for it: the windscreen and a door post each side of it. `fov` holds the angle from top to bottom between a
 * very wide screen and a tall one. `rest` tips the eyes a little below level, onto the snow ahead of the blade.
 */
export const SEAT = { across: 0.8, fov: [1.0, 1.3], rest: -0.07 } as const;

export interface SeatInput {
  /** The drawing surface, in CSS pixels, and the part of it the HUD leaves clear. */
  width: number;
  height: number;
  clear: { l: number; t: number; r: number; b: number };
  /** Where the eyes are, and unit vectors out through the windscreen and out through the roof: the machine's own, as it was drawn. */
  eye: ArrayLike<number>;
  forward: ArrayLike<number>;
  up: ArrayLike<number>;
  /** What the head adds to them, in radians: turned to the right, and tipped up. */
  yaw: number;
  pitch: number;
  /**
   * Left out, a seat in a cab: a wide lens tipped a little below level, out to the usual far plane. A camera that is
   * not a driver's eyes (the one riding with the helicopter) gives its own: the angle from top to bottom, nothing
   * added to the pitch, and how far it sees.
   */
  fov?: number;
  rest?: number;
  far?: number;
}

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
  /**
   * `control.moxie.cameraPitch`: how far the player has tipped Moxie's camera, in radians. Negative looks up, into
   * the trees and up the slope; positive looks down on her from higher. Left out, level. The Lead's own is `lead.pitch`.
   */
  tilt?: number;
  reduced: boolean;
  /** 0 is the field view's own top-down picture, 1 is the follow camera. */
  swoop: number;
  /** The field camera this one rises to and comes down from. */
  field: { x: number; y: number; zoom: number };
  /**
   * The size people and the dog are drawn at, as a share of their full size (see figure-scale.ts). The sphere that
   * holds the subject and the distance the camera stands back shrink with it, so a subject drawn smaller fills the
   * same share of the picture and the mountain round them looks bigger. A machine keeps its own size. Left out, 1.
   */
  figure?: number;
  /**
   * Omitted for the original Moxie framing.
   *
   * `direct`: `heading` is already where the camera should look, eased by whoever worked it out, and is taken as it
   * is. Left out, the rig comes round to `heading` by its own law. `vehicle` is 0..1: how far the framing has gone
   * from a standing rider's to the machine's. `machine` is the sphere that holds that machine: the snowmobile's
   * unless it is given. The camera never comes inside it. `frame` is the smaller sphere the picture is fitted
   * round, for a machine big enough that standing back to hold all of it would put the camera up in the trees.
   *
   * `ride` is the Lead's own momentum on skis or a board, with `jump` their height off the snow. `travel` is the
   * map angle they are moving along, which is not always where the camera looks; `tuck` and `compression` are
   * 0..1 as the ride has them. Left out, the Lead is framed exactly as before there was any of it.
   */
  lead?: {
    groupRoom: number; groupSide: number; groupAhead?: number; pitch: number; bank: number; direct?: boolean; vehicle?: number; distance?: number;
    /** 0..1: let the camera come in on the rider at speed, rather than stand back (on skis or a board; see CLOSE_IN). */
    close?: number;
    machine?: { radius: number; height: number; frame?: number };
    ride?: { travel: number; tuck: number; compression: number };
  };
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
  safe = true;
  /** The lens: focal scale across and up, and where on the picture (-1..1) the line of sight lands. */
  readonly lens = { sx: 1, sy: 1, ox: 0, oy: 0 };
  private grade = 0;
  private focusH = 0;
  private kick = 0;
  private closeIn = 0;
  private roll = 0;
  /** The shiver of skis flat out, in radians of roll this frame (see CLOSE_IN), and the clock it runs on. */
  chatter = 0;
  private chatterAt = 0;
  private room = 0;
  private side = 0;
  private ahead = 0;
  private sled = 0;
  private asked = 0;
  private ready = false;
  /** How far the view is tipped up from where the lens stands, in radians: Moxie's camera asked to look higher than its boom can go. */
  tip = 0;
  /** How far the shot is raised, in radians, to see the snow ahead of a Lead at speed over a roll or a lip. */
  rise = 0;
  /**
   * How far the camera has swung round the subject to get out from behind something, in radians: 0 with a clear
   * shot from straight behind. It is part of `yaw`, so whoever reads a stick against the picture sees it too.
   */
  swing = 0;

  /** 0..1: how far the camera has come in on a fast Lead on skis or a board (see CLOSE_IN); 0 on a machine and with reduced motion. */
  get closeness(): number {
    return this.closeIn;
  }

  /** Where the camera looks with nothing added: behind the subject, before the orbit and before any swing. */
  get followYaw(): number {
    return this.follow;
  }

  constructor(
    /** The ground under any point, exactly as the rules have it. */
    private readonly ground: HeightAt,
    /** A cheaper ground for long rays. */
    private readonly coarse: HeightAt = ground,
    /** True where solid scenery stands: the camera does not go inside it. */
    private readonly blocked: SolidAt = () => false,
    /** True inside a standing tree's crown: no lens for a set shot stands in the boughs. */
    private readonly crowns: (x: number, y: number, h: number, margin: number) => boolean = () => false,
  ) {}

  /** Forget the last frame: the next step starts from behind her, with nothing easing in. */
  snap(): void {
    this.ready = false;
    this.swing = 0;
  }

  static boomFor(distance: number | undefined): number {
    const d = Number.isFinite(distance) ? (distance as number) : BOOM.fallback;
    return clamp(d * BOOM_SCALE, BOOM.min, BOOM.max);
  }

  step(input: RigInput): void {
    const { dt, pos, reduced, lead } = input;
    const ease = (rate: number): number => (this.ready ? 1 - Math.exp(-dt * rate) : 1);
    this.sled += (clamp(lead?.vehicle ?? 0, 0, 1) - this.sled) * ease(3);
    const sled = lead ? this.sled : 0;
    const machine: { radius: number; height: number; frame?: number } = lead?.machine ?? SLED_BOUND;
    const figure = clamp(input.figure ?? 1, 0.2, 1);
    const person = { radius: LEAD_BOUND.radius * figure, height: LEAD_BOUND.height * figure };
    // How far the framing is a person's: aboard a machine, the machine's size frames the shot.
    const size = figure + (1 - figure) * sled;
    const bound = !lead ? { radius: DOG_BOUND.radius * figure, height: DOG_BOUND.height * figure } : sled <= 0 ? person : {
      radius: person.radius + ((machine.frame ?? machine.radius) - person.radius) * sled,
      height: person.height + (machine.height - person.height) * sled,
    };
    const w = (this.width = Math.max(1, input.width));
    const h = (this.height = Math.max(1, input.height));
    const aspect = w / h;

    // Wide enough across on a tall phone, without stretching the edges on a wide desktop.
    const base = clamp(2 * Math.atan(Math.tan(0.4) / Math.min(1.9, aspect)) * 1.02, 0.86, 1.3);
    const pace = lead ? smooth(10, 106, input.speed) : 0;
    const ride = lead && !((lead.vehicle ?? 0) > 0) ? lead.ride : undefined;
    const rush = ride ? smooth(MOMENTUM.rush[0], MOMENTUM.rush[1], input.speed) : 0;
    const tuck = ride && ride.tuck > 0 ? Math.min(1, ride.tuck) : 0;
    const press = ride && ride.compression > 0 ? Math.min(1, ride.compression) : 0;
    this.room += ((lead?.groupRoom ?? 0) - this.room) * ease(3);
    this.side += ((lead?.groupSide ?? 0) - this.side) * ease(3);
    this.ahead += ((lead?.groupAhead ?? 0) - this.ahead) * ease(3);
    const sprint = reduced ? 0 : lead ? (0.105 + 0.03 * sled) * pace + this.room * 0.045 + MOMENTUM.lens * rush : 0.07 * smooth(120, 205, input.speed);
    this.kick += (sprint - this.kick) * ease(2.5);
    const closing = lead && !reduced && ride ? clamp(lead.close ?? 0, 0, 1) * smooth(CLOSE_IN.from, CLOSE_IN.to, input.speed) : 0;
    this.closeIn += (closing - this.closeIn) * ease(closing > this.closeIn ? CLOSE_IN.in : CLOSE_IN.out);
    const fov = base + (reduced ? 0 : this.kick) + CLOSE_IN.lens * this.closeIn;

    // The camera swings round behind her as she turns. Running straight at it she is left to come: the view does
    // not whip round through her, it comes round once she has turned away.
    const delta = wrap(input.heading - this.follow);
    let rate = reduced ? 2.3 : lead ? 3.2 : 4.2;
    rate *= 1 - 0.82 * smooth(2.0, 3.0, Math.abs(delta));
    if (input.speed < 1) rate *= 0.35;
    this.follow = this.ready && !lead?.direct ? wrap(this.follow + delta * ease(rate)) : wrap(input.heading);
    const behind = wrap(this.follow + input.orbit);

    const c = input.clear;
    const usable = c.r - c.l >= 80 && c.b - c.t >= 80 ? c : { l: 0, t: 0, r: w, b: h };
    const ax = (usable.l + usable.r) / 2 - (lead && !reduced ? this.side * (usable.r - usable.l) * 0.08 : 0);
    // At speed, leave more of the picture above the Lead for the line they are riding into.
    const trail = this.ahead * (this.ahead < 0 ? 1 - pace : 1) * 0.035;
    const low = lead ? 0.64 + (reduced ? 0 : pace * 0.08 + trail + MOMENTUM.above * rush) : 0.6;
    // Come in close and the Lead is drawn nearer the middle, so all of them still fits the clear part of the picture.
    const ay = usable.t + (usable.b - usable.t) * (low + (CLOSE_IN.middle - low) * this.closeIn);

    // Far enough back that all of her is inside what the HUD leaves clear.
    const focal = h / 2 / Math.tan(fov / 2);
    const room = Math.max(40, Math.min(ax - usable.l, usable.r - ax, ay - usable.t, usable.b - ay) - 10);
    const fit = (bound.radius * focal) / room;
    // Come in close at speed: the standing-back that speed adds is given up first, then the standing boom itself.
    const want = Math.max(lead ? ((200 + 34 * sled) * (lead.distance ?? 1) * (1 - CLOSE_IN.boom * this.closeIn)
      + (reduced ? 0 : ((58 + 26 * sled) * pace + MOMENTUM.boom * rush) * (1 - this.closeIn) + 36 * this.room)) * size : ChaseRig.boomFor(input.distance) * figure, fit);

    const ground = this.ground(pos.x, pos.y);
    const air = ride && input.jump > 0 ? input.jump : 0;
    // How much of a rise the focus is let to lag below the subject: a share of the rise, which with the camera stood in
    // nearer for a smaller figure is a share as much smaller, so the subject keeps the same place in the picture.
    const fh = ground + bound.height + (ride
      ? air - (reduced ? MOMENTUM.still : MOMENTUM.lag) * Math.min(air, MOMENTUM.hop) * figure - (reduced ? 0 : (MOMENTUM.tuck * tuck + MOMENTUM.dip * press) * figure)
      : input.jump * (1 - (reduced ? 0.75 : 0.45) * figure));
    this.focusH = this.ready && Math.abs(fh - this.focusH) < 160 ? this.focusH + (fh - this.focusH) * ease(reduced ? 7 : 13) : fh;
    this.focusH = Math.max(ground + bound.height * 0.7, this.focusH);
    // The model changes immediately on mounting. Its clipping guard must cover the
    // actual rider and sled even while the more generous vehicle framing eases in.
    const body = (lead?.vehicle ?? 0) > 0 ? machine : person;
    const bodyH = ground + body.height + input.jump;
    const minBoom = lead ? (body.radius + NEAR + Math.abs(this.focusH - bodyH)) / 0.97 : 24;
    const reachAt = (yaw: number, tilt: number, distance: number, trace = true): number => {
      const dx = -Math.cos(yaw) * Math.cos(tilt), dy = -Math.sin(yaw) * Math.cos(tilt), dz = Math.sin(tilt);
      // Moxie's camera looks through standing timber: a tree between the lens and her thins to a lattice and one at
      // the lens is not drawn at all, so a trunk behind her does not pull the camera in. She runs right up to trunks,
      // and a boom that every one of them pinned left no picture at all for as long as she stood with her back to one.
      let end = trace ? this.clearDistance(pos, this.focusH, dx, dy, dz, distance, 6, !!lead) : distance;
      // The centre ray can miss a nearby wall even when it fills the edge of the
      // image. Give the lens room, including during eased outward recovery.
      if (lead && end >= minBoom) {
        let checks = 0;
        while (this.tightLens(pos.x + dx * end, pos.y + dy * end, this.focusH + dz * end)) {
          if (++checks > 4 || end - 8 < minBoom) return Math.min(end, minBoom - 0.01);
          end -= 8;
        }
      }
      return end;
    };

    // Test the whole boom, not just its end. Close obstructions retract it immediately;
    // seek a higher shot when otherwise pinned against the subject. Outward recovery is eased.
    // The hill along a line of sight: the camera rides parallel to it, so a descent is seen down the slope.
    const gradeAlong = (yaw: number): number => {
      const cy = Math.cos(yaw);
      const sy = Math.sin(yaw);
      return (this.ground(pos.x + cy * 40, pos.y + sy * 40) - this.ground(pos.x - cy * 40, pos.y - sy * 40)) / 80;
    };
    // What the player has tipped Moxie's camera by. Their hand is not eased: the picture moves as the stick does.
    const tilt = lead || !Number.isFinite(input.tilt) ? 0 : clamp(input.tilt as number, -1.2, 1.2);
    if (!lead && this.ready && tilt !== this.asked && Math.abs(tilt - this.asked) <= TIP.step) {
      // Only as far as it moves the boom: past its lowest the hand is tipping the view, and the boom stays down.
      const along = PITCH.rest - Math.atan(this.grade) * 0.9;
      const moved = clamp(along + tilt, PITCH.min, PITCH.steep) - clamp(along + this.asked, PITCH.min, PITCH.steep);
      this.pitch = clamp(this.pitch + moved, PITCH.min, PITCH.max);
    }
    this.asked = tilt;
    /** The pitch asked for along a line of sight, before the boom's own limits. */
    const asked = (slope: number): number => (lead ? 0.48 - 0.05 * sled + lead.pitch : PITCH.rest + tilt) - Math.atan(slope) * (lead ? 0.64 : 0.9);
    const shot = (yaw: number, slope: number): { pitch: number; limit: number } => {
      let pitch = clamp(asked(slope), PITCH.min, PITCH.steep);
      const reach = (tilt: number): number => reachAt(yaw, tilt, want);
      let limit = reach(pitch);
      if (limit < want * 0.72) {
        for (let tilt = pitch + 0.13; tilt <= PITCH.max + 0.13; tilt += 0.13) {
          const raised = Math.min(tilt, PITCH.max);
          const room = reach(raised);
          if (room > limit) { pitch = raised; limit = room; }
          if (limit >= want * 0.94 || raised === PITCH.max) break;
        }
      }
      return { pitch, limit };
    };
    // Pinned from straight behind, at every height: look for room to one side, the side already swung to first.
    // Only the Lead's camera does this. Moxie's is turned by the player and stays where it is put.
    let view = wrap(behind + this.swing);
    this.grade += (gradeAlong(view) - this.grade) * ease(3.2);
    let found = shot(view, this.grade);
    if (lead) {
      const was = this.swing;
      const straight = was === 0 ? found : shot(behind, gradeAlong(behind));
      if (straight.limit >= want * ESCAPE.clear) {
        this.swing = Math.abs(was) < 0.004 ? 0 : was * (1 - ease(ESCAPE.back));
      } else if (found.limit < Math.max(ESCAPE.pinned, minBoom) && input.speed < ESCAPE.below) {
        const first = was < 0 ? -1 : 1;
        search: for (const turn of ESCAPE.turns) {
          for (const side of [first, -first]) {
            const tried = shot(wrap(behind + side * turn), gradeAlong(wrap(behind + side * turn)));
            if (tried.limit < want * ESCAPE.enough) continue;
            // A camera with nowhere to be is not eased out of it: it is put where there is room.
            this.swing = side * turn;
            this.grade = gradeAlong(wrap(behind + this.swing));
            break search;
          }
        }
      }
      if (this.swing !== was) {
        view = wrap(behind + this.swing);
        found = shot(view, this.grade);
      }
    } else this.swing = 0;
    const yaw = view;
    let pitch = found.pitch;
    let limit = found.limit;
    if (ride) {
      let over = 0;
      const reach = clamp(input.speed * SIGHT.seconds, SIGHT.near, SIGHT.far);
      if (input.speed > SIGHT.from && Math.cos(ride.travel - yaw) > SIGHT.facing) {
        // The snow they will be on in a moment. Only the lie of the ground hides it here: a tree in the way is passed.
        const tx = pos.x + Math.cos(ride.travel) * reach;
        const ty = pos.y + Math.sin(ride.travel) * reach;
        const tz = this.coarse(tx, ty) + SIGHT.clear;
        const back = Math.min(found.limit, Math.max(minBoom, this.boom));
        const hidden = (tilt: number): boolean => {
          const ex = pos.x - Math.cos(yaw) * Math.cos(tilt) * back;
          const ey = pos.y - Math.sin(yaw) * Math.cos(tilt) * back;
          const ez = this.focusH + Math.sin(tilt) * back;
          // What hides it is between the rider and it, so that stretch of the line is the one looked along closely.
          const from = (back / (back + reach)) * 0.7;
          for (let i = 1; i < SIGHT.samples; i++) {
            const t = from + ((1 - from) * i) / SIGHT.samples;
            if (ez + (tz - ez) * t < this.coarse(ex + (tx - ex) * t, ey + (ty - ey) * t) + SIGHT.over) return true;
          }
          return false;
        };
        if (hidden(found.pitch)) {
          over = SIGHT.step * SIGHT.steps;
          for (let k = 1; k < SIGHT.steps; k++) {
            if (hidden(found.pitch + SIGHT.step * k)) continue;
            over = SIGHT.step * k;
            break;
          }
        }
      }
      this.rise += (over - this.rise) * ease(over > this.rise ? SIGHT.up : SIGHT.down);
      if (this.rise > 0.004 && found.pitch < PITCH.steep) {
        const raised = Math.min(PITCH.steep, found.pitch + this.rise);
        const room = reachAt(yaw, raised, want);
        // Not at the price of the shot itself: a raise that would pull the camera in on the rider is left alone.
        if (room >= found.limit * 0.8) { pitch = raised; limit = room; }
      }
    } else this.rise = 0;
    let shown = this.pitch + (pitch - this.pitch) * ease(pitch > this.pitch ? 12 : 2.2);
    let available = shown === pitch ? limit : reachAt(yaw, shown, want);
    if (available < Math.max(28, minBoom) && limit > available) { shown = pitch; available = limit; }
    const distance = Math.min(available, Math.max(minBoom, this.boom + (want - this.boom) * ease(4.5)));
    const eased = lead && distance < available ? reachAt(yaw, shown, distance, false) : distance;
    this.boom = eased < minBoom && available >= minBoom ? available : eased;
    // A standing rider starting inside a lift column has no useful full-body shot.
    // Moxie can stand under/alongside a prop at the Kestrel regroup: if the boom
    // escaped that initial overlap, keep her controls in the clear follow view.
    this.safe = this.boom >= minBoom && (!lead || !this.blocked(pos.x, pos.y, ground + bound.height, 0));
    this.pitch = shown;
    // Asked to look higher than the boom goes: the rest of it is the view tipping up from where the lens stands.
    // Her paws are her own height under the point the picture holds, as the lens draws it at the boom's length.
    const foot = h - Math.max(12, h * TIP.foot) - ay - (bound.height * focal) / Math.max(24, this.boom);
    const tip = tilt < 0 ? clamp(PITCH.min - asked(this.grade), 0, clamp(Math.atan(foot / focal), 0, TIP.most)) : 0;
    this.tip += (tip - this.tip) * ease(TIP.rate);
    if (Math.abs(tip - this.tip) < 1e-4) this.tip = tip;
    this.roll += ((reduced ? 0 : clamp(lead?.bank ?? 0, -0.035, 0.035)) - this.roll) * ease(4);
    // The skis chattering flat out: two shakes that never quite line up, so it never settles into a beat.
    this.chatterAt += dt;
    const shiver = reduced ? 0 : CLOSE_IN.chatter * this.closeIn * this.closeIn;
    this.chatter = shiver * (Math.sin(this.chatterAt * CLOSE_IN.rate * 6.283) * 0.6 + Math.sin(this.chatterAt * CLOSE_IN.rate * 4.117 + 1.3) * 0.4);
    const quiver = shiver * 0.5 * Math.sin(this.chatterAt * CLOSE_IN.rate * 5.3 + 0.7);
    this.yaw = yaw;
    this.fov = fov;
    this.ready = true;

    // The way in and out: up to where the field view looks straight down, north at the top, and back.
    let e = smooth(0, 1, input.swoop);
    // A transitional pose can sweep into a bank even when both endpoint poses are clear.
    // If so, finish its visual dissolve from a safe follow position.
    if (e > 0 && e < 1 && this.safe) {
      const xy = { x: input.field.x + (pos.x - input.field.x) * e, y: input.field.y + (pos.y - input.field.y) * e };
      const z = this.ground(input.field.x, input.field.y) * (1 - e) + this.focusH * e;
      const pp = Math.PI / 2 + (shown - Math.PI / 2) * e;
      const py = TOP_YAW + wrap(yaw - TOP_YAW) * e;
      const high = h / 2 / Math.tan(base / 2) / Math.max(0.05, input.field.zoom);
      const d = Math.exp(Math.log(high) * (1 - e) + Math.log(this.boom) * e);
      const dx = -Math.cos(py) * Math.cos(pp), dy = -Math.sin(py) * Math.cos(pp), dz = Math.sin(pp);
      const ex = xy.x + dx * d, ey = xy.y + dy * d, ez = z + dz * d;
      const tooClose = lead && (this.tightLens(ex, ey, ez) || Math.hypot(ex - pos.x, ey - pos.y, ez - bodyH) < body.radius + clamp(d * .03, NEAR, 40));
      if (tooClose || this.clearDistance(xy, z, dx, dy, dz, d, 4) < d) e = 1;
    }
    const top = e < 1;
    const fieldFocal = h / 2 / Math.tan(base / 2);
    const high = fieldFocal / Math.max(0.05, input.field.zoom);
    const fx = top ? input.field.x + (pos.x - input.field.x) * e : pos.x;
    const fy = top ? input.field.y + (pos.y - input.field.y) * e : pos.y;
    const fz = top ? this.ground(input.field.x, input.field.y) * (1 - e) + this.focusH * e : this.focusH;
    const dist = top ? Math.exp(Math.log(high) * (1 - e) + Math.log(Math.max(24, this.boom)) * e) : Math.max(24, this.boom);
    const p = top ? Math.PI / 2 + (shown - Math.PI / 2) * e : shown + quiver;
    const y = top ? TOP_YAW + wrap(yaw - TOP_YAW) * e : yaw;
    const f = top ? base + (fov - base) * e : fov;
    this.anchor.x = top ? w / 2 + (ax - w / 2) * e : ax;
    this.anchor.y = top ? h / 2 + (ay - h / 2) * e : ay;
    this.place(fx, fy, fz, y, p, dist, f, aspect, reduced ? 0 : (this.roll + this.chatter) * e, this.tip * e);
  }

  /**
   * The camera in a seat: the lens at the eyes it is given, looking the way the machine faces, with whatever the
   * head adds. Nothing is eased or followed here and nothing is searched for: the machine carries the seat, so the
   * picture goes where it goes, pitching and rolling with it, forward, backing up or standing. The next `step`
   * starts as from a `snap`.
   */
  seat(input: SeatInput): void {
    const w = (this.width = Math.max(1, input.width));
    const h = (this.height = Math.max(1, input.height));
    const aspect = w / h;
    const f = this.forward;
    const r = this.right;
    const u = this.up;
    let n = Math.hypot(input.forward[0], input.forward[1], input.forward[2]);
    if (n > 1e-6 && Number.isFinite(n)) { f[0] = input.forward[0] / n; f[1] = input.forward[1] / n; f[2] = input.forward[2] / n; }
    else { f[0] = 1; f[1] = 0; f[2] = 0; }
    // The roof's own up, squared to the way it faces. A seat given none, or one lying along the windscreen, sits level.
    let d = input.up[0] * f[0] + input.up[1] * f[1] + input.up[2] * f[2];
    u[0] = input.up[0] - f[0] * d; u[1] = input.up[1] - f[1] * d; u[2] = input.up[2] - f[2] * d;
    n = Math.hypot(u[0], u[1], u[2]);
    if (!(n > 1e-3)) {
      d = f[2];
      u[0] = -f[0] * d; u[1] = -f[1] * d; u[2] = 1 - f[2] * d;
      n = Math.hypot(u[0], u[1], u[2]) || 1;
    }
    u[0] /= n; u[1] /= n; u[2] /= n;
    r[0] = u[1] * f[2] - u[2] * f[1]; r[1] = u[2] * f[0] - u[0] * f[2]; r[2] = u[0] * f[1] - u[1] * f[0];
    this.follow = Math.atan2(f[1], f[0]);

    // The head: turned about the cab's own up, then tipped about the shoulders.
    const yaw = Number.isFinite(input.yaw) ? input.yaw : 0;
    const pitch = (Number.isFinite(input.pitch) ? input.pitch : 0) + (input.rest ?? SEAT.rest);
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    for (let i = 0; i < 3; i++) {
      const fi = f[i] * cy + r[i] * sy;
      r[i] = r[i] * cy - f[i] * sy;
      f[i] = fi * cp + u[i] * sp;
      u[i] = u[i] * cp - fi * sp;
    }

    const e = this.eye;
    e[0] = input.eye[0]; e[1] = input.eye[1]; e[2] = input.eye[2];
    this.focus[0] = e[0] + f[0] * 120; this.focus[1] = e[1] + f[1] * 120; this.focus[2] = e[2] + f[2] * 120;
    const c = input.clear;
    const usable = c.r - c.l >= 80 && c.b - c.t >= 80 ? c : { l: 0, t: 0, r: w, b: h };
    // Straight ahead is the middle of what the HUD leaves clear, so the road is never under a panel.
    this.anchor.x = (usable.l + usable.r) / 2;
    this.anchor.y = (usable.t + usable.b) / 2;
    this.fov = input.fov ?? clamp(2 * Math.atan(Math.tan(SEAT.across) / aspect), SEAT.fov[0], SEAT.fov[1]);
    this.viewYaw = this.yaw = Math.atan2(f[1], f[0]);
    this.pitch = Math.asin(clamp(-f[2], -1, 1));
    this.tip = 0;
    this.boom = 0;
    this.swing = 0;
    this.safe = true;
    this.ready = false;
    this.near = NEAR;
    this.far = input.far ?? FAR;
    this.frame(this.fov, aspect, e[0], e[1], e[2]);
  }

  /** Whether a camera could stand at this point: off the snow, and out of trunks, crowns and rock by a lens's width. */
  roomFor(x: number, y: number, z: number): boolean {
    return !this.tightLens(x, y, z) && !this.crowns(x, y, z, CROWN_PAD);
  }

  private tightLens(x: number, y: number, z: number): boolean {
    return z < this.ground(x, y) + 12 || this.blocked(x, y, z, CAMERA_SOLID_PAD);
  }

  /** Nearest obstruction along a ray. Features stay solid; only foliage shading can thin, and with `wood` false a standing tree is no obstruction at all. */
  private clearDistance(at: V2, h: number, dx: number, dy: number, dz: number, length: number, margin: number, wood = true): number {
    const steps = Math.max(1, Math.ceil(length * Math.max(Math.hypot(dx, dy) / 8, Math.abs(dz) / 12)));
    // The existing summit spawn can overlap a visual lift column. A boom may start
    // there, but its lens must stand outside it; never skip a second obstruction.
    let leaving = margin > 0 && this.blocked(at.x, at.y, h, 0, wood);
    for (let i = 1; i <= steps; i++) {
      const d = length * i / steps;
      const x = at.x + dx * d, y = at.y + dy * d, z = h + dz * d;
      // The rider can stand next to a trunk or wall. Build clearance along the boom,
      // keeping full clearance at the lens even when it retracts all the way in.
      const pad = margin * Math.min(1, d / 22);
      if (z < this.ground(x, y) + pad + 1) return leaving ? 0 : length * (i - 1) / steps;
      if (this.blocked(x, y, z, pad, wood)) {
        if (leaving && d <= 24) continue;
        return leaving ? 0 : length * (i - 1) / steps;
      }
      leaving = false;
    }
    return leaving ? 0 : length;
  }

  lineVisible(at: V2, h: number, to: V2, z: number): boolean {
    const dx = to.x - at.x, dy = to.y - at.y, dz = z - h;
    const d = Math.hypot(dx, dy, dz);
    return d === 0 || this.clearDistance(at, h, dx / d, dy / d, dz / d, d, 0) === d;
  }

  private place(fx: number, fy: number, fz: number, yaw: number, pitch: number, dist: number, fov: number, aspect: number, roll: number, tip = 0): void {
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
    if (roll !== 0) {
      const cr = Math.cos(roll);
      const sr = Math.sin(roll);
      for (let i = 0; i < 3; i++) {
        const x = r[i];
        r[i] = x * cr + u[i] * sr;
        u[i] = u[i] * cr - x * sr;
      }
    }
    this.focus[0] = fx; this.focus[1] = fy; this.focus[2] = fz;
    this.viewYaw = yaw;
    const e = this.eye;
    e[0] = fx - f[0] * dist; e[1] = fy - f[1] * dist; e[2] = fz - f[2] * dist;
    if (tip !== 0) {
      // The lens stays where the boom put it and looks higher: the subject goes down the picture, the trees come into it.
      const ct = Math.cos(tip);
      const st = Math.sin(tip);
      for (let i = 0; i < 3; i++) {
        const x = f[i];
        f[i] = x * ct + u[i] * st;
        u[i] = u[i] * ct - x * st;
      }
    }
    // Deep valleys far below a high camera need the far plane further off.
    this.near = clamp(dist * 0.03, NEAR, 40);
    this.far = FAR + dist * 2;
    this.frame(fov, aspect, fx, fy, fz);
  }

  /** The lens and the matrix, from the eye and the three axes as they stand. The matrix is worked out round the point given. */
  private frame(fov: number, aspect: number, ox: number, oy: number, oz: number): void {
    const f = this.forward;
    const r = this.right;
    const u = this.up;
    const e = this.eye;
    const t = Math.tan(fov / 2);
    const lens = this.lens;
    lens.sy = 1 / t;
    lens.sx = 1 / (t * aspect);
    lens.ox = (this.anchor.x / this.width) * 2 - 1;
    lens.oy = 1 - (this.anchor.y / this.height) * 2;
    const o = this.origin;
    o[0] = Math.round(ox); o[1] = Math.round(oy); o[2] = Math.round(oz);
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
