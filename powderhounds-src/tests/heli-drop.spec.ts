// Heli-Drop played through the same commands a player has: walk, interact, the checklist, the pilot's questions,
// the route board, the stick on the way down, the group commands, Moxie, the Echo Probe, the shovel and the sled.
import { beforeAll, describe, expect, it } from 'vitest';
import { Autopilot } from '../src/sim/autopilot';
import { dist } from '../src/sim/geometry';
import type { Vec } from '../src/sim/geometry';
import { HeliDropSim } from '../src/sim/heli-drop';
import { EXPLANATIONS, HELIPAD, lzHold } from '../src/sim/heli-drop-plan';
import type { ExplanationId } from '../src/sim/heli-drop-plan';
import { activeRegion } from '../src/sim/region';
import { TUNING } from '../src/sim/mission';
import { HELI_DROP_EXPERT_SEED, HELI_DROP_SEED, HELI_DROP_STORM_SEED } from '../src/sim/scenario';
import { LANDING_ZONES, WILD, inCouloir } from '../src/sim/wild-mountain';
import { WORLD } from '../src/sim/resort';
import { DT, doChecklist, flyToRouteBoard, rideDown, stepFor, waitForDescent } from './heli-drive';

const COMPLETE = 'WILD MOUNTAIN — DESCENT COMPLETE!';

/** Everything the aircraft did, step by step, to check it never jumped. */
function trackCraft(sim: HeliDropSim): { maxJump: number; regions: string[]; record: () => void } {
  let last: { pos: Vec; region: string } | null = null;
  const out = { maxJump: 0, regions: [] as string[], record: () => {} };
  out.record = () => {
    const h = sim.hd.heli;
    if (out.regions[out.regions.length - 1] !== h.region) out.regions.push(h.region);
    if (last && last.region === h.region && h.region !== 'transit') out.maxJump = Math.max(out.maxJump, dist(last.pos, h.pos));
    last = { pos: { ...h.pos }, region: h.region };
  };
  return out;
}

describe('heli-drop: the camera goes with the aircraft', () => {
  it('from liftoff to the summit the Lead, framed in the seat, is over the mountain on screen: the view cuts across, never parks', () => {
    const sim = new HeliDropSim(HELI_DROP_SEED);
    doChecklist(sim);
    let between = 0;
    let off = 0;
    let wild = false;
    for (let t = 0; t < 400 && !sim.hd.dialogue; t += DT) {
      sim.step(DT);
      const h = sim.hd.heli;
      if (h.region === 'transit') {
        between += DT;
        continue;
      }
      const world = sim.hd.region === 'wild' ? WILD : WORLD;
      wild ||= sim.hd.region === 'wild';
      const p = sim.state.player.pos;
      if (h.agl > 1 && (p.x < 0 || p.y < 0 || p.x > world.width || p.y > world.height)) off++;
    }
    expect(wild).toBe(true);
    // The moment between the two pictures is short: the rest of the crossing is flown in over the Wild Mountain.
    expect(between).toBeGreaterThan(0);
    expect(between).toBeLessThan(2);
    expect(off).toBe(0);
    // And home again: down the valley, across, and in over the resort to the pad.
    flyToRouteBoard(sim, false);
    expect(sim.chooseRoute('glacier-bowl').ok).toBe(true);
    waitForDescent(sim);
    expect(rideDown(sim)).toBe(true);
    boardAtValley(sim);
    stepFor(sim, 30, () => sim.continueFromCompletion().ok);
    if (sim.hd.stage === 'bonus-offer') sim.declineBonus();
    let home = false;
    for (let t = 0; t < 900 && sim.hd.stage !== 'results'; t += DT) {
      sim.step(DT);
      const h = sim.hd.heli;
      home ||= sim.hd.leadAboard && sim.hd.region === 'resort' && h.agl > 1;
      if (h.region === 'transit' || h.agl <= 1) continue;
      const world = sim.hd.region === 'wild' ? WILD : WORLD;
      const p = sim.state.player.pos;
      if (sim.hd.leadAboard && (p.x < 0 || p.y < 0 || p.x > world.width || p.y > world.height)) off++;
    }
    expect(home).toBe(true);
    expect(off).toBe(0);
  });
});

describe('heli-drop: at the helipad', () => {
  it('nothing lifts until every check is done, and reading the explanations is not doing the checks', () => {
    const sim = new HeliDropSim(HELI_DROP_SEED);
    expect(sim.hd.stage).toBe('helipad');
    expect(sim.hd.explanation?.id).toBe('meet');
    sim.dismissExplanation();
    expect(sim.hd.explanation).toBeNull();
    expect(sim.board().ok).toBe(false);
    expect(sim.checkBoard()).toMatch(/Meet the group|Walk|aircraft/);
    expect(sim.hd.guests.every((g) => !g.met)).toBe(true);
    doChecklist(sim);
    expect(sim.hd.stage).toBe('flight-out');
    expect(stepFor(sim, 30, () => sim.hd.leadAboard && sim.hd.moxieAboard)).toBe(true);
    expect(sim.hd.guests.every((g) => g.mode === 'seated')).toBe(true);
    expect(sim.hd.heli.seats.filter((x) => x !== null)).toHaveLength(6);
  });

  it('learned explanations stay out of the way; the checks they explain do not', () => {
    const all = Object.keys(EXPLANATIONS) as ExplanationId[];
    const sim = new HeliDropSim(HELI_DROP_SEED, { learned: all });
    expect(sim.hd.explanation).toBeNull();
    expect(sim.board().ok).toBe(false);
    stepFor(sim, 30);
    const g = sim.hd.guests[0];
    sim.setMoveTarget(g.pos);
    stepFor(sim, 30, () => dist(sim.state.player.pos, g.pos) < 25);
    expect(sim.meetGuest(0).ok).toBe(true);
    expect(sim.hd.explanation).toBeNull();
    expect(sim.board().ok).toBe(false);
  });

  it('the transceiver check is the avalanche transceiver; GPS flight-following comes on with the aircraft', () => {
    const sim = new HeliDropSim(HELI_DROP_SEED);
    doChecklist(sim);
    expect(sim.hd.guests.every((g) => g.checks.transceiver === 'ready')).toBe(true);
    expect(sim.hd.guests.every((g) => g.checks.gps === 'off')).toBe(true);
    stepFor(sim, 60, () => sim.hd.heli.agl > 20);
    expect(sim.hd.guests.every((g) => g.checks.gps === 'tracking')).toBe(true);
  });
});

describe('heli-drop: the flight', () => {
  it('the aircraft flies every metre to the Wild Mountain, crossing between frames once, and Tomas stays at the pad', () => {
    const sim = new HeliDropSim(HELI_DROP_SEED);
    const tomas = { ...sim.state.tomas.pos };
    doChecklist(sim);
    const craft = trackCraft(sim);
    for (let t = 0; t < 400 && !sim.hd.dialogue; t += DT) {
      sim.step(DT);
      craft.record();
    }
    expect(sim.chooseDialogue('recon').ok).toBe(true);
    for (let t = 0; t < 400 && !(sim.hd.routes.length && sim.hd.heli.phase === 'hover'); t += DT) {
      sim.step(DT);
      craft.record();
    }
    expect(craft.regions).toEqual(['resort', 'transit', 'wild']);
    expect(craft.maxJump).toBeLessThan(260 * DT * 1.3);
    expect(sim.hd.recon.flown).toBe(true);
    expect(sim.state.tomas.pos).toEqual(tomas);
    // Seen and named from the air.
    expect(sim.hd.routes.find((r) => r.id === 'glacier-bowl')!.seen).toBe('Wind slab under the rim');
    expect(activeRegion()).toBe('resort');
  });

  it('skipping a flight leg runs the same simulation: fuel, clock and seats are what watching would have left', () => {
    const watched = new HeliDropSim(HELI_DROP_SEED);
    doChecklist(watched);
    flyToRouteBoard(watched, false);
    const skipped = new HeliDropSim(HELI_DROP_SEED);
    doChecklist(skipped);
    // Skippable once the door is shut and the rotor is turning.
    expect(stepFor(skipped, 30, () => skipped.checkSkip() === null)).toBe(true);
    expect(skipped.skipFlight().ok).toBe(true);
    expect(skipped.hd.dialogue).not.toBeNull();
    expect(skipped.skipFlight().ok).toBe(false);
    expect(skipped.chooseDialogue('direct').ok).toBe(true);
    skipped.dismissExplanation();
    expect(skipped.checkSkip()).toBeNull();
    expect(skipped.skipFlight().ok).toBe(true);
    expect(skipped.hd.routes.length).toBeGreaterThan(0);
    expect(skipped.hd.heli.region).toBe('wild');
    expect(Math.abs(skipped.hd.heli.fuel - watched.hd.heli.fuel)).toBeLessThan(1.5);
    expect(Math.abs(skipped.hd.tripSeconds - watched.hd.tripSeconds)).toBeLessThan(3);
    expect(dist(skipped.hd.heli.pos, watched.hd.heli.pos)).toBeLessThan(30);
    expect(skipped.hd.heli.seats).toEqual(watched.hd.heli.seats);
    expect(activeRegion()).toBe('resort');
  });

  it('Moxie rides in the helicopter to the Wild Mountain: in her seat every step of the flight, off at the summit with the group', () => {
    const sim = new HeliDropSim(HELI_DROP_SEED);
    doChecklist(sim);
    // Nobody lifts without her: the aircraft only spools once she is harnessed in her seat.
    let liftedWithoutMoxie = false;
    let airborneSteps = 0;
    let offSeat = 0;
    let sawTransit = false;
    for (let t = 0; t < 400 && sim.hd.stage !== 'route-plan' && !(sim.hd.routes.length && sim.hd.heli.phase === 'hover'); t += DT) {
      sim.step(DT);
      if (sim.hd.dialogue) sim.chooseDialogue('direct');
      const h = sim.hd.heli;
      if (h.agl > 1) {
        airborneSteps++;
        if (!sim.hd.moxieAboard || !h.seats.includes('moxie')) liftedWithoutMoxie = true;
        if (dist(sim.state.moxie.pos, h.pos) > 40) offSeat++;
      }
      if (h.region === 'transit') sawTransit = true;
    }
    expect(airborneSteps).toBeGreaterThan(100);
    expect(sawTransit).toBe(true);
    expect(liftedWithoutMoxie).toBe(false);
    expect(offSeat).toBe(0);
    sim.chooseRoute('glacier-bowl');
    waitForDescent(sim);
    // Off with the group on the summit bench, on the Wild Mountain.
    expect(sim.hd.moxieAboard).toBe(false);
    expect(sim.hd.region).toBe('wild');
    expect(dist(sim.state.moxie.pos, LANDING_ZONES['summit-lz'].pos)).toBeLessThan(150);
  });

  it('three cameras in the air', () => {
    const sim = new HeliDropSim(HELI_DROP_SEED);
    const seen = new Set([sim.hd.camera]);
    for (let i = 0; i < 3; i++) seen.add(sim.cycleCamera());
    expect([...seen].sort()).toEqual(['cabin', 'exterior', 'tactical']);
  });

  it('without a recon pass the couloir is not offered, and the board says why', () => {
    const sim = new HeliDropSim(HELI_DROP_EXPERT_SEED);
    doChecklist(sim);
    flyToRouteBoard(sim, false);
    const fang = sim.hd.routes.find((r) => r.id === 'black-fang')!;
    expect(fang.available).toBe(false);
    expect(fang.reasons).toContain('Not seen from the air: fly the recon pass first');
    expect(sim.chooseRoute('black-fang').ok).toBe(false);
    expect(sim.hd.routes.find((r) => r.id === 'eagle-spine')!.available).toBe(true);
  });

  it('the storm seed holds the aircraft until the weather is inside the limits, and never lands at the summit in it', () => {
    const sim = new HeliDropSim(HELI_DROP_STORM_SEED);
    doChecklist(sim);
    let held = false;
    let landedInStorm = false;
    for (let t = 0; t < 500 && !sim.hd.dialogue; t += DT) {
      sim.step(DT);
      held ||= !!sim.hd.heli.hold;
    }
    expect(sim.chooseDialogue('direct').ok).toBe(true);
    for (let t = 0; t < 500 && !(sim.hd.routes.length && sim.hd.heli.phase === 'hover'); t += DT) sim.step(DT);
    expect(sim.chooseRoute('glacier-bowl').ok).toBe(true);
    for (let t = 0; t < 400 && sim.hd.stage !== 'descent'; t += DT) {
      sim.step(DT);
      held ||= !!sim.hd.heli.hold;
      if (sim.hd.heli.at === 'summit-lz' && lzHold(sim.hd.skies.wild, LANDING_ZONES['summit-lz'])) landedInStorm = true;
    }
    expect(held).toBe(true);
    expect(landedInStorm).toBe(false);
    expect(sim.hd.stage).toBe('descent');
    expect(sim.hd.tripSeconds).toBeGreaterThan(200);
  });
});

describe('heli-drop: a clean trip with one more drop', () => {
  let sim: HeliDropSim;
  let tomas: Vec;
  let firstDown = false;
  let completion: HeliDropSim['hd']['completion'] = null;
  let secondDown = false;
  beforeAll(() => {
    sim = new HeliDropSim(HELI_DROP_SEED);
    tomas = { ...sim.state.tomas.pos };
    doChecklist(sim);
    flyToRouteBoard(sim, true);
    sim.chooseRoute('glacier-bowl');
    waitForDescent(sim);
    firstDown = rideDown(sim, { choose: (stop) => (stop === 'bowl-rim' ? 'one-at-a-time' : '') });
    boardAtValley(sim);
    completion = sim.hd.completion;
    stepFor(sim, 30, () => sim.continueFromCompletion().ok);
    sim.acceptBonus();
    if (!stepFor(sim, 300, () => sim.hd.routes.length > 0 && sim.hd.heli.phase === 'hover' && !sim.hd.route)) throw new Error(`no second board: ${sim.hd.heli.status}`);
    sim.chooseRoute('glacier-bowl');
    waitForDescent(sim);
    secondDown = rideDown(sim, { choose: (stop) => (stop === 'bowl-rim' ? 'one-at-a-time' : '') });
    boardAtValley(sim);
    stepFor(sim, 30, () => sim.continueFromCompletion().ok);
    stepFor(sim, 400, () => sim.hd.stage === 'results');
  }, 120_000);

  it('the whole group rides the route down to the valley pickup, regrouping on the way', () => {
    expect(firstDown).toBe(true);
    expect(completion?.title).toBe(COMPLETE);
    const run = completion!.run;
    expect(run.guestsStarted).toBe(4);
    expect(run.guestsDown).toBe(4);
    expect(run.incidents).toBe(0);
    expect(run.regroups).toBeGreaterThanOrEqual(4);
    expect(run.regroupsMissed).toBe(0);
    expect(run.vertical).toBeGreaterThan(3800);
    expect(run.distance).toBeGreaterThan(run.vertical);
    expect(run.seconds).toBeGreaterThan(200);
    expect(run.topSpeed).toBeGreaterThan(10);
    expect(run.moxieDistance).toBeGreaterThan(3000);
  });

  it('one more drop is offered once, flown once, and never again', () => {
    expect(secondDown).toBe(true);
    expect(sim.hd.runs).toHaveLength(2);
    expect(sim.hd.drops).toBe(2);
    expect(sim.hd.bonus).toBe('unavailable');
    expect(sim.hd.bonusReason).toBe('One more drop has already been flown');
    expect(sim.acceptBonus().ok).toBe(false);
  });

  it('the trip ends on the resort pad with results and the debrief, Tomas still at the helipad', () => {
    expect(sim.hd.stage).toBe('results');
    expect(sim.state.phase).toBe('debrief');
    expect(sim.hd.region).toBe('resort');
    expect(dist(sim.hd.heli.pos, HELIPAD.pos)).toBeLessThan(5);
    expect(sim.hd.results?.guestsHome).toBe(4);
    expect(sim.hd.results?.evacuated).toEqual([]);
    expect(sim.state.tomas.pos).toEqual(tomas);
  });
});

describe('heli-drop: a slide, a search and a flight out', () => {
  let sim: HeliDropSim;
  let leadJump = 0;
  let handoffLz: string | null = null;
  let handoffHold: string | null = 'not reached';
  let sledBehind = 0;
  beforeAll(() => {
    sim = new HeliDropSim(HELI_DROP_SEED);
    doChecklist(sim);
    flyToRouteBoard(sim, true);
    sim.chooseRoute('glacier-bowl');
    waitForDescent(sim);
    rideDown(sim, { choose: (stop) => (stop === 'bowl-rim' ? 'together' : '') });
    const pilot = new Autopilot(sim, DT);
    // Watch every step, whoever drives it.
    const step = sim.step.bind(sim);
    let last: Vec | null = null;
    sim.step = (dt: number) => {
      step(dt);
      const p = sim.state.player.pos;
      if (last && sim.hd.stage === 'descent') leadJump = Math.max(leadJump, dist(last, p));
      last = { ...p };
      if (sim.state.player.mode === 'towing' && sim.state.patient) sledBehind = Math.max(sledBehind, dist(sim.state.patient.pos, p));
    };
    const run = (until: () => boolean, seconds: number): boolean => pilot.runUntil(until, seconds);
    sim.setBrake(true);
    run(() => sim.checkHike() === null, 10);
    sim.setBrake(false);
    sim.setHiking(true);
    run(() => sim.state.people.some((p) => p.status === 'located'), 120);
    const marker = [...sim.state.search.markers].reverse().find((m) => m.kind === 'alert');
    if (marker) pilot.moveTo(marker.center, 18, 90);
    pilot.homeIn();
    pilot.dig();
    if (sim.state.patient) pilot.moveTo(sim.state.patient.pos, 20, 30);
    pilot.stabilize();
    const lz = sim.hd.extraction?.lz;
    if (!lz) throw new Error('no extraction landing zone');
    sim.setMoveTarget(LANDING_ZONES[lz].pos);
    run(() => dist(sim.state.player.pos, LANDING_ZONES[lz].pos) < 60, 400);
    sim.setMoveTarget(null);
    run(() => sim.currentInteraction()?.id === 'heli-handoff' && !!sim.currentInteraction()?.ok, 300);
    handoffLz = sim.hd.extraction?.lz ?? null;
    handoffHold = handoffLz ? lzHold(sim.hd.skies.wild, LANDING_ZONES[handoffLz as keyof typeof LANDING_ZONES]) : 'none';
    sim.interact();
    rideDown(sim);
    boardAtValley(sim);
    stepFor(sim, 30, () => sim.continueFromCompletion().ok);
    if (sim.hd.stage === 'bonus-offer') sim.declineBonus();
    stepFor(sim, 400, () => sim.hd.stage === 'results');
  }, 120_000);

  it('the slab comes from the conditions and how the group rode it', () => {
    expect(sim.hd.incidents).toHaveLength(1);
    const inc = sim.hd.incidents[0];
    expect(inc.kind).toBe('slab');
    expect(inc.cause).toMatch(/riders on it at once/);
    expect(sim.hd.decisions.find((d) => d.stop === 'bowl-rim')?.choice).toMatch(/together/i);
  });

  it('Moxie finds them, the Lead probes, digs, stabilises and tows: nobody is carried and nobody jumps', () => {
    const inc = sim.hd.incidents[0];
    expect(inc.located).toBe('moxie');
    // Never further in one step than the quickest the Lead moves, on foot at a run.
    expect(leadJump).toBeLessThan(TUNING.speedFoot * DT * 1.1);
    expect(sledBehind).toBeGreaterThan(5);
    expect(sledBehind).toBeLessThan(60);
  });

  it('the aircraft picks up only at a landing zone it may use in the weather of the moment', () => {
    expect(handoffLz).not.toBeNull();
    expect(Object.keys(LANDING_ZONES)).toContain(handoffLz);
    expect(handoffHold).toBeNull();
    expect(sim.hd.incidents[0].outcome).toMatch(/flown out from/);
  });

  it('the rest of the group finishes the descent, and the patient is with the aid team at the resort', () => {
    const run = sim.hd.runs[0];
    expect(run.guestsStarted).toBe(4);
    expect(run.guestsDown).toBe(3);
    expect(run.incidents).toBe(1);
    // The guest the slab caught is the one flown out: Jonas, the quickest to follow the Lead onto the rim.
    expect(sim.hd.results?.evacuated).toEqual([sim.hd.incidents[0].name]);
    expect(sim.hd.results?.evacuated).toEqual(['Jonas Weller']);
    expect(sim.hd.results?.guestsHome).toBe(3);
    expect(sim.hd.base).toMatch(/aid team/);
    expect(sim.state.phase).toBe('debrief');
  });

  it('Moxie is never one of the people to rescue', () => {
    expect(sim.hd.incidents.every((i) => i.name !== 'Moxie')).toBe(true);
  });
});

describe('heli-drop: the AI Lead', () => {
  it('guides while the player runs Moxie, stops for the Lead’s calls, and never takes the group into the couloir', () => {
    const sim = new HeliDropSim(HELI_DROP_EXPERT_SEED);
    doChecklist(sim);
    flyToRouteBoard(sim, true);
    expect(sim.requestAuthorisation().ok).toBe(true);
    expect(sim.chooseRoute('black-fang').ok).toBe(true);
    waitForDescent(sim);
    expect(sim.switchCharacter().ok).toBe(true);
    expect(sim.state.control.owner).toBe('moxie');
    const start = { ...sim.state.player.pos };
    let entered = false;
    let refusedCommit = '';
    let waited = '';
    for (let t = 0; t < 240; t += DT) {
      if (sim.hd.decision && !refusedCommit) refusedCommit = sim.checkDecision('commit') ?? '';
      sim.step(DT);
      if (inCouloir(sim.state.player.pos)) entered = true;
      if (sim.hd.aiLead) waited = sim.hd.aiLead;
    }
    expect(dist(sim.state.player.pos, start)).toBeGreaterThan(60);
    expect(entered).toBe(false);
    expect(refusedCommit).toMatch(/Only the Lead/);
    expect(waited).toMatch(/Fang Entrance|couloir/);
  });
});

function boardAtValley(sim: HeliDropSim): void {
  const ok = stepFor(sim, 400, () => {
    if (sim.checkBoardPickup() === 'Walk to the helicopter') sim.setMoveTarget(sim.hd.heli.pos);
    return sim.checkBoardPickup() === null;
  });
  sim.setMoveTarget(null);
  if (!ok) throw new Error(`cannot board at the valley: ${sim.checkBoardPickup()}`);
  const r = sim.boardPickup();
  if (!r.ok) throw new Error(r.reason);
}
