// THE SNOWCAT NIGHT: the Lead drives the snowcat up the East Road of the Wild Mountain in the dark with Tomas and
// Moxie in the back, the four of the lift crew are found under the East Col slide before the storm shuts the
// mountain, everybody sits the night out in the machine, and in the morning it is driven home another way.
import { describe, expect, it } from 'vitest';
import { CAT_ROAD, CAT_ROAD_LINE, catRoadGap } from '../src/sim/cat-road';
import { dist, polylineLength } from '../src/sim/geometry';
import { HeliDropSim, catPointState } from '../src/sim/heli-drop';
import { HELI_CAT_SEED, HELI_ROAD_SEED, SCENARIOS, isCatDay } from '../src/sim/scenario';
import {
  CAT_NIGHT, CAT_SCENES, catCold, catGroundShut, catNightWorld, catPilot, catRoadDown, catRoadUp, catStorm, driftAt, newCatNight, plantDrifts, stepCatNight,
  type CatNightState,
} from '../src/sim/snowcat-night';
import { newSnowcatMotion, SNOWCAT_DRIVE } from '../src/sim/snowcat-drive';
import { WILD_TERRAIN } from '../src/sim/wild-mountain';
import { wildDebris } from '../src/sim/wild-mountain';
import { catHud, catNav } from '../src/ui/cat-panel';
import { catShot, CAT_SHOTS } from '../src/game/chase/cat-shot';
import { CAB_LAMP_REACH, lampFor } from '../src/game/chase/daylight';
import { catPanel } from '../src/ui/cat-panel';
import { SNOWCAT_CAMERAS } from '../src/app/camera';

const DT = 1 / 30;

function worldFor(sim: HeliDropSim) {
  const hd = sim.hd;
  const c = hd.cat as CatNightState;
  return catNightWorld(() => hd.point?.site.deposit ?? null, (q) => { const d = driftAt(c.drifts, q); return c.leg === 'up' && !!d && !d.cut; });
}

/** Play the night through on the scenario's own pilot. `rescue`: whether the game's Lead and Tomas work the slide, or nobody does. */
function play(attempt: number, rescue: boolean, until: (sim: HeliDropSim) => boolean = () => false): { sim: HeliDropSim; seconds: number; blocked: number; lowestMoxie: number } {
  const sim = new HeliDropSim(HELI_CAT_SEED, { attempt });
  const hd = sim.hd;
  const s = sim.state;
  const c = hd.cat as CatNightState;
  const world = worldFor(sim);
  let t = 0;
  let blocked = 0;
  let lowestMoxie = Infinity;
  while (t < 2600 && hd.stage !== 'results' && !until(sim)) {
    if (c.scene && c.scene.t > 0.5) sim.skipScene();
    if (s.player.mode === 'snowcat' && !c.scene && s.cat.motion && (c.leg === 'up' || c.leg === 'down')) {
      const p = catPilot(c, s.cat.motion, world);
      if (c.blade !== p.blade) sim.toggleCatBlade();
      sim.setSnowcatInput(p.input);
      if (s.cat.motion.status === 'blocked') { blocked++; sim.interact(); }
    }
    if (rescue && hd.stage === 'descent' && s.control.owner === 'moxie') sim.switchCharacter();
    sim.step(DT);
    t += DT;
    lowestMoxie = Math.min(lowestMoxie, s.moxie.stamina);
  }
  return { sim, seconds: t, blocked, lowestMoxie };
}

describe('the Snowcat Night: the board and the start', () => {
  it('is on the board before the road chapters', () => {
    const seeds = SCENARIOS.map((x) => x.seed);
    expect(seeds).toContain(HELI_CAT_SEED);
    expect(seeds.indexOf(HELI_CAT_SEED)).toBe(seeds.indexOf(HELI_ROAD_SEED) - 1);
    expect(isCatDay(HELI_CAT_SEED)).toBe(true);
    expect(isCatDay(HELI_ROAD_SEED)).toBe(false);
    expect(SCENARIOS.find((x) => x.seed === HELI_CAT_SEED)?.label).toMatch(/Snowcat Night/);
  });

  it('starts in a blizzard in the dark on the road at the foot of the Wild Mountain, the Lead driving, Tomas and Moxie in the back', () => {
    const sim = new HeliDropSim(HELI_CAT_SEED);
    const { hd, state: s } = sim;
    const c = hd.cat as CatNightState;
    expect(hd.stage).toBe('cat-up');
    expect(hd.region).toBe('wild');
    expect(c.leg).toBe('up');
    expect(c.scene?.id).toBe('depart');
    expect(c.dark).toBe(1);
    expect(s.player.mode).toBe('snowcat');
    expect(s.moxie.aboard).toBe(true);
    expect(dist(s.cat.pos, CAT_ROAD.base)).toBeLessThan(5);
    sim.step(DT);
    expect(s.weather.snowRate).toBeGreaterThan(0.55);
    expect(s.weather.ceiling).toBe('grounded');
    expect(hd.guests.map((g) => g.name)).toEqual(['Tomas']);
    expect(hd.point?.victims.map((v) => v.name)).toEqual([...CAT_NIGHT.crew]);
    expect(hd.point?.victims.every((v) => v.status === 'buried')).toBe(true);
    expect(hd.point?.left).toBeCloseTo(CAT_NIGHT.seconds, 0);
  });

  it('is the same night every time it is played, and a different slide on the next attempt', () => {
    const a = catPointState(HELI_CAT_SEED, 0);
    const b = catPointState(HELI_CAT_SEED, 0);
    const other = catPointState(HELI_CAT_SEED, 1);
    expect(a.site.centre).toEqual(b.site.centre);
    expect(a.victims.map((v) => v.hole)).toEqual(b.victims.map((v) => v.hole));
    expect(other.victims.map((v) => v.hole)).not.toEqual(a.victims.map((v) => v.hole));
    expect(plantDrifts(HELI_CAT_SEED, 0)).toEqual(plantDrifts(HELI_CAT_SEED, 0));
  });
});

describe('the Snowcat Night: the East Road', () => {
  it('runs up the far right of the mountain from the valley road to the open snow', () => {
    expect(CAT_ROAD_LINE[0]).toEqual(CAT_ROAD.base);
    expect(CAT_ROAD_LINE[CAT_ROAD_LINE.length - 1]).toEqual(CAT_ROAD.top);
    expect(polylineLength(CAT_ROAD_LINE)).toBeGreaterThan(7000);
    // East of the summit all the way up once it has left the valley road.
    for (const p of CAT_ROAD_LINE) if (p.y < 9300) expect(p.x).toBeGreaterThan(3500);
    expect(CAT_ROAD.top.y).toBeLessThan(CAT_ROAD.base.y - 6000);
  });

  it('has no tree, boulder or downed timber in it, and no ground the machine is kept off', () => {
    for (const p of WILD_TERRAIN.scenery()) expect(catRoadGap(p.pos)).toBeGreaterThan(CAT_ROAD.half);
    for (const d of wildDebris()) expect(Math.min(catRoadGap(d.a), catRoadGap(d.b))).toBeGreaterThan(CAT_ROAD.timber);
    for (const p of CAT_ROAD_LINE) expect(catGroundShut(p)).toBeNull();
  });

  it('has drifts across it, in the same places for a seed, none at the foot or the top', () => {
    const drifts = plantDrifts(HELI_CAT_SEED, 0);
    expect(drifts.length).toBeGreaterThanOrEqual(8);
    const length = polylineLength(CAT_ROAD_LINE);
    for (const d of drifts) {
      expect(d.s).toBeGreaterThanOrEqual(CAT_NIGHT.drift.first);
      expect(d.s).toBeLessThanOrEqual(length - CAT_NIGHT.drift.clearOfTop);
      expect(catRoadGap(d.pos)).toBeLessThan(2);
      expect(d.cut).toBe(false);
    }
  });

  it('goes home a different way: over the ridge under the summit and down the other side to the same valley road', () => {
    const site = catPointState(HELI_CAT_SEED, 0).site;
    const c = newCatNight(HELI_CAT_SEED, 0, site);
    const up = catRoadUp(c.park);
    const down = catRoadDown(c.park);
    expect(dist(down[down.length - 1], CAT_ROAD.base)).toBeLessThan(1);
    expect(dist(up[0], CAT_ROAD.base)).toBeLessThan(1);
    // Most of the way down is nowhere near the road it came up.
    const away = down.filter((p) => catRoadGap(p) > 600).length;
    expect(away / down.length).toBeGreaterThan(0.7);
    expect(Math.min(...down.map((p) => p.x))).toBeLessThan(2400);
  });
});

describe('the Snowcat Night: driving the machine', () => {
  const fresh = () => {
    const sim = new HeliDropSim(HELI_CAT_SEED);
    sim.skipScene();
    sim.step(DT);
    return sim;
  };
  const run = (sim: HeliDropSim, seconds: number, blade: boolean, stop: (c: CatNightState) => boolean = () => false) => {
    const c = sim.hd.cat as CatNightState;
    const world = worldFor(sim);
    for (let t = 0; t < seconds && !stop(c) && !c.scene; t += DT) {
      const m = sim.state.cat.motion;
      if (!m) break;
      if (c.blade !== blade) sim.toggleCatBlade();
      sim.setSnowcatInput(catPilot(c, m, world).input);
      sim.step(DT);
    }
  };

  it('blade down is slower and lays corduroy; blade up is quick and lays none', () => {
    const down = fresh();
    run(down, 14, true);
    const up = fresh();
    run(up, 14, false);
    const cd = down.hd.cat as CatNightState;
    const cu = up.hd.cat as CatNightState;
    expect(cd.groomed).toBeGreaterThan(200);
    expect(cu.groomed).toBe(0);
    // Once the turbo's two seconds off the line are behind both, the blade is what sets the pace.
    expect(cu.turbo).toBe(0);
    expect(Math.abs(up.state.cat.motion?.speed ?? 0)).toBeGreaterThan(Math.abs(down.state.cat.motion?.speed ?? 99) * 1.15);
    // The turbo's two seconds off the line are over the blade's pace by its share and no more; with it out, the blade's pace holds.
    expect(cd.topSpeed).toBeLessThanOrEqual(SNOWCAT_DRIVE.topSpeed * CAT_NIGHT.blade.pace * (1 + CAT_NIGHT.turbo.gain) + 2);
    expect(cd.turbo).toBe(0);
    expect(Math.abs(down.state.cat.motion?.speed ?? 99)).toBeLessThanOrEqual(SNOWCAT_DRIVE.topSpeed * CAT_NIGHT.blade.pace + 2);
  });

  it('wallows in a drift with the blade up, and cuts it with the blade down', () => {
    const sim = fresh();
    const c = sim.hd.cat as CatNightState;
    run(sim, 200, false, (x) => x.wallowed > 0);
    expect(c.wallowed).toBe(1);
    run(sim, 2, false);
    expect(Math.abs(sim.state.cat.motion?.speed ?? 99)).toBeLessThan(CAT_NIGHT.drift.wallow + 6);
    expect(c.driftsCut).toBe(0);
    run(sim, 40, true, (x) => x.driftsCut > 0);
    expect(c.driftsCut).toBe(1);
    expect(sim.state.radio.some((r) => /swimming/i.test(r.text))).toBe(true);
  });

  it('X is the blade, and the bar over the road says which way it is', () => {
    const sim = fresh();
    const c = sim.hd.cat as CatNightState;
    const was = c.blade;
    expect(JSON.stringify(sim.rideAHint())).toMatch(/blade/i);
    sim.requestRideA();
    expect(c.blade).toBe(!was);
    const app = { heli: sim, sim, layout: 'wide' } as never;
    expect(catHud(app)).toMatch(c.blade ? /BLADE DOWN/ : /BLADE UP/);
    expect(catNav(app, false)).toMatch(/East Road/);
  });

  it('on the steep the machine runs away with the blade up and the blade holds it', () => {
    const site = catPointState(HELI_CAT_SEED, 0).site;
    const c = newCatNight(HELI_CAT_SEED, 0, site);
    c.leg = 'down';
    c.road = catRoadDown(c.park);
    const steep = { heightAt: (x: number) => -x * 0.75, depthAt: () => 0.2 };
    const go = (blade: boolean, seconds: number) => {
      c.blade = blade;
      const notes: string[] = [];
      for (let t = 0; t < seconds; t += DT) notes.push(...stepCatNight(c, m, { steer: 0, throttle: 1, brake: 0 }, steep, DT).notes.map((n) => n.kind));
      return notes;
    };
    const m = newSnowcatMotion({ x: 0, y: 0 }, 0);
    const first = go(false, 8);
    expect(first).toContain('runaway');
    expect(m.speed).toBeGreaterThan(SNOWCAT_DRIVE.topSpeed);
    expect(c.runaways).toBe(1);
    const then = go(true, 6);
    expect(then).toContain('held');
    expect(m.speed).toBeLessThan(CAT_NIGHT.hill.anchor + 8);
    expect(c.running).toBe(false);
  });
});

describe('the Snowcat Night: the storm', () => {
  it('only gets stronger, and colder, for the fifteen minutes', () => {
    let last = catStorm(0);
    let cold = catCold(0);
    expect(cold).toBe(CAT_NIGHT.cold.from);
    for (let t = 30; t <= CAT_NIGHT.seconds; t += 30) {
      const st = catStorm(t);
      expect(st.k).toBeGreaterThanOrEqual(last.k);
      expect(st.snow).toBeGreaterThanOrEqual(last.snow);
      expect(st.windKmh).toBeGreaterThanOrEqual(last.windKmh);
      expect(st.sight).toBeLessThanOrEqual(last.sight);
      expect(catCold(t)).toBeLessThanOrEqual(cold);
      last = st;
      cold = catCold(t);
    }
    expect(cold).toBe(CAT_NIGHT.cold.to);
    expect(catStorm(0).snow).toBeGreaterThan(0.55);
  });
});

describe('the Snowcat Night: the whole night', () => {
  it('up the road, all four into the snowcat, the night, the morning and home another way', () => {
    const { sim, blocked, lowestMoxie } = play(0, true);
    const { hd, state: s } = sim;
    const c = hd.cat as CatNightState;
    expect(hd.stage).toBe('results');
    expect(blocked).toBe(0);
    expect(c.leg).toBe('done');
    expect(c.result?.up).not.toBeNull();
    expect(c.result?.down).not.toBeNull();
    expect(c.aboard.length).toBe(4);
    expect(c.driftsCut).toBe(c.drifts.length);
    expect(hd.point?.saved).toBe(4);
    expect(hd.point?.victims.every((v) => v.status === 'saved')).toBe(true);
    expect(c.morning).toBe(1);
    expect(s.weather.snowRate).toBe(0);
    expect(hd.results?.title).toMatch(/SNOWCAT NIGHT/);
    expect(hd.results?.outcome).toMatch(/All four/);
    expect(dist(s.cat.pos, CAT_ROAD.base)).toBeLessThan(200);
    // Moxie is never hurt and never run into the ground.
    expect(lowestMoxie).toBeGreaterThan(0);
    expect(s.moxie.state).not.toBe('recovering');
  }, 120_000);

  it('the scenes come in order: the road, the slide, the night, the morning, the valley', () => {
    const sim = new HeliDropSim(HELI_CAT_SEED);
    const seen: string[] = [];
    const c = sim.hd.cat as CatNightState;
    const world = worldFor(sim);
    for (let t = 0; t < 2600 && sim.hd.stage !== 'results'; t += DT) {
      if (c.scene && seen[seen.length - 1] !== c.scene.id) seen.push(c.scene.id);
      if (c.scene && c.scene.t > 0.3) sim.skipScene();
      const m = sim.state.cat.motion;
      if (sim.state.player.mode === 'snowcat' && !c.scene && m && (c.leg === 'up' || c.leg === 'down')) {
        const p = catPilot(c, m, world);
        if (c.blade !== p.blade) sim.toggleCatBlade();
        sim.setSnowcatInput(p.input);
      }
      if (sim.hd.stage === 'descent' && sim.state.control.owner === 'moxie') sim.switchCharacter();
      sim.step(DT);
    }
    expect(seen).toEqual(['depart', 'arrive', 'hunker', 'dawn', 'home']);
    for (const id of seen) expect(CAT_SCENES[id as keyof typeof CAT_SCENES].lines.length).toBeGreaterThan(0);
  }, 120_000);

  it('with nobody working the slide the storm shuts the mountain at fifteen minutes, and the night is still sat out and driven home from', () => {
    const { sim } = play(0, false);
    const { hd } = sim;
    const c = hd.cat as CatNightState;
    expect(hd.stage).toBe('results');
    expect(c.result?.up).not.toBeNull();
    expect(c.aboard.length).toBe(0);
    expect(hd.point?.saved).toBe(0);
    expect(hd.point?.left).toBe(0);
    expect(hd.results?.outcome).not.toMatch(/All four/);
  }, 120_000);

  it('a machine still on the road when the storm shuts the mountain stops where it is, and goes back down the road in the morning', () => {
    const sim = new HeliDropSim(HELI_CAT_SEED);
    const c = sim.hd.cat as CatNightState;
    sim.skipScene();
    sim.step(DT);
    for (let t = 0; t < CAT_NIGHT.seconds + 5 && c.leg === 'up'; t += DT) sim.step(DT);
    expect(c.leg).toBe('night');
    expect(c.scene?.id).toBe('hunker');
    expect(sim.hd.point?.saved).toBe(0);
    const { hd } = sim;
    const world = worldFor(sim);
    for (let t = 0; t < 900 && hd.stage !== 'results'; t += DT) {
      if (c.scene && c.scene.t > 0.3) sim.skipScene();
      const m = sim.state.cat.motion;
      if (!c.scene && m && c.leg === 'down') {
        const p = catPilot(c, m, world);
        if (c.blade !== p.blade) sim.toggleCatBlade();
        sim.setSnowcatInput(p.input);
      }
      sim.step(DT);
    }
    expect(hd.stage).toBe('results');
    expect(c.result?.up).toBeNull();
    expect(c.result?.down).not.toBeNull();
  }, 120_000);

  it('during the rescue Moxie has her nose and her squirrels, and the four go into the snowcat, not an aircraft', () => {
    const { sim } = play(0, true, (x) => x.hd.stage === 'descent' && (x.hd.cat as CatNightState).leg === 'rescue');
    const { hd, state: s } = sim;
    expect(hd.point?.phase).toBe('rescue');
    expect(hd.hunt?.squirrels.length).toBeGreaterThan(0);
    expect(s.player.mode).toBe('foot');
    expect(s.moxie.aboard).toBe(false);
    expect(hd.heli.status).toMatch(/Grounded/);
    expect(dist(s.cat.pos, (hd.cat as CatNightState).park)).toBeLessThan(CAT_NIGHT.park.reach + 5);
  }, 60_000);
});

describe('the Snowcat Night: the scene camera', () => {
  const hill = (x: number, y: number): number => (10000 - y) * 0.3 + x * 0.02;
  it('stands on the snow and looks at the machine all the way through every scene', () => {
    for (const id of Object.keys(CAT_SHOTS) as (keyof typeof CAT_SHOTS)[]) {
      for (const k of [0, 0.25, 0.5, 0.75, 1]) {
        const shot = catShot(id, k, { x: 3700, y: 2800 }, -1.4, hill);
        expect(shot.eye[2]).toBeGreaterThan(hill(shot.eye[0], shot.eye[1]) + 20);
        expect(Math.hypot(...shot.forward)).toBeCloseTo(1, 5);
        const to = [3700 - shot.eye[0], 2800 - shot.eye[1]];
        expect(to[0] * shot.forward[0] + to[1] * shot.forward[1]).toBeGreaterThan(0);
      }
    }
  });

  it('the morning shot starts far off and ends close on the machine; with less motion asked for it stands where it ends', () => {
    const far = catShot('dawn', 0, { x: 3700, y: 2800 }, -1.4, hill);
    const near = catShot('dawn', 1, { x: 3700, y: 2800 }, -1.4, hill);
    const d = (s: { eye: number[] }) => Math.hypot(s.eye[0] - 3700, s.eye[1] - 2800);
    expect(d(far)).toBeGreaterThan(1000);
    expect(d(near)).toBeLessThan(260);
    expect(catShot('dawn', 0, { x: 3700, y: 2800 }, -1.4, hill, true).eye).toEqual(near.eye);
  });
});

describe('the Snowcat Night: the driver\u2019s seat', () => {
  it('is the camera the machine starts with, and the panel says how to swap it for the view from outside', () => {
    expect(SNOWCAT_CAMERAS[0]).toBe('cab');
    const sim = new HeliDropSim(HELI_CAT_SEED);
    sim.skipScene();
    sim.step(DT);
    const words = (over: object) => catPanel({ heli: sim, sim, layout: 'wide', ...over } as never, sim);
    expect(words({})).toMatch(/C swaps the driver\u2019s seat for the view from outside/);
    expect(words({ controllerActive: true })).toMatch(/right stick swaps the driver\u2019s seat/);
    expect(words({ touch: true })).toMatch(/Camera swaps the driver\u2019s seat/);
  });

  it('from the seat the lamps carry far enough for the road and not so far that the night is lit', () => {
    const lamp = lampFor('headlight', 1);
    expect(CAB_LAMP_REACH).toBeLessThan(lamp.reach / 2);
    expect(CAB_LAMP_REACH).toBeGreaterThan(lamp.ahead + lamp.radius);
  });
});
