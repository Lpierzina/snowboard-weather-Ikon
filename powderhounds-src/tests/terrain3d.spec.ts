// The Dimensional Map's arithmetic: the height grid and the camera that lays the world on the map and
// takes a click back. What the scene and the HUD rely on is pinned here: a place on the mountain lands
// on one place on the map, and a click on it comes back to the same place, in either map view.

import { beforeAll, describe, expect, test } from 'vitest';
import { RESORT_BOUNDS } from '../src/sim/relief';
import { EDGES, LANDMARKS, LIFT, NODES, PLAY_BOUNDS, WORLD, ZONES } from '../src/sim/resort';
import type { LandmarkId, ZoneId } from '../src/sim/resort';
import { terrainHeight } from '../src/sim/terrain-height';
import { HOURGLASS_PRESETS } from '../src/sim/tour-hourglass';
import type { Heightfield } from '../src/game/terrain3d/heightfield';
import { Axis, CELL, SKIRT, buildHeightfield, shadeHeightfield } from '../src/game/terrain3d/heightfield';
import { CAMERA_PRESETS, MapProjection, VIEW } from '../src/game/terrain3d/projection';

let field: Heightfield;
let projection: MapProjection;

beforeAll(() => {
  field = buildHeightfield();
  projection = new MapProjection(field);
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
    let worstAt = '';
    let sum = 0;
    let n = 0;
    for (let y = PLAY_BOUNDS.minY; y <= PLAY_BOUNDS.maxY; y += 53) {
      for (let x = PLAY_BOUNDS.minX; x <= PLAY_BOUNDS.maxX; x += 47) {
        const d = Math.abs(field.sample(x, y) - terrainHeight(x, y));
        if (d > worst) {
          worst = d;
          worstAt = `${x},${y}`;
        }
        sum += d;
        n++;
      }
    }
    // A fine cell is 12 m: the grid is within a metre on average and within a few on the sharpest rock.
    expect(CELL.fine).toBeLessThanOrEqual(12);
    expect(sum / n).toBeLessThan(1);
    expect(worst, `largest interpolation error at ${worstAt}`).toBeLessThan(12);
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
  test('the fitted alpine composition opens up the upper resort without stretching its axes', () => {
    const legacy = new MapProjection(field, CAMERA_PRESETS.legacy);
    const screenSpan = (camera: MapProjection): number => {
      const box = camera.resortBox;
      const fit = Math.min(1366 / (box.maxX - box.minX), 900 / (box.maxY - box.minY));
      const gully = camera.ground(ZONES.hourglass.anchor.x, ZONES.hourglass.anchor.y);
      const kestrel = camera.ground(ZONES['kestrel-chutes'].anchor.x, ZONES['kestrel-chutes'].anchor.y);
      return (kestrel.x - gully.x) * fit;
    };
    expect(screenSpan(projection)).toBeGreaterThan(screenSpan(legacy) * 1.15);
    expect(projection.warp(1200, 1300, 0)).toEqual(legacy.warp(1200, 1300, 0));
    expect(projection.resortBoxAt(0)).toEqual(legacy.resortBoxAt(0));
  });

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
    const hiddenSpans = new Map<string, number>();
    for (const edge of EDGES) {
      for (let i = 0; i < edge.points.length - 1; i++) {
        for (let k = 0; k < 20; k++) {
          const p = { x: edge.points[i].x + ((edge.points[i + 1].x - edge.points[i].x) * k) / 20, y: edge.points[i].y + ((edge.points[i + 1].y - edge.points[i].y) * k) / 20 };
          total++;
          if (clickError(p) > 6) {
            hidden++;
            hiddenSpans.set(edge.id, (hiddenSpans.get(edge.id) ?? 0) + 1);
          }
        }
      }
    }
    // A short stretch of the Bowl Traverse passes behind the Hourglass Wall. Nothing else on the network is hidden.
    expect(hidden / total, `${JSON.stringify([...hiddenSpans])}`).toBeLessThan(0.03);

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

  test('reports every terrain intersection where a route folds behind a nearer slope', () => {
    let hidden: { x: number; y: number } | null = null;
    for (const edge of EDGES) {
      for (let i = 0; i < edge.points.length - 1 && !hidden; i++) {
        for (let k = 0; k <= 40; k++) {
          const p = {
            x: edge.points[i].x + ((edge.points[i + 1].x - edge.points[i].x) * k) / 40,
            y: edge.points[i].y + ((edge.points[i + 1].y - edge.points[i].y) * k) / 40,
          };
          if (clickError(p) > 20) {
            hidden = p;
            break;
          }
        }
      }
      if (hidden) break;
    }
    expect(hidden).not.toBeNull();
    const p = hidden as { x: number; y: number };
    const on = projection.ground(p.x, p.y);
    const hits = projection.intersections(on.x, on.y);
    expect(hits.length, JSON.stringify({ p, on, hits })).toBeGreaterThan(1);
    expect(Math.hypot(hits[0].x - p.x, hits[0].y - p.y)).toBeGreaterThan(20);
    expect(hits.some((hit) => Math.hypot(hit.x - p.x, hit.y - p.y) < 3)).toBe(true);
    expect(projection.visible(p.x, p.y)).toBe(false);
    expect(projection.visible(hits[0].x, hits[0].y)).toBe(true);
  });

  test('identifies the occluded part of the Hourglass Rope Gate line for a Classic 2D fallback', () => {
    const route = HOURGLASS_PRESETS.find((preset) => preset.id === 'rope-gate')!.points;
    let hidden = 0;
    for (let i = 0; i < route.length - 1; i++) {
      for (let k = 0; k <= 20; k++) {
        const p = {
          x: route[i].pos.x + ((route[i + 1].pos.x - route[i].pos.x) * k) / 20,
          y: route[i].pos.y + ((route[i + 1].pos.y - route[i].pos.y) * k) / 20,
        };
        if (clickError(p) > 8) hidden++;
      }
    }
    expect(hidden).toBeGreaterThan(0);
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
