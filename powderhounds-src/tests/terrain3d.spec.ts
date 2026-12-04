// The Dimensional Map's arithmetic: the height grid and the camera that lays the world on the map and
// takes a click back. What the scene and the HUD rely on is pinned here: a place on the mountain lands
// on one place on the map, and a click on it comes back to the same place, in either map view.

import { beforeAll, describe, expect, test } from 'vitest';
import { RESORT_BOUNDS } from '../src/sim/relief';
import { EDGES, LANDMARKS, LIFT, NODES, PLAY_BOUNDS, WORLD, ZONES, routeClearance, zoneAt } from '../src/sim/resort';
import type { LandmarkId, ZoneId } from '../src/sim/resort';
import { terrainHeight } from '../src/sim/terrain-height';
import type { Heightfield } from '../src/game/terrain3d/heightfield';
import { Axis, CELL, SKIRT, buildHeightfield, shadeHeightfield } from '../src/game/terrain3d/heightfield';
import { PICK, clickMiss, findHiddenRoutes, resolveTap } from '../src/game/terrain3d/pick';
import { MapProjection, VIEW } from '../src/game/terrain3d/projection';
import type { Visibility } from '../src/game/terrain3d/visibility';
import { OCCLUSION, buildVisibility } from '../src/game/terrain3d/visibility';

let field: Heightfield;
let projection: MapProjection;
let visibility: Visibility;

beforeAll(() => {
  field = buildHeightfield();
  projection = new MapProjection(field);
  visibility = buildVisibility(field, projection);
});

/** How far a click on a place lands from it, in world units. Infinite where the click meets the sky. */
function clickError(p: { x: number; y: number }): number {
  const at = projection.ground(p.x, p.y);
  const back = projection.unproject(at.x, at.y);
  return back ? Math.hypot(back.x - p.x, back.y - p.y) : Infinity;
}

describe('Axis', () => {
  test('runs from end to end in whole cells, fine in the middle', () => {
    const axis = new Axis(-2800, -400, 3600, 6000, 12, 30);
    expect(axis.coords[0]).toBe(-2800);
    expect(axis.coords[axis.count - 1]).toBe(6000);
    for (let i = 1; i < axis.count; i++) expect(axis.coords[i]).toBeGreaterThan(axis.coords[i - 1]);
    const at = Math.floor(axis.index(1000));
    expect(axis.coords[at + 1] - axis.coords[at]).toBeLessThan(13);
    expect(axis.coords[1] - axis.coords[0]).toBeGreaterThan(25);
  });

  test('index is exact at every grid line and clamps past the ends', () => {
    const axis = new Axis(-900, -300, 5000, 6300, 12, 30);
    for (let i = 0; i < axis.count - 1; i += 7) expect(axis.index(axis.coords[i])).toBeCloseTo(i, 3);
    expect(axis.index(-5000)).toBe(0);
    expect(axis.index(99999)).toBeLessThan(axis.count - 1);
  });
});

describe('heightfield', () => {
  test('covers the world and the foothills around it', () => {
    expect(field.xs.lo).toBe(-SKIRT.left);
    expect(field.xs.hi).toBe(WORLD.width + SKIRT.right);
    expect(field.ys.lo).toBe(-SKIRT.top);
    expect(field.ys.hi).toBe(WORLD.height + SKIRT.bottom);
    expect(field.heights.length).toBe(field.nx * field.ny);
    expect(field.maxHeight - field.minHeight).toBeGreaterThan(2000);
  });

  test('holds terrainHeight at its grid points', () => {
    for (let j = 3; j < field.ny; j += 41) {
      for (let i = 5; i < field.nx; i += 37) {
        const x = field.xs.coords[i];
        const y = field.ys.coords[j];
        expect(field.heights[j * field.nx + i]).toBeCloseTo(terrainHeight(x, y), 1);
        expect(field.sample(x, y)).toBeCloseTo(terrainHeight(x, y), 0);
      }
    }
  });

  test('follows the mountain between grid points on the resort', () => {
    let worst = 0;
    let sum = 0;
    let n = 0;
    for (let y = PLAY_BOUNDS.minY; y <= PLAY_BOUNDS.maxY; y += 53) {
      for (let x = PLAY_BOUNDS.minX; x <= PLAY_BOUNDS.maxX; x += 47) {
        const d = Math.abs(field.sample(x, y) - terrainHeight(x, y));
        worst = Math.max(worst, d);
        sum += d;
        n++;
      }
    }
    // A fine cell is 12 m: the grid is within a metre on average and within a few on the sharpest rock.
    expect(CELL.fine).toBeLessThanOrEqual(12);
    expect(sum / n).toBeLessThan(1);
    expect(worst).toBeLessThan(12);
  });

  test('shading gives every grid point a unit normal, an occlusion and a sunlight value', () => {
    const sun = { x: 0.74, up: 0.44, y: 0.5 };
    const length = Math.hypot(sun.x, sun.up, sun.y);
    const shading = shadeHeightfield(field, VIEW.exaggeration, { x: sun.x / length, up: sun.up / length, y: sun.y / length });
    expect(shading.normals.length).toBe(field.nx * field.ny * 3);
    expect(shading.sunlight.length).toBe(field.nx * field.ny);
    expect(shading.occlusion.length).toBe(field.nx * field.ny);
    let lit = 0;
    let shadowed = 0;
    for (let i = 0; i < shading.sunlight.length; i += 97) {
      const k = i * 3;
      expect(Math.hypot(shading.normals[k], shading.normals[k + 1], shading.normals[k + 2])).toBeGreaterThan(120);
      if (shading.sunlight[i] > 200) lit++;
      if (shading.sunlight[i] < 60) shadowed++;
    }
    // A low sun: most of the mountain is lit, and the relief throws real shadows across some of it.
    expect(lit).toBeGreaterThan(shadowed);
    expect(shadowed).toBeGreaterThan(50);
  });
});

describe('MapProjection', () => {
  test('the classic map is the world itself', () => {
    expect(projection.warp(1234, 2345, 0)).toEqual({ x: 1234, y: 2345 });
    expect(projection.unwarp(1234, 2345, 0)).toEqual({ x: 1234, y: 2345 });
    expect(projection.worldBoxAt(0)).toEqual({ minX: 0, maxX: WORLD.width, minY: 0, maxY: WORLD.height });
    expect(projection.resortBoxAt(0)).toEqual({ ...RESORT_BOUNDS });
  });

  test('the focus stays where it is when the view changes', () => {
    const at = projection.ground(VIEW.focus.x, VIEW.focus.y);
    expect(at.x).toBeCloseTo(VIEW.focus.x, 6);
    expect(at.y).toBeCloseTo(VIEW.focus.y, 6);
    expect(projection.scaleAt(VIEW.focus.x, VIEW.focus.y)).toBeCloseTo(1, 6);
  });

  test('height shows: higher ground is drawn higher on the map, and nearer ground larger', () => {
    const low = projection.project(1600, 2500, 800);
    const high = projection.project(1600, 2500, 1100);
    expect(low.y - high.y).toBeGreaterThan(250);
    expect(projection.scaleAt(1600, 4600)).toBeGreaterThan(projection.scaleAt(1600, 700));
    // Up the lift line the map climbs the screen all the way: the summit is above everything below it.
    let last = Infinity;
    for (let k = 0; k <= 40; k++) {
      const x = LIFT.base.x + ((LIFT.top.x - LIFT.base.x) * k) / 40;
      const y = LIFT.base.y + ((LIFT.top.y - LIFT.base.y) * k) / 40;
      const on = projection.ground(x, y);
      expect(on.y).toBeLessThan(last);
      last = on.y;
    }
  });

  test('relief is seen from the side: a wall of the gully takes up screen that flat ground would not', () => {
    // Across Hourglass Gully at the pinch, the distance up the map from floor to wall top is mostly height.
    const floor = projection.ground(414, 1330);
    const flat = projection.project(414, 1330 - 1, field.sample(414, 1330));
    const perMetreOfGround = floor.y - flat.y;
    const perMetreOfHeight = floor.y - projection.project(414, 1330, field.sample(414, 1330) + 1).y;
    expect(perMetreOfHeight).toBeGreaterThan(perMetreOfGround * 1.5);
  });

  test('a click on any landmark, route node or zone name comes back to that place', () => {
    for (const id of Object.keys(LANDMARKS) as LandmarkId[]) expect(clickError(LANDMARKS[id].pos), id).toBeLessThan(2);
    for (const [id, node] of Object.entries(NODES)) expect(clickError(node), id).toBeLessThan(2);
    for (const id of Object.keys(ZONES) as ZoneId[]) expect(clickError(ZONES[id].anchor), id).toBeLessThan(2);
  });

  test('nearly all of every route and of the playable mountain can be seen and clicked', () => {
    let total = 0;
    let hidden = 0;
    for (const edge of EDGES) {
      for (let i = 0; i < edge.points.length - 1; i++) {
        for (let k = 0; k < 20; k++) {
          const p = { x: edge.points[i].x + ((edge.points[i + 1].x - edge.points[i].x) * k) / 20, y: edge.points[i].y + ((edge.points[i + 1].y - edge.points[i].y) * k) / 20 };
          total++;
          if (clickError(p) > 6) hidden++;
        }
      }
    }
    // A short stretch of the Bowl Traverse passes behind the Hourglass Wall. Nothing else on the network is hidden.
    expect(hidden / total).toBeLessThan(0.03);

    let all = 0;
    let behind = 0;
    for (let y = PLAY_BOUNDS.minY; y <= PLAY_BOUNDS.maxY; y += 40) {
      for (let x = PLAY_BOUNDS.minX; x <= PLAY_BOUNDS.maxX; x += 40) {
        all++;
        if (clickError({ x, y }) > 8) behind++;
      }
    }
    expect(behind / all).toBeLessThan(0.02);
  });

  test('part-way through the change of view a click still comes back to a place that is drawn there', () => {
    const ids = Object.keys(LANDMARKS) as LandmarkId[];
    for (const t of [0.15, 0.5, 0.85]) {
      let same = 0;
      for (const id of ids) {
        const p = LANDMARKS[id].pos;
        const on = projection.warp(p.x, p.y, t);
        const back = projection.unwarp(on.x, on.y, t) as { x: number; y: number };
        expect(back, `${id} at ${t}`).not.toBeNull();
        // Whatever comes back is drawn at the point that was clicked.
        const again = projection.warp(back.x, back.y, t);
        expect(Math.hypot(again.x - on.x, again.y - on.y), `${id} at ${t}`).toBeLessThan(0.5);
        if (Math.hypot(back.x - p.x, back.y - p.y) < 1) same++;
      }
      // Half-turned, a steep face can lie over the ground behind it, so a click there has two answers.
      // That is a few places for a fraction of a second; everywhere else the answer is the place itself.
      expect(same / ids.length, `at ${t}`).toBeGreaterThan(0.9);
    }
  });

  test('above the skyline there is nothing to click', () => {
    expect(projection.unproject(1600, projection.worldBox.minY - 900)).toBeNull();
    expect(projection.unwarp(1600, projection.worldBox.minY - 900, 1)).toBeNull();
  });

  test('the fitted Dimensional Map shows the whole resort with sky above the peaks', () => {
    const box = projection.resortBoxAt(1);
    for (const id of Object.keys(LANDMARKS) as LandmarkId[]) {
      const on = projection.ground(LANDMARKS[id].pos.x, LANDMARKS[id].pos.y);
      expect(on.x).toBeGreaterThan(box.minX);
      expect(on.x).toBeLessThan(box.maxX);
      expect(on.y).toBeGreaterThan(box.minY + VIEW.headroom * 0.5);
      expect(on.y).toBeLessThan(box.maxY);
    }
    // Something lifted off the snow is drawn above its place on it.
    expect(projection.warp(1700, 2500, 1, undefined, 100).y).toBeLessThan(projection.warp(1700, 2500, 1).y - 80);
  });
});

describe('what the camera cannot see', () => {
  const onRoute = (p: { x: number; y: number }): boolean => routeClearance(p) >= 0;
  const matters = (p: { x: number; y: number }): boolean => zoneAt(p) !== null || routeClearance(p) >= 0;

  /**
   * The first ground under a map point, found without the ray: north a metre at a time along the line of ground
   * that is drawn in this column of the map, to the first place drawn as high as the point.
   */
  function firstGround(ax: number, ay: number): { x: number; y: number } | null {
    const at = { x: 0, y: 0 };
    let x = ax;
    let prev: { x: number; y: number; below: number } | null = null;
    for (let y = projection.worldBox.maxY; y >= projection.worldBox.minY; y -= 1) {
      for (let k = 0; k < 3; k++) x += (ax - projection.ground(x, y, at).x) / projection.scaleAt(x, y);
      if (x < projection.worldBox.minX || x > projection.worldBox.maxX) {
        prev = null;
        continue;
      }
      const below = projection.ground(x, y, at).y - ay;
      if (prev && prev.below > 0 && below <= 0) {
        const f = prev.below / (prev.below - below);
        return { x: prev.x + (x - prev.x) * f, y: prev.y + (y - prev.y) * f };
      }
      if (!prev && below <= 0) return null;
      prev = { x, y, below };
    }
    return null;
  }

  test('a click just over a crest lands on the ground behind it, not somewhere past a ridge the walk stepped over', () => {
    // Every crest on the playable mountain: seen ground with hidden ground directly north of it.
    const { nx, ny, xs, ys } = field;
    const at = { x: 0, y: 0 };
    let taps = 0;
    for (let i = 4; i < nx - 4; i++) {
      for (let j = 2; j < ny - 2; j++) {
        const x = xs.coords[i];
        const y = ys.coords[j];
        if (x < PLAY_BOUNDS.minX || x > PLAY_BOUNDS.maxX || y < PLAY_BOUNDS.minY || y > PLAY_BOUNDS.maxY) continue;
        if (visibility.cover[j * nx + i] > 0.5 || visibility.cover[(j - 1) * nx + i] <= 6) continue;
        projection.ground(x, y, at);
        for (const above of [0.5, 2, 5]) {
          const hit = projection.unproject(at.x, at.y - above);
          const want = firstGround(at.x, at.y - above);
          expect(hit === null, `crest at ${Math.round(x)},${Math.round(y)}`).toBe(want === null);
          if (hit && want) expect(Math.hypot(hit.x - want.x, hit.y - want.y), `crest at ${Math.round(x)},${Math.round(y)}, ${above} above`).toBeLessThan(1);
          taps++;
        }
      }
    }
    expect(taps).toBeGreaterThan(150);
  });

  test('a line of sight meets the ground going in and coming out, in order, and every meeting is drawn under the same point', () => {
    const box = projection.resortBoxAt(1);
    const at = { x: 0, y: 0 };
    let lines = 0;
    let behind = 0;
    let firstHidden = 0;
    for (let gy = 0; gy < 50; gy++) {
      for (let gx = 0; gx < 40; gx++) {
        const ax = box.minX + ((box.maxX - box.minX) * (gx + 0.5)) / 40;
        const ay = box.minY + ((box.maxY - box.minY) * (gy + 0.5)) / 50;
        const hits = projection.sightline(ax, ay);
        const first = projection.unproject(ax, ay);
        expect(first === null).toBe(hits.length === 0);
        if (!first) continue;
        lines++;
        expect(Math.hypot(first.x - hits[0].x, first.y - hits[0].y)).toBeLessThan(1e-6);
        if (visibility.hidden(hits[0].x, hits[0].y)) firstHidden++;
        hits.forEach((hit, k) => {
          expect(hit.facing).toBe(k % 2 === 0);
          if (k > 0) expect(hit.depth).toBeGreaterThan(hits[k - 1].depth);
          projection.ground(hit.x, hit.y, at);
          expect(Math.hypot(at.x - ax, at.y - ay)).toBeLessThan(0.05);
          // Ground met again further along is behind the ground met first: the horizon pass says so too.
          if (k > 0 && hit.facing) {
            behind++;
            expect(visibility.coverAt(hit.x, hit.y)).toBeGreaterThan(0.5);
          }
        });
      }
    }
    expect(lines).toBeGreaterThan(1500);
    expect(behind).toBeGreaterThan(0);
    // The first ground met is ground the camera sees. The horizon is kept in columns, so a point or two on a crest may differ.
    expect(firstHidden / lines).toBeLessThan(0.005);
  });

  test('the horizon pass and the click agree on which ground is hidden, and it is little of the mountain', () => {
    let all = 0;
    let hidden = 0;
    let differ = 0;
    for (let y = PLAY_BOUNDS.minY; y <= PLAY_BOUNDS.maxY; y += 25) {
      for (let x = PLAY_BOUNDS.minX; x <= PLAY_BOUNDS.maxX; x += 25) {
        all++;
        const missed = clickMiss(projection, x, y) > 8;
        if (visibility.hidden(x, y)) hidden++;
        if (missed !== visibility.hidden(x, y)) differ++;
      }
    }
    expect(hidden / all).toBeGreaterThan(0.005);
    expect(hidden / all).toBeLessThan(0.02);
    expect(differ / all).toBeLessThan(0.01);
  });

  test('no landmark, route node or zone name stands on hidden ground', () => {
    for (const id of Object.keys(LANDMARKS) as LandmarkId[]) expect(visibility.coverAt(LANDMARKS[id].pos.x, LANDMARKS[id].pos.y), id).toBeLessThan(OCCLUSION.seen);
    for (const [id, node] of Object.entries(NODES)) expect(visibility.coverAt(node.x, node.y), id).toBeLessThan(OCCLUSION.seen);
    for (const id of Object.keys(ZONES) as ZoneId[]) expect(visibility.coverAt(ZONES[id].anchor.x, ZONES[id].anchor.y), id).toBeLessThan(OCCLUSION.seen);
  });

  test('the one hidden stretch of the network is on the Bowl Traverse, and a tap on where it is drawn goes to a route', () => {
    const hidden = findHiddenRoutes(projection, EDGES);
    expect([...hidden.length.keys()]).toEqual(['bowl-traverse']);
    const metres = hidden.length.get('bowl-traverse') as number;
    expect(metres).toBeGreaterThan(150);
    expect(metres).toBeLessThan(250);
    let direct = 0;
    for (const p of hidden.points) {
      expect(clickMiss(projection, p.x, p.y)).toBeGreaterThan(PICK.miss);
      // The point is on the line of sight through the place it is drawn, behind the ground met first.
      const hits = projection.sightline(p.ax, p.ay);
      expect(hits.findIndex((h) => Math.hypot(h.x - p.x, h.y - p.y) < 1)).toBeGreaterThanOrEqual(1);
      const tap = resolveTap(projection, hidden, p.ax, p.ay, 10, onRoute, matters);
      expect(tap.pos).not.toBeNull();
      const pos = tap.pos as { x: number; y: number };
      expect(onRoute(pos)).toBe(true);
      if (tap.behind) {
        // The tap went to the hidden stretch: exactly a point of the route that is drawn within reach of the tap.
        expect(tap.behind).toBe('Bowl Traverse');
        const taken = hidden.points.find((q) => q.x === pos.x && q.y === pos.y);
        expect(taken).toBeDefined();
        expect(Math.hypot((taken as { ax: number }).ax - p.ax, (taken as { ay: number }).ay - p.ay)).toBeLessThanOrEqual(10);
        direct++;
      } else {
        // The route's own groomed width is what is seen under the tap: that is where the tap goes, with nothing moved.
        expect(Math.hypot(pos.x - hits[0].x, pos.y - hits[0].y)).toBeLessThan(1e-6);
      }
    }
    expect(direct / hidden.points.length).toBeGreaterThan(0.8);
  });

  test('away from that drawn line a tap is for the ground that is seen, and says when more lies behind it', () => {
    const hidden = findHiddenRoutes(projection, EDGES);
    // Open snow, a route in plain view, and the sky.
    for (const id of ['north-bowl', 'kestrel-chutes', 'spruce-glades'] as ZoneId[]) {
      const on = projection.ground(ZONES[id].anchor.x, ZONES[id].anchor.y);
      const tap = resolveTap(projection, hidden, on.x, on.y, 10, onRoute, matters);
      expect(tap.behind).toBeNull();
      expect(Math.hypot((tap.pos as { x: number }).x - ZONES[id].anchor.x, (tap.pos as { y: number }).y - ZONES[id].anchor.y), id).toBeLessThan(2);
    }
    const sky = resolveTap(projection, hidden, 1600, projection.worldBox.minY - 900, 10, onRoute, matters);
    expect(sky).toEqual({ pos: null, behind: null, shadows: false });
    // Out of reach of the drawn line, above it on the map: the near slope, with the hidden bowl behind it.
    let shadowed = 0;
    for (const p of hidden.points) {
      const tap = resolveTap(projection, hidden, p.ax, p.ay - 40, 10, onRoute, matters);
      if (tap.behind !== null) continue;
      const first = projection.unproject(p.ax, p.ay - 40);
      expect(tap.pos).toEqual(first);
      if (tap.shadows) shadowed++;
    }
    expect(shadowed).toBeGreaterThan(0);
  });
});
