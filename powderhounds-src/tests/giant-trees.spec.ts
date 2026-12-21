// Giants in the timber on every map: about a quarter to a third of the trees stand half again to twice as tall
// (the Wild Mountain's up to three times), every tree of the Spruce Line and more of them either side of the
// Hourglass Timberline, their crowns lifted up bare trunks so a rider skis under the boughs. Only how a tree is drawn
// changes: where the rules stand it, and what a rider hits there, are as they were.
import { describe, expect, it } from 'vitest';
import { buildRiverStanding } from '../src/game/chase/river-site';
import { buildTreeMesh, crownRadiusAt, treeForm, trunkFoot } from '../src/game/chase/tree-mesh';
import { buildValleyStanding } from '../src/game/chase/valley-site';
import { buildWildStanding, wildStandingOf } from '../src/game/chase/wild-site';
import { FIGURE } from '../src/game/figure-scale';
import { GIANT, canopyOf, crownFamily } from '../src/game/terrain3d/crowns';
import { buildHeightfield } from '../src/game/terrain3d/heightfield';
import { GIANTS, buildStanding, giantOf, type Standing, type TreeRegion } from '../src/game/terrain3d/standing';
import { closestPointOnPolyline } from '../src/sim/geometry';
import type { Prop } from '../src/sim/scenery';
import { buildScenery } from '../src/sim/scenery';
import { OBSTACLE, trunkRadius } from '../src/sim/obstacles';
import { RIVER_TERRAIN } from '../src/sim/river-road';
import { TIMBERLINE } from '../src/sim/timberline';
import { VALLEY_TERRAIN } from '../src/sim/valley-road';
import { WILD_TERRAIN } from '../src/sim/wild-mountain';

const giant = (t: { name: string }): boolean => canopyOf(t.name).lift > 0;
/** Trees of the forest: not the stunted krummholz at the treeline. */
const forest = (list: readonly Standing[]): Standing[] => list.filter((t) => !t.name.startsWith('alpine-'));
const share = (list: readonly Standing[]): number => list.filter(giant).length / list.length;
/** How high the lowest bough's tip hangs over the snow, in the follow camera. */
function clearance(t: Standing): number {
  const form = treeForm(t.name)!;
  let u = 0;
  while (u < 1 && crownRadiusAt(t.name, u) <= 0) u += 0.002;
  return u * form.height * t.scale * (t.rise ?? 1) * FIGURE.trees;
}
/** A rider standing tall in the follow camera, helmet and all (a head is about 35 of the field view's units up). */
const RIDER = 40 * FIGURE.follow;

let resort: Standing[] | null = null;
const resortStanding = (): Standing[] => (resort ??= buildStanding(buildScenery(), buildHeightfield()));

describe('giant trees', () => {
  it('stand at about the share asked for on every map, and the Wild Mountain grows the tallest', () => {
    const wild = forest(buildWildStanding());
    const valley = forest(buildValleyStanding());
    const river = forest(buildRiverStanding());
    const all = forest(resortStanding());
    expect(share(wild)).toBeGreaterThanOrEqual(0.24);
    expect(share(wild)).toBeLessThanOrEqual(0.28);
    for (const list of [valley, river, all]) {
      expect(share(list)).toBeGreaterThanOrEqual(0.25);
      expect(share(list)).toBeLessThanOrEqual(0.31);
    }
    // The Wild Mountain's tallest spruce stands more than twice as tall as its tallest plain one.
    const tallest = (list: readonly Standing[], family: string): number => Math.max(...list.filter((t) => crownFamily(t.name) === family).map((t) => t.scale * (t.rise ?? 1)));
    expect(tallest(wild, 'spruce') / tallest(wild.filter((t) => !giant(t)), 'spruce')).toBeGreaterThan(2);
  });

  it('grow 1.5 to 2 times as tall, the Wild Mountain\'s 1.5 to 3 times, the same tree the same every time', () => {
    const regions: TreeRegion[] = ['resort', 'wild', 'valley', 'river'];
    for (const region of regions) {
      const [lo, hi] = GIANTS.grow[region];
      let seen = 0;
      let most = 0;
      for (let k = 0; k < 4000; k++) {
        const tree = { name: ['spruce-0', 'fir-1', 'pine-0', 'old-spruce'][k % 4], x: 37 + k * 13.7, y: 2400 + ((k * 91) % 1700), scale: 0.8 + (k % 7) * 0.08 };
        const g = giantOf(tree, region);
        expect(giantOf(tree, region)).toEqual(g);
        if (g.rise === 1) {
          expect(g).toEqual({ name: tree.name, scale: tree.scale, rise: 1 });
          continue;
        }
        seen++;
        const grow = (g.scale * g.rise) / tree.scale;
        expect(grow).toBeGreaterThanOrEqual(lo - 1e-9);
        expect(grow).toBeLessThanOrEqual(hi + 1e-9);
        most = Math.max(most, grow);
        // Never narrower than the tree it stands for, and taller than it is grown wide.
        expect(g.scale).toBeGreaterThanOrEqual(tree.scale);
        expect(g.rise).toBeGreaterThanOrEqual(1);
        expect(g.name).toBe(GIANT.prefix + tree.name);
      }
      expect(seen).toBeGreaterThan(600);
      expect(most).toBeGreaterThan(hi - 0.1);
    }
    // Young trees and the krummholz never do.
    for (let k = 0; k < 300; k++) {
      expect(giantOf({ name: `young-${k % 2}`, x: k * 31, y: 3000, scale: 1 }, 'wild').rise).toBe(1);
      expect(giantOf({ name: `alpine-${k % 2}`, x: k * 31, y: 3000, scale: 1 }, 'wild').rise).toBe(1);
    }
  });

  it('every tree of the Spruce Line is one, and the timber by the Hourglass Timberline holds more of them', () => {
    const placed = resortStanding().filter((t) => t.fill === 0 && !t.name.startsWith('alpine-'));
    const line = placed.filter((t) => canopyOf(t.name).base === 'old-spruce');
    expect(line.length).toBeGreaterThan(80);
    for (const t of line) expect(giant(t) && t.rise! > 1).toBe(true);
    // Grown as the line's giants grow, whoever asks.
    const [lo, hi] = GIANTS.spruceLine;
    for (let k = 0; k < 200; k++) {
      const g = giantOf({ name: 'old-spruce', x: 900 + k * 7.3, y: 2262, scale: 1 }, 'resort', true);
      expect(g.scale * g.rise).toBeGreaterThanOrEqual(lo - 1e-9);
      expect(g.scale * g.rise).toBeLessThanOrEqual(hi + 1e-9);
    }
    const near = placed.filter((t) => !line.includes(t) && closestPointOnPolyline(t, TIMBERLINE.line).distance < GIANTS.near);
    const away = placed.filter((t) => !line.includes(t) && !near.includes(t));
    expect(near.length).toBeGreaterThan(100);
    expect(share(near)).toBeGreaterThan(share(away) + 0.1);
  });

  it('hold their crowns high enough to ski under, and no giant trunk is drawn wider than the trunk a rider hits', () => {
    const maps: [TreeRegion, { scenery(): readonly Prop[] }][] = [['wild', WILD_TERRAIN], ['valley', VALLEY_TERRAIN], ['river', RIVER_TERRAIN]];
    for (const [region, terrain] of maps) {
      let giants = 0;
      for (const p of terrain.scenery()) {
        if (p.kind === 'rock' || p.kind === 'krummholz') continue;
        const t = { ...wildStandingOf(p, region), x: p.pos.x, y: p.pos.y, fill: 0 as const };
        const g = giant(t);
        const roots = trunkFoot(t.name) * (g ? GIANT.flare : 1) * t.scale * FIGURE.trees;
        expect(roots).toBeLessThanOrEqual(trunkRadius(p) + 1e-9);
        if (!g) continue;
        giants++;
        expect(clearance(t)).toBeGreaterThan(RIDER * 1.8);
      }
      expect(giants).toBeGreaterThan(500);
    }
    for (const t of resortStanding().filter(giant)) expect(clearance(t)).toBeGreaterThan(RIDER * 1.8);
    // What a rider hits is the rules' own, and a giant does not change it.
    expect(trunkRadius({ kind: 'old-spruce', scale: 3 })).toBe(OBSTACLE.oldTrunk);
    expect(trunkRadius({ kind: 'spruce', scale: 0.9 })).toBeCloseTo(OBSTACLE.trunk * 0.9, 9);
  });

  it('is built solid with a bare trunk, a root flare and dead stubs, and its crown only up the top of it', () => {
    for (const base of ['spruce-0', 'spruce-1', 'fir-0', 'fir-1', 'pine-0', 'pine-1', 'old-spruce']) {
      const name = GIANT.prefix + base;
      const mesh = buildTreeMesh(name)!;
      const plain = buildTreeMesh(base)!;
      expect(mesh.height).toBe(plain.height);
      expect(mesh.count).toBeGreaterThan(plain.count);
      // Bare below the lift, crowned above it.
      expect(crownRadiusAt(name, GIANT.lift * 0.8)).toBe(0);
      expect(crownRadiusAt(name, GIANT.lift + (1 - GIANT.lift) * 0.5)).toBeGreaterThan(0);
      expect(crownRadiusAt(base, GIANT.lift * 0.8)).toBeGreaterThan(0);
    }
  });
});
