// TITAN MOUNTAIN — AN EXTREME DAY WITH TOMAS: the dawn flight out, a pad picked off the board, the chase after Tomas
// to the snowcat at the foot while Moxie trees her count, the snowcat up the road to the lodge, and a second, faster
// run off the lodge or the top again. Everything here is played through the sim, as a player plays it.
import { describe, expect, it } from 'vitest';
import { closestPointOnPolyline, dist, normalize, pointAlong, polylineLength, sub } from '../src/sim/geometry';
import { HELI, HeliDropSim, overTrees, trickSpeed } from '../src/sim/heli-drop';
import { featureAhead, featureById, jumpKey } from '../src/sim/natural-features';
import { withRegion } from '../src/sim/region';
import { headingVec, type RideState } from '../src/sim/riding';
import { HELI_TITAN_SEED, SCENARIOS, isTitanDay, scenarioKind } from '../src/sim/scenario';
import { TITAN_BOARD, TITAN_DAY, TITAN_DROP_PADS, TITAN_LUNCH, TITAN_REVEAL, plowedShare, titanOrbit, titanPadStatus, titanRun, titanSays, titanSky } from '../src/sim/titan-day';
import { TITAN_APRES } from '../src/sim/titan-mountain';
import {
  TITAN_CAT, TITAN_CREEK, TITAN_FINISH, TITAN_LINES, TITAN_PADS, TITAN_SPINE_TOES, TITAN_TERRAIN, TITAN_TOP_PADS, hasWell, inCreekWater, titanLinesFrom, titanScenery,
  titanTreeline,
  type TitanPadId,
} from '../src/sim/titan-mountain';
import { AIRCRAFT_CABIN } from '../src/game/chase/aircraft';
import { BOARD_STEP, boardStepAt, craftLocal } from '../src/game/chase/titan-shot';
import { DT, expectOk, stepFor } from './heli-drive';
import { heliShotOf } from '../src/app/camera';
import { FUEL } from '../src/sim/heli-drop-plan';
import { TOMAS } from '../src/sim/heli-tomas';
import type { App } from '../src/app/app';
import { party } from '../src/ui/panels';
import { titanChase } from '../src/ui/titan-panel';
import { walkWatcher } from './titan-walks';

const BERM = 'titan-road-berm';

/** From the resort pad at first light to the pad board in the hover over the face. */
function toBoard(): HeliDropSim {
  const sim = new HeliDropSim(HELI_TITAN_SEED);
  expect(stepFor(sim, 300, () => !!sim.hd.titan?.board)).toBe(true);
  return sim;
}

/**
 * A pad off the board, and down to it: the descent begins with Tomas's line under it, once the reveal on a top pad
 * (the camera's look round at the face) has played.
 */
function dropAt(sim: HeliDropSim, pad: TitanPadId, line?: string): void {
  expectOk(sim.chooseTitanPad(pad, line), `pad ${pad}${line ? `, ${line}` : ''}`);
  expect(stepFor(sim, 200, () => sim.hd.stage === 'descent' && !sim.hd.titan?.scene)).toBe(true);
}

interface ChaseLog {
  /** Each lip of the berm Tomas left the snow from with a trick under way, and how he came down from it. */
  tomasBermTricks: number;
  tomasBermLandings: string[];
  /** How far Moxie, on her own, was from the Lead, once a second. */
  moxieGaps: number[];
  /** Each lip of the berm Moxie, following, leapt off. */
  moxieBermLeaps: string[];
  /** Each toe of the spines Tomas or the Lead left the snow from: how fast, and how they came down from it. */
  spineAirs: { who: 'tomas' | 'lead'; id: string; speed: number; landing: string | null }[];
  /** Whether the HUD offered the trick off the spines. */
  spineHint: boolean;
  /** Each WHAAHOOO! from Tomas: what he was in the air off when he shouted it, and the trick he had going. */
  whoops: { feature: string | null; trick: string | null }[];
  /**
   * Tomas down his line until he is at the foot: how often he swung from one side of it to the other, how far off it
   * he ever was in the timber, every jump he left the snow from (the moguls aside), and how often he went down.
   */
  tomasSwings: number;
  tomasOffInTrees: number;
  tomasJumps: string[];
  tomasFalls: number;
  /** How often the Lead went down. */
  leadFalls: number;
}

/** Tomas's own ride, read the way the picture reads him: in the air, and what he is doing there. */
const tomasRide = (sim: HeliDropSim): RideState | null => (sim as unknown as { riders: { ride: RideState | null }[] }).riders[0]?.ride ?? null;
/** Moxie's leap or dive under way, following the Lead down, the way the picture draws her. */
const moxieMove = (sim: HeliDropSim): { kind: string; feature?: string | null } | null => (sim as unknown as { dogMove: { kind: string; feature?: string | null } | null }).dogMove;

/**
 * The Lead after Tomas as a player at sixty frames a second: the stick down his line, the brake above `cap`, and,
 * when `pop`, A as the HUD offers a trick off one of his jumps or the road's berm (and, with `spines`, off any toe of
 * the spines, his or not). Following, the Lead sits on his tail.
 */
function chase(sim: HeliDropSim, { pop = false, follow = false, cap = 200, spines = false } = {}): ChaseLog {
  const s = sim.state;
  const hd = sim.hd;
  const line = TITAN_LINES.find((l) => l.id === hd.titan?.line)!.line;
  const end = polylineLength(line) - 160;
  const log: ChaseLog = {
    tomasBermTricks: 0, tomasBermLandings: [], moxieGaps: [], moxieBermLeaps: [], spineAirs: [], spineHint: false,
    whoops: [], tomasSwings: 0, tomasOffInTrees: 0, tomasJumps: [], tomasFalls: 0, leadFalls: 0,
  };
  const offSpine: Record<'tomas' | 'lead', ChaseLog['spineAirs'][number] | null> = { tomas: null, lead: null };
  let inAir: string | null = null;
  let tricked = false;
  let second = 0;
  let lastSaid = s.radio[s.radio.length - 1];
  let side = 0;
  let down = { tomas: false, lead: false };
  let tomasUp = false;
  for (let t = 0; t < 900 && hd.stage === 'descent'; t += 1 / 60) {
    const at = closestPointOnPolyline(s.player.pos, line).along;
    const to = at > end ? TITAN_FINISH.pos : pointAlong(line, at + 200);
    const his = closestPointOnPolyline(hd.guests[0].pos, line).along;
    const onHisTail = follow && hd.tomas?.tomasAt === null && at > his - 40;
    const limit = onHisTail ? Math.min(cap, Math.max(20, hd.guests[0].speed - 5)) : cap;
    const braking = (s.player.ride?.speed ?? 0) > limit || dist(s.player.pos, TITAN_FINISH.pos) < 60;
    sim.setMoveInput(normalize(sub(to, s.player.pos)), { carve: null, tuck: braking ? 0 : 1 } as never);
    sim.setBrake(braking);
    const ride = s.player.ride;
    const ahead = pop && ride && !ride.air ? withRegion(TITAN_TERRAIN, () => featureAhead(ride.pos, headingVec(ride), Math.max(40, ride.speed * 1.6))) : null;
    // His jumps, and the berm off the road wherever it is crossed: the trick the player is there for.
    const worth = !!ahead && (jumpKey(ahead) === BERM || !!hd.tomas?.jumps.some((j) => j.id === jumpKey(ahead)) || (spines && !!ahead.group?.startsWith('titan-spines-')));
    if (/^Jump \+ trick: the spines/.test(sim.rideAHint() ?? '')) log.spineHint = true;
    if (worth && /^Jump \+ trick/.test(sim.rideAHint() ?? '') && (ride?.speed ?? 0) > 25) sim.requestRideA();
    sim.step(1 / 60);
    for (const [who, r] of [['tomas', tomasRide(sim)], ['lead', s.player.ride]] as const) {
      const was = offSpine[who];
      if (r?.air && !was && r.air.feature?.startsWith('titan-spine-')) {
        offSpine[who] = { who, id: r.air.feature, speed: r.speed, landing: null };
      } else if (was && !r?.air) {
        was.landing = r?.lastLanding ?? null;
        log.spineAirs.push(was);
        offSpine[who] = null;
      }
    }
    const his_ = tomasRide(sim);
    const f = his_?.air?.feature ? withRegion(TITAN_TERRAIN, () => featureById(his_.air!.feature)) : null;
    if (f && jumpKey(f) === BERM) {
      inAir = f.id;
      if (his_?.trick) tricked = true;
    } else if (inAir && !his_?.air) {
      if (tricked) log.tomasBermTricks++;
      log.tomasBermLandings.push(hd.guests[0].mode);
      inAir = null;
      tricked = false;
    }
    const said = s.radio[s.radio.length - 1];
    if (said !== lastSaid) {
      lastSaid = said;
      if (said?.from === 'Tomas' && said.text === TITAN_DAY.whoop) log.whoops.push({ feature: his_?.air?.feature ?? null, trick: his_?.trick?.id ?? null });
    }
    const g = hd.guests[0];
    if (hd.tomas?.tomasAt === null) {
      const c = closestPointOnPolyline(g.pos, line);
      const a = pointAlong(line, c.along - 10);
      const b = pointAlong(line, c.along + 10);
      const cross = (b.x - a.x) * (g.pos.y - c.point.y) - (b.y - a.y) * (g.pos.x - c.point.x);
      if (c.distance > 2 && Math.sign(cross) !== side) {
        if (side !== 0) log.tomasSwings++;
        side = Math.sign(cross);
      }
      if (g.pos.y > titanTreeline(g.pos.x) + 200 && g.pos.y < 13000) log.tomasOffInTrees = Math.max(log.tomasOffInTrees, c.distance);
      const up = !!his_?.air;
      if (up && !tomasUp && his_?.air?.feature) {
        const jf = withRegion(TITAN_TERRAIN, () => featureById(his_.air!.feature));
        if (jf && !jf.mogul) log.tomasJumps.push(jf.group?.startsWith('titan-kickers-') ? jf.id : jumpKey(jf));
      }
      tomasUp = up;
    }
    const nowDown = { tomas: (his_?.down ?? 0) > 0, lead: (s.player.ride?.down ?? 0) > 0 };
    if (nowDown.tomas && !down.tomas) log.tomasFalls++;
    if (nowDown.lead && !down.lead) log.leadFalls++;
    down = nowDown;
    const leap = moxieMove(sim);
    if (leap?.kind === 'leap' && leap.feature?.startsWith(`${BERM}-`) && !log.moxieBermLeaps.includes(leap.feature)) log.moxieBermLeaps.push(leap.feature);
    if (t >= second) {
      second += 1;
      if (s.control.owner === 'lead' && !hd.moxieAboard) log.moxieGaps.push(dist(s.moxie.pos, s.player.pos));
    }
  }
  sim.setMoveInput({ x: 0, y: 0 });
  sim.setBrake(false);
  return log;
}

/** Moxie played, after the nearest squirrel not yet treed, until the run is done. */
function huntAsMoxie(sim: HeliDropSim, seconds = 700): void {
  const hd = sim.hd;
  const m = sim.state.moxie;
  for (let i = 0; i < 60 * seconds && hd.stage !== 'complete'; i++) {
    if (sim.state.control.owner === 'moxie' && hd.hunt) {
      const q = hd.hunt.squirrels.filter((x) => x.mode !== 'treed').sort((a, b) => dist(a.pos, m.pos) - dist(b.pos, m.pos))[0];
      const want = q && !hd.hunt.over && hd.hunt.treed < (hd.hunt.goal ?? 0);
      sim.setDogInput(want ? { ...normalize(sub(q.pos, m.pos)), sprint: true } : { x: 0, y: 0 });
    }
    sim.step(1 / 60);
  }
  sim.setDogInput({ x: 0, y: 0 });
}

const fell = (sim: HeliDropSim, who: string): number => sim.state.radio.filter((m) => m.from === who && /eat it|down!/i.test(m.text)).length;

describe('Titan Mountain: the day', () => {
  it('is on the scenario list as a heli-drop, and opens at first light on the pad, loading up with Tomas and Moxie', () => {
    const card = SCENARIOS.find((c) => c.seed === HELI_TITAN_SEED)!;
    expect(card).toBeDefined();
    expect(card.kind).toBe('heli-drop');
    expect(card.label).toBe('Titan Mountain');
    expect(card.blurb).toMatch(/30 squirrels in 10 minutes/);
    expect(card.blurb).toMatch(/35 in 8/);
    expect(isTitanDay(HELI_TITAN_SEED)).toBe(true);
    expect(scenarioKind(HELI_TITAN_SEED)).toBe('heli-drop');
    const sim = new HeliDropSim(HELI_TITAN_SEED);
    sim.step(0.1);
    const hd = sim.hd;
    expect(hd.titan).toBeTruthy();
    // The opening is the boarding on the resort pad now; the dawn flight follows it (see "the boarding" below).
    expect(hd.titan?.scene?.id).toBe('board');
    expect(hd.hour).toBeGreaterThanOrEqual(TITAN_DAY.dawn - 0.01);
    expect(hd.hour).toBeLessThan(TITAN_DAY.dawn + 0.1);
    expect(hd.guests.map((g) => g.name)).toEqual(['Tomas']);
    expect(hd.stage).toBe('flight-out');
    expect(sim.state.player.mode).not.toBe('ski');
  });

  it('the boarding: the gear into the basket, Tomas, Moxie and the Lead in at the door in turn, belts on, then the flight with Tomas on the headset', () => {
    const sim = new HeliDropSim(HELI_TITAN_SEED);
    const hd = sim.hd;
    const s = sim.state;
    const order: string[] = [];
    const cues: string[] = [];
    let moxieFastest = 0;
    for (let i = 0; i < 60 * (TITAN_BOARD.length + 2) && hd.titan?.scene?.id === 'board'; i++) {
      const was = { tomas: hd.guests[0].mode === 'seated', moxie: hd.moxieAboard, lead: hd.leadAboard };
      const from = { ...s.moxie.pos };
      sim.step(1 / 60);
      if (!was.moxie && !hd.moxieAboard) moxieFastest = Math.max(moxieFastest, dist(from, s.moxie.pos) * 60);
      if (!was.tomas && hd.guests[0].mode === 'seated') order.push('tomas');
      if (!was.moxie && hd.moxieAboard) order.push('moxie');
      if (!was.lead && hd.leadAboard) order.push('lead');
      for (const e of sim.drainEvents()) if (e.kind === 'titan') cues.push(e.cue);
      // The basket is loaded before anyone climbs in; the door is shut on all three, belted.
      if (hd.guests[0].mode === 'seated') expect(hd.heli.basket).toBe(2);
    }
    expect(order).toEqual(['tomas', 'moxie', 'lead']);
    expect(cues.filter((c) => c === 'buckle')).toHaveLength(3);
    expect(hd.heli.belted).toEqual({ tomas: true, moxie: true, lead: true });
    expect(hd.heli.doorOpen).toBe(false);
    // Moxie walks in at the Lead's heel: she is never pulled across the pad.
    expect(moxieFastest).toBeLessThan(80);
    expect(hd.titan?.scene?.id).toBe('dawn');
    // In the air, over the headsets: Tomas's challenge to the Lead, his order to Moxie, and the day's two missions.
    expect(stepFor(sim, 30, () => (hd.titan?.scene?.t ?? 0) > 18)).toBe(true);
    const lines = sim.titanSceneLines();
    const tomas = lines.filter((l) => l.speaker === 'Tomas' && l.radio).map((l) => l.text).join(' ');
    expect(titanSays(tomas, false)).toMatch(/Try to keep up with me today, Old Man!!/);
    expect(titanSays(tomas, true)).toMatch(/Try to keep up with me today, Old Timer!!/);
    expect(tomas).toMatch(/Moxie.*bottom.*SQUIRRELS!/);
    const brief = lines.filter((l) => l.brief).map((l) => l.text).join(' ');
    expect(brief).toMatch(/Tomas/);
    expect(brief).toMatch(/30 squirrels/);
    for (const e of sim.drainEvents()) if (e.kind === 'titan') cues.push(e.cue);
    expect(cues).toContain('intercom');
  });

  it('the boarding: nobody walks through the basket or the skis in it, and each goes in at the door over the skid', () => {
    const sim = new HeliDropSim(HELI_TITAN_SEED);
    const hd = sim.hd;
    const s = sim.state;
    const C = AIRCRAFT_CABIN;
    // Into the aircraft's own axes and units, as the picture has them: x to the nose, y to its left (the door's side).
    const local = (p: { x: number; y: number }) => craftLocal({ ...hd.heli.pos, heading: hd.heli.heading }, p.x, p.y);
    // The basket's frame, and the skis and the board in it with their tips out past its front (chase/aircraft.ts).
    const K = C.basket;
    const boxes = [
      { x0: K.x0, x1: K.x1, y0: K.y - K.half, y1: K.y + K.half },
      { x0: K.gear.x0, x1: K.gear.x1, y0: K.y - K.gear.wide, y1: K.y + K.gear.wide },
    ];
    const inBasket = (p: { x: number; y: number }, r: number) =>
      boxes.some((b) => Math.hypot(Math.max(b.x0 - p.x, 0, p.x - b.x1), Math.max(b.y0 - p.y, 0, p.y - b.y1)) < r);
    const crossed = { tomas: [] as number[], lead: [] as number[] };
    let steps = 0;
    for (let i = 0; i < 60 * TITAN_BOARD.length && hd.titan?.scene?.id === 'board'; i++) {
      sim.step(1 / 60);
      const tomas = hd.guests[0];
      // Carrying their gear to the basket they stand beside it, not in it; nor on the way round to the door.
      if (tomas.mode !== 'seated') {
        const at = local(tomas.pos);
        expect(inBasket(at, 3.5), `Tomas at ${JSON.stringify(at)}`).toBe(false);
        if (Math.abs(at.y - 17) < 1.5) crossed.tomas.push(at.x);
        steps += boardStepAt(at.x, at.y) > 10 ? 1 : 0;
      }
      if (!hd.leadAboard) {
        const at = local(s.player.pos);
        expect(inBasket(at, 3.5), `the Lead at ${JSON.stringify(at)}`).toBe(false);
        if (Math.abs(at.y - 17) < 1.5) crossed.lead.push(at.x);
      }
      if (!hd.moxieAboard) expect(inBasket(local(s.moxie.pos), 3.5)).toBe(false);
    }
    // Over the skid in the doorway, and up the step into the cabin.
    for (const xs of [crossed.tomas, crossed.lead]) {
      expect(xs.length).toBeGreaterThan(0);
      for (const x of xs) expect(x).toBeGreaterThan(BOARD_STEP.door[0] - BOARD_STEP.reach);
    }
    expect(steps).toBeGreaterThan(0);
    expect(boardStepAt(4, 40)).toBe(0);
    expect(boardStepAt(4, 17)).toBeCloseTo(BOARD_STEP.skidTop, 6);
    expect(boardStepAt(4, 13)).toBeCloseTo(BOARD_STEP.floor, 6);
    expect(boardStepAt(-30, 13)).toBe(0);
  });

  it('from the pad board to the pad picked, the camera goes round the aircraft all the way in, and not before or after', () => {
    const sim = toBoard();
    const hd = sim.hd;
    // Not while the board is up, nor through the boarding or the dawn flight before it.
    expect(titanOrbit(hd)).toBe(false);
    expectOk(sim.chooseTitanPad('west-shoulder-lz'), 'pad');
    let flying = 0;
    let landed = false;
    expect(stepFor(sim, 200, () => {
      if (hd.stage === 'flight-out' && hd.heli.phase !== 'landed') {
        flying += 1;
        expect(titanOrbit(hd)).toBe(true);
      }
      if (hd.heli.phase === 'landed' || hd.stage !== 'flight-out') {
        landed = true;
        expect(titanOrbit(hd)).toBe(false);
      }
      return hd.stage === 'descent';
    })).toBe(true);
    // All the way in, a good few seconds of it, and off once the aircraft is down.
    expect(flying * DT).toBeGreaterThan(4);
    expect(landed).toBe(true);
    expect(titanOrbit(hd)).toBe(false);
    // Nowhere else: the Wild Mountain's flights keep their own shots.
    expect(titanOrbit({ region: 'wild', stage: 'flight-out', heli: { phase: 'cruise' }, titan: null })).toBe(false);
  });

  it('from the pad board Kai is down on the pad picked inside half a minute: a brisk run in over the timber, then down onto it, with no lurch or stop on the way', () => {
    // Each pad that is open off the board, the lodge pad among them. Stepped as the game is, a frame at a time.
    const step = 1 / 60;
    let flown = 0;
    for (const pad of [...TITAN_DROP_PADS, 'lodge-lz' as const]) {
      const sim = toBoard();
      const h = sim.hd.heli;
      if (sim.checkTitanPad(pad)) continue;
      expectOk(sim.chooseTitanPad(pad), pad);
      flown += 1;
      const at = sim.hd.titan!.pad!;
      const padAt = TITAN_PADS[at].pos;
      let t = 0;
      let fastest = 0;
      let lurch = 0;
      let stalled = 0;
      let lowest = Infinity;
      let was = h.speed;
      let underway = false;
      while (h.phase !== 'landed' && t < 60) {
        sim.step(step);
        t += step;
        fastest = Math.max(fastest, h.speed);
        // No faster a change of speed than it can make, save the last of it at the touchdown.
        if ((h.phase as string) !== 'landed') lurch = Math.max(lurch, Math.abs(h.speed - was) / step);
        was = h.speed;
        if (h.speed > 40) underway = true;
        // Once on its way, never held up over the country, nor low over the trees, until it settles into the pad's clearing.
        const out = dist(h.pos, padAt);
        if (underway && out > TITAN_DAY.padRun.short && h.speed < 5) stalled += 1;
        if (out > TITAN_DAY.padRun.short) lowest = Math.min(lowest, h.agl - overTrees('titan', h.pos));
      }
      expect(h.phase, pad).toBe('landed');
      expect(h.at, pad).toBe(pad);
      // Down in well under half a minute (it had been 49 to 84 s at the last of a landing's crawl the whole way).
      expect(t, pad).toBeLessThan(25);
      expect(fastest, pad).toBeGreaterThanOrEqual(HELI.approach);
      expect(fastest, pad).toBeLessThanOrEqual(HELI.cruise);
      expect(lurch, pad).toBeLessThanOrEqual(HELI.accel * 1.01);
      expect(stalled, pad).toBe(0);
      expect(lowest, pad).toBeGreaterThan(0);
    }
    expect(flown).toBeGreaterThanOrEqual(4);
  });

  it('getting out at the pad is watched on the aircraft’s own shot, until all are clear of it and the run is on', () => {
    const sim = toBoard();
    const hd = sim.hd;
    expectOk(sim.chooseTitanPad('west-shoulder-lz'), 'pad');
    const seen: string[] = [];
    let outAboard = 0;
    expect(stepFor(sim, 200, () => {
      const stage = heliShotOf(hd);
      if (seen[seen.length - 1] !== stage) seen.push(stage);
      // The Lead out of the door and walking clear of it, and still the aircraft's shot.
      if (hd.stage === 'drop' && !hd.leadAboard && stage === 'aboard') outAboard += 1;
      return hd.stage === 'descent';
    })).toBe(true);
    expect(seen).toEqual(['aboard', 'snow']);
    expect(outAboard).toBeGreaterThan(0);
  });

  it('on a top pad the group stands a moment while the camera looks round at the face, then the run is on; Skip cuts it short', () => {
    for (const skip of [false, true]) {
      const sim = toBoard();
      const hd = sim.hd;
      const s = sim.state;
      expectOk(sim.chooseTitanPad('glacier-col-lz'), 'pad');
      expect(stepFor(sim, 200, () => hd.stage === 'descent')).toBe(true);
      expect(hd.titan?.scene?.id).toBe('reveal');
      expect(hd.hunt).toBeNull();
      const at = { ...s.player.pos };
      if (skip) expectOk(sim.skipTitanScene(), 'skip the reveal');
      else {
        sim.setMoveInput({ x: 0, y: 1 });
        stepFor(sim, TITAN_REVEAL.length - 0.5, () => false);
        // Held where they got out, whatever the stick says, for the look round.
        expect(dist(s.player.pos, at)).toBeLessThan(1);
        sim.setMoveInput({ x: 0, y: 0 });
      }
      expect(stepFor(sim, 2, () => !hd.titan?.scene && !!hd.hunt)).toBe(true);
      // The run's clocks start with the run, not with the drop.
      expect(hd.hunt!.seconds).toBeLessThan(3);
      expect(sim.state.radio.some((m) => m.from === 'Tomas' && /Three, two, one/.test(m.text))).toBe(true);
    }
  });

  it('skipping the opening goes straight to the pad board, everyone belted in; skipping the dawn flight alone does too', () => {
    const sim = new HeliDropSim(HELI_TITAN_SEED);
    sim.step(0.1);
    expect(sim.hd.titan?.scene?.id).toBe('board');
    expectOk(sim.skipTitanScene(), 'skip the boarding');
    expect(sim.hd.heli.belted).toEqual({ tomas: true, moxie: true, lead: true });
    expect(sim.hd.heli.basket).toBe(2);
    expect(stepFor(sim, 30, () => !!sim.hd.titan?.board)).toBe(true);
    const later = new HeliDropSim(HELI_TITAN_SEED);
    expect(stepFor(later, 30, () => later.hd.titan?.scene?.id === 'dawn')).toBe(true);
    expectOk(later.skipTitanScene(), 'skip the dawn');
    expect(stepFor(later, 30, () => !!later.hd.titan?.board)).toBe(true);
  });

  it('lets the Lead pick any open pad on the board, each with a line of Tomas’s under it', () => {
    const sim = toBoard();
    const t = sim.hd.titan!;
    expect(TITAN_DROP_PADS).toEqual(expect.arrayContaining(['titan-summit-lz', 'west-shoulder-lz', 'glacier-col-lz', 'hanging-shelf-lz', 'lodge-lz']));
    const open = TITAN_DROP_PADS.filter((id) => sim.checkTitanPad(id) === null);
    expect(open.length).toBeGreaterThanOrEqual(3);
    for (const id of TITAN_DROP_PADS) if (!open.includes(id)) expect(t.pads[id]).toBeTruthy();
    expect(sim.checkTitanPad('titan-base-lz')).toBe('Not a pad to drop from');
    // Two of Tomas's lines under every pad: the Lead picks which, and not one from another pad.
    for (const id of TITAN_DROP_PADS) expect(titanLinesFrom(id).length, id).toBe(2);
    expect(sim.checkTitanPad('glacier-col-lz', 'west-outer')).toMatch(/Not one of Tomas’s lines/);
    expect(sim.chooseTitanPad('glacier-col-lz', 'west-outer').ok).toBe(false);
    expect(t.pad).toBeNull();
    dropAt(sim, 'glacier-col-lz');
    // None picked: his first from there on the first run.
    expect(t.line).toBe('col-keyhole');
    expect(t.lineName).toBe('The Keyhole');
    expect(dist(sim.state.player.pos, TITAN_PADS['glacier-col-lz'].pos)).toBeLessThan(200);
    expect(sim.hd.hunt?.goal).toBe(30);
    expect(sim.hd.hunt?.limit).toBe(600);
  });

  it('has the snowcat idling in the yard at the foot from the start of the run', () => {
    const sim = toBoard();
    dropAt(sim, 'hanging-shelf-lz');
    const cat = sim.state.cat;
    expect(dist(cat.pos, TITAN_CAT.waits)).toBeLessThan(1);
    expect(cat.state).toBe('waiting');
    expect(cat.status).toMatch(/yard at the foot of Titan/);
  });

  it('plants most of Moxie’s count low on the line, so a fast Lead up top costs her nothing', () => {
    const sim = toBoard();
    dropAt(sim, 'west-shoulder-lz');
    const line = TITAN_LINES.find((l) => l.id === sim.hd.titan?.line)!.line;
    const length = polylineLength(line);
    const timber = sim.hd.hunt!.squirrels.filter((q) => !q.field);
    const low = timber.filter((q) => closestPointOnPolyline(q.home, line).along > length - TITAN_DAY.footReach).length;
    const perUnitLow = low / TITAN_DAY.footReach;
    const perUnitHigh = (timber.length - low) / (length - TITAN_DAY.footReach);
    expect(low).toBeGreaterThanOrEqual(Math.round(30 * TITAN_DAY.foot * 0.8));
    expect(perUnitLow).toBeGreaterThan(perUnitHigh * 2);
  });

  it('Down the West Face Flutes, Tomas and the Lead pop off the spines as they carve, and land every one', () => {
    const sim = toBoard();
    dropAt(sim, 'west-shoulder-lz');
    expect(sim.hd.titan?.line).toBe('west-flutes');
    const log = chase(sim, { pop: true, follow: true });
    const his = log.spineAirs.filter((a) => a.who === 'tomas');
    const lead = log.spineAirs.filter((a) => a.who === 'lead');
    expect(new Set(his.map((a) => a.id)).size).toBeGreaterThanOrEqual(3);
    expect(new Set(lead.map((a) => a.id)).size).toBeGreaterThanOrEqual(3);
    for (const a of log.spineAirs) expect(a.landing, `${a.who} off ${a.id}`).not.toBe('fall');
    expect(fell(sim, 'Tomas')).toBe(0);
    expect(log.spineHint).toBe(true);
    // All the toes down a line are one jump of his, matched once.
    const run = sim.hd.tomas!;
    const key = 'titan-spines-west-flutes';
    expect(run.jumps.filter((j) => j.id === key)).toHaveLength(1);
    expect(run.jumps.find((j) => j.id === key)?.name).toBe('the spines');
    expect(run.matched.some((m) => m.id === key && m.by === 'lead')).toBe(true);
    const tricks = sim.hd.freeride.leadership.tricks.filter((k) => k.feature === 'the spines');
    expect(tricks.length).toBeGreaterThanOrEqual(2);
    for (const k of tricks) expect(k.landing).not.toBe('fall');
    stepFor(sim, 120, () => sim.hd.tomas?.result != null);
    expect(sim.hd.tomas?.result?.keptUp).toBe(true);
    // A whole run down the Flutes: near five seconds alone, more with the rest of the suite. Every test here that
    // rides a run down a line has the same limit.
  }, 30_000);

  it('A at a toe of the spines is not braked for: on Titan the Lead goes into it as fast as they ride the landing away', () => {
    // The speed checked to for a trick counts what a Titan landing takes (TITAN_DAY.absorb), and is never slower.
    withRegion(TITAN_TERRAIN, () => {
      let faster = 0;
      for (const f of TITAN_SPINE_TOES) {
        const plain = trickSpeed(f, 185) ?? 0;
        const titan = trickSpeed(f, 185, TITAN_DAY.absorb) ?? 0;
        expect(titan, f.id).toBeGreaterThanOrEqual(plain);
        if (titan > plain) faster++;
      }
      expect(faster).toBeGreaterThan(0);
    });
    // Played: A at every toe down the Flutes, flat out, and each one is taken at speed and landed.
    const sim = toBoard();
    dropAt(sim, 'west-shoulder-lz');
    const log = chase(sim, { pop: true, spines: true });
    const lead = log.spineAirs.filter((a) => a.who === 'lead');
    expect(lead.length).toBeGreaterThanOrEqual(4);
    for (const a of lead) expect(a.speed, a.id).toBeGreaterThan(90);
    const tricks = sim.hd.freeride.leadership.tricks.filter((k) => k.feature === 'the spines');
    expect(tricks.length).toBe(lead.length);
    for (const k of tricks) expect(k.landing).not.toBe('fall');
  }, 30_000);

  it('with no trick at all, the Lead flat out still rides away from every toe, on the Flutes and the Keyhole', () => {
    for (const pad of ['west-shoulder-lz', 'glacier-col-lz'] as const) {
      const sim = toBoard();
      dropAt(sim, pad);
      const log = chase(sim);
      const lead = log.spineAirs.filter((a) => a.who === 'lead');
      expect(lead.length, pad).toBeGreaterThanOrEqual(3);
      expect(Math.max(...lead.map((a) => a.speed)), pad).toBeGreaterThan(170);
      for (const a of lead) expect(a.landing, `${pad} ${a.id}`).not.toBe('fall');
      expect(sim.hd.freeride.leadership.tricks.filter((k) => k.feature === 'the spines')).toEqual([]);
    }
    // Two whole flights and drops, now with the boarding and the reveal on each: more than the default five seconds.
  }, 30_000);

  it('Tomas sends the cat road’s berm on the Keyhole with a trick and lands it; the Lead matching it counts', () => {
    const sim = toBoard();
    dropAt(sim, 'glacier-col-lz');
    const log = chase(sim, { pop: true, follow: true });
    const run = sim.hd.tomas!;
    expect(run.jumps.map((j) => j.name)).toContain('Cat Road Berm');
    expect(run.jumps.filter((j) => j.id === BERM).length).toBe(1);
    expect(log.tomasBermLandings.length).toBeGreaterThan(0);
    expect(log.tomasBermTricks).toBeGreaterThan(0);
    expect(fell(sim, 'Tomas')).toBe(0);
    expect(run.matched.some((m) => m.id === BERM && m.by === 'lead')).toBe(true);
    const offBerm = sim.hd.freeride.leadership.tricks.filter((k) => k.feature === 'Cat Road Berm');
    expect(offBerm.length).toBeGreaterThan(0);
    for (const k of offBerm) expect(k.landing).not.toBe('fall');
    expect(sim.state.radio.some((m) => m.from === 'Tomas' && /Cat Road Berm/.test(m.text))).toBe(true);
    stepFor(sim, 120, () => sim.hd.tomas?.result != null);
    expect(sim.hd.tomas?.result?.keptUp).toBe(true);
  }, 30_000);

  it('out of the lodge, the Cathedral goes off the berm first, back down into the trees', () => {
    const sim = toBoard();
    dropAt(sim, 'lodge-lz');
    expect(sim.hd.titan?.line).toBe('lodge-cathedral');
    const log = chase(sim, { pop: true, follow: true });
    const run = sim.hd.tomas!;
    expect(run.jumps[0]?.id).toBe(BERM);
    expect(log.tomasBermTricks).toBeGreaterThan(0);
    expect(run.matched.some((m) => m.id === BERM && m.by === 'lead')).toBe(true);
    expect(sim.hd.freeride.leadership.tricks.some((k) => k.feature === 'Cat Road Berm' && k.landing !== 'fall')).toBe(true);
    expect(fell(sim, 'Tomas')).toBe(0);
  }, 30_000);

  it('Moxie at the Lead’s heel leaps the berm too, and comes down on the fill below it, not a dive into it', () => {
    const sim = toBoard();
    dropAt(sim, 'lodge-lz');
    // No squirrel about to send her off at a sprint: at heel, at the Lead's pace, across the road.
    sim.hd.hunt!.squirrels = [];
    const log = chase(sim, { follow: true });
    expect(log.moxieBermLeaps.length).toBeGreaterThan(0);
  });

  it('played as Moxie, the AI Lead follows Tomas off the berm with a trick of its own', () => {
    const sim = toBoard();
    dropAt(sim, 'lodge-lz');
    expectOk(sim.switchCharacter(), 'Moxie');
    expect(stepFor(sim, 120, () => sim.hd.tomas?.matched.some((m) => m.id === BERM) ?? false)).toBe(true);
    expect(sim.hd.tomas?.matched.find((m) => m.id === BERM)?.by).toBe('lead');
    stepFor(sim, 5);
    expect(sim.hd.freeride.leadership.tricks.some((k) => k.feature === 'Cat Road Berm' && k.landing !== 'fall')).toBe(true);
  });

  it('keeps Moxie, on her own, hunting close round the Lead all the way down', () => {
    const sim = toBoard();
    dropAt(sim, 'hanging-shelf-lz');
    const log = chase(sim, {});
    expect(log.moxieGaps.length).toBeGreaterThan(30);
    const sorted = [...log.moxieGaps].sort((a, b) => a - b);
    expect(sorted[Math.floor(sorted.length / 2)]).toBeLessThan(TITAN_DAY.leash);
  }, 30_000);

  it('hands the player Moxie at the snowcat when her count is still to make, and prompts the switch when time runs short', () => {
    const sim = toBoard();
    dropAt(sim, 'glacier-col-lz');
    // With little of her time left, a played Lead is told to go and be her.
    const hunt = sim.hd.hunt!;
    const seconds = hunt.seconds;
    hunt.seconds = (hunt.limit ?? 0) - (TITAN_DAY.hurry - 10);
    sim.step(1 / 60);
    expect(sim.hd.titan?.prompt).toMatch(/switch to Moxie/);
    hunt.seconds = seconds;
    sim.step(1 / 60);
    expect(sim.hd.titan?.prompt).toBeNull();
    chase(sim, {});
    expect(sim.hd.stage).toBe('pickup');
    expect(stepFor(sim, 20, () => sim.state.control.owner === 'moxie')).toBe(true);
    expect(sim.hd.titan?.handed).toBe(true);
    expect(sim.state.radio.some((m) => m.from === 'Lead' && /Your turn, Moxie/.test(m.text))).toBe(true);
  }, 30_000);

  for (const second of ['ski', 'fly'] as const) {
    it(`the whole day: both missions, the snowcat up the road plowing, then ${second === 'ski' ? 'ski off the lodge' : 'fly to the top again'}, a faster Tomas, and home`, () => {
      const sim = toBoard();
      const hd = sim.hd;
      const s = sim.state;
      dropAt(sim, 'glacier-col-lz');
      chase(sim, {});
      huntAsMoxie(sim);
      expect(hd.stage).toBe('complete');
      expect(hd.titan?.last?.done).toBe(true);
      expect(hd.titan?.last?.treed).toBe(30);
      // Moxie runs back to the Lead before anyone goes anywhere.
      expect(stepFor(sim, 60, () => sim.checkContinue() === null)).toBe(true);
      // Then they wait at the foot for the player's choice, however long it takes: nobody climbs into the copter on
      // the pad beside them until the copter is chosen.
      const lead = { ...s.player.pos };
      for (let i = 0; i < 60 * 30; i++) {
        sim.step(1 / 60);
        expect(hd.leadAboard || hd.moxieAboard || hd.guests[0].mode === 'seated' || hd.guests[0].mode === 'boarding', `aboard at ${(i / 60).toFixed(1)} s`).toBe(false);
      }
      expect(dist(s.player.pos, lead)).toBeLessThan(1);
      expect(hd.stage).toBe('complete');
      if (second === 'ski') expectOk(sim.continueFromCompletion(), 'into the snowcat');
      else expectOk(sim.titanOnward('cat'), 'into the snowcat');
      // The Lead at the sticks, Tomas and Moxie in the back; Kai flies up alone to meet it.
      expect(hd.stage).toBe('cat-up');
      expect(s.control.owner).toBe('lead');
      expect(s.player.mode).toBe('snowcat');
      expect(s.moxie.aboard).toBe(true);
      expect(hd.leadAboard).toBe(false);
      expect(hd.moxieAboard).toBe(false);
      expect(hd.heli.seats.every((x) => x === null)).toBe(true);
      expect(s.tomas.status).toBe('In the back of the snowcat');
      expect(hd.heli.dest).toBe('Lodge Helipad');
      // Driving by hand, blade down, plows the road; blade up just drives it. The Lead and the two in the back go
      // with the snowcat, not with Kai.
      const from = { ...s.cat.pos };
      for (let i = 0; i < 600; i++) {
        sim.setSnowcatInput({ throttle: 1, brake: 0, steer: 0 });
        sim.step(1 / 60);
      }
      expect(dist(s.cat.pos, from)).toBeGreaterThan(60);
      expect(dist(s.player.pos, s.cat.pos)).toBeLessThan(1);
      expect(dist(s.moxie.pos, s.cat.pos)).toBeLessThan(1);
      expect(dist(hd.guests[0].pos, s.cat.pos)).toBeLessThan(1);
      expect(hd.heli.phase).not.toBe('parked');
      expect(s.cat.status).toMatch(/Plowing the road, blade down/);
      expect(plowedShare(hd.titan!.cat!)).toBeGreaterThan(0);
      expectOk(sim.toggleCatBlade(), 'blade up');
      sim.step(1 / 60);
      expect(s.cat.status).toMatch(/blade up/);
      expectOk(sim.toggleCatBlade(), 'blade down');
      expectOk(sim.skipTitanDrive(), 'skip the drive');
      expect(hd.stage).toBe('lodge');
      expect(dist(s.cat.pos, TITAN_CAT.park)).toBeLessThanOrEqual(TITAN_CAT.reach);
      expect(s.cat.state).toBe('parked');
      expect(s.tomas.status).toBe('At Titan Lodge');
      expect(plowedShare(hd.titan!.cat!)).toBeGreaterThan(0.8);
      if (second === 'ski') {
        // A break first: lunch on the Après patio, the two of them at the table and Moxie at their feet, then out.
        expect(stepFor(sim, 30, () => sim.checkTitanLunch() === null)).toBe(true);
        sim.drainEvents();
        expectOk(sim.lunchAtApres(), 'lunch at the Après');
        expect(hd.titan?.scene?.id).toBe('lunch');
        expect(dist(s.player.pos, TITAN_APRES.seats.lead)).toBeLessThan(1);
        expect(dist(hd.guests[0].pos, TITAN_APRES.seats.tomas)).toBeLessThan(1);
        expect(dist(s.moxie.pos, TITAN_APRES.table)).toBeLessThan(20);
        expect(sim.drainEvents().some((e) => e.kind === 'titan' && e.cue === 'cheers')).toBe(true);
        expect(sim.checkTitanLodge('ski')).not.toBeNull();
        expect(stepFor(sim, TITAN_LUNCH.length + 2, () => !hd.titan?.scene)).toBe(true);
        expect(hd.stage).toBe('lodge');
        expect(dist(s.player.pos, TITAN_APRES.steps)).toBeLessThan(60);
        expect(sim.checkTitanLunch()).toMatch(/eaten/);
      } else expect(stepFor(sim, 30, () => sim.checkTitanLunch() === null)).toBe(true);
      expect(stepFor(sim, 120, () => sim.checkTitanLodge(second) === null)).toBe(true);
      if (second === 'ski') {
        expectOk(sim.skiFromLodge(), 'ski off the lodge');
        expect(stepFor(sim, 30, () => hd.stage === 'descent')).toBe(true);
        expect(hd.titan?.pad).toBe('lodge-lz');
        expect(hd.titan?.line).toBe('lodge-creek');
      } else {
        expectOk(sim.flyFromLodge(), 'fly to the top');
        // Round the aircraft on the lodge pad to the door, not through the basket, the hull or a skid.
        const walks = walkWatcher(sim);
        expect(stepFor(sim, 200, () => {
          walks.look();
          return !!hd.titan?.board;
        })).toBe(true);
        expect(walks.seen).toBeGreaterThan(50);
        expect(walks.problems).toEqual([]);
        // None picked: on the second run, his second line from the Summit, the Transept.
        dropAt(sim, 'titan-summit-lz');
      }
      expect(hd.titan?.run).toBe(2);
      expect(hd.hunt?.goal).toBe(35);
      expect(hd.hunt?.limit).toBe(480);
      const run2 = chase(sim, {});
      // From the top again, down the Summit's spines and off them with the shout too, then the Transept's own way.
      // Off the lodge, no spines.
      if (second === 'fly') {
        expect(hd.titan?.line).toBe('summit-east');
        expect(run2.whoops.length).toBe(1);
        expect(run2.whoops[0].feature).toMatch(/^titan-spine-/);
        expect(run2.tomasFalls).toBe(0);
      } else expect(run2.whoops.length).toBe(0);
      huntAsMoxie(sim);
      expect(hd.stage).toBe('complete');
      expect(hd.titan?.last?.run).toBe(2);
      expect(hd.titan?.last?.treed).toBe(35);
      expect(stepFor(sim, 60, () => sim.checkContinue() === null)).toBe(true);
      // Both missions done twice: the Summit is offered for a third run, but two lifts have left Kai short of the fuel
      // for it and home, and he radios the Lead so: home, or the snowcat up to the lodge while he refuels.
      expect(s.radio.some((m) => m.from === 'Kai' && /low on fuel/.test(m.text) && /snowcat/.test(m.text))).toBe(true);
      expectOk(sim.continueFromCompletion(), 'on from the foot');
      expect(hd.stage).toBe('bonus-offer');
      expect(sim.checkBonus()).toMatch(/fuel/);
      expect(sim.checkTitanOnward('cat')).toBeNull();
      expectOk(sim.declineBonus(), 'home');
      expect(stepFor(sim, 400, () => hd.stage === 'results')).toBe(true);
      expect(hd.results?.title).toMatch(/TITAN MOUNTAIN/);
      expect(hd.results?.outcome).toMatch(/Run 1 from Glacier Col/);
      expect(hd.results?.outcome).toMatch(/Run 2 from/);
      expect(hd.results?.outcome).toMatch(/snowcat plowed/);
    }, 120_000);
  }

  it('at the foot, Moxie runs back to the Lead down the mountain (never dragged), then the copter to the top or the snowcat is the player’s', () => {
    const sim = toBoard();
    const hd = sim.hd;
    const s = sim.state;
    dropAt(sim, 'glacier-col-lz');
    chase(sim, {});
    huntAsMoxie(sim);
    expect(hd.stage).toBe('complete');
    expect(hd.titan?.last?.done).toBe(true);
    expect(s.control.owner).toBe('lead');
    // Moxie is somewhere up the mountain where she was played: she comes in at a run, and nothing moves till she does.
    const regrouping = !!hd.titan?.regroup;
    if (regrouping) {
      expect(sim.checkContinue()).toMatch(/running back/);
      expect(sim.checkTitanOnward('fly')).toMatch(/running back/);
    }
    let fastest = 0;
    let still = 0;
    for (let i = 0; i < 60 * 90 && hd.titan?.regroup; i++) {
      const from = { ...s.moxie.pos };
      sim.step(1 / 60);
      const v = dist(from, s.moxie.pos) * 60;
      fastest = Math.max(fastest, v);
      if (hd.titan?.regroup && v < 1) still++;
    }
    expect(hd.titan?.regroup).toBe(false);
    expect(fastest).toBeLessThanOrEqual(TITAN_DAY.runBack + 1);
    expect(still).toBeLessThan(30);
    expect(dist(s.moxie.pos, s.player.pos)).toBeLessThanOrEqual(TITAN_DAY.regroup);
    expect(sim.checkTitanOnward('cat')).toBeNull();
    expect(stepFor(sim, 30, () => sim.checkTitanOnward('fly') === null)).toBe(true);
    // The copter: everyone skates over to Kai together, Moxie at her run, and up over the face for run two.
    expectOk(sim.titanOnward('fly'), 'the copter to the top');
    let moxieFastest = 0;
    let boarded = -1;
    // Round the aircraft to the door, not through the basket, the hull or a skid.
    const walks = walkWatcher(sim);
    for (let i = 0; i < 60 * 40 && boarded < 0; i++) {
      const from = { ...s.moxie.pos };
      sim.step(1 / 60);
      walks.look();
      if (!hd.moxieAboard) moxieFastest = Math.max(moxieFastest, dist(from, s.moxie.pos) * 60);
      if (hd.leadAboard && hd.moxieAboard && hd.guests[0].mode === 'seated') boarded = i / 60;
    }
    expect(boarded).toBeGreaterThan(0);
    expect(boarded).toBeLessThan(20);
    expect(moxieFastest).toBeLessThanOrEqual(TITAN_DAY.boardRun + 1);
    expect(walks.seen).toBeGreaterThan(100);
    expect(walks.problems).toEqual([]);
    expect(stepFor(sim, 200, () => !!hd.titan?.board)).toBe(true);
    expect(hd.titan?.run).toBe(2);
    expect(hd.decisions.some((d) => d.choice === 'Copter to the top')).toBe(true);
    dropAt(sim, 'west-shoulder-lz');
    expect(hd.hunt?.goal).toBe(35);
  }, 120_000);

  it('Tomas slows only for the hero camera: a matched jump is cheered not eased, a replayed landing eases him, an epic crash has him wait', () => {
    const sim = toBoard();
    const hd = sim.hd;
    const s = sim.state;
    dropAt(sim, 'glacier-col-lz');
    const run = hd.tomas!;
    // Titan's own window, not Keep Up with Tomas's ten.
    expect(run.keepUp).toBe(TITAN_DAY.keepUp);
    expect(run.keepUp).toBe(5);
    const line = TITAN_LINES.find((l) => l.id === hd.titan?.line)!.line;
    const cue = (out: object, was: object): void => (sim as unknown as { cueReplay(o: object, w: object): void }).cueReplay(out, was);
    // The Lead stays at the top while he rides away and airs the first thing on his line.
    expect(stepFor(sim, 200, () => run.jumps.length > 0)).toBe(true);
    // One of his matched: counted and cheered, and he rides on at his pace.
    s.control.moxie.lastLeap = run.jumps[0].id;
    sim.step(1 / 60);
    expect(run.matched).toHaveLength(1);
    expect(run.easeLeft).toBe(0);
    expect(s.tomas.status).toMatch(/Riding fast/);
    // A landing the hero camera replays: he saw it, and eases off.
    for (let i = 0; i < 40 && !hd.replay; i++) cue({ tumbled: false, landing: { quality: 'clean', feature: 'none', height: 20 }, trick: null }, { speed: 60, air: 1 });
    expect(hd.replay?.kind).toBe('jump');
    expect(run.easeLeft).toBeGreaterThan(0);
    expect(s.radio.some((m) => m.from === 'Tomas' && /saw that/.test(m.text))).toBe(true);
    expect(stepFor(sim, 5, () => !!hd.replay?.on)).toBe(true);
    expect(sim.skipReplay()).toBe(true);
    expect(stepFor(sim, 10, () => run.easeLeft === 0)).toBe(true);
    // An epic crash, replayed: he pulls up and waits while the Lead is down, and rides on once they are going again.
    for (let i = 0; i < 40 && !hd.tumble; i++) cue({ tumbled: true, landing: null }, { speed: 130, air: 0 });
    expect(hd.replay?.kind).toBe('crash');
    expect(run.waitLeft).toBeGreaterThan(0);
    expect(s.radio.some((m) => m.from === 'Tomas' && /I’ll wait/.test(m.text))).toBe(true);
    let stoppedAt: number | null = null;
    let crept = 0;
    let resumed = false;
    for (let i = 0; i < 60 * 12 && !resumed; i++) {
      if (hd.replay?.on) sim.skipReplay();
      const ride = s.player.ride;
      const up = !hd.tumble && !!ride && ride.down <= 0;
      if (up) sim.setMoveInput(normalize(sub(pointAlong(line, closestPointOnPolyline(s.player.pos, line).along + 200), s.player.pos)), { carve: null, tuck: 1 } as never);
      const from = { ...hd.guests[0].pos };
      sim.step(1 / 60);
      if (!up) {
        if (stoppedAt === null && hd.guests[0].speed < 1) stoppedAt = i / 60;
        else if (stoppedAt !== null) crept += dist(from, hd.guests[0].pos);
        expect(run.waitLeft, `waiting at ${(i / 60).toFixed(2)} s, the Lead still down`).toBeGreaterThan(0);
      }
      resumed = run.waitLeft === 0;
    }
    expect(stoppedAt).not.toBeNull();
    expect(stoppedAt!).toBeLessThan(2);
    expect(crept).toBeLessThan(5);
    expect(resumed).toBe(true);
    expect((s.player.ride?.speed ?? 0)).toBeGreaterThanOrEqual(TOMAS.crashWait.moving);
    expect(s.radio.some((m) => m.from === 'Tomas' && /There you go/.test(m.text))).toBe(true);
    expect(stepFor(sim, 3, () => hd.guests[0].speed > 10)).toBe(true);
  }, 60_000);

  it('makes Tomas faster on the second run, and Moxie’s count bigger in less time', () => {
    const [one, two] = [titanRun(1), titanRun(2)];
    expect(one).toMatchObject({ goal: 30, seconds: 600 });
    expect(two).toMatchObject({ goal: 35, seconds: 480 });
    expect(two.pace).toBeGreaterThan(one.pace);
    expect(two.tuck).toBeGreaterThanOrEqual(one.tuck);
  });

  it('offers another try at a failed first run only while there is fuel for it and the flight home', () => {
    const sim = toBoard();
    const hd = sim.hd;
    dropAt(sim, 'glacier-col-lz');
    // Moxie played and left standing: the AI Lead chases and Moxie's count is not made.
    expectOk(sim.switchCharacter(), 'Moxie');
    expect(stepFor(sim, 900, () => hd.stage === 'complete')).toBe(true);
    expect(hd.titan?.last?.done).toBe(false);
    expect(stepFor(sim, 120, () => sim.checkContinue() === null)).toBe(true);
    expectOk(sim.continueFromCompletion(), 'continue');
    expect(hd.stage).toBe('bonus-offer');
    expect(sim.checkBonus()).toBeNull();
    expectOk(sim.acceptBonus(), 'try again');
    expect(stepFor(sim, 200, () => !!hd.titan?.board)).toBe(true);
    expect(hd.titan?.attempt).toBe(2);
    expect(hd.titan?.run).toBe(1);
    // Out of fuel for another try: only the flight home is offered.
    hd.heli.fuel = TITAN_DAY.fuel.retry + TITAN_DAY.fuel.home - 1;
    dropAt(sim, 'west-shoulder-lz');
    expectOk(sim.switchCharacter(), 'Moxie again');
    expect(stepFor(sim, 900, () => hd.stage === 'complete')).toBe(true);
    expect(stepFor(sim, 120, () => sim.checkContinue() === null)).toBe(true);
    expectOk(sim.continueFromCompletion(), 'continue 2');
    expect(hd.stage).toBe('bonus-offer');
    expect(sim.checkBonus()).toMatch(/fuel/);
    expectOk(sim.declineBonus(), 'home');
    expect(stepFor(sim, 400, () => hd.stage === 'results')).toBe(true);
  }, 120_000);

  it('after a first run short of both, the snowcat is the player’s too: nobody boards at the foot, up to the lodge, and another try from there', () => {
    const sim = toBoard();
    const hd = sim.hd;
    const s = sim.state;
    dropAt(sim, 'glacier-col-lz');
    expectOk(sim.switchCharacter(), 'Moxie');
    expect(stepFor(sim, 900, () => hd.stage === 'complete')).toBe(true);
    expect(hd.titan?.last?.done).toBe(false);
    expect(stepFor(sim, 120, () => sim.checkTitanOnward('cat') === null)).toBe(true);
    // All three ways on are offered: the snowcat, another go by copter (there is the fuel for it), and home.
    expect(stepFor(sim, 30, () => sim.checkTitanOnward('fly') === null)).toBe(true);
    expect(sim.checkTitanOnward('home')).toBeNull();
    expect(s.radio.some((m) => m.from === 'Tomas' && /snowcat/.test(m.text))).toBe(true);
    expect(s.radio.some((m) => m.from === 'Kai' && /low on fuel/.test(m.text))).toBe(false);
    // The game chooses nothing: they wait at the foot, out of the aircraft, for as long as it takes.
    for (let i = 0; i < 60 * 20; i++) {
      sim.step(1 / 60);
      expect(hd.leadAboard || hd.moxieAboard || hd.guests[0].mode === 'seated' || hd.guests[0].mode === 'boarding', `aboard at ${(i / 60).toFixed(1)} s`).toBe(false);
    }
    expect(hd.stage).toBe('complete');
    expect(s.moxie.cue).not.toMatch(/Running back/);
    expectOk(sim.titanOnward('cat'), 'the snowcat');
    expect(hd.stage).toBe('cat-up');
    expect(s.player.mode).toBe('snowcat');
    expect(hd.heli.dest).toBe('Lodge Helipad');
    expect(hd.titan?.refuel).toBe(false);
    expect(hd.decisions.some((d) => d.stop === 'foot' && d.choice === 'Snowcat to the lodge')).toBe(true);
    expectOk(sim.skipTitanDrive(), 'skip the drive');
    expect(hd.stage).toBe('lodge');
    // From the lodge, the first run again: down one of its lines, Moxie's first count.
    expect(stepFor(sim, 30, () => sim.checkTitanLodge('ski') === null)).toBe(true);
    expectOk(sim.skiFromLodge(), 'ski off the lodge');
    expect(hd.titan?.run).toBe(1);
    expect(hd.titan?.attempt).toBe(2);
    expect(stepFor(sim, 30, () => hd.stage === 'descent')).toBe(true);
    expect(hd.titan?.pad).toBe('lodge-lz');
    expect(stepFor(sim, 30, () => !!hd.hunt && hd.hunt.goal === 30)).toBe(true);
  }, 120_000);

  it('home off the foot: everyone climbs in before the rotor lifts, and each says where they are, not where they were', () => {
    const sim = toBoard();
    const hd = sim.hd;
    const s = sim.state;
    dropAt(sim, 'glacier-col-lz');
    expectOk(sim.switchCharacter(), 'Moxie');
    expect(stepFor(sim, 900, () => hd.stage === 'complete')).toBe(true);
    expect(stepFor(sim, 120, () => sim.checkTitanOnward('home') === null)).toBe(true);
    expect(s.tomas.status).toBe('At the snowcat');
    expectOk(sim.titanOnward('home'), 'home');
    expect(hd.stage).toBe('return-flight');
    let lifted = false;
    for (let i = 0; i < 60 * 40 && !lifted; i++) {
      sim.step(1 / 60);
      lifted = hd.heli.agl > 1;
      if (lifted) {
        expect(hd.leadAboard, 'the Lead in before the lift').toBe(true);
        expect(hd.moxieAboard, 'Moxie in before the lift').toBe(true);
        expect(hd.guests[0].mode, 'Tomas in before the lift').toBe('seated');
      }
    }
    expect(lifted).toBe(true);
    expect(s.tomas.status).toMatch(/In the copter/);
    expect(s.moxie.cue).toBe('');
    expect(stepFor(sim, 400, () => hd.stage === 'results')).toBe(true);
  }, 120_000);

  it('both missions twice: Kai radios he is short of fuel, refuels while the snowcat goes up, and from the lodge pad flies the third run to the Summit, Moxie 35, then home', () => {
    const sim = toBoard();
    const hd = sim.hd;
    const s = sim.state;
    dropAt(sim, 'glacier-col-lz');
    chase(sim, {});
    huntAsMoxie(sim);
    expect(hd.titan?.last?.done).toBe(true);
    expect(stepFor(sim, 60, () => sim.checkTitanOnward('fly') === null)).toBe(true);
    expectOk(sim.titanOnward('fly'), 'the copter to the top');
    expect(stepFor(sim, 200, () => !!hd.titan?.board)).toBe(true);
    dropAt(sim, 'west-shoulder-lz');
    chase(sim, {});
    huntAsMoxie(sim);
    expect(hd.titan?.last).toMatchObject({ run: 2, done: true });
    expect(hd.completion?.title).toMatch(/SUMMIT IS OPEN/);
    // Short of fuel for the Summit and home: Kai says so, and the ways on are home or the snowcat.
    expect(s.radio.some((m) => m.from === 'Kai' && /low on fuel/.test(m.text) && /snowcat/.test(m.text) && /lodge pad/.test(m.text))).toBe(true);
    expect(stepFor(sim, 60, () => sim.checkTitanOnward('cat') === null)).toBe(true);
    expect(sim.checkTitanOnward('fly')).toMatch(/fuel/);
    expect(sim.checkTitanOnward('home')).toBeNull();
    expectOk(sim.titanOnward('cat'), 'the snowcat while Kai refuels');
    expect(hd.titan?.refuel).toBe(true);
    expect(hd.heli.dest).toMatch(/refuel/);
    // Out across to the resort pad while the snowcat waits to climb, the tanks filled there, and back across.
    expect(stepFor(sim, 400, () => s.radio.some((m) => m.from === 'Kai' && /Topped up/.test(m.text)))).toBe(true);
    expect(hd.heli.region).toBe('resort');
    expect(hd.heli.at).toBe('helipad');
    expect(hd.heli.fuel).toBeGreaterThan(FUEL.capacity - 1);
    expect(hd.stage).toBe('cat-up');
    expectOk(sim.skipTitanDrive(), 'skip the drive');
    expect(hd.stage).toBe('lodge');
    // The third run is the Summit's, by copter: not down the lodge's lines.
    expect(sim.checkTitanLodge('ski')).toMatch(/Summit/);
    expect(stepFor(sim, 900, () => sim.checkTitanLodge('fly') === null)).toBe(true);
    expect(hd.titan?.refuel).toBe(false);
    expect(hd.heli.at).toBe('lodge-lz');
    expect(hd.heli.fuel).toBeGreaterThan(FUEL.capacity - 30);
    expect(s.radio.some((m) => m.from === 'Kai' && /tanks full/.test(m.text))).toBe(true);
    expectOk(sim.flyFromLodge(), 'fly to the Summit');
    expect(stepFor(sim, 200, () => !!hd.titan?.board)).toBe(true);
    expect(hd.titan?.run).toBe(3);
    expect(sim.checkTitanPad('titan-summit-lz')).toBeNull();
    for (const id of TITAN_DROP_PADS.filter((p) => p !== 'titan-summit-lz')) expect(sim.checkTitanPad(id), id).toMatch(/Summit/);
    dropAt(sim, 'titan-summit-lz');
    expect(hd.hunt?.goal).toBe(35);
    expect(hd.hunt?.limit).toBe(480);
    chase(sim, {});
    huntAsMoxie(sim);
    expect(hd.titan?.last).toMatchObject({ run: 3, treed: 35, done: true });
    expect(hd.completion?.title).toMatch(/THREE TIMES/);
    // Then home: that's the day.
    expect(stepFor(sim, 60, () => sim.checkContinue() === null)).toBe(true);
    expect(sim.checkTitanOnward('fly')).toMatch(/day/);
    expectOk(sim.continueFromCompletion(), 'home');
    expect(stepFor(sim, 400, () => hd.stage === 'results')).toBe(true);
    expect(hd.results?.outcome).toMatch(/Run 3 from Titan Summit/);
  }, 180_000);
});

/**
 * The board as it stands on the second run, the dawn wind dropped off the Summit and its pad open, without riding the
 * first: for a ride down the Summit's lines.
 */
function toSecondBoard(): HeliDropSim {
  const sim = toBoard();
  const t = sim.hd.titan!;
  t.run = 2;
  t.pads = titanPadStatus(titanSky(2, sim.hd.tripSeconds));
  expect(sim.checkTitanPad('titan-summit-lz')).toBeNull();
  return sim;
}

describe('Titan Mountain: Tomas’s ways down from the top', () => {
  // Two from every top pad. The Summit's pad is shut in the dawn wind on the first run: its two are ridden on the
  // second.
  const ways = TITAN_TOP_PADS.flatMap((pad) => titanLinesFrom(pad).map((l) => [pad, l] as const));
  it('rides both of his lines from all four top pads', () => {
    expect(ways.length).toBe(8);
  });
  for (const [pad, line] of ways) {
    it(`from ${TITAN_PADS[pad].name}, ${line.name}: he swishes down jump to jump, and throws one off the spines with a WHAAHOOO!, the Lead on his tail and fine`, () => {
      const sim = pad === 'titan-summit-lz' ? toSecondBoard() : toBoard();
      dropAt(sim, pad, line.id);
      expect(sim.hd.titan?.line).toBe(line.id);
      const log = chase(sim, { pop: true, follow: true });
      // His side of the mountain, jump to jump (a dozen airs and more, the berm each time he goes off it), and never down.
      expect(log.tomasFalls).toBe(0);
      expect(log.tomasJumps.length).toBeGreaterThanOrEqual(12);
      expect(new Set(log.tomasJumps).size).toBeGreaterThanOrEqual(8);
      // Swishing: from one side of his line to the other and back, all the way down, but in its lane in the timber.
      expect(log.tomasSwings).toBeGreaterThan(30);
      expect(log.tomasOffInTrees).toBeLessThan(40);
      // Off the spines once with a trick going and the shout, and landed.
      expect(log.whoops.length).toBe(1);
      expect(log.whoops[0].feature).toMatch(/^titan-spine-/);
      expect(log.whoops[0].trick).toBeTruthy();
      const whoop = log.spineAirs.find((a) => a.who === 'tomas' && a.id === log.whoops[0].feature);
      expect(whoop?.landing).not.toBe('fall');
      // In his track the timber holds nothing for the Lead: no tree well, no tree, no fall.
      expect(sim.hd.titan?.wells).toBe(0);
      expect(log.leadFalls).toBe(0);
      stepFor(sim, 120, () => sim.hd.tomas?.result != null);
      expect(sim.hd.tomas?.result?.keptUp).toBe(true);
    }, 60_000);
  }
});

describe('Titan Mountain: the timber’s hazards', () => {
  /** What the Lead's crew card and the chase panel's TREE WELL line say now. */
  const wellText = (sim: HeliDropSim): { card: string; warn: string } => {
    const app = { heli: sim, sim, tour: null, dayOff: null, controllerActive: false, padHud: false, touch: false, seed: HELI_TITAN_SEED, playingMoxie: sim.state.control.owner === 'moxie' } as unknown as App;
    const html = party(app, { pin: null, press: false, play: sim.state.control.owner === 'moxie' ? 'moxie' : 'lead', locked: null });
    const card = /data-key="lead"[\s\S]*?<\/(?:button|div)>/.exec(html)?.[0] ?? '';
    const warn = /data-titan-stuck="well"[^>]*>([\s\S]*?)<\/p>/.exec(titanChase(app, sim))?.[1] ?? '';
    return { card: card.replace(/<[^>]+>/g, ' '), warn: warn.replace(/<[^>]+>/g, ' ') };
  };

  /** Ride the Lead into the tree well of the nearest small spruce below the lodge pad. */
  function intoWell(): { sim: ReturnType<typeof toBoard>; tree: ReturnType<typeof titanScenery>[number]; k: NonNullable<NonNullable<ReturnType<typeof toBoard>['hd']['titan']>['stuck']>; well: { x: number; y: number }; warned: boolean } {
    const sim = toBoard();
    dropAt(sim, 'lodge-lz');
    const hd = sim.hd;
    const s = sim.state;
    const p0 = s.player.pos;
    const tree = titanScenery()
      .filter((q) => hasWell(q) && q.pos.y > p0.y + 250 && q.pos.y < p0.y + 600 && Math.abs(q.pos.x - p0.x) < 200)
      .sort((a, b) => dist(a.pos, p0) - dist(b.pos, p0))[0];
    expect(tree).toBeDefined();
    let warned = false;
    for (let i = 0; i < 60 * 20 && !hd.titan?.stuck; i++) {
      sim.setMoveInput(normalize(sub(tree.pos, s.player.pos)));
      sim.setBrake((s.player.ride?.speed ?? 0) > 40);
      sim.step(1 / 60);
      if (/well/i.test(hd.titan?.warning ?? '')) warned = true;
    }
    expect(hd.titan?.stuck?.kind).toBe('well');
    sim.setMoveInput({ x: 0, y: 0 });
    sim.setBrake(false);
    return { sim, tree, k: hd.titan!.stuck!, well: { ...s.player.pos }, warned };
  }

  it('a small spruce’s tree well holds the Lead fast: Moxie has to find them, and Tomas climbs back up and digs them out beside it', () => {
    const { sim, tree, k, well, warned } = intoWell();
    const hd = sim.hd;
    const s = sim.state;
    expect(hd.titan?.wells).toBe(1);
    expect(warned).toBe(true);
    expect(k).toMatchObject({ found: false, tomas: 'coming' });
    expect(s.radio.some((m) => m.from === 'Tomas' && /coming back up to dig you out/.test(m.text))).toBe(true);
    expect(wellText(sim).card).toMatch(/In a tree well, stuck to the shoulders/);
    expect(wellText(sim).warn).toMatch(/Moxie has to find you/);
    // Moxie played and held well off: Tomas comes back up and is there, but nobody finds the Lead, so nobody gets out.
    expectOk(sim.switchCharacter(), 'Moxie');
    s.moxie.pos = { x: well.x + 160, y: well.y - 160 };
    sim.step(1 / 60);
    expect(hd.titan?.prompt).toMatch(/find them, Moxie/);
    expect(stepFor(sim, TITAN_DAY.well.climbMax + 5, () => k.tomas === 'digging')).toBe(true);
    expect(dist(hd.guests[0].pos, well)).toBeLessThan(20);
    expect(hd.guests[0].mode).toBe('walking');
    stepFor(sim, 8);
    expect(hd.titan?.stuck).toBe(k);
    expect(k.found).toBe(false);
    expect(dist(s.player.pos, well)).toBeLessThan(1);
    expect(s.tomas.status).toMatch(/waiting for Moxie/);
    // The Lead played again: Moxie on her own comes to them through the trees, finds them and barks it, and then
    // Tomas digs them out, a few seconds of shovelling, onto the snow beside the tree.
    expectOk(sim.switchCharacter(), 'the Lead');
    sim.drainEvents();
    sim.step(1 / 60);
    expect(hd.titan?.prompt).toMatch(/switch to Moxie/);
    expect(stepFor(sim, 60, () => !!k.found)).toBe(true);
    expect(dist(s.moxie.pos, well)).toBeLessThanOrEqual(TITAN_DAY.well.find);
    expect(s.radio.some((m) => m.from === 'Moxie' && /Woof/.test(m.text))).toBe(true);
    expect(s.moxie.cue).toMatch(/Found the Lead/);
    // Tomas was there before her: he is digging from the moment she has them.
    expect(k.tomas).toBe('digging');
    expect(wellText(sim).card).toMatch(/Tomas is digging you out/);
    expect(wellText(sim).warn).toMatch(/Tomas digging you out/);
    const t0 = hd.tripSeconds;
    expect(stepFor(sim, 10, () => !hd.titan?.stuck)).toBe(true);
    expect(hd.tripSeconds - t0).toBeGreaterThan(TITAN_DAY.well.seconds - 0.5);
    const events = sim.drainEvents();
    expect(events.filter((e) => e.kind === 'point' && e.cue === 'dig').length).toBeGreaterThanOrEqual(3);
    expect(dist(s.player.pos, tree.pos)).toBeGreaterThan(8);
    expect(s.radio.some((m) => m.from === 'Tomas' && /Out you come/.test(m.text))).toBe(true);
    expect(wellText(sim).card).not.toMatch(/tree well/);
    // And Tomas back on his skis, off down his line.
    expect(stepFor(sim, 5, () => hd.guests[0].mode === 'riding' && hd.guests[0].speed > 5)).toBe(true);
  });

  it('played, Moxie is the one to find the Lead in a tree well: run her to them, and Tomas digs them out', () => {
    const { sim, k, well } = intoWell();
    const hd = sim.hd;
    const s = sim.state;
    // Tomas a long way down the mountain: his climb back is taken up out of sight, the end of it in it.
    hd.guests[0].pos = { x: well.x, y: well.y + 2400 };
    sim.step(1 / 60);
    expect(dist(hd.guests[0].pos, well)).toBeLessThan(TITAN_DAY.well.reach + 30);
    expect(hd.guests[0].mode).toBe('walking');
    expectOk(sim.switchCharacter(), 'Moxie');
    s.moxie.pos = { x: well.x + 160, y: well.y - 160 };
    let held = true;
    for (let i = 0; i < 60 * 30 && !k.found; i++) {
      sim.setDogInput({ ...normalize(sub(s.player.pos, s.moxie.pos)), sprint: true });
      sim.step(1 / 60);
      // The Lead, not played, stays down the well while she comes: nobody rides on out of it.
      if (dist(s.player.pos, well) > 1) held = false;
    }
    expect(k.found).toBe(true);
    expect(held).toBe(true);
    sim.setDogInput({ x: 0, y: 0 });
    expect(stepFor(sim, TITAN_DAY.well.climbMax + TITAN_DAY.well.seconds + 5, () => !hd.titan?.stuck)).toBe(true);
    expect(dist(s.player.pos, well)).toBeGreaterThan(5);
    expect(s.control.owner).toBe('moxie');
  });

  it('the creek’s open water, off the snow bridges, puts the Lead in, and out on the bank', () => {
    const sim = toBoard();
    dropAt(sim, 'lodge-lz');
    const s = sim.state;
    let target: { x: number; y: number } | null = null;
    for (let a = 1500; a < 6000 && !target; a += 50) {
      const p = pointAlong(TITAN_CREEK.line, a);
      if (inCreekWater(p)) target = p;
    }
    expect(target).not.toBeNull();
    const from = { x: target!.x + 60, y: target!.y - 80 };
    s.player.pos = { ...from };
    if (s.player.ride) {
      s.player.ride.pos = { ...from };
      s.player.ride.speed = 20;
    }
    for (let i = 0; i < 60 * 20 && !sim.hd.titan?.stuck; i++) {
      sim.setMoveInput(normalize(sub(target!, s.player.pos)));
      sim.setBrake((s.player.ride?.speed ?? 0) > 30);
      sim.step(1 / 60);
    }
    expect(sim.hd.titan?.stuck?.kind).toBe('creek');
    expect(sim.hd.titan?.creek).toBe(1);
    sim.setMoveInput({ x: 0, y: 0 });
    sim.setBrake(false);
    expect(stepFor(sim, 10, () => !sim.hd.titan?.stuck)).toBe(true);
    expect(inCreekWater(s.player.pos)).toBe(false);
  });
});
