// MOXIE'S SENSES ON A SEARCH, and the help she gets. Nose down she smells people further off; head up she hears them
// further off; her ears turn to whoever is calling and, once the job is done, to squirrels; and in the tree wells the
// riders who are out of the snow point to where they last saw a friend. Also the camera blend that made her 2-D view
// shudder: a value eased toward a target has to stay on it once it is there.

import { describe, expect, it } from 'vitest';
import { EAR_SWING, earTurn } from '../src/game/chase/dog';
import { approach, dist } from '../src/sim/geometry';
import { HeliDropSim, SQUIRREL_EARSHOT } from '../src/sim/heli-drop';
import {
  NO_SENSE, POINT, compassWords, friendHints, markFound, scentOf, signalLeft, stepSignals, stormAt, type PointState, type PointWorld, type Victim,
} from '../src/sim/point-rescue';
import { SNOWMOBILE_ROAD_SEED } from '../src/sim/scenario';
import { roadPilot } from '../src/sim/valley-road';
import { ScentMemory, scentHudModel } from '../src/ui/scent-hud';

const FRAME = 1 / 30;
const FLAT: PointWorld = { slope: () => ({ fall: { x: 0, y: 1 } }) } as unknown as PointWorld;
const wells = (sim: HeliDropSim): PointState => sim.hd.point as PointState;
const four = (): Victim[] => wells(new HeliDropSim(SNOWMOBILE_ROAD_SEED)).victims.map((v) => ({ ...v, pos: { ...v.pos }, hole: { ...v.hole } }));

describe('a value eased toward a target', () => {
  it('gets there and stays there, however the frames fall', () => {
    let v = 0;
    const seen: number[] = [];
    for (let i = 0; i < 200; i++) {
      v = approach(v, 1, (i % 2 ? 0.016 : 0.021) * 1.9);
      seen.push(v);
    }
    expect(v).toBe(1);
    // Once on the target it never steps back off it: that step back, every other frame, was the shudder.
    const first = seen.indexOf(1);
    expect(first).toBeGreaterThan(0);
    expect(seen.slice(first).every((x) => x === 1)).toBe(true);
    for (let i = 1; i < seen.length; i++) expect(seen[i]).toBeGreaterThanOrEqual(seen[i - 1]);
  });

  it('comes down the same way and never passes the target', () => {
    expect(approach(1, 0, 0.3)).toBeCloseTo(0.7);
    expect(approach(0.1, 0, 0.3)).toBe(0);
    expect(approach(0.5, 0.5, 0.3)).toBe(0.5);
  });
});

describe('nose down and head up', () => {
  it('smells a buried person much further off with her nose down than with her head up', () => {
    const victims = four();
    const v = victims[0];
    const storm = stormAt(0);
    expect(POINT.scent.nose).toBeGreaterThanOrEqual(160);
    expect(POINT.scent.nose).toBeGreaterThan(POINT.scent.air * 2.5);
    const far = { x: v.pos.x, y: v.pos.y - POINT.scent.nose * storm.sense * 0.9 };
    const only = [v];
    expect(scentOf(only, far, true, storm, FLAT).scent).toBeGreaterThan(0);
    expect(scentOf(only, far, false, storm, FLAT).scent).toBe(0);
  });

  it('hears a whistle further off with her head up than with her nose in the snow', () => {
    const storm = stormAt(0);
    const hears = (headUp: boolean, share: number): boolean => {
      const victims = four().filter((v) => v.signal === 'whistle').slice(0, 1);
      const v = victims[0];
      v.id = 0;
      v.nextSignal = 0;
      const reach = POINT.hear.whistle * storm.sense * signalLeft('whistle', 0);
      const sense = { ...NO_SENSE };
      stepSignals(victims, sense, 0, FRAME, storm, { x: v.pos.x + reach * share, y: v.pos.y }, [], headUp);
      return sense.heard !== null;
    };
    expect(POINT.hear.up).toBeGreaterThan(1.3);
    expect(hears(false, 0.9)).toBe(true);
    expect(hears(false, 1.2)).toBe(false);
    expect(hears(true, 1.2)).toBe(true);
    expect(hears(true, POINT.hear.up + 0.05)).toBe(false);
  });
});

describe('the riders who are out point to their friends', () => {
  it('says nothing until somebody is out, then one friend each, with the friend inside the area', () => {
    const victims = four();
    expect(friendHints(victims)).toEqual([]);
    victims[1].status = 'out';
    victims[1].outAt = 60;
    const one = friendHints(victims);
    expect(one).toHaveLength(1);
    expect(one[0].from).toBe(1);
    expect(one[0].about).toBe(2);
    expect(dist(one[0].area, victims[2].pos)).toBeLessThan(one[0].radius * 0.7);
    // An area, not a spot: its middle is not where they are.
    expect(dist(one[0].area, victims[2].pos)).toBeGreaterThan(one[0].radius * 0.2);
    expect(friendHints(victims)).toEqual(one);

    // A second one out points at somebody else while there is somebody else.
    victims[3].status = 'out';
    victims[3].outAt = 90;
    const two = friendHints(victims);
    expect(two.map((h) => h.from)).toEqual([1, 3]);
    expect(new Set(two.map((h) => h.about)).size).toBe(2);
    expect(two[0]).toEqual(one[0]);

    // Once a friend is found nobody points at them; with one left, both point at that one, from either side.
    victims[2].status = 'found';
    victims[2].foundAt = 100;
    const last = friendHints(victims);
    expect(last.map((h) => h.about)).toEqual([0, 0]);
    for (const h of last) expect(dist(h.area, victims[0].pos)).toBeLessThan(h.radius * 0.7);
    expect(dist(last[0].area, last[1].area)).toBeGreaterThan(1);
    victims[0].status = 'found';
    expect(friendHints(victims)).toEqual([]);
  });

  it('names the eight points of the compass, north up the map', () => {
    expect(compassWords({ x: 0, y: -1 })).toBe('north');
    expect(compassWords({ x: 1, y: 0 })).toBe('east');
    expect(compassWords({ x: -1, y: 1 })).toBe('south-west');
    expect(compassWords({ x: -1, y: 0 })).toBe('west');
  });

  it('happens in the tree wells: a rider dug out tells the crew where a friend was, and her ears go from people to squirrels', () => {
    const sim = new HeliDropSim(SNOWMOBILE_ROAD_SEED);
    const s = sim.state;
    const p = wells(sim);
    const stage = sim.hd.stage;
    for (let t = 0; t < 400 && sim.hd.stage === stage; t += FRAME) {
      const m = s.snowmobile.motion;
      if (m && !sim.hd.road?.scene) sim.setSnowmobileControls(roadPilot(s.player.pos, m.heading, m.speed, 1, 1));
      sim.step(FRAME);
    }
    expect(p.phase).toBe('rescue');
    expect(p.hints ?? []).toEqual([]);
    // The player is Moxie and has found one of them; the Lead digs there on his own while she stands listening.
    expect(s.control.owner).toBe('moxie');
    expect(markFound(p, 0)).toBe(true);
    let heard = 0;
    let most = 0;
    let worked = false;
    const watch = (): void => {
      const ears = sim.moxieEars();
      if (ears) {
        // On the job it is people she listens to, and it is the sound her ears have.
        expect(ears.on).toBe('human');
        expect(p.sense.heard).not.toBeNull();
        heard++;
      }
      const hints = p.hints ?? [];
      most = Math.max(most, hints.length);
      for (const h of hints) {
        expect(p.victims[h.from].outAt).not.toBeNull();
        expect(p.victims[h.about].status).toBe('buried');
        expect(dist(h.area, p.victims[h.about].pos)).toBeLessThan(h.radius);
      }
      if (/pointed/.test(s.moxie.cue)) worked = true;
    };
    for (let t = 0; t < 300 && p.victims[0].outAt === null; t += FRAME) {
      sim.step(FRAME);
      watch();
    }
    expect(p.victims[0].outAt).not.toBeNull();
    expect(p.hints).toHaveLength(1);
    expect(p.hints?.[0].from).toBe(0);
    const said = s.timeline.map((l) => l.text).filter((x) => /last saw/.test(x)).join(' | ');
    expect(said).toMatch(new RegExp(`${p.victims[0].name} last saw \\w+ riding (north|south|east|west)`));

    // Left to herself from here, with nothing on the air she works the ground she was pointed at.
    expect(sim.switchCharacter().ok).toBe(true);
    for (let t = 0; t < 700 && p.phase === 'rescue'; t += FRAME) {
      const mark = p.victims.filter((v) => v.status === 'found' || v.status === 'digging').sort((a, b) => dist(a.hole, s.player.pos) - dist(b.hole, s.player.pos))[0];
      const d = mark ? dist(mark.hole, s.player.pos) : 0;
      sim.setMoveInput(mark && d > 25 ? { x: (mark.hole.x - s.player.pos.x) / d, y: (mark.hole.y - s.player.pos.y) / d } : { x: 0, y: 0 });
      sim.step(FRAME);
      watch();
    }
    expect(worked).toBe(true);
    expect(heard).toBeGreaterThan(0);
    expect(most).toBeGreaterThan(0);
    // All four out: nobody points any more, and what her ears turn to now is squirrels.
    expect(p.victims.every((v) => v.outAt !== null)).toBe(true);
    expect(p.hints).toEqual([]);
    let squirrel = 0;
    for (let t = 0; t < 40 && sim.state.phase !== 'debrief'; t += FRAME) {
      sim.step(FRAME);
      const ears = sim.moxieEars();
      if (!ears) continue;
      expect(ears.on).toBe('squirrel');
      squirrel++;
    }
    expect(SQUIRREL_EARSHOT).toBeGreaterThan(200);
    expect(squirrel).toBeGreaterThan(0);
  });
});

describe('her ears', () => {
  it('turn as far as the sound is round from her nose, to either side, and no further than ears go', () => {
    expect(earTurn(null, 0.4)).toBe(0);
    expect(earTurn({ x: 1, y: 0 }, 0)).toBeCloseTo(0);
    const right = earTurn({ x: 0, y: 1 }, 0);
    const left = earTurn({ x: 0, y: -1 }, 0);
    expect(Math.abs(right)).toBeCloseTo(EAR_SWING);
    expect(left).toBeCloseTo(-right);
    expect(Math.abs(earTurn({ x: 1, y: 0.5 }, 0))).toBeLessThan(EAR_SWING);
    // The same sound, with her turned to face it, is straight ahead.
    expect(earTurn({ x: 0, y: 1 }, Math.PI / 2)).toBeCloseTo(0);
    expect(Math.abs(earTurn({ x: -1, y: 0.01 }, 0))).toBeCloseTo(EAR_SWING);
  });

  it('show on the ring round her, where the 2-D map cannot turn them on her head', () => {
    const base = { now: 10, pos: { x: 0, y: 0 }, facing: { x: 1, y: 0 }, noseDown: false, clue: 0, dig: 0, investigate: false, hunt: null, memory: new ScentMemory() };
    expect(scentHudModel(base).ears).toBeNull();
    const rescue = { what: 'whistle' as const, strength: 0.4, toward: { x: 0, y: 1 }, distance: null, under: false, left: 3, over: false, helping: false };
    const on = scentHudModel({ ...base, rescue, ears: { toward: { x: 0, y: 1 }, on: 'human' } });
    expect(on.ears).toEqual({ toward: { x: 0, y: 1 }, on: 'human' });
    expect(scentHudModel({ ...base, rescue: { ...rescue, over: true }, ears: { toward: { x: 0, y: 1 }, on: 'human' } }).ears).toBeNull();
    const hunt = { strength: 0.5, toward: { x: 1, y: 0 }, distance: 80, under: false, over: false };
    expect(scentHudModel({ ...base, hunt, ears: { toward: { x: 1, y: 0 }, on: 'squirrel' } }).ears?.on).toBe('squirrel');
  });
});
