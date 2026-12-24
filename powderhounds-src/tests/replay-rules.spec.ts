// REPLAYS AND TUMBLES, IN THE RULES: a big clean landing is replayed one time in four and a crash at speed is a
// tumble one time in two, replayed every time; while a replay plays the whole day holds still, and A puts it back.
import { describe, expect, it } from 'vitest';
import { closestPointOnPolyline, dist, normalize, pointAlong, polylineLength, sub } from '../src/sim/geometry';
import { HeliDropSim } from '../src/sim/heli-drop';
import { OBSTACLE, allObstacles, clearAt, nearestObstacle } from '../src/sim/obstacles';
import { withRegion } from '../src/sim/region';
import { REPLAY_RULES, TUMBLES, heroDue, heroRoll, heroWorthy, replayLength, tumblePose, tumbleRoll } from '../src/sim/replay-rules';
import { RIDE_RULES } from '../src/sim/riding';
import { HELI_TITAN_SEED } from '../src/sim/scenario';
import { TITAN_FINISH, TITAN_LINES, TITAN_TERRAIN, type TitanPadId } from '../src/sim/titan-mountain';
import { lethalCliffAt } from '../src/sim/wild-hazards';
import { expectOk, stepFor } from './heli-drive';

function dropAt(pad: TitanPadId): HeliDropSim {
  const sim = new HeliDropSim(HELI_TITAN_SEED);
  expect(stepFor(sim, 300, () => !!sim.hd.titan?.board)).toBe(true);
  expectOk(sim.chooseTitanPad(pad), pad);
  expect(stepFor(sim, 200, () => sim.hd.stage === 'descent' && !sim.hd.titan?.scene)).toBe(true);
  return sim;
}

/** The Lead down Tomas's line flat out, A at each jump the HUD offers a trick off, until `until` or the foot. */
function ride(sim: HeliDropSim, until: () => boolean, seconds = 900): void {
  const s = sim.state;
  const hd = sim.hd;
  const line = TITAN_LINES.find((l) => l.id === hd.titan?.line)!.line;
  const end = polylineLength(line) - 160;
  for (let t = 0; t < seconds && hd.stage === 'descent' && !until(); t += 1 / 60) {
    const at = closestPointOnPolyline(s.player.pos, line).along;
    const to = at > end ? TITAN_FINISH.pos : pointAlong(line, at + 200);
    const braking = (s.player.ride?.speed ?? 0) > 200 || dist(s.player.pos, TITAN_FINISH.pos) < 60;
    sim.setMoveInput(normalize(sub(to, s.player.pos)), { carve: null, tuck: braking ? 0 : 1 });
    sim.setBrake(braking);
    if (/^Jump \+ trick/.test(sim.rideAHint() ?? '') && (s.player.ride?.speed ?? 0) > 25) sim.requestRideA();
    sim.step(1 / 60);
  }
}

/** The Lead flat out straight at a tree trunk in Titan's timber, `speed` world units a second, until they go down. */
function intoATree(sim: HeliDropSim, speed: number): { tree: { x: number; y: number }; down: boolean } {
  const s = sim.state;
  const p = s.player.pos;
  const tree = withRegion(TITAN_TERRAIN, () => allObstacles()
    .filter((o) => o.kind === 'tree' && o.pos.y > p.y + 1500 && o.pos.y < p.y + 4000)
    .find((o) => {
      const from = { x: o.pos.x, y: o.pos.y - 70 };
      // Open snow up to it, and room below it to tumble on.
      return clearAt(from) && clearAt({ x: o.pos.x, y: o.pos.y - 35 }) && !lethalCliffAt(from) && [40, 80].every((d) => clearAt({ x: o.pos.x + 24, y: o.pos.y + d }));
    }))!;
  expect(tree).toBeTruthy();
  const from = { x: tree.pos.x, y: tree.pos.y - 70 };
  s.player.pos = { ...from };
  const r = s.player.ride!;
  r.pos = { ...from };
  r.heading = Math.PI / 2;
  r.speed = speed;
  r.air = null;
  let down = false;
  for (let i = 0; i < 120 && !down; i++) {
    sim.setMoveInput({ x: 0, y: 1 }, { carve: null, tuck: 1 });
    sim.setBrake(false);
    sim.step(1 / 60);
    down = (s.player.ride?.down ?? 0) > 0;
  }
  return { tree: tree.pos, down };
}

describe('replays and tumbles: the dice', () => {
  it('one landing in four is replayed, one crash at speed in two is a tumble, and each kind of tumble and shot comes up', () => {
    const seeds = ['HELI-DROP-TITAN', 'HELI-DROP-TOMAS', 'A', 'B', 'C'];
    let heroes = 0;
    let tumbles = 0;
    const kinds = new Set<string>();
    const shots = new Set<string>();
    for (const seed of seeds) for (let n = 0; n < 120; n++) {
      const h = heroRoll(seed, n);
      const c = tumbleRoll(seed, n);
      if (h.replay) heroes++;
      if (c.tumble) tumbles++;
      kinds.add(c.kind);
      shots.add(h.shot.shot);
    }
    expect(heroes / 600).toBeGreaterThan(0.19);
    expect(heroes / 600).toBeLessThan(0.31);
    expect(tumbles / 600).toBeGreaterThan(0.42);
    expect(tumbles / 600).toBeLessThan(0.58);
    expect([...kinds].sort()).toEqual([...TUMBLES].sort());
    expect([...shots].sort()).toEqual(['below', 'orbit', 'side']);
    expect(heroRoll('HELI-DROP-TITAN', 7)).toEqual(heroRoll('HELI-DROP-TITAN', 7));
  });

  it("a trick brought round off a jump is worth a replay, the Wild Mountain's small jumps too; a pillow needs a big one", () => {
    const clean = (height: number) => ({ quality: 'clean', height });
    // A big air is worth one whatever it is off, a pillow too, with a trick or without.
    expect(heroWorthy(clean(REPLAY_RULES.hero.peak), false, false)).toBe(true);
    expect(heroWorthy(clean(REPLAY_RULES.hero.peak), false, true)).toBe(true);
    // A trick brought round off one of the Wild Mountain's jumps, a three-metre step: worth one. Without the trick, not.
    expect(heroWorthy(clean(3.5), true, false)).toBe(true);
    expect(heroWorthy(clean(3.5), false, false)).toBe(false);
    // Off a pillow, three metres is every few seconds of a run: only a big one with a trick.
    expect(heroWorthy(clean(3.5), true, true)).toBe(false);
    expect(heroWorthy(clean(REPLAY_RULES.hero.pillow), true, true)).toBe(true);
    // Never a rough landing or a fall, however big.
    expect(heroWorthy({ quality: 'rough', height: 20 }, true, false)).toBe(false);
    expect(heroWorthy({ quality: 'fall', height: 20 }, true, false)).toBe(false);
  });

  it('never lets more than three landings worth a replay in a row go by without one', () => {
    for (const seed of ['HELI-DROP-TITAN', 'HELI-DROP-TOMAS', 'A', 'B', 'C']) {
      let dry = 0;
      let longest = 0;
      let played = 0;
      for (let n = 0; n < 200; n++) {
        if (heroDue(heroRoll(seed, n), dry)) {
          dry = 0;
          played++;
        } else dry++;
        longest = Math.max(longest, dry);
      }
      expect(longest, seed).toBeLessThanOrEqual(REPLAY_RULES.hero.dry);
      // Still the dice, mostly: about one in four, a little more for the ones made up.
      expect(played / 200, seed).toBeGreaterThan(0.24);
      expect(played / 200, seed).toBeLessThan(0.42);
    }
  });

  it('a tumble turns them over fast and then slower, bounces lower each time, and ends lying still', () => {
    for (const kind of TUMBLES) {
      const at = (t: number) => tumblePose(kind, t, REPLAY_RULES.crash.seconds, 1);
      let last = at(0);
      expect(last.turn).toBe(0);
      for (let t = 0.05; t <= REPLAY_RULES.crash.seconds + 1e-9; t += 0.05) {
        const now = at(t);
        expect(now.turn).toBeGreaterThanOrEqual(last.turn - 1e-9);
        last = now;
      }
      const end = at(REPLAY_RULES.crash.seconds);
      expect(end.turn).toBeGreaterThan(Math.PI * 3);
      expect(end.lift).toBeCloseTo(0, 6);
      expect(end.flat).toBeCloseTo(1, 9);
      // The first bounce is the biggest.
      const lifts = Array.from({ length: 60 }, (_, i) => at((i / 60) * REPLAY_RULES.crash.seconds).lift);
      const first = Math.max(...lifts.slice(0, 20));
      expect(first).toBeGreaterThan(Math.max(...lifts.slice(40)));
      expect(tumblePose(kind, 0.5, REPLAY_RULES.crash.seconds, -1).turn).toBeLessThan(0);
    }
  });
});

describe('replays and tumbles: on Titan Mountain', () => {
  it('a big clean landing comes back as a replay a moment later, and the whole day holds still while it plays', () => {
    const sim = dropAt('west-shoulder-lz');
    const hd = sim.hd;
    const s = sim.state;
    ride(sim, () => !!hd.replay);
    const cue = hd.replay!;
    expect(cue).toBeTruthy();
    expect(cue.kind).toBe('jump');
    expect(cue.on).toBe(false);
    expect(cue.what).toMatch(/off|air/i);
    // The day goes on for the wait: they are seen riding away from the landing.
    const at = s.clock.shift;
    ride(sim, () => !!hd.replay?.on, 5);
    expect(s.clock.shift - at).toBeCloseTo(REPLAY_RULES.hero.wait, 1);
    expect(cue.length).toBeLessThanOrEqual(REPLAY_RULES.length.longest.jump);
    expect(cue.length).toBeGreaterThanOrEqual(REPLAY_RULES.length.shortest);
    // Held: the clock, the Lead, Tomas and the squirrels' count all stand still, whatever the stick says.
    const before = { shift: s.clock.shift, lead: { ...s.player.pos }, tomas: { ...hd.guests[0].pos }, trip: hd.tripSeconds, treed: hd.hunt?.treed ?? 0 };
    let held = 0;
    while (hd.replay?.on && held < 10) {
      sim.setMoveInput({ x: 1, y: 0 });
      sim.step(1 / 60);
      held += 1 / 60;
    }
    expect(held).toBeCloseTo(cue.length, 1);
    expect(s.clock.shift).toBe(before.shift);
    expect(hd.tripSeconds).toBe(before.trip);
    expect(s.player.pos).toEqual(before.lead);
    expect(hd.guests[0].pos).toEqual(before.tomas);
    expect(hd.replay).toBeNull();
    // And the day goes on.
    stepFor(sim, 1);
    expect(s.clock.shift).toBeGreaterThan(before.shift);
  }, 30_000);

  it('A puts the day back at once', () => {
    const sim = dropAt('west-shoulder-lz');
    const hd = sim.hd;
    ride(sim, () => !!hd.replay?.on);
    expect(hd.replay?.on).toBe(true);
    const shift = sim.state.clock.shift;
    expect(sim.requestRideA()).toBe(true);
    expect(hd.replay).toBeNull();
    sim.step(1 / 60);
    expect(sim.state.clock.shift).toBeGreaterThan(shift);
  }, 30_000);

  it('a crash at speed that rolls a tumble carries them on down the snow, never through a trunk, then replays it and they get up', () => {
    const sim = dropAt('west-shoulder-lz');
    const hd = sim.hd;
    const s = sim.state;
    let n = 0;
    while (!tumbleRoll(HELI_TITAN_SEED, n).tumble) n++;
    hd.replays.crashes = n;
    const roll = tumbleRoll(HELI_TITAN_SEED, n);
    const { tree, down } = intoATree(sim, 175);
    expect(down).toBe(true);
    const tb = hd.tumble!;
    expect(tb).toBeTruthy();
    expect(tb.kind).toBe(roll.kind);
    expect(tb.speed).toBeGreaterThanOrEqual(REPLAY_RULES.crash.speed);
    expect(hd.replay?.kind).toBe('crash');
    expect(hd.replay?.what).toMatch(/km\/h/);
    const went = { ...s.player.pos };
    let t = 0;
    while (hd.tumble && t < 5) {
      sim.step(1 / 60);
      t += 1 / 60;
      // Never into the trunk it hit, nor any other: round it and on.
      const near = withRegion(TITAN_TERRAIN, () => nearestObstacle(s.player.pos, 60));
      if (near) expect(near.gap).toBeGreaterThan(OBSTACLE.rider - 0.5);
      expect(s.player.pos.y).toBeGreaterThanOrEqual(went.y - 4);
      expect(s.player.ride!.down).toBeGreaterThan(0);
    }
    expect(t).toBeCloseTo(REPLAY_RULES.crash.seconds, 1);
    // It carried them on, but not far, and not back up the hill.
    const carried = dist(went, s.player.pos);
    expect(carried).toBeLessThanOrEqual(tb.speed * REPLAY_RULES.tumble.carry + 1);
    expect(carried).toBeGreaterThan(10);
    expect(dist(s.player.pos, tree)).toBeGreaterThan(OBSTACLE.rider);
    // The replay plays once the heap at the end has been seen, holds the day, and they get up after it.
    expect(stepFor(sim, 1, () => !!hd.replay?.on)).toBe(true);
    expect(hd.replay!.length).toBeCloseTo(replayLength(REPLAY_RULES.crash.before + REPLAY_RULES.crash.seconds + REPLAY_RULES.crash.after, 'crash'), 6);
    const shift = s.clock.shift;
    let held = 0;
    while (hd.replay?.on && held < 10) {
      sim.step(1 / 60);
      held += 1 / 60;
    }
    expect(held).toBeGreaterThan(2.9);
    expect(held).toBeLessThan(3.4);
    expect(s.clock.shift).toBe(shift);
    expect(stepFor(sim, RIDE_RULES.tumbleTime + 0.5, () => s.player.ride!.down === 0)).toBe(true);
  }, 30_000);

  it('a crash at speed that does not roll a tumble, and any crash slower than that, is a fall as it always was: no tumble, no replay', () => {
    for (const speed of [175, 100]) {
      const sim = dropAt('west-shoulder-lz');
      const hd = sim.hd;
      let n = 0;
      // At speed, dice that say no; slow, dice that would have said yes.
      while (tumbleRoll(HELI_TITAN_SEED, n).tumble === (speed === 175)) n++;
      hd.replays.crashes = n;
      const { down } = intoATree(sim, speed);
      expect(down).toBe(true);
      expect(hd.tumble).toBeNull();
      expect(hd.replay).toBeNull();
      expect(sim.state.player.ride!.down).toBeLessThanOrEqual(RIDE_RULES.tumbleTime);
    }
  }, 30_000);

  it('never replays for anyone but a played Lead: as Moxie the day is never held', () => {
    const sim = dropAt('west-shoulder-lz');
    expectOk(sim.switchCharacter(), 'play Moxie');
    expect(sim.state.control.owner).toBe('moxie');
    let on = false;
    for (let t = 0; t < 120 && sim.hd.stage === 'descent'; t += 1 / 60) {
      sim.step(1 / 60);
      on ||= !!sim.hd.replay;
    }
    expect(on).toBe(false);
  }, 30_000);
});
