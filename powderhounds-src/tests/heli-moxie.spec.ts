// MOXIE'S DAY OFF: the Wild Mountain, just the Lead and Moxie, and the player starts as Moxie. Twenty squirrels to
// tree in six minutes on the way down through the timber, while the Lead flags five rocks and waits at the copter.
// Everything here is played through the sim, as a player plays it: Moxie's stick, sprint and nose, or the Lead's.
import { describe, expect, it } from 'vitest';
import type { App } from '../src/app/app';
import type { Vec } from '../src/sim/geometry';
import { closestPointOnPolyline, dist, normalize, pointAlong, polylineLength, sub } from '../src/sim/geometry';
import { HeliDropSim } from '../src/sim/heli-drop';
import { heliGuests } from '../src/sim/heli-drop-plan';
import { obstaclesIn, wayAround } from '../src/sim/obstacles';
import { withRegion } from '../src/sim/region';
import { HELI_DROP_SEED, HELI_MOXIE_SEED, HELI_TOMAS_SEED, SCENARIOS, isMoxieDay, isTomasDay, scenarioKind } from '../src/sim/scenario';
import { HUNT, SQUIRRELS, SQUIRREL_KINDS, known } from '../src/sim/squirrels';
import { cliffRelief, lethalCliffAt } from '../src/sim/wild-hazards';
import { LANDING_ZONES, WILD_ROUTES, WILD_TERRAIN } from '../src/sim/wild-mountain';
import { heliDebrief, heliPanel } from '../src/ui/heli-panels';
import { wildMinimapModel, wildMinimapText } from '../src/ui/wild-minimap';
import { expectOk, stepFor } from './heli-drive';

const appFor = (sim: HeliDropSim): App => ({ heli: sim, sim, controllerActive: false, padHud: false, touch: false, seed: HELI_MOXIE_SEED, playingMoxie: sim.state.control.owner === 'moxie' }) as unknown as App;
const FRAME = 1 / 60;
const LINE = WILD_ROUTES['timber-ghost'].line;

/** Moxie runs to the aircraft, which loads them both. */
function loadUp(sim: HeliDropSim): void {
  const s = sim.state;
  for (let t = 0; t < 40 && sim.hd.stage === 'helipad'; t += FRAME) {
    sim.setDogInput({ ...normalize(sub(sim.hd.heli.pos, s.moxie.pos)) });
    sim.step(FRAME);
  }
  sim.setDogInput({ x: 0, y: 0 });
}

/** From the board to the bench at the summit, with the clock about to start. */
function toDescent(seed = HELI_MOXIE_SEED): HeliDropSim {
  const sim = new HeliDropSim(seed);
  loadUp(sim);
  expect(sim.hd.stage).toBe('flight-out');
  expect(stepFor(sim, 500, () => sim.hd.stage === 'descent')).toBe(true);
  return sim;
}

/**
 * Moxie as a player plays her: at the nearest squirrel she knows of, round the trees, sprinting when she is close,
 * nose down over one that has gone under the snow; by scent when she can see none, and down the Lead's line when
 * there is nothing on the air. A squirrel she cannot get to is left for another. Returns when the run is over.
 */
function huntAsMoxie(sim: HeliDropSim, opts: { until?: () => boolean; seconds?: number } = {}): void {
  const s = sim.state;
  const hd = sim.hd;
  const hunt = hd.hunt!;
  let target: number | null = null;
  let mark = { ...s.moxie.pos };
  let markAt = hunt.seconds;
  let detour = 0;
  let backOut = 0;
  let heading: Vec = { x: 0, y: 1 };
  const skip = new Map<number, number>();
  for (let t = 0; t < (opts.seconds ?? 420) && (hd.stage === 'descent' || hd.stage === 'pickup') && s.control.owner === 'moxie'; t += FRAME) {
    if (opts.until?.()) break;
    const m = s.moxie;
    const now = hunt.seconds;
    if (now - markAt > 1.5) {
      if (dist(mark, m.pos) < 12 && detour <= now) {
        // Wedged against a trunk or a fallen log: back out the way she came before going round.
        backOut = now + 1.2;
        detour = now + 6;
        if (target !== null) skip.set(target, now + 25);
        if (hunt.scent.id !== null) skip.set(hunt.scent.id, now + 25);
        target = null;
      }
      mark = { ...m.pos };
      markAt = now;
    }
    const cur = target !== null ? hunt.squirrels[target] : null;
    if (cur && (cur.mode === 'treed' || (!known(cur) && cur.mode !== 'tunnel'))) target = null;
    if (target === null && detour <= now) {
      let best = Infinity;
      for (const q of hunt.squirrels) {
        if (q.mode === 'treed' || q.mode === 'climb' || q.seenByMoxie > 1 || (skip.get(q.id) ?? 0) > now) continue;
        const d = dist(q.pos, m.pos);
        if (d < best) {
          best = d;
          target = q.id;
        }
      }
    }
    const q = target !== null ? hunt.squirrels[target] : null;
    let to: Vec | null = q ? (q.mode === 'tunnel' ? (hunt.scent.under && hunt.scent.id === q.id ? q.pos : q.lastSeen ?? q.pos) : q.pos) : null;
    const focus = !!q && q.mode === 'tunnel' && dist(m.pos, q.lastSeen ?? q.pos) < 120;
    if (!to && detour <= now && hunt.scent.toward && (skip.get(hunt.scent.id ?? -1) ?? 0) <= now) to = { x: m.pos.x + hunt.scent.toward.x * 100, y: m.pos.y + hunt.scent.toward.y * 100 };
    if (!to && detour > now) to = { x: m.pos.x + (Math.floor(detour) % 2 ? 30 : -30), y: m.pos.y + 100 };
    if (!to) to = pointAlong(LINE, closestPointOnPolyline(m.pos, LINE).along + 200);
    const goal = to;
    const around = withRegion(WILD_TERRAIN, () => wayAround(m.pos, goal, 3.5));
    const dir = backOut > now ? { x: -heading.x, y: -heading.y } : normalize(sub(around, m.pos));
    if (backOut <= now && Math.hypot(dir.x, dir.y) > 0.5) heading = dir;
    sim.setDogInput({ x: dir.x, y: dir.y, sprint: !focus && !!q && dist(m.pos, q.pos) < 160, focus: focus && backOut <= now });
    sim.step(FRAME);
  }
  sim.setDogInput({ x: 0, y: 0 });
}

/**
 * The Lead as a player rides it on Moxie's day: down the line, easy through the timber, stopped while Moxie is on a
 * chase, sending her after any squirrel the Lead can see, flagging any rock in reach, and into the copter at the end.
 */
function rideAsLead(sim: HeliDropSim, seconds = 460): { sends: number; chased: number; sentChases: number } {
  const s = sim.state;
  const hd = sim.hd;
  const hunt = hd.hunt!;
  const length = polylineLength(LINE);
  const out = { sends: 0, chased: 0, sentChases: 0 };
  let last: number | null = null;
  for (let t = 0; t < seconds && (hd.stage === 'descent' || hd.stage === 'pickup'); t += FRAME) {
    const at = closestPointOnPolyline(s.player.pos, LINE).along;
    const to = at > length - 160 ? hd.heli.pos : pointAlong(LINE, at + 160);
    const timber = at / length > 0.28;
    sim.setMoveInput(normalize(sub(to, s.player.pos)));
    sim.setBrake((timber && !!hunt.chase && !hunt.over) || (s.player.ride?.speed ?? 0) > (timber ? 34 : 110) || dist(s.player.pos, hd.heli.pos) < 70);
    if (!sim.checkSendMoxie()) {
      expectOk(sim.sendMoxie(), 'send Moxie');
      out.sends++;
    }
    const act = sim.currentInteraction();
    if (act?.ok && act.id === 'heli-flag') sim.interact();
    if (hd.stage === 'pickup' && hunt.over && act?.ok && act.id === 'heli-board-pickup') sim.interact();
    if (hunt.chase && hunt.chase.id !== last) {
      last = hunt.chase.id;
      out.chased++;
      if (hunt.chase.sent) out.sentChases++;
    }
    if (!hunt.chase) last = null;
    sim.step(FRAME);
  }
  sim.setMoveInput({ x: 0, y: 0 });
  sim.setBrake(false);
  return out;
}

const view = (sim: HeliDropSim): Parameters<typeof wildMinimapModel>[1] => ({
  lead: sim.state.player.pos, leadFacing: sim.state.player.facing, moxie: sim.state.moxie.pos, moxieFacing: sim.state.moxie.facing, playing: sim.state.control.owner === 'moxie' ? 'moxie' : 'lead',
});

describe('Moxie’s Day Off: the scenario', () => {
  it('is on the board, a heli day of its own, with nobody on the manifest', () => {
    const entry = SCENARIOS.find((sc) => sc.seed === HELI_MOXIE_SEED);
    expect(entry).toBeDefined();
    expect(entry!.title).toMatch(/MOXIE’S DAY OFF/);
    expect(entry!.blurb).toMatch(/You start as Moxie/);
    expect(entry!.blurb).toMatch(/tree 20 of them in 6 minutes/);
    expect(entry!.blurb).toMatch(/white ones out on the snowfields/);
    expect(entry!.blurb).toMatch(/In the last minute they are all out/);
    expect(entry!.blurb).toMatch(/white, gray and brown squirrels/);
    expect(entry!.blurb).toMatch(/The Lead flags 5 rocks/);
    expect(scenarioKind(HELI_MOXIE_SEED)).toBe(scenarioKind(HELI_DROP_SEED));
    expect(isMoxieDay(HELI_MOXIE_SEED)).toBe(true);
    expect(isMoxieDay(` ${HELI_MOXIE_SEED.toLowerCase()}-7 `)).toBe(true);
    expect(isMoxieDay(HELI_DROP_SEED)).toBe(false);
    expect(isMoxieDay(HELI_TOMAS_SEED)).toBe(false);
    expect(isTomasDay(HELI_MOXIE_SEED)).toBe(false);
    expect(heliGuests(HELI_MOXIE_SEED)).toEqual([]);
    expect(heliGuests(HELI_DROP_SEED).length).toBeGreaterThan(0);
  });

  it('starts with the player as Moxie on the helipad: nothing to check, the Lead walks over, and her run to the door loads them both', () => {
    const sim = new HeliDropSim(HELI_MOXIE_SEED);
    const s = sim.state;
    const hd = sim.hd;
    expect(hd.moxieDay).toBe(true);
    expect(hd.tomasDay).toBe(false);
    expect(hd.stage).toBe('helipad');
    expect(s.control.owner).toBe('moxie');
    expect(hd.guests).toEqual([]);
    expect(hd.hunt).toBeNull();
    const panel = heliPanel(appFor(sim));
    expect(panel).toMatch(/You are Moxie\. Run to the helicopter/);
    expect(panel).toMatch(/tree 20 squirrels in 6:00/);
    expect(panel).toMatch(/data-cmd="load-up"/);
    expect(panel).not.toMatch(/Meet your guests|Take the briefing/);
    // The Lead comes over to the door without being played.
    const gap = dist(s.player.pos, hd.heli.pos);
    stepFor(sim, 4);
    expect(dist(s.player.pos, hd.heli.pos)).toBeLessThan(gap);
    expect(hd.stage).toBe('helipad');
    expect(sim.checkLoadUp()).toBeNull();
    // She runs to the aircraft and that is the checklist done.
    loadUp(sim);
    expect(hd.stage).toBe('flight-out');
    expect(s.control.owner).toBe('moxie');
    expect(sim.checkLoadUp()).toBe('Already loaded');
    expect(heliPanel(appFor(sim))).toMatch(/Kai flies you both to the summit/);
  });

  it('the Load up button does the same from anywhere on the pad', () => {
    const sim = new HeliDropSim(HELI_MOXIE_SEED);
    stepFor(sim, 1);
    expectOk(sim.loadUp(), 'load up');
    expect(sim.hd.stage).toBe('flight-out');
    // An ordinary heli day has no such thing.
    const other = new HeliDropSim(HELI_DROP_SEED);
    expect(other.checkLoadUp()).toBe('Only on Moxie’s day off');
    expect(other.loadUp().ok).toBe(false);
    expect(other.checkSendMoxie()).toBe('Only on Moxie’s day off');
    expect(other.checkFlag()).toBe('Only on Moxie’s day off');
    expect(other.hd.moxieDay).toBe(false);
  });

  it('flies straight to the summit and down through the timber, with no question from Kai and no route board', () => {
    const sim = new HeliDropSim(HELI_MOXIE_SEED);
    loadUp(sim);
    const hd = sim.hd;
    let asked = false;
    let board = false;
    expect(stepFor(sim, 500, () => {
      asked ||= hd.dialogue !== null;
      board ||= hd.routes.length > 0 && !hd.route && hd.heli.phase === 'hover' && hd.stage !== 'descent';
      return hd.stage === 'descent';
    })).toBe(true);
    expect(asked).toBe(false);
    expect(hd.route).toBe('timber-ghost');
    expect(hd.heli.region).toBe('wild');
    // Out on the bench, still Moxie, the Lead beside her on skis, the clock full and the squirrels in the timber.
    const s = sim.state;
    expect(s.control.owner).toBe('moxie');
    expect(dist(s.moxie.pos, LANDING_ZONES['summit-lz'].pos)).toBeLessThan(200);
    const hunt = hd.hunt!;
    expect(hunt).not.toBeNull();
    expect(hunt.lap).toBe(1);
    expect(hunt.left).toBeGreaterThan(HUNT.seconds - 2);
    expect(hunt.over).toBe(false);
    expect(hunt.treed).toBe(0);
    expect(hunt.flags).toBe(0);
    expect(hunt.squirrels.length).toBeGreaterThanOrEqual(HUNT.goal * 2);
    for (const kind of SQUIRREL_KINDS) expect(hunt.squirrels.filter((q) => q.kind === kind).length).toBeGreaterThanOrEqual(8);
    expect(hunt.rocks.length).toBeGreaterThanOrEqual(HUNT.flags * 2);
    // In the timber, and white ones out on the snowfields beside it as well.
    const onFields = hunt.squirrels.filter((q) => q.field);
    expect(onFields.length).toBe(HUNT.field.population);
    expect(hunt.squirrels.length - onFields.length).toBeGreaterThanOrEqual(HUNT.population - 6);
    withRegion(WILD_TERRAIN, () => {
      const treesWithin = (p: Vec, reach: number): number => obstaclesIn(p.x - reach, p.y - reach, p.x + reach, p.y + reach).filter((o) => o.kind === 'tree' && dist(o.pos, p) <= reach).length;
      for (const q of hunt.squirrels) {
        // Nowhere near a cliff, and never on bare rock.
        expect(lethalCliffAt(q.pos)).toBeNull();
        expect(cliffRelief(q.pos.x, q.pos.y)).toBeLessThan(1);
        expect(WILD_TERRAIN.inRock(q.pos)).toBe(false);
        if (q.field) {
          // A white one on open snow: no tree near it, and the timber in reach to be chased back to.
          expect(q.kind).toBe('white');
          expect(treesWithin(q.home, HUNT.field.clear - 12)).toBe(0);
          expect(treesWithin(q.home, HUNT.field.far + 12)).toBeGreaterThan(0);
          continue;
        }
        // At home by a tree, in the timber below the alpine, off the line.
        expect(obstaclesIn(q.home.x - 8, q.home.y - 8, q.home.x + 8, q.home.y + 8).some((o) => o.kind === 'tree')).toBe(true);
        expect(closestPointOnPolyline(q.home, LINE).distance).toBeGreaterThanOrEqual(HUNT.home.near - 3);
      }
      for (const a of onFields) for (const b of onFields) if (a.id < b.id) expect(dist(a.home, b.home)).toBeGreaterThanOrEqual(HUNT.field.apart);
      for (const r of hunt.rocks) {
        expect(closestPointOnPolyline(r.pos, LINE).distance).toBeLessThanOrEqual(HUNT.rockReach + 1);
        expect(r.flagged).toBe(false);
      }
    });
    const panel = heliPanel(appFor(sim));
    expect(panel).toMatch(/heli__hunt/);
    expect(panel).toMatch(/<b data-hunt-clock>(6:00|5:59) left<\/b> · Run 1 of 2/);
    expect(panel).toMatch(/data-hunt-frenzy="false"/);
    expect(panel).not.toMatch(/Last minute/);
    expect(panel).toMatch(/Treed <b data-hunt-treed>0<\/b> of 20/);
    expect(panel).toMatch(/Rocks flagged <b data-hunt-flags>0<\/b> of 5/);
    expect(panel).toMatch(/<b>Nose:<\/b>/);
    expect(panel).not.toMatch(/data-cmd="send-moxie"/);
    expect(panel).not.toMatch(/data-cmd="order"/);
  });
});

describe('Moxie’s Day Off: played as Moxie', () => {
  it('she trees twenty in the six minutes while the AI Lead flags five rocks and waits at the copter; done in time, they fly up and do it again, then home', () => {
    const sim = toDescent();
    const s = sim.state;
    const hd = sim.hd;
    const first = hd.hunt!;
    const homes = first.squirrels.map((q) => `${q.kind}:${Math.round(q.home.x)},${Math.round(q.home.y)}`);

    // Part of the way down: the map is hers, and it knows where the Lead is, where the copter is, what she has
    // treed and how long she has.
    huntAsMoxie(sim, { until: () => first.treed >= 3 });
    expect(first.treed).toBeGreaterThanOrEqual(3);
    expect(first.over).toBe(false);
    const m = wildMinimapModel(hd, view(sim), 1, 1.5);
    expect(m.hunt).not.toBeNull();
    expect(m.hunt!.treed).toBe(first.treed);
    expect(m.hunt!.goal).toBe(20);
    expect(m.hunt!.squirrels.filter((q) => q.treed).length).toBe(first.treed);
    for (const q of m.hunt!.squirrels.filter((x) => x.treed)) expect(dist(q.pos, first.squirrels[q.id].tree!.pos)).toBeLessThan(1);
    // Only what she or the Lead has seen is on it, and no rock the Lead has not flagged.
    for (const q of m.hunt!.squirrels) expect(known(first.squirrels[q.id])).toBe(true);
    expect(m.hunt!.rocks.every((r) => r.flagged)).toBe(true);
    const lines = wildMinimapText(m).join(' | ');
    expect(lines).toMatch(new RegExp(`\\d:\\d\\d · treed ${first.treed}/20 · flags ${first.flags}/5`));
    expect(lines).toMatch(/Lead · [\d.]+ k?m · Copter · [\d.]+ k?m/);
    const mid = heliPanel(appFor(sim));
    expect(mid).toMatch(new RegExp(`Treed <b data-hunt-treed>${first.treed}</b> of 20`));
    expect(mid).toMatch(/AI Lead/);

    // The rest of the run, listening for them.
    const heard = { chirp: 0, frenzy: 0, last: '' };
    const said: string[] = [];
    const listen = (): boolean => {
      for (const e of sim.drainEvents()) {
        if (e.kind === 'hunt' && e.cue === 'chirp') heard.chirp++;
        if (e.kind === 'hunt' && e.cue === 'frenzy') {
          heard.frenzy++;
          heard.last = heliPanel(appFor(sim));
        }
        if (e.kind === 'toast') said.push(e.text);
      }
      return false;
    };
    sim.drainEvents();
    huntAsMoxie(sim, { until: listen });
    listen();
    // Spooked, they chirped; and the last minute was called once, with the squirrels all out.
    expect(heard.chirp).toBeGreaterThan(first.treed);
    expect(heard.frenzy).toBe(1);
    expect(said).toContain('Last minute: every squirrel is out!');
    expect(heard.last).toMatch(/data-hunt-frenzy="true"/);
    expect(heard.last).toMatch(/Last minute: they are all out/);
    expect(heard.last).toMatch(/<b data-hunt-clock>(1:00|0:59) left<\/b>/);
    expect(first.frenzy).toBe(false);
    // White ones were chased in off the snowfields and treed in the timber.
    const fromFields = first.squirrels.filter((q) => q.field && q.mode === 'treed');
    expect(fromFields.length).toBeGreaterThan(0);
    withRegion(WILD_TERRAIN, () => {
      for (const q of fromFields) expect(obstaclesIn(q.pos.x - 12, q.pos.y - 12, q.pos.x + 12, q.pos.y + 12).some((o) => o.kind === 'tree')).toBe(true);
    });
    // The AI Lead: five rocks flagged, at the copter with time on the clock, and waiting there for her.
    expect(first.flags).toBeGreaterThanOrEqual(HUNT.flags);
    expect(first.rocks.filter((r) => r.flagged).every((r) => r.by === 'ai-lead')).toBe(true);
    expect(first.leadAt).not.toBeNull();
    expect(first.leadAt!).toBeLessThan(HUNT.seconds - 20);
    expect(hd.freeride.fatal).toBeNull();
    // Moxie: twenty and more, of all three kinds, none of it after the clock ran out.
    expect(first.treed).toBeGreaterThanOrEqual(HUNT.goal);
    expect(first.squirrels.filter((q) => q.mode === 'treed').length).toBe(first.treed);
    for (const q of first.squirrels.filter((x) => x.mode === 'treed')) expect(q.treedAt!).toBeLessThanOrEqual(HUNT.seconds + 0.05);
    // Time: the Lead calls her, and she is aboard without having to find the door.
    expect(first.over).toBe(true);
    expect(first.called).toBe(true);
    expect(first.seconds).toBeGreaterThanOrEqual(HUNT.seconds - 0.05);
    expect(hd.stage).toBe('complete');
    const v = hd.runs[0].hunt!;
    expect(v).toMatchObject({ lap: 1, treed: first.treed, flags: first.flags, moxieDone: true, leadDone: true, done: true });
    expect(v.white + v.gray + v.brown).toBe(v.treed);
    expect(v.white).toBeGreaterThan(0);
    expect(v.gray).toBeGreaterThan(0);
    expect(v.brown).toBeGreaterThan(0);
    expect(hd.completion?.title).toBe(`MOXIE TREED ${v.treed} SQUIRRELS!`);
    expect(s.moxie.stamina).toBeGreaterThan(0);
    const facts = heliPanel(appFor(sim));
    expect(facts).toMatch(/Squirrels treed/);
    expect(facts).toMatch(/Rocks flagged/);

    // Done in the time: up again for another run, with new squirrels in the trees.
    expect(stepFor(sim, 120, () => sim.continueFromCompletion().ok)).toBe(true);
    expect(hd.stage).toBe('bonus-offer');
    expect(heliPanel(appFor(sim))).toMatch(/ONE MORE RUN, MOXIE\?/);
    expectOk(sim.acceptBonus(), 'run 2');
    expect(hd.hunt).toBeNull();
    expect(stepFor(sim, 500, () => hd.stage === 'descent')).toBe(true);
    const second = hd.hunt!;
    expect(second.lap).toBe(2);
    expect(second.treed).toBe(0);
    expect(second.flags).toBe(0);
    expect(second.left).toBeGreaterThan(HUNT.seconds - 2);
    expect(second.squirrels.map((q) => `${q.kind}:${Math.round(q.home.x)},${Math.round(q.home.y)}`)).not.toEqual(homes);
    expect(s.control.owner).toBe('moxie');
    huntAsMoxie(sim);
    expect(hd.stage).toBe('complete');
    expect(second.treed).toBeGreaterThanOrEqual(HUNT.goal);
    expect(second.flags).toBeGreaterThanOrEqual(HUNT.flags);

    // Two runs is the day: home to the resort, and the day's count.
    expect(stepFor(sim, 120, () => sim.continueFromCompletion().ok)).toBe(true);
    expect(hd.stage).not.toBe('bonus-offer');
    expect(stepFor(sim, 900, () => hd.stage === 'results')).toBe(true);
    expect(hd.heli.region).toBe('resort');
    expect(hd.hunt).toBeNull();
    const total = hd.runs[0].hunt!.treed + hd.runs[1].hunt!.treed;
    expect(hd.results?.title).toBe('MOXIE’S DAY OFF — THE DAY');
    expect(hd.results?.outcome).toMatch(new RegExp(`Moxie treed ${total} squirrels and the Lead flagged \\d+ rocks in 2 runs; 2 of 2 done in the time`));
    const debrief = heliDebrief(appFor(sim));
    expect(debrief).toMatch(/MOXIE’S DAY OFF/);
    expect(debrief).toMatch(/Run 2/);
    expect(debrief).not.toMatch(/Leadership/);
  }, 240_000);

  it('a run that is not done in the time is not flown again: the Lead calls her at 6:00 and Kai takes them home', () => {
    const sim = toDescent(`${HELI_MOXIE_SEED}-2`);
    const s = sim.state;
    const hd = sim.hd;
    const hunt = hd.hunt!;
    // She sits on the bench at the summit for the whole six minutes.
    const start = { ...s.moxie.pos };
    let leadWaited = false;
    expect(stepFor(sim, HUNT.seconds + 30, () => {
      leadWaited ||= hunt.leadAt !== null && !hunt.over && hd.stage === 'descent';
      return hd.stage === 'complete';
    })).toBe(true);
    // The Lead got to the copter with its five flags and waited there, on the clock, for her.
    expect(leadWaited).toBe(true);
    expect(hunt.flags).toBeGreaterThanOrEqual(HUNT.flags);
    expect(hunt.leadAt!).toBeLessThan(HUNT.seconds);
    expect(hunt.over).toBe(true);
    expect(hunt.seconds).toBeGreaterThanOrEqual(HUNT.seconds - 0.2);
    expect(hunt.seconds).toBeLessThan(HUNT.seconds + 1);
    expect(dist(start, s.moxie.pos)).toBeLessThan(40);
    expect(hunt.treed).toBeLessThan(HUNT.goal);
    const v = hd.runs[0].hunt!;
    expect(v).toMatchObject({ treed: hunt.treed, moxieDone: false, leadDone: true, done: false });
    expect(hd.completion?.title).toBe(`${hunt.treed} OF 20 SQUIRRELS TREED`);
    expect(stepFor(sim, 120, () => sim.continueFromCompletion().ok)).toBe(true);
    expect(hd.stage).not.toBe('bonus-offer');
    expect(hd.bonusReason).toBe(`${hunt.treed} of 20 treed that run`);
    expect(stepFor(sim, 900, () => hd.stage === 'results')).toBe(true);
    expect(hd.results?.outcome).toMatch(/in 1 run; 0 of 1 done in the time/);
  }, 120_000);

  it('her nose has them before her eyes do, and under the snow only close to with her nose down', () => {
    const sim = toDescent(`${HELI_MOXIE_SEED}-3`);
    const s = sim.state;
    const hunt = sim.hd.hunt!;
    // On the bench at the summit the timber is a long way below: nothing on the air yet.
    stepFor(sim, 0.5);
    expect(hunt.scent.strength).toBe(0);
    expect(s.control.moxie.interaction).toMatch(/Nothing on the air/);
    expect(heliPanel(appFor(sim))).toMatch(/Nothing on the air\. Head for the trees\./);
    // Down the line toward the trees: scent comes first, with nothing in sight yet.
    const down = (until: () => boolean): boolean => {
      for (let t = 0; t < 120; t += FRAME) {
        if (until()) return true;
        const to = pointAlong(LINE, closestPointOnPolyline(s.moxie.pos, LINE).along + 200);
        const around = withRegion(WILD_TERRAIN, () => wayAround(s.moxie.pos, to, 3.5));
        sim.setDogInput({ ...normalize(sub(around, s.moxie.pos)), sprint: true });
        sim.step(FRAME);
      }
      return until();
    };
    expect(down(() => hunt.scent.strength > 0)).toBe(true);
    // The first whiff: a long way off, further than she could see any squirrel, and none of them seen.
    expect(hunt.scent.toward).not.toBeNull();
    expect(hunt.scent.distance!).toBeGreaterThan(400);
    expect(hunt.scent.under).toBe(false);
    expect(hunt.squirrels.every((q) => q.seenByMoxie > 0)).toBe(true);
    // A little nearer and it is on her HUD: a bar of scent, and which way.
    expect(down(() => s.control.moxie.clue > 0)).toBe(true);
    sim.setDogInput({ x: 0, y: 0 });
    expect(hunt.scent.distance!).toBeGreaterThan(SQUIRRELS[hunt.squirrels[hunt.scent.id!].kind].sight);
    expect(s.control.moxie.interaction).toMatch(/scent, /);
    expect(heliPanel(appFor(sim))).toMatch(/<b>Nose:<\/b> \w[\w ]* scent, /);
    const m = wildMinimapModel(sim.hd, view(sim), 1, 1.5);
    expect(m.hunt!.scent).not.toBeNull();
  }, 60_000);
});

describe('Moxie’s Day Off: played as the Lead', () => {
  it('the Lead flags rocks by riding up to them, Moxie chases what she sees and what she is sent after, and they board at the copter', () => {
    const sim = toDescent(`${HELI_MOXIE_SEED}-4`);
    const s = sim.state;
    const hd = sim.hd;
    const hunt = hd.hunt!;
    // Still Moxie, with the AI Lead on its way to its first rock: take the Lead over when it is nearly there.
    const near = (): boolean => hunt.rocks.some((r) => !r.flagged && dist(s.player.pos, r.pos) - r.r < 150 && r.pos.y > s.player.pos.y + 20);
    expect(stepFor(sim, 120, near)).toBe(true);
    expect(hunt.flags).toBe(0);
    expectOk(sim.switchCharacter(), 'play the Lead');
    expect(s.control.owner).toBe('lead');
    const rock = hunt.rocks.filter((r) => !r.flagged && r.pos.y > s.player.pos.y).sort((a, b) => dist(a.pos, s.player.pos) - dist(b.pos, s.player.pos))[0];
    expect(sim.checkFlag()).toBe('Ride up to a rock');
    expect(sim.flagRock().ok).toBe(false);
    // Ride up to it: the flag is offered on the interact button, and one press plants it.
    for (let t = 0; t < 30 && sim.checkFlag() !== null; t += FRAME) {
      const to = { x: rock.pos.x, y: rock.pos.y - rock.r - 20 };
      sim.setMoveInput(normalize(sub(to, s.player.pos)));
      sim.setBrake((s.player.ride?.speed ?? 0) > 30);
      sim.step(FRAME);
    }
    expect(sim.checkFlag()).toBeNull();
    const act = sim.currentInteraction();
    expect(act).toMatchObject({ id: 'heli-flag', ok: true });
    expect(act!.label).toBe('Flag the rock');
    sim.interact();
    expect(hunt.flags).toBe(1);
    const flagged = hunt.rocks.filter((r) => r.flagged);
    expect(flagged).toHaveLength(1);
    expect(flagged[0].by).toBe('lead');
    expect(hd.freeride.fatal).toBeNull();
    // The Lead's panel: Moxie's cue, the send and the flag; and the Lead's map shows the rocks still to flag.
    const panel = heliPanel(appFor(sim));
    expect(panel).toMatch(/data-cmd="send-moxie"/);
    expect(panel).toMatch(/data-cmd="flag"/);
    expect(panel).toMatch(/Rocks flagged <b data-hunt-flags>1<\/b> of 5/);
    expect(panel).not.toMatch(/<b>Nose:<\/b>/);
    const m = wildMinimapModel(hd, view(sim), 1, 1.5);
    expect(m.hunt!.rocks.some((r) => !r.flagged)).toBe(true);
    expect(m.hunt!.rocks.filter((r) => r.flagged)).toHaveLength(1);
    expect(m.hunt!.scent).toBeNull();
    // Nothing in sight up here: no sending her after nothing.
    if (sim.checkSendMoxie()) expect(sim.sendMoxie().ok).toBe(false);

    // Down through the timber. Moxie goes after squirrels she sees for herself and ones the Lead sends her after.
    const ride = rideAsLead(sim);
    expect(ride.chased).toBeGreaterThanOrEqual(8);
    expect(ride.sends).toBeGreaterThan(0);
    expect(ride.sentChases).toBeGreaterThan(0);
    expect(ride.chased).toBeGreaterThan(ride.sentChases);
    expect(hunt.treed).toBeGreaterThanOrEqual(10);
    expect(hd.freeride.fatal).toBeNull();
    // Time ran out on the way; the Lead rode on down and boarded them both at the copter.
    expect(hunt.over).toBe(true);
    expect(hunt.chase).toBeNull();
    expect(sim.checkSendMoxie()).not.toBeNull();
    expect(hd.stage).toBe('complete');
    const v = hd.runs[0].hunt!;
    expect(v.treed).toBe(hunt.treed);
    expect(v.flags).toBe(hunt.flags);
    expect(v.leadDone).toBe(hunt.flags >= HUNT.flags);
    expect(hd.completion?.title).toBe(v.done ? `MOXIE TREED ${v.treed} SQUIRRELS!` : v.moxieDone ? `${v.treed} TREED — ${v.flags} OF 5 ROCKS FLAGGED` : `${v.treed} OF 20 SQUIRRELS TREED`);
    // The map remembers every squirrel she treed.
    const end = wildMinimapModel(hd, view(sim), 1, 1.5);
    expect(end.hunt!.squirrels.filter((q) => q.treed)).toHaveLength(hunt.treed);
  }, 240_000);

  it('with the Lead at the controls, Moxie chooses a squirrel only near the Lead, and goes further when sent', () => {
    const sim = toDescent(`${HELI_MOXIE_SEED}-5`);
    const s = sim.state;
    const hunt = sim.hd.hunt!;
    expectOk(sim.switchCharacter(), 'play the Lead');
    stepFor(sim, 1);
    // Nothing near the summit: she is at heel and after nothing.
    expect(hunt.chase).toBeNull();
    expect(sim.checkSendMoxie()).toBe('No squirrel in sight');
    expect(s.moxie.state).toBe('heel');
    // Playing Moxie instead, the Lead cannot be told to send her.
    expectOk(sim.switchCharacter(), 'back to Moxie');
    expect(sim.checkSendMoxie()).toBe('You are Moxie: go yourself');
    expect(sim.checkFlag()).toBe('Switch to the Lead');
  });
});
