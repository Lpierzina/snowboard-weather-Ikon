// The trees near the follow camera are solid: a trunk and tiers of boughs, one mesh per kind of tree, built from the
// same forms the far cutouts are painted from. And a squirrel up one sits on a bough of that same mesh.
import { describe, expect, it } from 'vitest';
import { SOLID_TREES } from '../src/game/chase/renderer';
import { TREE3D_FRAG, TREE3D_VERT, TREE_FRAG, TREE_VERT } from '../src/game/chase/shaders';
import { TREE_VERTEX, buildTreeMesh, crownRadiusAt, lowestBough, treeFamily, treeForm, treePerch, treeTurn } from '../src/game/chase/tree-mesh';
import { wildStandingOf } from '../src/game/chase/wild-site';
import { FIGURE } from '../src/game/figure-scale';
import { squirrelInTree } from '../src/game/hunt-view';
import { CROWN_FORMS, canopyOf } from '../src/game/terrain3d/crowns';
import { buildStanding } from '../src/game/terrain3d/standing';
import { buildHeightfield } from '../src/game/terrain3d/heightfield';
import { buildScenery } from '../src/sim/scenery';
import type { Squirrel } from '../src/sim/squirrels';
import { HUNT } from '../src/sim/squirrels';
import { obstaclesIn } from '../src/sim/obstacles';
import { withRegion } from '../src/sim/region';
import { WILD_TERRAIN } from '../src/sim/wild-mountain';

const NAMES = ['spruce-0', 'spruce-1', 'fir-0', 'fir-1', 'pine-0', 'pine-1', 'old-spruce', 'young-0', 'young-1', 'alpine-0', 'alpine-1'];

describe('a solid tree', () => {
  it('is built for every kind of tree on either mountain, at the size its cutout is', () => {
    expect(TREE_VERTEX).toBe(9);
    for (const name of NAMES) {
      const form = treeForm(name)!;
      expect(form, name).toBe(CROWN_FORMS[treeFamily(name)]);
      const mesh = buildTreeMesh(name)!;
      expect(mesh, name).not.toBeNull();
      expect(mesh.width).toBe(form.width);
      expect(mesh.height).toBe(form.height);
      expect(mesh.count % 3).toBe(0);
      expect(mesh.data.length).toBe(mesh.count * TREE_VERTEX);
      // A trunk, a spire and at least four triangles a bough: a real tree, but not a heavy one.
      expect(mesh.count / 3).toBeGreaterThanOrEqual(form.tiers * 8 * 4 + 14);
      expect(mesh.count / 3).toBeLessThan(900);
      let top = -Infinity;
      let reach = 0;
      let snow = 0;
      let green = 0;
      for (let i = 0; i < mesh.data.length; i += TREE_VERTEX) {
        const [x, y, z, nx, ny, nz, r, g, b] = mesh.data.subarray(i, i + TREE_VERTEX);
        for (const v of [x, y, z, nx, ny, nz, r, g, b]) expect(Number.isFinite(v)).toBe(true);
        expect(Math.hypot(nx, ny, nz)).toBeCloseTo(1, 3);
        expect(z).toBeGreaterThanOrEqual(-2);
        top = Math.max(top, z);
        reach = Math.max(reach, Math.hypot(x, y));
        for (const c of [r, g, b]) {
          expect(c).toBeGreaterThanOrEqual(0);
          expect(c).toBeLessThanOrEqual(1);
        }
        if (r > 0.7 && g > 0.75 && b > 0.8) snow++;
        else if (g > r && g > 0.15) green++;
      }
      // As tall as the cutout, and no wider than it by more than its own lean.
      expect(top).toBeGreaterThan(form.height * 0.97);
      expect(top).toBeLessThanOrEqual(form.height + 1.5);
      expect(reach).toBeGreaterThan(form.width * 0.3);
      expect(reach).toBeLessThan(form.width * 0.85);
      // Green boughs with snow lying on them.
      expect(green, name).toBeGreaterThan(mesh.count * 0.4);
      expect(snow, name).toBeGreaterThan(mesh.count * 0.04);
    }
    // Built the same every time, and nothing for a thing that is not a tree.
    expect(Array.from(buildTreeMesh('fir-1')!.data)).toEqual(Array.from(buildTreeMesh('fir-1')!.data));
    expect(buildTreeMesh('rock-0')).toBeNull();
    expect(treeForm('lodge')).toBeNull();
  });

  it('covers every tree the resort and the Wild Mountain stand up', () => {
    const wild = withRegion(WILD_TERRAIN, () => WILD_TERRAIN.scenery().filter((p) => p.kind !== 'rock').map((p) => wildStandingOf(p).name));
    const resort = buildStanding(buildScenery(), buildHeightfield()).map((t) => t.name);
    expect(wild.length).toBeGreaterThan(1000);
    expect(resort.length).toBeGreaterThan(500);
    for (const name of new Set([...wild, ...resort])) expect(buildTreeMesh(name), name).not.toBeNull();
  });

  it('stands its own way round, the same every time, and has a crown that narrows to its tip', () => {
    const a = treeTurn(1200, 3400);
    expect(a).toBe(treeTurn(1200, 3400));
    expect(a).toBeGreaterThanOrEqual(0);
    expect(a).toBeLessThan(Math.PI * 2);
    const turns = new Set<number>();
    for (let i = 0; i < 40; i++) turns.add(Math.round(treeTurn(1000 + i * 37, 2000 + i * 53) * 10));
    expect(turns.size).toBeGreaterThan(20);
    for (const name of NAMES) {
      const low = lowestBough(name);
      expect(low).toBeGreaterThan(0.05);
      expect(low).toBeLessThan(0.4);
      expect(crownRadiusAt(name, low)).toBeGreaterThan(treeForm(name)!.width * 0.3);
      expect(crownRadiusAt(name, 0.6)).toBeLessThan(crownRadiusAt(name, low));
      expect(crownRadiusAt(name, 0.6)).toBeGreaterThan(0);
      expect(crownRadiusAt(name, 1)).toBe(0);
      // Bare trunk under the lowest boughs, except where they hang to the snow.
      if (low > 0.2) expect(crownRadiusAt(name, 0)).toBe(0);
    }
  });

  it('is handed over from the cutout across a band, at a range that shortens on a slow machine', () => {
    expect(SOLID_TREES.reach).toBeGreaterThan(SOLID_TREES.low);
    expect(SOLID_TREES.low).toBeGreaterThan(SOLID_TREES.software);
    expect(SOLID_TREES.software).toBeGreaterThanOrEqual(250);
    expect(SOLID_TREES.slack).toBeGreaterThan(70);
    // Both programmes fade over the same band inside the same reach, one out and one in, and thin alike in front of Moxie.
    for (const src of [TREE_VERT, TREE3D_VERT]) {
      expect(src).toMatch(/uniform vec3 uNear;/);
      expect(src).toMatch(/smoothstep\(uNear\.z - 70\.0, uNear\.z, /);
    }
    expect(TREE_FRAG).toMatch(/\* vFar/);
    expect(TREE3D_FRAG).toMatch(/\* vNearness/);
    for (const src of [TREE_FRAG, TREE3D_FRAG]) expect(src).toMatch(/0\.16 \+ 0\.84 \* smoothstep\(0\.09, 0\.27, away\), vAhead/);
  });
});

describe('a perch', () => {
  it('is on a bough on the side asked for, at about the height asked for, inside the crown', () => {
    for (const name of NAMES) {
      const form = treeForm(name)!;
      for (const side of [0, 1.3, 2.6, -2.1, -0.7]) {
        const p = treePerch(name, side, 0.3)!;
        expect(p).not.toBeNull();
        const out = Math.hypot(p.x, p.y);
        expect(out).toBeGreaterThan(2);
        expect(out).toBeLessThan(form.width * 0.6);
        expect(p.z).toBeGreaterThan(form.height * 0.08);
        expect(p.z).toBeLessThan(form.height * 0.6);
        // Within a bough's width of the side asked for: there are eight boughs round a tier.
        const off = Math.atan2(Math.sin(Math.atan2(p.y, p.x) - side), Math.cos(Math.atan2(p.y, p.x) - side));
        expect(Math.abs(off)).toBeLessThan(Math.PI / 4 + 0.35);
      }
      expect(treePerch(name, 0, 0.3)).not.toEqual(treePerch(name, Math.PI, 0.3));
    }
    expect(treePerch('rock-1', 0, 0.3)).toBeNull();
  });

  it('a squirrel goes up the side of the trunk Moxie is on and out along a bough of the tree as it is drawn', () => {
    // The first plain tree in the stand and the first giant there (its crown lifted up its bare trunk).
    const trees = withRegion(WILD_TERRAIN, () => obstaclesIn(1800, 5200, 2600, 5800).filter((o) => o.kind === 'tree'));
    const plain = trees.find((t) => wildStandingOf(WILD_TERRAIN.scenery()[t.prop]).rise === 1);
    const giant = trees.find((t) => wildStandingOf(WILD_TERRAIN.scenery()[t.prop]).rise > 1);
    expect(plain).toBeDefined();
    expect(giant).toBeDefined();
    for (const tree of [plain!, giant!]) {
      const prop = WILD_TERRAIN.scenery()[tree.prop];
      const standing = wildStandingOf(prop);
      const form = treeForm(standing.name)!;
      const scale = standing.scale * FIGURE.trees;
      // As tall as it is drawn: a giant stands taller than it is wide.
      const tall = form.height * scale * standing.rise;
      const lift = canopyOf(standing.name).lift;
      const side = 0.9;
      const q = { mode: 'climb', tree: { prop: tree.prop, pos: tree.pos, r: tree.r, scale: prop.scale }, side, up: (HUNT.perch.up[0] + HUNT.perch.up[1]) / 2, climbed: 0, t: 0 } as unknown as Squirrel;
      // The foot of the trunk, on her side of it.
      const foot = squirrelInTree(q)!;
      expect(foot.world.h).toBe(0);
      expect(foot.map.up).toBe(0);
      expect(Math.hypot(foot.world.x - prop.pos.x, foot.world.y - prop.pos.y)).toBeLessThan(6);
      expect((foot.world.x - prop.pos.x) * Math.cos(side) + (foot.world.y - prop.pos.y) * Math.sin(side)).toBeGreaterThan(0);
      // Half way up, then the top of the climb: straight up the trunk.
      q.climbed = 0.5;
      const half = squirrelInTree(q)!;
      q.climbed = 1;
      const top = squirrelInTree(q)!;
      expect(half.world.h).toBeCloseTo(top.world.h / 2, 5);
      expect(top.world.h).toBeCloseTo(q.up * tall, 5);
      expect([half.world.x, half.world.y]).toEqual([foot.world.x, foot.world.y]);
      expect(top.map.up).toBeGreaterThan(20);
      // Treed: out along a bough, still on her side, in among the lower boughs, and it stays there.
      q.mode = 'treed';
      q.t = 0;
      const start = squirrelInTree(q)!;
      expect(start.world.h).toBeCloseTo(top.world.h, 5);
      q.t = 5;
      const perched = squirrelInTree(q)!;
      q.t = 60;
      expect(squirrelInTree(q)).toEqual(perched);
      const out = Math.hypot(perched.world.x - prop.pos.x, perched.world.y - prop.pos.y);
      expect(out).toBeGreaterThan(Math.hypot(top.world.x - prop.pos.x, top.world.y - prop.pos.y));
      expect(out).toBeLessThan(form.width * 0.6 * scale);
      expect((perched.world.x - prop.pos.x) * Math.cos(side) + (perched.world.y - prop.pos.y) * Math.sin(side)).toBeGreaterThan(0);
      // Among the lower boughs: of a giant, the lower boughs of its lifted crown.
      expect(perched.world.h).toBeGreaterThan(tall * (lift * 0.9 + 0.08));
      expect(perched.world.h).toBeLessThan(tall * (lift + (1 - lift) * 0.6));
      // On the Classic map it is up the picture of the same tree, and not above its top.
      expect(perched.map.up).toBeGreaterThan(8);
      expect(perched.map.up).toBeLessThan(100 * prop.scale);
      expect(Math.abs(perched.map.x - prop.pos.x)).toBeLessThan(32 * prop.scale);
      // No tree, no perch.
      expect(squirrelInTree({ ...q, tree: null } as Squirrel)).toBeNull();
    }
  });
});
