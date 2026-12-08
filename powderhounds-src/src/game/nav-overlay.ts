// The driver's navigation as it is drawn on a map: the road ahead, the next junction, where it ends, what is
// shut, where the signs stand, and which way the snowcat points. Two inks: the Operations Map's graphics object
// and the minimap's canvas. Both draw the one readout from app/cat-nav.ts in world coordinates, over the map
// that is already there. Nothing is drawn unless the player is at the snowcat's controls.

import type { NavView } from '../app/cat-nav';
import type { Vec } from '../sim/geometry';
import { clamp, dist, normalize, pointAlong, samplePath, sub } from '../sim/geometry';
import { EDGES, LIFT, WORLD, edgeAllows } from '../sim/resort';
import { OFF_ROAD, signposts } from '../sim/wayfinding';

export const NAV_COLOR = { route: 0xef7d22, routeLight: 0xffe3c2, ink: 0x0f1a2c, paper: 0xf6f9ff, closed: 0xe5484d, medical: 0x0c766e } as const;
const css = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;

const medical = EDGES.find((edge) => edge.id === 'aid-station-y');
const liftSpan = sub(LIFT.top, LIFT.base);
const cross = (a: Vec, b: Vec) => a.x * b.y - a.y * b.x;
const crossings: Vec[] = [];
for (const edge of EDGES) {
  if (!edgeAllows(edge, 'snowcat')) continue;
  for (let i = 1; i < edge.points.length; i++) {
    const from = edge.points[i - 1], segment = sub(edge.points[i], from);
    const denominator = cross(segment, liftSpan);
    if (Math.abs(denominator) < 1e-8) continue;
    const between = sub(LIFT.base, from);
    const t = cross(between, liftSpan) / denominator;
    const alongLift = cross(between, segment) / denominator;
    if (t < 0 || t > 1 || alongLift <= .02 || alongLift >= .98) continue;
    const pos = { x: from.x + t * segment.x, y: from.y + t * segment.y };
    if (!crossings.some((at) => dist(at, pos) < 12)) crossings.push(pos);
  }
}

/** Two bars straddle a cable crossing, like the symbol on the map legend. */
function crossingBars(x: number, y: number, px: number): [Vec, Vec][] {
  return [-3, 3].map((side) => [{ x: x + side * px, y: y - 4 * px }, { x: x + side * px, y: y + 4 * px }]);
}

/** The part of Phaser's Graphics the overlay uses, so it can be drawn into anything that keeps a record. */
export interface NavInk {
  lineStyle(width: number, color: number, alpha?: number): unknown;
  fillStyle(color: number, alpha?: number): unknown;
  strokePoints(points: Vec[], closeShape?: boolean): unknown;
  fillPoints(points: Vec[], closeShape?: boolean): unknown;
  lineBetween(x1: number, y1: number, x2: number, y2: number): unknown;
  strokeCircle(x: number, y: number, radius: number): unknown;
  fillCircle(x: number, y: number, radius: number): unknown;
}

function dashes(g: NavInk, points: readonly Vec[], dash: number, gap: number): void {
  let carry = 0;
  let on = true;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const length = dist(a, b);
    if (length < 1e-6) continue;
    let at = 0;
    while (at < length) {
      const left = (on ? dash : gap) - carry;
      const step = Math.min(left, length - at);
      if (on) g.lineBetween(a.x + ((b.x - a.x) * at) / length, a.y + ((b.y - a.y) * at) / length, a.x + ((b.x - a.x) * (at + step)) / length, a.y + ((b.y - a.y) * (at + step)) / length);
      at += step;
      carry += step;
      if (carry >= (on ? dash : gap) - 1e-6) {
        carry = 0;
        on = !on;
      }
    }
  }
}

/** The corners of a pointer at `at`, aimed along `dir`: tip first. */
export function wedge(at: Vec, dir: Vec, length: number, half: number): Vec[] {
  const d = normalize(dir);
  const f = d.x === 0 && d.y === 0 ? { x: 0, y: -1 } : d;
  const side = { x: -f.y, y: f.x };
  return [
    { x: at.x + f.x * length, y: at.y + f.y * length },
    { x: at.x - f.x * length * 0.55 + side.x * half, y: at.y - f.y * length * 0.55 + side.y * half },
    { x: at.x - f.x * length * 0.2, y: at.y - f.y * length * 0.2 },
    { x: at.x - f.x * length * 0.55 - side.x * half, y: at.y - f.y * length * 0.55 - side.y * half },
  ];
}

/** The Operations Map's "you are here" ring stands this many screen pixels above the place it marks. */
const HERE_LIFT = 8;

const diamond = (at: Vec, r: number): Vec[] => [{ x: at.x, y: at.y - r * 1.3 }, { x: at.x + r, y: at.y }, { x: at.x, y: at.y + r * 1.3 }, { x: at.x - r, y: at.y }];

/**
 * The navigation on the Operations Map. `px` is one screen pixel in world units, as the map's other overlays use
 * it; `time` drives the one thing that moves, the ring round the next junction, and `still` holds it steady.
 */
export function drawNavOverlay(g: NavInk, view: NavView, px: number, time: number, still: boolean): void {
  if (!view.driving) return;
  const nav = view.nav;
  const guided = view.aid === 'guided';
  if (view.evacuating && medical) {
    g.lineStyle(12 * px, NAV_COLOR.medical, .9);
    dashes(g, medical.points, 10 * px, 3 * px);
  }

  // Posted signs: a small pennant on a post where each one stands.
  for (const sign of signposts()) {
    const { x, y } = sign.pos;
    g.lineStyle(2.6 * px, NAV_COLOR.ink, 1);
    g.lineBetween(x, y + 1 * px, x, y - 8 * px);
    g.fillStyle(NAV_COLOR.ink, 1);
    g.fillPoints([{ x: x - 1.2 * px, y: y - 10.4 * px }, { x: x + 8.6 * px, y: y - 6.4 * px }, { x: x - 1.2 * px, y: y - 2.4 * px }], true);
    g.fillStyle(NAV_COLOR.paper, 1);
    g.fillPoints([{ x, y: y - 8.8 * px }, { x: x + 5.6 * px, y: y - 6.4 * px }, { x, y: y - 4 * px }], true);
  }

  // What is shut: red dashes down the trail and a no-entry disc on it.
  for (const closure of view.closures) {
    const edge = EDGES.find((e) => e.id === closure.edgeId);
    if (!edge) continue;
    g.lineStyle(5.4 * px, NAV_COLOR.ink, 0.85);
    dashes(g, edge.points, 9 * px, 7 * px);
    g.lineStyle(3 * px, NAV_COLOR.closed, 1);
    dashes(g, edge.points, 9 * px, 7 * px);
    const { x, y } = closure.at;
    g.fillStyle(NAV_COLOR.ink, 1);
    g.fillCircle(x, y, 8.4 * px);
    g.fillStyle(NAV_COLOR.closed, 1);
    g.fillCircle(x, y, 6.8 * px);
    g.lineStyle(2.6 * px, NAV_COLOR.paper, 1);
    g.lineBetween(x - 3.8 * px, y, x + 3.8 * px, y);
  }

  if (nav && nav.reachable) {
    if (guided && nav.path.length > 1) {
      g.lineStyle(8.4 * px, NAV_COLOR.ink, 0.9);
      g.strokePoints(nav.path, false);
      g.lineStyle(5 * px, NAV_COLOR.route, 1);
      g.strokePoints(nav.path, false);
      // Chevrons down the line, so the way it runs is read without following it end to end.
      g.lineStyle(1.7 * px, NAV_COLOR.routeLight, 1);
      for (const { pos, dir } of samplePath(nav.path, 46 * px, 23 * px)) {
        const side = { x: -dir.y, y: dir.x };
        const back = { x: pos.x - dir.x * 3.4 * px, y: pos.y - dir.y * 3.4 * px };
        g.lineBetween(back.x + side.x * 2.6 * px, back.y + side.y * 2.6 * px, pos.x, pos.y);
        g.lineBetween(back.x - side.x * 2.6 * px, back.y - side.y * 2.6 * px, pos.x, pos.y);
      }
      const next = nav.next;
      if (next && next.turn !== 'arrive') {
        const pulse = still ? 0.5 : (Math.sin(time * 3.4) + 1) / 2;
        g.lineStyle(5 * px, NAV_COLOR.ink, 0.85);
        g.strokeCircle(next.pos.x, next.pos.y, (13 + pulse * 4) * px);
        g.lineStyle(2.6 * px, NAV_COLOR.paper, 1);
        g.strokeCircle(next.pos.x, next.pos.y, (13 + pulse * 4) * px);
        // The way out of the junction.
        const out = pointAlong(nav.path, next.distance + 34 * px);
        const dir = sub(out, next.pos);
        if (dist(out, next.pos) > 1) {
          const at = { x: next.pos.x + normalize(dir).x * 22 * px, y: next.pos.y + normalize(dir).y * 22 * px };
          g.fillStyle(NAV_COLOR.ink, 1);
          g.fillPoints(wedge(at, dir, 12.5 * px, 8.6 * px), true);
          g.fillStyle(NAV_COLOR.paper, 1);
          g.fillPoints(wedge(at, dir, 9.6 * px, 6 * px), true);
        }
      }
    }
    // Where it ends. A target off the road is joined to the end of the road by a thin dashed line.
    const end = nav.path[nav.path.length - 1] ?? nav.target.pos;
    if (nav.beyond > OFF_ROAD) {
      g.lineStyle(1.8 * px, NAV_COLOR.route, 0.9);
      dashes(g, [end, nav.target.pos], 5 * px, 5 * px);
    }
    const at = nav.target.pos;
    g.fillStyle(NAV_COLOR.ink, 1);
    g.fillPoints(diamond(at, 9.4 * px), true);
    g.fillStyle(NAV_COLOR.route, 1);
    g.fillPoints(diamond(at, 7.4 * px), true);
    g.fillStyle(NAV_COLOR.paper, 1);
    g.fillCircle(at.x, at.y, 2.6 * px);
  }

  if (view.evacuating) {
    for (const at of crossings) {
      g.fillStyle(NAV_COLOR.ink, 1);
      g.fillCircle(at.x, at.y, 7 * px);
      g.lineStyle(1.7 * px, NAV_COLOR.paper, 1);
      for (const [a, b] of crossingBars(at.x, at.y, px)) g.lineBetween(a.x, a.y, b.x, b.y);
    }
  }

  // The snowcat, and which way it points. The map rings whoever the player is and stands a marker in the middle of
  // the ring; the pointer is drawn through the middle of the same ring, long enough for its tip and its barbs to
  // show round the marker and reach the ring, so the heading reads at a glance while the map follows the drive.
  const here = { x: view.cat.pos.x, y: view.cat.pos.y - HERE_LIFT * px };
  g.fillStyle(NAV_COLOR.ink, 1);
  g.fillPoints(wedge(here, view.cat.facing, 23 * px, 14 * px), true);
  g.fillStyle(NAV_COLOR.route, 1);
  g.fillPoints(wedge(here, view.cat.facing, 19 * px, 10.6 * px), true);
}

// ---------------------------------------------------------------------------
// The minimap
// ---------------------------------------------------------------------------

/** The canvas calls the minimap's navigation makes. */
export type MiniCtx = Pick<
  CanvasRenderingContext2D,
  'beginPath' | 'moveTo' | 'lineTo' | 'closePath' | 'arc' | 'stroke' | 'fill' | 'setLineDash' | 'lineWidth' | 'strokeStyle' | 'fillStyle' | 'lineJoin' | 'lineCap'
>;

export interface MapWindow {
  /** The world rectangle shown, and minimap pixels to a world unit. */
  x: number;
  y: number;
  w: number;
  h: number;
  k: number;
}

/** How much closer than the whole mountain the minimap looks while the snowcat is being driven. */
export const MINIMAP_ZOOM = 2;

/**
 * What the minimap shows. The whole mountain, as ever, unless the player is driving the snowcat: then a closer
 * window that keeps the snowcat and the road just ahead of it in view, north still up.
 */
export function minimapWindow(view: NavView, size: { w: number; h: number }): MapWindow {
  const whole = { x: 0, y: 0, w: WORLD.width, h: WORLD.height, k: size.w / WORLD.width };
  if (!view.driving) return whole;
  const w = WORLD.width / MINIMAP_ZOOM;
  const h = WORLD.height / MINIMAP_ZOOM;
  // Lean the window toward the road ahead, so more of what is coming shows than of what is behind.
  const nav = view.nav;
  const ahead = nav && nav.reachable && nav.path.length > 1 ? pointAlong(nav.path, Math.min(nav.remaining, h * 0.28)) : view.cat.pos;
  const cx = view.cat.pos.x + (ahead.x - view.cat.pos.x) * 0.6;
  const cy = view.cat.pos.y + (ahead.y - view.cat.pos.y) * 0.6;
  return { x: clamp(cx - w / 2, 0, WORLD.width - w), y: clamp(cy - h / 2, 0, WORLD.height - h), w, h, k: size.w / w };
}

function trace(ctx: MiniCtx, points: readonly Vec[], close = false): void {
  ctx.beginPath();
  points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  if (close) ctx.closePath();
}

/**
 * The navigation on the minimap, drawn in world coordinates over what is already there. `unit` is the size of
 * one minimap pixel in world units, so the marks stay the same size on the glass at either zoom.
 */
export function drawNavMinimap(ctx: MiniCtx, view: NavView, unit: number): void {
  if (!view.driving) return;
  const nav = view.nav;
  const ink = css(NAV_COLOR.ink);
  const route = css(NAV_COLOR.route);
  const paper = css(NAV_COLOR.paper);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.setLineDash([]);

  if (view.evacuating && medical) {
    trace(ctx, medical.points);
    ctx.lineWidth = 6 * unit;
    ctx.strokeStyle = css(NAV_COLOR.medical);
    ctx.stroke();
  }

  for (const closure of view.closures) {
    const edge = EDGES.find((e) => e.id === closure.edgeId);
    if (!edge) continue;
    trace(ctx, edge.points);
    ctx.setLineDash([4 * unit, 3.5 * unit]);
    ctx.lineWidth = 2.4 * unit;
    ctx.strokeStyle = css(NAV_COLOR.closed);
    ctx.stroke();
    ctx.setLineDash([]);
    const r = 3.4 * unit;
    const { x, y } = closure.at;
    for (const [width, color] of [[2.8 * unit, ink], [1.5 * unit, css(NAV_COLOR.closed)]] as const) {
      ctx.beginPath();
      ctx.moveTo(x - r, y - r);
      ctx.lineTo(x + r, y + r);
      ctx.moveTo(x + r, y - r);
      ctx.lineTo(x - r, y + r);
      ctx.lineWidth = width;
      ctx.strokeStyle = color;
      ctx.stroke();
    }
  }

  if (nav && nav.reachable) {
    if (view.aid === 'guided' && nav.path.length > 1) {
      trace(ctx, nav.path);
      ctx.lineWidth = 4.6 * unit;
      ctx.strokeStyle = ink;
      ctx.stroke();
      ctx.lineWidth = 2.6 * unit;
      ctx.strokeStyle = route;
      ctx.stroke();
      if (nav.next && nav.next.turn !== 'arrive') {
        ctx.beginPath();
        ctx.arc(nav.next.pos.x, nav.next.pos.y, 5 * unit, 0, Math.PI * 2);
        ctx.lineWidth = 2.6 * unit;
        ctx.strokeStyle = ink;
        ctx.stroke();
        ctx.lineWidth = 1.4 * unit;
        ctx.strokeStyle = paper;
        ctx.stroke();
      }
    }
    trace(ctx, diamond(nav.target.pos, 4.6 * unit), true);
    ctx.fillStyle = route;
    ctx.fill();
    ctx.lineWidth = 1.2 * unit;
    ctx.strokeStyle = ink;
    ctx.stroke();
  }

  if (view.evacuating) {
    for (const at of crossings) {
      ctx.beginPath();
      ctx.arc(at.x, at.y, 3.2 * unit, 0, Math.PI * 2);
      ctx.fillStyle = ink;
      ctx.fill();
      for (const [a, b] of crossingBars(at.x, at.y, unit * .4)) {
        trace(ctx, [a, b]);
        ctx.strokeStyle = paper;
        ctx.lineWidth = .75 * unit;
        ctx.stroke();
      }
    }
  }

  trace(ctx, wedge(view.cat.pos, view.cat.facing, 8.5 * unit, 5.4 * unit), true);
  ctx.fillStyle = route;
  ctx.fill();
  ctx.lineWidth = 1.3 * unit;
  ctx.strokeStyle = paper;
  ctx.stroke();
}
