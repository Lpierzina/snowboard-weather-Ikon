// MOXIE TAKES POINT, played through the sim as a player plays it. Late afternoon on the Wild Mountain, snow falling
// hard: four snowboarders with no guide and no avalanche gear are under a slide just above the tree line. The Lead,
// Tomas and Moxie fly in, find the slide from the aircraft, and then she has point: only her nose and ears can find
// them. The Lead and Tomas dig where she marks, sled each one to the landing site, and the aircraft lifts them out
// one at a time. Ten minutes, and the storm only gets worse.
import { describe, expect, it } from 'vitest';
import type { App } from '../src/app/app';
import { POINT_PLAYS_KEY, nextPointPlay, resetPointPlays } from '../src/app/heli-store';
import { rescueDaylight, rescueSight, rescueSnow, rescueVeil } from '../src/game/chase/daylight';
import type { Vec } from '../src/sim/geometry';
import { dist, normalize, pointInPolygon, sub } from '../src/sim/geometry';
import { HeliDropSim } from '../src/sim/heli-drop';
import { heliGuests } from '../src/sim/heli-drop-plan';
import { POINT, pointer } from '../src/sim/point-rescue';
import type { PointState } from '../src/sim/point-rescue';
import { HELI_DROP_SEED, HELI_MOXIE_SEED, HELI_POINT_SEED, HELI_TOMAS_SEED, SCENARIOS, isMoxieDay, isPointDay, isTomasDay, scenarioKind } from '../src/sim/scenario';
import { heliDebrief, heliPanel, heliStatus } from '../src/ui/heli-panels';
import { statusBar } from '../src/ui/panels';
import { ScentMemory, scentHudModel } from '../src/ui/scent-hud';
import { wildMinimapModel, wildMinimapText } from '../src/ui/wild-minimap';
import { stepFor } from './heli-drive';

const appFor = (sim: HeliDropSim): App => ({ heli: sim, sim, controllerActive: false, padHud: false, touch: false, seed: HELI_POINT_SEED, playingMoxie: sim.state.control.owner === 'moxie' }) as unknown as App;
const view = (sim: HeliDropSim): Parameters<typeof wildMinimapModel>[1] => ({
  lead: sim.state.player.pos, leadFacing: sim.state.player.facing, moxie: sim.state.moxie.pos, moxieFacing: sim.state.moxie.facing, playing: sim.state.control.owner === 'moxie' ? 'moxie' : 'lead',
});
const FRAME = 1 / 30;
const point = (sim: HeliDropSim): PointState => sim.hd.point as PointState;
/** Everything said on the radio and written in the log so far, for as long as the sim has run. */
const heard = new WeakMap<HeliDropSim, string[]>();
function said(sim: HeliDropSim): string {
  const lines = heard.get(sim) ?? [];
  for (const e of sim.drainEvents()) if (e.kind === 'radio') lines.push(`${e.message.from}: ${e.message.text}`);
  heard.set(sim, lines);
  return [...lines, ...sim.state.timeline.map((e) => e.text)].join(' | ');
}

/** Off the rescue's screen once everyone is in their seat. */
function goHome(sim: HeliDropSim): void {
  expect(stepFor(sim, 60, () => sim.checkContinue() === null)).toBe(true);
  expect(sim.continueFromCompletion().ok).toBe(true);
}

/** Moxie runs to the aircraft, which loads all three. */
function loadUp(sim: HeliDropSim): void {
  for (let t = 0; t < 40 && sim.hd.stage === 'helipad'; t += FRAME) {
    sim.setDogInput({ ...normalize(sub(sim.hd.heli.pos, sim.state.moxie.pos)) });
    sim.step(FRAME);
  }
  sim.setDogInput({ x: 0, y: 0 });
}

/** From the pad to the moment the aircraft is over the mountain and the clock starts. */
function toAirSearch(attempt = 0): HeliDropSim {
  const sim = new HeliDropSim(HELI_POINT_SEED, { attempt });
  loadUp(sim);
  expect(sim.hd.stage).toBe('flight-out');
  expect(stepFor(sim, 300, () => point(sim).phase === 'air-search')).toBe(true);
  return sim;
}

/** On to the debris: she barks at the window all the way along the tree line, as a player who is looking would. */
function toRescue(attempt = 0): HeliDropSim {
  const sim = toAirSearch(attempt);
  for (let t = 0; t < 300 && point(sim).phase !== 'rescue'; t += FRAME) {
    sim.setDogInput({ x: 0, y: 0, bark: Math.floor(t * 2) % 2 === 0 });
    sim.step(FRAME);
  }
  sim.setDogInput({ x: 0, y: 0 });
  expect(point(sim).phase).toBe('rescue');
  return sim;
}

/**
 * The hands on the controls. As Moxie: across the debris row by row at a run, nose down along a scent once she has
 * one, toward a whistle or a shout when that is all she has, a press of Investigate right over someone, and to the
 * holes to help dig once nobody is left to find. As the Lead: to the nearest of her marks nobody has, stand to dig
 * and pack, walk the sled to the landing site. `idle` leaves Moxie sitting where she is.
 */
function play(sim: HeliDropSim, opts: { seconds?: number; until?: () => boolean; idle?: () => boolean; onStep?: () => void } = {}): void {
  const s = sim.state;
  const hd = sim.hd;
  const p = point(sim);
  let cast = 0;
  let tick = 0;
  for (let t = 0; t < (opts.seconds ?? 900) && hd.stage === 'descent'; t += FRAME) {
    if (opts.until?.()) break;
    tick++;
    const m = s.moxie;
    if (s.control.owner === 'moxie') {
      if (opts.idle?.()) sim.setDogInput({ x: 0, y: 0 });
      else if (p.phase !== 'rescue') sim.setDogInput({ ...normalize(sub(hd.heli.pos, m.pos)) });
      else {
        const at = pointer(p.sense);
        if (dist(m.pos, p.site.casts[cast % p.site.casts.length]) < 34) cast++;
        let to: Vec = p.site.casts[cast % p.site.casts.length];
        if (at.toward) to = { x: m.pos.x + at.toward.x * 80, y: m.pos.y + at.toward.y * 80 };
        let over = p.sense.under && p.sense.id !== null;
        if (!p.victims.some((q) => q.status === 'buried')) {
          const holes = p.victims.filter((q) => q.status === 'found' || q.status === 'digging').sort((a, b) => dist(a.hole, m.pos) - dist(b.hole, m.pos));
          if (holes.length) {
            to = holes[0].hole;
            over = dist(m.pos, to) < 24;
          }
        }
        const d = normalize(sub(to, m.pos));
        // The press is a press: down for a frame, up for three.
        sim.setDogInput(over ? { x: 0, y: 0, focus: true, investigate: tick % 4 === 0 } : { x: d.x, y: d.y, focus: !!at.toward && at.what === 'scent', sprint: !at.toward });
      }
    } else {
      const lead = p.rescuers.lead;
      let to = p.site.lz;
      if (lead.carrying === null) {
        const open = p.victims.filter((v) => (v.status === 'found' || v.status === 'digging' || v.status === 'out') && (v.by === null || v.by === 'lead'));
        if (open.length) to = open.sort((a, b) => dist(a.pos, lead.pos) - dist(b.pos, lead.pos))[0].hole;
      }
      sim.setMoveTarget(dist(s.player.pos, to) > 12 ? to : null);
    }
    sim.step(FRAME);
    opts.onStep?.();
  }
  sim.setDogInput({ x: 0, y: 0 });
}

describe('Moxie Takes Point: the scenario', () => {
  it('is on the board, a heli day of its own, with Tomas and nobody else on the manifest', () => {
    const entry = SCENARIOS.find((sc) => sc.seed === HELI_POINT_SEED);
    expect(entry).toBeDefined();
    expect(entry!.title).toMatch(/MOXIE TAKES POINT/);
    expect(entry!.label).toBe('Moxie Takes Point');
    for (const words of [/no guide and no avalanche gear/, /just above the tree line/, /Find the slide from the helicopter/, /you are Moxie/, /One has a radio, two have whistles, one can only shout/,
      /one at a time/, /10 minutes/, /somewhere new every time/, /Switch to the Lead at any time/]) expect(entry!.blurb).toMatch(words);
    expect(scenarioKind(HELI_POINT_SEED)).toBe(scenarioKind(HELI_DROP_SEED));
    expect(isPointDay(HELI_POINT_SEED)).toBe(true);
    expect(isPointDay(` ${HELI_POINT_SEED.toLowerCase()}-3 `)).toBe(true);
    for (const other of [HELI_DROP_SEED, HELI_MOXIE_SEED, HELI_TOMAS_SEED]) expect(isPointDay(other)).toBe(false);
    expect(isMoxieDay(HELI_POINT_SEED)).toBe(false);
    expect(isTomasDay(HELI_POINT_SEED)).toBe(false);
    expect(heliGuests(HELI_POINT_SEED).map((g) => g.name)).toEqual(['Tomas']);
    expect(heliGuests(HELI_POINT_SEED)[0].note).toMatch(/rescue sled/);
  });

  it('starts with the player as Moxie at the pad in the late afternoon, snow coming in, the clock not yet running', () => {
    const sim = new HeliDropSim(HELI_POINT_SEED);
    const hd = sim.hd;
    const p = point(sim);
    expect(hd.pointDay).toBe(true);
    expect(hd.moxieDay).toBe(false);
    expect(hd.tomasDay).toBe(false);
    expect(sim.state.control.owner).toBe('moxie');
    expect(hd.stage).toBe('helipad');
    expect(hd.guests.map((g) => g.name)).toEqual(['Tomas']);
    expect(p.phase).toBe('standby');
    expect(p.left).toBe(POINT.seconds);
    expect(p.victims.map((v) => v.signal).sort()).toEqual(['radio', 'voice', 'whistle', 'whistle']);
    sim.step(0.1);
    expect(hd.hour).toBeGreaterThan(16);
    expect(hd.hour).toBeLessThan(16.6);
    expect(p.seconds).toBe(0);
    // Nothing to check in and no card about how a guided day works: it is a call-out.
    expect(hd.explanation).toBeNull();
    expect(said(sim)).toMatch(/no guide/i);
    expect(said(sim)).toMatch(/10 minutes/);
    expect(said(sim)).toMatch(/somewhere just above the tree line/i);
    const panel = heliPanel(appFor(sim));
    expect(panel).toMatch(/Moxie Takes Point · Resort helipad/);
    expect(panel).toMatch(/You are Moxie\. Run to the helicopter/);
    expect(panel).toMatch(/no guide and no avalanche gear/);
    expect(panel).toMatch(/only Moxie’s nose and ears can find them\. 10:00/);
    expect(panel.match(/heli__sig--/g)).toHaveLength(4);
    expect(panel).toMatch(/data-cmd="load-up"/);
    expect(heliStatus(appFor(sim))).toMatch(/Snow coming in/);
    expect(heliStatus(appFor(sim))).not.toMatch(/Landing zones open/);
    // The button does what her run to the door does.
    expect(sim.loadUp().ok).toBe(true);
    expect(hd.stage).toBe('flight-out');
    expect(said(sim)).toMatch(/Tomas, Moxie, Lead/);
  });

  it('has no group to order, no probe and no transceiver search, and Moxie needs no sending', () => {
    const sim = toRescue();
    expect(sim.orderGroup('hold').ok).toBe(false);
    expect(sim.checkGroupOrder('follow')).toMatch(/Tomas knows his job/);
    expect(sim.abilities().every((a) => !a.ok)).toBe(true);
    expect(sim.abilities().find((a) => a.id === 'probe')?.reason).toMatch(/only Moxie can find them/);
    expect(sim.checkMoxieSearch(null)).toMatch(/Moxie has point/);
    expect(sim.currentInteraction()).toBeNull();
  });
});

describe('Moxie Takes Point: find the slide from the copter', () => {
  it('the clock starts over the mountain; nothing is in sight at first, and a bark at nothing is only a bark', () => {
    const sim = toAirSearch();
    const p = point(sim);
    const hd = sim.hd;
    expect(hd.region).toBe('wild');
    expect(hd.leadAboard && hd.moxieAboard).toBe(true);
    expect(p.seconds).toBeLessThan(1);
    expect(p.inSight).toBe(false);
    expect(p.spotted).toBe(false);
    expect(dist(hd.heli.pos, p.site.centre)).toBeGreaterThan(POINT.spot.bark);
    expect(said(sim)).toMatch(/the clock is running: 10 minutes/);
    expect(said(sim)).not.toMatch(new RegExp(p.site.where));
    // Nobody is told which part of the mountain: only that it is on the tree line.
    expect(sim.spotSlide()).toEqual({ ok: false, reason: 'Nothing in sight yet' });
    expect(p.spotted).toBe(false);
    expect(sim.checkSkip()).toMatch(/Eyes out/);
    expect(sim.characterSwitchBlock()).toMatch(/in the helicopter/);
    const panel = heliPanel(appFor(sim));
    expect(panel).toMatch(/Find the slide!/);
    expect(panel).toMatch(/data-cmd="spot"/);
    expect(panel).toMatch(/data-point-phase="air-search"/);
    // The map has nothing to show of it yet.
    const m = wildMinimapModel(hd, view(sim), 1, 1.5);
    expect(m.rescue?.slide).toBeNull();
    expect(m.rescue?.site).toBeNull();
    expect(wildMinimapText(m).join(' | ')).toMatch(/Slide not found yet/);
    stepFor(sim, 5);
    expect(p.seconds).toBeGreaterThan(4);
    expect(p.left).toBeLessThan(POINT.seconds - 4);
  });

  it('Moxie’s bark with the debris in sight is the find, and Kai puts them down beside the toe', () => {
    const sim = toAirSearch();
    const p = point(sim);
    expect(stepFor(sim, 200, () => p.inSight)).toBe(true);
    expect(p.spotted).toBe(false);
    expect(dist(sim.hd.heli.pos, p.site.centre)).toBeLessThanOrEqual(POINT.spot.bark * p.storm.sight + 20);
    // In sight, the map draws it; until she says so nobody is going anywhere.
    expect(wildMinimapModel(sim.hd, view(sim), 1, 1.5).rescue?.slide).not.toBeNull();
    sim.setDogInput({ x: 0, y: 0, bark: true });
    sim.step(0.1);
    sim.setDogInput({ x: 0, y: 0 });
    expect(p.spotted).toBe(true);
    expect(p.spottedBy).toBe('moxie');
    expect(p.phase).toBe('landing');
    expect(said(sim)).toMatch(/Good dog! I have it/);
    expect(heliPanel(appFor(sim))).toMatch(/Moxie saw it first/);
    expect(sim.checkSpot()).toMatch(/The slide is found/);
    const at = p.spottedAt as number;
    expect(stepFor(sim, 120, () => p.phase === 'rescue')).toBe(true);
    expect(sim.hd.stage).toBe('descent');
    expect(sim.hd.heli.at).toBe('slide-lz');
    expect(dist(sim.hd.heli.pos, p.site.lz)).toBeLessThan(5);
    expect(p.seconds).toBeLessThan(at + 40);
    // Everyone is out on the snow by the aircraft, and she is the one being played.
    expect(sim.state.control.owner).toBe('moxie');
    expect(dist(sim.state.moxie.pos, p.site.lz)).toBeLessThan(90);
    expect(dist(sim.state.player.pos, p.site.lz)).toBeLessThan(90);
    expect(dist(sim.hd.guests[0].pos, p.site.lz)).toBeLessThan(90);
    expect(said(sim)).toMatch(/on the radio from under the snow/);
  });

  it('with no bark the crew go straight over it, and only pick it out on the way back along the line: time she would have saved', () => {
    let lost = 0;
    for (const attempt of [0, 2, 5]) {
      const quiet = toAirSearch(attempt);
      const p = point(quiet);
      expect(stepFor(quiet, 200, () => p.inSight)).toBe(true);
      const inSight = p.seconds;
      // Over it and on, with nobody saying anything.
      expect(stepFor(quiet, 8)).toBe(true);
      expect(p.spotted).toBe(false);
      expect(stepFor(quiet, 300, () => p.spotted)).toBe(true);
      expect(p.spottedBy).toBe('crew');
      expect(dist(quiet.hd.heli.pos, p.site.centre)).toBeLessThanOrEqual(POINT.spot.crew + 20);
      expect(said(quiet)).toMatch(/End of the mountain and nothing\. Coming back along it/);
      expect(said(quiet)).toMatch(/There! Debris, just above the trees/);
      const barked = point(toRescue(attempt));
      expect(barked.spottedBy).toBe('moxie');
      expect(barked.spottedAt as number).toBeLessThan(inSight + 1.5);
      lost += (p.spottedAt as number) - (barked.spottedAt as number);
    }
    // Most of a minute, some plays; never nothing.
    expect(lost / 3).toBeGreaterThan(20);
  });

  it('a bark just after going over it still counts; one from far down the line does not', () => {
    const sim = toAirSearch();
    const p = point(sim);
    expect(stepFor(sim, 200, () => p.inSight)).toBe(true);
    // On past it, until it is well behind.
    expect(stepFor(sim, 60, () => dist(sim.hd.heli.pos, p.site.centre) > POINT.spot.bark * p.storm.sight * POINT.spot.behind + 30)).toBe(true);
    expect(sim.spotSlide()).toEqual({ ok: false, reason: 'Too far behind now' });
    const late = toAirSearch();
    const q = point(late);
    expect(stepFor(late, 200, () => q.inSight)).toBe(true);
    expect(stepFor(late, 60, () => dist(late.hd.heli.pos, q.site.centre) > POINT.spot.bark * q.storm.sight + 60 && Math.abs(late.hd.heli.pos.x - q.site.centre.x) > 300)).toBe(true);
    expect(late.spotSlide().ok).toBe(true);
    expect(q.spottedBy).toBe('moxie');
  });
});

describe('Moxie Takes Point: played as Moxie', () => {
  it('she finds all four, the Lead and Tomas dig and sled them, the aircraft lifts them one at a time, and all are out inside the ten minutes', () => {
    const sim = toRescue();
    const hd = sim.hd;
    const p = point(sim);
    const start = { snow: sim.state.weather.snowRate, sight: sim.state.weather.visibility, wind: sim.state.weather.windKmh, hour: hd.hour };
    let most = 0;
    let liftsAway = 0;
    let wasAway = false;
    const digs: number[] = [];
    play(sim, {
      onStep: () => {
        // Never more than one aboard the shuttle.
        if (p.lift.carrying !== null) most = Math.max(most, 1);
        const away = p.lift.phase === 'outbound';
        if (away && !wasAway) liftsAway++;
        wasAway = away;
        for (const v of p.victims) if (v.status === 'digging' && !digs.includes(v.id)) digs.push(v.id);
      },
    });
    expect(hd.stage).toBe('complete');
    const r = hd.runs[0].point!;
    expect(r.allSaved).toBe(true);
    expect(r.saved).toBe(4);
    expect(r.calledOff).toBe(false);
    expect(r.seconds).toBeLessThan(POINT.seconds);
    // It is not a walk-over: the best part of five minutes at the least.
    expect(r.seconds).toBeGreaterThan(240);
    expect(r.spottedBy).toBe('moxie');
    expect(digs).toHaveLength(4);
    for (const v of r.victims) {
      expect(v.status).toBe('saved');
      expect(v.foundAt as number).toBeLessThan(v.outAt as number);
      expect(v.outAt as number).toBeLessThan(v.savedAt as number);
    }
    for (const v of p.victims) expect(v.foundBy).toBe('moxie');
    // One at a time: every lift but the last is a flight to the valley and back, and they are well apart.
    const saves = r.victims.map((v) => v.savedAt as number).sort((a, b) => a - b);
    expect(liftsAway).toBeGreaterThanOrEqual(3);
    expect(most).toBe(1);
    for (let i = 1; i < saves.length; i++) expect(saves[i] - saves[i - 1]).toBeGreaterThan(20);
    expect(hd.completion?.title).toMatch(/^ALL FOUR SAVED — \d:\d\d TO SPARE$/);
    // The weather got worse the whole time they were at it.
    expect(sim.state.weather.snowRate).toBeGreaterThan(start.snow + 0.15);
    expect(sim.state.weather.visibility).toBeLessThan(start.sight - 0.1);
    expect(sim.state.weather.windKmh).toBeGreaterThan(start.wind + 5);
    expect(hd.hour).toBeGreaterThan(start.hour);
    const done = heliPanel(appFor(sim));
    expect(done).toMatch(/ALL FOUR SAVED/);
    expect(done).toMatch(/Found by Moxie<\/dt><dd>4 of 4/);
    expect(done.match(/data-status="saved"/g)).toHaveLength(4);
    // No second drop on a call-out: straight home, and the trip's verdict.
    goHome(sim);
    expect(hd.stage).toBe('return-flight');
    expect(hd.bonus).toBe('unavailable');
    expect(stepFor(sim, 600, () => hd.stage === 'results')).toBe(true);
    expect(hd.results?.title).toBe('MOXIE TAKES POINT — THE RESCUE');
    expect(hd.results?.outcome).toMatch(/All four found, dug out and flown out, with \d:\d\d to spare/);
    const debrief = heliDebrief(appFor(sim));
    expect(debrief).toMatch(/MOXIE TAKES POINT/);
    expect(debrief).toMatch(/<b>4\/4<\/b><span>Flown out/);
    expect(debrief).toMatch(/A new slide, somewhere else on the tree line/);
    expect(debrief).toMatch(/The rescue<\/h2>/);
  }, 60_000);

  it('nobody but Moxie finds anyone: left sitting, nothing is ever marked, and the Lead and Tomas stand by her', () => {
    const sim = toRescue();
    const p = point(sim);
    play(sim, { seconds: 150, idle: () => true });
    expect(p.victims.every((v) => v.status === 'buried' && v.foundAt === null && v.dig === 0)).toBe(true);
    expect(p.rescuers.lead.task).toBe('follow');
    expect(p.rescuers.tomas.task).toBe('follow');
    expect(sim.hd.aiLead || p.rescuers.lead.status).toMatch(/Keeping up with Moxie/);
    expect(dist(sim.state.player.pos, sim.state.moxie.pos)).toBeLessThan(140);
  });

  it('her nose and ears are on the panel, the map and the ring on the snow, and say no more than she has', () => {
    const sim = toRescue();
    const p = point(sim);
    const s = sim.state;
    let panel = heliPanel(appFor(sim));
    expect(panel).toMatch(/Moxie Takes Point · on the debris/);
    expect(panel).toMatch(/Found <b data-point-found>0<\/b> of 4 · flown out <b data-point-saved>0<\/b> of 4/);
    expect(panel.match(/Not found/g)).toHaveLength(4);
    expect(panel).toMatch(/Nose &amp; ears:/);
    expect(panel).toMatch(/on the radio:/);
    expect(panel).not.toMatch(/You cannot find them/);
    // Until she marks one, the map knows where the slide is and nothing about who is where under it.
    let m = wildMinimapModel(sim.hd, view(sim), 1, 1.5);
    expect(m.rescue?.victims).toEqual([]);
    expect(m.rescue?.found).toBe(0);
    expect(m.rescue?.slide).not.toBeNull();
    expect(m.rescue?.site).not.toBeNull();
    // On to a scent with a direction: all three say the same.
    play(sim, { seconds: 200, until: () => { const at = pointer(p.sense); return at.what === 'scent' && !!at.toward; } });
    const at = pointer(p.sense);
    expect(at.what).toBe('scent');
    expect(s.control.moxie.interaction).toMatch(/scent, /);
    expect(s.control.moxie.clue).toBeGreaterThan(0.4);
    m = wildMinimapModel(sim.hd, view(sim), 1, 1.5);
    expect(m.rescue?.scent?.strength).toBeCloseTo(at.strength, 5);
    const ring = scentHudModel({
      now: 0, pos: s.moxie.pos, facing: s.moxie.facing, noseDown: true, clue: s.control.moxie.clue, dig: 0, investigate: false, hunt: null,
      rescue: { what: at.what, strength: at.strength, toward: at.toward, distance: at.distance, under: at.under, left: 4, over: false, helping: false }, memory: new ScentMemory(),
    });
    expect(ring.mode).toBe('rescue');
    expect(ring.title).toMatch(/scent/i);
    expect(ring.toward).toEqual(at.toward);
    expect(ring.inferred).toBe(false);
    expect(ring.presence).toBeGreaterThan(0.7);
    // Right over them, a press digs, and that is the mark.
    play(sim, { seconds: 200, until: () => p.victims.some((v) => v.foundAt !== null) });
    const found = p.victims.find((v) => v.foundAt !== null)!;
    expect(found.foundBy).toBe('moxie');
    expect(dist(s.moxie.pos, found.hole)).toBeLessThan(POINT.scent.pin + 12);
    expect(said(sim)).toMatch(/Moxie’s marked one!/);
    m = wildMinimapModel(sim.hd, view(sim), 1, 1.5);
    expect(m.rescue?.victims.map((v) => v.id)).toEqual([found.id]);
    expect(wildMinimapText(m).join(' | ')).toMatch(/found 1\/4 · saved 0\/4/);
    panel = heliPanel(appFor(sim));
    expect(panel).toMatch(/Found <b data-point-found>1<\/b> of 4/);
    expect(panel.match(/Not found/g)).toHaveLength(3);
  });

  it('the ring on the snow: a whistle is a bearing and no distance, right over someone is Investigate, and it goes when the search is over', () => {
    const base = { now: 0, pos: { x: 100, y: 100 }, facing: { x: 1, y: 0 }, noseDown: false, clue: 0, dig: 0, investigate: false, hunt: null, memory: new ScentMemory() };
    const rescue = { what: null, strength: 0, toward: null, distance: null, under: false, left: 4, over: false, helping: false } as const;
    const nothing = scentHudModel({ ...base, rescue });
    expect(nothing.title).toBe('Nothing yet');
    expect(nothing.detail).toBe('nose down smells further');
    expect(nothing.toward).toBeNull();
    expect(nothing.presence).toBeGreaterThan(0);
    const whistle = scentHudModel({ ...base, rescue: { ...rescue, what: 'whistle', strength: 0.6, toward: { x: 0, y: 1 } } });
    expect(whistle.title).toBe('Whistle');
    expect(whistle.detail).toBe('right');
    expect(whistle.distance).toBeNull();
    expect(whistle.spot).toBeNull();
    expect(whistle.inferred).toBe(true);
    const shout = scentHudModel({ ...base, rescue: { ...rescue, what: 'voice', strength: 0.3, toward: { x: 1, y: 0 } } });
    expect(shout.title).toBe('A shout');
    expect(shout.detail).toBe('ahead');
    const faint = scentHudModel({ ...base, noseDown: true, rescue: { ...rescue, what: 'scent', strength: 0.2 } });
    expect(faint.title).toBe('Faint scent');
    expect(faint.detail).toBe('cast about');
    const strong = scentHudModel({ ...base, noseDown: true, rescue: { ...rescue, what: 'scent', strength: 0.8, toward: { x: 0, y: -1 }, distance: 20 } });
    expect(strong.title).toBe('Very strong scent');
    expect(strong.detail).toMatch(/^left · \d+ m$/);
    expect(strong.spot).toEqual({ x: 100, y: 80 });
    const under = scentHudModel({ ...base, noseDown: true, rescue: { ...rescue, what: 'scent', strength: 0.95, distance: 6, under: true } });
    expect(under.title).toBe('Right under you!');
    expect(under.detail).toBe('dig: Investigate');
    expect(under.here).toBe(true);
    expect(scentHudModel({ ...base, rescue: { ...rescue, left: 0 } }).title).toBe('All found');
    expect(scentHudModel({ ...base, rescue: { ...rescue, left: 0, helping: true } }).title).toBe('Digging');
    expect(scentHudModel({ ...base, rescue: { ...rescue, over: true } }).presence).toBe(0);
  });
});

describe('Moxie Takes Point: played as the Lead', () => {
  it('either of them is the player’s at any moment on the debris, and not in the aircraft', () => {
    const sim = toRescue();
    expect(sim.characterSwitchBlock()).toBeNull();
    expect(sim.switchCharacter().ok).toBe(true);
    expect(sim.state.control.owner).toBe('lead');
    expect(sim.switchCharacter().ok).toBe(true);
    expect(sim.state.control.owner).toBe('moxie');
  });

  it('Moxie searches on her own and finds all four; the Lead digs by standing at her marks, hauls a sled, and all four are saved', () => {
    const sim = toRescue(1);
    const hd = sim.hd;
    const p = point(sim);
    expect(sim.switchCharacter().ok).toBe(true);
    let ledTow = false;
    let ledDig = false;
    let panel = '';
    const tomasSaid: string[] = [];
    play(sim, {
      onStep: () => {
        if (!tomasSaid.includes(sim.state.tomas.status)) tomasSaid.push(sim.state.tomas.status);
        if (p.rescuers.lead.task === 'dig') ledDig = true;
        if (p.rescuers.lead.carrying !== null) ledTow = true;
        if (!panel && p.rescuers.lead.task === 'dig') panel = heliPanel(appFor(sim));
      },
    });
    expect(hd.stage).toBe('complete');
    const r = hd.runs[0].point!;
    expect(r.allSaved).toBe(true);
    expect(r.seconds).toBeLessThan(POINT.seconds);
    for (const v of p.victims) expect(v.foundBy).toBe('moxie');
    expect(ledDig).toBe(true);
    expect(ledTow).toBe(true);
    // Tomas's card had said what he was at, and says he is aboard at the end.
    expect(tomasSaid.some((t) => /^Digging/.test(t))).toBe(true);
    expect(tomasSaid.some((t) => /^Towing \w+ to the landing site$/.test(t))).toBe(true);
    expect(sim.state.tomas.status).toBe('Aboard with the sleds');
    expect(panel).toMatch(/You cannot find them: she can/);
    expect(panel).toMatch(/<b>Moxie:<\/b>/);
    expect(panel).toMatch(/Your ears:/);
    expect(panel).not.toMatch(/Nose &amp; ears/);
    expect(hd.completion?.title).toMatch(/^ALL FOUR SAVED/);
  }, 60_000);
});

describe('Moxie Takes Point: the storm wins', () => {
  it('ten minutes and nobody found: the search is called off, everyone is pulled out and nobody is saved', () => {
    const sim = toRescue(2);
    const hd = sim.hd;
    const p = point(sim);
    const marks: number[] = [];
    let lastLeft = p.left;
    play(sim, {
      idle: () => !p.calledOff,
      onStep: () => {
        for (const mark of [300, 120, 60]) if (lastLeft > mark && p.left <= mark) marks.push(mark);
        lastLeft = p.left;
      },
    });
    expect(marks).toEqual([300, 120, 60]);
    expect(p.calledOff).toBe(true);
    expect(hd.stage).toBe('complete');
    const r = hd.runs[0].point!;
    expect(r).toMatchObject({ saved: 0, found: 0, dugOut: 0, calledOff: true, allSaved: false, seconds: POINT.seconds });
    expect(r.victims.every((v) => v.status === 'lost')).toBe(true);
    expect(hd.completion?.title).toBe('SEARCH CALLED OFF');
    expect(said(sim)).toMatch(/Search called off at 10:00/);
    expect(said(sim)).toMatch(/Five minutes/);
    expect(said(sim)).toMatch(/One minute, and then I’m pulling you all out/);
    expect(said(sim)).toMatch(/has stopped answering the radio/);
    // The weather at the end: all the snow there is, and very little to see.
    expect(p.storm.k).toBe(1);
    expect(sim.state.weather.snowRate).toBeGreaterThan(0.99);
    expect(sim.state.weather.visibility).toBeLessThan(0.48);
    const panel = heliPanel(appFor(sim));
    expect(panel).toMatch(/SEARCH CALLED OFF/);
    expect(panel.match(/data-status="lost"/g)).toHaveLength(4);
    goHome(sim);
    expect(stepFor(sim, 600, () => hd.stage === 'results')).toBe(true);
    expect(hd.results?.outcome).toMatch(/0 of 4 flown out before the storm shut the mountain\. The search for the other 4 was called off/);
    expect(said(sim)).toMatch(/I can’t stay over this mountain another minute/);
  }, 60_000);

  it('one found before she is left sitting: that one is flown out, and the search for the rest is called off', () => {
    const sim = toRescue(3);
    const hd = sim.hd;
    const p = point(sim);
    play(sim, { idle: () => p.victims.some((v) => v.foundAt !== null) && !p.calledOff });
    expect(hd.stage).toBe('complete');
    const r = hd.runs[0].point!;
    expect(r.calledOff).toBe(true);
    expect(r.found).toBe(1);
    expect(r.saved).toBe(1);
    expect(r.inTime).toBe(1);
    expect(r.victims.filter((v) => v.status === 'lost')).toHaveLength(3);
    expect(hd.completion?.title).toBe('1 OF 4 SAVED — SEARCH CALLED OFF');
    // The four of them head the run's screen: one with the times she was found, dug out and flown, three never reached.
    const screen = heliPanel(appFor(sim));
    expect(screen.indexOf('heli__rescued')).toBeGreaterThan(0);
    expect(screen.indexOf('heli__rescued')).toBeLessThan(screen.indexOf('Found by Moxie'));
    expect(screen).toMatch(/<th>Rider<\/th><th>Had<\/th><th>Found<\/th><th>Out<\/th><th>Flown out<\/th>/);
    expect(screen.match(/<tr data-status="lost"><th>\w+<\/th><td>\w+<\/td><td>—<\/td><td>—<\/td><td>Not reached<\/td><\/tr>/g)).toHaveLength(3);
    expect(screen.match(/<tr data-status="saved"><th>\w+<\/th><td>\w+<\/td><td>\d:\d\d<\/td><td>\d:\d\d<\/td><td>\d:\d\d<\/td><\/tr>/g)).toHaveLength(1);
    goHome(sim);
    expect(stepFor(sim, 600, () => hd.stage === 'results')).toBe(true);
    expect(hd.results?.outcome).toMatch(/1 of 4 flown out before the storm shut the mountain\. The search for the other 3 was called off/);
  }, 60_000);

  it('a hole being dug when time runs out is finished, and whoever comes out of it goes home with the party', () => {
    const sim = toRescue(0);
    const hd = sim.hd;
    const p = point(sim);
    // She sits for most of the ten minutes, then finds one with too little time left to fly them out on the clock.
    play(sim, { idle: () => p.seconds < 560 || (p.victims.some((v) => v.foundAt !== null) && !p.calledOff) });
    expect(hd.stage).toBe('complete');
    const r = hd.runs[0].point!;
    expect(r.calledOff).toBe(true);
    expect(r.found).toBe(1);
    const one = r.victims.find((v) => v.foundAt !== null)!;
    expect(one.foundAt as number).toBeGreaterThan(560);
    expect(one.foundAt as number).toBeLessThan(POINT.seconds);
    expect(one.outAt as number).toBeGreaterThan(POINT.seconds);
    expect(one.outAt as number).toBeLessThanOrEqual(POINT.seconds + POINT.overtime + 1);
    expect(one.status).toBe('saved');
    expect(r.saved).toBe(1);
    // Saved, and not inside the ten minutes.
    expect(r.inTime).toBe(0);
    expect(hd.completion?.title).toBe('1 OF 4 SAVED — SEARCH CALLED OFF');
  }, 60_000);
});

describe('Moxie Takes Point: played again', () => {
  it('the slide and the four are somewhere else on every play, and the same play is the same rescue', () => {
    const plays = [0, 1, 2, 3, 4, 5].map((attempt) => point(new HeliDropSim(HELI_POINT_SEED, { attempt })));
    expect(new Set(plays.map((p) => p.site.index)).size).toBe(6);
    for (let i = 1; i < plays.length; i++) {
      expect(Math.abs(plays[i].site.toe.x - plays[i - 1].site.toe.x)).toBeGreaterThan(400);
      for (const v of plays[i].victims) expect(pointInPolygon(v.pos, plays[i - 1].site.deposit)).toBe(false);
    }
    const again = point(new HeliDropSim(HELI_POINT_SEED, { attempt: 3 }));
    expect(again.site.index).toBe(plays[3].site.index);
    expect(again.victims.map((v) => v.pos)).toEqual(plays[3].victims.map((v) => v.pos));
    // With no count given it is the first play.
    expect(point(new HeliDropSim(HELI_POINT_SEED)).site.index).toBe(plays[0].site.index);
  });

  it('the count of plays is kept on the device, and moves on even where it cannot be kept', () => {
    resetPointPlays();
    const kept = new Map<string, string>();
    const storage = { getItem: (k: string) => kept.get(k) ?? null, setItem: (k: string, v: string) => { kept.set(k, v); }, removeItem: (k: string) => { kept.delete(k); } };
    expect(nextPointPlay(storage)).toBe(0);
    expect(nextPointPlay(storage)).toBe(1);
    expect(kept.get(POINT_PLAYS_KEY)).toBe('2');
    // Another visit on the same device carries on from there.
    resetPointPlays();
    expect(nextPointPlay(storage)).toBe(2);
    // No storage, or storage that throws, or nonsense in it: this page's own count does.
    resetPointPlays();
    expect(nextPointPlay(null)).toBe(0);
    expect(nextPointPlay(null)).toBe(1);
    const broken = { getItem: () => { throw new Error('no'); }, setItem: () => { throw new Error('no'); }, removeItem: () => {} };
    expect(nextPointPlay(broken)).toBe(2);
    kept.set(POINT_PLAYS_KEY, 'soon');
    resetPointPlays();
    expect(nextPointPlay(storage)).toBe(0);
    expect(kept.get(POINT_PLAYS_KEY)).toBe('1');
    resetPointPlays();
  });
});

describe('Moxie Takes Point: the bonus round', () => {
  /** The rescue played through to the moment the fourth is aboard and the aircraft leaves with them. */
  function toBonus(attempt = 0): HeliDropSim {
    const sim = toRescue(attempt);
    play(sim, { until: () => point(sim).phase !== 'rescue' });
    expect(point(sim).phase).toBe('bonus');
    return sim;
  }
  /**
   * Moxie after the nearest squirrel that is not up a tree yet, flat out; or sat where she is. Pulled up dead against
   * something with the stick held, as a player would she hops it, and if that does not free her, steps off to one
   * side for a moment and goes on: the timber has its dead ends, a fallen trunk's root end hard against a tree.
   */
  function chase(sim: HeliDropSim, opts: { seconds: number; until?: () => boolean; sit?: boolean; onStep?: () => void }): void {
    const m = sim.state.moxie;
    let mark = { ...m.pos };
    let stalled = 0;
    let aside = 0;
    let side = 1;
    for (let t = 0; t < opts.seconds && sim.hd.stage === 'descent'; t += FRAME) {
      if (opts.until?.()) break;
      const left = (sim.hd.hunt?.squirrels ?? []).filter((q) => q.mode !== 'treed').sort((a, b) => dist(a.pos, m.pos) - dist(b.pos, m.pos));
      if (opts.sit || !left.length || sim.hd.hunt?.over) {
        sim.setDogInput({ x: 0, y: 0 });
        stalled = 0;
      } else {
        const to = normalize(sub(left[0].pos, m.pos));
        // Half a second with the stick held and no more than a step made: stalled.
        if (dist(m.pos, mark) > 3) {
          mark = { ...m.pos };
          stalled = 0;
        } else stalled += FRAME;
        if (stalled > 1.5 && aside <= 0) {
          aside = 0.6;
          side = -side;
          stalled = 0;
        }
        const go = aside > 0 ? { x: -to.y * side - to.x * 0.4, y: to.x * side - to.y * 0.4 } : to;
        aside -= FRAME;
        sim.setDogInput({ ...normalize(go), sprint: true, jump: stalled > 0.5 && stalled < 0.5 + FRAME * 1.5 });
      }
      sim.step(FRAME);
      opts.onStep?.();
    }
    sim.setDogInput({ x: 0, y: 0 });
  }

  it('with all four aboard and weather to spare, the last is flown down, and the timber under the slide is Moxie’s until every squirrel is up a tree', () => {
    const sim = toBonus(0);
    const hd = sim.hd;
    const p = point(sim);
    const hunt = hd.hunt!;
    // All four are saved, and that is when the rescue's own clock is read: the weather's goes on.
    expect(p.saved).toBe(4);
    expect(p.allOutAt).toBeCloseTo(p.seconds, 1);
    expect(p.left).toBeGreaterThan(POINT.bonus.least);
    expect(p.calledOff).toBe(false);
    expect(hd.stage).toBe('descent');
    // The fourth goes down to the aid tent like the other three, alone.
    expect(p.lift.phase).toBe('outbound');
    expect(p.lift.carrying).not.toBeNull();
    expect(said(sim)).toMatch(/That’s all four! I’ll run \w+ down to the aid tent and come back for you three\. The weather gives us \d:\d\d, no more/);
    expect(said(sim)).toMatch(/You found every one of them\. Good dog! There are squirrels in that timber below us: go on, go and get them!/);
    expect(said(sim)).toMatch(/All four aboard \d:\d\d in/);
    // Squirrels in the timber under the slide: no count to reach, no rocks to flag, none out on the open snow.
    expect(hunt.bonus).toBe(true);
    expect(hunt.over).toBe(false);
    expect(hunt.squirrels.length).toBeGreaterThanOrEqual(10);
    expect(hunt.squirrels.length).toBeLessThanOrEqual(POINT.bonus.population);
    expect(hunt.rocks).toHaveLength(0);
    for (const q of hunt.squirrels) {
      expect(q.field).toBe(false);
      expect(q.home.y).toBeGreaterThan(p.site.toe.y);
      expect(Math.abs(q.home.x - p.site.toe.x)).toBeLessThan(POINT.bonus.wide + 460);
      expect(pointInPolygon(q.pos, p.site.deposit)).toBe(false);
    }
    expect(new Set(hunt.squirrels.map((q) => q.kind)).size).toBe(3);

    // What the player is shown: the bonus, the weather's clock, and her nose on squirrels now.
    const app = appFor(sim);
    const panel = heliPanel(app);
    expect(panel).toMatch(/data-point-phase="bonus"/);
    expect(panel).toMatch(/data-point-bonus="on"/);
    expect(panel).toMatch(/All four are out · \d:\d\d of weather left/);
    expect(panel).toMatch(/Squirrels treed <b data-bonus-treed>0<\/b>/);
    expect(panel).toMatch(/<b>Nose:<\/b>/);
    expect(panel).toMatch(/run back to it to finish early/);
    expect(panel.match(/data-status="saved"/g)).toHaveLength(4);
    expect(panel).not.toMatch(/Nose &amp; ears/);
    expect(statusBar(app)).toMatch(/Bonus · treed 0<\/span><b id="hunt-clock">\d:\d\d<\/b>/);
    const m = wildMinimapModel(hd, view(sim), 1, 1.5);
    expect(m.hunt?.bonus).toBe(true);
    expect(wildMinimapText(m).join(' | ')).toMatch(/^Bonus · \d:\d\d · treed 0 · all four out \| Lead · \d+ m · Landing site · \d+ m$/);
    // The debris and the landing site are still on her map.
    expect(m.rescue?.slide).not.toBeNull();

    // The storm does not stop for it, and the Lead and Tomas wait at the pad.
    const k = p.storm.k;
    const left = p.left;
    chase(sim, { seconds: 6, sit: true });
    expect(p.phase).toBe('bonus');
    expect(p.left).toBeLessThan(left - 5);
    expect(p.storm.k).toBeGreaterThan(k);
    expect(hunt.left).toBe(p.left);
    for (const id of ['lead', 'tomas'] as const) {
      expect(p.rescuers[id].task).toBe('board');
      expect(p.rescuers[id].status).toBe('At the landing site, watching Moxie go');
    }
    expect(heliPanel(appFor(sim))).toMatch(/Flying \w+ to the valley|At the aid tent in the valley|On its way back for the three of you/);

    // Into the trees after them.
    const toasts: string[] = [];
    let scented = false;
    let nose = '';
    chase(sim, {
      seconds: 400,
      until: () => p.phase !== 'bonus',
      onStep: () => {
        for (const e of sim.drainEvents()) {
          if (e.kind === 'toast') toasts.push(e.text);
          else if (e.kind === 'radio') heard.set(sim, [...(heard.get(sim) ?? []), `${e.message.from}: ${e.message.text}`]);
        }
        if (hunt.scent.strength > 0.3 && !scented) {
          scented = true;
          nose = sim.state.control.moxie.interaction;
          // Her scent ring is the hunt's, not the rescue's.
          const ring = scentHudModel({
            now: 1, pos: sim.state.moxie.pos, facing: sim.state.moxie.facing, noseDown: false, clue: 0, dig: 0, investigate: false,
            hunt: { strength: hunt.scent.strength, toward: hunt.scent.toward, distance: hunt.scent.distance, under: hunt.scent.under, over: hunt.over }, rescue: null, memory: new ScentMemory(),
          });
          expect(ring.mode).toBe('hunt');
          expect(ring.presence).toBeGreaterThan(0.6);
        }
      },
    });
    expect(scented).toBe(true);
    expect(nose).not.toMatch(/helicopter|All four/);
    expect(toasts.some((t) => /^Treed a (white|gray|brown) squirrel · 1 for the bonus$/.test(t))).toBe(true);
    expect(toasts.some((t) => / of 20$/.test(t))).toBe(false);
    // Every one of them up a tree before the weather shut: that ends it.
    expect(p.phase).toBe('wrap-up');
    expect(p.seconds).toBeLessThan(POINT.seconds);
    expect(p.bonus).toMatchObject({ treed: hunt.squirrels.length, ended: 'all' });
    expect(p.bonus!.white + p.bonus!.gray + p.bonus!.brown).toBe(p.bonus!.treed);
    expect(hunt.over).toBe(true);
    expect(toasts.some((t) => /^Every squirrel on the hill is up a tree/.test(t))).toBe(true);
    expect(said(sim)).toMatch(/That’s every squirrel in the timber, Moxie: \d+ of them! Come on in, girl/);
    const done = heliPanel(appFor(sim));
    expect(done).toMatch(/data-point-bonus="over"/);
    expect(done).toMatch(/Back to the helicopter/);
    // Her nose is off the squirrels from the next moment on.
    sim.step(FRAME);
    expect(sim.state.control.moxie.interaction).toBe('All four are out • Back to the helicopter');
    expect(sim.state.control.moxie.clue).toBe(0);

    // Back to the aircraft, and the day's verdict: all four saved with the time there was to spare, and the squirrels.
    const allOutAt = p.allOutAt as number;
    play(sim);
    expect(hd.stage).toBe('complete');
    expect(hd.hunt).toBeNull();
    const r = hd.runs[0].point!;
    expect(r.allSaved).toBe(true);
    expect(r.seconds).toBeCloseTo(allOutAt, 1);
    expect(r.bonus).toEqual(p.bonus);
    const spare = Math.ceil(POINT.seconds - r.seconds);
    expect(hd.completion?.title).toBe(`ALL FOUR SAVED — ${Math.floor(spare / 60)}:${String(spare % 60).padStart(2, '0')} TO SPARE`);
    const screen = heliPanel(appFor(sim));
    expect(screen).toMatch(new RegExp(`Bonus: squirrels treed</dt><dd><b>${r.bonus!.treed}</b> in \\d:\\d\\d · \\d+ white · \\d+ gray · \\d+ brown · every one on the hill`));
    expect(statusBar(appFor(sim))).toMatch(/All four out/);
    goHome(sim);
    expect(stepFor(sim, 600, () => hd.stage === 'results')).toBe(true);
    expect(hd.results?.outcome).toMatch(/All four found, dug out and flown out, with \d:\d\d to spare/);
    expect(heliDebrief(appFor(sim))).toMatch(new RegExp(`Bonus: squirrels treed</dt><dd>${r.bonus!.treed}</dd>`));
  }, 90_000);

  it('left alone, the squirrels keep their trees and the storm ends it at the ten minutes: the snow is too heavy, and they have to go', () => {
    const sim = toBonus(1);
    const hd = sim.hd;
    const p = point(sim);
    const allOutAt = p.allOutAt as number;
    const toasts: string[] = [];
    let warned = -1;
    let backAt = -1;
    chase(sim, {
      seconds: 400,
      sit: true,
      until: () => p.phase !== 'bonus',
      onStep: () => {
        for (const e of sim.drainEvents()) {
          if (e.kind === 'toast') toasts.push(e.text);
          else if (e.kind === 'radio') heard.set(sim, [...(heard.get(sim) ?? []), `${e.message.from}: ${e.message.text}`]);
        }
        if (warned < 0 && p.left <= POINT.bonus.warn) warned = p.left;
        if (backAt < 0 && p.lift.phase === 'pad' && hd.heli.at === 'slide-lz' && hd.heli.phase === 'landed') backAt = p.seconds;
      },
    });
    // The aircraft was back on the pad long before; sitting beside it without having gone anywhere ends nothing.
    expect(backAt).toBeGreaterThan(allOutAt + 20);
    expect(backAt).toBeLessThan(POINT.seconds - 30);
    expect(p.lift.flown).toBe(4);
    expect(p.phase).toBe('wrap-up');
    expect(p.seconds).toBeCloseTo(POINT.seconds, 0);
    expect(p.left).toBe(0);
    expect(p.storm.k).toBe(1);
    expect(p.calledOff).toBe(false);
    expect(p.bonus).toMatchObject({ treed: 0, white: 0, gray: 0, brown: 0, ended: 'storm' });
    expect(p.bonus!.seconds).toBeCloseTo(POINT.seconds - allOutAt, 0);
    expect(warned).toBeGreaterThan(POINT.bonus.warn - 1);
    expect(toasts.some((t) => /^1:00 of weather left · /.test(t))).toBe(true);
    expect(toasts.some((t) => /^The snow is too heavy: time to go · 0 squirrels up trees$/.test(t))).toBe(true);
    expect(said(sim)).toMatch(/One more minute of this and I can’t lift/);
    expect(said(sim)).toMatch(/That’s the weather\. Everybody in, now: I can’t hold here/);
    expect(said(sim)).toMatch(/Leave them, Moxie! All four people home/);
    expect(said(sim)).not.toMatch(/Search called off/);
    expect(statusBar(appFor(sim))).toMatch(/All four out · 0 treed<\/span><b id="hunt-clock">go<\/b>/);
    expect(wildMinimapText(wildMinimapModel(hd, view(sim), 1, 1.5)).join(' | ')).toMatch(/^Time to go · treed 0 · all four out/);
    // Called in, and aboard: the clock stopped where the storm stopped it, and the time to spare is the rescue's own.
    play(sim);
    expect(hd.stage).toBe('complete');
    expect(p.seconds).toBeCloseTo(POINT.seconds, 0);
    const r = hd.runs[0].point!;
    expect(r).toMatchObject({ saved: 4, allSaved: true, calledOff: false });
    expect(r.seconds).toBeCloseTo(allOutAt, 1);
    expect(hd.completion?.title).toMatch(/^ALL FOUR SAVED — [1-9]:\d\d TO SPARE$/);
    expect(heliPanel(appFor(sim))).toMatch(/Bonus: squirrels treed<\/dt><dd><b>0<\/b> in \d:\d\d · until the storm shut the mountain/);
    expect(statusBar(appFor(sim))).toMatch(/All four out<\/span><b id="point-clock">[1-9]:\d\d<\/b>/);
  }, 90_000);

  it('running back to the helicopter once it is down ends it early; standing by the pad without having left does not', () => {
    const sim = toBonus(2);
    const hd = sim.hd;
    const p = point(sim);
    const m = sim.state.moxie;
    const hunt = hd.hunt!;
    const down = (): boolean => p.lift.phase === 'pad' && hd.heli.at === 'slide-lz' && hd.heli.phase === 'landed';
    // Off into the timber while the aircraft is away, and a squirrel or two up trees.
    chase(sim, { seconds: 200, until: () => down() && hunt.treed >= 2 });
    expect(p.phase).toBe('bonus');
    expect(down()).toBe(true);
    expect(dist(m.pos, p.site.lz)).toBeGreaterThan(POINT.bonus.away);
    const treed = hunt.treed;
    expect(treed).toBeGreaterThanOrEqual(2);
    expect(heliPanel(appFor(sim))).toMatch(/The helicopter is back on the pad: run back to it to finish early/);
    // Home.
    for (let t = 0; t < 60 && p.phase === 'bonus'; t += FRAME) {
      sim.setDogInput({ ...normalize(sub(p.site.lz, m.pos)), sprint: true });
      sim.step(FRAME);
    }
    expect(p.phase).toBe('wrap-up');
    expect(dist(m.pos, p.site.lz)).toBeLessThanOrEqual(POINT.bonus.back + 12);
    expect(p.seconds).toBeLessThan(POINT.seconds - 20);
    expect(p.bonus?.ended).toBe('early');
    expect(p.bonus!.treed).toBeGreaterThanOrEqual(treed);
    expect(said(sim)).toMatch(/Everybody in\. Let’s go while I can still see the valley/);
    play(sim, { seconds: 60 });
    expect(hd.stage).toBe('complete');
    expect(hd.runs[0].point!.bonus).toMatchObject({ ended: 'early' });
    expect(heliPanel(appFor(sim))).toMatch(/back to the helicopter early/);
  }, 90_000);

  it('with almost no weather left when the fourth is aboard there is no bonus: everyone goes out together', () => {
    const sim = toRescue(0);
    const hd = sim.hd;
    const p = point(sim);
    play(sim, { until: () => p.lift.phase === 'loading' && p.saved === 3 });
    expect(p.lift.phase).toBe('loading');
    // The door is open for the last of them with twenty seconds of the ten minutes left.
    p.seconds = POINT.seconds - POINT.bonus.least / 2;
    p.left = POINT.bonus.least / 2;
    let bonus = false;
    play(sim, { onStep: () => { bonus ||= p.phase === 'bonus' || hd.hunt !== null; } });
    expect(bonus).toBe(false);
    expect(hd.stage).toBe('complete');
    expect(p.bonus).toBeNull();
    expect(p.lift.flown).toBe(3);
    const r = hd.runs[0].point!;
    expect(r).toMatchObject({ saved: 4, allSaved: true, calledOff: false, bonus: null });
    expect(said(sim)).toMatch(/That’s all four! Everybody in: Moxie, that means you!/);
    // The door took its four seconds.
    expect(hd.completion?.title).toMatch(/^ALL FOUR SAVED — 0:1\d TO SPARE$/);
    expect(heliPanel(appFor(sim))).not.toMatch(/Bonus/);
  }, 60_000);

  it('played as the Lead: Moxie goes after what she can see near the Lead, the Lead can send her, and walking back to the aircraft ends it', () => {
    const sim = toBonus(1);
    const hd = sim.hd;
    const p = point(sim);
    const hunt = hd.hunt!;
    const s = sim.state;
    expect(sim.switchCharacter().ok).toBe(true);
    expect(s.control.owner).toBe('lead');
    const panel = heliPanel(appFor(sim));
    expect(panel).toMatch(/Walk down into the timber below the slide: Moxie chases what she sees near you/);
    expect(panel).toMatch(/data-act="heli" data-cmd="send-moxie"|Send Moxie/);
    // By the pad there is nothing in sight to send her after.
    expect(sim.checkSendMoxie()).toBe('No squirrel in sight');
    let sent = false;
    let chased = false;
    for (let t = 0; t < 240 && p.phase === 'bonus' && hunt.treed < 2; t += FRAME) {
      const left = hunt.squirrels.filter((q) => q.mode !== 'treed').sort((a, b) => dist(a.pos, s.player.pos) - dist(b.pos, s.player.pos));
      sim.setMoveTarget(left.length && dist(left[0].pos, s.player.pos) > 70 ? left[0].pos : null);
      if (!sent && sim.checkSendMoxie() === null) {
        expect(sim.sendMoxie().ok).toBe(true);
        expect(hunt.chase?.sent).toBe(true);
        sent = true;
      }
      chased ||= hunt.chase !== null;
      sim.step(FRAME);
    }
    expect(chased).toBe(true);
    expect(sent).toBe(true);
    expect(hunt.treed).toBeGreaterThanOrEqual(2);
    expect(said(sim)).toMatch(/Moxie! (White|Gray|Brown) squirrel! Go on!/);
    expect(dist(s.player.pos, p.site.lz)).toBeGreaterThan(POINT.bonus.away);
    // The Lead walks back up to the aircraft, and that is that.
    for (let t = 0; t < 200 && p.phase === 'bonus'; t += FRAME) {
      sim.setMoveTarget(p.site.lz);
      sim.step(FRAME);
    }
    sim.setMoveTarget(null);
    // At the aircraft already, with Tomas there: they are aboard the moment the bonus is over.
    expect(p.phase).toBe('over');
    expect(p.seconds).toBeLessThan(POINT.seconds - 20);
    expect(p.bonus?.ended).toBe('early');
    expect(p.bonus!.treed).toBeGreaterThanOrEqual(2);
    expect(hd.stage).toBe('complete');
    expect(hd.hunt).toBeNull();
    expect(hd.runs[0].point!.bonus).toEqual(p.bonus);
    expect(hd.completion?.title).toMatch(/^ALL FOUR SAVED/);
  }, 90_000);
});

describe('Moxie Takes Point: the look of it', () => {
  it('the light goes and the air fills as the ten minutes go', () => {
    expect(rescueDaylight(0).dusk).toBeGreaterThan(0.2);
    expect(rescueDaylight(1).dusk as number).toBeGreaterThan((rescueDaylight(0).dusk as number) + 0.4);
    expect(rescueDaylight(1).dusk as number).toBeLessThanOrEqual(1);
    let sight = rescueSight(0);
    let snow = rescueSnow(0);
    expect(sight).toBe(1);
    expect(snow).toEqual({ count: 1, size: 1 });
    for (let k = 0.1; k <= 1.001; k += 0.1) {
      expect(rescueSight(k)).toBeLessThan(sight);
      expect(rescueSnow(k).count).toBeGreaterThan(snow.count);
      expect(rescueSnow(k).size).toBeGreaterThan(snow.size);
      sight = rescueSight(k);
      snow = rescueSnow(k);
    }
    expect(rescueSight(1)).toBeLessThan(0.45);
    expect(rescueSnow(1).count).toBeGreaterThan(2.5);
    expect(rescueSnow(5)).toEqual(rescueSnow(1));
    // Blown snow across the picture from the first minute, and a veil by the last: never the whole of it white.
    expect(rescueVeil(0)).toBeGreaterThan(0.04);
    expect(rescueVeil(0.5)).toBeGreaterThan(rescueVeil(0) + 0.08);
    expect(rescueVeil(1)).toBeGreaterThan(rescueVeil(0.5) + 0.15);
    expect(rescueVeil(1)).toBeLessThan(0.5);
  });
});
