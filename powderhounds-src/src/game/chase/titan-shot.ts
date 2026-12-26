// Titan Mountain's scripted shots for the follow camera: the boarding at the resort pad (the gear into the basket
// on the left skid, everyone in at the door, then inside the cabin buckling up), the reveal on the drop pad (the
// camera lifts off the group, swings out over the fall line and looks back up the face so its size and its pitch
// are in the picture, then swoops down in behind the Lead), and lunch on the Après patio.
// Pure numbers: no Phaser, no DOM, no WebGL. The scene hands the result to `ChaseRig.seat`.

import { CRAFT } from '../../sim/craft';
import type { TitanBoardShot } from '../../sim/titan-day';
import { aircraftBase } from './aircraft';
import type { HeightAt } from './rig';

export type P3 = [number, number, number];

export interface TitanShot {
  eye: P3;
  forward: P3;
  fov: number;
  far: number;
}

/** The aircraft as it sits: the point under it, its heading (map angle), and the height its skids stand at. */
export interface CraftFrame { x: number; y: number; heading: number; base: number }

/** The aircraft as drawn, `agl` over the snow: its frame, standing where the hull is drawn standing (aircraftBase). */
export function craftFrame(c: { x: number; y: number; heading: number; agl: number }, ground: HeightAt): CraftFrame {
  return { x: c.x, y: c.y, heading: c.heading, base: aircraftBase(c.x, c.y, c.heading, c.agl, ground) };
}

/**
 * A point in the aircraft's own axes and units (x to the nose, +y its left, z up from the skids) on the map: the
 * aircraft is drawn CRAFT.size times its own units.
 */
export function craftPoint(c: CraftFrame, lx: number, ly: number, lz: number): P3 {
  const cos = Math.cos(c.heading);
  const sin = Math.sin(c.heading);
  const k = CRAFT.size;
  return [c.x + (lx * cos + ly * sin) * k, c.y + (lx * sin - ly * cos) * k, c.base + lz * k];
}

/** The other way: a point of the map, (x, y) and `z` over the snow under the aircraft, in its own axes and units. */
export function craftLocal(c: { x: number; y: number; heading: number }, x: number, y: number, z = 0): { x: number; y: number; z: number } {
  const cos = Math.cos(c.heading);
  const sin = Math.sin(c.heading);
  const dx = x - c.x;
  const dy = y - c.y;
  const k = CRAFT.size;
  return { x: (dx * cos + dy * sin) / k, y: (dx * sin - dy * cos) / k, z: z / k };
}

const smooth = (t: number): number => {
  const k = Math.min(1, Math.max(0, t));
  return k * k * (3 - 2 * k);
};
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
const look = (eye: P3, at: P3): P3 => {
  const d: P3 = [at[0] - eye[0], at[1] - eye[1], at[2] - eye[2]];
  const n = Math.hypot(d[0], d[1], d[2]) || 1;
  return [d[0] / n, d[1] / n, d[2] / n];
};
const wrap = (a: number): number => {
  let r = a % (Math.PI * 2);
  if (r > Math.PI) r -= Math.PI * 2;
  if (r < -Math.PI) r += Math.PI * 2;
  return r;
};

export const TITAN_SHOT = {
  /** Never nearer the snow than this, wherever a shot goes. */
  clearance: 14,
  far: 16000,
  board: {
    /** Low by the left skid, looking at the basket as the gear goes in. */
    gear: { from: [-44, 156, 42], to: [-34, 132, 36], at: [6, 36, 12], fov: 0.95 },
    /** Off the nose on the left, the door and whoever is climbing in. */
    door: { from: [70, 92, 34], to: [58, 80, 30], at: [4, 18, 24], fov: 0.8 },
    /**
     * Inside, up under the roof behind the pilot's seat, looking back and down the cabin at the bench: the harnesses
     * going on, Moxie on the floor between their boots, a door window on one side and the pad out through the open
     * door on the other. Kept well in from the walls, further than the lens's near plane, so none is cut away at the
     * edge of the picture.
     */
    cabin: { from: [24, -3.5, 35.5], to: [21, -2.5, 35.8], at: [-16, 1, 24], fov: 1.2 },
  },
  reveal: {
    /** Behind the Lead at the pad, as the follow camera would be, and looking this far down the fall line. */
    near: { r: 70, h: 30, ahead: 220 },
    /** Up and out to the side of the fall line, the face below and beyond. */
    side: { r: 430, h: 240, ahead: 380 },
    /** Out over the slope below the pad and turned back up it: how steep, how big. */
    below: { r: 560, h: 150, ahead: 40 },
  },
  lunch: { eye: [34, 64, 22], at: [-2, -4, 12], drift: 10, fov: 0.78 },
} as const;

/**
 * How high someone's feet are, climbing in at the door, at (lx, ly) in the aircraft's own axes and units: on the snow
 * out past the skid, on the skid as they cross it, and up the step to the cabin floor in the doorway (the door spans
 * x -6 to 14 on its side, the skid runs at y 17, the floor stands 15 over the snow at y 15.5 and in). In the
 * aircraft's units too: times CRAFT.size on the map.
 */
export function boardStepAt(lx: number, ly: number): number {
  const D = BOARD_STEP;
  const k = boardStepOn(lx, ly);
  if (k <= 0) return 0;
  const up = smooth((D.skid - ly) / (D.skid - D.in));
  return k * D.skidTop + up * (D.floor - D.skidTop);
}

/**
 * How far onto the aircraft someone at (lx, ly) in its axes is, by the door: 0 out on the snow, 1 on the skid and in
 * from it. Out there they stand on the snow under them; from the skid in, on the aircraft (see WorldScene.boardStep).
 */
export function boardStepOn(lx: number, ly: number): number {
  const D = BOARD_STEP;
  if (lx < D.door[0] - D.reach || lx > D.door[1] + D.reach || ly < 0) return 0;
  return smooth((D.out - ly) / (D.out - D.skid));
}

/**
 * How far over the snow under them someone at (x, y) on the map stands, climbing in or out at the door of the
 * aircraft `c` down on the snow (0 with it in the air): on the snow out there, up on the skid as they cross it, and
 * up to the cabin floor in the doorway; the skid and the floor where the hull is drawn standing (craftFrame), on the
 * highest snow under its skids, not on the snow under them.
 */
export function boardStepHeight(c: { x: number; y: number; heading: number; agl: number }, x: number, y: number, ground: HeightAt): number {
  if (c.agl > 1) return 0;
  const at = craftLocal(c, x, y);
  const on = boardStepOn(at.x, at.y);
  if (on <= 0) return 0;
  return on * (craftFrame(c, ground).base - ground(x, y)) + boardStepAt(at.x, at.y) * CRAFT.size;
}

/** The door on the left and the step up to it: see boardStepAt. */
export const BOARD_STEP = { door: [-6, 14], reach: 8, out: 21, skid: 17, in: 13, skidTop: 2.6, floor: 15 } as const;

/** The boarding scene's shot, `k` (0..1) through it. */
export function boardShot(shot: TitanBoardShot, k: number, craft: CraftFrame, ground: HeightAt, reduced: boolean): TitanShot {
  const s = TITAN_SHOT.board[shot];
  const e = reduced ? 0.5 : smooth(k);
  let eye = craftPoint(craft, mix(s.from[0], s.to[0], e), mix(s.from[1], s.to[1], e), mix(s.from[2], s.to[2], e));
  if (shot !== 'cabin') eye = [eye[0], eye[1], Math.max(eye[2], ground(eye[0], eye[1]) + TITAN_SHOT.clearance)];
  const at = craftPoint(craft, s.at[0], s.at[1], s.at[2]);
  return { eye, forward: look(eye, at), fov: s.fov, far: TITAN_SHOT.far };
}

/**
 * The reveal on a top pad, `k` (0..1) through it: from behind the Lead, up and round to the side over the fall line,
 * on out over the slope below and turned back up the face, and down again in behind the Lead to hand over.
 * `fall` is the map angle down the fall line from the pad.
 */
export function revealShot(k: number, pad: { x: number; y: number }, lead: { x: number; y: number }, fall: number, ground: HeightAt, reduced: boolean): TitanShot {
  const R = TITAN_SHOT.reveal;
  const keys = [
    { k: 0, a: fall + Math.PI, ...R.near, o: lead },
    { k: 0.42, a: fall + Math.PI / 2 + 0.25, ...R.side, o: pad },
    { k: 0.74, a: fall + 0.3, ...R.below, o: pad },
    { k: 1, a: fall + Math.PI, ...R.near, o: lead },
  ];
  const t = reduced ? 0.55 : Math.min(1, Math.max(0, k));
  let i = 0;
  while (i < keys.length - 2 && t > keys[i + 1].k) i++;
  const a = keys[i];
  const b = keys[i + 1];
  const e = smooth((t - a.k) / (b.k - a.k));
  const angle = a.a + wrap(b.a - a.a) * e;
  const r = mix(a.r, b.r, e);
  const h = mix(a.h, b.h, e);
  const ahead = mix(a.ahead, b.ahead, e);
  const ox = mix(a.o.x, b.o.x, e);
  const oy = mix(a.o.y, b.o.y, e);
  const base = ground(ox, oy);
  const ex = ox + Math.cos(angle) * r;
  const ey = oy + Math.sin(angle) * r;
  const eye: P3 = [ex, ey, Math.max(base + h, ground(ex, ey) + TITAN_SHOT.clearance)];
  const tx = ox + Math.cos(fall) * ahead;
  const ty = oy + Math.sin(fall) * ahead;
  const at: P3 = [tx, ty, ground(tx, ty) + 10];
  return { eye, forward: look(eye, at), fov: mix(0.85, 1.05, Math.sin(Math.PI * t)), far: TITAN_SHOT.far };
}

/** Lunch on the patio, `k` (0..1) through it: from the south-east, the table, the two of them and Moxie, the sign behind. */
export function lunchShot(k: number, table: { x: number; y: number }, deck: number, reduced: boolean): TitanShot {
  const L = TITAN_SHOT.lunch;
  const drift = reduced ? 0 : (smooth(k) - 0.5) * L.drift;
  const eye: P3 = [table.x + L.eye[0] + drift, table.y + L.eye[1], deck + L.eye[2]];
  const at: P3 = [table.x + L.at[0], table.y + L.at[1], deck + L.at[2]];
  return { eye, forward: look(eye, at), fov: L.fov, far: TITAN_SHOT.far };
}
