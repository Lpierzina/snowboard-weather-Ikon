// Plain 2D helpers shared by the simulation and the views. No Phaser, no DOM.

export interface Vec {
  x: number;
  y: number;
}

export const vec = (x: number, y: number): Vec => ({ x, y });
export const add = (a: Vec, b: Vec): Vec => ({ x: a.x + b.x, y: a.y + b.y });
export const sub = (a: Vec, b: Vec): Vec => ({ x: a.x - b.x, y: a.y - b.y });
export const scale = (a: Vec, s: number): Vec => ({ x: a.x * s, y: a.y * s });
export const length = (a: Vec): number => Math.hypot(a.x, a.y);
export const dist = (a: Vec, b: Vec): number => Math.hypot(a.x - b.x, a.y - b.y);
export const lerp = (a: Vec, b: Vec, t: number): Vec => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
export const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));

export function normalize(a: Vec): Vec {
  const l = length(a);
  return l > 1e-9 ? { x: a.x / l, y: a.y / l } : { x: 0, y: 0 };
}

export function pointInPolygon(p: Vec, poly: readonly Vec[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i];
    const b = poly[j];
    if (a.y > p.y !== b.y > p.y && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

export function closestPointOnSegment(p: Vec, a: Vec, b: Vec): Vec {
  const abx = b.x - a.x;
  const aby = b.y - a.y;
  const len2 = abx * abx + aby * aby;
  if (len2 < 1e-9) return { x: a.x, y: a.y };
  const t = clamp(((p.x - a.x) * abx + (p.y - a.y) * aby) / len2, 0, 1);
  return { x: a.x + abx * t, y: a.y + aby * t };
}

export function closestPointOnPolyline(p: Vec, pts: readonly Vec[]): { point: Vec; distance: number; along: number } {
  let best = { point: pts[0], distance: dist(p, pts[0]), along: 0 };
  let travelled = 0;
  for (let i = 0; i < pts.length - 1; i++) {
    const q = closestPointOnSegment(p, pts[i], pts[i + 1]);
    const d = dist(p, q);
    if (d < best.distance) best = { point: q, distance: d, along: travelled + dist(pts[i], q) };
    travelled += dist(pts[i], pts[i + 1]);
  }
  return best;
}

export function polylineLength(pts: readonly Vec[]): number {
  let total = 0;
  for (let i = 0; i < pts.length - 1; i++) total += dist(pts[i], pts[i + 1]);
  return total;
}

/** Point at distance `d` along a polyline, clamped to its ends. */
export function pointAlong(pts: readonly Vec[], d: number): Vec {
  if (d <= 0) return { ...pts[0] };
  let remaining = d;
  for (let i = 0; i < pts.length - 1; i++) {
    const seg = dist(pts[i], pts[i + 1]);
    if (remaining <= seg) return lerp(pts[i], pts[i + 1], seg > 0 ? remaining / seg : 0);
    remaining -= seg;
  }
  return { ...pts[pts.length - 1] };
}

export function polygonCentroid(poly: readonly Vec[]): Vec {
  let x = 0;
  let y = 0;
  for (const p of poly) {
    x += p.x;
    y += p.y;
  }
  return { x: x / poly.length, y: y / poly.length };
}

export function polygonBounds(poly: readonly Vec[]): { minX: number; minY: number; maxX: number; maxY: number } {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const p of poly) {
    minX = Math.min(minX, p.x);
    minY = Math.min(minY, p.y);
    maxX = Math.max(maxX, p.x);
    maxY = Math.max(maxY, p.y);
  }
  return { minX, minY, maxX, maxY };
}

export function distanceToPolygonEdge(p: Vec, poly: readonly Vec[]): number {
  let best = Infinity;
  for (let i = 0; i < poly.length; i++) {
    const q = closestPointOnSegment(p, poly[i], poly[(i + 1) % poly.length]);
    best = Math.min(best, dist(p, q));
  }
  return best;
}

/**
 * A polyline with each inside corner replaced by a short arc, so something following it
 * turns through the bend instead of snapping round it. The arc never strays further from
 * the corner than `radius`, which keeps the line inside the corridor the corner sits in.
 */
export function roundCorners(points: readonly Vec[], radius: number, steps = 5): Vec[] {
  if (points.length < 3) return points.map((p) => ({ ...p }));
  const out: Vec[] = [{ ...points[0] }];
  for (let i = 1; i < points.length - 1; i++) {
    const prev = points[i - 1];
    const corner = points[i];
    const next = points[i + 1];
    const before = dist(prev, corner);
    const after = dist(corner, next);
    const r = Math.min(radius, before * 0.45, after * 0.45);
    if (r < 1) {
      out.push({ ...corner });
      continue;
    }
    const a = lerp(corner, prev, r / before);
    const b = lerp(corner, next, r / after);
    for (let k = 0; k <= steps; k++) {
      const t = k / steps;
      const u = 1 - t;
      out.push({ x: u * u * a.x + 2 * u * t * corner.x + t * t * b.x, y: u * u * a.y + 2 * u * t * corner.y + t * t * b.y });
    }
  }
  out.push({ ...points[points.length - 1] });
  return out;
}

export function smoothstep(a: number, b: number, v: number): number {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
}

export function rotate(a: Vec, radians: number): Vec {
  const c = Math.cos(radians);
  const s = Math.sin(radians);
  return { x: a.x * c - a.y * s, y: a.x * s + a.y * c };
}

/** A polyline shifted sideways by `offset` world units. */
export function offsetPath(points: readonly Vec[], offset: number): Vec[] {
  return points.map((p, i) => {
    const a = points[Math.max(0, i - 1)];
    const b = points[Math.min(points.length - 1, i + 1)];
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.hypot(dx, dy) || 1;
    return { x: p.x - (dy / len) * offset, y: p.y + (dx / len) * offset };
  });
}

/** Points every `spacing` units along a polyline, with the local direction. */
export function samplePath(points: readonly Vec[], spacing: number, start = 0): { pos: Vec; dir: Vec }[] {
  const out: { pos: Vec; dir: Vec }[] = [];
  let carry = start;
  for (let i = 0; i < points.length - 1; i++) {
    const a = points[i];
    const b = points[i + 1];
    const len = Math.hypot(b.x - a.x, b.y - a.y);
    if (len < 1e-6) continue;
    const dir = { x: (b.x - a.x) / len, y: (b.y - a.y) / len };
    while (carry <= len) {
      out.push({ pos: { x: a.x + dir.x * carry, y: a.y + dir.y * carry }, dir });
      carry += spacing;
    }
    carry -= len;
  }
  return out;
}

/** `value` moved toward `target` by at most `step`, and left on it once there: it never steps past or back off it. */
export function approach(value: number, target: number, step: number): number {
  const gap = target - value;
  return Math.abs(gap) <= step ? target : value + Math.sign(gap) * step;
}
