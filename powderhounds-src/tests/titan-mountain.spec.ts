import { afterEach, describe, expect, it } from 'vitest';
import { add, closestPointOnPolyline, dist, pointAlong, pointInPolygon, polylineLength, scale } from '../src/sim/geometry';
import { forecastFlight } from '../src/sim/heli-freeride';
import { crossedFeature, jumpKey } from '../src/sim/natural-features';
import { enterRegion, withRegion } from '../src/sim/region';
import { TITAN_DAY } from '../src/sim/titan-day';
import { WILD } from '../src/sim/wild-mountain';
import { TITAN_BANDS, TITAN_CLIFFS, TITAN_DROPS } from '../src/sim/titan-hazards';
import {
  KICKER,
  LODGE,
  OFF_LINE,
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
  TITAN_KICKERS,
  bridgeFill,
  creekAt,
  creekDitch,
  creekHalf,
  hasWell,
  inCreekWater,
  titanElevation,
  titanDebris,
  titanForest,
  titanLineFrom,
  titanLineGap,
  titanLinesFrom,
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

/** Every jump a line goes over (each kicker on its own, each other jump once: the spines' toes are one), not the moguls. */
function jumpsOn(line: readonly { x: number; y: number }[]): Set<string> {
  const out = new Set<string>();
  for (const f of TITAN_TERRAIN.features) {
    if (f.mogul || closestPointOnPolyline(f.lip, line).distance > 30 + f.width * 0.5) continue;
    out.add(f.group?.startsWith('titan-kickers-') ? f.id : jumpKey(f));
  }
  return out;
}

/** Where across the mountain a line runs through the forest, on the average. */
function forestX(line: readonly { x: number; y: number }[]): number {
  const xs: number[] = [];
  for (let s = 0; s < polylineLength(line); s += 50) {
    const p = pointAlong(line, s);
    if (p.y > titanTreeline(p.x) + 200 && p.y < 13000) xs.push(p.x);
  }
  return xs.reduce((a, b) => a + b, 0) / xs.length;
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
    // Deeper down the forest than at its top: low down, wherever it is open (no line's bridge over it there).
    const low = [0.74, 0.77, 0.8, 0.83].map((k) => TITAN_CREEK.length * k).filter((a) => bridgeFill(a) === 0);
    expect(low.length).toBeGreaterThan(1);
    for (const a of low) expect(creekDitch(0, a, 15), `at ${a}`).toBeGreaterThan(creekDitch(0, 300, 4) * 1.8);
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

  it('runs every one of Tomas’s lines from its pad to the snowcat at the foot, two from every pad', () => {
    expect(TITAN_LINES.length).toBe(10);
    for (const l of TITAN_LINES) {
      expect(dist(l.line[0], TITAN_PADS[l.from].pos)).toBeLessThan(l.from === 'lodge-lz' ? 600 : 100);
      expect(dist(l.line[l.line.length - 1], TITAN_FINISH.pos)).toBeLessThan(TITAN_FINISH.reach);
    }
    for (const id of [...TITAN_TOP_PADS, 'lodge-lz'] as const) {
      const two = titanLinesFrom(id);
      expect(two.length, id).toBe(2);
      // The one picked, or else the two turn and turn about, run by run.
      for (const l of two) expect(titanLineFrom(id, 1, l.id)).toBe(l);
      expect(titanLineFrom(id, 1)).toBe(two[0]);
      expect(titanLineFrom(id, 2)).toBe(two[1]);
      expect(titanLineFrom(id, 3)).toBe(two[0]);
      expect(titanLineFrom(id, 2, 'not-a-line')).toBe(two[1]);
    }
  });

  it('sends a line from each top pad down its own side of the mountain below the trees, jump to jump, and a second one too', () => {
    const lodge = Math.max(...TITAN_LINES.filter((l) => l.from === 'lodge-lz').map((l) => jumpsOn(l.line).size));
    for (const run of [1, 2]) {
      const tops = TITAN_TOP_PADS.map((id) => titanLineFrom(id, run));
      expect(tops.length).toBe(4);
      // Four sides: west to east, each well over from the next, together most of the way across.
      const xs = tops.map((l) => forestX(l.line)).sort((a, b) => a - b);
      for (let i = 1; i < xs.length; i++) expect(xs[i] - xs[i - 1], `run ${run}`).toBeGreaterThan(700);
      expect(xs[xs.length - 1] - xs[0]).toBeGreaterThan(3000);
      // More to jump down each than down either line from the lodge (the cat road's berm counted once, however many
      // times a line goes off it).
      for (const l of tops) {
        expect(jumpsOn(l.line).size, l.id).toBeGreaterThanOrEqual(13);
        expect(jumpsOn(l.line).size, l.id).toBeGreaterThan(lodge);
      }
    }
  });

  it('takes a pad’s two lines down the same track off it, then apart: the second on ground of its own', () => {
    for (const id of TITAN_TOP_PADS) {
      const [first, second] = titanLinesFrom(id);
      expect(first.shares).toBe(0);
      // Off the pad and down the steep top in the first one's track,
      expect(second.shares, second.id).toBeGreaterThan(1500);
      for (let s = 0; s <= second.shares; s += 100) expect(closestPointOnPolyline(pointAlong(second.line, s), first.line).distance).toBeLessThan(0.5);
      // then away from it: in the timber, well off it nearly all the way down.
      let off = 0;
      let all = 0;
      for (let s = second.shares + 400; s < polylineLength(second.line); s += 50) {
        const p = pointAlong(second.line, s);
        if (p.y < titanTreeline(p.x) + 200 || p.y > 13000) continue;
        all++;
        if (closestPointOnPolyline(p, first.line).distance > 250) off++;
      }
      expect(off / all, second.id).toBeGreaterThan(0.8);
    }
  });

  it('between them his lines cover the mountain: hardly any of the timber is far from one', () => {
    const far = (lines: readonly (readonly { x: number; y: number }[])[]): number => {
      let n = 0;
      let out = 0;
      for (let y = 6000; y <= 13000; y += 250) {
        for (let x = 300; x <= 6300; x += 100) {
          n++;
          if (Math.min(...lines.map((l) => closestPointOnPolyline({ x, y }, l).distance)) > 600) out++;
        }
      }
      return out / n;
    };
    // The first line from each top pad and the lodge's two leave a quarter of it more than 600 off them all: with the
    // second ones from the top, a twentieth.
    const firsts = TITAN_LINES.filter((l) => l.from === 'lodge-lz' || titanLinesFrom(l.from)[0] === l);
    expect(firsts.length).toBe(6);
    expect(far(firsts.map((l) => l.line))).toBeGreaterThan(0.2);
    expect(far(TITAN_LINES.map((l) => l.line))).toBeLessThan(0.06);
  });
});

describe('Titan Mountain: the kickers in the timber', () => {
  it('builds kickers where a line runs long through the trees with nothing on it to send, on every line', () => {
    expect(TITAN_KICKERS.length).toBeGreaterThan(30);
    expect(TITAN_TERRAIN.features).toEqual(expect.arrayContaining([...TITAN_KICKERS]));
    for (const l of TITAN_LINES) expect(TITAN_KICKERS.filter((k) => k.group === `titan-kickers-${l.id}`).length, l.id).toBeGreaterThanOrEqual(5);
    const others = TITAN_TERRAIN.features.filter((f) => !f.mogul && !f.group?.startsWith('titan-kickers-') && jumpKey(f) !== 'titan-road-berm' && !f.group?.startsWith('titan-spines-'));
    for (const k of TITAN_KICKERS) {
      const line = TITAN_LINES.find((l) => k.group === `titan-kickers-${l.id}`)!.line;
      // On its line, square to it: the way down the line is the way off the lip.
      expect(closestPointOnPolyline(k.lip, line).distance).toBeLessThan(1);
      const { t } = lineAt(line, k.lip);
      expect(t.x * k.forward.x + t.y * k.forward.y).toBeGreaterThan(0.97);
      expect(k.name).toMatch(/kicker$/);
      expect(k.dog).toBe(true);
      // In the trees, above the valley floor; never by the road, the creek, the lodge or another jump.
      expect(k.lip.y).toBeGreaterThan(titanTreeline(k.lip.x) + KICKER.below - 1);
      expect(k.lip.y).toBeLessThan(13900);
      expect(titanRoadAt(k.lip, 400)?.distance ?? Infinity).toBeGreaterThan(TITAN_ROAD.clear + 100);
      expect(creekAt(k.lip, 400)?.distance ?? Infinity).toBeGreaterThan(TITAN_CREEK.brush + 50);
      expect(dist(k.lip, LODGE.pos)).toBeGreaterThan(600);
      for (const f of [...others, ...TITAN_KICKERS]) if (f !== k) expect(dist(f.lip, k.lip), `${k.id} by ${f.id}`).toBeGreaterThan(KICKER.apart - 1);
      // A roll of snow across the line at the lip.
      expect(titanTerrainHeight(k.lip.x, k.lip.y) - titanElevation(k.lip.x, k.lip.y)).toBeCloseTo(KICKER.rise, 1);
    }
  });

  it('lands every flight off a kicker on snow that takes it, at any speed it is ridden', () => {
    expect(KICKER.impact).toBeLessThan(45 * TITAN_DAY.absorb);
    withRegion(TITAN_TERRAIN, () => {
      for (const k of TITAN_KICKERS) {
        for (const v of KICKER.speeds) {
          const flight = forecastFlight(k, v);
          expect(flight.blocked, `${k.id} at ${v}`).toBe(false);
          expect(inCreekWater(flight.land), `${k.id} at ${v}`).toBe(false);
          expect(flight.airtime, `${k.id} at ${v}`).toBeGreaterThan(0.2);
          expect(flight.impact, `${k.id} at ${v}`).toBeLessThanOrEqual(KICKER.impact);
        }
      }
    });
  });
});

describe('Titan Mountain: the backcountry off Tomas’s lines', () => {
  it('has no tree well in the lane of any of his lines, and thousands off them', () => {
    const wells = titanScenery().filter(hasWell);
    expect(wells.length).toBeGreaterThan(2000);
    for (const q of wells) expect(titanLineGap(q.pos, OFF_LINE.wellsFrom + 10)).toBeGreaterThan(OFF_LINE.wellsFrom);
    // Plenty a little way off a line: making your own line is where they are.
    expect(wells.filter((q) => titanLineGap(q.pos, 200) < 200).length).toBeGreaterThan(300);
  });

  it('lies its downed timber thicker the further from any of his lines, and never across one', () => {
    let near = 0;
    let far = 0;
    let nearArea = 0;
    let farArea = 0;
    for (let y = 5600; y < 13600; y += 25) {
      for (let x = 400; x < TITAN.width - 400; x += 25) {
        const g = titanLineGap({ x, y }, 400);
        if (g > 64 && g < OFF_LINE.from) nearArea++;
        else if (g > OFF_LINE.to) farArea++;
      }
    }
    for (const d of titanDebris()) {
      // Never in a line's lane.
      for (let k = 0; k <= 4; k++) {
        const p = { x: d.a.x + (d.b.x - d.a.x) * (k / 4), y: d.a.y + (d.b.y - d.a.y) * (k / 4) };
        expect(titanLineGap(p, 60), `debris ${d.id}`).toBeGreaterThan(34);
      }
      if (d.a.y < 5600 || d.a.y > 13600) continue;
      const g = titanLineGap(d.a, 400);
      if (g > 64 && g < OFF_LINE.from) near++;
      else if (g > OFF_LINE.to) far++;
    }
    expect(far / farArea).toBeGreaterThan(1.8 * (near / nearArea));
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

  it('is crossed by the Keyhole on five legs of the switchbacks, square to its lips each time', () => {
    const keyhole = TITAN_LINES.find((l) => l.id === 'col-keyhole')!;
    expect(keyhole.says).toMatch(/berm/);
    // Where the line goes from the road's bed out over its low side, each time.
    const offs: { x: number; y: number }[] = [];
    let on = false;
    for (let s = 0; s < polylineLength(keyhole.line); s += 4) {
      const p = pointAlong(keyhole.line, s);
      const road = titanRoadAt(p, 120);
      const now = !!road && road.distance < ROAD_BERM.edge;
      if (on && !now) offs.push(p);
      on = now;
    }
    expect(offs.length).toBeGreaterThanOrEqual(5);
    for (const p of offs) {
      const lip = TITAN_ROAD_BERM.reduce((b, f) => (dist(f.lip, p) < dist(b.lip, p) ? f : b));
      expect(dist(lip.lip, p)).toBeLessThan(30);
      const { t } = lineAt(keyhole.line, p);
      expect(t.x * lip.forward.x + t.y * lip.forward.y, `${Math.round(p.x)}, ${Math.round(p.y)}`).toBeGreaterThan(0.93);
    }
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
  // A second line from a top pad runs the first one's track through the spines, over its toes: any it has of its own
  // are below where it leaves that track.
  const SECOND = ['west-outer', 'shelf-bank', 'summit-east', 'col-east'];
  const toesOf = (id: string): typeof TITAN_SPINE_TOES => TITAN_SPINE_TOES.filter((f) => f.group === `titan-spines-${id}`);

  it('sets small lips down every line through the spines, left and right of its middle in turn, all one jump', () => {
    for (const id of THROUGH) expect(toesOf(id).length, id).toBeGreaterThanOrEqual(3);
    expect(toesOf('summit-spines').length + toesOf('west-flutes').length).toBeGreaterThanOrEqual(12);
    // The lodge's lines start below the spines: none there.
    expect(toesOf('lodge-cathedral')).toEqual([]);
    expect(toesOf('lodge-creek')).toEqual([]);
    expect(TITAN_SPINE_TOES.length).toBe([...THROUGH, ...SECOND].reduce((n, id) => n + toesOf(id).length, 0));
    for (const id of SECOND) {
      const l = TITAN_LINES.find((x) => x.id === id)!;
      for (const f of toesOf(id)) expect(lineAt(l.line, f.lip).along, f.id).toBeGreaterThan(l.shares);
    }
    for (const id of [...THROUGH, ...SECOND.filter((x) => toesOf(x).length)]) {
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
    for (const id of [...THROUGH, ...SECOND]) {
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
