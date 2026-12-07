import { test } from 'vitest';
import { sledAccess, sledSolid } from '../src/sim/snowmobile-ground';
import { terrainHeight } from '../src/sim/terrain-height';
import { newSnowmobile, stepSnowmobile, type SnowmobileWorld } from '../src/sim/snowmobile';

const points = Array.from({ length: 64 }, (_, i) => ({ x: 1080 + i * 7.7, y: 3950 - i * 21 }));
const open = () => false;
let cursor = 0;
const point = () => points[cursor++ & 63];

test('Snowmobile terrain queries (Cache Road)', async ({ bench }) => {
  const height = bench('five authoritative height samples', () => {
    const { x, y } = point();
    terrainHeight(x, y);
    terrainHeight(x + 8, y);
    terrainHeight(x - 8, y);
    terrainHeight(x, y + 8);
    terrainHeight(x, y - 8);
  });

  const collision = bench('one route and obstacle query', () => {
    const p = point();
    sledAccess(p, open);
    sledSolid(p, { x: p.x + 4, y: p.y - 7 });
  });
  await bench.compare(height, collision);
});

test('Snowmobile integration step (patrol terrain)', async ({ bench }) => {
  const start = { x: 1078, y: 4430 };
  const world: SnowmobileWorld = {
    heightAt: terrainHeight, snowAt: () => 'packed', solid: sledSolid,
    blocked: (_, to) => sledAccess(to, open) === 'open' ? null : 'off route',
  };
  const input = { throttle: .7, brake: 0, steer: .12 };
  let state = newSnowmobile(start, -2);
  let tick = 0;
  await bench('one 60 Hz update with terrain and collision', () => {
    if ((tick++ & 63) === 0) state = newSnowmobile(start, -2);
    stepSnowmobile(state, input, world, 1 / 60);
  }).run();
});
