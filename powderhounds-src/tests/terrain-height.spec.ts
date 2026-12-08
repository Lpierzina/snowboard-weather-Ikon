// The height model the Dimensional Map is built from. It has to make the named terrain a shape and not a
// shade, and it must not change the mountain the rules know: the same zones, routes and relief.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import { pointInPolygon } from '../src/sim/geometry';
import { crestY, elevation } from '../src/sim/relief';
import { EDGES, KESTREL_RIBS, LANDMARKS, NODES, PLAY_BOUNDS, ROCKS, ZONES, gullyFloor, zoneAt } from '../src/sim/resort';
import type { LandmarkId, ZoneId } from '../src/sim/resort';
import { SCULPT, rockAt, terrainHeight } from '../src/sim/terrain-height';

const sculpt = (x: number, y: number): number => terrainHeight(x, y) - elevation(x, y);

/** Every route, sampled every few metres. */
function routePoints(): { x: number; y: number }[] {
  const out: { x: number; y: number }[] = [];
  for (const edge of EDGES) {
    for (let i = 0; i < edge.points.length - 1; i++) {
      const a = edge.points[i];
      const b = edge.points[i + 1];
      const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 12));
      for (let k = 0; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
    }
  }
  return out;
}

describe('terrainHeight', () => {
  test('is a function of the place and nothing else', () => {
    for (const p of [{ x: 1185, y: 1130 }, { x: 410, y: 1330 }, { x: 2550, y: 960 }, { x: -1200, y: 300 }, { x: 4100, y: 5200 }]) {
      const h = terrainHeight(p.x, p.y);
      expect(Number.isFinite(h)).toBe(true);
      expect(terrainHeight(p.x, p.y)).toBe(h);
    }
  });

  test('the mountain still climbs from the base to the summit ridge', () => {
    const base = terrainHeight(LANDMARKS['base-lodge'].pos.x, LANDMARKS['base-lodge'].pos.y);
    const cache = terrainHeight(LANDMARKS['timberline-cache'].pos.x, LANDMARKS['timberline-cache'].pos.y);
    const summit = terrainHeight(LANDMARKS['summit-station'].pos.x, LANDMARKS['summit-station'].pos.y);
    expect(cache - base).toBeGreaterThan(400);
    expect(summit - cache).toBeGreaterThan(400);
  });

  test('North Bowl is a bowl: ridges on three sides and an opening downhill', () => {
    const floor = terrainHeight(1185, 1130);
    const west = terrainHeight(595, 1100);
    const east = terrainHeight(1775, 1100);
    const headwall = terrainHeight(1185, 520);
    const opening = terrainHeight(1185, 1750);
    expect(west - floor).toBeGreaterThan(150);
    expect(east - floor).toBeGreaterThan(150);
    expect(headwall - floor).toBeGreaterThan(400);
    // The way out is the low side: no rim to climb.
    expect(opening).toBeLessThan(floor + 8);
    // Every row across the basin is lower in the middle than on either shoulder.
    for (const y of [900, 1000, 1100, 1200, 1300]) {
      expect(terrainHeight(600, y) - terrainHeight(1185, y), `west shoulder at ${y}`).toBeGreaterThan(120);
      expect(terrainHeight(1770, y) - terrainHeight(1185, y), `east shoulder at ${y}`).toBeGreaterThan(120);
    }
    // The sculpting deepens the basin the relief already had; it does not invent one.
    expect(sculpt(1185, 1130)).toBeLessThan(0);
    expect(sculpt(1185, 1130)).toBeGreaterThan(-SCULPT.bowl.depth - 1);
  });

  test('Hourglass Gully is a chute between rock: a cut floor, banks on both sides, a wall on each', () => {
    for (const y of [800, 1000, 1200, 1330, 1500, 1800, 2100]) {
      const g = gullyFloor(y);
      const floor = terrainHeight(g.x, y);
      const westBank = terrainHeight(g.x - g.half * 2.4, y);
      const eastBank = terrainHeight(g.x + g.half * 2.4, y);
      expect(westBank - floor, `west bank at ${y}`).toBeGreaterThan(100);
      expect(eastBank - floor, `east bank at ${y}`).toBeGreaterThan(100);
      // Beyond the playable edge the West Horn spur closes the far side.
      expect(terrainHeight(-200, y) - floor, `west spur at ${y}`).toBeGreaterThan(280);
      expect(sculpt(g.x, y), `floor cut at ${y}`).toBeLessThan(-20);
    }
    // The pinch is the narrowest place and still the bottom of its cross-section.
    const pinch = gullyFloor(1330);
    for (let dx = -3; dx <= 3; dx++) expect(terrainHeight(pinch.x + dx * 60, 1330)).toBeGreaterThanOrEqual(terrainHeight(pinch.x, 1330) - 1);
  });

  test('the Hourglass Wall stands as rock above the snow beside it', () => {
    expect(ROCKS.length).toBeGreaterThan(0);
    for (const rock of ROCKS) {
      const cx = rock.polygon.reduce((s, p) => s + p.x, 0) / rock.polygon.length;
      const cy = rock.polygon.reduce((s, p) => s + p.y, 0) / rock.polygon.length;
      expect(pointInPolygon({ x: cx, y: cy }, rock.polygon)).toBe(true);
      expect(sculpt(cx, cy), rock.id).toBeGreaterThan(60);
      expect(rockAt(cx, cy), rock.id).toBeGreaterThan(0.5);
    }
  });

  test('Kestrel Chutes is fins of rock with snow cut down between them', () => {
    expect(KESTREL_RIBS.length).toBeGreaterThanOrEqual(4);
    for (const rib of KESTREL_RIBS) {
      const mid = rib[Math.floor(rib.length / 2)];
      expect(sculpt(mid.x, mid.y), `rib at ${mid.x},${mid.y}`).toBeGreaterThan(20);
      expect(rockAt(mid.x, mid.y)).toBeGreaterThan(0.9);
      // A fin is higher than the lower of the two chutes beside it by a good margin.
      const beside = Math.min(terrainHeight(mid.x - 90, mid.y), terrainHeight(mid.x + 90, mid.y));
      expect(terrainHeight(mid.x, mid.y) - beside, `rib relief at ${mid.x},${mid.y}`).toBeGreaterThan(35);
    }
    // The flow line of the zone is snow, and cut down.
    const flow = ZONES['kestrel-chutes'].flowPath;
    const chute = flow[Math.floor(flow.length / 2)];
    expect(rockAt(chute.x, chute.y)).toBeLessThan(0.5);
    // It is a different shape from North Bowl: ribbed across the fall line, where the bowl is one smooth basin.
    // Counted as the times a line across the slope turns from climbing to falling or back by more than ten metres.
    const rough = (y: number, from: number, to: number): number => {
      let turns = 0;
      let dir = 0;
      let extreme = terrainHeight(from, y);
      for (let x = from + 10; x <= to; x += 10) {
        const h = terrainHeight(x, y);
        if (dir === 0) {
          if (Math.abs(h - extreme) > 10) {
            dir = Math.sign(h - extreme);
            extreme = h;
          }
        } else if ((h - extreme) * dir > 0) {
          extreme = h;
        } else if ((extreme - h) * dir > 10) {
          dir = -dir;
          extreme = h;
          turns++;
        }
      }
      return turns;
    };
    const kestrel = rough(960, 2200, 2950);
    const bowl = rough(1130, 700, 1650);
    expect(kestrel, `kestrel ${kestrel}, bowl ${bowl}`).toBeGreaterThanOrEqual(6);
    expect(bowl, `kestrel ${kestrel}, bowl ${bowl}`).toBeLessThanOrEqual(2);
  });

  test('the skyline has peaks on it', () => {
    const x = LANDMARKS['summit-station'].pos.x;
    expect(sculpt(x, crestY(x) + 70)).toBeGreaterThan(100);
    // The crest is not level: it rises and falls along the ridge.
    let lo = Infinity;
    let hi = -Infinity;
    for (let at = 100; at <= 3100; at += 50) {
      const h = terrainHeight(at, crestY(at) + 70);
      lo = Math.min(lo, h);
      hi = Math.max(hi, h);
    }
    expect(hi - lo).toBeGreaterThan(150);
  });
});

describe('the height model leaves the mountain as it was', () => {
  test('no route runs through sculpted rock, and none is lifted or sunk out of its relief', () => {
    const points = routePoints();
    expect(points.length).toBeGreaterThan(900);
    for (const p of points) {
      expect(rockAt(p.x, p.y), `rock on a route at ${Math.round(p.x)},${Math.round(p.y)}`).toBeLessThan(0.3);
      // The ridge and the peaks lift the summit stretch of a run with them; nothing else moves a route by more than a storey.
      if (p.y > 1000) expect(Math.abs(sculpt(p.x, p.y)), `route moved at ${Math.round(p.x)},${Math.round(p.y)}`).toBeLessThan(60);
    }
  });

  test('no landmark, route node or zone anchor stands in sculpted rock', () => {
    for (const id of Object.keys(LANDMARKS) as LandmarkId[]) expect(rockAt(LANDMARKS[id].pos.x, LANDMARKS[id].pos.y), id).toBeLessThan(0.3);
    for (const [id, node] of Object.entries(NODES)) expect(rockAt(node.x, node.y), id).toBeLessThan(0.3);
    for (const id of Object.keys(ZONES) as ZoneId[]) expect(rockAt(ZONES[id].anchor.x, ZONES[id].anchor.y), id).toBeLessThan(0.3);
  });

  test('zones are where they were: the model reads them and never moves them', () => {
    expect(zoneAt({ x: 1185, y: 1130 })?.id).toBe('north-bowl');
    expect(zoneAt(ZONES.hourglass.anchor)?.id).toBe('hourglass');
    expect(zoneAt(ZONES['kestrel-chutes'].anchor)?.id).toBe('kestrel-chutes');
    expect(zoneAt(ZONES['spruce-glades'].anchor)?.id).toBe('spruce-glades');
  });

  test('the sculpting is bounded everywhere a rider can go', () => {
    for (let y = PLAY_BOUNDS.minY; y <= PLAY_BOUNDS.maxY; y += 40) {
      for (let x = PLAY_BOUNDS.minX; x <= PLAY_BOUNDS.maxX; x += 40) {
        const d = sculpt(x, y);
        expect(d).toBeGreaterThan(-90);
        expect(d).toBeLessThan(520);
      }
    }
  });

  test('only snowmobile ground contact and snowcat lift clearance read the height model, not ski physics', () => {
    const sim = join(import.meta.dirname, '..', 'src', 'sim');
    const heightUsers = new Set(['snowmobile-ground.ts', 'snowcat-ground.ts']);
    for (const name of readdirSync(sim)) {
      if (!name.endsWith('.ts') || name === 'terrain-height.ts') continue;
      const source = readFileSync(join(sim, name), 'utf8');
      if (heightUsers.has(name)) expect(source, name).toMatch(/terrain-height/);
      else expect(source, name).not.toMatch(/terrain-height/);
    }
  });
});
