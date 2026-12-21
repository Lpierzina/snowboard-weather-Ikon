// THE SNOWCAT NIGHT, the way down in the morning: small cliff bands across the fall line in the lower timber that a
// rider would send and the machine has to go round, slowly, through the trees off their ends, with a pine down across
// the gap round the second that Tomas cuts into rounds for the blade to shove off; the blade throwing snow; the
// night's snow sliding off the machine as it moves off; the squirrels in the forest; and how all of it is drawn.
import { describe, expect, it } from 'vitest';
import { riderJoints } from '../src/game/characters/rider-art';
import { SAW_SHOT, hullGap, inFallenBoughs, sawShot, sawShotEye } from '../src/game/chase/cat-shot';
import { CROWN_PAD, crownBlocker } from '../src/game/chase/collision';
import { crownRadiusAt } from '../src/game/chase/tree-mesh';
import { BOUGH_LIMBED, boughsFigure, chipFigure, cliffFigure, RESCUE_FIGURE_VERTEX, sawFigure, type SolidFigure } from '../src/game/chase/rescue-figures';
import { PointView, type PointViewHost } from '../src/game/point-view';
import { closestPointOnPolyline, dist, pointAlong, polylineLength } from '../src/sim/geometry';
import { HeliDropSim } from '../src/sim/heli-drop';
import { SNOWCAT_NIGHT_SEED } from '../src/sim/scenario';
import {
  BAND_TREES, CAT_NIGHT, ROUND_SNAP, guideLine, roundAt, bladeSpray, catNightWorld, catRoadDown, cutRounds, driftAt, inLane, plantCliffBands, pushRounds, roundCatHull, stepCatNight, windfallFrame,
  sawStand, windfallLane, windfallPoint, type CatNightState, type CatWindfall,
} from '../src/sim/snowcat-night';
import { newSnowcatMotion, SNOWCAT_DRIVE } from '../src/sim/snowcat-drive';
import { CAT_HULL } from '../src/sim/snowcat-ground';
import { WILD_TERRAIN } from '../src/sim/wild-mountain';
import { withRegion } from '../src/sim/region';
import { catHands } from './cat-hands';

const DT = 1 / 30;

function worldFor(sim: HeliDropSim) {
  const hd = sim.hd;
  const c = hd.cat as CatNightState;
  return catNightWorld(() => hd.point?.site.deposit ?? null, (q) => { const d = driftAt(c.drifts, q); return c.leg === 'up' && !!d && !d.cut; }, () => c.windfalls);
}

const bands = (): { road: ReturnType<typeof catRoadDown>; planted: CatWindfall[] } => {
  const c = new HeliDropSim(SNOWCAT_NIGHT_SEED).hd.cat as CatNightState;
  const road = catRoadDown(c.park);
  return { road, planted: withRegion(WILD_TERRAIN, () => plantCliffBands(road, 5)) };
};

/** The whole night on the scenario's own hands, watching the way down as it goes. */
function playDown() {
  const sim = new HeliDropSim(SNOWCAT_NIGHT_SEED, { attempt: 0 });
  const { hd, state: s } = sim;
  const c = hd.cat as CatNightState;
  const world = worldFor(sim);
  const seen = { said: 0, snowedAtStart: -1, shed: 0, snowedMoving: -1, squirrels: 0, bolted: 0, tight: 0, fast: 0, sawAt: 0 };
  let t = 0;
  let movingFor = 0;
  let wasDown = false;
  while (t < 2600 && hd.stage !== 'results') {
    if (c.scene && c.scene.t > 0.5) sim.skipScene();
    catHands(sim, world);
    if (hd.stage === 'descent' && s.control.owner === 'moxie') sim.switchCharacter();
    sim.step(DT);
    t += DT;
    if (c.leg === 'down' && !c.scene) {
      const m = s.cat.motion;
      if (!wasDown) seen.snowedAtStart = c.snowed;
      wasDown = true;
      seen.shed = Math.max(seen.shed, c.shed);
      seen.said = Math.max(seen.said, sim.state.radio.filter((l) => /night’s snow off the roof/.test(l.text)).length);
      // Five seconds on the move: the slabs are off by then, and only the slow wear of the drive has gone on since.
      if (m && Math.abs(m.speed) > CAT_NIGHT.shake.moving) movingFor += DT;
      if (movingFor >= 5 && seen.snowedMoving < 0) seen.snowedMoving = c.snowed;
      if (hd.hunt) {
        seen.squirrels = Math.max(seen.squirrels, hd.hunt.squirrels.length);
        seen.bolted = Math.max(seen.bolted, hd.hunt.squirrels.filter((q) => q.mode === 'climb' || q.mode === 'treed').length);
      }
      if (c.tight && m) {
        seen.tight++;
        if (Math.abs(m.speed) > SNOWCAT_DRIVE.topSpeed * CAT_NIGHT.windfall.tight + 1) seen.fast++;
      }
      if (c.saw && c.windfalls[c.saw.windfall].lane !== undefined) seen.sawAt++;
    }
  }
  return { sim, seen };
}

describe('the Snowcat Night: cliff bands in the lower timber', () => {
  it('lies two small bands across the way down in the trees near its foot, each with a gap off its end, and a pine down across the second gap', () => {
    const { road, planted } = bands();
    const length = polylineLength(road);
    const cliffs = planted.filter((w) => w.kind === 'cliff');
    expect(cliffs).toHaveLength(CAT_NIGHT.windfall.cliffs.length);
    for (const [i, w] of cliffs.entries()) {
      expect(w.leg).toBe('down');
      expect(w.id).toBe(5 + i);
      // In the lower timber, short of the foot by the distances given.
      expect(Math.abs(length - w.s - CAT_NIGHT.windfall.cliffs[i])).toBeLessThan(5);
      // Right across the way, its open end a little off it, the band running far into the trees the other way.
      expect(CAT_NIGHT.windfall.lips).toContain(w.open);
      expect(w.far).toBe(CAT_NIGHT.windfall.wall);
      expect(w.cuts).toEqual([]);
      // The way round off its end is on the map and out of the rock.
      const lane = windfallPoint(w, windfallLane(w));
      const B = WILD_TERRAIN.playBounds;
      expect(lane.x).toBeGreaterThan(B.minX);
      expect(lane.x).toBeLessThan(B.maxX);
      expect(lane.y).toBeGreaterThan(B.minY);
      expect(lane.y).toBeLessThan(B.maxY);
      expect(WILD_TERRAIN.inRock(lane)).toBe(false);
    }
    const pine = planted[planted.length - 1];
    expect(pine.kind).toBe('tree');
    expect(pine.lane).toBe(cliffs[1].id);
    expect(pine.cleared).toBe(false);
    // Across the gap: on the line of the way round, and lying the band's way.
    expect(windfallFrame(cliffs[1], pine.pos).c).toBeCloseTo(windfallLane(cliffs[1]), 0);
    expect(Math.abs(windfallFrame(cliffs[1], pine.pos).u)).toBeLessThan(1);
    // The same every time.
    expect(bands().planted.map((w) => [w.pos.x, w.pos.y, w.open])).toEqual(planted.map((w) => [w.pos.x, w.pos.y, w.open]));
  });

  it('is solid rock across the way: driven straight at, the machine stops at it and does not go over', () => {
    const sim = new HeliDropSim(SNOWCAT_NIGHT_SEED);
    const c = sim.hd.cat as CatNightState;
    const { road, planted } = bands();
    c.leg = 'down';
    c.road = road;
    c.windfalls = planted;
    const w = planted[0];
    const world = worldFor(sim);
    const heading = Math.atan2(w.along.y, w.along.x);
    const m = newSnowcatMotion({ x: w.pos.x - w.along.x * 360, y: w.pos.y - w.along.y * 360 }, heading);
    let furthest = -Infinity;
    withRegion(WILD_TERRAIN, () => {
      for (let t = 0; t < 25; t += DT) {
        stepCatNight(c, m, { steer: 0, throttle: 1, brake: 0 }, world, DT);
        furthest = Math.max(furthest, windfallFrame(w, { x: m.x, y: m.y }).u);
      }
    });
    // Its blade at the band, never its middle over the lip.
    expect(furthest).toBeLessThan(-(CAT_HULL.length / 2) + 6);
  }, 30_000);

  it('has the way round off its end slow: in the trees beside the band the machine is held to a crawl', () => {
    const { planted } = bands();
    const w = planted[0];
    const lane = windfallPoint(w, windfallLane(w));
    expect(inLane(w, lane)).toBe(true);
    expect(inLane(w, { x: lane.x + w.along.x * 160, y: lane.y + w.along.y * 160 })).toBe(true);
    // Not on the way itself, short of the band, and not far out in the trees beyond the gap.
    expect(inLane(w, { x: w.pos.x - w.along.x * 300, y: w.pos.y - w.along.y * 300 })).toBe(false);
    expect(inLane(w, windfallPoint(w, windfallLane(w) - 400))).toBe(false);
    expect(CAT_NIGHT.windfall.tight).toBeLessThan(0.5);
  });

  it('is gone round on the way down, slowly and both of them, the pine across the second gap cut into rounds and the rounds shoved off', () => {
    const { sim, seen } = playDown();
    const { hd } = sim;
    const c = hd.cat as CatNightState;
    expect(hd.stage).toBe('results');
    const cliffs = c.windfalls.filter((w) => w.kind === 'cliff');
    expect(cliffs).toHaveLength(2);
    expect(cliffs.every((w) => w.round && w.seen)).toBe(true);
    const pine = c.windfalls.find((w) => w.lane !== undefined)!;
    expect(pine.cleared).toBe(true);
    expect(pine.done.every(Boolean)).toBe(true);
    expect(seen.sawAt).toBeGreaterThan(0);
    // Cut, it lies in rounds, one between each pair of cuts; every one of them met the blade and went aside.
    expect(pine.rounds).toHaveLength(pine.cuts.length - 1);
    expect(pine.rounds.every((r) => r.hit)).toBe(true);
    // Slow through the trees: a good while of it, and over the crawl allowed there for no more than the moment it
    // takes to come down to it on entering.
    expect(seen.tight).toBeGreaterThan(30 * 5);
    expect(seen.fast).toBeLessThan(30 * 1.5);
    expect(c.result?.cliffsRound).toBe(2);
    expect(hd.results?.outcome ?? '').toMatch(/2 cliff bands in the timber went round/);
    // The squirrels in the timber went up the trees as the machine came by.
    expect(seen.squirrels).toBeGreaterThan(4);
    expect(seen.bolted).toBeGreaterThan(0);
  }, 120_000);
});

describe('the Snowcat Night: the morning, the blade and the forest', () => {
  it('shakes most of the night’s snow off as it moves off in the morning, and only then', () => {
    const { seen } = playDown();
    expect(seen.snowedAtStart).toBeGreaterThan(0.9);
    expect(seen.shed).toBeGreaterThan(0.5);
    // Tomas calls it once, not once a frame while the first slab goes.
    expect(seen.said).toBe(1);
    // Down to what lies in the corners, and no further.
    // Down to what lies in the corners within those five seconds, and no further than the few seconds' wear after it.
    expect(seen.snowedMoving).toBeLessThan(CAT_NIGHT.shake.to + 0.01);
    expect(seen.snowedMoving).toBeGreaterThan(CAT_NIGHT.shake.to - 0.012 * 5);
  }, 120_000);

  it('has squirrels in the forest on the way up in the night and down in the morning, bolting up the trees as the machine comes', () => {
    const sim = new HeliDropSim(SNOWCAT_NIGHT_SEED, { attempt: 0 });
    const { hd } = sim;
    const c = hd.cat as CatNightState;
    const world = worldFor(sim);
    const legs = new Map<string, { most: number; up: number }>();
    for (let t = 0; t < 2600 && hd.stage !== 'results'; t += DT) {
      if (c.scene && c.scene.t > 0.5) sim.skipScene();
      catHands(sim, world);
      if (hd.stage === 'descent' && sim.state.control.owner === 'moxie') sim.switchCharacter();
      sim.step(DT);
      if ((c.leg === 'up' || c.leg === 'down') && hd.hunt) {
        const seen = legs.get(c.leg) ?? { most: 0, up: 0 };
        seen.most = Math.max(seen.most, hd.hunt.squirrels.length);
        seen.up = Math.max(seen.up, hd.hunt.squirrels.filter((q) => q.mode === 'climb' || q.mode === 'treed').length);
        legs.set(c.leg, seen);
        expect(hd.hunt.road).toBe(true);
      }
    }
    for (const leg of ['up', 'down']) {
      expect(legs.get(leg)?.most, leg).toBeGreaterThan(4);
      expect(legs.get(leg)?.up, leg).toBeGreaterThan(0);
    }
  }, 120_000);

  it('throws snow off the blade whenever it is down and moving: twice as much through a drift, three times with the turbo in', () => {
    const base = { blade: true, inDrift: null, turbo: 0 };
    expect(bladeSpray({ ...base, blade: false }, 60)).toBe(0);
    expect(bladeSpray(base, 1)).toBe(0);
    expect(bladeSpray(base, 40)).toBe(1);
    expect(bladeSpray(base, -40)).toBe(1);
    expect(bladeSpray({ ...base, inDrift: 3 }, 40)).toBe(CAT_NIGHT.spray.drift);
    expect(bladeSpray({ ...base, inDrift: 3, turbo: 1.2 }, 40)).toBe(CAT_NIGHT.spray.turbo);
    expect(bladeSpray({ ...base, turbo: 1.2 }, 40)).toBe(CAT_NIGHT.spray.turbo);
    expect(CAT_NIGHT.spray).toMatchObject({ drift: 2, turbo: 3 });
  });
});

describe('the Snowcat Night: the rounds', () => {
  const tree = (): CatWindfall => {
    const sim = new HeliDropSim(SNOWCAT_NIGHT_SEED);
    return (sim.hd.cat as CatNightState).windfalls[0];
  };

  it('cuts a trunk into a round between each pair of cuts, which snaps off the stumps and shifts a little as it settles', () => {
    const w = tree();
    const rounds = cutRounds(w, -1);
    expect(rounds).toHaveLength(w.cuts.length - 1);
    const yaw = Math.atan2(w.across.y, w.across.x);
    for (const [i, r] of rounds.entries()) {
      expect(r.len).toBeCloseTo(w.cuts[i + 1] - w.cuts[i], 6);
      // Cut where it lay on the trunk's line...
      expect(windfallFrame(w, r.from!).c).toBeCloseTo((w.cuts[i] + w.cuts[i + 1]) / 2, 4);
      expect(Math.abs(windfallFrame(w, r.from!).u)).toBeLessThan(1e-6);
      expect(r.from!.yaw).toBeCloseTo(yaw, 6);
      // ...it settles a little off it, away from the machine's side, turned a little, still between its cuts.
      expect(windfallFrame(w, r.pos).c).toBeCloseTo((w.cuts[i] + w.cuts[i + 1]) / 2, 4);
      expect(windfallFrame(w, r.pos).u).toBeGreaterThan(3);
      expect(windfallFrame(w, r.pos).u).toBeLessThan(12);
      expect(Math.abs(r.yaw - yaw)).toBeCloseTo(ROUND_SNAP.turn, 6);
      expect(r.hit).toBe(false);
      // Drawn: from where it was cut, dropping, to where it settles.
      r.settle = 0;
      const at0 = roundAt(r);
      expect(dist(at0, r.from!)).toBeLessThan(1e-6);
      expect(at0.drop).toBeGreaterThan(0);
      r.settle = ROUND_SNAP.settle * 0.5;
      const mid = roundAt(r);
      expect(dist(mid, r.from!)).toBeGreaterThan(0);
      expect(dist(mid, r.from!)).toBeLessThan(dist(r.pos, r.from!) * 1.1);
      r.settle = ROUND_SNAP.settle;
      const done = roundAt(r);
      expect(dist(done, r.pos)).toBeLessThan(1e-6);
      expect(done.yaw).toBeCloseTo(r.yaw, 9);
      expect(done.drop).toBe(0);
    }
    // The other side's machine sends them the other way.
    for (const r of cutRounds(w, 1)) expect(windfallFrame(w, r.pos).u).toBeLessThan(-3);
  });

  it('are shoved aside by the blade, never driven over or through, and never stop the machine', () => {
    const w = tree();
    const rounds = cutRounds(w);
    const heading = Math.atan2(w.along.y, w.along.x);
    // Driven along the way at them from short of where they lie.
    let at = { x: w.pos.x - w.along.x * 220, y: w.pos.y - w.along.y * 220 };
    let first = 0;
    const speed = 30;
    for (let t = 0; t < 14; t += DT) {
      at = { x: at.x + Math.cos(heading) * speed * DT, y: at.y + Math.sin(heading) * speed * DT };
      first += pushRounds(rounds, at, heading, speed, DT);
      for (const r of rounds) {
        // Nothing of any round inside the machine's box.
        for (const k of [-0.5, -0.25, 0, 0.25, 0.5]) {
          const p = { x: r.pos.x + Math.cos(r.yaw) * r.len * k, y: r.pos.y + Math.sin(r.yaw) * r.len * k };
          const dx = p.x - at.x;
          const dy = p.y - at.y;
          const u = dx * Math.cos(heading) + dy * Math.sin(heading);
          const v = -dx * Math.sin(heading) + dy * Math.cos(heading);
          expect(Math.abs(u) < CAT_HULL.length / 2 + r.r - 0.5 && Math.abs(v) < CAT_HULL.width / 2 + r.r - 0.5).toBe(false);
        }
      }
    }
    // Each met once, and each off the way now, out past the side of the machine.
    expect(first).toBe(rounds.length);
    expect(rounds.every((r) => r.hit)).toBe(true);
    for (const r of rounds) expect(Math.abs(windfallFrame(w, r.pos).c)).toBeGreaterThan(CAT_HULL.width / 2);
  });
});

describe('the Snowcat Night: the timber round the cliff bands, and the line to drive', () => {
  it('stands trees at each band’s closed end and beyond its gap, never on the way or in the gap', () => {
    const { road, planted } = bands();
    const line = guideLine({ ...(new HeliDropSim(SNOWCAT_NIGHT_SEED).hd.cat as CatNightState), leg: 'down', road, windfalls: planted });
    for (const w of planted.filter((q) => q.kind === 'cliff')) {
      const trees = w.trees ?? [];
      expect(trees.length).toBeGreaterThan(20);
      // Both: along the band past the way, and beyond the gap off its open end.
      expect(trees.some((t) => windfallFrame(w, t).c > 100)).toBe(true);
      expect(trees.some((t) => windfallFrame(w, t).c < windfallLane(w) - BAND_TREES.lane + 20)).toBe(true);
      for (const t of trees) {
        expect(closestPointOnPolyline(t, road).distance).toBeGreaterThanOrEqual(BAND_TREES.road);
        expect(closestPointOnPolyline(t, line).distance).toBeGreaterThan(CAT_HULL.width / 2 + BAND_TREES.r);
        expect(WILD_TERRAIN.inRock(t)).toBe(false);
      }
    }
    // The same every time.
    expect(bands().planted.map((w) => w.trees)).toEqual(planted.map((w) => w.trees));
  });

  it('draws the line to drive round each band through the gap off its open end, never across the rock', () => {
    const { road, planted } = bands();
    const c = { ...(new HeliDropSim(SNOWCAT_NIGHT_SEED).hd.cat as CatNightState), leg: 'down' as const, road, windfalls: planted };
    const line = guideLine(c);
    expect(line.length).toBeGreaterThan(road.length);
    // Starts and ends where the road does.
    expect(dist(line[0], road[0])).toBeLessThan(1e-6);
    expect(dist(line[line.length - 1], road[road.length - 1])).toBeLessThan(1e-6);
    const total = polylineLength(line);
    for (const w of planted.filter((q) => q.kind === 'cliff')) {
      let through = false;
      let prev = windfallFrame(w, line[0]);
      for (let d = 4; d <= total; d += 4) {
        const f = windfallFrame(w, pointAlong(line, d));
        if (Math.sign(f.u) !== Math.sign(prev.u) && Math.sign(prev.u) !== 0) {
          const k = prev.u / (prev.u - f.u);
          const at = prev.c + (f.c - prev.c) * k;
          // Across the band's line only off its open end, in the gap.
          if (at > -w.open - 600 && at < w.far) {
            expect(at).toBeLessThan(-w.open - CAT_HULL.width / 2);
            through = true;
          }
        }
        prev = f;
      }
      expect(through).toBe(true);
    }
    // On the way up it is the road itself.
    expect(guideLine({ ...c, leg: 'up' })).toEqual(road);
  });
});

describe('the Snowcat Night: Tomas round the machine on foot', () => {
  it('from off a back corner goes across the back to the far side, not to the corner he is stood at', () => {
    const at = { x: 0, y: 0 };
    const heading = 0;
    const corner = { x: -(CAT_HULL.length / 2 + 22), y: CAT_HULL.width / 2 + 22 };
    const door = { x: -20, y: -(CAT_HULL.width / 2 + 24) };
    const next = roundCatHull(corner, door, at, heading);
    expect(dist(next, corner)).toBeGreaterThan(40);
    // Across the end: still behind the machine, on the door's side.
    expect(next.x).toBeLessThan(-CAT_HULL.length / 2);
    expect(next.y).toBeLessThan(0);
  });
});

describe('the Snowcat Night: how it is drawn', () => {
  const stub = (): PointViewHost => ({
    sprite: (name: string, x: number, y: number) => {
      const o: Record<string, unknown> = { name, x, y, visible: true };
      for (const call of ['setVisible', 'setScale', 'setDepth', 'setAlpha', 'setRotation', 'setPosition']) o[call] = () => o;
      o.destroy = () => {};
      return o;
    },
    setFrame: () => {},
    seen: (facing: { x: number; y: number }) => facing,
  } as unknown as PointViewHost);
  const frame = { figure: 0.6, machine: 0.5, solidSleds: true, onSnow: true, time: 1, still: false };
  const night = (): { sim: HeliDropSim; c: CatNightState } => {
    const sim = new HeliDropSim(SNOWCAT_NIGHT_SEED);
    return { sim, c: sim.hd.cat as CatNightState };
  };

  it('stands the cliff bands up as rock with snow on their lips, facing down the fall line', () => {
    const { sim, c } = night();
    const { road, planted } = bands();
    c.leg = 'down';
    c.road = road;
    c.windfalls = planted;
    const view = new PointView(stub());
    view.sync({ ...frame, point: sim.hd.point!, cat: c });
    const w = planted[0];
    const facing = Math.atan2(w.along.y, w.along.x) - Math.PI / 2;
    const faces = view.solids.filter((s) => Math.abs(s.yaw - facing) < 1e-9);
    expect(faces.length).toBeGreaterThan(4);
    // Along its line, from its open end into the trees.
    for (const f of faces) {
      expect(Math.abs(windfallFrame(w, f).u)).toBeLessThan(1);
      expect(windfallFrame(w, f).c).toBeGreaterThan(-w.open);
    }
    // Its own figure: well formed, and only so high that a rider sends it.
    const mesh = cliffFigure(60, 50, 0, 1);
    expect(mesh.count % 3).toBe(0);
    let top = -Infinity;
    for (let i = 0; i < mesh.count; i++) top = Math.max(top, mesh.data[i * RESCUE_FIGURE_VERTEX + 2]);
    expect(top).toBeGreaterThan(45);
    expect(top).toBeLessThan(CAT_HULL.height);
    expect(cliffFigure(60, 50, 0, 1)).toBe(mesh);
  });

  it('leaves every mark on a fallen pine clear to stand at: no limb, crown or cliff lip over it', () => {
    const { sim, c } = night();
    const { road, planted } = bands();
    c.leg = 'down';
    c.road = road;
    c.windfalls = planted;
    const view = new PointView(stub());
    view.sync({ ...frame, point: sim.hd.point!, cat: c });
    const pines = planted.filter((w) => w.kind === 'tree');
    expect(pines.length).toBeGreaterThan(0);
    for (const w of pines) {
      for (const cut of w.cuts) {
        // Anything standing over the snow within a stride of the mark, either side of the trunk where he stands.
        let over = 0;
        for (const s of view.solids) {
          const cy = Math.cos(s.yaw);
          const sy = Math.sin(s.yaw);
          for (let i = 0; i < s.mesh.count; i++) {
            const v = i * RESCUE_FIGURE_VERTEX;
            const x = s.mesh.data[v];
            const y = s.mesh.data[v + 1];
            const f = windfallFrame(w, { x: s.x + x * cy - y * sy, y: s.y + x * sy + y * cy });
            if (Math.abs(f.c - cut) < 20 && Math.abs(f.u) < 45 && s.mesh.data[v + 2] > 24) over++;
          }
        }
        expect(over).toBe(0);
      }
    }
  });

  it('draws a pine down across the way with its limbs on, so it reads as a tree from the cab; cut, as rounds where they lie', () => {
    const { sim, c } = night();
    const w = c.windfalls[0];
    const view = new PointView(stub());
    view.sync({ ...frame, point: sim.hd.point!, cat: c });
    const top = (m: SolidFigure): number => {
      let z = -Infinity;
      for (let i = 0; i < m.count; i++) z = Math.max(z, m.data[i * RESCUE_FIGURE_VERTEX + 2]);
      return z;
    };
    // On the trunk's line, away from its crown and its roots: limbs standing up well over the trunk.
    const standing = (): number => view.solids.filter((s) => Math.abs(windfallFrame(w, s).u) < 1 && Math.abs(windfallFrame(w, s).c) < 300 && top(s.mesh) > 30).length;
    expect(standing()).toBeGreaterThan(3);
    const bough = boughsFigure(90, 10, 0, 1);
    expect(bough.count % 3).toBe(0);
    let high = -Infinity;
    for (let i = 0; i < bough.count; i++) high = Math.max(high, bough.data[i * RESCUE_FIGURE_VERTEX + 2]);
    // Limbs standing up off the trunk, higher than the trunk itself is thick.
    expect(high).toBeGreaterThan(30);
    // Limbed bare round a cut mark: nothing standing up over the trunk there, and the rest of the limbs kept.
    const limbed = boughsFigure(90, 10, 0, 1, [30]);
    expect(limbed.count).toBeLessThan(bough.count);
    let kept = 0;
    for (let i = 0; i < limbed.count; i++) {
      const v = i * RESCUE_FIGURE_VERTEX;
      if (Math.abs(limbed.data[v] - 30) < 4) expect(limbed.data[v + 2]).toBeLessThan(10 * 2.2);
      if (limbed.data[v] < 30 - BOUGH_LIMBED - 16 && limbed.data[v + 2] > 10 * 2.2) kept++;
    }
    expect(kept).toBeGreaterThan(0);
    const before = view.solids.length;
    w.cleared = true;
    w.done = w.done.map(() => true);
    w.rounds = cutRounds(w);
    // Just cut, the round is drawn where it was cut, dropping off the stumps.
    view.sync({ ...frame, point: sim.hd.point!, cat: c });
    const from = w.rounds[0].from!;
    expect(view.solids.some((s) => Math.abs(s.x - from.x) < 1e-6 && Math.abs(s.y - from.y) < 1e-6 && s.lift > 0)).toBe(true);
    // Settled, and shoved on by the blade.
    for (const r of w.rounds) r.settle = ROUND_SNAP.settle;
    w.rounds[0].pos = { x: w.rounds[0].pos.x + 40, y: w.rounds[0].pos.y + 10 };
    view.sync({ ...frame, point: sim.hd.point!, cat: c });
    // Fewer solids: the limbs are gone with the cut; a round stands where it was shoved to.
    expect(view.solids.length).toBeLessThan(before);
    expect(standing()).toBe(0);
    expect(view.solids.some((s) => Math.abs(s.x - w.rounds[0].pos.x) < 1e-6 && Math.abs(s.y - w.rounds[0].pos.y) < 1e-6 && Math.abs(s.yaw - w.rounds[0].yaw) < 1e-9)).toBe(true);
  });

  it('puts the saw in the cut, bar across the trunk and sinking with the cut, and throws the chips out the far side', () => {
    const { sim, c } = night();
    const w = c.windfalls[0];
    const stand = sawStand(w, 1, -1);
    c.saw = { windfall: w.id, door: { x: stand.x - 80, y: stand.y }, side: -1, at: 1, t: 0.2, out: 3, cat: { x: stand.x - 200, y: stand.y }, heading: 0 };
    const view = new PointView(stub());
    const at = windfallPoint(w, w.cuts[1]);
    const facing = { x: w.along.x, y: w.along.y };
    view.sync({ ...frame, point: sim.hd.point!, cat: c, saw: { pos: stand, facing } });
    const early = view.solids.find((s) => s.mesh === sawFigure(0.12 + 0.5 * (0.2 / CAT_NIGHT.windfall.cut)));
    expect(early).toBeDefined();
    // Just off the trunk on his side, the bar pointed across the trunk away from him.
    expect(windfallFrame(w, early!).u).toBeLessThan(0);
    expect(Math.abs(windfallFrame(w, early!).u)).toBeLessThan(CAT_NIGHT.windfall.r + 8);
    // And in his hands: he stands close enough to the bark that the saw is where his hands are, not out ahead of him.
    expect(Math.abs(windfallFrame(w, stand).u) - Math.abs(windfallFrame(w, early!).u)).toBeLessThan(14);
    expect(Math.cos(early!.yaw - Math.atan2(w.along.y, w.along.x))).toBeGreaterThan(0.99);
    c.saw.t = CAT_NIGHT.windfall.cut * 0.9;
    view.sync({ ...frame, point: sim.hd.point!, cat: c, saw: { pos: stand, facing }, time: 1.4 });
    const late = view.solids.find((s) => s.mesh === sawFigure(0.12 + 0.5 * 0.9));
    expect(late).toBeDefined();
    expect(late!.lift).toBeLessThan(early!.lift);
    // Chips, most of them out beyond the trunk from him.
    const chips = [0, 1, 2].map((k) => chipFigure(k));
    const thrown = view.solids.filter((s) => chips.includes(s.mesh));
    expect(thrown.length).toBeGreaterThanOrEqual(30);
    expect(thrown.filter((s) => windfallFrame(w, s).u > 0).length).toBeGreaterThan(thrown.length / 2);
    expect(dist(thrown[0], at)).toBeLessThan(120);
    // Held still with reduced motion: the saw in the cut, nothing flying.
    view.sync({ ...frame, point: sim.hd.point!, cat: c, saw: { pos: stand, facing }, still: true });
    expect(view.solids.filter((s) => chips.includes(s.mesh))).toHaveLength(0);
  });

  it('builds the saw with its bar tipping nose down into a cut, each look once', () => {
    const level = sawFigure(0);
    const tipped = sawFigure(0.6);
    expect(level.count % 3).toBe(0);
    expect(sawFigure(0.6)).toBe(tipped);
    const lowest = (m: SolidFigure, from: number): number => {
      let z = Infinity;
      for (let i = 0; i < m.count; i++) if (m.data[i * RESCUE_FIGURE_VERTEX] > from) z = Math.min(z, m.data[i * RESCUE_FIGURE_VERTEX + 2]);
      return z;
    };
    expect(lowest(tipped, 15)).toBeLessThan(lowest(level, 25) - 8);
    let long = 0;
    for (let i = 0; i < level.count; i++) long = Math.max(long, level.data[i * RESCUE_FIGURE_VERTEX]);
    expect(long).toBeGreaterThan(28);
  });

  it('throws snow off the blade ends, twice as much in a drift and three times with the turbo, and the night’s off the roof as it sheds', () => {
    const { sim, c } = night();
    const view = new PointView(stub());
    const clods = (over: Partial<CatNightState>, speed = 50): number => {
      Object.assign(c, { blade: true, inDrift: null, turbo: 0, shed: 0, ...over });
      view.sync({ ...frame, point: sim.hd.point!, cat: c, snowcat: { x: 1000, y: 1000, heading: 0.4, speed } });
      return view.solids.filter((s) => Math.hypot(s.x - 1000, s.y - 1000) < 220 && s.lift > 0).length;
    };
    const plain = clods({});
    expect(plain).toBeGreaterThan(0);
    expect(clods({ blade: false })).toBe(0);
    expect(clods({}, 1)).toBe(0);
    expect(clods({ inDrift: 1 })).toBeGreaterThanOrEqual(plain * 2);
    expect(clods({ turbo: 2 })).toBe(plain * 3);
    const shedding = clods({ blade: false, shed: 1 });
    expect(shedding).toBeGreaterThan(10);
  });

  it('frames Tomas at the cut from across the trunk, facing him, clear of every part of the machine and of the trees', () => {
    // The trunk along y through the origin; Tomas at the cut on +x, the machine behind him nose-on to the trunk.
    const centre = { x: 0, y: 0 };
    const out = { x: -1, y: 0 };
    const ground = (): number => 0;
    const cat = { x: 190, y: 30, heading: Math.PI };
    const round = (eye: [number, number, number]): number => Math.abs(Math.atan2(eye[1], -eye[0]));
    const everything = sawShotEye(centre, out, cat, ground, () => true);
    // Straight across the trunk from him when nothing is in the way.
    expect(everything[0]).toBeLessThan(-SAW_SHOT.radius[0] + 1);
    expect(Math.abs(everything[1])).toBeLessThan(1e-6);
    expect(everything[2]).toBe(SAW_SHOT.height);
    expect(hullGap(cat, { x: everything[0], y: everything[1] })).toBeGreaterThanOrEqual(SAW_SHOT.hull);
    // With a tree in the way of the first places it would stand, it stands somewhere it sees from, still across the
    // trunk from him and never so far round that it looks along the trunk.
    let asked = 0;
    const blocked = sawShotEye(centre, out, cat, ground, (from) => { asked++; return from.y > 0; });
    expect(asked).toBeGreaterThan(1);
    expect(blocked[1]).toBeGreaterThan(0);
    expect(blocked[0]).toBeLessThan(0);
    expect(round(blocked)).toBeLessThanOrEqual(Math.max(...SAW_SHOT.angle) + 1e-9);
    // A machine standing where it would have looked from: off its blade, wings and tracks, not merely its middle.
    const there = { x: -190, y: 70, heading: 0 };
    const off = sawShotEye(centre, out, there, ground, () => true);
    expect(hullGap(there, { x: off[0], y: off[1] })).toBeGreaterThanOrEqual(SAW_SHOT.hull);
    expect(dist({ x: off[0], y: off[1] }, there)).toBeGreaterThanOrEqual(SAW_SHOT.clear);
    // The blade reaches past the nose: a point just ahead of it is in the machine's way, one as far behind is not.
    expect(hullGap(there, { x: -190 + CAT_HULL.length / 2 + 20, y: 70 })).toBe(0);
    expect(hullGap(there, { x: -190 - CAT_HULL.length / 2 - 20, y: 70 })).toBeCloseTo(20, 6);
    // Tomas under a tree's eaves where it would first stand to see him: it goes round to where nothing is between.
    const him = { x: 32, y: 0, z: SAW_SHOT.chest };
    const R = SAW_SHOT.radius[0];
    const tree = -R + (him.x + R) * 0.45;
    const boughs = (x: number, y: number): boolean => Math.hypot(x - tree, y) > 14;
    const seen = sawShotEye(centre, out, cat, ground, () => true, boughs, him);
    expect(seen[0]).toBeLessThan(0);
    for (let k = 0.1; k < 0.86; k += 0.075) expect(boughs(seen[0] + (him.x - seen[0]) * k, seen[1] + (him.y - seen[1]) * k)).toBe(true);
    expect(boughs(everything[0] + (him.x - everything[0]) * 0.45, everything[1] + (him.y - everything[1]) * 0.45)).toBe(false);
    const shot = sawShot(blocked, { x: 0, y: 0, z: SAW_SHOT.look });
    expect(Math.hypot(...shot.forward)).toBeCloseTo(1, 6);
    expect(shot.forward[2]).toBeLessThan(0);
  });

  it('looks at Tomas through the bare round his mark, never through the fallen pine’s own limbs', () => {
    // The trunk along y through the origin, limbed bare round the mark at 0; Tomas at the cut on +x.
    const limbs = (x: number, y: number, z: number): boolean => inFallenBoughs(x, y, z, -260, 260, 0);
    expect(limbs(0, 0, 20)).toBe(false);
    expect(limbs(0, 60, 20)).toBe(true);
    expect(limbs(0, -60, 20)).toBe(true);
    expect(limbs(0, 60, SAW_SHOT.boughs.height + 1)).toBe(false);
    expect(limbs(SAW_SHOT.boughs.reach + 1, 60, 20)).toBe(false);
    expect(limbs(0, 300, 20)).toBe(false);
    const him = { x: 32, y: 0, z: SAW_SHOT.chest };
    const room = (x: number, y: number, z: number): boolean => !limbs(x, y, z);
    const line = (eye: readonly number[], k: number): [number, number, number] =>
      [eye[0] + (him.x - eye[0]) * k, eye[1] + (him.y - eye[1]) * k, eye[2] + (him.z - eye[2]) * k];
    const eye = sawShotEye({ x: 0, y: 0 }, { x: -1, y: 0 }, { x: 190, y: 30, heading: Math.PI }, () => 0, () => true, room, him);
    for (let k = 0.1; k < 0.86; k += 0.075) expect(room(...line(eye, k))).toBe(true);
    // From well round to one side the line to him would cross the limbs either side of the bare.
    const R = SAW_SHOT.radius[0];
    const wide = [-R * Math.cos(0.6), R * Math.sin(0.6), SAW_SHOT.height];
    expect([0.3, 0.4, 0.5, 0.6].some((k) => !room(...line(wide, k)))).toBe(true);
    // In the timber, where nothing at the usual height sees him, it rises and looks down over what is in the way.
    const skirt = (x: number, _y: number, z: number): boolean => !(x < -20 && z < 50);
    const up = sawShotEye({ x: 0, y: 0 }, { x: -1, y: 0 }, { x: 190, y: 30, heading: Math.PI }, () => 0, () => true, skirt, him);
    expect(up[2]).toBe(SAW_SHOT.lift[0]);
    expect(SAW_SHOT.lift[0]).toBeGreaterThan(SAW_SHOT.height);
    for (let k = 0.1; k < 0.86; k += 0.075) expect(skirt(...line(up, k))).toBe(true);
    // And where nowhere will do, it still stands somewhere clear of the machine rather than nowhere.
    const none = sawShotEye({ x: 0, y: 0 }, { x: -1, y: 0 }, { x: 190, y: 30, heading: Math.PI }, () => 0, () => true, () => false, him);
    expect(hullGap({ x: 190, y: 30, heading: Math.PI }, { x: none[0], y: none[1] })).toBeGreaterThanOrEqual(SAW_SHOT.hull);
  });

  it('knows a pine’s crown, boughs and all, so the saw’s camera never stands in one', () => {
    const inCrown = crownBlocker([{ name: 'spruce-1', x: 0, y: 0, scale: 1 } as never], () => 0);
    const H = 82;
    // In the boughs halfway up, and just off their tips by less than the margin.
    expect(inCrown(6, 0, H * 0.45, CROWN_PAD)).toBe(true);
    expect(inCrown(crownRadiusAt('spruce-1', 0.3) + CROWN_PAD - 2, 0, H * 0.3, CROWN_PAD)).toBe(true);
    // Well out from it, over its tip, and under its lowest boughs on the trunk's far side are clear of the crown.
    expect(inCrown(80, 0, H * 0.45, CROWN_PAD)).toBe(false);
    expect(inCrown(0, 0, H + CROWN_PAD + 4, CROWN_PAD)).toBe(false);
    expect(inCrown(200, 200, 40, CROWN_PAD)).toBe(false);
  });

  it('has Tomas bent to the saw, both hands low and ahead of him on its two handles', () => {
    const saw = riderJoints('tomas', 'foot', 0, 'saw', 0, 0);
    const stand = riderJoints('tomas', 'foot', 0, 'stand', 0, 0);
    expect(saw.hips.z).toBeLessThan(stand.hips.z - 4);
    for (const hand of saw.hands) {
      expect(hand.z).toBeLessThan(saw.chest.z - 8);
      expect(hand.x).toBeGreaterThan(saw.hips.x + 4);
    }
    // The two hands on one saw: close together.
    expect(Math.hypot(saw.hands[0].x - saw.hands[1].x, saw.hands[0].y - saw.hands[1].y, saw.hands[0].z - saw.hands[1].z)).toBeLessThan(10);
  });
});

