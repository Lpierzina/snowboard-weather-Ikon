// Tuck by hand. A play-test on a phone, in first person on Keep Up with Tomas, could not find how to tuck to go faster:
// a tuck was only ever a controller's right trigger, with nothing for a thumb or a keyboard. Now a Tuck button sits
// beside the brake on the touch deck while the Lead is going, Shift tucks on a keyboard, and the goggles say TUCK.
// The app sends a held tuck as the whole of one (`{ carve: null, tuck: 1 }`), so that is what is played here.
import { describe, expect, it } from 'vitest';
import type { App } from '../src/app/app';
import { HeliDropSim } from '../src/sim/heli-drop';
import { closestPointOnPolyline, normalize, pointAlong, sub } from '../src/sim/geometry';
import { RIDE_RULES } from '../src/sim/riding';
import { HELI_TOMAS_SEED } from '../src/sim/scenario';
import { TOMAS_LINES } from '../src/sim/heli-tomas';
import { tuckButton } from '../src/ui/panels';
import { expectOk, stepFor, walkTo } from './heli-drive';

interface Fake {
  mode?: 'ski' | 'foot' | 'snowmobile';
  hike?: boolean;
  speed?: number;
  tuck?: number;
  held?: boolean;
  moxie?: boolean;
  view?: 'field' | 'map';
  heli?: boolean;
  phase?: string;
}

const appOf = (f: Fake): App => ({
  view: f.view ?? 'field',
  playingMoxie: f.moxie ?? false,
  holdTuck: f.held ?? false,
  heli: f.heli === false ? null : {},
  sim: { state: { phase: f.phase ?? 'heli-drop', player: { mode: f.mode ?? 'ski', hike: f.hike ?? false, ride: f.mode && f.mode !== 'ski' ? null : { speed: f.speed ?? 80, tuck: f.tuck ?? 0 } } } },
}) as unknown as App;

const pressed = (html: string): string | null => /data-act="tuck"[^>]*aria-pressed="(true|false)"/.exec(html)?.[1] ?? null;

describe('the Tuck button under a thumb', () => {
  it('is on the deck while the Lead is going on skis or a board, and lit while held or down in a tuck', () => {
    const going = tuckButton(appOf({}));
    expect(going).toContain('data-act="tuck"');
    expect(going).toContain('>Tuck<');
    expect(pressed(going)).toBe('false');
    expect(pressed(tuckButton(appOf({ held: true })))).toBe('true');
    expect(tuckButton(appOf({ held: true }))).toContain('is-on');
    // Down in a tuck however it was asked for, it says so.
    expect(pressed(tuckButton(appOf({ tuck: 0.8 })))).toBe('true');
    // A tour and a shift's incident are ridden too.
    expect(tuckButton(appOf({ heli: false, phase: 'tour' }))).toContain('data-act="tuck"');
    expect(tuckButton(appOf({ heli: false, phase: 'incident' }))).toContain('data-act="tuck"');
  });

  it('is not there with no speed to keep, and stays under a finger already holding it as the speed goes', () => {
    expect(tuckButton(appOf({ speed: 0 }))).toBe('');
    expect(tuckButton(appOf({ speed: RIDE_RULES.hikeBelow }))).toBe('');
    expect(tuckButton(appOf({ speed: RIDE_RULES.hikeBelow + 1 }))).toContain('data-act="tuck"');
    expect(tuckButton(appOf({ speed: 0, held: true }))).toContain('data-act="tuck"');
  });

  it('is not there on foot, hiking, on a sled, on the map, or for Moxie', () => {
    expect(tuckButton(appOf({ mode: 'foot' }))).toBe('');
    expect(tuckButton(appOf({ hike: true }))).toBe('');
    expect(tuckButton(appOf({ mode: 'snowmobile' }))).toBe('');
    expect(tuckButton(appOf({ view: 'map' }))).toBe('');
    expect(tuckButton(appOf({ moxie: true }))).toBe('');
  });
});

/** The helipad on a Tomas day: Moxie readied, the briefing, aboard, and the flight to his drop-in. */
function toDescent(): HeliDropSim {
  const sim = new HeliDropSim(HELI_TOMAS_SEED);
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
  sim.dismissExplanation();
  return sim;
}

/**
 * Down Tomas's line at sixty frames a second, the stick on a point well down it, for `seconds`, with a tuck held by
 * hand or not. Then `coast` seconds more with the stick let go and the tuck still held, or not. Returns the speed at
 * the end of each, and how far down in a tuck the Lead was.
 */
function ride(tucked: boolean, seconds: number, coast = 0): { speed: number; tuck: number; coasted: number } {
  const sim = toDescent();
  const s = sim.state;
  const line = TOMAS_LINES.find((l) => l.id === sim.hd.tomas?.line)!.line;
  const dt = 1 / 60;
  const hand = tucked ? { carve: null, tuck: 1 } : null;
  for (let t = 0; t < seconds; t += dt) {
    const at = closestPointOnPolyline(s.player.pos, line).along;
    sim.setMoveInput(normalize(sub(pointAlong(line, at + 120), s.player.pos)), hand);
    sim.step(dt);
  }
  const speed = s.player.ride?.speed ?? 0;
  const tuck = s.player.ride?.tuck ?? 0;
  for (let t = 0; t < coast; t += dt) {
    sim.setMoveInput({ x: 0, y: 0 }, hand);
    sim.step(dt);
  }
  return { speed, tuck, coasted: s.player.ride?.speed ?? 0 };
}

describe('a tuck held by hand on Keep Up with Tomas', () => {
  it('crouches the Lead low and runs faster down the same line than standing up', () => {
    const up = ride(false, 8);
    const down = ride(true, 8);
    expect(up.tuck).toBe(0);
    expect(down.tuck).toBeGreaterThan(0.5);
    expect(down.speed).toBeGreaterThan(up.speed);
  });

  it('held with the stick let go, the Lead runs straight on rather than gliding to a stop', () => {
    const up = ride(false, 6, 3);
    const down = ride(true, 6, 3);
    expect(down.coasted).toBeGreaterThan(up.coasted);
    expect(down.coasted).toBeGreaterThan(RIDE_RULES.standBelow);
  });
});
