// One to three people under the debris: the seeded draw, where they are put,
// and a whole mission for each count from the local fixtures.

import { describe, expect, test } from 'vitest';
import { Autopilot } from '../src/sim/autopilot';
import { ENCOUNTER, SEARCH_RADIUS_BLIND, SEARCH_RADIUS_INTEL, dispatchCall, encounterCount, planIncident, reachableOnFoot } from '../src/sim/dispatch';
import { ENCOUNTER_FIXTURES, fixtureSeed } from '../src/sim/fixtures';
import type { Vec } from '../src/sim/geometry';
import { dist, distanceToPolygonEdge, pointInPolygon } from '../src/sim/geometry';
import { MissionSim, rescueProgress } from '../src/sim/mission';
import { ZONES, walkable } from '../src/sim/resort';
import { stream } from '../src/sim/rng';
import { ALTERNATE_SEED, DEFAULT_SEED, createScenario } from '../src/sim/scenario';
import { DIG, MOXIE, PROBE } from '../src/sim/search';
import type { MissionState, PersonStatus } from '../src/sim/types';
import type { ShiftPlan, ShiftRun } from './shift';
import { briefing, evacuate, opening, rescueEveryone, respond } from './shift';

const debris = ZONES.hourglass.debrisPolygon;
const seeds = Array.from({ length: 4000 }, (_, i) => `ENCOUNTER-${i}`);
const multi = seeds.filter((s) => encounterCount(s) > 1).slice(0, 300);
// No control work: whether the cannon releases a zone depends on the seed, and these missions are about the rescue.
const PLAN: ShiftPlan = { stageCat: true, evac: 'snowcat', cannonAndRecheck: null };

describe('how many people the slide caught', () => {
  test('new missions draw one, two or three at 75 / 22 / 3', () => {
    const tally = [0, 0, 0, 0];
    for (const seed of seeds) tally[encounterCount(seed)]++;
    expect(tally[0]).toBe(0);
    expect(tally[1] / seeds.length).toBeGreaterThan(0.72);
    expect(tally[1] / seeds.length).toBeLessThan(0.78);
    expect(tally[2] / seeds.length).toBeGreaterThan(0.19);
    expect(tally[2] / seeds.length).toBeLessThan(0.25);
    expect(tally[3] / seeds.length).toBeGreaterThan(0.018);
    expect(tally[3] / seeds.length).toBeLessThan(0.045);
    expect(ENCOUNTER.odds.reduce((a, b) => a + b, 0)).toBeCloseTo(1, 9);
  });

  test('the count is drawn from its own stream, straight from the seed', () => {
    for (const seed of seeds.slice(0, 200)) {
      const roll = stream(seed, 'encounter').next();
      expect(encounterCount(seed)).toBe(roll < 0.75 ? 1 : roll < 0.97 ? 2 : 3);
      expect(encounterCount(seed)).toBe(encounterCount(seed));
    }
  });

  test('the two authored missions keep their one guest', () => {
    expect(encounterCount(DEFAULT_SEED)).toBe(1);
    expect(encounterCount(ALTERNATE_SEED)).toBe(1);
    expect(planIncident(DEFAULT_SEED, false).truth.people).toHaveLength(1);
    expect(planIncident(ALTERNATE_SEED, true).truth.people).toHaveLength(1);
  });

  test('there is a local fixture for each count, and ?fixture= finds it', () => {
    expect(encounterCount(ENCOUNTER_FIXTURES.one)).toBe(1);
    expect(encounterCount(ENCOUNTER_FIXTURES.two)).toBe(2);
    expect(encounterCount(ENCOUNTER_FIXTURES.three)).toBe(3);
    expect(planIncident(ENCOUNTER_FIXTURES.two, false).truth.people).toHaveLength(2);
    expect(planIncident(ENCOUNTER_FIXTURES.three, false).truth.people).toHaveLength(3);
    expect(fixtureSeed('two')).toBe(ENCOUNTER_FIXTURES.two);
    expect(fixtureSeed(' THREE ')).toBe(ENCOUNTER_FIXTURES.three);
    expect(fixtureSeed('1')).toBe(ENCOUNTER_FIXTURES.one);
    expect(fixtureSeed('four')).toBeNull();
    expect(fixtureSeed(null)).toBeNull();
  });

  test('dispatch says how many are missing', () => {
    expect(dispatchCall(false, 300, 1)).not.toMatch(/Two people|Three people/);
    expect(dispatchCall(false, 300, 2)).toMatch(/Two people are missing/);
    expect(dispatchCall(true, 210, 3)).toMatch(/Three people are missing/);
  });
});

describe('adding people does not reshuffle a shared seed', () => {
  test('the first burial still comes off the incident stream exactly as it did', () => {
    for (const seed of multi.slice(0, 60)) {
      const rng = stream(seed, 'incident');
      let first: Vec | null = null;
      for (let i = 0; i < 40 && !first; i++) {
        const candidate = { x: rng.range(330, 520), y: rng.range(1420, 1720) };
        if (pointInPolygon(candidate, debris)) first = candidate;
      }
      expect(planIncident(seed, false).truth.people[0].buried).toEqual(first);
    }
  });

  test('the storm, the snowpack and the first guest are the same whatever the count', () => {
    for (const seed of [ENCOUNTER_FIXTURES.two, ENCOUNTER_FIXTURES.three]) {
      expect(createScenario(seed)).toEqual(createScenario(seed));
      const plan = planIncident(seed, false);
      // The first two surface clues are the original pair, in the original order.
      expect(plan.truth.clues.slice(0, 2).map((c) => c.id)).toEqual([1, 2]);
      expect(plan.truth.people[0].name).toBe(stream(seed, 'guest').pick(['Dana Okafor', 'Jules Maret', 'Sam Lindqvist', 'Rowan Achterberg', 'Priya Venn']));
    }
  });

  test('the same seed gives the same people in the same places, with or without a morning photo', () => {
    for (const seed of multi.slice(0, 80)) {
      const a = planIncident(seed, false);
      const b = planIncident(seed, false);
      const c = planIncident(seed, true);
      expect(b).toEqual(a);
      expect(c.truth).toEqual(a.truth);
      expect(c.searchRadius).toBe(SEARCH_RADIUS_INTEL);
      expect(a.searchRadius).toBe(SEARCH_RADIUS_BLIND);
    }
  });
});

describe('where they are buried', () => {
  test('every seed that draws two or three gets all of them placed', () => {
    for (const seed of multi) expect(planIncident(seed, false).truth.people.length, seed).toBe(encounterCount(seed));
  });

  test('each is in a pocket of their own: reachable on foot, inside the debris, clear of the edge', () => {
    for (const seed of multi) {
      for (const person of planIncident(seed, false).truth.people) {
        expect(pointInPolygon(person.buried, debris), seed).toBe(true);
        expect(walkable(person.buried)).toBe(true);
        expect(reachableOnFoot(person.buried), seed).toBe(true);
        if (person.id > 0) {
          expect(distanceToPolygonEdge(person.buried, debris)).toBeGreaterThanOrEqual(ENCOUNTER.edgeMargin);
          expect(pointInPolygon(person.alertPoint, debris)).toBe(true);
          expect(reachableOnFoot(person.alertPoint)).toBe(true);
        }
        // Moxie's alert area always holds the person it is about, without sitting on them.
        expect(dist(person.alertPoint, person.buried)).toBeLessThan(MOXIE.alertRadius - 20);
        expect(dist(person.alertPoint, person.buried)).toBeGreaterThan(30);
      }
    }
  });

  test('nobody shares an interaction radius: a find always leaves a new line to follow', () => {
    // Further apart than two alert areas, the probe's whole range, and many times the dig reach.
    expect(ENCOUNTER.minSeparation).toBeGreaterThan(2 * MOXIE.alertRadius);
    expect(ENCOUNTER.minSeparation).toBeGreaterThanOrEqual(PROBE.faint);
    expect(ENCOUNTER.minSeparation).toBeGreaterThan(4 * DIG.reach);
    for (const seed of multi) {
      const people = planIncident(seed, false).truth.people;
      for (let a = 0; a < people.length; a++) {
        for (let b = a + 1; b < people.length; b++) {
          expect(dist(people[a].buried, people[b].buried), seed).toBeGreaterThanOrEqual(ENCOUNTER.minSeparation);
          expect(dist(people[a].alertPoint, people[b].buried)).toBeGreaterThan(MOXIE.alertRadius);
          expect(dist(people[a].scent, people[b].scent)).toBeGreaterThan(MOXIE.scentRadius);
        }
      }
    }
  });

  test('they stay one incident: everyone is inside the first search area, blind or with a photo', () => {
    for (const seed of multi) {
      for (const intel of [false, true]) {
        const plan = planIncident(seed, intel);
        for (const person of plan.truth.people) {
          expect(dist(person.buried, plan.searchCenter), `${seed} ${intel}`).toBeLessThanOrEqual(plan.searchRadius);
          // The circle holds them without pointing at any one of them.
          expect(dist(person.buried, plan.searchCenter)).toBeGreaterThan(30);
        }
        expect(pointInPolygon(plan.searchCenter, debris)).toBe(true);
      }
    }
  });

  test('nothing dispatch or the drone can show sits on top of anyone', () => {
    for (const seed of multi) {
      const plan = planIncident(seed, false);
      for (const person of plan.truth.people) {
        for (const clue of plan.truth.clues) expect(dist(clue.pos, person.buried), seed).toBeGreaterThan(30);
        expect(dist(plan.lastKnown, person.buried)).toBeGreaterThan(30);
      }
      for (const clue of plan.truth.clues) expect(pointInPolygon(clue.pos, debris)).toBe(true);
      expect(new Set(plan.truth.clues.map((c) => c.id)).size).toBe(plan.truth.clues.length);
    }
  });
});

interface Trace {
  run: ShiftRun;
  /** Each person's status after every step, deduplicated. */
  history: PersonStatus[][];
  progress: string[];
  alerts: number[];
  resumes: number;
  rescuedEvents: { rescued: number; total: number }[];
}

/** A whole mission on a fixture, recording what the shared state showed along the way. */
function playFixture(seed: string): Trace {
  const sim = new MissionSim(seed);
  const run: ShiftRun = { sim, pilot: new Autopilot(sim) };
  const trace: Trace = { run, history: [], progress: [], alerts: [], resumes: 0, rescuedEvents: [] };
  const watch = (): void => {
    const s = sim.state;
    const now = s.people.map((p) => p.status);
    const last = trace.history[trace.history.length - 1];
    if (now.length > 0 && (!last || last.join() !== now.join())) trace.history.push(now);
    const progress = rescueProgress(s);
    if (progress && trace.progress[trace.progress.length - 1] !== progress) trace.progress.push(progress);
  };
  const step = sim.step.bind(sim);
  sim.step = (dt: number): void => {
    step(dt);
    for (const event of sim.drainEvents()) {
      if (event.kind === 'moxie' && event.cue === 'alert') trace.alerts.push(sim.state.search.markers.filter((m) => m.kind === 'alert').length);
      if (event.kind === 'moxie' && event.cue === 'resume') trace.resumes++;
      if (event.kind === 'rescued') trace.rescuedEvents.push({ rescued: event.rescued, total: event.total });
    }
    watch();
  };
  briefing(sim, PLAN);
  opening(run, PLAN);
  const approach = respond(run, PLAN);
  rescueEveryone(run, PLAN);
  evacuate(run, PLAN, approach);
  return trace;
}

const hidden = (state: MissionState, sim: MissionSim): void => {
  const text = JSON.stringify(state);
  for (const person of sim.debugReveal().people) {
    // A person's position is public once they are dug out; until then it must not be anywhere in the state.
    const out = state.people.some((p) => p.pos && dist(p.pos, person.buried) < PROBE.strike + 1);
    if (!out) expect(text.includes(String(person.buried.x)) || text.includes(String(person.buried.y))).toBe(false);
  }
};

describe.each([
  ['one', ENCOUNTER_FIXTURES.one, 1],
  ['two', ENCOUNTER_FIXTURES.two, 2],
  ['three', ENCOUNTER_FIXTURES.three, 3],
] as const)('the %s-person fixture, start to finish', (_name, seed, count) => {
  const trace = playFixture(seed);
  const s = trace.run.sim.state;

  test('finishes with everyone rescued and the mission debriefed', () => {
    expect(s.phase).toBe('debrief');
    expect(s.people).toHaveLength(count);
    expect(s.people.every((p) => p.status === 'rescued' && p.excavated && p.name && p.pos)).toBe(true);
    expect(s.facts.peopleCount).toBe(count);
    expect(s.facts.rescues).toHaveLength(count);
    expect(new Set(s.facts.rescues.map((r) => r.personId)).size).toBe(count);
    expect(new Set(s.people.map((p) => p.name)).size).toBe(count);
    expect(s.debrief).not.toBeNull();
  });

  test('each person goes Unlocated, Located, Rescued, one at a time and never backwards', () => {
    const order: Record<PersonStatus, number> = { unlocated: 0, located: 1, rescued: 2 };
    expect(trace.history[0]).toEqual(Array(count).fill('unlocated'));
    expect(trace.history[trace.history.length - 1]).toEqual(Array(count).fill('rescued'));
    for (let i = 1; i < trace.history.length; i++) {
      let changed = 0;
      for (let p = 0; p < count; p++) {
        const step = order[trace.history[i][p]] - order[trace.history[i - 1][p]];
        expect(step === 0 || step === 1).toBe(true);
        changed += step;
      }
      expect(changed).toBe(1);
      // Never more than one person located and waiting: the next search starts after a rescue.
      expect(trace.history[i].filter((v) => v === 'located').length).toBeLessThanOrEqual(1);
    }
    expect(trace.history).toHaveLength(1 + 2 * count);
  });

  test('progress counts up and only says All accounted for at the end', () => {
    const expected = [...Array.from({ length: count }, (_, i) => `${i} of ${count} rescued`), 'All accounted for'];
    expect(trace.progress).toEqual(expected);
    expect(trace.rescuedEvents).toEqual(count === 1 ? [] : Array.from({ length: count }, (_, i) => ({ rescued: i + 1, total: count })));
  });

  test('Moxie alerts once per person and ranges out again by herself after every rescue but the last', () => {
    expect(trace.alerts).toHaveLength(count);
    expect(trace.resumes).toBe(count - 1);
    expect(s.facts.moxieResumes).toBe(count - 1);
    expect(s.facts.moxieSends).toBeGreaterThanOrEqual(1);
    expect(s.facts.rescues.every((r) => r.locatedBy === 'moxie')).toBe(true);
    // Rescues are spread out in time: each one needed a new search.
    for (let i = 1; i < s.facts.rescues.length; i++) expect(s.facts.rescues[i].locatedAt).toBeGreaterThan(s.facts.rescues[i - 1].stabilizedAt as number);
  });

  test('the debrief counts everyone once', () => {
    const debrief = s.debrief!;
    if (count > 1) {
      expect(debrief.headline).toMatch(new RegExp(`^All ${count} accounted for`));
      expect(debrief.stats.find((x) => x.label === 'Rescued')?.value).toBe(`${count} of ${count}`);
    } else {
      expect(debrief.headline).not.toMatch(/accounted for/);
    }
    for (const card of debrief.scores) {
      expect(card.score).toBeGreaterThanOrEqual(0);
      expect(card.score).toBeLessThanOrEqual(100);
    }
  });

  test('the same seed plays out the same way again', () => {
    const again = playFixture(seed);
    expect(JSON.stringify(again.run.sim.state)).toBe(JSON.stringify(s));
    expect(again.run.sim.debugReveal().people).toEqual(trace.run.sim.debugReveal().people);
  });
});

describe('searching for more than one', () => {
  /** A two- or three-person mission advanced to just after the first rescue. */
  function afterFirstRescue(seed: string): ShiftRun {
    const sim = new MissionSim(seed);
    const run: ShiftRun = { sim, pilot: new Autopilot(sim) };
    briefing(sim, PLAN);
    opening(run, PLAN);
    respond(run, PLAN);
    let stop = false;
    try {
      rescueEveryone(run, PLAN, () => {
        if (!stop) {
          stop = true;
          throw new Error('stop');
        }
      });
    } catch (error) {
      if ((error as Error).message !== 'stop') throw error;
    }
    return run;
  }

  test('nothing in the shared state gives away where anyone still buried is', () => {
    const sim = new MissionSim(ENCOUNTER_FIXTURES.three);
    const run: ShiftRun = { sim, pilot: new Autopilot(sim) };
    briefing(sim, PLAN);
    opening(run, PLAN);
    hidden(sim.state, sim);
    respond(run, PLAN);
    hidden(sim.state, sim);
    rescueEveryone(run, PLAN, () => hidden(sim.state, sim));
  });

  test('the first rescue does not end the mission: the patient is settled, the marks come off, and the search goes on', () => {
    const { sim } = afterFirstRescue(ENCOUNTER_FIXTURES.two);
    const s = sim.state;
    expect(s.phase).toBe('incident');
    expect(rescueProgress(s)).toBe('1 of 2 rescued');
    expect(s.patient).toBeNull();
    expect(s.search.strike).toBeNull();
    expect(s.people.filter((p) => p.status === 'rescued')).toHaveLength(1);
    expect(s.people.filter((p) => p.status === 'unlocated')).toHaveLength(1);
    const rescued = s.people.find((p) => p.status === 'rescued')!;
    expect(s.search.markers.some((m) => (m.kind === 'alert' || m.kind === 'strike') && m.personId === rescued.id)).toBe(false);
    expect(s.debrief).toBeNull();
  });

  test('Moxie goes back to work without being sent, on a new line, and does not run straight at anyone', () => {
    const { sim, pilot } = afterFirstRescue(ENCOUNTER_FIXTURES.two);
    const s = sim.state;
    const sends = s.facts.moxieSends;
    expect(pilot.runUntil(() => s.moxie.state === 'ranging', 40)).toBe(true);
    expect(s.facts.moxieSends).toBe(sends);
    expect(s.facts.moxieResumes).toBe(1);
    const next = sim.debugReveal().people[s.people.findIndex((p) => p.status === 'unlocated')];
    const from = { ...s.moxie.pos };
    let travelled = 0;
    let last = { ...s.moxie.pos };
    let turns = 0;
    let heading: Vec | null = null;
    let sawWorking = false;
    pilot.runUntil(() => {
      const step = dist(s.moxie.pos, last);
      if (step > 0.5) {
        const dir = { x: (s.moxie.pos.x - last.x) / step, y: (s.moxie.pos.y - last.y) / step };
        if (heading && heading.x * dir.x + heading.y * dir.y < 0.3) turns++;
        heading = dir;
        travelled += step;
        last = { ...s.moxie.pos };
      }
      if (s.moxie.state === 'interest' || s.moxie.state === 'clue') sawWorking = true;
      return s.moxie.state === 'alert';
    }, 300);
    expect(s.moxie.state).toBe('alert');
    // She quarters and doubles back: a good deal further than the straight line, with real changes of direction.
    expect(travelled).toBeGreaterThan(dist(from, next.buried) * 1.4);
    expect(turns).toBeGreaterThanOrEqual(3);
    expect(sawWorking).toBe(true);
    const marker = s.search.markers.find((m) => m.kind === 'alert')!;
    expect(dist(marker.center, next.buried)).toBeLessThan(MOXIE.alertRadius);
    expect(dist(marker.center, next.buried)).toBeGreaterThan(25);
    // The alert marks a find. It rescues nobody.
    expect(s.people.filter((p) => p.status === 'located')).toHaveLength(1);
    expect(rescueProgress(s)).toBe('1 of 2 rescued');
    expect(s.phase).toBe('incident');
  });

  // The browser check's own rule for "no beeline" (e2e.mjs, followMoxie), measured on every step the sim takes, from
  // the step she set out on. She runs at 200 m a second, so a path read from outside the page a second or two late
  // sees only her last leg in to the scent, which is close to straight: that, not her search, is what read as a beeline.
  test('every time she ranges out again she runs well over the straight line to her next alert, at any frame pacing', { timeout: 60000 }, () => {
    for (const seed of [ENCOUNTER_FIXTURES.two, ENCOUNTER_FIXTURES.three]) {
      const legs: { path: number; straight: number }[][] = [];
      for (const dt of [1 / 60, 1 / 30, 0.1]) {
        const sim = new MissionSim(seed);
        const run: ShiftRun = { sim, pilot: new Autopilot(sim, dt) };
        const found: { path: number; straight: number }[] = [];
        let resumes = 0;
        let from: Vec | null = null;
        let path = 0;
        let last = { ...sim.state.moxie.pos };
        const step = sim.step.bind(sim);
        sim.step = (seconds: number): void => {
          step(seconds);
          const s = sim.state;
          if (s.facts.moxieResumes > resumes) {
            resumes = s.facts.moxieResumes;
            from = { ...last };
            path = 0;
          }
          if (from) {
            path += dist(s.moxie.pos, last);
            if (s.moxie.state === 'alert') {
              const marker = s.search.markers.find((m) => m.kind === 'alert')!;
              found.push({ path, straight: dist(from, marker.center) });
              from = null;
            }
          }
          last = { ...s.moxie.pos };
        };
        briefing(sim, PLAN);
        opening(run, PLAN);
        respond(run, PLAN);
        rescueEveryone(run, PLAN);
        expect(found).toHaveLength(sim.state.people.length - 1);
        for (const leg of found) expect(leg.path, `${seed}, commands every ${dt.toFixed(3)} s: an alert ${Math.round(leg.straight)} m away`).toBeGreaterThan(leg.straight * 1.25 + 40);
        legs.push(found);
      }
      // Her own steps are cut into fixed slices, so her search is the same search at any frame rate: only the
      // moment the player's last key press lands moves it, and by metres.
      for (const other of legs.slice(1)) {
        other.forEach((leg, i) => {
          expect(Math.abs(leg.straight - legs[0][i].straight)).toBeLessThan(30);
          expect(leg.path).toBeGreaterThan(legs[0][i].path * 0.75);
        });
      }
    }
  });

  test('she holds the find until the player acts, and never alerts twice on the same person', () => {
    const { sim, pilot } = afterFirstRescue(ENCOUNTER_FIXTURES.two);
    const s = sim.state;
    pilot.runUntil(() => s.moxie.state === 'alert', 300);
    const alerts = (): number => s.search.markers.filter((m) => m.kind === 'alert').length;
    expect(alerts()).toBe(1);
    const held = { ...s.moxie.pos };
    pilot.run(45);
    expect(s.moxie.state).toBe('alert');
    expect(dist(s.moxie.pos, held)).toBeLessThan(1);
    expect(alerts()).toBe(1);
    expect(s.people.filter((p) => p.status === 'located')).toHaveLength(1);
    // Sending her again while she is holding a find is refused or leads to no second alert.
    sim.sendMoxieTo(s.incident!.searchArea.center);
    pilot.run(40);
    expect(alerts()).toBe(1);
    expect(s.people.filter((p) => p.status === 'located')).toHaveLength(1);
  });

  test('repeating the rescue action on someone already rescued changes nothing', () => {
    const { sim, pilot } = afterFirstRescue(ENCOUNTER_FIXTURES.three);
    const s = sim.state;
    const rescued = s.people.find((p) => p.status === 'rescued')!;
    const before = JSON.stringify({ people: s.people, rescues: s.facts.rescues });
    pilot.moveTo(rescued.pos!, 8, 60);
    // Ping, dig and interact again on the spot where they were dug out.
    for (let i = 0; i < 12; i++) {
      sim.interact();
      sim.ping();
      pilot.run(1.5);
    }
    expect(s.people.filter((p) => p.status === 'rescued')).toHaveLength(1);
    expect(s.facts.rescues).toHaveLength(1);
    expect(s.patient).toBeNull();
    expect(rescueProgress(s)).toBe('1 of 3 rescued');
    expect(JSON.stringify({ people: s.people.filter((p) => p.status === 'rescued'), rescues: s.facts.rescues })).toBe(
      JSON.stringify({ people: (JSON.parse(before) as { people: typeof s.people }).people.filter((p) => p.status === 'rescued'), rescues: (JSON.parse(before) as { rescues: unknown }).rescues }),
    );
  });

  test('she can be recalled and the player can finish by probe alone', () => {
    const { sim, pilot } = afterFirstRescue(ENCOUNTER_FIXTURES.two);
    const s = sim.state;
    pilot.runUntil(() => s.moxie.state === 'ranging', 40);
    expect(sim.recallMoxie().ok).toBe(true);
    pilot.runUntil(() => s.moxie.state === 'heel' || s.moxie.state === 'recovering', 60);
    expect(pilot.sweepForSignal()).toBe(true);
    expect(pilot.homeIn()).toBe(true);
    expect(s.people.filter((p) => p.status === 'located')).toHaveLength(1);
    expect(s.people.find((p) => p.status === 'located')!.locatedBy).toBe('probe');
    expect(pilot.dig()).toBe(true);
    expect(pilot.stabilize()).toBe(true);
    expect(rescueProgress(s)).toBe('All accounted for');
    expect(s.phase).toBe('evacuation');
  });

  test('a restart mid-search starts clean', () => {
    const { sim } = afterFirstRescue(ENCOUNTER_FIXTURES.two);
    expect(sim.state.people.length).toBe(2);
    const fresh = new MissionSim(ENCOUNTER_FIXTURES.two);
    expect(fresh.state.people).toEqual([]);
    expect(fresh.state.patient).toBeNull();
    expect(fresh.state.search.markers).toEqual([]);
    expect(fresh.state.moxie.state).toBe('heel');
    expect(fresh.state.drone.flight).toBeNull();
    expect(rescueProgress(fresh.state)).toBe('');
  });
});
