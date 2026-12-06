import { describe, expect, it } from 'vitest';
import { ChaseRig, type RigInput } from '../src/game/chase/rig';
import { SHEET, SpriteList } from '../src/game/chase/renderer';

const view: RigInput = {
  dt: 1 / 60,
  width: 1200, height: 760,
  clear: { l: 220, r: 1000, t: 85, b: 695 },
  pos: { x: 0, y: 0 }, heading: 0, speed: 0, jump: 0,
  orbit: 0, distance: undefined, reduced: false, swoop: 1,
  field: { x: -40, y: 30, zoom: 1.15 },
};

describe('Moxie follow camera geometry', () => {
  it('looks forward over a slope with depth and resolves the snow under the cursor', () => {
    const height = (x: number) => 500 - x * 0.15;
    const rig = new ChaseRig(height);
    rig.step(view);
    expect(rig.eye[0]).toBeLessThan(view.pos.x);
    expect(rig.eye[2]).toBeGreaterThan(height(rig.eye[0]) + 6);
    const near = rig.project(20, 0, height(20));
    const far = rig.project(230, 0, height(230));
    expect(far.depth).toBeGreaterThan(near.depth);
    expect(rig.pixelsPerUnit(far.depth)).toBeLessThan(rig.pixelsPerUnit(near.depth));
    expect(far.y).toBeLessThan(near.y);
    expect(near.visible && far.visible).toBe(true);
    const hit = rig.unproject(far.x, far.y);
    expect(hit?.x).toBeCloseTo(230, 0);
    expect(hit?.y).toBeCloseTo(0, 0);
  });

  it('raises the eye over high terrain directly behind the dog', () => {
    const ridge = (x: number) => 72 * Math.max(0, 1 - Math.abs(x + 78) / 34);
    const rig = new ChaseRig(ridge);
    rig.step(view);
    expect(rig.eye[2]).toBeGreaterThan(ridge(rig.eye[0]) + 6);
    const at = rig.project(0, 0, 18);
    expect(at.visible).toBe(true);
    for (let i = 1; i <= 5; i++) {
      const t = i / 5;
      const along = rig.focus[0] * (1 - t) + rig.eye[0] * t;
      const ray = rig.focus[2] * (1 - t) + rig.eye[2] * t;
      expect(ray).toBeGreaterThan(ridge(along));
    }
  });

  it('stays north-up at the Lead end of the swoop and follows the orbit at the dog end', () => {
    const rig = new ChaseRig(() => 0);
    rig.step({ ...view, swoop: 0 });
    expect(rig.viewYaw).toBeCloseTo(-Math.PI / 2);
    expect(rig.project(view.field.x, view.field.y, 0)).toMatchObject({ x: 600, y: 380, visible: true });
    rig.step({ ...view, swoop: 1, orbit: Math.PI / 3 });
    expect(rig.viewYaw).toBeCloseTo(Math.PI / 3);
    expect(rig.project(0, 0, 18).visible).toBe(true);
  });

  it('shortens the boom if scenery occupies the normal camera position', () => {
    const height = () => 0;
    let active = false;
    const blocked = (x: number) => x < -123 && x > -190;
    const avoid = new ChaseRig(height, height, (x) => active && blocked(x));
    avoid.step(view);
    expect(blocked(avoid.eye[0])).toBe(true);
    const before = avoid.boom;
    active = true;
    avoid.step(view);
    expect(blocked(avoid.eye[0])).toBe(false);
    expect(avoid.boom).toBeLessThan(before);
    expect(avoid.project(0, 0, 18).visible).toBe(true);
  });

  it('culls props and ropes outside the frustum without culling a rope crossing the view', () => {
    const rig = new ChaseRig(() => 0);
    rig.step(view);
    const list = new SpriteList();
    list.begin(rig);
    list.upright(SHEET.atlas, 40, 750, 8, 24, 60, 0.5, 1, 0, 0, 1, 1, 0, 0xffffff, 1, false);
    list.ribbon(50, 750, 12, 125, 790, 12, 2, 0xffffff, 1);
    expect(list.count).toBe(0);
    list.ribbon(80, 600, 12, 80, -600, 12, 2, 0xffffff, 1);
    expect(list.count).toBe(1);
  });
});
