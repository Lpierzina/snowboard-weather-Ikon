// THE VALLEY ROAD RUN, after it was played: the fast sled's bars are calmer, a jump stands across the way into each
// short cut, the creek is painted as water, two of the four in the tree wells left something showing above the snow,
// and Moxie's ring is a different colour for a squirrel than for a person.
import { describe, expect, it } from 'vitest';
import { SLED_STICK, touchSledInput } from '../src/app/touch';
import { DogMesh } from '../src/game/chase/dog';
import { DOG_RIDE, dogRideTarget, stepDogRide } from '../src/game/chase/dog-ride';
import { sledAssist } from '../src/sim/snowmobile-assist';
import type { App } from '../src/app/app';
import { SPEED_SNOW, SpeedSnow, type SpeedSnowInput } from '../src/game/speed-snow';
import { roadHud } from '../src/ui/road-panel';
import { flagFigure, tellFigure } from '../src/game/chase/rescue-figures';
import { PointView, type PointViewHost } from '../src/game/point-view';
import { dist } from '../src/sim/geometry';
import { HeliDropSim } from '../src/sim/heli-drop';
import type { PointState } from '../src/sim/point-rescue';
import { ROAD_RUN, type RoadState } from '../src/sim/road-run';
import { SNOWMOBILE_ROAD_SEED } from '../src/sim/scenario';
import { SNOWMOBILE_MODE, newSnowmobile, seatSnowmobile, stepSnowmobile, type SnowmobileEvent, type SnowmobileWorld } from '../src/sim/snowmobile';
import { ROAD, SHORT_CUTS, cutAt, cutLift, cutShapes, jumpIns, roadAt, roadPilot, roadSnow, valleyForest, valleySledWorld, wayAt } from '../src/sim/valley-road';
import { ScentMemory, scentColour, scentHudModel } from '../src/ui/scent-hud';

const FRAME = 1 / 60;
const open: SnowmobileWorld = valleySledWorld(() => null);
const flat: SnowmobileWorld = { heightAt: () => 0, snowAt: () => 'packed' };
const wells = (sim: HeliDropSim): PointState => sim.hd.point as PointState;

function driveOut(sim: HeliDropSim): void {
  for (let t = 0; t < 400 && sim.hd.stage === 'road-out'; t += 1 / 30) {
    const m = sim.state.snowmobile.motion;
    if (m && !(sim.hd.road as RoadState).scene) sim.setSnowmobileControls(roadPilot(sim.state.player.pos, m.heading, m.speed, 1, 1));
    sim.step(1 / 30);
  }
}

describe('the fast sled’s bars', () => {
  /** Flat out, then a flick of full lock for `hold` seconds and let go: how far round it went, and how hard it was turning. */
  const flick = (mode: 'sport' | 'arcade', hold: number): { turned: number; rate: number } => {
    const sled = newSnowmobile({ x: 0, y: 0 }, 0, mode);
    seatSnowmobile(sled, flat);
    for (let t = 0; t < 9; t += FRAME) stepSnowmobile(sled, { throttle: 1, brake: 0, steer: 0 }, flat, FRAME);
    const from = sled.heading;
    let rate = 0;
    for (let t = 0; t < hold + 0.6; t += FRAME) {
      const before = sled.heading;
      stepSnowmobile(sled, { throttle: 1, brake: 0, steer: t < hold ? 1 : 0 }, flat, FRAME);
      rate = Math.max(rate, Math.abs(sled.heading - before) / FRAME);
    }
    return { turned: Math.abs(sled.heading - from), rate };
  };

  it('is the calmest of the sleds at speed: a flick of the stick is a lean, not a swerve', () => {
    const sport = flick('sport', 0.15);
    const arcade = flick('arcade', 0.15);
    expect(sport.turned).toBeGreaterThan(0.01);
    expect(sport.turned).toBeLessThan(0.3);
    expect(sport.rate).toBeLessThan(arcade.rate * 0.8);
    // Held over, it still comes round: slower hands, not no hands.
    expect(flick('sport', 1.2).turned).toBeGreaterThan(0.5);
    expect(SNOWMOBILE_MODE.sport.steerRate).toBeLessThan(SNOWMOBILE_MODE.arcade.steerRate);
  });

  it('holds the road flat out without sawing at the bars', () => {
    const sim = new HeliDropSim(SNOWMOBILE_ROAD_SEED);
    const r = sim.hd.road as RoadState;
    let flips = 0;
    let last = 0;
    let time = 0;
    for (let t = 0; t < 400 && sim.hd.stage === 'road-out'; t += 1 / 30) {
      const m = sim.state.snowmobile.motion;
      if (m && !r.scene) {
        const input = roadPilot(sim.state.player.pos, m.heading, m.speed, 1, 1);
        sim.setSnowmobileControls(input);
        const side = Math.abs(input.steer) > 0.25 ? Math.sign(input.steer) : 0;
        if (side && last && side !== last) flips++;
        if (side) last = side;
        time += 1 / 30;
      }
      sim.step(1 / 30);
    }
    expect(sim.hd.stage).toBe('descent');
    expect(r.resets).toBeLessThanOrEqual(2);
    // Fewer than one hard change of side a second, the whole way down.
    expect(flips / time).toBeLessThan(1);
  }, 120_000);
});

describe('the jump into each short cut', () => {
  it('stands right across the way in at both ends, higher than the bumps down the middle of the road', () => {
    const J = ROAD.cut.jump;
    expect(jumpIns()).toHaveLength(SHORT_CUTS.length * 2);
    expect(J.high).toBeGreaterThan(ROAD.crest.high[1]);
    for (const j of jumpIns()) {
      expect(cutLift(j.pos.x, j.pos.y)).toBeCloseTo(J.high, 1);
      expect(cutLift(j.pos.x - j.tangent.x * (J.top / 2 + J.ramp + 4), j.pos.y - j.tangent.y * (J.top / 2 + J.ramp + 4))).toBeLessThan(0.01);
      // It stands off the road, in the mouth of the short cut.
      expect(roadAt(j.pos.x, j.pos.y).d).toBeGreaterThan(ROAD.shoulder + 20);
      // Packed and clear of trees from edge to edge: nothing to go round it for.
      for (const off of [-J.half, 0, J.half]) {
        const x = j.pos.x - j.tangent.y * off;
        const y = j.pos.y + j.tangent.x * off;
        expect(roadSnow(x, y)).toBe('packed');
        expect(valleyForest(x, y)).toBe(0);
      }
    }
  });

  it('opens the short cut out where a sled comes down off it, and narrows to a sled and a half further in', () => {
    const A = ROAD.cut.apron;
    for (const [ci, c] of SHORT_CUTS.entries()) {
      const at = (t: number, off: number): { x: number; y: number } => {
        const p = c.points[Math.round(t / ROAD.spacing)];
        return { x: p.x - p.ty * off, y: p.y + p.tx * off };
      };
      const beside = ROAD.cut.packed * 1.6;
      for (const end of [0, 1]) {
        // A little way past the jump at that end.
        const j = jumpIns()[ci * 2 + end];
        const p = { x: j.pos.x + j.tangent.x * 80 - j.tangent.y * beside, y: j.pos.y + j.tangent.y * 80 + j.tangent.x * beside };
        const fix = cutAt(p.x, p.y);
        expect(fix && fix.cut).toBe(ci);
        expect(fix && fix.wide).toBeGreaterThan(A.wide * 0.9);
        expect(roadSnow(p.x, p.y)).toBe('packed');
        expect(valleyForest(p.x, p.y)).toBe(0);
      }
      const mid = at(c.length / 2, beside);
      expect(cutAt(mid.x, mid.y)?.wide).toBe(1);
      expect(roadSnow(mid.x, mid.y)).not.toBe('packed');
      // What draws it is told the same widths.
      const shape = cutShapes()[ci];
      expect(Math.max(...shape.map((s) => s.wide))).toBeCloseTo(A.wide, 1);
      expect(Math.min(...shape.map((s) => s.wide))).toBe(1);
    }
  });

  it('throws a sled turned in at speed into the air and onto the short cut, where it rides on', () => {
    let clear = 0;
    for (const [ci, c] of SHORT_CUTS.entries()) {
      for (const end of [0, 1] as const) {
        const pts = end ? [...c.points].reverse() : c.points;
        const dir = end ? -1 : 1;
        const sled = newSnowmobile({ x: pts[1].x, y: pts[1].y }, Math.atan2(pts[1].ty * dir, pts[1].tx * dir), 'sport');
        seatSnowmobile(sled, open);
        sled.speed = 235;
        const events: SnowmobileEvent[] = [];
        let high = 0;
        let air = 0;
        let landedAt: { x: number; y: number } | null = null;
        let flight = 0;
        let best = 0;
        for (let t = 0; t < 4.5; t += FRAME) {
          let near = 0;
          for (let i = 0; i < pts.length; i += 1) if (Math.hypot(pts[i].x - sled.x, pts[i].y - sled.y) < Math.hypot(pts[near].x - sled.x, pts[near].y - sled.y)) near = i;
          const aim = pts[Math.min(pts.length - 1, near + 7)];
          let turn = Math.atan2(aim.y - sled.y, aim.x - sled.x) - sled.heading;
          while (turn > Math.PI) turn -= Math.PI * 2;
          while (turn < -Math.PI) turn += Math.PI * 2;
          const got = stepSnowmobile(sled, { throttle: sled.speed < 235 ? 0.9 : 0, brake: 0, steer: Math.max(-1, Math.min(1, turn * 3)) }, open, FRAME).events;
          events.push(...got);
          high = Math.max(high, sled.clearance);
          if (sled.clearance > 0.3) air += FRAME;
          // Where the longest flight came down: the hop over the road's ploughed edge on the way in does not count.
          flight = Math.max(flight, sled.clearance);
          if (got.some((e) => e.kind === 'landing')) {
            if (flight >= best) { best = flight; landedAt = { x: sled.x, y: sled.y }; }
            flight = 0;
          }
        }
        const label = `short cut ${ci}, end ${end}`;
        expect(events.some((e) => e.kind === 'launch'), label).toBe(true);
        if (high > 3) clear++;
        expect(air, label).toBeGreaterThan(0.25);
        const landing = events.find((e) => e.kind === 'landing');
        expect(landing && landing.kind === 'landing' && landing.crash, label).toBeFalsy();
        expect(landedAt, label).not.toBeNull();
        if (landedAt) {
          expect(roadSnow(landedAt.x, landedAt.y), label).toBe('packed');
          expect(cutAt(landedAt.x, landedAt.y)?.cut, label).toBe(ci);
        }
        expect(sled.status, label).toBe('riding');
        expect(wayAt(sled.x, sled.y).on, label).toBe('cut');
        expect(sled.speed, label).toBeGreaterThan(120);
        // What it lands on is built up above the forest floor: the higher path.
        if (landedAt) expect(cutLift(landedAt.x, landedAt.y), label).toBeGreaterThan(ROAD.cut.jump.bench * 0.8);
      }
    }
    // Where the ground climbs away under it the sled skims; everywhere else it is well clear of the snow.
    expect(clear).toBeGreaterThanOrEqual(3);
  });
});

describe('what is left showing above a tree well', () => {
  it('is there for two of the four, not the same thing twice, and the same every time for a play', () => {
    const a = wells(new HeliDropSim(SNOWMOBILE_ROAD_SEED));
    const b = wells(new HeliDropSim(SNOWMOBILE_ROAD_SEED));
    const tells = a.victims.filter((v) => v.tell);
    expect(tells).toHaveLength(ROAD_RUN.wells.tells);
    expect(new Set(tells.map((v) => v.tell)).size).toBe(tells.length);
    for (const v of tells) expect(['hand', 'skis', 'board']).toContain(v.tell);
    expect(b.victims.map((v) => v.tell ?? null)).toEqual(a.victims.map((v) => v.tell ?? null));
    // Across plays every kind turns up.
    const kinds = new Set<string>();
    for (let attempt = 0; attempt < 8; attempt++) for (const v of wells(new HeliDropSim(SNOWMOBILE_ROAD_SEED, { attempt })).victims) if (v.tell) kinds.add(v.tell);
    expect([...kinds].sort()).toEqual(['board', 'hand', 'skis']);
    // As many squirrels in the timber as there were.
  });

  it('marks them for Moxie when she comes within sight of it, and nobody else from the same way off', () => {
    const sim = new HeliDropSim(SNOWMOBILE_ROAD_SEED);
    const p = wells(sim);
    driveOut(sim);
    expect(p.phase).toBe('rescue');
    // As many squirrels in the timber as there were.
    expect(ROAD_RUN.squirrels).toBe(16);
    expect(sim.hd.hunt?.squirrels.length).toBeGreaterThan(8);
    const shown = p.victims.find((v) => v.tell && v.status === 'buried');
    const hidden = p.victims.find((v) => !v.tell && v.status === 'buried');
    if (!shown || !hidden) throw new Error('the wells are not as planted');
    const near = ROAD_RUN.wells.see * 0.5;
    // Away from everyone first: nothing is marked from out of sight.
    const others = p.victims.filter((v) => v !== hidden);
    const dir = { x: hidden.hole.x - others[0].hole.x, y: hidden.hole.y - others[0].hole.y };
    const l = Math.hypot(dir.x, dir.y) || 1;
    for (let t = 0; t < 1; t += 1 / 30) {
      sim.state.moxie.pos = { x: hidden.hole.x + (dir.x / l) * near, y: hidden.hole.y + (dir.y / l) * near };
      sim.step(1 / 30);
    }
    expect(hidden.foundAt).toBeNull();
    for (let t = 0; t < 1 && shown.foundAt === null; t += 1 / 30) {
      sim.state.moxie.pos = { x: shown.hole.x + near, y: shown.hole.y };
      sim.step(1 / 30);
    }
    expect(shown.foundAt).not.toBeNull();
    expect(shown.foundBy).toBe('sight');
    expect(shown.status).toBe('found');
    expect(dist(sim.state.moxie.pos, shown.hole)).toBeGreaterThan(30);
  }, 120_000);

  it('is a small bright thing on the snow at the hole until they are out, in the follow camera', () => {
    const host = {
      sprite: (name: string, x: number, y: number) => {
        const o: Record<string, unknown> = { name, x, y, visible: true };
        for (const call of ['setScale', 'setDepth', 'setAlpha', 'setRotation', 'setVisible', 'setPosition']) o[call] = () => o;
        o.destroy = () => {};
        return o;
      },
      setFrame: () => {},
      seen: (facing: { x: number; y: number }) => facing,
    } as unknown as PointViewHost;
    const view = new PointView(host);
    const p = wells(new HeliDropSim(SNOWMOBILE_ROAD_SEED));
    p.phase = 'rescue';
    p.inSight = true;
    p.spotted = true;
    view.sync({ figure: 0.6, machine: 0.5, solidSleds: true, onSnow: true, time: 1, still: false, point: p });
    expect(view.tells).toBe(2);
    const tells = p.victims.filter((v) => v.tell);
    for (const v of tells) {
      const solid = view.solids.find((s) => s.x === v.hole.x && s.y === v.hole.y);
      expect(solid?.mesh).toBe(tellFigure(v.tell!, v.outfit));
    }
    const flag = flagFigure(0);
    let flagTop = 0;
    for (let i = 0; i < flag.count; i++) flagTop = Math.max(flagTop, flag.data[i * (flag.data.length / flag.count) + 2]);
    for (const kind of ['hand', 'skis', 'board'] as const) {
      const mesh = tellFigure(kind, 1);
      expect(mesh.count % 3).toBe(0);
      expect(mesh.count).toBeGreaterThan(30);
      let top = 0;
      for (let i = 0; i < mesh.count; i++) top = Math.max(top, mesh.data[i * (mesh.data.length / mesh.count) + 2]);
      // It stands up out of the snow, and not as tall as a person.
      expect(top).toBeGreaterThan(8);
      expect(top).toBeLessThan(flagTop * 0.75);
    }
    tells[0].status = 'staged';
    tells[0].outAt = 5;
    view.sync({ figure: 0.6, machine: 0.5, solidSleds: true, onSnow: true, time: 1.1, still: false, point: p });
    expect(view.tells).toBe(1);
  });
});

describe('her ring, by whose scent it is', () => {
  const base = { now: 10, pos: { x: 0, y: 0 }, facing: { x: 0, y: -1 }, noseDown: true, clue: 0, dig: 0, investigate: false, memory: new ScentMemory() };

  it('is green for a squirrel and orange for a person, at every strength there is a scent', () => {
    for (const k of [0.4, 0.6, 0.8, 1]) {
      const [hr, hg] = scentColour(k, 'human');
      const [sr, sg, sb] = scentColour(k, 'squirrel');
      expect(hr).toBeGreaterThan(hg);
      expect(sg).toBeGreaterThan(sr + 40);
      expect(sg).toBeGreaterThan(sb);
    }
    expect(scentColour(0, 'squirrel')).toEqual(scentColour(0, 'human'));
    expect(scentColour(0.7)).toEqual(scentColour(0.7, 'human'));
  });

  it('says which it is: the model carries the subject, and in the tree wells the words name the squirrel', () => {
    const squirrel = scentHudModel({ ...base, mixed: true, hunt: { strength: 0.7, toward: { x: 1, y: 0 }, distance: 90, under: false, over: false } });
    expect(squirrel.subject).toBe('squirrel');
    expect(squirrel.title).toMatch(/Squirrel/);
    const person = scentHudModel({ ...base, mixed: true, hunt: null, rescue: { what: 'scent', strength: 0.7, toward: { x: 1, y: 0 }, distance: 90, under: false, left: 3, over: false, helping: false } });
    expect(person.subject).toBe('human');
    expect(person.title).not.toMatch(/Squirrel/);
    expect(scentHudModel({ ...base, hunt: null }).subject).toBeNull();
  });
});

describe('the light snow the sled drives into', () => {
  const run = (input: Partial<SpeedSnowInput>, seconds = 3): SpeedSnow => {
    const snow = new SpeedSnow();
    for (let t = 0; t < seconds; t += FRAME) snow.step(FRAME, { pace: 0, accel: 0, off: 0, show: 1, reduced: false, ...input });
    return snow;
  };

  it('sifts down as dots at a standstill and streaks out of the middle the faster the sled goes', () => {
    const still = run({ pace: 0 });
    const half = run({ pace: 0.5 });
    const flat = run({ pace: 1 });
    expect(still.streaks.length).toBeGreaterThan(SPEED_SNOW.flakes * 0.5);
    expect(still.longest).toBeLessThan(0.01);
    expect(half.longest).toBeGreaterThan(still.longest * 4);
    expect(flat.longest).toBeGreaterThan(half.longest * 1.4);
    // Outward: every streak ends further from the middle than it starts.
    for (const s of flat.streaks) expect(Math.hypot(s.x1 - 0.5, s.y1 - 0.44)).toBeGreaterThanOrEqual(Math.hypot(s.x0 - 0.5, s.y0 - 0.44) - 1e-9);
    // A light fall: it never hides the road.
    expect(flat.streaks.length).toBeLessThanOrEqual(SPEED_SNOW.flakes);
    for (const s of flat.streaks) expect(s.alpha).toBeLessThanOrEqual(0.9);
  });

  it('smears longer while the sled is pulling than at the same speed held, and not at all for slowing', () => {
    const mean = (snow: SpeedSnow): number => snow.streaks.reduce((sum, s) => sum + Math.hypot(s.x1 - s.x0, s.y1 - s.y0), 0) / snow.streaks.length;
    const held = mean(run({ pace: 0.5 }));
    expect(mean(run({ pace: 0.5, accel: SPEED_SNOW.hard }))).toBeGreaterThan(held * 1.8);
    expect(mean(run({ pace: 0.5, accel: -200 }))).toBeCloseTo(held, 6);
  });

  it('comes from where the sled is going when the camera looks across it, is still with reduced motion, and gone when not shown', () => {
    const across = run({ pace: 1, off: 0.5 });
    const cx = across.streaks.reduce((sum, s) => sum + s.x0, 0) / across.streaks.length;
    expect(cx).toBeGreaterThan(0.6);
    const calm = run({ pace: 1, accel: 200, reduced: true });
    expect(calm.streaks.length).toBeLessThanOrEqual(SPEED_SNOW.still);
    expect(calm.longest).toBeLessThan(0.01);
    expect(run({ pace: 1, show: 0 }).streaks).toHaveLength(0);
  });

  it('is on the road’s own readout too: a gauge of the sled’s top speed with a head that grows as it pulls', () => {
    const sim = new HeliDropSim(SNOWMOBILE_ROAD_SEED);
    const r = sim.hd.road as RoadState;
    let pulled = 0;
    let html = '';
    for (let t = 0; t < 30 && sim.hd.stage === 'road-out'; t += 1 / 30) {
      const m = sim.state.snowmobile.motion;
      if (m && !r.scene) {
        sim.setSnowmobileControls(roadPilot(sim.state.player.pos, m.heading, m.speed, 1, 1));
        if (r.accel > pulled) {
          pulled = r.accel;
          html = roadHud({ heli: sim, sim, controllerActive: false, padHud: false, touch: false, seed: SNOWMOBILE_ROAD_SEED, playingMoxie: false } as unknown as App);
        }
      }
      sim.step(1 / 30);
    }
    // Setting off flat out it pulls hard, and by the end of half a minute it is holding its speed.
    expect(pulled).toBeGreaterThan(60);
    expect(Math.abs(r.accel)).toBeLessThan(pulled * 0.5);
    expect(html).toMatch(/data-road-gauge data-surge="up"/);
    expect(html).toMatch(/roadhud__needle" style="width:\d/);
  }, 60_000);
});

describe('Moxie on the back of the sled', () => {
  const still = { steer: 0, pace: 0, roll: 0, wheelie: 0, accel: 0, suspension: 0, airborne: false };

  it('moves with it: into a turn, back as it pulls, forward as it brakes, down into a landing and up in the air', () => {
    expect(dogRideTarget(still)).toEqual({ lean: 0, tip: 0, squat: 0 });
    const right = dogRideTarget({ ...still, steer: 1, pace: 1 });
    const left = dogRideTarget({ ...still, steer: -1, pace: 1 });
    expect(right.lean).toBeGreaterThan(0.2);
    expect(left.lean).toBeCloseTo(-right.lean, 9);
    // The same lock at a crawl is a smaller lean.
    expect(dogRideTarget({ ...still, steer: 1, pace: 0.1 }).lean).toBeLessThan(right.lean * 0.5);
    expect(dogRideTarget({ ...still, accel: DOG_RIDE.hard }).tip).toBeGreaterThan(0.15);
    expect(dogRideTarget({ ...still, accel: -DOG_RIDE.hard }).tip).toBeLessThan(-0.15);
    expect(dogRideTarget({ ...still, wheelie: 1 }).tip).toBeGreaterThan(0.2);
    expect(dogRideTarget({ ...still, suspension: 0.8 }).squat).toBeCloseTo(0.8, 9);
    expect(dogRideTarget({ ...still, airborne: true }).squat).toBeLessThan(0);
    // Never further than a dog can lean and stay on.
    const wild = dogRideTarget({ steer: 1, pace: 1, roll: 0.68, wheelie: 1, accel: 900, suspension: 1, airborne: false });
    expect(Math.abs(wild.lean)).toBeLessThanOrEqual(DOG_RIDE.most);
    expect(Math.abs(wild.tip)).toBeLessThanOrEqual(DOG_RIDE.most);
  });

  it('follows it a moment behind, takes a landing at once, and barely moves with reduced motion', () => {
    let ride = { lean: 0, tip: 0, squat: 0 };
    const turn = { ...still, steer: 1, pace: 1 };
    ride = stepDogRide(ride, turn, 1 / 60);
    expect(ride.lean).toBeGreaterThan(0);
    expect(ride.lean).toBeLessThan(dogRideTarget(turn).lean * 0.3);
    for (let i = 0; i < 60; i++) ride = stepDogRide(ride, turn, 1 / 60);
    expect(ride.lean).toBeCloseTo(dogRideTarget(turn).lean, 2);
    const landed = stepDogRide({ lean: 0, tip: 0, squat: 0 }, { ...still, suspension: 1 }, 1 / 30);
    expect(landed.squat).toBeGreaterThan(0.5);
    const calm = stepDogRide({ lean: 0, tip: 0, squat: 0 }, { ...turn, suspension: 1 }, 1 / 60, true);
    expect(calm.squat).toBe(0);
    expect(calm.lean).toBeLessThan(dogRideTarget(turn).lean * 0.5);
  });

  it('is drawn leaning: the same dog sat on the rack is somewhere else when the sled turns or lands', () => {
    const build = (ride: { lean: number; tip: number; squat: number } | null): Float32Array => {
      const mesh = new DogMesh();
      mesh.build({ gait: 'sit', phase: 0, speed: 0, jump: 0, rise: 0, time: 1, heading: 0, reduced: false, ground: () => 0, scale: 1, ride });
      return Float32Array.from(mesh.data.subarray(0, mesh.count * 9));
    };
    const top = (d: Float32Array): number => { let z = -Infinity; for (let i = 2; i < d.length; i += 9) z = Math.max(z, d[i]); return z; };
    const side = (d: Float32Array): number => { let y = 0; for (let i = 1; i < d.length; i += 9) y += d[i]; return y / (d.length / 9); };
    const rest = build({ lean: 0, tip: 0, squat: 0 });
    expect(top(build({ lean: 0, tip: 0, squat: 1 }))).toBeLessThan(top(rest) - 1.5);
    expect(top(build({ lean: 0, tip: 0, squat: -0.45 }))).toBeGreaterThan(top(rest) + 0.5);
    const right = side(build({ lean: 0.3, tip: 0, squat: 0 }));
    const left = side(build({ lean: -0.3, tip: 0, squat: 0 }));
    expect(Math.abs(right - side(rest))).toBeGreaterThan(1);
    expect(Math.sign(right - side(rest))).toBe(-Math.sign(left - side(rest)));
  });
});

describe('Moxie thrown off the sled', () => {
  /** On the road, past the opening scene, flat out toward the trees beside it: a hard crash. */
  const crash = (sim: HeliDropSim): void => {
    const r = sim.hd.road as RoadState;
    const falls = r.falls;
    // Up to speed down the road, then the bars hard over into the timber; if that comes to nothing, again.
    let swerve = false;
    let side = 1;
    for (let t = 0; t < 150 && r.falls === falls && !r.chase; t += 1 / 30) {
      const m = sim.state.snowmobile.motion;
      if (m && !r.scene && !r.thrown) {
        if (!swerve && m.status === 'riding' && m.speed > 240) swerve = true;
        else if (swerve && (m.speed < 120 || m.status !== 'riding' && m.status !== 'airborne')) { swerve = false; side = -side; }
        sim.setSnowmobileControls(swerve ? { throttle: 1, brake: 0, steer: side * 0.7 } : roadPilot(sim.state.player.pos, m.heading, m.speed, 1, 1));
      }
      sim.step(1 / 30);
    }
  };
  const start = (): HeliDropSim => {
    const sim = new HeliDropSim(SNOWMOBILE_ROAD_SEED);
    sim.skipScene();
    return sim;
  };

  it('throws her clear in a hard crash, she barks, the sled waits, and she hops back on', () => {
    const sim = start();
    const r = sim.hd.road as RoadState;
    const cues: string[] = [];
    sim.drainEvents();
    crash(sim);
    for (const e of sim.drainEvents()) if (e.kind === 'moxie') cues.push(e.cue);
    expect(r.falls).toBe(1);
    expect(r.thrown).not.toBeNull();
    expect(cues).toContain('bark');
    expect(sim.state.moxie.aboard).toBe(false);
    // Clear of the sled, and nobody drives off without her.
    let far = 0;
    let moved = 0;
    const from = { ...sim.state.player.pos };
    let t = 0;
    for (; t < 8 && r.thrown; t += 1 / 30) {
      sim.setSnowmobileControls({ throttle: 1, brake: 0, steer: 0 });
      sim.step(1 / 30);
      far = Math.max(far, dist(sim.state.moxie.pos, sim.state.player.pos));
      if (sim.state.snowmobile.motion?.status === 'riding') moved = Math.max(moved, dist(sim.state.player.pos, from));
    }
    expect(far).toBeGreaterThan(ROAD_RUN.toss.far * 0.6);
    expect(t).toBeGreaterThanOrEqual(ROAD_RUN.toss.off - 0.1);
    expect(t).toBeLessThan(7);
    expect(r.thrown).toBeNull();
    expect(sim.state.moxie.aboard).toBe(true);
    expect(dist(sim.state.moxie.pos, sim.state.player.pos)).toBeLessThan(1);
    expect(r.chase).toBeNull();
    expect(sim.state.phase).not.toBe('debrief');
    expect(roadHud({ heli: sim, sim, controllerActive: false, padHud: false, touch: false, seed: SNOWMOBILE_ROAD_SEED, playingMoxie: false } as unknown as App)).toMatch(/data-moxie-falls="1"/);
  }, 60_000);

  it('will not ride after the third fall until she has treed three squirrels, and the clock runs meanwhile', () => {
    const sim = start();
    const r = sim.hd.road as RoadState;
    const s = sim.state;
    for (let n = 1; n <= ROAD_RUN.toss.falls; n++) {
      crash(sim);
      expect(r.falls).toBe(n);
      for (let t = 0; t < 8 && r.thrown; t += 1 / 30) sim.step(1 / 30);
    }
    // Not the end of the day: the player is Moxie, off the sled, with squirrels to tree.
    expect(r.chase).toMatchObject({ treed: 0, need: 3 });
    expect(s.phase).not.toBe('debrief');
    expect(s.control.owner).toBe('moxie');
    expect(s.moxie.aboard).toBe(false);
    expect(sim.characterSwitchBlock()).toMatch(/squirrels/);
    expect(roadHud({ heli: sim, sim, controllerActive: false, padHud: false, touch: false, seed: SNOWMOBILE_ROAD_SEED, playingMoxie: true } as unknown as App)).toMatch(/data-moxie-chase="0"/);
    const left = (sim.hd.point as PointState).left;
    const sled = { ...s.player.pos };
    const hunt = sim.hd.hunt!;
    expect(hunt.road).toBe(true);
    // As a player would: at the nearest squirrel on the snow, flat out, until it is up a tree; then the next.
    let t = 0;
    for (; t < 240 && r.chase; t += 1 / 60) {
      const q = hunt.squirrels.filter((c) => c.mode !== 'treed' && c.mode !== 'climb').sort((a, b) => dist(a.pos, s.moxie.pos) - dist(b.pos, s.moxie.pos))[0];
      const d = dist(q.pos, s.moxie.pos) || 1;
      sim.setDogInput({ x: (q.pos.x - s.moxie.pos.x) / d, y: (q.pos.y - s.moxie.pos.y) / d, sprint: true });
      sim.setSnowmobileControls({ throttle: 1, brake: 0, steer: 0 });
      sim.step(1 / 60);
    }
    sim.setDogInput({ x: 0, y: 0 });
    expect(r.chase).toBeNull();
    expect(t).toBeGreaterThan(3);
    // It cost time, the sled went nowhere, and the count of falls starts again.
    expect((sim.hd.point as PointState).left).toBeLessThan(left - 3);
    // (Stood back up on the road where it went down, and no further.)
    expect(dist(s.player.pos, sled)).toBeLessThan(300);
    expect(s.snowmobile.motion!.speed).toBeLessThan(5);
    expect(r.falls).toBe(0);
    expect(r.tossed).toBe(3);
    expect(r.breaks).toBe(1);
    expect(s.control.owner).toBe('lead');
    // Back to the sled at a run and on, and the Lead drives away.
    for (let k = 0; k < 6 * 30 && r.thrown; k++) sim.step(1 / 30);
    expect(r.thrown).toBeNull();
    expect(s.moxie.aboard).toBe(true);
    const from = { ...s.player.pos };
    for (let k = 0; k < 4 * 30; k++) {
      const m = s.snowmobile.motion!;
      sim.setSnowmobileControls(roadPilot(s.player.pos, m.heading, m.speed, 1, 0.6));
      sim.step(1 / 30);
    }
    expect(dist(s.player.pos, from)).toBeGreaterThan(100);
    expect(s.phase).not.toBe('debrief');
  }, 180_000);

  it('does not happen in a gentle spill, or to the road’s own driver more than twice in a day', () => {
    const slow = start();
    const r = slow.hd.road as RoadState;
    // Off into the deep snow at a walk: bogged and stood back up, and she stays on.
    for (let t = 0; t < 30 && r.resets === 0; t += 1 / 30) {
      const m = slow.state.snowmobile.motion;
      if (m) slow.setSnowmobileControls({ throttle: m.speed < 60 ? 0.5 : 0, brake: 0, steer: 1 });
      slow.step(1 / 30);
    }
    expect(r.falls).toBe(0);
    const sim = new HeliDropSim(SNOWMOBILE_ROAD_SEED);
    driveOut(sim);
    expect((sim.hd.road as RoadState).falls).toBeLessThanOrEqual(1);
    expect(sim.hd.stage).toBe('descent');
  }, 120_000);
});

describe('the fast sled under two thumbs', () => {
  it('is a handlebar and two pedals: Gas held goes, Brake wins, and the stick only steers', () => {
    expect(touchSledInput(0, false, false)).toEqual({ throttle: 0, brake: 0, steer: 0 });
    expect(touchSledInput(0, true, false)).toEqual({ throttle: 1, brake: 0, steer: 0 });
    expect(touchSledInput(0, true, true)).toEqual({ throttle: 0, brake: 1, steer: 0 });
    // A thumb resting a little off the middle does not swerve it; half over is a gentle turn; hard over is full lock.
    expect(touchSledInput(SLED_STICK.dead * 0.9, true, false).steer).toBe(0);
    const half = touchSledInput(0.5, true, false).steer;
    expect(half).toBeGreaterThan(0.1);
    expect(half).toBeLessThan(0.4);
    expect(touchSledInput(1, true, false).steer).toBe(1);
    expect(touchSledInput(-1, true, false).steer).toBe(-1);
    expect(touchSledInput(-0.5, true, false).steer).toBeCloseTo(-half, 9);
    expect(touchSledInput(Number.NaN, true, false).steer).toBe(0);
  });

  it('reaches the sled’s top speed, which pointing the stick never did', () => {
    const top = (input: (sled: ReturnType<typeof newSnowmobile>) => { throttle: number; brake: number; steer: number }): number => {
      const sled = newSnowmobile({ x: 0, y: 0 }, 0, 'sport');
      seatSnowmobile(sled, flat);
      let most = 0;
      for (let t = 0; t < 14; t += FRAME) {
        stepSnowmobile(sled, input(sled), flat, FRAME);
        most = Math.max(most, sled.speed);
      }
      return most;
    };
    const pedals = top(() => touchSledInput(0, true, false));
    const pointed = top((sled) => sledAssist({ x: sled.x, y: sled.y }, { x: Math.cos(sled.heading), y: Math.sin(sled.heading) }, sled.speed, { x: 1, y: 0 }, null, false));
    expect(pedals).toBeGreaterThan(SNOWMOBILE_MODE.sport.topSpeed * 0.95);
    expect(pointed).toBeLessThan(SNOWMOBILE_MODE.sport.topSpeed * 0.65);
  });
});

describe('squirrels along the valley road', () => {
  it('are many, live in the timber both sides of the road, and are the same every play of a seed', () => {
    const a = new HeliDropSim(SNOWMOBILE_ROAD_SEED);
    a.skipScene();
    a.step(1 / 30);
    const hunt = a.hd.hunt!;
    expect(hunt.road).toBe(true);
    expect(hunt.squirrels.length).toBeGreaterThan(120);
    const sides = hunt.squirrels.map((q) => roadAt(q.home.x, q.home.y));
    expect(sides.every((f) => f.d > ROAD.packed)).toBe(true);
    const spread = new Set(sides.map((f) => Math.floor(f.s / 2000)));
    expect(spread.size).toBeGreaterThan(5);
    const b = new HeliDropSim(SNOWMOBILE_ROAD_SEED);
    b.skipScene();
    b.step(1 / 30);
    expect(b.hd.hunt!.squirrels.map((q) => q.home)).toEqual(hunt.squirrels.map((q) => q.home));
  });

  it('bolt from the sled for a tree on their own side, sit out on the road now and then and dart off it, and come down once it has gone', () => {
    const sim = new HeliDropSim(SNOWMOBILE_ROAD_SEED);
    sim.skipScene();
    const s = sim.state;
    const r = sim.hd.road as RoadState;
    sim.drainEvents();
    let bolts = 0;
    let onRoad = 0;
    let dartedOff = 0;
    let treedNear = 0;
    const sitting = new Set<number>();
    for (let t = 0; t < 60 && sim.hd.stage === 'road-out'; t += 1 / 30) {
      const m = s.snowmobile.motion!;
      sim.setSnowmobileControls(roadPilot(s.player.pos, m.heading, m.speed, 1, 0.8));
      sim.step(1 / 30);
      for (const e of sim.drainEvents()) if (e.kind === 'hunt' && e.cue === 'bolt') bolts++;
      for (const q of sim.hd.hunt!.squirrels) {
        const d = roadAt(q.pos.x, q.pos.y).d;
        if (q.mode === 'forage' && d < ROAD.packed * 0.6 && !sitting.has(q.id)) { sitting.add(q.id); onRoad++; }
        if (sitting.has(q.id) && (q.mode === 'climb' || q.mode === 'treed') && d > ROAD.packed) { sitting.delete(q.id); dartedOff++; }
        if (q.mode === 'treed' && dist(q.pos, s.player.pos) < 400) treedNear++;
      }
    }
    expect(r.tossed).toBe(0);
    expect(bolts).toBeGreaterThan(8);
    expect(onRoad).toBeGreaterThan(3);
    expect(dartedOff).toBeGreaterThan(2);
    expect(treedNear).toBeGreaterThan(0);
    // None of it is counted, and nothing the sled frightened stays up a tree behind it for good.
    expect(sim.hd.hunt!.treed).toBe(0);
    expect(r.distracted).toBe(0);
    const behind = sim.hd.hunt!.squirrels.filter((q) => q.mode === 'treed' && dist(q.pos, s.player.pos) > ROAD_RUN.critters.down * 2.2);
    expect(behind).toHaveLength(0);
  }, 120_000);
});
