// MOXIE TAKES POINT as the scene draws it: the slide on the snow (the scoured track, the fracture across the top,
// the debris where it stopped), the landing site beside it, Moxie's marks and the holes dug at them, whoever has
// been dug out, and the two rescue sleds.
//
// What lies on the snow is drawn into the scene's own ground layer, in world coordinates, so the Classic map and
// the follow camera both show it (chase/overlay.ts replays that layer onto the ground round whoever is played).
// What stands up out of it is a sprite, stood on the snow by both. In the follow camera the sleds are solid
// (chase/rescue-sled.ts, posed in vehicle-poses.ts) and their painted figures are left out.

import { CAT_NIGHT, WINDFALL_BLOWDOWN, bladeSpray, guideLine, roundAt, windfallFrame, windfallPieces, windfallPoint, type CatNightState, type CatWindfall } from '../sim/snowcat-night';
import { CAT_HULL } from '../sim/snowcat-ground';
import type Phaser from 'phaser';
import type { Vec } from '../sim/geometry';
import { POINT, atTheSlide, slidePoint, stageSpot, type PointState, type RescuerId, type SlideSite, type Victim } from '../sim/point-rescue';
import { SUPERSAMPLE } from './art/atlas';
import {
  BOUGH_LIMBED, boughsFigure, boulderFigure, pineFigure, carFigure, chipFigure, cliffFigure, crownFigure, doorBeaconFigure, dustPuffFigure, snowClodFigure, kerfFigure, flagFigure, logFigure, patientFigure, driftFigure, rootFigure, sawdustFigure, sawFigure, spoilFigure, tellFigure, type SolidFigure,
} from './chase/rescue-figures';
import { CARS, hazardBlink } from '../sim/night-road';
import { TOW, Trailer } from './vehicle-poses';

type Img = Phaser.GameObjects.Image;
type Gfx = Phaser.GameObjects.Graphics;

export interface PointViewHost {
  sprite(name: string, x: number, y: number, depth?: number): Img;
  setFrame(img: Img, name: string): void;
  /** A direction on the mountain as the player sees it on the screen. */
  seen(facing: Vec): Vec;
}

const frac = (n: number): number => n - Math.floor(n);
const noise = (a: number, b: number): number => frac(Math.sin(a * 127.1 + b * 311.7) * 43758.5453);

/** The blocks the slide left: where each lies in the deposit, and how big. The same every frame for the same slide. */
export function debrisBlocks(site: SlideSite, count = 90): { at: Vec; r: number; shade: number }[] {
  const out: { at: Vec; r: number; shade: number }[] = [];
  const from = POINT.slide.track + 0.04;
  for (let i = 0; i < count; i++) {
    const t = from + (0.985 - from) * noise(site.index + 1, i * 3 + 1);
    const u = (noise(site.index + 7, i * 3 + 2) * 2 - 1) * 0.9;
    out.push({ at: slidePoint(site, t, u), r: 4 + 9 * noise(site.index + 13, i * 3 + 3) ** 1.6, shade: noise(i, site.index) });
  }
  return out;
}

const HOLE_OPEN = (v: Victim): boolean => v.outAt !== null;
const MARKED = (v: Victim): boolean => v.foundAt !== null && v.outAt === null;

/** How wide a hole is across, `k` (0..1) of the way down. */
const holeRadius = (k: number): number => 9 + 15 * k;
/** The two heaps of what came out of it, thrown downhill: where each lies from the hole, and how big, by the hole's own radius. */
const SPOIL = [{ x: 0.9, y: 0.75, r: 0.8 }, { x: -0.8, y: 0.85, r: 0.6 }] as const;

/**
 * Something of the rescue the follow camera stands up solid (chase/rescue-figures.ts): the figure, where on the map
 * it is, `lift` above the snow there, how many world units one of its own is, and which way it faces. `img` is its
 * painted figure, which that camera then leaves out.
 */
export interface PointSolid {
  mesh: SolidFigure;
  x: number;
  y: number;
  lift: number;
  size: number;
  yaw: number;
  img: Img | null;
}

/**
 * The slide and everything on it that lies flat, drawn into `g` over whatever is there. `px` is a screen pixel in
 * world units, so lines keep a readable weight on the map.
 */
export function drawPointGround(g: Gfx, point: PointState, view: { time: number; px: number; still: boolean; blocks: readonly { at: Vec; r: number; shade: number }[]; noPad?: boolean }): void {
  const { px } = view;
  const line = (w: number): number => Math.max(w, w * 0.45 * px);
  if (!point.wells) drawSlide(g, point, view, line);
  drawMarks(g, point, view, line);
}

function drawSlide(g: Gfx, point: PointState, view: { time: number; px: number; still: boolean; blocks: readonly { at: Vec; r: number; shade: number }[]; noPad?: boolean }, line: (w: number) => number): void {
  const { site } = point;
  // The path it ran: scoured, a shade bluer than the snow beside it, with the lines the flow left down it.
  // It has to read from the aircraft in falling snow, so it is a good deal greyer than fresh snow ever is.
  g.fillStyle(0xbcc6d6, 0.78);
  g.fillPoints(site.outline as Phaser.Types.Math.Vector2Like[], true);
  for (const u of [-0.72, -0.4, -0.1, 0.2, 0.48, 0.76]) {
    const streak: Vec[] = [];
    for (let t = 0.05; t <= 0.9; t += 0.05) streak.push(slidePoint(site, t, u + 0.05 * Math.sin(t * 9 + u * 5)));
    g.lineStyle(line(5), 0x8d9bb5, 0.6);
    g.strokePoints(streak as Phaser.Types.Math.Vector2Like[], false);
    g.lineStyle(line(2), 0xf1f6ff, 0.7);
    g.strokePoints(streak.map((q) => ({ x: q.x + line(4), y: q.y })) as Phaser.Types.Math.Vector2Like[], false);
  }
  g.lineStyle(line(4), 0x66789c, 0.85);
  g.strokePoints(site.outline as Phaser.Types.Math.Vector2Like[], true);
  // Where it stopped: the pile, rougher and greyer, and the blocks in it, each with its shadow downhill.
  g.fillStyle(0xa3afc6, 0.95);
  g.fillPoints(site.deposit as Phaser.Types.Math.Vector2Like[], true);
  for (const b of view.blocks) {
    g.fillStyle(0x3d527f, 0.7);
    g.fillCircle(b.at.x + b.r * 0.45, b.at.y + b.r * 0.5, b.r * 1.05);
    g.fillStyle(b.shade > 0.5 ? 0xd4dff2 : 0xf6f9ff, 0.96);
    g.fillCircle(b.at.x, b.at.y, b.r);
  }
  g.lineStyle(line(5), 0x4f6088, 0.95);
  g.strokePoints(site.deposit as Phaser.Types.Math.Vector2Like[], true);
  // The fracture across the top: the wall the slab broke away from, in shadow.
  g.lineStyle(line(9), 0x2f4168, 0.9);
  g.strokePoints(site.crownLine as Phaser.Types.Math.Vector2Like[], false);
  g.lineStyle(line(3), 0xf4f8ff, 0.95);
  g.strokePoints(site.crownLine.map((p) => ({ x: p.x, y: p.y - line(5) })) as Phaser.Types.Math.Vector2Like[], false);

  // The landing site beside the toe, once there is somebody to put down on it.
  if (point.spotted && !view.noPad) {
    const lz = site.lz;
    g.lineStyle(line(5), 0xffb02e, 0.92);
    g.strokeCircle(lz.x, lz.y, 58);
    g.lineStyle(line(7), 0xffb02e, 0.92);
    g.lineBetween(lz.x - 17, lz.y - 22, lz.x - 17, lz.y + 22);
    g.lineBetween(lz.x + 17, lz.y - 22, lz.x + 17, lz.y + 22);
    g.lineBetween(lz.x - 17, lz.y, lz.x + 17, lz.y);
    // Where whoever is dug out waits for the aircraft.
    const a = stageSpot(site, 0);
    const b = stageSpot(site, point.victims.length - 1);
    g.lineStyle(line(3), 0x1f9d8b, 0.85);
    g.strokeRect(Math.min(a.x, b.x) - 16, a.y - 13, Math.abs(a.x - b.x) + 32, 26);
  }
}

function drawMarks(g: Gfx, point: PointState, view: { time: number; still: boolean }, line: (w: number) => number): void {
  const { time } = view;
  const pulse = view.still ? 0.5 : 0.5 + 0.5 * Math.sin(time * 4.5);
  // Where somebody who is out of the snow last saw a friend riding: a broken ring round the area, and an arrow on the
  // snow from the one who is pointing toward it.
  for (const h of point.hints ?? []) {
    const from = point.victims[h.from];
    const turn = view.still ? 0 : time * 0.12;
    const n = 18;
    g.lineStyle(line(4.5), 0x14564c, 0.55);
    for (let i = 0; i < n; i++) {
      const a0 = turn + (i / n) * Math.PI * 2;
      const a1 = a0 + (Math.PI * 2 / n) * 0.58;
      g.beginPath();
      g.arc(h.area.x, h.area.y, h.radius, a0, a1, false);
      g.strokePath();
    }
    g.lineStyle(line(2.4), 0x4fe0c6, 0.8 + 0.2 * pulse);
    for (let i = 0; i < n; i++) {
      const a0 = turn + (i / n) * Math.PI * 2;
      const a1 = a0 + (Math.PI * 2 / n) * 0.58;
      g.beginPath();
      g.arc(h.area.x, h.area.y, h.radius, a0, a1, false);
      g.strokePath();
    }
    g.fillStyle(0x4fe0c6, 0.1);
    g.fillCircle(h.area.x, h.area.y, h.radius);
    const dx = h.area.x - from.hole.x;
    const dy = h.area.y - from.hole.y;
    const far = Math.hypot(dx, dy);
    if (far < 1) continue;
    const ux = dx / far;
    const uy = dy / far;
    const start = 34;
    const end = Math.min(start + 62, Math.max(start + 8, far - h.radius - 6));
    const ax = from.hole.x + ux * start;
    const ay = from.hole.y + uy * start;
    const bx = from.hole.x + ux * end;
    const by = from.hole.y + uy * end;
    for (const [w, c, a] of [[7, 0x14564c, 0.6], [3.4, 0x4fe0c6, 1]] as const) {
      g.lineStyle(line(w), c, a);
      g.lineBetween(ax, ay, bx, by);
      g.lineBetween(bx, by, bx - ux * 14 - uy * 9, by - uy * 14 + ux * 9);
      g.lineBetween(bx, by, bx - ux * 14 + uy * 9, by - uy * 14 - ux * 9);
    }
  }
  for (const v of point.victims) {
    const { x, y } = v.hole;
    if (HOLE_OPEN(v) || v.dig > 0) {
      // The hole: deeper and wider as it goes down, with what came out of it thrown downhill.
      const k = HOLE_OPEN(v) ? 1 : v.dig;
      const r = holeRadius(k);
      g.fillStyle(0xf2f6fd, 0.95);
      for (const heap of SPOIL) g.fillCircle(x + r * heap.x, y + r * heap.y, r * heap.r);
      g.fillStyle(0x51699c, 0.92);
      g.fillCircle(x, y, r);
      g.fillStyle(0x2f4168, 0.9);
      g.fillCircle(x, y + r * 0.12, r * 0.68);
      if (v.car && k > 0.35) {
        // What they have dug down to: the roof of a car in its own colour, glass at both ends, snow still on it.
        const a = Math.min(1, (k - 0.35) / 0.4);
        const turn = carYaw(v.id);
        const cx = Math.cos(turn);
        const cy = Math.sin(turn);
        const box = (half: number, wide: number, colour: number, alpha: number): void => {
          g.fillStyle(colour, alpha);
          g.fillPoints([
            { x: x - cx * half + cy * wide, y: y - cy * half - cx * wide }, { x: x + cx * half + cy * wide, y: y + cy * half - cx * wide },
            { x: x + cx * half - cy * wide, y: y + cy * half + cx * wide }, { x: x - cx * half - cy * wide, y: y - cy * half + cx * wide },
          ], true);
        };
        box(r * 0.95, r * 0.42, 0x1b2233, 0.9 * a);
        box(r * 0.9, r * 0.37, CARS[v.car.kind].paint, a);
        box(r * 0.42, r * 0.3, 0x1c2a3c, a);
        box(r * 0.3, r * 0.31, CARS[v.car.kind].paint, a);
        g.fillStyle(0xf4f8ff, 0.85 * a);
        g.fillCircle(x - cx * r * 0.08, y - cy * r * 0.08, r * 0.17);
      }
    }
    if (v.tell && v.outAt === null) {
      // What they left showing above the snow: small, bright, and with a dark edge so it reads against the white.
      const c = TELL_COLOURS[v.outfit % TELL_COLOURS.length];
      if (v.tell === 'lights') {
        // Hazard lights under the snow: two amber glows a car's width apart, on and off together.
        const on = view.still || hazardBlink(time) > 0.5;
        const turn = carYaw(v.id) + Math.PI / 2;
        for (const side of [-1, 1]) {
          const lx = x + Math.cos(turn) * side * 9;
          const ly = y + Math.sin(turn) * side * 9;
          g.fillStyle(0xffb02e, on ? 0.28 : 0.08);
          g.fillCircle(lx, ly, 11);
          g.fillStyle(on ? 0xffc85a : 0x8a6a34, on ? 1 : 0.7);
          g.fillCircle(lx, ly, 3.6);
        }
        if (!MARKED(v)) continue;
      } else {
      g.fillStyle(0x1b2233, 0.9);
      if (v.tell === 'hand') g.fillCircle(x + 3, y - 4, 5.2);
      else if (v.tell === 'board') g.fillRect(x - 5.5, y - 12, 11, 15);
      else { g.fillRect(x - 6, y - 13, 5, 16); g.fillRect(x + 1.5, y - 11, 5, 14); }
      g.fillStyle(c, 1);
      if (v.tell === 'hand') g.fillCircle(x + 3, y - 4, 3.8);
      else if (v.tell === 'board') g.fillRect(x - 4, y - 10.5, 8, 12);
      else { g.fillRect(x - 4.8, y - 11.8, 2.6, 13.6); g.fillRect(x + 2.7, y - 9.8, 2.6, 11.6); }
      }
    }
    if (!MARKED(v)) continue;
    // Moxie's mark: dig here. It beats until somebody is digging, and shows how far down they are.
    const digging = v.status === 'digging';
    g.lineStyle(line(4), 0xe5484d, digging ? 0.9 : 0.6 + 0.4 * pulse);
    g.strokeCircle(x, y, digging ? 34 : 30 + 5 * pulse);
    if (v.dig > 0) {
      g.lineStyle(line(6), 0xffb02e, 0.95);
      g.beginPath();
      g.arc(x, y, 34, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * v.dig, false);
      g.strokePath();
    }
  }
}

/** Which way a buried car lies: every which way, and the same every frame. */
/**
 * The swells a drift is built of: along it (in half-lengths), across the road (-1..1), how big across, and how far
 * it is let down into the snow. A high row across the middle, lower ones before and behind it, and tails that
 * hardly stand above the road at all: it rises out of the road and goes back into it.
 */
const DRIFT_HEAPS: readonly (readonly [number, number, number, number])[] = [
  [0, -1.05, 170, 0], [0, -0.52, 190, 0], [0, 0, 200, 0], [0, 0.52, 190, 0], [0, 1.05, 170, 0],
  [-0.6, -0.8, 150, 5], [-0.6, -0.27, 160, 4], [-0.6, 0.27, 160, 4], [-0.6, 0.8, 150, 5],
  [0.6, -0.8, 150, 5], [0.6, -0.27, 160, 4], [0.6, 0.27, 160, 4], [0.6, 0.8, 150, 5],
  [-1.25, -0.45, 130, 8], [-1.25, 0.4, 130, 8], [1.25, -0.4, 130, 8], [1.25, 0.45, 130, 8],
];

/** The East Road on the map: its line, the corduroy the blade has laid along it, and the drifts across it. */
export function drawCatGround(g: Gfx, cat: CatNightState, px: number): void {
  if (cat.leg === 'up' || cat.leg === 'rescue') {
    g.lineStyle(Math.max(2, 1.4 * px), 0xffd27a, 0.5);
    g.strokePoints(cat.road as Vec[], false);
    if (cat.corduroy.length > 1) {
      g.lineStyle(Math.max(4, 22), 0xdfeaf6, 0.75);
      g.strokePoints(cat.corduroy, false);
      g.lineStyle(Math.max(1, 0.6 * px), 0x8fa6bd, 0.8);
      g.strokePoints(cat.corduroy, false);
    }
    for (const d of cat.drifts) {
      if (d.cut) continue;
      // Soft-edged on the map as on the snow: three rings of white, the outer ones fainter, and a thin shadow line.
      const long = Math.max(60, d.half * 2);
      g.fillStyle(0xffffff, 0.3);
      g.fillEllipse(d.pos.x, d.pos.y, 230, long + 50);
      g.fillStyle(0xffffff, 0.5);
      g.fillEllipse(d.pos.x, d.pos.y, 205, long + 20);
      g.fillStyle(0xffffff, 0.9);
      g.fillEllipse(d.pos.x, d.pos.y, 176, long - 12);
      g.lineStyle(Math.max(1, 0.7 * px), 0x6d88a6, 0.55);
      g.strokeEllipse(d.pos.x, d.pos.y, 205, long + 20);
    }
  } else if (cat.leg === 'down' || cat.leg === 'night') {
    // The way to drive: round each band across it, through the gap off its open end, never through the rock.
    g.lineStyle(Math.max(2, 1.4 * px), 0xffd27a, 0.55);
    g.strokePoints(guideLine(cat), false);
  }
  // The trees down across the way: the trunk as it lies, its crown, and the rounds rolled off once it is cut.
  for (const w of cat.windfalls) {
    if (w.kind === 'rocks') {
      // The rock band: a broad grey bar across the track, its open end toward the couloir.
      const [from, to] = windfallSpan(w, -w.open, w.far);
      const p = windfallPoint(w, from);
      const q = windfallPoint(w, to);
      g.lineStyle(Math.max(10, 2 * CAT_NIGHT.windfall.rocks), 0x5f646d, 0.95);
      g.lineBetween(p.x, p.y, q.x, q.y);
      g.fillStyle(0x8c919a, 0.95);
      for (const r of rockBand(w)) g.fillCircle(r.x, r.y, Math.max(4, r.size * 0.28));
      continue;
    }
    if (w.kind === 'cliff') {
      // A cliff band: a dark bar along its line, the white of its lip on the uphill side, ticks down its face.
      const p = windfallPoint(w, -w.open);
      const q = windfallPoint(w, Math.min(w.far, CLIFF_DRAWN));
      g.lineStyle(Math.max(8, 2 * CAT_NIGHT.windfall.ledge), 0x3f434b, 0.95);
      g.lineBetween(p.x, p.y, q.x, q.y);
      g.lineStyle(Math.max(2, 1.2 * px), 0xf4f8ff, 0.9);
      g.lineBetween(p.x - w.along.x * 14, p.y - w.along.y * 14, q.x - w.along.x * 14, q.y - w.along.y * 14);
      g.lineStyle(Math.max(1.5, 0.9 * px), 0x23262c, 0.9);
      for (let c = -w.open + 12; c < Math.min(w.far, CLIFF_DRAWN); c += 36) {
        const t = windfallPoint(w, c);
        g.lineBetween(t.x + w.along.x * 10, t.y + w.along.y * 10, t.x + w.along.x * 30, t.y + w.along.y * 30);
      }
      // Its timber, as the map marks a stand of trees.
      g.fillStyle(0x2f5b40, 0.85);
      for (const t of w.trees ?? []) g.fillCircle(t.x, t.y, 13);
      continue;
    }
    for (const [a, b] of windfallPieces(w)) {
      const [from, to] = windfallSpan(w, a, b);
      if (to <= from) continue;
      const p = windfallPoint(w, from);
      const q = windfallPoint(w, to);
      g.lineStyle(Math.max(5, 2.6 * px), 0x5d4130, 0.95);
      g.lineBetween(p.x, p.y, q.x, q.y);
    }
    if (!w.cleared) {
      const tip = windfallPoint(w, -Math.min(w.open, WINDFALL_DRAWN));
      g.fillStyle(0x2f5b40, 0.9);
      g.fillCircle(tip.x, tip.y, Math.max(18, 6 * px));
    }
    // The rounds, each a short log lying where the saw and then the blade left it.
    g.lineStyle(Math.max(6, 2.6 * px), 0x8a6a4a, 0.95);
    for (const r of w.rounds) {
      const dx = Math.cos(r.yaw) * r.len * 0.5;
      const dy = Math.sin(r.yaw) * r.len * 0.5;
      g.lineBetween(r.pos.x - dx, r.pos.y - dy, r.pos.x + dx, r.pos.y + dy);
    }
  }
}

/** How much of a long blowdown either side of the road is drawn as one trunk: the rest is more trees down. */
const WINDFALL_DRAWN = 340;

/**
 * How thick a fallen trunk is drawn at a point along it: thick at the roots, thin at the tip. The ridge pine's roots
 * are up on the crest; the road's toward +across. No thicker than a person is broad: its limbs, not its girth, are
 * what make it read as a tree from the cab.
 */
export function trunkGirth(w: CatWindfall, c: number): number {
  if (w.far < CAT_NIGHT.windfall.wide) return 5 + 8 * Math.max(0, Math.min(1, (c + w.open) / (w.open + w.far)));
  return 9 + 3 * Math.max(-1, Math.min(1, c / WINDFALL_DRAWN));
}

/** The span of a piece of trunk that is drawn: all of the ridge pine, and the middle of the blowdown across the road. */
function windfallSpan(w: CatWindfall, a: number, b: number): [number, number] {
  return [Math.max(a, -WINDFALL_DRAWN), Math.min(b, w.far >= CAT_NIGHT.windfall.wide ? WINDFALL_DRAWN : b)];
}

/**
 * The boulders of the ridge's rock band, the same every time: set along its line from the open end toward the couloir
 * up onto the crest, big and close-set across the track and fewer and smaller out on the crest, each a little off the
 * line within the band's thickness.
 */
function rockBand(w: CatWindfall): { x: number; y: number; size: number; kind: number; yaw: number }[] {
  const out: { x: number; y: number; size: number; kind: number; yaw: number }[] = [];
  const R = CAT_NIGHT.windfall.rocks;
  const end = Math.min(w.far, 520);
  for (let c = -w.open + 14, i = 0; c < end; i++) {
    const h = Math.sin(i * 12.9898 + w.id * 78.233) * 43758.5453;
    const f = h - Math.floor(h);
    const near = Math.abs(c) < 160;
    const size = (near ? 46 : 30) + f * (near ? 26 : 18);
    const p = windfallPoint(w, c);
    const off = (f - 0.5) * R * 0.9;
    out.push({ x: p.x + w.along.x * off, y: p.y + w.along.y * off, size, kind: i, yaw: f * 6.28 });
    c += size * (near ? 0.62 : 0.9);
  }
  return out;
}

/**
 * A cliff band in stretches, the same every time: from its open end along its line into the trees as far as anyone
 * sees it from the way, each stretch its own height, small enough to send, never a step a snowcat drives down.
 */
function cliffSegments(w: CatWindfall): { x: number; y: number; length: number; height: number; kind: number }[] {
  const out: { x: number; y: number; length: number; height: number; kind: number }[] = [];
  const end = Math.min(w.far, CLIFF_DRAWN);
  for (let c = -w.open, i = 0; c < end; i++) {
    const h = Math.sin(i * 12.9898 + w.id * 78.233) * 43758.5453;
    const f = h - Math.floor(h);
    const length = Math.min(56 + f * 16, end - c + 4);
    const p = windfallPoint(w, c + length / 2);
    // Lower toward its open end, so it reads as a band dying out into the snow there, not a wall stopped short.
    const taper = Math.min(1, 0.55 + 0.45 * ((c + w.open) / 140));
    out.push({ x: p.x, y: p.y, length: length + 4, height: (40 + f * 16) * taper, kind: i + w.id });
    c += length;
  }
  return out;
}

/** How far along a cliff band into the trees it is drawn. */
const CLIFF_DRAWN = 600;

/** More trees down either side of the East Road's blowdown, in the trunk's own frame: across, along, turn, length. */
const BLOWDOWN = WINDFALL_BLOWDOWN;

export const carYaw = (id: number): number => id * 2.3 + 0.6;

/** The colours of what is left showing above a tree well, as the solid figures have them (rescue-figures.ts). */
const TELL_COLOURS = [0xff7a1a, 0x19c2d8, 0xf2d21b, 0xe23c8f] as const;

/** Which way a pennant streams: down the wind, a little south of east. */
const FLAG_YAW = 0.45;

interface SledShown {
  img: Img;
  trail: Trailer;
  frame: string;
}

export class PointView {
  private readonly flags = new Map<number, Img>();
  private readonly bodies = new Map<number, { img: Img; frame: string }>();
  private readonly sleds = new Map<RescuerId, SledShown>();
  private blocksOf: SlideSite | null = null;
  private blocksList: { at: Vec; r: number; shade: number }[] = [];
  /** What was drawn this frame, for the browser checks. */
  drawn = { flags: 0, bodies: 0, sleds: 0, loaded: 0 };
  /** How many of the things left showing above a tree well it gave the follow camera last. */
  tells = 0;
  /** What stands and lies on the debris this frame, as the follow camera builds it: flags, patients, thrown snow. */
  readonly solids: PointSolid[] = [];
  /** How far through its wave a pennant is, and the time that was reckoned at. */
  private wave = 0;
  private waveAt = 0;

  constructor(private readonly host: PointViewHost) {}

  /** The Snowcat Night's fallen trees as they lie, the rounds and the sawdust once cut, and Tomas's saw in his hands. */
  private windfalls(cat: CatNightState, saw: { pos: Vec; facing: Vec; lift?: number } | null, figure: number, time: number, still: boolean): void {
    const solids = this.solids;
    const dark = cat.dark;
    for (const w of cat.windfalls) {
      if (w.kind === 'rocks') {
        for (const r of rockBand(w)) solids.push({ mesh: boulderFigure(r.kind, r.size, dark), x: r.x, y: r.y, lift: -r.size * 0.12, size: 1, yaw: r.yaw, img: null });
        continue;
      }
      if (w.kind === 'cliff') {
        // The band in stretches along its line, its drop facing down the fall line, from its open end into the trees.
        const face = Math.atan2(w.along.y, w.along.x) - Math.PI / 2;
        for (const seg of cliffSegments(w)) solids.push({ mesh: cliffFigure(seg.length, seg.height, dark, seg.kind), x: seg.x, y: seg.y, lift: 0, size: 1, yaw: face, img: null });
        // The timber round it: at its closed end, along it past the way, and beyond the gap off its open end.
        for (const [i, t] of (w.trees ?? []).entries()) solids.push({ mesh: pineFigure(i * 7 + w.id, dark), x: t.x, y: t.y, lift: 0, size: 0.92 + ((i * 37) % 17) / 60, yaw: i * 1.7, img: null });
        continue;
      }
      const yaw = Math.atan2(w.across.y, w.across.x);
      const ridge = w.far < CAT_NIGHT.windfall.wide;
      const girth = (c: number): number => trunkGirth(w, c);
      for (const [a, b] of windfallPieces(w)) {
        const [from, to] = windfallSpan(w, a, b);
        const n = Math.max(1, Math.ceil((to - from) / 90));
        for (let i = 0; i < n; i++) {
          const c0 = from + ((to - from) * i) / n;
          const c1 = from + ((to - from) * (i + 1)) / n;
          const at = windfallPoint(w, (c0 + c1) / 2);
          const mesh = logFigure(c1 - c0 + 4, girth(c0), girth(c1), dark, { a: i === 0 && w.cleared && w.cuts.includes(a), b: i === n - 1 && w.cleared && w.cuts.includes(b) });
          solids.push({ mesh, x: at.x, y: at.y, lift: 0, size: 1, yaw, img: null });
          // Still lying as it fell, it has all its limbs: up off it and out into the snow, needles and snow on them.
          // Cut, the limbs went with the rounds.
          // Limbed bare round the marks where it is to be cut.
          if (!w.cleared) solids.push({ mesh: boughsFigure(c1 - c0, (girth(c0) + girth(c1)) / 2, dark, w.id * 3 + i, w.cuts.map((cut) => cut - (c0 + c1) / 2)), x: at.x, y: at.y, lift: 0, size: 1, yaw, img: null });
        }
      }
      const tipAt = -Math.min(w.open, WINDFALL_DRAWN);
      if (!w.cleared) {
        const tip = windfallPoint(w, tipAt);
        // Its boughs end short of the first mark, so that mark is as bare as the others (a short pine's crown would
        // otherwise reach it and stand him in its boughs).
        const reach = w.cuts.length ? Math.floor((w.cuts[0] - BOUGH_LIMBED - tipAt) / 10) * 10 : Infinity;
        solids.push({ mesh: crownFigure(Math.max(60, Math.min(ridge ? 190 : 120, reach)), dark), x: tip.x, y: tip.y, lift: 0, size: 1, yaw, img: null });
      } else if (ridge) {
        // The crown dragged off the track to the Fang side with the rounds.
        const off = windfallPoint(w, tipAt - 150);
        solids.push({ mesh: crownFigure(190, dark), x: off.x + w.along.x * 50, y: off.y + w.along.y * 50, lift: 0, size: 1, yaw: yaw + 0.5, img: null });
      }
      const root = windfallPoint(w, ridge ? w.far : WINDFALL_DRAWN);
      solids.push({ mesh: rootFigure(dark), x: root.x, y: root.y, lift: 0, size: 1, yaw: yaw + Math.PI, img: null });
      if (!ridge) {
        for (const [c, u, turn, length] of BLOWDOWN) {
          const at = windfallPoint(w, c);
          solids.push({ mesh: logFigure(length, 10, 6, dark), x: at.x + w.along.x * u, y: at.y + w.along.y * u, lift: 0, size: 1, yaw: yaw + turn, img: null });
        }
      }
      // The rounds where they lie: on the way where they fell off the saw, until the blade shoves them aside.
      // As thick as the trunk was where each was cut from.
      // Just cut, each snaps off its stumps and shifts as it settles.
      for (const [i, r] of w.rounds.entries()) {
        const g = Math.max(r.r + 1, trunkGirth(w, ((w.cuts[i] ?? 0) + (w.cuts[i + 1] ?? 0)) / 2));
        const at = roundAt(r);
        solids.push({ mesh: logFigure(r.len, g, g, dark, { a: true, b: true }), x: at.x, y: at.y, lift: at.drop, size: 1, yaw: at.yaw, img: null });
      }
      for (const [i, done] of w.done.entries()) {
        if (!done) continue;
        const at = windfallPoint(w, w.cuts[i]);
        solids.push({ mesh: sawdustFigure(dark), x: at.x - w.along.x * 16, y: at.y - w.along.y * 16, lift: 0, size: 1, yaw, img: null });
      }
    }
    const out = cat.saw;
    if (!out || !saw) return;
    // The way back in: the door marked on the snow, the chevron over it bobbing and turned to face him.
    const bob = still ? 0 : (1 + Math.sin(time * 4)) * 1.5;
    const toDoor = Math.atan2(out.door.y - saw.pos.y, out.door.x - saw.pos.x);
    solids.push({ mesh: doorBeaconFigure(), x: out.door.x, y: out.door.y, lift: bob, size: 1, yaw: toDoor, img: null });
    const cutting = out.at !== null;
    const sawYaw = Math.atan2(saw.facing.y, saw.facing.x);
    if (!cutting) {
      // Carried, low at his side in both hands, the bar pointing back past his hip.
      // Held up at his waist, not swinging at his knees.
      solids.push({ mesh: sawFigure(0.18), x: saw.pos.x + saw.facing.x * 8 * figure, y: saw.pos.y + saw.facing.y * 8 * figure, lift: 23 * figure + (saw.lift ?? 0), size: figure * 0.9, yaw: sawYaw, img: null });
      return;
    }
    // The cut itself: the kerf going down through the trunk as the chain works, the dust heaping under it on his side.
    const w = cat.windfalls[out.windfall];
    const c = w.cuts[out.at as number];
    const at = windfallPoint(w, c);
    const r = trunkGirth(w, c);
    const k = Math.min(1, out.t / CAT_NIGHT.windfall.cut);
    const yaw = Math.atan2(w.across.y, w.across.x);
    const mine = Math.sign(windfallFrame(w, saw.pos).u) || -1;
    // The saw in the cut, held from his side: the body just off the bark, the bar across the trunk and sinking down
    // through it as the cut goes on, the whole of it juddering with the engine.
    const shake = still ? 0 : Math.sin(time * 70) * 0.5;
    const into = Math.atan2(-mine * w.along.y, -mine * w.along.x);
    const top = r * 1.62;
    const body = r + 5 * figure;
    solids.push({ mesh: sawFigure(0.12 + 0.5 * k), x: at.x + w.along.x * mine * body, y: at.y + w.along.y * mine * body, lift: top + 4 * figure - r * 0.9 * k + shake, size: figure, yaw: into, img: null });
    solids.push({ mesh: kerfFigure(r, k, dark), x: at.x, y: at.y, lift: 0, size: 1, yaw, img: null });
    solids.push({ mesh: sawdustFigure(dark), x: at.x + w.along.x * mine * (r + 4), y: at.y + w.along.y * mine * (r + 4), lift: 0, size: 0.25 + 0.75 * k, yaw, img: null });
    solids.push({ mesh: sawdustFigure(dark), x: at.x - w.along.x * mine * (r + 8), y: at.y - w.along.y * mine * (r + 8), lift: 0, size: 0.2 + 0.9 * k, yaw: yaw + 0.6, img: null });
    if (still) return;
    // Off the chain: a rooster tail of chips thrown out the far side of the trunk and down, bright against the night,
    // a few back at his boots off the top of the bar, and a plume of fine dust rising off the cut down the wind.
    const back = -mine;
    for (let i = 0; i < 34; i++) {
      const t = (time * 3.2 + i / 34) % 1;
      const fan = ((i % 9) - 4) * 0.22;
      const far = i % 5 !== 0;
      const throwOut = (far ? 34 + (i % 4) * 10 : -14 - (i % 3) * 5) * (far ? back : -back);
      const dx = w.along.x * throwOut * t * (far ? 1 : -1) + w.across.x * fan * 30 * t;
      const dy = w.along.y * throwOut * t * (far ? 1 : -1) + w.across.y * fan * 30 * t;
      const up = far ? 22 : 12;
      solids.push({ mesh: chipFigure(i), x: at.x + dx, y: at.y + dy, lift: top - 2 + up * 4 * t * (1 - t) - 10 * t * t, size: 1.3, yaw: i * 1.3 + time * 9, img: null });
    }
    for (let i = 0; i < 6; i++) {
      const t = (time * 0.9 + i / 6) % 1;
      const grow = Math.sin(Math.PI * t);
      const dx = w.along.x * back * 44 * t + w.across.x * 60 * t * t;
      const dy = w.along.y * back * 44 * t + w.across.y * 60 * t * t;
      solids.push({ mesh: dustPuffFigure(), x: at.x + dx, y: at.y + dy, lift: top + 20 * t, size: 0.25 + 0.45 * grow * (0.4 + 0.6 * k), yaw: i, img: null });
    }
    // Two-stroke smoke off the muffler, blue-grey, behind the saw.
    for (let i = 0; i < 4; i++) {
      const t = (time * 1.4 + i / 4) % 1;
      solids.push({ mesh: dustPuffFigure(), x: at.x + w.along.x * mine * (body + 8 + 14 * t), y: at.y + w.along.y * mine * (body + 8 + 14 * t), lift: top + 6 + 16 * t, size: 0.3 + 0.6 * t, yaw: i * 2, img: null });
    }
  }

  blocks(site: SlideSite): readonly { at: Vec; r: number; shade: number }[] {
    if (this.blocksOf !== site) {
      this.blocksOf = site;
      this.blocksList = site.deposit.length ? debrisBlocks(site) : [];
    }
    return this.blocksList;
  }

  /**
   * `figure` is the scale people are drawn at and `machine` the scale a sled is. `solidSleds`: the follow camera
   * has built the sleds as solid figures, so their painted ones are left out.
   */
  sync(view: { point: PointState; cat?: CatNightState | null; saw?: { pos: Vec; facing: Vec; lift?: number } | null; snowcat?: { x: number; y: number; heading: number; speed: number } | null; figure: number; machine: number; solidSleds: boolean; onSnow: boolean; time: number; still: boolean }): void {
    const { point, figure, machine } = view;
    const host = this.host;
    const drawn = { flags: 0, bodies: 0, sleds: 0, loaded: 0 };
    let tells = 0;
    const shown = view.onSnow && point.inSight;
    const solids = this.solids;
    solids.length = 0;
    // The wind takes every pennant the same way, and harder as the storm comes in.
    this.wave = (this.wave + Math.min(0.1, Math.max(0, view.time - this.waveAt)) * (0.9 + 0.9 * point.storm.k)) % 1;
    this.waveAt = view.time;
    // The Snowcat Night: the drifts across the East Road, until the blade has been through them; then what it left either side.
    // The blade carves one from its near end as it goes: what it has been through is a cut with the snow thrown up in
    // a windrow either side, the rest still lies across the road, and while it carves the snow comes off the blade's ends.
    const cat = view.cat;
    for (const d of cat?.leg === 'up' || cat?.leg === 'rescue' ? cat.drifts : []) {
      const across = { x: -d.dir.y, y: d.dir.x };
      const dark = cat?.dark ?? 0;
      const carved = d.cut ? 1 : d.carved;
      for (let i = 0; i < DRIFT_HEAPS.length; i++) {
        const [u, w, size, sunk] = DRIFT_HEAPS[i];
        // How far along the drift this heap is, from the near end, 0..1; a heap is through once the blade is past its middle.
        const through = (u + 1) / 2 <= carved;
        if (through && Math.abs(w) < 0.6) continue;
        const along = u * d.half;
        const out = w * (through ? 124 : 92);
        solids.push({ mesh: driftFigure(d.id + i, dark), x: d.pos.x + d.dir.x * along + across.x * out, y: d.pos.y + d.dir.y * along + across.y * out, lift: -sunk * (through ? 0.6 : 1), size: size * (through ? 0.72 : 1), yaw: d.id * 1.7 + i * 0.9, img: null });
      }
      if (carved > 0) {
        // The windrows along the carved stretch, low and continuous, a blade's width and a bit either side.
        const from = -d.half * 1.1;
        const to = -d.half + 2 * d.half * carved;
        for (let a = from, i = 0; a < to; a += 46, i++) {
          for (const side of [-1, 1]) {
            const out = side * (CAT_HULL.width / 2 + 34);
            solids.push({ mesh: driftFigure(d.id * 7 + i * 2 + (side > 0 ? 1 : 0), dark), x: d.pos.x + d.dir.x * a + across.x * out, y: d.pos.y + d.dir.y * a + across.y * out, lift: -6, size: 78 + (i % 3) * 10, yaw: i * 1.1 + side, img: null });
          }
        }
      }
    }
    // The blade down and moving throws snow off both its ends: the snow it is riding on, twice that through a drift,
    // and three times with the turbo in. Through a drift, over the top of it too, the snow it is pushing rolling ahead.
    const m = view.snowcat;
    const spray = m && cat ? bladeSpray(cat, m.speed) : 0;
    if (m && cat && spray > 0 && !view.still) {
      const fx = Math.cos(m.heading);
      const fy = Math.sin(m.heading);
      const lx = -fy;
      const ly = fx;
      const lip = CAT_HULL.length / 2 + 6;
      const pace = Math.min(1, Math.abs(m.speed) / 60);
      const n = 10 * spray;
      for (let i = 0; i < n; i++) {
        const side = i % 2 ? 1 : -1;
        const t = (view.time * (2.2 + 0.6 * spray) + i / n) % 1;
        const fling = 40 + 26 * spray * (0.5 + 0.5 * pace);
        const off = CAT_HULL.width / 2 + 8 + fling * t;
        const ahead = lip - 10 * t + (i % 4) * 4 - 14 * t * (spray - 1);
        const high = 22 + 14 * spray;
        solids.push({ mesh: snowClodFigure(), x: m.x + fx * ahead + lx * side * off, y: m.y + fy * ahead + ly * side * off, lift: 4 + high * t * (1 - t) * 2, size: (1 + 0.25 * spray) * (1.3 - t * 0.6), yaw: i + view.time * 4, img: null });
      }
      if (spray >= 2 && cat.inDrift !== null) {
        for (let i = 0; i < 6; i++) {
          const t = (view.time * 1.7 + i / 6) % 1;
          const across = (i - 2.5) * 14;
          solids.push({ mesh: snowClodFigure(), x: m.x + fx * (lip + 6 + 6 * t) + lx * across, y: m.y + fy * (lip + 6 + 6 * t) + ly * across, lift: 10 + 10 * Math.sin(Math.PI * t), size: 1.8, yaw: i * 2 + view.time * 3, img: null });
        }
      }
    }
    // Moving off in the morning, the night's snow sliding off the roof and the canopy in slabs and clods.
    if (m && cat && cat.shed > 0 && !view.still) {
      const fx = Math.cos(m.heading);
      const fy = Math.sin(m.heading);
      for (let i = 0; i < 18; i++) {
        const t = (view.time * 1.3 + i / 18) % 1;
        const side = i % 2 ? 1 : -1;
        const along = ((i * 37) % 9 - 4) * 19;
        const out = CAT_HULL.width / 2 + 2 + 16 * t;
        const x = m.x + fx * (along - 10 * t) - fy * side * out;
        const y = m.y + fy * (along - 10 * t) + fx * side * out;
        solids.push({ mesh: snowClodFigure(), x, y, lift: Math.max(0, CAT_HULL.height * 0.9 * (1 - t * t)), size: (1.5 + (i % 3) * 0.6) * cat.shed, yaw: i * 1.9 + t * 3, img: null });
      }
    }
    if (view.cat) this.windfalls(view.cat, view.saw ?? null, view.figure, view.time, view.still);
    for (const v of point.victims) {
      // Her mark is a red pennant on a wand, from the moment she makes it until they are out of the hole.
      let flag = this.flags.get(v.id);
      const marked = shown && MARKED(v);
      if (marked && !flag) {
        flag = host.sprite('flag-rock', v.hole.x + 20, v.hole.y - 14, v.hole.y - 14);
        this.flags.set(v.id, flag);
      }
      if (flag) {
        flag.setVisible(marked).setScale(figure / SUPERSAMPLE);
        if (marked) {
          drawn.flags++;
          const phase = view.still ? 0.2 : (this.wave + v.id * 0.37) % 1;
          solids.push({ mesh: flagFigure(phase), x: flag.x, y: flag.y, lift: 0, size: figure, yaw: FLAG_YAW + (view.still ? 0 : 0.16 * Math.sin(view.time * 0.9 + v.id * 1.7)), img: flag });
        }
      }
      // In a tree well, what they left showing above the snow, until they are out of it.
      if (shown && v.tell && v.outAt === null) {
        tells++;
        const blink = v.tell === 'lights' ? (view.still || hazardBlink(view.time) > 0.5 ? 1 : 0) : v.outfit;
        solids.push({ mesh: tellFigure(v.tell, blink), x: v.hole.x, y: v.hole.y, lift: 0, size: figure, yaw: v.tell === 'lights' ? carYaw(v.id) : v.id * 1.9 + 0.4, img: null });
      }
      // What came out of the hole, heaped where it was thrown: higher as they go down.
      if (shown && (HOLE_OPEN(v) || v.dig > 0)) {
        const r = holeRadius(HOLE_OPEN(v) ? 1 : v.dig);
        SPOIL.forEach((heap, i) => {
          solids.push({ mesh: spoilFigure(v.id * 2 + i), x: v.hole.x + r * heap.x, y: v.hole.y + r * heap.y, lift: -0.4, size: r * heap.r * 2.1, yaw: v.id * 1.3 + i, img: null });
        });
      }
      // A car comes up out of the hole as they get down to it, and the others who were in it sit by it once it is open.
      if (shown && v.car && (HOLE_OPEN(v) || v.dig > 0.35)) {
        const k = HOLE_OPEN(v) ? 1 : (v.dig - 0.35) / 0.65;
        solids.push({ mesh: carFigure(CARS[v.car.kind].paint), x: v.hole.x, y: v.hole.y, lift: -0.62 + 0.3 * k, size: figure * 0.82, yaw: carYaw(v.id), img: null });
        if (HOLE_OPEN(v)) {
          for (let i = 1; i < v.car.people.length; i++) {
            const at = { x: v.hole.x + (i === 1 ? 34 : -38), y: v.hole.y + 34 + i * 5 };
            solids.push({ mesh: patientFigure('sheltered', v.outfit + i * 3), x: at.x, y: at.y, lift: -0.3, size: figure, yaw: Math.atan2(point.site.lz.y - at.y, point.site.lz.x - at.x), img: null });
          }
        }
      }
      // Out of the snow they lie by the hole while they are wrapped; at the landing site they wait in a bivvy bag.
      const frame = !shown ? null : v.status === 'out' ? 'patient' : v.status === 'staged' ? 'sheltered' : null;
      let body = this.bodies.get(v.id);
      if (frame && !body) {
        body = { img: host.sprite(frame, v.pos.x, v.pos.y), frame };
        this.bodies.set(v.id, body);
      }
      if (body) {
        body.img.setVisible(!!frame);
        if (frame) {
          if (body.frame !== frame) {
            body.frame = frame;
            host.setFrame(body.img, frame);
          }
          const at = v.status === 'out' ? { x: v.hole.x - 4, y: v.hole.y + 30 } : v.pos;
          body.img.setPosition(at.x, at.y).setDepth(at.y).setScale(figure / SUPERSAMPLE);
          drawn.bodies++;
          // By the hole they lie across the slope, head to the east; at the landing site they sit facing the pad.
          const lying = v.status === 'out';
          const pad = Math.atan2(point.site.lz.y - at.y, point.site.lz.x - at.x);
          solids.push({ mesh: patientFigure(lying ? 'lying' : 'sheltered', v.outfit), x: at.x, y: at.y, lift: -0.3, size: figure, yaw: lying ? (v.id % 2 ? Math.PI : 0) : pad, img: body.img });
        }
      }
    }
    for (const id of ['lead', 'tomas'] as const) {
      const r = point.rescuers[id];
      let sled = this.sleds.get(id);
      // In the tree wells there are no sleds: whoever is out waits where they are for the snowcat.
      const out = shown && atTheSlide(point) && !point.wells;
      if (!out) {
        if (sled) {
          sled.img.setVisible(false);
          sled.trail.drop();
        }
        continue;
      }
      if (!sled) {
        sled = { img: host.sprite('sled-empty', r.pos.x, r.pos.y), trail: new Trailer(), frame: 'sled-empty' };
        this.sleds.set(id, sled);
      }
      const facing = Math.atan2(r.facing.y, r.facing.x);
      sled.trail.follow(r.pos.x - Math.cos(facing) * TOW.reach, r.pos.y - Math.sin(facing) * TOW.reach, TOW.rope, facing, false);
      const frame = r.carrying !== null ? 'sled' : 'sled-empty';
      if (sled.frame !== frame) {
        sled.frame = frame;
        host.setFrame(sled.img, frame);
      }
      const nose = host.seen({ x: Math.cos(sled.trail.heading), y: Math.sin(sled.trail.heading) });
      sled.img.setPosition(sled.trail.x, sled.trail.y).setDepth(sled.trail.y).setScale(((nose.x < 0 ? -1 : 1) * machine) / SUPERSAMPLE, machine / SUPERSAMPLE).setVisible(!view.solidSleds);
      drawn.sleds++;
      if (r.carrying !== null) drawn.loaded++;
    }
    this.drawn = drawn;
    this.tells = tells;
  }

  clear(): void {
    this.solids.length = 0;
    for (const f of this.flags.values()) f.destroy();
    this.flags.clear();
    for (const b of this.bodies.values()) b.img.destroy();
    this.bodies.clear();
    for (const s of this.sleds.values()) s.img.destroy();
    this.sleds.clear();
    this.blocksOf = null;
    this.blocksList = [];
    this.drawn = { flags: 0, bodies: 0, sleds: 0, loaded: 0 };
    this.tells = 0;
  }
}
