// The Valley Road as the Classic map draws it: its own ground painted from its own terrain, the half-plowed road and
// the frozen creek laid over it, and its own trees. Built when a road run starts and released when the scenario ends.

import type Phaser from 'phaser';
import type { Vec } from '../sim/geometry';
import { clamp } from '../sim/geometry';
import { BANKS, CREEK_CROSSINGS, ROAD, ROAD_END, HILL_ROCK, PILLOWS, ROAD_START, VALLEY, VALLEY_PLAY, creekLines, hillLine, cutLines, cutShapes, jumpIns, roadLine, roadPoint, valleyForest, valleyHeight, valleyScenery } from '../sim/valley-road';
import { treeFrame } from './art/species';

/** World units per ground pixel. */
export const VALLEY_TEXEL = 4;
const SAMPLE = 16;
const KEY = 'valley-ground';

type Img = Phaser.GameObjects.Image;

const LIGHT = { x: -0.55, y: -0.62, z: 0.56 };
const SNOW_LIT = [246, 249, 253];
const SNOW_SHADE = [147, 169, 196];
const FOREST_FLOOR = [201, 212, 222];
const OUTSIDE = [125, 142, 166];

const mix = (a: readonly number[], b: readonly number[], t: number): number[] => a.map((v, i) => v + (b[i] - v) * t);

function trace(ctx: CanvasRenderingContext2D, points: readonly Vec[]): void {
  ctx.beginPath();
  points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
}

/**
 * The road and the creek, drawn in world units onto whatever the caller has set up: the map's ground, or the follow
 * camera's painted snow. The creek's ice first, then the soft shoulders, the packed lane, the two ruts the sleds
 * have worn, and an orange line across the road where it takes off over each crossing.
 */
export function paintValleyRoad(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  for (const line of creekLines()) {
    // Water, not a way through: a shadowed cut bank, dark teal ice that no packed snow is the colour of, open black
    // water showing in broken leads down the middle, and a ragged white rim of shelf ice along both edges.
    trace(ctx, line);
    ctx.strokeStyle = 'rgba(74,98,128,0.5)';
    ctx.lineWidth = ROAD.creek.bank * 2;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(52,118,140,0.96)';
    ctx.lineWidth = ROAD.creek.half * 2;
    ctx.stroke();
    ctx.strokeStyle = 'rgba(92,168,186,0.8)';
    ctx.lineWidth = ROAD.creek.half * 1.2;
    ctx.stroke();
    ctx.lineCap = 'butt';
    ctx.strokeStyle = 'rgba(14,38,58,0.9)';
    ctx.lineWidth = ROAD.creek.half * 0.42;
    ctx.setLineDash([54, 38, 20, 62]);
    ctx.stroke();
    ctx.setLineDash([]);
    ctx.lineCap = 'round';
    // Shelf ice and cracks: short white strokes off both edges, placed by where they are so they never move.
    ctx.strokeStyle = 'rgba(240,248,253,0.85)';
    ctx.lineWidth = 2.5;
    ctx.beginPath();
    for (let i = 1; i < line.length - 1; i++) {
      const a = line[i - 1];
      const b = line[i + 1];
      const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const nx = -(b.y - a.y) / l;
      const ny = (b.x - a.x) / l;
      const tx = (b.x - a.x) / l;
      const ty = (b.y - a.y) / l;
      const side = i % 2 ? 1 : -1;
      const k = Math.abs(Math.sin(line[i].x * 0.37 + line[i].y * 0.11));
      const out = ROAD.creek.half * (0.98 - 0.1 * k);
      const inn = ROAD.creek.half * (0.42 + 0.3 * k);
      const lean = (k - 0.5) * ROAD.creek.half * 0.9;
      ctx.moveTo(line[i].x + nx * side * out, line[i].y + ny * side * out);
      ctx.lineTo(line[i].x + nx * side * inn + tx * lean, line[i].y + ny * side * inn + ty * lean);
    }
    ctx.stroke();
  }
  // The short cuts: a sled's width of packed snow through the timber, with a pair of poles where each leaves the road.
  // Each opens out at both ends, where a sled comes in off the jump.
  for (const [width, colour] of [[ROAD.cut.soft, 'rgba(214,224,236,0.9)'], [ROAD.cut.packed, 'rgba(196,208,224,1)']] as const) {
    ctx.strokeStyle = colour;
    for (const shape of cutShapes()) {
      for (let i = 1; i < shape.length; i++) {
        ctx.lineWidth = width * 2 * Math.max(shape[i - 1].wide, shape[i].wide);
        ctx.beginPath();
        ctx.moveTo(shape[i - 1].x, shape[i - 1].y);
        ctx.lineTo(shape[i].x, shape[i].y);
        ctx.stroke();
      }
    }
  }
  for (const line of cutLines()) {
    trace(ctx, line);
    ctx.strokeStyle = 'rgba(132,150,176,0.6)';
    ctx.lineWidth = 4;
    ctx.stroke();
  }
  // The way over the big hill: packed up the climb and over the top, then the open powder of the pillow field.
  const hill = hillLine();
  for (const [key, colour] of [['soft', 'rgba(232,239,248,0.92)'], ['packed', 'rgba(196,208,224,1)']] as const) {
    ctx.strokeStyle = colour;
    ctx.lineCap = 'butt';
    for (let i = 1; i < hill.length; i++) {
      const wide = Math.max(hill[i - 1][key], hill[i][key]);
      if (wide <= 1) continue;
      ctx.lineWidth = wide * 2;
      ctx.beginPath();
      ctx.moveTo(hill[i - 1].x, hill[i - 1].y + 1);
      ctx.lineTo(hill[i].x, hill[i].y - 1);
      ctx.stroke();
    }
    ctx.lineCap = 'round';
  }
  // The pillows: each a round of deep snow over a boulder, lit from the upper left with its shadow thrown down the hill.
  for (const p of PILLOWS) {
    // Long up the hill where it runs out level, short and steep on the downhill edge it drops off.
    const P = ROAD.hill.pillows;
    const r = p.round * 1.1;
    const long = (r * (P.run + P.drop)) / 2;
    const cy = p.y + (p.round * (P.run - P.drop)) / 2;
    ctx.fillStyle = 'rgba(96,120,158,0.6)';
    ctx.beginPath();
    ctx.ellipse(p.x + r * 0.16, p.y - p.round * P.drop * 0.9, r * 0.95, r * 0.42, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(250,252,255,1)';
    ctx.beginPath();
    ctx.ellipse(p.x, cy, r, long, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(206,218,236,0.7)';
    ctx.beginPath();
    ctx.ellipse(p.x + r * 0.24, cy + long * 0.1, r * 0.6, long * 0.7, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,1)';
    ctx.beginPath();
    ctx.ellipse(p.x - r * 0.2, cy - long * 0.1, r * 0.55, long * 0.6, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // The launch rock at the top: bare granite showing under its cap of snow, and the orange lip a sled leaves from.
  {
    const R = ROAD.hill.rock;
    const { pos } = HILL_ROCK;
    ctx.fillStyle = 'rgba(86,96,112,1)';
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y + R.ramp * 0.3, R.half + R.edge, R.ramp * 0.62, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(244,248,253,0.96)';
    ctx.beginPath();
    ctx.ellipse(pos.x, pos.y + R.ramp * 0.42, R.half + 2, R.ramp * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(240,112,40,0.95)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(pos.x - R.half, pos.y);
    ctx.lineTo(pos.x + R.half, pos.y);
    ctx.stroke();
  }
  const road = roadLine();
  trace(ctx, road);
  ctx.strokeStyle = 'rgba(214,224,236,0.9)';
  ctx.lineWidth = ROAD.shoulder * 2;
  ctx.stroke();
  ctx.strokeStyle = 'rgba(196,208,224,1)';
  ctx.lineWidth = ROAD.packed * 2;
  ctx.stroke();
  // The yards at either end, packed flat.
  ctx.fillStyle = 'rgba(204,215,230,1)';
  for (const end of [roadPoint(0).pos, roadPoint(Infinity).pos]) {
    ctx.beginPath();
    ctx.arc(end.x, end.y, ROAD.yard * 0.8, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.strokeStyle = 'rgba(132,150,176,0.6)';
  ctx.lineWidth = 5;
  for (const side of [-13, 13]) {
    ctx.beginPath();
    for (let i = 0; i < road.length; i++) {
      const a = road[Math.max(0, i - 1)];
      const b = road[Math.min(road.length - 1, i + 1)];
      const l = Math.hypot(b.x - a.x, b.y - a.y) || 1;
      const x = road[i].x - ((b.y - a.y) / l) * side;
      const y = road[i].y + ((b.x - a.x) / l) * side;
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  // The banks of plowed snow along the sides: a lit face, a shaded one, and an orange lip.
  for (const b of BANKS) {
    const at = roadPoint(b.s);
    const n = { x: -at.tangent.y * b.side, y: at.tangent.x * b.side };
    const cx = at.pos.x + n.x * ROAD.bank.at;
    const cy = at.pos.y + n.y * ROAD.bank.at;
    const turn = Math.atan2(at.tangent.y, at.tangent.x);
    ctx.fillStyle = 'rgba(244,248,253,0.95)';
    ctx.beginPath();
    ctx.ellipse(cx, cy, ROAD.bank.ramp + ROAD.bank.top / 2, ROAD.bank.half + ROAD.bank.edge, turn, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(150,170,198,0.5)';
    ctx.beginPath();
    ctx.ellipse(cx + n.x * 5, cy + n.y * 5, ROAD.bank.ramp * 0.8, ROAD.bank.half, turn, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(240,112,40,0.95)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(cx - n.x * ROAD.bank.half, cy - n.y * ROAD.bank.half);
    ctx.lineTo(cx + n.x * ROAD.bank.half, cy + n.y * ROAD.bank.half);
    ctx.stroke();
  }
  // The jump into each short cut: a mound right across it, lit on the way up, with the same orange lip.
  for (const j of jumpIns()) {
    const J = ROAD.cut.jump;
    const n = { x: -j.tangent.y, y: j.tangent.x };
    const turn = Math.atan2(j.tangent.y, j.tangent.x);
    ctx.fillStyle = 'rgba(244,248,253,0.95)';
    ctx.beginPath();
    ctx.ellipse(j.pos.x, j.pos.y, J.ramp * 0.8 + J.top / 2, J.half + J.edge, turn, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(150,170,198,0.5)';
    ctx.beginPath();
    ctx.ellipse(j.pos.x + j.tangent.x * J.ramp * 0.45, j.pos.y + j.tangent.y * J.ramp * 0.45, J.ramp * 0.4, J.half, turn, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(240,112,40,0.95)';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(j.pos.x - n.x * J.half, j.pos.y - n.y * J.half);
    ctx.lineTo(j.pos.x + n.x * J.half, j.pos.y + n.y * J.half);
    ctx.stroke();
  }
  ctx.strokeStyle = 'rgba(240,112,40,0.95)';
  ctx.lineWidth = 6;
  for (const s of CREEK_CROSSINGS) {
    for (const off of [-ROAD.creek.lip.at - 16, ROAD.creek.lip.at + 16]) {
      const at = roadPoint(s + off);
      const n = { x: -at.tangent.y, y: at.tangent.x };
      ctx.beginPath();
      ctx.moveTo(at.pos.x - n.x * ROAD.packed, at.pos.y - n.y * ROAD.packed);
      ctx.lineTo(at.pos.x + n.x * ROAD.packed, at.pos.y + n.y * ROAD.packed);
      ctx.stroke();
    }
  }
  ctx.restore();
}

function blank(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = width;
  c.height = height;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('No 2D canvas for the valley');
  return { canvas: c, ctx };
}

/** What a road's country brings to the Classic map: its size, its ground, its trees, its road and its names. */
export interface RoadViewSpec {
  key: string;
  size: { width: number; height: number };
  play: { minX: number; maxX: number; minY: number; maxY: number };
  height(x: number, y: number): number;
  forest(x: number, y: number): number;
  scenery(): readonly { kind: string; variant: number; pos: Vec; scale: number }[];
  paint(ctx: CanvasRenderingContext2D): void;
  names(): { text: string; at: Vec }[];
}

export const VALLEY_VIEW: RoadViewSpec = {
  key: KEY,
  size: VALLEY,
  play: VALLEY_PLAY,
  height: valleyHeight,
  forest: valleyForest,
  scenery: valleyScenery,
  paint: paintValleyRoad,
  names: () => [
    { text: 'The Resort', at: ROAD_START.pos },
    { text: 'Wild Mountain · Valley Pickup', at: ROAD_END.pos },
    ...CREEK_CROSSINGS.map((s) => ({ text: 'Frozen creek', at: roadPoint(s).pos })),
    { text: 'The Big Hill', at: { x: HILL_ROCK.pos.x, y: HILL_ROCK.pos.y + 60 } },
    { text: 'Pillow field', at: { x: HILL_ROCK.pos.x, y: (ROAD.hill.pillows.rows[0] + ROAD.hill.pillows.rows[1]) / 2 } },
  ],
};

/** The whole ground of a road's country, one canvas, at VALLEY_TEXEL world units a pixel. */
export function paintValleyGround(spec: RoadViewSpec = VALLEY_VIEW): HTMLCanvasElement {
  const VALLEY = spec.size;
  const valleyHeight = spec.height;
  const valleyForest = spec.forest;
  const cols = Math.ceil(VALLEY.width / SAMPLE);
  const rows = Math.ceil(VALLEY.height / SAMPLE);
  const small = blank(cols, rows);
  const data = small.ctx.createImageData(cols, rows);
  const b = spec.play;
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const x = (i + 0.5) * SAMPLE;
      const y = (j + 0.5) * SAMPLE;
      const dx = (valleyHeight(x + SAMPLE, y) - valleyHeight(x - SAMPLE, y)) / (2 * SAMPLE);
      const dy = (valleyHeight(x, y + SAMPLE) - valleyHeight(x, y - SAMPLE)) / (2 * SAMPLE);
      const nx = -dx * 1.8;
      const ny = -dy * 1.8;
      const lit = clamp((nx * LIGHT.x + ny * LIGHT.y + LIGHT.z) / Math.hypot(nx, ny, 1) / 0.9, 0, 1);
      let c = mix(SNOW_SHADE, SNOW_LIT, 0.45 + lit * 0.55);
      const forest = valleyForest(x, y);
      if (forest > 0.05) c = mix(c, FOREST_FLOOR, clamp(forest, 0, 1) * 0.6);
      if (x < b.minX || x > b.maxX || y < b.minY || y > b.maxY) c = mix(c, OUTSIDE, 0.45);
      const o = (j * cols + i) * 4;
      data.data[o] = c[0];
      data.data[o + 1] = c[1];
      data.data[o + 2] = c[2];
      data.data[o + 3] = 255;
    }
  }
  small.ctx.putImageData(data, 0, 0);
  const k = VALLEY_TEXEL;
  const big = blank(Math.ceil(VALLEY.width / k), Math.ceil(VALLEY.height / k));
  big.ctx.imageSmoothingEnabled = true;
  big.ctx.imageSmoothingQuality = 'high';
  big.ctx.drawImage(small.canvas, 0, 0, big.canvas.width, big.canvas.height);
  big.ctx.save();
  big.ctx.scale(1 / k, 1 / k);
  spec.paint(big.ctx);
  big.ctx.restore();
  return big.canvas;
}

export interface ValleyViewHost {
  scene: Phaser.Scene;
  sprite(name: string, x: number, y: number, depth?: number): Img;
  groundDepth: number;
  labelDepth: number;
}

/** The valley's ground and trees, shown while the sled is on the road. */
export class ValleyView {
  private ground: Img | null = null;
  private trees: Img[] = [];
  /** The painted trees and rocks: the follow camera stands each one up itself, so it leaves these out of its picture. */
  readonly standing = new Set<object>();
  private names: Phaser.GameObjects.Text[] = [];
  private shown = false;
  drawn = 0;
  buildMs = 0;
  /** The painted ground, for whoever wants a small map of it. */
  art: HTMLCanvasElement | null = null;

  constructor(private readonly host: ValleyViewHost, readonly spec: RoadViewSpec = VALLEY_VIEW) {}

  get built(): boolean {
    return this.ground !== null;
  }

  build(): void {
    if (this.ground) return;
    const began = performance.now();
    const { scene } = this.host;
    const KEY = this.spec.key;
    const art = paintValleyGround(this.spec);
    this.art = art;
    if (scene.textures.exists(KEY)) scene.textures.remove(KEY);
    scene.textures.addCanvas(KEY, art);
    this.ground = scene.add.image(0, 0, KEY).setOrigin(0, 0).setScale(VALLEY_TEXEL).setDepth(this.host.groundDepth);
    for (const p of this.spec.scenery()) {
      const name = p.kind === 'old-spruce' ? 'old-spruce' : p.kind === 'spruce' ? treeFrame(p.pos, p.variant) : `${p.kind}-${p.variant % 2}`;
      const img = this.host.sprite(name, p.pos.x, p.pos.y);
      img.setScale(img.scaleX * p.scale);
      img.setVisible(false);
      this.trees.push(img);
      this.standing.add(img);
    }
    const name = (text: string, at: Vec): void => {
      this.names.push(scene.add
        .text(at.x, at.y, text, { fontFamily: 'Inter, system-ui, sans-serif', fontSize: '15px', fontStyle: 'bold', color: '#ffffff', stroke: '#1c2b46', strokeThickness: 4 })
        .setOrigin(0.5, -0.9)
        .setDepth(this.host.labelDepth));
    };
    for (const n of this.spec.names()) name(n.text, n.at);
    this.buildMs = performance.now() - began;
  }

  setVisible(on: boolean): void {
    this.shown = on;
    this.ground?.setVisible(on);
    for (const n of this.names) n.setVisible(on);
    if (!on) for (const t of this.trees) t.setVisible(false);
  }

  /** Each frame in the valley: only the trees in view are drawn, and the names keep a readable size. */
  sync(view: { zoom: number; seen: Phaser.Geom.Rectangle }): void {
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
    for (const n of this.names) n.setScale(scale);
  }

  destroy(): void {
    this.ground?.destroy();
    for (const t of this.trees) t.destroy();
    this.trees = [];
    this.standing.clear();
    for (const n of this.names) n.destroy();
    this.names = [];
    this.ground = null;
    if (this.host.scene.textures.exists(this.spec.key)) this.host.scene.textures.remove(this.spec.key);
  }
}
