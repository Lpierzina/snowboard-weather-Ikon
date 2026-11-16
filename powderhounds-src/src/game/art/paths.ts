import type { Vec } from '../../sim/geometry';

/** Chaikin corner cutting. Endpoints stay put, so smoothed trails still meet at their nodes. */
export function smoothPath(points: readonly Vec[], iterations = 2): Vec[] {
  let pts: Vec[] = points.map((p) => ({ ...p }));
  for (let k = 0; k < iterations; k++) {
    if (pts.length < 3) return pts;
    const next: Vec[] = [pts[0]];
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i];
      const b = pts[i + 1];
      if (i > 0) next.push({ x: a.x * 0.75 + b.x * 0.25, y: a.y * 0.75 + b.y * 0.25 });
      if (i < pts.length - 2) next.push({ x: a.x * 0.25 + b.x * 0.75, y: a.y * 0.25 + b.y * 0.75 });
    }
    next.push(pts[pts.length - 1]);
    pts = next;
  }
  return pts;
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

/** Closed-polygon perimeter as a polyline that returns to its start. */
export function closed(points: readonly Vec[]): Vec[] {
  return [...points, points[0]];
}

/** Segments of parallel hatch lines clipped to a polygon, for pattern fills that do not rely on colour. */
export function hatchPolygon(polygon: readonly Vec[], spacing: number, angle: number): [Vec, Vec][] {
  const cos = Math.cos(-angle);
  const sin = Math.sin(-angle);
  const rot = polygon.map((p) => ({ x: p.x * cos - p.y * sin, y: p.x * sin + p.y * cos }));
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of rot) {
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const back = (p: Vec): Vec => ({ x: p.x * cos + p.y * sin, y: -p.x * sin + p.y * cos });
  const out: [Vec, Vec][] = [];
  for (let y = Math.ceil(minY / spacing) * spacing + spacing * 0.5; y < maxY; y += spacing) {
    const xs: number[] = [];
    for (let i = 0; i < rot.length; i++) {
      const a = rot[i];
      const b = rot[(i + 1) % rot.length];
      if ((a.y <= y && b.y > y) || (b.y <= y && a.y > y)) xs.push(a.x + ((y - a.y) / (b.y - a.y)) * (b.x - a.x));
    }
    xs.sort((p, q) => p - q);
    for (let i = 0; i + 1 < xs.length; i += 2) out.push([back({ x: xs[i], y }), back({ x: xs[i + 1], y })]);
  }
  return out;
}
