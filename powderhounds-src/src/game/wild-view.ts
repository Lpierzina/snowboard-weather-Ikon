// The Wild Mountain as the Classic map draws it: its own ground, painted from its own terrain (height, rock, forest,
// the landing zones and the four lines), and its own trees from its own scenery stream. Nothing here is the resort's
// art moved or stretched. It is built the first time the party is over the Wild Mountain and released when the
// scenario ends, so the resort's map carries none of it.

import type Phaser from 'phaser';
import type { Vec } from '../sim/geometry';
import { clamp } from '../sim/geometry';
import { withRegion, type RegionDebris, type RegionTerrain } from '../sim/region';
import { LANDING_ZONES, LANDING_ZONE_IDS, WILD, WILD_PLAY, WILD_ROUTES, WILD_ROUTE_IDS, WILD_TERRAIN, inCouloir, onCouloirIce, wildDebris } from '../sim/wild-mountain';
import { HUCK_BANDS, LETHAL_CLIFFS, WILD_DROPS, type HuckBand, type LethalCliff, type WildDrop } from '../sim/wild-hazards';
import { treeFrame } from './art/species';

/** World units per ground pixel. Coarser than the resort's: the mountain is twice the size and seen from higher. */
export const WILD_TEXEL = 4;
/** World units per terrain sample. The painted ground is smoothed up from this. */
const SAMPLE = 16;

/**
 * What a big mountain brings to the Classic map: its terrain, its size, its lines and pads, what lies on its snow and
 * what drops off it, the names on it, and anything of its own painted over the ground (a creek, a road, a lodge).
 * The Wild Mountain and Titan Mountain are each one of these; nothing of one is drawn on the other.
 */
export interface MountainSpec {
  key: string;
  terrain: RegionTerrain;
  size: { width: number; height: number };
  play: { minX: number; maxX: number; minY: number; maxY: number };
  /** A cast over the snow at a point: the couloir's polish, a creek's water. */
  tint?(x: number, y: number, c: number[]): number[];
  lines: readonly { line: readonly Vec[]; red: boolean }[];
  pads: readonly { pos: Vec; pad: number; clear: number; name: string }[];
  /** Painted over the ground after the lines and pads, in ground pixels (`k` world units each). */
  paint?(ctx: CanvasRenderingContext2D, k: number): void;
  debris(): readonly RegionDebris[];
  cliffs: readonly LethalCliff[];
  bands: readonly HuckBand[];
  /** How a band is named on the map: a huck that wants a trick to land, or a steep landing to ride away from. */
  bandName(h: HuckBand): string;
  drops: readonly WildDrop[];
  /** The names beyond the pads, cliffs and bands, with whether each shows on the close view. */
  names(): readonly { text: string; at: Vec; major: boolean }[];
}

export const WILD_VIEW: MountainSpec = {
  key: 'wild-ground',
  terrain: WILD_TERRAIN,
  size: WILD,
  play: WILD_PLAY,
  tint: (x, y, c) => {
    let out = c;
    if (inCouloir({ x, y })) out = mix(out, [120, 132, 156], 0.2);
    // The ice at the couloir's foot: a hard blue-grey sheen where everything that slid down it has polished it.
    if (onCouloirIce({ x, y })) out = mix(out, [158, 186, 214], 0.45);
    return out;
  },
  lines: WILD_ROUTE_IDS.map((id) => ({ line: WILD_ROUTES[id].line, red: id === 'black-fang' })),
  pads: LANDING_ZONE_IDS.map((id) => LANDING_ZONES[id]),
  debris: wildDebris,
  cliffs: LETHAL_CLIFFS,
  bands: HUCK_BANDS,
  bandName: (h) => `${h.name} · huck: trick to land`,
  drops: WILD_DROPS,
  names: () => {
    const seen = new Set(LANDING_ZONE_IDS.map((id) => LANDING_ZONES[id].name));
    const out: { text: string; at: Vec; major: boolean }[] = [];
    for (const id of WILD_ROUTE_IDS) {
      for (const stop of WILD_ROUTES[id].stops) {
        if (seen.has(stop.name)) continue;
        seen.add(stop.name);
        out.push({ text: stop.name, at: stop.pos, major: false });
      }
    }
    return out;
  },
};

type Img = Phaser.GameObjects.Image;

/** Light from the north-west, as on the resort's map. */
const LIGHT = { x: -0.55, y: -0.62, z: 0.56 };

function hex(c: string): [number, number, number] {
  const n = Number.parseInt(c.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

const SNOW_LIT = hex('#f6f9fd');
const SNOW_SHADE = hex('#93a9c4');
const ROCK_LIT = hex('#8d8784');
const ROCK_SHADE = hex('#3f3d44');
const FOREST_FLOOR = hex('#c9d4de');
const OUTSIDE = hex('#7d8ea6');

const mix = (a: readonly number[], b: readonly number[], t: number): number[] => a.map((v, i) => v + (b[i] - v) * t);

/** A terrain sample: the snow's colour (shaded, under the timber, dimmer outside play), how lit the slope is, and
 *  whether it is rock. Rock is kept apart so its edges can be drawn sharp at the ground's own resolution. */
function groundSample(spec: MountainSpec, x: number, y: number): { snow: number[]; lit: number; rock: boolean } {
  const t = spec.terrain;
  const h = t.terrainHeight(x, y);
  const dx = (t.terrainHeight(x + SAMPLE, y) - t.terrainHeight(x - SAMPLE, y)) / (2 * SAMPLE);
  const dy = (t.terrainHeight(x, y + SAMPLE) - t.terrainHeight(x, y - SAMPLE)) / (2 * SAMPLE);
  // Heights are in the same units as the ground, so the normal is read straight off the gradient, exaggerated a
  // little so the relief reads from above.
  const nx = -dx * 1.8;
  const ny = -dy * 1.8;
  const len = Math.hypot(nx, ny, 1);
  const lit = clamp((nx * LIGHT.x + ny * LIGHT.y + LIGHT.z) / len / 0.9, 0, 1);
  let c = mix(SNOW_SHADE, SNOW_LIT, 0.45 + lit * 0.55);
  const forest = t.forestDensity(x, y);
  if (forest > 0.05) c = mix(c, FOREST_FLOOR, clamp(forest, 0, 1) * 0.55);
  // A faint cool cast with height: the high snow is wind-polished, the valley softer.
  c = mix(c, [226, 236, 248], clamp((h - 2000) / 3000, 0, 1) * 0.25);
  if (spec.tint) c = spec.tint(x, y, c);
  return { snow: c, lit, rock: t.inRock({ x, y }) };
}

/** A fixed hash of a ground pixel, 0..1: the grain in the snow and the ragged edge of the rock. */
function grain(i: number, j: number): number {
  let n = (i * 374761393 + j * 668265263) | 0;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
}

function canvas(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('No 2D canvas for the Wild Mountain');
  return { canvas: c, ctx };
}

function path(ctx: CanvasRenderingContext2D, points: readonly Vec[], k: number): void {
  ctx.beginPath();
  points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x / k, p.y / k) : ctx.lineTo(p.x / k, p.y / k)));
}

/** The whole ground of a big mountain, one canvas, at WILD_TEXEL world units a pixel. */
export function paintWildGround(spec: MountainSpec = WILD_VIEW): HTMLCanvasElement {
  return withRegion(spec.terrain, () => {
    const WILD = spec.size;
    const cols = Math.ceil(WILD.width / SAMPLE);
    const rows = Math.ceil(WILD.height / SAMPLE);
    // Two coarse layers, smoothed up to the ground's resolution: the snow's colour, and the rock's share and light.
    const snow = canvas(cols, rows);
    const rock = canvas(cols, rows);
    const snowData = snow.ctx.createImageData(cols, rows);
    const rockData = rock.ctx.createImageData(cols, rows);
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const g = groundSample(spec, (i + 0.5) * SAMPLE, (j + 0.5) * SAMPLE);
        const o = (j * cols + i) * 4;
        snowData.data[o] = g.snow[0];
        snowData.data[o + 1] = g.snow[1];
        snowData.data[o + 2] = g.snow[2];
        snowData.data[o + 3] = 255;
        rockData.data[o] = g.rock ? 255 : 0;
        rockData.data[o + 1] = Math.round(g.lit * 255);
        rockData.data[o + 3] = 255;
      }
    }
    snow.ctx.putImageData(snowData, 0, 0);
    rock.ctx.putImageData(rockData, 0, 0);
    const k = WILD_TEXEL;
    const w = Math.ceil(WILD.width / k);
    const hgt = Math.ceil(WILD.height / k);
    const big = canvas(w, hgt);
    const rockBig = canvas(w, hgt);
    for (const [src, dst] of [
      [snow, big],
      [rock, rockBig],
    ] as const) {
      dst.ctx.imageSmoothingEnabled = true;
      dst.ctx.imageSmoothingQuality = 'high';
      dst.ctx.drawImage(src.canvas, 0, 0, w, hgt);
    }
    // Per ground pixel: a little grain in the snow, and the rock drawn where its smoothed share passes a ragged
    // threshold, so outcrops have crisp broken edges rather than a blur.
    const px = big.ctx.getImageData(0, 0, w, hgt);
    const rk = rockBig.ctx.getImageData(0, 0, w, hgt).data;
    const d = px.data;
    const p = spec.play;
    for (let j = 0; j < hgt; j++) {
      const wy = (j + 0.5) * k;
      for (let i = 0; i < w; i++) {
        const o = (j * w + i) * 4;
        const n = grain(i, j);
        const share = rk[o] / 255 + (n - 0.5) * 0.45 + (grain(i >> 2, j >> 2) - 0.5) * 0.3;
        let r = d[o];
        let gg = d[o + 1];
        let b = d[o + 2];
        if (share > 0.5) {
          const lit = rk[o + 1] / 255;
          const c = mix(ROCK_SHADE, ROCK_LIT, clamp(lit + (n - 0.5) * 0.25, 0, 1));
          // A dusting of snow on the ledges, where the rock is only just rock.
          const dust = share < 0.62 ? 0.35 : 0;
          r = c[0] + (r - c[0]) * dust;
          gg = c[1] + (gg - c[1]) * dust;
          b = c[2] + (b - c[2]) * dust;
        } else {
          const tone = (n - 0.5) * 6;
          r += tone;
          gg += tone;
          b += tone;
        }
        const wx = (i + 0.5) * k;
        if (wx < p.minX || wx > p.maxX || wy < p.minY || wy > p.maxY) {
          r += (OUTSIDE[0] - r) * 0.45;
          gg += (OUTSIDE[1] - gg) * 0.45;
          b += (OUTSIDE[2] - b) * 0.45;
        }
        d[o] = r;
        d[o + 1] = gg;
        d[o + 2] = b;
      }
    }
    big.ctx.putImageData(px, 0, 0);
    const ctx = big.ctx;
    // The lines, faint, as a guide's map marks them: the couloir in red, the rest in blue.
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const r of spec.lines) {
      ctx.setLineDash([10, 8]);
      ctx.strokeStyle = r.red ? 'rgba(170, 40, 50, 0.45)' : 'rgba(40, 90, 160, 0.35)';
      ctx.lineWidth = 3;
      path(ctx, r.line, k);
      ctx.stroke();
    }
    ctx.setLineDash([]);
    // Landing zones: a trodden pad with its H, ringed by the clear area the pilot needs.
    for (const lz of spec.pads) {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.55)';
      ctx.beginPath();
      ctx.arc(lz.pos.x / k, lz.pos.y / k, lz.pad / k, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(230, 120, 30, 0.85)';
      ctx.lineWidth = 2.5;
      ctx.stroke();
      ctx.setLineDash([6, 6]);
      ctx.strokeStyle = 'rgba(230, 120, 30, 0.4)';
      ctx.beginPath();
      ctx.arc(lz.pos.x / k, lz.pos.y / k, lz.clear / k, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = 'rgba(200, 90, 20, 0.9)';
      ctx.font = `bold ${Math.round(lz.pad / k)}px sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('H', lz.pos.x / k, lz.pos.y / k + 1);
    }
    spec.paint?.(ctx, k);
    return big.canvas;
  });
}

/** The downed timber, the cliffs' lips and the small drops, on a graphics layer over the painted ground. */
function drawHazards(g: Phaser.GameObjects.Graphics, spec: MountainSpec): void {
  for (const d of spec.debris()) {
    if (d.kind === 'rock') {
      g.fillStyle(0x5d5a5e, 1);
      g.fillCircle(d.a.x, d.a.y, d.r);
      g.fillStyle(0xeef3fa, 0.9);
      g.fillCircle(d.a.x - d.r * 0.25, d.a.y - d.r * 0.3, d.r * 0.55);
      continue;
    }
    if (d.kind === 'stump' || d.kind === 'branches') {
      g.fillStyle(d.kind === 'stump' ? 0x5a3f2c : 0x6b5440, 0.9);
      g.fillCircle(d.a.x, d.a.y, d.r * (d.kind === 'stump' ? 1 : 0.8));
      continue;
    }
    // A trunk on the snow: dark bark, a line of snow along its top; a buried one shows as a low hump.
    const buried = d.kind === 'buried-log';
    g.lineStyle(d.r * 2, buried ? 0x8a7a6c : 0x4a3426, buried ? 0.55 : 1);
    g.lineBetween(d.a.x, d.a.y, d.b.x, d.b.y);
    g.lineStyle(d.r * 0.7, 0xf2f6fb, buried ? 0.7 : 0.85);
    g.lineBetween(d.a.x, d.a.y - d.r * 0.35, d.b.x, d.b.y - d.r * 0.35);
  }
  for (const c of spec.cliffs) {
    // The lip in dark rock with red ticks pointing over the drop: readable at any zoom and in any weather.
    g.lineStyle(7, 0x1c1a20, 0.9);
    g.strokePoints(c.edge as Vec[], false);
    g.lineStyle(4, 0xd8333f, 0.95);
    g.strokePoints(c.edge as Vec[], false);
    for (let i = 0; i < c.edge.length - 1; i++) {
      const a = c.edge[i];
      const b = c.edge[i + 1];
      const n = Math.max(1, Math.round(Math.hypot(b.x - a.x, b.y - a.y) / 22));
      for (let j = 0; j < n; j++) {
        const x = a.x + ((b.x - a.x) * j) / n;
        const y = a.y + ((b.y - a.y) * j) / n;
        g.lineBetween(x, y, x + c.toward.x * 16, y + c.toward.y * 16);
      }
    }
  }
  for (const h of spec.bands) {
    // A band to huck: the lip in amber over dark rock, with amber ticks down the face: a drop, not a death.
    g.lineStyle(7, 0x1c1a20, 0.85);
    g.strokePoints(h.edge as Vec[], false);
    g.lineStyle(4, 0xffb02e, 0.95);
    g.strokePoints(h.edge as Vec[], false);
    for (let i = 0; i < h.edge.length - 1; i += 2) g.lineBetween(h.edge[i].x, h.edge[i].y, h.edge[i].x + h.toward.x * 12, h.edge[i].y + h.toward.y * 12);
  }
  for (const d of spec.drops) {
    // A small drop: an amber bar across its lip, as wide as the step, with a chevron pointing down it.
    const ax = { x: d.forward.y, y: -d.forward.x };
    const half = d.width * 0.8;
    g.lineStyle(4, 0xffb02e, 0.95);
    g.lineBetween(d.lip.x - ax.x * half, d.lip.y - ax.y * half, d.lip.x + ax.x * half, d.lip.y + ax.y * half);
    const tip = { x: d.lip.x + d.forward.x * 12, y: d.lip.y + d.forward.y * 12 };
    g.lineBetween(d.lip.x - ax.x * 8, d.lip.y - ax.y * 8, tip.x, tip.y);
    g.lineBetween(d.lip.x + ax.x * 8, d.lip.y + ax.y * 8, tip.x, tip.y);
  }
}

/** A small overview of the Wild Mountain, for the minimap. */
export function wildMinimap(ground: HTMLCanvasElement, width = 160, size: { width: number; height: number } = WILD): HTMLCanvasElement {
  const height = Math.round((width * size.height) / size.width);
  const m = canvas(width, height);
  m.ctx.imageSmoothingEnabled = true;
  m.ctx.drawImage(ground, 0, 0, width, height);
  return m.canvas;
}

export interface WildViewHost {
  scene: Phaser.Scene;
  /** An atlas sprite in world coordinates, depth-sorted by its foot unless told otherwise. */
  sprite(name: string, x: number, y: number, depth?: number): Img;
  groundDepth: number;
  markDepth: number;
  labelDepth: number;
}

/** The Wild Mountain's ground and trees, shown while the party is on it and released when the scenario ends. */
export class WildView {
  private ground: Img | null = null;
  private trees: Img[] = [];
  /**
   * Every tree and rock the scenery stands, as the painted sprites of this view. The follow camera stands each of them
   * up itself, solid (chase/wild-site.ts), so it leaves these out of its picture: drawn as well, a tree was there twice.
   */
  readonly standing = new Set<object>();
  private marks: Phaser.GameObjects.Graphics | null = null;
  private hazards: Phaser.GameObjects.Graphics | null = null;
  private names: { text: Phaser.GameObjects.Text; at: Vec; major: boolean }[] = [];
  private shown = false;
  /** Trees inside the camera's view last frame, for the performance notes. */
  drawn = 0;
  /** How long the build took, for the performance notes. */
  buildMs = 0;
  minimap: HTMLCanvasElement | null = null;

  constructor(private readonly host: WildViewHost, readonly spec: MountainSpec = WILD_VIEW) {}

  get built(): boolean {
    return this.ground !== null;
  }

  build(): void {
    if (this.ground) return;
    const began = performance.now();
    const { scene } = this.host;
    const spec = this.spec;
    const KEY = spec.key;
    const art = paintWildGround(spec);
    this.minimap = wildMinimap(art, 160, spec.size);
    if (scene.textures.exists(KEY)) scene.textures.remove(KEY);
    scene.textures.addCanvas(KEY, art);
    this.ground = scene.add.image(0, 0, KEY).setOrigin(0, 0).setScale(WILD_TEXEL).setDepth(this.host.groundDepth);
    for (const p of spec.terrain.scenery()) {
      const name = p.kind === 'old-spruce' ? 'old-spruce' : p.kind === 'spruce' ? treeFrame(p.pos, p.variant) : `${p.kind}-${p.variant % 2}`;
      const img = this.host.sprite(name, p.pos.x, p.pos.y);
      img.setScale(img.scaleX * p.scale);
      this.trees.push(img);
      this.standing.add(img);
    }
    // What lies on the snow and stands out of it: the downed timber, the lip of each lethal cliff with ticks toward
    // the drop, and the small drops on the lines. Drawn once, where the rules put them and as large as they are.
    this.hazards = scene.add.graphics().setDepth(this.host.groundDepth + 1);
    drawHazards(this.hazards, spec);
    // Live marks over the painted ground: a landing zone the weather has closed, and the next stop on the line.
    this.marks = scene.add.graphics().setDepth(this.host.markDepth);
    const name = (text: string, at: Vec, major: boolean): void => {
      const t = scene.add
        .text(at.x, at.y, text, { fontFamily: 'Inter, system-ui, sans-serif', fontSize: major ? '15px' : '12px', fontStyle: 'bold', color: '#ffffff', stroke: '#1c2b46', strokeThickness: 4 })
        .setOrigin(0.5, -0.9)
        .setDepth(this.host.labelDepth);
      this.names.push({ text: t, at, major });
    };
    for (const lz of spec.pads) name(lz.name, lz.pos, true);
    for (const c of spec.cliffs) name(`${c.name} · cliff`, c.edge[Math.floor(c.edge.length / 2)], false);
    for (const h of spec.bands) name(spec.bandName(h), h.edge[Math.floor(h.edge.length / 2)], false);
    for (const n of spec.names()) name(n.text, n.at, n.major);
    this.buildMs = performance.now() - began;
  }

  setVisible(on: boolean): void {
    this.shown = on;
    this.ground?.setVisible(on);
    this.marks?.setVisible(on);
    this.hazards?.setVisible(on);
    for (const n of this.names) n.text.setVisible(on);
    for (const t of this.trees) t.setVisible(on);
  }

  /**
   * Each frame on the Wild Mountain: only the trees in view are drawn, the names keep a readable size, closed landing
   * zones are crossed out with the reason in the panel, and the next stop is ringed.
   */
  sync(view: { zoom: number; seen: Phaser.Geom.Rectangle; closed: readonly Vec[]; next: Vec | null; map: boolean }): void {
    if (!this.shown) return;
    const pad = 160;
    const { seen } = view;
    let drawn = 0;
    for (const t of this.trees) {
      const on = t.x > seen.x - pad && t.x < seen.right + pad && t.y > seen.y - pad && t.y < seen.bottom + pad * 2;
      if (t.visible !== on) t.setVisible(on);
      if (on) drawn++;
    }
    this.drawn = drawn;
    const scale = clamp(1 / view.zoom, 1, 9);
    for (const n of this.names) {
      n.text.setScale(scale);
      // On the close view the minor names wait for a stop of their own; on the map every name shows.
      n.text.setVisible(n.major || view.map || view.zoom < 0.6);
    }
    const g = this.marks;
    if (!g) return;
    g.clear();
    for (const at of view.closed) {
      const r = 34 * Math.max(1, scale * 0.6);
      g.lineStyle(6 * Math.max(1, scale * 0.5), 0xd8333f, 0.9);
      g.lineBetween(at.x - r, at.y - r, at.x + r, at.y + r);
      g.lineBetween(at.x - r, at.y + r, at.x + r, at.y - r);
    }
    if (view.next) {
      g.lineStyle(3 * Math.max(1, scale * 0.6), 0xffb02e, 0.95);
      g.strokeCircle(view.next.x, view.next.y, 60 * Math.max(1, scale * 0.4));
    }
  }

  /** Trees and props, for the count in the performance notes. */
  get count(): number {
    return this.trees.length;
  }

  destroy(): void {
    this.ground?.destroy();
    for (const t of this.trees) t.destroy();
    this.trees = [];
    this.standing.clear();
    this.marks?.destroy();
    this.marks = null;
    this.hazards?.destroy();
    this.hazards = null;
    for (const n of this.names) n.text.destroy();
    this.names = [];
    this.ground = null;
    this.minimap = null;
    if (this.host.scene.textures.exists(this.spec.key)) this.host.scene.textures.remove(this.spec.key);
  }
}
