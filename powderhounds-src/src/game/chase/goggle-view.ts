// What the Lead and Moxie see of their own faces, laid over the picture. Three layers over the game's canvas, under
// the HUD:
//
//   tint   the lens colour the Lead picked, multiplied over the whole picture, in First-Person with the goggles down;
//   blur   with the goggles up and riding, in any camera: the picture smeared and washed white by the wind and
//          snow in the eyes, the more the faster, the windier and the harder it is snowing;
//   lens   a canvas: the goggles' frame and what the lens picks out (tree wells, downfall, cliffs too big, the call on a
//          jump), or Moxie's nose and what her nose picks out (squirrels, someone half under the snow, her people and
//          the bottom), or the snow flying into eyes with no goggles over them.
//
// The pure parts (how bad the goggles-up picture is, where a mark goes on the lens) are exported for the tests; the
// drawing needs a 2-D canvas and nothing else.

import type { GoggleMark, JumpCall } from './goggle-marks';
import { type SenseKind, type SenseMark, senseMetres } from './dog-sense';

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

// --- the goggles up -------------------------------------------------------------------------------------------------

export const BARE_EYES = {
  /** Riding at all with nothing over the eyes is hard on them; faster, windier and snowier, harder. */
  base: 0.32,
  /** The speed, in world units a second, at which the pace counts in full, and how much it counts. */
  fast: 170,
  pace: 0.45,
  /** The wind that starts to count, and the wind it counts in full at, km/h. */
  wind: [12, 55] as const,
  windShare: 0.22,
  snowShare: 0.28,
  /** At full strength: how white the picture goes, and how many pixels it is smeared by. */
  haze: 0.5,
  blur: 4.2,
  /** How fast the eyes get worse once riding starts, and how fast they clear once stopped, a second. */
  worse: 1.6,
  clear: 0.7,
} as const;

export interface BareEyesInput {
  /** The goggles are up on the helmet, or there are none over the eyes. */
  up: boolean;
  /** On skis, a board or a sled, and moving. */
  riding: boolean;
  speed: number;
  windKmh: number;
  /** 0..1: how hard it is snowing here. */
  snow: number;
}

/** 0..1: how hard the wind and snow in bare eyes make it to see this frame, before it is eased. */
export function bareEyes(input: BareEyesInput): number {
  if (!input.up || !input.riding) return 0;
  const pace = clamp(input.speed / BARE_EYES.fast, 0, 1);
  const wind = clamp((input.windKmh - BARE_EYES.wind[0]) / (BARE_EYES.wind[1] - BARE_EYES.wind[0]), 0, 1);
  return clamp(BARE_EYES.base + BARE_EYES.pace * pace + BARE_EYES.windShare * wind + BARE_EYES.snowShare * clamp(input.snow, 0, 1), 0, 1);
}

/** Eases how bad it is: quick to get worse once riding, slower to clear. */
export function easeBareEyes(now: number, want: number, dt: number): number {
  const rate = want > now ? BARE_EYES.worse : BARE_EYES.clear;
  return now + (want - now) * (1 - Math.exp(-dt * rate));
}

/** How white and how smeared the picture is at a strength. */
export function bareEyesLook(strength: number): { haze: number; blur: number } {
  if (strength <= 0.01) return { haze: 0, blur: 0 };
  return { haze: BARE_EYES.haze * strength, blur: BARE_EYES.blur * strength };
}

// --- the lens -----------------------------------------------------------------------------------------------------

/** A colour for each call on a jump: green is go. */
export const CALL_COLOUR: Record<JumpCall, string> = {
  go: '#3df08a',
  slow: '#ffd04a',
  hot: '#ff6a4a',
  square: '#ffd04a',
  trick: '#7fd6ff',
};
const HAZARD_COLOUR = { well: '#ffb347', downfall: '#ffd04a', cliff: '#ff4a4a', line: '#ff7a3a' } as const;
const SENSE_COLOUR: Record<SenseKind, string> = { squirrel: '#ffb347', victim: '#ff6aa8', lead: '#7fd6ff', tomas: '#9df0b0', bottom: '#ffffff' };

export interface Projected { x: number; y: number; visible: boolean; depth: number }
export type Project = (x: number, y: number, h: number) => Projected;

/**
 * Where a mark off the lens is pointed at from: a point on an ellipse inside the lens's edge, in the direction of
 * the mark from the middle. A mark behind the eyes is pointed at along the bottom.
 */
export function edgePointer(p: Projected, w: number, h: number, inset = 0.4): { x: number; y: number; angle: number } {
  const cx = w / 2;
  const cy = h / 2;
  let dx = p.x - cx;
  let dy = p.y - cy;
  if (p.depth <= 0) {
    dx = -dx;
    dy = Math.abs(dy) + h;
  }
  const angle = Math.atan2(dy, dx);
  return { x: cx + Math.cos(angle) * w * inset, y: cy + Math.sin(angle) * h * inset, angle };
}

/** The goggles' frame: the lens's edge in the strap colour, soft on the inside, the nose bridge at the bottom. */
function drawFrame(c: CanvasRenderingContext2D, w: number, h: number, tint: string): void {
  c.save();
  // Everything outside a wide, rounded lens is the frame.
  const rx = w * 0.53;
  const ry = h * 0.56;
  const cx = w / 2;
  const cy = h * 0.47;
  c.beginPath();
  c.rect(0, 0, w, h);
  c.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2, true);
  c.fillStyle = '#0d1117';
  c.fill('evenodd');
  // The nose bridge pushing up into the bottom of the lens, out of focus this close to the eyes.
  const bridge = c.createLinearGradient(0, h * 0.9, 0, h);
  bridge.addColorStop(0, 'rgba(13,17,23,0)');
  bridge.addColorStop(0.45, 'rgba(13,17,23,0.85)');
  bridge.addColorStop(1, '#0d1117');
  c.fillStyle = bridge;
  c.beginPath();
  c.moveTo(cx - w * 0.07, h);
  c.quadraticCurveTo(cx - w * 0.035, h * 0.92, cx, h * 0.91);
  c.quadraticCurveTo(cx + w * 0.035, h * 0.92, cx + w * 0.07, h);
  c.closePath();
  c.fill();
  // The foam's soft edge, and the lens's coat catching the light along its rim.
  const g = c.createRadialGradient(cx, cy, Math.min(rx, ry) * 0.78, cx, cy, Math.max(rx, ry) * 1.02);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(6,8,12,0.55)');
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  c.globalAlpha = 0.28;
  c.strokeStyle = tint;
  c.lineWidth = Math.max(2, w * 0.004);
  c.beginPath();
  c.ellipse(cx, cy, rx * 0.985, ry * 0.985, 0, Math.PI * 1.08, Math.PI * 1.62);
  c.stroke();
  c.restore();
}

/** A small chevron pointing along `angle`. */
function chevron(c: CanvasRenderingContext2D, x: number, y: number, angle: number, size: number): void {
  c.save();
  c.translate(x, y);
  c.rotate(angle);
  c.beginPath();
  c.moveTo(size, 0);
  c.lineTo(-size * 0.6, size * 0.7);
  c.lineTo(-size * 0.2, 0);
  c.lineTo(-size * 0.6, -size * 0.7);
  c.closePath();
  c.fill();
  c.restore();
}

/** The boxes the words already on the lens this frame take up: a label that would cover one is lifted clear of it. */
const taken: { x0: number; y0: number; x1: number; y1: number }[] = [];

/** Where a label of this size goes, lifted clear of those already drawn, and taken. */
export function placeLabel(width: number, height: number, x: number, y: number): number {
  let top = y;
  for (let tries = 0; tries < 6; tries++) {
    const box = { x0: x - width / 2 - 2, y0: top - height, x1: x + width / 2 + 2, y1: top };
    const hit = taken.find((b) => box.x0 < b.x1 && box.x1 > b.x0 && box.y0 < b.y1 && box.y1 > b.y0);
    if (!hit) {
      taken.push(box);
      return top;
    }
    top = hit.y0 - 1;
  }
  return top;
}

function label(c: CanvasRenderingContext2D, text: string, x: number, at: number, colour: string, size: number): void {
  c.font = `600 ${size}px Inter, system-ui, sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'bottom';
  const y = placeLabel(c.measureText(text).width, size * 1.15, x, at);
  c.lineWidth = Math.max(2, size * 0.22);
  c.strokeStyle = 'rgba(4,8,14,0.75)';
  c.strokeText(text, x, y);
  c.fillStyle = colour;
  c.fillText(text, x, y);
}

export interface LensFrame {
  width: number;
  height: number;
  /** Pixels a CSS pixel, for crisp lines. */
  scale: number;
  project: Project;
  time: number;
  reduced: boolean;
}

/**
 * Who and where matter to whoever is looking, in sight or not: a small mark over them in sight, a pointer from the
 * edge of the view when not, each with how far.
 */
function drawGuides(c: CanvasRenderingContext2D, f: LensFrame, marks: readonly SenseMark[], fade: number, inset: number): void {
  const size = Math.round(12 * f.scale);
  for (const m of marks) {
    const colour = SENSE_COLOUR[m.kind];
    c.fillStyle = colour;
    const p = f.project(m.x, m.y, m.over);
    c.globalAlpha = fade * 0.85;
    if (p.visible && p.depth > 0) {
      chevron(c, p.x, p.y - 10 * f.scale, Math.PI / 2, 7 * f.scale);
      label(c, `${m.label} · ${senseMetres(m.far)}`, p.x, p.y - 20 * f.scale, colour, size);
      continue;
    }
    const e = edgePointer(p, f.width, f.height, inset);
    chevron(c, e.x, e.y, e.angle, 9 * f.scale);
    label(c, `${m.label} · ${senseMetres(m.far)}`, e.x - Math.cos(e.angle) * 18 * f.scale, e.y - Math.sin(e.angle) * 14 * f.scale, colour, size);
  }
  c.globalAlpha = 1;
}

/** What the Lead's goggles say at the foot of the lens: the speed, and a word under it. */
export interface GoggleReadout {
  kmh: number;
  note: string;
}

/** The Lead's goggles: the frame, and on the lens what it picks out ahead, who to follow, and the speed. */
export function drawGoggles(c: CanvasRenderingContext2D, f: LensFrame, marks: readonly GoggleMark[], tint: string, fade: number,
  guides: readonly SenseMark[] = [], readout: GoggleReadout | null = null): void {
  taken.length = 0;
  const { width: w, height: h } = f;
  const size = Math.round(13 * f.scale);
  c.globalAlpha = 1;
  for (const m of marks) {
    const p = f.project(m.x, m.y, m.over);
    if (!p.visible || p.depth <= 0) continue;
    const near = clamp(1 - m.far / 460, 0.35, 1);
    const a = fade * (0.55 + 0.45 * near);
    c.globalAlpha = a;
    if (m.kind === 'jump' || m.kind === 'pillow') {
      const colour = CALL_COLOUR[m.call ?? 'slow'];
      const pulse = m.call === 'go' && !f.reduced ? 0.5 + 0.5 * Math.sin(f.time * 9) : 1;
      // A pillow is a small bracket, the next one up only.
      const r = (10 + 10 * near) * f.scale * (m.kind === 'pillow' ? 0.6 : 1);
      c.strokeStyle = colour;
      c.fillStyle = colour;
      c.lineWidth = 2.4 * f.scale;
      // A bracket round the lip; a green light is a lit lamp under it.
      c.beginPath();
      c.moveTo(p.x - r, p.y - r * 0.5); c.lineTo(p.x - r, p.y + r * 0.4); c.lineTo(p.x + r, p.y + r * 0.4); c.lineTo(p.x + r, p.y - r * 0.5);
      c.stroke();
      c.globalAlpha = a * (m.call === 'go' ? 0.55 + 0.45 * pulse : 0.9);
      c.beginPath();
      c.arc(p.x, p.y - r * 0.9, 5 * f.scale, 0, Math.PI * 2);
      c.fill();
      c.globalAlpha = a;
      label(c, m.label, p.x, p.y - r * 1.25, colour, m.kind === 'pillow' ? size * 0.85 : size);
      continue;
    }
    const colour = HAZARD_COLOUR[m.kind];
    c.strokeStyle = colour;
    c.fillStyle = colour;
    c.lineWidth = 2 * f.scale;
    if (m.kind === 'well') {
      // A ring on the snow round the trunk.
      const r = (6 + 9 * near) * f.scale;
      c.beginPath();
      c.ellipse(p.x, p.y, r, r * 0.45, 0, 0, Math.PI * 2);
      c.stroke();
      if (m.far < 120) label(c, m.label, p.x, p.y - r * 0.7, colour, size * 0.9);
    } else if (m.kind === 'line') {
      // In the line: a warning triangle on it, and what it is. Hold the line and it is hit.
      const r = (8 + 9 * near) * f.scale;
      c.lineWidth = 2.6 * f.scale;
      c.beginPath();
      c.moveTo(p.x, p.y - r); c.lineTo(p.x + r * 0.95, p.y + r * 0.7); c.lineTo(p.x - r * 0.95, p.y + r * 0.7); c.closePath();
      c.stroke();
      c.globalAlpha = a * 0.3;
      c.fill();
      c.globalAlpha = a;
      label(c, `⚠ ${m.label}`, p.x, p.y - r * 1.3, colour, size);
    } else if (m.kind === 'downfall') {
      const r = (6 + 7 * near) * f.scale;
      c.beginPath();
      c.moveTo(p.x - r, p.y); c.lineTo(p.x, p.y - r); c.lineTo(p.x + r, p.y); c.lineTo(p.x, p.y + r); c.closePath();
      c.stroke();
      label(c, m.label, p.x, p.y - r * 1.2, colour, size * 0.9);
    } else {
      // A cliff too big: a red line along its lip, and a warning over it.
      const r = (16 + 18 * near) * f.scale;
      c.lineWidth = 3 * f.scale;
      c.setLineDash([7 * f.scale, 5 * f.scale]);
      c.beginPath();
      c.moveTo(p.x - r, p.y); c.lineTo(p.x + r, p.y);
      c.stroke();
      c.setLineDash([]);
      label(c, `⚠ ${m.label}`, p.x, p.y - 6 * f.scale, colour, size);
    }
  }
  c.globalAlpha = 1;
  drawGuides(c, f, guides, fade, 0.4);
  if (readout) {
    // Low on the lens, off to the left of the skis: the speed big, a word small.
    c.globalAlpha = fade * 0.92;
    const big = Math.round(24 * f.scale);
    const x = w * 0.2;
    const y = h * 0.74;
    label(c, `${Math.round(readout.kmh)}`, x, y, '#e8f6ff', big);
    label(c, readout.note ? `km/h · ${readout.note}` : 'km/h', x, y + 14 * f.scale, 'rgba(232,246,255,0.85)', Math.round(10 * f.scale));
    c.globalAlpha = 1;
  }
  drawFrame(c, w, h, tint);
}

/**
 * Moxie's eyes: her nose at the bottom of the picture, a squirrel or someone in the snow ringed where she has them,
 * however far, and her people and the bottom pointed at from the edge when they are not in sight.
 */
export function drawDogEyes(c: CanvasRenderingContext2D, f: LensFrame, all: readonly SenseMark[], fade: number): void {
  taken.length = 0;
  const { width: w, height: h } = f;
  const size = Math.round(12 * f.scale);
  const marks = all.filter((m) => m.kind === 'squirrel' || m.kind === 'victim');
  const guides = all.filter((m) => m.kind !== 'squirrel' && m.kind !== 'victim');
  for (const m of marks) {
    const colour = SENSE_COLOUR[m.kind];
    const p = f.project(m.x, m.y, m.over);
    c.strokeStyle = colour;
    c.fillStyle = colour;
    const sniff = f.reduced ? 1 : 0.75 + 0.25 * Math.sin(f.time * 5 + m.far * 0.01);
    if (p.visible && p.depth > 0) {
      const near = clamp(1 - m.far / 900, 0.3, 1);
      c.globalAlpha = fade * (m.treed ? 0.45 : 0.6 + 0.4 * near) * sniff;
      // Her nose has it: a scent ring where it is, a smaller one inside for one still on the move.
      const r = (7 + 9 * near) * f.scale;
      c.lineWidth = 2 * f.scale;
      c.beginPath();
      c.arc(p.x, p.y, r, 0, Math.PI * 2);
      c.stroke();
      if (!m.treed) {
        c.beginPath();
        c.arc(p.x, p.y, r * 0.35, 0, Math.PI * 2);
        c.fill();
      }
      if (m.kind === 'victim' || m.far < 260) label(c, `${m.label} · ${senseMetres(m.far)}`, p.x, p.y - r - 3 * f.scale, colour, size);
      continue;
    }
    // Out of sight: pointed at from the edge of her view, a squirrel only while it is near enough to go after.
    if (m.kind === 'squirrel' && (m.treed || m.far > 420)) continue;
    const e = edgePointer(p, w, h, 0.36);
    c.globalAlpha = fade * 0.85;
    chevron(c, e.x, e.y, e.angle, 9 * f.scale);
    if (m.kind === 'victim') label(c, `${m.label} · ${senseMetres(m.far)}`, e.x - Math.cos(e.angle) * 18 * f.scale, e.y - Math.sin(e.angle) * 14 * f.scale, colour, size);
  }
  c.globalAlpha = 1;
  drawGuides(c, f, guides, fade, 0.42);
  drawNose(c, w, h, f.time, f.reduced);
}

/** Moxie's muzzle at the bottom of her view: soft, out of focus, the black nose at its tip twitching as she sniffs. */
function drawNose(c: CanvasRenderingContext2D, w: number, h: number, time: number, reduced: boolean): void {
  const cx = w / 2;
  const twitch = reduced ? 0 : Math.sin(time * 7.3) * Math.sin(time * 2.1) * h * 0.004;
  c.save();
  c.filter = 'blur(3px)';
  // The muzzle: red-brown fur, lighter down the bridge.
  const top = h * 0.8 + twitch;
  const g = c.createLinearGradient(0, top, 0, h);
  g.addColorStop(0, '#b4683a');
  g.addColorStop(1, '#7b3f1f');
  const muzzle = (): void => {
    c.beginPath();
    c.moveTo(cx - w * 0.2, h + 4);
    c.bezierCurveTo(cx - w * 0.13, h * 0.9, cx - w * 0.06, top, cx, top);
    c.bezierCurveTo(cx + w * 0.06, top, cx + w * 0.13, h * 0.9, cx + w * 0.2, h + 4);
    c.closePath();
  };
  c.fillStyle = g;
  muzzle();
  c.fill();
  // Its sides fall away into shadow.
  const side = c.createLinearGradient(cx - w * 0.2, 0, cx + w * 0.2, 0);
  side.addColorStop(0, 'rgba(40,18,8,0.6)');
  side.addColorStop(0.32, 'rgba(40,18,8,0)');
  side.addColorStop(0.68, 'rgba(40,18,8,0)');
  side.addColorStop(1, 'rgba(40,18,8,0.6)');
  c.fillStyle = side;
  muzzle();
  c.fill();
  c.fillStyle = 'rgba(236,196,150,0.55)';
  c.beginPath();
  c.ellipse(cx, h * 0.93 + twitch, w * 0.035, h * 0.1, 0, 0, Math.PI * 2);
  c.fill();
  // The nose itself, at the tip: wider than it is tall, with its two nostrils.
  c.fillStyle = '#1b1210';
  c.beginPath();
  c.ellipse(cx, top + h * 0.025, w * 0.045, h * 0.032, 0, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#050302';
  for (const s of [-1, 1]) {
    c.beginPath();
    c.ellipse(cx + s * w * 0.019, top + h * 0.034, w * 0.011, h * 0.009, s * 0.5, 0, Math.PI * 2);
    c.fill();
  }
  c.fillStyle = 'rgba(255,255,255,0.35)';
  c.beginPath();
  c.ellipse(cx - w * 0.012, top + h * 0.014, w * 0.012, h * 0.007, 0, 0, Math.PI * 2);
  c.fill();
  c.restore();
}

/**
 * Bare eyes in the wind: snow striking at them, a few big soft flakes at a time, and the edges of the picture
 * watering over. Nothing moves with reduced motion; the haze and the blur say it alone.
 */
export function drawBareEyes(c: CanvasRenderingContext2D, w: number, h: number, strength: number, flakes: readonly { x: number; y: number; r: number; age: number }[], reduced: boolean): void {
  if (strength <= 0.01) return;
  const g = c.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.25, w / 2, h / 2, Math.max(w, h) * 0.72);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(1, `rgba(240,246,255,${(0.35 + 0.45 * strength).toFixed(3)})`);
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
  if (reduced) return;
  c.fillStyle = '#ffffff';
  for (const f of flakes) {
    c.globalAlpha = clamp(1 - f.age, 0, 1) * (0.4 + 0.5 * strength);
    c.beginPath();
    c.arc(f.x * w, f.y * h, f.r * Math.min(w, h), 0, Math.PI * 2);
    c.fill();
  }
  c.globalAlpha = 1;
}
