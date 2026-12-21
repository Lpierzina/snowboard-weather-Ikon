// The Valley Road Run and the Night Avalanche are not heli-drops: the helicopter is grounded and the patrol go on the
// snowmobile. They were dealt as HELI-DROP-ROAD and HELI-DROP-NIGHT and are SNOWMOBILE-ROAD and SNOWMOBILE-NIGHT
// now. A link with the old name still opens them under the new one, and the new name deals exactly the play the old
// one dealt, so every number the two were balanced and tested on still holds.
import { describe, expect, it } from 'vitest';
import { HeliDropSim } from '../src/sim/heli-drop';
import { stream } from '../src/sim/rng';
import {
  HELI_POINT_SEED,
  SCENARIOS,
  SNOWMOBILE_NIGHT_SEED,
  SNOWMOBILE_ROAD_SEED,
  canonicalSeed,
  isCatDay,
  isNightDay,
  isPointDay,
  isRoadDay,
  scenarioKind,
} from '../src/sim/scenario';
import { RENAMED_SEEDS, drawnSeed, renamedSeed } from '../src/sim/seed-names';

const FRAME = 1 / 30;

describe('the snowmobile call-outs have seeds of their own', () => {
  it('are on the board as SNOWMOBILE-ROAD and SNOWMOBILE-NIGHT, and no card with a HELI-DROP code is played on the sled', () => {
    const road = SCENARIOS.find((x) => x.label === 'Valley Road Run');
    const night = SCENARIOS.find((x) => x.label === 'Night Avalanche');
    expect(road?.seed).toBe('SNOWMOBILE-ROAD');
    expect(night?.seed).toBe('SNOWMOBILE-NIGHT');
    expect(SNOWMOBILE_ROAD_SEED).toBe('SNOWMOBILE-ROAD');
    expect(SNOWMOBILE_NIGHT_SEED).toBe('SNOWMOBILE-NIGHT');
    for (const x of SCENARIOS) {
      if (x.seed.startsWith('HELI-DROP')) expect(isRoadDay(x.seed), x.seed).toBe(false);
      if (isRoadDay(x.seed)) expect(x.seed.startsWith('SNOWMOBILE-'), x.seed).toBe(true);
    }
    // Still one card each, and nothing on the board under an old name.
    expect(SCENARIOS.filter((x) => isRoadDay(x.seed)).map((x) => x.seed)).toEqual(['SNOWMOBILE-ROAD', 'SNOWMOBILE-NIGHT']);
    expect(SCENARIOS.some((x) => x.seed === 'HELI-DROP-ROAD' || x.seed === 'HELI-DROP-NIGHT')).toBe(false);
  });

  it('are still played on the heli-drop rules, with the helicopter grounded', () => {
    for (const seed of [SNOWMOBILE_ROAD_SEED, SNOWMOBILE_NIGHT_SEED]) {
      expect(scenarioKind(seed)).toBe('heli-drop');
      const sim = new HeliDropSim(seed);
      expect(sim.hd.road, seed).toBeTruthy();
      expect(sim.hd.heli.status).toMatch(/Grounded/);
    }
    expect(isRoadDay(SNOWMOBILE_ROAD_SEED) && !isNightDay(SNOWMOBILE_ROAD_SEED)).toBe(true);
    expect(isRoadDay(SNOWMOBILE_NIGHT_SEED) && isNightDay(SNOWMOBILE_NIGHT_SEED)).toBe(true);
    expect(new HeliDropSim(SNOWMOBILE_NIGHT_SEED).hd.point?.cars).toBeTruthy();
    expect(new HeliDropSim(SNOWMOBILE_ROAD_SEED).hd.point?.cars).toBeFalsy();
    // Neither is any other kind of day.
    for (const seed of [SNOWMOBILE_ROAD_SEED, SNOWMOBILE_NIGHT_SEED]) {
      expect(isPointDay(seed) || isCatDay(seed)).toBe(false);
    }
  });
});

describe('the old names', () => {
  it('open the same scenarios, under the new names', () => {
    expect(canonicalSeed('HELI-DROP-ROAD')).toBe('SNOWMOBILE-ROAD');
    expect(canonicalSeed('HELI-DROP-NIGHT')).toBe('SNOWMOBILE-NIGHT');
    expect(canonicalSeed(' heli-drop-night ')).toBe('SNOWMOBILE-NIGHT');
    // A seed of its own made from one keeps what follows the name.
    expect(canonicalSeed('HELI-DROP-ROAD-7')).toBe('SNOWMOBILE-ROAD-7');
    for (const old of ['HELI-DROP-ROAD', 'HELI-DROP-NIGHT', 'heli-drop-road']) {
      expect(isRoadDay(old), old).toBe(true);
      expect(scenarioKind(old), old).toBe('heli-drop');
    }
    expect(isNightDay('HELI-DROP-NIGHT')).toBe(true);
    expect(isNightDay('HELI-DROP-ROAD')).toBe(false);
  });

  it('leave every other seed as it was', () => {
    for (const x of SCENARIOS) {
      expect(renamedSeed(x.seed)).toBe(x.seed);
      expect(canonicalSeed(x.seed)).toBe(x.seed);
      if (!isRoadDay(x.seed)) expect(drawnSeed(x.seed)).toBe(x.seed);
    }
    expect(canonicalSeed(HELI_POINT_SEED)).toBe(HELI_POINT_SEED);
    expect(canonicalSeed('1201')).toBe('HELI-DROP-1201');
    expect(canonicalSeed('MY-OWN-SEED')).toBe('MY-OWN-SEED');
    expect(isRoadDay(HELI_POINT_SEED) || isRoadDay('HELI-DROP-SNOWCAT')).toBe(false);
  });
});

describe('a new name deals the play its old name dealt', () => {
  it('draws the same numbers', () => {
    for (const [now, was] of RENAMED_SEEDS) {
      expect(drawnSeed(now)).toBe(was);
      expect(drawnSeed(`${now}-3`)).toBe(`${was}-3`);
      for (const purpose of ['road-wells-0', 'night-cars-1', 'wild-conditions', 'heli-sky-valley']) {
        const a = stream(now, purpose);
        const b = stream(was, purpose);
        const drawn = Array.from({ length: 8 }, () => [a.next(), b.next()]);
        for (const [x, y] of drawn) expect(x).toBe(y);
      }
    }
  });

  it('puts the riders and the cars in the same places, play after play, and runs the same', () => {
    for (const [now, was] of RENAMED_SEEDS) {
      for (const attempt of [0, 1, 4]) {
        const a = new HeliDropSim(now, { attempt });
        const b = new HeliDropSim(was, { attempt });
        expect(JSON.stringify(a.hd.point), `${now} play ${attempt}`).toBe(JSON.stringify(b.hd.point));
        expect(a.hd.skies).toEqual(b.hd.skies);
        // Left to run, the two go the same way.
        for (let t = 0; t < 20; t += FRAME) {
          a.step(FRAME);
          b.step(FRAME);
        }
        expect(JSON.stringify(a.hd.point)).toBe(JSON.stringify(b.hd.point));
        expect(a.state.player.pos).toEqual(b.state.player.pos);
        expect(a.state.moxie.pos).toEqual(b.state.moxie.pos);
      }
    }
  });
});
