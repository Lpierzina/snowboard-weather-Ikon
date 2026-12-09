// A longer way round on foot, for crew with no straight way and no single turn that gets them there.
//
// It is a search over a coarse grid of places to stand, by the same rule the Lead's own walk is checked by: on the
// map, off rock and out of the walls, and on ground the caller says is open. What it returns is a line of places to
// walk between, not a promise: each leg is still walked, looked along and checked a stride at a time by whoever
// follows it, and a place that turns out not to be walkable to is handed back in `banned` for the next search.

import type { Vec } from './geometry';
import { dist, lerp } from './geometry';
import { leadGroundBlock } from './lead-response';
import type { GroundOpen } from './lead-response';
import { OBSTACLE, clearAt } from './obstacles';
import { PLAY_BOUNDS } from './resort';

/** Metres between the places the search considers standing. */
export const FOOT_GRID = 30;

const COLS = Math.floor((PLAY_BOUNDS.maxX - PLAY_BOUNDS.minX) / FOOT_GRID) + 1;
const ROWS = Math.floor((PLAY_BOUNDS.maxY - PLAY_BOUNDS.minY) / FOOT_GRID) + 1;
const NEAR = FOOT_GRID * 1.6;
const STEPS: readonly (readonly [number, number])[] = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

export interface FootPoint {
  pos: Vec;
  /** The grid place this is, or the one before it for the goal itself. Null when the goal was reached with no grid place between. */
  cell: number | null;
}

const centre = (cell: number): Vec => ({ x: PLAY_BOUNDS.minX + (cell % COLS) * FOOT_GRID, y: PLAY_BOUNDS.minY + Math.floor(cell / COLS) * FOOT_GRID });

function cellsNear(p: Vec, reach: number): number[] {
  const out: number[] = [];
  const i0 = Math.max(0, Math.floor((p.x - reach - PLAY_BOUNDS.minX) / FOOT_GRID));
  const i1 = Math.min(COLS - 1, Math.ceil((p.x + reach - PLAY_BOUNDS.minX) / FOOT_GRID));
  const j0 = Math.max(0, Math.floor((p.y - reach - PLAY_BOUNDS.minY) / FOOT_GRID));
  const j1 = Math.min(ROWS - 1, Math.ceil((p.y + reach - PLAY_BOUNDS.minY) / FOOT_GRID));
  for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (dist(centre(j * COLS + i), p) <= reach) out.push(j * COLS + i);
  return out;
}

/**
 * The places to walk through from `from` to within `range` of `goal`, ending with the goal itself, or null when the
 * ground the rule allows does not join the two. Deterministic: the same ground gives the same line.
 */
export function footRoute(from: Vec, goal: Vec, range: number, open: GroundOpen, banned: ReadonlySet<number> = new Set()): FootPoint[] | null {
  const standing = new Map<number, boolean>();
  const stand = (cell: number): boolean => {
    let ok = standing.get(cell);
    if (ok === undefined) {
      const c = centre(cell);
      ok = !banned.has(cell) && !leadGroundBlock(c, open) && clearAt(c, OBSTACLE.rider + 3, false);
      standing.set(cell, ok);
    }
    return ok;
  };
  const joined = (a: Vec, b: Vec): boolean => !leadGroundBlock(lerp(a, b, 0.5), open) && !leadGroundBlock(lerp(a, b, 0.25), open) && !leadGroundBlock(lerp(a, b, 0.75), open);
  const inRange = Math.max(0, range - 4);
  const ends = (cell: number): boolean => {
    const c = centre(cell);
    const gap = dist(c, goal);
    return gap <= inRange || (gap <= NEAR && joined(c, goal));
  };

  const cost = new Map<number, number>();
  const cameFrom = new Map<number, number>();
  const done = new Set<number>();
  // A binary heap of [estimate, cell], smallest first; ties go to the lower cell so the line never depends on insertion order.
  const heap: [number, number][] = [];
  const less = (a: [number, number], b: [number, number]): boolean => a[0] < b[0] || (a[0] === b[0] && a[1] < b[1]);
  const push = (item: [number, number]): void => {
    let i = heap.push(item) - 1;
    while (i > 0) {
      const up = (i - 1) >> 1;
      if (!less(heap[i], heap[up])) break;
      [heap[i], heap[up]] = [heap[up], heap[i]];
      i = up;
    }
  };
  const pop = (): [number, number] => {
    const top = heap[0];
    const last = heap.pop() as [number, number];
    if (heap.length > 0) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        let low = i;
        const l = 2 * i + 1;
        const r = l + 1;
        if (l < heap.length && less(heap[l], heap[low])) low = l;
        if (r < heap.length && less(heap[r], heap[low])) low = r;
        if (low === i) break;
        [heap[i], heap[low]] = [heap[low], heap[i]];
        i = low;
      }
    }
    return top;
  };
  const guess = (cell: number): number => Math.max(0, dist(centre(cell), goal) - range);

  // Nowhere to stand that reaches the goal: there is no line to find, and no need to look over the whole mountain for one.
  if (!cellsNear(goal, Math.max(inRange, NEAR)).some((cell) => stand(cell) && ends(cell))) return null;
  for (const cell of cellsNear(from, NEAR)) {
    if (!stand(cell) || !joined(from, centre(cell))) continue;
    cost.set(cell, dist(from, centre(cell)));
    push([cost.get(cell)! + guess(cell), cell]);
  }
  while (heap.length > 0) {
    const [, cell] = pop();
    if (done.has(cell)) continue;
    done.add(cell);
    if (ends(cell)) {
      const cells = [cell];
      while (cameFrom.has(cells[0])) cells.unshift(cameFrom.get(cells[0])!);
      return [...cells.map((c) => ({ pos: centre(c), cell: c })), { pos: { ...goal }, cell }];
    }
    const at = centre(cell);
    const so = cost.get(cell)!;
    for (const [di, dj] of STEPS) {
      const i = (cell % COLS) + di;
      const j = Math.floor(cell / COLS) + dj;
      if (i < 0 || i >= COLS || j < 0 || j >= ROWS) continue;
      const next = j * COLS + i;
      if (done.has(next) || !stand(next)) continue;
      const to = centre(next);
      const g = so + dist(at, to);
      if (g >= (cost.get(next) ?? Infinity) || !joined(at, to)) continue;
      cost.set(next, g);
      cameFrom.set(next, cell);
      push([g + guess(next), next]);
    }
  }
  return null;
}
