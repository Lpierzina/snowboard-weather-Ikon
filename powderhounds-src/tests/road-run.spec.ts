// THE VALLEY ROAD RUN, played through the sim as a player plays it. Four riders are down in tree wells at the foot of
// the Wild Mountain, the helicopter is grounded and the snowcat is ten minutes out. The Lead and Moxie take the
// resort's new fast sled down the valley road: about two minutes flat out, the creek jumped more than once. At the
// landing site the search is Moxie's, with squirrels in the same timber. Then the snowcat, and the road home.
import { describe, expect, it } from 'vitest';
import type { App } from '../src/app/app';
import { dist } from '../src/sim/geometry';
import { HeliDropSim } from '../src/sim/heli-drop';
import { heliGuests } from '../src/sim/heli-drop-plan';
import type { PointState } from '../src/sim/point-rescue';
import { ROAD_RUN, SCENE_WORDS, type RoadState } from '../src/sim/road-run';
import { SNOWMOBILE_ROAD_SEED, SCENARIOS, isPointDay, isRoadDay } from '../src/sim/scenario';
import { SNOWMOBILE_MODE } from '../src/sim/snowmobile';
import { CREEK_CROSSINGS, ROAD, ROAD_END, ROAD_LENGTH, ROAD_START, VALLEY, roadAt, roadPilot, roadPoint, valleyHeight } from '../src/sim/valley-road';
import { LANDING_ZONES } from '../src/sim/wild-mountain';
import { heliDebrief, heliPanel, heliStatus } from '../src/ui/heli-panels';
import { statusBar } from '../src/ui/panels';
import { roadHud, roadScene } from '../src/ui/road-panel';

const FRAME = 1 / 30;
const appFor = (sim: HeliDropSim): App => ({ heli: sim, sim, controllerActive: false, padHud: false, touch: false, seed: SNOWMOBILE_ROAD_SEED, playingMoxie: sim.state.control.owner === 'moxie' }) as unknown as App;
const road = (sim: HeliDropSim): RoadState => sim.hd.road as RoadState;
const wells = (sim: HeliDropSim): PointState => sim.hd.point as PointState;

/** Hold the throttle open down the road, the way the road's own pilot does, until the stage changes. */
function drive(sim: HeliDropSim, way: 1 | -1, limit = 400): number {
  const stage = sim.hd.stage;
  let off = 0;
  for (let t = 0; t < limit && sim.hd.stage === stage && sim.state.phase !== 'debrief'; t += FRAME) {
    const m = sim.state.snowmobile.motion;
    if (m && !road(sim).scene) {
      sim.setSnowmobileControls(roadPilot(sim.state.player.pos, m.heading, m.speed, way, 1));
      off = Math.max(off, Math.abs(roadAt(m.x, m.y).d));
    }
    sim.step(FRAME);
  }
  return off;
}

/** The player as the Lead, walking to the nearest of Moxie's marks and standing there to dig, until `done`. */
function digAtMarks(sim: HeliDropSim, done: () => boolean, limit = 700): void {
  const s = sim.state;
  const p = wells(sim);
  for (let t = 0; t < limit && !done(); t += FRAME) {
    const mark = p.victims.filter((v) => v.status === 'found' || v.status === 'digging').sort((a, b) => dist(a.hole, s.player.pos) - dist(b.hole, s.player.pos))[0];
    const d = mark ? dist(mark.hole, s.player.pos) : 0;
    sim.setMoveInput(mark && d > 25 ? { x: (mark.hole.x - s.player.pos.x) / d, y: (mark.hole.y - s.player.pos.y) / d } : { x: 0, y: 0 });
    sim.step(FRAME);
  }
  sim.setMoveInput({ x: 0, y: 0 });
}

describe('the valley road', () => {
  it('is about two minutes long at the fast sled’s top speed', () => {
    const seconds = ROAD_LENGTH / SNOWMOBILE_MODE.sport.topSpeed;
    expect(seconds).toBeGreaterThan(85);
    expect(seconds).toBeLessThan(125);
    expect(SNOWMOBILE_MODE.sport.topSpeed).toBeGreaterThan(SNOWMOBILE_MODE.arcade.topSpeed * 1.2);
  });

  it('runs from one end of the valley to the other, and knows where on it anything is', () => {
    expect(ROAD_START.s).toBeLessThan(ROAD_END.s);
    for (let s = 200; s < ROAD_LENGTH - 200; s += 613) {
      const at = roadPoint(s);
      expect(at.pos.x).toBeGreaterThan(0);
      expect(at.pos.x).toBeLessThan(VALLEY.width);
      expect(at.pos.y).toBeGreaterThan(0);
      expect(at.pos.y).toBeLessThan(VALLEY.height);
      const fix = roadAt(at.pos.x, at.pos.y);
      expect(Math.abs(fix.d)).toBeLessThan(2);
      expect(Math.abs(fix.s - s)).toBeLessThan(30);
      expect(Number.isFinite(valleyHeight(at.pos.x, at.pos.y))).toBe(true);
    }
    expect(ROAD.shoulder).toBeGreaterThan(0);
  });

  it('crosses the frozen creek more than once, in order down the road', () => {
    expect(CREEK_CROSSINGS.length).toBeGreaterThanOrEqual(4);
    for (let i = 0; i < CREEK_CROSSINGS.length; i++) {
      expect(CREEK_CROSSINGS[i]).toBeGreaterThan(i ? CREEK_CROSSINGS[i - 1] : ROAD_START.s);
      expect(CREEK_CROSSINGS[i]).toBeLessThan(ROAD_END.s);
    }
  });
});

describe('the valley road run', () => {
  it('is on the board as its own scenario, with nobody to check in', () => {
    expect(SCENARIOS.some((x) => x.seed === SNOWMOBILE_ROAD_SEED && /Valley Road Run/.test(x.label))).toBe(true);
    expect(isRoadDay(SNOWMOBILE_ROAD_SEED)).toBe(true);
    expect(isPointDay(SNOWMOBILE_ROAD_SEED)).toBe(false);
    expect(heliGuests(SNOWMOBILE_ROAD_SEED)).toEqual([]);
  });

  it('opens on a scene with the Lead on the sled, Moxie behind, and ten minutes on the clock', () => {
    const sim = new HeliDropSim(SNOWMOBILE_ROAD_SEED);
    const s = sim.state;
    expect(sim.hd.stage).toBe('road-out');
    expect(sim.hd.region).toBe('valley');
    expect(s.player.mode).toBe('snowmobile');
    expect(s.snowmobile.motion?.mode).toBe('sport');
    expect(s.moxie.aboard).toBeTruthy();
    expect(wells(sim).left).toBe(ROAD_RUN.seconds);
    expect(ROAD_RUN.seconds).toBe(600);
    expect(road(sim).scene?.id).toBe('depart');
    expect(roadScene(appFor(sim))).toContain(SCENE_WORDS.depart.title);
    expect(roadHud(appFor(sim))).toBe('');
    // Nobody changes seats on a moving sled, and the scene is the player's to end.
    expect(sim.characterSwitchBlock()).not.toBeNull();
    const at = { ...s.player.pos };
    for (let t = 0; t < 2; t += FRAME) sim.step(FRAME);
    expect(dist(at, s.player.pos)).toBeGreaterThan(40);
    expect(s.weather.ceiling).toBe('grounded');
    expect(sim.checkSkipScene()).toBeNull();
    expect(sim.skipScene().ok).toBe(true);
    sim.step(FRAME);
    expect(road(sim).scene).toBeNull();
    expect(sim.checkSkipScene()).not.toBeNull();
    expect(sim.characterSwitchBlock()).toMatch(/driving/);
    expect(roadHud(appFor(sim))).toMatch(/until the snowcat/);
    expect(statusBar(appFor(sim))).toMatch(/VALLEY ROAD RUN/);
    expect(statusBar(appFor(sim))).toMatch(/Helicopter grounded/);
    expect(heliStatus(appFor(sim))).toMatch(/valley road/i);
    expect(heliPanel(appFor(sim))).toMatch(/creek/i);
  });

  it('puts the four in tree wells near the landing site: one radio, three whistles, the same every time for a play', () => {
    const lz = LANDING_ZONES['valley-lz'].pos;
    const a = wells(new HeliDropSim(SNOWMOBILE_ROAD_SEED));
    const b = wells(new HeliDropSim(SNOWMOBILE_ROAD_SEED));
    const c = wells(new HeliDropSim(SNOWMOBILE_ROAD_SEED, { attempt: 1 }));
    expect(a.wells).toBe(true);
    expect(a.victims).toHaveLength(4);
    expect(a.victims.map((v) => v.signal).sort()).toEqual(['radio', 'whistle', 'whistle', 'whistle']);
    for (const v of a.victims) {
      expect(v.status).toBe('buried');
      expect(dist(v.pos, lz)).toBeGreaterThan(ROAD_RUN.wells.from - 40);
      expect(dist(v.pos, lz)).toBeLessThan(ROAD_RUN.wells.to + 40);
      for (const o of a.victims) if (o !== v) expect(dist(o.pos, v.pos)).toBeGreaterThan(50);
    }
    expect(b.victims.map((v) => v.pos)).toEqual(a.victims.map((v) => v.pos));
    expect(c.victims.map((v) => v.pos)).not.toEqual(a.victims.map((v) => v.pos));
  });

  it('plays from the resort to the wells and home again with all four in the snowcat', () => {
    const sim = new HeliDropSim(SNOWMOBILE_ROAD_SEED);
    const hd = sim.hd;
    const s = sim.state;
    const r = road(sim);
    const p = wells(sim);

    // The road out: flat out is about two minutes, and the creek is in the way more than once.
    const off = drive(sim, 1);
    expect(hd.stage).toBe('descent');
    expect(r.out).toBeGreaterThan(90);
    expect(r.out).toBeLessThan(150);
    expect(r.flights).toBeGreaterThanOrEqual(3);
    expect(r.topSpeed).toBeGreaterThan(300);
    expect(r.resets).toBeLessThanOrEqual(2);
    expect(off).toBeLessThan(400);
    expect(p.left).toBeGreaterThan(ROAD_RUN.seconds - 170);

    // At the foot of the Wild Mountain the sled is parked and the search is Moxie's, with squirrels about.
    expect(hd.region).toBe('wild');
    expect(r.leg).toBe('rescue');
    expect(s.control.owner).toBe('moxie');
    expect(s.player.mode).toBe('foot');
    expect(dist(s.snowmobile.pos, LANDING_ZONES['valley-lz'].pos)).toBeLessThan(120);
    expect(hd.hunt?.squirrels.length ?? 0).toBeGreaterThanOrEqual(8);
    expect(p.phase).toBe('rescue');
    expect(heliPanel(appFor(sim))).toMatch(/tree well/i);

    // The player takes the Lead and digs where she marks; on her own Moxie works the people, not the squirrels.
    expect(sim.switchCharacter().ok).toBe(true);
    digAtMarks(sim, () => p.phase !== 'rescue');
    expect(p.victims.map((v) => v.status)).toEqual(['staged', 'staged', 'staged', 'staged']);
    expect(p.phase).toBe('bonus');
    expect(p.left).toBeGreaterThan(0);
    expect(r.cat).toBeNull();

    // Until the snowcat is in, the squirrels are hers.
    digAtMarks(sim, () => r.scene?.id === 'snowcat');
    expect(r.scene?.id).toBe('snowcat');
    expect(p.seconds).toBeGreaterThan(ROAD_RUN.seconds - 1);
    expect(r.cat).not.toBeNull();
    expect(roadScene(appFor(sim))).toMatch(/All four are out/);
    for (let t = 0; t < 30 && hd.stage === 'descent'; t += FRAME) sim.step(FRAME);
    expect(dist(s.cat.pos, LANDING_ZONES['valley-lz'].pos)).toBeLessThan(160);

    // All four in the snowcat, and the sled goes home the way it came.
    expect(hd.stage).toBe('road-back');
    expect(hd.region).toBe('valley');
    expect(p.saved).toBe(4);
    expect(p.result?.saved).toBe(4);
    expect(s.control.owner).toBe('lead');
    expect(s.player.mode).toBe('snowmobile');
    expect(s.moxie.aboard).toBeTruthy();
    drive(sim, -1);
    for (let t = 0; t < 30 && s.phase !== 'debrief'; t += FRAME) sim.step(FRAME);
    expect(s.phase).toBe('debrief');
    expect(r.leg).toBe('done');
    expect(r.back).toBeGreaterThan(90);
    expect(r.back).toBeLessThan(150);
    expect(r.result).toMatchObject({ flights: r.flights, resets: r.resets });
    expect(hd.results?.title).toMatch(/VALLEY ROAD RUN/);
    expect(heliDebrief(appFor(sim))).toMatch(/VALLEY ROAD RUN/);
  }, 120_000);

  it('is winnable on other plays too: on her own Moxie finds all four wherever they are, and leaves the squirrels alone', () => {
    for (const attempt of [1, 4, 6, 9]) {
      const sim = new HeliDropSim(SNOWMOBILE_ROAD_SEED, { attempt });
      const p = wells(sim);
      drive(sim, 1);
      expect(sim.switchCharacter().ok).toBe(true);
      digAtMarks(sim, () => p.phase !== 'rescue');
      expect(p.victims.map((v) => v.status), `play ${attempt}`).toEqual(['staged', 'staged', 'staged', 'staged']);
      expect(p.left, `play ${attempt}`).toBeGreaterThan(120);
      expect(road(sim).distracted).toBe(0);
    }
  }, 120_000);

  it('brings the snowcat at ten minutes whether or not anyone has been found', () => {
    const sim = new HeliDropSim(SNOWMOBILE_ROAD_SEED);
    const r = road(sim);
    const p = wells(sim);
    drive(sim, 1);
    expect(sim.hd.stage).toBe('descent');
    // Moxie sits where she got off the sled.
    for (let t = 0; t < ROAD_RUN.seconds + 5 && !r.cat; t += FRAME) sim.step(FRAME);
    expect(r.cat).not.toBeNull();
    expect(p.left).toBe(0);
    expect(p.calledOff).toBe(true);
    for (let t = 0; t < 30 && sim.hd.stage === 'descent'; t += FRAME) sim.step(FRAME);
    expect(sim.hd.stage).toBe('road-back');
    expect(p.saved).toBe(0);
    expect(p.result?.saved).toBe(0);
  }, 120_000);

  it('fills her nose with a squirrel that is nearer than anyone under the snow', () => {
    const sim = new HeliDropSim(SNOWMOBILE_ROAD_SEED);
    const p = wells(sim);
    drive(sim, 1);
    expect(sim.state.control.owner).toBe('moxie');
    const hunt = sim.hd.hunt;
    expect(hunt).toBeTruthy();
    // Put her beside the squirrel that is furthest from everyone under the snow.
    const far = [...(hunt?.squirrels ?? [])].sort((a, b) => Math.min(...p.victims.map((v) => dist(v.pos, b.pos))) - Math.min(...p.victims.map((v) => dist(v.pos, a.pos))))[0];
    let seen = false;
    for (let t = 0; t < 6 && !seen; t += FRAME) {
      sim.state.moxie.pos = { x: far.pos.x + 14, y: far.pos.y + 10 };
      sim.step(FRAME);
      seen = sim.noseSubject() === 'squirrel';
    }
    expect(seen).toBe(true);
  }, 60_000);
});
