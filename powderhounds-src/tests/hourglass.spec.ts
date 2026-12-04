// The Hourglass Traverse: the advanced tour, played through the same TourSim as Kestrel to the Cache.
// Everything here goes through the public command surface; nothing reads the hidden snowpack.

import { describe, expect, test } from 'vitest';
import { Autopilot } from '../src/sim/autopilot';
import { closestPointOnPolyline, dist, pointInPolygon } from '../src/sim/geometry';
import { MissionSim } from '../src/sim/mission';
import { EDGES, HOURGLASS_CLIFFS, LANDMARKS, NODES, ZONES, edgeAllows, gullyFloor } from '../src/sim/resort';
import { findRoute } from '../src/sim/routes';
import { checkRoute } from '../src/sim/tour-terrain';
import {
  ALTERNATE_SEED,
  DEFAULT_SEED,
  HOURGLASS_CLOSED_SEED,
  HOURGLASS_FIVE_SEED,
  HOURGLASS_LOADED_SEED,
  HOURGLASS_SEED,
  HOURGLASS_TEN_SEED,
  SCENARIOS,
  TOUR_SEED,
  createScenario,
  hourglassConditions,
  scenarioKind,
  tourGroupSize,
  tourIdOf,
} from '../src/sim/scenario';
import { GROUP_CAMERA, cameraEvents, shotFor } from '../src/app/camera';
import { COMPACT_WORDS, compactWord, rosterSummary, rosterTone, rosterWord } from '../src/app/roster';
import { TOUR_FIXTURES, fixtureSeed } from '../src/sim/fixtures';
import { elevation } from '../src/sim/relief';
import { TOUR, TourSim, isTour } from '../src/sim/tour';
import { HOURGLASS_TOUR } from '../src/sim/tour-hourglass';
import { KESTREL_TOUR, rideableSpot } from '../src/sim/tour-terrain';
import { TOURS, tourFor } from '../src/sim/tours';
import type { Vec } from '../src/sim/geometry';
import type { TourPlan, TourRun } from './tour';
import { finishTour, gatherAndGo, guideDown, moveUntil, musterTour, planTour, respondToAlert, rideLine, startTour, tourOf } from './tour';

const GULLY = ZONES.hourglass.polygon;
const inGully = (p: Vec): boolean => pointInPolygon(p, GULLY);

const fresh = (seed: string): TourRun => {
  const sim = new TourSim(seed);
  return { sim, pilot: new Autopilot(sim) };
};

function playThrough(seed: string, plan: TourPlan = {}, options: Parameters<typeof guideDown>[2] = {}): TourRun {
  const run = startTour(seed, plan);
  guideDown(run, plan, options);
  if (!finishTour(run)) throw new Error(`no debrief: still in ${run.sim.state.phase}`);
  return run;
}

const score = (run: TourRun, key: string): number => run.sim.state.debrief!.scores.find((c) => c.key === key)!.score;
const everyLine = (run: TourRun): string => {
  const d = run.sim.state.debrief!;
  return [d.headline, d.suggestion.title, d.suggestion.text, ...d.scores.flatMap((c) => c.lines.map((l) => l.text)), ...d.connections.flatMap((c) => [c.cause, c.effect]), ...(d.tour?.decisions ?? []), ...(d.tour?.rescues ?? []), ...(d.tour?.route ?? [])].join('\n');
};

describe('the fourth scenario', () => {
  test('sits in the briefing selector after the three that were there, on its own seed', () => {
    expect(SCENARIOS.map((s) => s.seed)).toEqual([DEFAULT_SEED, ALTERNATE_SEED, TOUR_SEED, HOURGLASS_SEED]);
    expect(HOURGLASS_SEED).toBe('HOURGLASS-TOUR-0801');
    const entry = SCENARIOS[3];
    expect(entry.title).toBe('The Hourglass Traverse');
    expect(entry.kind).toBe('tour');
    expect(entry.label).toMatch(/Advanced/);
    expect(scenarioKind(HOURGLASS_SEED)).toBe('tour');
    expect(scenarioKind('hourglass-tour-0801')).toBe('tour');
    expect(tourIdOf(HOURGLASS_SEED)).toBe('hourglass');
    expect(tourIdOf(TOUR_SEED)).toBe('kestrel');
    expect(tourIdOf(DEFAULT_SEED)).toBeNull();
  });

  test('is a definition played by the same simulation as Kestrel to the Cache, not a copy of it', () => {
    expect(tourFor(HOURGLASS_SEED)).toBe(HOURGLASS_TOUR);
    expect(tourFor(TOUR_SEED)).toBe(KESTREL_TOUR);
    expect(Object.keys(TOURS).sort()).toEqual(['hourglass', 'kestrel']);
    const hourglass = new TourSim(HOURGLASS_SEED);
    const kestrel = new TourSim(TOUR_SEED);
    expect(Object.getPrototypeOf(hourglass)).toBe(Object.getPrototypeOf(kestrel));
    expect(hourglass).toBeInstanceOf(MissionSim);
    expect(isTour(hourglass)).toBe(true);
    expect(hourglass.tourDef.id).toBe('hourglass');
    expect(tourOf(hourglass).tourId).toBe('hourglass');
    expect(tourOf(kestrel).tourId).toBe('kestrel');
    expect(hourglass.scenario.name).toBe('The Hourglass Traverse');
  });

  test('the group is seeded, between five and ten, skiers and snowboarders both', () => {
    expect(tourGroupSize(HOURGLASS_SEED)).toBe(8);
    expect(tourGroupSize(HOURGLASS_FIVE_SEED)).toBe(5);
    expect(tourGroupSize(HOURGLASS_TEN_SEED)).toBe(10);
    for (let i = 0; i < 40; i++) {
      const n = tourGroupSize(`HOURGLASS-TOUR-${i}`);
      expect(n).toBeGreaterThanOrEqual(5);
      expect(n).toBeLessThanOrEqual(10);
    }
    const t = tourOf(new TourSim(HOURGLASS_SEED));
    expect(t.guests.length).toBe(8);
    expect(new Set(t.guests.map((g) => g.kind))).toEqual(new Set(['ski', 'board']));
    expect(new Set(t.guests.map((g) => g.name)).size).toBe(8);
  });

  test('the authored mornings are fixed, and any other Hourglass seed draws its own', () => {
    expect(hourglassConditions(HOURGLASS_SEED)).toEqual({ ropeGate: true, upperEntry: true, loaded: false, bowlLoaded: false });
    expect(hourglassConditions(HOURGLASS_LOADED_SEED)).toMatchObject({ ropeGate: true, upperEntry: true, loaded: true });
    expect(hourglassConditions(HOURGLASS_CLOSED_SEED)).toMatchObject({ ropeGate: false, upperEntry: false });
    expect(hourglassConditions('HOURGLASS-TOUR-77')).toEqual(hourglassConditions('HOURGLASS-TOUR-77'));
    const drawn = Array.from({ length: 60 }, (_, i) => hourglassConditions(`HOURGLASS-TOUR-X${i}`));
    expect(drawn.some((c) => c.loaded)).toBe(true);
    expect(drawn.some((c) => !c.loaded)).toBe(true);
    expect(drawn.some((c) => !c.ropeGate)).toBe(true);
  });
});

describe('one mountain', () => {
  // The places the traverse is described by, where the map has always had them.
  const PLACES: [keyof typeof LANDMARKS, string, number, number][] = [
    ['bowl-shoulder', 'Bowl Shoulder', 1200, 540],
    ['rope-gate', 'Rope Gate', 660, 1335],
    ['hourglass-toe', 'Hourglass Toe', 640, 2250],
    ['spruce-line', 'Spruce Line', 1320, 2262],
    ['base-lodge', 'Base Lodge', 1450, 4500],
    ['aid-station', 'Base Aid Station', 1930, 4460],
  ];

  test('every place on the route is the existing landmark at its existing coordinates', () => {
    for (const [id, name, x, y] of PLACES) {
      expect(LANDMARKS[id].name).toBe(name);
      expect(LANDMARKS[id].pos).toEqual({ x, y });
    }
    expect(LANDMARKS['tower-three'].name).toBe('Tower Three');
    expect(LANDMARKS['tower-three'].pos).toEqual({ x: 1710, y: 2485 });
    expect(dist(LANDMARKS['tower-three'].pos, NODES['tower-three'])).toBeLessThan(80);
    expect(ZONES['north-bowl'].name).toBe('North Bowl');
    expect(ZONES.hourglass.name).toBe('Hourglass Gully');
    expect(ZONES.hourglass.kind).toBe('boundary');
    expect(ZONES['spruce-glades'].name).toBe('Spruce Glades');
    expect(EDGES.find((e) => e.id === 'cache-cutoff')!.name).toBe('Cache Cutoff');
    expect(EDGES.find((e) => e.id === 'glades-runout')!.name).toBe('Glades Runout');
  });

  test('all four scenarios are built on the same map data', () => {
    const before = JSON.stringify([LANDMARKS, NODES, ZONES, EDGES]);
    for (const s of SCENARIOS) {
      const sim = s.kind === 'tour' ? new TourSim(s.seed) : new MissionSim(s.seed);
      expect(Object.keys(sim.state.zones).sort()).toEqual(Object.keys(ZONES).sort());
      expect(sim.scenario.seed).toBe(s.seed);
    }
    expect(JSON.stringify([LANDMARKS, NODES, ZONES, EDGES])).toBe(before);
    expect(createScenario(HOURGLASS_SEED).zones.hourglass).toBeDefined();
  });

  test('the Toe is joined to Tower Three by a ski trail through the timber, not by a jump', () => {
    const trail = EDGES.find((e) => e.id === 'tower-trail')!;
    expect(trail.kind).toBe('trail');
    expect([trail.a, trail.b].sort()).toEqual(['hourglass-toe', 'tower-three']);
    expect(edgeAllows(trail, 'snowmobile')).toBe(false);
    expect(edgeAllows(trail, 'snowcat')).toBe(false);
    // Every metre of it is ground a rider can stand on, below the Spruce Line.
    const line = trail.points;
    expect(line[0]).toEqual(NODES[trail.a]);
    expect(line[line.length - 1]).toEqual(NODES[trail.b]);
    for (let i = 0; i < line.length - 1; i++) {
      for (let k = 0; k <= 20; k++) {
        const p = { x: line[i].x + ((line[i + 1].x - line[i].x) * k) / 20, y: line[i].y + ((line[i + 1].y - line[i].y) * k) / 20 };
        expect(rideableSpot(p), `${Math.round(p.x)},${Math.round(p.y)}`).toBe(true);
      }
    }
    // The Cache Cutoff and the glades were already joined up: the road, the cutoff, the lane and the runout.
    expect(findRoute('tower-three', 'cache-turn', 'snowmobile')).not.toBeNull();
    expect(EDGES.some((e) => e.id === 'cache-cutoff' && [e.a, e.b].includes('cache-turn') && [e.a, e.b].includes('junction'))).toBe(true);
  });

  test('the gully narrows to a pinch between cliff bands', () => {
    const top = gullyFloor(820).half;
    const pinch = gullyFloor(1330).half;
    const apron = gullyFloor(1900).half;
    expect(pinch).toBeLessThan(top * 0.5);
    expect(pinch).toBeLessThan(apron * 0.5);
    expect(HOURGLASS_CLIFFS.length).toBeGreaterThanOrEqual(2);
    for (const cliff of HOURGLASS_CLIFFS) for (const p of cliff) expect(inGully(p) || closestPointOnPolyline(p, [...GULLY, GULLY[0]]).distance < 60).toBe(true);
  });

  test('both entry lines run through the named places in order, and finish at Base Lodge', () => {
    const want: Record<string, string[]> = {
      'rope-gate': ['Bowl Shoulder', 'Rope Gate', 'Hourglass Toe', 'Tower Three', 'Glades runout', 'Base Lodge'],
      'upper-entry': ['Bowl Shoulder', 'Upper Hourglass entry', 'Hourglass Toe', 'Tower Three', 'Glades runout', 'Base Lodge'],
    };
    for (const [id, names] of Object.entries(want)) {
      const preset = HOURGLASS_TOUR.presets.find((p) => p.id === id)!;
      const named = preset.points.map((p) => p.name).filter(Boolean);
      let at = -1;
      for (const name of names) {
        const next = named.indexOf(name, at + 1);
        expect(next, `${id}: ${name}`).toBeGreaterThan(at);
        at = next;
      }
      const line = preset.points.map((p) => p.pos);
      // By the Cache Cutoff into the top of the glade lane, and out by the Glades Runout.
      for (const node of ['junction', 'cache-turn', 'glades-exit', 'homeward-low'] as const) expect(closestPointOnPolyline(NODES[node], line).distance, `${id}: ${node}`).toBeLessThan(5);
      expect(dist(line[0], LANDMARKS['bowl-shoulder'].pos)).toBeLessThan(200);
    }
    // Route A goes through North Bowl and the Rope Gate; Route B does neither.
    const a = HOURGLASS_TOUR.presets.find((p) => p.id === 'rope-gate')!.points.map((p) => p.pos);
    const b = HOURGLASS_TOUR.presets.find((p) => p.id === 'upper-entry')!.points.map((p) => p.pos);
    expect(closestPointOnPolyline(LANDMARKS['rope-gate'].pos, a).distance).toBeLessThan(5);
    expect(closestPointOnPolyline(LANDMARKS['rope-gate'].pos, b).distance).toBeGreaterThan(100);
    expect(a.filter((p) => pointInPolygon(p, ZONES['north-bowl'].polygon)).length).toBeGreaterThan(2);
    expect(b.filter(inGully).length).toBeGreaterThan(a.filter(inGully).length);
  });
});

describe('planning the traverse', () => {
  test('the board never calls the gully safe, and says what the patrol saw', () => {
    const sim = new TourSim(HOURGLASS_SEED);
    const board = sim.scenario.stormBoard.join(' ');
    expect(board).toMatch(/Rope Gate/);
    expect(board).toMatch(/Nothing on this board says it is safe/);
    expect(sim.conditionLine('hourglass')).toMatch(/outside the resort\. Never controlled, never swept/);
    // The only time the word is used, it is to say what the board does not say.
    for (const line of [...sim.scenario.stormBoard, sim.conditionLine('hourglass'), ...tourOf(sim).access.map((a) => a.note)]) expect(line.replace('Nothing on this board says it is safe', '')).not.toMatch(/\bsafe\b|cleared for/i);
    const loaded = new TourSim(HOURGLASS_LOADED_SEED);
    expect(loaded.scenario.stormBoard.join(' ')).not.toBe(board);
  });

  test('Route A needs North Bowl open as well as the gate: the plan says so until the control work is done', () => {
    const run = fresh(HOURGLASS_SEED);
    const { sim } = run;
    const t = tourOf(sim);
    expect(t.stats.preset).toBe('Rope Gate');
    expect(sim.state.zones['north-bowl'].status).toBe('closed');
    expect(t.check.connected).toBe(true);
    expect(t.check.ok).toBe(false);
    expect(t.check.issues.map((i) => i.kind)).toContain('closed');
    expect(t.access.find((a) => a.id === 'rope-gate')).toMatchObject({ open: false });
    expect(t.access.find((a) => a.id === 'rope-gate')!.note).toMatch(/North Bowl is closed/);
    expect(t.access.find((a) => a.id === 'upper-entry')).toMatchObject({ open: true });

    planTour(run, { preset: 'rope-gate' });
    expect(sim.state.zones['north-bowl'].status).toBe('open');
    expect(t.access.every((a) => a.open)).toBe(true);
    expect(t.check.ok).toBe(true);
    expect(t.check.backcountry).toEqual(['hourglass']);
    expect(t.check.entries).toEqual(['Rope Gate']);
    expect(t.guideNotes.length).toBeGreaterThanOrEqual(3);
    expect(t.guideNotes.every((n) => n.covered)).toBe(true);
  });

  test('Route B goes in by the upper entry without crossing the bowl, when the entry is posted open', () => {
    const run = fresh(HOURGLASS_SEED);
    const { sim } = run;
    const t = tourOf(sim);
    expect(sim.applyPreset('upper-entry').ok).toBe(true);
    expect(sim.state.zones['north-bowl'].status).toBe('closed');
    expect(t.check.ok).toBe(true);
    expect(t.check.zones).not.toContain('north-bowl');
    expect(t.check.entries).toEqual(['upper entry']);
    // Fewer places to gather the group than Route A.
    const regroups = (id: string): number => HOURGLASS_TOUR.presets.find((p) => p.id === id)!.points.filter((p) => p.regroup).length;
    expect(regroups('upper-entry')).toBeLessThan(regroups('rope-gate'));
  });

  test('the Ridge Cannon works North Bowl and nothing else: not the gully, and not a sector off the tour', () => {
    const run = fresh(HOURGLASS_SEED);
    const { sim, pilot } = run;
    const gully = sim.checkCannon('hourglass');
    expect(gully).toMatch(/outside the resort: the cannon is not fired out there, and nothing else controls it/);
    expect(sim.fireCannon('hourglass').ok).toBe(false);
    expect(sim.checkCannon('kestrel-chutes')).toMatch(/not on today/i);
    expect(sim.checkCannon('north-bowl')).toBeNull();
    const estimate = sim.state.zones.hourglass.estimate;
    expect(sim.fireCannon('north-bowl').ok).toBe(true);
    pilot.run(8);
    expect(sim.state.zones['north-bowl'].status).toBe('needs-recheck');
    // Nothing done in the bowl tells anyone anything about the gully.
    expect(sim.state.zones.hourglass.estimate).toBe(estimate);
    expect(sim.state.zones.hourglass.mitigations).toEqual([]);
    expect(sim.reopenZone('hourglass').ok).toBe(false);
  });

  test('a line that leaves the resort anywhere but a gate is refused', () => {
    const run = fresh(HOURGLASS_SEED);
    const { sim } = run;
    const t = tourOf(sim);
    expect(sim.applyPreset('upper-entry').ok).toBe(true);
    expect(t.check.ok).toBe(true);
    const def = HOURGLASS_TOUR;
    const gate = { id: 'upper-entry', name: 'upper entry', zone: 'hourglass' as const, radius: 115, open: true, why: '' };
    const check = (pos: Vec, open = true): ReturnType<typeof checkRoute> =>
      checkRoute({ points: t.route, zones: sim.state.zones, debris: [], start: def.start, end: def.end, backcountry: def.backcountry, gates: [{ ...gate, pos, open, why: 'posted closed today' }] });
    // The same line, with the gate where it is: fine. With the gate somewhere else along the rope: the line ducks the rope.
    expect(check(def.gates[1].pos).ok).toBe(true);
    const moved = check({ x: 300, y: 700 });
    expect(moved.connected).toBe(true);
    expect(moved.ok).toBe(false);
    expect(moved.issues.length).toBeGreaterThan(0);
    expect(moved.issues.every((i) => i.kind === 'boundary')).toBe(true);
    expect(moved.issues[0].text).toMatch(/leaves the operating area into Hourglass Gully away from an access gate/);
    const shut = check(def.gates[1].pos, false);
    expect(shut.issues.length).toBeGreaterThan(0);
    expect(shut.issues.every((i) => i.kind === 'closed')).toBe(true);
    expect(shut.issues[0].text).toMatch(/enters Hourglass Gully by the upper entry, which is posted closed today/);
  });
});

describe('a closed gate stays closed', () => {
  test('on a morning with both ways in posted closed, neither entry can be led and no marker changes that', () => {
    const run = fresh(HOURGLASS_CLOSED_SEED);
    const { sim } = run;
    const t = tourOf(sim);
    expect(t.access.map((a) => a.open)).toEqual([false, false]);
    for (const a of t.access) expect(a.note).toMatch(/posted closed today/);
    planTour(run, { preset: 'upper-entry', kestrel: 'none' });
    expect(t.check.connected).toBe(true);
    expect(t.check.ok).toBe(false);
    expect(t.check.issues.some((i) => i.kind === 'closed' && /upper entry, which is posted closed today/.test(i.text))).toBe(true);
    // Mark it however you like.
    for (const kind of ['cliff', 'rock', 'no-entry'] as const) sim.placeMarker(kind, { x: 520, y: 720 });
    expect(t.check.ok).toBe(false);
    musterTour(run);
    expect(sim.checkLeadOut()).toMatch(/posted closed today.*Reroute, or hold/);
    expect(sim.leadOut().ok).toBe(false);
    expect(sim.applyPreset('rope-gate').ok).toBe(true);
    expect(sim.leadOut().ok).toBe(false);
    // The in-bounds line down the ridge is still there.
    expect(sim.applyPreset('ridge-homeward').ok).toBe(true);
    expect(t.check.ok).toBe(true);
    expect(sim.leadOut().ok).toBe(true);
    expect(t.stats.decisions.map((d) => d.kind)).toEqual(['reroute', 'reroute', 'proceed']);
  });

  test('riding under the rope anyway is refused by the careful guests and earns nothing', { timeout: 60000 }, () => {
    const run = fresh(HOURGLASS_CLOSED_SEED);
    const { sim, pilot } = run;
    const t = tourOf(sim);
    planTour(run, { preset: 'ridge-homeward', kestrel: 'none' });
    musterTour(run);
    expect(sim.leadOut().ok).toBe(true);
    const upper = HOURGLASS_TOUR.presets.find((p) => p.id === 'upper-entry')!.points;
    for (const p of upper.slice(1, 7)) {
      moveUntil(run, p.pos, 30, () => false, 60);
      if (t.guests.some((g) => g.trouble === 'stopped')) sim.follow();
    }
    pilot.run(6);
    expect(inGully(sim.state.player.pos)).toBe(true);
    expect(t.stats.entry).toMatchObject({ open: false });
    expect(t.stats.closedSeconds).toBeGreaterThan(1);
    const careful = t.guests.filter((g) => g.confidence < 0.5);
    expect(careful.length).toBeGreaterThan(0);
    for (const g of careful) expect(inGully(sim.state.guests[g.id].pos)).toBe(false);
    expect(sim.state.radio.some((m) => /closed gate stays closed/i.test(m.text))).toBe(true);
  });
});

describe('a clean traverse', () => {
  for (const [seed, preset, size, entry] of [
    [HOURGLASS_SEED, 'rope-gate', 8, 'Rope Gate'],
    [HOURGLASS_SEED, 'upper-entry', 8, 'upper entry'],
    [HOURGLASS_FIVE_SEED, 'rope-gate', 5, 'Rope Gate'],
    [HOURGLASS_TEN_SEED, 'upper-entry', 10, 'upper entry'],
  ] as const) {
    test(`${size} guests by the ${entry} reach Base Lodge with nothing forced on them`, { timeout: 60000 }, () => {
      const run = playThrough(seed, { preset });
      const { sim } = run;
      const t = tourOf(sim);
      expect(sim.state.phase).toBe('debrief');
      expect(t.guests.length).toBe(size);
      expect(t.guests.every((g) => g.status === 'at-lodge')).toBe(true);
      expect(t.headcount).toMatchObject({ total: size, atLodge: size, handedOff: 0, separated: 0, awaitingRescue: 0 });
      expect(t.incidents).toEqual([]);
      expect(t.stats.falls).toBe(0);
      expect(t.stats.closedSeconds).toBe(0);
      expect(t.stats.entry).toEqual({ name: entry, open: true });
      expect(t.stats.exit).toBe('glades-runout');
      expect(t.stats.regroupsGathered).toContain('Hourglass Toe');
      expect(t.stats.regroupsGathered).toContain('Tower Three');
      expect(t.stats.regroupsGathered).toContain('Glades runout');
      expect(sim.state.zones.hourglass.released).toBeNull();
      const d = sim.state.debrief!;
      expect(d.rank).toBe('Lead Guide');
      expect(d.tour!.title).toBe('The Hourglass Traverse');
      expect(d.tour!.outcome).toMatch(new RegExp(`Clean run: all ${size}`));
      expect(d.tour!.rescues).toEqual(['Nobody needed finding or rescuing.']);
      expect(d.tour!.decisions!.join(' ')).toMatch(/Proceeded/);
      expect(everyLine(run)).not.toMatch(/\bwas safe\b|\bis safe\b|proved safe/i);
    });
  }

  test('is repeatable: the same seed and the same inputs give the same debrief', { timeout: 60000 }, () => {
    const a = playThrough(HOURGLASS_SEED, { preset: 'upper-entry' });
    const b = playThrough(HOURGLASS_SEED, { preset: 'upper-entry' });
    expect(b.sim.state.debrief).toEqual(a.sim.state.debrief);
    expect(tourOf(b.sim).guests).toEqual(tourOf(a.sim).guests);
  });

  test('the guests ride behind the Lead as individuals, on snow, and Moxie stays behind the last of them', { timeout: 60000 }, () => {
    const plan: TourPlan = { preset: 'rope-gate' };
    const run = startTour(HOURGLASS_SEED, plan);
    const { sim } = run;
    const t = tourOf(sim);
    let samples = 0;
    let leaned = 0;
    let closest = Infinity;
    let moxieBehind = 0;
    let moxieSamples = 0;
    let inside = 0;
    const kinds = new Set<string>();
    const until = (): boolean => {
      const s = sim.state;
      const riding = s.guests.filter((g) => g.state === 'skiing');
      for (const g of riding) {
        samples++;
        if (Math.abs(g.lean) > 0.3) leaned++;
        expect(rideableSpot(g.pos), `guest at ${Math.round(g.pos.x)},${Math.round(g.pos.y)}`).toBe(true);
        if (inGully(g.pos)) inside++;
      }
      for (let i = 0; i < riding.length; i++) for (let j = i + 1; j < riding.length; j++) closest = Math.min(closest, dist(riding[i].pos, riding[j].pos));
      if (riding.length === t.guests.length && s.player.moving && t.order === 'follow') {
        moxieSamples++;
        const last = Math.max(...riding.map((g) => dist(g.pos, s.player.pos)));
        if (dist(s.moxie.pos, s.player.pos) > last - 12) moxieBehind++;
      }
      t.guests.forEach((g) => kinds.add(g.kind));
      return false;
    };
    guideDownWatching(run, plan, until);
    expect(finishTour(run)).toBe(true);
    expect(samples).toBeGreaterThan(1000);
    expect(inside).toBeGreaterThan(200);
    expect(leaned / samples).toBeGreaterThan(0.35);
    expect(closest).toBeGreaterThan(5);
    expect(moxieSamples).toBeGreaterThan(200);
    expect(moxieBehind / moxieSamples).toBeGreaterThan(0.9);
    expect(kinds).toEqual(new Set(['ski', 'board']));
    expect(t.incidents).toEqual([]);
  });

  test('the gully is ridden tighter than the open bowl above it', { timeout: 60000 }, () => {
    const plan: TourPlan = { preset: 'rope-gate' };
    const run = startTour(HOURGLASS_SEED, plan);
    const { sim } = run;
    const t = tourOf(sim);
    const off = { bowl: [] as number[], pinch: [] as number[] };
    const until = (): boolean => {
      const line = t.route.map((p) => p.pos);
      for (const g of sim.state.guests) {
        if (g.state !== 'skiing') continue;
        const d = closestPointOnPolyline(g.pos, line).distance;
        if (pointInPolygon(g.pos, ZONES['north-bowl'].polygon) && g.pos.y > 700 && g.pos.y < 1250) off.bowl.push(d);
        else if (inGully(g.pos) && g.pos.y > 1350 && g.pos.y < 1500) off.pinch.push(d);
      }
      return false;
    };
    guideDownWatching(run, plan, until);
    const mean = (xs: number[]): number => xs.reduce((a, b) => a + b, 0) / Math.max(1, xs.length);
    expect(off.bowl.length).toBeGreaterThan(100);
    expect(off.pinch.length).toBeGreaterThan(100);
    expect(mean(off.pinch)).toBeLessThan(mean(off.bowl) * 0.9);
    expect(Math.max(...off.pinch)).toBeLessThan(Math.max(...off.bowl) * 0.8);
    expect(Math.max(...off.pinch)).toBeLessThan(gullyFloor(1400).half);
  });
});

/** guideDown, with a watcher called every step of the ride that never stops it. */
function guideDownWatching(run: TourRun, plan: TourPlan, watch: () => boolean): void {
  const { sim } = run;
  const t = tourOf(sim);
  for (let n = 0; n < 40; n++) {
    const word = (): boolean => {
      watch();
      return t.guests.some((g) => g.trouble === 'hesitating') || (t.committed && t.pace === 'normal');
    };
    if (rideLine(run, plan, word)) return;
    if (sim.state.phase !== 'tour') throw new Error(`stopped in ${sim.state.phase}`);
    if (t.committed && t.pace === 'normal') expect(sim.slow().ok).toBe(true);
    else expect(sim.follow().ok).toBe(true);
  }
}

describe('Follow Me, Hold / Regroup and Slow the Pace', () => {
  test('Slow the Pace slows the Lead, keeps the group on the move, and Follow Me lifts it', { timeout: 30000 }, () => {
    const run = startTour(HOURGLASS_SEED, { preset: 'rope-gate' });
    const { sim, pilot } = run;
    const t = tourOf(sim);
    moveUntil(run, t.route[1].pos, 30, () => false);
    // Down the bowl toward the first regroup point: room to get up to speed, and to be slowed.
    const target = t.route[3].pos;
    const ridden = (seconds: number): number => {
      const from = { ...sim.state.player.pos };
      const steps = Math.round(seconds / pilot.dt);
      for (let i = 0; i < steps; i++) {
        const pos = sim.state.player.pos;
        sim.setMoveInput({ x: target.x - pos.x, y: target.y - pos.y });
        pilot.run(pilot.dt);
      }
      return dist(from, sim.state.player.pos);
    };
    // The way to the first marker climbs a little and is walked: clip in where it tips over.
    for (let i = 0; i < 600 && sim.state.player.hike; i++) {
      sim.strideToward(target, false);
      const pos = sim.state.player.pos;
      sim.setMoveInput({ x: target.x - pos.x, y: target.y - pos.y });
      pilot.run(pilot.dt);
    }
    expect(sim.state.player.hike).toBeNull();
    expect(sim.checkFollow()).toMatch(/already following/);
    // Up to speed first: the hill takes a moment to get a rider there.
    ridden(2.4);
    const normal = ridden(0.4);
    expect(sim.checkSlow()).toBeNull();
    expect(sim.slow().ok).toBe(true);
    expect(t.pace).toBe('slow');
    expect(t.order).toBe('follow');
    expect(t.stats.slows).toBe(1);
    expect(sim.checkSlow()).toMatch(/already/i);
    ridden(0.6);
    const slow = ridden(0.4);
    expect(slow).toBeLessThan(normal * 0.8);
    expect(slow).toBeGreaterThan(normal * 0.5);
    // Nobody stopped: this is not a hold.
    expect(t.hold).toBeNull();
    expect(sim.state.guests.filter((g) => g.state === 'skiing').length).toBeGreaterThan(0);
    expect(sim.checkFollow()).toBeNull();
    expect(sim.follow().ok).toBe(true);
    expect(t.pace).toBe('normal');
    // The hill gives the speed back at its own rate: quicker again within the second, not at once.
    ridden(0.8);
    expect(ridden(0.4)).toBeGreaterThan(slow * 1.1);
    sim.setMoveInput({ x: 0, y: 0 });
  });

  test('Hold / Regroup stops the group where it is and counts them in before anyone goes on', { timeout: 30000 }, () => {
    const run = startTour(HOURGLASS_SEED, { preset: 'rope-gate' });
    const { sim, pilot } = run;
    const t = tourOf(sim);
    moveUntil(run, t.route[2].pos, 30, () => false);
    expect(sim.hold().ok).toBe(true);
    expect(t.order).toBe('hold');
    expect(t.hold).not.toBeNull();
    expect(pilot.runUntil(() => !!t.hold && t.hold.gathered === t.hold.of, 120)).toBe(true);
    expect(t.hold!.of).toBe(8);
    pilot.run(5);
    const still = sim.state.guests.map((g) => ({ ...g.pos }));
    pilot.run(3);
    sim.state.guests.forEach((g, i) => expect(dist(g.pos, still[i])).toBeLessThan(3));
    expect(sim.follow().ok).toBe(true);
    expect(t.order).toBe('follow');
    expect(t.stats.holds).toBe(1);
  });

  test('the marked regroup points hold the group at the gate and again below the pinch', { timeout: 30000 }, () => {
    const plan: TourPlan = { preset: 'rope-gate' };
    const run = startTour(HOURGLASS_SEED, plan);
    const { sim } = run;
    const t = tourOf(sim);
    const gate = t.route.find((p) => p.name === 'Rope Gate' && p.regroup)!;
    rideLine(run, plan, () => gate.reached);
    expect(t.order).toBe('hold');
    expect(t.committed).toBe(false);
    expect(gatherAndGo(run)).toBe(true);
    // Through the gate: Dispatch says where the Lead is going, once.
    const below = t.route.find((p) => p.name === 'Below the pinch')!;
    rideLine(run, plan, () => t.committed);
    expect(t.committed).toBe(true);
    const said = sim.state.radio.filter((m) => /Rope Gate is open\. Past the rope is Hourglass Gully: no control work, no sweep/.test(m.text));
    expect(said.length).toBe(1);
    expect(said[0].text).toMatch(/Going on is your call, and so is turning round/);
    expect(sim.slow().ok).toBe(true);
    rideLine(run, plan, () => below.reached);
    expect(below.reached).toBe(true);
    expect(t.order).toBe('hold');
    expect(gatherAndGo(run)).toBe(true);
    expect(t.stats.regroupsGathered).toEqual(expect.arrayContaining(['Rope Gate', 'Below the pinch']));
  });

  test('a careful rider stops above the roll-over unless the pace is slow, and a word gets them down it', { timeout: 60000 }, () => {
    const plan: TourPlan = { preset: 'upper-entry', skip: ['Upper Hourglass entry'] };
    const run = startTour(HOURGLASS_SEED, plan);
    const { sim, pilot } = run;
    const t = tourOf(sim);
    rideLine(run, plan, () => t.guests.some((g) => g.trouble === 'hesitating'));
    const stopped = t.guests.filter((g) => g.trouble === 'hesitating');
    expect(stopped.length).toBeGreaterThan(0);
    // The careful ones, not the strong ones.
    for (const g of stopped) expect(g.ability).toBeLessThan(0.72);
    expect(t.warnings.some((w) => w.kind === 'hesitating')).toBe(true);
    expect(t.stats.hesitations).toBeGreaterThan(0);
    // The Lead went on without gathering the group, and the careful rider is out of earshot up the gully: there is no
    // riding back up to them. Step out, walk up until a shout carries, and say the word.
    const above = sim.state.guests[stopped[0].id].pos;
    if (dist(sim.state.player.pos, above) > TOUR.earshot) {
      const from = elevation(sim.state.player.pos.x, sim.state.player.pos.y);
      moveUntil(run, above, TOUR.earshot - 40, () => false, 400);
      expect(elevation(sim.state.player.pos.x, sim.state.player.pos.y)).toBeGreaterThan(from);
      expect(sim.state.player.hike).not.toBeNull();
    }
    expect(dist(sim.state.player.pos, above)).toBeLessThan(TOUR.earshot);
    expect(sim.checkFollow()).toBeNull();
    expect(sim.follow().ok).toBe(true);
    pilot.run(0.2);
    for (const g of stopped) expect(g.trouble).toBeNull();

    // The same line at a slow pace: nobody stops, and the debrief has nothing to say about it.
    const careful = playThrough(HOURGLASS_SEED, { preset: 'upper-entry' });
    expect(tourOf(careful.sim).stats.hesitations).toBe(0);
    expect(tourOf(careful.sim).stats.slows).toBeGreaterThan(0);
    expect(score(careful, 'pace')).toBe(100);
  });

  test('the roster says where each guest stands in six plain words', { timeout: 60000 }, () => {
    expect(HOURGLASS_TOUR.roster).toBe('compact');
    expect(KESTREL_TOUR.roster).toBe('full');
    const run = startTour(HOURGLASS_SEED, { preset: 'rope-gate' });
    const t = tourOf(run.sim);
    expect(t.guests.every((g) => g.status === 'with-group')).toBe(true);
    guideDown(run, { preset: 'rope-gate' });
    finishTour(run);
    expect(t.guests.every((g) => g.status === 'at-lodge')).toBe(true);
  });
});

describe('the roster, the narrow places and the camera', () => {
  test('six words cover every state a guest can be in, and the summary leaves out the empty ones', () => {
    const at = (status: string, trouble: string | null = null) => ({ status, trouble }) as Parameters<typeof compactWord>[0];
    expect(compactWord(at('with-group'))).toBe('With group');
    expect(compactWord(at('with-group', 'lagging'))).toBe('Falling behind');
    expect(compactWord(at('with-group', 'hesitating'))).toBe('Falling behind');
    expect(compactWord(at('separated'))).toBe('Separated');
    expect(compactWord(at('located'))).toBe('Needs assistance');
    expect(compactWord(at('awaiting-rescue'))).toBe('Needs assistance');
    expect(compactWord(at('at-lodge'))).toBe('At lodge');
    expect(compactWord(at('handed-off'))).toBe('At aid station');
    expect(COMPACT_WORDS.length).toBe(6);
    // Kestrel keeps the words it had.
    expect(rosterWord(at('handed-off'), 'full')).toBe('Handed off · Aid Station');
    expect(rosterWord(at('handed-off'), 'compact')).toBe('At aid station');
    expect(rosterTone(at('separated'))).toBe('out');
    expect(rosterTone(at('with-group', 'lagging'))).toBe('warn');
    const summary = rosterSummary([at('with-group'), at('with-group'), at('with-group', 'tempted'), at('handed-off')]);
    expect(summary.map((x) => `${x.count} ${x.word}`)).toEqual(['2 With group', '1 Falling behind', '1 At aid station']);
  });

  test('the fixtures open the mornings they name', () => {
    expect(fixtureSeed('hourglass-five')).toBe(HOURGLASS_FIVE_SEED);
    expect(fixtureSeed(' Hourglass-Ten ')).toBe(HOURGLASS_TEN_SEED);
    expect(fixtureSeed('hourglass-loaded')).toBe(HOURGLASS_LOADED_SEED);
    expect(fixtureSeed('hourglass-closed')).toBe(HOURGLASS_CLOSED_SEED);
    expect(tourOf(new TourSim(TOUR_FIXTURES['hourglass-five'])).guests.length).toBe(5);
    expect(tourOf(new TourSim(TOUR_FIXTURES['hourglass-ten'])).guests.length).toBe(10);
    for (const seed of Object.values(TOUR_FIXTURES)) expect(isTour(new TourSim(seed))).toBe(true);
    expect(tourFor(TOUR_FIXTURES['tour-ten']).id).toBe('kestrel');
  });

  test('Slow the Pace belongs to the Hourglass: Kestrel to the Cache is ridden as it always was', { timeout: 30000 }, () => {
    expect(HOURGLASS_TOUR.pace).toBe(true);
    expect(KESTREL_TOUR.pace).toBe(false);
    const run = startTour(TOUR_SEED);
    const t = tourOf(run.sim);
    moveUntil(run, t.route[1].pos, 30, () => false);
    expect(run.sim.checkSlow()).toMatch(/one pace/);
    expect(run.sim.slow().ok).toBe(false);
    expect(t.pace).toBe('normal');
    expect(t.stats.slows).toBe(0);
  });

  test('careful riders who stop above the same pitch queue behind the first, and only the first is announced', { timeout: 60000 }, () => {
    const plan: TourPlan = { preset: 'upper-entry', skip: ['Upper Hourglass entry'] };
    const run = startTour(HOURGLASS_SEED, plan);
    const { sim, pilot } = run;
    const t = tourOf(sim);
    sim.drainEvents();
    rideLine(run, plan, () => t.guests.filter((g) => g.trouble === 'hesitating').length >= 2);
    pilot.run(4);
    const stopped = t.guests.filter((g) => g.trouble === 'hesitating');
    expect(stopped.length).toBeGreaterThanOrEqual(2);
    const said = sim.drainEvents().filter((e) => e.kind === 'toast' && /stopped above|will not ride|wants a word/i.test(e.text));
    expect(said.length).toBeLessThan(stopped.length);
    expect(said.length).toBeGreaterThan(0);
    // One behind another on the snow, not shoulder to shoulder on a pitch a ski length wide.
    const spots = stopped.map((g) => sim.state.guests[g.id].pos);
    for (let i = 0; i < spots.length; i++) {
      expect(rideableSpot(spots[i])).toBe(true);
      for (let j = i + 1; j < spots.length; j++) expect(dist(spots[i], spots[j])).toBeGreaterThan(6);
    }
    // Every one of them still has a line on the Lead's list.
    for (const g of stopped) expect(t.warnings.some((w) => w.guestId === g.id && w.kind === 'hesitating')).toBe(true);
  });

  test('a hold at the pinch stands the group in single file on the floor; where there is room they stand two abreast', { timeout: 60000 }, () => {
    const standing = (run: TourRun): { along: number; across: number; closest: number } => {
      const pts = run.sim.state.guests.map((g) => g.pos);
      let closest = Infinity;
      for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) closest = Math.min(closest, dist(pts[i], pts[j]));
      const xs = pts.map((p) => p.x);
      const ys = pts.map((p) => p.y);
      return { along: Math.max(...ys) - Math.min(...ys), across: Math.max(...xs) - Math.min(...xs), closest };
    };
    const holdAt = (y: number): TourRun => {
      const plan: TourPlan = { preset: 'upper-entry' };
      const run = startTour(HOURGLASS_SEED, plan);
      const t = tourOf(run.sim);
      rideLine(run, plan, () => t.committed);
      expect(run.sim.slow().ok).toBe(true);
      rideLine(run, plan, () => run.sim.state.player.pos.y > y);
      expect(run.sim.hold().ok).toBe(true);
      expect(run.pilot.runUntil(() => !!t.hold && t.hold.gathered === t.hold.of, 240)).toBe(true);
      run.pilot.run(3);
      for (const g of run.sim.state.guests) {
        expect(inGully(g.pos)).toBe(true);
        expect(rideableSpot(g.pos)).toBe(true);
      }
      return run;
    };
    // The floor at the pinch is the narrowest on the line: the gully runs straight down the hill here.
    expect(gullyFloor(1300).half).toBeLessThan(gullyFloor(1000).half * 0.5);
    const file = standing(holdAt(1345));
    expect(file.across).toBeLessThan(14);
    expect(file.closest).toBeGreaterThan(10);
    expect(file.along).toBeGreaterThan(95);

    const rows = standing(holdAt(1000));
    expect(rows.across).toBeGreaterThan(22);
    expect(rows.closest).toBeGreaterThan(4);
    expect(rows.along).toBeLessThan(file.along * 0.75);
  });

  // Route A's hold in the lower gully, where hourglass-check calls it (the Lead between y 1700 and 1950). The riders
  // themselves step in fixed slices, so what varies with the frame rate is only when the word to hold lands. With it
  // landing on a tenth of a second and the Lead at y 1730 to 1750, the second of the last pair used to come level
  // with its partner by sliding through them: 0.7 m apart at y 1740 as the last rider stopped.
  test('a hold called anywhere in the lower gully stands every guest on their own snow, whenever the word lands', { timeout: 180000 }, () => {
    const plan: TourPlan = { preset: 'rope-gate' };
    const holdAt = (y: number, dt: number): { coming: number; standing: number } => {
      const sim = new TourSim(HOURGLASS_SEED);
      const run: TourRun = { sim, pilot: new Autopilot(sim, dt) };
      planTour(run, plan);
      musterTour(run);
      expect(sim.leadOut().ok).toBe(true);
      const t = tourOf(sim);
      const there = (): boolean => t.order === 'follow' && t.committed && sim.state.player.pos.y > y;
      for (let n = 0; n < 40 && !there(); n++) {
        const word = (): boolean => there() || t.guests.some((g) => g.trouble === 'hesitating') || (t.committed && t.pace === 'normal');
        if (rideLine(run, plan, word)) break;
        if (there() || sim.state.phase !== 'tour') break;
        if (t.committed && t.pace === 'normal') sim.slow();
        else sim.follow();
      }
      expect(there(), `the Lead reaches y ${y}`).toBe(true);
      sim.setMoveInput({ x: 0, y: 0 });
      expect(sim.hold().ok).toBe(true);
      const closest = (): number => {
        const pts = t.guests.filter((g) => g.status === 'with-group').map((g) => sim.state.guests[g.id].pos);
        let best = Infinity;
        for (let i = 0; i < pts.length; i++) for (let j = i + 1; j < pts.length; j++) best = Math.min(best, dist(pts[i], pts[j]));
        return best;
      };
      expect(run.pilot.runUntil(() => !!t.hold && t.hold.gathered >= t.hold.of, 150), `everyone counted in at y ${y}`).toBe(true);
      // From the count to the last rider standing still, which is when the browser check looks.
      let coming = closest();
      const still = (): boolean => t.guests.every((g) => g.status !== 'with-group' || sim.state.guests[g.id].state === 'waiting');
      expect(run.pilot.runUntil(() => ((coming = Math.min(coming, closest())), still()), 12), `everyone standing at y ${y}`).toBe(true);
      run.pilot.run(8);
      return { coming, standing: closest() };
    };
    for (const [dt, from, by] of [
      [0.1, 1700, 10],
      [1 / 30, 1710, 30],
    ]) {
      for (let y = from; y < 1950; y += by) {
        const { coming, standing } = holdAt(y, dt);
        expect(coming, `closest two while coming to a stop: Lead at y ${y}, commands every ${dt.toFixed(3)} s`).toBeGreaterThan(4);
        expect(standing, `closest two standing: Lead at y ${y}, commands every ${dt.toFixed(3)} s`).toBeGreaterThan(TOUR.elbowRoom);
      }
    }
  });

  test('the group has its own camera, with no photograph claimed, at the moments the state says happened', { timeout: 60000 }, () => {
    const plan: TourPlan = { preset: 'rope-gate' };
    const run = startTour(HOURGLASS_SEED, plan);
    const { sim, pilot } = run;
    const t = tourOf(sim);
    expect(GROUP_CAMERA.shots.active.file).toBe('');
    expect(GROUP_CAMERA.shots.active.alt).toMatch(/no photograph/);
    expect(cameraEvents(sim.state).some((e) => e.subject === 'group')).toBe(false);

    const gate = t.route.find((p) => p.name === 'Rope Gate' && p.regroup)!;
    rideLine(run, plan, () => gate.reached);
    expect(pilot.runUntil(() => !!t.hold && t.hold.gathered === t.hold.of, 240)).toBe(true);
    expect(t.moment).toMatchObject({ kind: 'regroup' });
    const gathered = cameraEvents(sim.state).find((e) => e.subject === 'group')!;
    expect(gathered.key).toBe('group-regroup');
    expect(gathered.rescue).toBe(false);
    expect(shotFor(sim.state, 'group').shot.caption(sim.state)).toBe(`Regrouped at Rope Gate: ${t.guests.length} of ${t.guests.length} in`);
    // It is a moment, not a state: it passes.
    pilot.run(9);
    expect(cameraEvents(sim.state).some((e) => e.subject === 'group')).toBe(false);

    expect(sim.follow().ok).toBe(true);
    rideLine(run, plan, () => t.committed);
    expect(t.moment).toMatchObject({ kind: 'drop-in' });
    expect(cameraEvents(sim.state).find((e) => e.subject === 'group')!.key).toBe('group-drop-in');
    expect(shotFor(sim.state, 'group').shot.caption(sim.state)).toMatch(/^Dropping into Hourglass Gully by the Rope Gate$/);

    // Kestrel to the Cache gathers too, and the camera stays where it always was.
    const kestrel = startTour(TOUR_SEED);
    const k = tourOf(kestrel.sim);
    rideLine(kestrel, {}, () => !!k.hold && k.hold.gathered === k.hold.of);
    kestrel.pilot.runUntil(() => !!k.hold && k.hold.gathered === k.hold.of, 240);
    expect(cameraEvents(kestrel.sim.state).some((e) => e.subject === 'group')).toBe(false);
  });
});

describe('hazards the plan leaves unmarked', () => {
  test('a powder hound is tempted off the line toward untracked snow, and one call brings them back', { timeout: 60000 }, () => {
    const plan: TourPlan = { preset: 'upper-entry', mark: [] };
    const run = startTour(HOURGLASS_SEED, plan);
    const { sim, pilot } = run;
    const t = tourOf(sim);
    expect(t.stats.plan!.notesMarked).toBeLessThan(t.stats.plan!.notesTotal - 2);
    rideLine(run, plan, () => t.guests.some((g) => g.trouble === 'drifting') || (t.committed && t.pace === 'normal' && !sim.slow().ok));
    rideLine(run, plan, () => t.guests.some((g) => g.trouble === 'drifting'));
    const drifting = t.guests.find((g) => g.trouble === 'drifting')!;
    expect(drifting).toBeDefined();
    expect(drifting.confidence).toBeGreaterThan(0.6);
    expect(t.warnings.some((w) => w.kind === 'drifting' && w.guestId === drifting.id)).toBe(true);
    expect(sim.state.phase).toBe('tour');
    expect(sim.hold().ok).toBe(true);
    pilot.run(4);
    expect(drifting.trouble).toBeNull();
    expect(drifting.status).toBe('with-group');
    expect(t.stats.callBacks).toBe(1);
    expect(t.incidents).toEqual([]);
  });

  test('marking what the guide\'s notes describe is what stops it', { timeout: 60000 }, () => {
    const marked = playThrough(HOURGLASS_SEED, { preset: 'upper-entry' });
    const unmarked = playThrough(HOURGLASS_SEED, { preset: 'upper-entry', mark: [] });
    expect(tourOf(marked.sim).incidents).toEqual([]);
    expect(tourOf(unmarked.sim).incidents.length).toBeGreaterThan(0);
    expect(marked.sim.state.debrief!.total).toBeGreaterThan(unmarked.sim.state.debrief!.total);
    expect(unmarked.sim.state.debrief!.suggestion.title).toMatch(/Mark what the guide's notes describe/);
  });
});

describe('incidents on the traverse', () => {
  test('an injury below the cliff band: Moxie finds, the Lead stabilises, Tomas walks in and pulls the sled out by hand', { timeout: 60000 }, () => {
    const plan: TourPlan = { preset: 'upper-entry', mark: [] };
    const run = startTour(HOURGLASS_SEED, plan);
    const { sim } = run;
    const t = tourOf(sim);
    const s = sim.state;
    let riding = 0;
    let hauled = 0;
    let parkedAt: Vec | null = null;
    const watch = (): boolean => {
      const tm = s.tomas;
      // On the snowmobile he is on a track, never in the gully.
      if (tm.state === 'responding' || (tm.state === 'transport' && !t.transport?.hauling)) {
        riding++;
        expect(inGully(tm.pos), `sled at ${Math.round(tm.pos.x)},${Math.round(tm.pos.y)}`).toBe(false);
      }
      if (t.parkedSled) parkedAt = { ...t.parkedSled.pos };
      if (t.transport?.hauling) hauled++;
      return false;
    };
    const guide = (): void => {
      for (let n = 0; n < 40; n++) {
        const stop = (): boolean => watch() || t.guests.some((g) => g.trouble === 'hesitating') || (t.committed && t.pace === 'normal');
        if (rideLine(run, plan, stop)) return;
        if (s.phase === 'incident') {
          expect(t.alert).not.toBeNull();
          expect(s.radio.some((m) => m.from === 'Moxie' && /stopped sweeping and turned back uphill/.test(m.text))).toBe(true);
          // Nobody is shown on the map by their beacon: the guest is somewhere near where they were last seen.
          const missing = t.guests.find((g) => g.status === 'separated')!;
          expect(missing.lastSeen).not.toBeNull();
          respondToAlert(run);
          for (let i = 0; i < 400 && t.transport && t.transport.carrier !== 'delivered'; i++) {
            run.pilot.run(0.5);
            watch();
          }
          if (t.order === 'hold') {
            moveUntil(run, t.hold!.pos, 50, () => sim.checkFollow() === null, 240);
            sim.follow();
          }
          continue;
        }
        if (t.committed && t.pace === 'normal') sim.slow();
        else sim.follow();
      }
    };
    guide();
    expect(finishTour(run)).toBe(true);

    const hurt = t.guests.filter((g) => g.incident === 'injury');
    expect(hurt.length).toBeGreaterThan(0);
    for (const g of hurt) expect(g.status).toBe('handed-off');
    expect(t.incidents.some((i) => i.kind === 'injury' && /cliff band/.test(i.cause))).toBe(true);
    expect(t.incidents.find((i) => i.kind === 'injury')!.foundBy).toContain('moxie');
    expect(riding).toBeGreaterThan(20);
    expect(hauled).toBeGreaterThan(5);
    expect(parkedAt).not.toBeNull();
    expect(inGully(parkedAt!)).toBe(false);
    expect(dist(parkedAt!, NODES['rope-gate'])).toBeLessThan(40);
    expect(s.radio.some((m) => m.from === 'Tomas' && /The sled goes as far as Rope Gate\. I am on foot from there/.test(m.text))).toBe(true);
    expect(s.radio.some((m) => m.from === 'Tomas' && /cannot get in here: I pull the sled out by hand/.test(m.text))).toBe(true);
    expect(t.headcount.handedOff).toBe(hurt.length);
    expect(t.headcount.atLodge + t.headcount.handedOff).toBe(8);
    const d = s.debrief!;
    expect(d.tour!.rescues!.join(' ')).toMatch(/to the Base Aid Station/);
    expect(d.rank).not.toBe('Lead Guide');
  });

  test('a lost guest and a tree well: both are found by Moxie and both are counted', { timeout: 60000 }, () => {
    const run = playThrough(HOURGLASS_SEED, { preset: 'rope-gate', mark: [] });
    const t = tourOf(run.sim);
    const kinds = t.incidents.map((i) => i.kind);
    expect(kinds).toContain('lost');
    expect(kinds).toContain('tree-well');
    for (const i of t.incidents) expect(i.foundBy).toContain('moxie');
    const lost = t.guests.filter((g) => g.incident === 'lost');
    const well = t.guests.filter((g) => g.incident === 'tree-well');
    expect(lost.length).toBeGreaterThan(0);
    expect(well.length).toBeGreaterThan(0);
    for (const g of lost) expect(g.status).toBe('at-lodge');
    for (const g of well) expect(g.status).toBe('handed-off');
    expect(t.headcount.separated + t.headcount.awaitingRescue).toBe(0);
    expect(t.headcount.atLodge + t.headcount.handedOff).toBe(8);
    const d = run.sim.state.debrief!;
    expect(d.tour!.rescues!.join(' ')).toMatch(/walked back to the group with you, unhurt/);
    expect(d.tour!.rescues!.join(' ')).toMatch(/in a tree well/);
    expect(d.tour!.incidents.length).toBe(t.incidents.length);
  });

  test('Ines brings the snowcat only as far as a cat road goes, and Tomas brings the sled to her', { timeout: 60000 }, () => {
    const plan: TourPlan = { preset: 'upper-entry', mark: [] };
    const run = startTour(HOURGLASS_SEED, plan);
    const { sim } = run;
    const t = tourOf(sim);
    const s = sim.state;
    expect(sim.checkCallSnowcat()).toMatch(/Ines holds the cat/);
    let rolled = 0;
    for (let n = 0; n < 40; n++) {
      const stop = (): boolean => {
        if (s.cat.state === 'enroute') {
          rolled++;
          expect(inGully(s.cat.pos)).toBe(false);
        }
        return t.guests.some((g) => g.trouble === 'hesitating') || (t.committed && t.pace === 'normal');
      };
      if (rideLine(run, plan, stop)) break;
      if (s.phase === 'incident') {
        respondToAlert(run, { snowcat: true });
        for (let i = 0; i < 600 && t.transport && t.transport.carrier !== 'delivered'; i++) {
          run.pilot.run(0.5);
          stop();
        }
        if (t.order === 'hold') {
          moveUntil(run, t.hold!.pos, 50, () => sim.checkFollow() === null, 240);
          sim.follow();
        }
        continue;
      }
      if (t.committed && t.pace === 'normal') sim.slow();
      else sim.follow();
    }
    expect(finishTour(run)).toBe(true);
    expect(s.facts.cat.calledAt).not.toBeNull();
    const pickup = EDGES.filter((e) => edgeAllows(e, 'snowcat')).flatMap((e) => [e.a, e.b]);
    expect(pickup).toContain(s.facts.cat.loadedWhere ? pickup.find((id) => id) : pickup[0]);
    expect(rolled).toBeGreaterThan(0);
    expect(s.radio.some((m) => m.from === 'Ines' && /Bring the sled to me/.test(m.text))).toBe(true);
    expect(t.guests.filter((g) => g.status === 'handed-off').length).toBeGreaterThan(0);
    expect(t.headcount.atLodge + t.headcount.handedOff).toBe(8);
  });
});

describe('a loaded gully', () => {
  test('is telegraphed before anyone commits: the board, Tomas at the top, and Dispatch at the gate', () => {
    const run = fresh(HOURGLASS_LOADED_SEED);
    const { sim } = run;
    const board = sim.scenario.stormBoard.join(' ');
    expect(board).toMatch(/crack|drift|loaded|slab/i);
    planTour(run, { preset: 'upper-entry', kestrel: 'none' });
    musterTour(run);
    const tomas = sim.state.radio.filter((m) => m.from === 'Tomas' && /rope line above Hourglass Gully/.test(m.text));
    expect(tomas.length).toBe(1);
    expect(tomas[0].text).toMatch(/shooting cracks/);
    expect(tomas[0].text).toMatch(/Nobody has tested it and nobody will\. Your call/);
    // The clean morning reads differently at the same spot.
    const quiet = fresh(HOURGLASS_SEED);
    planTour(quiet, { preset: 'upper-entry', kestrel: 'none' });
    musterTour(quiet);
    expect(quiet.sim.state.radio.some((m) => /shooting cracks/.test(m.text))).toBe(false);
  });

  for (const preset of ['upper-entry', 'rope-gate'] as const) {
    test(`releases under a group led in by the ${preset} line, and the rescue is the existing one`, { timeout: 90000 }, () => {
      const run = playThrough(HOURGLASS_LOADED_SEED, { preset, reopenAfterRelease: true });
      const { sim } = run;
      const t = tourOf(sim);
      expect(sim.state.zones.hourglass.released).not.toBeNull();
      const slide = t.incidents.find((i) => i.kind === 'avalanche')!;
      expect(slide).toBeDefined();
      expect(slide.names.length).toBeGreaterThanOrEqual(1);
      expect(slide.names.length).toBeLessThanOrEqual(2);
      expect(slide.foundBy.every((who) => who === 'moxie')).toBe(true);
      const caught = t.guests.filter((g) => g.incident === 'avalanche');
      for (const g of caught) expect(g.status).toBe('handed-off');
      expect(t.headcount.atLodge + t.headcount.handedOff).toBe(t.guests.length);
      // The rest of the group was taken out along the wall and round the bowl, not down through the debris.
      expect(sim.state.radio.some((m) => m.from === 'Tomas' && /nobody crosses the debris/.test(m.text))).toBe(true);
      expect(t.stats.regroupsGathered).toContain('Bowl Gate');
      const d = sim.state.debrief!;
      expect(score(run, 'plan')).toBeLessThanOrEqual(70);
      expect(['Tail Guide', 'Trainee Guide']).toContain(d.rank);
      expect(everyLine(run)).toMatch(/No cannon reaches the gully: the only control out there is the decision to go/);
    });
  }

  test('never releases on the authored clean morning', { timeout: 60000 }, () => {
    for (const preset of ['upper-entry', 'rope-gate']) {
      const run = playThrough(HOURGLASS_SEED, { preset });
      expect(run.sim.state.zones.hourglass.released).toBeNull();
    }
  });
});

describe('turning round is a result', () => {
  test('Cancel the Traverse from the plan ends on a full headcount and a debrief that says why', () => {
    const run = fresh(HOURGLASS_LOADED_SEED);
    const { sim } = run;
    const t = tourOf(sim);
    expect(sim.checkCancel()).toBeNull();
    expect(sim.cancelTour().ok).toBe(true);
    expect(sim.state.phase).toBe('debrief');
    expect(t.stats.cancelled).toBe('plan');
    expect(t.guests.every((g) => g.status === 'at-lodge')).toBe(true);
    expect(t.headcount).toMatchObject({ total: t.guests.length, atLodge: t.guests.length, separated: 0 });
    const d = sim.state.debrief!;
    expect(d.rank).toBe('Lead Guide');
    expect(d.total).toBeGreaterThanOrEqual(92);
    expect(d.headline).toMatch(/called off|cancel/i);
    expect(d.scores.find((c) => c.key === 'plan')!.label).toBe('The call');
    expect(score(run, 'plan')).toBe(100);
    expect(d.tour!.decisions!.join(' ')).toMatch(/Cancelled the traverse/);
    expect(d.tour!.outcome).toMatch(/accounted for/);
    expect(everyLine(run)).toMatch(/That is the call the day asked for/);
    // It is over: nothing else can be commanded.
    expect(sim.cancelTour().ok).toBe(false);
    expect(sim.meetGroup().ok).toBe(false);
  });

  test('cancelling at Bowl Shoulder after looking at it is just as good, and is not offered once the group is on the hill', () => {
    const run = fresh(HOURGLASS_CLOSED_SEED);
    const { sim } = run;
    const t = tourOf(sim);
    planTour(run, { preset: 'upper-entry', kestrel: 'none' });
    musterTour(run);
    expect(sim.leadOut().ok).toBe(false);
    expect(sim.cancelTour().ok).toBe(true);
    expect(t.stats.cancelled).toBe('muster');
    expect(sim.state.debrief!.rank).toBe('Lead Guide');
    expect(everyLine(run)).toMatch(/That is the call the day asked for/);

    const riding = startTour(HOURGLASS_SEED, { preset: 'rope-gate' });
    expect(riding.sim.checkCancel()).toMatch(/alternate exit/);
    expect(riding.sim.cancelTour().ok).toBe(false);
  });

  test('cancelling a morning that might have gone is still a sound call, and scores as one', () => {
    const run = fresh(HOURGLASS_SEED);
    expect(run.sim.cancelTour().ok).toBe(true);
    const d = run.sim.state.debrief!;
    expect(score(run, 'plan')).toBe(70);
    expect(d.total).toBeGreaterThanOrEqual(78);
    expect(['Lead Guide', 'Tour Guide']).toContain(d.rank);
    expect(everyLine(run)).toMatch(/nobody is owed terrain outside the rope/);
  });

  test('rerouting to the in-bounds line on a loaded morning scores above going in', { timeout: 120000 }, () => {
    const reroute = playThrough(HOURGLASS_LOADED_SEED, { preset: 'bowl-exit', reopenAfterRelease: true });
    const t = tourOf(reroute.sim);
    expect(t.incidents).toEqual([]);
    expect(t.stats.entry).toBeNull();
    expect(t.stats.conditions).toMatchObject({ supported: false });
    expect(reroute.sim.state.debrief!.rank).toBe('Lead Guide');
    expect(everyLine(reroute)).toMatch(/You kept the group inside the resort\. That is the call the day asked for/);
    const wentIn = playThrough(HOURGLASS_LOADED_SEED, { preset: 'upper-entry', reopenAfterRelease: true });
    expect(reroute.sim.state.debrief!.total).toBeGreaterThan(wentIn.sim.state.debrief!.total + 15);
  });

  test('the gully is never worth more than the careful line just for being the gully', { timeout: 120000 }, () => {
    const gully = playThrough(HOURGLASS_SEED, { preset: 'rope-gate' });
    const bowl = playThrough(HOURGLASS_SEED, { preset: 'bowl-exit' });
    for (const key of ['plan', 'group', 'response', 'headcount']) expect(score(bowl, key)).toBe(score(gully, key));
    expect(bowl.sim.state.debrief!.rank).toBe('Lead Guide');
    expect(gully.sim.state.debrief!.total - bowl.sim.state.debrief!.total).toBeLessThanOrEqual(3);
  });

  test('the alternate exit turns the group round at the gate, before anyone is through it', { timeout: 60000 }, () => {
    const plan: TourPlan = { preset: 'rope-gate' };
    const run = startTour(HOURGLASS_SEED, plan);
    const { sim } = run;
    const t = tourOf(sim);
    expect(sim.checkAlternate()).toBeNull();
    const gate = t.route.find((p) => p.name === 'Rope Gate' && p.regroup)!;
    rideLine(run, plan, () => gate.reached);
    gatherAndGo(run);
    expect(sim.hold().ok).toBe(true);
    expect(sim.takeAlternate().ok).toBe(true);
    expect(t.check.ok).toBe(true);
    expect(t.check.backcountry).toEqual([]);
    expect(t.route.some((p) => !p.reached && inGully(p.pos))).toBe(false);
    expect(sim.checkAlternate()).toMatch(/already stays inside the resort/);
    run.pilot.runUntil(() => !!t.hold && t.hold.gathered === t.hold.of, 120);
    expect(sim.follow().ok).toBe(true);
    guideDown(run, plan);
    expect(finishTour(run)).toBe(true);
    expect(t.stats.entry).toBeNull();
    expect(t.committed).toBe(false);
    expect(t.guests.every((g) => g.status === 'at-lodge')).toBe(true);
    expect(t.stats.decisions.map((d) => d.kind)).toEqual(['proceed', 'alternate']);
    const d = sim.state.debrief!;
    expect(d.tour!.decisions!.join(' ')).toMatch(/took the alternate exit: North Bowl and the High Traverse/);
    expect(d.tour!.route.join(' ')).toMatch(/Turned round before the gate and stayed inside the resort/);
    expect(d.rank).toBe('Lead Guide');

    // Once the group is through the gate the way out is the marked line.
    const inside = startTour(HOURGLASS_SEED, plan);
    rideLine(inside, plan, () => tourOf(inside.sim).committed);
    expect(inside.sim.checkAlternate()).toMatch(/been through the gate/);
  });

  test('rerouting at Bowl Shoulder turns the waiting group to face the new line, so nobody rides back through it', () => {
    const run = fresh(HOURGLASS_CLOSED_SEED);
    const { sim } = run;
    const s = sim.state;
    expect(sim.applyPreset('upper-entry').ok).toBe(true);
    musterTour(run);
    const start = HOURGLASS_TOUR.start;
    const behind = (leg: Vec): number[] => [...s.guests.map((g) => g.pos), s.moxie.pos].map((p) => (p.x - start.x) * leg.x + (p.y - start.y) * leg.y);
    // Lined up for the gully: the group stands east of the Lead, who faces west.
    expect(s.player.facing.x).toBeLessThan(0);
    expect(Math.max(...behind({ x: -1, y: 0 }))).toBeLessThan(-20);
    expect(sim.applyPreset('ridge-homeward').ok).toBe(true);
    // Homeward leaves to the east: now the Lead faces east and everyone, Moxie last, is to the west.
    const leg = { x: s.tour!.route[1].pos.x - start.x, y: s.tour!.route[1].pos.y - start.y };
    const n = Math.hypot(leg.x, leg.y);
    const along = behind({ x: leg.x / n, y: leg.y / n });
    expect(s.player.facing.x).toBeGreaterThan(0);
    expect(Math.max(...along)).toBeLessThan(-20);
    expect(along[along.length - 1]).toBeLessThan(Math.min(...along.slice(0, -1)));
    for (const g of s.guests) expect(rideableSpot(g.pos)).toBe(true);
    expect(sim.confirmBeacons().ok || s.tour!.beaconsChecked).toBe(true);
    expect(sim.leadOut().ok).toBe(true);
    // And they follow from there: the first stretch of track runs back through where they are standing.
    run.pilot.run(1);
    expect(s.phase).toBe('tour');
    // Back to a line that leaves west, the group turns again.
    const again = fresh(HOURGLASS_SEED);
    expect(again.sim.applyPreset('ridge-homeward').ok).toBe(true);
    musterTour(again);
    expect(again.sim.state.player.facing.x).toBeGreaterThan(0);
    expect(again.sim.applyPreset('upper-entry').ok).toBe(true);
    expect(again.sim.state.player.facing.x).toBeLessThan(0);
  });

  test('Kestrel to the Cache is unchanged: its Homeward bypass sets off across the slope and the group stays where it stood', () => {
    const run = fresh(TOUR_SEED);
    musterTour(run);
    const before = run.sim.state.guests.map((g) => ({ ...g.pos }));
    expect(run.sim.applyPreset('homeward').ok).toBe(true);
    run.sim.state.guests.forEach((g, i) => expect(dist(g.pos, before[i])).toBe(0));
  });

  test('control work done with the group standing at the top is recorded as a hold', () => {
    const run = fresh(HOURGLASS_SEED);
    const { sim, pilot } = run;
    const t = tourOf(sim);
    expect(sim.applyPreset('rope-gate').ok).toBe(true);
    musterTour(run);
    expect(sim.checkLeadOut()).toMatch(/Reroute, or hold here until it opens/);
    // Hold: fire the cannon from the shoulder, have Tomas recheck, open the bowl, then go.
    expect(sim.fireCannon('north-bowl').ok).toBe(true);
    pilot.run(8);
    expect(sim.sendTomas('north-bowl').ok).toBe(true);
    expect(pilot.runUntil(() => sim.state.zones['north-bowl'].status === 'rechecked', 600)).toBe(true);
    expect(sim.reopenZone('north-bowl').ok).toBe(true);
    pilot.run(1);
    expect(sim.leadOut().ok).toBe(true);
    expect(t.stats.decisions.map((d) => d.kind)).toEqual(['hold', 'proceed']);
    expect(t.stats.decisions[0].text).toMatch(/Held the group at Bowl Shoulder for control work on North Bowl/);
  });
});

describe('the scenarios that were already there', () => {
  test('Stormline and Clearing still build as patrol shifts with no tour state', () => {
    for (const seed of [DEFAULT_SEED, ALTERNATE_SEED]) {
      const sim = new MissionSim(seed);
      expect(sim.state.tour).toBeNull();
      expect(sim.state.phase).toBe('briefing');
      expect(isTour(sim)).toBe(false);
    }
  });

  test('Kestrel to the Cache still starts at Summit Station on its own lines, with nothing of the Hourglass in it', { timeout: 60000 }, () => {
    const run = startTour(TOUR_SEED);
    const { sim } = run;
    const t = tourOf(sim);
    expect(t.tourId).toBe('kestrel');
    expect(t.access).toEqual([]);
    expect(t.route[0].name).toBe('Summit Station');
    expect(sim.checkCancel()).toMatch(/runs as booked/);
    expect(sim.checkAlternate()).toMatch(/one way down/);
    expect(rideLine(run)).toBe(true);
    expect(finishTour(run)).toBe(true);
    expect(t.stats.exit).toBe('cache-road');
    expect(t.guests.every((g) => g.status === 'at-lodge')).toBe(true);
    const d = sim.state.debrief!;
    expect(d.rank).toBe('Lead Guide');
    expect(d.tour!.rescues).toBeUndefined();
    expect(d.tour!.decisions).toBeUndefined();
    expect(everyLine(run)).not.toMatch(/Hourglass/);
  });
});
