// The one batched mesh every solid on the mountain goes into: buildings, lift terminals and towers, cables and
// boulders. Flat-shaded triangles, ten floats a vertex. The mesh is written in two parts so a view can leave the
// small work out: shells first (walls, roofs, lit doors and windows), then the fine work of each structure
// (trim, frames, brackets, fittings) as a run of its own with the place it belongs to.
//
// Pure numbers: no Phaser, no DOM, no WebGL.

export type Point = [number, number, number]; // x, y, height
export type RGB = readonly [number, number, number];

/** Floats per vertex: position, face normal (east, up, south), sRGB albedo, emissive. */
export const VERTEX_FLOATS = 10;

export interface CameraSolid { x0: number; x1: number; y0: number; y1: number; lo: number; hi: number }

/** The fine work of one structure: a run of vertices after the shells, drawn from within `reach` of it. */
export interface StructureDetail { id: string; first: number; count: number; x: number; y: number; reach: number }

export class SolidMesh {
  readonly cameraSolids: CameraSolid[] = [];
  readonly details: StructureDetail[] = [];
  private readonly shell: number[] = [];
  private readonly fine: number[] = [];
  private into: number[] = this.shell;

  /** Vertices written so far to the part being written. */
  get mark(): number {
    return this.into.length;
  }

  /** Everything `build` adds is fine work: left out of the picture from far away. */
  detail(build: () => void): void {
    const was = this.into;
    this.into = this.fine;
    build();
    this.into = was;
  }

  /** One structure. The fine work added while it is built is filed under where it stands. */
  structure(id: string, x: number, y: number, reach: number, build: () => void): void {
    const start = this.fine.length;
    build();
    const count = (this.fine.length - start) / VERTEX_FLOATS;
    if (count > 0) this.details.push({ id, first: start / VERTEX_FLOATS, count, x, y, reach });
  }

  /** A flat polygon, fanned from its first corner. The normal is the first corner's turn, or faces `out` when given. */
  face(points: readonly Point[], color: RGB, glow = 0, out?: Point): void {
    const [a, b, c] = points;
    const bx = b[0] - a[0], by = b[1] - a[1], bz = b[2] - a[2];
    const cx = c[0] - a[0], cy = c[1] - a[1], cz = c[2] - a[2];
    let east = by * cz - bz * cy, up = bx * cy - by * cx, south = bz * cx - bx * cz;
    const length = Math.hypot(east, up, south);
    if (length < 1e-5) return;
    if (out && east * out[0] + south * out[1] + up * out[2] < 0) {
      east = -east;
      up = -up;
      south = -south;
    }
    const normal = [east / length, up / length, south / length];
    for (let i = 1; i < points.length - 1; i++) {
      for (const p of [a, points[i], points[i + 1]]) this.into.push(p[0], p[1], p[2], normal[0], normal[1], normal[2], color[0], color[1], color[2], glow);
    }
  }

  /** Four walls and a lid. `solid` also stops the follow camera. */
  box(x: number, y: number, w: number, d: number, lo: number, hi: number, color: RGB, glow = 0, solid = true): void {
    const a = x - w / 2, b = x + w / 2, c = y - d / 2, e = y + d / 2;
    if (solid) this.cameraSolids.push({ x0: a, x1: b, y0: c, y1: e, lo, hi });
    this.face([[a, c, hi], [b, c, hi], [b, e, hi], [a, e, hi]], color, glow);
    this.walls(a, b, c, e, lo, hi, color, glow);
  }

  /** The four walls of a box, with no lid. `hidden` leaves out the one that is against something. */
  walls(a: number, b: number, c: number, e: number, lo: number, hi: number, color: RGB, glow = 0, hidden?: 'north' | 'south' | 'east' | 'west'): void {
    if (hidden !== 'south') this.face([[b, e, lo], [a, e, lo], [a, e, hi], [b, e, hi]], color, glow);
    if (hidden !== 'north') this.face([[a, c, lo], [b, c, lo], [b, c, hi], [a, c, hi]], color, glow);
    if (hidden !== 'east') this.face([[b, c, lo], [b, e, lo], [b, e, hi], [b, c, hi]], color, glow);
    if (hidden !== 'west') this.face([[a, e, lo], [a, c, lo], [a, c, hi], [a, e, hi]], color, glow);
  }

  /** A square bar between two points. */
  beam(a: Point, b: Point, width: number, color: RGB, glow = 0): void {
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
      this.face([lo[i], lo[j], hi[j], hi[i]], color, glow);
    }
    this.face(hi, color, glow);
    this.face([...lo].reverse(), color, glow);
  }

  /** Triangles made elsewhere in this layout, added to the part being written as they are. */
  append(vertices: ArrayLike<number>): void {
    for (let i = 0; i < vertices.length; i++) this.into.push(vertices[i]);
  }

  /** Stops the follow camera without drawing anything. */
  solid(x0: number, x1: number, y0: number, y1: number, lo: number, hi: number): void {
    this.cameraSolids.push({ x0, x1, y0, y1, lo, hi });
  }

  /** A camera solid round everything written to the current part since `start`. */
  solidSince(start: number): void {
    if (start === this.into.length) return;
    const b = { x0: Infinity, x1: -Infinity, y0: Infinity, y1: -Infinity, lo: Infinity, hi: -Infinity };
    for (let i = start; i < this.into.length; i += VERTEX_FLOATS) {
      b.x0 = Math.min(b.x0, this.into[i]); b.x1 = Math.max(b.x1, this.into[i]);
      b.y0 = Math.min(b.y0, this.into[i + 1]); b.y1 = Math.max(b.y1, this.into[i + 1]);
      b.lo = Math.min(b.lo, this.into[i + 2]); b.hi = Math.max(b.hi, this.into[i + 2]);
    }
    this.cameraSolids.push(b);
  }

  /** The finished buffer: shells, then fine work, with each run of fine work re-based on the whole. */
  finish(): { vertices: Float32Array; shellVertices: number; details: StructureDetail[] } {
    const shellVertices = this.shell.length / VERTEX_FLOATS;
    const vertices = new Float32Array(this.shell.length + this.fine.length);
    vertices.set(this.shell);
    vertices.set(this.fine, this.shell.length);
    return { vertices, shellVertices, details: this.details.map((d) => ({ ...d, first: d.first + shellVertices })) };
  }
}
