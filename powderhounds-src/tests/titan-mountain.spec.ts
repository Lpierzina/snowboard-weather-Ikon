import { afterEach, describe, expect, it } from 'vitest';
import { add, closestPointOnPolyline, dist, pointAlong, pointInPolygon, polylineLength, scale } from '../src/sim/geometry';
import { forecastFlight } from '../src/sim/heli-freeride';
import { crossedFeature, jumpKey } from '../src/sim/natural-features';
import { enterRegion, withRegion } from '../src/sim/region';
import { TITAN_DAY } from '../src/sim/titan-day';
import { WILD } from '../src/sim/wild-mountain';
import { TITAN_BANDS, TITAN_CLIFFS, TITAN_DROPS } from '../src/sim/titan-hazards';
import {
  LODGE,
  ROAD_BERM,
  SNOW_BRIDGES,
  SPINE_TOES,
  TITAN,
  TITAN_BUILDINGS,
  TITAN_CAT,
  TITAN_CREEK,
  TITAN_FINISH,
  TITAN_GLADES,
  TITAN_LINES,
  TITAN_PADS,
  TITAN_PAD_IDS,
  TITAN_PLAY,
  TITAN_ROAD,
  TITAN_ROAD_BERM,
  TITAN_SPINE_TOES,
  TITAN_TERRAIN,
  TITAN_TOP_PADS,
  TITAN_CREEK_LIPS,
  bridgeFill,
  creekAt,
  creekDitch,
  creekHalf,
  hasWell,
  inCreekWater,
  titanElevation,
  titanForest,
  titanLineFrom,
  titanRoadAt,
  titanScenery,
  titanSlope,
  titanTerrainHeight,
  titanTreeline,
  titanWhere,
} from '../src/sim/titan-mountain';

afterEach(() => enterRegion(null));

/** The mean fall-line pitch over a band of the mountain, away from its edges. */
function meanPitch(fromY: number, toY: number): number {
  let sum = 0;
  let n = 0;
  for (let y = fromY; y < toY; y += 50) {
    for (let x = 900; x < TITAN.width - 900; x += 60) {
      sum += titanSlope({ x, y }).pitch;
      n++;
    }
  }
  return sum / n;
}

/** Each lip of the road's berm a line rides off, walking it in 4-unit steps. */
function bermLipsCrossed(line: readonly { x: number; y: number }[]): string[] {
  const hit = new Set<string>();
  withRegion(TITAN_TERRAIN, () => {
    const length = polylineLength(line);
    for (let s = 0; s < length - 4; s += 4) {
      const a = pointAlong(line, s);
      const b = pointAlong(line, s + 4);
      const d = Math.hypot(b.x - a.x, b.y - a.y);
      const f = crossedFeature(a, b, { x: (b.x - a.x) / d, y: (b.y - a.y) / d }, 60);
      if (f && jumpKey(f) === 'titan-road-berm') hit.add(f.id);
    }
  });
  return [...hit];
}

describe('Titan Mountain: the region', () => {
  it('is half as big again as the Wild Mountain, each way', () => {
    expect(TITAN.width).toBe(WILD.width * 1.5);
    expect(TITAN.height).toBe(WILD.height * 1.5);
    expect(TITAN_TERRAIN.id).toBe('titan');
    expect(TITAN_TERRAIN.width).toBe(TITAN.width);
    expect(TITAN_TERRAIN.height).toBe(TITAN.height);
  });

  it('is extremely steep on its top third and eases off below the trees', () => {
    const third = TITAN.height / 3;
    const top = meanPitch(TITAN_PLAY.minY, third);
    const middle = meanPitch(third, third * 2);
    const low = meanPitch(third * 2, TITAN.height - 1000);
    expect(top).toBeGreaterThan(0.75);
    expect(top).toBeGreaterThan(middle * 2);
    expect(top).toBeGreaterThan(low * 2);
    // From the summit to the foot, every pad and line goes downhill overall.
    expect(titanElevation(3300, 1000)).toBeGreaterThan(titanElevation(LODGE.pos.x, LODGE.pos.y) + 2000);
    expect(titanElevation(LODGE.pos.x, LODGE.pos.y)).toBeGreaterThan(titanElevation(TITAN_FINISH.pos.x, TITAN_FINISH.pos.y) + 2000);
  });

  it('has its spines’ cliffs and bands on the top third, and huckable drops below them', () => {
    expect(TITAN_CLIFFS.length).toBeGreaterThan(0);
    expect(TITAN_BANDS.length).toBeGreaterThanOrEqual(5);
    for (const b of TITAN_BANDS) expect(Math.min(...b.edge.map((p) => p.y))).toBeLessThan(TITAN.height * 0.4);
    expect(TITAN_DROPS.length).toBeGreaterThanOrEqual(10);
    const sizes = TITAN_DROPS.map((d) => d.drop);
    // Small to medium: a range of drops, in the timber below the bands.
    expect(Math.min(...sizes)).toBeGreaterThanOrEqual(4);
    expect(Math.max(...sizes)).toBeGreaterThan(Math.min(...sizes) + 1.5);
    for (const d of TITAN_DROPS) expect(d.lip.y).toBeGreaterThan(titanTreeline(d.lip.x));
  });

  it('starts its forest about a third of the way down', () => {
    let sum = 0;
    let n = 0;
    for (let x = 600; x < TITAN.width - 600; x += 50) {
      sum += titanTreeline(x);
      n++;
    }
    const share = sum / n / TITAN.height;
    expect(share).toBeGreaterThan(0.3);
    expect(share).toBeLessThan(0.37);
    // Nothing grows on the spines above it.
    for (let x = 600; x < TITAN.width - 600; x += 200) expect(titanForest(x, titanTreeline(x) - 200)).toBe(0);
    for (const q of titanScenery()) if (q.kind === 'spruce' || q.kind === 'old-spruce') expect(q.pos.y).toBeGreaterThan(titanTreeline(q.pos.x));
  });

  it('opens its glades: thinner timber, with the tall old growth standing in it', () => {
    const scenery = titanScenery();
    let outside = 0;
    let n = 0;
    for (let y = 6000; y < 13000; y += 40) {
      for (let x = 600; x < 6000; x += 40) {
        if (TITAN_GLADES.some((g) => pointInPolygon({ x, y }, g.polygon))) continue;
        outside += titanForest(x, y);
        n++;
      }
    }
    outside /= n;
    expect(TITAN_GLADES.length).toBeGreaterThanOrEqual(3);
    for (const g of TITAN_GLADES) {
      let inside = 0;
      let m = 0;
      for (let y = 5400; y < 14000; y += 40) {
        for (let x = 0; x < TITAN.width; x += 40) {
          if (!pointInPolygon({ x, y }, g.polygon)) continue;
          inside += titanForest(x, y);
          m++;
        }
      }
      expect(m).toBeGreaterThan(0);
      expect(inside / m).toBeLessThan(outside * 0.6);
      expect(scenery.filter((q) => q.kind === 'old-spruce' && pointInPolygon(q.pos, g.polygon)).length).toBeGreaterThan(10);
    }
    const cathedral = scenery.filter((q) => pointInPolygon(q.pos, TITAN_GLADES.find((g) => g.id === 'cathedral')!.polygon));
    expect(cathedral.filter((q) => q.kind === 'old-spruce').length).toBeGreaterThan(cathedral.filter((q) => q.kind === 'spruce').length);
  });

  it('gives its small and medium spruce tree wells, and never the big old ones', () => {
    const scenery = titanScenery();
    const wells = scenery.filter(hasWell);
    expect(wells.length).toBeGreaterThan(1000);
    for (const q of wells) {
      expect(q.kind).toBe('spruce');
      expect(q.scale).toBeLessThan(1.12);
    }
    for (const q of scenery) if (q.kind === 'old-spruce' || q.kind === 'krummholz' || q.kind === 'rock') expect(hasWell(q)).toBe(false);
  });

  it('drains a creek from the top of the forest, a trickle that grows to a stream, with bridges where the lines cross', () => {
    const start = TITAN_CREEK.line[0];
    const end = TITAN_CREEK.line[TITAN_CREEK.line.length - 1];
    expect(Math.abs(start.y - titanTreeline(start.x))).toBeLessThan(700);
    expect(end.y).toBeGreaterThan(TITAN.height * 0.85);
    expect(creekHalf(0)).toBeLessThan(5);
    expect(creekHalf(TITAN_CREEK.length)).toBeGreaterThan(creekHalf(0) * 4);
    expect(titanElevation(start.x, start.y)).toBeGreaterThan(titanElevation(end.x, end.y));
    expect(SNOW_BRIDGES.length).toBeGreaterThan(0);
    for (const b of SNOW_BRIDGES) expect(inCreekWater(b.at)).toBe(false);
    let water = 0;
    for (let a = 200; a < TITAN_CREEK.length; a += 50) if (inCreekWater(pointAlong(TITAN_CREEK.line, a))) water++;
    expect(water).toBeGreaterThan(50);
    // Its banks are kept open; the brush stands along them.
    const brush = titanScenery().filter((q) => q.kind === 'krummholz' && (creekAt(q.pos, 200)?.distance ?? Infinity) < TITAN_CREEK.brush + 10);
    expect(brush.length).toBeGreaterThan(20);
  });

  it('runs the creek in a ditch, open either side of the bridges and filled under them', () => {
    // Across it, off the bridges, from the top of the forest to above the valley floor: well below its banks.
    for (let a = 400; a < TITAN_CREEK.length * 0.85; a += 300) {
      const m = pointAlong(TITAN_CREEK.line, a);
      if (bridgeFill(a) > 0) continue;
      const c = creekAt(m)!;
      // The creek runs down the map, so across it is east and west.
      const across = { x: 1, y: 0 };
      const bank = c.half + TITAN_CREEK.ditch.wall + 10;
      const sides = [titanElevation(m.x - across.x * bank, m.y), titanElevation(m.x + across.x * bank, m.y)];
      expect(Math.min(...sides) - titanElevation(m.x, m.y), `at ${a}`).toBeGreaterThan(TITAN_CREEK.ditch.depth[0] * 0.8);
      expect(creekDitch(c.half, a, c.half)).toBeGreaterThan(TITAN_CREEK.ditch.depth[0] * 0.5);
    }
    // Deeper down the forest than at its top.
    expect(creekDitch(0, TITAN_CREEK.length * 0.8, 15)).toBeGreaterThan(creekDitch(0, 300, 4) * 1.8);
    // Under a line's bridge the snow has filled it; it opens again past the bridge's ends.
    for (const b of SNOW_BRIDGES) {
      expect(bridgeFill(b.along)).toBe(1);
      expect(creekDitch(0, b.along, creekHalf(b.along))).toBe(0);
      expect(creekDitch(0, b.along + b.half + TITAN_CREEK.ditch.ease + 20, creekHalf(b.along))).toBeGreaterThan(TITAN_CREEK.ditch.depth[0]);
    }
  });

  it('puts a creek jump on each line where it crosses the creek: a lip on the uphill bank that flies the water at speed', () => {
    expect(TITAN_CREEK_LIPS.length).toBe(SNOW_BRIDGES.length);
    expect(TITAN_TERRAIN.features).toEqual(expect.arrayContaining([...TITAN_CREEK_LIPS]));
    withRegion(TITAN_TERRAIN, () => {
      for (const f of TITAN_CREEK_LIPS) {
        const b = SNOW_BRIDGES.find((x) => f.id === `titan-creek-jump-${x.line}`)!;
        const line = TITAN_LINES.find((l) => l.id === b.line)!.line;
        // On the line, short of the water on its uphill side, pointing down the line across the creek.
        expect(closestPointOnPolyline(f.lip, line).distance).toBeLessThan(1);
        const c = creekAt(f.lip)!;
        expect(c.distance).toBeGreaterThan(c.half);
        expect(c.distance).toBeLessThan(c.half + 12);
        expect(inCreekWater(f.lip)).toBe(false);
        expect(titanElevation(f.lip.x, f.lip.y)).toBeGreaterThan(titanElevation(b.at.x, b.at.y));
        expect(dist(add(f.lip, scale(f.forward, 40)), b.at)).toBeLessThan(dist(f.lip, b.at));
        // The snow is raised at the lip.
        expect(titanTerrainHeight(f.lip.x, f.lip.y) - titanElevation(f.lip.x, f.lip.y)).toBeCloseTo(f.rise, 5);
        for (const v of [80, 100, 120, 150, 180, 210]) {
          const flight = forecastFlight(f, v);
          // Never into the water, never into anything, and nothing a Titan rider goes down on.
          expect(inCreekWater(flight.land), `${f.id} at ${v}`).toBe(false);
          expect(flight.blocked).toBe(false);
          expect(flight.impact, `${f.id} at ${v}`).toBeLessThan(45 * TITAN_DAY.absorb);
          // Fast, right over it: past the water on the far side.
          if (v >= 150) {
            const far = creekAt(flight.land)!;
            expect(dist(flight.land, f.lip), `${f.id} at ${v}`).toBeGreaterThan(dist(b.at, f.lip));
            expect(far.distance, `${f.id} at ${v}`).toBeGreaterThan(far.half);
          }
        }
      }
    });
  });

  it('has four pads on the top third to drop from, the lodge’s at the tree line, and the base', () => {
    expect(TITAN_TOP_PADS.length).toBe(4);
    for (const id of TITAN_TOP_PADS) expect(TITAN_PADS[id].pos.y).toBeLessThan(TITAN.height / 3);
    expect(TITAN_PAD_IDS).toContain('lodge-lz');
    expect(TITAN_PAD_IDS).toContain('titan-base-lz');
    expect(dist(TITAN_PADS['lodge-lz'].pos, LODGE.pos)).toBeLessThan(LODGE.level.x + LODGE.ramp);
    expect(Math.abs(LODGE.pos.y - titanTreeline(LODGE.pos.x))).toBeLessThan(300);
  });

  it('keeps the lodge on the only level spot on the mountain, with its first-aid station and snowcat barn', () => {
    let steepest = 0;
    for (let a = 0; a < Math.PI * 2; a += 0.2) {
      for (const k of [0, 0.4, 0.8]) {
        const p = { x: LODGE.pos.x + Math.cos(a) * LODGE.level.x * k, y: LODGE.pos.y + Math.sin(a) * LODGE.level.y * k };
        steepest = Math.max(steepest, titanSlope(p).pitch);
      }
    }
    let flattestElsewhere = Infinity;
    for (let y = 4700; y < 5600; y += 20) {
      for (let x = 600; x < 6000; x += 20) {
        const e = Math.hypot((x - LODGE.pos.x) / (LODGE.level.x + LODGE.ramp + 100), (y - LODGE.pos.y) / (LODGE.level.y + LODGE.ramp + 100));
        if (e >= 1) flattestElsewhere = Math.min(flattestElsewhere, titanSlope({ x, y }).pitch);
      }
    }
    expect(steepest).toBeLessThan(flattestElsewhere);
    expect(TITAN_BUILDINGS.map((b) => b.id).sort()).toEqual(['apres', 'cat-barn', 'first-aid', 'lodge']);
    for (const b of TITAN_BUILDINGS) expect(Math.hypot((b.pos.x - LODGE.pos.x) / LODGE.level.x, (b.pos.y - LODGE.pos.y) / LODGE.level.y)).toBeLessThan(1);
    expect(dist(TITAN_CAT.park, TITAN_BUILDINGS.find((b) => b.id === 'cat-barn')!.pos)).toBeLessThan(120);
    expect(titanWhere(LODGE.pos)).toBe('At Titan Lodge');
  });

  it('winds its snowcat road from the yard at the foot up to the barn at the lodge', () => {
    expect(dist(TITAN_ROAD.line[0], TITAN_CAT.waits)).toBeLessThan(5);
    expect(dist(TITAN_ROAD.line[TITAN_ROAD.line.length - 1], TITAN_CAT.park)).toBeLessThan(TITAN_CAT.reach);
    // Switchbacks: far longer than the straight way up.
    expect(TITAN_ROAD.length).toBeGreaterThan(dist(TITAN_CAT.waits, TITAN_CAT.park) * 1.3);
    let prev = titanElevation(TITAN_ROAD.line[0].x, TITAN_ROAD.line[0].y);
    let climbs = 0;
    let steps = 0;
    for (let s = 200; s < TITAN_ROAD.length; s += 200) {
      const p = pointAlong(TITAN_ROAD.line, s);
      const h = titanElevation(p.x, p.y);
      if (h > prev) climbs++;
      steps++;
      prev = h;
    }
    expect(climbs / steps).toBeGreaterThan(0.85);
  });

  it('runs every one of Tomas’s lines from its pad to the snowcat at the foot', () => {
    expect(TITAN_LINES.length).toBe(6);
    for (const l of TITAN_LINES) {
      expect(dist(l.line[0], TITAN_PADS[l.from].pos)).toBeLessThan(l.from === 'lodge-lz' ? 600 : 100);
      expect(dist(l.line[l.line.length - 1], TITAN_FINISH.pos)).toBeLessThan(TITAN_FINISH.reach);
    }
    for (const id of TITAN_TOP_PADS) expect(titanLineFrom(id, 1).from).toBe(id);
    // From the lodge, the two lines turn and turn about.
    expect(titanLineFrom('lodge-lz', 1).id).not.toBe(titanLineFrom('lodge-lz', 2).id);
  });
});

describe('Titan Mountain: the cat road’s berm', () => {
  it('lines the low side of the road with lips, all one jump', () => {
    expect(TITAN_ROAD_BERM.length).toBeGreaterThan(200);
    for (const f of TITAN_ROAD_BERM) {
      expect(jumpKey(f)).toBe('titan-road-berm');
      expect(f.name).toBe('Cat Road Berm');
      expect(f.dog).toBe(true);
      expect(f.rock).toBe(false);
      const road = titanRoadAt(f.lip)!;
      expect(road).not.toBeNull();
      // At the bed's edge, facing out over the low side: the snow beyond falls away below the bed.
      expect(road.distance).toBeCloseTo(ROAD_BERM.edge, 0);
      const out = { x: f.lip.x - road.point.x, y: f.lip.y - road.point.y };
      expect(out.x * f.forward.x + out.y * f.forward.y).toBeGreaterThan(30);
      expect(titanElevation(f.lip.x + f.forward.x * 40, f.lip.y + f.forward.y * 40)).toBeLessThan(titanElevation(road.point.x, road.point.y) - 3);
      // Never at the lodge's level ground, the yard, or a pad.
      expect(Math.hypot((f.lip.x - LODGE.pos.x) / LODGE.level.x, (f.lip.y - LODGE.pos.y) / LODGE.level.y)).toBeGreaterThan(1);
      expect(dist(f.lip, TITAN_CAT.yard)).toBeGreaterThan(TITAN_CAT.yard.r);
      for (const id of TITAN_PAD_IDS) expect(dist(f.lip, TITAN_PADS[id].pos)).toBeGreaterThan(TITAN_PADS[id].clear);
    }
    expect(TITAN_TERRAIN.features).toEqual(expect.arrayContaining([...TITAN_ROAD_BERM]));
  });

  it('makes a lip: up off the bed, then falling away steep into the trees', () => {
    const f = TITAN_ROAD_BERM[Math.floor(TITAN_ROAD_BERM.length / 3)];
    const at = (k: number): number => titanTerrainHeight(f.lip.x + f.forward.x * k, f.lip.y + f.forward.y * k);
    const bed = at(-42);
    expect(at(0)).toBeGreaterThan(bed + 1);
    expect(at(50)).toBeLessThan(at(0) - 10);
  });

  it('is jumped by both lines down from the lodge side that cross the road: the Keyhole and the Cathedral', () => {
    const keyhole = TITAN_LINES.find((l) => l.id === 'col-keyhole')!;
    const cathedral = TITAN_LINES.find((l) => l.id === 'lodge-cathedral')!;
    expect(bermLipsCrossed(keyhole.line).length).toBeGreaterThan(0);
    expect(bermLipsCrossed(cathedral.line).length).toBeGreaterThan(0);
    expect(cathedral.says).toMatch(/berm/);
  });
});

/** The way down a line at the point on it nearest `p`, and how far down it that is. */
function lineAt(line: readonly { x: number; y: number }[], p: { x: number; y: number }): { along: number; t: { x: number; y: number }; side: number } {
  const c = closestPointOnPolyline(p, line);
  const a = pointAlong(line, c.along + 30);
  const b = pointAlong(line, c.along - 30);
  const n = Math.hypot(a.x - b.x, a.y - b.y);
  const t = { x: (a.x - b.x) / n, y: (a.y - b.y) / n };
  // Positive to the line's left (its normal, -t.y, t.x), as the toes are offset.
  return { along: c.along, t, side: (p.x - c.point.x) * -t.y + (p.y - c.point.y) * t.x };
}

describe('Titan Mountain: the spines’ toes', () => {
  const THROUGH = ['summit-spines', 'west-flutes', 'col-keyhole', 'shelf-ledges'];
  const toesOf = (id: string): typeof TITAN_SPINE_TOES => TITAN_SPINE_TOES.filter((f) => f.group === `titan-spines-${id}`);

  it('sets small lips down every line through the spines, left and right of its middle in turn, all one jump', () => {
    for (const id of THROUGH) expect(toesOf(id).length, id).toBeGreaterThanOrEqual(3);
    expect(toesOf('summit-spines').length + toesOf('west-flutes').length).toBeGreaterThanOrEqual(12);
    // The lodge's lines start below the spines: none there.
    expect(toesOf('lodge-cathedral')).toEqual([]);
    expect(toesOf('lodge-creek')).toEqual([]);
    expect(TITAN_SPINE_TOES.length).toBe(THROUGH.reduce((n, id) => n + toesOf(id).length, 0));
    for (const id of THROUGH) {
      const line = TITAN_LINES.find((l) => l.id === id)!.line;
      let last: number | null = null;
      let lastAlong = -Infinity;
      let turns = 0;
      for (const f of toesOf(id)) {
        expect(f.name).toBe('the spines');
        expect(jumpKey(f)).toBe(`titan-spines-${id}`);
        expect(f.dog).toBe(true);
        expect(f.rock).toBe(false);
        expect(f.mogul).toBeFalsy();
        expect(f.rise).toBeLessThanOrEqual(3);
        // On the steep top third, above the trees.
        expect(f.lip.y).toBeLessThan(titanTreeline(f.lip.x));
        const at = lineAt(line, f.lip);
        expect(at.along).toBeGreaterThan(lastAlong);
        lastAlong = at.along;
        // Just off the middle of the line, turned off its fall line back across it.
        expect(Math.abs(Math.abs(at.side) - SPINE_TOES.offset)).toBeLessThan(2);
        expect(f.forward.x * at.t.x + f.forward.y * at.t.y).toBeCloseTo(Math.cos(SPINE_TOES.turn), 1);
        const back = f.forward.x * -at.t.y + f.forward.y * at.t.x;
        expect(Math.sign(back)).toBe(-Math.sign(at.side));
        if (last !== null && Math.sign(at.side) !== last) turns++;
        last = Math.sign(at.side);
        for (const pad of TITAN_PAD_IDS) expect(dist(f.lip, TITAN_PADS[pad].pos)).toBeGreaterThan(TITAN_PADS[pad].clear + 150);
        for (const d of TITAN_DROPS) expect(dist(f.lip, d.lip)).toBeGreaterThan(60);
      }
      // Mostly one side then the other, as the turns go.
      expect(turns, id).toBeGreaterThanOrEqual(Math.floor((toesOf(id).length - 1) / 2));
    }
    expect(TITAN_TERRAIN.features).toEqual(expect.arrayContaining([...TITAN_SPINE_TOES]));
  });

  it('raises each toe off the snow at its lip, and every one is ridden over by its line', () => {
    for (const f of TITAN_SPINE_TOES) {
      const face = titanElevation(f.lip.x, f.lip.y);
      expect(titanTerrainHeight(f.lip.x, f.lip.y) - face).toBeGreaterThan(f.rise * 0.9);
    }
    for (const id of THROUGH) {
      const line = TITAN_LINES.find((l) => l.id === id)!.line;
      const crossed = new Set<string>();
      withRegion(TITAN_TERRAIN, () => {
        const length = polylineLength(line);
        for (let s = 0; s < length - 4; s += 4) {
          const a = pointAlong(line, s);
          const b = pointAlong(line, s + 4);
          const d = Math.hypot(b.x - a.x, b.y - a.y);
          const f = crossedFeature(a, b, { x: (b.x - a.x) / d, y: (b.y - a.y) / d }, 60);
          if (f && f.group === `titan-spines-${id}`) crossed.add(f.id);
        }
      });
      expect([...crossed].sort(), id).toEqual(toesOf(id).map((f) => f.id).sort());
    }
  });

  it('only stands where an air off it, straight down the line from anywhere across the lip, comes down on snow that takes it', () => {
    // Short of the hit that puts the Lead down with no trick, ridden away from on Titan (TITAN_DAY.absorb).
    expect(SPINE_TOES.impact).toBeLessThan(45 * TITAN_DAY.absorb);
    withRegion(TITAN_TERRAIN, () => {
      for (const f of TITAN_SPINE_TOES) {
        const line = TITAN_LINES.find((l) => f.group === `titan-spines-${l.id}`)!.line;
        const { t } = lineAt(line, f.lip);
        const across = { x: -f.forward.y, y: f.forward.x };
        for (const o of SPINE_TOES.sides) {
          for (const v of SPINE_TOES.speeds) {
            const flight = forecastFlight({ ...f, lip: { x: f.lip.x + across.x * o, y: f.lip.y + across.y * o }, forward: t }, v);
            expect(flight.impact, `${f.id} at ${o}, ${v}`).toBeLessThanOrEqual(SPINE_TOES.impact);
            expect(flight.airtime).toBeGreaterThan(0.1);
          }
        }
      }
    });
  });
});
