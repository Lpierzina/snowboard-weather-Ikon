// Every sprite in the game is drawn here with canvas calls and packed into one
// atlas at startup. No image files, no external assets.

import { INK, PAL } from './palette';
import { drawRider } from '../characters/rider-art';
import { SQUIRREL_COATS as SQUIRREL_FUR } from '../chase/squirrel-mesh';

type Ctx = CanvasRenderingContext2D;

export interface Frame {
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  /** Ground contact point, as a fraction of the frame. */
  ox: number;
  oy: number;
}

interface Def {
  name: string;
  w: number;
  h: number;
  ox: number;
  oy: number;
  draw: (c: Ctx) => void;
}

/** Sprites are drawn at this multiple and shown at 1 / SUPERSAMPLE so they stay crisp when the field camera zooms in. */
export const SUPERSAMPLE = 2;

const defs: Def[] = [];
const def = (name: string, w: number, h: number, ox: number, oy: number, draw: (c: Ctx) => void): void => {
  defs.push({ name, w, h, ox, oy, draw });
};

// --- drawing helpers --------------------------------------------------------

function poly(c: Ctx, pts: number[], fill: string | null, lw = 2.5, strokeColor: string = INK): void {
  c.beginPath();
  for (let i = 0; i < pts.length; i += 2) {
    if (i === 0) c.moveTo(pts[i], pts[i + 1]);
    else c.lineTo(pts[i], pts[i + 1]);
  }
  c.closePath();
  if (fill) {
    c.fillStyle = fill;
    c.fill();
  }
  if (lw > 0) {
    c.lineWidth = lw;
    c.lineJoin = 'round';
    c.strokeStyle = strokeColor;
    c.stroke();
  }
}

function rr(c: Ctx, x: number, y: number, w: number, h: number, r: number, fill: string | null, lw = 2.5, strokeColor: string = INK): void {
  c.beginPath();
  c.roundRect(x, y, w, h, r);
  if (fill) {
    c.fillStyle = fill;
    c.fill();
  }
  if (lw > 0) {
    c.lineWidth = lw;
    c.strokeStyle = strokeColor;
    c.stroke();
  }
}

function ell(c: Ctx, x: number, y: number, rx: number, ry: number, fill: string | null, lw = 2.5, rot = 0, strokeColor: string = INK): void {
  c.beginPath();
  c.ellipse(x, y, rx, ry, rot, 0, Math.PI * 2);
  if (fill) {
    c.fillStyle = fill;
    c.fill();
  }
  if (lw > 0) {
    c.lineWidth = lw;
    c.strokeStyle = strokeColor;
    c.stroke();
  }
}

function seg(c: Ctx, pts: number[], color: string, lw: number): void {
  c.beginPath();
  for (let i = 0; i < pts.length; i += 2) {
    if (i === 0) c.moveTo(pts[i], pts[i + 1]);
    else c.lineTo(pts[i], pts[i + 1]);
  }
  c.lineWidth = lw;
  c.lineCap = 'round';
  c.lineJoin = 'round';
  c.strokeStyle = color;
  c.stroke();
}

function glow(c: Ctx, x: number, y: number, r: number, color: string): void {
  const g = c.createRadialGradient(x, y, 0, x, y, r);
  g.addColorStop(0, color);
  g.addColorStop(1, 'rgba(255,190,90,0)');
  c.fillStyle = g;
  c.fillRect(x - r, y - r, r * 2, r * 2);
}

function label(c: Ctx, text: string, x: number, y: number, size: number, color: string, weight = 800): void {
  c.font = `${weight} ${size}px "Trebuchet MS", "Segoe UI", system-ui, sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillStyle = color;
  c.fillText(text, x, y);
}

function litWindow(c: Ctx, x: number, y: number, w: number, h: number, mullions = 1): void {
  glow(c, x + w / 2, y + h / 2, Math.max(w, h) * 1.25, 'rgba(255,190,90,0.4)');
  rr(c, x, y, w, h, 2, PAL.window, 2.5);
  c.fillStyle = PAL.windowHot;
  c.fillRect(x + 2, y + 2, w - 4, h * 0.42);
  for (let i = 1; i <= mullions; i++) seg(c, [x + (w * i) / (mullions + 1), y, x + (w * i) / (mullions + 1), y + h], INK, 2);
}

// --- trees and rock ---------------------------------------------------------

/** How much bare trunk shows under a tree's lowest branches, in sprite pixels. */
const TRUNK = 4;

/** A small deterministic sequence for sprite detail, so every build draws the same needles. */
function jitter(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s ^ (s >>> 15), 2246822519) + 0x9e3779b9) >>> 0;
    return s / 4294967296;
  };
}

const SOFT_INK = 'rgba(15,26,44,0.82)';

interface Conifer {
  tiers: number;
  /** Half the spread of the lowest tier. */
  width: number;
  /** How far each tier climbs above the one under it. */
  rise: number;
  dark: string;
  mid: string;
  lit: string;
  /** 0..1, how heavily the branches are loaded. */
  snow: number;
  /** How far the hem of each tier droops: spruce hangs, fir sweeps out flatter. */
  droop: number;
  seed: number;
}

/**
 * A snow-loaded conifer, lit from the west: each tier a drooping skirt of boughs with a ragged hem, needles
 * picked out on the sun side, snow lying along every tier just under the hem of the one above, and a few
 * clumps on the bough tips.
 */
function conifer(c: Ctx, cx: number, base: number, o: Conifer): void {
  const rnd = jitter(o.seed);
  // The well the trunk stands in, then the trunk itself, clear of the lowest branches.
  ell(c, cx + 2, base, 12, 3.8, 'rgba(36,58,118,0.42)', 0);
  rr(c, cx - 3.5, base - TRUNK - 9, 7, TRUNK + 9, 1.5, PAL.trunk, 1.6, SOFT_INK);
  rr(c, cx + 0.5, base - TRUNK - 8, 2.5, TRUNK + 7, 1, 'rgba(0,0,0,0.3)', 0);
  const tiers: { skirt: number[]; hem: number[]; hw: number; yt: number }[] = [];
  for (let i = 0; i < o.tiers; i++) {
    const t = i / o.tiers;
    const hw = o.width * (1 - t * 0.78) * (0.94 + rnd() * 0.12);
    const yb = base - 8 - TRUNK - i * o.rise;
    const yt = yb - o.rise * 1.8;
    const lean = (rnd() - 0.5) * 2;
    // Hem points, west tip to east tip, each bough hanging a little lower at its tip.
    const hem: number[] = [];
    const boughs = 3 + (hw > 14 ? 2 : 0);
    for (let b = 0; b <= boughs; b++) {
      const f = b / boughs;
      const x = cx - hw + 2 * hw * f + lean;
      const sag = b % 2 === 0 ? o.droop : -o.droop * 0.35;
      hem.push(x, yb + sag * (1 - Math.abs(f - 0.5)) + (rnd() - 0.5) * 2);
    }
    const skirt = [cx, yt];
    for (let b = hem.length - 2; b >= 0; b -= 2) skirt.push(hem[b], hem[b + 1]);
    poly(c, skirt, o.dark, 1.7, SOFT_INK);
    // The sun side of the tier.
    poly(c, [cx, yt + 2, cx - hw * 0.08, yb - 2, cx - hw * 0.5, yb, cx - hw + 2, yb - 1], o.mid, 0);
    poly(c, [cx - 1, yt + 4, cx - hw * 0.3, yb - o.rise * 0.7, cx - hw * 0.8, yb - 2], o.lit, 0);
    // Needles: short dark strokes down the boughs.
    for (let n = 0; n < 3 + Math.round(hw / 6); n++) {
      const f = rnd();
      const x = cx + (rnd() * 2 - 1) * hw * 0.8 * f;
      const y = yt + (yb - yt) * (0.35 + 0.6 * f);
      seg(c, [x, y, x + (x < cx ? -2.5 : 2.5), y + 3], 'rgba(4,14,18,0.45)', 1.2);
    }
    tiers.push({ skirt, hem, hw, yt });
  }
  if (o.snow <= 0) return;
  const thick = 2 + o.rise * 0.42 * o.snow;
  for (let i = 0; i < tiers.length; i++) {
    const tier = tiers[i];
    const above = tiers[i + 1];
    c.save();
    c.beginPath();
    for (let p = 0; p < tier.skirt.length; p += 2) (p === 0 ? c.moveTo : c.lineTo).call(c, tier.skirt[p], tier.skirt[p + 1]);
    c.closePath();
    c.clip();
    if (above) {
      // The band of bough showing under the tier above carries the snow: bright to the west, cold blue to the east.
      const top: number[] = [];
      const bottom: number[] = [];
      for (let p = 0; p < above.hem.length; p += 2) {
        const x = cx + (above.hem[p] - cx) * 1.25;
        const f = Math.abs(x - cx) / (tier.hw || 1);
        top.push(x, above.hem[p + 1] - 0.5);
        bottom.push(x, above.hem[p + 1] + thick * (1 - 0.45 * f) + (rnd() - 0.5) * 1.5);
      }
      const band = [...top];
      for (let p = bottom.length - 2; p >= 0; p -= 2) band.push(bottom[p], bottom[p + 1]);
      poly(c, band, PAL.snowShade, 0);
      c.beginPath();
      c.rect(cx - tier.hw - 4, 0, tier.hw * 1.15 + 4, base);
      c.clip();
      poly(c, band, PAL.snowLit, 0);
    } else {
      // The leader: a cap on the very top.
      poly(c, [cx, tier.yt - 1, cx - tier.hw, tier.yt + o.rise * 1.3, cx - tier.hw * 0.3, tier.yt + o.rise * 0.9, cx + tier.hw * 0.5, tier.yt + o.rise * 1.1], PAL.snowLit, 0);
    }
    c.restore();
    // Clumps on the bough tips that stand out past the tier above.
    for (let b = 0; b < tier.hem.length; b += 2) {
      if (b === 0 || b === tier.hem.length - 2 ? rnd() > 0.35 + 0.65 * o.snow : rnd() > o.snow * 0.25) continue;
      const west = tier.hem[b] < cx;
      ell(c, tier.hem[b] + (west ? 2.5 : -2.5), tier.hem[b + 1] - 3, 3.6, 2.4, west ? PAL.snowLit : PAL.snowShade, 0);
    }
  }
}

/** A pine: a tall bare stem and a few tufted whorls, each with snow lying on its top. */
function pine(c: Ctx, cx: number, base: number, o: { seed: number; snow: number; spread: number }): void {
  const rnd = jitter(o.seed);
  ell(c, cx + 2, base, 11, 3.6, 'rgba(36,58,118,0.42)', 0);
  poly(c, [cx - 3.2, base - 2, cx - 1.6, base - 92, cx + 1.6, base - 92, cx + 3.2, base - 2], PAL.trunk, 1.6, SOFT_INK);
  seg(c, [cx + 1, base - 6, cx + 0.6, base - 86], 'rgba(0,0,0,0.3)', 1.6);
  const whorls = [
    { y: base - 42, w: o.spread, h: 12 },
    { y: base - 60, w: o.spread * 0.86, h: 12 },
    { y: base - 78, w: o.spread * 0.66, h: 11 },
    { y: base - 93, w: o.spread * 0.42, h: 9 },
  ];
  for (const [i, wh] of whorls.entries()) {
    const dx = (i % 2 ? 1 : -1) * (3 + rnd() * 3);
    const lobes = 3;
    for (let l = 0; l < lobes; l++) {
      const lx = cx + dx + (l - 1) * wh.w * 0.55 + (rnd() - 0.5) * 3;
      ell(c, lx, wh.y + (l === 1 ? -3 : 0), wh.w * 0.5, wh.h * 0.8, '#1c3a30', 1.6, 0, SOFT_INK);
    }
    for (let l = 0; l < lobes; l++) {
      const lx = cx + dx + (l - 1) * wh.w * 0.55;
      ell(c, lx - 2, wh.y - 1 + (l === 1 ? -3 : 0), wh.w * 0.36, wh.h * 0.55, l === 2 ? '#24463a' : '#3c6a52', 0);
      if (rnd() < 0.4 + 0.6 * o.snow) ell(c, lx - 1, wh.y - wh.h * 0.45 + (l === 1 ? -3 : 0), wh.w * (0.25 + 0.15 * o.snow), wh.h * 0.32, l === 2 ? PAL.snowShade : PAL.snowLit, 0);
    }
  }
}

const SPRUCE_INK = { dark: '#0c2427', mid: '#1d4440', lit: '#2f6a5c' };
const FIR_INK = { dark: '#12302a', mid: '#2a5644', lit: '#3f7a5c' };

def('spruce-0', 64, 112, 0.5, 0.95, (c) => conifer(c, 32, 106, { tiers: 5, width: 25, rise: 15.5, ...SPRUCE_INK, snow: 0.66, droop: 5, seed: 11 }));
def('spruce-1', 64, 112, 0.5, 0.95, (c) => conifer(c, 32, 106, { tiers: 6, width: 22, rise: 13.2, ...SPRUCE_INK, snow: 0.5, droop: 4.5, seed: 23 }));
def('fir-0', 64, 112, 0.5, 0.95, (c) => conifer(c, 32, 106, { tiers: 4, width: 29, rise: 19, ...FIR_INK, snow: 0.82, droop: 3, seed: 37 }));
def('fir-1', 64, 112, 0.5, 0.95, (c) => conifer(c, 32, 106, { tiers: 5, width: 27, rise: 16, ...FIR_INK, snow: 0.72, droop: 3.5, seed: 41 }));
def('pine-0', 64, 112, 0.5, 0.95, (c) => pine(c, 32, 106, { seed: 53, snow: 0.7, spread: 26 }));
def('pine-1', 64, 112, 0.5, 0.95, (c) => pine(c, 32, 106, { seed: 67, snow: 0.5, spread: 23 }));
def('old-spruce', 60, 156, 0.5, 0.96, (c) => conifer(c, 30, 150, { tiers: 8, width: 23, rise: 15, dark: '#081c20', mid: '#143834', lit: '#22544c', snow: 0.8, droop: 5, seed: 79 }));

/** Slate lit from the west: a pale sun face, a mid face and a dark lee face, with snow on the ledges. */
function boulder(c: Ctx, outline: number[], faces: { pts: number[]; fill: string }[], ledges: number[][]): void {
  poly(c, outline, PAL.rock, 0);
  for (const f of faces) poly(c, f.pts, f.fill, 0);
  for (const l of ledges) poly(c, l, PAL.snowLit, 0);
  poly(c, outline, null, 2, SOFT_INK);
}

for (const v of [0, 1]) {
  def(`krummholz-${v}`, 46, 34, 0.5, 0.88, (c) => {
    // Wind-stunted spruce mats: low, dense, swept east, snow packed into their tops.
    ell(c, 24, 30, 20, 3.5, 'rgba(36,58,118,0.35)', 0);
    ell(c, 15, 22, 12, 9, SPRUCE_INK.dark, 1.6, 0, SOFT_INK);
    ell(c, 30, 20, 14, 11, v ? SPRUCE_INK.mid : SPRUCE_INK.dark, 1.6, 0, SOFT_INK);
    ell(c, 22, 15, 11, 8, SPRUCE_INK.mid, 1.6, 0, SOFT_INK);
    ell(c, 18, 15, 6, 5, SPRUCE_INK.lit, 0);
    ell(c, 11, 19, 5, 4, SPRUCE_INK.lit, 0);
    ell(c, 21, 10.5, 9, 4, PAL.snowLit, 0);
    ell(c, 32, 13, 8, 3.4, v ? PAL.snowShade : PAL.snowLit, 0);
    ell(c, 12, 16, 5, 2.4, PAL.snowLit, 0);
  });
  def(`rock-${v}`, 68, 48, 0.5, 0.85, (c) => {
    ell(c, 42, 42, 26, 5, 'rgba(36,58,118,0.35)', 0);
    if (v === 0) {
      boulder(
        c,
        [6, 40, 10, 24, 18, 14, 30, 8, 44, 10, 52, 16, 60, 30, 62, 40],
        [
          { pts: [10, 24, 18, 14, 30, 8, 28, 26, 22, 40, 6, 40], fill: '#7d879f' },
          { pts: [30, 8, 44, 10, 40, 26, 28, 26], fill: '#5c6782' },
          { pts: [44, 10, 52, 16, 60, 30, 62, 40, 40, 40, 40, 26], fill: PAL.rockDark },
          { pts: [28, 26, 40, 26, 40, 40, 22, 40], fill: '#4a546e' },
        ],
        [
          [12, 22, 18, 14, 30, 8, 44, 10, 50, 15, 42, 17, 34, 14, 26, 17, 18, 22],
          [24, 27, 30, 25, 38, 27, 32, 29],
        ],
      );
      seg(c, [29, 14, 27, 26], 'rgba(15,26,44,0.5)', 1.2);
    } else {
      boulder(
        c,
        [4, 42, 10, 28, 20, 22, 28, 12, 36, 7, 48, 12, 56, 22, 64, 42],
        [
          { pts: [10, 28, 20, 22, 28, 12, 36, 7, 32, 28, 24, 42, 4, 42], fill: '#7d879f' },
          { pts: [36, 7, 48, 12, 44, 28, 32, 28], fill: '#5c6782' },
          { pts: [48, 12, 56, 22, 64, 42, 42, 42, 44, 28], fill: PAL.rockDark },
        ],
        [
          [22, 21, 28, 12, 36, 7, 48, 12, 52, 17, 44, 18, 36, 13, 30, 18],
          [8, 30, 14, 25, 20, 26, 14, 30],
        ],
      );
      seg(c, [36, 13, 33, 27], 'rgba(15,26,44,0.5)', 1.2);
    }
    // Half buried: snow drifted up against the foot of it, deeper on the windward side.
    poly(c, [0, 48, 0, 41, 9, 35, 20, 37, 30, 41, 42, 39, 54, 36.5, 63, 39, 68, 43, 68, 48], PAL.snowLit, 0);
    poly(c, [30, 41, 42, 39, 54, 36.5, 63, 39, 68, 43, 68, 48, 34, 48], PAL.snowShade, 0);
    seg(c, [0, 41, 9, 35, 20, 37, 30, 41, 42, 39, 54, 36.5, 63, 39, 68, 43], 'rgba(70,96,160,0.55)', 1.4);
  });
}

// --- lift -------------------------------------------------------------------

function tower(c: Ctx, n: number, banded: boolean): void {
  const cx = 40;
  ell(c, cx, 190, 16, 6, '#c8d2e2', 2);
  // A tapered steel lattice: two legs, cross-braced, lit on the west leg.
  const legs = (y: number): number => 4 + ((y - 34) / 156) * 6;
  poly(c, [cx - legs(190), 190, cx - legs(34), 34, cx + legs(34), 34, cx + legs(190), 190], 'rgba(86,97,120,0.28)', 0);
  seg(c, [cx - legs(190), 190, cx - legs(34), 34], '#b4c0d2', 3.2);
  seg(c, [cx + legs(190), 190, cx + legs(34), 34], PAL.steelDark, 3.2);
  for (let y = 40; y < 184; y += 18) {
    const y2 = y + 18;
    seg(c, [cx - legs(y), y, cx + legs(y2), y2], PAL.steel, 1.4);
    seg(c, [cx + legs(y), y, cx - legs(y2), y2], PAL.steelDark, 1.4);
    seg(c, [cx - legs(y), y, cx + legs(y), y], PAL.steel, 1.2);
  }
  seg(c, [cx - legs(190), 190, cx - legs(34), 34, cx + legs(34), 34, cx + legs(190), 190], SOFT_INK, 1);
  // Crossarm and sheave trains.
  rr(c, 6, 22, 68, 9, 3, PAL.steelDark, 2.2);
  rr(c, 8, 23, 30, 3, 1.5, '#8a97ab', 0);
  for (const x of [13, 67]) {
    rr(c, x - 9, 12, 18, 7, 3, PAL.steel, 2);
    ell(c, x - 5, 15.5, 3.2, 3.2, INK, 0);
    ell(c, x + 5, 15.5, 3.2, 3.2, INK, 0);
  }
  poly(c, [cx - 8, 34, cx + 8, 34, cx + 5, 22, cx - 5, 22], PAL.steelDark, 2.2);
  // Maintenance ladder up the west leg.
  for (let y = 46; y < 180; y += 7) seg(c, [cx - legs(y) - 2.5, y, cx - legs(y) + 1.5, y], 'rgba(220,228,240,0.7)', 1);
  // Snow on the arm and rime on the sheaves.
  rr(c, 8, 18, 64, 5, 2.5, PAL.snowLit, 0);
  ell(c, 13, 11.5, 8, 2, PAL.snowLit, 0);
  ell(c, 67, 11.5, 8, 2, PAL.snowLit, 0);
  finish(c, 80, 198, 190, [], [], false);
  // Tower Three's bands and the plates are identification marks, so they stay out of the shading.
  if (banded) {
    for (const y of [70, 96, 150]) {
      const w = legs(y) + 1.5;
      poly(c, [cx - w, y, cx + w, y, cx + w + 0.6, y + 13, cx - w - 0.6, y + 13], PAL.amber, 1.8, SOFT_INK);
    }
  }
  const py = 112;
  rr(c, cx - 14, py, 28, 24, 4, banded ? PAL.amber : '#f1f5fb', 2.5);
  label(c, String(n), cx, py + 13, 19, INK, 900);
}

for (let n = 1; n <= 5; n++) def(`tower-${n}`, 80, 198, 0.5, 190 / 198, (c) => tower(c, n, n === 3));

// A chair as `chair-seat.ts` measures it: the grip at the top, the hanger, the backrest from 30 down, the bench from
// 39 down, and a footrest bar below the bench. 50 tall: what the lift's clearance rules allow for an empty chair.
def('chair', 34, 50, 0.5, 0, (c) => {
  seg(c, [17, 1, 17, 30], PAL.steelDark, 3);
  seg(c, [17, 22, 5, 30], PAL.steelDark, 2.2);
  seg(c, [17, 22, 29, 30], PAL.steelDark, 2.2);
  rr(c, 4, 30, 26, 4, 2, PAL.steel, 2);
  seg(c, [5, 34, 5, 44], PAL.steelDark, 2.5);
  seg(c, [29, 34, 29, 44], PAL.steelDark, 2.5);
  rr(c, 3, 39, 28, 7, 3, '#2f4a78', 2.2);
  seg(c, [6, 48.4, 28, 48.4], PAL.steelDark, 1.8);
});

def('terminal', 190, 150, 0.5, 132 / 150, (c) => {
  // Open-sided: four posts and a roofed bullwheel, so people pass underneath.
  for (const x of [22, 168]) rr(c, x - 5, 62, 10, 74, 2, PAL.steelDark, 2.5);
  for (const x of [52, 138]) rr(c, x - 4, 56, 8, 62, 2, PAL.steel, 2.5);
  poly(c, [8, 66, 28, 24, 162, 24, 182, 66], '#33507f', 3);
  poly(c, [8, 66, 28, 24, 95, 24, 95, 66], '#3f63a0', 0);
  poly(c, [22, 30, 30, 12, 160, 12, 168, 30], PAL.snowLit, 3);
  poly(c, [100, 12, 160, 12, 168, 30, 108, 30], PAL.snowShade, 0);
  rr(c, 60, 40, 70, 18, 4, PAL.amber, 2.5);
  label(c, 'STORMLINE', 95, 49.5, 11, INK, 900);
  ell(c, 95, 74, 30, 7, PAL.steelDark, 2.5);
  ell(c, 95, 74, 24, 4.5, '#7b8aa3', 0);
  poly(c, [8, 66, 28, 24, 162, 24, 182, 66], null, 3);
  // The operator's booth under the east end, its window lit.
  rr(c, 140, 96, 34, 38, 2, '#2f4a78', 2, SOFT_INK);
  litWindow(c, 146, 102, 22, 14, 1);
  rr(c, 138, 92, 38, 6, 3, PAL.snowLit, 1.4, SOFT_INK);
  finish(c, 190, 150, 132, [[10, 180, 66]], [
    [10, 40],
    [150, 182],
  ]);
});

// --- structure finishing ----------------------------------------------------

/**
 * The last pass over a structure sprite, shared so every building and lift part sits in the same light: the low
 * west sun across the walls, the foot darkened where it meets the snow, a contact shadow and a cast shadow on the
 * snow behind it, snow lying out over each eave with icicles under it, and drifts banked against the walls.
 * `ground` is the sprite row the structure stands on; `eaves` are [x0, x1, y] runs; `drifts` are [x0, x1] runs.
 */
function finish(c: Ctx, w: number, h: number, ground: number, eaves: readonly (readonly [number, number, number])[], drifts: readonly (readonly [number, number])[] = [], grounded = true): void {
  const rnd = jitter(w * 131 + h * 17 + ground);
  c.save();
  c.globalCompositeOperation = 'source-atop';
  const side = c.createLinearGradient(0, 0, w, 0);
  side.addColorStop(0, 'rgba(255,230,200,0.14)');
  side.addColorStop(0.45, 'rgba(255,255,255,0)');
  side.addColorStop(1, 'rgba(10,20,48,0.3)');
  c.fillStyle = side;
  c.fillRect(0, 0, w, h);
  const foot = c.createLinearGradient(0, ground - 30, 0, ground);
  foot.addColorStop(0, 'rgba(16,26,56,0)');
  foot.addColorStop(1, 'rgba(16,26,56,0.3)');
  c.fillStyle = foot;
  c.fillRect(0, ground - 30, w, 30);
  c.restore();
  if (grounded) castFoot(c, w, h, ground);
  for (const [x0, x1] of drifts) {
    for (let x = x0; x < x1; x += 14 + rnd() * 10) ell(c, x + 8, ground - 2, 11 + rnd() * 8, 4 + rnd() * 3, x < (x0 + x1) / 2 + w * 0.1 ? PAL.snowLit : PAL.snowMid, 0);
    seg(c, [x0, ground + 1, x1, ground + 1], 'rgba(90,112,170,0.45)', 1.4);
  }
  for (const [x0, x1, y] of eaves) {
    rr(c, x0, y - 3, x1 - x0, 6.5, 3.2, PAL.snowLit, 1.4, SOFT_INK);
    seg(c, [x0 + (x1 - x0) * 0.55, y + 2.5, x1 - 3, y + 2.5], 'rgba(130,154,206,0.8)', 1.6);
    for (let x = x0 + 4 + rnd() * 5; x < x1 - 3; x += 6 + rnd() * 8) {
      const len = 3 + rnd() * 9;
      poly(c, [x - 1.6, y + 3, x + 1.6, y + 3, x + 0.2, y + 3 + len], 'rgba(222,236,255,0.95)', 0.7, 'rgba(80,110,170,0.7)');
    }
  }
}

/** A structure's shadow on the snow and its contact shade. Left off where a structure stands on a route, so the route stays readable. */
function castFoot(c: Ctx, w: number, h: number, ground: number): void {
  c.save();
  c.globalCompositeOperation = 'destination-over';
  const cast = c.createLinearGradient(w * 0.3, 0, w, 0);
  cast.addColorStop(0, 'rgba(24,40,96,0.34)');
  cast.addColorStop(1, 'rgba(24,40,96,0)');
  c.fillStyle = cast;
  c.beginPath();
  c.moveTo(w * 0.1, ground);
  c.lineTo(w * 0.5, ground - (ground - 4) * 0.2);
  c.lineTo(w, ground - 2);
  c.lineTo(w, Math.min(h, ground + 8));
  c.lineTo(w * 0.1, Math.min(h, ground + 6));
  c.closePath();
  c.fill();
  c.beginPath();
  c.ellipse(w * 0.52, ground, w * 0.46, Math.min(9, h - ground + 4), 0, 0, Math.PI * 2);
  c.fillStyle = 'rgba(24,40,96,0.3)';
  c.fill();
  c.restore();
}

// --- buildings --------------------------------------------------------------

def('base-lodge', 470, 340, 0.5, 322 / 340, (c) => {
  const L = 20;
  const R = 450;
  // Stone plinth and timber wall.
  rr(c, L, 290, R - L, 32, 3, PAL.stoneDark, 3);
  for (let x = L + 8; x < R - 30; x += 46) rr(c, x, 296, 38, 9, 2, PAL.stone, 0);
  for (let x = L + 30; x < R - 30; x += 46) rr(c, x, 309, 38, 9, 2, PAL.stone, 0);
  rr(c, L + 6, 196, R - L - 12, 96, 2, PAL.timber, 3);
  for (let y = 210; y < 290; y += 14) seg(c, [L + 8, y, R - 8, y], PAL.timberDark, 2);
  // Long snow roof.
  poly(c, [L - 14, 204, L + 40, 96, R - 40, 96, R + 14, 204], PAL.snowMid, 3);
  poly(c, [L - 14, 204, L + 40, 96, 235, 96, 235, 204], PAL.snowLit, 0);
  poly(c, [L - 14, 204, R + 14, 204, R + 10, 214, L - 10, 214], PAL.timberDark, 3);
  for (let x = L + 30; x < R; x += 52) seg(c, [x, 200, x + 14, 112], 'rgba(120,150,204,0.35)', 3);
  poly(c, [L - 14, 204, L + 40, 96, R - 40, 96, R + 14, 204], null, 3);
  // Stone chimney with a warm top.
  rr(c, 96, 60, 34, 62, 2, PAL.stone, 3);
  rr(c, 92, 54, 42, 10, 3, PAL.snowLit, 2.5);
  // Great-hall gable.
  poly(c, [150, 292, 150, 150, 235, 44, 320, 150, 320, 292], PAL.timberLight, 3);
  poly(c, [138, 158, 235, 34, 332, 158, 318, 164, 235, 60, 152, 164], PAL.snowLit, 3);
  poly(c, [235, 34, 332, 158, 318, 164, 235, 60], PAL.snowShade, 0);
  poly(c, [138, 158, 235, 34, 332, 158, 318, 164, 235, 60, 152, 164], null, 3);
  glow(c, 235, 180, 120, 'rgba(255,196,96,0.55)');
  poly(c, [235, 84, 286, 150, 184, 150], PAL.window, 2.5);
  poly(c, [235, 90, 262, 124, 208, 124], PAL.windowHot, 0);
  seg(c, [235, 84, 235, 150], INK, 2.5);
  litWindow(c, 172, 162, 54, 62, 1);
  litWindow(c, 244, 162, 54, 62, 1);
  rr(c, 204, 236, 62, 56, 3, PAL.timberDark, 3);
  litWindow(c, 212, 244, 20, 24, 0);
  litWindow(c, 238, 244, 20, 24, 0);
  // Wing windows.
  for (const x of [34, 76, 118, 338, 380, 414]) litWindow(c, x, 222, 26, 34, 1);
  // Sign.
  rr(c, 178, 284, 114, 20, 4, '#f3ead2', 2.5);
  label(c, 'BASE LODGE', 235, 294.5, 13, INK, 900);
  // Second chimney on the east wing, and the warm spill of the hall windows on the snow out front.
  rr(c, 352, 74, 26, 46, 2, PAL.stone, 2.5, SOFT_INK);
  rr(c, 349, 69, 32, 8, 3, PAL.snowLit, 1.6, SOFT_INK);
  finish(c, 470, 340, 322, [
    [8, 462, 212],
    [142, 328, 162],
  ], [
    [20, 170],
    [300, 450],
  ]);
  c.save();
  c.globalCompositeOperation = 'destination-over';
  glow(c, 235, 326, 150, 'rgba(255,190,96,0.4)');
  c.restore();
});

def('patrol-hut', 150, 160, 0.5, 148 / 160, (c) => {
  rr(c, 20, 86, 110, 62, 2, '#8a3b2c', 3);
  for (let y = 98; y < 146; y += 12) seg(c, [22, y, 128, y], '#6b2b20', 2);
  poly(c, [12, 92, 75, 34, 138, 92, 126, 98, 75, 52, 24, 98], PAL.snowLit, 3);
  poly(c, [75, 34, 138, 92, 126, 98, 75, 52], PAL.snowShade, 0);
  poly(c, [24, 98, 75, 52, 126, 98], '#a4493a', 2.5);
  poly(c, [12, 92, 75, 34, 138, 92, 126, 98, 75, 52, 24, 98], null, 3);
  // Patrol shield: amber diamond with a chevron.
  poly(c, [75, 62, 91, 78, 75, 94, 59, 78], PAL.amber, 2.5);
  seg(c, [67, 81, 75, 73, 83, 81], INK, 3.5);
  rr(c, 62, 106, 26, 42, 2, PAL.timberDark, 2.5);
  litWindow(c, 30, 108, 24, 22, 1);
  litWindow(c, 96, 108, 24, 22, 1);
  // Mast and pennant.
  seg(c, [128, 86, 128, 14], PAL.steelDark, 3.5);
  poly(c, [128, 14, 148, 21, 128, 30], PAL.amber, 2.5);
  rr(c, 18, 140, 114, 8, 2, PAL.stoneDark, 2, SOFT_INK);
  finish(c, 150, 160, 148, [[14, 136, 96]], [
    [16, 58],
    [92, 134],
  ]);
});

def('aid-station', 180, 170, 0.5, 158 / 170, (c) => {
  rr(c, 15, 84, 150, 74, 2, '#eef3f8', 3);
  for (let y = 96; y < 156; y += 11) seg(c, [17, y, 163, y], '#c9d6e6', 2);
  rr(c, 15, 140, 150, 18, 0, PAL.teal, 2.5);
  poly(c, [6, 90, 90, 26, 174, 90, 160, 96, 90, 44, 20, 96], PAL.snowLit, 3);
  poly(c, [90, 26, 174, 90, 160, 96, 90, 44], PAL.snowShade, 0);
  poly(c, [20, 96, 90, 44, 160, 96], '#f6f9fc', 2.5);
  poly(c, [6, 90, 90, 26, 174, 90, 160, 96, 90, 44, 20, 96], null, 3);
  // Teal plus on the gable.
  rr(c, 83, 56, 14, 34, 2, PAL.teal, 2.5);
  rr(c, 73, 66, 34, 14, 2, PAL.teal, 2.5);
  rr(c, 85, 58, 10, 30, 0, PAL.teal, 0);
  rr(c, 70, 104, 40, 54, 2, PAL.tealDark, 2.5);
  litWindow(c, 76, 110, 28, 22, 1);
  litWindow(c, 26, 106, 32, 26, 1);
  litWindow(c, 122, 106, 32, 26, 1);
  rr(c, 52, 150, 76, 8, 2, PAL.stone, 2.2);
  // A red beacon on the ridge of the roof, so the station can be found in flat light.
  glow(c, 90, 22, 14, 'rgba(255,90,70,0.55)');
  ell(c, 90, 24, 3.5, 3.5, PAL.patrolRed, 1.4, 0, SOFT_INK);
  finish(c, 180, 170, 158, [[8, 172, 94]], [
    [14, 50],
    [130, 166],
  ]);
});

def('timberline-cache', 160, 156, 0.5, 144 / 156, (c) => {
  rr(c, 15, 78, 130, 66, 3, PAL.stone, 3);
  const rows = [84, 99, 114, 129];
  rows.forEach((y, i) => {
    for (let x = 18 + (i % 2) * 12; x < 138; x += 25) rr(c, x, y, 21, 12, 3, i % 2 ? PAL.stoneDark : '#8f93a3', 0);
  });
  rr(c, 15, 78, 130, 66, 3, null, 3);
  // A heavy slab of snow on a shallow roof.
  poly(c, [4, 82, 22, 44, 138, 44, 156, 82], PAL.timberDark, 3);
  poly(c, [0, 70, 18, 26, 142, 26, 160, 70, 150, 78, 10, 78], PAL.snowLit, 3);
  poly(c, [84, 26, 142, 26, 160, 70, 150, 78, 92, 78], PAL.snowShade, 0);
  poly(c, [0, 70, 18, 26, 142, 26, 160, 70, 150, 78, 10, 78], null, 3);
  rr(c, 62, 96, 36, 48, 3, PAL.timber, 2.5);
  seg(c, [80, 98, 80, 142], PAL.timberDark, 2);
  glow(c, 110, 100, 26, 'rgba(255,190,90,0.6)');
  ell(c, 110, 100, 5, 6, PAL.window, 2.2);
  rr(c, 22, 108, 26, 12, 2, PAL.amber, 2.2);
  label(c, 'CACHE', 35, 114.5, 7.5, INK, 900);
  // Fuel drums and a gear sled stacked against the east wall.
  for (const x of [118, 130]) {
    rr(c, x, 124, 10, 20, 2, x === 118 ? PAL.patrolRed : PAL.amberDark, 1.4, SOFT_INK);
    rr(c, x, 121, 10, 4, 2, PAL.snowLit, 0);
  }
  finish(c, 160, 156, 144, [[4, 156, 78]], [
    [10, 60],
    [100, 150],
  ]);
});

def('ridge-cannon', 120, 104, 0.5, 92 / 104, (c) => {
  rr(c, 30, 50, 70, 42, 2, '#5d6b82', 3);
  poly(c, [22, 54, 34, 32, 96, 32, 108, 54], PAL.snowLit, 3);
  poly(c, [70, 32, 96, 32, 108, 54, 78, 54], PAL.snowShade, 0);
  poly(c, [22, 54, 34, 32, 96, 32, 108, 54], null, 3);
  for (let x = 32; x < 98; x += 16) poly(c, [x, 84, x + 8, 84, x + 16, 92, x + 8, 92], PAL.amber, 0);
  rr(c, 30, 84, 70, 8, 0, null, 2.5);
  // A stubby tube on a turntable, pointed at the ridge. Deliberately toy-like.
  ell(c, 30, 80, 15, 6, PAL.steelDark, 2.5);
  poly(c, [22, 78, 2, 40, 14, 34, 36, 72], PAL.steel, 3);
  poly(c, [0, 42, 16, 32, 19, 38, 3, 48], PAL.amber, 2.5);
  // The concrete pad the turntable is bolted to, swept clear on its west side.
  rr(c, 12, 88, 96, 6, 2, PAL.stoneDark, 1.6, SOFT_INK);
  finish(c, 120, 104, 92, [[24, 106, 54]], [[70, 104]]);
});

def('control-pole', 34, 92, 0.5, 86 / 92, (c) => {
  rr(c, 14, 30, 6, 56, 2, PAL.amber, 2.5);
  for (const y of [42, 58, 74]) rr(c, 14, y, 6, 7, 0, INK, 0);
  poly(c, [17, 2, 32, 17, 17, 32, 2, 17], PAL.amber, 2.5);
  seg(c, [10, 20, 17, 13, 24, 20], INK, 3);
  ell(c, 17, 86, 9, 3, '#c8d2e2', 2);
});

def('gate-sign', 64, 66, 0.5, 60 / 66, (c) => {
  rr(c, 8, 16, 6, 46, 2, PAL.timberDark, 2.5);
  rr(c, 50, 16, 6, 46, 2, PAL.timberDark, 2.5);
  rr(c, 3, 20, 58, 22, 3, PAL.timberLight, 2.5);
  seg(c, [22, 31, 42, 31], INK, 3);
  seg(c, [35, 25, 42, 31, 35, 37], INK, 3);
  rr(c, 5, 14, 54, 6, 3, PAL.snowLit, 2);
});

def('rope-post', 18, 40, 0.5, 36 / 40, (c) => {
  rr(c, 7, 8, 4, 30, 1.5, '#e8641f', 2);
  ell(c, 9, 7, 5.5, 5.5, PAL.amber, 2);
});

def('closed-sign', 58, 76, 0.5, 70 / 76, (c) => {
  rr(c, 26, 40, 6, 32, 2, PAL.timberDark, 2.5);
  ell(c, 29, 25, 23, 23, '#e5484d', 3);
  ell(c, 29, 25, 17, 17, '#f6f9ff', 0);
  seg(c, [19, 15, 39, 35], '#e5484d', 6);
  seg(c, [39, 15, 19, 35], '#e5484d', 6);
  rr(c, 4, 46, 50, 15, 3, '#f6f9ff', 2.5);
  label(c, 'CLOSED', 29, 54, 10, INK, 900);
});

// The placard at the top of a double black: two black diamonds, and who the run is for.
def('double-black-sign', 58, 76, 0.5, 70 / 76, (c) => {
  rr(c, 26, 40, 6, 32, 2, PAL.timberDark, 2.5);
  rr(c, 3, 4, 52, 42, 4, '#f6f9ff', 3);
  poly(c, [17, 12, 28, 25, 17, 38, 6, 25], INK, 0);
  poly(c, [41, 12, 52, 25, 41, 38, 30, 25], INK, 0);
  rr(c, 0, 48, 58, 15, 3, INK, 0);
  label(c, 'EXPERTS', 29, 56, 9, '#f6f9ff', 900);
});

def('boundary-sign', 58, 76, 0.5, 70 / 76, (c) => {
  rr(c, 26, 40, 6, 32, 2, PAL.timberDark, 2.5);
  poly(c, [29, 2, 55, 46, 3, 46], PAL.amber, 3);
  rr(c, 26.5, 16, 5, 16, 2, INK, 0);
  ell(c, 29, 38, 3, 3, INK, 0);
  rr(c, 0, 48, 58, 15, 3, INK, 0);
  label(c, 'BOUNDARY', 29, 56, 9, PAL.amber, 900);
});

// --- people -----------------------------------------------------------------

interface Person {
  jacket: string;
  jacketDark: string;
  pants: string;
  helmet: string;
  back?: boolean;
  step?: 0 | 1;
  skis?: boolean;
  kneel?: boolean;
  pack?: string;
  sit?: boolean;
}

function person(c: Ctx, cx: number, base: number, o: Person): void {
  const step = o.step ?? 0;
  const kneel = o.kneel ? 9 : 0;
  const hip = base - 20 + kneel;
  if (o.skis) {
    seg(c, [cx - 16, base, cx + 14, base], INK, 5);
    seg(c, [cx - 16, base, cx + 14, base], '#f1f5fb', 2.4);
  }
  // Legs.
  if (o.sit) {
    rr(c, cx - 2, hip - 2, 15, 8, 3, o.pants, 2.2);
    rr(c, cx + 9, hip - 1, 7, 14, 3, o.pants, 2.2);
  } else if (o.kneel) {
    rr(c, cx - 10, hip, 9, 12, 3, o.pants, 2.2);
    rr(c, cx - 1, hip + 4, 16, 8, 3, o.pants, 2.2);
  } else {
    const a = step ? 3 : -3;
    rr(c, cx - 9 + a * 0.6, hip, 8, 19 - (step ? 3 : 0), 3, o.pants, 2.2);
    rr(c, cx + 1 - a * 0.6, hip, 8, 19 - (step ? 0 : 3), 3, o.pants, 2.2);
    rr(c, cx - 10 + a * 0.6, base - 6 - (step ? 3 : 0), 10, 6, 2.5, INK, 0);
    rr(c, cx - a * 0.6, base - 6 - (step ? 0 : 3), 10, 6, 2.5, INK, 0);
  }
  // Torso.
  const top = hip - 21;
  if (o.back && o.pack) rr(c, cx - 9, top + 2, 18, 20, 4, o.pack, 2.2);
  rr(c, cx - 11, top, 22, 24, 6, o.jacket, 2.5);
  rr(c, cx + 2, top + 2, 8, 20, 4, o.jacketDark, 0);
  if (o.back && o.pack) {
    rr(c, cx - 8, top + 3, 16, 18, 4, o.pack, 2.2);
    poly(c, [cx, top + 7, cx + 5, top + 12, cx, top + 17, cx - 5, top + 12], PAL.amber, 1.6);
  }
  // Arms swing opposite the legs.
  const swing = o.kneel ? 4 : step ? 3 : -3;
  rr(c, cx - 15, top + 3 + swing * 0.5, 7, 17, 3.5, o.jacket, 2.2);
  rr(c, cx + 8, top + 3 - swing * 0.5, 7, 17, 3.5, o.jacketDark, 2.2);
  if (!o.back && o.pack) seg(c, [cx - 7, top + 2, cx - 4, top + 18], o.pack, 3);
  // Head.
  const hy = top - 8;
  ell(c, cx, hy, 9, 9, PAL.skin, 2.5);
  c.save();
  c.beginPath();
  c.rect(cx - 12, hy - 13, 24, o.back ? 20 : 11);
  c.clip();
  ell(c, cx, hy, 10, 10, o.helmet, 2.5);
  c.restore();
  if (!o.back) {
    rr(c, cx - 8, hy - 3, 16, 6, 3, INK, 0);
    rr(c, cx - 6, hy - 2, 12, 3.4, 1.7, PAL.amber, 0);
  } else {
    seg(c, [cx - 9, hy - 1, cx + 9, hy - 1], INK, 2.5);
  }
}

const LEAD: Person = { jacket: PAL.patrolRed, jacketDark: PAL.patrolRedDark, pants: '#1d2638', helmet: '#f2f4f8', pack: '#2a3550' };
const TOMAS: Person = { jacket: '#2f6fb0', jacketDark: '#1f4c80', pants: '#1d2638', helmet: PAL.amber, pack: '#2a3550' };
const GUESTS: Person[] = [
  { jacket: '#8d5bd6', jacketDark: '#623a9e', pants: '#2c3a55', helmet: '#f2c14e' },
  { jacket: '#3fae7a', jacketDark: '#2a7a55', pants: '#3a2f4a', helmet: '#e8eef6' },
  { jacket: '#e58fb1', jacketDark: '#b45f82', pants: '#27405c', helmet: '#5b6f96' },
  { jacket: '#e8c547', jacketDark: '#b3922a', pants: '#3b3b46', helmet: '#3f6ea8' },
  // Tour guests each get an outfit of their own, so a group of ten can be told apart at a glance.
  { jacket: '#ff9a3c', jacketDark: '#c96a14', pants: '#22324e', helmet: '#22324e' },
  { jacket: '#7fd4f5', jacketDark: '#4a9fc4', pants: '#4a3a2c', helmet: '#e58fb1' },
  { jacket: '#f2f4f8', jacketDark: '#b9c4d6', pants: '#8d3b4f', helmet: '#e5484d' },
  { jacket: '#2f8f8a', jacketDark: '#1c5f5c', pants: '#2b2b38', helmet: '#ff9ec2' },
  { jacket: '#b6d94c', jacketDark: '#7f9e2a', pants: '#2c3a55', helmet: '#2a3550' },
  { jacket: '#7a5a3c', jacketDark: '#553c26', pants: '#39506e', helmet: '#49d6c4' },
];

for (const [name, who] of [
  ['lead', LEAD],
  ['tomas', TOMAS],
] as const) {
  for (const step of [0, 1] as const) {
    def(`${name}-f-${step}`, 44, 64, 0.5, 60 / 64, (c) => person(c, 22, 60, { ...who, step }));
    def(`${name}-b-${step}`, 44, 64, 0.5, 60 / 64, (c) => person(c, 22, 60, { ...who, step, back: true }));
  }
  def(`${name}-kneel`, 44, 64, 0.5, 60 / 64, (c) => person(c, 20, 60, { ...who, kneel: true }));
}
def('ines-f-0', 44, 64, 0.5, 60 / 64, (c) => person(c, 22, 60, { jacket: PAL.catOrange, jacketDark: PAL.catOrangeDark, pants: '#1d2638', helmet: PAL.teal }));
GUESTS.forEach((g, i) => {
  for (const step of [0, 1] as const) def(`guest-${i}-${step}`, 44, 64, 0.5, 60 / 64, (c) => person(c, 22, 59, { ...g, step, skis: true }));
  def(`guest-${i}-sit`, 44, 64, 0.5, 60 / 64, (c) => person(c, 20, 60, { ...g, sit: true }));
});

// --- riders -----------------------------------------------------------------
// Skiers and snowboarders are a body and, under it, what they ride. The skis or
// the board are their own sprites so the scene can turn them to the rider's
// heading; the body stays upright and leans. A skier stands square to the fall
// line on two skis with poles. A snowboarder stands side-on across one board.

function helmetHead(c: Ctx, cx: number, hy: number, o: Person, view: 'front' | 'back' | 'side'): void {
  ell(c, cx, hy, 9, 9, PAL.skin, 2.5);
  c.save();
  c.beginPath();
  c.rect(cx - 12, hy - 13, 24, view === 'back' ? 20 : 11);
  c.clip();
  ell(c, cx, hy, 10, 10, o.helmet, 2.5);
  c.restore();
  if (view === 'front') {
    rr(c, cx - 8, hy - 3, 16, 6, 3, INK, 0);
    rr(c, cx - 6, hy - 2, 12, 3.4, 1.7, PAL.amber, 0);
  } else if (view === 'side') {
    // Goggles wrap to the side the rider is looking.
    rr(c, cx, hy - 3, 10, 6, 3, INK, 0);
    rr(c, cx + 3, hy - 2, 6, 3.4, 1.7, PAL.amber, 0);
  } else {
    seg(c, [cx - 9, hy - 1, cx + 9, hy - 1], INK, 2.5);
  }
}

/** A skier in a carving stance: feet apart, one on each ski, hands forward on the poles. */
function skier(c: Ctx, cx: number, base: number, o: Person): void {
  const hip = base - 18;
  const view = o.back ? 'back' : 'front';
  // Poles first, so the arms and legs sit over them.
  for (const side of [-1, 1]) {
    seg(c, [cx + side * 15, hip - 6, cx + side * 21, base - 1], INK, 3.2);
    seg(c, [cx + side * 15, hip - 6, cx + side * 21, base - 1], '#c9d6ea', 1.3);
    ell(c, cx + side * 20.5, base - 3.5, 2.6, 1.4, INK, 0);
  }
  // Two legs, knees bent, a boot on each ski.
  rr(c, cx - 12, hip, 9, 15, 3, o.pants, 2.2);
  rr(c, cx + 3, hip, 9, 15, 3, o.pants, 2.2);
  rr(c, cx - 13, base - 6, 11, 6, 2.5, INK, 0);
  rr(c, cx + 2, base - 6, 11, 6, 2.5, INK, 0);
  const top = hip - 20;
  if (o.back && o.pack) rr(c, cx - 9, top + 2, 18, 20, 4, o.pack, 2.2);
  rr(c, cx - 11, top, 22, 23, 6, o.jacket, 2.5);
  rr(c, cx + 2, top + 2, 8, 19, 4, o.jacketDark, 0);
  // Arms out and forward, hands on the grips.
  rr(c, cx - 18, top + 4, 8, 14, 3.5, o.jacket, 2.2);
  rr(c, cx + 10, top + 4, 8, 14, 3.5, o.jacketDark, 2.2);
  ell(c, cx - 14.5, top + 18, 3.4, 3.4, INK, 0);
  ell(c, cx + 14.5, top + 18, 3.4, 3.4, INK, 0);
  helmetHead(c, cx, top - 8, o, view);
}

/**
 * A snowboarder seen side-on, the way they stand across the board. `edge` is which
 * rail they are on: over the toes they crouch into the hill with the hands low; on
 * the heels they sit back against it with the arms out for balance.
 */
function boarderSide(c: Ctx, cx: number, base: number, o: Person, edge: 'toe' | 'heel'): void {
  const heel = edge === 'heel';
  const hip = base - (heel ? 15 : 18);
  const lean = heel ? -3 : 3;
  // Both boots on the one board, the far leg a shade darker.
  rr(c, cx - 8, hip, 8, base - hip - 3, 3, INK, 0);
  rr(c, cx - 1, hip, 9, base - hip - 3, 3, o.pants, 2.2);
  rr(c, cx - 9, base - 6, 9, 6, 2.5, INK, 0);
  rr(c, cx - 1, base - 6, 11, 6, 2.5, INK, 0);
  const top = hip - 20;
  // Trailing arm behind the body.
  if (heel) rr(c, cx - 15 + lean, top + 4, 15, 7, 3.5, o.jacketDark, 2.2);
  else rr(c, cx - 11 + lean, top + 6, 7, 15, 3.5, o.jacketDark, 2.2);
  rr(c, cx - 8 + lean, top, 16, 23, 6, o.jacket, 2.5);
  rr(c, cx - 7 + lean, top + 2, 5, 19, 3, o.jacketDark, 0);
  // Leading arm: out over the nose on the heel edge, down toward the snow on the toe edge.
  if (heel) {
    rr(c, cx + 2 + lean, top + 5, 16, 7, 3.5, o.jacket, 2.2);
    ell(c, cx + 18 + lean, top + 8.5, 3.4, 3.4, INK, 0);
  } else {
    rr(c, cx + 3 + lean, top + 6, 7, 16, 3.5, o.jacket, 2.2);
    ell(c, cx + 6.5 + lean, top + 22, 3.4, 3.4, INK, 0);
  }
  helmetHead(c, cx + lean * 1.4, top - 8, o, 'side');
}

/** A snowboarder riding across the screen: the wide stance and open arms face the camera, or away from it. */
function boarderWide(c: Ctx, cx: number, base: number, o: Person): void {
  const hip = base - 17;
  rr(c, cx - 15, hip, 9, 14, 3, o.pants, 2.2);
  rr(c, cx + 6, hip, 9, 14, 3, o.pants, 2.2);
  rr(c, cx - 16, base - 6, 11, 6, 2.5, INK, 0);
  rr(c, cx + 5, base - 6, 11, 6, 2.5, INK, 0);
  const top = hip - 20;
  if (o.back && o.pack) rr(c, cx - 9, top + 2, 18, 20, 4, o.pack, 2.2);
  rr(c, cx - 11, top, 22, 23, 6, o.jacket, 2.5);
  rr(c, cx + 2, top + 2, 8, 19, 4, o.jacketDark, 0);
  // Arms held out along the board.
  rr(c, cx - 22, top + 4, 13, 7, 3.5, o.jacket, 2.2);
  rr(c, cx + 9, top + 4, 13, 7, 3.5, o.jacketDark, 2.2);
  ell(c, cx - 22, top + 7.5, 3.4, 3.4, INK, 0);
  ell(c, cx + 22, top + 7.5, 3.4, 3.4, INK, 0);
  helmetHead(c, cx, top - 8, o, o.back ? 'back' : 'front');
}

const DECKS = ['#f2c14e', '#ff7a59', '#49d6c4', '#b08cf0', '#f2f4f8', '#e5484d', '#3fae7a', '#ffb02e', '#6db9ff', '#e58fb1'];

GUESTS.forEach((g, i) => {
  def(`skier-${i}-f`, 48, 64, 0.5, 60 / 64, (c) => skier(c, 24, 60, g));
  def(`skier-${i}-b`, 48, 64, 0.5, 60 / 64, (c) => skier(c, 24, 60, { ...g, back: true }));
  def(`boarder-${i}-toe`, 48, 64, 0.5, 60 / 64, (c) => boarderSide(c, 22, 60, g, 'toe'));
  def(`boarder-${i}-heel`, 48, 64, 0.5, 60 / 64, (c) => boarderSide(c, 22, 60, g, 'heel'));
  def(`boarder-${i}-f`, 52, 64, 0.5, 60 / 64, (c) => boarderWide(c, 26, 60, g));
  def(`boarder-${i}-b`, 52, 64, 0.5, 60 / 64, (c) => boarderWide(c, 26, 60, { ...g, back: true }));
  // One broad board, nose to the right, with a binding under each boot.
  def(`deck-${i}`, 58, 20, 0.5, 0.5, (c) => {
    deck(c, DECKS[i]);
  });
});

// The Lead on skis, at the front of a guided tour.
def('skier-lead-f', 48, 64, 0.5, 60 / 64, (c) => skier(c, 24, 60, LEAD));
def('skier-lead-b', 48, 64, 0.5, 60 / 64, (c) => skier(c, 24, 60, { ...LEAD, back: true }));

// The Lead on a snowboard, for a tour led on one.
def('boarder-lead-toe', 48, 64, 0.5, 60 / 64, (c) => boarderSide(c, 22, 60, LEAD, 'toe'));
def('boarder-lead-heel', 48, 64, 0.5, 60 / 64, (c) => boarderSide(c, 22, 60, LEAD, 'heel'));
def('boarder-lead-f', 52, 64, 0.5, 60 / 64, (c) => boarderWide(c, 26, 60, LEAD));
def('boarder-lead-b', 52, 64, 0.5, 60 / 64, (c) => boarderWide(c, 26, 60, { ...LEAD, back: true }));
def('deck-lead', 58, 20, 0.5, 0.5, (c) => deck(c, PAL.patrolRed, true));

function deck(c: Ctx, color: string, patrol = false): void {
  const top = c.createLinearGradient(0, 4, 0, 16);
  top.addColorStop(0, color);
  top.addColorStop(1, '#28354b');
  rr(c, 3, 4, 52, 12, 6, color, 1.4);
  rr(c, 4, 5, 50, 10, 5, color, 0);
  c.save();
  c.beginPath();
  c.roundRect(4, 5, 50, 10, 5);
  c.clip();
  c.fillStyle = top;
  c.fillRect(4, 5, 50, 10);
  seg(c, [5, 13, 18, 8, 43, 8, 50, 5], 'rgba(240,248,255,0.6)', 1.3);
  seg(c, [45, 12, 51, 10], 'rgba(255,255,255,0.32)', 1.2);
  if (patrol) {
    rr(c, 25, 5, 8, 10, 1.2, '#f2f4f8', 0);
    rr(c, 27.8, 6, 2.4, 8, 0, PAL.patrolRed, 0);
    rr(c, 25.8, 8.8, 6.4, 2.4, 0, PAL.patrolRed, 0);
  }
  c.restore();
  for (const x of [21, 37]) {
    rr(c, x - 2.6, 4, 5.2, 12, 1.7, '#132237', 0);
    seg(c, [x - 1.7, 7, x + 1.7, 7], '#b1cce1', 1);
    seg(c, [x - 1.7, 12, x + 1.7, 12], '#7994ab', 1.15);
  }
}

// Two narrow skis, tips to the right, a boot's width apart: what hangs under a chair.
def('skis', 58, 20, 0.5, 0.5, (c) => {
  for (const y of [5, 15]) {
    seg(c, [5, y, 50, y, 54, y - 1.6], INK, 5.4);
    seg(c, [5, y, 50, y, 54, y - 1.6], '#f1f5fb', 2.6);
    rr(c, 24, y - 2.2, 9, 4.4, 1.5, INK, 0);
  }
});

// One ski, tip to the right. On the snow a skier's two skis are placed apart, so each can lead, tip and edge on its own.
def('ski', 58, 10, 0.5, 0.5, (c) => {
  poly(c, [5, 2.7, 48, 2.9, 53.8, 1.15, 55.2, 3.2, 52, 6.3, 21, 6.5, 6, 7], '#e9f1fb', 1.3);
  seg(c, [6, 6, 36, 5.7, 48, 5.5], '#8798b5', 1.1);
  poly(c, [38, 3.1, 53.8, 2.2, 50.8, 4.5, 39.5, 5.2], '#416278', 0);
  seg(c, [8, 3.5, 20, 3.5], '#ad3941', 1.25);
  rr(c, 24.7, 2.7, 8.6, 4.5, 1.3, INK, 0);
  seg(c, [25.8, 4, 31.7, 4], '#9cb2c9', 1.2);
});

// A clump of snow coming off a branch.
def('clump', 16, 16, 0.5, 0.5, (c) => {
  ell(c, 8, 8, 6, 5, '#ffffff', 0);
  ell(c, 9.5, 9.5, 4, 3, PAL.snowShade, 0);
});

// Someone dug out, stabilised and left sheltered for the follow-up team: a bivvy bag with a marker wand.
def('sheltered', 76, 44, 0.5, 34 / 44, (c) => {
  ell(c, 36, 34, 34, 8, 'rgba(120,150,204,0.5)', 0);
  seg(c, [66, 34, 66, 6], INK, 3.4);
  poly(c, [66, 6, 76, 10, 66, 15], PAL.teal, 2);
  rr(c, 8, 20, 44, 15, 7, PAL.catOrange, 2.5);
  rr(c, 20, 20, 5, 15, 0, PAL.amber, 0);
  rr(c, 34, 20, 5, 15, 0, PAL.amber, 0);
  rr(c, 8, 20, 44, 15, 7, null, 2.5);
  ell(c, 54, 25, 7, 7, PAL.skin, 2.2);
  c.save();
  c.beginPath();
  c.rect(46, 16, 16, 8);
  c.clip();
  ell(c, 54, 25, 8, 8, '#e8eef6', 2.2);
  c.restore();
});

// The drone's pad beside the Patrol Hut.
def('drone-pad', 64, 40, 0.5, 0.5, (c) => {
  poly(c, [6, 20, 32, 5, 58, 20, 32, 35], '#2a3550', 2.6);
  poly(c, [14, 20, 32, 9.5, 50, 20, 32, 30.5], null, 1.6, PAL.amber);
  seg(c, [26, 16.5, 26, 23.5], PAL.amber, 2.2);
  seg(c, [38, 16.5, 38, 23.5], PAL.amber, 2.2);
  seg(c, [26, 20, 38, 20], PAL.amber, 2.2);
});

// --- Moxie ------------------------------------------------------------------

interface Dog {
  legs: 'spread' | 'gather' | 'stand' | 'sit' | 'dig-a' | 'dig-b';
  head: 'level' | 'down' | 'up';
  bark?: boolean;
}

function dog(c: Ctx, o: Dog): void {
  const sit = o.legs === 'sit';
  const dig = o.legs === 'dig-a' || o.legs === 'dig-b';
  const by = sit ? 27 : dig ? 25 : 24;
  // Each leg ends in a snow bootie, orange like her harness.
  const leg = (x: number, y: number, dx: number, len: number, color: string): void => {
    seg(c, [x, y, x + dx, y + len], INK, 7);
    seg(c, [x, y, x + dx, y + len], color, 3.6);
    seg(c, [x + dx * 0.7, y + len * 0.7, x + dx, y + len], color === PAL.moxieDark ? '#b65a22' : '#f87424', 4.2);
  };
  // Tail.
  const tailUp = o.head === 'up' || o.legs === 'spread';
  seg(c, tailUp ? [13, by - 2, 5, by - 12, 4, by - 17] : [13, by - 1, 5, by + 1, 3, by + 6], INK, 7);
  seg(c, tailUp ? [13, by - 2, 5, by - 12, 4, by - 17] : [13, by - 1, 5, by + 1, 3, by + 6], PAL.moxieCoat, 3.6);
  seg(c, tailUp ? [5, by - 14, 4, by - 17] : [4, by + 3, 3, by + 6], PAL.moxieCream, 3.2);
  // Far legs.
  if (o.legs === 'spread') {
    leg(17, by + 5, -9, 11, PAL.moxieDark);
    leg(36, by + 5, 10, 10, PAL.moxieDark);
  } else if (o.legs === 'gather') {
    leg(18, by + 5, 7, 12, PAL.moxieDark);
    leg(35, by + 5, -6, 12, PAL.moxieDark);
  } else if (!sit) {
    leg(18, by + 5, 0, 13, PAL.moxieDark);
    leg(36, by + 5, dig ? 5 : 0, dig ? 11 : 13, PAL.moxieDark);
  }
  // Body: tan with a dark saddle and an amber working vest.
  c.save();
  c.translate(27, by);
  c.rotate(sit ? -0.5 : dig ? 0.28 : 0);
  ell(c, 0, 0, 15, 8.5, PAL.moxieCoat, 2.5);
  c.save();
  c.beginPath();
  c.ellipse(0, 0, 15, 8.5, 0, 0, Math.PI * 2);
  c.clip();
  c.fillStyle = PAL.moxieDark;
  c.fillRect(-16, -10, 32, 6.5);
  c.fillStyle = PAL.amber;
  c.fillRect(-4, -10, 11, 20);
  c.fillStyle = INK;
  c.fillRect(-4, -10, 1.8, 20);
  c.fillRect(5.2, -10, 1.8, 20);
  c.fillStyle = '#f6f9ff';
  c.fillRect(-1.4, -3.5, 5.6, 2.6);
  c.restore();
  ell(c, 0, 0, 15, 8.5, null, 2.5);
  c.restore();
  // Near legs.
  if (o.legs === 'spread') {
    leg(20, by + 5, -11, 9, PAL.moxieCoat);
    leg(38, by + 4, 12, 8, PAL.moxieCoat);
  } else if (o.legs === 'gather') {
    leg(21, by + 5, 9, 11, PAL.moxieCoat);
    leg(37, by + 5, -8, 11, PAL.moxieCoat);
  } else if (sit) {
    leg(20, by + 6, 6, 8, PAL.moxieCoat);
    leg(38, by - 1, 1, 15, PAL.moxieCoat);
  } else if (dig) {
    leg(21, by + 5, -2, 12, PAL.moxieCoat);
    leg(40, by + 6, o.legs === 'dig-a' ? 9 : 2, o.legs === 'dig-a' ? 6 : 11, PAL.moxieCoat);
  } else {
    leg(21, by + 5, 0, 13, PAL.moxieCoat);
    leg(39, by + 5, 0, 13, PAL.moxieCoat);
  }
  // Head.
  const hx = o.head === 'down' ? 46 : sit ? 41 : 45;
  const hy = o.head === 'down' ? by + 7 : o.head === 'up' ? by - 15 : sit ? by - 17 : by - 9;
  const tilt = o.head === 'down' ? 0.75 : o.head === 'up' ? -0.5 : 0;
  seg(c, [38, by - 3, hx - 3, hy + 2], INK, 12);
  seg(c, [38, by - 3, hx - 3, hy + 2], PAL.moxieCoat, 8);
  seg(c, [39, by + 1, hx - 2, hy + 5], PAL.moxieCream, 3.5);
  c.save();
  c.translate(hx, hy);
  c.rotate(tilt);
  poly(c, [-5, -6, -3, -15, 2, -7], PAL.moxieDark, 2.2);
  ell(c, 0, 0, 8, 7, PAL.moxieCoat, 2.5);
  poly(c, [4, -3, 14, -1, 14, 4, 4, 5], PAL.moxieCream, 2.5);
  if (o.bark) {
    poly(c, [5, 3, 14, 4, 12, 10, 5, 7], '#7a2f3a', 2.2);
  }
  ell(c, 14, 0.5, 2.4, 2.2, INK, 0);
  ell(c, 2.5, -2, 1.7, 1.9, INK, 0);
  poly(c, [-2, -7, 2, -16, 6, -6], PAL.moxieDark, 2.2);
  c.restore();
}

def('moxie-run-0', 64, 46, 0.45, 40 / 46, (c) => dog(c, { legs: 'spread', head: 'level' }));
def('moxie-run-1', 64, 46, 0.45, 40 / 46, (c) => dog(c, { legs: 'gather', head: 'level' }));
def('moxie-stand', 64, 46, 0.45, 40 / 46, (c) => dog(c, { legs: 'stand', head: 'level' }));
def('moxie-sniff-0', 64, 46, 0.45, 40 / 46, (c) => dog(c, { legs: 'stand', head: 'down' }));
def('moxie-sniff-1', 64, 46, 0.45, 40 / 46, (c) => dog(c, { legs: 'gather', head: 'down' }));
def('moxie-dig-0', 64, 46, 0.45, 40 / 46, (c) => dog(c, { legs: 'dig-a', head: 'down' }));
def('moxie-dig-1', 64, 46, 0.45, 40 / 46, (c) => dog(c, { legs: 'dig-b', head: 'down' }));
def('moxie-bark', 64, 46, 0.45, 40 / 46, (c) => dog(c, { legs: 'stand', head: 'up', bark: true }));
def('moxie-sit', 64, 46, 0.45, 40 / 46, (c) => dog(c, { legs: 'sit', head: 'level' }));

// --- vehicles ---------------------------------------------------------------

function snowmobile(c: Ctx, base: number): void {
  // The field sprite retains paired skis and a separate track assembly when chase rendering is unavailable.
  seg(c, [60, base - 7, 86, base - 7, 92, base - 12], PAL.steelDark, 3.8);
  rr(c, 8, base - 14, 50, 12, 6, INK, 0);
  rr(c, 11, base - 12, 44, 8, 4, '#323f50', 0);
  for (let x = 14; x < 54; x += 8) {
    ell(c, x, base - 8, 2.2, 2.2, PAL.steel, 0);
    seg(c, [x + 2, base - 3, x + 4, base - 2], '#8292a7', .7);
  }
  seg(c, [62, base - 2, 92, base - 2, 97, base - 7], INK, 6);
  seg(c, [62, base - 2, 92, base - 2, 97, base - 7], PAL.steel, 2.6);
  seg(c, [76, base - 3, 72, base - 16], INK, 5);
  seg(c, [72, base - 14, 78, base - 8, 72, base - 5], PAL.steel, 1.8);
  // Body.
  poly(c, [10, base - 16, 14, base - 28, 46, base - 30, 60, base - 38, 80, base - 30, 88, base - 16], PAL.patrolRed, 2.5);
  poly(c, [46, base - 30, 60, base - 38, 80, base - 30, 88, base - 16, 54, base - 16], PAL.patrolRedDark, 0);
  poly(c, [60, base - 26, 86, base - 22, 87, base - 18, 58, base - 20], PAL.amber, 0);
  rr(c, 14, base - 34, 34, 8, 4, '#1d2638', 2.2);
  seg(c, [15, base - 30, 11, base - 36, 20, base - 36], INK, 1.8);
  rr(c, 9, base - 25, 4, 3, 1, '#ff7156', 0);
  poly(c, [58, base - 38, 64, base - 52, 70, base - 50, 72, base - 34], 'rgba(190,225,255,0.85)', 2.2);
  ell(c, 86, base - 22, 3.4, 3.4, PAL.windowHot, 2);
  seg(c, [75, base - 29, 82, base - 26], '#e78162', 1.9);
  poly(c, [10, base - 16, 14, base - 28, 46, base - 30, 60, base - 38, 80, base - 30, 88, base - 16], null, 2.5);
}

def('snowmobile', 102, 60, 0.45, 54 / 60, (c) => snowmobile(c, 54));
function riddenSnowmobile(c: Ctx, driver: 'lead' | 'tomas'): void {
  snowmobile(c, 86);
  c.save();
  c.translate(40, 65);
  c.scale(1.16, 1.15);
  drawRider(c, driver, 'foot', 0.21, 'drive', 0, 0);
  c.restore();
  seg(c, [55, 39, 61, 43, 62, 51], '#0d192b', 2.7);
}

def('snowmobile-ridden', 102, 92, 0.45, 86 / 92, (c) => riddenSnowmobile(c, 'lead'));
def('snowmobile-tomas', 102, 92, 0.45, 86 / 92, (c) => riddenSnowmobile(c, 'tomas'));

function snowcat(c: Ctx, lit: boolean, operator?: 'lead' | 'ines'): void {
  // Blade.
  poly(c, [164, 128, 188, 96, 194, 98, 190, 134, 166, 134], PAL.steel, 3);
  seg(c, [150, 120, 172, 118], INK, 7);
  // Tracks.
  rr(c, 14, 104, 150, 30, 15, INK, 0);
  rr(c, 20, 109, 138, 20, 10, '#3a4359', 0);
  for (let x = 32; x < 152; x += 21) {
    ell(c, x, 119, 7.5, 7.5, PAL.steelDark, 2.2);
    ell(c, x, 119, 2.6, 2.6, INK, 0);
  }
  // Rear deck and cab.
  rr(c, 12, 68, 78, 40, 4, PAL.catOrangeDark, 3);
  rr(c, 16, 60, 70, 12, 3, PAL.snowLit, 2.5);
  poly(c, [78, 108, 78, 34, 132, 34, 156, 70, 156, 108], PAL.catOrange, 3);
  poly(c, [118, 34, 132, 34, 156, 70, 156, 108, 126, 108], PAL.catOrangeDark, 0);
  if (lit) glow(c, 120, 58, 46, 'rgba(255,200,110,0.5)');
  poly(c, [86, 42, 126, 42, 144, 70, 86, 70], lit ? PAL.window : '#9cc3ea', 2.5);
  if (operator) {
    c.save();
    c.beginPath();
    c.moveTo(87, 43);
    c.lineTo(125, 43);
    c.lineTo(142, 69);
    c.lineTo(87, 69);
    c.clip();
    c.translate(115, 78);
    c.scale(0.76, 0.76);
    drawRider(c, operator, 'foot', 0.55, lit ? 'drive' : 'seated', 0, 0);
    c.restore();
    seg(c, [117, 44, 131, 63], 'rgba(230,246,255,0.35)', 1.5);
  }
  seg(c, [108, 42, 108, 70], INK, 2.5);
  poly(c, [78, 108, 78, 34, 132, 34, 156, 70, 156, 108], null, 3);
  rr(c, 76, 28, 60, 9, 3, PAL.snowLit, 2.5);
  // Beacon.
  rr(c, 96, 18, 12, 11, 3, PAL.amber, 2.5);
  glow(c, 102, 20, 20, 'rgba(255,190,70,0.75)');
  // Patrol diamond on the door.
  poly(c, [100, 78, 111, 89, 100, 100, 89, 89], '#f6f9ff', 2.2);
  seg(c, [94, 91, 100, 85, 106, 91], INK, 3);
  ell(c, 152, 90, 4.5, 4.5, PAL.windowHot, 2.2);
  rr(c, 22, 78, 56, 6, 2, PAL.amber, 0);
}

def('snowcat', 200, 140, 0.45, 132 / 140, (c) => snowcat(c, false));
def('snowcat-lit', 200, 140, 0.45, 132 / 140, (c) => snowcat(c, true, 'lead'));
def('snowcat-occupied', 200, 140, 0.45, 132 / 140, (c) => snowcat(c, false, 'ines'));
def('snowcat-occupied-lit', 200, 140, 0.45, 132 / 140, (c) => snowcat(c, true, 'ines'));

/** The helicopter's cabin seen side on, nose to the right: the outline it is filled, clipped and stroked by. */
function heliBodyPath(c: Ctx): void {
  c.beginPath();
  c.moveTo(74, 44);
  c.bezierCurveTo(90, 22, 150, 22, 178, 46);
  c.bezierCurveTo(196, 62, 190, 82, 160, 82);
  c.lineTo(92, 82);
  c.bezierCurveTo(74, 80, 66, 60, 74, 44);
  c.closePath();
}

/** The tail boom seen side on, from the cabin back to the fin. */
const HELI_BOOM = [84, 48, 10, 40, 8, 48, 80, 66];

/** A dot: a rivet, a fastener, a chip in the paint. */
function dot(c: Ctx, x: number, y: number, r: number, fill: string): void {
  c.beginPath();
  c.arc(x, y, r, 0, Math.PI * 2);
  c.fillStyle = fill;
  c.fill();
}

// The helicopter on the map: a working aircraft, years on it. The roof faded by the sun and soot laid back from the
// exhaust along the boom; oil weeping from under the gearbox and grime thrown up along the belly; the paint chipped
// low on the door and at the nose; panel seams and rivets, the sliding door on its rail, the hoist over it; the
// cowling with its grille and exhaust, the beacons, the antennas, the pitot and the wire cutters; speed tape on the
// fin, the warning stripes by the tail rotor, its registration on the boom, and snow packed on the skids.
def('heli', 220, 104, 0.5, 96 / 104, (c) => {
  const seam = 'rgba(15,26,44,0.42)';
  const rivet = 'rgba(15,26,44,0.5)';
  const chip = 'rgba(214,220,228,0.95)';
  const oil = 'rgba(20,22,26,0.5)';
  // Skids, scuffed bright on top, the cross tubes, the step by the door, and snow packed onto them.
  seg(c, [70, 92, 160, 92, 168, 86], INK, 6);
  seg(c, [70, 92, 160, 92, 168, 86], PAL.steel, 2.6);
  seg(c, [73, 91.2, 158, 91.2], 'rgba(236,240,246,0.85)', 0.8);
  seg(c, [92, 78, 88, 92], INK, 5);
  seg(c, [140, 78, 144, 92], INK, 5);
  seg(c, [91.6, 80, 88.6, 90.5], PAL.steel, 1.4);
  seg(c, [140.4, 80, 143.4, 90.5], PAL.steel, 1.4);
  seg(c, [112, 86.5, 128, 86.5], INK, 3.6);
  seg(c, [112, 86.5, 128, 86.5], PAL.steel, 1.4);
  seg(c, [115, 87, 115, 91], INK, 1.6);
  seg(c, [125, 87, 125, 91], INK, 1.6);
  for (const [x, w] of [[78, 9], [101, 5], [148, 8]] as const) rr(c, x, 89.4, w, 3.6, 1.7, '#eef3f9', 1, 'rgba(110,130,158,0.9)');
  // The boom: the sun on its top, soot laid back from the exhaust, the white band, the warning stripes by the tail
  // rotor, a row of rivets, a dark streak of grime underneath, its registration.
  poly(c, HELI_BOOM, PAL.heliBlue, 3);
  c.save();
  c.beginPath();
  c.moveTo(HELI_BOOM[0], HELI_BOOM[1]);
  for (let i = 2; i < HELI_BOOM.length; i += 2) c.lineTo(HELI_BOOM[i], HELI_BOOM[i + 1]);
  c.closePath();
  c.clip();
  c.fillStyle = 'rgba(255,255,255,0.13)';
  c.beginPath();
  c.moveTo(86, 47); c.lineTo(8, 39); c.lineTo(8, 42.5); c.lineTo(86, 51.5);
  c.closePath();
  c.fill();
  const soot = c.createLinearGradient(86, 0, 28, 0);
  soot.addColorStop(0, 'rgba(18,20,24,0.62)');
  soot.addColorStop(1, 'rgba(18,20,24,0)');
  c.fillStyle = soot;
  c.beginPath();
  c.moveTo(86, 46); c.lineTo(24, 39.5); c.lineTo(24, 42); c.lineTo(86, 52);
  c.closePath();
  c.fill();
  c.fillStyle = 'rgba(24,26,30,0.3)';
  c.beginPath();
  c.moveTo(82, 64); c.lineTo(10, 47); c.lineTo(10, 49); c.lineTo(82, 68);
  c.closePath();
  c.fill();
  c.fillStyle = '#f2f5fa';
  c.fillRect(33, 30, 4, 40);
  for (let i = 0; i < 4; i++) {
    c.fillStyle = i % 2 ? '#f2f5fa' : '#d8342c';
    c.fillRect(19 + i * 2.6, 30, 2.6, 30);
  }
  for (let x = 24; x <= 78; x += 5) {
    const t = (84 - x) / 74;
    dot(c, x, 48 - 8 * t + (66 - 18 * ((80 - x) / 72) - (48 - 8 * t)) * 0.5, 0.55, rivet);
  }
  label(c, 'PWDR', 54, 53.5, 7.5, 'rgba(242,245,250,0.92)', 900);
  c.restore();
  poly(c, HELI_BOOM, null, 3);
  // The fin, speed tape along its leading edge, oil from the tail rotor's gearbox down it, the stabiliser, the tail
  // skid and the white light at the tail.
  poly(c, [16, 44, 4, 14, 16, 14, 28, 44], PAL.heliBlueDark, 3);
  seg(c, [25.5, 41, 15.6, 16.5], 'rgba(196,203,212,0.95)', 2.2);
  seg(c, [10.5, 22, 11.4, 33], oil, 1.3);
  poly(c, [44, 55, 30, 51, 30, 54.5, 44, 58], PAL.heliBlueDark, 1.8);
  seg(c, [20, 50, 23, 58, 13, 59.5], INK, 2.4);
  ell(c, 6, 46, 1.6, 1.6, '#fff4d6', 1);
  // The tail rotor turning: a blur, its tips red and white, and its hub.
  ell(c, 8, 16, 12, 12, 'rgba(210,225,245,0.5)', 1.5);
  ell(c, 8, 16, 10.5, 10.5, null, 1, 0, 'rgba(216,52,44,0.55)');
  ell(c, 8, 16, 11.7, 11.7, null, 0.8, 0, 'rgba(242,245,250,0.7)');
  ell(c, 8, 16, 2.2, 2.2, PAL.steelDark, 1.2);
  // The cabin.
  heliBodyPath(c);
  c.fillStyle = PAL.heliBlue;
  c.fill();
  c.save();
  heliBodyPath(c);
  c.clip();
  // The roof, faded by years of sun; the white band, yellowed aft where the exhaust and the weather get at it.
  const roof = c.createLinearGradient(0, 22, 0, 46);
  roof.addColorStop(0, 'rgba(255,255,255,0.2)');
  roof.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = roof;
  c.fillRect(60, 18, 150, 30);
  c.fillStyle = '#f2f5fa';
  c.fillRect(60, 64, 150, 8);
  const yellowed = c.createLinearGradient(66, 0, 112, 0);
  yellowed.addColorStop(0, 'rgba(206,188,140,0.55)');
  yellowed.addColorStop(1, 'rgba(206,188,140,0)');
  c.fillStyle = yellowed;
  c.fillRect(60, 64, 60, 8);
  c.fillStyle = PAL.heliBlueDark;
  c.fillRect(60, 72, 150, 14);
  // Soot down the tail cone behind the exhaust.
  const cone = c.createLinearGradient(98, 0, 70, 0);
  cone.addColorStop(0, 'rgba(18,20,24,0)');
  cone.addColorStop(0.5, 'rgba(18,20,24,0.32)');
  cone.addColorStop(1, 'rgba(18,20,24,0.5)');
  c.fillStyle = cone;
  c.fillRect(66, 24, 34, 22);
  // Grime thrown up along the belly, a ragged top to it.
  c.fillStyle = 'rgba(34,34,38,0.34)';
  c.beginPath();
  c.moveTo(66, 86);
  const ragged = [[70, 73], [78, 75.5], [86, 72.5], [96, 75], [106, 73], [116, 76], [128, 73.5], [140, 75.5], [152, 73], [164, 75], [176, 72.5], [192, 74]];
  for (const [x, y] of ragged) c.lineTo(x, y);
  c.lineTo(196, 86);
  c.closePath();
  c.fill();
  // Panel seams: the tail cone's joint, either side of the sliding door, and along the top of the band.
  seg(c, [84, 34, 82, 80], seam, 0.9);
  seg(c, [100, 30, 100, 80], seam, 0.9);
  seg(c, [136, 28, 136, 80], seam, 0.9);
  seg(c, [68, 63.6, 196, 63.6], seam, 0.7);
  for (let x = 74; x <= 186; x += 4.5) dot(c, x, 62.4, 0.5, rivet);
  for (let y = 36; y <= 78; y += 4.5) {
    dot(c, 98.6, y, 0.5, rivet);
    dot(c, 137.4, y, 0.5, rivet);
  }
  // The sliding door: its outline, its window, the rail it slides back along, its handle; hands have greyed the paint
  // round the handle, and boots and gear have chipped it along the bottom.
  rr(c, 102, 33.5, 32, 45.5, 3, null, 1.1, 'rgba(15,26,44,0.72)');
  rr(c, 106, 38, 24, 14, 3, '#a9d4f5', 1.6);
  seg(c, [108, 40, 116, 40], 'rgba(255,255,255,0.6)', 1.2);
  seg(c, [88, 33.5, 136, 33.5], 'rgba(15,26,44,0.75)', 1.6);
  seg(c, [88, 33.5, 136, 33.5], 'rgba(170,180,195,0.8)', 0.6);
  ell(c, 129.5, 58, 4.2, 3, 'rgba(34,34,38,0.22)', 0);
  rr(c, 128, 57, 4, 2, 0.8, PAL.steel, 0.9);
  for (const [x, y, r] of [[104, 77.5, 0.9], [108.5, 78.2, 0.6], [113, 77.2, 1.1], [119, 78.4, 0.7], [124.5, 77.6, 0.9], [130, 78, 0.6], [172, 70, 0.8], [179, 67.5, 0.6], [183, 72, 0.9], [176, 74.5, 0.6]] as const) dot(c, x, y, r, chip);
  // Oil weeping down from under the gearbox, and soot from the exhaust over the top behind it.
  for (const [x, y1] of [[110, 31], [117, 29.5], [124, 30.5]] as const) seg(c, [x, 26, x + 0.4, y1], oil, 1.1);
  c.restore();
  heliBodyPath(c);
  c.lineWidth = 3;
  c.strokeStyle = INK;
  c.stroke();
  // The operator's mark behind the door: a teal cross on a white square, worn at its corners.
  rr(c, 78, 40, 20, 20, 2.5, '#f2f5fa', 1.6);
  rr(c, 85.5, 43, 5, 14, 1.2, PAL.teal, 0);
  rr(c, 81, 47.5, 14, 5, 1.2, PAL.teal, 0);
  dot(c, 79.5, 58.5, 0.8, 'rgba(206,188,140,0.8)');
  dot(c, 96.4, 41.4, 0.7, 'rgba(206,188,140,0.8)');
  // The glass, the frame between the panes, the glare on it.
  c.beginPath();
  c.moveTo(138, 34);
  c.bezierCurveTo(162, 36, 182, 50, 184, 62);
  c.lineTo(140, 62);
  c.closePath();
  c.fillStyle = '#a9d4f5';
  c.fill();
  c.lineWidth = 2.5;
  c.strokeStyle = INK;
  c.stroke();
  seg(c, [160, 40, 160, 62], INK, 2.5);
  seg(c, [145, 39, 156, 40], 'rgba(255,255,255,0.65)', 1.4);
  seg(c, [165, 45, 176, 54], 'rgba(255,255,255,0.45)', 1.1);
  // The nose: the pitot tube, the wire cutters over the windscreen and under the chin, the landing light.
  seg(c, [186, 60, 197, 59], INK, 1.6);
  seg(c, [160, 30, 170, 25.5], INK, 2.2);
  seg(c, [174, 81, 182, 88], INK, 2);
  ell(c, 170, 82, 3.2, 1.8, '#fff4d6', 1.2);
  // The cowling on the roof: its access panel and fasteners, the intake grille at the front, the exhaust behind,
  // burnt bronze, the beacon, the antenna; the mast and the swashplate.
  rr(c, 96, 17, 56, 12, 4, PAL.heliBlueDark, 2.5);
  rr(c, 103, 19.5, 18, 7.5, 1.2, null, 0.9, 'rgba(242,245,250,0.35)');
  for (const [x, y] of [[104.5, 21], [119.5, 21], [104.5, 25.5], [119.5, 25.5]] as const) dot(c, x, y, 0.6, 'rgba(200,206,214,0.8)');
  for (const y of [20.5, 23, 25.5]) seg(c, [131, y, 147, y], PAL.steel, 1);
  rr(c, 89, 18.5, 9, 8.5, 2, '#7d5c3e', 2);
  ell(c, 90, 22.7, 1.6, 3, '#15171b', 0);
  rr(c, 110, 13.2, 6, 4, 1.5, '#ff4a3a', 1.2);
  poly(c, [140, 17.5, 143, 17.5, 146.5, 10, 145, 10], INK, 0);
  rr(c, 122, 14, 8, 12, 2, PAL.steelDark, 2.5);
  rr(c, 117, 18.5, 18, 3, 1.2, PAL.steel, 1.4);
  // The rescue hoist over the door: its arm off the roof, the drum, the cable and the hook.
  seg(c, [103, 30, 123, 30], INK, 3.4);
  seg(c, [103, 30, 123, 30], PAL.steel, 1.3);
  ell(c, 124.5, 30, 3, 3, PAL.steelDark, 1.4);
  seg(c, [124.5, 33, 124.5, 35.2], INK, 0.9);
  seg(c, [123.3, 35.2, 124.5, 36.8, 125.9, 35.6], INK, 1.2);
  // The antenna under the belly and the cargo hook.
  seg(c, [120, 83, 117, 88.5], INK, 1.3);
  rr(c, 130, 82, 4.5, 3, 1, PAL.steelDark, 1.1);
});

def('rotor-0', 236, 22, 0.5, 0.5, (c) => {
  ell(c, 118, 11, 114, 8, 'rgba(210,225,245,0.42)', 2, 0, 'rgba(15,26,44,0.5)');
  seg(c, [8, 11, 228, 11], 'rgba(15,26,44,0.75)', 4);
});
def('rotor-1', 236, 22, 0.5, 0.5, (c) => {
  ell(c, 118, 11, 114, 8, 'rgba(210,225,245,0.42)', 2, 0, 'rgba(15,26,44,0.5)');
  seg(c, [70, 7, 166, 15], 'rgba(15,26,44,0.75)', 4);
});

def('drone', 48, 28, 0.5, 0.5, (c) => {
  seg(c, [8, 12, 40, 12], INK, 5);
  rr(c, 16, 9, 16, 11, 4, '#f2f4f8', 2.2);
  ell(c, 24, 17, 3, 3, INK, 0);
  for (const x of [8, 40]) ell(c, x, 8, 8, 2.6, 'rgba(210,225,245,0.7)', 1.5);
  ell(c, 20, 13, 1.8, 1.8, PAL.amber, 0);
});

def('sled', 84, 40, 0.5, 32 / 40, (c) => {
  poly(c, [6, 30, 12, 16, 70, 16, 80, 24, 76, 32], '#e8641f', 2.5);
  rr(c, 16, 10, 50, 15, 7, PAL.teal, 2.5);
  rr(c, 30, 10, 8, 15, 0, PAL.amber, 0);
  rr(c, 48, 10, 8, 15, 0, PAL.amber, 0);
  rr(c, 16, 10, 50, 15, 7, null, 2.5);
  ell(c, 66, 15, 7, 7, PAL.skin, 2.2);
  c.save();
  c.beginPath();
  c.rect(58, 6, 16, 8);
  c.clip();
  ell(c, 66, 15, 8, 8, '#8d5bd6', 2.2);
  c.restore();
  seg(c, [6, 30, 0, 34], INK, 3);
});

// A rescue sled with nobody in it yet: the bag rolled on the deck and the straps buckled over it.
def('sled-empty', 84, 40, 0.5, 32 / 40, (c) => {
  poly(c, [6, 30, 12, 16, 70, 16, 80, 24, 76, 32], '#e8641f', 2.5);
  rr(c, 16, 14, 52, 10, 3, '#2a3446', 2.2);
  rr(c, 22, 9, 26, 12, 6, PAL.teal, 2.2);
  rr(c, 30, 9, 5, 12, 0, PAL.amber, 0);
  rr(c, 40, 9, 5, 12, 0, PAL.amber, 0);
  rr(c, 22, 9, 26, 12, 6, null, 2.2);
  seg(c, [54, 12, 62, 22], '#9aa6b8', 3);
  seg(c, [6, 30, 0, 34], INK, 3);
});

def('patient', 70, 34, 0.5, 26 / 34, (c) => {
  ell(c, 35, 24, 33, 9, 'rgba(120,150,204,0.55)', 0);
  rr(c, 12, 14, 34, 13, 6, '#8d5bd6', 2.5);
  rr(c, 2, 17, 16, 8, 4, '#2c3a55', 2.2);
  ell(c, 52, 18, 7.5, 7.5, PAL.skin, 2.2);
  c.save();
  c.beginPath();
  c.rect(44, 8, 16, 9);
  c.clip();
  ell(c, 52, 18, 8.5, 8.5, '#f2c14e', 2.2);
  c.restore();
});

// --- markers and effects ----------------------------------------------------

def('flag-waypoint', 46, 72, 0.14, 68 / 72, (c) => {
  ell(c, 7, 68, 7, 2.6, 'rgba(46,74,128,0.4)', 0);
  seg(c, [7, 68, 7, 6], INK, 5);
  seg(c, [7, 68, 7, 6], '#f2f4f8', 2.2);
  poly(c, [8, 6, 42, 16, 8, 30], PAL.amber, 2.5);
  poly(c, [8, 18, 42, 16, 8, 30], PAL.amberDark, 0);
  poly(c, [8, 6, 42, 16, 8, 30], null, 2.5);
});

// A rock the Lead has flagged on Moxie's day off: a red pennant on a short wand, to be seen from up the hill.
def('flag-rock', 40, 62, 0.14, 58 / 62, (c) => {
  ell(c, 6, 58, 6, 2.2, 'rgba(46,74,128,0.4)', 0);
  seg(c, [6, 58, 6, 5], INK, 4.6);
  seg(c, [6, 58, 6, 5], '#f2f4f8', 2);
  poly(c, [7, 5, 37, 13, 7, 24], '#e5484d', 2.3);
  poly(c, [7, 15, 37, 13, 7, 24], '#b8323a', 0);
  poly(c, [7, 5, 37, 13, 7, 24], null, 2.3);
});

// The Wild Mountain's squirrels, nose to the east. White ones are the colour of the snow and drawn with a thin line,
// so they are found late; gray ones are the big ones; brown ones are the ones that hop.
const SQUIRREL_COATS = {
  white: { ...SQUIRREL_FUR.white, line: '#8fa2be', lw: 1.3 },
  gray: { ...SQUIRREL_FUR.gray, line: INK, lw: 1.5 },
  brown: { ...SQUIRREL_FUR.brown, line: INK, lw: 1.5 },
} as const;

function squirrel(c: Ctx, kind: keyof typeof SQUIRREL_COATS, pose: 'sit' | 'run-0' | 'run-1'): void {
  const k = SQUIRREL_COATS[kind];
  // The tail is most of a squirrel: a thick brush, outlined, with a lighter line up its middle.
  const tail = (pts: number[]): void => {
    const path = (): void => {
      c.beginPath();
      c.moveTo(pts[0], pts[1]);
      c.quadraticCurveTo(pts[2], pts[3], pts[4], pts[5]);
      if (pts.length > 6) c.quadraticCurveTo(pts[6], pts[7], pts[8], pts[9]);
    };
    c.lineCap = 'round';
    c.lineJoin = 'round';
    path();
    c.lineWidth = 6.4 + k.lw * 2;
    c.strokeStyle = k.line;
    c.stroke();
    path();
    c.lineWidth = 6.4;
    c.strokeStyle = k.tail;
    c.stroke();
    path();
    c.lineWidth = 2;
    c.strokeStyle = 'rgba(255,255,255,0.45)';
    c.stroke();
  };
  const head = (x: number, y: number): void => {
    poly(c, [x - 2.6, y - 2.2, x - 1.6, y - 5.6, x + 0.4, y - 2.8], k.coat, k.lw, k.line);
    ell(c, x, y, 4.1, 3.4, k.coat, k.lw, 0, k.line);
    ell(c, x + 3.6, y + 0.9, 0.9, 0.8, '#2a2530', 0);
    ell(c, x + 1.3, y - 0.7, 0.95, 0.95, '#14121a', 0);
  };
  if (pose === 'sit') {
    tail([9, 20, 1.5, 15, 5.5, 8, 9, 2, 12.5, 5]);
    ell(c, 14.5, 15.2, 5.2, 6.4, k.coat, k.lw, 0.12, k.line);
    ell(c, 16.6, 16, 2.6, 4.4, k.belly, 0);
    ell(c, 13.6, 20.6, 4.4, 1.7, k.coat, k.lw, 0, k.line);
    head(18.6, 7.6);
    seg(c, [17.4, 12.6, 20.6, 13.4], k.line, 2.6);
    seg(c, [17.4, 12.6, 20.6, 13.4], k.coat, 1.4);
    return;
  }
  if (pose === 'run-0') {
    // Stretched out in the middle of a bound, the tail streaming behind.
    tail([9, 13, 4, 8.5, 1.8, 11.5]);
    seg(c, [20, 14.5, 25.5, 18.6], k.line, 2.8);
    seg(c, [10, 14.5, 4.6, 18.4], k.line, 2.8);
    ell(c, 15, 13, 7.8, 3.9, k.coat, k.lw, 0, k.line);
    ell(c, 16, 14.8, 5, 1.7, k.belly, 0);
    seg(c, [20, 14.5, 25.5, 18.6], k.coat, 1.5);
    seg(c, [10, 14.5, 4.6, 18.4], k.coat, 1.5);
    head(24, 10.8);
    return;
  }
  // Gathered to land: back arched, feet under it, the tail thrown up.
  tail([9, 13, 3, 9, 5, 4.5, 6.5, 1.5, 10, 2.2]);
  seg(c, [17.4, 15.6, 15.6, 20], k.line, 2.8);
  seg(c, [11.4, 15.6, 13.6, 20], k.line, 2.8);
  ell(c, 14.2, 13, 6.4, 4.9, k.coat, k.lw, 0, k.line);
  ell(c, 15, 15.4, 4, 1.9, k.belly, 0);
  seg(c, [17.4, 15.6, 15.6, 20], k.coat, 1.5);
  seg(c, [11.4, 15.6, 13.6, 20], k.coat, 1.5);
  head(21.6, 11.8);
}

for (const kind of ['white', 'gray', 'brown'] as const) {
  for (const pose of ['sit', 'run-0', 'run-1'] as const) def(`squirrel-${kind}-${pose}`, 30, 24, 0.5, 21 / 24, (c) => squirrel(c, kind, pose));
}

// Under a squirrel on the snow, so that a hop reads as one; and the chirp of one that has been spooked.
def('squirrel-shadow', 20, 9, 0.5, 0.5, (c) => {
  ell(c, 10, 4.5, 8.6, 3.4, 'rgba(46,74,128,0.3)', 0);
});
def('squirrel-chirp', 16, 14, 0.5, 1, (c) => {
  for (const [r, a] of [[4, 0.95], [7.5, 0.75], [11, 0.5]] as const) {
    c.beginPath();
    c.arc(1.5, 12.5, r, -Math.PI * 0.46, -Math.PI * 0.06);
    c.lineCap = 'round';
    c.lineWidth = 2.6;
    c.strokeStyle = `rgba(255,255,255,${a})`;
    c.stroke();
    c.beginPath();
    c.arc(1.5, 12.5, r, -Math.PI * 0.46, -Math.PI * 0.06);
    c.lineWidth = 1.4;
    c.strokeStyle = `rgba(33,52,96,${a})`;
    c.stroke();
  }
});

// Where a squirrel went under the snow, or came up out of it.
def('squirrel-hole', 18, 12, 0.5, 0.5, (c) => {
  ell(c, 9, 6, 8, 5, 'rgba(236,243,252,0.9)', 0);
  ell(c, 9, 6.4, 5.6, 3.3, 'rgba(58,84,140,0.7)', 0);
  ell(c, 9, 7.2, 3.6, 1.9, 'rgba(30,48,92,0.75)', 0);
});

def('pin-mark', 48, 68, 0.5, 64 / 68, (c) => {
  ell(c, 24, 64, 9, 3, 'rgba(46,74,128,0.4)', 0);
  c.beginPath();
  c.moveTo(24, 62);
  c.bezierCurveTo(4, 36, 4, 6, 24, 6);
  c.bezierCurveTo(44, 6, 44, 36, 24, 62);
  c.closePath();
  c.fillStyle = PAL.mark;
  c.fill();
  c.lineWidth = 2.5;
  c.strokeStyle = INK;
  c.stroke();
  poly(c, [24, 14, 34, 24, 24, 34, 14, 24], '#f6f9ff', 2.2);
});

def('flag-strike', 42, 70, 0.14, 66 / 70, (c) => {
  ell(c, 6, 66, 7, 2.6, 'rgba(46,74,128,0.4)', 0);
  seg(c, [6, 66, 6, 4], INK, 5);
  seg(c, [6, 66, 6, 4], '#f2f4f8', 2.2);
  rr(c, 7, 4, 32, 24, 2, '#e5484d', 2.5);
  rr(c, 7, 4, 16, 12, 0, INK, 0);
  rr(c, 23, 16, 16, 12, 0, INK, 0);
  rr(c, 7, 4, 32, 24, 2, null, 2.5);
});

def('last-known', 44, 44, 0.5, 0.5, (c) => {
  ell(c, 22, 22, 18, 18, 'rgba(246,249,255,0.9)', 3);
  seg(c, [13, 13, 31, 31], '#e5484d', 6);
  seg(c, [31, 13, 13, 31], '#e5484d', 6);
});

// --- tour markers -----------------------------------------------------------
// The line is round and teal: a dot for a waypoint, a pennant for a regroup point.
// Hazards are warning signs in amber and red, and never sit on the line's colours.

def('tour-waypoint', 26, 26, 0.5, 0.5, (c) => {
  ell(c, 13, 13, 9, 9, '#f6f9ff', 3);
  ell(c, 13, 13, 4.6, 4.6, PAL.teal, 0);
});
def('tour-regroup', 44, 56, 14 / 44, 52 / 56, (c) => {
  ell(c, 14, 52, 9, 3, 'rgba(46,74,128,0.4)', 0);
  seg(c, [14, 52, 14, 6], INK, 4.6);
  seg(c, [14, 52, 14, 6], '#f6f9ff', 2);
  poly(c, [14, 6, 42, 14, 14, 24], PAL.teal, 2.6);
  ell(c, 22.5, 14.6, 3.6, 3.6, '#f6f9ff', 1.6);
});
function warningSign(c: Ctx, fill: string): void {
  ell(c, 22, 44, 12, 3.4, 'rgba(46,74,128,0.4)', 0);
  seg(c, [22, 44, 22, 30], INK, 4.6);
  poly(c, [22, 3, 41, 35, 3, 35], fill, 3);
}
def('tour-cliff', 44, 48, 0.5, 44 / 48, (c) => {
  warningSign(c, PAL.amber);
  seg(c, [12, 21, 21, 21, 21, 30, 31, 30], INK, 3);
  seg(c, [28, 14, 28, 23], INK, 2.4);
  poly(c, [24.5, 21, 31.5, 21, 28, 26], INK, 0);
});
def('tour-rock', 44, 48, 0.5, 44 / 48, (c) => {
  warningSign(c, PAL.amber);
  poly(c, [13, 31, 16, 22, 22, 17, 28, 21, 31, 31], '#5b6f96', 2.2);
  seg(c, [18, 25, 22, 22, 25, 26], '#dfe9f7', 1.6);
});
def('tour-no-entry', 44, 48, 0.5, 44 / 48, (c) => {
  ell(c, 22, 44, 12, 3.4, 'rgba(46,74,128,0.4)', 0);
  seg(c, [22, 44, 22, 34], INK, 4.6);
  ell(c, 22, 19, 16, 16, '#e5484d', 3);
  rr(c, 11, 15.5, 22, 7, 2, '#ffffff', 0);
});

def('bubble-warn', 44, 50, 0.5, 48 / 50, (c) => bubble(c, PAL.amber, '!', INK));
def('bubble-grin', 44, 50, 0.5, 48 / 50, (c) => {
  bubble(c, '#f6f9ff', '', INK);
  ell(c, 16, 17, 2.2, 2.6, INK, 0);
  ell(c, 28, 17, 2.2, 2.6, INK, 0);
  c.beginPath();
  c.arc(22, 20, 8.5, Math.PI * 0.16, Math.PI * 0.84);
  c.lineWidth = 2.6;
  c.lineCap = 'round';
  c.strokeStyle = INK;
  c.stroke();
});

def('clue-glove', 34, 28, 0.5, 0.8, (c) => {
  ell(c, 17, 23, 14, 4, 'rgba(46,74,128,0.4)', 0);
  rr(c, 8, 8, 16, 14, 5, '#e8c547', 2.2);
  rr(c, 21, 12, 8, 6, 3, '#e8c547', 2.2);
  rr(c, 8, 18, 16, 5, 2, INK, 0);
});
def('clue-pole', 50, 20, 0.5, 0.75, (c) => {
  seg(c, [4, 14, 44, 5], INK, 5);
  seg(c, [4, 14, 44, 5], '#8d5bd6', 2.4);
  ell(c, 10, 13, 5, 5, null, 2.2);
});

function bubble(c: Ctx, fill: string, text: string, color: string): void {
  c.beginPath();
  c.moveTo(22, 46);
  c.lineTo(15, 35);
  c.arc(22, 20, 17, Math.PI * 0.66, Math.PI * 0.34);
  c.closePath();
  c.fillStyle = fill;
  c.fill();
  c.lineWidth = 3;
  c.strokeStyle = INK;
  c.stroke();
  label(c, text, 22, 21, 26, color, 900);
}
def('bubble-alert', 44, 50, 0.5, 48 / 50, (c) => bubble(c, '#e5484d', '!', '#ffffff'));
def('bubble-clue', 44, 50, 0.5, 48 / 50, (c) => bubble(c, PAL.amber, '?', INK));
def('bubble-rest', 44, 50, 0.5, 48 / 50, (c) => bubble(c, '#dfe9f7', 'z', INK));
def('bubble-nose', 44, 50, 0.5, 48 / 50, (c) => {
  bubble(c, '#f6f9ff', '', INK);
  ell(c, 22, 22, 6, 5, INK, 0);
  for (const [x, y] of [
    [12, 14],
    [20, 9],
    [29, 11],
    [33, 19],
  ]) ell(c, x, y, 2.6, 3.2, INK, 0);
});

def('bark', 78, 44, 0.1, 0.9, (c) => {
  poly(c, [4, 40, 12, 28, 2, 18, 20, 18, 26, 4, 38, 16, 56, 6, 56, 20, 76, 22, 62, 32, 70, 42, 50, 38, 40, 44, 30, 36], '#f6f9ff', 3);
  label(c, 'WOOF', 38, 26, 14, '#e5484d', 900);
});

def('paw', 20, 20, 0.5, 0.5, (c) => {
  ell(c, 10, 13, 5, 4, 'rgba(60,88,150,0.75)', 0);
  for (const [x, y] of [
    [4, 7],
    [9, 4],
    [15, 6],
  ]) ell(c, x, y, 2.2, 2.6, 'rgba(60,88,150,0.75)', 0);
});

def('boot-print', 14, 24, 0.5, 0.5, (c) => {
  rr(c, 3, 2, 8, 19, 3, 'rgba(63,92,145,0.56)', 0);
  seg(c, [4.5, 8, 9.5, 8], 'rgba(234,244,255,0.65)', 1.2);
  seg(c, [4.5, 15, 9.5, 15], 'rgba(234,244,255,0.65)', 1.2);
});

def('puff', 40, 40, 0.5, 0.5, (c) => {
  const g = c.createRadialGradient(20, 20, 2, 20, 20, 19);
  g.addColorStop(0, 'rgba(255,255,255,0.95)');
  g.addColorStop(0.6, 'rgba(232,240,252,0.6)');
  g.addColorStop(1, 'rgba(220,232,250,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 40, 40);
});

// Snow thrown off an edge. It has to read against snow, so the cloud is white at the heart with a cool shaded rim.
def('plume', 64, 64, 0.5, 0.5, (c) => {
  // The shaded side sits down-sun of the lit heart, the way every shadow on the mountain falls.
  const shade = c.createRadialGradient(36, 38, 5, 36, 38, 26);
  shade.addColorStop(0, 'rgba(86,118,196,0.62)');
  shade.addColorStop(0.6, 'rgba(104,134,206,0.4)');
  shade.addColorStop(1, 'rgba(124,152,216,0)');
  c.fillStyle = shade;
  c.fillRect(0, 0, 64, 64);
  const lit = c.createRadialGradient(28, 27, 2, 29, 28, 21);
  lit.addColorStop(0, 'rgba(255,255,255,1)');
  lit.addColorStop(0.62, 'rgba(255,255,255,0.96)');
  lit.addColorStop(0.86, 'rgba(246,250,255,0.5)');
  lit.addColorStop(1, 'rgba(240,246,255,0)');
  c.fillStyle = lit;
  c.fillRect(0, 0, 64, 64);
});

def('flake', 8, 8, 0.5, 0.5, (c) => {
  const g = c.createRadialGradient(4, 4, 0.5, 4, 4, 4);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 8, 8);
});

def('shadow', 64, 26, 0.5, 0.5, (c) => {
  const g = c.createRadialGradient(32, 13, 2, 32, 13, 30);
  g.addColorStop(0, 'rgba(34,58,112,0.5)');
  g.addColorStop(1, 'rgba(34,58,112,0)');
  c.save();
  c.scale(1, 0.42);
  c.fillStyle = g;
  c.fillRect(0, 0, 64, 62);
  c.restore();
});

for (const v of [0, 1, 2]) {
  def(`chunk-${v}`, 52, 38, 0.5, 0.8, (c) => {
    const shapes = [
      [4, 30, 8, 14, 24, 6, 44, 12, 48, 30],
      [6, 32, 4, 18, 18, 8, 34, 4, 46, 16, 48, 32],
      [2, 30, 12, 16, 30, 12, 42, 20, 50, 30],
    ][v];
    ell(c, 30, 31, 23, 5, 'rgba(46,74,128,0.4)', 0);
    poly(c, shapes, '#eef4fd', 2.5, '#5b78b0');
    const mid = shapes.length / 2;
    poly(c, [...shapes.slice(mid - (mid % 2)), shapes[0] + 14, 30], PAL.snowShade, 0);
    poly(c, shapes, null, 2.5, '#5b78b0');
  });
}

// --- map status chips -------------------------------------------------------

// Zone status on the operations map: a symbol and a word on a small chip, so
// status never rests on colour alone. Open terrain gets only a ring: it says
// guests may enter, not that the snowpack is safe.

type ChipIcon = 'cross' | 'query' | 'check' | 'barred';

function chip(c: Ctx, w: number, h: number, text: string, icon: ChipIcon, fill: string, border: string, ink: string, dashed = false): void {
  c.font = '800 10px "Trebuchet MS", "Segoe UI", system-ui, sans-serif';
  const width = Math.min(w - 2, c.measureText(text).width + 28);
  const x = (w - width) / 2;
  rr(c, x, 1, width, h - 2, 4.5, fill, 3, INK);
  if (dashed) c.setLineDash([4, 2.6]);
  rr(c, x + 1.2, 2.2, width - 2.4, h - 4.4, 3.6, null, 1.3, border);
  c.setLineDash([]);
  const ix = x + 11;
  const iy = h / 2;
  if (icon === 'cross') {
    seg(c, [ix - 3.4, iy - 3.4, ix + 3.4, iy + 3.4], ink, 2.2);
    seg(c, [ix + 3.4, iy - 3.4, ix - 3.4, iy + 3.4], ink, 2.2);
  } else if (icon === 'check') {
    seg(c, [ix - 4, iy + 0.2, ix - 1.2, iy + 3.2, ix + 4.2, iy - 3.4], ink, 2.2);
  } else if (icon === 'barred') {
    ell(c, ix, iy, 4.6, 4.6, null, 1.8, 0, ink);
    seg(c, [ix - 3.2, iy + 3.2, ix + 3.2, iy - 3.2], ink, 1.8);
  } else {
    ell(c, ix, iy, 5.2, 5.2, ink, 0);
    label(c, '?', ix, iy + 0.6, 9.5, fill, 900);
  }
  c.font = '800 10px "Trebuchet MS", "Segoe UI", system-ui, sans-serif';
  c.textAlign = 'left';
  c.textBaseline = 'middle';
  c.fillStyle = ink;
  c.fillText(text, x + 20, iy + 0.6);
}

/** Frame sizes of the status chips in screen pixels, for label layout. */
export const CHIP = {
  open: { name: 'status-open', w: 14, h: 14 },
  closed: { name: 'chip-closed', w: 72, h: 19 },
  'needs-recheck': { name: 'chip-needs-recheck', w: 116, h: 19 },
  rechecked: { name: 'chip-rechecked', w: 144, h: 19 },
  boundary: { name: 'chip-boundary', w: 116, h: 19 },
} as const;

def(CHIP.open.name, CHIP.open.w, CHIP.open.h, 0.5, 0.5, (c) => {
  ell(c, 7, 7, 4.4, 4.4, null, 4.6, 0, INK);
  ell(c, 7, 7, 4.4, 4.4, null, 2.4, 0, '#49d6c4');
});
def(CHIP.closed.name, CHIP.closed.w, CHIP.closed.h, 0.5, 0.5, (c) => chip(c, CHIP.closed.w, CHIP.closed.h, 'CLOSED', 'cross', '#e5484d', '#ffb3b5', '#ffffff'));
def(CHIP['needs-recheck'].name, CHIP['needs-recheck'].w, CHIP['needs-recheck'].h, 0.5, 0.5, (c) =>
  chip(c, CHIP['needs-recheck'].w, CHIP['needs-recheck'].h, 'NEEDS RECHECK', 'query', PAL.amber, '#fff0c8', INK, true),
);
def(CHIP.rechecked.name, CHIP.rechecked.w, CHIP.rechecked.h, 0.5, 0.5, (c) => chip(c, CHIP.rechecked.w, CHIP.rechecked.h, 'RECHECKED · CLOSED', 'check', '#14294a', PAL.mark, '#d4e9ff'));
def(CHIP.boundary.name, CHIP.boundary.w, CHIP.boundary.h, 0.5, 0.5, (c) => chip(c, CHIP.boundary.w, CHIP.boundary.h, 'OUT OF BOUNDS', 'barred', '#8b1f2a', '#ffc4c9', '#ffffff', true));

// --- packing ----------------------------------------------------------------

export interface Atlas {
  canvas: HTMLCanvasElement;
  frames: Frame[];
}

export function buildAtlas(): Atlas {
  const S = SUPERSAMPLE;
  const pad = 4;
  const width = 2048;
  const sorted = [...defs].sort((a, b) => b.h - a.h);
  const frames: Frame[] = [];
  let x = pad;
  let y = pad;
  let shelf = 0;
  for (const d of sorted) {
    const w = d.w * S;
    const h = d.h * S;
    if (x + w + pad > width) {
      x = pad;
      y += shelf + pad;
      shelf = 0;
    }
    frames.push({ name: d.name, x, y, w, h, ox: d.ox, oy: d.oy });
    x += w + pad;
    shelf = Math.max(shelf, h);
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = y + shelf + pad;
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  for (const d of sorted) {
    const f = frames.find((frame) => frame.name === d.name) as Frame;
    ctx.save();
    ctx.beginPath();
    ctx.rect(f.x, f.y, f.w, f.h);
    ctx.clip();
    ctx.translate(f.x, f.y);
    ctx.scale(S, S);
    d.draw(ctx);
    ctx.restore();
  }
  return { canvas, frames };
}

/** A single sprite on its own canvas, for HUD portraits and the minimap. */
export function spriteCanvas(name: string, scale = 1): HTMLCanvasElement {
  const d = defs.find((item) => item.name === name);
  if (!d) throw new Error(`Unknown sprite ${name}`);
  const canvas = document.createElement('canvas');
  canvas.width = Math.ceil(d.w * scale);
  canvas.height = Math.ceil(d.h * scale);
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.scale(scale, scale);
  d.draw(ctx);
  return canvas;
}
