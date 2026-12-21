// THE NIGHT AVALANCHE, played through the sim as a player plays it. A slide has come down across the River Road and
// taken three cars off it, down the grade toward the river, with one to three people in each. The Lead and Moxie go
// up the road at dusk on the fast sled, headlight on: about two minutes, the mountain on one side and the drop to the
// river on the other, with an old trestle and a tunnel through a spur to cut the hairpins. It is night when they are
// there, and snowing harder than it ever did on the valley road. Then it is the Valley Road Run's rules: Moxie finds
// them, squirrels or no squirrels, the snowcat is in at ten minutes, and the sled goes home.
import { describe, expect, it } from 'vitest';
import type { App } from '../src/app/app';
import { lampFor, lightTerms, nightDaylight } from '../src/game/chase/daylight';
import { carFigure, tellFigure } from '../src/game/chase/rescue-figures';
import { cutSpans } from '../src/game/river-view';
import { RIVER_ROOF, buildRiverField, buildRiverStructures } from '../src/game/chase/river-site';
import { dist } from '../src/sim/geometry';
import { HeliDropSim, riverPointWorld } from '../src/sim/heli-drop';
import { heliGuests } from '../src/sim/heli-drop-plan';
import { CARS, NIGHT_PARKED, NIGHT_RUN, NIGHT_SCENES, carSite, darkAt, namesOf, nightWeather, peopleIn, peopleOut, plantCars } from '../src/sim/night-road';
import type { PointState } from '../src/sim/point-rescue';
import { courseOf, isRoadRegion, onRescueGround, RIVER_COURSE } from '../src/sim/road-course';
import { ROAD_RUN, roadWeather, type RoadState } from '../src/sim/road-run';
import {
  RIVER_CUTS, RIVER_END, RIVER_LENGTH, RIVER_ROAD, RIVER_START, RIVER_TERRAIN, cliffShare, inRiver, riverCutAt, riverCutMouth, riverHeight, riverPilot, riverPlankGap, riverPlankGaps, riverRoadAt, riverRoadPoint, riverRoof, riverSnow, riverSpot,
  riverWalkable, riverWayAt, trestleLine, nearRoof, underRoof, ROOF_NEAR,
} from '../src/sim/river-road';
import { SNOWMOBILE_NIGHT_SEED, SNOWMOBILE_ROAD_SEED, SCENARIOS, isNightDay, isPointDay, isRoadDay } from '../src/sim/scenario';
import { SNOWMOBILE_MODE, type SnowmobileInput } from '../src/sim/snowmobile';
import { heliDebrief, heliPanel, heliStatus } from '../src/ui/heli-panels';
import { statusBar } from '../src/ui/panels';
import { roadHud, roadScene } from '../src/ui/road-panel';
import { wildMinimapModel, wildMinimapText } from '../src/ui/wild-minimap';

const FRAME = 1 / 30;
const appFor = (sim: HeliDropSim): App => ({ heli: sim, sim, controllerActive: false, padHud: false, touch: false, seed: SNOWMOBILE_NIGHT_SEED, playingMoxie: sim.state.control.owner === 'moxie' }) as unknown as App;
const road = (sim: HeliDropSim): RoadState => sim.hd.road as RoadState;
const cars = (sim: HeliDropSim): PointState => sim.hd.point as PointState;

/** Throttle open up the road on the road's own pilot until the stage changes; `steer` may take the controls for a frame. */
function drive(sim: HeliDropSim, way: 1 | -1, steer?: (auto: SnowmobileInput) => SnowmobileInput, limit = 400): { off: number; wet: number } {
  const stage = sim.hd.stage;
  let off = 0;
  let wet = 0;
  for (let t = 0; t < limit && sim.hd.stage === stage && sim.state.phase !== 'debrief'; t += FRAME) {
    const m = sim.state.snowmobile.motion;
    if (m && !road(sim).scene) {
      const auto = riverPilot(sim.state.player.pos, m.heading, m.speed, way, 1);
      sim.setSnowmobileControls(steer ? steer(auto) : auto);
      off = Math.max(off, riverWayAt(m.x, m.y).d);
      if (inRiver(m.x, m.y)) wet++;
    }
    sim.step(FRAME);
  }
  return { off, wet };
}

/** Skip whatever scene is playing. */
function skip(sim: HeliDropSim): void {
  for (let i = 0; i < 40 && road(sim).scene; i++) {
    sim.skipScene();
    sim.step(FRAME);
  }
}

/** The player as the Lead, walking to the nearest of Moxie's marks and standing there to dig, until `done`. */
function digAtMarks(sim: HeliDropSim, done: () => boolean, limit = 700): number {
  const s = sim.state;
  const p = cars(sim);
  let wet = 0;
  for (let t = 0; t < limit && !done(); t += FRAME) {
    const mark = p.victims.filter((v) => v.status === 'found' || v.status === 'digging').sort((a, b) => dist(a.hole, s.player.pos) - dist(b.hole, s.player.pos))[0];
    const d = mark ? dist(mark.hole, s.player.pos) : 0;
    sim.setMoveInput(mark && d > 25 ? { x: (mark.hole.x - s.player.pos.x) / d, y: (mark.hole.y - s.player.pos.y) / d } : { x: 0, y: 0 });
    sim.step(FRAME);
    if (inRiver(s.player.pos.x, s.player.pos.y) || inRiver(s.moxie.pos.x, s.moxie.pos.y)) wet++;
  }
  sim.setMoveInput({ x: 0, y: 0 });
  return wet;
}

describe('the river road', () => {
  it('is about two minutes long at the fast sled’s top speed', () => {
    const seconds = RIVER_LENGTH / SNOWMOBILE_MODE.sport.topSpeed;
    expect(seconds).toBeGreaterThan(70);
    expect(seconds).toBeLessThan(125);
    expect(RIVER_END.s - RIVER_START.s).toBeGreaterThan(RIVER_LENGTH * 0.95);
  });

  it('has the mountain on one side and a grade or a cliff down to the river on the other, all the way', () => {
    let cliffs = 0;
    let grades = 0;
    for (let s = 200; s < RIVER_LENGTH - RIVER_ROAD.slide.from - 300; s += 90) {
      const here = riverRoadPoint(s).pos;
      const h = riverHeight(here.x, here.y);
      const up = riverSpot(s, 420);
      const water = riverSpot(s, -RIVER_ROAD.river.at);
      // A short cut's own level ground is the only thing that interrupts either side.
      if (riverCutAt(up.x, up.y) || riverCutAt(water.x, water.y)) continue;
      expect(riverHeight(up.x, up.y) - h, `the mountain at ${s}`).toBeGreaterThan(60);
      expect(h - riverHeight(water.x, water.y), `the river below ${s}`).toBeGreaterThan(70);
      expect(inRiver(water.x, water.y)).toBe(true);
      expect(riverSnow(here.x, here.y)).toBe('packed');
      expect(riverRoadAt(up.x, up.y).side).toBe(1);
      expect(riverRoadAt(water.x, water.y).side).toBe(-1);
      if (cliffShare(s) > 0.6) cliffs++;
      else if (cliffShare(s) < 0.2) grades++;
    }
    expect(cliffs).toBeGreaterThan(20);
    expect(grades).toBeGreaterThan(20);
  });

  it('is cut short by a rickety trestle over the river and a tunnel through the mountain', () => {
    expect(RIVER_CUTS.map((c) => c.kind).sort()).toEqual(['bridge', 'tunnel']);
    for (const [i, cut] of RIVER_CUTS.entries()) {
      // Each is a good deal shorter than the road it cuts off.
      expect(cut.to - cut.from - cut.length, cut.name).toBeGreaterThan(1500);
      const span = cutSpans(i);
      expect(span.to - span.from, cut.name).toBeGreaterThan(8);
      const mid = cut.points[(span.from + span.to) >> 1];
      const C = RIVER_ROAD.cuts[i];
      const here = riverHeight(mid.x, mid.y);
      const beside = [1, -1].map((k) => riverHeight(mid.x - mid.ty * k * (C.wall + 46), mid.y + mid.tx * k * (C.wall + 46)) - here);
      if (cut.kind === 'tunnel') {
        // The mountain stands over it on both sides.
        expect(Math.min(...beside)).toBeGreaterThan(42);
      } else {
        // The deck stands clear of a drop, crosses the water, and is narrower than the road.
        expect(Math.min(...beside)).toBeLessThan(-24);
        expect(C.packed).toBeLessThan(RIVER_ROAD.packed / 2);
        expect(cut.points.some((p) => riverRoadAt(p.x, p.y).side < 0 && Math.abs(riverRoadAt(p.x, p.y).d - RIVER_ROAD.river.at) < RIVER_ROAD.river.half)).toBe(true);
        expect(cut.points.every((p) => !inRiver(p.x, p.y))).toBe(true);
      }
      expect(riverSnow(mid.x, mid.y)).toBe('packed');
    }
    expect(RIVER_COURSE.id).toBe('river');
    expect(courseOf('river')).toBe(RIVER_COURSE);
    expect(isRoadRegion('river')).toBe(true);
    expect(RIVER_TERRAIN.id).toBe('river');
  });
});

describe('the cars under the slide', () => {
  it('are three, with one to three people in each, all downhill of the road and short of the river', () => {
    const totals = new Set<number>();
    for (let attempt = 0; attempt < 12; attempt++) {
      const list = plantCars(SNOWMOBILE_NIGHT_SEED, attempt);
      expect(list).toHaveLength(3);
      expect(list.map((v) => v.name)).toEqual(CARS.map((c) => c.name));
      const names = list.flatMap((v) => v.car?.people ?? []);
      expect(new Set(names).size).toBe(names.length);
      for (const v of list) {
        const n = v.car?.people.length ?? 0;
        expect(n).toBeGreaterThanOrEqual(1);
        expect(n).toBeLessThanOrEqual(3);
        const fix = riverRoadAt(v.pos.x, v.pos.y);
        expect(fix.side).toBe(-1);
        expect(fix.d).toBeGreaterThan(RIVER_ROAD.shoulder);
        expect(fix.d).toBeLessThan(RIVER_ROAD.river.at - RIVER_ROAD.river.half);
        expect(fix.raw).toBeGreaterThan(RIVER_LENGTH - RIVER_ROAD.slide.from);
        expect(inRiver(v.pos.x, v.pos.y)).toBe(false);
        expect(riverWalkable(v.pos)).toBe(true);
        expect(riverPointWorld().open(v.pos)).toBe(true);
        // Below the road: the snow there is lower than the road is.
        expect(riverHeight(v.pos.x, v.pos.y)).toBeLessThan(riverHeight(NIGHT_PARKED.x, NIGHT_PARKED.y));
        const abreast = riverSpot(fix.raw, 0);
        expect(riverHeight(v.pos.x, v.pos.y)).toBeLessThan(riverHeight(abreast.x, abreast.y));
        expect(v.status).toBe('buried');
      }
      for (const a of list) for (const b of list) if (a.id < b.id) expect(dist(a.pos, b.pos)).toBeGreaterThan(60);
      expect(list.filter((v) => v.tell === 'lights')).toHaveLength(NIGHT_RUN.lights);
      expect(list.map((v) => v.signal).sort()).toEqual(['radio', 'voice', 'whistle']);
      totals.add(peopleIn(list));
    }
    // Different every play, the same for a play.
    expect(totals.size).toBeGreaterThan(1);
    expect(plantCars(SNOWMOBILE_NIGHT_SEED, 3).map((v) => v.pos)).toEqual(plantCars(SNOWMOBILE_NIGHT_SEED, 3).map((v) => v.pos));
    expect(plantCars(SNOWMOBILE_NIGHT_SEED, 3).map((v) => v.pos)).not.toEqual(plantCars(SNOWMOBILE_NIGHT_SEED, 4).map((v) => v.pos));
    expect(namesOf(['Ana'])).toBe('Ana');
    expect(namesOf(['Ana', 'Ben', 'Cora'])).toBe('Ana, Ben and Cora');
  });

  it('lie under a slide that crossed the road, with rows below the road for Moxie to quarter', () => {
    const site = carSite();
    expect(site.outline.length).toBeGreaterThan(8);
    expect(site.casts.length).toBeGreaterThan(6);
    for (const c of site.casts) {
      expect(riverRoadAt(c.x, c.y).side).toBe(-1);
      expect(inRiver(c.x, c.y)).toBe(false);
    }
    // The sled is left on the road, short of the snow that lies across it.
    expect(riverRoadAt(NIGHT_PARKED.x, NIGHT_PARKED.y).d).toBeLessThan(RIVER_ROAD.packed);
    expect(riverRoadAt(NIGHT_PARKED.x, NIGHT_PARKED.y).raw).toBeLessThan(RIVER_LENGTH - RIVER_ROAD.slide.from);
  });
});

describe('the night', () => {
  it('starts at dusk and is night before the sled is there, and snows harder than the valley road ever did', () => {
    expect(darkAt(0)).toBe(0);
    expect(darkAt(NIGHT_RUN.dark[1])).toBe(1);
    expect(NIGHT_RUN.dark[1]).toBeLessThan(RIVER_LENGTH / SNOWMOBILE_MODE.sport.topSpeed + 25);
    for (let t = 0; t < 120; t += 5) expect(darkAt(t + 5)).toBeGreaterThanOrEqual(darkAt(t));
    for (let t = 0; t <= ROAD_RUN.seconds; t += 30) {
      expect(nightWeather(t).snow).toBeGreaterThan(roadWeather(t).snow);
      expect(nightWeather(t).sight).toBeLessThan(roadWeather(t).sight);
    }
    expect(nightWeather(0).snow).toBeGreaterThanOrEqual(roadWeather(ROAD_RUN.seconds).snow * 0.75);
  });

  it('darkens the follow camera steadily, and the lamp is what lights it', () => {
    const dusk = lightTerms(nightDaylight(0), 0.6);
    const night = lightTerms(nightDaylight(1), 0.6);
    const day = lightTerms(undefined, 0.6);
    expect(day.night).toBe(0);
    expect(night.night).toBe(1);
    let last = Infinity;
    for (let k = 0; k <= 1.001; k += 0.1) {
      const g = lightTerms(nightDaylight(k), 0.6).grade;
      const lum = g[0] + g[1] + g[2];
      expect(lum).toBeLessThanOrEqual(last + 1e-9);
      last = lum;
    }
    expect(night.grade[0]).toBeLessThan(dusk.grade[0] * 0.5);
    // Blue is what is left.
    expect(night.grade[2]).toBeGreaterThan(night.grade[0]);
    expect(night.fog[0]).toBeLessThan(-0.5);
    for (const v of [...night.grade, ...night.sun, ...night.fill]) expect(v).toBeGreaterThan(0);
    expect(lampFor('headlight', 1).strength).toBeGreaterThan(lampFor('headlight', 0).strength * 3);
    expect(lampFor('headlight', 1).reach).toBeGreaterThan(lampFor('torch', 1).reach * 2);
    expect(lampFor('headlight', 1).ahead).toBeGreaterThan(lampFor('torch', 1).ahead);
  });

  it('has a car to stand in the hole, and hazard lights that are on or off', () => {
    for (const c of CARS) expect(carFigure(c.paint).count).toBeGreaterThan(100);
    expect(carFigure(CARS[0].paint)).toBe(carFigure(CARS[0].paint));
    const on = tellFigure('lights', 1);
    const off = tellFigure('lights', 0);
    expect(on.count).toBeGreaterThan(off.count);
  });
});

describe('the night avalanche', () => {
  it('is on the board as its own scenario, a call-out by road with nobody to check in', () => {
    expect(SCENARIOS.some((x) => x.seed === SNOWMOBILE_NIGHT_SEED && /Night Avalanche/.test(x.label))).toBe(true);
    expect(isNightDay(SNOWMOBILE_NIGHT_SEED)).toBe(true);
    expect(isRoadDay(SNOWMOBILE_NIGHT_SEED)).toBe(true);
    expect(isNightDay(SNOWMOBILE_ROAD_SEED)).toBe(false);
    expect(isPointDay(SNOWMOBILE_NIGHT_SEED)).toBe(false);
    expect(heliGuests(SNOWMOBILE_NIGHT_SEED)).toEqual([]);
  });

  it('opens at dusk with the Lead on the sled, Moxie behind, ten minutes on the clock and squirrels on the road', () => {
    const sim = new HeliDropSim(SNOWMOBILE_NIGHT_SEED);
    const s = sim.state;
    expect(sim.hd.stage).toBe('road-out');
    expect(sim.hd.region).toBe('river');
    expect(s.player.mode).toBe('snowmobile');
    expect(s.snowmobile.motion?.mode).toBe('sport');
    expect(s.moxie.aboard).toBeTruthy();
    const p = cars(sim);
    expect(p.cars).toBe(true);
    expect(p.left).toBe(600);
    expect(darkAt(p.seconds)).toBe(0);
    expect(road(sim).scene?.title).toBe(NIGHT_SCENES.depart.title);
    expect(roadScene(appFor(sim))).toContain('three cars');
    expect(s.radio.map((r) => r.text).join(' ')).toMatch(/headlight/);
    expect(s.radio.map((r) => r.text).join(' ')).toMatch(new RegExp(`${peopleIn(p.victims)} people|three cars`, 'i'));
    skip(sim);
    for (let t = 0; t < 1; t += FRAME) sim.step(FRAME);
    expect(roadHud(appFor(sim))).toMatch(/River Road/);
    expect(roadHud(appFor(sim))).toMatch(/The slide/);
    expect(statusBar(appFor(sim))).toMatch(/NIGHT AVALANCHE/);
    expect(statusBar(appFor(sim))).toMatch(/On the River Road/);
    expect(heliStatus(appFor(sim))).toMatch(/River Road/);
    expect(heliPanel(appFor(sim))).toMatch(/headlight on/);
    expect(heliPanel(appFor(sim))).toMatch(/trestle/);
    expect(heliPanel(appFor(sim))).toMatch(/tunnel/);
    // Snowing hard from the first minute.
    expect(s.weather.snowRate).toBeGreaterThan(0.5);
    // Squirrels along the road, as on the valley road.
    for (let t = 0; t < 4; t += FRAME) {
      const m = s.snowmobile.motion;
      if (m) sim.setSnowmobileControls(riverPilot(s.player.pos, m.heading, m.speed, 1, 1));
      sim.step(FRAME);
    }
    expect((sim.hd.hunt?.squirrels.length ?? 0)).toBeGreaterThan(0);
  });

  it('is driven, dug and driven home: every car open, everyone out, the snowcat at ten minutes', () => {
    const sim = new HeliDropSim(SNOWMOBILE_NIGHT_SEED);
    const s = sim.state;
    const hd = sim.hd;
    const p = cars(sim);
    skip(sim);
    const out = drive(sim, 1);
    expect(hd.stage).toBe('descent');
    expect(out.wet).toBe(0);
    expect(out.off).toBeLessThan(RIVER_ROAD.shoulder);
    expect(road(sim).resets).toBe(0);
    expect(road(sim).out).toBeGreaterThan(75);
    expect(road(sim).out).toBeLessThan(150);
    // Night by the time the sled is there, and still in the gorge: the rescue is below the road it came up.
    skip(sim);
    expect(darkAt(p.seconds)).toBeGreaterThan(0.95);
    expect(hd.region).toBe('river');
    expect(onRescueGround(hd)).toBe(true);
    expect(p.phase).toBe('rescue');
    expect(s.control.owner).toBe('moxie');
    expect(s.player.mode).toBe('foot');
    expect(s.moxie.aboard).toBeFalsy();
    expect(dist(s.snowmobile.pos, NIGHT_PARKED)).toBeLessThan(5);
    expect(hd.hunt?.squirrels.length ?? 0).toBeGreaterThan(3);
    expect(statusBar(appFor(sim))).toMatch(/At the slide/);
    expect(heliPanel(appFor(sim))).toMatch(/Cars found/);
    expect(heliPanel(appFor(sim))).toMatch(/hazard lights/);
    const map = wildMinimapModel(hd, { lead: s.player.pos, leadFacing: s.player.facing, moxie: s.moxie.pos, moxieFacing: s.moxie.facing, playing: 'moxie' }, 1, 1);
    expect(map.cars).toBe(true);
    expect(map.rescue?.slide).not.toBeNull();
    expect(map.cliffs).toEqual([]);
    expect(wildMinimapText(map).join(' ')).toMatch(/cars found 0\/3/);

    // The player takes the Lead and digs where Moxie marks; Moxie searches on her own.
    sim.switchCharacter();
    expect(s.control.owner).toBe('lead');
    const wet = digAtMarks(sim, () => p.phase !== 'rescue');
    expect(wet).toBe(0);
    expect(p.victims.every((v) => v.outAt !== null)).toBe(true);
    expect(peopleOut(p.victims)).toBe(peopleIn(p.victims));
    expect(p.phase).toBe('bonus');
    expect(p.left).toBeGreaterThan(60);
    expect(s.radio.map((r) => r.text).join(' ')).toMatch(/door’s open/);
    expect(s.timeline.map((l) => l.text).join(' ')).toMatch(/All three cars dug out/);

    // The snowcat is in at ten minutes, whatever is going on.
    for (let t = 0; t < 620 && !road(sim).cat; t += FRAME) sim.step(FRAME);
    expect(p.seconds).toBeGreaterThan(599);
    expect(road(sim).scene?.id).toBe('snowcat');
    expect(road(sim).scene?.lines.join(' ')).toMatch(/All three cars are open/);
    expect(riverRoadAt(s.cat.pos.x, s.cat.pos.y).d).toBeLessThan(RIVER_ROAD.shoulder);
    skip(sim);
    expect(hd.stage).toBe('road-back');
    expect(s.moxie.aboard).toBeTruthy();
    expect(p.result?.allSaved).toBe(true);
    const home = drive(sim, -1);
    expect(home.wet).toBe(0);
    skip(sim);
    expect(s.phase).toBe('debrief');
    expect(road(sim).result?.back ?? 0).toBeGreaterThan(75);
    expect(hd.results?.title).toMatch(/NIGHT AVALANCHE/);
    expect(hd.results?.outcome).toMatch(new RegExp(`All three cars were open, and all ${peopleIn(p.victims)} people`));
    expect(heliDebrief(appFor(sim))).toMatch(/THE NIGHT AVALANCHE/);
    expect(heliDebrief(appFor(sim))).toMatch(/People out of the snow/);
  }, 120_000);

  it('runs out at ten minutes with nobody found if Moxie only stands there, and the sled still goes home', () => {
    const sim = new HeliDropSim(SNOWMOBILE_NIGHT_SEED, { attempt: 2 });
    const hd = sim.hd;
    const p = cars(sim);
    skip(sim);
    drive(sim, 1);
    skip(sim);
    expect(sim.state.control.owner).toBe('moxie');
    for (let t = 0; t < 620 && !road(sim).cat; t += FRAME) sim.step(FRAME);
    expect(p.left).toBe(0);
    expect(p.calledOff).toBe(true);
    expect(p.victims.every((v) => v.status === 'buried')).toBe(true);
    expect(road(sim).scene?.id).toBe('snowcat');
    skip(sim);
    expect(hd.stage).toBe('road-back');
    expect(p.result?.allSaved).toBe(false);
    expect(hd.region).toBe('river');
  }, 60_000);

  /** A hand that takes both short cuts. `keep` is whether it moves over for the trestle's missing planks. */
  const dare = (sim: HeliDropSim, taken: Set<number>, keep: boolean) => (auto: SnowmobileInput): SnowmobileInput => {
    const m = sim.state.snowmobile.motion!;
    const fix = riverWayAt(m.x, m.y);
    const cut = RIVER_CUTS.find((c) => fix.s > c.from - 200 && fix.s < c.to + 60);
    const on = riverCutAt(m.x, m.y);
    // The road's own hand again once the short cut has put the sled back on the road.
    if (!cut || (fix.on === 'road' && fix.s > cut.to - 120)) return auto;
    if (on && fix.on === 'cut') taken.add(on.cut);
    const now = on && fix.s >= cut.from - 5 ? on.t : 0;
    const ahead = Math.min(cut.length, now + (cut.kind === 'bridge' ? 60 + 0.4 * m.speed : 40 + 0.25 * m.speed));
    const aim = cut.points[Math.min(cut.points.length - 1, Math.round(ahead / RIVER_ROAD.spacing))];
    const left = keep && cut.kind === 'bridge' ? trestleLine(ahead) : 0;
    let turn = Math.atan2(aim.y - aim.tx * left - m.y, aim.x + aim.ty * left - m.x) - m.heading;
    while (turn > Math.PI) turn -= Math.PI * 2;
    while (turn < -Math.PI) turn += Math.PI * 2;
    const most = cut.kind === 'bridge' ? 210 : 230;
    return { throttle: m.speed > most ? 0 : 1, brake: m.speed > most + 30 ? 0.6 : 0, steer: Math.max(-1, Math.min(1, turn * 2.6)) };
  };

  it('lets a sled that dares take the trestle and the tunnel, and get there sooner for it', () => {
    const plain = new HeliDropSim(SNOWMOBILE_NIGHT_SEED);
    skip(plain);
    drive(plain, 1);
    const sim = new HeliDropSim(SNOWMOBILE_NIGHT_SEED);
    skip(sim);
    const taken = new Set<number>();
    drive(sim, 1, dare(sim, taken, true));
    expect(sim.hd.stage).toBe('descent');
    expect([...taken].sort()).toEqual([0, 1]);
    expect(road(sim).resets).toBe(0);
    expect(road(sim).plunges).toBe(0);
    expect(road(sim).out).toBeLessThan(road(plain).out - 4);
  }, 60_000);

  it('drops a sled that holds the middle of the trestle through the first gap, and stands it back at the end it came on by', () => {
    const sim = new HeliDropSim(SNOWMOBILE_NIGHT_SEED);
    const s = sim.state;
    skip(sim);
    const events: string[] = [];
    sim.drainEvents();
    const hand = dare(sim, new Set(), false);
    const r = road(sim);
    for (let t = 0; t < 200 && !r.fell; t += FRAME) {
      const m = s.snowmobile.motion!;
      sim.setSnowmobileControls(hand(riverPilot(s.player.pos, m.heading, m.speed, 1, 1)));
      sim.step(FRAME);
    }
    for (const e of sim.drainEvents()) if (e.kind === 'snowmobile') events.push(e.cue);
    expect(r.fell).not.toBeNull();
    expect(r.fell!.cut).toBe(0);
    expect(riverPlankGap(r.fell!.at.x, r.fell!.at.y)).toBe(true);
    expect(events).toContain('plunge');
    expect(r.plunges).toBe(1);
    expect(r.resets).toBe(1);
    // Nobody is thrown and nobody is hurt: Moxie is on the back when it is stood up again.
    expect(r.tossed).toBe(0);
    const before = r.out;
    for (let t = 0; t < 10 && r.fell; t += FRAME) sim.step(FRAME);
    expect(r.fell).toBeNull();
    expect(r.out - before).toBeGreaterThan(RIVER_ROAD.planks.fall - 0.1);
    expect(s.moxie.aboard).toBe(true);
    const mouth = riverCutMouth(0, 1);
    expect(dist(s.player.pos, mouth.pos)).toBeLessThan(2);
    expect(riverPlankGap(s.player.pos.x, s.player.pos.y)).toBe(false);
    expect(sim.hd.stage).toBe('road-out');
  }, 60_000);

  it('has every gap leave the other half of the deck whole, and the road itself none', () => {
    const gaps = riverPlankGaps();
    expect(gaps.length).toBe(RIVER_ROAD.planks.gaps.length);
    const bridge = RIVER_CUTS[0];
    for (const g of RIVER_ROAD.planks.gaps) {
      const p = bridge.points[Math.round(g.at / RIVER_ROAD.spacing)];
      const at = (left: number) => ({ x: p.x + p.ty * left, y: p.y - p.tx * left });
      expect(riverPlankGap(at(12 * g.side).x, at(12 * g.side).y)).toBe(true);
      expect(riverPlankGap(at(0).x, at(0).y)).toBe(true);
      for (const left of [-6, -10, -20]) expect(riverPlankGap(at(left * g.side).x, at(left * g.side).y)).toBe(false);
      // Drawn open, and whole to a sled's runners until it is through.
      expect(riverHeight(at(12 * g.side).x, at(12 * g.side).y)).toBeLessThan(riverHeight(at(-10 * g.side).x, at(-10 * g.side).y) - 30);
      expect(Math.abs(riverHeight(at(12 * g.side).x, at(12 * g.side).y, false) - riverHeight(at(-10 * g.side).x, at(-10 * g.side).y))).toBeLessThan(3);
      expect(trestleLine(g.at) * g.side).toBeLessThan(-8);
    }
    for (let k = 0; k < 400; k++) {
      const at = riverRoadPoint((RIVER_LENGTH * k) / 400).pos;
      expect(riverPlankGap(at.x, at.y)).toBe(false);
    }
  });

  it('has a roof on the tunnel: rock overhead from one mouth to the other, and none over the trestle or the road', () => {
    const roof = riverRoof();
    const cut = RIVER_CUTS[roof.cut];
    expect(cut.kind).toBe('tunnel');
    const a = cut.points[roof.from].t;
    const b = cut.points[roof.to].t;
    // Most of the cut is under it: a tunnel, and not a porch at each end.
    expect(b - a).toBeGreaterThan(cut.length * 0.5);
    const mid = cut.points[Math.round((roof.from + roof.to) / 2)];
    expect(underRoof(mid.x, mid.y)).toBe(1);
    for (let i = roof.from + 3; i <= roof.to - 3; i++) {
      const p = cut.points[i];
      expect(underRoof(p.x, p.y)).toBeGreaterThan(0.5);
      // And the mountain really is over it there: higher than the roof on both sides of the slot.
      const wall = RIVER_ROAD.cuts[roof.cut].wall + 30;
      const floor = riverHeight(p.x, p.y);
      for (const k of [-1, 1]) expect(riverHeight(p.x - p.ty * k * wall, p.y + p.tx * k * wall) - floor).toBeGreaterThanOrEqual(RIVER_ROAD.roof.high + RIVER_ROAD.roof.over);
    }
    expect(underRoof(cut.points[2].x, cut.points[2].y)).toBe(0);
    expect(underRoof(cut.points[cut.points.length - 3].x, cut.points[cut.points.length - 3].y)).toBe(0);
    for (const p of RIVER_CUTS[0].points) expect(underRoof(p.x, p.y)).toBe(0);
    for (let k = 0; k <= 300; k++) {
      const at = riverRoadPoint((RIVER_LENGTH * k) / 300).pos;
      if (!riverCutAt(at.x, at.y)) expect(underRoof(at.x, at.y)).toBe(0);
    }
  });

  it('warns the follow camera before the roof and holds it down a boom’s length after', () => {
    const roof = riverRoof();
    const cut = RIVER_CUTS[roof.cut];
    const a = cut.points[roof.from].t;
    const b = cut.points[roof.to].t;
    const at = (t: number) => cut.points[Math.max(0, Math.min(cut.points.length - 1, Math.round(t / RIVER_ROAD.spacing)))];
    for (const p of cut.points) expect(nearRoof(p.x, p.y)).toBeGreaterThanOrEqual(underRoof(p.x, p.y) - 1e-9);
    // Down before the mouth, and still down with the sled 250 past the far one: the camera is behind it.
    for (const t of [a - ROOF_NEAR.set + 14, a, (a + b) / 2, b, b + ROOF_NEAR.set - 14]) {
      if (t < 0 || t > cut.length) continue;
      expect(nearRoof(at(t).x, at(t).y)).toBeGreaterThan(0.97);
    }
    expect(ROOF_NEAR.set).toBeGreaterThan(240);
    if (b + ROOF_NEAR.lead + 30 < cut.length) expect(nearRoof(at(b + ROOF_NEAR.lead + 30).x, at(b + ROOF_NEAR.lead + 30).y)).toBe(0);
    for (const p of RIVER_CUTS[0].points) expect(nearRoof(p.x, p.y)).toBe(0);
  });

  it('builds the roof as something the follow camera cannot be inside: a solid over every length of the tunnel', () => {
    const built = buildRiverStructures(buildRiverField());
    const roof = riverRoof();
    const cut = RIVER_CUTS[roof.cut];
    let covered = 0;
    let asked = 0;
    for (let i = roof.from + 2; i <= roof.to - 2; i++) {
      const p = cut.points[i];
      const floor = riverHeight(p.x, p.y);
      asked++;
      const over = built.cameraSolids.some((s) => p.x >= s.x0 && p.x <= s.x1 && p.y >= s.y0 && p.y <= s.y1 && s.lo >= floor + RIVER_ROAD.roof.high - 12 && s.hi > s.lo);
      if (over) covered++;
      // Nothing solid in the way of the sled itself: the roof starts well over a rider's head.
      for (const s of built.cameraSolids) {
        if (p.x >= s.x0 && p.x <= s.x1 && p.y >= s.y0 && p.y <= s.y1 && s.hi > floor + 4) expect(s.lo).toBeGreaterThan(floor + 50);
      }
    }
    expect(covered).toBe(asked);
    expect(RIVER_ROOF.lid).toBeGreaterThan(0);
  });

  it('leaves the valley road run as it was', () => {
    const sim = new HeliDropSim(SNOWMOBILE_ROAD_SEED);
    expect(sim.hd.region).toBe('valley');
    expect((sim.hd.point as PointState).cars).toBeFalsy();
    expect(statusBar(appFor(sim))).toMatch(/VALLEY ROAD RUN/);
    expect(courseOf('valley')?.id).toBe('valley');
    expect(courseOf('wild')).toBeNull();
  });
});
