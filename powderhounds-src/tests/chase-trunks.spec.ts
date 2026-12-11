// The follow camera and the timber: only a trunk stands in the lens's way, so riding the trees stays in 3D.
import { describe, expect, it } from 'vitest';
import { CAMERA_SOLID_PAD, cameraBlocker } from '../src/game/chase/collision';
import type { SpriteSheet } from '../src/game/terrain3d/sprites';
import type { Standing } from '../src/game/terrain3d/standing';

const sheet = { frames: new Map([['spruce', { h: 120, oy: 1 }], ['old-spruce', { h: 180, oy: 1 }]]) } as unknown as SpriteSheet;
const flat = (): number => 0;
const tree = (name: string, x: number, y: number): Standing => ({ name, x, y, scale: 1, fill: 0 }) as Standing;

describe('the follow camera in the trees', () => {
  it('a trunk is solid, the crown round it is not: the lens passes beside a tree a rider is riding past', () => {
    const solid = cameraBlocker([], [tree('spruce', 0, 0), tree('old-spruce', 100, 0)], sheet, flat);
    expect(solid(0, 0, 40, 0)).toBe(true);
    expect(solid(100, 0, 40, 0)).toBe(true);
    // A crown's width away, with the lens's full pad asked for: clear. A crown-sized box here sent the camera up.
    expect(solid(12, 0, 40, CAMERA_SOLID_PAD)).toBe(false);
    expect(solid(118, 0, 40, CAMERA_SOLID_PAD)).toBe(false);
    // Right up against the wood is still in it.
    expect(solid(5, 0, 40, CAMERA_SOLID_PAD)).toBe(true);
  });

  it('structures keep their full pad', () => {
    const solid = cameraBlocker([{ x0: 0, x1: 10, y0: 0, y1: 10, lo: 0, hi: 50 }], [], sheet, flat);
    expect(solid(10 + CAMERA_SOLID_PAD - 1, 5, 20, CAMERA_SOLID_PAD)).toBe(true);
  });
});
