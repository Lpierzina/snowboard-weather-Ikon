// Paints the mountain once, from the resort data. The field view and the
// operations map both show these same canvases, so a trail bed, a rock wall or
// a treeline can never be in two different places.
//
// Three layers come out of one pass:
//   ground    the playable world at field resolution
//   overview  the same painting simplified for map zoom: trees gathered into
//             forest masses, contour accents where they explain the slope
//   backdrop  decorative foothills, far ridges and sky around the world, fading
//             into the HUD colour. It is a picture only; nothing in it is an object.
//
// Text, trail lines, zone outlines, status colours and markers are never painted
// here. The scene draws those live from sim/resort.ts.

import type { Vec } from '../../sim/geometry';
import { pointInPolygon, samplePath } from '../../sim/geometry';
import { EDGES, LANDMARKS, LIFT, NODES, ROCKS, WORLD, ZONES, treelineY } from '../../sim/resort';
import { stream } from '../../sim/rng';
import { fbm, hash2, smoothstep } from './noise';
import { PAL } from './palette';
import { closed, offsetPath, smoothPath } from './paths';
import type { Prop } from './scenery';
import { buildBackdropTrees } from './scenery';
import type { Species } from './species';
import { speciesAt } from './species';
import { HOURGLASS_CLIFFS, KESTREL_RIBS, SURROUND, crestY, elevation, gullyFloor } from './terrain';

/** World units per texel of each layer. */
export const TEXEL = 2;
export const OVERVIEW_TEXEL = 4;
export const BACKDROP_TEXEL = 4;
/** The overview layer runs a little past the world edge so forest masses are not cut at the border. */
export const OVERVIEW_PAD = 96;

const CELL = 6;
const ART = 'stormline-ridge-art';
/** The HUD ink the backdrop fades into. Matches the camera background. */
export const BACKDROP_INK = '#0d1626';

export interface Painted {
  ground: HTMLCanvasElement;
  overview: HTMLCanvasElement;
  backdrop: HTMLCanvasElement;
  /** A small copy of the overview for the field-view minimap. */
  minimap: HTMLCanvasElement;
}

interface Tree {
  x: number;
  y: number;
  s: number;
}

function makeCanvas(width: number, height: number): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  return { canvas, ctx };
}

// --- relief -----------------------------------------------------------------

interface Relief {
  canvas: HTMLCanvasElement;
  heights: Float32Array;
  w: number;
  h: number;
  x0: number;
  y0: number;
  cell: number;
  /** 0 in full sun, 1 in the shadow a ridge, rib or bank casts. One value per relief cell, no padding. */
  shadow: Float32Array;
}

/** The mountain's broad tilt toward the valley. Taken out before shadows are cast, so only real relief throws one. */
const TILT = 0.42;
/** The low sun: which way it shines across the map (shadows fall the same way as the trees'), and how high it stands. */
const SUN = { x: Math.cos(0.5), y: Math.sin(0.5), rise: 0.78 } as const;

/**
 * The relief's Kestrel ribs switch on 60 m past each end of a rib. The riding rules feel that step and keep it;
 * the painting fades it out over those 60 m instead, so a rib's ends read as rock running out into snow rather
 * than as a square-cut pillar. Returns how much higher the relief stands there than the painting shows.
 */
function ribEnds(x: number, y: number): number {
  if (bellKestrel(x, y) <= 0.02) return 0;
  let extra = 0;
  for (const rib of KESTREL_RIBS) {
    const first = rib[0];
    const last = rib[rib.length - 1];
    if (y < first.y - 60 || y > last.y + 60) continue;
    let rx: number;
    if (y <= first.y) rx = first.x;
    else if (y >= last.y) rx = last.x;
    else {
      let i = 0;
      while (y > rib[i + 1].y) i++;
      rx = rib[i].x + ((rib[i + 1].x - rib[i].x) * (y - rib[i].y)) / (rib[i + 1].y - rib[i].y);
    }
    const out = y < first.y ? first.y - y : y > last.y ? y - last.y : 0;
    if (out > 0) extra += 62 * Math.exp(-(((x - rx) / 34) ** 2)) * smoothstep(0, 60, out);
  }
  return extra;
}

const bellKestrel = (x: number, y: number): number => Math.exp(-(((x - 2540) / 520) ** 2 + ((y - 960) / 520) ** 2));

/** Separable box blur with clamped edges. */
function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
  if (r < 1) return src.slice();
  const tmp = new Float32Array(src.length);
  const out = new Float32Array(src.length);
  const n = 2 * r + 1;
  for (let j = 0; j < h; j++) {
    const row = j * w;
    let sum = 0;
    for (let i = -r; i <= r; i++) sum += src[row + Math.max(0, Math.min(w - 1, i))];
    for (let i = 0; i < w; i++) {
      tmp[row + i] = sum / n;
      sum += src[row + Math.min(w - 1, i + r + 1)] - src[row + Math.max(0, i - r)];
    }
  }
  for (let i = 0; i < w; i++) {
    let sum = 0;
    for (let j = -r; j <= r; j++) sum += tmp[Math.max(0, Math.min(h - 1, j)) * w + i];
    for (let j = 0; j < h; j++) {
      out[j * w + i] = sum / n;
      sum += tmp[Math.min(h - 1, j + r + 1) * w + i] - tmp[Math.max(0, j - r) * w + i];
    }
  }
  return out;
}

/**
 * Where the low sun cannot reach: each point looks back toward the sun along the relief with the mountain's tilt
 * taken out, and is in shadow if a ridge, rib or bank stands above the sun line. Worked on a coarse grid and
 * blurred, so the edges are soft the way shadows on snow are.
 */
function castShadows(flat: Float32Array, stride: number, w: number, h: number, cell: number): Float32Array {
  const step = 2;
  const cw = Math.ceil(w / step) + 1;
  const ch = Math.ceil(h / step) + 1;
  const coarse = new Float32Array(cw * ch);
  const sample = (u: number, v: number): number => {
    const x = Math.max(0, Math.min(stride - 1.001, u + 1));
    const y = Math.max(0, Math.min(h + 1 - 0.001, v + 1));
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const k = iy * stride + ix;
    return (flat[k] * (1 - fx) + flat[k + 1] * fx) * (1 - fy) + (flat[k + stride] * (1 - fx) + flat[k + stride + 1] * fx) * fy;
  };
  const reach = 420 / cell;
  const march = 1.6;
  for (let cj = 0; cj < ch; cj++) {
    for (let ci = 0; ci < cw; ci++) {
      const u = ci * step;
      const v = cj * step;
      const base = sample(u, v);
      let dark = 0;
      for (let d = march; d < reach; d += march) {
        const above = sample(u - SUN.x * d, v - SUN.y * d) - base - d * cell * SUN.rise;
        if (above > 14) dark = Math.max(dark, Math.min(1, (above - 14) / 30));
        if (dark >= 1) break;
      }
      coarse[cj * cw + ci] = dark;
    }
  }
  const out = new Float32Array(w * h);
  for (let j = 0; j < h; j++) {
    const v = j / step;
    const cj = Math.min(ch - 2, Math.floor(v));
    const fy = v - cj;
    for (let i = 0; i < w; i++) {
      const u = i / step;
      const ci = Math.min(cw - 2, Math.floor(u));
      const fx = u - ci;
      const k = cj * cw + ci;
      out[j * w + i] = (coarse[k] * (1 - fx) + coarse[k + 1] * fx) * (1 - fy) + (coarse[k + cw] * (1 - fx) + coarse[k + cw + 1] * fx) * fy;
    }
  }
  return boxBlur(out, w, h, Math.max(1, Math.round(10 / cell)));
}

const ramp = (stops: readonly (readonly [number, number, number, number])[], t: number): [number, number, number] => {
  for (let i = 1; i < stops.length; i++) {
    if (t <= stops[i][0] || i === stops.length - 1) {
      const a = stops[i - 1];
      const b = stops[i];
      const u = Math.max(0, Math.min(1, (t - a[0]) / (b[0] - a[0])));
      return [a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u, a[3] + (b[3] - a[3]) * u];
    }
  }
  return [stops[0][1], stops[0][2], stops[0][3]];
};

/** Snow under the sun: deep steel-blue shade, cold blue-white, and a warm white where the first light lands. */
const SNOW_RAMP = [
  [0, 66, 90, 146],
  [0.32, 128, 152, 198],
  [0.58, 196, 212, 236],
  [0.8, 236, 242, 250],
  [1, 255, 251, 244],
] as const;
/** Bare slate where the relief is too steep to hold snow. */
const ROCK_RAMP = [
  [0, 38, 46, 66],
  [0.5, 74, 84, 106],
  [1, 138, 144, 160],
] as const;

/**
 * Hillshade of the invented relief, sculpted for the map: directional light with the relief exaggerated, cast
 * shadows from ridges, ribs and banks, ridgelines lifted and hollows deepened, slate where the pitch is too steep
 * to hold snow, and aerial haze down toward the valley. Everything is read off `elevation`, the same relief the
 * riding rules use, so no shading suggests ground that is not there.
 */
function shadeLayer(x0: number, y0: number, x1: number, y1: number, cell: number): Relief {
  const w = Math.ceil((x1 - x0) / cell) + 1;
  const h = Math.ceil((y1 - y0) / cell) + 1;
  const stride = w + 2;
  const rows = h + 2;
  const heights = new Float32Array(stride * rows);
  const flat = new Float32Array(stride * rows);
  for (let j = 0; j < rows; j++) {
    const y = y0 + (j - 1) * cell;
    for (let i = 0; i < stride; i++) {
      const x = x0 + (i - 1) * cell;
      const v = elevation(x, y) - ribEnds(x, y);
      heights[j * stride + i] = v;
      flat[j * stride + i] = v - (WORLD.height - y) * TILT;
    }
  }
  const shadow = castShadows(flat, stride, w, h, cell);
  // Ridges stand proud of their surroundings and hollows sit below them: two scales, so a rib and a whole bowl both read.
  const near = boxBlur(flat, stride, rows, Math.max(1, Math.round(42 / cell)));
  const wide = boxBlur(flat, stride, rows, Math.max(1, Math.round(150 / cell)));

  const { canvas, ctx } = makeCanvas(w, h);
  const image = ctx.createImageData(w, h);
  const lx = -0.6;
  const ly = -0.04;
  const lz = 0.8;
  const relief = 2.1;
  for (let j = 0; j < h; j++) {
    const y = y0 + j * cell;
    for (let i = 0; i < w; i++) {
      const x = x0 + i * cell;
      const k = (j + 1) * stride + (i + 1);
      const gx = (heights[k + 1] - heights[k - 1]) / (2 * cell);
      const gy = (heights[k + stride] - heights[k - stride]) / (2 * cell);
      const dx = gx * relief;
      const dy = gy * relief;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      const lit = (-dx * lx - dy * ly + lz) * inv;
      const s = shadow[j * w + i];
      const curve = flat[k] - 0.55 * near[k] - 0.45 * wide[k];
      let t = Math.max(0, Math.min(1, (lit - 0.16) / 0.56));
      t = Math.max(0, Math.min(1, t * (1 - 0.42 * s) + curve * 0.0028));
      let [r, g, b] = ramp(SNOW_RAMP, t);

      const below = y - treelineY(x);
      const alpine = 1 - smoothstep(-80, 120, below);
      // Steep enough to shed its snow: only on the open mountain, and broken up so it reads as outcrop, not a wall.
      const pitch = Math.hypot(gx, gy);
      const bare = alpine * smoothstep(1.5, 2.1, pitch) * smoothstep(-0.12, 0.12, fbm(x / 70, y / 70) + 0.35 * (pitch - 1.2));
      if (bare > 0.01) {
        const [rr2, rg, rb] = ramp(ROCK_RAMP, Math.max(0, Math.min(1, t * 1.1 - 0.05)));
        const m = 0.78 * bare;
        r += (rr2 - r) * m;
        g += (rg - g) * m;
        b += (rb - b) * m;
      }

      // Cold, deep shade in the shadows a ridge casts, bluer than the turned-away slopes.
      r *= 1 - 0.36 * s;
      g *= 1 - 0.28 * s;
      b *= 1 - 0.12 * s;

      // First light on the high snow; the timber below the line cooler and darker; haze down toward the valley.
      const high = 1 - smoothstep(500, 1500, y);
      const warm = high * Math.max(0, t - 0.55) * (1 - s);
      r += 18 * warm;
      g += 4 * warm;
      b -= 10 * warm;
      const timber = smoothstep(0, 600, below);
      r *= 1 - 0.07 * timber;
      g *= 1 - 0.05 * timber;
      b *= 1 - 0.015 * timber;
      const haze = 0.1 * smoothstep(2600, 4600, y);
      r += (170 - r) * haze;
      g += (186 - g) * haze;
      b += (214 - b) * haze;

      // Fine unevenness in the snow surface, so open slopes are not a flat wash.
      const grain = 1 + 0.035 * fbm(x / 24, y / 24) + 0.02 * fbm(x / 9 + 40, y / 9);
      const o = (j * w + i) * 4;
      image.data[o] = r * grain;
      image.data[o + 1] = g * grain;
      image.data[o + 2] = b * grain;
      image.data[o + 3] = 255;
    }
  }
  ctx.putImageData(image, 0, 0);
  return { canvas, heights, w, h, x0, y0, cell, shadow };
}

// --- strokes ----------------------------------------------------------------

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

function fill(ctx: CanvasRenderingContext2D, points: readonly Vec[], color: string | CanvasGradient): void {
  trace(ctx, points, true);
  ctx.fillStyle = color;
  ctx.fill();
}

// --- sky and summit ridge ---------------------------------------------------

function crestLine(x0: number, x1: number, step: number): Vec[] {
  const pts: Vec[] = [];
  for (let x = x0; x <= x1 + step; x += step) pts.push({ x, y: crestY(x) });
  return pts;
}

/** Pre-dawn sky and far ranges, clipped to everything above the skyline. */
function paintSky(ctx: CanvasRenderingContext2D, x0: number, x1: number, top: number): void {
  const crest = crestLine(x0 - 40, x1 + 40, 40);
  const floor = 760;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(x0 - 40, top);
  ctx.lineTo(x1 + 80, top);
  for (let i = crest.length - 1; i >= 0; i--) ctx.lineTo(crest[i].x, crest[i].y + 8);
  ctx.closePath();
  ctx.clip();

  const sky = ctx.createLinearGradient(0, -SURROUND.top, 0, 430);
  sky.addColorStop(0, BACKDROP_INK);
  sky.addColorStop(0.5, '#172245');
  sky.addColorStop(0.76, '#2c356b');
  sky.addColorStop(0.9, '#5b548c');
  sky.addColorStop(1, '#9c7890');
  ctx.fillStyle = sky;
  ctx.fillRect(x0 - 40, top, x1 - x0 + 120, floor - top);

  // First light coming up behind the Kestrel side.
  const glow = ctx.createRadialGradient(2380, 400, 40, 2380, 400, 1500);
  glow.addColorStop(0, 'rgba(255,198,142,0.8)');
  glow.addColorStop(0.3, 'rgba(246,150,128,0.36)');
  glow.addColorStop(1, 'rgba(246,150,128,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(x0 - 40, top, x1 - x0 + 120, floor - top);

  for (const [base, amp, color, rim] of [
    [190, 78, '#5a5c98', 'rgba(255,190,168,0.5)'],
    [262, 66, '#454b86', 'rgba(255,190,168,0.32)'],
  ] as const) {
    const line: Vec[] = [];
    for (let x = x0 - 40; x <= x1 + 120; x += 64) line.push({ x, y: base + amp * 2 * fbm(x / 430 + base, 3.1) + 20 * fbm(x / 90, base) });
    ctx.beginPath();
    ctx.moveTo(x0 - 40, floor);
    for (const p of line) ctx.lineTo(p.x, p.y);
    ctx.lineTo(x1 + 120, floor);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    stroke(ctx, line, 7, rim);
  }
  ctx.restore();
}

/** The summit ridge itself: slate faces, snow aprons, an inked skyline and warm light on the west-facing edges. */
function paintCrest(ctx: CanvasRenderingContext2D, x0: number, x1: number): void {
  const rng = stream(ART, 'ridge');
  const crest = crestLine(-SURROUND.left - 44, WORLD.width + SURROUND.right + 44, 44).map((p) => ({ x: p.x, y: p.y - rng.range(0, 12) }));
  const aprons: { a: Vec; b: Vec; da: number; db: number; lit: boolean }[] = [];
  for (let i = 0; i < crest.length - 1; i++) {
    const a = crest[i];
    const b = crest[i + 1];
    const depth = 116 + 60 * fbm(a.x / 140, 6.2);
    const da = rng.range(18, 46);
    const db = rng.range(16, 42);
    if (b.x < x0 - 60 || a.x > x1 + 60) continue;
    const rise = (a.y - b.y) / (b.x - a.x);
    const lit = rise > 0.06;
    const steep = Math.abs(rise) > 0.55;
    const rock = lit ? (steep ? '#8791ad' : '#6d7896') : steep ? '#2c3450' : '#404a66';
    const top = Math.min(a.y, b.y);
    const face = ctx.createLinearGradient(0, top, 0, top + depth + 40);
    face.addColorStop(0, rock);
    face.addColorStop(0.55, rock);
    face.addColorStop(1, 'rgba(98,146,180,0)');
    fill(
      ctx,
      [a, b, { x: b.x + 1, y: b.y + depth + 40 }, { x: a.x - 1, y: a.y + depth + 40 }],
      face,
    );
    aprons.push({ a, b, da, db, lit });
  }
  // Snow lying on the ledges; steep slate stays bare.
  for (const [i, s] of aprons.entries()) {
    const rise = Math.abs((s.a.y - s.b.y) / (s.b.x - s.a.x));
    if (rise > 0.9 && i % 3 !== 0) continue;
    fill(
      ctx,
      [s.a, s.b, { x: s.b.x - 6, y: s.b.y + s.db }, { x: s.a.x + 10, y: s.a.y + s.da }],
      s.lit ? 'rgba(255,247,238,0.96)' : 'rgba(136,187,210,0.94)',
    );
  }
  const visible = crest.filter((p) => p.x >= x0 - 60 && p.x <= x1 + 60);
  // A little warm first light on the snow under the ridge.
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(visible[0].x, 1100);
  for (const p of visible) ctx.lineTo(p.x, p.y + 60);
  ctx.lineTo(visible[visible.length - 1].x, 1100);
  ctx.closePath();
  ctx.clip();
  const warm = ctx.createLinearGradient(0, 180, 0, 1000);
  warm.addColorStop(0, 'rgba(255,196,160,0.26)');
  warm.addColorStop(1, 'rgba(255,196,160,0)');
  ctx.fillStyle = warm;
  ctx.fillRect(x0 - 60, 100, x1 - x0 + 120, 1000);
  ctx.restore();
  stroke(ctx, visible, 6, PAL.ink);
  for (const s of aprons) {
    if (s.lit) stroke(ctx, [{ x: s.a.x, y: s.a.y + 6 }, { x: s.b.x, y: s.b.y + 6 }], 6, 'rgba(255,190,146,0.9)');
  }
}

// --- zone character ---------------------------------------------------------

/** North Bowl: a corniced rim, a shaded basin under it and first light on the far wall. */
function paintBowl(ctx: CanvasRenderingContext2D): void {
  const poly = ZONES['north-bowl'].polygon;
  const rim = smoothPath([poly[7], poly[0], poly[1], poly[2], poly[3], poly[4]], 3);
  const split = Math.floor(rim.length * 0.6);
  const west = rim.slice(0, split);
  const east = rim.slice(split - 2);

  ctx.save();
  trace(ctx, smoothPath(closed(poly), 2), true);
  ctx.clip();
  for (const [inset, width, alpha] of [
    [96, 300, 0.09],
    [74, 200, 0.1],
    [52, 120, 0.12],
    [34, 60, 0.12],
  ]) stroke(ctx, offsetPath(west, inset), width, `rgba(69,109,171,${alpha})`);
  for (const [inset, width, alpha] of [
    [80, 220, 0.1],
    [50, 110, 0.12],
  ]) stroke(ctx, offsetPath(east, inset), width, `rgba(255,243,226,${alpha})`);
  ctx.restore();

  // The wind lip.
  const lip = rim.slice(2, rim.length - 2);
  stroke(ctx, offsetPath(lip, 20), 30, 'rgba(75,119,175,0.42)');
  stroke(ctx, lip, 18, 'rgba(255,255,255,0.97)');
  stroke(ctx, offsetPath(lip, -10), 4, 'rgba(79,124,171,0.6)');
}

/** Hourglass Gully: a bright wind-packed floor between shaded banks, drawn narrow at the pinch. */
function paintGully(ctx: CanvasRenderingContext2D): void {
  const left: Vec[] = [];
  const right: Vec[] = [];
  const runnels: Vec[][] = [[], [], []];
  for (let y = 720; y <= 2200; y += 30) {
    const f = gullyFloor(y);
    const taper = Math.min(1, (y - 690) / 150, (2240 - y) / 170);
    const half = f.half * (0.4 + 0.6 * taper);
    left.push({ x: f.x - half, y });
    right.push({ x: f.x + half, y });
    runnels.forEach((line, i) => line.push({ x: f.x + (i - 1) * half * 0.5, y }));
  }
  stroke(ctx, offsetPath(left, -16), 46, 'rgba(69,109,171,0.26)');
  stroke(ctx, offsetPath(right, 14), 30, 'rgba(255,246,234,0.42)');
  fill(ctx, [...left, ...right.reverse()], 'rgba(246,250,255,0.5)');
  stroke(ctx, left, 6, 'rgba(69,110,166,0.5)');
  for (const line of runnels) stroke(ctx, line, 5, 'rgba(98,147,188,0.3)');
}

/** Area sign of a polygon: positive when its points run clockwise on screen (y down). */
function winding(polygon: readonly Vec[]): number {
  let area = 0;
  for (let i = 0; i < polygon.length; i++) {
    const a = polygon[i];
    const b = polygon[(i + 1) % polygon.length];
    area += a.x * b.y - b.x * a.y;
  }
  return Math.sign(area) || 1;
}

/**
 * Sculpted slate inside an outline, lit from the west: buttresses running down the fall line, each with a pale
 * sun face and a dark lee face, snow caught on ledges and in the couloirs between them, a snow cap along every
 * uphill edge and a soft shadow cast down and across the slope. The outline itself is never moved, so the rock
 * the riders and walkers meet is exactly the rock that is drawn.
 */
function paintRockFace(ctx: CanvasRenderingContext2D, outline: readonly Vec[], seed: string, spacing = 26): void {
  const rng = stream(ART, seed);
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  for (const p of outline) {
    minX = Math.min(minX, p.x);
    maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y);
    maxY = Math.max(maxY, p.y);
  }
  const sx = Math.cos(SHADOW.angle);
  const sy = Math.sin(SHADOW.angle);
  for (const [d, a] of [
    [40, 0.12],
    [28, 0.16],
    [16, 0.2],
  ] as const) fill(ctx, outline.map((p) => ({ x: p.x + sx * d, y: p.y + sy * d })), `rgba(18,47,79,${a})`);

  ctx.save();
  trace(ctx, outline, true);
  ctx.clip();
  const base = ctx.createLinearGradient(0, minY, 0, maxY);
  base.addColorStop(0, '#59647f');
  base.addColorStop(1, '#2a3248');
  ctx.fillStyle = base;
  ctx.fillRect(minX - 4, minY - 4, maxX - minX + 8, maxY - minY + 8);
  // Faceted slate: a jittered mesh over the outline, each facet lit by the same low sun as the snow. The relief of
  // the mesh runs in fall-line buttresses, so the rock reads as a face rather than rubble.
  const cols = Math.ceil((maxX - minX) / spacing) + 2;
  const rows = Math.ceil((maxY - minY) / (spacing * 0.8)) + 2;
  const verts: { x: number; y: number; z: number }[] = [];
  for (let j = 0; j < rows; j++) {
    for (let i = 0; i < cols; i++) {
      const x = minX - spacing * 0.5 + i * spacing + rng.range(-0.32, 0.32) * spacing;
      const y = minY - spacing * 0.4 + j * spacing * 0.8 + rng.range(-0.3, 0.3) * spacing;
      const buttress = Math.cos((x / spacing) * Math.PI * 0.9 + rng.range(-0.4, 0.4));
      verts.push({ x, y, z: spacing * (0.7 * buttress + rng.range(0, 0.7)) - (y - minY) * 0.35 });
    }
  }
  const L = { x: -0.62, y: -0.3, z: 0.72 };
  const facet = (a: { x: number; y: number; z: number }, b: typeof a, c: typeof a): void => {
    const ux = b.x - a.x;
    const uy = b.y - a.y;
    const uz = b.z - a.z;
    const vx = c.x - a.x;
    const vy = c.y - a.y;
    const vz = c.z - a.z;
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    if (nz < 0) {
      nx = -nx;
      ny = -ny;
      nz = -nz;
    }
    const len = Math.hypot(nx, ny, nz) || 1;
    const lit = Math.max(0, (nx * L.x + ny * L.y + nz * L.z) / len);
    const up = -ny / len;
    let color: string;
    if (up > 0.3 && rng.chance(0.55)) color = lit > 0.55 ? 'rgba(244,248,255,0.95)' : 'rgba(178,194,228,0.95)';
    else {
      const [r, g, bl] = ramp(ROCK_RAMP, Math.min(1, lit * 1.15));
      color = `rgb(${r | 0},${g | 0},${bl | 0})`;
    }
    ctx.beginPath();
    ctx.moveTo(a.x, a.y);
    ctx.lineTo(b.x, b.y);
    ctx.lineTo(c.x, c.y);
    ctx.closePath();
    ctx.fillStyle = color;
    ctx.fill();
    ctx.lineWidth = 0.8;
    ctx.strokeStyle = color;
    ctx.stroke();
  };
  for (let j = 0; j + 1 < rows; j++) {
    for (let i = 0; i + 1 < cols; i++) {
      const p00 = verts[j * cols + i];
      const p10 = verts[j * cols + i + 1];
      const p01 = verts[(j + 1) * cols + i];
      const p11 = verts[(j + 1) * cols + i + 1];
      facet(p00, p10, p01);
      facet(p10, p11, p01);
    }
  }
  // Cracks down the fall line.
  for (let i = 0; i < cols; i += 2) {
    const line: Vec[] = [];
    for (let j = 0; j < rows; j++) line.push(verts[j * cols + i]);
    stroke(ctx, line, 1.4, 'rgba(10,16,30,0.45)');
  }
  // The lee side of the whole mass is darker than its sun side.
  const lee = ctx.createLinearGradient(minX, 0, maxX, 0);
  lee.addColorStop(0, 'rgba(255,240,226,0.12)');
  lee.addColorStop(0.55, 'rgba(0,0,0,0)');
  lee.addColorStop(1, 'rgba(10,16,36,0.32)');
  ctx.fillStyle = lee;
  ctx.fillRect(minX - 4, minY - 4, maxX - minX + 8, maxY - minY + 8);
  ctx.restore();

  // Snow cornicing over every edge that faces uphill.
  const turn = winding(outline);
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i];
    const b = outline[(i + 1) % outline.length];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    const ny = (-(b.x - a.x) / len) * turn;
    if (ny > -0.45) continue;
    stroke(ctx, [a, b], 9, 'rgba(250,252,255,0.96)');
    stroke(ctx, [{ x: a.x, y: a.y + 5 }, { x: b.x, y: b.y + 5 }], 2.5, 'rgba(98,152,180,0.6)');
  }
  trace(ctx, outline, true);
  ctx.lineWidth = 3.5;
  ctx.lineJoin = 'round';
  ctx.strokeStyle = 'rgba(15,26,44,0.88)';
  ctx.stroke();
}

/**
 * Hourglass Gully's cliff bands and the two rock shoulders at the pinch: a short band of slate with a snow cap on
 * the uphill side and a hard shadow below, so a drop reads as a drop from the map and from the snow.
 */
function paintCliffs(ctx: CanvasRenderingContext2D): void {
  const rng = stream(ART, 'cliffs');
  for (const [n, band] of HOURGLASS_CLIFFS.entries()) {
    const pts = smoothPath(band, 3);
    const upper: Vec[] = [];
    const lower: Vec[] = [];
    pts.forEach((p, i) => {
      const end = i === 0 || i === pts.length - 1 ? 0.35 : 1;
      upper.push({ x: p.x - rng.range(0, 3), y: p.y - (9 + rng.range(0, 4)) * end });
      lower.push({ x: p.x + rng.range(0, 3), y: p.y + (13 + rng.range(0, 6)) * end });
    });
    paintRockFace(ctx, [...upper, ...[...lower].reverse()], `cliff-${n}`, 12);
  }
}

/** Kestrel Chutes: narrow slate ribs, a lit west face and a dark east face, with the chutes left as clean snow between them. */
function paintRibs(ctx: CanvasRenderingContext2D): void {
  const rng = stream(ART, 'ribs');
  for (const [n, rib] of KESTREL_RIBS.entries()) {
    const pts = smoothPath(rib, 2);
    const west: Vec[] = [];
    const east: Vec[] = [];
    pts.forEach((p, i) => {
      const t = i / (pts.length - 1);
      const half = (19 - 12 * t) * (i === 0 || i === pts.length - 1 ? 0.3 : 1);
      west.push({ x: p.x - half - rng.range(0, 5), y: p.y });
      east.push({ x: p.x + half + rng.range(0, 5), y: p.y });
    });
    const outline = [...west, ...[...east].reverse()];
    paintRockFace(ctx, outline, `rib-${n}`, 15);
    // The crest of the rib: a sharp line between the sun face and the lee face, with a little snow along it.
    ctx.save();
    trace(ctx, outline, true);
    ctx.clip();
    fill(ctx, [...pts.map((p) => ({ x: p.x + 1, y: p.y })), ...[...east].reverse()], 'rgba(14,20,36,0.4)');
    stroke(ctx, pts, 2, 'rgba(214,222,238,0.75)');
    for (let i = 1; i < pts.length - 1; i += 2) {
      ctx.beginPath();
      ctx.ellipse(pts[i].x - 3, pts[i].y, rng.range(4, 7), rng.range(7, 13), 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(248,251,255,0.85)';
      ctx.fill();
    }
    ctx.restore();
  }
}

/** Wind-scoured streaks where the ridge wind strips the snow: the crest, the chair spur, the rib tops. */
function paintWindScour(ctx: CanvasRenderingContext2D): void {
  const rng = stream(ART, 'sastrugi');
  const bowl = ZONES['north-bowl'].polygon;
  for (let i = 0; i < 1300; i++) {
    const x = rng.range(100, WORLD.width - 100);
    const y = rng.range(470, 2150);
    const roll = rng.next();
    const len = rng.range(34, 104);
    const lift = rng.range(3, 9);
    const drop = rng.range(-3, 5);
    const width = rng.range(1.6, 3.6);
    const bright = rng.chance(0.5);
    const below = y - crestY(x);
    if (below < 150 || y > treelineY(x) - 60) continue;
    const liftX = LIFT.base.x + ((LIFT.top.x - LIFT.base.x) * (LIFT.base.y - y)) / (LIFT.base.y - LIFT.top.y);
    const exposure = Math.max(Math.exp(-(((below - 260) / 190) ** 2)), 0.8 * Math.exp(-(((x - liftX - 60) / 210) ** 2)), 0.14);
    // The bowl is where that snow ends up: loaded and smooth.
    const sheltered = pointInPolygon({ x, y }, bowl) ? 0.25 : 1;
    if (roll > exposure * sheltered) continue;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + len * 0.5, y - lift, x + len, y + drop - len * 0.1);
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.strokeStyle = bright ? 'rgba(255,255,255,0.42)' : 'rgba(57,110,147,0.2)';
    ctx.stroke();
  }
}

// --- forest -----------------------------------------------------------------

/** Cool shade under the timber and a shadow for each tree, so stands sit on the snow in the field view. */
/** Cast shadows: which way they fall on the ground, in radians, and how long against the height of what casts them. */
export const SHADOW = { angle: 0.5, length: 0.78 } as const;

function paintForestFloor(ctx: CanvasRenderingContext2D, props: readonly Prop[]): void {
  const k = 1 / 16;
  const soft = makeCanvas(WORLD.width * k, WORLD.height * k);
  soft.ctx.fillStyle = 'rgba(51,97,144,0.55)';
  for (const prop of props) {
    if (prop.kind !== 'spruce' && prop.kind !== 'old-spruce') continue;
    soft.ctx.beginPath();
    soft.ctx.arc(prop.pos.x * k, (prop.pos.y - 10) * k, 82 * k, 0, Math.PI * 2);
    soft.ctx.fill();
  }
  ctx.save();
  ctx.globalAlpha = 0.3;
  ctx.drawImage(soft.canvas, 0, 0, WORLD.width, WORLD.height);
  ctx.restore();

  // Low sun from the upper left: every tree and boulder lays a long shadow down and across the slope.
  const sx = Math.cos(SHADOW.angle);
  const sy = Math.sin(SHADOW.angle);
  ctx.fillStyle = 'rgba(38,76,127,0.3)';
  for (const prop of props) {
    if (prop.kind === 'rock' || prop.kind === 'krummholz') {
      const r = prop.kind === 'rock' ? 26 * prop.scale : 15;
      ctx.beginPath();
      ctx.ellipse(prop.pos.x + sx * r * 0.8, prop.pos.y + 2 + sy * r * 0.8, r * 1.5, r * 0.55, SHADOW.angle, 0, Math.PI * 2);
      ctx.fill();
      continue;
    }
    // A spruce throws the shape of a spruce: broad at the foot, stepped in at each tier, to a point.
    const tall = (prop.kind === 'old-spruce' ? 132 : 96) * prop.scale * SHADOW.length;
    const wide = (prop.kind === 'old-spruce' ? 19 : 22) * prop.scale;
    const x = prop.pos.x;
    const y = prop.pos.y + 1;
    const tiers = prop.kind === 'old-spruce' ? 5 : 3;
    ctx.beginPath();
    ctx.moveTo(x - sy * 3, y + sx * 3);
    for (let i = 0; i < tiers; i++) {
      const a = 0.1 + (0.9 * i) / tiers;
      const b = 0.1 + (0.9 * (i + 0.92)) / tiers;
      const w = wide * (1 - (i / tiers) * 0.72);
      ctx.lineTo(x + sx * tall * a - sy * w, y + sy * tall * a + sx * w);
      ctx.lineTo(x + sx * tall * b - sy * w * 0.42, y + sy * tall * b + sx * w * 0.42);
    }
    ctx.lineTo(x + sx * tall, y + sy * tall);
    for (let i = tiers - 1; i >= 0; i--) {
      const a = 0.1 + (0.9 * i) / tiers;
      const b = 0.1 + (0.9 * (i + 0.92)) / tiers;
      const w = wide * (1 - (i / tiers) * 0.72);
      ctx.lineTo(x + sx * tall * b + sy * w * 0.42, y + sy * tall * b - sx * w * 0.42);
      ctx.lineTo(x + sx * tall * a + sy * w, y + sy * tall * a - sx * w);
    }
    ctx.lineTo(x + sy * 3, y - sx * 3);
    ctx.closePath();
    ctx.fill();
  }
}

/** Corridors the routes and the lift cut through the timber, as [points, width] pairs. */
function corridors(): { pts: Vec[]; width: number }[] {
  const out = EDGES.map((e) => ({ pts: smoothPath(e.points, 3), width: e.cut ? 2 * Math.min(...e.cut) : e.kind === 'groomed' ? 150 : e.kind === 'cat-track' ? 84 : e.kind === 'trail' ? 62 : 44 }));
  out.push({ pts: [LIFT.base, LIFT.top], width: 84 });
  return out;
}

/** How deep in a ridge's shadow a world point lies, 0..1, from the relief the hillshade cast. */
function shadowAt(relief: Relief | null, x: number, y: number): number {
  if (!relief) return 0;
  const i = Math.round((x - relief.x0) / relief.cell);
  const j = Math.round((y - relief.y0) / relief.cell);
  if (i < 0 || j < 0 || i >= relief.w || j >= relief.h) return 0;
  return relief.shadow[j * relief.w + i];
}

const mix = (a: readonly number[], b: readonly number[], t: number): string =>
  `rgb(${Math.round(a[0] + (b[0] - a[0]) * t)},${Math.round(a[1] + (b[1] - a[1]) * t)},${Math.round(a[2] + (b[2] - a[2]) * t)})`;

const NEEDLES: Record<Species, { dark: number[]; lit: number[]; height: number; width: number; tiers: number }> = {
  spruce: { dark: [10, 30, 34], lit: [38, 82, 78], height: 122, width: 25, tiers: 5 },
  fir: { dark: [14, 36, 32], lit: [52, 92, 74], height: 104, width: 31, tiers: 4 },
  pine: { dark: [20, 38, 30], lit: [64, 96, 70], height: 112, width: 22, tiers: 3 },
};

/**
 * One evergreen at map zoom: a tiered silhouette lit on its sun side, snow lying on every tier, and a darker
 * east side. `x, y` is the trunk in canvas pixels and `u` canvas pixels per world unit at this tree's size.
 * `snow` 0..1 is how heavily it is loaded; `shade` 0..1 how deep in a ridge's shadow it stands.
 */
function paintEvergreen(ctx: CanvasRenderingContext2D, kind: Species, x: number, y: number, u: number, snow: number, shade: number, roll: number): void {
  const n = NEEDLES[kind];
  const H = n.height * u * (0.9 + 0.2 * roll);
  const W = n.width * u * (0.92 + 0.16 * (1 - roll));
  const top = y - H;
  const light = 1 - 0.55 * shade;
  const dark = mix([4, 14, 20], n.dark, 0.6 + 0.4 * light);
  const lit = mix(n.dark, n.lit, light);
  if (kind === 'pine') {
    // A tall bare stem and a few tufted whorls with snow on their tops.
    ctx.fillStyle = 'rgba(40,28,24,0.9)';
    ctx.fillRect(x - u * 2.2, y - H * 0.55, u * 4.4, H * 0.55);
    for (let i = 0; i < n.tiers; i++) {
      const cy = top + H * (0.16 + i * 0.22);
      const rw = W * (0.55 + 0.25 * i) * (i % 2 ? 1.08 : 0.94);
      const rh = H * 0.13;
      const dx = (i % 2 ? 1 : -1) * W * 0.12;
      ctx.beginPath();
      ctx.ellipse(x + dx, cy, rw, rh, 0, 0, Math.PI * 2);
      ctx.fillStyle = dark;
      ctx.fill();
      ctx.beginPath();
      ctx.ellipse(x + dx - rw * 0.22, cy - rh * 0.1, rw * 0.72, rh * 0.78, 0, 0, Math.PI * 2);
      ctx.fillStyle = lit;
      ctx.fill();
      if (snow > 0.05) {
        ctx.beginPath();
        ctx.ellipse(x + dx - rw * 0.12, cy - rh * 0.5, rw * (0.45 + 0.4 * snow), rh * (0.28 + 0.22 * snow), 0, 0, Math.PI * 2);
        ctx.fillStyle = shade > 0.5 ? 'rgba(196,212,238,0.95)' : 'rgba(250,252,255,0.96)';
        ctx.fill();
      }
    }
    return;
  }
  // Tiered spire: each tier droops to a ragged hem, narrower toward the top.
  const tiers = n.tiers;
  const left: number[] = [];
  const right: number[] = [];
  const hems: { y: number; w: number; yt: number }[] = [];
  for (let i = 0; i < tiers; i++) {
    const f = (i + 1) / tiers;
    const yb = top + H * (0.08 + 0.86 * f);
    const yt = top + H * (0.08 + 0.86 * (i / tiers)) - H * 0.04;
    const w = W * (kind === 'fir' ? 0.3 + 0.7 * f : 0.22 + 0.78 * f);
    hems.push({ y: yb, w, yt });
    left.push(x - w * 0.52, yb - H * 0.05, x - w, yb);
    right.push(x + w * 0.52, yb - H * 0.05, x + w, yb);
  }
  ctx.fillStyle = 'rgba(40,28,24,0.9)';
  ctx.fillRect(x - u * 2.5, y - H * 0.1, u * 5, H * 0.1 + u);
  // Silhouette.
  ctx.beginPath();
  ctx.moveTo(x, top);
  for (let i = 0; i < left.length; i += 2) ctx.lineTo(left[i], left[i + 1]);
  ctx.lineTo(x, hems[tiers - 1].y + H * 0.02);
  for (let i = right.length - 2; i >= 0; i -= 2) ctx.lineTo(right[i], right[i + 1]);
  ctx.closePath();
  ctx.fillStyle = dark;
  ctx.fill();
  // The sun side, west.
  ctx.beginPath();
  ctx.moveTo(x, top);
  for (let i = 0; i < left.length; i += 2) ctx.lineTo(left[i] + u, left[i + 1] - u);
  ctx.lineTo(x + W * 0.08, hems[tiers - 1].y - H * 0.02);
  ctx.closePath();
  ctx.fillStyle = lit;
  ctx.fill();
  // Snow on each tier: bright on the sun side, cold blue on the shaded side.
  if (snow > 0.05) {
    for (const hem of hems) {
      const depth = (hem.y - hem.yt) * (0.22 + 0.3 * snow);
      const sw = hem.w * (0.55 + 0.4 * snow);
      ctx.beginPath();
      ctx.moveTo(x + sw * 0.1, hem.yt + depth * 0.2);
      ctx.lineTo(x - sw * 0.95, hem.y - depth * 0.15);
      ctx.lineTo(x - sw * 0.6, hem.y - depth * 0.95);
      ctx.lineTo(x - sw * 0.15, hem.yt + depth * 1.1);
      ctx.closePath();
      ctx.fillStyle = shade > 0.5 ? 'rgba(200,214,240,0.95)' : 'rgba(250,252,255,0.97)';
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(x + sw * 0.1, hem.yt + depth * 0.2);
      ctx.lineTo(x + sw * 0.8, hem.y - depth * 0.25);
      ctx.lineTo(x + sw * 0.4, hem.y - depth * 0.9);
      ctx.closePath();
      ctx.fillStyle = 'rgba(123,182,197,0.85)';
      ctx.fill();
    }
  }
}

/**
 * The forest at map zoom: every tree that stands in the world painted where it stands, back to front, over a
 * dark canopy floor that closes the gaps in solid timber, with the runs cut through it and each tree's shadow
 * laid on the snow. `k` is canvas pixels per world unit and (ox, oy) the world point at the canvas origin.
 */
function paintForest(target: CanvasRenderingContext2D, trees: readonly Tree[], k: number, ox: number, oy: number, relief: Relief | null): void {
  const w = target.canvas.width;
  const h = target.canvas.height;
  const glades = ZONES['spruce-glades'].polygon;
  const layer = makeCanvas(w, h);
  const c = layer.ctx;

  // Shadows first, on the snow, so every tree stands on its own.
  const sx = Math.cos(SHADOW.angle);
  const sy = Math.sin(SHADOW.angle);
  c.fillStyle = 'rgba(25,60,96,0.32)';
  for (const t of trees) {
    const x = (t.x - ox) * k;
    const y = (t.y - oy) * k;
    const len = 100 * t.s * k * SHADOW.length;
    const wide = 20 * t.s * k;
    c.beginPath();
    c.moveTo(x - sy * wide, y + sx * wide * 0.6);
    c.lineTo(x + sx * len, y + sy * len);
    c.lineTo(x + sy * wide, y - sx * wide * 0.6);
    c.closePath();
    c.fill();
  }
  // The canopy floor: dense stands read as one dark mass, broken stands as separate trees.
  const floor = makeCanvas(w, h);
  floor.ctx.fillStyle = '#0c2024';
  for (const t of trees) {
    floor.ctx.beginPath();
    floor.ctx.ellipse((t.x - ox) * k, (t.y - 34 * t.s - oy) * k, 22 * t.s * k, 30 * t.s * k, 0, 0, Math.PI * 2);
    floor.ctx.fill();
  }
  c.globalAlpha = 0.6;
  c.drawImage(floor.canvas, 0, 0);
  c.globalAlpha = 1;

  const sorted = [...trees].sort((a, b) => a.y - b.y);
  for (const t of sorted) {
    const roll = hash2(Math.round(t.x * 13.7), Math.round(t.y * 5.9));
    const glade = pointInPolygon({ x: t.x, y: t.y }, glades);
    const kind = speciesAt({ x: t.x, y: t.y });
    // More snow on the trees high up near the line and out in the open glades; less down in the dense valley timber.
    const height = 1 - smoothstep(2300, 4400, t.y);
    const snow = Math.max(0.15, Math.min(1, 0.5 + 0.4 * height + (glade ? 0.2 : 0) + 0.3 * (roll - 0.5)));
    paintEvergreen(c, kind, (t.x - ox) * k, (t.y - oy) * k, t.s * k, snow, shadowAt(relief, t.x, t.y), roll);
  }
  // Runs and the lift line stay cut through the timber.
  c.globalCompositeOperation = 'destination-out';
  c.setTransform(k, 0, 0, k, -ox * k, -oy * k);
  for (const cut of corridors()) stroke(c, cut.pts, cut.width * 0.9, '#000');
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.globalCompositeOperation = 'source-over';

  target.save();
  target.setTransform(1, 0, 0, 1, 0, 0);
  target.drawImage(layer.canvas, 0, 0);
  target.restore();
}

/** Spruce Line at map zoom: a ruled double row of tall old spruce, darker and heavier than the timber below. */
function paintSpruceBand(ctx: CanvasRenderingContext2D, props: readonly Prop[], relief: Relief): void {
  const old = props.filter((p) => p.kind === 'old-spruce').sort((a, b) => a.pos.y - b.pos.y);
  const sx = Math.cos(SHADOW.angle);
  const sy = Math.sin(SHADOW.angle);
  for (const p of old) {
    const { x, y } = p.pos;
    fill(ctx, [{ x: x - sy * 14, y: y + sx * 8 }, { x: x + sx * 120, y: y + sy * 120 }, { x: x + sy * 14, y: y - sx * 8 }], 'rgba(25,60,96,0.36)');
  }
  for (const p of old) {
    const roll = hash2(Math.round(p.pos.x * 3.3), Math.round(p.pos.y * 9.1));
    paintEvergreen(ctx, 'spruce', p.pos.x, p.pos.y, 1.2, 0.75, shadowAt(relief, p.pos.x, p.pos.y), roll);
  }
}

// --- trails, base and pads --------------------------------------------------

function paintTrails(ctx: CanvasRenderingContext2D, texel: number = TEXEL, x0 = 0, y0 = 0): void {
  const lines = EDGES.map((e) => ({ e, pts: smoothPath(e.points, 3) }));
  // Beds go on their own layer at full strength and are composited once, so
  // overlapping trails do not stack into bright patches at junctions.
  const layer = makeCanvas(ctx.canvas.width, ctx.canvas.height);
  const bed = layer.ctx;
  bed.scale(1 / texel, 1 / texel);
  bed.translate(-x0, -y0);
  // A run cut narrower than its kind is painted as wide as its cut, so no bed is laid under trees left standing.
  for (const { e, pts } of lines) stroke(bed, pts, e.cut ? 2 * Math.min(...e.cut) : e.kind === 'groomed' ? 172 : e.kind === 'cat-track' ? 92 : e.kind === 'trail' ? 58 : 44, '#f4f8ff');
  for (const p of [LIFT.base, LIFT.top, NODES.cache]) {
    bed.fillStyle = '#f4f8ff';
    bed.beginPath();
    bed.ellipse(p.x, p.y + 10, 110, 60, 0, 0, Math.PI * 2);
    bed.fill();
  }
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalAlpha = 0.5;
  ctx.drawImage(layer.canvas, 0, 0);
  ctx.restore();
  for (const { e, pts } of lines) {
    if (e.kind === 'groomed') {
      for (let o = -72; o <= 72; o += 9) stroke(ctx, offsetPath(pts, o), 2.4, o % 18 === 0 ? 'rgba(123,181,206,0.5)' : 'rgba(255,255,255,0.75)');
      stroke(ctx, offsetPath(pts, 84), 5, 'rgba(98,151,191,0.4)');
      stroke(ctx, offsetPath(pts, -84), 5, 'rgba(255,255,255,0.7)');
      if (e.id === 'aid-station-y') {
        // The pushed-up shoulders are outside the cat's packed path. Fade them in after the fork
        // and out before the receiving apron so neither approach reads like a bank across the road.
        const samples = samplePath(pts, 18, 110).slice(0, -7);
        for (const side of [-1, 1]) {
          const berm = samples.map(({ pos, dir }) => ({ x: pos.x - dir.y * 93 * side, y: pos.y + dir.x * 93 * side }));
          stroke(ctx, berm.map(({ x, y }) => ({ x: x + 5, y: y + 3 })), 18, 'rgba(71,122,168,0.32)');
          stroke(ctx, berm, 14, 'rgba(248,252,255,0.92)');
          stroke(ctx, berm, 4, 'rgba(255,255,255,0.98)');
        }
      }
    } else if (e.kind === 'cat-track') {
      for (const o of [-20, 20]) {
        stroke(ctx, offsetPath(pts, o), 15, 'rgba(97,149,188,0.38)');
        stroke(ctx, offsetPath(pts, o), 13, 'rgba(79,129,173,0.5)', [5, 7]);
      }
      stroke(ctx, offsetPath(pts, 50), 12, 'rgba(28,48,82,0.16)');
      stroke(ctx, offsetPath(pts, -50), 10, 'rgba(255,250,242,0.55)');
      stroke(ctx, offsetPath(pts, 44), 4, 'rgba(98,151,191,0.4)');
      stroke(ctx, offsetPath(pts, -44), 4, 'rgba(255,255,255,0.7)');
    } else if (e.rating) {
      // A rated run: nobody packs it. One faint line of old tracks down untouched snow.
      stroke(ctx, pts, 2.2, 'rgba(98,153,191,0.36)', [38, 26]);
    } else if (e.kind === 'trail') {
      // A ski line through the timber: soft snow with a few old tracks in it, and no machine ruts.
      stroke(ctx, pts, 30, 'rgba(250,252,255,0.5)');
      for (const o of [-9, 3, 11]) stroke(ctx, offsetPath(pts, o), 2.2, 'rgba(98,153,191,0.42)', [46, 18]);
    } else {
      stroke(ctx, pts, 12, 'rgba(89,141,184,0.45)');
      stroke(ctx, pts, 4, 'rgba(69,115,160,0.55)', [14, 12]);
    }
  }
}

/** The valley road below the resort. It carries on into the backdrop. */
function paintRoad(ctx: CanvasRenderingContext2D, x0: number, x1: number): void {
  const top = 4690;
  const bank = ctx.createLinearGradient(0, top - 22, 0, top + 8);
  bank.addColorStop(0, '#eef3fb');
  bank.addColorStop(1, '#b7c4dc');
  ctx.fillStyle = bank;
  ctx.fillRect(x0, top - 22, x1 - x0, 30);
  const asphalt = ctx.createLinearGradient(0, top + 6, 0, top + 84);
  asphalt.addColorStop(0, '#2a3242');
  asphalt.addColorStop(0.2, '#3a4356');
  asphalt.addColorStop(1, '#333b4d');
  ctx.fillStyle = asphalt;
  ctx.fillRect(x0, top + 6, x1 - x0, 78);
  ctx.fillStyle = 'rgba(214,226,244,0.3)';
  ctx.fillRect(x0, top + 14, x1 - x0, 10);
  ctx.fillStyle = 'rgba(160,180,210,0.12)';
  ctx.fillRect(x0, top + 30, x1 - x0, 8);
  ctx.fillRect(x0, top + 58, x1 - x0, 8);
  ctx.strokeStyle = 'rgba(255,214,120,0.75)';
  ctx.lineWidth = 4;
  ctx.setLineDash([36, 30]);
  ctx.beginPath();
  ctx.moveTo(Math.floor(x0 / 66) * 66, top + 46);
  ctx.lineTo(x1, top + 46);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.fillStyle = 'rgba(10,16,30,0.35)';
  ctx.fillRect(x0, top + 84, x1 - x0, 6);
  const verge = ctx.createLinearGradient(0, top + 84, 0, top + 116);
  verge.addColorStop(0, '#c3cfe4');
  verge.addColorStop(1, '#e4ebf7');
  ctx.fillStyle = verge;
  ctx.fillRect(x0, top + 88, x1 - x0, 28);
}

function paintBase(ctx: CanvasRenderingContext2D): void {
  // Packed snow across the base area.
  for (const [rx, ry, alpha] of [
    [820, 215, 0.16],
    [740, 180, 0.2],
    [640, 140, 0.24],
  ]) {
    ctx.fillStyle = `rgba(246,249,255,${alpha})`;
    ctx.beginPath();
    ctx.ellipse(1480, 4400, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  const rng = stream(ART, 'carpark');
  const paints = ['#b24a3c', '#3f6ea8', '#d8dde6', '#2f3a4d', '#c79a3a', '#4f8f77'];
  for (let x = 1120; x < 1900; x += 62) {
    if (rng.chance(0.25)) continue;
    const y = 4612 + rng.range(-3, 3);
    ctx.fillStyle = 'rgba(49,88,129,0.35)';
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

/** Packed snow where people and machines stand. The markings on these pads are drawn live by the scene. */
function paintPads(ctx: CanvasRenderingContext2D): void {
  const lz = LANDMARKS['bench-lz'].pos;
  ctx.fillStyle = 'rgba(244,248,255,0.8)';
  ctx.beginPath();
  ctx.arc(lz.x, lz.y, 86, 0, Math.PI * 2);
  ctx.fill();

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
  }
}

// --- rock -------------------------------------------------------------------

function paintRock(ctx: CanvasRenderingContext2D, polygon: readonly Vec[], seed: string): void {
  paintRockFace(ctx, polygon, seed, 30);
}

// --- finishing --------------------------------------------------------------

function paintGrain(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const tile = makeCanvas(160, 160);
  const image = tile.ctx.createImageData(160, 160);
  const rng = stream(ART, 'grain');
  for (let i = 0; i < 160 * 160; i++) {
    const v = rng.next();
    const bright = v > 0.5;
    image.data[i * 4] = bright ? 255 : 78;
    image.data[i * 4 + 1] = bright ? 255 : 92;
    image.data[i * 4 + 2] = bright ? 255 : 168;
    image.data[i * 4 + 3] = Math.abs(v - 0.5) * 30;
  }
  tile.ctx.putImageData(image, 0, 0);
  ctx.fillStyle = ctx.createPattern(tile.canvas, 'repeat') as CanvasPattern;
  ctx.fillRect(0, 0, width, height);
}

/** Contour accents from the same relief the hillshade uses, only where they explain a slope: the alpine, and strongest in the bowl, the chutes and the gully. */
function paintContours(ctx: CanvasRenderingContext2D, relief: Relief): void {
  const step = 2;
  const cell = CELL * step;
  const interval = 58;
  const stride = relief.w + 2;
  const at = (i: number, j: number): number => relief.heights[(j * step + 1) * stride + (i * step + 1)];
  const cols = Math.floor((relief.w - 1) / step);
  const rows = Math.floor((relief.h - 1) / step);
  const accents = [ZONES['north-bowl'].polygon, ZONES['kestrel-chutes'].polygon, ZONES.hourglass.polygon];
  const strong: number[] = [];
  const plain: number[] = [];
  for (let j = 0; j < rows; j++) {
    const y = j * cell;
    if (y > 2400) break;
    for (let i = 0; i < cols; i++) {
      const x = i * cell;
      const mid = { x: x + cell / 2, y: y + cell / 2 };
      if (mid.y > treelineY(mid.x) - 30 || mid.y < crestY(mid.x) + 130) continue;
      const a = at(i, j);
      const b = at(i + 1, j);
      const c = at(i + 1, j + 1);
      const d = at(i, j + 1);
      const lo = Math.min(a, b, c, d);
      const hi = Math.max(a, b, c, d);
      const first = Math.ceil(lo / interval) * interval;
      if (first > hi) continue;
      const bucket = accents.some((poly) => pointInPolygon(mid, poly)) ? strong : plain;
      for (let level = first; level <= hi; level += interval) {
        const cuts: number[] = [];
        const edge = (va: number, vb: number, ax: number, ay: number, bx2: number, by2: number): void => {
          if (va < level === vb < level) return;
          const t = (level - va) / (vb - va);
          cuts.push(ax + (bx2 - ax) * t, ay + (by2 - ay) * t);
        };
        edge(a, b, x, y, x + cell, y);
        edge(b, c, x + cell, y, x + cell, y + cell);
        edge(c, d, x + cell, y + cell, x, y + cell);
        edge(d, a, x, y + cell, x, y);
        for (let n = 0; n + 3 < cuts.length; n += 4) bucket.push(cuts[n], cuts[n + 1], cuts[n + 2], cuts[n + 3]);
      }
    }
  }
  const draw = (segments: number[], width: number, color: string): void => {
    ctx.beginPath();
    for (let n = 0; n < segments.length; n += 4) {
      ctx.moveTo(segments[n], segments[n + 1]);
      ctx.lineTo(segments[n + 2], segments[n + 3]);
    }
    ctx.lineWidth = width;
    ctx.lineCap = 'round';
    ctx.strokeStyle = color;
    ctx.stroke();
  };
  draw(plain, 5, 'rgba(75,118,169,0.17)');
  draw(strong, 6, 'rgba(64,105,162,0.34)');
}

/** Fade the outer few texels so the ground melts into the backdrop under it instead of ending on a line. */
function featherEdges(ctx: CanvasRenderingContext2D, width: number, height: number, band: number): void {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.globalCompositeOperation = 'destination-out';
  const sides: [number, number, number, number, number, number, number, number][] = [
    [0, 0, band, 0, 0, 0, band, height],
    [width, 0, width - band, 0, width - band, 0, band, height],
    [0, 0, 0, band, 0, 0, width, band],
    [0, height, 0, height - band, 0, height - band, width, band],
  ];
  for (const [gx0, gy0, gx1, gy1, x, y, w, h] of sides) {
    const g = ctx.createLinearGradient(gx0, gy0, gx1, gy1);
    g.addColorStop(0, 'rgba(0,0,0,1)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
  }
  ctx.restore();
}

// --- layers -----------------------------------------------------------------

function paintWorld(props: readonly Prop[]): { canvas: HTMLCanvasElement; relief: Relief } {
  const width = WORLD.width / TEXEL;
  const height = WORLD.height / TEXEL;
  const { canvas, ctx } = makeCanvas(width, height);
  const relief = shadeLayer(0, 0, WORLD.width, WORLD.height, CELL);
  ctx.drawImage(relief.canvas, 0, 0, relief.w * (CELL / TEXEL), relief.h * (CELL / TEXEL));

  ctx.save();
  ctx.scale(1 / TEXEL, 1 / TEXEL);
  paintSky(ctx, 0, WORLD.width, 0);
  paintCrest(ctx, 0, WORLD.width);
  paintBowl(ctx);
  paintGully(ctx);
  paintWindScour(ctx);
  paintForestFloor(ctx, props);
  stroke(ctx, [LIFT.base, LIFT.top], 96, 'rgba(240,246,255,0.42)');
  paintBase(ctx);
  paintRoad(ctx, 0, WORLD.width);
  paintTrails(ctx);
  paintRibs(ctx);
  paintCliffs(ctx);
  paintPads(ctx);
  ROCKS.forEach((r) => paintRock(ctx, r.polygon, r.id));
  ctx.restore();

  paintGrain(ctx, width, height);
  featherEdges(ctx, width, height, 10);
  return { canvas, relief };
}

function paintOverview(ground: HTMLCanvasElement, relief: Relief, props: readonly Prop[], backdropTrees: readonly Tree[]): HTMLCanvasElement {
  const k = 1 / OVERVIEW_TEXEL;
  const { canvas, ctx } = makeCanvas((WORLD.width + OVERVIEW_PAD * 2) * k, (WORLD.height + OVERVIEW_PAD * 2) * k);
  ctx.drawImage(ground, OVERVIEW_PAD * k, OVERVIEW_PAD * k, WORLD.width * k, WORLD.height * k);
  ctx.setTransform(k, 0, 0, k, OVERVIEW_PAD * k, OVERVIEW_PAD * k);
  paintContours(ctx, relief);
  const trees: Tree[] = props.filter((p) => p.kind === 'spruce').map((p) => ({ x: p.pos.x, y: p.pos.y, s: p.scale }));
  const reach = OVERVIEW_PAD + 60;
  for (const t of backdropTrees) {
    if (t.x > -reach && t.x < WORLD.width + reach && t.y < WORLD.height + reach) trees.push(t);
  }
  paintForest(ctx, trees, k, -OVERVIEW_PAD, -OVERVIEW_PAD, relief);
  paintSpruceBand(ctx, props, relief);
  // The margin past the world edge fades out, so the masses run on into the backdrop without a cut line.
  featherEdges(ctx, canvas.width, canvas.height, OVERVIEW_PAD * k);
  return canvas;
}

function paintBackdrop(trees: readonly Tree[]): HTMLCanvasElement {
  const x0 = -SURROUND.left;
  const y0 = -SURROUND.top;
  const x1 = WORLD.width + SURROUND.right;
  const y1 = WORLD.height + SURROUND.bottom;
  const k = 1 / BACKDROP_TEXEL;
  const { canvas, ctx } = makeCanvas((x1 - x0) * k, (y1 - y0) * k);
  const cell = 12;
  const relief = shadeLayer(x0, y0, x1, y1, cell);
  ctx.drawImage(relief.canvas, 0, 0, relief.w * cell * k, relief.h * cell * k);

  ctx.save();
  ctx.setTransform(k, 0, 0, k, -x0 * k, -y0 * k);
  paintSky(ctx, x0, x1, y0);
  paintCrest(ctx, x0, x1);
  paintRoad(ctx, x0, x1);
  paintForest(ctx, trees, k, x0, y0, relief);
  ctx.restore();

  // Haze the foothills toward the HUD ink with distance from the resort, then let them fade out entirely.
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = image.data;
  const ink = [parseInt(BACKDROP_INK.slice(1, 3), 16), parseInt(BACKDROP_INK.slice(3, 5), 16), parseInt(BACKDROP_INK.slice(5, 7), 16)];
  const haze = [50, 64, 118];
  for (let j = 0; j < canvas.height; j++) {
    const y = y0 + (j + 0.5) * BACKDROP_TEXEL;
    const dy = y < 0 ? -y / SURROUND.top : y > WORLD.height ? (y - WORLD.height) / SURROUND.bottom : 0;
    for (let i = 0; i < canvas.width; i++) {
      const x = x0 + (i + 0.5) * BACKDROP_TEXEL;
      const dx = x < 0 ? -x / SURROUND.left : x > WORLD.width ? (x - WORLD.width) / SURROUND.right : 0;
      if (dx === 0 && dy === 0) continue;
      const reach = Math.hypot(dx, dy);
      // No haze at the world edge itself, so the playable ground runs into the foothills without a line.
      const d = reach + 0.16 * fbm(x / 420, y / 420) * smoothstep(0, 0.2, reach);
      const o = (j * canvas.width + i) * 4;
      // Above the world the sky is already dark; only the sides and the valley need hazing.
      const sky = y < crestY(x);
      const h = sky ? 0 : smoothstep(0, 0.55, d) * 0.66;
      const dark = smoothstep(0.4, 1, d);
      for (let c = 0; c < 3; c++) {
        const hazed = data[o + c] + (haze[c] - data[o + c]) * h;
        data[o + c] = hazed + (ink[c] - hazed) * dark;
      }
      data[o + 3] = 255 * (1 - smoothstep(0.82, 1, Math.max(dx, dy)));
    }
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}

/**
 * What lies on the snow and is not the snow itself: the groomed runs, cat tracks and trails, the packed
 * pads, the base area and the valley road, on a transparent canvas. The Dimensional Map drapes this over
 * its terrain, so a road is the same road in both views. `texel` is world units per pixel.
 */
export function paintSurface(x0: number, y0: number, width: number, height: number, texel: number): HTMLCanvasElement {
  const { canvas, ctx } = makeCanvas(Math.round(width / texel), Math.round(height / texel));
  ctx.save();
  ctx.scale(1 / texel, 1 / texel);
  ctx.translate(-x0, -y0);
  stroke(ctx, [LIFT.base, LIFT.top], 96, 'rgba(240,246,255,0.42)');
  paintBase(ctx);
  paintRoad(ctx, x0, x0 + width);
  paintTrails(ctx, texel, x0, y0);
  paintPads(ctx);
  ctx.restore();
  return canvas;
}

export function paintGround(props: readonly Prop[]): Painted {
  const backdropTrees: Tree[] = buildBackdropTrees().map((t) => ({ x: t.pos.x, y: t.pos.y, s: t.scale }));
  const world = paintWorld(props);
  const overview = paintOverview(world.canvas, world.relief, props, backdropTrees);
  const backdrop = paintBackdrop(backdropTrees);

  const mini = makeCanvas(300, 450);
  const k = 1 / OVERVIEW_TEXEL;
  mini.ctx.drawImage(overview, OVERVIEW_PAD * k, OVERVIEW_PAD * k, WORLD.width * k, WORLD.height * k, 0, 0, 300, 450);
  return { ground: world.canvas, overview, backdrop, minimap: mini.canvas };
}
