// The people of the mountain as solid figures for the follow camera: the Lead, Tomas and the guests, built from the
// same rig, garments and colours their painted figures are (characters/rider-art.ts), as lit triangles. Like Moxie
// (dog.ts) they are rebuilt each frame from the pose they are in, so they turn in the light, are seen from wherever
// the camera stands, and move through a pose rather than stepping between painted frames.
// Pure numbers: no Phaser, no DOM, no WebGL.

import { solidRider, type RiderFit, type RiderLook, type RiderPoint, type RiderPose, type SolidSink } from '../characters/rider-art';

/** Position, normal and colour: nine floats a vertex, the same layout as the dog's. */
export const FIGURE_VERTEX = 9;
/** Room for a dozen figures with all their trim. */
export const FIGURE_MAX_VERTICES = 96000;

/** A rider as the scene last posed them: what `solidRider` needs to build the same figure. */
export interface RiderShape {
  look: RiderLook;
  gear: 'foot' | 'ski' | 'board';
  /** The angle the figure was posed at: in the follow camera, an angle on the screen (see `ChaseRig.screenAngle`). */
  angle: number;
  pose: RiderPose;
  /** 0..1 through the pose's cycle. */
  phase: number;
  lean: number;
  fit?: RiderFit;
}

type RGB = readonly [number, number, number];
const colours = new Map<string, RGB>();
function rgb(color: string): RGB {
  let c = colours.get(color);
  if (c) return c;
  if (color.startsWith('#')) {
    const n = Number.parseInt(color.slice(1), 16);
    c = [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  } else {
    const m = color.match(/-?\d+(\.\d+)?/g) ?? ['0', '0', '0'];
    c = [Number(m[0]) / 255, Number(m[1]) / 255, Number(m[2]) / 255];
  }
  colours.set(color, c);
  return c;
}

export class FigureBatch implements SolidSink {
  readonly data = new Float32Array(FIGURE_MAX_VERTICES * FIGURE_VERTEX);
  /** Vertices written since `begin`, and how many figures they are. */
  count = 0;
  figures = 0;
  /** The point of the map every vertex is measured from, so the numbers stay small. */
  readonly base = { x: 0, y: 0, z: 0 };
  buildMs = 0;
  private ox = 0;
  private oy = 0;
  private oz = 0;
  private size = 1;
  private cos = 1;
  private sin = 0;

  begin(x: number, y: number, z: number): void {
    this.base.x = x; this.base.y = y; this.base.z = z;
    this.count = this.figures = 0;
    this.buildMs = 0;
  }

  /**
   * One figure standing at (x, y, z) on the map. `size` is world units to one unit of the art, and `turn` is how far
   * round the art's own axes are from the map's: the follow camera poses its figures by their angle on the screen.
   * `trim` off builds the plain garments without their stitching and patches, for a figure a long way off. False when
   * there is no room left for another.
   */
  add(shape: RiderShape, x: number, y: number, z: number, size: number, turn: number, trim = true): boolean {
    if (this.count > FIGURE_MAX_VERTICES - 9000) return false;
    const started = performance.now();
    this.ox = x - this.base.x; this.oy = y - this.base.y; this.oz = z - this.base.z;
    this.size = size;
    this.cos = Math.cos(turn);
    this.sin = Math.sin(turn);
    solidRider(this, shape.look, shape.gear, shape.angle, shape.pose, shape.phase, shape.lean, shape.fit, trim);
    this.figures++;
    this.buildMs += performance.now() - started;
    return true;
  }

  tri(a: RiderPoint, b: RiderPoint, c: RiderPoint, na: RiderPoint, nb: RiderPoint, nc: RiderPoint, color: string): void {
    if (this.count + 3 > FIGURE_MAX_VERTICES) return;
    const paint = rgb(color);
    this.vertex(a, na, paint);
    this.vertex(b, nb, paint);
    this.vertex(c, nc, paint);
  }

  private vertex(p: RiderPoint, n: RiderPoint, paint: RGB): void {
    const d = this.data;
    const at = this.count * FIGURE_VERTEX;
    const c = this.cos;
    const s = this.sin;
    d[at] = this.ox + (p.x * c - p.y * s) * this.size;
    d[at + 1] = this.oy + (p.x * s + p.y * c) * this.size;
    d[at + 2] = this.oz + p.z * this.size;
    d[at + 3] = n.x * c - n.y * s;
    d[at + 4] = n.x * s + n.y * c;
    d[at + 5] = n.z;
    d[at + 6] = paint[0]; d[at + 7] = paint[1]; d[at + 8] = paint[2];
    this.count++;
  }
}
