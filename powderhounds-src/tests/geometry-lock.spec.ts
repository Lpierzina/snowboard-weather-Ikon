import { createHash } from 'node:crypto';
import { describe, expect, test } from 'vitest';
import { buildBackdropTrees, buildScenery } from '../src/sim/scenery';
import { crestY, elevation, forestDensity, slopeAt } from '../src/sim/relief';
import { BUILDINGS, EDGES, HOURGLASS_CLIFFS, KESTREL_RIBS, LANDMARKS, LIFT, LIFT_TOWERS, NODES, ROCKS, SPRUCE_LINE, ZONES } from '../src/sim/resort';

// The painted mountain is redrawn from these on every load. A change to the painting must never move any of
// them: every landmark, zone, route, rock, tree and the slope a rider feels are fingerprinted here. If one of
// these digests changes, gameplay geometry changed, not just art.

const BEFORE_TIMBERLINE = EDGES.filter((e) => e.id !== 'hourglass-timberline');
/** The trees the run's cut took: a sawyer's line, 15 to 24 metres either side, not a piste. */
const FELLED_FOR_TIMBERLINE = 14;

const digest = (value: unknown): string => createHash('sha256').update(JSON.stringify(value, (_k, v) => (typeof v === 'number' ? Math.round(v * 1000) / 1000 : v))).digest('hex').slice(0, 16);

function grid<T>(step: number, at: (x: number, y: number) => T): T[] {
  const out: T[] = [];
  for (let y = 0; y <= 4800; y += step) for (let x = 0; x <= 3200; x += step) out.push(at(x, y));
  return out;
}

describe('the operations map art leaves the gameplay geometry where it was', () => {
  test('landmarks, zones, routes, the lift and the buildings', () => {
    // The survey adds Aid Station Y and shifts the snowcat approaches, not the landmarks or the lift path.
    // Hourglass Timberline is one more route between two junctions that were already there. Without it the
    // network is the one that was locked before the run was cut: nothing else was moved to make room for it.
    expect(digest({ LANDMARKS, ZONES, EDGES: BEFORE_TIMBERLINE, NODES, LIFT, LIFT_TOWERS, BUILDINGS })).toBe('7689095b1eb1f7ed');
    expect(digest({ LANDMARKS, ZONES, EDGES, NODES, LIFT, LIFT_TOWERS, BUILDINGS })).toBe('38c3d2866a446042');
  });

  test('rock, cliff bands, chute ribs and the treeline', () => {
    expect(digest({ ROCKS, HOURGLASS_CLIFFS, KESTREL_RIBS, SPRUCE_LINE })).toBe('a390c83f24e57c4d');
  });

  test('every tree and boulder the riders collide with, and the decorative foothill trees', () => {
    // Timber is cleared only in the changed route corridors and around the new turning bay.
    // Cutting Hourglass Timberline felled the trees on its line and no others: planted for the network without
    // it, the forest is the one that was locked before, and every tree standing now stood then, where it stands.
    const before = buildScenery(BEFORE_TIMBERLINE);
    expect(digest(before)).toBe('1d2d1926a736be6e');
    const now = buildScenery();
    expect(digest(now)).toBe('f2907df71bb031e2');
    const stood = new Set(before.map((p) => JSON.stringify(p)));
    expect(now.every((p) => stood.has(JSON.stringify(p)))).toBe(true);
    expect(before.length - now.length).toBe(FELLED_FOR_TIMBERLINE);
    expect(digest(buildBackdropTrees())).toBe('55749bc01e5102f8');
  });

  test('the relief, the skyline, the forest cover and the slope the riding rules read', () => {
    expect(digest(grid(80, (x, y) => [elevation(x, y), forestDensity(x, y)]))).toBe('3a040bb28e9a322a');
    expect(digest(grid(160, (x) => crestY(x)))).toBe('6fe1b8da6d2ec015');
    expect(digest(grid(60, (x, y) => slopeAt({ x, y })))).toBe('b0b048b596011ac3');
  });
});
