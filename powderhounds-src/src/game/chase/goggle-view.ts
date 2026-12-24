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
const SENSE_COLOUR: Record<SenseKind, string> = { squirrel: '#ffb347', victim: '#ff6aa8', lead: '#7fd6ff', tomas: '#9df0b0', bottom: '#ffffff', sound: '#c9b8ff', scent: '#ff8fbf' };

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

/** The nose bridge at the foot of the lens, in shares of the screen's short side: how far up it reaches, half its width. */
export const BRIDGE = { high: 0.055, half: 0.12 } as const;

// --- the Lead's own skis or board -------------------------------------------------------------------------------------

/**
 * What a rider sees of their own skis or board, looking down the hill: the two ski tips coming up from the foot of the
 * view, a boot's width apart and closing in toward their tips, or the nose of the board across the bottom of it, out
 * to the side the front foot is on. Sizes are shares of the screen's short side, so it is the same on a phone held
 * either way and on a desktop.
 */
export const TIPS = {
  ski: {
    /** Across from the middle, where each ski leaves the foot of the view and where its tip is. */
    base: 0.2,
    tip: 0.115,
    /** How far up from the foot the tips reach standing, and how much more in a full tuck (lower, leaning over them). */
    up: 0.27,
    tuck: 0.06,
    /** Half widths at the foot and at the tip. */
    wide: 0.05,
    narrow: 0.032,
  },
  board: {
    /** The tail off the screen to the back-foot side, the nose up the other side; how far up the nose is. */
    tail: 0.6,
    nose: 0.24,
    up: 0.17,
    tuck: 0.05,
    wide: 0.11,
    narrow: 0.095,
  },
  /** In the air the tips come up, by this much at `airFull` units off the snow. */
  air: 0.05,
  airFull: 20,
  /** The eyes look into a turn ahead of the skis: leaning into a carve the tips swing to the outside of the view, and
   *  the inside ski leads. */
  swing: 0.07,
  lead: 0.03,
  /** Fast enough for the skis to chatter, units a second, and how much. */
  chatterFrom: 150,
  chatter: 0.003,
} as const;

export interface TipsInput {
  gear: 'ski' | 'board';
  /** The rider's lean into a carve, as the eyes roll with it: positive is to the right. */
  lean: number;
  /** 0..1: how far into a tuck. */
  tuck: number;
  /** Height off the snow, world units. */
  air: number;
  speed: number;
  /** Right foot forward: the board's nose is to the right. */
  goofy?: boolean;
}

/** One ski or the board on the screen: the middle of its end at the foot of the view and of its tip, with half widths. */
export interface TipShape {
  base: { x: number; y: number; half: number };
  tip: { x: number; y: number; half: number };
}

/** Where the skis or the board are on a view `w` by `h`, this moment: two shapes for skis, one for a board. */
export function tipsLayout(w: number, h: number, input: TipsInput, time = 0, reduced = false): TipShape[] {
  const u = Math.min(w, h);
  const cx = w / 2;
  const lean = clamp(input.lean, -1, 1);
  const tuck = clamp(input.tuck, 0, 1);
  const up = clamp(input.air / TIPS.airFull, 0, 1) * TIPS.air;
  const shake = !reduced && input.speed > TIPS.chatterFrom ? Math.sin(time * 41) * TIPS.chatter * Math.min(1, (input.speed - TIPS.chatterFrom) / 120) : 0;
  if (input.gear === 'board') {
    const B = TIPS.board;
    const side = input.goofy ? 1 : -1;
    return [{
      base: { x: cx - side * B.tail * u, y: h + 0.02 * u, half: B.wide * u },
      tip: { x: cx + side * B.nose * u - lean * TIPS.swing * u * 0.5, y: h - (B.up + B.tuck * tuck + up + lean * side * 0.03 + shake) * u, half: B.narrow * u },
    }];
  }
  const S = TIPS.ski;
  const reach = S.up + S.tuck * tuck + up;
  // Turning right the right ski is on the inside, and leads.
  return [-1, 1].map((side) => {
    const inside = Math.sign(lean) === side ? Math.abs(lean) : 0;
    return {
      base: { x: cx + side * S.base * u, y: h + 0.04 * u, half: S.wide * u },
      tip: { x: cx + side * S.tip * u - lean * TIPS.swing * u, y: h - (reach + inside * TIPS.lead + shake * side) * u, half: S.narrow * u },
    };
  });
}

const SKI_PAINT = { top: '#e9f1fb', shade: '#b9c6d8', edge: '#8798b5', stripe: '#ad3941', tip: '#416278', binding: '#132237' };
const BOARD_PAINT = { top: '#e94539', shade: '#8f252b', edge: '#28354b', mark: '#f2f4f8', binding: '#132237' };

/** The outline of one ski or the board: down one edge, round the tip, back up the other. */
function tipPath(c: CanvasRenderingContext2D, t: TipShape): { dx: number; dy: number; nx: number; ny: number; len: number } {
  const dx0 = t.tip.x - t.base.x;
  const dy0 = t.tip.y - t.base.y;
  const len = Math.hypot(dx0, dy0) || 1;
  const dx = dx0 / len;
  const dy = dy0 / len;
  const nx = -dy;
  const ny = dx;
  c.moveTo(t.base.x + nx * t.base.half, t.base.y + ny * t.base.half);
  c.lineTo(t.tip.x + nx * t.tip.half, t.tip.y + ny * t.tip.half);
  // The shovel: the tip rounded off, a little longer than it is wide.
  c.bezierCurveTo(
    t.tip.x + nx * t.tip.half + dx * t.tip.half * 1.5, t.tip.y + ny * t.tip.half + dy * t.tip.half * 1.5,
    t.tip.x - nx * t.tip.half + dx * t.tip.half * 1.5, t.tip.y - ny * t.tip.half + dy * t.tip.half * 1.5,
    t.tip.x - nx * t.tip.half, t.tip.y - ny * t.tip.half,
  );
  c.lineTo(t.base.x - nx * t.base.half, t.base.y - ny * t.base.half);
  c.closePath();
  return { dx, dy, nx, ny, len };
}

/** A point `a` of the way from the base to the tip, `b` of the half width across (negative the other edge). */
function along(t: TipShape, a: number, b: number, nx: number, ny: number): { x: number; y: number } {
  const x = t.base.x + (t.tip.x - t.base.x) * a;
  const y = t.base.y + (t.tip.y - t.base.y) * a;
  const half = t.base.half + (t.tip.half - t.base.half) * a;
  return { x: x + nx * half * b, y: y + ny * half * b };
}

/**
 * The Lead's skis or board at the foot of the view, under the goggles' frame. With the goggles down they take the lens's
 * colour (`tint`, multiplied at the lens's own strength), as the snow does.
 */
export function drawTips(c: CanvasRenderingContext2D, f: LensFrame, input: TipsInput, tint: string | null, fade = 1): void {
  const shapes = tipsLayout(f.width, f.height, input, f.time, f.reduced);
  const board = input.gear === 'board';
  c.save();
  c.globalAlpha = fade;
  for (const t of shapes) {
    c.beginPath();
    const { nx, ny } = tipPath(c, t);
    // The topsheet: in the rider's own shadow at the foot, catching the light toward the tip.
    const g = c.createLinearGradient(t.base.x, t.base.y, t.tip.x, t.tip.y);
    g.addColorStop(0, board ? BOARD_PAINT.shade : SKI_PAINT.shade);
    g.addColorStop(0.55, board ? BOARD_PAINT.top : SKI_PAINT.top);
    g.addColorStop(1, board ? BOARD_PAINT.top : SKI_PAINT.top);
    c.fillStyle = g;
    c.fill();
    c.lineWidth = Math.max(1.5, t.tip.half * 0.12);
    c.strokeStyle = board ? BOARD_PAINT.edge : SKI_PAINT.edge;
    c.stroke();
    c.save();
    c.clip();
    if (board) {
      // The patrol's white cross on the deck, and the front binding's straps across it near the nose.
      const m = along(t, 0.42, 0, nx, ny);
      const r = t.tip.half * 0.42;
      c.fillStyle = BOARD_PAINT.mark;
      c.fillRect(m.x - r, m.y - r * 0.32, r * 2, r * 0.64);
      c.fillRect(m.x - r * 0.32, m.y - r, r * 0.64, r * 2);
      c.fillStyle = BOARD_PAINT.binding;
      for (const at of [0.62, 0.7]) {
        const a = along(t, at, -1.1, nx, ny);
        const b = along(t, at, 1.1, nx, ny);
        c.beginPath();
        c.moveTo(a.x, a.y);
        c.lineTo(b.x, b.y);
        c.lineWidth = t.tip.half * 0.22;
        c.strokeStyle = BOARD_PAINT.binding;
        c.stroke();
      }
    } else {
      // The red stripe down the ski, the dark shovel at its tip, and the binding's toe piece at the foot of the view.
      const a = along(t, 0.05, 0, nx, ny);
      const b = along(t, 0.9, 0, nx, ny);
      c.beginPath();
      c.moveTo(a.x, a.y);
      c.lineTo(b.x, b.y);
      c.lineWidth = Math.max(2, t.tip.half * 0.3);
      c.strokeStyle = SKI_PAINT.stripe;
      c.stroke();
      const s0 = along(t, 0.86, -1.2, nx, ny);
      const s1 = along(t, 0.86, 1.2, nx, ny);
      const far = along(t, 1.3, 0, nx, ny);
      c.beginPath();
      c.moveTo(s0.x, s0.y);
      c.lineTo(s1.x, s1.y);
      c.lineTo(far.x + (s1.x - s0.x), far.y + (s1.y - s0.y));
      c.lineTo(far.x - (s1.x - s0.x), far.y - (s1.y - s0.y));
      c.closePath();
      c.fillStyle = SKI_PAINT.tip;
      c.fill();
      const toe = along(t, 0.02, 0, nx, ny);
      c.fillStyle = SKI_PAINT.binding;
      c.beginPath();
      c.ellipse(toe.x, toe.y, t.base.half * 0.8, t.base.half * 0.55, Math.atan2(ny, nx), 0, Math.PI * 2);
      c.fill();
    }
    // The tip turned up: a light along its rim.
    const rim = along(t, 0.985, 0, nx, ny);
    c.globalAlpha = fade * 0.5;
    c.strokeStyle = '#ffffff';
    c.lineWidth = Math.max(1, t.tip.half * 0.14);
    c.beginPath();
    c.arc(rim.x, rim.y, t.tip.half * 0.8, Math.atan2(t.tip.y - t.base.y, t.tip.x - t.base.x) - 1.1, Math.atan2(t.tip.y - t.base.y, t.tip.x - t.base.x) + 1.1);
    c.stroke();
    c.globalAlpha = fade;
    c.restore();
  }
  // The lens's colour over them, as over the snow behind them.
  if (tint) {
    c.beginPath();
    for (const t of shapes) tipPath(c, t);
    c.clip();
    c.globalCompositeOperation = 'multiply';
    c.globalAlpha = fade * 0.72;
    c.fillStyle = tint;
    c.fillRect(0, 0, f.width, f.height);
  }
  c.restore();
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
  // The nose bridge pushing up into the bottom of the lens, out of focus this close to the eyes. A low, wide bump sized
  // on the short side of the screen: on an upright phone a bridge sized on the height stood up as a tall dark point in
  // the middle of the view, which read as the nose of a snowboard.
  const u = Math.min(w, h);
  const top = h - BRIDGE.high * u;
  const bridge = c.createLinearGradient(0, top, 0, h);
  bridge.addColorStop(0, 'rgba(13,17,23,0)');
  bridge.addColorStop(0.5, 'rgba(13,17,23,0.7)');
  bridge.addColorStop(1, '#0d1117');
  c.fillStyle = bridge;
  c.beginPath();
  c.moveTo(cx - BRIDGE.half * u, h);
  c.quadraticCurveTo(cx - BRIDGE.half * u * 0.45, top + (h - top) * 0.1, cx, top);
  c.quadraticCurveTo(cx + BRIDGE.half * u * 0.45, top + (h - top) * 0.1, cx + BRIDGE.half * u, h);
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
 * however far, the squirrel to go after ringed brightest with where it is running to, and her people and the bottom
 * pointed at from the edge when they are not in sight. What she hears comes in as waves from its bearing, and the
 * scent of someone under the snow warms her view, lies out across the snow as a plume once it has a bearing, and
 * says "dig" when she is right over them.
 */
export function drawDogEyes(c: CanvasRenderingContext2D, f: LensFrame, all: readonly SenseMark[], fade: number): void {
  taken.length = 0;
  const { width: w, height: h } = f;
  const size = Math.round(12 * f.scale);
  const scent = all.find((m) => m.kind === 'scent');
  // A scent of someone under the snow warms the edges of her view, the stronger the warmer, before anything else.
  if (scent) drawWarmth(c, f, scent, fade);
  const marks = all.filter((m) => m.kind === 'squirrel' || m.kind === 'victim');
  const guides = all.filter((m) => m.kind === 'lead' || m.kind === 'tomas' || m.kind === 'bottom');
  // The one to go after is drawn last, over the rest.
  const best = marks.find((m) => m.best);
  for (const m of marks) if (m !== best) drawScented(c, f, m, fade, size);
  if (best) drawScented(c, f, best, fade, size);
  if (scent) drawPlume(c, f, scent, fade, size);
  const sound = all.find((m) => m.kind === 'sound');
  if (sound) drawHeard(c, f, sound, fade, size);
  c.globalAlpha = 1;
  drawGuides(c, f, guides, fade, 0.42);
  drawNose(c, w, h, f.time, f.reduced);
}

/** A squirrel or someone in the snow: ringed where her nose has them, or pointed at from the edge when out of sight. */
function drawScented(c: CanvasRenderingContext2D, f: LensFrame, m: SenseMark, fade: number, size: number): void {
  const { width: w, height: h } = f;
  const colour = SENSE_COLOUR[m.kind];
  const p = f.project(m.x, m.y, m.over);
  c.strokeStyle = colour;
  c.fillStyle = colour;
  const sniff = f.reduced ? 1 : 0.75 + 0.25 * Math.sin(f.time * 5 + m.far * 0.01);
  if (p.visible && p.depth > 0) {
    const near = clamp(1 - m.far / 900, 0.3, 1);
    c.globalAlpha = fade * (m.treed ? 0.45 : m.best ? 1 : 0.6 + 0.4 * near) * sniff;
    // Her nose has it: a scent ring where it is, a smaller one inside for one still on the move.
    const r = (7 + 9 * near) * f.scale;
    c.lineWidth = (m.best ? 3 : 2) * f.scale;
    c.beginPath();
    c.arc(p.x, p.y, r, 0, Math.PI * 2);
    c.stroke();
    if (!m.treed) {
      c.beginPath();
      c.arc(p.x, p.y, r * 0.35, 0, Math.PI * 2);
      c.fill();
    }
    if (m.best) {
      // The one to go after: a second ring breathing out from the first, and where it is running to.
      const k = f.reduced ? 0.5 : (f.time * 0.9) % 1;
      c.globalAlpha = fade * (1 - k) * 0.8;
      c.lineWidth = 1.5 * f.scale;
      c.beginPath();
      c.arc(p.x, p.y, r * (1.25 + 0.7 * k), 0, Math.PI * 2);
      c.stroke();
      if (m.run) drawRun(c, f, p, m.run, colour, fade);
    }
    if (m.kind === 'victim' || m.best || m.far < 260) label(c, `${m.label} · ${senseMetres(m.far)}`, p.x, p.y - r - 3 * f.scale, colour, size);
    return;
  }
  // Out of sight: the one to go after is always pointed at, however far; another squirrel only while it is near enough.
  if (m.kind === 'squirrel' && !m.best && (m.treed || m.far > 420)) return;
  const e = edgePointer(p, w, h, 0.36);
  c.globalAlpha = fade * (m.best ? 0.95 : 0.85);
  chevron(c, e.x, e.y, e.angle, (m.best ? 11 : 9) * f.scale);
  if (m.kind === 'victim' || m.best) label(c, `${m.label} · ${senseMetres(m.far)}`, e.x - Math.cos(e.angle) * 18 * f.scale, e.y - Math.sin(e.angle) * 14 * f.scale, colour, size);
}

/** A running squirrel's line: dashes from it to where it is making for, and a small tree there if it is the foot of one. */
function drawRun(c: CanvasRenderingContext2D, f: LensFrame, from: Projected, to: { x: number; y: number }, colour: string, fade: number): void {
  const q = f.project(to.x, to.y, 0);
  if (q.depth <= 0) return;
  c.save();
  c.globalAlpha = fade * 0.7;
  c.strokeStyle = colour;
  c.lineWidth = 1.5 * f.scale;
  c.setLineDash([5 * f.scale, 5 * f.scale]);
  c.lineDashOffset = f.reduced ? 0 : -f.time * 20 * f.scale;
  c.beginPath();
  c.moveTo(from.x, from.y);
  c.lineTo(q.x, q.y);
  c.stroke();
  c.setLineDash([]);
  const s = 6 * f.scale;
  c.beginPath();
  c.moveTo(q.x, q.y - s * 1.6);
  c.lineTo(q.x + s, q.y);
  c.lineTo(q.x - s, q.y);
  c.closePath();
  c.stroke();
  c.restore();
}

/**
 * What she hears: waves coming in from its bearing. In sight, they ripple out from that way on the snow; out of
 * sight, from the edge of her view. Only the bearing is known, so they are drawn out along it, never on the place.
 */
function drawHeard(c: CanvasRenderingContext2D, f: LensFrame, m: SenseMark, fade: number, size: number): void {
  const { width: w, height: h } = f;
  const colour = SENSE_COLOUR.sound;
  const p = f.project(m.x, m.y, m.over);
  const inSight = p.visible && p.depth > 0;
  const e = inSight ? { x: p.x, y: p.y, angle: Math.atan2(p.y - h * 0.9, p.x - w / 2) } : edgePointer(p, w, h, 0.4);
  const loud = m.strength ?? 0.5;
  c.save();
  c.strokeStyle = colour;
  c.lineWidth = 2 * f.scale;
  // Three arcs facing her, moving in toward her one after another.
  for (let i = 0; i < 3; i++) {
    const k = f.reduced ? i / 3 : (f.time * 1.3 + i / 3) % 1;
    const r = (10 + 22 * (1 - k)) * f.scale;
    c.globalAlpha = fade * (0.35 + 0.6 * loud) * Math.sin(k * Math.PI);
    c.beginPath();
    c.arc(e.x + Math.cos(e.angle) * 26 * f.scale, e.y + Math.sin(e.angle) * 26 * f.scale, r, e.angle + Math.PI - 0.7, e.angle + Math.PI + 0.7);
    c.stroke();
  }
  c.globalAlpha = fade * 0.9;
  label(c, m.label, e.x - Math.cos(e.angle) * 14 * f.scale, e.y - Math.sin(e.angle) * 10 * f.scale, colour, size);
  c.restore();
}

/** The edges of her view warming with the scent of someone under the snow: faint, a blush; strong, a glow. */
function drawWarmth(c: CanvasRenderingContext2D, f: LensFrame, m: SenseMark, fade: number): void {
  const { width: w, height: h } = f;
  const strength = m.strength ?? 0;
  const beat = f.reduced ? 1 : 0.85 + 0.15 * Math.sin(f.time * (m.dig ? 9 : 3));
  const g = c.createRadialGradient(w / 2, h / 2, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.7);
  g.addColorStop(0, 'rgba(255,120,170,0)');
  g.addColorStop(1, `rgba(255,120,170,${(0.32 * strength * beat * fade).toFixed(3)})`);
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
}

/**
 * The scent itself, once it is strong enough to have a bearing: a drifting plume of it lying out across the snow
 * that way, and the words for it; right over them, a ring at her feet and "dig".
 */
function drawPlume(c: CanvasRenderingContext2D, f: LensFrame, m: SenseMark, fade: number, size: number): void {
  const { width: w, height: h } = f;
  const colour = SENSE_COLOUR.scent;
  const strength = m.strength ?? 0;
  c.save();
  c.fillStyle = colour;
  c.strokeStyle = colour;
  if (m.dig) {
    const k = f.reduced ? 0.5 : (f.time * 1.6) % 1;
    c.globalAlpha = fade * (1 - k);
    c.lineWidth = 3 * f.scale;
    c.beginPath();
    c.ellipse(w / 2, h * 0.86, (40 + 60 * k) * f.scale, (12 + 18 * k) * f.scale, 0, 0, Math.PI * 2);
    c.stroke();
    c.globalAlpha = fade;
    label(c, m.label, w / 2, h * 0.72, colour, Math.round(size * 1.4));
    c.restore();
    return;
  }
  if (m.run) {
    // From near her out along the bearing, the plume wavering as the air moves it.
    const bx = m.run.x, by = m.run.y;
    const at = { x: m.x - bx * m.far, y: m.y - by * m.far };
    let shown: Projected | null = null;
    for (let i = 0; i < 9; i++) {
      const d = 24 + i * (m.far / 8);
      const sway = (f.reduced ? 0 : Math.sin(f.time * 2.2 - i * 0.8)) * (4 + i * 2.4);
      const q = f.project(at.x + bx * d - by * sway, at.y + by * d + bx * sway, 2);
      if (!q.visible || q.depth <= 0) continue;
      c.globalAlpha = fade * (0.25 + 0.6 * strength) * (1 - i / 11);
      c.beginPath();
      c.arc(q.x, q.y, (3 + 5 * strength) * f.scale * (1 - i / 14), 0, Math.PI * 2);
      c.fill();
      shown = q;
    }
    const end = f.project(m.x, m.y, 0);
    if (shown && end.visible && end.depth > 0) {
      c.globalAlpha = fade;
      label(c, m.label, end.x, end.y - 12 * f.scale, colour, size);
    } else {
      // Behind her or off to one side: the bearing pointed at from the edge of her view.
      const e = edgePointer(end, w, h, 0.34);
      c.globalAlpha = fade * 0.9;
      chevron(c, e.x, e.y, e.angle, 10 * f.scale);
      label(c, m.label, e.x - Math.cos(e.angle) * 18 * f.scale, e.y - Math.sin(e.angle) * 14 * f.scale, colour, size);
    }
  } else {
    // Only there, no bearing yet: said low on her view, over her nose.
    c.globalAlpha = fade * (0.5 + 0.5 * strength);
    label(c, m.label, w / 2, h * 0.76, colour, size);
  }
  c.restore();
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
