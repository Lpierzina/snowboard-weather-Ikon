// The Dimensional Map's terrain renderer: one small WebGL2 program set on its own canvas, under the
// game's canvas. It draws the mountain as a lit height mesh with the trees, buildings and lift standing
// on it, through the fixed camera in projection.ts. It knows nothing about the shift, the HUD or Phaser:
// it is handed a height grid and a camera, and the game works without it (see `TerrainRenderer.create`).

import { distanceToPolygonEdge, pointInPolygon, polygonBounds } from '../../sim/geometry';
import { hash2, smoothstep } from '../../sim/relief';
import { PLAY_BOUNDS, WORLD, ZONES, routeClearance } from '../../sim/resort';
import type { Heightfield, Shading, Sun } from './heightfield';
import { DRAPE } from './masks';
import type { MapProjection } from './projection';
import { SKY_FRAG, SKY_VERT, SPRITE_FRAG, SPRITE_VERT, STRUCTURE_FRAG, STRUCTURE_VERT, TERRAIN_FRAG, TERRAIN_VERT, VEHICLE_FRAG, VEHICLE_VERT } from './shaders';
import { MAP_MACHINE_SLOTS, MAP_MACHINE_VERTICES, MAP_SHADOW_VERTICES, MapVehicles, type MapMachines } from './vehicles';
import type { SpriteSheet } from './sprites';
import type { Standing } from './standing';
import { timber } from './standing';
import type { Structures } from './structures';

export type TerrainDetail = 'high' | 'low';

/** Renderer names that mean there is no graphics hardware behind WebGL. */
export const SOFTWARE = /swiftshader|llvmpipe|software|basic render/i;

/** Where the game's camera is on the map, and how the map is blended. */
export interface TerrainView {
  /** Centre of the screen, in map coordinates (the ones MapProjection.warp returns). */
  x: number;
  y: number;
  /** Screen pixels per map unit. */
  zoom: number;
  /** 0 top-down, 1 dimensional. */
  t: number;
  /** Size of the game canvas in CSS pixels. */
  width: number;
  height: number;
  /** 0 clear, 1 full storm. */
  storm: number;
  /** The machines to stand on the map as solids. Left out or null, the map is drawn without any. */
  machines?: MapMachines | null;
}

export interface TerrainAssets {
  field: Heightfield;
  shading: Shading;
  projection: MapProjection;
  sun: Sun;
  standing: readonly Standing[];
  sheet: SpriteSheet;
  structures: Structures;
  /** Roads, runs and pads, and the shadows of what stands on the snow, both over the DRAPE rectangle. */
  decal: HTMLCanvasElement;
  shade: HTMLCanvasElement;
}

export interface TerrainStats {
  triangles: number;
  sceneryTriangles: number;
  sprites: number;
  drawCalls: number;
  /** CPU time of the last frame's draw calls, in milliseconds. GPU time is not included. */
  drawMs: number;
  /** GPU time from EXT_disjoint_timer_query_webgl2, or null when the browser/driver cannot report it. */
  gpuMs: number | null;
  /** Approximate bytes held by terrain buffers and textures (driver/program overhead is not knowable). */
  gpuBytes: number;
  frames: number;
  gpu: string;
  software: boolean;
}

const ZONE_LIST = Object.values(ZONES).map((zone) => ({ polygon: zone.polygon, bounds: polygonBounds(zone.polygon) }));

const STRIDE = 20;
const INSTANCE_FLOATS = 16;
const STRUCTURE_FLOATS = 10;
interface GpuTimerExtension {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
}
/** Zoom range over which filler timber inside the resort gives way to the trees the game itself places. */
const FILL_FADE = { from: 0.3, to: 0.52 } as const;
/** The zoom past which a building's trim, frames and fittings are big enough on screen to be worth their triangles. */
const FINE_WORK = { high: 0.41, low: 0.9 } as const;

function compile(gl: WebGL2RenderingContext, type: number, source: string): WebGLShader {
  const shader = gl.createShader(type);
  if (!shader) throw new Error('shader');
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(`Terrain shader: ${gl.getShaderInfoLog(shader) ?? 'failed'}`);
  return shader;
}

class Program {
  readonly handle: WebGLProgram;
  private readonly at = new Map<string, WebGLUniformLocation | null>();

  constructor(
    private readonly gl: WebGL2RenderingContext,
    vert: string,
    frag: string,
  ) {
    const handle = gl.createProgram();
    if (!handle) throw new Error('program');
    gl.attachShader(handle, compile(gl, gl.VERTEX_SHADER, vert));
    gl.attachShader(handle, compile(gl, gl.FRAGMENT_SHADER, frag));
    gl.linkProgram(handle);
    if (!gl.getProgramParameter(handle, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(`Terrain program: ${gl.getProgramInfoLog(handle) ?? 'failed'}`);
    this.handle = handle;
  }

  uniform(name: string): WebGLUniformLocation | null {
    let at = this.at.get(name);
    if (at === undefined) {
      at = this.gl.getUniformLocation(this.handle, name);
      this.at.set(name, at);
    }
    return at;
  }
}

/**
 * How wild the ground is, 0..1: whether a steep slope here may show its rock. Fully outside the
 * terrain anyone rides; partly on the alpine ground between the zones and routes; not at all on a
 * zone or a route, which the field view shows as snow.
 */
function wildness(x: number, y: number): number {
  const outside = Math.max(PLAY_BOUNDS.minX - x, x - PLAY_BOUNDS.maxX, PLAY_BOUNDS.minY - y, y - PLAY_BOUNDS.maxY);
  const beyond = smoothstep(-30, 110, outside);
  if (beyond >= 1 || y > 2400) return beyond;
  const p = { x, y };
  let clear = -routeClearance(p);
  for (const zone of ZONE_LIST) {
    const b = zone.bounds;
    if (x < b.minX - 80 || x > b.maxX + 80 || y < b.minY - 80 || y > b.maxY + 80) continue;
    const edge = distanceToPolygonEdge(p, zone.polygon);
    clear = Math.min(clear, pointInPolygon(p, zone.polygon) ? -edge : edge);
  }
  return Math.max(beyond, 0.6 * smoothstep(10, 80, clear));
}

/** A tiling value-noise texture: red is the value, green and blue its slope east and south. */
function noiseTexture(size: number): Uint8Array {
  const value = new Float32Array(size * size);
  let seed = 0x9e3779b9;
  const random = (): number => {
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    return ((seed >>> 0) % 100000) / 100000;
  };
  let amplitude = 1;
  let total = 0;
  for (let cells = 4; cells <= size / 2; cells *= 2) {
    const lattice = new Float32Array(cells * cells);
    for (let i = 0; i < lattice.length; i++) lattice[i] = random();
    const span = size / cells;
    for (let y = 0; y < size; y++) {
      const gy = y / span;
      const y0 = Math.floor(gy);
      const fy = gy - y0;
      const sy = fy * fy * (3 - 2 * fy);
      for (let x = 0; x < size; x++) {
        const gx = x / span;
        const x0 = Math.floor(gx);
        const fx = gx - x0;
        const sx = fx * fx * (3 - 2 * fx);
        const a = lattice[(y0 % cells) * cells + (x0 % cells)];
        const b = lattice[(y0 % cells) * cells + ((x0 + 1) % cells)];
        const c = lattice[((y0 + 1) % cells) * cells + (x0 % cells)];
        const d = lattice[((y0 + 1) % cells) * cells + ((x0 + 1) % cells)];
        value[y * size + x] += amplitude * (a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy);
      }
    }
    total += amplitude;
    amplitude *= 0.55;
  }
  const out = new Uint8Array(size * size * 4);
  const at = (x: number, y: number): number => value[((y + size) % size) * size + ((x + size) % size)] / total;
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const o = (y * size + x) * 4;
      const v = at(x, y);
      out[o] = Math.round(255 * Math.max(0, Math.min(1, (v - 0.5) * 1.9 + 0.5)));
      out[o + 1] = Math.round(255 * Math.max(0, Math.min(1, 0.5 + (at(x + 1, y) - at(x - 1, y)) * 9)));
      out[o + 2] = Math.round(255 * Math.max(0, Math.min(1, 0.5 + (at(x, y + 1) - at(x, y - 1)) * 9)));
      out[o + 3] = 255;
    }
  }
  return out;
}

export class TerrainRenderer {
  readonly canvas: HTMLCanvasElement;
  readonly stats: TerrainStats = { triangles: 0, sceneryTriangles: 0, sprites: 0, drawCalls: 0, drawMs: 0, gpuMs: null, gpuBytes: 0, frames: 0, gpu: '', software: false };
  /** True while the browser has taken the GL context away. The game shows the classic map meanwhile. */
  lost = false;

  private readonly gl: WebGL2RenderingContext;
  private detail: TerrainDetail;
  private terrain!: Program;
  private structures!: Program;
  private sprites!: Program;
  private sky!: Program;
  private vehicles!: Program;
  private vehicleVao!: WebGLVertexArrayObject;
  private vehicleBuffer!: WebGLBuffer;
  /** The machines on the map, and the build of each one's mesh that the GPU holds. */
  private readonly machines = new MapVehicles();
  private readonly machineSent = new Int32Array(MAP_MACHINE_SLOTS).fill(-1);
  private terrainVao!: WebGLVertexArrayObject;
  private structureVao!: WebGLVertexArrayObject;
  private spriteVao!: WebGLVertexArrayObject;
  private skyVao!: WebGLVertexArrayObject;
  private indexBuffer!: WebGLBuffer;
  private indexCount = 0;
  private indexDetail: TerrainDetail | null = null;
  private textures: { decal: WebGLTexture; shadow: WebGLTexture; noise: WebGLTexture; sheet: WebGLTexture } | null = null;
  private readonly vertices: ArrayBuffer;
  private readonly instances: Float32Array;
  private readonly instanceCount: number;
  private readonly lowInstanceCount: number;
  private last = '';
  private readonly onLost: (e: Event) => void;
  private readonly onRestored: () => void;
  private timerExt: GpuTimerExtension | null = null;
  private timerQueries: WebGLQuery[] = [];

  /**
   * Builds the renderer, or returns null where it cannot be built: no WebGL2, a blocked context, a
   * shader the driver rejects. Null is an ordinary answer, and the caller keeps the classic map.
   */
  static create(assets: TerrainAssets, detail: TerrainDetail): TerrainRenderer | null {
    try {
      const canvas = document.createElement('canvas');
      const gl = canvas.getContext('webgl2', { alpha: false, antialias: true, depth: true, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false });
      if (!gl) return null;
      return new TerrainRenderer(canvas, gl, assets, detail);
    } catch (error) {
      console.warn('Dimensional Map unavailable; using the classic map.', error);
      return null;
    }
  }

  private constructor(
    canvas: HTMLCanvasElement,
    gl: WebGL2RenderingContext,
    private readonly assets: TerrainAssets,
    detail: TerrainDetail,
  ) {
    this.canvas = canvas;
    this.gl = gl;
    this.detail = detail;
    canvas.className = 'terrain3d';
    canvas.setAttribute('aria-hidden', 'true');

    const info = gl.getExtension('WEBGL_debug_renderer_info');
    this.stats.gpu = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? '');
    this.stats.software = SOFTWARE.test(this.stats.gpu);

    this.vertices = this.buildVertices();
    const built = this.buildInstances();
    this.instances = built.data;
    this.instanceCount = built.count;
    this.lowInstanceCount = built.lowCount;
    this.build();

    this.onLost = (e) => {
      e.preventDefault();
      this.lost = true;
    };
    this.onRestored = () => {
      try {
        this.build();
        this.lost = false;
        this.last = '';
      } catch {
        this.lost = true;
      }
    };
    canvas.addEventListener('webglcontextlost', this.onLost);
    canvas.addEventListener('webglcontextrestored', this.onRestored);
  }

  /** One vertex per grid point: position, normal, and the four shading terms. */
  private buildVertices(): ArrayBuffer {
    const { field, shading } = this.assets;
    const { nx, ny } = field;
    const buffer = new ArrayBuffer(nx * ny * STRIDE);
    const view = new DataView(buffer);
    for (let j = 0; j < ny; j++) {
      const y = field.ys.coords[j];
      for (let i = 0; i < nx; i++) {
        const x = field.xs.coords[i];
        const k = j * nx + i;
        const o = k * STRIDE;
        view.setFloat32(o, x, true);
        view.setFloat32(o + 4, y, true);
        view.setFloat32(o + 8, field.heights[k], true);
        view.setInt8(o + 12, shading.normals[k * 3]);
        view.setInt8(o + 13, shading.normals[k * 3 + 1]);
        view.setInt8(o + 14, shading.normals[k * 3 + 2]);
        view.setInt8(o + 15, Math.round(127 * wildness(x, y)));
        view.setUint8(o + 16, shading.occlusion[k]);
        view.setUint8(o + 17, field.rock[k]);
        view.setUint8(o + 18, Math.round(255 * Math.max(0, Math.min(1, timber(x, y)))));
        view.setUint8(o + 19, shading.sunlight[k]);
      }
    }
    return buffer;
  }

  private buildInstances(): { data: Float32Array; count: number; lowCount: number } {
    const { field, shading, standing, sheet } = this.assets;
    const data = new Float32Array(standing.length * INSTANCE_FLOATS);
    let n = 0;
    let lowCount = 0;
    // Both detail modes share one buffer. Higher-density fillers sit after the common prefix.
    for (const s of [...standing.filter((s) => s.fill < 2), ...standing.filter((s) => s.fill === 2)]) {
      const f = sheet.frames.get(s.name);
      if (!f) continue;
      const o = n * INSTANCE_FLOATS;
      const u = field.xs.index(s.x);
      const v = field.ys.index(s.y);
      const sun = shading.sunlight[Math.round(v) * field.nx + Math.round(u)] / 255;
      const rx = Math.round(s.x * 17);
      const ry = Math.round(s.y * 13);
      const yaw = (hash2(rx + 79, ry) - 0.5) * 1.18;
      const width = 0.85 + 0.32 * hash2(rx, ry + 43);
      const tint = hash2(rx + 3, ry + 7);
      data.set([s.x, s.y, field.sample(s.x, s.y), s.scale, f.u0, f.v0, f.u1, f.v1, f.w, f.h * (s.rise ?? 1), yaw, f.oy, width, s.fill, sun, tint], o);
      n++;
      if (s.fill < 2) lowCount++;
    }
    return { data: data.subarray(0, n * INSTANCE_FLOATS), count: n, lowCount };
  }

  /** Every GL object. Runs once at the start and again if the context comes back after being lost. */
  private build(): void {
    const gl = this.gl;
    this.timerExt = gl.getExtension('EXT_disjoint_timer_query_webgl2') as GpuTimerExtension | null;
    this.timerQueries.length = 0;
    this.terrain = new Program(gl, TERRAIN_VERT, TERRAIN_FRAG);
    this.structures = new Program(gl, STRUCTURE_VERT, STRUCTURE_FRAG);
    this.sprites = new Program(gl, SPRITE_VERT, SPRITE_FRAG);
    this.sky = new Program(gl, SKY_VERT, SKY_FRAG);
    this.vehicles = new Program(gl, VEHICLE_VERT, VEHICLE_FRAG);

    const vao = (): WebGLVertexArrayObject => {
      const v = gl.createVertexArray();
      if (!v) throw new Error('vertex array');
      return v;
    };
    const buffer = (): WebGLBuffer => {
      const b = gl.createBuffer();
      if (!b) throw new Error('buffer');
      return b;
    };

    this.terrainVao = vao();
    gl.bindVertexArray(this.terrainVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer());
    gl.bufferData(gl.ARRAY_BUFFER, this.vertices, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 3, gl.FLOAT, false, STRIDE, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.BYTE, true, STRIDE, 12);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, STRIDE, 16);
    this.indexBuffer = buffer();
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer);
    this.indexDetail = null;

    this.structureVao = vao();
    gl.bindVertexArray(this.structureVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer());
    gl.bufferData(gl.ARRAY_BUFFER, this.assets.structures.vertices, gl.STATIC_DRAW);
    for (const [location, size, offset] of [[0, 3, 0], [1, 3, 12], [2, 4, 24]]) {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, STRUCTURE_FLOATS * 4, offset);
    }

    // The machines: a square for their shadows, then room for each one's mesh, sent as it is rebuilt.
    this.vehicleVao = vao();
    gl.bindVertexArray(this.vehicleVao);
    this.vehicleBuffer = buffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vehicleBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, MAP_MACHINE_VERTICES * STRUCTURE_FLOATS * 4, gl.DYNAMIC_DRAW);
    const square = new Float32Array(MAP_SHADOW_VERTICES * STRUCTURE_FLOATS);
    [-1, -1, 1, -1, 1, 1, -1, -1, 1, 1, -1, 1].forEach((value, i) => {
      square[(i >> 1) * STRUCTURE_FLOATS + (i & 1)] = value;
    });
    for (let i = 0; i < MAP_SHADOW_VERTICES; i++) square[i * STRUCTURE_FLOATS + 5] = 1;
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, square);
    for (const [location, size, offset] of [[0, 3, 0], [1, 3, 12], [2, 4, 24]]) {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, STRUCTURE_FLOATS * 4, offset);
    }
    this.machineSent.fill(-1);

    const quad = buffer();
    const corners = new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, corners, gl.STATIC_DRAW);
    this.spriteVao = vao();
    gl.bindVertexArray(this.spriteVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer());
    gl.bufferData(gl.ARRAY_BUFFER, this.instances, gl.STATIC_DRAW);
    for (let k = 0; k < 4; k++) {
      gl.enableVertexAttribArray(1 + k);
      gl.vertexAttribPointer(1 + k, 4, gl.FLOAT, false, INSTANCE_FLOATS * 4, k * 16);
      gl.vertexAttribDivisor(1 + k, 1);
    }

    this.skyVao = vao();
    gl.bindVertexArray(this.skyVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    const texture = (source: HTMLCanvasElement | null, pixels: Uint8Array | null, size: number, repeat: boolean, premultiply: boolean): WebGLTexture => {
      const t = gl.createTexture();
      if (!t) throw new Error('texture');
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply);
      if (source) gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, size, size, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      const wrap = repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE;
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
      return t;
    };
    this.textures = {
      decal: texture(this.assets.decal, null, 0, false, true),
      shadow: texture(this.assets.shade, null, 0, false, false),
      noise: texture(null, noiseTexture(256), 256, true, false),
      sheet: texture(this.assets.sheet.canvas, null, 0, false, true),
    };
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    this.updateMemoryEstimate();
  }

  private updateMemoryEstimate(): void {
    const mipBytes = (width: number, height: number): number => Math.ceil(width * height * 4 * (4 / 3));
    const { decal, shade, sheet } = this.assets;
    this.stats.gpuBytes =
      this.vertices.byteLength +
      this.instances.byteLength +
      this.assets.structures.vertices.byteLength +
      this.indexCount * 4 +
      mipBytes(decal.width, decal.height) +
      mipBytes(shade.width, shade.height) +
      mipBytes(sheet.canvas.width, sheet.canvas.height) +
      mipBytes(256, 256);
  }

  private resolveGpuTimers(): void {
    const ext = this.timerExt;
    if (!ext || this.timerQueries.length === 0) return;
    const disjoint = this.gl.getParameter(ext.GPU_DISJOINT_EXT) as boolean;
    while (this.timerQueries.length && this.gl.getQueryParameter(this.timerQueries[0], this.gl.QUERY_RESULT_AVAILABLE)) {
      const query = this.timerQueries.shift() as WebGLQuery;
      if (!disjoint) this.stats.gpuMs = (this.gl.getQueryParameter(query, this.gl.QUERY_RESULT) as number) / 1e6;
      this.gl.deleteQuery(query);
    }
    if (disjoint) this.stats.gpuMs = null;
  }

  /** Two triangles per grid cell; at low detail, per two-by-two block of cells. */
  private buildIndices(detail: TerrainDetail): void {
    const gl = this.gl;
    const { nx, ny } = this.assets.field;
    const step = detail === 'low' ? 2 : 1;
    const cols: number[] = [];
    const rows: number[] = [];
    for (let i = 0; i < nx - 1; i += step) cols.push(i);
    cols.push(nx - 1);
    for (let j = 0; j < ny - 1; j += step) rows.push(j);
    rows.push(ny - 1);
    const indices = new Uint32Array((cols.length - 1) * (rows.length - 1) * 6);
    let o = 0;
    for (let r = 0; r < rows.length - 1; r++) {
      for (let c = 0; c < cols.length - 1; c++) {
        const a = rows[r] * nx + cols[c];
        const b = rows[r] * nx + cols[c + 1];
        const d = rows[r + 1] * nx + cols[c];
        const e = rows[r + 1] * nx + cols[c + 1];
        indices[o++] = a;
        indices[o++] = d;
        indices[o++] = b;
        indices[o++] = b;
        indices[o++] = d;
        indices[o++] = e;
      }
    }
    gl.bindVertexArray(this.terrainVao);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.indexBuffer);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    this.indexCount = indices.length;
    this.indexDetail = detail;
    this.stats.triangles = indices.length / 3;
    this.updateMemoryEstimate();
  }

  setDetail(detail: TerrainDetail): void {
    if (detail === this.detail) return;
    this.detail = detail;
    this.last = '';
  }

  getDetail(): TerrainDetail {
    return this.detail;
  }

  /** Draws the mountain for this camera. Does nothing when the last frame drawn was the same picture. */
  render(view: TerrainView): void {
    if (this.lost || !this.textures) return;
    const gl = this.gl;
    // High detail draws at the display's own pixel density, within reason; low detail at one to one.
    const density = this.detail === 'high' && !this.stats.software ? Math.min(1.5, window.devicePixelRatio || 1) : 1;
    const width = Math.max(1, Math.round(view.width * density));
    const height = Math.max(1, Math.round(view.height * density));
    // The machines are brought up to this frame first: the picture is the same only if they are where they were.
    const field = this.assets.field;
    const solids = this.machines.stage(view.t > 0 ? view.machines : null, (x, y) => field.sample(x, y), this.assets.projection.exaggeration, view.zoom,
      this.stats.software ? 0.25 : this.detail === 'low' ? 1 / 20 : 0);
    const key = `${width}x${height}|${view.x.toFixed(2)}|${view.y.toFixed(2)}|${view.zoom.toFixed(5)}|${view.t.toFixed(4)}|${view.storm.toFixed(2)}|${this.detail}|${solids}`;
    if (key === this.last) return;
    this.last = key;
    this.resolveGpuTimers();
    const timer = this.timerExt ? gl.createQuery() : null;
    if (timer && this.timerExt) gl.beginQuery(this.timerExt.TIME_ELAPSED_EXT, timer);
    const started = performance.now();
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    if (this.indexDetail !== this.detail) this.buildIndices(this.detail);

    const p = this.assets.projection;
    const sun = this.assets.sun;
    const cam = [view.x, view.y, (2 * view.zoom) / view.width, (2 * view.zoom) / view.height] as const;
    const fade = 1 - smoothstep(FILL_FADE.from, FILL_FADE.to, view.zoom);
    const camera = (program: Program): void => {
      gl.uniform4f(program.uniform('uView'), p.focusX, p.focusY, p.focusH, p.z0);
      gl.uniform3f(program.uniform('uTilt'), p.sin, p.cos, p.exaggeration);
      gl.uniform4f(program.uniform('uCam'), cam[0], cam[1], cam[2], cam[3]);
      gl.uniform1f(program.uniform('uT'), view.t);
      gl.uniform4f(program.uniform('uBounds'), WORLD.width, WORLD.height, view.storm, 0);
    };
    const bind = (unit: number, texture: WebGLTexture, program: Program, name: string): void => {
      gl.activeTexture(gl.TEXTURE0 + unit);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.uniform1i(program.uniform(name), unit);
    };

    gl.viewport(0, 0, width, height);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    gl.clearColor(0.051, 0.086, 0.149, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    gl.depthFunc(gl.LEQUAL);
    gl.useProgram(this.terrain.handle);
    camera(this.terrain);
    gl.uniform4f(this.terrain.uniform('uDrape'), DRAPE.x, DRAPE.y, 1 / DRAPE.w, 1 / DRAPE.h);
    gl.uniform3f(this.terrain.uniform('uSun'), sun.x, sun.up, sun.y);
    gl.uniform2f(this.terrain.uniform('uShadowDetail'), fade < 0.1 ? 0 : fade, this.detail === 'high' ? 1 : 0);
    bind(0, this.textures.decal, this.terrain, 'uDecal');
    bind(1, this.textures.shadow, this.terrain, 'uShadow');
    bind(2, this.textures.noise, this.terrain, 'uNoise');
    gl.bindVertexArray(this.terrainVao);
    gl.drawElements(gl.TRIANGLES, this.indexCount, gl.UNSIGNED_INT, 0);

    const built = this.assets.structures;
    const structureVertices = view.zoom > FINE_WORK[this.detail] ? built.vertices.length / STRUCTURE_FLOATS : built.shellVertices;
    gl.useProgram(this.structures.handle);
    camera(this.structures);
    gl.uniform3f(this.structures.uniform('uSun'), sun.x, sun.up, sun.y);
    gl.bindVertexArray(this.structureVao);
    gl.drawArrays(gl.TRIANGLES, 0, structureVertices);

    // The machines: each one's shadow laid on the snow, then the machine itself. Their glass waits for the trees.
    const draws = this.machines.draws;
    let machineTriangles = 0;
    const machine = (glass: boolean): void => {
      for (const d of draws) {
        const mesh = d.machine.mesh;
        const first = glass ? mesh.opaque : 0;
        const count = Math.min(glass ? mesh.count - mesh.opaque : mesh.opaque, d.capacity - first);
        if (count <= 0) continue;
        gl.uniform4f(this.vehicles.uniform('uBase'), d.x, d.y, d.ground, d.scale);
        gl.drawArrays(gl.TRIANGLES, d.first + first, count);
        machineTriangles += count / 3;
      }
    };
    if (draws.length) {
      gl.useProgram(this.vehicles.handle);
      camera(this.vehicles);
      gl.uniform3f(this.vehicles.uniform('uSun'), sun.x, sun.up, sun.y);
      gl.uniform1f(this.vehicles.uniform('uGlass'), 0);
      gl.bindVertexArray(this.vehicleVao);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.vehicleBuffer);
      for (const d of draws) {
        const mesh = d.machine.mesh;
        if (this.machineSent[d.slot] === d.machine.version) continue;
        this.machineSent[d.slot] = d.machine.version;
        gl.bufferSubData(gl.ARRAY_BUFFER, d.first * STRUCTURE_FLOATS * 4, mesh.data, 0, Math.min(mesh.count, d.capacity) * STRUCTURE_FLOATS);
      }
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.depthMask(false);
      for (const d of draws) {
        const m = d.machine;
        // Thrown a little away from the sun, as far as the machine is tall.
        const cast = d.shadow.width * 0.22;
        gl.uniform4f(this.vehicles.uniform('uBase'), d.x - sun.x * cast * d.scale, d.y - sun.y * cast * d.scale, d.ground, d.scale);
        gl.uniform4f(this.vehicles.uniform('uShadow'), d.shadow.length, d.shadow.width, Math.cos(m.heading), Math.sin(m.heading));
        gl.uniform4f(this.vehicles.uniform('uPlane'), m.plane[0], m.plane[1], m.plane[2], d.shadow.strength * view.t);
        gl.drawArrays(gl.TRIANGLES, 0, MAP_SHADOW_VERTICES);
      }
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.uniform4f(this.vehicles.uniform('uShadow'), 0, 0, 1, 0);
      machine(false);
    }

    // At depth 1 only uncovered sky pixels need the mountain impostor shader.
    gl.depthMask(false);
    gl.depthFunc(gl.EQUAL);
    gl.useProgram(this.sky.handle);
    gl.uniform4f(this.sky.uniform('uCam'), cam[0], cam[1], cam[2], cam[3]);
    gl.uniform2f(this.sky.uniform('uSize'), width, height);
    gl.uniform4f(this.sky.uniform('uSky'), p.worldBox.minY, view.storm, view.t, 0);
    gl.uniform3f(this.sky.uniform('uSun'), sun.x, sun.up, sun.y);
    bind(0, this.textures.noise, this.sky, 'uNoise');
    gl.bindVertexArray(this.skyVao);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    gl.depthMask(true);
    gl.depthFunc(gl.LEQUAL);

    // Cutout foliage writes depth at its real tree-card surface. Only High at close zoom adds
    // a second crown plane; at the resort fit and on Low, each instance is two triangles.
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.useProgram(this.sprites.handle);
    camera(this.sprites);
    gl.uniform1f(this.sprites.uniform('uFill'), fade);
    gl.uniform3f(this.sprites.uniform('uSun'), sun.x, sun.up, sun.y);
    bind(0, this.textures.sheet, this.sprites, 'uSheet');
    gl.bindVertexArray(this.spriteVao);
    const instances = this.detail === 'low' ? this.lowInstanceCount : this.instanceCount;
    const cornersDrawn = this.detail === 'high' && view.zoom > 0.41 ? 12 : 6;
    gl.drawArraysInstanced(gl.TRIANGLES, 0, cornersDrawn, instances);
    if (draws.length) {
      gl.depthMask(false);
      gl.useProgram(this.vehicles.handle);
      gl.uniform1f(this.vehicles.uniform('uGlass'), 1);
      gl.bindVertexArray(this.vehicleVao);
      machine(true);
    }
    gl.bindVertexArray(null);
    gl.depthMask(true);

    this.stats.sprites = instances;
    this.stats.sceneryTriangles = structureVertices / 3 + cornersDrawn / 3 * instances + 2 + machineTriangles + draws.length * 2;
    this.stats.drawCalls = 4 + draws.length * 3;
    this.stats.drawMs = performance.now() - started;
    this.stats.frames++;
    if (timer && this.timerExt) {
      gl.endQuery(this.timerExt.TIME_ELAPSED_EXT);
      this.timerQueries.push(timer);
    }
  }

  /** Blocks until the GPU has finished, and returns how long the whole frame took. For measurements only. */
  timeFrame(view: TerrainView): number {
    this.last = '';
    const started = performance.now();
    this.render(view);
    const pixel = new Uint8Array(4);
    this.gl.readPixels(0, 0, 1, 1, this.gl.RGBA, this.gl.UNSIGNED_BYTE, pixel);
    return performance.now() - started;
  }

  dispose(): void {
    this.canvas.removeEventListener('webglcontextlost', this.onLost);
    this.canvas.removeEventListener('webglcontextrestored', this.onRestored);
    for (const query of this.timerQueries) this.gl.deleteQuery(query);
    this.timerQueries.length = 0;
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
    this.canvas.remove();
  }
}
