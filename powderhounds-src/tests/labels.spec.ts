import { describe, expect, it } from 'vitest';
import type { LabelSpec, Rect } from '../src/game/labels';
import { layoutLabels, rectsOverlap } from '../src/game/labels';
import { BUILDINGS, LANDMARKS, ZONES } from '../src/sim/resort';

const SCREEN: Rect = { x: 0, y: 0, w: 1000, h: 800 };

function spec(id: string, x: number, y: number, extra: Partial<LabelSpec> = {}): LabelSpec {
  return { id, anchor: { x, y }, w: 80, h: 18, priority: 5, ...extra };
}

function clashes(placed: Map<string, Rect>): string[] {
  const all = [...placed.entries()];
  const out: string[] = [];
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) if (rectsOverlap(all[i][1], all[j][1])) out.push(`${all[i][0]} / ${all[j][0]}`);
  }
  return out;
}

describe('map label layout', () => {
  it('puts a lone label just below its anchor', () => {
    const at = layoutLabels([spec('a', 500, 400)], { bounds: SCREEN }).get('a');
    expect(at).toMatchObject({ x: 460, y: 402, leader: null, overlap: 0 });
  });

  it('moves the lower-priority label when two anchors are close together', () => {
    const placed = layoutLabels([spec('minor', 510, 404, { priority: 6, leader: true }), spec('major', 500, 400, { priority: 2 })], { bounds: SCREEN });
    expect(placed.get('major')).toMatchObject({ x: 460, y: 402 });
    expect(placed.get('minor')).toBeDefined();
    expect(clashes(placed)).toEqual([]);
  });

  it('keeps labels off the thing another label names', () => {
    const lodge = spec('lodge', 500, 400, { priority: 3, clear: { up: 40, down: 2, side: 34 } });
    const aid = spec('aid', 560, 396, { priority: 3.5, clear: { up: 20, down: 2, side: 12 } });
    const placed = layoutLabels([lodge, aid], { bounds: SCREEN });
    const lodgeSprite: Rect = { x: 466, y: 360, w: 68, h: 42 };
    expect(rectsOverlap(placed.get('aid') as Rect, lodgeSprite)).toBe(false);
    expect(clashes(placed)).toEqual([]);
  });

  it('hides an optional label that cannot fit and still places a required one', () => {
    const wall: Rect[] = [{ x: 300, y: 200, w: 400, h: 400 }];
    const optional = layoutLabels([spec('a', 500, 400)], { bounds: SCREEN, obstacles: wall });
    expect(optional.has('a')).toBe(false);
    const required = layoutLabels([spec('a', 500, 400, { required: true })], { bounds: SCREEN, obstacles: wall });
    expect(required.get('a')?.overlap).toBeGreaterThan(0);
  });

  it('stands a crowded label off on a leader line that ends on the label', () => {
    const ring: LabelSpec[] = [
      spec('n', 500, 372, { priority: 1, sides: ['center'] }),
      spec('s', 500, 428, { priority: 1, sides: ['center'] }),
      spec('e', 590, 400, { priority: 1, sides: ['center'] }),
      spec('w', 410, 400, { priority: 1, sides: ['center'] }),
    ];
    const placed = layoutLabels([...ring, spec('mid', 500, 400, { priority: 6, leader: true, clear: { up: 6, down: 6, side: 6 } })], { bounds: SCREEN });
    const mid = placed.get('mid');
    expect(mid?.leader).not.toBeNull();
    expect(mid?.leader?.from).toEqual({ x: 500, y: 400 });
    const to = mid?.leader?.to as { x: number; y: number };
    expect(to.x).toBeGreaterThanOrEqual((mid as Rect).x);
    expect(to.x).toBeLessThanOrEqual((mid as Rect).x + (mid as Rect).w);
    expect(clashes(placed)).toEqual([]);
  });

  it('slides a zone name back inside the map area instead of cutting it at the edge', () => {
    const at = layoutLabels([spec('zone', 20, 400, { w: 120, slide: true, required: true })], { bounds: { x: 10, y: 10, w: 380, h: 780 } }).get('zone') as Rect;
    expect(at.x).toBe(10);
    expect(at.x + at.w).toBeLessThanOrEqual(390);
  });

  it('uses an alternate anchor when the first one is taken', () => {
    const placed = layoutLabels(
      [spec('bowl', 150, 300, { priority: 2, w: 110, required: true }), spec('gully', 60, 296, { priority: 2.3, w: 120, required: true, slide: true, sides: ['below'], alternates: [{ x: 70, y: 500 }] })],
      { bounds: { x: 0, y: 0, w: 390, h: 800 } },
    );
    expect(placed.get('gully')?.y).toBeGreaterThan(480);
    expect(clashes(placed)).toEqual([]);
  });

  it('does not flip a label between two spots while its neighbour hovers at the edge', () => {
    const run = (gapX: number, previous?: Map<string, number>): number => {
      const placed = layoutLabels([spec('a', 500, 400, { priority: 1 }), spec('b', 500 + gapX, 400, { priority: 2 })], { bounds: SCREEN, previous });
      return placed.get('b')?.slot ?? -1;
    };
    // 80 px labels with a 3 px gap need 83 px between anchors to sit side by side below them.
    expect(run(90)).toBe(0);
    const moved = run(80);
    expect(moved).not.toBe(0);
    // Just clear again, but not by the margin: it stays where it is.
    expect(run(84.5, new Map([['b', moved]]))).toBe(moved);
    // Clear with room to spare: it goes home.
    expect(run(92, new Map([['b', moved]]))).toBe(0);
    // And once home it holds at the same distance that was not enough to bring it back.
    expect(run(84.5, new Map([['b', 0]]))).toBe(0);
  });

  it('separates the two label pairs that used to collide, at the default zoom of each test viewport', () => {
    // Fitted zoom and the screen position of world (0, 0) for 1366x900, 1920x1080 and 390x844.
    const views = [
      { zoom: 0.1562, ox: 352, oy: 43, bounds: { x: 246, y: 60, w: 724, h: 740 } },
      { zoom: 0.1957, ox: 571, oy: 43, bounds: { x: 246, y: 60, w: 1278, h: 920 } },
      { zoom: 0.116, ox: 9, oy: 105, bounds: { x: 4, y: 108, w: 382, h: 662 } },
    ];
    for (const v of views) {
      const at = (p: { x: number; y: number }): { x: number; y: number } => ({ x: v.ox + p.x * v.zoom, y: v.oy + p.y * v.zoom });
      const building = (id: 'base-lodge' | 'aid-station', boost: number): { up: number; down: number; side: number } => {
        const b = BUILDINGS.find((item) => item.id === id) as { width: number; height: number };
        const k = Math.min(boost, Math.max(1, 0.3 / v.zoom)) * v.zoom;
        return { up: b.height * 1.5 * k, down: 2, side: (b.width / 2) * k };
      };
      const foot = (id: 'base-lodge' | 'aid-station'): { x: number; y: number } => {
        const b = BUILDINGS.find((item) => item.id === id) as { height: number };
        return at({ x: LANDMARKS[id].pos.x, y: LANDMARKS[id].pos.y + b.height / 2 });
      };
      const bowl = at(ZONES['north-bowl'].anchor);
      const gully = at(ZONES.hourglass.anchor);
      const placed = layoutLabels(
        [
          { id: 'North Bowl', anchor: bowl, w: 96, h: 21, priority: 2, required: true, slide: true, clear: { up: 4, down: 4, side: 0 }, sides: ['below', 'above', 'right', 'left'] },
          { id: 'Hourglass Gully', anchor: gully, w: 116, h: 37, priority: 2.3, required: true, slide: true, clear: { up: 4, down: 4, side: 0 }, sides: ['below', 'above', 'right', 'left'], alternates: [at({ x: 430, y: 1840 })] },
          { id: 'Base Lodge', anchor: foot('base-lodge'), w: 78, h: 20, priority: 3, required: true, leader: true, clear: building('base-lodge', 1.15) },
          { id: 'Base Aid Station', anchor: foot('aid-station'), w: 118, h: 20, priority: 3.5, required: true, leader: true, clear: building('aid-station', 1.6) },
        ],
        { bounds: v.bounds },
      );
      expect(placed.size).toBe(4);
      expect(clashes(placed)).toEqual([]);
      for (const label of placed.values()) expect(label.overlap).toBe(0);
    }
  });
});
