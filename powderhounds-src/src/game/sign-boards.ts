// What is written on the posted trail signs, and where each board's writing goes.
//
// Two pictures are painted from the signposts in sim/wayfinding.ts. One is a sheet of board faces for the follow
// cameras: each face is laid on the solid board that points down its trail, so the writing turns with the board
// and reads from either side. The other is a small standing sign for the field view, its fingers pointing the
// way each trail runs on the map. The layout is plain numbers; only the painting needs a canvas.

import type { Vec } from '../sim/geometry';
import { smoothstep } from '../sim/geometry';
import type { EdgeKind } from '../sim/resort';
import type { RouteClosure, SignBlade, Signpost } from '../sim/wayfinding';
import { SIGN, distanceText, signposts } from '../sim/wayfinding';
import { bladeFrame } from './terrain3d/signposts';

type Ctx = CanvasRenderingContext2D;
const FONT = '"Trebuchet MS", "Segoe UI", system-ui, sans-serif';
const INK = '#0f1a2c';
const PAPER = '#f6f9ff';
const DANGER = '#e5484d';
const AMBER = '#ffb02e';

/** Board and lettering colours by the kind of trail: the same language as the lines on the Operations Map. */
export const BLADE_STYLE: Record<EdgeKind, { board: string; text: string; rim: string }> = {
  groomed: { board: '#eef3fa', text: INK, rim: '#1c3560' },
  'cat-track': { board: '#f5a733', text: INK, rim: INK },
  traverse: { board: '#294d8f', text: PAPER, rim: INK },
  trail: { board: '#247a4f', text: PAPER, rim: INK },
};

/** A double black's board: black, as the diamonds are. */
const RATED_STYLE = { board: '#141a26', text: PAPER, rim: '#c9d3e6' } as const;

/** The colours one board is painted in: a rated run's own, or its kind of trail's. */
export function bladeStyle(blade: Pick<SignBlade, 'kind' | 'rating'>): { board: string; text: string; rim: string } {
  return blade.rating ? RATED_STYLE : BLADE_STYLE[blade.kind];
}

/** What a board says: where the trail leads, and under it the trail's name, how far, and who it is not for. */
export function boardText(blade: SignBlade): { title: string; sub: string } {
  // Keep the Lodge's uphill landmark on the patrol blade; the footpath has its own Aid Station blade.
  const to = (blade.edgeId === 'homeward-base' && blade.next.node === 'homeward-low'
    ? blade.to.find(({ node }) => node === 'cache')
    : undefined) ?? blade.to[0];
  const note = blade.rating === 'double-black' ? ' · DOUBLE BLACK' : blade.kind === 'trail' ? ' · SKI TRAIL' : blade.snowcat ? '' : ' · NO SNOWCAT';
  if (blade.edgeId === 'aid-station-y' && to.node === 'aid') return { title: 'BASE AID STATION', sub: `GROOMED EVAC · ${distanceText(to.distance)}` };
  return { title: to.name.toUpperCase(), sub: `${blade.trail.toUpperCase()} · ${distanceText(to.distance)}${note}` };
}

// ---------------------------------------------------------------------------
// The board faces, for the follow cameras
// ---------------------------------------------------------------------------

/** Which of the follow camera's pictures the board faces are. Clear of the scene's own sheets. */
export const SIGN_SHEET = 7;
/** Sheet pixels to a world unit, on the faces read from close by. */
const PX = 4.5;
const CELL = { w: Math.round((SIGN.blade.length + SIGN.blade.tail) * PX), h: Math.round(SIGN.blade.height * PX), gutter: 2, columns: 5 } as const;
/**
 * Every face is painted three times. Close by it is the whole board: where the trail leads and, under it, the
 * trail's name and how far. From a snowcat's seat down the road a board is a few pixels tall, where small writing
 * breaks up into dots, so the two further faces say only where the trail leads, in letters as tall as the board
 * allows, and each is painted at about the size it is seen: half the pixels, then a quarter.
 */
export const BOARD_LEVELS = 3;
export type BoardLevel = 0 | 1 | 2;
/**
 * Pixels on the screen to a world unit of board under which the next face down is the one shown: under the first,
 * the small line of a board could not be read anyway; under the second, the further face is nearer its own size.
 */
export const BOARD_DETAIL = [2.6, 1.3] as const;

/** Which face a board is shown with when a world unit of it covers `pixels` on the screen. */
export function boardLevel(pixels: number): BoardLevel {
  return pixels >= BOARD_DETAIL[0] ? 0 : pixels >= BOARD_DETAIL[1] ? 1 : 2;
}
/** The placard hung on a board whose trail is shut, as a share of the board. */
const PLACARD = { from: 0.2, to: 0.8, drop: 0.14 } as const;

export interface BoardCell {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface BoardSheet {
  width: number;
  height: number;
  cells: Map<string, BoardCell>;
}

/** A face is painted twice: `R` for the side from which the board points right, `L` for the other. */
export type BoardSide = 'L' | 'R';
export const boardKey = (post: string, edge: string, side: BoardSide, level: BoardLevel = 0): string => levelKey(`${post}/${edge}/${side}`, level);
/** The same face, further off. */
export const levelKey = (key: string, level: BoardLevel): string => (level === 0 ? key : `${key}@${level}`);

export function boardSheet(posts: readonly Signpost[] = signposts()): BoardSheet {
  const cells = new Map<string, BoardCell>();
  const keys: string[] = [];
  for (const post of posts) for (const blade of post.blades) keys.push(boardKey(post.id, blade.edgeId, 'R'), boardKey(post.id, blade.edgeId, 'L'));
  keys.push('closed', 'route/R', 'route/L');
  // The close faces in rows, then the further ones under them: half the size and twice as many to a row each time.
  let top = CELL.gutter;
  let width = 0;
  for (let level = 0; level < BOARD_LEVELS; level++) {
    const columns = CELL.columns << level;
    const w = Math.round(CELL.w / (1 << level));
    const h = Math.round(CELL.h / (1 << level));
    width = Math.max(width, CELL.gutter + columns * (w + CELL.gutter));
    keys.forEach((key, i) => {
      cells.set(levelKey(key, level as BoardLevel), {
        x: CELL.gutter + (i % columns) * (w + CELL.gutter),
        y: top + Math.floor(i / columns) * (h + CELL.gutter),
        w,
        h,
      });
    });
    top += Math.ceil(keys.length / columns) * (h + CELL.gutter);
  }
  return { width, height: top, cells };
}

/** The outline every face shares with the solid board under it: a rectangle that comes to a point. */
function boardOutline(c: Ctx, w: number, h: number, inset: number): void {
  const tip = SIGN.blade.tip * PX;
  c.beginPath();
  c.moveTo(inset, inset);
  c.lineTo(w - tip - inset * 0.4, inset);
  c.lineTo(w - inset * 1.4, h / 2);
  c.lineTo(w - tip - inset * 0.4, h - inset);
  c.lineTo(inset, h - inset);
  c.closePath();
}

/** Letter heights on a face seen from far off, as shares of the board, and how much narrower one line may be drawn. */
const FAR_TITLE = { one: 0.6, two: 0.46, squeeze: 1.45 } as const;

/** A name on two lines, broken at the space that leaves them nearest the same length. Null for a single word. */
export function titleLines(title: string): [string, string] | null {
  let best: [string, string] | null = null;
  for (let i = title.indexOf(' '); i >= 0; i = title.indexOf(' ', i + 1)) {
    const pair: [string, string] = [title.slice(0, i), title.slice(i + 1)];
    if (!best || Math.max(pair[0].length, pair[1].length) < Math.max(best[0].length, best[1].length)) best = pair;
  }
  return best;
}

/** Paints one face into its cell, in the close face's own pixels whatever size the cell is. `far` leaves the small line out. */
function paintBoard(c: Ctx, cell: BoardCell, blade: SignBlade, side: BoardSide, far: boolean): void {
  const w: number = CELL.w;
  const h: number = CELL.h;
  const style = bladeStyle(blade);
  const text = boardText(blade);
  const tip = SIGN.blade.tip * PX;
  // Lettering starts clear of the post, which stands through the board near its tail.
  const post = (SIGN.blade.tail + SIGN.post / 2 + 2.5) * PX;
  c.save();
  c.translate(cell.x, cell.y);
  c.scale(cell.w / w, cell.h / h);
  c.save();
  if (side === 'L') {
    c.translate(w, 0);
    c.scale(-1, 1);
  }
  boardOutline(c, w, h, 1);
  c.fillStyle = style.board;
  c.fill();
  boardOutline(c, w, h, far ? 4 : 3);
  c.lineWidth = far ? 6 : 4;
  c.lineJoin = 'round';
  c.strokeStyle = style.rim;
  c.stroke();
  // The way to go, at the pointed end.
  c.beginPath();
  c.moveTo(w - tip - 26, h * 0.26);
  c.lineTo(w - tip + 2, h / 2);
  c.lineTo(w - tip - 26, h * 0.74);
  c.lineWidth = far ? 11 : 9;
  c.lineCap = 'round';
  c.strokeStyle = style.text;
  c.stroke();
  c.restore();

  const from = side === 'R' ? post : tip + 44;
  const to = side === 'R' ? w - tip - 44 : w - post;
  c.fillStyle = style.text;
  c.textBaseline = 'middle';
  c.textAlign = side === 'R' ? 'left' : 'right';
  const at = side === 'R' ? from : to;
  if (far) {
    // Tall letters are what reads from the road. A name too long for one line of them goes on two, not narrower.
    const room = to - from;
    c.font = `800 ${Math.round(h * FAR_TITLE.one)}px ${FONT}`;
    const lines = c.measureText(text.title).width <= room * FAR_TITLE.squeeze ? null : titleLines(text.title);
    if (!lines) c.fillText(text.title, at, h * 0.53, room);
    else {
      c.font = `800 ${Math.round(h * FAR_TITLE.two)}px ${FONT}`;
      c.fillText(lines[0], at, h * 0.3, room);
      c.fillText(lines[1], at, h * 0.73, room);
    }
  } else {
    c.font = `800 ${Math.round(h * 0.42)}px ${FONT}`;
    c.fillText(text.title, at, h * 0.36, to - from);
    c.font = `700 ${Math.round(h * 0.24)}px ${FONT}`;
    c.fillText(text.sub, at, h * 0.74, to - from);
  }
  c.restore();
}

/** Paints every face. Browser only. */
export function paintBoardSheet(canvas: HTMLCanvasElement, sheet: BoardSheet, posts: readonly Signpost[] = signposts()): void {
  canvas.width = sheet.width;
  canvas.height = sheet.height;
  const c = canvas.getContext('2d') as Ctx;
  c.clearRect(0, 0, sheet.width, sheet.height);
  const w: number = CELL.w;
  const h: number = CELL.h;
  for (let n = 0; n < BOARD_LEVELS; n++) {
    const level = n as BoardLevel;
    const far = level > 0;
    for (const post of posts) {
      for (const blade of post.blades) {
        for (const side of ['R', 'L'] as const) paintBoard(c, sheet.cells.get(boardKey(post.id, blade.edgeId, side, level)) as BoardCell, blade, side, far);
      }
    }
    // CLOSED, hung across a board whose trail is shut.
    const closed = sheet.cells.get(levelKey('closed', level)) as BoardCell;
    c.save();
    c.translate(closed.x, closed.y);
    c.scale(closed.w / w, closed.h / h);
    c.beginPath();
    c.roundRect(3, 3, w - 6, h - 6, 10);
    c.fillStyle = DANGER;
    c.fill();
    c.lineWidth = far ? 7 : 5;
    c.strokeStyle = PAPER;
    c.stroke();
    c.fillStyle = PAPER;
    c.textAlign = 'center';
    c.textBaseline = 'middle';
    c.font = `900 ${Math.round(h * (far ? 0.68 : 0.6))}px ${FONT}`;
    c.fillText('CLOSED', w / 2, h / 2 + 2, w - 40);
    c.restore();
    // The board to follow: an amber band round its edge, heavier where it is seen from further off.
    for (const side of ['R', 'L'] as const) {
      const cell = sheet.cells.get(levelKey(`route/${side}`, level)) as BoardCell;
      c.save();
      c.translate(cell.x, cell.y);
      c.scale(cell.w / w, cell.h / h);
      if (side === 'L') {
        c.translate(w, 0);
        c.scale(-1, 1);
      }
      boardOutline(c, w, h, far ? 7 : 5);
      c.lineWidth = far ? 13 : 9;
      c.lineJoin = 'round';
      c.strokeStyle = AMBER;
      c.stroke();
      c.restore();
    }
  }
}

/** The follow camera's sprite list, as far as the boards need it. */
export interface BoardList {
  patch(sheet: number, corners: ArrayLike<number>, at: number, u0: number, v0: number, u1: number, v1: number, tint: number, alpha: number): void;
}

export interface BoardView {
  /** The camera, in world units: east, south, height. */
  eye: ArrayLike<number>;
  /** Whoever the camera follows. */
  at: Vec;
  ground: (x: number, y: number) => number;
  closures: readonly RouteClosure[];
  /** The board the driver is to follow, when the game is marking the way. */
  route: { signpost: string; edgeId: string } | null;
  time: number;
  /** Reduced motion: the marked board holds steady. */
  still: boolean;
  /**
   * Pixels of the drawing surface a world unit covers one unit from the lens. With it, a board seen small is given
   * the face painted for that size. Left out, every board has its close face.
   */
  density?: number;
}

/** Faces are laid on boards this close to whoever the camera follows, and fade out toward the far end of it. */
export const BOARD_RANGE = { near: 760, far: 1150 } as const;
const FACE_OFFSET = SIGN.blade.thick / 2 + 0.35;

/**
 * Lays this frame's faces on the boards near the camera: the writing on the side of each board that faces the
 * lens, a CLOSED placard over a board whose trail is shut, and a band round the board to follow. Returns how many
 * quads went into the list.
 */
export function emitBoards(list: BoardList, sheet: BoardSheet, view: BoardView, posts: readonly Signpost[] = signposts()): number {
  const corners = new Float32Array(12);
  let count = 0;
  const quad = (key: string, f: ReturnType<typeof bladeFrame>, facing: 1 | -1, from: number, to: number, lo: number, hi: number, out: number, alpha: number): void => {
    const cell = sheet.cells.get(key);
    if (!cell) return;
    const ox = f.across[0] * out * facing;
    const oy = f.across[1] * out * facing;
    const along = (t: number): [number, number] => [f.tail[0] + (f.tip[0] - f.tail[0]) * t + ox, f.tail[1] + (f.tip[1] - f.tail[1]) * t + oy];
    // Seen from the side the board points right from, its tail is on the left; from the other side, its tip is.
    const left = along(facing > 0 ? from : to);
    const right = along(facing > 0 ? to : from);
    corners.set([left[0], left[1], hi, right[0], right[1], hi, right[0], right[1], lo, left[0], left[1], lo]);
    list.patch(SIGN_SHEET, corners, 0, cell.x / sheet.width, cell.y / sheet.height, (cell.x + cell.w) / sheet.width, (cell.y + cell.h) / sheet.height, 0xffffff, alpha);
    count++;
  };
  for (const post of posts) {
    const dx = post.pos.x - view.at.x;
    const dy = post.pos.y - view.at.y;
    const far = Math.hypot(dx, dy);
    if (far > BOARD_RANGE.far) continue;
    const alpha = 1 - smoothstep(BOARD_RANGE.near, BOARD_RANGE.far, far);
    const ground = view.ground(post.pos.x, post.pos.y);
    for (const blade of post.blades) {
      const f = bladeFrame(post, blade, ground);
      const mx = (f.tail[0] + f.tip[0]) / 2;
      const my = (f.tail[1] + f.tip[1]) / 2;
      const facing = (view.eye[0] - mx) * f.across[0] + (view.eye[1] - my) * f.across[1] >= 0 ? 1 : -1;
      const side: BoardSide = facing > 0 ? 'R' : 'L';
      const level = view.density === undefined ? 0 : boardLevel(view.density / Math.max(1, Math.hypot(view.eye[0] - mx, view.eye[1] - my, view.eye[2] - (f.lo + f.hi) / 2)));
      quad(boardKey(post.id, blade.edgeId, side, level), f, facing, 0, 1, f.lo, f.hi, FACE_OFFSET, alpha);
      if (view.closures.some((c) => c.edgeId === blade.edgeId)) {
        const drop = (f.hi - f.lo) * PLACARD.drop;
        quad(levelKey('closed', level), f, facing, PLACARD.from, PLACARD.to, f.lo + drop, f.hi - drop, FACE_OFFSET + 0.5, alpha);
      } else if (view.route && view.route.signpost === post.id && view.route.edgeId === blade.edgeId) {
        const pulse = view.still ? 1 : 0.62 + 0.38 * Math.sin(view.time * 4.2);
        quad(levelKey(`route/${side}`, level), f, facing, 0, 1, f.lo, f.hi, FACE_OFFSET + 0.5, alpha * pulse);
      }
    }
  }
  return count;
}

// ---------------------------------------------------------------------------
// The standing sign, for the field view
// ---------------------------------------------------------------------------

/** The field view's sign, in world units from the foot of its post. Smaller than the solid one: it is seen from above. */
export const FIELD_SIGN = { post: 4, foot: 30, tier: 9, thick: 10, tip: 7, tail: 4, font: 7.4, pad: 8, min: 40, max: 86, glyph: 4.5 } as const;

export interface FieldFinger {
  blade: SignBlade;
  /** Where the finger leaves the post, from the foot of it: +y is down the screen. */
  root: Vec;
  /** Map direction it points, as an angle: 0 east, +pi/2 south. */
  angle: number;
  length: number;
  label: string;
  /** Where a CLOSED tag sits on it, from the foot of the post. */
  tag: Vec;
}

export interface FieldSign {
  post: Signpost;
  /** The picture's size and where the foot of the post is in it, all in world units. */
  w: number;
  h: number;
  foot: Vec;
  fingers: FieldFinger[];
}

export function fieldSign(post: Signpost): FieldSign {
  const count = post.blades.length;
  const fingers: FieldFinger[] = post.blades.map((blade) => {
    const label = blade.to[0].name.toUpperCase();
    const length = Math.max(FIELD_SIGN.min, Math.min(FIELD_SIGN.max, label.length * FIELD_SIGN.glyph + 2 * FIELD_SIGN.pad + FIELD_SIGN.tip));
    const root = { x: 0, y: -(FIELD_SIGN.foot + (count - 1 - blade.tier) * FIELD_SIGN.tier) };
    return {
      blade,
      root,
      angle: Math.atan2(blade.dir.y, blade.dir.x),
      length,
      label,
      tag: { x: root.x + blade.dir.x * length * 0.5, y: root.y + blade.dir.y * length * 0.5 },
    };
  });
  let minX: number = -FIELD_SIGN.post;
  let maxX: number = FIELD_SIGN.post;
  let minY = -(FIELD_SIGN.foot + count * FIELD_SIGN.tier + 4);
  let maxY = 4;
  for (const f of fingers) {
    for (const end of [-FIELD_SIGN.tail, f.length]) {
      const x = f.root.x + f.blade.dir.x * end;
      const y = f.root.y + f.blade.dir.y * end;
      minX = Math.min(minX, x - FIELD_SIGN.thick);
      maxX = Math.max(maxX, x + FIELD_SIGN.thick);
      minY = Math.min(minY, y - FIELD_SIGN.thick);
      maxY = Math.max(maxY, y + FIELD_SIGN.thick);
    }
  }
  return { post, w: Math.ceil(maxX - minX), h: Math.ceil(maxY - minY), foot: { x: -minX, y: -minY }, fingers };
}

/** The tag shown across a finger whose trail is shut, in world units. */
export const FIELD_TAG = { w: 40, h: 12 } as const;

/** Paints one standing sign with its foot at the context's origin, one world unit to a context unit. Browser only. */
export function paintFieldSign(c: Ctx, sign: FieldSign): void {
  const count = sign.post.blades.length;
  const top = FIELD_SIGN.foot + count * FIELD_SIGN.tier + 2;
  // Its patch of snow, then the post.
  c.fillStyle = 'rgba(40, 62, 104, 0.28)';
  c.beginPath();
  c.ellipse(0, 1, 9, 3.2, 0, 0, Math.PI * 2);
  c.fill();
  c.fillStyle = '#4a2e21';
  c.strokeStyle = INK;
  c.lineWidth = 1.4;
  c.beginPath();
  c.roundRect(-FIELD_SIGN.post / 2, -top, FIELD_SIGN.post, top, 1);
  c.fill();
  c.stroke();
  c.fillStyle = PAPER;
  c.beginPath();
  c.roundRect(-FIELD_SIGN.post / 2 - 1.2, -top - 2, FIELD_SIGN.post + 2.4, 3.6, 1.6);
  c.fill();
  c.stroke();
  // Lowest finger first, so the top board lies over the ones under it.
  for (const f of [...sign.fingers].sort((a, b) => b.blade.tier - a.blade.tier)) {
    const style = bladeStyle(f.blade);
    const half = FIELD_SIGN.thick / 2;
    c.save();
    c.translate(f.root.x, f.root.y);
    c.rotate(f.angle);
    c.beginPath();
    c.moveTo(-FIELD_SIGN.tail, -half);
    c.lineTo(f.length - FIELD_SIGN.tip, -half);
    c.lineTo(f.length, 0);
    c.lineTo(f.length - FIELD_SIGN.tip, half);
    c.lineTo(-FIELD_SIGN.tail, half);
    c.closePath();
    c.fillStyle = style.board;
    c.fill();
    c.lineWidth = 1.5;
    c.lineJoin = 'round';
    c.strokeStyle = INK;
    c.stroke();
    // Lettering reads left to right whichever way the finger points.
    const flipped = f.blade.dir.x < 0;
    if (flipped) c.rotate(Math.PI);
    c.fillStyle = style.text;
    c.font = `800 ${FIELD_SIGN.font}px ${FONT}`;
    c.textBaseline = 'middle';
    c.textAlign = 'center';
    const from = FIELD_SIGN.post / 2 + 2;
    const to = f.length - FIELD_SIGN.tip;
    const mid = (from + to) / 2;
    c.fillText(f.label, flipped ? -mid : mid, 0.4, to - from - 2);
    c.restore();
  }
}

/** Paints the CLOSED tag in a box `FIELD_TAG` in size at the context's origin. Browser only. */
export function paintFieldTag(c: Ctx): void {
  c.beginPath();
  c.roundRect(0.8, 0.8, FIELD_TAG.w - 1.6, FIELD_TAG.h - 1.6, 2.4);
  c.fillStyle = DANGER;
  c.fill();
  c.lineWidth = 1.3;
  c.strokeStyle = PAPER;
  c.stroke();
  c.fillStyle = PAPER;
  c.font = `900 8px ${FONT}`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('CLOSED', FIELD_TAG.w / 2, FIELD_TAG.h / 2 + 0.4, FIELD_TAG.w - 6);
}
