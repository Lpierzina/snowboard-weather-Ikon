import { createHash } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { buildBackdropTrees, buildScenery } from '../src/sim/scenery';
import { crestY, elevation, forestDensity, slopeAt } from '../src/sim/relief';
import { BUILDINGS, EDGES, HOURGLASS_CLIFFS, KESTREL_RIBS, LANDMARKS, LIFT, LIFT_TOWERS, NODES, ROCKS, SPRUCE_LINE, ZONES } from '../src/sim/resort';

// The painted mountain is redrawn from these on every load. A change to the painting must never move any of
// them: every landmark, zone, route, rock, tree and the slope a rider feels are fingerprinted here. If one of
// these digests changes, gameplay geometry changed, not just art.

const digest = (value: unknown): string => createHash('sha256').update(JSON.stringify(value, (_k, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v))).digest('hex').slice(0, 16);

function grid<T>(step: number, at: (x: number, y: number) => T): T[] {
  const out: T[] = [];
  for (let y = 0; y <= 4800; y += step) for (let x = 0; x <= 3200; x += step) out.push(at(x, y));
  return out;
}

describe('the operations map art leaves the gameplay geometry where it was', () => {
  test('landmarks, zones, routes, the lift and the buildings', () => {
    // The survey adds Aid Station Y and shifts the snowcat approaches, not the landmarks or the lift path.
    expect(digest({ LANDMARKS, ZONES, EDGES, NODES, LIFT, LIFT_TOWERS, BUILDINGS })).toBe('d337799d6ce31341');
  });

  test('rock, cliff bands, chute ribs and the treeline', () => {
    expect(digest({ ROCKS, HOURGLASS_CLIFFS, KESTREL_RIBS, SPRUCE_LINE })).toBe('a390c83f24e57c4d');
  });

  test('every tree and boulder the riders collide with, and the decorative foothill trees', () => {
    // Timber is cleared only in the changed route corridors and around the new turning bay.
    expect(digest(buildScenery())).toBe('a715562498fe779c');
    expect(digest(buildBackdropTrees())).toBe('55749bc01e5102f8');
  });

  test('the relief, the skyline, the forest cover and the slope the riding rules read', () => {
    expect(digest(grid(80, (x, y) => [elevation(x, y), forestDensity(x, y)]))).toBe('3a040bb28e9a322a');
    expect(digest(grid(160, (x) => crestY(x)))).toBe('6fe1b8da6d2ec015');
    expect(digest(grid(60, (x, y) => slopeAt({ x, y })))).toBe('b0b048b596011ac3');
  });
});
