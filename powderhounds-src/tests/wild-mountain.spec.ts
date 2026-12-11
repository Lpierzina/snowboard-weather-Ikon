import { afterEach, describe, expect, it } from 'vitest';
import { closestPointOnPolyline, dist, lerp, pointAlong } from '../src/sim/geometry';
import { allObstacles, clearAt, moveThrough, nearestObstacle, terrainAt } from '../src/sim/obstacles';
import { activeRegion, enterRegion, withRegion } from '../src/sim/region';
import { RESORT_BOUNDS, elevation, forestDensity, slopeAt, windExposure } from '../src/sim/relief';
import { LANDMARKS, openSnow, treelineY, walkable, zoneAt } from '../src/sim/resort';
import { newRide, stepRide } from '../src/sim/riding';
import { SnowField } from '../src/sim/snow';
import type { SnowConditions } from '../src/sim/snow';
import { rockAt, terrainHeight } from '../src/sim/terrain-height';
import { HUCK_LIPS } from '../src/sim/wild-hazards';
import { crossedFeature } from '../src/sim/natural-features';
import {
  GHOST_GLADES,
  LANDING_ZONES,
  LANDING_ZONE_IDS,
  WILD,
  WILD_PLAY,
  WILD_ROUTES,
  WILD_ROUTE_IDS,
  WILD_TERRAIN,
  fangCentre,
  inCouloir,
  measureRange,
  routeProfile,
  wildTreeline,
} from '../src/sim/wild-mountain';
import { pointInPolygon } from '../src/sim/geometry';

afterEach(() => enterRegion(null));

/** A sum over the resort's terrain queries. Taken before the region layer existed, on the same grid. */
function resortFingerprint(): unknown[] {
  let a = 0;
  let b = 0;
  let c = 0;
  let d = 0;
  let e = 0;
  for (let y = 100; y < 4800; y += 37) {
    for (let x = 20; x < 3200; x += 41) {
      const p = { x, y };
      a += elevation(x, y) + terrainHeight(x, y) * 1.000001 + rockAt(x, y);
      b += slopeAt(p).pitch + slopeAt(p).fall.x * 3 + forestDensity(x, y) * 7 + windExposure(p) * 11;
      c += (walkable(p) ? 1 : 0) + (clearAt(p) ? 2 : 0) + (zoneAt(p)?.id.length ?? 0) * 3 + (openSnow(p, 4) ? 5 : 0);
      d += terrainAt(p).length;
      e += treelineY(x);
    }
  }
  const o = allObstacles().reduce((s, q) => s + q.pos.x * 0.5 + q.pos.y * 0.25 + q.r, 0);
  return [a.toFixed(3), b.toFixed(5), c, d, e.toFixed(3), allObstacles().length, o.toFixed(3)];
}

/** The fingerprint the resort gave at main before any of this file's code existed. */
const RESORT_BEFORE = ['19984274.702', '43209.89866', 99055, 85225, '22173260.239', 1032, '1646348.722'];

const conditions: SnowConditions = {
  windKmh: 20,
  zones: {
    'north-bowl': { snowfallCm: 30, loadEstimate: 0.4 },
    'kestrel-chutes': { snowfallCm: 30, loadEstimate: 0.4 },
    'spruce-glades': { snowfallCm: 30, loadEstimate: 0.4 },
    hourglass: { snowfallCm: 30, loadEstimate: 0.4 },
  },
};

describe('the resort is untouched', () => {
  it('answers every terrain query exactly as it did before the region layer', () => {
    expect(activeRegion()).toBe('resort');
    expect(resortFingerprint()).toEqual(RESORT_BEFORE);
  });

  it('is the same after a party has been to the wild mountain and back', () => {
    withRegion(WILD_TERRAIN, () => {
      // Ask the wild mountain everything, so every cache it has is built.
      for (let y = 700; y < 9800; y += 300) for (let x = 100; x < 4300; x += 300) {
        clearAt({ x, y });
        slopeAt({ x, y });
        terrainHeight(x, y);
      }
      expect(activeRegion()).toBe('wild');
      expect(zoneAt({ x: 1200, y: 1100 })).toBeNull();
    });
    expect(activeRegion()).toBe('resort');
    expect(resortFingerprint()).toEqual(RESORT_BEFORE);
  });

  it('keeps its landmarks where they were', () => {
    expect(LANDMARKS['summit-station'].pos).toEqual({ x: 1790, y: 800 });
    expect(LANDMARKS['base-lodge'].pos).toEqual({ x: 1450, y: 4500 });
    expect(Math.round(terrainHeight(1790, 800))).toBe(1734);
    expect(Math.round(terrainHeight(1450, 4500))).toBe(246);
  });
});

describe('the wild mountain', () => {
  it('has about twice the resort’s measured vertical, from its own relief and not a stretched mesh', () => {
    const resort = measureRange(terrainHeight, RESORT_BOUNDS, 25);
    const wild = withRegion(WILD_TERRAIN, () => measureRange(terrainHeight, WILD_PLAY, 25));
    const ratio = (wild.max - wild.min) / (resort.max - resort.min);
    expect(resort.max - resort.min).toBeGreaterThan(2000);
    expect(ratio).toBeGreaterThan(1.85);
    expect(ratio).toBeLessThan(2.15);
    // Not the resort's heights doubled: the two mountains disagree at the same coordinates in shape, not by a factor.
    let factorLike = 0;
    for (let y = 1000; y < 4600; y += 400) for (let x = 400; x < 3000; x += 400) {
      const r = terrainHeight(x, y);
      const w = withRegion(WILD_TERRAIN, () => terrainHeight(x, y));
      if (Math.abs(w / r - 2) < 0.05) factorLike++;
    }
    expect(factorLike).toBeLessThan(6);
    // The riding grade per unit of fall line is the resort's: twice the vertical comes from twice the length.
    expect(WILD.height).toBeGreaterThanOrEqual(2 * 4800);
  });

  it('answers in its own frame while entered and nowhere else', () => {
    expect(walkable({ x: 4000, y: 8000 })).toBe(false);
    enterRegion(WILD_TERRAIN);
    expect(walkable({ x: 4000, y: 8000 })).toBe(true);
    expect(zoneAt({ x: 2540, y: 1000 })).toBeNull();
    enterRegion(null);
    expect(zoneAt({ x: 2540, y: 1000 })?.id).toBe('kestrel-chutes');
  });

  it('keeps tracks on each mountain separate in one snow field', () => {
    const snow = new SnowField(conditions);
    const p = { x: 1200, y: 2000 };
    const q = { x: 1200, y: 2100 };
    withRegion(WILD_TERRAIN, () => {
      for (let i = 0; i < 6; i++) snow.ride(p, q), snow.ride(q, p);
      expect(snow.passesAt(q)).toBeGreaterThan(0);
    });
    expect(snow.passesAt(q)).toBe(0);
  });

  for (const id of WILD_ROUTE_IDS) {
    it(`${WILD_ROUTES[id].name} runs from the summit landing to the valley pickup on open, rideable snow`, () => {
      enterRegion(WILD_TERRAIN);
      const route = WILD_ROUTES[id];
      expect(route.line[0]).toEqual(LANDING_ZONES['summit-lz'].pos);
      expect(route.line[route.line.length - 1]).toEqual(LANDING_ZONES['valley-lz'].pos);
      let climbs = 0;
      let prev = elevation(route.line[0].x, route.line[0].y);
      for (let i = 0; i < route.line.length - 1; i++) {
        const n = Math.ceil(dist(route.line[i], route.line[i + 1]) / 10);
        for (let k = 1; k <= n; k++) {
          const p = lerp(route.line[i], route.line[i + 1], k / n);
          expect(clearAt(p), `${id} blocked at ${p.x.toFixed(0)},${p.y.toFixed(0)}`).toBe(true);
          const h = elevation(p.x, p.y);
          if (h > prev) climbs += h - prev;
          prev = h;
        }
      }
      // A rider carries speed over a few metres of rise; nothing on a line asks for a hike.
      expect(climbs).toBeLessThan(8);
      const profile = routeProfile(id);
      expect(profile.drop).toBeGreaterThan(3800);
      for (const stop of route.stops) expect(closestPointOnPolyline(stop.pos, route.line).distance).toBeLessThan(1);
    });
  }

  it('grades the routes by what they ride like', () => {
    enterRegion(WILD_TERRAIN);
    const steepShare = (id: (typeof WILD_ROUTE_IDS)[number]): number => {
      const line = WILD_ROUTES[id].line;
      let steep = 0;
      let total = 0;
      for (let i = 0; i < line.length - 1; i++) {
        const n = Math.ceil(dist(line[i], line[i + 1]) / 20);
        for (let k = 0; k < n; k++) {
          total++;
          if (slopeAt(lerp(line[i], line[i + 1], k / n)).pitch >= 0.85) steep++;
        }
      }
      return steep / total;
    };
    expect(steepShare('black-fang')).toBeGreaterThan(steepShare('eagle-spine'));
    expect(steepShare('black-fang')).toBeGreaterThan(steepShare('glacier-bowl'));
    expect(steepShare('timber-ghost')).toBeLessThan(steepShare('black-fang'));
    // The couloir is steep, walled and the only gap in the Fang Band.
    expect(inCouloir({ x: fangCentre(1800), y: 1800 })).toBe(true);
    expect(terrainAt({ x: fangCentre(1800), y: 1800 })).toBe('technical');
    // Straight down into the band east of the couloir, a few metres a step as a rider moves: it stops them.
    let at = { x: 2450, y: 1330 };
    let hit = null;
    for (let i = 0; i < 40; i++) {
      const step = moveThrough(at, { x: at.x, y: at.y + 4 });
      at = step.pos;
      hit ??= step.hit;
    }
    expect(hit).not.toBeNull();
    expect(at.y).toBeLessThan(1440);
    // West of it the band is the Rim Cliffs: no wall, but a lip that airs anyone who rides over it at pace.
    const rim = { x: 1950, y: 1290 };
    expect(moveThrough(rim, { x: rim.x, y: rim.y + 160 }).hit).toBeNull();
    const lip = HUCK_LIPS.find((f) => Math.abs(f.lip.x - 1950) < 12)!;
    expect(crossedFeature({ x: lip.lip.x, y: lip.lip.y - 10 }, { x: lip.lip.x, y: lip.lip.y + 1 }, { x: 0, y: 1 }, 30)?.trickToLand).toBe(true);
    // Across the couloir toward either wall: the wall holds.
    for (const side of [-1, 1]) {
      let p = { x: fangCentre(1800), y: 1800 };
      let wallHit: string | null = null;
      for (let i = 0; i < 40; i++) {
        const step = moveThrough(p, { x: p.x + side * 4, y: p.y });
        p = step.pos;
        wallHit ??= step.hit?.kind ?? null;
      }
      expect(wallHit).toBe('cliff');
      expect(Math.abs(p.x - fangCentre(1800))).toBeLessThan(80);
    }
  });

  it('has landing zones that are flat, clear and outside the couloir and the timber', () => {
    enterRegion(WILD_TERRAIN);
    for (const id of LANDING_ZONE_IDS) {
      const lz = LANDING_ZONES[id];
      expect(slopeAt(lz.pos).pitch, id).toBeLessThan(0.3);
      expect(inCouloir(lz.pos), id).toBe(false);
      expect(forestDensity(lz.pos.x, lz.pos.y), id).toBe(0);
      expect(nearestObstacle(lz.pos, lz.clear), id).toBeNull();
      for (let a = 0; a < Math.PI * 2; a += Math.PI / 8) {
        const edge = { x: lz.pos.x + Math.cos(a) * lz.pad, y: lz.pos.y + Math.sin(a) * lz.pad };
        expect(clearAt(edge, 6), `${id} pad edge`).toBe(true);
        expect(Math.abs(elevation(edge.x, edge.y) - elevation(lz.pos.x, lz.pos.y)), `${id} level`).toBeLessThan(14);
      }
    }
    expect(LANDING_ZONES['summit-lz'].exposure).toBeGreaterThan(LANDING_ZONES['valley-lz'].exposure);
  });

  it('grows a natural forest: solid below the treeline, sparse old growth in the glades, nothing on the alpine', () => {
    enterRegion(WILD_TERRAIN);
    const trees = allObstacles().filter((o) => o.kind === 'tree');
    expect(trees.length).toBeGreaterThan(2000);
    const above = trees.filter((t) => t.pos.y < wildTreeline(t.pos.x) - 10);
    expect(above).toEqual([]);
    const count = (x0: number, y0: number, x1: number, y1: number): number => trees.filter((t) => t.pos.x >= x0 && t.pos.x < x1 && t.pos.y >= y0 && t.pos.y < y1).length;
    const glade = count(3400, 3800, 3900, 4300);
    const timber = count(500, 6800, 1000, 7300);
    expect(pointInPolygon({ x: 3650, y: 4050 }, GHOST_GLADES)).toBe(true);
    expect(glade).toBeGreaterThan(4);
    expect(timber).toBeGreaterThan(glade);
  });

  it('rides top to bottom on the existing riding engine, one continuous line with no jumps in position', () => {
    enterRegion(WILD_TERRAIN);
    const snow = new SnowField(conditions);
    const route = WILD_ROUTES['glacier-bowl'];
    const start = pointAlong(route.line, 20);
    const ride = newRide('ski', start);
    let longest = 0;
    let t = 0;
    const valley = LANDING_ZONES['valley-lz'].pos;
    while (t < 900 && dist(ride.pos, valley) > 150) {
      const at = closestPointOnPolyline(ride.pos, route.line).along;
      const aim = pointAlong(route.line, at + 140);
      const before = { ...ride.pos };
      stepRide(ride, { steer: { x: aim.x - ride.pos.x, y: aim.y - ride.pos.y }, brake: ride.speed > 26, target: null, through: true, pace: 0.8 }, snow, 0.1);
      longest = Math.max(longest, dist(before, ride.pos));
      t += 0.1;
    }
    expect(dist(ride.pos, valley)).toBeLessThan(150);
    // Never more than a fast rider's tenth of a second: no teleport anywhere on the way.
    expect(longest).toBeLessThan(8);
    expect(ride.odometer).toBeGreaterThan(route.line.length > 0 ? 8000 : 0);
  });
});
