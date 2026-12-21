// On a phone or a tablet the picture is the point: the sled, the dog, the snow ahead. These are the rules that keep
// the menus off it. A heli day's panel and the day off's are folded to a heading while there is nothing on them to
// press, a tablet gets the phone's layouts, and a touch on the Lead's card or Moxie's is how you choose who to play.
import { describe, expect, it } from 'vitest';
import type { App } from '../src/app/app';
import { DayOffStore } from '../src/app/day-off-store';
import { layoutOf } from '../src/app/touch';
import { HeliDropSim } from '../src/sim/heli-drop';
import { HELI_DROP_SEED, HELI_MOXIE_SEED, HELI_POINT_SEED, SNOWMOBILE_ROAD_SEED } from '../src/sim/scenario';
import { dayOffPanel, dayOffPanelNeeded } from '../src/ui/day-off-panels';
import { heliLine, heliPanel, heliPanelNeeded } from '../src/ui/heli-panels';
import { TOUCH_TOASTS, party, toasts } from '../src/ui/panels';
import { Day, chair } from './day-off-play';
import { stepFor } from './heli-drive';
import { loadUp } from './moxie-hunt';

const appFor = (sim: HeliDropSim, touch: boolean, seed: string): App => ({ heli: sim, sim, tour: null, dayOff: null, controllerActive: false, padHud: false, touch, seed, playingMoxie: sim.state.control.owner === 'moxie' }) as unknown as App;

describe('a heli day’s panel under a finger', () => {
  it('is wanted open at the helipad, where the checklist is, and not for the action', () => {
    const guided = new HeliDropSim(HELI_DROP_SEED);
    expect(guided.hd.stage).toBe('helipad');
    expect(heliPanelNeeded(guided)).toBe(true);

    const road = new HeliDropSim(SNOWMOBILE_ROAD_SEED);
    // A scene has the screen to itself.
    expect(road.hd.road?.scene).toBeTruthy();
    expect(heliPanelNeeded(road)).toBe(false);
    expect(heliPanel(appFor(road, true, SNOWMOBILE_ROAD_SEED), true)).toBe('');
    road.skipScene();
    road.step(1 / 30);
    expect(heliPanelNeeded(road)).toBe(false);

    const moxie = new HeliDropSim(HELI_MOXIE_SEED);
    expect(heliPanelNeeded(moxie)).toBe(true);
    loadUp(moxie);
    expect(moxie.hd.stage).toBe('flight-out');
    expect(heliPanelNeeded(moxie)).toBe(false);
    expect(stepFor(moxie, 500, () => moxie.hd.stage === 'descent')).toBe(true);
    expect(heliPanelNeeded(moxie)).toBe(false);
  });

  it('folds to its heading and one line, and opens again from the heading', () => {
    const sim = new HeliDropSim(HELI_MOXIE_SEED);
    loadUp(sim);
    expect(stepFor(sim, 500, () => sim.hd.stage === 'descent')).toBe(true);
    const app = appFor(sim, true, HELI_MOXIE_SEED);
    sim.dismissExplanation();
    const folded = heliPanel(app, false);
    expect(folded).toContain('data-act="tracker-toggle"');
    expect(folded).toContain('aria-expanded="false"');
    expect(folded).not.toContain('heli__body');
    expect(folded).toMatch(/Squirrels treed 0 of \d+/);
    expect(heliLine(app)).toMatch(/^Squirrels treed 0 of \d+$/);
    const open = heliPanel(app, true);
    expect(open).toContain('aria-expanded="true"');
    expect(open).toContain('heli__body');
    expect(open.length).toBeGreaterThan(folded.length * 2);
  });

  it('says so on the fold when there is something to read once, and does not open for it', () => {
    const sim = new HeliDropSim(HELI_MOXIE_SEED);
    loadUp(sim);
    expect(stepFor(sim, 500, () => sim.hd.explanation !== null || sim.hd.stage === 'descent')).toBe(true);
    if (sim.hd.explanation) {
      expect(heliLine(appFor(sim, true, HELI_MOXIE_SEED))).toBe(`Note: ${sim.hd.explanation.title} · tap to read`);
      expect(heliPanelNeeded(sim)).toBe(false);
    }
  });

  it('counts what matters in each part of the day', () => {
    const road = new HeliDropSim(SNOWMOBILE_ROAD_SEED);
    road.skipScene();
    road.step(1 / 30);
    expect(heliLine(appFor(road, true, SNOWMOBILE_ROAD_SEED))).toMatch(/^\d+% of the way to the Wild Mountain · jumps 0$/);
    // On the road the bar over the picture has it all: folded, the panel is not drawn at all.
    expect(heliPanel(appFor(road, true, SNOWMOBILE_ROAD_SEED), false)).toBe('');
    expect(heliPanel(appFor(road, true, SNOWMOBILE_ROAD_SEED), true)).toContain('heli__body');

    const point = new HeliDropSim(HELI_POINT_SEED);
    loadUp(point);
    expect(stepFor(point, 500, () => point.hd.stage === 'descent')).toBe(true);
    point.dismissExplanation();
    expect(heliLine(appFor(point, true, HELI_POINT_SEED))).toBe('Found 0 of 4 · flown out 0');
  });

  it('is exactly the panel it was with a mouse: no fold, always open', () => {
    const sim = new HeliDropSim(HELI_DROP_SEED);
    const app = appFor(sim, false, HELI_DROP_SEED);
    const html = heliPanel(app);
    expect(html).not.toContain('tracker-toggle');
    expect(html).not.toContain('heli--fold');
    expect(html).toContain('heli__body');
    expect(heliPanel(app, false)).toBe(html);
  });
});

describe('First Tracks under a finger', () => {
  const appOf = (sim: Day, touch: boolean): App => ({ dayOff: sim, sim, heli: null, tour: null, controllerActive: false, padHud: false, touch, playingMoxie: false, riding: false, dayRecords: new DayOffStore(null) }) as unknown as App;

  it('folds while there is only riding to do, and is wanted open at the top, where a line is chosen', () => {
    const sim = new Day();
    expect(sim.day.stage).toBe('base');
    expect(dayOffPanelNeeded(appOf(sim, true))).toBe(false);
    const folded = dayOffPanel(appOf(sim, true), false);
    const open = dayOffPanel(appOf(sim, true), true);
    expect(folded).toContain('heli--fold');
    expect(folded).toContain('aria-expanded="false"');
    expect(open).toContain('is-open');
    expect(open.length).toBeGreaterThan(folded.length);
    chair(sim);
    expect(sim.day.stage).toBe('choose-line');
    expect(dayOffPanelNeeded(appOf(sim, true))).toBe(true);
  });

  it('is the panel it was with a mouse', () => {
    const sim = new Day();
    const html = dayOffPanel(appOf(sim, false));
    expect(html).not.toContain('heli--fold');
    expect(dayOffPanel(appOf(sim, false), false)).toBe(html);
  });
});

describe('choosing who to play with a finger', () => {
  const sim = new HeliDropSim(SNOWMOBILE_ROAD_SEED);
  const app = appFor(sim, true, SNOWMOBILE_ROAD_SEED);

  it('makes the Lead’s card and Moxie’s the buttons, and marks the one in play', () => {
    const html = party(app, { pin: null, press: false, play: 'lead', locked: null });
    const lead = /<button[^>]*data-key="lead"[^>]*>/.exec(html)?.[0] ?? '';
    const moxie = /<button[^>]*data-key="moxie"[^>]*>/.exec(html)?.[0] ?? '';
    expect(lead).toContain('data-act="play-as"');
    expect(lead).toContain('data-who="lead"');
    expect(lead).toContain('is-you');
    expect(lead).toContain('aria-pressed="true"');
    expect(moxie).toContain('data-act="play-as"');
    expect(moxie).toContain('data-who="moxie"');
    expect(moxie).not.toContain('is-you');
    expect(moxie).toContain('aria-label="Play as Moxie"');
    // Nobody else's card plays anyone.
    expect(html.match(/data-act="play-as"/g)).toHaveLength(2);
  });

  it('says why not on the other one’s card when they cannot change places', () => {
    const html = party(app, { pin: null, press: false, play: 'moxie', locked: 'The Lead is driving, and Moxie is holding on' });
    const lead = /<button[^>]*data-key="lead"[^>]*>/.exec(html)?.[0] ?? '';
    expect(lead).toContain('aria-disabled="true"');
    expect(lead).toContain('is-locked');
    expect(lead).toContain('The Lead is driving');
    const moxie = /<button[^>]*data-key="moxie"[^>]*>/.exec(html)?.[0] ?? '';
    expect(moxie).toContain('is-you');
    expect(moxie).not.toContain('aria-disabled');
  });

  it('leaves the cards as they were when nobody is choosing by touch', () => {
    const html = party(app, { pin: null, press: false });
    expect(html).not.toContain('play-as');
  });
});

describe('a tablet', () => {
  it('gets the layouts that keep the picture clear, either way up', () => {
    expect(layoutOf(1024, 768, true)).toBe('landscape');
    expect(layoutOf(768, 1024, true)).toBe('portrait');
    expect(layoutOf(1280, 800, true)).toBe('landscape');
    // A touchscreen laptop is not one.
    expect(layoutOf(1366, 800, true)).toBe('wide');
  });
});

describe('what is said over the picture', () => {
  const said = ['one', 'two', 'three', 'four'].map((text, id) => ({ id, text, tone: 'info', until: 9 }));
  const appWith = (touch: boolean): App => ({ ...appFor(new HeliDropSim(HELI_DROP_SEED), touch, HELI_DROP_SEED), toasts: said, banner: null, modal: false }) as unknown as App;

  it('is the two newest under a finger, not a column of four', () => {
    const html = toasts(appWith(true));
    expect(TOUCH_TOASTS).toBe(2);
    expect(html.match(/class="toast /g)).toHaveLength(2);
    expect(html).toContain('three');
    expect(html).toContain('four');
    expect(html).not.toContain('>one<');
  });

  it('is all of it with a mouse', () => {
    expect(toasts(appWith(false)).match(/class="toast /g)).toHaveLength(4);
  });
});
