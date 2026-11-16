import { describe, expect, test } from 'vitest';
import type { DragMode, SurfaceHost, SurfaceTap } from '../src/app/gestures';
import { SurfaceGestures, TAP_SLOP } from '../src/app/gestures';

interface Log {
  mode: DragMode;
  taps: SurfaceTap[];
  pans: { dx: number; dy: number }[];
  pinches: { factor: number; x: number; y: number }[];
  hovers: ({ x: number; y: number } | null)[];
}

function surface(mode: DragMode): { g: SurfaceGestures; log: Log } {
  const log: Log = { mode, taps: [], pans: [], pinches: [], hovers: [] };
  const host: SurfaceHost = {
    dragMode: () => log.mode,
    pan: (dx, dy) => log.pans.push({ dx, dy }),
    pinch: (factor, x, y) => log.pinches.push({ factor, x, y }),
    tap: (tap) => log.taps.push(tap),
    hover: (point) => log.hovers.push(point),
  };
  return { g: new SurfaceGestures(host), log };
}

const panned = (log: Log): { dx: number; dy: number } => log.pans.reduce((sum, p) => ({ dx: sum.dx + p.dx, dy: sum.dy + p.dy }), { dx: 0, dy: 0 });
const zoomed = (log: Log): number => log.pinches.reduce((f, p) => f * p.factor, 1);

describe('taps', () => {
  test('a finger that goes down and comes up in place is one tap, where it lifted', () => {
    const { g, log } = surface('pan');
    g.down(1, 'touch', 100, 200);
    g.up(1, 101, 201);
    expect(log.taps).toEqual([{ x: 101, y: 201, kind: 'touch', secondary: false }]);
    expect(log.pans).toEqual([]);
    expect(g.active).toBe(0);
  });

  test('a finger may wobble inside the slop and still tap', () => {
    const { g, log } = surface('pan');
    g.down(1, 'touch', 100, 100);
    g.move(1, 'touch', 100 + TAP_SLOP.touch - 2, 100);
    g.up(1, 100 + TAP_SLOP.touch - 2, 100);
    expect(log.taps).toHaveLength(1);
    expect(log.pans).toEqual([]);
  });

  test('a finger gets more room than a mouse before a press becomes a drag', () => {
    expect(TAP_SLOP.touch).toBeGreaterThan(TAP_SLOP.mouse);
    const { g, log } = surface('pan');
    g.down(1, 'mouse', 100, 100);
    g.move(1, 'mouse', 100 + TAP_SLOP.mouse + 1, 100);
    g.up(1, 100 + TAP_SLOP.mouse + 1, 100);
    expect(log.taps).toEqual([]);
  });

  test('touch never produces the desktop waypoint shortcut', () => {
    const { g, log } = surface('pan');
    g.down(1, 'touch', 50, 50, 2);
    g.up(1, 50, 50, true);
    expect(log.taps[0].secondary).toBe(false);
  });

  test('the right button and Shift-click are still the desktop waypoint shortcut', () => {
    const { g, log } = surface('pan');
    g.down(1, 'mouse', 50, 50, 2);
    g.up(1, 50, 50);
    g.down(1, 'mouse', 60, 60, 0);
    g.up(1, 60, 60, true);
    g.down(1, 'mouse', 70, 70, 0);
    g.up(1, 70, 70);
    expect(log.taps.map((t) => t.secondary)).toEqual([true, true, false]);
  });

  test('a pointer the surface never saw go down does nothing when it lifts', () => {
    const { g, log } = surface('pan');
    g.up(7, 10, 10);
    g.cancel(7);
    expect(log.taps).toEqual([]);
  });
});

describe('panning the map', () => {
  test('one finger drags the map by exactly how far it moved, and the lift is not a tap', () => {
    const { g, log } = surface('pan');
    g.down(1, 'touch', 100, 100);
    g.move(1, 'touch', 120, 100);
    g.move(1, 'touch', 150, 130);
    g.up(1, 150, 130);
    expect(panned(log)).toEqual({ dx: 50, dy: 30 });
    expect(log.taps).toEqual([]);
  });

  test('a drag that comes back to where it started is still not a tap', () => {
    const { g, log } = surface('pan');
    g.down(1, 'touch', 100, 100);
    g.move(1, 'touch', 160, 100);
    g.move(1, 'touch', 100, 100);
    g.up(1, 100, 100);
    expect(log.taps).toEqual([]);
  });

  test('a drag that began on the field pans once the map is up', () => {
    const { g, log } = surface('none');
    g.down(1, 'touch', 100, 100);
    g.move(1, 'touch', 140, 100);
    expect(log.pans).toEqual([]);
    log.mode = 'pan';
    g.move(1, 'touch', 170, 100);
    g.up(1, 170, 100);
    expect(log.pans).toEqual([{ dx: 30, dy: 0 }]);
    expect(log.taps).toEqual([]);
  });
});

describe('pinching the map', () => {
  test('two fingers spreading zoom in about the point between them', () => {
    const { g, log } = surface('pan');
    g.down(1, 'touch', 100, 200);
    g.down(2, 'touch', 200, 200);
    g.move(1, 'touch', 50, 200);
    g.move(2, 'touch', 250, 200);
    expect(zoomed(log)).toBeCloseTo(2, 5);
    expect(log.pinches.at(-1)).toMatchObject({ x: 150, y: 200 });
  });

  test('two fingers closing zoom out', () => {
    const { g, log } = surface('pan');
    g.down(1, 'touch', 50, 200);
    g.down(2, 'touch', 250, 200);
    g.move(1, 'touch', 100, 200);
    g.move(2, 'touch', 200, 200);
    expect(zoomed(log)).toBeCloseTo(0.5, 5);
  });

  test('two fingers moving together pan without zooming', () => {
    const { g, log } = surface('pan');
    g.down(1, 'touch', 100, 200);
    g.down(2, 'touch', 200, 200);
    g.move(1, 'touch', 100, 240);
    g.move(2, 'touch', 200, 240);
    expect(panned(log).dy).toBeCloseTo(40, 5);
    expect(zoomed(log)).toBeCloseTo(1, 1);
  });

  test('ending a pinch is never a tap, whichever finger lifts first', () => {
    for (const first of [1, 2]) {
      const { g, log } = surface('pan');
      g.down(1, 'touch', 100, 200);
      g.down(2, 'touch', 200, 200);
      g.move(2, 'touch', 260, 200);
      g.up(first, 100, 200);
      g.up(first === 1 ? 2 : 1, 260, 200);
      expect(log.taps).toEqual([]);
      expect(g.active).toBe(0);
    }
  });

  test('two fingers that touch and lift without moving select nothing', () => {
    const { g, log } = surface('pan');
    g.down(1, 'touch', 100, 200);
    g.down(2, 'touch', 200, 200);
    g.up(2, 200, 200);
    g.up(1, 100, 200);
    expect(log.taps).toEqual([]);
  });

  test('the finger left over from a pinch carries on as a drag, and its lift is not a tap', () => {
    const { g, log } = surface('pan');
    g.down(1, 'touch', 100, 200);
    g.down(2, 'touch', 200, 200);
    g.move(2, 'touch', 240, 200);
    g.up(2, 240, 200);
    const before = log.pans.length;
    g.move(1, 'touch', 103, 200);
    g.up(1, 103, 200);
    expect(log.pans.length).toBe(before + 1);
    expect(log.taps).toEqual([]);
  });

  test('the next touch after a pinch is an ordinary tap again', () => {
    const { g, log } = surface('pan');
    g.down(1, 'touch', 100, 200);
    g.down(2, 'touch', 200, 200);
    g.up(1, 100, 200);
    g.up(2, 200, 200);
    g.down(3, 'touch', 150, 150);
    g.up(3, 150, 150);
    expect(log.taps).toHaveLength(1);
  });

  test('two fingers on the field view neither pan nor zoom, and give no order', () => {
    const { g, log } = surface('none');
    g.down(1, 'touch', 100, 200);
    g.down(2, 'touch', 200, 200);
    g.move(2, 'touch', 300, 200);
    g.up(2, 300, 200);
    g.up(1, 100, 200);
    expect(log.pans).toEqual([]);
    expect(log.pinches).toEqual([]);
    expect(log.taps).toEqual([]);
  });
});

describe('the field view', () => {
  test('a tap is an order', () => {
    const { g, log } = surface('none');
    g.down(1, 'touch', 80, 90);
    g.up(1, 80, 90);
    expect(log.taps).toHaveLength(1);
  });

  test('a swipe is not', () => {
    const { g, log } = surface('none');
    g.down(1, 'touch', 80, 90);
    g.move(1, 'touch', 160, 90);
    g.up(1, 160, 90);
    expect(log.taps).toEqual([]);
  });

  test('a mouse drag across the field still ends as a click where it was released, as it did before touch', () => {
    const { g, log } = surface('none');
    g.down(1, 'mouse', 80, 90);
    g.move(1, 'mouse', 160, 90);
    g.up(1, 160, 90);
    expect(log.taps).toEqual([{ x: 160, y: 90, kind: 'mouse', secondary: false }]);
  });
});

describe('targeting', () => {
  test('a finger dragged to the spot sets the target where it lifts', () => {
    const { g, log } = surface('aim');
    g.down(1, 'touch', 80, 90);
    g.move(1, 'touch', 180, 140);
    g.up(1, 180, 140);
    expect(log.taps).toEqual([{ x: 180, y: 140, kind: 'touch', secondary: false }]);
    expect(log.pans).toEqual([]);
  });

  test('the preview follows the finger and is cleared when it lifts', () => {
    const { g, log } = surface('aim');
    g.down(1, 'touch', 80, 90);
    g.move(1, 'touch', 180, 140);
    expect(log.hovers.at(-1)).toEqual({ x: 180, y: 140 });
    g.up(1, 180, 140);
    expect(log.hovers.at(-1)).toBeNull();
  });

  test('a mouse keeps its preview after the click', () => {
    const { g, log } = surface('aim');
    g.move(1, 'mouse', 40, 40);
    g.down(1, 'mouse', 80, 90);
    g.up(1, 80, 90);
    expect(log.hovers.at(-1)).toEqual({ x: 80, y: 90 });
  });
});

describe('interrupted gestures', () => {
  test('a cancelled touch does nothing', () => {
    const { g, log } = surface('none');
    g.down(1, 'touch', 80, 90);
    g.cancel(1);
    expect(log.taps).toEqual([]);
    expect(g.active).toBe(0);
    expect(log.hovers.at(-1)).toBeNull();
  });

  test('a pinch cancelled by the system leaves nothing behind for the next touch', () => {
    const { g, log } = surface('pan');
    g.down(1, 'touch', 100, 200);
    g.down(2, 'touch', 200, 200);
    g.cancel(1);
    g.cancel(2);
    g.down(3, 'touch', 150, 150);
    g.up(3, 150, 150);
    expect(log.taps).toHaveLength(1);
  });

  test('after a reset, the fingers still on the glass do nothing when they move or lift', () => {
    const { g, log } = surface('pan');
    g.down(1, 'touch', 100, 200);
    g.move(1, 'touch', 140, 200);
    const pans = log.pans.length;
    g.reset();
    g.move(1, 'touch', 200, 200);
    g.up(1, 200, 200);
    expect(log.pans.length).toBe(pans);
    expect(log.taps).toEqual([]);
    expect(g.active).toBe(0);
  });

  test('a finger pressed on the field does not tap the map if the view changes under it', () => {
    const { g, log } = surface('none');
    g.down(1, 'touch', 100, 200);
    g.reset();
    log.mode = 'pan';
    g.up(1, 100, 200);
    expect(log.taps).toEqual([]);
  });
});
