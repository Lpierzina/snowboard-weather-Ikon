// TITAN MOUNTAIN — AN EXTREME DAY WITH TOMAS: the dawn flight out, a pad picked off the board, the chase after Tomas
// to the snowcat at the foot while Moxie trees her count, the snowcat up the road to the lodge, and a second, faster
// run off the lodge or the top again. Everything here is played through the sim, as a player plays it.
import { describe, expect, it } from 'vitest';
import { closestPointOnPolyline, dist, normalize, pointAlong, polylineLength, sub } from '../src/sim/geometry';
import { HeliDropSim, trickSpeed } from '../src/sim/heli-drop';
import { featureAhead, featureById, jumpKey } from '../src/sim/natural-features';
import { withRegion } from '../src/sim/region';
import { headingVec, type RideState } from '../src/sim/riding';
import { HELI_TITAN_SEED, SCENARIOS, isTitanDay, scenarioKind } from '../src/sim/scenario';
import { TITAN_DAY, TITAN_DROP_PADS, plowedShare, titanRun } from '../src/sim/titan-day';
import {
  TITAN_CAT, TITAN_CREEK, TITAN_FINISH, TITAN_LINES, TITAN_PADS, TITAN_SPINE_TOES, TITAN_TERRAIN, hasWell, inCreekWater, titanScenery, type TitanPadId,
} from '../src/sim/titan-mountain';
import { expectOk, stepFor } from './heli-drive';

const BERM = 'titan-road-berm';

/** From the resort pad at first light to the pad board in the hover over the face. */
function toBoard(): HeliDropSim {
  const sim = new HeliDropSim(HELI_TITAN_SEED);
  expect(stepFor(sim, 300, () => !!sim.hd.titan?.board)).toBe(true);
  return sim;
}

/** A pad off the board, and down to it: the descent begins with Tomas's line under it. */
function dropAt(sim: HeliDropSim, pad: TitanPadId): void {
  expectOk(sim.chooseTitanPad(pad), `pad ${pad}`);
  expect(stepFor(sim, 200, () => sim.hd.stage === 'descent')).toBe(true);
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
  const log: ChaseLog = { tomasBermTricks: 0, tomasBermLandings: [], moxieGaps: [], moxieBermLeaps: [], spineAirs: [], spineHint: false };
  const offSpine: Record<'tomas' | 'lead', ChaseLog['spineAirs'][number] | null> = { tomas: null, lead: null };
  let inAir: string | null = null;
  let tricked = false;
  let second = 0;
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
  it('is on the scenario list as a heli-drop, and opens at first light aboard with Tomas and Moxie', () => {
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
    expect(hd.titan?.scene?.id).toBe('dawn');
    expect(hd.hour).toBeGreaterThanOrEqual(TITAN_DAY.dawn - 0.01);
    expect(hd.hour).toBeLessThan(TITAN_DAY.dawn + 0.1);
    expect(hd.guests.map((g) => g.name)).toEqual(['Tomas']);
    expect(hd.stage).toBe('flight-out');
    expect(sim.state.player.mode).not.toBe('ski');
  });

  it('skipping the dawn flight goes straight to the pad board', () => {
    const sim = new HeliDropSim(HELI_TITAN_SEED);
    sim.step(0.1);
    expectOk(sim.skipTitanScene(), 'skip the dawn');
    expect(stepFor(sim, 30, () => !!sim.hd.titan?.board)).toBe(true);
  });

  it('lets the Lead pick any open pad on the board, each with a line of Tomas’s under it', () => {
    const sim = toBoard();
    const t = sim.hd.titan!;
    expect(TITAN_DROP_PADS).toEqual(expect.arrayContaining(['titan-summit-lz', 'west-shoulder-lz', 'glacier-col-lz', 'hanging-shelf-lz', 'lodge-lz']));
    const open = TITAN_DROP_PADS.filter((id) => sim.checkTitanPad(id) === null);
    expect(open.length).toBeGreaterThanOrEqual(3);
    for (const id of TITAN_DROP_PADS) if (!open.includes(id)) expect(t.pads[id]).toBeTruthy();
    expect(sim.checkTitanPad('titan-base-lz')).toBe('Not a pad to drop from');
    dropAt(sim, 'glacier-col-lz');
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
  });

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
  });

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
  });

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
  });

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
  });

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
  });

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
  });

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
      expectOk(sim.continueFromCompletion(), 'into the snowcat');
      // The Lead at the sticks, Tomas and Moxie in the back; Kai flies up to meet it.
      expect(hd.stage).toBe('cat-up');
      expect(s.control.owner).toBe('lead');
      expect(s.player.mode).toBe('snowcat');
      expect(s.moxie.aboard).toBe(true);
      expect(hd.heli.dest).toBe('Lodge Helipad');
      // Driving by hand, blade down, plows the road; blade up just drives it.
      const from = { ...s.cat.pos };
      for (let i = 0; i < 600; i++) {
        sim.setSnowcatInput({ throttle: 1, brake: 0, steer: 0 });
        sim.step(1 / 60);
      }
      expect(dist(s.cat.pos, from)).toBeGreaterThan(60);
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
      expect(plowedShare(hd.titan!.cat!)).toBeGreaterThan(0.8);
      expect(stepFor(sim, 120, () => sim.checkTitanLodge(second) === null)).toBe(true);
      if (second === 'ski') {
        expectOk(sim.skiFromLodge(), 'ski off the lodge');
        expect(stepFor(sim, 30, () => hd.stage === 'descent')).toBe(true);
        expect(hd.titan?.pad).toBe('lodge-lz');
        expect(hd.titan?.line).toBe('lodge-creek');
      } else {
        expectOk(sim.flyFromLodge(), 'fly to the top');
        expect(stepFor(sim, 200, () => !!hd.titan?.board)).toBe(true);
        dropAt(sim, 'titan-summit-lz');
      }
      expect(hd.titan?.run).toBe(2);
      expect(hd.hunt?.goal).toBe(35);
      expect(hd.hunt?.limit).toBe(480);
      chase(sim, {});
      huntAsMoxie(sim);
      expect(hd.stage).toBe('complete');
      expect(hd.titan?.last?.run).toBe(2);
      expect(hd.titan?.last?.treed).toBe(35);
      expect(stepFor(sim, 60, () => sim.checkContinue() === null)).toBe(true);
      expectOk(sim.continueFromCompletion(), 'home');
      expect(stepFor(sim, 400, () => hd.stage === 'results')).toBe(true);
      expect(hd.results?.title).toMatch(/TITAN MOUNTAIN/);
      expect(hd.results?.outcome).toMatch(/Run 1 from Glacier Col/);
      expect(hd.results?.outcome).toMatch(/Run 2 from/);
      expect(hd.results?.outcome).toMatch(/snowcat plowed/);
    }, 120_000);
  }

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
});

describe('Titan Mountain: the timber’s hazards', () => {
  it('a small spruce’s tree well holds the Lead a few seconds, and digs out beside it', () => {
    const sim = toBoard();
    dropAt(sim, 'lodge-lz');
    const s = sim.state;
    const p0 = s.player.pos;
    const tree = titanScenery()
      .filter((q) => hasWell(q) && q.pos.y > p0.y + 250 && q.pos.y < p0.y + 600 && Math.abs(q.pos.x - p0.x) < 200)
      .sort((a, b) => dist(a.pos, p0) - dist(b.pos, p0))[0];
    expect(tree).toBeDefined();
    let warned = false;
    for (let i = 0; i < 60 * 20 && !sim.hd.titan?.stuck; i++) {
      sim.setMoveInput(normalize(sub(tree.pos, s.player.pos)));
      sim.setBrake((s.player.ride?.speed ?? 0) > 40);
      sim.step(1 / 60);
      if (/well/i.test(sim.hd.titan?.warning ?? '')) warned = true;
    }
    expect(sim.hd.titan?.stuck?.kind).toBe('well');
    expect(sim.hd.titan?.wells).toBe(1);
    expect(warned).toBe(true);
    sim.setMoveInput({ x: 0, y: 0 });
    sim.setBrake(false);
    const t0 = sim.hd.tripSeconds;
    expect(stepFor(sim, 10, () => !sim.hd.titan?.stuck)).toBe(true);
    expect(sim.hd.tripSeconds - t0).toBeGreaterThan(TITAN_DAY.well.seconds - 0.5);
    expect(dist(s.player.pos, tree.pos)).toBeGreaterThan(8);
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
