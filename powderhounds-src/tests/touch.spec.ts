import { describe, expect, test } from 'vitest';
import { STICK_DEAD_ZONE, TOOL_SHORT, TABLET_MAX, actionLabel, layoutOf, quickTools, stickVector } from '../src/app/touch';
import { Autopilot } from '../src/sim/autopilot';
import { MissionSim, TUNING } from '../src/sim/mission';
import { ALTERNATE_SEED, DEFAULT_SEED } from '../src/sim/scenario';
import type { Interaction, MissionState } from '../src/sim/types';
import { playShift, respond } from './shift';

const interaction = (id: Interaction['id']): Interaction => ({ id, label: '', ok: true, reason: '' }) as Interaction;

function onTheDebris(seed = DEFAULT_SEED): MissionSim {
  const sim = new MissionSim(seed);
  sim.decideSnowcat(false);
  sim.headOut();
  const pilot = new Autopilot(sim);
  sim.reportTerrainSet();
  pilot.runUntil(() => sim.state.phase === 'incident', 30);
  respond({ sim, pilot }, { stageCat: false, evac: 'snowcat' });
  return sim;
}

describe('layout', () => {
  test('an upright phone gets the portrait layout, with or without touch', () => {
    expect(layoutOf(390, 844, true)).toBe('portrait');
    expect(layoutOf(360, 640, true)).toBe('portrait');
    expect(layoutOf(390, 844, false)).toBe('portrait');
  });

  test('a phone on its side gets the landscape layout', () => {
    expect(layoutOf(844, 390, true)).toBe('landscape');
    expect(layoutOf(667, 375, true)).toBe('landscape');
    expect(layoutOf(932, 430, true)).toBe('landscape');
  });

  test('a tablet is held like a phone and gets the phone’s layouts, up to the largest tablet', () => {
    expect(layoutOf(1024, 768, true)).toBe('landscape');
    expect(layoutOf(768, 1024, true)).toBe('portrait');
    expect(layoutOf(1180, 820, true)).toBe('landscape');
    expect(layoutOf(TABLET_MAX, 1024, true)).toBe('landscape');
    expect(layoutOf(1024, TABLET_MAX, true)).toBe('portrait');
  });

  test('a touchscreen bigger than a tablet, and any screen with a mouse, keeps the desktop layout', () => {
    expect(layoutOf(1920, 1080, true)).toBe('wide');
    expect(layoutOf(TABLET_MAX + 1, 1024, true)).toBe('wide');
    expect(layoutOf(1024, 768, false)).toBe('wide');
    expect(layoutOf(768, 1024, false)).toBe('wide');
  });

  test('a mouse never gets the landscape layout, so a short desktop window looks as it did', () => {
    expect(layoutOf(1280, 600, false)).toBe('wide');
    expect(layoutOf(844, 390, false)).toBe('wide');
    expect(layoutOf(700, 390, false)).toBe('portrait');
  });
});

describe('thumbstick', () => {
  test('resting on the stick does not move the patroller', () => {
    const r = 60;
    const inside = r * STICK_DEAD_ZONE - 1;
    expect(stickVector(0, 0, r).move).toEqual({ x: 0, y: 0 });
    expect(stickVector(inside, 0, r).move).toEqual({ x: 0, y: 0 });
    expect(stickVector(0, -inside, r).move).toEqual({ x: 0, y: 0 });
  });

  test('the knob follows the thumb inside the dead zone, so the stick is seen to be held', () => {
    expect(stickVector(6, 0, 60).knob).toEqual({ x: 6, y: 0 });
  });

  test('past the dead zone it gives a direction of length one, however far the thumb goes', () => {
    for (const [dx, dy] of [
      [30, 0],
      [0, -45],
      [200, 200],
      [-500, 20],
    ]) {
      const { move } = stickVector(dx, dy, 60);
      expect(Math.hypot(move.x, move.y)).toBeCloseTo(1, 6);
      expect(Math.sign(move.x)).toBe(Math.sign(dx));
      expect(Math.sign(move.y)).toBe(Math.sign(dy));
    }
  });

  test('the knob stops at the rim', () => {
    const { knob } = stickVector(300, 400, 60);
    expect(Math.hypot(knob.x, knob.y)).toBeCloseTo(60, 6);
    expect(knob.x / knob.y).toBeCloseTo(300 / 400, 6);
  });

  test('a stick with no size yet reads as released', () => {
    expect(stickVector(40, 40, 0)).toEqual({ move: { x: 0, y: 0 }, knob: { x: 0, y: 0 } });
  });
});

describe('action button', () => {
  const state = new MissionSim(DEFAULT_SEED).state;

  test('every action has its own name, and none of them is "Interact"', () => {
    const ids: Interaction['id'][] = ['mount', 'dismount', 'recheck', 'investigate', 'dig', 'stabilize', 'load-snowcat', 'handoff-helicopter', 'deliver-snowcat', 'deliver-sled'];
    const titles = ids.map((id) => actionLabel(interaction(id), state).title);
    expect(new Set(titles).size).toBe(ids.length);
    for (const title of titles) {
      expect(title).not.toMatch(/interact/i);
      expect(title.length).toBeGreaterThan(3);
    }
  });

  test('the rescue actions are named for what they do', () => {
    expect(actionLabel(interaction('dig'), state)).toEqual({ title: 'Excavate', note: 'Hold' });
    expect(actionLabel(interaction('load-snowcat'), state).title).toBe('Load Patient');
    expect(actionLabel(interaction('handoff-helicopter'), state).title).toBe('Hand Off');
  });

  test('with nothing in reach it says so', () => {
    expect(actionLabel(null, state)).toEqual({ title: 'No action', note: 'Nothing in reach' });
  });

  test('stabilising counts its steps', () => {
    const patient = { stabilizeStep: 0 } as MissionState['patient'];
    const s = { ...state, patient, player: { ...state.player, channel: null } } as MissionState;
    expect(actionLabel(interaction('stabilize'), s).note).toBe(`Step 1 of ${TUNING.stabilizeSteps}`);
    const last = { ...s, patient: { ...patient, stabilizeStep: TUNING.stabilizeSteps } } as MissionState;
    expect(actionLabel(interaction('stabilize'), last).note).toBe(`Step ${TUNING.stabilizeSteps} of ${TUNING.stabilizeSteps}`);
  });
});

describe('tools beside the action button', () => {
  test('every ability has a short name for its button', () => {
    const abilities = new MissionSim(DEFAULT_SEED).abilities();
    expect(abilities).toHaveLength(8);
    for (const a of abilities) {
      expect(TOOL_SHORT[a.id], a.id).toBeTruthy();
      expect(TOOL_SHORT[a.id].length, a.id).toBeLessThanOrEqual(10);
    }
  });

  test('nothing during the briefing, and nothing on an ordinary patrol', () => {
    const sim = new MissionSim(DEFAULT_SEED);
    expect(quickTools(sim.state, false)).toEqual([]);
    sim.decideSnowcat(false);
    sim.headOut();
    expect(sim.state.phase).toBe('opening');
    expect(quickTools(sim.state, false)).toEqual([]);
  });

  test('the patrol charge at a control point', () => {
    const sim = new MissionSim(DEFAULT_SEED);
    sim.decideSnowcat(false);
    sim.headOut();
    expect(quickTools(sim.state, true)).toEqual(['patrol-charge']);
  });

  test("Moxie's Search and Recall and the Echo Probe while the search is on", () => {
    for (const seed of [DEFAULT_SEED, ALTERNATE_SEED]) {
      const sim = onTheDebris(seed);
      expect(sim.state.phase).toBe('incident');
      expect(quickTools(sim.state, false)).toEqual(['moxie-search', 'moxie-recall', 'probe']);
      expect(quickTools(sim.state, true)).toEqual(['moxie-search', 'moxie-recall', 'probe']);
    }
  });

  test('the evacuation calls once the spot is confirmed, and until the patient is on their way', () => {
    const sim = onTheDebris();
    const s = sim.state;
    const struck = { ...s, search: { ...s.search, strike: { x: 0, y: 0 } } } as MissionState;
    expect(quickTools(struck, false)).toEqual(['snowcat', 'helicopter']);

    const patient = { carrier: 'sled' } as MissionState['patient'];
    const towing = { ...s, phase: 'evacuation', patient } as MissionState;
    expect(quickTools(towing, false)).toEqual(['snowcat', 'helicopter']);

    const aboard = { ...towing, player: { ...s.player, mode: 'snowcat' } } as MissionState;
    expect(quickTools(aboard, false)).toEqual([]);
    const flown = { ...towing, patient: { ...patient, carrier: 'helicopter' } } as MissionState;
    expect(quickTools(flown, false)).toEqual([]);
  });

  test('nothing once the patient is delivered', () => {
    const { sim } = playShift(DEFAULT_SEED, { stageCat: true, evac: 'snowcat' });
    expect(sim.state.facts.deliveredAt).not.toBeNull();
    expect(quickTools(sim.state, false)).toEqual([]);
  });
});
