// Paints the mountain once, from the resort data. The field view and the
// operations map both show this same canvas, so a trail, a rock wall or a
// treeline can never be in two different places.

import type { Vec } from '../../sim/geometry';
import { EDGES, LANDMARKS, LIFT, NODES, ROCKS, SPRUCE_LINE, WORLD, ZONES } from '../../sim/resort';
import { stream } from '../../sim/rng';
import { PAL } from './palette';
import { offsetPath, smoothPath } from './paths';
import type { Prop } from './scenery';

/** World units per texel of the ground texture. */
export const TEXEL = 2;
const CELL = 6;

function hash2(ix: number, iy: number): number {
  let h = Math.imul(ix, 374761393) ^ Math.imul(iy, 668265263);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoise(x: number, y: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const sx = fx * fx * (3 - 2 * fx);
  const sy = fy * fy * (3 - 2 * fy);
  const a = hash2(ix, iy);
  const b = hash2(ix + 1, iy);
  const c = hash2(ix, iy + 1);
  const d = hash2(ix + 1, iy + 1);
  return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
}

function fbm(x: number, y: number): number {
  return valueNoise(x, y) * 0.55 + valueNoise(x * 2.1 + 17, y * 2.1 + 5) * 0.3 + valueNoise(x * 4.3 + 3, y * 4.3 + 41) * 0.15 - 0.5;
}

const bell = (u: number, v: number): number => Math.exp(-(u * u + v * v));

function gullyX(y: number): number {
  const path = ZONES.hourglass.flowPath;
  if (y <= path[0].y) return path[0].x;
  for (let i = 0; i < path.length - 1; i++) {
    if (y <= path[i + 1].y) {
      const t = (y - path[i].y) / (path[i + 1].y - path[i].y);
      return path[i].x + (path[i + 1].x - path[i].x) * t;
    }
  }
  return path[path.length - 1].x;
}

/** Invented relief, for shading only. Nothing in the rules reads this. */
function elevation(x: number, y: number): number {
  let h = (WORLD.height - y) * 0.42;
  h += 230 * Math.exp(-(((y - 420) / 170) ** 2));
  if (y < 420) h -= (420 - y) * 1.1;
  h -= 170 * bell((x - 1190) / 520, (y - 1100) / 520);
  h += bell((x - 2540) / 480, (y - 980) / 520) * 15 * Math.sin(x / 36 + Math.sin(y / 210) * 1.6);
  if (y > 600 && y < 2380) {
    const fade = Math.min(1, (y - 600) / 160, (2380 - y) / 200);
    const width = 150 + 90 * Math.abs(Math.sin((y - 1250) / 420));
    h -= 120 * fade * Math.exp(-(((x - gullyX(y)) / width) ** 2));
  }
  h += bell((x - 2580) / 520, (y - 2850) / 700) * 18 * Math.sin(x / 70) * Math.cos(y / 95);
  h += 60 * fbm(x / 560, y / 560) + 20 * fbm(x / 150, y / 150) + 5 * fbm(x / 40, y / 40);
  if (y > 4200) {
    const t = Math.min(1, (y - 4200) / 260);
    h = h * (1 - t) + 250 * t;
  }
  return h;
}

function shadeLayer(): HTMLCanvasElement {
  const w = Math.ceil(WORLD.width / CELL) + 1;
  const h = Math.ceil(WORLD.height / CELL) + 1;
  const heights = new Float32Array((w + 2) * (h + 2));
  for (let j = 0; j < h + 2; j++) {
    for (let i = 0; i < w + 2; i++) heights[j * (w + 2) + i] = elevation((i - 1) * CELL, (j - 1) * CELL);
  }
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  const image = ctx.createImageData(w, h);
  const lx = -0.6;
  const ly = 0.22;
  const lz = 0.77;
  const relief = 1.9;
  for (let j = 0; j < h; j++) {
    for (let i = 0; i < w; i++) {
      const k = (j + 1) * (w + 2) + (i + 1);
      const dx = ((heights[k + 1] - heights[k - 1]) / (2 * CELL)) * relief;
      const dy = ((heights[k + w + 2] - heights[k - w - 2]) / (2 * CELL)) * relief;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const lit = (-dx * lx - dy * ly + lz) * inv;
      const y = j * CELL;
      const alpine = Math.max(0, Math.min(1, (2300 - y) / 600));
      const t = Math.max(0, Math.min(1, (lit - 0.42) / 0.5));
      // Blue shadow to warm-white light, a touch brighter and colder above treeline.
      const r = 118 + (250 - 118) * t + alpine * 4;
      const g = 148 + (252 - 148) * t + alpine * 3;
      const b = 204 + (255 - 204) * t;
      const o = (j * w + i) * 4;
      image.data[o] = r;
      image.data[o + 1] = g;
      image.data[o + 2] = b;
      image.data[o + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

function trace(ctx: CanvasRenderingContext2D, points: readonly Vec[], close = false): void {
  ctx.beginPath();
  points.forEach((p, i) => (i === 0 ? ctx.moveTo(p.x, p.y) : ctx.lineTo(p.x, p.y)));
  if (close) ctx.closePath();
}

function stroke(ctx: CanvasRenderingContext2D, points: readonly Vec[], width: number, color: string, dash: number[] = []): void {
  trace(ctx, points);
  ctx.lineWidth = width;
  ctx.strokeStyle = color;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  ctx.setLineDash(dash);
  ctx.stroke();
  ctx.setLineDash([]);
}

function paintRidge(ctx: CanvasRenderingContext2D): void {
  const rng = stream('stormline-ridge-art', 'ridge');
  const sky = ctx.createLinearGradient(0, 0, 0, 420);
  sky.addColorStop(0, '#8fa6c9');
  sky.addColorStop(0.55, '#b9c9e2');
  sky.addColorStop(1, '#d6e1f2');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, WORLD.width, 330);

  // A far range in the haze, then the crest itself.
  for (const [base, amp, color] of [
    [150, 70, '#9fb2d2'],
    [215, 60, '#8a9fc4'],
  ] as const) {
    ctx.beginPath();
    ctx.moveTo(0, 340);
    for (let x = 0; x <= WORLD.width; x += 80) ctx.lineTo(x, base + amp * fbm(x / 420 + base, 3.1) * 2 - rng.range(0, 18));
    ctx.lineTo(WORLD.width, 340);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
  }

  const crest: Vec[] = [];
  for (let x = -40; x <= WORLD.width + 40; x += 46) crest.push({ x, y: 300 + 60 * fbm(x / 300, 9.7) * 2 - rng.range(0, 34) });
  ctx.beginPath();
  ctx.moveTo(-40, 470);
  for (const p of crest) ctx.lineTo(p.x, p.y);
  ctx.lineTo(WORLD.width + 40, 470);
  ctx.closePath();
  const rock = ctx.createLinearGradient(0, 280, 0, 470);
  rock.addColorStop(0, PAL.rockDark);
  rock.addColorStop(0.6, PAL.rock);
  rock.addColorStop(1, 'rgba(168,192,228,0)');
  ctx.fillStyle = rock;
  ctx.fill();

  // Snow lying on the crest's ledges.
  for (let i = 0; i < crest.length - 1; i++) {
    const a = crest[i];
    const b = crest[i + 1];
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(b.x - 6, b.y + rng.range(18, 44));
    ctx.lineTo(a.x + 10, a.y + rng.range(16, 40));
    ctx.closePath();
    ctx.fillStyle = i % 2 ? 'rgba(246,249,255,0.92)' : 'rgba(196,212,238,0.9)';
    ctx.fill();
  }
  stroke(ctx, crest, 5, PAL.ink);
  // The snowfield rolls up to meet the rock.
  const lip = ctx.createLinearGradient(0, 380, 0, 500);
  lip.addColorStop(0, 'rgba(238,244,255,0)');
  lip.addColorStop(1, 'rgba(238,244,255,0.85)');
  ctx.fillStyle = lip;
  ctx.fillRect(0, 380, WORLD.width, 120);
}

function paintRock(ctx: CanvasRenderingContext2D, polygon: readonly Vec[], seed: string): void {
  const rng = stream('stormline-ridge-art', seed);
  const cx = polygon.reduce((s, p) => s + p.x, 0) / polygon.length;
  const cy = polygon.reduce((s, p) => s + p.y, 0) / polygon.length;
  ctx.save();
  ctx.shadowColor = 'rgba(40,62,110,0.55)';
  ctx.shadowBlur = 26;
  ctx.shadowOffsetX = 22;
  ctx.shadowOffsetY = 12;
  trace(ctx, polygon, true);
  ctx.fillStyle = PAL.rockDark;
  ctx.fill();
  ctx.restore();
  // Facets: each edge gets a plane toward the middle, lit from the west.
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    const facing = -(b.y - a.y);
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(cx + rng.range(-14, 14), cy + rng.range(-60, 60));
    ctx.closePath();
    ctx.fillStyle = facing < 0 ? PAL.rockLight : facing > 40 ? PAL.rockDark : PAL.rock;
    ctx.fill();
  }
  ctx.save();
  trace(ctx, polygon, true);
  ctx.clip();
  for (let i = 0; i < 16; i++) {
    const x = cx + rng.range(-70, 70);
    const y = cy + rng.range(-300, 300);
    ctx.beginPath();
    ctx.ellipse(x, y, rng.range(14, 34), rng.range(5, 10), rng.range(-0.3, 0.3), 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(240,246,255,0.85)';
    ctx.fill();
  }
  ctx.restore();
  trace(ctx, polygon, true);
  ctx.lineWidth = 6;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = PAL.ink;
  ctx.stroke();
}

function paintTrails(ctx: CanvasRenderingContext2D): void {
  const lines = EDGES.map((e) => ({ e, pts: smoothPath(e.points, 3) }));
  // Beds go on their own layer at full strength and are composited once, so
  // overlapping trails do not stack into bright patches at junctions.
  const layer = document.createElement('canvas');
  layer.width = ctx.canvas.width;
  layer.height = ctx.canvas.height;
  const bed = layer.getContext('2d') as CanvasRenderingContext2D;
  bed.scale(1 / TEXEL, 1 / TEXEL);
  for (const { e, pts } of lines) stroke(bed, pts, e.kind === 'groomed' ? 172 : e.kind === 'cat-track' ? 92 : 44, '#f4f8ff');
  for (const p of [LIFT.base, LIFT.top, NODES.cache]) {
    bed.fillStyle = '#f4f8ff';
    bed.beginPath();
    bed.ellipse(p.x, p.y + 10, 110, 60, 0, 0, Math.PI * 2);
    bed.fill();
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 0.5;
  ctx.drawImage(layer, 0, 0);
  ctx.restore();
  for (const { e, pts } of lines) {
    if (e.kind === 'groomed') {
      for (let o = -72; o <= 72; o += 9) stroke(ctx, offsetPath(pts, o), 2.4, o % 18 === 0 ? 'rgba(150,176,220,0.5)' : 'rgba(255,255,255,0.75)');
      stroke(ctx, offsetPath(pts, 84), 5, 'rgba(126,154,206,0.4)');
      stroke(ctx, offsetPath(pts, -84), 5, 'rgba(255,255,255,0.7)');
    } else if (e.kind === 'cat-track') {
      for (const o of [-20, 20]) {
        stroke(ctx, offsetPath(pts, o), 15, 'rgba(120,148,200,0.38)');
        stroke(ctx, offsetPath(pts, o), 13, 'rgba(96,126,184,0.5)', [5, 7]);
      }
      stroke(ctx, offsetPath(pts, 44), 4, 'rgba(126,154,206,0.4)');
      stroke(ctx, offsetPath(pts, -44), 4, 'rgba(255,255,255,0.7)');
    } else {
      stroke(ctx, pts, 12, 'rgba(110,140,196,0.45)');
      stroke(ctx, pts, 4, 'rgba(84,112,170,0.55)', [14, 12]);
    }
  }
}

function paintBase(ctx: CanvasRenderingContext2D): void {
  ctx.save();
  ctx.filter = 'blur(18px)';
  ctx.fillStyle = 'rgba(244,248,255,0.6)';
  ctx.beginPath();
  ctx.ellipse(1480, 4400, 760, 190, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();

  // The valley road below the resort.
  const top = 4690;
  ctx.fillStyle = '#c9d6ea';
  ctx.fillRect(0, top - 16, WORLD.width, 26);
  ctx.fillStyle = '#3c4458';
  ctx.fillRect(0, top + 6, WORLD.width, 78);
  ctx.fillStyle = 'rgba(214,226,244,0.35)';
  ctx.fillRect(0, top + 6, WORLD.width, 12);
  ctx.strokeStyle = 'rgba(255,214,120,0.75)';
  ctx.lineWidth = 4;
  ctx.setLineDash([36, 30]);
  ctx.beginPath();
  ctx.moveTo(0, top + 46);
  ctx.lineTo(WORLD.width, top + 46);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = '#dbe5f4';
  ctx.fillRect(0, top + 84, WORLD.width, WORLD.height - top - 84);

  const rng = stream('stormline-ridge-art', 'carpark');
  const paints = ['#b24a3c', '#3f6ea8', '#d8dde6', '#2f3a4d', '#c79a3a', '#4f8f77'];
  for (let x = 1120; x < 1900; x += 62) {
    if (rng.chance(0.25)) continue;
    const y = 4612 + rng.range(-3, 3);
    ctx.fillStyle = 'rgba(60,84,130,0.35)';
    ctx.fillRect(x + 5, y + 5, 44, 24);
    ctx.fillStyle = rng.pick(paints);
    ctx.fillRect(x, y, 44, 24);
    ctx.fillStyle = 'rgba(240,246,255,0.92)';
    ctx.fillRect(x + 4, y - 3, 36, 12);
    ctx.strokeStyle = PAL.ink;
    ctx.lineWidth = 2.5;
    ctx.strokeRect(x, y, 44, 24);
  }
}

function paintPads(ctx: CanvasRenderingContext2D): void {
  const lz = LANDMARKS['bench-lz'].pos;
  ctx.fillStyle = 'rgba(244,248,255,0.8)';
  ctx.beginPath();
  ctx.arc(lz.x, lz.y, 86, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = PAL.amber;
  ctx.lineWidth = 9;
  ctx.setLineDash([26, 16]);
  ctx.beginPath();
  ctx.arc(lz.x, lz.y, 70, 0, Math.PI * 2);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.strokeStyle = PAL.amberDark;
  ctx.lineWidth = 10;
  ctx.lineCap = 'round';
  for (const side of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(lz.x + side * 22, lz.y - 26);
    ctx.lineTo(lz.x + side * 22, lz.y + 26);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(lz.x - 22, lz.y);
  ctx.lineTo(lz.x + 22, lz.y);
  ctx.stroke();

  const bench = LANDMARKS['bowl-bench'].pos;
  ctx.fillStyle = 'rgba(244,248,255,0.7)';
  ctx.beginPath();
  ctx.ellipse(bench.x, bench.y, 120, 62, 0, 0, Math.PI * 2);
  ctx.fill();

  for (const id of ['bowl-shoulder', 'kestrel-notch', 'glades-gate'] as const) {
    const p = LANDMARKS[id].pos;
    ctx.fillStyle = 'rgba(244,248,255,0.75)';
    ctx.beginPath();
    ctx.arc(p.x, p.y, 52, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,176,46,0.8)';
    ctx.lineWidth = 5;
    ctx.setLineDash([10, 9]);
    ctx.beginPath();
    ctx.arc(p.x, p.y, 44, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
  }
}

function paintZoneCharacter(ctx: CanvasRenderingContext2D): void {
  // North Bowl: a wind lip along the top of the bowl.
  const lip = smoothPath(ZONES['north-bowl'].polygon.slice(0, 4), 2);
  stroke(ctx, offsetPath(lip, 16), 26, 'rgba(110,140,196,0.4)');
  stroke(ctx, lip, 16, 'rgba(255,255,255,0.95)');
  stroke(ctx, offsetPath(lip, -9), 3, 'rgba(110,140,196,0.6)');

  // Kestrel Chutes: thin rock ribs down the fall line.
  const ribs: Vec[][] = [
    [
      { x: 2292, y: 800 },
      { x: 2312, y: 980 },
      { x: 2300, y: 1150 },
    ],
    [
      { x: 2742, y: 700 },
      { x: 2762, y: 900 },
      { x: 2748, y: 1100 },
    ],
    [
      { x: 2850, y: 900 },
      { x: 2866, y: 1080 },
      { x: 2846, y: 1250 },
    ],
    [
      { x: 2428, y: 960 },
      { x: 2440, y: 1110 },
      { x: 2424, y: 1240 },
    ],
  ];
  for (const rib of ribs) {
    stroke(ctx, offsetPath(rib, 12), 22, 'rgba(60,84,140,0.3)');
    stroke(ctx, rib, 15, PAL.ink);
    stroke(ctx, rib, 9, PAL.rock);
    stroke(ctx, offsetPath(rib, -3), 3, PAL.rockLight);
  }

  // Wind-scoured streaks in the alpine.
  const rng = stream('stormline-ridge-art', 'sastrugi');
  for (let i = 0; i < 260; i++) {
    const x = rng.range(100, WORLD.width - 100);
    const y = rng.range(520, 2150);
    const len = rng.range(30, 90);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + len * 0.5, y - rng.range(3, 9), x + len, y + rng.range(-3, 5));
    ctx.lineWidth = rng.range(1.5, 3.5);
    ctx.strokeStyle = rng.chance(0.5) ? 'rgba(255,255,255,0.7)' : 'rgba(120,150,204,0.28)';
    ctx.stroke();
  }
}

function paintForestFloor(ctx: CanvasRenderingContext2D, props: readonly Prop[]): void {
  const line = [...SPRUCE_LINE[0], ...SPRUCE_LINE[1]];
  ctx.save();
  ctx.filter = 'blur(22px)';
  ctx.beginPath();
  ctx.moveTo(-60, line[0].y - 40);
  for (const p of line) ctx.lineTo(p.x, p.y + 14);
  ctx.lineTo(WORLD.width + 60, line[line.length - 1].y);
  ctx.lineTo(WORLD.width + 60, 4300);
  ctx.lineTo(-60, 4300);
  ctx.closePath();
  ctx.fillStyle = 'rgba(70,104,160,0.3)';
  ctx.fill();
  ctx.restore();

  for (const prop of props) {
    if (prop.kind === 'rock') continue;
    const r = prop.kind === 'krummholz' ? 15 : prop.kind === 'old-spruce' ? 30 : 26 * prop.scale;
    ctx.beginPath();
    ctx.ellipse(prop.pos.x + r * 0.55, prop.pos.y + 3, r * 1.15, r * 0.5, 0.12, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(46,74,128,0.34)';
    ctx.fill();
  }
}

function paintGrain(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const tile = document.createElement('canvas');
  tile.width = 160;
  tile.height = 160;
  const tctx = tile.getContext('2d') as CanvasRenderingContext2D;
  const image = tctx.createImageData(160, 160);
  const rng = stream('stormline-ridge-art', 'grain');
  for (let i = 0; i < 160 * 160; i++) {
    const v = rng.next();
    const bright = v > 0.5;
    image.data[i * 4] = bright ? 255 : 70;
    image.data[i * 4 + 1] = bright ? 255 : 100;
    image.data[i * 4 + 2] = bright ? 255 : 160;
    image.data[i * 4 + 3] = Math.abs(v - 0.5) * 34;
  }
  tctx.putImageData(image, 0, 0);
  ctx.fillStyle = ctx.createPattern(tile, 'repeat') as CanvasPattern;
  ctx.fillRect(0, 0, width, height);
}

export function paintGround(props: readonly Prop[]): HTMLCanvasElement {
  const width = WORLD.width / TEXEL;
  const height = WORLD.height / TEXEL;
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(shadeLayer(), 0, 0, (Math.ceil(WORLD.width / CELL) + 1) * (CELL / TEXEL), (Math.ceil(WORLD.height / CELL) + 1) * (CELL / TEXEL));

  ctx.save();
  ctx.scale(1 / TEXEL, 1 / TEXEL);
  paintRidge(ctx);
  paintForestFloor(ctx, props);
  stroke(ctx, [LIFT.base, LIFT.top], 96, 'rgba(240,246,255,0.42)');
  paintBase(ctx);
  paintTrails(ctx);
  paintZoneCharacter(ctx);
  paintPads(ctx);
  ROCKS.forEach((r) => paintRock(ctx, r.polygon, r.id));
  ctx.restore();

  paintGrain(ctx, width, height);
  return canvas;
}
