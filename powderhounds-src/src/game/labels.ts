// Places map labels in screen pixels so they do not sit on each other.
//
// Labels are taken in priority order. Each one tries the spots next to the
// thing it names, then spots a little further out joined by a short leader
// line. A label that still cannot fit is hidden, unless it is required, in
// which case it takes the least bad spot. Pure geometry: no Phaser, no DOM.

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface Point {
  x: number;
  y: number;
}

export type Side = 'below' | 'above' | 'right' | 'left' | 'center';

export interface LabelSpec {
  id: string;
  /** Screen position of the thing being named. */
  anchor: Point;
  w: number;
  h: number;
  /** Lower numbers are placed first and win conflicts. */
  priority: number;
  /** Always placed, in the least bad position. Other labels are hidden when nothing fits. */
  required?: boolean;
  /** The room the thing itself takes around its anchor. The label goes outside it and other labels keep off it. */
  clear?: { up: number; down: number; side: number };
  /** Spots to try next to the anchor, best first. */
  sides?: readonly Side[];
  /** May stand off from its anchor on a leader line when nothing closer fits. */
  leader?: boolean;
  /** Other points that name the same thing equally well, such as a second spot inside a zone. */
  alternates?: readonly Point[];
  /** Slide to stay inside the bounds instead of being cut by the edge. */
  slide?: boolean;
}

export interface PlacedLabel extends Rect {
  id: string;
  /** Which candidate was chosen. Feed it back as `previous` to keep the layout steady between frames. */
  slot: number;
  leader: { from: Point; to: Point } | null;
  /** Overlap in square pixels that could not be avoided. Zero for a clean placement. */
  overlap: number;
}

export interface LayoutOptions {
  bounds: Rect;
  /** Things on the map that labels should keep off: flags, pins, the player marker. */
  obstacles?: readonly Rect[];
  previous?: ReadonlyMap<string, number>;
  /** Clear space kept between labels. */
  gap?: number;
  /** Extra space a label needs before it moves to a better spot, so it does not flicker between two. */
  hysteresis?: number;
}

interface Candidate extends Rect {
  slot: number;
  leader: { from: Point; to: Point } | null;
}

const DEFAULT_SIDES: readonly Side[] = ['below', 'right', 'left', 'above'];
const NO_CLEAR = { up: 0, down: 0, side: 0 };
const SLOTS_PER_ANCHOR = 32;

function overlapArea(a: Rect, b: Rect, gap: number): number {
  const w = Math.min(a.x + a.w, b.x + b.w + gap) - Math.max(a.x, b.x - gap);
  const h = Math.min(a.y + a.h, b.y + b.h + gap) - Math.max(a.y, b.y - gap);
  return w > 0 && h > 0 ? w * h : 0;
}

function outsideArea(r: Rect, bounds: Rect): number {
  const w = Math.max(0, Math.min(r.x + r.w, bounds.x + bounds.w) - Math.max(r.x, bounds.x));
  const h = Math.max(0, Math.min(r.y + r.h, bounds.y + bounds.h) - Math.max(r.y, bounds.y));
  const outside = r.w * r.h - w * h;
  return outside > 1e-6 ? outside : 0;
}

function nearestPoint(r: Rect, p: Point): Point {
  return { x: Math.min(r.x + r.w, Math.max(r.x, p.x)), y: Math.min(r.y + r.h, Math.max(r.y, p.y)) };
}

function candidates(spec: LabelSpec, bounds: Rect): Candidate[] {
  const out: Candidate[] = [];
  const clear = spec.clear ?? NO_CLEAR;
  const anchors = [spec.anchor, ...(spec.alternates ?? [])];
  anchors.forEach((a, index) => {
    let slot = index * SLOTS_PER_ANCHOR;
    const add = (x: number, y: number, leader: boolean): void => {
      const rect: Candidate = { x, y, w: spec.w, h: spec.h, slot: slot++, leader: null };
      if (spec.slide) {
        if (bounds.w >= rect.w) rect.x = Math.min(bounds.x + bounds.w - rect.w, Math.max(bounds.x, rect.x));
        if (bounds.h >= rect.h) rect.y = Math.min(bounds.y + bounds.h - rect.h, Math.max(bounds.y, rect.y));
      }
      if (leader) rect.leader = { from: { x: a.x, y: a.y }, to: nearestPoint(rect, a) };
      out.push(rect);
    };
    for (const side of spec.sides ?? DEFAULT_SIDES) {
      if (side === 'below') add(a.x - spec.w / 2, a.y + clear.down + 2, false);
      else if (side === 'above') add(a.x - spec.w / 2, a.y - clear.up - 2 - spec.h, false);
      else if (side === 'right') add(a.x + clear.side + 4, a.y - (clear.up - clear.down) / 2 - spec.h / 2, false);
      else if (side === 'left') add(a.x - clear.side - 4 - spec.w, a.y - (clear.up - clear.down) / 2 - spec.h / 2, false);
      else add(a.x - spec.w / 2, a.y - spec.h / 2, false);
    }
    if (!spec.leader) return;
    for (const reach of [16, 32, 50]) {
      const dx = clear.side + reach;
      const below = a.y + clear.down + reach;
      const above = a.y - clear.up - reach - spec.h;
      add(a.x + dx * 0.7, below, true);
      add(a.x - dx * 0.7 - spec.w, below, true);
      add(a.x + dx, a.y - spec.h / 2, true);
      add(a.x - dx - spec.w, a.y - spec.h / 2, true);
      add(a.x + dx * 0.7, above, true);
      add(a.x - dx * 0.7 - spec.w, above, true);
      add(a.x - spec.w / 2, below, true);
      add(a.x - spec.w / 2, above, true);
    }
  });
  return out;
}

/** The space a spec's own marker takes, which other labels should not cover. */
function markerRect(spec: LabelSpec): Rect | null {
  const c = spec.clear;
  if (!c || (c.side <= 0 && c.up <= 0 && c.down <= 0)) return null;
  return { x: spec.anchor.x - c.side, y: spec.anchor.y - c.up, w: c.side * 2, h: c.up + c.down };
}

export function layoutLabels(specs: readonly LabelSpec[], options: LayoutOptions): Map<string, PlacedLabel> {
  const gap = options.gap ?? 3;
  const hysteresis = options.hysteresis ?? 4;
  const order = specs.map((spec, index) => ({ spec, index })).sort((a, b) => a.spec.priority - b.spec.priority || a.index - b.index);
  const markers = specs.map((spec) => ({ id: spec.id, rect: markerRect(spec) })).filter((m): m is { id: string; rect: Rect } => m.rect !== null);
  const fixed = options.obstacles ?? [];
  const placed: PlacedLabel[] = [];
  const result = new Map<string, PlacedLabel>();

  for (const { spec } of order) {
    const kept = options.previous?.get(spec.id);
    let best: Candidate | null = null;
    let bestCost = Infinity;
    for (const c of candidates(spec, options.bounds)) {
      // A label already sitting in this spot only has to stay clear; a move into it needs room to spare.
      const room = c.slot === kept ? gap : gap + hysteresis;
      let cost = outsideArea(c, options.bounds) * 4;
      for (const p of placed) cost += overlapArea(c, p, room);
      for (const m of markers) if (m.id !== spec.id) cost += overlapArea(c, m.rect, 1) * 0.7;
      for (const o of fixed) cost += overlapArea(c, o, 1) * 0.7;
      if (cost < bestCost) {
        best = c;
        bestCost = cost;
        if (cost === 0) break;
      }
    }
    if (!best) continue;
    if (bestCost > 0 && !spec.required) continue;
    const label: PlacedLabel = { id: spec.id, x: best.x, y: best.y, w: best.w, h: best.h, slot: best.slot, leader: best.leader, overlap: bestCost };
    placed.push(label);
    result.set(spec.id, label);
  }
  return result;
}

export function rectsOverlap(a: Rect, b: Rect): boolean {
  return overlapArea(a, b, 0) > 0;
}
