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
  TOMAS, TOMAS_LINES, atCopter, gapText, newTomasRun, recordProgress, secondsBehind, tomasLineFor, tomasVerdict,
} from '../src/sim/heli-tomas';
import { featureAhead, featureById } from '../src/sim/natural-features';
import { clearAt, terrainAt } from '../src/sim/obstacles';
import { headingVec } from '../src/sim/riding';
import { withRegion } from '../src/sim/region';
import { HELI_DROP_SEED, HELI_TOMAS_SEED, SCENARIOS, isTomasDay, scenarioKind } from '../src/sim/scenario';
import { TITAN_DAY } from '../src/sim/titan-day';
import { crossedHuck, lethalCliffAt, wentOver } from '../src/sim/wild-hazards';
import { WILD_TERRAIN, wildElevation } from '../src/sim/wild-mountain';
import { heliDebrief, heliPanel } from '../src/ui/heli-panels';
import { wildMinimapModel, wildMinimapText } from '../src/ui/wild-minimap';
import { expectOk, stepFor, walkTo } from './heli-drive';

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

function boardAtValley(sim: HeliDropSim): void {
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
