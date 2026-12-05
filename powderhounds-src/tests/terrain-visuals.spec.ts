import { beforeAll, expect, test } from 'vitest';
import { buildHeightfield, type Heightfield } from '../src/game/terrain3d/heightfield';
import { DAYLIGHT, lightDirection } from '../src/game/terrain3d/light';
import { CABLE_OFFSET, liftModel } from '../src/game/terrain3d/lift-model';
import { buildStanding } from '../src/game/terrain3d/standing';
import { buildStructures } from '../src/game/terrain3d/structures';
import { LIFT, LIFT_TOWERS, openSnow, WORLD } from '../src/sim/resort';
import { buildScenery } from '../src/sim/scenery';

let field: Heightfield;
beforeAll(() => { field = buildHeightfield(); });

test('forest cards retain gameplay tree coordinates and keep filler out of open runs', () => {
  const props = buildScenery();
  const trees = buildStanding(props, field);
  const physical = trees.filter(({ fill }) => fill === 0);
  const treeProps = props.filter(({ kind }) => kind !== 'rock');
  const positions = (points: { x: number; y: number }[]) => new Set(points.map(({ x, y }) => `${x},${y}`));
  expect(positions(physical)).toEqual(positions(treeProps.map((p) => p.pos)));
  expect(trees.length).toBeLessThan(8500);
  expect(trees.length).toBeGreaterThan(3000);
  expect(trees.filter(({ fill }) => fill < 2).length).toBeLessThan(trees.length * 0.84);
  for (const tree of trees) {
    if (tree.fill && tree.x > 0 && tree.x < WORLD.width && tree.y < WORLD.height) {
      expect(openSnow(tree), `${tree.x},${tree.y}`).toBe(false);
    }
  }
});

test('three-dimensional cable spans join their existing supports and clear the terrain', () => {
  const lift = liftModel(field);
  expect(lift.supports.map(({ x, y }) => ({ x, y }))).toEqual([LIFT.base, ...LIFT_TOWERS.map((t) => t.pos), LIFT.top]);
  for (const { x, y, h, head } of lift.supports) {
    for (const side of [-1, 1]) {
      const on = lift.cable(y, side);
      expect(on[0]).toBeCloseTo(x + side * CABLE_OFFSET, 8);
      expect(on[1]).toBeCloseTo(y, 8);
      expect(on[2]).toBeCloseTo(h + head, 8);
    }
  }
  for (let y = LIFT.top.y; y <= LIFT.base.y; y += 14) {
    for (const side of [-1, 1]) {
      const [x, yy, h] = lift.cable(y, side);
      expect(h - field.sample(x, yy), `clearance at ${x},${yy}`).toBeGreaterThan(10);
    }
  }
});

test('structures use a compact, finite batched mesh, independent of terrain detail', () => {
  const { vertices, shadows } = buildStructures(field, buildScenery());
  expect(vertices.length % 30).toBe(0);
  expect(vertices.length / 30).toBeLessThan(6000);
  expect(vertices.length / 30).toBeGreaterThan(1000);
  expect(vertices.every(Number.isFinite)).toBe(true);
  expect(shadows.every(({ half, height }) => half > 0 && height > 0)).toBe(true);
});

test('the same normalized sun direction lights terrain and scenery', () => {
  const sun = lightDirection(DAYLIGHT);
  expect(Math.hypot(sun.x, sun.y, sun.up)).toBeCloseTo(1, 8);
  expect(sun.x).toBeGreaterThan(0);
  expect(sun.y).toBeGreaterThan(0);
  expect(sun.up).toBeCloseTo(0.5, 8);
});
