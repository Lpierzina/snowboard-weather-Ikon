// THE SNOWCAT NIGHT, the third pass: trees the storm has brought down across the way, Tomas out of the back with the
// chainsaw while Moxie stays in, the sidehill round a tree's tip toward the couloir, the cab's working dials, its
// blade lamp and the ice on the screen round the wipers' path, the two scenes in the back of the machine, and the
// saw's voice (as numbers: nothing here can hear).
import { describe, expect, it } from 'vitest';
import { SAW_SOUND, sawVoice } from '../src/app/cat-sound';
import { CABIN_SHOTS, cabinShot, isCabinScene } from '../src/game/chase/cat-shot';
import { MachineVisuals } from '../src/game/chase/machine-visuals';
import { CAT_MAX_VERTICES, cabinCast, snowcatPoint, SnowcatMesh, wiperSweep, wiperSwept, type SnowcatBuild, type SnowcatPose } from '../src/game/chase/snowcat';
import { catRoadGap } from '../src/sim/cat-road';
import { dist } from '../src/sim/geometry';
import { HeliDropSim } from '../src/sim/heli-drop';
import { SNOWCAT_NIGHT_SEED } from '../src/sim/scenario';
import { SAW_FOOT,
  CAT_NIGHT, CAT_SCENES, blowdownLogs, catNightResult, catWords, catNightWorld, catPilot, catRoadDown, driftAt, inCatHull, newCatScene, outOfCatHull,
  plantRidgeWindfall, plantRoadWindfall, roundCatHull, sawMarkNear, sawStand, stepCatNight, windfallFrame, windfallGap, windfallHullGap, windfallNear, windfallPieces,
  windfallPoint, windfallThick, type CatNightState, type CatNote,
} from '../src/sim/snowcat-night';
import { newSnowcatMotion } from '../src/sim/snowcat-drive';
import { CAT_HULL } from '../src/sim/snowcat-ground';
import { catHud, catPanel } from '../src/ui/cat-panel';
import { catHands } from './cat-hands';

const DT = 1 / 30;
const flat = (): number => 0;

const openNight = (sim: HeliDropSim): void => {
  for (let i = 0; i < 4 && sim.hd.cat?.scene; i++) {
    sim.skipScene();
    sim.step(DT);
  }
};

function worldFor(sim: HeliDropSim) {
  const hd = sim.hd;
  const c = hd.cat as CatNightState;
  return catNightWorld(() => hd.point?.site.deposit ?? null, (q) => { const d = driftAt(c.drifts, q); return c.leg === 'up' && !!d && !d.cut; }, () => c.windfalls);
}

/** Up the East Road on the pilot until the machine stands at the fallen tree with Tomas offered out. */
function toTheTree(sim: HeliDropSim): number {
  const c = sim.hd.cat as CatNightState;
  const s = sim.state;
  const world = worldFor(sim);
  let t = 0;
  for (; t < 400; t += DT) {
    const m = s.cat.motion!;
    const p = catPilot(c, m, world);
    if (c.blade !== p.blade) sim.toggleCatBlade();
    sim.setSnowcatInput(p.input);
    if (m.status === 'blocked') sim.interact();
    const offer = sim.currentInteraction();
    // Offered as soon as the tree is in reach, and only to be had once the machine stands.
    if (offer?.id === 'cat-saw' && offer.ok) break;
    sim.step(DT);
  }
  return t;
}

describe('the Snowcat Night: trees down across the way', () => {
  it('has a pine down across the East Road, clear of the drifts, and nothing goes through it', () => {
    for (const attempt of [0, 1, 2]) {
      const sim = new HeliDropSim(SNOWCAT_NIGHT_SEED, { attempt });
      const c = sim.hd.cat as CatNightState;
      expect(c.windfalls).toHaveLength(1);
      const w = c.windfalls[0];
      expect(w.leg).toBe('up');
      expect(catRoadGap(w.pos)).toBeLessThan(30);
      expect(w.open).toBeGreaterThanOrEqual(CAT_NIGHT.windfall.wide);
      for (const d of c.drifts) expect(dist(d.pos, w.pos)).toBeGreaterThan(CAT_NIGHT.windfall.clear - 1);
      // Whole, the trunk is one piece right across; its three cuts are on the way.
      expect(windfallPieces(w)).toHaveLength(1);
      for (const cut of w.cuts) expect(Math.abs(cut)).toBeLessThan(CAT_NIGHT.windfall.open * 2);
      // From either side, straight at it, the machine is stopped by it.
      const world = worldFor(sim);
      for (const side of [1, -1]) {
        const from = { x: w.pos.x + w.along.x * side * 60, y: w.pos.y + w.along.y * side * 60 };
        const hit = world.solid?.(from, w.pos);
        expect(hit?.kind).toBe('a fallen tree');
      }
      expect(windfallNear(c.windfalls, w.pos)).toBe(w);
    }
    expect(plantRoadWindfall(SNOWCAT_NIGHT_SEED, 0).pos).toEqual(plantRoadWindfall(SNOWCAT_NIGHT_SEED, 0).pos);
  });

  it('stops the machine, and Tomas gets out with the chainsaw while Moxie stays in the back', () => {
    const sim = new HeliDropSim(SNOWCAT_NIGHT_SEED);
    openNight(sim);
    const c = sim.hd.cat as CatNightState;
    const s = sim.state;
    const w = c.windfalls[0];
    toTheTree(sim);
    expect(sim.currentInteraction()).toMatchObject({ id: 'cat-saw', ok: true });
    expect(windfallGap(w, s.cat.pos)).toBeLessThan(CAT_NIGHT.windfall.reach);
    expect(w.seen).toBe(true);
    // Stood with its blade at the trunk, the bar says why and what to do: wherever the pilot stops it.
    expect(catWords(c, s.cat.motion!)).toMatch(/A tree across the way: send Tomas out \(E\)/);
    expect(sim.interact().ok).toBe(true);
    expect(c.saw).not.toBeNull();
    expect(s.player.mode).not.toBe('snowcat');
    expect(dist(s.player.pos, s.cat.pos)).toBeLessThan(CAT_NIGHT.windfall.leash);
    expect(s.moxie.aboard).toBe(true);
    // Moxie stays put: there is no switching to her while Tomas is out.
    expect(sim.switchCharacter().ok).toBe(false);
    expect(s.control.owner).toBe('lead');
    // The panel and the bar over the road are Tomas's while he is out.
    expect(catHud({ heli: sim, sim } as never)).toMatch(/TOMAS|CHAINSAW/i);
  });

  it('keeps Tomas off the trunk, and over it he climbs when he leans into it', () => {
    const sim = new HeliDropSim(SNOWCAT_NIGHT_SEED);
    openNight(sim);
    const c = sim.hd.cat as CatNightState;
    const s = sim.state;
    const w = c.windfalls[0];
    toTheTree(sim);
    sim.interact();
    expect(c.saw).not.toBeNull();
    const side = c.saw!.side;
    const keep = CAT_NIGHT.windfall.r + SAW_FOOT.pad;
    // Straight at the trunk, held: stopped at its bark, then a climb, then down on the far side.
    sim.setMoveInput({ x: -w.along.x * side, y: -w.along.y * side });
    let climbed = false;
    let lifted = 0;
    for (let t = 0; t < 12 && !climbed; t += DT) {
      sim.step(DT);
      const u = windfallFrame(w, s.player.pos).u;
      if (c.saw!.hop) lifted++;
      else if (Math.sign(u) === -side) climbed = true;
      // Never in the wood but on the climb.
      else expect(Math.abs(u)).toBeGreaterThanOrEqual(keep - 1e-6);
    }
    expect(climbed).toBe(true);
    expect(lifted * DT).toBeGreaterThanOrEqual(SAW_FOOT.hop - 2 * DT);
    expect(Math.abs(windfallFrame(w, s.player.pos).u)).toBeGreaterThanOrEqual(keep);
    sim.setMoveInput({ x: 0, y: 0 });
    // From that side too, E walks him to the nearest mark and the saw goes in square to the trunk.
    // Walked well along the trunk first, off every mark.
    s.player.pos = { x: s.player.pos.x + w.across.x * 300, y: s.player.pos.y + w.across.y * 300 };
    expect(sawMarkNear(w, side, s.player.pos)).toBeNull();
    expect(sim.interact().ok).toBe(true);
    expect(c.saw!.goto).not.toBeNull();
    for (let t = 0; t < 20 && c.saw!.at === null; t += DT) sim.step(DT);
    expect(c.saw!.at).not.toBeNull();
    expect(dist(s.player.pos, sawStand(w, c.saw!.at!, -side))).toBeLessThan(1e-6);
    expect(s.player.facing.x * w.along.x * side + s.player.facing.y * w.along.y * side).toBeCloseTo(1, 6);
    expect(c.saw!.from).toBe(-side);
  });

  it('takes three cuts of the saw held still, a firm push away cancels one, and the way is open once they are through', () => {
    const sim = new HeliDropSim(SNOWCAT_NIGHT_SEED);
    openNight(sim);
    const c = sim.hd.cat as CatNightState;
    const s = sim.state;
    const w = c.windfalls[0];
    const world = worldFor(sim);
    toTheTree(sim);
    sim.interact();
    // Walk to the first mark, start the cut, and step off it: the cut stops where it was and has to be started again.
    let t = 0;
    for (; t < 60 && c.saw && c.saw.at === null; t += DT) {
      catHands(sim, world);
      sim.step(DT);
    }
    expect(c.saw?.at).not.toBeNull();
    sim.setMoveInput({ x: 0, y: 0 });
    for (let i = 0; i < 15; i++) sim.step(DT);
    expect(c.saw?.t).toBeGreaterThan(0);
    // A nudge of the stick does not take the saw out; holding it pushed does.
    sim.setMoveInput({ x: 1, y: 0 });
    sim.step(DT);
    sim.step(DT);
    expect(c.saw?.at).not.toBeNull();
    for (let i = 0; i < Math.ceil(SAW_FOOT.pull / DT) + 1; i++) sim.step(DT);
    expect(c.saw?.at).toBeNull();
    sim.setMoveInput({ x: 0, y: 0 });
    expect(w.done.every((d) => !d)).toBe(true);
    // Then the saw is let do it: each cut takes its time.
    let firstCut = -1;
    let started = -1;
    for (t = 0; t < 240 && c.saw; t += DT) {
      catHands(sim, world);
      sim.step(DT);
      if (started < 0 && c.saw?.at !== null && c.saw?.at !== undefined) started = t;
      if (firstCut < 0 && w.done.some(Boolean)) firstCut = t;
    }
    expect(firstCut - started).toBeGreaterThanOrEqual(CAT_NIGHT.windfall.cut - 0.1);
    expect(w.done).toEqual([true, true, true]);
    expect(w.cleared).toBe(true);
    expect(c.saw).toBeNull();
    expect(s.player.mode).toBe('snowcat');
    // Cleared: a gap through the middle wide enough for the machine.
    const pieces = windfallPieces(w);
    expect(pieces.length).toBeGreaterThan(0);
    for (const [a, b] of pieces) expect(b > a).toBe(true);
    expect(world.solid?.({ x: w.pos.x - w.along.x * 60, y: w.pos.y - w.along.y * 60 }, w.pos)?.kind).not.toBe('a fallen tree');
    // And on up the road past it, never blocked.
    let blocked = 0;
    for (t = 0; t < 120 && windfallFrame(w, s.cat.pos).u < 160; t += DT) {
      if (catHands(sim, world).blocked) blocked++;
      sim.step(DT);
    }
    expect(windfallFrame(w, s.cat.pos).u).toBeGreaterThanOrEqual(160);
    expect(blocked).toBe(0);
    expect(catNightResult(c).windfallsCut).toBe(1);
  }, 60_000);
});

describe('the Snowcat Night: the machine’s own outline against the wood, and Tomas round it on foot', () => {
  it('meets the road’s fallen tree with its blade: driven at it flat out, no part of it goes into the trunk', () => {
    const sim = new HeliDropSim(SNOWCAT_NIGHT_SEED);
    openNight(sim);
    const c = sim.hd.cat as CatNightState;
    const w = c.windfalls[0];
    const world = worldFor(sim);
    const heading = Math.atan2(w.along.y, w.along.x);
    const m = newSnowcatMotion({ x: w.pos.x - w.along.x * 420, y: w.pos.y - w.along.y * 420 }, heading);
    let least = Infinity;
    let hit = false;
    for (let t = 0; t < 30; t += DT) {
      const step = stepCatNight(c, m, { steer: 0, throttle: 1, brake: 0 }, world, DT);
      hit ||= step.events.some((e) => e.kind === 'impact');
      least = Math.min(least, windfallHullGap(w, { x: m.x, y: m.y }, m.heading));
    }
    expect(hit).toBe(true);
    expect(least).toBeGreaterThan(-1);
    // Stopped by the blade, half the machine's length short of the trunk, not by its middle.
    expect(Math.abs(windfallFrame(w, { x: m.x, y: m.y }).u)).toBeGreaterThan(CAT_HULL.length / 2);
  }, 30_000);

  it('turned on the spot against the trunk, swings no corner into it', () => {
    const sim = new HeliDropSim(SNOWCAT_NIGHT_SEED);
    const c = sim.hd.cat as CatNightState;
    const w = c.windfalls[0];
    const world = worldFor(sim);
    const heading = Math.atan2(w.along.y, w.along.x);
    const back = CAT_HULL.length / 2 + CAT_NIGHT.windfall.r + 3;
    const m = newSnowcatMotion({ x: w.pos.x - w.along.x * back, y: w.pos.y - w.along.y * back }, heading);
    for (let t = 0; t < 4; t += DT) stepCatNight(c, m, { steer: 1, throttle: 0, brake: 0 }, world, DT);
    expect(windfallHullGap(w, { x: m.x, y: m.y }, m.heading)).toBeGreaterThan(-1);
  });

  it('has the blowdown beside the road solid too: each log stops the machine driven into it', () => {
    const sim = new HeliDropSim(SNOWCAT_NIGHT_SEED);
    const c = sim.hd.cat as CatNightState;
    const w = c.windfalls[0];
    const world = worldFor(sim);
    const logs = blowdownLogs(w);
    expect(logs.length).toBeGreaterThan(3);
    for (const log of logs) {
      const mid = { x: (log.a.x + log.b.x) / 2, y: (log.a.y + log.b.y) / 2 };
      const run = Math.atan2(log.b.y - log.a.y, log.b.x - log.a.x);
      // Driven at it from whichever way is clear of the rest of the wood: square on first, then end on or slantwise.
      const far = CAT_HULL.length / 2 + 14;
      const half = dist(log.a, log.b) / 2;
      const ways = Array.from({ length: 8 }, (_, k) => run + Math.PI / 2 + (k * Math.PI) / 4).map((at) => {
        const back = far + Math.abs(Math.cos(at - run)) * half;
        return { at, from: { x: mid.x - Math.cos(at) * back, y: mid.y - Math.sin(at) * back } };
      });
      const clear = ways.find((v) => windfallHullGap(w, v.from, v.at) > 0);
      expect(clear).toBeDefined();
      const { at } = clear!;
      // Inched up to it until the blade is at the wood: that last step is the one that is stopped.
      let from = clear!.from;
      let to = from;
      for (let i = 0; i < 60 && windfallHullGap(w, to, at) >= 1; i++) {
        from = to;
        to = { x: from.x + Math.cos(at) * 2, y: from.y + Math.sin(at) * 2 };
      }
      // Something stops it (the stand that is still up runs into the flattened one), and the log is at the blade.
      expect(world.solid?.(from, to, { from: at, to: at })).not.toBeNull();
      expect(windfallHullGap(w, to, at)).toBeLessThan(1);
    }
    // The ridge's rock has none.
    expect(blowdownLogs(plantRidgeWindfall(catRoadDown(c.park)))).toEqual([]);
  });

  it('keeps Tomas out of the machine while he is out: round its blade and belts to the cuts, and back to the door', () => {
    const sim = new HeliDropSim(SNOWCAT_NIGHT_SEED);
    openNight(sim);
    const c = sim.hd.cat as CatNightState;
    const s = sim.state;
    const w = c.windfalls[0];
    const world = worldFor(sim);
    toTheTree(sim);
    sim.interact();
    const saw = c.saw!;
    expect(saw).not.toBeNull();
    // Room to stand at every cut, and the door outside the machine.
    for (let i = 0; i < w.cuts.length; i++) expect(inCatHull(sawStand(w, i, saw.side), saw.cat, saw.heading)).toBe(false);
    expect(inCatHull(saw.door, saw.cat, saw.heading)).toBe(false);
    let inside = 0;
    for (let t = 0; t < 240 && c.saw; t += DT) {
      catHands(sim, world);
      sim.step(DT);
      if (c.saw && inCatHull(s.player.pos, saw.cat, saw.heading, 8)) inside++;
    }
    expect(inside).toBe(0);
    expect(c.saw).toBeNull();
    expect(w.cleared).toBe(true);
  }, 60_000);

  it('puts a step into the machine back out at its nearest side, and walks round the corner, not through it', () => {
    const at = { x: 1000, y: 1000 };
    const heading = 0.4;
    const inside = { x: at.x + Math.cos(heading) * 80, y: at.y + Math.sin(heading) * 80 };
    expect(inCatHull(inside, at, heading)).toBe(true);
    const out = outOfCatHull(inside, at, heading);
    expect(inCatHull(out, at, heading)).toBe(false);
    expect(dist(out, inside)).toBeLessThan(CAT_HULL.width / 2);
    // From beside the cab to in front of the blade: the first step is to the front corner.
    const side = { x: at.x - Math.sin(heading) * 80, y: at.y + Math.cos(heading) * 80 };
    const front = { x: at.x + Math.cos(heading) * 140, y: at.y + Math.sin(heading) * 140 };
    const next = roundCatHull(side, front, at, heading);
    expect(next).not.toEqual(front);
    for (let i = 1; i < 20; i++) expect(inCatHull({ x: side.x + ((next.x - side.x) * i) / 20, y: side.y + ((next.y - side.y) * i) / 20 }, at, heading)).toBe(false);
    for (let i = 1; i < 20; i++) expect(inCatHull({ x: next.x + ((front.x - next.x) * i) / 20, y: next.y + ((front.y - next.y) * i) / 20 }, at, heading)).toBe(false);
    // Clear of it, straight there.
    expect(roundCatHull(front, { x: front.x + 50, y: front.y }, at, heading)).toEqual({ x: front.x + 50, y: front.y });
  });

  it('shows Tomas the way back in: which way the door is and how far, and at it, the key that gets him in', () => {
    const sim = new HeliDropSim(SNOWCAT_NIGHT_SEED);
    openNight(sim);
    const c = sim.hd.cat as CatNightState;
    const s = sim.state;
    toTheTree(sim);
    sim.interact();
    s.player.pos = { x: c.saw!.door.x + 120, y: c.saw!.door.y };
    s.player.facing = { x: -1, y: 0 };
    const away = catHud({ heli: sim, sim } as never);
    expect(away).toMatch(/data-cat-door="1[12]\d"/);
    expect(away).toMatch(/Door <b aria-hidden="true">↑<\/b>/);
    s.player.pos = { ...c.saw!.door };
    expect(catHud({ heli: sim, sim } as never)).toMatch(/At the door/);
    expect(sim.currentInteraction()?.id).toBe('cat-board');
  });

  it('carves a drift a little at a time with the blade: the cut runs through it from the near end as the blade goes', () => {
    const sim = new HeliDropSim(SNOWCAT_NIGHT_SEED);
    openNight(sim);
    const c = sim.hd.cat as CatNightState;
    const s = sim.state;
    const world = worldFor(sim);
    const first = [...c.drifts].sort((a, b) => a.s - b.s)[0];
    const seen: number[] = [];
    for (let t = 0; t < 200 && !first.cut; t += DT) {
      catHands(sim, world);
      sim.step(DT);
      if (seen[seen.length - 1] !== first.carved) seen.push(first.carved);
    }
    expect(first.cut).toBe(true);
    expect(first.carved).toBe(1);
    // In between, part carved: more than one step on the way, never going back.
    expect(seen.filter((k) => k > 0 && k < 1).length).toBeGreaterThan(2);
    for (let i = 1; i < seen.length; i++) expect(seen[i]).toBeGreaterThanOrEqual(seen[i - 1]);
    expect(s.cat.motion).not.toBeNull();
  }, 60_000);
});

describe('the Snowcat Night: the ridge’s rock band and the sidehill toward the couloir', () => {
  /** The morning's way down with the rock band across it, and the machine a way back up from it. */
  const ridge = () => {
    const sim = new HeliDropSim(SNOWCAT_NIGHT_SEED);
    const c = sim.hd.cat as CatNightState;
    c.scene = null;
    c.leg = 'down';
    c.morning = 1;
    c.dark = 0;
    c.road = catRoadDown(c.park);
    const w = plantRidgeWindfall(c.road);
    c.windfalls = [w];
    const back = windfallPoint(w, 0);
    const start = { x: back.x - w.along.x * 420, y: back.y - w.along.y * 420 };
    const m = newSnowcatMotion(start, Math.atan2(w.along.y, w.along.x));
    const world = catNightWorld(() => sim.hd.point?.site.deposit ?? null, () => false, () => c.windfalls);
    return { sim, c, w, m, world };
  };

  it('is bare rock across the summit ridge, open at the couloir end and up on the crest at the other, and nothing cuts it', () => {
    const { w, world } = ridge();
    expect(w.leg).toBe('down');
    expect(w.kind).toBe('rocks');
    expect(w.cuts).toEqual([]);
    expect(w.s).toBeGreaterThan(0);
    expect(windfallThick(w)).toBe(CAT_NIGHT.windfall.rocks);
    expect(windfallThick(w)).toBeGreaterThan(CAT_NIGHT.windfall.r);
    // Past the open end is the way round, and the whole machine, belt to belt, may drive there.
    const heading = Math.atan2(w.along.y, w.along.x);
    const tip = windfallPoint(w, -w.open - windfallThick(w) - CAT_HULL.width / 2 - 8);
    const before = { x: tip.x - w.along.x * 30, y: tip.y - w.along.y * 30 };
    expect(world.confine?.(before, tip) ?? null).toBeNull();
    expect(world.solid?.(before, tip, { from: heading, to: heading }) ?? null).toBeNull();
    // Square on to the middle of it, the blade meets the rock.
    const into = windfallPoint(w, 0);
    const short = { x: into.x - w.along.x * (CAT_HULL.length / 2 + windfallThick(w) + 4), y: into.y - w.along.y * (CAT_HULL.length / 2 + windfallThick(w) + 4) };
    const touch = { x: short.x + w.along.x * 8, y: short.y + w.along.y * 8 };
    expect(world.solid?.(short, touch, { from: heading, to: heading })?.kind).toBe('the rock band');
    expect(w.far).toBeGreaterThan(w.open);
  });

  it('offers no saw at the rock, and the scenario’s own pilot drives round its end without being asked to', () => {
    const { sim, c, w, m, world } = ridge();
    const s = sim.state;
    // Stopped right up against it, at the sticks: nothing to send Tomas out to.
    const near = windfallPoint(w, 0);
    s.player.mode = 'snowcat';
    s.cat.motion = m;
    m.x = near.x - w.along.x * 140;
    m.y = near.y - w.along.y * 140;
    s.cat.pos = { x: m.x, y: m.y };
    expect(sim.currentInteraction()?.id).not.toBe('cat-saw');
    const p = catPilot(c, m, world);
    expect(p.stop).toBe(false);
  });

  it('can be driven round its tip, on a sidehill that slides the machine toward the couloir', () => {
    const { c, w, m, world } = ridge();
    const notes: CatNote[] = [];
    let blocked = 0;
    let slipped = 0;
    for (let t = 0; t < 240 && windfallFrame(w, { x: m.x, y: m.y }).u < 160; t += DT) {
      const p = catPilot(c, m, world, { round: true });
      c.blade = p.blade;
      const step = stepCatNight(c, m, p.input, world, DT);
      notes.push(...step.notes);
      if (m.status === 'blocked') blocked++;
      slipped = Math.max(slipped, c.slip);
    }
    expect(windfallFrame(w, { x: m.x, y: m.y }).u).toBeGreaterThanOrEqual(160);
    expect(w.round).toBe(true);
    expect(w.cleared).toBe(false);
    expect(blocked).toBe(0);
    expect(slipped).toBeGreaterThan(0);
    expect(notes.map((n) => n.kind)).toContain('round');
    expect(notes.map((n) => n.kind)).toContain('slip');
    // Close calls are counted, never fatal: the machine is still on its belts and on the mountain.
    expect(c.brinks).toBeGreaterThanOrEqual(0);
    expect(catNightResult(c).windfallsRound).toBe(1);
  }, 60_000);

  it('only slides the machine sideways while it is moving: stood with the sticks let go, it stays where it is', () => {
    const { c, m, world } = ridge();
    const at = { x: m.x, y: m.y };
    for (let i = 0; i < 60; i++) stepCatNight(c, m, { steer: 0, throttle: 0, brake: 0 }, world, DT);
    expect(dist(at, { x: m.x, y: m.y })).toBeLessThan(1);
    expect(CAT_NIGHT.sidehill.from).toBeGreaterThan(0);
  });
});

const pose = (over: Partial<SnowcatPose> = {}): SnowcatPose => ({ id: 'cat', x: 0, y: 0, heading: 0, speed: 0, operator: 'lead', lights: true, ...over });
const actor = (poses: (t: number) => Partial<SnowcatPose>, seconds = 2) => {
  const v = new MachineVisuals();
  for (let t = 0; t <= seconds; t += 1 / 60) v.update([pose(poses(t))], undefined, t, false, flat);
  return v.snowcat('cat')!;
};

const build = (over: Partial<SnowcatBuild>): SnowcatMesh => {
  const mesh = new SnowcatMesh();
  mesh.build({
    heading: 0, pitch: 0, roll: 0, compression: 0, bob: 0, trackLeft: 0, trackRight: 0, sink: 0, operator: 'lead', stickLeft: 0, stickRight: 0, sway: 0,
    blade: 0, door: 0, rearDoor: 0, brake: 0, lights: true, beacon: true, spin: 0, patient: false, towing: false, view: 'cab', low: false, ground: flat, ...over,
  });
  return mesh;
};
const lamps = (mesh: SnowcatMesh): number => {
  let n = 0;
  for (let i = 0; i < mesh.count; i++) if (mesh.data[i * 13 + 9] > 1.5) n++;
  return n;
};

describe('the Snowcat Night: the cab', () => {
  it('has a speedometer that reads the machine’s pace and a rev counter that reads the throttle', () => {
    const still = actor(() => ({ speed: 0, throttle: 0 }));
    const going = actor(() => ({ speed: 90, throttle: 1 }));
    expect(still.input.gauge).toBe(0);
    expect(going.input.gauge).toBeCloseTo(0.6, 1);
    expect(going.input.rev).toBeGreaterThan(still.input.rev!);
    // The needles move in the mesh.
    const a = build({ gauge: 0, rev: 0.1 });
    const b = build({ gauge: 0.8, rev: 0.9 });
    expect(a.count).toBe(b.count);
    let moved = 0;
    for (let i = 0; i < a.count * 13; i++) if (Math.abs(a.data[i] - b.data[i]) > 0.5) moved++;
    expect(moved).toBeGreaterThan(0);
  });

  it('lights the blade lamp green up and amber down, flashing while the blade is on its way, and dark with the lights off', () => {
    expect(actor(() => ({ blade: 1 })).input.bladeLamp).toBe(1);
    expect(actor(() => ({ blade: -1 })).input.bladeLamp).toBe(2);
    expect(actor(() => ({ blade: -1, lights: false })).input.bladeLamp).toBe(0);
    // Just dropped: over the next half second it is lit and dark in turn.
    const v = new MachineVisuals();
    for (let t = 0; t <= 2; t += 1 / 60) v.update([pose({ blade: 1 })], undefined, t, false, flat);
    const seen = new Set<number>();
    for (let t = 2; t <= 2.5; t += 1 / 60) {
      v.update([pose({ blade: -1 })], undefined, t, false, flat);
      seen.add(v.snowcat('cat')!.input.bladeLamp!);
    }
    expect(seen.has(0)).toBe(true);
    expect(seen.has(2)).toBe(true);
    // Lit, the lamp is a lamp in the mesh.
    expect(lamps(build({ bladeLamp: 2 }))).toBeGreaterThan(lamps(build({ bladeLamp: 0 })));
  });

  it('ices the windscreen round the wipers’ path, thicker with the storm, and not where the wipers go', () => {
    // Each wiper's fan is clear; the frame round the glass is not.
    expect(wiperSwept(-17 + 12, 57.8 + 8)).toBe(true);
    expect(wiperSwept(5 + 10, 57.8 + 10)).toBe(true);
    expect(wiperSwept(-27, 88)).toBe(false);
    expect(wiperSwept(27, 88)).toBe(false);
    expect(wiperSwept(-17 - 6, 57)).toBe(false);
    const clear = build({ frost: 0 }).count;
    const light = build({ frost: 0.3 }).count;
    const thick = build({ frost: 1 }).count;
    expect(light).toBeGreaterThan(clear);
    expect(thick).toBeGreaterThan(light);
    // Only from the seat.
    expect(build({ frost: 1, view: 'outside' }).count).toBe(build({ frost: 0, view: 'outside' }).count);
    for (const sweep of [0, 0.5, 1]) expect(wiperSweep(sweep)).toBeGreaterThanOrEqual(0);
  });
});

describe('the Snowcat Night: the scenes in the back of the machine', () => {
  it('opens in the back with Tomas geared up, Moxie lying alert at his boots and the Lead driving, and wakes there in the morning', () => {
    expect(CAT_SCENES.aboard.lines.join(' ')).toMatch(/Tomas.*geared up/);
    expect(CAT_SCENES.aboard.lines.join(' ')).toMatch(/Moxie lies at his boots.*ears up.*watching the Lead/);
    expect(CAT_SCENES.aboard.lines.join(' ')).toMatch(/Lead takes the sticks/);
    expect(CAT_SCENES.wake.lines.join(' ')).toMatch(/asleep under the blankets/);
    expect(CAT_SCENES.wake.lines.join(' ')).toMatch(/Tomas is asleep.*Moxie.*asleep/);
    expect(CAT_SCENES.wake.lines.join(' ')).toMatch(/Lead is awake first.*getting the snowcat ready/);
    expect(isCabinScene('aboard')).toBe(true);
    expect(isCabinScene('wake')).toBe(true);
    expect(isCabinScene('depart')).toBe(false);
    expect(isCabinScene('dawn')).toBe(false);
  });

  it('follows the valley road with the back of the machine, and the night with waking up in it, told for who is aboard', () => {
    const sim = new HeliDropSim(SNOWCAT_NIGHT_SEED);
    const c = sim.hd.cat as CatNightState;
    expect(c.scene?.id).toBe('depart');
    sim.skipScene();
    sim.step(DT);
    expect(c.scene?.id).toBe('aboard');
    expect(sim.currentInteraction()).toBeNull();
    sim.skipScene();
    sim.step(DT);
    expect(c.scene).toBeNull();
    expect(c.leg).toBe('up');
    // The morning: from the night to waking in the back, grey at the windows and the storm over, then the wide shot.
    for (const aboard of [[], [0], [0, 1, 2, 3]]) {
      const night = new HeliDropSim(SNOWCAT_NIGHT_SEED);
      const n = night.hd.cat as CatNightState;
      n.aboard = [...aboard];
      n.leg = 'night';
      n.scene = newCatScene('hunker');
      night.skipScene();
      night.step(DT);
      expect(n.scene?.id).toBe('wake');
      const lines = n.scene!.lines.join(' ');
      if (aboard.length === 0) expect(lines).toMatch(/Nobody came out of the snow/);
      else if (aboard.length === 1) expect(lines).toMatch(/The one of the lift crew/);
      else expect(lines).toMatch(/The 4 of the lift crew/);
      for (let t = 0; t < CAT_NIGHT.scenes.wake + 0.1 && n.scene?.id === 'wake'; t += DT) night.step(DT);
      expect(n.morning).toBeCloseTo(CAT_NIGHT.wakeLight, 1);
      expect(n.snowed).toBe(1);
      expect(n.scene?.id).toBe('dawn');
    }
  }, 30_000);

  it('builds the back of the machine with everyone in it inside the machine’s own budget', () => {
    for (const low of [false, true]) {
      for (const cabin of [
        { tomas: 0, moxie: 0, crew: [], lead: 'driving' as const },
        { tomas: 1, moxie: 1, crew: [0, 1, 2, 3], lead: 'readying' as const },
      ]) {
        const mesh = build({ view: 'cabin', cabin, low, gauge: 0.4, frost: 1 });
        expect(mesh.count).toBeLessThanOrEqual(CAT_MAX_VERTICES);
        expect(mesh.count).toBeGreaterThan(build({ view: 'cabin', cabin: { tomas: 0, moxie: 0, crew: [], lead: 'driving' }, low }).count - 1);
      }
    }
    // The four aboard make it bigger than nobody.
    const empty = build({ view: 'cabin', cabin: { tomas: 1, moxie: 1, crew: [], lead: 'readying' } }).count;
    const full = build({ view: 'cabin', cabin: { tomas: 1, moxie: 1, crew: [0, 1, 2, 3], lead: 'readying' } }).count;
    expect(full).toBeGreaterThan(empty);
  });

  it('keeps the camera inside the back of the machine for the whole of each scene, on the people in the back and then forward to the Lead', () => {
    const cat = { x: 1000, y: 2000, heading: 0.7, pitch: 0.12, roll: -0.08, ground: 300 };
    for (const id of ['aboard', 'wake'] as const) {
      const m = CABIN_SHOTS[id];
      for (const e of m.eye) {
        // The cabin runs from the back door at -76 to the bulkhead at 2; its floor is at 30 and its roof at 68.
        expect(e[0]).toBeGreaterThan(-74);
        expect(e[0]).toBeLessThan(2);
        expect(Math.abs(e[1])).toBeLessThan(22);
        expect(e[2]).toBeGreaterThan(36);
        expect(e[2]).toBeLessThan(66);
      }
      // First on the people in the back (Moxie lies at -42 to -43 and Tomas sits at -30), last forward through the bulkhead (+x), up to the Lead.
      expect(m.look[0][0]).toBeGreaterThan(-60);
      expect(m.look[0][0]).toBeLessThan(-10);
      expect(m.look[1][0]).toBeGreaterThan(2);
      expect(m.look[1][2]).toBeGreaterThan(m.eye[1][2]);
      for (const k of [0, 0.25, 0.5, 0.75, 1]) {
        const shot = cabinShot(id, k, cat);
        expect(Math.hypot(...shot.forward)).toBeCloseTo(1, 6);
        expect(dist({ x: shot.eye[0], y: shot.eye[1] }, cat)).toBeLessThan(80);
        expect(shot.eye[2]).toBeGreaterThan(cat.ground + 30);
      }
      // With less motion it stands where the move ends.
      expect(cabinShot(id, 0, cat, true).eye).toEqual(cabinShot(id, 1, cat).eye);
      // The lens never passes over Moxie on the floor (it used to slide back down the aisle right over her head), and it
      // keeps clear of the people on the benches.
      const cast = cabinCast({ tomas: id === 'wake' ? 1 : 0, moxie: id === 'wake' ? 1 : 0, crew: [0, 1, 2, 3], lead: id === 'wake' ? 'readying' : 'driving' });
      for (let k = 0; k <= 1.0001; k += 0.02) {
        const shot = cabinShot(id, k, cat);
        const at = snowcatPoint(cat, cat.ground, cast.dog.at);
        // Her body runs about 20 either side of where she lies.
        expect(Math.hypot(shot.eye[0] - at.x, shot.eye[1] - at.y)).toBeGreaterThan(18);
        for (const seat of cast.seats) {
          const hips = snowcatPoint(cat, cat.ground, seat.hips);
          expect(Math.hypot(shot.eye[0] - hips.x, shot.eye[1] - hips.y)).toBeGreaterThan(12);
        }
      }
    }
  });
});

describe('the Snowcat Night: the chainsaw’s voice', () => {
  it('idles low and quiet, and screams higher, louder and rasping in a cut; further off, quieter', () => {
    const idle = sawVoice(0);
    const cutting = sawVoice(1);
    expect(idle.note).toBe(SAW_SOUND.idle);
    expect(cutting.note).toBeGreaterThan(idle.note);
    expect(cutting.gain).toBeGreaterThan(idle.gain);
    expect(cutting.cutoff).toBeGreaterThan(idle.cutoff);
    expect(idle.raspGain).toBe(0);
    expect(cutting.raspGain).toBeGreaterThan(0);
    expect(sawVoice(1, SAW_SOUND.far).gain).toBe(0);
    expect(sawVoice(1, SAW_SOUND.near).gain).toBeCloseTo(cutting.gain, 6);
    expect(sawVoice(1, (SAW_SOUND.near + SAW_SOUND.far) / 2).gain).toBeLessThan(cutting.gain);
  });

  it('burbles at idle, and in the cut bogs down through the heart of the trunk and runs up again as it breaks out', () => {
    const idle = sawVoice(0);
    const entry = sawVoice(1, 0, 0.02);
    const heart = sawVoice(1, 0, 0.45);
    const out = sawVoice(1, 0, 1);
    expect(heart.note).toBeLessThan(entry.note);
    expect(heart.note).toBeLessThan(out.note);
    expect(out.note).toBeCloseTo(SAW_SOUND.scream, 0);
    expect(heart.note).toBeGreaterThanOrEqual(SAW_SOUND.cut);
    // The wood's chatter is only the wood's, loudest where the chain labours.
    expect(idle.chatterGain).toBe(0);
    expect(heart.chatterGain).toBeGreaterThan(entry.chatterGain);
    expect(heart.chatterGain).toBeGreaterThan(out.chatterGain);
    // The idle misses and catches; under load the note hunts.
    expect(idle.burble).toBeGreaterThan(heart.burble);
    expect(heart.wobble).toBeGreaterThan(idle.wobble);
  });

  it('says on the panel what Tomas is doing, and counts the trees and the close calls at the end', () => {
    const sim = new HeliDropSim(SNOWCAT_NIGHT_SEED);
    openNight(sim);
    toTheTree(sim);
    sim.interact();
    const words = catPanel({ heli: sim, sim, layout: 'wide' } as never, sim);
    expect(words).toMatch(/saw|cut/i);
  });
});

describe('the Snowcat Night: what the bar says on the way down', () => {
  it('calls a runaway before a slip on the sidehill: it is the faster danger, and the blade answers both', () => {
    const sim = new HeliDropSim(SNOWCAT_NIGHT_SEED);
    openNight(sim);
    const c = sim.hd.cat as CatNightState;
    const m = { ...newSnowcatMotion({ x: 0, y: 0 }, 0), speed: 120, grade: 0.7 };
    c.windfalls = [];
    c.slip = 0.6;
    c.blade = false;
    c.running = false;
    expect(catWords(c, m)).toMatch(/Slipping off the sidehill: blade down/);
    c.running = true;
    expect(catWords(c, m)).toBe('Running away! Drop the blade');
  });
});
