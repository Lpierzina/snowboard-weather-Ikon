import { hash2 } from '../../sim/relief';
import { BUILDINGS, LANDMARKS } from '../../sim/resort';
import type { Prop } from '../../sim/scenery';
import type { Heightfield } from './heightfield';
import { CABLE_OFFSET, liftModel } from './lift-model';

type Point = [number, number, number]; // x, y, height
type RGB = [number, number, number];
const TIMBER: RGB = [0.45, 0.27, 0.16];
const SIDING: RGB = [0.63, 0.40, 0.22];
const TRIM: RGB = [0.25, 0.19, 0.16];
const STONE: RGB = [0.36, 0.37, 0.38];
const METAL: RGB = [0.27, 0.32, 0.35];
const SNOW: RGB = [0.88, 0.93, 0.97];
const FASCIA: RGB = [0.30, 0.37, 0.42];
const GLASS: RGB = [0.95, 0.69, 0.34];
const STEEL: RGB = [0.45, 0.51, 0.54];
const AMBER: RGB = [0.95, 0.53, 0.15];
const TEAL: RGB = [0.12, 0.62, 0.54];

export interface StructureShadow { x: number; y: number; half: number; height: number }
export interface CameraSolid { x0: number; x1: number; y0: number; y1: number; lo: number; hi: number }
export interface Structures {
  /** Position, face normal (east, up, south), sRGB albedo, emissive. */
  vertices: Float32Array;
  shadows: StructureShadow[];
  cameraSolids: CameraSolid[];
  lift: ReturnType<typeof liftModel>;
}

export function buildStructures(field: Heightfield, props: readonly Prop[]): Structures {
  const vertices: number[] = [];
  const shadows: StructureShadow[] = [];
  const cameraSolids: CameraSolid[] = [];
  const recordSolid = (start: number): void => {
    if (start === vertices.length) return;
    const b = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, lo: Infinity, hi: -Infinity };
    for (let i = start; i < vertices.length; i += 10) {
      b.x0 = Math.min(b.x0, vertices[i]); b.x1 = Math.max(b.x1, vertices[i]);
      b.y0 = Math.min(b.y0, vertices[i + 1]); b.y1 = Math.max(b.y1, vertices[i + 1]);
      b.lo = Math.min(b.lo, vertices[i + 2]); b.hi = Math.max(b.hi, vertices[i + 2]);
    }
    cameraSolids.push(b);
  };
  const faces = (points: readonly Point[], color: RGB, glow = 0): void => {
    const [a, b, c] = points;
    const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
    const cx = c[0] - a[0], cy = c[1] - a[1], cz = c[2] - a[2];
    const east = by * cz - bz * cy, up = bx * cy - by * cx, south = bz * cx - bx * cz;
    const length = Math.hypot(east, up, south);
    if (length < 1e-5) return;
    const normal = [east / length, up / length, south / length];
    for (let i = 1; i < points.length - 1; i++) {
      for (const p of [a, points[i], points[i + 1]]) vertices.push(...p, ...normal, ...color, glow);
    }
  };
  const box = (x: number, y: number, w: number, d: number, lo: number, hi: number, color: RGB, glow = 0): void => {
    const a = x - w / 2, b = x + w / 2, c = y - d / 2, e = y + d / 2;
    cameraSolids.push({ x0: a, x1: b, y0: c, y1: e, lo, hi });
    faces([[a, c, hi], [b, c, hi], [b, e, hi], [a, e, hi]], color, glow);
    faces([[b, e, lo], [a, e, lo], [a, e, hi], [b, e, hi]], color, glow);
    faces([[a, c, lo], [b, c, lo], [b, c, hi], [a, c, hi]], color, glow);
    faces([[b, c, lo], [b, e, lo], [b, e, hi], [b, c, hi]], color, glow);
    faces([[a, e, lo], [a, c, lo], [a, c, hi], [a, e, hi]], color, glow);
  };
  const beam = (a: Point, b: Point, width: number, color: RGB): void => {
    const dx = b[0] - a[0], dy = b[1] - a[1], dz = b[2] - a[2];
    const along = Math.hypot(dx, dy, dz);
    if (!along) return;
    const flat = Math.hypot(dx, dy);
    const u: Point = flat > 1e-5 ? [-dy / flat, dx / flat, 0] : [1, 0, 0];
    const v: Point = [(dy * u[2] - dz * u[1]) / along, (dz * u[0] - dx * u[2]) / along, (dx * u[1] - dy * u[0]) / along];
    const ring = (p: Point): Point[] => [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([j, k]) => [
      p[0] + width / 2 * (j * u[0] + k * v[0]), p[1] + width / 2 * (j * u[1] + k * v[1]), p[2] + width / 2 * (j * u[2] + k * v[2]),
    ]);
    const lo = ring(a), hi = ring(b);
    for (let i = 0; i < 4; i++) {
      const j = (i + 1) % 4;
      faces([lo[i], lo[j], hi[j], hi[i]], color);
    }
    faces(hi, color);
    faces([...lo].reverse(), color);
  };
  const grade = (x: number, y: number, w: number, d: number): [number, number] => {
    const corners = [-1, 1].flatMap((a) => [-1, 1].map((b) => field.sample(x + a * w / 2, y + b * d / 2)));
    corners.push(field.sample(x, y));
    return [Math.min(...corners) - 13, Math.max(...corners) + 2];
  };
  const cabin = (x: number, y: number, w: number, d: number, wall: number, rise: number, siding: RGB, panes: number, aid = false): void => {
    const [below, floor] = grade(x, y, w, d);
    const eave = floor + wall;
    const peak = eave + rise;
    box(x, y, w, d, below, floor + 5, STONE);
    box(x, y, w, d, floor, eave, siding);
    const l = x - w / 2 - 7, r = x + w / 2 + 7, n = y - d / 2 - 8, s = y + d / 2 + 8;
    cameraSolids.push({ x0: l, x1: r, y0: n, y1: s, lo: eave, hi: peak });
    faces([[x + w / 2, y + d / 2, eave], [x - w / 2, y + d / 2, eave], [x, y + d / 2, peak]], siding);
    faces([[x - w / 2, y - d / 2, eave], [x + w / 2, y - d / 2, eave], [x, y - d / 2, peak]], TIMBER);
    faces([[l, s, eave], [l, n, eave], [x, n, peak], [x, s, peak]], SNOW);
    faces([[x, s, peak], [x, n, peak], [r, n, eave], [r, s, eave]], SNOW);
    for (const edge of [n, s]) {
      beam([l, edge, eave - 1], [x, edge, peak], 4.5, FASCIA);
      beam([x, edge, peak], [r, edge, eave - 1], 4.5, FASCIA);
    }
    const south = y + d / 2;
    for (let i = 0; i < panes; i++) {
      const gx = x - w * 0.43 + (i + 0.5) * w * 0.86 / panes;
      const width = Math.min(20, w / (panes * 1.8));
      const bottom = floor + wall * 0.32;
      const top = floor + wall * 0.75;
      box(gx, south + 0.5, width + 5, 3, bottom - 2, top + 2, TRIM);
      box(gx, south + 2.4, width, 1.5, bottom, top, aid ? TEAL : GLASS, aid ? 0.15 : 0.80);
      box(gx, south + 3.5, 1.8, 1, bottom, top, TRIM);
    }
    for (const corner of [-1, 1]) box(x + corner * (w / 2 - 2), south + 1.2, 5, 5, floor, eave, TRIM);
    box(x + w * 0.22, y - d * 0.15, w > 180 ? 17 : 10, 12, eave + rise * 0.45, peak + 7, STONE);
    if (aid) {
      box(x, south + 1.5, 23, 3, eave + 4, eave + 26, SNOW);
      box(x, south + 3.3, 5, 1, eave + 7, eave + 23, TEAL, 0.25);
      box(x, south + 4.2, 17, 1, eave + 12.5, eave + 17.5, TEAL, 0.25);
    }
  };
  for (const { id, width, height } of BUILDINGS) {
    const { x, y } = LANDMARKS[id].pos;
    if (id === 'base-lodge') {
      // Low wings and a taller central lodge share a stone podium.
      cabin(x - width * 0.24, y - 11, width * 0.49, height * 0.83, 37, 29, TIMBER, 6);
      cabin(x + width * 0.24, y - 11, width * 0.49, height * 0.83, 37, 29, TIMBER, 6);
      cabin(x, y + 20, width * 0.37, height * 0.90, 56, 49, SIDING, 5);
      shadows.push({ x, y, half: width * 0.40, height: 101 });
    } else if (id === 'ridge-cannon') {
      const [below, floor] = grade(x, y, 56, 44);
      box(x, y, 60, 47, below, floor + 10, STONE);
      box(x, y, 36, 30, floor + 9, floor + 26, FASCIA);
      beam([x - 11, y + 2, floor + 27], [x + 25, y - 16, floor + 48], 16, METAL);
      beam([x + 22, y - 15, floor + 46], [x + 27, y - 17, floor + 49], 19, STEEL);
      shadows.push({ x, y, half: 22, height: 42 });
    } else {
      const cache = id === 'timberline-cache';
      const aid = id === 'aid-station';
      cabin(x, y, width * 0.94, height * 0.92, cache ? 42 : 33, cache ? 28 : 33, cache ? STONE : SIDING, aid ? 3 : 2, aid);
      shadows.push({ x, y, half: width * 0.37, height: 65 });
    }
  }

  const lift = liftModel(field);
  for (const [i, { x, y, h, head }] of lift.supports.entries()) {
    if (i === 0 || i === lift.supports.length - 1) {
      const summit = i !== 0;
      const w = summit ? 130 : 104, d = summit ? 112 : 93;
      const [below, floor] = grade(x, y, w, d);
      box(x, y, w, d, below, floor + 5, STONE);
      for (const dx of [-1, 1]) for (const dy of [-1, 1]) box(x + dx * (w * 0.39), y + dy * (d * 0.39), 11, 12, below, h + head + 14, METAL);
      box(x, y, w + 10, d + 10, h + head + 7, h + head + 26, FASCIA);
      box(x, y, w + 11, d + 11, h + head + 25, h + head + 30, SNOW);
      box(x, y - d * 0.25, w * 0.55, d * 0.35, floor, h + head + 1, SIDING);
      box(x, y + d / 2 + 5.5, w * 0.45, 2, h + head + 11, h + head + 20, AMBER, 0.56);
      shadows.push({ x, y, half: w * 0.44, height: head + 30 });
    } else {
      const [below, floor] = grade(x, y, 23, 23);
      box(x, y, 25, 24, below, floor + 5, STONE);
      box(x, y, 10, 11, below, h + head - 6, i === 3 ? AMBER : STEEL);
      box(x, y, 64, 10, h + head - 9, h + head - 3, METAL);
      beam([x - 22, y, h + head - 6], [x, y, h + head - 30], 4, STEEL);
      beam([x + 22, y, h + head - 6], [x, y, h + head - 30], 4, STEEL);
      for (const side of [-1, 1]) box(x + side * CABLE_OFFSET, y, 12, 17, h + head - 4, h + head + 2, FASCIA);
      shadows.push({ x, y, half: 8, height: head });
    }
  }
  for (const side of [-1, 1]) for (let i = 1; i < lift.supports.length; i++) {
    const north = lift.supports[i].y, south = lift.supports[i - 1].y;
    let up = lift.cable(south, side);
    for (let k = 1; k <= 10; k++) {
      const down = lift.cable(south + (north - south) * k / 10, side);
      beam(up, down, 2.4, METAL);
      up = down;
    }
  }
  // Existing boulder sites retain their exact collision centres. The visual-only mesh
  // is sunk into its footing and has irregular facets and a comparatively flat snow cap.
  for (const prop of props) {
    if (prop.kind !== 'rock') continue;
    const start = vertices.length;
    const { x, y } = prop.pos;
    const seed = Math.round(x * 13 + y * 7);
    const w = 19 + hash2(seed, 13) * 13;
    const h = (12 + hash2(seed, 31) * 17) * prop.scale;
    const floor = field.sample(x, y) - 3;
    const angle = hash2(seed, 44) * Math.PI * 2;
    const ring = Array.from({ length: 6 }, (_, i) => {
      const a = i * Math.PI / 3 + angle;
      const size = w * prop.scale * (0.77 + hash2(seed, i) * 0.42);
      return [Math.cos(a) * size, Math.sin(a) * size * 0.72] as const;
    });
    const lo: Point[] = ring.map(([dx, dy]) => [x + dx, y + dy, field.sample(x + dx, y + dy) - 8]);
    const mid: Point[] = ring.map(([dx, dy], i) => [x + dx * 0.79, y + dy * 0.81, floor + h * (0.38 + hash2(seed, 15 + i) * 0.35)]);
    const cap: Point[] = ring.map(([dx, dy], i) => [x + dx * 0.39 - 2, y + dy * 0.49, floor + h * (0.81 + hash2(seed, 65 + i) * 0.13)]);
    faces(cap, SNOW);
    for (let i = 0; i < ring.length; i++) {
      const j = (i + 1) % ring.length;
      const tone = 0.30 + hash2(seed, 80 + i) * 0.16;
      faces([lo[i], lo[j], mid[j], mid[i]], [tone, tone * 0.94, tone * 0.88]);
      faces([mid[i], mid[j], cap[j], cap[i]], i % 3 === prop.variant ? SNOW : [tone, tone * 0.95, tone * 0.91]);
    }
    shadows.push({ x, y, half: w * 0.72, height: h });
    recordSolid(start);
  }
  return { vertices: new Float32Array(vertices), shadows, cameraSolids, lift };
}
