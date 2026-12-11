// The group as a playtest found it: guests buried by each other's sluff the moment a Lead dropped into the couloir
// off any route but the Fang's own, snowboarders stalled on the flats between the trees, an AI Lead that crawled and
// rode round everything, and Moxie at the front when the back of the group is where a dog is wanted.
// Played with the stick at sixty steps a second, as the game does.
import { describe, expect, it } from 'vitest';
import { closestPointOnPolyline, dist, normalize, pointAlong, sub } from '../src/sim/geometry';
import { HeliDropSim } from '../src/sim/heli-drop';
import { WILD_DROPS, lethalCliffAt } from '../src/sim/wild-hazards';
import { HELI_DROP_SEED } from '../src/sim/scenario';
import { WILD_ROUTES, inCouloir, type WildRouteId } from '../src/sim/wild-mountain';
import { doChecklist, flyToRouteBoard, rideHard, waitForDescent } from './heli-drive';

const STEP = 1 / 60;

interface Riders { riders: { ride: { tumbles: number } | null; arc: number }[]; atValley(p: { x: number; y: number }): boolean }
const inside = (sim: HeliDropSim): Riders => sim as unknown as Riders;

function onTheMountain(route: WildRouteId): HeliDropSim {
  const sim = new HeliDropSim(HELI_DROP_SEED);
  doChecklist(sim);
  flyToRouteBoard(sim, false);
  expect(sim.chooseRoute(route).ok).toBe(true);
  waitForDescent(sim);
  return sim;
}

/** Counts every fall on a landing, whoever it was, as the guests' own landings report it. */
function countFalls(sim: HeliDropSim): { falls: number } {
  const seen = { falls: 0 };
  const own = sim as unknown as { guestLanded(g: unknown, r: unknown, out: { landing?: { quality: string } }): void };
  const landed = own.guestLanded.bind(sim);
  own.guestLanded = (g, r, out) => {
    if (out.landing?.quality === 'fall') seen.falls++;
    landed(g, r, out);
  };
  return seen;
}

/**
 * The stick on a line, as a player rides it: `ahead` down the line, `side` of the way across from it (positive to
 * the line's right), the brake above `cap`, and a tuck if asked for.
 */
function rideLine(sim: HeliDropSim, line: readonly { x: number; y: number }[], o: { seconds: number; ahead?: number; side?: number; cap?: number; tuck?: boolean }, each?: () => void): void {
  const s = sim.state;
  for (let t = 0; t < o.seconds && sim.hd.stage === 'descent'; t += STEP) {
    if (sim.hd.decision) sim.decide(sim.hd.decision.options[0].id);
    const at = closestPointOnPolyline(s.player.pos, line).along;
    let aim = pointAlong(line, at + (o.ahead ?? 150));
    if (o.side) {
      const d = normalize(sub(pointAlong(line, at + (o.ahead ?? 150) + 5), aim));
      aim = { x: aim.x - d.y * 60 * o.side, y: aim.y + d.x * 60 * o.side };
    }
    sim.setMoveInput(normalize(sub(aim, s.player.pos)), o.tuck ? { tuck: 1 } : null);
    sim.setBrake((s.player.ride?.speed ?? 0) > (o.cap ?? 60));
    if (sim.takeoffAhead() && (s.player.ride?.speed ?? 0) > 25) sim.requestRidePop();
    sim.step(STEP);
    each?.();
  }
  sim.setMoveInput({ x: 0, y: 0 });
  sim.setBrake(false);
}

describe('the couloir, whichever route was chosen', () => {
  for (const style of [{ name: 'on its line', side: 0, cap: 60 }, { name: 'tucked, flat out', side: 0, cap: 999, tuck: true }, { name: 'hard against one wall', side: 0.85, cap: 50 }]) {
    it(`a Lead who drops into the Black Fang off Glacier Bowl ${style.name}: the guests follow one by one, nobody buried, nobody down`, () => {
      const sim = onTheMountain('glacier-bowl');
      const falls = countFalls(sim);
      let closest = Infinity;
      let inThere = 0;
      rideLine(sim, WILD_ROUTES['black-fang'].line, { seconds: 160, ...style }, () => {
        // Two guests never in the narrows close one above the other.
        const inside = sim.hd.guests.filter((g) => g.mode === 'riding' && inCouloir(g.pos));
        inThere = Math.max(inThere, inside.length);
        for (const a of inside) for (const b of inside) if (a !== b && b.pos.y > a.pos.y) closest = Math.min(closest, b.pos.y - a.pos.y);
      });
      expect(sim.hd.incidents.map((i) => i.cause)).toEqual([]);
      expect(falls.falls).toBe(0);
      expect(sim.hd.freeride.leadership.collisions).toBe(0);
      // They did ride it, behind the Lead, and kept clear of each other's sluff (HAZARD.sluff reaches 170 below).
      expect(inThere).toBeGreaterThan(0);
      expect(closest).toBeGreaterThan(170);
    });
  }
});

describe('the trees and the flats between them', () => {
  it('a Lead riding the timber off its line: no guest sits stalled, the snowboarders skate the flats out', () => {
    const sim = onTheMountain('timber-ghost');
    const s = sim.state;
    const stalled = [0, 0, 0, 0];
    const was = sim.hd.guests.map((g) => ({ ...g.pos }));
    let worst = 0;
    rideLine(sim, WILD_ROUTES['timber-ghost'].line, { seconds: 420, ahead: 120, side: 0.85, cap: 45 }, () => {
      sim.hd.guests.forEach((g, i) => {
        // Asked to go (not held) with the Lead moving, and going nowhere: riding, skating or otherwise.
        const nowhere = g.mode !== 'held' && dist(g.pos, was[i]) < 3 * STEP && (s.player.ride?.speed ?? 0) > 8;
        was[i] = { ...g.pos };
        stalled[i] = nowhere ? stalled[i] + STEP : 0;
        worst = Math.max(worst, stalled[i]);
      });
    });
    expect(worst).toBeLessThan(3);
    expect(sim.hd.incidents).toEqual([]);
    expect(sim.hd.guests.every((g) => inside(sim).atValley(g.pos))).toBe(true);
  }, 120_000);

  it('a guest riding fast out of the open into the timber is down to tree pace before the first trunk', () => {
    const sim = onTheMountain('timber-ghost');
    const out = rideHard(sim);
    expect(out.incidents).toEqual([]);
    expect(out.tumbles).toBe(0);
    expect(sim.hd.freeride.leadership.collisions).toBe(0);
    expect(out.down).toBe(true);
  }, 120_000);
});

describe('playing Moxie: the AI Lead rides as an expert guide', () => {
  for (const route of ['glacier-bowl', 'timber-ghost'] as WildRouteId[]) {
    it(`down ${route} quickly, off the small drops, through the light trees, the whole group to the valley unhurt`, () => {
      const sim = onTheMountain(route);
      const falls = countFalls(sim);
      expect(sim.switchCharacter().ok).toBe(true);
      const s = sim.state;
      let fastest = 0;
      let down = -1;
      for (let t = 0; t < 420 && down < 0; t += STEP) {
        if (sim.hd.decision) sim.decide(sim.hd.decision.options[0].id);
        sim.step(STEP);
        fastest = Math.max(fastest, s.player.ride?.speed ?? 0);
        expect(lethalCliffAt(s.player.pos)).toBeNull();
        if (inside(sim).atValley(s.player.pos) && sim.hd.guests.every((g) => inside(sim).atValley(g.pos))) down = t;
      }
      // The old AI Lead held 30 on open snow and needed 388 s (Glacier Bowl) and 483 s (Timber Ghost) for this.
      expect(down).toBeGreaterThan(0);
      expect(down).toBeLessThan(route === 'glacier-bowl' ? 320 : 400);
      expect(fastest).toBeGreaterThan(45);
      expect(sim.hd.incidents).toEqual([]);
      expect(falls.falls).toBe(0);
      expect(sim.hd.freeride.leadership.collisions).toBe(0);
      expect(sim.hd.freeride.leadership.tricks).toHaveLength(0);
      if (route === 'glacier-bowl') {
        // It rode off the drops on its line and showed them to the group.
        expect(sim.hd.freeride.shown.filter((id) => WILD_DROPS.some((d) => d.id === id)).length).toBeGreaterThan(0);
      }
    }, 120_000);
  }
});

describe('Moxie sweeps', () => {
  it('following on her own on the descent, she keeps behind the last guest, not at the Lead’s heel', () => {
    const sim = onTheMountain('glacier-bowl');
    const s = sim.state;
    const { riders } = inside(sim);
    let samples = 0;
    let nearerLast = 0;
    let farthest = 0;
    const step = sim.step.bind(sim);
    sim.step = (dt: number): void => {
      step(dt);
      const active = sim.hd.guests.filter((g) => g.mode === 'riding' || g.mode === 'held');
      if (sim.hd.stage !== 'descent' || !active.length) return;
      const last = active.reduce((a, b) => (riders[b.id].arc < riders[a.id].arc ? b : a));
      samples++;
      if (dist(s.moxie.pos, last.pos) < dist(s.moxie.pos, s.player.pos)) nearerLast++;
      farthest = Math.max(farthest, dist(s.moxie.pos, last.pos));
    };
    const out = rideHard(sim, { cap: 45 });
    expect(out.down).toBe(true);
    expect(nearerLast / samples).toBeGreaterThan(0.95);
    expect(farthest).toBeLessThan(160);
    expect(out.incidents).toEqual([]);
  }, 120_000);
});
