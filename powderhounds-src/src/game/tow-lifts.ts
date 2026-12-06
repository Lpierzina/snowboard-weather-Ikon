// The surface tows, drawn from the lift network's own definitions: Kestrel Tow and Boulder Tow.
//
// A tow here is a handle tow. A haul rope runs overhead up the tow line and comes back down beside it, carried
// on T-shaped supports, round a drive wheel at the loading end and a return wheel at the top. Grab handles hang
// from the rope. A rider stands on their own skis or board, on the snow, and is pulled up holding one: nobody is
// carried, so nothing here is a chair.
//
// Everything stands where the lift network says the tow is. The rope and the handles are placed above the tow
// line itself, the supports beside it, and all of it goes on to the map through the same warp as the rest of the
// scene: top-down in the field view and on the classic map, standing on the terrain on the Dimensional Map.
//
// The geometry at the top of the file is plain numbers. The class below it owns a few Phaser objects that are
// drawn once and kept, and redrawn only when the map turns, the zoom steps or a tow changes state.

import Phaser from 'phaser';
import type { Vec } from '../sim/geometry';
import { closestPointOnPolyline, normalize, pointAlong, polylineLength, sub } from '../sim/geometry';
import type { LiftDefinition, LiftId, LiftOperation, LiftOperations, LiftStatus } from '../sim/lifts';
import { LIFTS, LIFT_IDS, liftAccepting } from '../sim/lifts';
import { LIFT } from '../sim/resort';
import { SUPERSAMPLE } from './art/atlas';
import { PAL, hex } from './art/palette';
import type { WarpState } from './terrain3d/warp-graphics';
import { WarpGraphics } from './terrain3d/warp-graphics';

type Gfx = Phaser.GameObjects.Graphics;
type Img = Phaser.GameObjects.Image;

/** The tow's own measurements, in world units. */
export const TOW = {
  /** Height of the haul rope above the snow: a rider passes under it. */
  rope: 58,
  /** Height of a support. */
  mast: 66,
  /** Half the gap between the rope going up and the rope coming back. The supports stand in the middle of it. */
  arm: 12,
  /** How far the rope runs past each end of the tow line to its wheel. */
  tail: 10,
  /** Height a rider holds a handle at, and how far up the line from their feet. */
  grip: 24,
  reach: 5,
  /** Longest piece of rope laid over the terrain on the Dimensional Map. */
  piece: 26,
} as const;

/** One place the rope is carried: a wheel at either end, a support in between. */
export interface TowHanger {
  /** Distance up the rope from the drive wheel. */
  at: number;
  /** On the snow under the rope going up, under the rope coming back, and where the mast stands between them. */
  up: Vec;
  down: Vec;
  foot: Vec;
  wheel: boolean;
}

export interface TowLine {
  id: LiftId;
  def: LiftDefinition;
  /** Which side of the tow line, looking up it, the supports and the returning rope are on. */
  side: 1 | -1;
  /** The rope going up, from the drive wheel along the tow line to the return wheel; and coming back, top to bottom. */
  up: Vec[];
  upLength: number;
  down: Vec[];
  downLength: number;
  hangers: TowHanger[];
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
}

const perp = (v: Vec): Vec => ({ x: -v.y, y: v.x });

/** The Summit Express top terminal is a big open-sided shed: a tow's drive wheel must not stand underneath it. */
const underTerminal = (p: Vec): boolean => Math.abs(p.x - LIFT.top.x) < 107 && p.y > LIFT.top.y - 140 && p.y < LIFT.top.y + 30;

/** Where the rope, the supports and the wheels of a tow stand, from its definition alone. */
export function towLine(def: LiftDefinition): TowLine {
  const path = def.path;
  const last = path.length - 1;
  const first = normalize(sub(path[1], path[0]));
  const final = normalize(sub(path[last], path[last - 1]));
  const up: Vec[] = [
    { x: path[0].x - first.x * TOW.tail, y: path[0].y - first.y * TOW.tail },
    ...path.map((p) => ({ x: p.x, y: p.y })),
    { x: path[last].x + final.x * TOW.tail, y: path[last].y + final.y * TOW.tail },
  ];
  // To the right of travel at each corner of the rope, lengthened at a bend so the two ropes stay the same distance apart.
  const normals = up.map((p, i) => {
    const before = perp(normalize(sub(p, up[Math.max(0, i - 1)])));
    const after = perp(normalize(sub(up[Math.min(up.length - 1, i + 1)], p)));
    const a = i === 0 ? after : before;
    const b = i === up.length - 1 ? before : after;
    const mid = normalize({ x: a.x + b.x, y: a.y + b.y });
    const stretch = 1 / Math.max(0.5, mid.x * a.x + mid.y * a.y);
    return { x: mid.x * stretch, y: mid.y * stretch };
  });

  // The supports stand up the screen from the tow line, so nobody rides up behind one.
  let lean = 0;
  for (let i = 0; i < last; i++) lean += perp(sub(path[i + 1], path[i])).y;
  let side: 1 | -1 = lean > 0 ? -1 : 1;
  if (underTerminal({ x: up[0].x + normals[0].x * side * TOW.arm, y: up[0].y + normals[0].y * side * TOW.arm })) side = side === 1 ? -1 : 1;

  const marks: number[] = [0];
  for (let i = 1; i < up.length; i++) marks.push(marks[i - 1] + Math.hypot(up[i].x - up[i - 1].x, up[i].y - up[i - 1].y));
  const upLength = marks[marks.length - 1];
  const normalAt = (d: number): Vec => {
    for (let i = 0; i < marks.length; i++) if (Math.abs(marks[i] - d) < 0.5) return normals[i];
    let i = 1;
    while (i < marks.length - 1 && marks[i] < d) i++;
    return perp(normalize(sub(up[i], up[i - 1])));
  };
  const hanger = (at: number, wheel: boolean): TowHanger => {
    const on = pointAlong(up, at);
    const n = normalAt(at);
    return {
      at,
      up: on,
      down: { x: on.x + n.x * side * TOW.arm * 2, y: on.y + n.y * side * TOW.arm * 2 },
      foot: { x: on.x + n.x * side * TOW.arm, y: on.y + n.y * side * TOW.arm },
      wheel,
    };
  };
  const hangers = [
    hanger(0, true),
    ...def.supports.map((p) => TOW.tail + closestPointOnPolyline(p, path).along).sort((a, b) => a - b).map((at) => hanger(at, false)),
    hanger(upLength, true),
  ];
  const down = up.map((p, i) => ({ x: p.x + normals[i].x * side * TOW.arm * 2, y: p.y + normals[i].y * side * TOW.arm * 2 })).reverse();

  const bounds = { minX: Infinity, minY: Infinity, maxX: -Infinity, maxY: -Infinity };
  for (const p of [...up, ...down]) {
    bounds.minX = Math.min(bounds.minX, p.x - 40);
    bounds.maxX = Math.max(bounds.maxX, p.x + 40);
    bounds.minY = Math.min(bounds.minY, p.y - TOW.mast - 30);
    bounds.maxY = Math.max(bounds.maxY, p.y + 30);
  }
  return { id: def.id, def, side, up, upLength, down, downLength: polylineLength(down), hangers, bounds };
}

export const TOW_IDS: readonly LiftId[] = LIFT_IDS.filter((id) => LIFTS[id].kind === 'tow');
export const TOW_LINES: readonly TowLine[] = TOW_IDS.map((id) => towLine(LIFTS[id]));

/** Which way a rider on a tow is being pulled, `elapsed` seconds up it. */
export function towHeading(def: LiftDefinition, elapsed: number): Vec {
  const path = def.path;
  let left = Math.max(0, Math.min(def.length, elapsed * def.speed));
  for (let i = 0; i < path.length - 1; i++) {
    const length = Math.hypot(path[i + 1].x - path[i].x, path[i + 1].y - path[i].y);
    if (left <= length || i === path.length - 2) return normalize(sub(path[i + 1], path[i]));
    left -= length;
  }
  return { x: 0, y: -1 };
}

/** How a tow in each state is shown: its colour on the map and on its lamp, and whether the rope is turning. */
const STATE: Record<LiftStatus, { tone: number; turning: boolean }> = {
  ready: { tone: hex(PAL.teal), turning: true },
  running: { tone: hex(PAL.teal), turning: true },
  closing: { tone: hex(PAL.amber), turning: true },
  suspended: { tone: hex(PAL.amber), turning: false },
  closed: { tone: hex(PAL.danger), turning: false },
  'out-of-service': { tone: hex(PAL.steel), turning: false },
};

const INK = hex(PAL.ink);
const STEEL = hex(PAL.steel);
const STEEL_DARK = hex(PAL.steelDark);
const SNOW = hex(PAL.snowLit);
const HOUSING = 0x2f4a78;
const SAFETY = 0xe8641f;
const HANDLE = 'tow-handle';
/** The handle sprite: its size in world units and where on it the rope runs. */
const HANDLE_ART = { w: 14, h: 34, top: 3, bar: 30.4 } as const;

export interface TowHost {
  /** Shared with every overlay: how far the map has turned, and the projection it turns through. */
  warp: WarpState;
  /** How much taller a standing thing is drawn on the Dimensional Map. */
  stand: number;
  /** Depth of the layer the tow track is pressed into the snow on. */
  groundDepth: number;
  /** An object drawn in map coordinates already: the scene leaves it where it is. */
  flat(obj: Phaser.GameObjects.GameObject): void;
  /** An object standing this far above the snow at its place. */
  raise(obj: Phaser.GameObjects.GameObject, height: number): void;
  /** An object a nearer ridge hides on the Dimensional Map. */
  onTerrain(obj: Phaser.GameObjects.GameObject): void;
}

export interface TowFrame {
  lifts: LiftOperations;
  /** Simulation seconds since the last frame: the rope turns on the rules' clock, and stops with it. */
  simDt: number;
  /** 0 on the overview, 1 close enough for every post: the tows' own parts fade with the rest of the detail. */
  detail: number;
  zoom: number;
  /** What the camera can see, in world units. Null when the map is tilted and the screen is no rectangle of the world. */
  seen: { x: number; y: number; right: number; bottom: number } | null;
  reducedMotion: boolean;
}

interface TowView {
  line: TowLine;
  supports: Gfx[];
  stations: Gfx[];
  spans: Gfx[];
  /** Handles going round on the rope, and the ones riders are holding. */
  handles: Img[];
  held: Img[];
  spacing: number;
  /** How far the rope has turned, in world units, wrapped to its own length. */
  travel: number;
  drawn: string;
  shown: boolean;
}

/** The two tows as they stand on the mountain, and as they are marked on the map. */
export class TowLifts {
  private readonly views: TowView[] = [];
  private readonly ground: WarpGraphics;
  private groundDrawn = -1;
  private alpha = -1;
  private readonly a = { x: 0, y: 0 };
  private readonly b = { x: 0, y: 0 };

  constructor(
    private readonly scene: Phaser.Scene,
    private readonly host: TowHost,
  ) {
    this.paintHandle();
    this.ground = new WarpGraphics(scene, host.warp);
    scene.add.existing(this.ground);
    this.ground.setDepth(host.groundDepth).setVisible(false);
    for (const line of TOW_LINES) {
      const loop = line.upLength + line.downLength;
      const count = Math.max(2, Math.round(loop / (line.def.speed * line.def.interval)));
      const view: TowView = { line, supports: [], stations: [], spans: [], handles: [], held: [], spacing: loop / count, travel: 0, drawn: '', shown: false };
      for (const hanger of line.hangers) {
        const g = scene.add.graphics().setPosition(hanger.foot.x, hanger.foot.y).setDepth(hanger.foot.y).setVisible(false);
        host.onTerrain(g);
        (hanger.wheel ? view.stations : view.supports).push(g);
      }
      for (let i = 0; i < line.hangers.length - 1; i++) {
        const a = line.hangers[i];
        const b = line.hangers[i + 1];
        // A span sorts as something standing at its lower end: the rope is over the head of anyone on the tow line under it.
        const g = scene.add.graphics().setDepth(Math.max(a.up.y, a.down.y, b.up.y, b.down.y) + 0.5).setVisible(false);
        host.flat(g);
        view.spans.push(g);
      }
      for (let i = 0; i < count; i++) view.handles.push(this.handle());
      this.views.push(view);
    }
  }

  // --- the map symbol ----------------------------------------------------------

  /**
   * The tows as the map marks them, on the layer the trails are drawn on: a dark line carrying short dashes in the
   * tow's state colour, a tick at each support, an arrowhead where it loads and a bar where it lets go. The dashes
   * run up the line while the rope is turning, and are long, still and broken while it is not, so the state reads
   * without the colour. `fade` thins the symbol out close up, where the tow itself is drawn.
   */
  drawMap(g: Gfx, lifts: LiftOperations, px: number, fade: number, still: boolean): void {
    for (const view of this.views) {
      const { line } = view;
      const op = lifts[line.id];
      const state = STATE[op.status];
      const open = liftAccepting(op);
      const pts = line.def.path as Vec[];
      const alpha = 1 - 0.55 * fade;
      g.lineStyle(4.6 * px, INK, 0.9 * alpha);
      g.strokePoints(pts, false);
      const period = Math.max(9 * px, line.def.length / 70);
      const dash = period * (open ? 0.4 : 0.66);
      g.lineStyle(2.5 * px, state.tone, alpha);
      const moving = state.turning && !still;
      const reversed = op.passengers.some((p) => p.returning);
      const phase = moving ? ((reversed ? -view.travel : view.travel) % period + period) % period : 0;
      for (let from = phase - period; from < line.def.length; from += period) this.stroke(g, pts, from, from + dash);

      for (const hanger of line.hangers) {
        if (hanger.wheel) continue;
        const n = normalize(sub(hanger.down, hanger.up));
        const half = 3.6 * px;
        const ax = hanger.up.x - n.x * half;
        const ay = hanger.up.y - n.y * half;
        const bx = hanger.up.x + n.x * half;
        const by = hanger.up.y + n.y * half;
        g.lineStyle(3.8 * px, INK, alpha);
        g.lineBetween(ax, ay, bx, by);
        g.lineStyle(1.5 * px, 0xf1f5fb, alpha);
        g.lineBetween(ax + n.x * px, ay + n.y * px, bx - n.x * px, by - n.y * px);
      }

      // Where it loads: an arrowhead up the line. Shut, a bar across the way on to it as well.
      const base = pts[0];
      const dir = normalize(sub(pts[1], base));
      const n = perp(dir);
      const head = (size: number, tone: number): void => {
        g.fillStyle(tone, alpha);
        g.fillTriangle(
          base.x + dir.x * size * 1.25, base.y + dir.y * size * 1.25,
          base.x - dir.x * size * 0.7 + n.x * size, base.y - dir.y * size * 0.7 + n.y * size,
          base.x - dir.x * size * 0.7 - n.x * size, base.y - dir.y * size * 0.7 - n.y * size,
        );
      };
      head(6.6 * px, INK);
      head(4.3 * px, state.tone);
      const bar = (at: Vec, across: Vec, half: number, tone: number): void => {
        g.lineStyle(4.6 * px, INK, alpha);
        g.lineBetween(at.x - across.x * (half + px), at.y - across.y * (half + px), at.x + across.x * (half + px), at.y + across.y * (half + px));
        g.lineStyle(2.2 * px, tone, alpha);
        g.lineBetween(at.x - across.x * half, at.y - across.y * half, at.x + across.x * half, at.y + across.y * half);
      };
      if (!open) bar({ x: base.x + dir.x * 11 * px, y: base.y + dir.y * 11 * px }, n, 5.5 * px, state.tone);
      const top = pts[pts.length - 1];
      bar(top, perp(normalize(sub(top, pts[pts.length - 2]))), 4.6 * px, 0xf1f5fb);
    }
  }

  /** One stretch of a line, from one distance along it to another, bending where the line bends. */
  private stroke(g: Gfx, pts: readonly Vec[], from: number, to: number): void {
    let travelled = 0;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      const length = Math.hypot(b.x - a.x, b.y - a.y);
      const lo = Math.max(from, travelled);
      const hi = Math.min(to, travelled + length);
      if (hi > lo && length > 0) {
        const s = (lo - travelled) / length;
        const e = (hi - travelled) / length;
        g.lineBetween(a.x + (b.x - a.x) * s, a.y + (b.y - a.y) * s, a.x + (b.x - a.x) * e, a.y + (b.y - a.y) * e);
      }
      travelled += length;
      if (travelled >= to) return;
    }
  }

  // --- the tows themselves -----------------------------------------------------

  /** Once a frame: turn the ropes, and put every part where the map that is showing has it. */
  sync(frame: TowFrame): void {
    const { warp } = this.host;
    const shown = frame.detail > 0.01;
    const turned = warp.t !== this.groundDrawn;
    if (frame.detail !== this.alpha || turned) {
      this.alpha = frame.detail;
      this.ground.setAlpha(frame.detail).setVisible(shown);
    }
    if (shown && turned) this.drawGround();
    // Lines are drawn in world units: on a map pulled back from the snow they are thickened to stay a line.
    const weight = Math.round(Math.max(1, 0.9 / frame.zoom) * 4) / 4;

    for (const view of this.views) {
      const { line } = view;
      const op = frame.lifts[line.id];
      const state = STATE[op.status];
      const reversed = op.passengers.some((p) => p.returning);
      if ((state.turning || reversed) && !frame.reducedMotion) {
        const loop = line.upLength + line.downLength;
        view.travel = (((view.travel + (reversed ? -1 : 1) * line.def.speed * frame.simDt) % loop) + loop) % loop;
      }
      if (!shown) {
        if (view.shown) this.hide(view);
        continue;
      }
      const key = `${warp.t}|${op.status}|${weight}`;
      if (key !== view.drawn) {
        view.drawn = key;
        this.drawSupports(view, weight);
        this.drawStations(view, op, weight);
        this.drawSpans(view, state.turning || reversed, weight);
      }
      if (!view.shown || frame.detail !== view.supports[0]?.alpha) {
        view.shown = true;
        for (const g of [...view.supports, ...view.stations, ...view.spans]) g.setVisible(true).setAlpha(frame.detail);
      }
      const b = line.bounds;
      const near = !frame.seen || (b.maxX > frame.seen.x && b.minX < frame.seen.right && b.maxY > frame.seen.y && b.minY < frame.seen.bottom);
      this.placeHandles(view, op, near, frame.detail);
    }
  }

  private hide(view: TowView): void {
    view.shown = false;
    for (const g of [...view.supports, ...view.stations, ...view.spans]) g.setVisible(false);
    for (const img of [...view.handles, ...view.held]) img.setVisible(false);
  }

  /**
   * A point `height` above the snow at a world place, where the map that is showing has it: the same rule the scene
   * stands its raised sprites by, so a handle and the rope it hangs from stay together through the turn of the map.
   */
  private at(p: Vec, height: number, out: Vec): Vec {
    const { t, projection } = this.host.warp;
    if (t <= 0 || !projection) {
      out.x = p.x;
      out.y = p.y - height;
      return out;
    }
    projection.warp(p.x, p.y, t, out);
    if (height > 0) out.y -= height * (1 + (projection.scaleAt(p.x, p.y) * this.host.stand - 1) * t);
    return out;
  }

  /** The line the tow packs into the snow, and the trodden places at either end of it. */
  private drawGround(): void {
    const g = this.ground;
    this.groundDrawn = this.host.warp.t;
    g.clear();
    for (const { line } of this.views) {
      const path = line.def.path as Vec[];
      g.lineStyle(15, 0xa9bfe6, 0.2);
      g.strokePoints(path, false);
      for (const end of [path[0], path[path.length - 1]]) {
        g.fillStyle(0xa9bfe6, 0.24);
        g.fillPoints(Array.from({ length: 16 }, (_, i) => ({ x: end.x + Math.cos((i / 16) * Math.PI * 2) * 22, y: end.y + Math.sin((i / 16) * Math.PI * 2) * 13 })), true);
      }
      g.lineStyle(1.5, 0x7f9fd4, 0.42);
      for (const offset of [-3.4, 3.4]) {
        g.strokePoints(path.map((p, i) => {
          const d = normalize(sub(path[Math.min(path.length - 1, i + 1)], path[Math.max(0, i - 1)]));
          return { x: p.x - d.y * offset, y: p.y + d.x * offset };
        }), false);
      }
    }
  }

  /** A support: a mast beside the tow line with an arm across the top, and a sheave on each end for the rope. */
  private drawSupports(view: TowView, weight: number): void {
    const { a, b } = this;
    view.supports.forEach((g, i) => {
      const hanger = view.line.hangers[i + 1];
      const foot = this.at(hanger.foot, 0, { x: 0, y: 0 });
      const local = (p: Vec, height: number, out: Vec): Vec => {
        this.at(p, height, out);
        out.x -= foot.x;
        out.y -= foot.y;
        return out;
      };
      g.clear();
      g.fillStyle(0x24345c, 0.24);
      g.fillEllipse(3, 0.5, 16, 5.5);
      const top = local(hanger.foot, TOW.mast, { x: 0, y: 0 });
      local(hanger.up, TOW.rope + 3, a);
      local(hanger.down, TOW.rope + 3, b);
      for (const pass of [0, 1]) {
        g.lineStyle(pass ? 2.6 * weight : 2.6 * weight + 2.4, pass ? STEEL : INK, 1);
        g.lineBetween(0, 0, top.x, top.y);
        g.lineStyle(pass ? 2 * weight : 2 * weight + 2.4, pass ? STEEL_DARK : INK, 1);
        g.lineBetween(a.x, a.y, b.x, b.y);
      }
      // A band of safety orange at eye height, and snow on the cap.
      g.lineStyle(2.6 * weight, SAFETY, 1);
      g.lineBetween(0, top.y * 0.36, 0, top.y * 0.5);
      g.fillStyle(INK, 1);
      g.fillCircle(top.x, top.y, 2.4 * weight + 0.8);
      g.fillStyle(SNOW, 1);
      g.fillCircle(top.x, top.y - 0.6, 2 * weight);
      for (const end of [hanger.up, hanger.down]) {
        local(end, TOW.rope, a);
        g.fillStyle(INK, 1);
        g.fillCircle(a.x, a.y, 2.5 * weight + 1);
        g.fillStyle(0xc8d2e2, 1);
        g.fillCircle(a.x, a.y, 2.5 * weight - 0.4);
      }
    });
  }

  /**
   * The drive wheel where the tow loads, on its motor housing with a lamp in the tow's state colour and a striped
   * bar swung across the way on when it is shut; and the return wheel at the top, on a braced mast.
   */
  private drawStations(view: TowView, op: LiftOperation, weight: number): void {
    const { a, b } = this;
    const hangers = view.line.hangers;
    const state = STATE[op.status];
    view.stations.forEach((g, i) => {
      const drive = i === 0;
      const hanger = drive ? hangers[0] : hangers[hangers.length - 1];
      const foot = this.at(hanger.foot, 0, { x: 0, y: 0 });
      const local = (p: Vec, height: number, out: Vec): Vec => {
        this.at(p, height, out);
        out.x -= foot.x;
        out.y -= foot.y;
        return out;
      };
      const hub = local(hanger.foot, TOW.rope, { x: 0, y: 0 });
      g.clear();
      g.fillStyle(0x24345c, 0.26);
      g.fillEllipse(4, 1, drive ? 34 : 24, drive ? 9 : 6.5);

      const mast = drive ? 4 * weight : 3 * weight;
      if (!drive) {
        for (const pass of [0, 1]) {
          g.lineStyle(pass ? 2 * weight : 2 * weight + 2.4, pass ? STEEL_DARK : INK, 1);
          g.lineBetween(-8, 0, 0, hub.y * 0.55);
          g.lineBetween(8, 0, 0, hub.y * 0.55);
        }
      }
      g.lineStyle(mast + 2.4, INK, 1);
      g.lineBetween(0, 0, hub.x, hub.y);
      g.lineStyle(mast, STEEL, 1);
      g.lineBetween(0, 0, hub.x, hub.y);

      // The wheel lies flat at the height of the rope, and the two ropes leave it at either side.
      local(hanger.up, TOW.rope, a);
      local(hanger.down, TOW.rope, b);
      const mx = (b.x - a.x) / 2;
      const my = (b.y - a.y) / 2;
      const rim = Array.from({ length: 18 }, (_, k) => {
        const angle = (k / 18) * Math.PI * 2;
        return { x: hub.x + mx * Math.cos(angle) - my * 0.42 * Math.sin(angle), y: hub.y + my * Math.cos(angle) + mx * 0.42 * Math.sin(angle) };
      });
      g.lineStyle(2.6 * weight + 2.6, INK, 1);
      g.strokePoints(rim, true);
      g.lineStyle(2.6 * weight, drive ? SAFETY : STEEL, 1);
      g.strokePoints(rim, true);
      g.fillStyle(INK, 1);
      g.fillCircle(hub.x, hub.y, 2.6 * weight + 0.8);
      g.fillStyle(0xc8d2e2, 1);
      g.fillCircle(hub.x, hub.y, 1.6 * weight);

      if (!drive) {
        // A paddle on the mast where riders let go.
        g.fillStyle(INK, 1);
        g.fillRect(-5.2, hub.y * 0.62 - 4.2, 10.4, 8.4);
        g.fillStyle(SAFETY, 1);
        g.fillRect(-4, hub.y * 0.62 - 3, 8, 6);
        return;
      }
      g.fillStyle(INK, 1);
      g.fillRoundedRect(-11.2, -15.2, 22.4, 16.4, 3);
      g.fillStyle(HOUSING, 1);
      g.fillRoundedRect(-10, -14, 20, 14, 2);
      g.fillStyle(0x3f63a0, 1);
      g.fillRect(-10, -14, 8, 14);
      g.fillStyle(INK, 1);
      g.fillRoundedRect(-12.4, -18.4, 24.8, 6, 3);
      g.fillStyle(SNOW, 1);
      g.fillRoundedRect(-11.4, -17.6, 22.8, 4.4, 2.2);
      g.fillStyle(INK, 1);
      g.fillCircle(4.2, -6.6, 4.4);
      g.fillStyle(state.tone, 1);
      g.fillCircle(4.2, -6.6, 3.1);
      g.fillStyle(0xffffff, state.turning ? 0.75 : 0.3);
      g.fillCircle(3.3, -7.5, 1.1);

      if (liftAccepting(op)) return;
      // Shut: a red and white bar from the housing across the place riders load.
      const path = view.line.def.path;
      const n = normalize(sub(hanger.up, hanger.foot));
      local({ x: path[0].x + n.x * 12, y: path[0].y + n.y * 12 }, 13, a);
      g.lineStyle(3.4 * weight + 2.4, INK, 1);
      g.lineBetween(0, -13, a.x, a.y);
      g.lineStyle(3.4 * weight, hex(PAL.danger), 1);
      g.lineBetween(0, -13, a.x, a.y);
      g.lineStyle(3.4 * weight, 0xffffff, 1);
      for (const k of [0.2, 0.52, 0.84]) g.lineBetween(a.x * k, -13 + (a.y + 13) * k, a.x * (k + 0.14), -13 + (a.y + 13) * (k + 0.14));
    });
  }

  /** The rope between one hanger and the next, going up and coming back: over the terrain on the Dimensional Map. */
  private drawSpans(view: TowView, turning: boolean, weight: number): void {
    const { t, projection } = this.host.warp;
    const hangers = view.line.hangers;
    const from = { x: 0, y: 0 };
    const to = { x: 0, y: 0 };
    view.spans.forEach((g, i) => {
      g.clear();
      for (const pass of [0, 1]) {
        for (const back of [false, true]) {
          const p = back ? hangers[i].down : hangers[i].up;
          const q = back ? hangers[i + 1].down : hangers[i + 1].up;
          const pieces = t > 0 ? Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / TOW.piece)) : 1;
          if (pass) g.lineStyle((back ? 1.1 : 1.4) * weight, turning ? 0xb7c4d8 : STEEL, turning ? 1 : 0.85);
          else g.lineStyle((back ? 1.1 : 1.4) * weight + 2, INK, back ? 0.6 : 0.8);
          for (let k = 0; k < pieces; k++) {
            from.x = p.x + ((q.x - p.x) * k) / pieces;
            from.y = p.y + ((q.y - p.y) * k) / pieces;
            to.x = p.x + ((q.x - p.x) * (k + 1)) / pieces;
            to.y = p.y + ((q.y - p.y) * (k + 1)) / pieces;
            // Behind a nearer ridge the rope is not drawn, like any other line on the ground there.
            if (t > 0.98 && projection && !projection.visible((from.x + to.x) / 2, (from.y + to.y) / 2)) continue;
            this.at(from, TOW.rope, this.a);
            this.at(to, TOW.rope, this.b);
            g.lineBetween(this.a.x, this.a.y, this.b.x, this.b.y);
          }
        }
      }
    });
  }

  // --- handles -----------------------------------------------------------------

  /**
   * The handle sprite: a clamp on the rope, a tether, and a bar to hold in safety orange. Painted once, at the
   * same supersampling as the atlas, so it is as crisp as the sprites beside it.
   */
  private paintHandle(): void {
    if (this.scene.textures.exists(HANDLE)) return;
    const S = SUPERSAMPLE;
    const texture = this.scene.textures.createCanvas(HANDLE, HANDLE_ART.w * S, HANDLE_ART.h * S);
    if (!texture) throw new Error('Tow handle texture failed');
    const c = texture.context;
    c.scale(S, S);
    c.lineCap = 'round';
    c.lineJoin = 'round';
    const line = (points: number[], color: string, width: number): void => {
      c.beginPath();
      c.moveTo(points[0], points[1]);
      for (let i = 2; i < points.length; i += 2) c.lineTo(points[i], points[i + 1]);
      c.strokeStyle = color;
      c.lineWidth = width;
      c.stroke();
    };
    const cx = HANDLE_ART.w / 2;
    line([cx, HANDLE_ART.top, cx, HANDLE_ART.bar - 1.4], PAL.ink, 3.4);
    line([cx, HANDLE_ART.top, cx, HANDLE_ART.bar - 1.4], '#c8d2e2', 1.3);
    line([cx - 2.2, HANDLE_ART.top, cx + 2.2, HANDLE_ART.top], PAL.ink, 4.6);
    line([cx - 2, HANDLE_ART.top, cx + 2, HANDLE_ART.top], PAL.steelDark, 2.4);
    line([2.8, HANDLE_ART.bar, HANDLE_ART.w - 2.8, HANDLE_ART.bar], PAL.ink, 5.2);
    line([2.8, HANDLE_ART.bar, HANDLE_ART.w - 2.8, HANDLE_ART.bar], '#e8641f', 3);
    line([4, HANDLE_ART.bar - 0.6, 6.4, HANDLE_ART.bar - 0.6], '#ffb37a', 1);
    texture.refresh();
  }

  private handle(): Img {
    const img = this.scene.add.image(0, 0, HANDLE).setOrigin(0.5, HANDLE_ART.top / HANDLE_ART.h).setScale(1 / SUPERSAMPLE).setVisible(false);
    this.host.raise(img, TOW.rope);
    this.host.onTerrain(img);
    return img;
  }

  /**
   * Handles go round with the rope, evenly spaced, up the tow line and back down the far side. A rider's own handle
   * is at the rider: it leaves the rope ahead of them and comes back to their hands, and the free handle that would
   * have been in its place is left out.
   */
  private placeHandles(view: TowView, op: LiftOperation, near: boolean, alpha: number): void {
    const { line } = view;
    const def = line.def;
    let held = 0;
    if (near) {
      for (const passenger of op.passengers) {
        const d = Math.max(0, Math.min(def.length, passenger.elapsed * def.speed));
        const pos = pointAlong(def.path, d);
        const dir = towHeading(def, passenger.elapsed);
        let img = view.held[held];
        if (!img) {
          img = this.handle();
          view.held.push(img);
        }
        held++;
        // From the rope a little ahead of the rider, back and down to their hands.
        const ax = pos.x + dir.x * (TOW.reach + 12);
        const ay = pos.y + dir.y * (TOW.reach + 12);
        const dx = pos.x + dir.x * TOW.reach - ax;
        const dy = pos.y + dir.y * TOW.reach - TOW.grip - (ay - TOW.rope);
        img
          .setPosition(ax, ay - TOW.rope)
          .setRotation(Math.atan2(-dx, dy))
          .setScale(1 / SUPERSAMPLE, Math.hypot(dx, dy) / (HANDLE_ART.bar - HANDLE_ART.top) / SUPERSAMPLE)
          .setDepth(pos.y + dir.y * TOW.reach + 0.2)
          .setAlpha(alpha)
          .setVisible(true);
      }
    }
    for (let i = held; i < view.held.length; i++) view.held[i].setVisible(false);

    const loop = line.upLength + line.downLength;
    view.handles.forEach((img, i) => {
      if (!near) {
        img.setVisible(false);
        return;
      }
      const u = (view.travel + i * view.spacing) % loop;
      const going = u < line.upLength;
      // Round a wheel a handle is tucked up out of the way.
      const end = going ? Math.min(u, line.upLength - u) : Math.min(u - line.upLength, loop - u);
      let free = end > 5;
      if (free && going) {
        for (const passenger of op.passengers) {
          if (Math.abs(TOW.tail + passenger.elapsed * def.speed - u) < view.spacing * 0.45) free = false;
        }
      }
      if (!free) {
        img.setVisible(false);
        return;
      }
      const at = going ? pointAlong(line.up, u) : pointAlong(line.down, u - line.upLength);
      // Coming back empty a handle rides drawn up short under the rope.
      img
        .setPosition(at.x, at.y - TOW.rope)
        .setScale(1 / SUPERSAMPLE, (going ? 1 : 0.62) / SUPERSAMPLE)
        .setDepth(at.y + 0.3)
        .setAlpha(alpha * (going ? 1 : 0.8))
        .setVisible(true);
    });
  }
}
