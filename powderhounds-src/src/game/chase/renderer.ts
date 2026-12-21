// Draws the mountain from behind Moxie, on a canvas of its own under the game's. One perspective camera, one
// depth buffer: the ground, the trees, the buildings, the dog and every figure the scene has out are all placed
// by their world position and hidden by whatever stands in front of them.

import type { Heightfield, Shading, Sun } from '../terrain3d/heightfield';
import type { SpriteSheet } from '../terrain3d/sprites';
import type { Standing } from '../terrain3d/standing';
import type { Structures } from '../terrain3d/structures';
import { DOG_VERTEX, type DogMesh } from './dog';
import type { GroundOverlay } from './overlay';
import type { ChaseRig, HeightAt } from './rig';
import { DOG_FRAG, DOG_VERT, GRID_VERT, GROUND_FRAG, PATCH_VERT, SKY_FRAG, SKY_VERT, SLED_FRAG, SLED_VERT, SNOW_FRAG, SNOW_VERT, SOLID_FRAG, SOLID_VERT, SPRITE_FRAG, SPRITE_VERT, TREE3D_FRAG, TREE3D_VERT, TREE_FRAG, TREE_VERT } from './shaders';
import { TREE_VERTEX, buildTreeMesh, treeTurn } from './tree-mesh';
import { SLED_MAX_VERTICES, SLED_VERTEX, type SnowmobilePose } from './snowmobile';
import { FX, FX_SHEET, fxPixels } from './snowmobile-effects';
import { MAX_SLEDS, SnowmobileVisuals } from './snowmobile-visuals';
import { MACHINE_SLOTS, MACHINE_VERTICES, MAX_AIRCRAFT, MAX_RESCUE_SLEDS, MAX_SNOWCATS, MachineVisuals } from './machine-visuals';
import type { AircraftPose } from './aircraft';
import type { SolidMachine } from './machine-mesh';
import type { SnowcatPose } from './snowcat';
import type { RescueSledPose } from './rescue-sled';
import { FIGURE_MAX_VERTICES, FIGURE_VERTEX, type FigureBatch } from './rider-mesh';
import { lightTerms, type Daylight, type LightTerms } from './daylight';

export type ChaseDetail = 'high' | 'low';

/**
 * Trees are solid within `reach` of the camera's subject (less on the low setting and on a software renderer) and
 * cutouts beyond; the list of solid ones is found afresh each time the subject has moved most of `slack`, and no
 * kind of tree is drawn more than `most` times.
 */
export const SOLID_TREES = { reach: 620, low: 380, software: 300, slack: 110, most: 900 } as const;
/** Floats a solid tree is placed by: east, south, ground, scale, turn, shade. */
const TREE_PLACE = 7;
const TREE_CELL = 256;
const treeCell = (x: number, y: number): number => Math.floor(x / TREE_CELL) * 8192 + Math.floor(y / TREE_CELL);

export interface ChaseAssets {
  field: Heightfield;
  shading: Shading;
  sun: Sun;
  standing: readonly Standing[];
  sheet: SpriteSheet;
  structures: Structures;
  /** The painted runs, roads and pads, and the world rectangle the picture covers. */
  decal: HTMLCanvasElement;
  drape: { x: number; y: number; w: number; h: number };
  world: { width: number; height: number };
  /** The rules' own height under any point. */
  ground: HeightAt;
}

export interface ChaseFrame {
  rig: ChaseRig;
  time: number;
  /** 0 clear, 1 the worst of the storm; how far the eye carries, 0..1; cloud, 0..1. */
  storm: number;
  visibility: number;
  cloud: number;
  dawn?: number;
  /** The time of day: morning light or a clear midday (see daylight.ts). Left out, the plain day. */
  light?: Daylight;
  /** A lamp in the dark: the point on the ground its pool is centred on, how wide the pool is there, how bright, and how far from the eye it lights. */
  lamp?: { x: number; y: number; h: number; radius: number; strength: number; reach: number } | null;
  /** A flashing light on the ground (a buried car's hazard lights): where, how wide its glow is there, and how bright this frame. */
  beacon?: { x: number; y: number; h: number; radius: number; strength: number } | null;
  /** How much further than usual the eye carries on this frame: 1, or more for a wide shot of a whole mountain. */
  haze?: number;
  /** Flakes to draw, and how far the air has carried them since the last frame: east, south, up. */
  flakes: number;
  /** How big a flake is against the usual: 1, or more in the thick of a blizzard. Left out, 1. */
  flakeSize?: number;
  drift: { x: number; y: number; z: number };
  /** Where the camera's subject stands. `through` when its camera looks through standing trees, as Moxie's does: a tree at her back thins in front of her. */
  subject: { x: number; y: number; h: number; through?: boolean };
  dog: { x: number; y: number; ground: number; heading: number; shadow: number; mesh: DogMesh | null };
  /** The people near the camera, built solid (see rider-mesh.ts). Left out or empty, everyone is a painted figure. */
  figures?: FigureBatch | null;
  scent: { x: number; y: number; strength: number };
  dig: { x: number; y: number; progress: number };
  overlay: GroundOverlay | null;
  /** Where the ground lattice is centred: a little ahead of her, where the camera looks. */
  patch: { x: number; y: number };
  /**
   * Snowmobiles to stand on the mountain as solid machines, with their drivers, their shadows and the snow they
   * throw. The scene leaves its own sprite of each out of the list, as it does Moxie's when she is solid. Up to
   * three are drawn; left out or empty, nothing changes.
   */
  vehicles?: readonly SnowmobilePose[];
  /** The snowcat drawn solid: its tub, cab, lamps and two belts. The scene leaves its sprite out of the mirrored ones. */
  snowcats?: readonly SnowcatPose[];
  /** The rescue sleds drawn solid, with whoever is packaged in them and what they are towed by. */
  rescueSleds?: readonly RescueSledPose[];
  /** The helicopter, in the air or on its skids. */
  aircraft?: readonly AircraftPose[];
  /** How dark the day is, 0 to 1: how strongly a machine's lamps show on the snow. Left out, as a clear day. */
  gloom?: number;
}

export interface ChaseStats {
  /** Milliseconds of this thread spent issuing the frame, and of the GPU drawing it where the browser will say. */
  drawMs: number;
  gpuMs: number | null;
  triangles: number;
  drawCalls: number;
  chunks: number;
  trees: number;
  /** Trees stood up solid this frame, of `trees`. */
  solidTrees: number;
  sprites: number;
  flakes: number;
  /** People built solid this frame, and the time of day the frame was lit for (morning and midday, each 0..1). */
  figures: number;
  morning: number;
  noon: number;
  /** How far into the night the light is, and how bright the lamp. */
  night: number;
  lamp: number;
  /** How bright the flashing light is this frame, and how wide on the screen, in pixels. */
  beacon: number;
  beaconWide: number;
  /** Where its middle is on the picture, as shares of its width and height from the top left. */
  beaconAt: [number, number];
  /** Height samples taken from the rules this frame for the ground round her, and the time they took. */
  samples: number;
  sampleMs: number;
  /** Drawing surface in device pixels, and the share of full resolution it is held at. */
  width: number;
  height: number;
  scale: number;
  frames: number;
}

/** Which of the scene's pictures a sprite is cut from. */
export const SHEET = { atlas: 0, characters: 1, plain: 2, fx: FX_SHEET } as const;
const QUAD = 22;
const SPRITE_VERTEX = 9;
const MAX_QUADS = 2600;
const CHUNK = 32;
const MAX_FLAKES = 3600;
const SNOW_BOX = [560, 560, 280] as const;

class Program {
  readonly program: WebGLProgram;
  private readonly uniforms = new Map<string, WebGLUniformLocation | null>();
  constructor(private readonly gl: WebGL2RenderingContext, vertex: string, fragment: string) {
    const compile = (type: number, source: string): WebGLShader => {
      const shader = gl.createShader(type) as WebGLShader;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`Follow camera shader: ${gl.getShaderInfoLog(shader)}`);
      return shader;
    };
    const program = gl.createProgram() as WebGLProgram;
    gl.attachShader(program, compile(gl.VERTEX_SHADER, vertex));
    gl.attachShader(program, compile(gl.FRAGMENT_SHADER, fragment));
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`Follow camera program: ${gl.getProgramInfoLog(program)}`);
    this.program = program;
  }
  u(name: string): WebGLUniformLocation | null {
    let at = this.uniforms.get(name);
    if (at === undefined) {
      at = this.gl.getUniformLocation(this.program, name);
      this.uniforms.set(name, at);
    }
    return at;
  }
}

/** A repeating picture of smooth noise: three independent fields, for snow drift, rock and cloud. */
function noiseTexture(size: number): Uint8Array {
  const out = new Uint8Array(size * size * 4);
  let seed = 0x2f6e2b1;
  const random = (): number => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
  for (let channel = 0; channel < 3; channel++) {
    const sum = new Float32Array(size * size);
    let weight = 0;
    for (const [cells, amount] of [[4, 0.5], [8, 0.3], [16, 0.2], [32, 0.13], [64, 0.08]] as const) {
      const grid = new Float32Array(cells * cells);
      for (let i = 0; i < grid.length; i++) grid[i] = random();
      weight += amount;
      for (let y = 0; y < size; y++) {
        const v = (y / size) * cells;
        const j = Math.floor(v);
        const fy = v - j;
        const sy = fy * fy * (3 - 2 * fy);
        for (let x = 0; x < size; x++) {
          const u = (x / size) * cells;
          const i = Math.floor(u);
          const fx = u - i;
          const sx = fx * fx * (3 - 2 * fx);
          const a = grid[(j % cells) * cells + (i % cells)];
          const b = grid[(j % cells) * cells + ((i + 1) % cells)];
          const c = grid[((j + 1) % cells) * cells + (i % cells)];
          const d = grid[((j + 1) % cells) * cells + ((i + 1) % cells)];
          sum[y * size + x] += (a + (b - a) * sx + (c - a + (a - b - c + d) * sx) * sy) * amount;
        }
      }
    }
    for (let i = 0; i < sum.length; i++) out[i * 4 + channel] = Math.max(0, Math.min(255, Math.round(((sum[i] / weight - 0.5) * 2.1 + 0.5) * 255)));
  }
  for (let i = 3; i < out.length; i += 4) out[i] = 255;
  return out;
}

/** The scene's sprites for one frame, as quads in the world: four corners, a cut of a picture, a tint. */
export class SpriteList {
  readonly quads = new Float32Array(MAX_QUADS * QUAD);
  count = 0;
  private right = [1, 0, 0];
  private up = [0, 0, 1];
  private eye = [0, 0, 0];
  private forward = [0, 1, 0];
  private origin = [0, 0, 0];
  private matrix: Float32Array | undefined;

  begin(rig: ChaseRig): void {
    this.count = 0;
    this.matrix = rig.matrix;
    // Figures stand upright; seen from high above they lean back to face the lens, as the field view draws them.
    const lean = Math.min(1, Math.max(0, (Math.asin(Math.min(1, Math.max(-1, -rig.forward[2]))) - 0.75) / 0.6));
    const steep = lean * lean * (3 - 2 * lean);
    const flat = Math.hypot(rig.right[0], rig.right[1]) || 1;
    this.right = [rig.right[0] / flat, rig.right[1] / flat, 0];
    const ux = rig.up[0] * steep;
    const uy = rig.up[1] * steep;
    const uz = 1 - steep + rig.up[2] * steep;
    const n = Math.hypot(ux, uy, uz) || 1;
    this.up = [ux / n, uy / n, uz / n];
    this.eye = [rig.eye[0], rig.eye[1], rig.eye[2]];
    this.forward = [rig.forward[0], rig.forward[1], rig.forward[2]];
    this.origin = [rig.origin[0], rig.origin[1], rig.origin[2]];
  }

  get billboardRight(): readonly number[] { return this.right; }
  get billboardUp(): readonly number[] { return this.up; }

  private depth(x: number, y: number, h: number): number {
    return (x - this.eye[0]) * this.forward[0] + (y - this.eye[1]) * this.forward[1] + (h - this.eye[2]) * this.forward[2];
  }

  private put(sheet: number, key: number, u0: number, v0: number, u1: number, v1: number, tint: number, alpha: number): Float32Array | null {
    if (this.count >= MAX_QUADS) return null;
    const q = this.quads;
    const at = this.count++ * QUAD;
    q[at + 12] = u0; q[at + 13] = v0; q[at + 14] = u1; q[at + 15] = v1;
    q[at + 16] = (((tint >> 16) & 255) / 255) * alpha;
    q[at + 17] = (((tint >> 8) & 255) / 255) * alpha;
    q[at + 18] = ((tint & 255) / 255) * alpha;
    q[at + 19] = alpha;
    q[at + 20] = sheet;
    q[at + 21] = key;
    return q;
  }

  /** Skip only quads entirely on the same outside of a clip plane, including their corners. */
  private cull(at: number): void {
    const m = this.matrix;
    if (!m) return;
    const q = this.quads;
    let shared = 31;
    for (let k = at; k < at + 12 && shared !== 0; k += 3) {
      const x = q[k], y = q[k + 1], z = q[k + 2];
      const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
      const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
      const w = m[3] * x + m[7] * y + m[11] * z + m[15];
      shared &= (cx < -w ? 1 : 0) | (cx > w ? 2 : 0) | (cy < -w ? 4 : 0) | (cy > w ? 8 : 0) | (w < 0 ? 16 : 0);
    }
    if (shared) this.count--;
  }

  /**
   * A sprite standing at a point of the world: `w` by `h` world units, held at (`ox`, `oy`) of itself, turned by
   * `rotation` in its own plane. `top` draws it over everything, for a marker that must not be lost behind a tree.
   */
  upright(sheet: number, x: number, y: number, height: number, w: number, h: number, ox: number, oy: number, u0: number, v0: number, u1: number, v1: number,
    rotation: number, tint: number, alpha: number, top: boolean, aside = 0): void {
    const depth = this.depth(x, y, height);
    if (depth < 2 || depth > 5200) return;
    const q = this.put(sheet, top ? -1e6 + depth : depth, u0, v0, u1, v1, tint, alpha);
    if (!q) return;
    const at = (this.count - 1) * QUAD;
    const c = Math.cos(rotation);
    const s = Math.sin(rotation);
    const r = this.right;
    const u = this.up;
    const ax = x + r[0] * aside - this.origin[0];
    const ay = y + r[1] * aside - this.origin[1];
    const az = height - this.origin[2];
    // Top left, top right, bottom right, bottom left, as the picture has them.
    for (let k = 0; k < 4; k++) {
      const lx = (k === 0 || k === 3 ? -ox : 1 - ox) * w;
      const ly = (k < 2 ? -oy : 1 - oy) * h;
      const px = lx * c - ly * s;
      const py = lx * s + ly * c;
      q[at + k * 3] = ax + r[0] * px - u[0] * py;
      q[at + k * 3 + 1] = ay + r[1] * px - u[1] * py;
      q[at + k * 3 + 2] = az + r[2] * px - u[2] * py;
    }
    this.cull(at);
  }

  /** A sprite lying on the snow: a shadow, a print, a pad. `ground` is the rules' height. */
  flat(sheet: number, x: number, y: number, w: number, h: number, ox: number, oy: number, u0: number, v0: number, u1: number, v1: number,
    rotation: number, tint: number, alpha: number, ground: HeightAt, lift = 0.35): void {
    const depth = this.depth(x, y, ground(x, y));
    if (depth < -80 || depth > 3200) return;
    const q = this.put(sheet, 1e6 + depth, u0, v0, u1, v1, tint, alpha);
    if (!q) return;
    const at = (this.count - 1) * QUAD;
    const c = Math.cos(rotation);
    const s = Math.sin(rotation);
    for (let k = 0; k < 4; k++) {
      const lx = (k === 0 || k === 3 ? -ox : 1 - ox) * w;
      const ly = (k < 2 ? -oy : 1 - oy) * h;
      const px = x + lx * c - ly * s;
      const py = y + lx * s + ly * c;
      q[at + k * 3] = px - this.origin[0];
      q[at + k * 3 + 1] = py - this.origin[1];
      q[at + k * 3 + 2] = ground(px, py) + lift - this.origin[2];
    }
    this.cull(at);
  }

  /**
   * A ski or a board off the snow: the same picture `flat` lays down, carried `height` above the rules' zero and
   * tipped `pitch` radians about its own middle, nose up positive. It is drawn among the standing things, just
   * behind whoever is on it, and no corner of it goes under the snow.
   */
  plank(sheet: number, x: number, y: number, height: number, w: number, h: number, ox: number, oy: number, u0: number, v0: number, u1: number, v1: number,
    rotation: number, pitch: number, tint: number, alpha: number, ground: HeightAt, lift = 0.35): void {
    const depth = this.depth(x, y, height);
    if (depth < -80 || depth > 3200) return;
    const q = this.put(sheet, depth + 0.6, u0, v0, u1, v1, tint, alpha);
    if (!q) return;
    const at = (this.count - 1) * QUAD;
    const c = Math.cos(rotation);
    const s = Math.sin(rotation);
    const run = Math.cos(pitch);
    const rise = Math.sin(pitch);
    for (let k = 0; k < 4; k++) {
      const lx = (k === 0 || k === 3 ? -ox : 1 - ox) * w;
      const ly = (k < 2 ? -oy : 1 - oy) * h;
      const px = x + lx * run * c - ly * s;
      const py = y + lx * run * s + ly * c;
      q[at + k * 3] = px - this.origin[0];
      q[at + k * 3 + 1] = py - this.origin[1];
      q[at + k * 3 + 2] = Math.max(ground(px, py) + lift, height + lx * rise) - this.origin[2];
    }
    this.cull(at);
  }

  /**
   * A piece of the snow's own surface between four points already on it: a length of pressed track, the hollow of
   * a landing. `corners` holds x, y and height for the top left, top right, bottom right and bottom left of the
   * picture, from `at`; nothing is asked of the ground.
   */
  patch(sheet: number, corners: ArrayLike<number>, at: number, u0: number, v0: number, u1: number, v1: number, tint: number, alpha: number): void {
    const depth = this.depth((corners[at] + corners[at + 6]) / 2, (corners[at + 1] + corners[at + 7]) / 2, (corners[at + 2] + corners[at + 8]) / 2);
    if (depth < -80 || depth > 3200) return;
    const q = this.put(sheet, 1e6 + depth, u0, v0, u1, v1, tint, alpha);
    if (!q) return;
    const to = (this.count - 1) * QUAD;
    const o = this.origin;
    for (let k = 0; k < 12; k++) q[to + k] = corners[at + k] - o[k % 3];
    this.cull(to);
  }

  /** A length of rope or tape between two points in the air, as wide on the screen as `width` world units. */
  ribbon(x0: number, y0: number, h0: number, x1: number, y1: number, h1: number, width: number, tint: number, alpha: number): void {
    const depth = this.depth((x0 + x1) / 2, (y0 + y1) / 2, (h0 + h1) / 2);
    if (depth < 2 || depth > 2600) return;
    const q = this.put(SHEET.plain, depth, 0, 0, 1, 1, tint, alpha);
    if (!q) return;
    const at = (this.count - 1) * QUAD;
    const half = width / 2;
    const o = this.origin;
    const corners = [x0, y0, h0 + half, x1, y1, h1 + half, x1, y1, h1 - half, x0, y0, h0 - half];
    for (let k = 0; k < 12; k++) q[at + k] = corners[k] - o[k % 3];
    this.cull(at);
  }
}

/** The shadows the ground shader takes: the snowmobiles', then the snowcat's, then the rescue sleds'. */
const SHADOW_POOLS = MAX_SLEDS + MAX_SNOWCATS + MAX_RESCUE_SLEDS + MAX_AIRCRAFT;

export class ChaseRenderer {
  readonly canvas: HTMLCanvasElement;
  readonly sprites = new SpriteList();
  /** The snowmobiles in the picture: what each is doing, and what drawing them costs. */
  readonly vehicles = new SnowmobileVisuals();
  /** The snowcat and the rescue sleds in the picture. `machines.snowcat(id)` is the cat as drawn: its eye, hitch and axes. */
  readonly machines = new MachineVisuals();
  readonly stats: ChaseStats = { drawMs: 0, gpuMs: null, triangles: 0, drawCalls: 0, chunks: 0, trees: 0, solidTrees: 0, sprites: 0, flakes: 0, figures: 0, morning: 0, noon: 0, night: 0, lamp: 0, beacon: 0, beaconWide: 0, beaconAt: [0, 0], samples: 0, sampleMs: 0, width: 0, height: 0, scale: 1, frames: 0 };
  lost = false;
  /** Share of full resolution the surface is drawn at; lowered while frames run long. */
  scale = 1;

  private readonly gl: WebGL2RenderingContext;
  private readonly grid: Program;
  private readonly patch: Program;
  private readonly solid: Program;
  private readonly dog: Program;
  private readonly sled: Program;
  private readonly tree: Program;
  private readonly sprite: Program;
  private readonly snow: Program;
  private readonly sky: Program;
  private readonly timer: { TIME_ELAPSED_EXT: number; GPU_DISJOINT_EXT: number } | null;
  private query: WebGLQuery | null = null;
  private pending: WebGLQuery | null = null;

  private gridVao!: WebGLVertexArrayObject;
  private gridIndex!: WebGLBuffer;
  private farIndex!: WebGLBuffer;
  private farCount = 0;
  private chunks: { start: number; count: number; x0: number; x1: number; y0: number; y1: number; lo: number; hi: number }[] = [];
  private patchVao!: WebGLVertexArrayObject;
  private patchCount = 0;
  private solidVao!: WebGLVertexArrayObject;
  private solidCount = 0;
  private dogVao!: WebGLVertexArrayObject;
  private dogBuffer!: WebGLBuffer;
  private figureVao!: WebGLVertexArrayObject;
  private figureBuffer!: WebGLBuffer;
  private sledVao!: WebGLVertexArrayObject;
  private sledBuffer!: WebGLBuffer;
  /** The build of each machine's mesh that the GPU holds, and where their shadows fall this frame. */
  private readonly sledSent = new Int32Array(MAX_SLEDS).fill(-1);
  private readonly sledPools = new Float32Array(SHADOW_POOLS * 4);
  private readonly sledAxes = new Float32Array(SHADOW_POOLS * 4);
  private machineVao!: WebGLVertexArrayObject;
  private machineBuffer!: WebGLBuffer;
  private readonly machineSent = new Int32Array(MACHINE_SLOTS.length).fill(-1);
  private treeVao!: WebGLVertexArrayObject;
  private treeCount = 0;
  /**
   * The trees stood up solid near the camera's subject: one mesh per kind of tree, drawn once per tree of that kind
   * in reach. Every tree is filed by where it stands, so the ones in reach are found without going through them all.
   */
  private readonly tree3d: Program;
  private solidTrees: { vao: WebGLVertexArrayObject; buffer: WebGLBuffer; vertices: number; places: Float32Array; count: number }[] = [];
  private treeCells = new Map<number, { x: number; y: number; ground: number; scale: number; rise: number; kind: number; turn: number; shade: number }[]>();
  private treesAt: { x: number; y: number; reach: number } | null = null;
  private solidTreeCount = 0;
  private spriteVao!: WebGLVertexArrayObject;
  private spriteBuffer!: WebGLBuffer;
  private readonly spriteData = new Float32Array(MAX_QUADS * 6 * SPRITE_VERTEX);
  private readonly order = new Uint16Array(MAX_QUADS);
  private snowVao!: WebGLVertexArrayObject;
  private emptyVao!: WebGLVertexArrayObject;

  private decal!: WebGLTexture;
  private shade!: WebGLTexture;
  private noise!: WebGLTexture;
  private overlay!: WebGLTexture;
  private overlayVersion = -1;
  private heights!: WebGLTexture;
  private sheet!: WebGLTexture;
  private readonly sheets: (WebGLTexture | null)[] = [null, null, null, null];
  private shadeRect = [0, 0, 1, 1];

  // The ground round Moxie: a wrapping lattice of heights taken straight from the rules.
  private readonly side = 256;
  private readonly spacing = 3;
  private cells = 176;
  private readonly lattice = new Float32Array(256 * 256);
  private latticeX = 0;
  private latticeY = 0;
  private latticeValid = false;
  private far = 2;
  private reach = 1200;
  private drift = [0, 0, 0];
  private detail: ChaseDetail;

  static create(assets: ChaseAssets, detail: ChaseDetail, software: boolean): ChaseRenderer | null {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: !software, depth: true, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
    if (!gl) return null;
    return new ChaseRenderer(canvas, gl, assets, detail, software);
  }

  private constructor(canvas: HTMLCanvasElement, gl: WebGL2RenderingContext, private readonly assets: ChaseAssets, detail: ChaseDetail, private readonly software: boolean) {
    this.canvas = canvas;
    this.gl = gl;
    this.detail = detail;
    canvas.className = 'terrain3d chase3d';
    canvas.setAttribute('aria-hidden', 'true');
    Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', visibility: 'hidden' });
    canvas.addEventListener('webglcontextlost', (event) => {
      event.preventDefault();
      this.lost = true;
    });
    this.grid = new Program(gl, GRID_VERT, GROUND_FRAG);
    this.patch = new Program(gl, PATCH_VERT, GROUND_FRAG);
    this.solid = new Program(gl, SOLID_VERT, SOLID_FRAG);
    this.dog = new Program(gl, DOG_VERT, DOG_FRAG);
    this.sled = new Program(gl, SLED_VERT, SLED_FRAG);
    this.tree = new Program(gl, TREE_VERT, TREE_FRAG);
    this.tree3d = new Program(gl, TREE3D_VERT, TREE3D_FRAG);
    this.sprite = new Program(gl, SPRITE_VERT, SPRITE_FRAG);
    this.snow = new Program(gl, SNOW_VERT, SNOW_FRAG);
    this.sky = new Program(gl, SKY_VERT, SKY_FRAG);
    this.timer = gl.getExtension('EXT_disjoint_timer_query_webgl2');
    this.scale = software ? 0.5 : 1;
    this.applyDetail();
    this.buildGrid();
    this.buildPatch();
    this.buildSolids();
    this.buildTrees();
    this.buildDynamic();
    this.buildTextures();
  }

  setDetail(detail: ChaseDetail): void {
    if (detail === this.detail) return;
    this.detail = detail;
    this.applyDetail();
    this.buildFar();
    this.buildPatch();
    this.latticeValid = false;
  }

  private applyDetail(): void {
    const low = this.detail === 'low';
    // Keep exact relief under the dog on software WebGL. Use fewer vertices where
    // a low-resolution drawing surface would not resolve the full mesh anyway.
    this.far = this.software ? (low ? 8 : 6) : low ? 4 : 2;
    this.reach = this.software ? (low ? 460 : 600) : low ? 720 : 1200;
    this.cells = this.software ? (low ? 80 : 104) : low ? 128 : 176;
  }

  // --- geometry --------------------------------------------------------------

  private buildGrid(): void {
    const gl = this.gl;
    const { field, shading } = this.assets;
    const { nx, ny } = field;
    const bytes = new ArrayBuffer(nx * ny * 16);
    const floats = new Float32Array(bytes);
    const normals = new Int8Array(bytes);
    for (let j = 0; j < ny; j++) {
      for (let i = 0; i < nx; i++) {
        const v = j * nx + i;
        floats[v * 4] = field.xs.coords[i];
        floats[v * 4 + 1] = field.ys.coords[j];
        floats[v * 4 + 2] = field.heights[v];
        normals[v * 16 + 12] = shading.normals[v * 3];
        normals[v * 16 + 13] = shading.normals[v * 3 + 1];
        normals[v * 16 + 14] = shading.normals[v * 3 + 2];
      }
    }
    this.gridVao = gl.createVertexArray() as WebGLVertexArrayObject;
    gl.bindVertexArray(this.gridVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, bytes, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 16, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.BYTE, true, 16, 12);

    // Full resolution, in blocks that can be left out when they are behind the camera or far from her.
    const indices = new Uint32Array((nx - 1) * (ny - 1) * 6);
    let at = 0;
    this.chunks = [];
    for (let cj = 0; cj < ny - 1; cj += CHUNK) {
      for (let ci = 0; ci < nx - 1; ci += CHUNK) {
        const start = at;
        let lo = Infinity;
        let hi = -Infinity;
        const jEnd = Math.min(ny - 1, cj + CHUNK);
        const iEnd = Math.min(nx - 1, ci + CHUNK);
        for (let j = cj; j < jEnd; j++) {
          for (let i = ci; i < iEnd; i++) {
            const a = j * nx + i;
            indices[at++] = a; indices[at++] = a + nx; indices[at++] = a + 1;
            indices[at++] = a + 1; indices[at++] = a + nx; indices[at++] = a + nx + 1;
          }
        }
        for (let j = cj; j <= jEnd; j++) {
          for (let i = ci; i <= iEnd; i++) {
            const h = field.heights[j * nx + i];
            if (h < lo) lo = h;
            if (h > hi) hi = h;
          }
        }
        this.chunks.push({ start, count: at - start, x0: field.xs.coords[ci], x1: field.xs.coords[iEnd], y0: field.ys.coords[cj], y1: field.ys.coords[jEnd], lo, hi });
      }
    }
    this.gridIndex = gl.createBuffer() as WebGLBuffer;
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.gridIndex);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    this.farIndex = gl.createBuffer() as WebGLBuffer;
    this.buildFar();
    gl.bindVertexArray(null);
  }

  /** The whole mountain at a coarser step, for everything beyond the full-resolution blocks. */
  private buildFar(): void {
    const gl = this.gl;
    const { nx, ny } = this.assets.field;
    const step = this.far;
    const columns: number[] = [];
    const rows: number[] = [];
    for (let i = 0; i < nx - 1; i += step) columns.push(i);
    columns.push(nx - 1);
    for (let j = 0; j < ny - 1; j += step) rows.push(j);
    rows.push(ny - 1);
    const indices = new Uint32Array((columns.length - 1) * (rows.length - 1) * 6);
    let at = 0;
    for (let j = 0; j < rows.length - 1; j++) {
      for (let i = 0; i < columns.length - 1; i++) {
        const a = rows[j] * nx + columns[i];
        const b = rows[j] * nx + columns[i + 1];
        const c = rows[j + 1] * nx + columns[i];
        const d = rows[j + 1] * nx + columns[i + 1];
        indices[at++] = a; indices[at++] = c; indices[at++] = b;
        indices[at++] = b; indices[at++] = c; indices[at++] = d;
      }
    }
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.farIndex);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    this.farCount = at;
  }

  private buildPatch(): void {
    const gl = this.gl;
    const n = this.cells;
    const cells = new Float32Array((n + 1) * (n + 1) * 2);
    for (let j = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++) {
        cells[(j * (n + 1) + i) * 2] = i;
        cells[(j * (n + 1) + i) * 2 + 1] = j;
      }
    }
    const indices = new Uint32Array(n * n * 6);
    let at = 0;
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const a = j * (n + 1) + i;
        indices[at++] = a; indices[at++] = a + n + 1; indices[at++] = a + 1;
        indices[at++] = a + 1; indices[at++] = a + n + 1; indices[at++] = a + n + 2;
      }
    }
    this.patchVao = gl.createVertexArray() as WebGLVertexArrayObject;
    gl.bindVertexArray(this.patchVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, cells, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.patchCount = at;
  }

  private buildSolids(): void {
    const gl = this.gl;
    const vertices = this.assets.structures.vertices;
    this.solidVao = gl.createVertexArray() as WebGLVertexArrayObject;
    gl.bindVertexArray(this.solidVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 40, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 40, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, 40, 24);
    gl.bindVertexArray(null);
    this.solidCount = this.assets.structures.shellVertices;
  }

  /**
   * The trees. Inside the resort only the ones the rules place are stood up, each exactly where the rules have its
   * trunk: nothing is drawn there that Moxie could run through. Outside it the foothills keep their timber.
   */
  private buildTrees(): void {
    const gl = this.gl;
    const { standing, sheet, world, ground } = this.assets;
    const data: number[] = [];
    const kinds = new Map<string, number>();
    for (const tree of standing) {
      const frame = sheet.frames.get(tree.name);
      if (!frame) continue;
      const inside = tree.x > 0 && tree.x < world.width && tree.y > 0 && tree.y < world.height;
      if (tree.fill !== 0 && inside) continue;
      const height = ground(tree.x, tree.y);
      data.push(tree.x, tree.y, height, tree.scale, frame.w, frame.h * (tree.rise ?? 1), frame.oy, 0, frame.u0, frame.v0, frame.u1, frame.v1);
      // The same tree as a solid one, for when the camera's subject is near it.
      let kind = kinds.get(tree.name);
      if (kind === undefined) {
        const mesh = buildTreeMesh(tree.name);
        if (!mesh) {
          kinds.set(tree.name, -1);
          continue;
        }
        const vao = gl.createVertexArray() as WebGLVertexArrayObject;
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, mesh.data, gl.STATIC_DRAW);
        for (let k = 0; k < 3; k++) {
          gl.enableVertexAttribArray(k);
          gl.vertexAttribPointer(k, 3, gl.FLOAT, false, TREE_VERTEX * 4, k * 12);
        }
        const buffer = gl.createBuffer() as WebGLBuffer;
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, SOLID_TREES.most * TREE_PLACE * 4, gl.DYNAMIC_DRAW);
        gl.enableVertexAttribArray(3);
        gl.vertexAttribPointer(3, 4, gl.FLOAT, false, TREE_PLACE * 4, 0);
        gl.vertexAttribDivisor(3, 1);
        gl.enableVertexAttribArray(4);
        gl.vertexAttribPointer(4, 3, gl.FLOAT, false, TREE_PLACE * 4, 16);
        gl.vertexAttribDivisor(4, 1);
        gl.bindVertexArray(null);
        kind = this.solidTrees.length;
        kinds.set(tree.name, kind);
        this.solidTrees.push({ vao, buffer, vertices: mesh.count, places: new Float32Array(SOLID_TREES.most * TREE_PLACE), count: 0 });
      }
      if (kind < 0) continue;
      // Each its own way round and its own shade of green, the same every time the mountain is built.
      const turn = treeTurn(tree.x, tree.y);
      const key = treeCell(tree.x, tree.y);
      const cell = this.treeCells.get(key);
      const entry = { x: tree.x, y: tree.y, ground: height, scale: tree.scale, rise: tree.rise ?? 1, kind, turn, shade: 0.9 + 0.2 * ((turn * 7.13) % 1) };
      if (cell) cell.push(entry);
      else this.treeCells.set(key, [entry]);
    }
    this.treeCount = data.length / 12;
    this.treeVao = gl.createVertexArray() as WebGLVertexArrayObject;
    gl.bindVertexArray(this.treeVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    for (let k = 0; k < 3; k++) {
      gl.enableVertexAttribArray(1 + k);
      gl.vertexAttribPointer(1 + k, 4, gl.FLOAT, false, 48, k * 16);
      gl.vertexAttribDivisor(1 + k, 1);
    }
    gl.bindVertexArray(null);
  }

  /**
   * Which trees are stood up solid: every one within reach of the camera's subject, found again whenever the
   * subject has moved a little. The list runs wider than the reach the shader fades them at, so a tree is always
   * in it before it starts to show.
   */
  private placeSolidTrees(x: number, y: number): number {
    const reach = this.software ? SOLID_TREES.software : this.detail === 'low' ? SOLID_TREES.low : SOLID_TREES.reach;
    const at = this.treesAt;
    if (at && at.reach === reach && Math.hypot(at.x - x, at.y - y) < SOLID_TREES.slack * 0.6) return reach;
    this.treesAt = { x, y, reach };
    const gl = this.gl;
    const out = reach + SOLID_TREES.slack;
    for (const kind of this.solidTrees) kind.count = 0;
    let total = 0;
    for (let cy = Math.floor((y - out) / TREE_CELL); cy <= Math.floor((y + out) / TREE_CELL); cy++) {
      for (let cx = Math.floor((x - out) / TREE_CELL); cx <= Math.floor((x + out) / TREE_CELL); cx++) {
        for (const tree of this.treeCells.get(cx * 8192 + cy) ?? []) {
          if (Math.hypot(tree.x - x, tree.y - y) > out) continue;
          const kind = this.solidTrees[tree.kind];
          if (kind.count >= SOLID_TREES.most) continue;
          const o = kind.count++ * TREE_PLACE;
          kind.places[o] = tree.x;
          kind.places[o + 1] = tree.y;
          kind.places[o + 2] = tree.ground;
          kind.places[o + 3] = tree.scale;
          kind.places[o + 4] = tree.turn;
          kind.places[o + 5] = tree.shade;
          kind.places[o + 6] = tree.rise;
          total++;
        }
      }
    }
    for (const kind of this.solidTrees) {
      if (!kind.count) continue;
      gl.bindBuffer(gl.ARRAY_BUFFER, kind.buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, kind.places, 0, kind.count * TREE_PLACE);
    }
    this.solidTreeCount = total;
    return reach;
  }

  private buildDynamic(): void {
    const gl = this.gl;
    this.dogVao = gl.createVertexArray() as WebGLVertexArrayObject;
    gl.bindVertexArray(this.dogVao);
    this.dogBuffer = gl.createBuffer() as WebGLBuffer;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.dogBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, 9000 * DOG_VERTEX * 4, gl.DYNAMIC_DRAW);
    for (let k = 0; k < 3; k++) {
      gl.enableVertexAttribArray(k);
      gl.vertexAttribPointer(k, 3, gl.FLOAT, false, DOG_VERTEX * 4, k * 12);
    }

    this.figureVao = gl.createVertexArray() as WebGLVertexArrayObject;
    gl.bindVertexArray(this.figureVao);
    this.figureBuffer = gl.createBuffer() as WebGLBuffer;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.figureBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, FIGURE_MAX_VERTICES * FIGURE_VERTEX * 4, gl.DYNAMIC_DRAW);
    for (let k = 0; k < 3; k++) {
      gl.enableVertexAttribArray(k);
      gl.vertexAttribPointer(k, 3, gl.FLOAT, false, FIGURE_VERTEX * 4, k * 12);
    }

    this.sledVao = gl.createVertexArray() as WebGLVertexArrayObject;
    gl.bindVertexArray(this.sledVao);
    this.sledBuffer = gl.createBuffer() as WebGLBuffer;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sledBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, MAX_SLEDS * SLED_MAX_VERTICES * SLED_VERTEX * 4, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, SLED_VERTEX * 4, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, SLED_VERTEX * 4, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, SLED_VERTEX * 4, 24);

    // The snowcat and the rescue sleds: the same vertices as a snowmobile's, in a buffer of their own.
    this.machineVao = gl.createVertexArray() as WebGLVertexArrayObject;
    gl.bindVertexArray(this.machineVao);
    this.machineBuffer = gl.createBuffer() as WebGLBuffer;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.machineBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, MACHINE_VERTICES * SLED_VERTEX * 4, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, SLED_VERTEX * 4, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, SLED_VERTEX * 4, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, SLED_VERTEX * 4, 24);

    this.spriteVao = gl.createVertexArray() as WebGLVertexArrayObject;
    gl.bindVertexArray(this.spriteVao);
    this.spriteBuffer = gl.createBuffer() as WebGLBuffer;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.spriteBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.spriteData.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, SPRITE_VERTEX * 4, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, SPRITE_VERTEX * 4, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.FLOAT, false, SPRITE_VERTEX * 4, 20);

    const seeds = new Float32Array(MAX_FLAKES * 4);
    let seed = 0x51ed270b;
    for (let i = 0; i < seeds.length; i++) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      seeds[i] = seed / 4294967296;
    }
    this.snowVao = gl.createVertexArray() as WebGLVertexArrayObject;
    gl.bindVertexArray(this.snowVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, seeds, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    this.emptyVao = gl.createVertexArray() as WebGLVertexArrayObject;
    gl.bindVertexArray(null);
  }

  private texture(unit: number, filter: number, wrap: number): WebGLTexture {
    const gl = this.gl;
    const texture = gl.createTexture() as WebGLTexture;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter === gl.NEAREST ? gl.NEAREST : gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    return texture;
  }

  private buildTextures(): void {
    const gl = this.gl;
    const { field, shading, decal, sheet } = this.assets;
    const sharp = gl.getExtension('EXT_texture_filter_anisotropic');
    const soften = (): void => {
      if (sharp && !this.software) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(8, gl.getParameter(sharp.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number));
    };
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    this.decal = this.texture(0, gl.LINEAR_MIPMAP_LINEAR, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, decal);
    gl.generateMipmap(gl.TEXTURE_2D);
    soften();

    // Occlusion, the mountain's own shadow and bare rock, resampled from the height grid onto an even picture.
    const size = 512;
    const x0 = field.xs.coords[0];
    const y0 = field.ys.coords[0];
    const w = field.xs.coords[field.nx - 1] - x0;
    const h = field.ys.coords[field.ny - 1] - y0;
    const pixels = new Uint8Array(size * size * 4);
    for (let j = 0; j < size; j++) {
      const gj = Math.min(field.ny - 1, Math.max(0, Math.round(field.ys.index(y0 + ((j + 0.5) / size) * h))));
      for (let i = 0; i < size; i++) {
        const gi = Math.min(field.nx - 1, Math.max(0, Math.round(field.xs.index(x0 + ((i + 0.5) / size) * w))));
        const v = gj * field.nx + gi;
        const at = (j * size + i) * 4;
        pixels[at] = shading.occlusion[v];
        pixels[at + 1] = shading.sunlight[v];
        pixels[at + 2] = field.rock[v];
        pixels[at + 3] = 255;
      }
    }
    this.shadeRect = [x0, y0, 1 / w, 1 / h];
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    this.shade = this.texture(1, gl.LINEAR, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);

    this.noise = this.texture(2, gl.LINEAR_MIPMAP_LINEAR, gl.REPEAT);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 256, 0, gl.RGBA, gl.UNSIGNED_BYTE, noiseTexture(256));
    gl.generateMipmap(gl.TEXTURE_2D);
    soften();

    this.overlay = this.texture(3, this.software ? gl.LINEAR : gl.LINEAR_MIPMAP_LINEAR, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
    if (!this.software) gl.generateMipmap(gl.TEXTURE_2D);
    soften();

    this.heights = this.texture(4, gl.NEAREST, gl.REPEAT);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R32F, this.side, this.side, 0, gl.RED, gl.FLOAT, this.lattice);

    this.sheet = this.texture(5, gl.LINEAR_MIPMAP_LINEAR, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, sheet.canvas);
    gl.generateMipmap(gl.TEXTURE_2D);

    this.sheets[SHEET.plain] = this.texture(6, gl.LINEAR, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));

    // Thrown snow and pressed track: drawn here, so they are there whether or not the scene has sent its pictures.
    this.sheets[SHEET.fx] = this.texture(6, gl.LINEAR, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, FX.size, FX.size, 0, gl.RGBA, gl.UNSIGNED_BYTE, fxPixels());
  }

  /** One of the scene's own pictures, sent across as it stands. Called again when the scene has repainted it. */
  setSheet(which: number, source: TexImageSource): void {
    if (this.lost) return;
    const gl = this.gl;
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    if (this.sheets[which]) {
      gl.activeTexture(gl.TEXTURE6);
      gl.bindTexture(gl.TEXTURE_2D, this.sheets[which]);
    } else this.sheets[which] = this.texture(6, gl.LINEAR, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  }

  // --- the ground round her --------------------------------------------------

  /** Brings the lattice under a point, sampling the rules' height for whatever ground has newly come into it. */
  private recentre(x: number, y: number): void {
    const n = this.cells;
    const d = this.spacing;
    const side = this.side;
    const ox = Math.round((x / d - n / 2) / 4) * 4;
    const oy = Math.round((y / d - n / 2) / 4) * 4;
    this.stats.samples = 0;
    this.stats.sampleMs = 0;
    if (this.latticeValid && ox === this.latticeX && oy === this.latticeY) return;
    const started = performance.now();
    const ground = this.assets.ground;
    const lattice = this.lattice;
    const px = this.latticeX;
    const py = this.latticeY;
    const had = this.latticeValid;
    let samples = 0;
    for (let j = oy - 1; j <= oy + n + 1; j++) {
      const kept = had && j >= py - 1 && j <= py + n + 1;
      const row = (((j % side) + side) % side) * side;
      for (let i = ox - 1; i <= ox + n + 1; i++) {
        if (kept && i >= px - 1 && i <= px + n + 1) continue;
        lattice[row + (((i % side) + side) % side)] = ground(i * d, j * d);
        samples++;
      }
    }
    this.latticeX = ox;
    this.latticeY = oy;
    this.latticeValid = true;
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE4);
    gl.bindTexture(gl.TEXTURE_2D, this.heights);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, side, side, gl.RED, gl.FLOAT, lattice);
    this.stats.samples = samples;
    this.stats.sampleMs = performance.now() - started;
  }

  // --- frame -----------------------------------------------------------------

  /** Sizes the drawing surface for a view of `width` by `height` CSS pixels. */
  resize(width: number, height: number, ratio: number): void {
    const cap = this.software ? 1 : this.detail === 'low' ? 1.5 : 2;
    const k = Math.min(cap, Math.max(1, ratio)) * this.scale;
    const w = Math.max(2, Math.round(width * k));
    const h = Math.max(2, Math.round(height * k));
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
  }

  private adaptTick = 0;

  /** Called once a frame with the game's smoothed frame time: gives up resolution while frames run long, and takes it back. */
  adapt(frameMs: number): void {
    if (++this.adaptTick < 24) return;
    this.adaptTick = 0;
    const gpu = this.stats.gpuMs;
    const slow = gpu !== null ? gpu > 13 || frameMs > 30 : frameMs > 24;
    const quick = gpu !== null ? gpu < 6 && frameMs < 20 : frameMs < 17.6;
    if (slow) this.scale = Math.max(this.software ? 0.35 : 0.55, this.scale - 0.1);
    else if (quick) this.scale = Math.min(1, this.scale + 0.05);
  }

  private light: LightTerms = lightTerms(undefined, 0);
  /** A flashing light on the ground as the shaders have it: its middle and half width in pixels, and how bright it is this frame. */
  private beacon: [number, number, number, number] = [0, 0, 1, 0];
  /** The lamp as the shaders have it: its pool's middle and half width in pixels, its strength, its reach. */
  private lamp: [number, number, number, number, number] = [0, 0, 1, 0, 1];

  /** Where the lamp's pool is on the screen this frame. Nothing by day or with no lamp. */
  private aimLamp(frame: ChaseFrame): void {
    const l = frame.lamp;
    const rig = frame.rig;
    this.lamp = [0, 0, 1, 0, 1];
    const m = rig.matrix;
    const project = (x: number, y: number, z: number): [number, number, number] => {
      const rx = x - rig.origin[0];
      const ry = y - rig.origin[1];
      const rz = z - rig.origin[2];
      const w = m[3] * rx + m[7] * ry + m[11] * rz + m[15];
      return [((m[0] * rx + m[4] * ry + m[8] * rz + m[12]) / w * 0.5 + 0.5) * this.canvas.width, ((m[1] * rx + m[5] * ry + m[9] * rz + m[13]) / w * 0.5 + 0.5) * this.canvas.height, w];
    };
    const b = frame.beacon;
    this.beacon = [0, 0, 1, 0];
    if (b && b.strength > 0) {
      const mid = project(b.x, b.y, b.h);
      const edge = project(b.x + rig.right[0] * b.radius, b.y + rig.right[1] * b.radius, b.h + rig.right[2] * b.radius);
      if (mid[2] > 1) this.beacon = [mid[0], mid[1], Math.max(6, Math.min(this.canvas.width * 0.5, Math.hypot(edge[0] - mid[0], edge[1] - mid[1]))), b.strength];
    }
    if (!l || l.strength <= 0) return;
    const at = project(l.x, l.y, l.h);
    if (at[2] <= 1) return;
    const side = project(l.x + rig.right[0] * l.radius, l.y + rig.right[1] * l.radius, l.h + rig.right[2] * l.radius);
    const wide = Math.max(this.canvas.width * 0.08, Math.min(this.canvas.width * 0.6, Math.hypot(side[0] - at[0], side[1] - at[1])));
    this.lamp = [at[0], at[1], wide, l.strength, l.reach];
  }

  private common(program: Program, frame: ChaseFrame, fog: readonly number[]): void {
    const gl = this.gl;
    const rig = frame.rig;
    gl.useProgram(program.program);
    gl.uniformMatrix4fv(program.u('uMatrix'), false, rig.matrix);
    gl.uniform3f(program.u('uOrigin'), rig.origin[0], rig.origin[1], rig.origin[2]);
    gl.uniform3f(program.u('uEye'), rig.eye[0] - rig.origin[0], rig.eye[1] - rig.origin[1], rig.eye[2] - rig.origin[2]);
    gl.uniform4f(program.u('uFog'), fog[0], fog[1], fog[2], fog[3]);
    gl.uniform1f(program.u('uStorm'), frame.storm);
    const light = this.light;
    gl.uniform3f(program.u('uGrade'), light.grade[0], light.grade[1], light.grade[2]);
    gl.uniform3f(program.u('uSunTint'), light.sun[0], light.sun[1], light.sun[2]);
    gl.uniform3f(program.u('uFillTint'), light.fill[0], light.fill[1], light.fill[2]);
    const lamp = this.lamp;
    gl.uniform4f(program.u('uLamp'), lamp[0], lamp[1], lamp[2], lamp[3]);
    gl.uniform2f(program.u('uLampReach'), lamp[4], light.night);
    gl.uniform4f(program.u('uBeacon'), this.beacon[0], this.beacon[1], this.beacon[2], this.beacon[3]);
    const sun = this.assets.sun;
    gl.uniform3f(program.u('uSun'), sun.x, sun.y, sun.up);
  }

  private ground(program: Program, frame: ChaseFrame, fog: readonly number[]): void {
    const gl = this.gl;
    this.common(program, frame, fog);
    gl.uniform1i(program.u('uDecal'), 0);
    gl.uniform1i(program.u('uShade'), 1);
    gl.uniform1i(program.u('uNoise'), 2);
    gl.uniform1i(program.u('uOverlay'), 3);
    const drape = this.assets.drape;
    gl.uniform4f(program.u('uDrape'), drape.x, drape.y, 1 / drape.w, 1 / drape.h);
    gl.uniform4f(program.u('uShadeRect'), this.shadeRect[0], this.shadeRect[1], this.shadeRect[2], this.shadeRect[3]);
    const o = frame.overlay;
    gl.uniform4f(program.u('uOverlayRect'), o ? o.x : 0, o ? o.y : 0, o ? 1 / o.span : 1, o ? 1 : 0);
    gl.uniform4f(program.u('uDog'), frame.dog.x, frame.dog.y, frame.dog.heading, frame.dog.shadow);
    gl.uniform4f(program.u('uScent'), frame.scent.x, frame.scent.y, frame.scent.strength, frame.time);
    gl.uniform4f(program.u('uDig'), frame.dig.x, frame.dig.y, frame.dig.progress, frame.dog.heading);
    gl.uniform4fv(program.u('uSled'), this.sledPools);
    gl.uniform4fv(program.u('uSledAxis'), this.sledAxes);
  }

  /** Brings the snowmobiles up to this frame, adds the snow they throw to the sprites, and places their shadows. */
  private stage(frame: ChaseFrame): void {
    const rig = frame.rig;
    const vehicles = this.vehicles;
    vehicles.update(frame.vehicles, frame.time, this.detail === 'low' || this.software, this.assets.ground, rig.eye);
    vehicles.draw(this.sprites, rig.eye, rig.forward);
    const pools = this.sledPools.fill(0);
    const axes = this.sledAxes.fill(0);
    const sun = this.assets.sun;
    vehicles.shown.forEach((sled, i) => {
      // Thrown a little away from the sun, and further, wider and fainter the higher it is off the snow.
      const cast = 4 + sled.air * 0.5;
      const length = 58 + sled.air * 0.3;
      const width = 27 + sled.air * 0.3;
      const cos = Math.cos(sled.heading);
      const sin = Math.sin(sled.heading);
      pools[i * 4] = sled.x - sun.x * cast;
      pools[i * 4 + 1] = sled.y - sun.y * cast;
      pools[i * 4 + 2] = 0.95 * (1 - Math.min(0.7, sled.air / 80));
      axes[i * 4] = cos / length;
      axes[i * 4 + 1] = sin / length;
      axes[i * 4 + 2] = -sin / width;
      axes[i * 4 + 3] = cos / width;
    });

    const machines = this.machines;
    machines.update(frame.snowcats, frame.rescueSleds, frame.time, this.detail === 'low' || this.software, this.assets.ground, rig.eye, frame.aircraft);
    machines.draw(this.sprites, rig.eye, rig.forward, frame.gloom ?? 0);
    const pool = (slot: number, machine: SolidMachine, cast: number, length: number, width: number, strength: number): void => {
      const cos = Math.cos(machine.heading);
      const sin = Math.sin(machine.heading);
      pools[slot * 4] = machine.x - sun.x * cast;
      pools[slot * 4 + 1] = machine.y - sun.y * cast;
      pools[slot * 4 + 2] = strength;
      axes[slot * 4] = cos / length;
      axes[slot * 4 + 1] = sin / length;
      axes[slot * 4 + 2] = -sin / width;
      axes[slot * 4 + 3] = cos / width;
    };
    // The cat stands tall, so its shadow is thrown further; a sled lies flat on the snow and barely throws one.
    machines.shownCats.forEach((cat) => pool(MAX_SLEDS + machines.cats.indexOf(cat), cat, 13, 112, 62, 1));
    machines.shownSleds.forEach((sled) => pool(MAX_SLEDS + MAX_SNOWCATS + machines.sleds.indexOf(sled), sled, 2, 46, 17, 0.8));
    // The helicopter's lies further from it, and fainter, the higher it flies.
    machines.shownAircraft.forEach((heli) => pool(MAX_SLEDS + MAX_SNOWCATS + MAX_RESCUE_SLEDS + machines.aircraft.indexOf(heli), heli, 12 + heli.agl * 0.7, 92 + heli.agl * 0.08, 30 + heli.agl * 0.05, 0.9 * (1 - Math.min(0.75, heli.agl / 400))));
  }

  /**
   * Brings the snowcat and the rescue sleds up to `time` ahead of the picture, for a camera that rides in one: its
   * seat is then read from `machines.snowcat(id)` as this frame will draw it, not as the last one did. Drawing the
   * frame afterwards finds them already there and moves nothing twice.
   */
  poseMachines(snowcats: readonly SnowcatPose[] | undefined, rescueSleds: readonly RescueSledPose[] | undefined, time: number, eye: ArrayLike<number>, aircraft?: readonly AircraftPose[]): void {
    this.machines.update(snowcats, rescueSleds, time, this.detail === 'low' || this.software, this.assets.ground, eye, aircraft);
  }

  /** The snowcat and the rescue sleds, or on the second pass their glass. */
  private drawMachines(frame: ChaseFrame, fog: readonly number[], glass: boolean): number {
    const gl = this.gl;
    const shown = this.machines.shown;
    if (!shown.length) return 0;
    const program = this.sled;
    this.common(program, frame, fog);
    gl.bindVertexArray(this.machineVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.machineBuffer);
    let triangles = 0;
    for (const { slot, machine } of shown) {
      const mesh = machine.mesh;
      const place = MACHINE_SLOTS[slot];
      if (this.machineSent[slot] !== machine.version) {
        this.machineSent[slot] = machine.version;
        gl.bufferSubData(gl.ARRAY_BUFFER, place.first * SLED_VERTEX * 4, mesh.data, 0, Math.min(mesh.count, place.capacity) * SLED_VERTEX);
      }
      const first = glass ? mesh.opaque : 0;
      const count = Math.min(glass ? mesh.count - mesh.opaque : mesh.opaque, place.capacity - first);
      if (count <= 0) continue;
      gl.uniform3f(program.u('uBase'), machine.x, machine.y, machine.ground);
      gl.uniform3f(program.u('uPack'), machine.pack, machine.reach, glass ? 1 : 0);
      gl.uniform3f(program.u('uPlane'), machine.plane[0], machine.plane[1], machine.plane[2]);
      gl.drawArrays(gl.TRIANGLES, place.first + first, count);
      triangles += count / 3;
    }
    return triangles;
  }

  /** The machines themselves, or on the second pass the glass of their screens. */
  private drawSleds(frame: ChaseFrame, fog: readonly number[], glass: boolean): number {
    const gl = this.gl;
    const sleds = this.vehicles.shown;
    if (!sleds.length) return 0;
    const program = this.sled;
    this.common(program, frame, fog);
    gl.bindVertexArray(this.sledVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.sledBuffer);
    let triangles = 0;
    for (const sled of sleds) {
      const slot = this.vehicles.actors.indexOf(sled);
      const mesh = sled.mesh;
      if (this.sledSent[slot] !== sled.version) {
        this.sledSent[slot] = sled.version;
        gl.bufferSubData(gl.ARRAY_BUFFER, slot * SLED_MAX_VERTICES * SLED_VERTEX * 4, mesh.data, 0, mesh.count * SLED_VERTEX);
      }
      const first = glass ? mesh.opaque : 0;
      const count = glass ? mesh.count - mesh.opaque : mesh.opaque;
      if (count <= 0) continue;
      gl.uniform3f(program.u('uBase'), sled.x, sled.y, sled.ground);
      gl.uniform3f(program.u('uPack'), sled.pack, sled.reach, glass ? 1 : 0);
      gl.uniform3f(program.u('uPlane'), sled.plane[0], sled.plane[1], sled.plane[2]);
      gl.drawArrays(gl.TRIANGLES, slot * SLED_MAX_VERTICES + first, count);
      triangles += count / 3;
    }
    return triangles;
  }

  render(frame: ChaseFrame): void {
    if (this.lost) return;
    const gl = this.gl;
    const stats = this.stats;
    const started = performance.now();
    const rig = frame.rig;
    // The snow the machines throw goes in with the scene's sprites for this frame only: drawn twice, it is added twice.
    const own = this.sprites.count;
    this.stage(frame);
    this.collect();
    const timer = this.pending ? null : this.timer;
    if (timer) {
      this.query = gl.createQuery();
      if (this.query) gl.beginQuery(timer.TIME_ELAPSED_EXT, this.query);
    }
    let triangles = 0;
    let calls = 0;

    this.recentre(frame.patch.x, frame.patch.y);
    const o = frame.overlay;
    if (o && o.version !== this.overlayVersion) {
      this.overlayVersion = o.version;
      gl.activeTexture(gl.TEXTURE3);
      gl.bindTexture(gl.TEXTURE_2D, this.overlay);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, o.canvas);
      if (!this.software) gl.generateMipmap(gl.TEXTURE_2D);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    }
    const textures = [this.decal, this.shade, this.noise, this.overlay, this.heights, this.sheet];
    for (let unit = 0; unit < textures.length; unit++) {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, textures[unit]);
    }

    // The air. In a whiteout the far slope is gone a few dozen dog-lengths out; on a clear day the eye carries to the ridge.
    const storm = frame.storm;
    const light = this.light = lightTerms(frame.light, storm);
    this.aimLamp(frame);
    const dawn = Math.max((frame.dawn ?? 0) * (1 - storm), light.dawn);
    const range = (230 + 7200 * Math.pow(Math.max(0, Math.min(1, frame.visibility)), 2.2)) * Math.max(1, frame.haze ?? 1) * light.clarity;
    const fog = [Math.max(0.02, 0.80 - 0.06 * storm + 0.13 * dawn + light.fog[0]), Math.max(0.025, 0.87 - 0.09 * storm - 0.055 * dawn + light.fog[1]), Math.max(0.05, Math.min(1, 0.95 - 0.13 * storm - 0.17 * dawn + light.fog[2])), 1 / range];

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.disable(gl.BLEND);
    gl.disable(gl.CULL_FACE);
    gl.depthMask(true);
    gl.clearDepth(1);
    gl.clear(gl.DEPTH_BUFFER_BIT);

    gl.disable(gl.DEPTH_TEST);
    const sky = this.sky;
    gl.useProgram(sky.program);
    gl.uniform4f(sky.u('uFog'), fog[0], fog[1], fog[2], fog[3]);
    gl.uniform1f(sky.u('uStorm'), storm);
    gl.uniform1f(sky.u('uDawn'), dawn);
    gl.uniform1f(sky.u('uNoon'), light.noon);
    gl.uniform1f(sky.u('uNight'), light.night);
    gl.uniform3f(sky.u('uRight'), rig.right[0], rig.right[1], rig.right[2]);
    gl.uniform3f(sky.u('uUp'), rig.up[0], rig.up[1], rig.up[2]);
    gl.uniform3f(sky.u('uForward'), rig.forward[0], rig.forward[1], rig.forward[2]);
    const lens = rig.lens;
    gl.uniform4f(sky.u('uLens'), 1 / lens.sx, 1 / lens.sy, lens.ox, lens.oy);
    const sun = this.assets.sun;
    gl.uniform3f(sky.u('uSun'), sun.x, sun.y, sun.up);
    gl.uniform4f(sky.u('uCloud'), Math.max(0, Math.min(1, frame.cloud)), frame.time * 0.004, frame.time * 0.0017, frame.time);
    gl.uniform1i(sky.u('uNoise'), 2);
    gl.bindVertexArray(this.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    calls++;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);

    // Ground, nearest first: the lattice round her, then the full grid out to `reach`, then the rest of the mountain.
    const d = this.spacing;
    const half = (this.cells * d) / 2;
    const px = (this.latticeX + this.cells / 2) * d;
    const py = (this.latticeY + this.cells / 2) * d;
    this.ground(this.patch, frame, fog);
    gl.uniform1i(this.patch.u('uHeights'), 4);
    gl.uniform4f(this.patch.u('uLattice'), this.latticeX, this.latticeY, d, this.side);
    gl.uniform4f(this.patch.u('uHole'), 0, 0, 0, 0);
    gl.bindVertexArray(this.patchVao);
    gl.drawElements(gl.TRIANGLES, this.patchCount, gl.UNSIGNED_INT, 0);
    triangles += this.patchCount / 3;
    calls++;

    this.ground(this.grid, frame, fog);
    gl.uniform4f(this.grid.u('uHole'), px, py, half - 7, 1);
    gl.bindVertexArray(this.gridVao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.gridIndex);
    const reach = this.reach;
    const cx = frame.subject.x;
    const cy = frame.subject.y;
    let drawn = 0;
    for (const chunk of this.chunks) {
      if (chunk.x1 < cx - reach || chunk.x0 > cx + reach || chunk.y1 < cy - reach || chunk.y0 > cy + reach) continue;
      if (!this.inView(rig, chunk)) continue;
      gl.drawElements(gl.TRIANGLES, chunk.count, gl.UNSIGNED_INT, chunk.start * 4);
      triangles += chunk.count / 3;
      drawn++;
    }
    calls += drawn;
    gl.uniform4f(this.grid.u('uHole'), cx, cy, reach - 40, 1);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.farIndex);
    gl.drawElements(gl.TRIANGLES, this.farCount, gl.UNSIGNED_INT, 0);
    triangles += this.farCount / 3;
    calls++;

    this.common(this.solid, frame, fog);
    gl.bindVertexArray(this.solidVao);
    gl.drawArrays(gl.TRIANGLES, 0, this.solidCount);
    triangles += this.solidCount / 3;
    calls++;
    // A building's trim, frames and fittings, only for the ones near enough to show them.
    const near = this.detail === 'low' || this.software ? 0.55 : 1;
    for (const fine of this.assets.structures.details) {
      if (Math.hypot(fine.x - cx, fine.y - cy) > fine.reach * near) continue;
      gl.drawArrays(gl.TRIANGLES, fine.first, fine.count);
      triangles += fine.count / 3;
      calls++;
    }

    const mesh = frame.dog.mesh;
    const subjectAt = rig.project(cx, cy, frame.subject.h);
    const seen = subjectAt.visible ? (frame.subject.through ? 2 : 1) : 0;
    if (mesh && mesh.count > 0) {
      this.common(this.dog, frame, fog);
      gl.uniform3f(this.dog.u('uBase'), frame.dog.x, frame.dog.y, frame.dog.ground);
      gl.uniform1f(this.dog.u('uSnowline'), mesh.snowline);
      gl.uniform1f(this.dog.u('uGrain'), 1);
      gl.bindVertexArray(this.dogVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.dogBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, mesh.data, 0, mesh.count * DOG_VERTEX);
      gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
      triangles += mesh.count / 3;
      calls++;
    }

    // The people: the same lit solid she is, in cloth.
    const figures = frame.figures;
    if (figures && figures.count > 0) {
      this.common(this.dog, frame, fog);
      gl.uniform3f(this.dog.u('uBase'), figures.base.x, figures.base.y, figures.base.z);
      gl.uniform1f(this.dog.u('uSnowline'), -1e4);
      gl.uniform1f(this.dog.u('uGrain'), 0);
      gl.bindVertexArray(this.figureVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.figureBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, figures.data, 0, figures.count * FIGURE_VERTEX);
      gl.drawArrays(gl.TRIANGLES, 0, figures.count);
      triangles += figures.count / 3;
      calls++;
    }

    const sledTriangles = this.drawSleds(frame, fog, false);
    if (sledTriangles) {
      triangles += sledTriangles;
      calls += this.vehicles.shown.length;
    }
    const machineTriangles = this.drawMachines(frame, fog, false);
    if (machineTriangles) {
      triangles += machineTriangles;
      calls += this.machines.shown.length;
    }

    const list = this.sprites;
    const dpr = this.canvas.height / rig.height;
    // The trees near the subject, solid: trunks and boughs with the light on them. Further out they are the cutouts below.
    const solidReach = this.placeSolidTrees(frame.subject.x, frame.subject.y);
    if (this.solidTreeCount) {
      this.common(this.tree3d, frame, fog);
      gl.uniform3f(this.tree3d.u('uForward'), rig.forward[0], rig.forward[1], rig.forward[2]);
      gl.uniform4f(this.tree3d.u('uDogView'), subjectAt.x * dpr, this.canvas.height - subjectAt.y * dpr, subjectAt.depth, seen);
      gl.uniform1f(this.tree3d.u('uPixels'), this.canvas.height);
      gl.uniform3f(this.tree3d.u('uNear'), frame.subject.x, frame.subject.y, solidReach);
      for (const kind of this.solidTrees) {
        if (!kind.count) continue;
        gl.bindVertexArray(kind.vao);
        gl.drawArraysInstanced(gl.TRIANGLES, 0, kind.vertices, kind.count);
        triangles += (kind.vertices / 3) * kind.count;
        calls++;
      }
    }
    this.common(this.tree, frame, fog);
    const r = list.billboardRight;
    const u = list.billboardUp;
    gl.uniform3f(this.tree.u('uRight'), r[0], r[1], r[2]);
    gl.uniform3f(this.tree.u('uUp'), u[0], u[1], u[2]);
    gl.uniform3f(this.tree.u('uForward'), rig.forward[0], rig.forward[1], rig.forward[2]);
    gl.uniform4f(this.tree.u('uDogView'), subjectAt.x * dpr, this.canvas.height - subjectAt.y * dpr, subjectAt.depth, seen);
    gl.uniform1f(this.tree.u('uPixels'), this.canvas.height);
    gl.uniform3f(this.tree.u('uNear'), frame.subject.x, frame.subject.y, this.solidTreeCount ? solidReach : -1e6);
    gl.uniform1i(this.tree.u('uSheet'), 5);
    gl.bindVertexArray(this.treeVao);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.treeCount);
    triangles += this.treeCount * 2;
    calls++;

    // The scene's own sprites, far to near, over everything solid.
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthMask(false);
    const glassTriangles = this.drawSleds(frame, fog, true);
    if (glassTriangles) {
      triangles += glassTriangles;
      calls += this.vehicles.shown.length;
    }
    const paneTriangles = this.drawMachines(frame, fog, true);
    if (paneTriangles) {
      triangles += paneTriangles;
      calls += this.machines.shown.length;
    }
    const runs = this.runs;
    if (runs.length) {
      this.common(this.sprite, frame, fog);
      gl.uniform1i(this.sprite.u('uTexture'), 6);
      gl.uniform3f(this.sprite.u('uForward'), rig.forward[0], rig.forward[1], rig.forward[2]);
      gl.bindVertexArray(this.spriteVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.spriteBuffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.spriteData, 0, list.count * 6 * SPRITE_VERTEX);
      gl.activeTexture(gl.TEXTURE6);
      gl.enable(gl.POLYGON_OFFSET_FILL);
      for (let i = 0; i < runs.length; i += 4) {
        const texture = this.sheets[runs[i]];
        if (!texture) continue;
        gl.bindTexture(gl.TEXTURE_2D, texture);
        const kind = runs[i + 3];
        if (kind === 2) gl.disable(gl.DEPTH_TEST);
        else gl.enable(gl.DEPTH_TEST);
        gl.polygonOffset(kind === 1 ? -2 : 0, kind === 1 ? -4 : 0);
        gl.uniform1f(this.sprite.u('uLit'), kind === 2 ? 0 : 1);
        gl.drawArrays(gl.TRIANGLES, runs[i + 1] * 6, runs[i + 2] * 6);
        calls++;
      }
      gl.disable(gl.POLYGON_OFFSET_FILL);
      gl.enable(gl.DEPTH_TEST);
      triangles += list.count * 2;
    }

    const flakes = Math.min(MAX_FLAKES, Math.max(0, Math.round(frame.flakes)));
    for (let k = 0; k < 3; k++) this.drift[k] = (this.drift[k] + [frame.drift.x, frame.drift.y, frame.drift.z][k]) % (SNOW_BOX[k] * 64);
    if (flakes > 0) {
      this.common(this.snow, frame, fog);
      gl.uniform3f(this.snow.u('uBox'), SNOW_BOX[0], SNOW_BOX[1], SNOW_BOX[2]);
      gl.uniform3f(this.snow.u('uDrift'), this.drift[0], this.drift[1], this.drift[2]);
      const ahead = SNOW_BOX[0] * 0.36;
      gl.uniform3f(this.snow.u('uCentre'), rig.eye[0] + rig.forward[0] * ahead, rig.eye[1] + rig.forward[1] * ahead, rig.eye[2] + rig.forward[2] * ahead);
      gl.uniform3f(this.snow.u('uForward'), rig.forward[0], rig.forward[1], rig.forward[2]);
      gl.uniform1f(this.snow.u('uPoint'), rig.pixelsPerUnit(1) * dpr * (frame.flakeSize ?? 1));
      gl.uniform1f(this.snow.u('uStrength'), (0.85 - 0.2 * storm) * (1 - 0.5 * light.night));
      gl.bindVertexArray(this.snowVao);
      gl.drawArrays(gl.POINTS, 0, flakes);
      calls++;
    }
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);

    if (timer && this.query) {
      gl.endQuery(timer.TIME_ELAPSED_EXT);
      this.pending = this.query;
      this.query = null;
    } else if (this.pending && this.timer) {
      if (gl.getQueryParameter(this.pending, gl.QUERY_RESULT_AVAILABLE)) {
        if (!gl.getParameter(this.timer.GPU_DISJOINT_EXT)) stats.gpuMs = (gl.getQueryParameter(this.pending, gl.QUERY_RESULT) as number) / 1e6;
        gl.deleteQuery(this.pending);
        this.pending = null;
      }
    }
    stats.triangles = triangles;
    stats.drawCalls = calls;
    stats.chunks = drawn;
    stats.trees = this.treeCount;
    stats.solidTrees = this.solidTreeCount;
    stats.sprites = list.count;
    stats.figures = frame.figures?.figures ?? 0;
    stats.morning = frame.light?.morning ?? 0;
    stats.noon = frame.light?.noon ?? 0;
    stats.night = light.night;
    stats.lamp = this.lamp[3];
    stats.beacon = this.beacon[3];
    stats.beaconWide = this.beacon[2];
    stats.beaconAt = [this.beacon[0] / this.canvas.width, 1 - this.beacon[1] / this.canvas.height];
    list.count = own;
    stats.flakes = flakes;
    stats.width = this.canvas.width;
    stats.height = this.canvas.height;
    stats.scale = this.scale;
    stats.frames++;
    stats.drawMs += (performance.now() - started - stats.drawMs) * (stats.frames < 4 ? 1 : 0.1);
  }

  /** Draws a frame and waits for the GPU to finish it. For the browser checks. */
  timeFrame(frame: ChaseFrame): number {
    if (this.lost) return 0;
    const started = performance.now();
    this.render(frame);
    this.gl.finish();
    return performance.now() - started;
  }

  /** Runs of sprites that share a picture and a way of being drawn: sheet, first quad, quads, kind (0 standing, 1 on the snow, 2 on top). */
  private readonly runs: number[] = [];

  /** Sorts the frame's sprites far to near and lays their vertices out for one upload. */
  private collect(): void {
    const list = this.sprites;
    const q = list.quads;
    const n = list.count;
    const order = this.order;
    for (let i = 0; i < n; i++) order[i] = i;
    order.subarray(0, n).sort((a, b) => q[b * QUAD + 21] - q[a * QUAD + 21]);
    const out = this.spriteData;
    const runs = this.runs;
    runs.length = 0;
    const corner = [0, 1, 2, 0, 2, 3];
    const us = [12, 14, 14, 12];
    const vs = [13, 13, 15, 15];
    for (let i = 0; i < n; i++) {
      const at = order[i] * QUAD;
      for (let k = 0; k < 6; k++) {
        const c = corner[k];
        const o = (i * 6 + k) * SPRITE_VERTEX;
        out[o] = q[at + c * 3];
        out[o + 1] = q[at + c * 3 + 1];
        out[o + 2] = q[at + c * 3 + 2];
        out[o + 3] = q[at + us[c]];
        out[o + 4] = q[at + vs[c]];
        out[o + 5] = q[at + 16];
        out[o + 6] = q[at + 17];
        out[o + 7] = q[at + 18];
        out[o + 8] = q[at + 19];
      }
      const sheet = q[at + 20];
      const key = q[at + 21];
      const kind = key > 5e5 ? 1 : key < -5e5 ? 2 : 0;
      const last = runs.length - 4;
      if (last >= 0 && runs[last] === sheet && runs[last + 3] === kind) runs[last + 2]++;
      else runs.push(sheet, i, 1, kind);
    }
  }

  private inView(rig: ChaseRig, box: { x0: number; x1: number; y0: number; y1: number; lo: number; hi: number }): boolean {
    const m = rig.matrix;
    const o = rig.origin;
    let left = 0, right = 0, below = 0, above = 0, behind = 0;
    for (let k = 0; k < 8; k++) {
      const x = (k & 1 ? box.x1 : box.x0) - o[0];
      const y = (k & 2 ? box.y1 : box.y0) - o[1];
      const z = (k & 4 ? box.hi : box.lo) - o[2];
      const cx = m[0] * x + m[4] * y + m[8] * z + m[12];
      const cy = m[1] * x + m[5] * y + m[9] * z + m[13];
      const cw = m[3] * x + m[7] * y + m[11] * z + m[15];
      if (cx < -cw) left++;
      if (cx > cw) right++;
      if (cy < -cw) below++;
      if (cy > cw) above++;
      if (cw < 0) behind++;
    }
    return left < 8 && right < 8 && below < 8 && above < 8 && behind < 8;
  }

  dispose(): void {
    this.canvas.remove();
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.lost = true;
  }
}
