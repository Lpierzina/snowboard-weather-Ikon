// KEEP UP WITH TOMAS: the Wild Mountain, the Lead and Moxie, and Tomas skiing fast down a different line each lap.
// The Lead has to be at the copter no more than ten seconds after him. Hitting a jump he hit is counted and cheered,
// but he keeps moving fast: he slows only for a landing the hero camera replays, and waits out an epic wreck.
// Everything here is played through the sim, as a player plays it: stick, brake and A, or Moxie's stick.
import { describe, expect, it } from 'vitest';
import type { App } from '../src/app/app';
import { closestPointOnPolyline, dist, normalize, pointAlong, polylineLength, sub } from '../src/sim/geometry';
import { HeliDropSim } from '../src/sim/heli-drop';
import { GEAR_CHECKS } from '../src/sim/heli-drop-plan';
import {
  TOMAS, TOMAS_HUNT, TOMAS_LINES, atCopter, gapText, newTomasRun, recordProgress, secondsBehind, tomasLineFor, tomasVerdict,
} from '../src/sim/heli-tomas';
import { featureAhead, featureById } from '../src/sim/natural-features';
import { REPLAY_RULES } from '../src/sim/replay-rules';
import { clearAt, terrainAt } from '../src/sim/obstacles';
import { headingVec } from '../src/sim/riding';
import { withRegion } from '../src/sim/region';
import { HELI_DROP_SEED, HELI_TOMAS_SEED, SCENARIOS, isTomasDay, scenarioKind } from '../src/sim/scenario';
import { TITAN_DAY } from '../src/sim/titan-day';
import { crossedHuck, lethalCliffAt, wentOver } from '../src/sim/wild-hazards';
import { LANDING_ZONES, WILD_TERRAIN, wildElevation } from '../src/sim/wild-mountain';
import { footBriefCard, heliDebrief, heliPanel, runFacts } from '../src/ui/heli-panels';
import { statusBar } from '../src/ui/panels';
import { wildMinimapModel, wildMinimapText } from '../src/ui/wild-minimap';
import { expectOk, stepFor, walkTo } from './heli-drive';

/** Moxie's job at the foot of each lap: how many up trees before the next ride. */
const G = TOMAS_HUNT.goal;

const appFor = (sim: HeliDropSim): App => ({ heli: sim, sim, controllerActive: false, padHud: false, touch: false, seed: HELI_TOMAS_SEED, playingMoxie: false }) as unknown as App;

/** The helipad on a Tomas day: Moxie readied, the briefing, aboard, and the flight to his drop-in. */
function toDescent(seed = HELI_TOMAS_SEED): HeliDropSim {
  const sim = new HeliDropSim(seed);
  stepFor(sim, 3);
  walkTo(sim, sim.state.moxie.pos, 20);
  expectOk(sim.readyMoxie(), 'ready Moxie');
  sim.dismissExplanation();
  walkTo(sim, sim.hd.heli.pos, 40);
  expectOk(sim.takeBriefing(), 'briefing');
  sim.dismissExplanation();
  expectOk(sim.board(), 'board');
  sim.dismissExplanation();
  expect(stepFor(sim, 400, () => sim.hd.stage === 'descent')).toBe(true);
  return sim;
}

/**
 * The Lead after Tomas, as a player at sixty frames a second: the stick down his line, the brake above `cap`, and A
 * when `pop` as the HUD offers a trick off one of his jumps (the A a player presses coming into a jump he hit).
 * Following, the Lead stays on his tail rather than passing him, as a player following him does. The line is his, so it is read from where he rides it.
 */
function chase(sim: HeliDropSim, cap: number, pop: boolean, follow = false): void {
  const s = sim.state;
  const hd = sim.hd;
  const line = TOMAS_LINES.find((l) => l.id === hd.tomas?.line)!.line;
  const end = polylineLength(line) - 160;
  for (let t = 0; t < 600 && hd.stage === 'descent'; t += 1 / 60) {
    const at = closestPointOnPolyline(s.player.pos, line).along;
    const to = at > end ? hd.heli.pos : pointAlong(line, at + 200);
    const his = closestPointOnPolyline(hd.guests[0].pos, line).along;
    const onHisTail = follow && hd.tomas?.tomasAt === null && at > his - 40;
    const limit = onHisTail ? Math.min(cap, Math.max(20, hd.guests[0].speed - 5)) : cap;
    sim.setMoveInput(normalize(sub(to, s.player.pos)));
    sim.setBrake((s.player.ride?.speed ?? 0) > limit || dist(s.player.pos, hd.heli.pos) < 70);
    // A at one of his jumps, the one the HUD offers a trick off: not at every lip on the way, which costs a speed check.
    const ride = s.player.ride;
    const ahead = ride && !ride.air ? withRegion(WILD_TERRAIN, () => featureAhead(ride.pos, headingVec(ride), Math.max(40, ride.speed * 1.6))) : null;
    const hisJump = !!ahead && !!hd.tomas?.jumps.some((j) => j.id === ahead.id);
    if (pop && hisJump && /^Jump \+ trick/.test(sim.rideAHint() ?? '') && (ride?.speed ?? 0) > 25) sim.requestRideA();
    sim.step(1 / 60);
  }
  sim.setMoveInput({ x: 0, y: 0 });
  sim.setBrake(false);
}

/**
 * At the foot of a lap: Moxie handed over and told the job, then played after the nearest squirrel not yet treed
 * until she has her fifteen (the test knowing where they are, as a player looking round would).
 */
function treeGoal(sim: HeliDropSim, seconds = 600): void {
  const hd = sim.hd;
  const m = sim.state.moxie;
  expect(stepFor(sim, 30, () => hd.hunt?.briefAt !== null && hd.hunt?.briefAt !== undefined), 'Moxie handed over at the foot').toBe(true);
  expect(sim.state.control.owner).toBe('moxie');
  for (let i = 0; i < 60 * seconds && hd.hunt && !hd.hunt.over; i++) {
    const q = hd.hunt.squirrels.filter((x) => x.mode !== 'treed').sort((a, b) => dist(a.pos, m.pos) - dist(b.pos, m.pos))[0];
    sim.setDogInput(q ? { ...normalize(sub(q.pos, m.pos)), sprint: true } : { x: 0, y: 0 });
    sim.step(1 / 60);
  }
  sim.setDogInput({ x: 0, y: 0 });
  expect(hd.hunt?.over, `${hd.hunt?.treed} treed`).toBe(true);
  expect(hd.hunt!.treed).toBeGreaterThanOrEqual(TOMAS_HUNT.goal);
}

function boardAtValley(sim: HeliDropSim): void {
  // Moxie's fifteen first: the copter waits on them.
  if (sim.hd.hunt?.gate && !sim.hd.hunt.over) treeGoal(sim);
  const ok = stepFor(sim, 400, () => {
    if (sim.checkBoardPickup() === 'Walk to the helicopter') sim.setMoveTarget(sim.hd.heli.pos);
    return sim.checkBoardPickup() === null;
  });
  sim.setMoveTarget(null);
  expect(ok, `${sim.checkBoardPickup()}`).toBe(true);
  expectOk(sim.boardPickup(), 'board at the valley');
}

const tomasFell = (sim: HeliDropSim): number => sim.state.radio.filter((m) => m.from === 'Tomas' && /eat it/.test(m.text)).length;

describe('Keep Up with Tomas: the day', () => {
  it('is on the scenario list, opens the Wild Mountain, and is the Lead, Moxie and Tomas, with no guests to check', () => {
    const listed = SCENARIOS.find((x) => x.seed === HELI_TOMAS_SEED);
    expect(listed?.kind).toBe('heli-drop');
    expect(scenarioKind(HELI_TOMAS_SEED)).toBe('heli-drop');
    expect(isTomasDay(HELI_TOMAS_SEED)).toBe(true);
    expect(isTomasDay(HELI_DROP_SEED)).toBe(false);

    const sim = new HeliDropSim(HELI_TOMAS_SEED);
    expect(sim.hd.tomasDay).toBe(true);
    expect(sim.hd.guests).toHaveLength(1);
    const tomas = sim.hd.guests[0];
    expect(tomas.name).toBe('Tomas');
    expect(sim.state.guests[0].look).toBe('tomas');
    // He checked his own kit: nothing for the Lead to check in, and the checklist says the next step, not "0 of 4".
    expect(tomas.met).toBe(true);
    for (const item of GEAR_CHECKS) expect(tomas.checks[item]).toBe('ready');
    const panel = heliPanel(appFor(sim));
    expect(panel).not.toMatch(/of 4\)/);
    expect(panel).toMatch(/Walk to the helicopter/);

    // A guided trip is still the four guests it always was.
    const guided = new HeliDropSim(HELI_DROP_SEED);
    expect(guided.hd.tomasDay).toBe(false);
    expect(guided.hd.guests).toHaveLength(4);
  });

  it('his lines: off every lethal cliff, huck band and rock, downhill all the way to the copter, and a different one each lap', () => {
    withRegion(WILD_TERRAIN, () => {
      for (const { id, line } of TOMAS_LINES) {
        const length = polylineLength(line);
        let prev = pointAlong(line, 0);
        let height = wildElevation(prev.x, prev.y);
        let climbing = 0;
        let longest = 0;
        for (let a = 8; a <= length; a += 8) {
          const p = pointAlong(line, a);
          expect(!!(lethalCliffAt(p) || wentOver(prev, p)), `${id} at ${a}`).toBe(false);
          expect(crossedHuck(prev, p), `${id} at ${a}`).toBeNull();
          expect(clearAt(p, 3), `${id} at ${a}`).toBe(true);
          expect(terrainAt(p), `${id} at ${a}`).not.toBe('impassable');
          const h = wildElevation(p.x, p.y);
          climbing = h > height ? climbing + 8 : 0;
          longest = Math.max(longest, climbing);
          prev = p;
          height = h;
        }
        // A step or two of rise in a roll, never a climb.
        expect(longest, id).toBeLessThanOrEqual(60);
        expect(atCopter(line[line.length - 1]), id).toBe(true);
      }
    });
    for (const seed of [HELI_TOMAS_SEED, `${HELI_TOMAS_SEED}-2`, `${HELI_TOMAS_SEED}-4`]) {
      const laps = [1, 2, 3].map((lap) => tomasLineFor(seed, lap).id);
      expect(new Set(laps).size, seed).toBe(3);
    }
    // All seven are his: across a few days he rides every one.
    const seen = new Set<string>();
    for (let n = 0; n < 12; n++) for (const lap of [1, 2, 3]) seen.add(tomasLineFor(`${HELI_TOMAS_SEED}-${n}`, lap).id);
    expect(seen.size).toBe(TOMAS_LINES.length);
  });

  it('the rule: at the copter within ten seconds of him keeps up; ahead of him beats him', () => {
    expect(TOMAS.keepUp).toBe(10);
    const run = newTomasRun(1, TOMAS_LINES[0]);
    run.tomasAt = 100;
    run.leadAt = 100 + TOMAS.keepUp;
    expect(tomasVerdict(run)).toMatchObject({ gap: TOMAS.keepUp, keptUp: true });
    run.leadAt = 100 + TOMAS.keepUp + 0.05;
    expect(tomasVerdict(run)?.keptUp).toBe(false);
    run.leadAt = 97.5;
    expect(tomasVerdict(run)).toMatchObject({ gap: -2.5, keptUp: true });
    // Titan Mountain keeps its own five: seven seconds after him keeps up here, not there.
    expect(TITAN_DAY.keepUp).toBe(5);
    const titan = newTomasRun(1, TOMAS_LINES[0], TITAN_DAY.keepUp);
    titan.tomasAt = 100;
    titan.leadAt = 107;
    expect(tomasVerdict(titan)).toMatchObject({ gap: 7, keptUp: false, keepUp: 5 });
    run.leadAt = 107;
    expect(tomasVerdict(run)).toMatchObject({ gap: 7, keptUp: true, keepUp: 10 });
    expect(gapText(3.21)).toBe('3.2 s behind Tomas');
    expect(gapText(-1.5)).toBe('1.5 s ahead of Tomas');
    expect(gapText(0)).toBe('level with Tomas');
    // How far behind, on the way down: when he was where the Lead is now.
    const going = newTomasRun(1, TOMAS_LINES[0]);
    going.startedAt = 0;
    for (let t = 0; t <= 20; t++) recordProgress(going, t, t * 50);
    expect(secondsBehind(going, 500, 14)).toBeCloseTo(4, 5);
  });

  it('at the summit the line is his: he drops in first, and the panel is the gap to him, with no group orders', () => {
    const sim = toDescent();
    const hd = sim.hd;
    const run = hd.tomas!;
    expect(run).not.toBeNull();
    expect(hd.route).not.toBeNull();
    expect(run.startedAt).toBeNull();
    expect(run.keepUp).toBe(TOMAS.keepUp);
    expect(hd.guests[0].mode).toBe('held');
    stepFor(sim, TOMAS.dropIn + 1);
    expect(run.startedAt).not.toBeNull();
    expect(hd.guests[0].mode).toBe('riding');
    const panel = heliPanel(appFor(sim));
    expect(panel).toMatch(/heli__keepup/);
    expect(panel).toMatch(/Be at the copter within 10 s of Tomas/);
    expect(panel).toMatch(/he keeps moving fast/);
    expect(panel).not.toMatch(/he eases off for you/);
    expect(panel).not.toMatch(/data-cmd="order"/);
    // The minimap: no line drawn for him (he shows it by riding it), but how far he is.
    const view = { lead: sim.state.player.pos, leadFacing: sim.state.player.facing, moxie: sim.state.moxie.pos, moxieFacing: sim.state.moxie.facing, playing: 'lead' as const };
    const m = wildMinimapModel(hd, view, 1, 1.5);
    expect(m.route).toBeNull();
    expect(m.tomas?.distance).toBeGreaterThan(0);
    expect(wildMinimapText(m).join(' ')).toMatch(/^Tomas · \d+ m away/);
  });

  it('his jumps count once each, only after he has hit them, for the Lead or for Moxie: cheered, and he rides on fast', () => {
    const sim = toDescent();
    const hd = sim.hd;
    const s = sim.state;
    const run = hd.tomas!;
    // The Lead and Moxie stay at the top while he rides away and airs the first jump on his line (not a mogul,
    // which gets a nod rather than a call).
    const big = (j: { id: string }): boolean => !withRegion(WILD_TERRAIN, () => featureById(j.id))?.mogul;
    expect(stepFor(sim, 200, () => run.jumps.some(big))).toBe(true);
    const his = run.jumps.find(big)!;
    const c = s.control.moxie;
    c.lastLeap = 'not-one-of-his';
    sim.step(1 / 60);
    expect(run.matched).toHaveLength(0);
    expect(run.easeLeft).toBe(0);
    // The radio keeps its last 40 lines, so what was said since is told by id, not by place.
    const heard = s.radio.at(-1)?.id ?? -1;
    const since = (): typeof s.radio => s.radio.filter((m) => m.id > heard);
    c.lastLeap = his.id;
    sim.step(1 / 60);
    expect(run.matched).toEqual([expect.objectContaining({ id: his.id, by: 'moxie' })]);
    // Cheered on the radio, and no slowing: no easing off, no waiting, and he says he is riding fast.
    expect(since().some((m) => m.from === 'Tomas' && m.text.includes(his.name))).toBe(true);
    expect(since().some((m) => /ease|slow up|wait up/i.test(m.text))).toBe(false);
    expect(run.easeLeft).toBe(0);
    expect(run.waitLeft).toBe(0);
    expect(s.tomas.status).toMatch(/Riding fast/);
    c.lastLeap = his.id;
    sim.step(1 / 60);
    expect(run.matched).toHaveLength(1);
    // Every jump of his matched, one after another: still never an ease, and his pace is his own.
    for (const j of run.jumps) {
      c.lastLeap = j.id;
      sim.step(1 / 60);
      expect(run.easeLeft, j.name).toBe(0);
    }
    expect(run.matched.length).toBe(run.jumps.length);
  });

  it("replays a trick off his jumps, which are smaller than Titan's: riding after him with A at them, the hero camera comes up", () => {
    // The Lead after Tomas, A at every jump the HUD offers a trick off, pillows and all, as a player doing tricks does.
    const sim = toDescent();
    const hd = sim.hd;
    const s = sim.state;
    const line = TOMAS_LINES.find((l) => l.id === hd.tomas?.line)!.line;
    const end = polylineLength(line) - 160;
    const replays: string[] = [];
    let trickLandings = 0;
    let lastId = 0;
    for (let t = 0; t < 600 && hd.stage === 'descent'; t += 1 / 60) {
      if (hd.replay?.on) sim.skipReplay();
      const at = closestPointOnPolyline(s.player.pos, line).along;
      sim.setMoveInput(normalize(sub(at > end ? hd.heli.pos : pointAlong(line, at + 200), s.player.pos)));
      sim.setBrake((s.player.ride?.speed ?? 0) > 400 || dist(s.player.pos, hd.heli.pos) < 70);
      if (/^Jump \+ trick/.test(sim.rideAHint() ?? '') && (s.player.ride?.speed ?? 0) > 25) sim.requestRideA();
      const before = s.player.ride?.air ? 1 : 0;
      sim.step(1 / 60);
      if (before && !s.player.ride?.air && s.player.ride?.lastLanding === 'clean') trickLandings++;
      if (hd.replay && hd.replay.id !== lastId) {
        lastId = hd.replay.id;
        replays.push(hd.replay.what);
      }
    }
    expect(hd.stage).not.toBe('descent');
    expect(trickLandings).toBeGreaterThan(4);
    // At least one, a trick off one of the mountain's jumps or a big air, and Tomas saw it.
    expect(replays.length).toBeGreaterThan(0);
    expect(replays.some((w) => / off |Big air|Off /.test(w))).toBe(true);
    expect(hd.replays.landings).toBeGreaterThanOrEqual(replays.length);
    expect(hd.replays.dry).toBeLessThanOrEqual(REPLAY_RULES.hero.dry);
  });

  it('on the Wild Mountain too he slows only for the hero camera: a replayed landing eases him, an epic crash has him wait', () => {
    const sim = toDescent();
    const hd = sim.hd;
    const s = sim.state;
    const run = hd.tomas!;
    const line = TOMAS_LINES.find((l) => l.id === run.line)!.line;
    const cue = (out: object, was: object): void => (sim as unknown as { cueReplay(o: object, w: object): void }).cueReplay(out, was);
    expect(stepFor(sim, 200, () => run.jumps.length > 0)).toBe(true);
    expect(run.easeLeft).toBe(0);
    // A landing the hero camera replays: he saw it, and eases off for a while, then rides on at his pace.
    for (let i = 0; i < 40 && !hd.replay; i++) cue({ tumbled: false, landing: { quality: 'clean', feature: 'none', height: 20 }, trick: null }, { speed: 60, air: 1 });
    expect(hd.replay?.kind).toBe('jump');
    expect(run.easeLeft).toBeGreaterThan(0);
    expect(s.radio.some((m) => m.from === 'Tomas' && /saw that/.test(m.text))).toBe(true);
    expect(stepFor(sim, 5, () => !!hd.replay?.on)).toBe(true);
    expect(sim.skipReplay()).toBe(true);
    expect(s.tomas.status).toMatch(/Easing off for you/);
    expect(heliPanel(appFor(sim))).toMatch(/Tomas easing off for you/);
    expect(stepFor(sim, TOMAS.ease.seconds + 1, () => run.easeLeft === 0)).toBe(true);
    // An epic crash, replayed, with him ahead: he pulls up and waits while the Lead is down, and rides on once the
    // Lead is going again.
    expect(run.gapUnits).toBeGreaterThan(0);
    for (let i = 0; i < 40 && !hd.tumble; i++) cue({ tumbled: true, landing: null }, { speed: 130, air: 0 });
    expect(hd.replay?.kind).toBe('crash');
    expect(run.waitLeft).toBeGreaterThan(0);
    expect(s.radio.some((m) => m.from === 'Tomas' && /I’ll wait/.test(m.text))).toBe(true);
    let stoppedAt: number | null = null;
    let crept = 0;
    let resumed = false;
    let chip = false;
    for (let i = 0; i < 60 * 12 && !resumed; i++) {
      if (hd.replay?.on) sim.skipReplay();
      const ride = s.player.ride;
      const up = !hd.tumble && !!ride && ride.down <= 0;
      if (up) sim.setMoveInput(normalize(sub(pointAlong(line, closestPointOnPolyline(s.player.pos, line).along + 200), s.player.pos)));
      const from = { ...hd.guests[0].pos };
      sim.step(1 / 60);
      if (!up) {
        if (stoppedAt === null && hd.guests[0].speed < 1) stoppedAt = i / 60;
        else if (stoppedAt !== null) crept += dist(from, hd.guests[0].pos);
        expect(run.waitLeft, `waiting at ${(i / 60).toFixed(2)} s, the Lead still down`).toBeGreaterThan(0);
        if (stoppedAt !== null && !chip) {
          expect(s.tomas.status).toMatch(/Pulled up, waiting for you/);
          expect(heliPanel(appFor(sim))).toMatch(/Tomas waiting for you/);
          chip = true;
        }
      }
      resumed = run.waitLeft === 0;
    }
    expect(stoppedAt).not.toBeNull();
    expect(stoppedAt!).toBeLessThan(2);
    expect(crept).toBeLessThan(5);
    expect(chip).toBe(true);
    expect(resumed).toBe(true);
    expect((s.player.ride?.speed ?? 0)).toBeGreaterThanOrEqual(TOMAS.crashWait.moving);
    expect(s.radio.some((m) => m.from === 'Tomas' && /There you go/.test(m.text))).toBe(true);
    expect(stepFor(sim, 3, () => hd.guests[0].speed > 10)).toBe(true);
  }, 60_000);

  it('a cautious Lead who skips his jumps cannot keep up with him', () => {
    const sim = toDescent();
    chase(sim, 60, false);
    expect(sim.hd.stage).toBe('pickup');
    const v = sim.hd.current!.tomas!;
    expect(v.gap).toBeGreaterThan(TOMAS.keepUp);
    expect(v.keptUp).toBe(false);
    expect(tomasFell(sim)).toBe(0);
  }, 60_000);

  it('a Lead who tucks and lets it run past him beats him down, and the lap says so', () => {
    const sim = toDescent();
    chase(sim, 200, false);
    expect(sim.hd.stage).toBe('pickup');
    const v = sim.hd.current!.tomas!;
    expect(v.gap).toBeLessThan(0);
    expect(v.keptUp).toBe(true);
    boardAtValley(sim);
    expect(sim.hd.completion?.title).toBe('YOU BEAT TOMAS DOWN!');
    expect(heliPanel(appFor(sim))).toMatch(/ahead of him/);
  }, 60_000);

  it('on the way down Moxie sticks close to the Lead, and trees squirrels by the line when she can, as many as ten: they count toward her fifteen, and the riding never waits', () => {
    const sim = toDescent();
    const hd = sim.hd;
    const s = sim.state;
    const hunt = hd.hunt!;
    const pad = LANDING_ZONES['valley-lz'].pos;
    const line = TOMAS_LINES.find((l) => l.id === hd.tomas?.line)!.line;
    // A few in the timber close by his line, as well as those round the pickup; none told yet, nothing treed.
    expect(hunt.briefAt).toBeNull();
    expect(hunt.treed).toBe(0);
    const byLine = hunt.squirrels.filter((q) => dist(q.home, pad) > 1100);
    expect(byLine.length).toBeGreaterThanOrEqual(10);
    for (const q of byLine) expect(closestPointOnPolyline(q.home, line).distance).toBeLessThanOrEqual(TOMAS_HUNT.lineReach);
    // The HUD on the way: Moxie's count, no clock yet; the Lead's minimap says she is on the way.
    const app = appFor(sim);
    expect(statusBar(app)).toContain(`Moxie on the way</span><b id="hunt-clock">0/${G}</b>`);
    const view = () => ({ lead: s.player.pos, leadFacing: s.player.facing, moxie: s.moxie.pos, moxieFacing: s.moxie.facing, playing: 'lead' as const });
    expect(wildMinimapText(wildMinimapModel(hd, view(), 1, 1.5)).join(' · ')).toContain(`On the way · treed 0/${G}`);
    // The Lead after Tomas, flat out; Moxie on her own, watched all the way down.
    let farthest = 0;
    let chasing = 0;
    let treedBy = 0;
    let pastTen = 0;
    const told: string[] = [];
    const end = polylineLength(line) - 160;
    for (let t = 0; t < 600 && hd.stage === 'descent'; t += 1 / 60) {
      const at = closestPointOnPolyline(s.player.pos, line).along;
      sim.setMoveInput(normalize(sub(at > end ? hd.heli.pos : pointAlong(line, at + 200), s.player.pos)));
      sim.setBrake((s.player.ride?.speed ?? 0) > 200 || dist(s.player.pos, hd.heli.pos) < 70);
      sim.step(1 / 60);
      for (const e of sim.drainEvents()) if (e.kind === 'toast') told.push(e.text);
      if (hd.stage !== 'descent' || !hd.tomas?.startedAt) continue;
      farthest = Math.max(farthest, dist(s.moxie.pos, s.player.pos));
      if (hunt.chase) chasing += 1 / 60;
      // Ten treed, she goes after no more on her own: the rest are for the pickup.
      if (hunt.treed >= TOMAS_HUNT.onTheWay && hunt.chase && !hunt.chase.sent) pastTen += 1 / 60;
      if (hunt.treed > treedBy) {
        treedBy = hunt.treed;
        // Only ever one close by the Lead: never one she would have to cross the mountain for.
        const up = hunt.squirrels.filter((q) => q.mode === 'treed').map((q) => dist(q.tree?.pos ?? q.pos, s.player.pos));
        expect(Math.min(...up)).toBeLessThan(TOMAS_HUNT.leash * 1.6);
      }
    }
    sim.setMoveInput({ x: 0, y: 0 });
    sim.setBrake(false);
    expect(hd.stage).toBe('pickup');
    // She treed most of ten on the way, each told as it went up, never more than ten, and never strayed far from the
    // Lead's side. At ten the Lead calls her to heel.
    expect(hunt.treed).toBeGreaterThanOrEqual(7);
    expect(hunt.treed).toBeLessThanOrEqual(TOMAS_HUNT.onTheWay);
    expect(pastTen).toBe(0);
    if (hunt.treed === TOMAS_HUNT.onTheWay) {
      expect(s.radio.some((m) => m.from === 'Lead' && m.text.includes(`That’s ${TOMAS_HUNT.onTheWay} on the way down, Moxie! Heel now: the other ${G - TOMAS_HUNT.onTheWay} are at the pickup.`))).toBe(true);
    }
    expect(told.some((t) => new RegExp(`^Moxie treed a (white|gray|brown) squirrel · 1 of ${G}$`).test(t))).toBe(true);
    expect(farthest).toBeLessThan(TOMAS_HUNT.leash * 1.5);
    expect(chasing).toBeGreaterThan(0);
    expect(chasing).toBeLessThan(60);
    // The riding never waited on her: the Lead flat out behind Tomas is at the copter with him.
    const v = tomasVerdict(hd.tomas!)!;
    expect(v.keptUp, `${v.gap} s`).toBe(true);
    expect(v.gap).toBeLessThan(TOMAS.keepUp / 2);
  });

  it('at the foot Moxie has a job: the player is handed her, seen from behind, and told it; fifteen up trees round the pad, and the copter waits on them', () => {
    const sim = toDescent();
    const hd = sim.hd;
    const s = sim.state;
    // Planted at the drop-in: most of them round the pickup, the fifteenth nearest not far off.
    const hunt = hd.hunt!;
    expect(hunt.gate).toBe(true);
    expect(hunt.goal).toBe(TOMAS_HUNT.goal);
    const pad = LANDING_ZONES['valley-lz'].pos;
    const out = hunt.squirrels.map((q) => dist(q.pos, pad)).sort((a, b) => a - b);
    expect(out.filter((d) => d < 1100).length).toBeGreaterThanOrEqual(30);
    expect(out[TOMAS_HUNT.goal - 1]).toBeLessThan(850);
    chase(sim, 200, false);
    expect(hd.stage).toBe('pickup');
    expect(hd.hunt).toBe(hunt);
    const early = hunt.treed;
    // The Lead pulls up; once stopped, the player is Moxie, behind her, and the Lead and Kai say what the job is.
    expect(stepFor(sim, 20, () => hunt.briefAt !== null)).toBe(true);
    expect(s.control.owner).toBe('moxie');
    expect(s.control.camera).toBe('follow');
    expect(s.radio.some((m) => m.from === 'Lead' && m.text.includes(`${G} squirrels up trees`))).toBe(true);
    // What she treed on the way down counts, and the Lead and the card both say so.
    if (early) {
      expect(s.radio.some((m) => m.from === 'Lead' && m.text.includes(`${early} on the way down, ${G - early} to go`))).toBe(true);
      expect(footBriefCard(appFor(sim))).toContain(`(${early} treed on the way down: ${G - early} to go)`);
    }
    expect(s.radio.some((m) => m.from === 'Kai' && m.text.includes(`not lifting till Moxie has her ${G}`))).toBe(true);
    // The card in the middle of the screen: the job and the three ways to hunt, for a few seconds.
    const app = appFor(sim);
    const card = footBriefCard(app);
    expect(card).toContain(`MOXIE’S JOB · ${G} SQUIRRELS`);
    for (const way of ['Behind her', 'From above (2-D)', 'Her eyes']) expect(card).toContain(way);
    expect(card).toMatch(/follow her nose to the ones under the snow/);
    // Her camera key on whatever is in the player's hands: V on a keyboard (C turns her camera), the right stick on a pad.
    expect(card).toMatch(/From above \(2-D\):<\/b> V: every squirrel/);
    expect(footBriefCard({ ...app, controllerActive: true } as App)).toMatch(/click the right stick: every squirrel/);
    const panel = heliPanel(app);
    // The panel has her count; the job too, once the card in the middle of the screen has gone.
    expect(panel).toMatch(new RegExp(`Treed <b data-hunt-treed>\\d+</b> of ${G}`));
    expect(panel).not.toContain('data-foot-brief');
    // Her minimap: the count and the time she has taken, and no rocks to flag.
    const view = { lead: s.player.pos, leadFacing: s.player.facing, moxie: s.moxie.pos, moxieFacing: s.moxie.facing, playing: 'moxie' as const };
    const map = wildMinimapText(wildMinimapModel(hd, view, 1, 1.5)).join(' · ');
    expect(map).toMatch(new RegExp(`\\d+:\\d\\d · treed \\d+/${G} · Lead`));
    expect(map).not.toMatch(/flags/);
    // Kai waits: no boarding, for her or for the Lead, until she has them; the Lead can be played meanwhile and send her.
    expect(sim.checkBoardPickup()).toBe(`Kai lifts off once Moxie has treed ${G}: ${G - hunt.treed} more to go`);
    expect(sim.boardPickup().ok).toBe(false);
    expect(sim.characterSwitchBlock()).toBeNull();
    stepFor(sim, TOMAS_HUNT.brief + 1);
    expect(footBriefCard(app)).toBe('');
    // Then the job in a line in the panel, short enough to stay clear of her card under it.
    expect(heliPanel(app)).toContain(`data-foot-brief><b>Moxie’s job:</b> ${G} up trees for the next ride. V: behind her, from above (2-D), her eyes.`);
    treeGoal(sim);
    expect(s.radio.some((m) => m.from === 'Lead' && m.text.includes(`That’s ${G}, Moxie! Good dog. Back to the copter`))).toBe(true);
    // Played, she boards them by running to the door.
    const m = s.moxie;
    const ran = stepFor(sim, 120, () => {
      sim.setDogInput({ ...normalize(sub(hd.heli.pos, m.pos)), sprint: true });
      return hd.stage === 'complete';
    });
    sim.setDogInput({ x: 0, y: 0 });
    expect(ran).toBe(true);
    // The lap's verdict is the one shown, with her fifteen beside it.
    const run = hd.runs[0];
    expect(hd.completion?.title).toBe('YOU BEAT TOMAS DOWN!');
    expect(run.foot?.treed).toBeGreaterThanOrEqual(G);
    expect(run.hunt).toBeUndefined();
    expect(runFacts(run)).toMatch(/Moxie at the pickup<\/dt><dd><b>\d+<\/b> treed in \d+:\d\d/);
    expect(stepFor(sim, 120, () => sim.checkContinue() === null)).toBe(true);
    expectOk(sim.continueFromCompletion(), 'on from the lap');
    expect(hd.hunt).toBeNull();
  }, 120_000);

  it('three laps on his tail, hitting his jumps after him: he never slows for them, the Lead keeps up, and the day is laps kept up', () => {
    const sim = toDescent();
    const hd = sim.hd;
    const lines: string[] = [];
    for (let lap = 1; lap <= TOMAS.laps; lap++) {
      if (lap > 1) expect(stepFor(sim, 500, () => hd.stage === 'descent')).toBe(true);
      const run = hd.tomas!;
      expect(run.lap).toBe(lap);
      lines.push(run.line);
      // On his tail at his own pace (he no longer eases off for a jump matched, so a Lead held to 90 drops back),
      // never past him, and A at his jumps.
      chase(sim, 140, true, true);
      expect(hd.stage, `lap ${lap}`).toBe('pickup');
      const v = hd.current!.tomas!;
      expect(v.gap, `lap ${lap}`).toBeGreaterThanOrEqual(0);
      // He airs his line and the Lead, after him, hits some of the same.
      expect(v.jumps, `lap ${lap}`).toBeGreaterThanOrEqual(5);
      expect(v.matched, `lap ${lap}`).toBeGreaterThanOrEqual(3);
      expect(v.keptUp).toBe(v.gap <= TOMAS.keepUp);
      boardAtValley(sim);
      expect(hd.completion?.title).toBe(v.gap < 0 ? 'YOU BEAT TOMAS DOWN!' : v.keptUp ? 'YOU KEPT UP WITH TOMAS!' : `TOMAS BY ${v.gap.toFixed(1)} SECONDS`);
      expect(stepFor(sim, 60, () => sim.continueFromCompletion().ok)).toBe(true);
      if (lap < TOMAS.laps) {
        expect(hd.stage).toBe('bonus-offer');
        expect(heliPanel(appFor(sim))).toMatch(/ONE MORE LAP WITH TOMAS\?/);
        expectOk(sim.acceptBonus(), `lap ${lap + 1}`);
      }
    }
    // A different way down every lap, and he never fell.
    expect(new Set(lines).size).toBe(TOMAS.laps);
    expect(tomasFell(sim)).toBe(0);
    // On his tail and hitting his jumps, the Lead keeps up.
    const kept = hd.runs.filter((r) => r.tomas?.keptUp).length;
    expect(kept).toBe(TOMAS.laps);
    expect(hd.bonusReason).toMatch(/last of 3 laps/);
    expect(stepFor(sim, 900, () => hd.stage === 'results')).toBe(true);
    expect(hd.results?.title).toBe('KEEP UP WITH TOMAS — THE DAY');
    expect(hd.results?.outcome).toMatch(new RegExp(`Kept up with Tomas on ${kept} of 3 laps`));
    const debrief = heliDebrief(appFor(sim));
    expect(debrief).toMatch(/Laps kept up/);
    expect(debrief).toMatch(/Lap 3 · /);
    expect(debrief).not.toMatch(/Leadership/);
  }, 240_000);

  it('played as Moxie for all three laps, the AI Lead chases him down to the copter close behind him and keeps up every lap', () => {
    const sim = toDescent(`${HELI_TOMAS_SEED}-3`);
    const hd = sim.hd;
    expectOk(sim.switchCharacter(), 'play as Moxie');
    expect(sim.state.control.owner).toBe('moxie');
    const stamina = sim.state.moxie.stamina;
    for (let lap = 1; lap <= TOMAS.laps; lap++) {
      if (lap > 1) expect(stepFor(sim, 500, () => hd.stage === 'descent'), `lap ${lap}`).toBe(true);
      expect(hd.tomas?.lap).toBe(lap);
      // The AI Lead rides the whole lap: count each time it goes down.
      let falls = 0;
      let down = false;
      for (let i = 0; i < 60 * 600 && hd.stage === 'descent'; i++) {
        sim.step(1 / 60);
        const ride = sim.state.player.ride;
        const now = !!hd.tumble || (!!ride && ride.down > 0);
        if (now && !down) falls++;
        down = now;
      }
      expect(hd.stage, `lap ${lap}`).toBe('pickup');
      const v = hd.current!.tomas!;
      expect(v).toBeDefined();
      // Close behind him, not beside him or past him, and inside the window: it keeps up, on its feet all the way.
      expect(v.gap, `lap ${lap}`).toBeGreaterThan(0);
      expect(v.gap, `lap ${lap}`).toBeLessThanOrEqual(TOMAS.keepUp);
      expect(v.keptUp, `lap ${lap}`).toBe(true);
      expect(falls, `lap ${lap}`).toBe(0);
      expect(v.matched, `lap ${lap}`).toBeGreaterThan(0);
      expect(atCopter(sim.state.player.pos)).toBe(true);
      expect(sim.state.moxie.stamina).toBeGreaterThan(0);
      // Still Moxie, the lap can be ended from here: the Lead's last steps to the door are not hers to walk, so the
      // Lead where the riding stopped them is at the aircraft, and boarding is offered once it is down and waiting.
      expect(sim.state.control.owner).toBe('moxie');
      // Her fifteen at the foot first: until then Kai waits.
      expect(sim.checkBoardPickup()).toContain(`Moxie has treed ${G}`);
      treeGoal(sim);
      expect(stepFor(sim, 120, () => sim.checkBoardPickup() === null)).toBe(true);
      expect(heliPanel(appFor(sim))).not.toContain('Walk to the helicopter');
      expectOk(sim.boardPickup(), `board for the flight, played as Moxie, lap ${lap}`);
      expect(hd.stage).toBe('complete');
      expect(hd.completion?.title).toBe('YOU KEPT UP WITH TOMAS!');
      // Everyone gets aboard from there, Moxie too, and the day goes on to the next lap or home.
      expect(stepFor(sim, 120, () => sim.checkContinue() === null)).toBe(true);
      expect(hd.moxieAboard && hd.leadAboard).toBe(true);
      expectOk(sim.continueFromCompletion(), `on from lap ${lap}`);
      if (lap < TOMAS.laps) expectOk(sim.acceptBonus(), `lap ${lap + 1}`);
    }
    expect(stamina).toBeGreaterThan(0);
    expect(tomasFell(sim)).toBe(0);
    expect(hd.runs.filter((r) => r.tomas?.keptUp)).toHaveLength(TOMAS.laps);
  }, 300_000);
});
