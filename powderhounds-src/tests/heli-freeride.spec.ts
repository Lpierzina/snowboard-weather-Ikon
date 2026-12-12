// HELI-DROP freeride: the Wild Mountain's cliffs, drops and downed timber; the guests' calls at a jump; the Lead's
// tricks; the AI Lead; and the outcome of a fall from a lethal cliff. Everything deterministic: no test here
// depends on a random draw, and each rule is checked against the geometry or the physics it comes from.
import { describe, expect, it } from 'vitest';
import { closestPointOnPolyline, dist } from '../src/sim/geometry';
import type { Vec } from '../src/sim/geometry';
import { HeliDropSim } from '../src/sim/heli-drop';
import { RIDER_STYLES, heliGuests } from '../src/sim/heli-drop-plan';
import { bypassPoint, forecastFlight, judgeJump, newLeadership, scoreLeadership, type JumpCallInput } from '../src/sim/heli-freeride';
import { featureAhead } from '../src/sim/natural-features';
import { OBSTACLE, allObstacles, clearAt, moveThrough, wayAround } from '../src/sim/obstacles';
import { withRegion } from '../src/sim/region';
import { newRide, stepRide } from '../src/sim/riding';
import { HELI_DROP_EXPERT_SEED, HELI_DROP_SEED, SCENARIOS, canonicalSeed, scenarioKind } from '../src/sim/scenario';
import { SnowField } from '../src/sim/snow';
import type { SnowConditions } from '../src/sim/snow';
import { TRICKS, advanceTrick, pickTrick, scoreTrick, startTrick, trickAtTouchdown } from '../src/sim/tricks';
import { DROP_LANDING, LETHAL_CLIFFS, cliffWarnBand, WILD_DROPS, cliffMargin, lethalCliffAt, readCliff } from '../src/sim/wild-hazards';
import { FANG, WILD_ROUTES, type WildRouteId, WILD_ROUTE_IDS, WILD_TERRAIN, fangCentre, fangHalf, inCouloir, wildDebris, wildTerrainHeight } from '../src/sim/wild-mountain';
import { DT, doChecklist, flyToRouteBoard, rideDown, rideHard, stepFor, waitForDescent } from './heli-drive';

const CONDITIONS: SnowConditions = {
  windKmh: 20,
  zones: {
    'north-bowl': { snowfallCm: 30, loadEstimate: 0.4 },
    'kestrel-chutes': { snowfallCm: 30, loadEstimate: 0.4 },
    'spruce-glades': { snowfallCm: 30, loadEstimate: 0.4 },
    hourglass: { snowfallCm: 30, loadEstimate: 0.4 },
  },
};

const wild = <T>(fn: () => T): T => withRegion(WILD_TERRAIN, fn);

function onTheMountain(route: WildRouteId = 'glacier-bowl'): HeliDropSim {
  const sim = new HeliDropSim(HELI_DROP_SEED);
  doChecklist(sim);
  flyToRouteBoard(sim, false);
  expect(sim.chooseRoute(route).ok).toBe(true);
  waitForDescent(sim);
  return sim;
}

/** A point beyond a cliff's lip, `beyond` units out over the void, at a share `t` of the way along the lip. */
function overCliff(id: string, t: number, beyond: number): Vec {
  const c = LETHAL_CLIFFS.find((x) => x.id === id)!;
  const i = Math.min(c.edge.length - 2, Math.floor(t * (c.edge.length - 1)));
  const f = t * (c.edge.length - 1) - i;
  const a = c.edge[i];
  const b = c.edge[i + 1];
  const p = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f };
  return { x: p.x + c.toward.x * beyond, y: p.y + c.toward.y * beyond };
}

describe('the seed in the test URL', () => {
  it('?seed=1201 is the canonical Heli-Drop scenario, not a new one; the other named seeds by their digits too', () => {
    expect(canonicalSeed('1201')).toBe(HELI_DROP_SEED);
    expect(scenarioKind(canonicalSeed('1201'))).toBe('heli-drop');
    expect(canonicalSeed('0412')).toBe('STORMLINE-0412');
    expect(canonicalSeed('0907')).toBe('CLEARING-0907');
    expect(canonicalSeed('0601')).toBe('KESTREL-TOUR-0601');
    expect(canonicalSeed('0801')).toBe('HOURGLASS-TOUR-0801');
    expect(canonicalSeed('1001')).toBe('FIRST-TRACKS-1001');
    // Digits that name no scenario, or anything else, are left as typed.
    expect(canonicalSeed('4242')).toBe('4242');
    expect(canonicalSeed('HELI-DROP-77')).toBe('HELI-DROP-77');
    expect(new Set(SCENARIOS.map((s) => s.seed)).size).toBe(SCENARIOS.length);
  });
});

describe('lethal cliffs', () => {
  it('stand off every authorised line, outside its corridor, and are never on one', () => {
    for (const c of LETHAL_CLIFFS) {
      for (const id of WILD_ROUTE_IDS) {
        const r = WILD_ROUTES[id];
        for (let t = 0; t <= 1; t += 0.05) {
          for (const beyond of [1, 20, c.depth]) {
            const p = overCliff(c.id, t, beyond);
            if (!lethalCliffAt(p)) continue;
            expect(closestPointOnPolyline(p, r.line).distance, `${c.id} vs ${id}`).toBeGreaterThan(r.corridor + 10);
          }
        }
        // Walking each line metre by metre never crosses a lethal cliff.
        const line = r.line;
        for (let i = 0; i < line.length - 1; i++) {
          const n = Math.ceil(dist(line[i], line[i + 1]) / 5);
          for (let k = 0; k <= n; k++) {
            const p = { x: line[i].x + ((line[i + 1].x - line[i].x) * k) / n, y: line[i].y + ((line[i + 1].y - line[i].y) * k) / n };
            expect(lethalCliffAt(p), `${id} at ${Math.round(p.x)},${Math.round(p.y)}`).toBeNull();
          }
        }
      }
    }
  });

  it('are real drops in the ground every view draws, with rock on the face', () => {
    for (const c of LETHAL_CLIFFS) {
      // Lip to foot, the face falls most of the cliff's height over a short run: a wall, not a slope.
      const top = overCliff(c.id, 0.5, 0);
      const foot = overCliff(c.id, 0.5, c.depth);
      const fall = wildTerrainHeight(top.x, top.y) - wildTerrainHeight(foot.x, foot.y);
      expect(fall, c.id).toBeGreaterThan(c.height * 0.7);
      expect(fall / c.depth, c.id).toBeGreaterThan(0.7);
      const face = overCliff(c.id, 0.5, c.depth * 0.5);
      expect(WILD_TERRAIN.rockAt(face.x, face.y), c.id).toBeGreaterThan(0.7);
    }
  });

  it('are lethal only over the void: a rider at the lip on the safe side, or round either rolled-out end, is fine', () => {
    for (const c of LETHAL_CLIFFS) {
      for (let t = 0.2; t <= 0.8; t += 0.1) {
        expect(lethalCliffAt(overCliff(c.id, t, -4)), `${c.id} safe side`).toBeNull();
        expect(lethalCliffAt(overCliff(c.id, t, 8)), `${c.id} over the void`).not.toBeNull();
      }
      // The ends roll out: beyond the lip at its very end is not a cliff.
      expect(lethalCliffAt(overCliff(c.id, 0, 8))).toBeNull();
      expect(lethalCliffAt(overCliff(c.id, 1, 8))).toBeNull();
      expect(readCliff(c, overCliff(c.id, 0.5, -30))!.beyond).toBeLessThan(0);
      expect(cliffMargin(overCliff(c.id, 0.5, -30))!.gap).toBeCloseTo(30, 0);
    }
  });
});

describe('small drops', () => {
  it('are on the advanced and expert lines, none on the easy exit, each a real step with a way round inside the corridor', () => {
    for (const d of WILD_DROPS) {
      const near = WILD_ROUTE_IDS.map((id) => ({ id, gap: closestPointOnPolyline(d.lip, WILD_ROUTES[id].line).distance })).sort((a, b) => a.gap - b.gap)[0];
      expect(near.gap, d.id).toBeLessThan(WILD_ROUTES[near.id].corridor * 0.4);
      expect(d.lip.y).toBeLessThan(6000);
      // The ground falls the drop's height, lip to the foot of its landing (the Fang apron is nearly flat around it); the face is steeper than the
      // landing below it, and both steeper than the run-in.
      const h = (along: number): number => wildTerrainHeight(d.lip.x + d.forward.x * along, d.lip.y + d.forward.y * along);
      const runIn = (h(-20) - h(-4)) / 16;
      const face = (h(-1) - h(d.face)) / (d.face + 1);
      const landing = (h(d.face) - h(d.face + DROP_LANDING)) / DROP_LANDING;
      expect(h(-3) - h(d.face + DROP_LANDING), d.id).toBeGreaterThan(d.drop * 0.95);
      expect(face, d.id).toBeGreaterThan(landing);
      expect(landing, d.id).toBeGreaterThan(runIn);
      wild(() => {
        const around = bypassPoint(d, { x: d.lip.x - d.forward.x * 60 + d.forward.y * 10, y: d.lip.y - d.forward.y * 60 - d.forward.x * 10 });
        expect(clearAt(around, OBSTACLE.rider + 2), `${d.id} way round`).toBe(true);
        expect(closestPointOnPolyline(around, WILD_ROUTES[near.id].line).distance).toBeLessThan(WILD_ROUTES[near.id].corridor);
        expect(lethalCliffAt(around)).toBeNull();
      });
      expect(WILD_TERRAIN.features).toContain(d);
    }
  });

  it('a rider at speed squared up to a drop airs it on the riding model, and lands below it', () => {
    wild(() => {
      const d = WILD_DROPS[0];
      const start = { x: d.lip.x - d.forward.x * 45, y: d.lip.y - d.forward.y * 45 };
      const ride = newRide('ski', start, d.forward);
      ride.speed = d.minSpeed + 8;
      const snow = new SnowField(CONDITIONS);
      let launched = false;
      let landing: string | null = null;
      for (let i = 0; i < 300 && !landing; i++) {
        const out = stepRide(ride, { steer: d.forward, brake: false, target: null, through: true, pace: 1, naturalJumps: true, tuck: 1 }, snow, 1 / 60);
        if (out.launched) launched = true;
        if (out.landing) landing = out.landing.quality;
      }
      expect(launched).toBe(true);
      // A drop's landing falls away under the rider: rolled off squarely at speed, it lands clean.
      expect(landing).toBe('clean');
      expect(featureAhead(start, d.forward, 60)?.id).toBe(d.id);
    });
  });
});

describe('downed timber', () => {
  const debris = wildDebris();
  it('is there, of every kind, concentrated in the timber and never across a route line or on the easy exit', () => {
    expect(debris.length).toBeGreaterThan(150);
    for (const kind of ['log', 'buried-log', 'leaning', 'branches', 'rock', 'stump']) expect(debris.some((d) => d.kind === kind), kind).toBe(true);
    for (const d of debris) {
      for (const id of WILD_ROUTE_IDS) {
        for (const p of [d.a, d.b]) expect(closestPointOnPolyline(p, WILD_ROUTES[id].line).distance).toBeGreaterThan(30);
      }
      expect(WILD_TERRAIN.forestDensity((d.a.x + d.b.x) / 2, (d.a.y + d.b.y) / 2)).toBeGreaterThan(0.2);
    }
    // The same mountain every visit.
    expect(wildDebris()).toBe(debris);
  });

  it('collides as what it is: a fallen trunk stops a rider on the snow, and one in the air above it passes over', () => {
    wild(() => {
      const log = debris.find((d) => d.kind === 'log' && dist(d.a, d.b) > 50)!;
      const mid = { x: (log.a.x + log.b.x) / 2, y: (log.a.y + log.b.y) / 2 };
      const n = { x: -(log.b.y - log.a.y) / dist(log.a, log.b), y: (log.b.x - log.a.x) / dist(log.a, log.b) };
      const from = { x: mid.x + n.x * 14, y: mid.y + n.y * 14 };
      const to = { x: mid.x - n.x * 14, y: mid.y - n.y * 14 };
      // Ride straight at it a step at a time, as the riding model moves a rider.
      const cross = (clearance: number) => {
        let pos = { ...from };
        const kinds: string[] = [];
        for (let i = 0; i < 120; i++) {
          const left = dist(pos, to);
          if (left < 1e-6) break;
          const k = Math.min(1, 0.5 / left);
          const out = moveThrough(pos, { x: pos.x + (to.x - pos.x) * k, y: pos.y + (to.y - pos.y) * k }, OBSTACLE.rider, true, clearance);
          pos = out.pos;
          if (out.hit) kinds.push(out.hit.kind);
        }
        return { pos, kinds };
      };
      const ground = cross(0);
      expect(ground.kinds).toContain('log');
      expect(dist(ground.pos, to)).toBeGreaterThan(5);
      const air = cross(log.height + 1);
      expect(air.kinds).not.toContain('log');
      // No oversized boxes: just off the end of the trunk, beyond its thickness, is clear.
      const past = { x: log.b.x + (log.b.x - log.a.x) / dist(log.a, log.b) * (log.r + OBSTACLE.rider + 2), y: log.b.y + (log.b.y - log.a.y) / dist(log.a, log.b) * (log.r + OBSTACLE.rider + 2) };
      const logs = allObstacles().filter((o) => o.log?.id === log.id);
      expect(logs.length).toBeGreaterThan(5);
      expect(Math.max(...logs.map((o) => o.r))).toBeLessThanOrEqual(log.r);
      expect(logs.every((o) => dist(o.pos, past) > o.r + OBSTACLE.rider)).toBe(true);
      // Steering for a point beyond it goes round an end, not into it.
      const aim = wayAround(from, { x: mid.x - n.x * 80, y: mid.y - n.y * 80 });
      expect(Math.min(dist(aim, log.a), dist(aim, log.b))).toBeLessThan(log.r + OBSTACLE.rider + 12);
    });
  });
});

describe('tricks', () => {
  it('a skier and a snowboarder each have their own four, picked by the stick', () => {
    expect(pickTrick('ski', { x: 0, y: 0 }).id).toBe('grab');
    expect(pickTrick('ski', { x: 0, y: 1 }).id).toBe('spread');
    expect(pickTrick('ski', { x: -1, y: 0 })).toEqual({ id: 'spin', dir: -1 });
    expect(pickTrick('ski', { x: 0, y: -1 }).id).toBe('tweak');
    expect(pickTrick('board', { x: 0, y: 0 }).id).toBe('indy');
    expect(pickTrick('board', { x: 0, y: 1 }).id).toBe('method');
    // Each says honestly what the figure shows: a still pose, or a full turn.
    for (const t of Object.values(TRICKS)) expect(t.shows).toMatch(/pose \(still\)|Full turn/);
  });

  it('goes entry, execution, recovery, landing prep; a trick finished in time lands clean, one held into the snow does not', () => {
    const g = TRICKS.grab;
    const grab = startTrick('grab', 1, 2);
    advanceTrick(grab, g.entry / 2);
    expect(grab.phase).toBe('entry');
    expect(trickAtTouchdown(grab, 'ski').penalty).toBe(2);
    advanceTrick(grab, g.entry);
    expect(grab.phase).toBe('execution');
    advanceTrick(grab, g.execution);
    expect(grab.phase).toBe('recovery');
    expect(trickAtTouchdown(grab, 'ski').penalty).toBe(1);
    advanceTrick(grab, g.recovery);
    expect(grab.phase).toBe('prep');
    // Done in the half second a small drop gives.
    expect(g.entry + g.execution + g.recovery).toBeLessThan(0.4);
    expect(trickAtTouchdown(grab, 'ski')).toMatchObject({ penalty: 0, completed: true });
    const spin = startTrick('spin', 1, 3);
    advanceTrick(spin, 0.3);
    const short = trickAtTouchdown(spin, 'ski');
    expect(short.penalty).toBe(2);
    expect(short.completed).toBe(false);
    for (let i = 0; i < 60; i++) advanceTrick(spin, 1 / 60);
    expect(trickAtTouchdown(spin, 'ski')).toMatchObject({ penalty: 0, completed: true });
  });

  it('scores a completed trick on a clean landing; a rough one a third; a fall or a trick not done nothing', () => {
    const done = trickAtTouchdown((() => { const t = startTrick('method', 1, 3); advanceTrick(t, 1); return t; })(), 'board');
    const clean = scoreTrick({ landing: done, quality: 'clean', peak: 5, impact: 20, feature: { drop: 5 }, carves: 3 });
    const rough = scoreTrick({ landing: done, quality: 'rough', peak: 5, impact: 38, feature: { drop: 5 }, carves: 3 });
    expect(clean.points).toBeGreaterThan(TRICKS.method.points);
    expect(rough.points).toBe(Math.round(clean.points / 3));
    expect(scoreTrick({ landing: done, quality: 'fall', peak: 5, impact: 60, feature: null, carves: 0 }).points).toBe(0);
    // Big and out of control scores less than a controlled height.
    expect(scoreTrick({ landing: done, quality: 'clean', peak: 20, impact: 20, feature: null, carves: 0 }).points)
      .toBeLessThan(scoreTrick({ landing: done, quality: 'clean', peak: 6, impact: 20, feature: null, carves: 0 }).points);
  });

  it('A in the air is a trick for the Lead, and the riding model lands it: the trick comes back with the landing', () => {
    const sim = onTheMountain();
    const ride = sim.state.player.ride!;
    expect(sim.canTrickRide()).toBe(false);
    expect(sim.requestRideTrick({ x: 0, y: 0 })).toBe(false);
    ride.speed = 40;
    expect(sim.requestRidePop()).toBe(true);
    let trick = false;
    let landed = false;
    for (let i = 0; i < 60 && !landed; i++) {
      sim.step(1 / 30);
      if (!trick && sim.canTrickRide()) trick = sim.requestRideTrick({ x: 0, y: 0 });
      if (sim.hd.freeride.lastTrick) landed = true;
    }
    expect(trick).toBe(true);
    expect(sim.hd.freeride.lastTrick?.name).toBe('Mute Grab');
    expect(sim.hd.freeride.leadership.tricks).toHaveLength(1);
  });
});

describe('a guest’s call at a jump', () => {
  const base = (): JumpCallInput => ({
    style: RIDER_STYLES[0], feature: WILD_DROPS[0], drop: WILD_DROPS[0].drop, speed: WILD_DROPS[0].minSpeed + 6,
    shown: true, slow: false, landingBusy: false, surface: 'powder', fatigue: 0, tweaked: false, wobble: 0,
  });

  it('is worked out from the state in front of them, and the same state gives the same call every time', () => {
    wild(() => {
      const a = judgeJump(base());
      const b = judgeJump(base());
      expect(a).toEqual(b);
      expect(a.forecast.airtime).toBeGreaterThan(0.1);
      expect(a.forecast.impact).toBeGreaterThanOrEqual(0);
    });
  });

  it('a feature the Lead has not shown, a held-down pace, a busy landing, too little speed or a knock each send them round, with the reason', () => {
    wild(() => {
      expect(judgeJump({ ...base(), shown: false }).reasons).toContain('Waiting for the Lead to show it');
      expect(judgeJump({ ...base(), slow: true }).reasons).toContain('Pace is down: taking the way round');
      expect(judgeJump({ ...base(), landingBusy: true }).reasons).toContain('Landing not clear');
      expect(judgeJump({ ...base(), speed: 10 }).reasons).toContain('Not enough speed to clear it');
      expect(judgeJump({ ...base(), tweaked: true }).reasons).toContain('Still feeling the last landing');
      for (const r of [judgeJump({ ...base(), shown: false }), judgeJump({ ...base(), tweaked: true })]) expect(r.take).toBe(false);
    });
  });

  it('different riders read the same feature differently: limits come from each rider, and tiredness lowers them', () => {
    wild(() => {
      const limits = RIDER_STYLES.map((style) => judgeJump({ ...base(), style }).limit);
      expect(new Set(limits.map((l) => l.toFixed(2))).size).toBe(4);
      expect(judgeJump({ ...base(), fatigue: 1 }).limit).toBeLessThan(judgeJump(base()).limit);
      const big = WILD_DROPS.reduce((a, b) => (a.drop > b.drop ? a : b));
      // The rider whose comfortable drop is smallest turns down the biggest drop on the mountain.
      const careful = RIDER_STYLES.reduce((a, b) => (a.maxDrop < b.maxDrop ? a : b));
      expect(judgeJump({ ...base(), style: careful, feature: big, drop: big.drop }).reasons).toContain('Bigger than they want today');
    });
  });

  it('weather counts: flat light lowers every rider’s limit, and in the worst of it nobody airs what they cannot see', () => {
    wild(() => {
      expect(judgeJump({ ...base(), visibility: 0.5 }).limit).toBeLessThan(judgeJump(base()).limit);
      expect(judgeJump({ ...base(), visibility: 0.2 }).reasons).toContain('Flat light: cannot read the landing');
      expect(judgeJump({ ...base(), visibility: 1 })).toEqual(judgeJump(base()));
    });
    // In cloud a lethal lip is called out further away.
    expect(cliffWarnBand(0.2)).toBeGreaterThan(cliffWarnBand(1));
  });

  it('the forecast flight is the riding model’s: a faster approach carries further', () => {
    wild(() => {
      const d = WILD_DROPS[1];
      expect(dist(d.lip, forecastFlight(d, d.minSpeed + 20).land)).toBeGreaterThan(dist(d.lip, forecastFlight(d, d.minSpeed).land));
    });
  });

  it('four distinct expert riders: every style is different, and each guest has their own', () => {
    const g = heliGuests(HELI_DROP_SEED);
    expect(g.every((x) => x.ability === 'expert')).toBe(true);
    expect(new Set(g.map((x) => x.style.lane)).size).toBe(4);
    expect(new Set(g.map((x) => x.style.reaction)).size).toBe(4);
    expect(new Set(g.map((x) => x.style.weaveLength)).size).toBe(4);
    expect(new Set(g.map((x) => x.style.maxDrop)).size).toBe(4);
  });
});

describe('a fall from a lethal cliff', () => {
  it('the Lead over the lip ends the riding at once, is recorded plainly, and the expedition ends with no bonus and no score', () => {
    const sim = onTheMountain();
    sim.state.player.pos = overCliff('bowl-sidewall', 0.5, 12);
    sim.step(DT);
    const f = sim.hd.freeride.fatal!;
    expect(f).not.toBeNull();
    expect(f.who).toBe('lead');
    expect(f.cliff).toBe('Glacier Bowl sidewall');
    expect(sim.hd.bonus).toBe('unavailable');
    const guestsBefore = sim.hd.guests.map((g) => ({ ...g.pos }));
    stepFor(sim, 3);
    // Nobody rides on after it.
    expect(sim.hd.guests.every((g, i) => dist(g.pos, guestsBefore[i]) < 1)).toBe(true);
    expect(sim.hd.runs.at(-1)?.leadership?.safety).toBe(0);
    expect(sim.hd.runs.at(-1)?.leadership?.style).toBe(0);
    // Nobody takes over: the AI Lead never moves a Lead who has fallen.
    expect(sim.switchCharacter().ok).toBe(false);
    expect(sim.state.control.owner).toBe('lead');
    expect(sim.endExpedition().ok).toBe(true);
    expect(sim.hd.results?.title).toMatch(/EXPEDITION ENDED/);
    expect(sim.hd.results?.outcome).toMatch(/No bonus drop/);
    expect(sim.state.phase).toBe('debrief');
    expect(sim.acceptBonus().ok).toBe(false);
  });

  it('a guest whose own path takes them over the lip ends the tour; nothing random puts them there', () => {
    const sim = onTheMountain();
    const g = sim.hd.guests[2];
    const at = overCliff('bowl-sidewall', 0.5, -3);
    g.pos = at;
    g.mode = 'riding';
    // Carried at speed straight off the edge: more than any rider stops in three metres.
    const ride = newRide(g.kind, at, { x: -1, y: 0 });
    ride.speed = 70;
    (sim as unknown as { riders: { ride: unknown }[] }).riders[2].ride = ride;
    sim.orderGroup('follow');
    stepFor(sim, 1, () => sim.hd.freeride.fatal !== null);
    expect(sim.hd.freeride.fatal?.who).toBe(2);
    expect(sim.hd.bonus).toBe('unavailable');
    expect(sim.endExpedition().ok).toBe(true);
    expect(sim.hd.results?.ended).toMatch(/Mei Okafor/);
  });

  it('no false fatalities near a safe boundary: riding along above a lip, on the safe side, ends nothing', () => {
    const sim = onTheMountain();
    sim.state.player.pos = overCliff('bowl-sidewall', 0.3, -25);
    for (let i = 0; i < 40; i++) {
      sim.setMoveInput({ x: 0, y: 1 });
      sim.step(DT);
      expect(lethalCliffAt(sim.state.player.pos)).toBeNull();
    }
    expect(sim.hd.freeride.fatal).toBeNull();
    expect(sim.hd.freeride.warning ?? sim.hd.freeride.leadership.cliffSeconds).toBeTruthy();
  });

  it('the foot of a face is ordinary snow: reached from below, nothing falls and nothing warns', () => {
    const sim = onTheMountain();
    const c = LETHAL_CLIFFS.find((x) => x.id === 'spine-east-face')!;
    const foot = overCliff(c.id, 0.5, c.depth + 30);
    expect(lethalCliffAt(foot)).toBeNull();
    expect(cliffMargin(foot)).toBeNull();
    sim.state.player.pos = foot;
    for (let i = 0; i < 30; i++) sim.step(DT);
    expect(sim.hd.freeride.fatal).toBeNull();
  });

  it('airing off a lethal lip is going over it: the fall is the same in the air as on the snow', () => {
    const sim = onTheMountain();
    const c = LETHAL_CLIFFS.find((x) => x.id === 'bowl-sidewall')!;
    const ride = sim.state.player.ride!;
    sim.state.player.pos = overCliff(c.id, 0.5, -8);
    ride.pos = { ...sim.state.player.pos };
    expect(sim.hd.freeride.fatal).toBeNull();
    ride.speed = 40;
    expect(sim.requestRidePop()).toBe(true);
    // Popped at speed facing over the edge: the air carries the Lead out past the lip.
    ride.heading = Math.atan2(c.toward.y, c.toward.x);
    let airborne = false;
    stepFor(sim, 3, () => {
      sim.setMoveInput(c.toward);
      airborne ||= !!sim.state.player.ride?.air;
      return sim.hd.freeride.fatal !== null;
    });
    expect(airborne).toBe(true);
    expect(sim.hd.freeride.fatal?.who).toBe('lead');
    expect(sim.hd.freeride.fatal?.cliff).toBe(c.name);
  });

  it('Moxie is never hurt: she stops at a lethal lip', () => {
    const sim = onTheMountain();
    expect(sim.switchCharacter().ok).toBe(true);
    sim.state.moxie.pos = overCliff('bowl-sidewall', 0.5, -6);
    for (let i = 0; i < 60; i++) {
      sim.setMoveInput({ x: -1, y: 0 });
      sim.step(DT);
      expect(lethalCliffAt(sim.state.moxie.pos)).toBeNull();
    }
    expect(sim.hd.freeride.fatal).toBeNull();
  });
});

describe('the AI Lead while the player is Moxie', () => {
  it('carries on down the route at an expert’s pace with the group, never into a lethal cliff, and the Lead is where it rode to', () => {
    const sim = onTheMountain();
    expect(sim.switchCharacter().ok).toBe(true);
    const start = { ...sim.state.player.pos };
    let fastest = 0;
    let jump = 0;
    let last = { ...start };
    for (let t = 0; t < 200; t += DT) {
      if (sim.hd.decision) sim.decide(sim.hd.decision.options[0].id);
      sim.step(DT);
      fastest = Math.max(fastest, sim.state.player.ride?.speed ?? 0);
      jump = Math.max(jump, dist(last, sim.state.player.pos));
      last = { ...sim.state.player.pos };
      expect(lethalCliffAt(sim.state.player.pos)).toBeNull();
    }
    expect(sim.state.player.pos.y - start.y).toBeGreaterThan(600);
    // Quick, as an expert guide rides it, but under control: no faster than its open-snow pace allows.
    expect(fastest).toBeGreaterThan(42);
    expect(fastest).toBeLessThan(60);
    // Ridden, not moved: no step longer than a rider at that pace covers.
    expect(jump).toBeLessThan(6.5);
    // Every guest is still with the group.
    expect(sim.hd.guests.filter((g) => g.mode === 'riding' || g.mode === 'held' || g.mode === 'walking')).toHaveLength(4);
    expect(sim.hd.guests.every((g) => dist(g.pos, sim.state.player.pos) < 700)).toBe(true);
    // It throws no tricks, and never takes the Rim Cliffs, whose landing needs one: that huck is the player's.
    expect(sim.hd.freeride.leadership.tricks).toHaveLength(0);
    expect(sim.hd.freeride.shown.some((id) => id.startsWith('rim-cliffs'))).toBe(false);
    // It pops the powder moguls on its line, and a character is switched on the ground: let any air finish.
    for (let t = 0; t < 2 && sim.state.player.ride?.air; t += DT) sim.step(DT);
    expect(sim.state.player.ride?.air).toBeFalsy();
    const here = { ...sim.state.player.pos };
    expect(sim.switchCharacter().ok).toBe(true);
    expect(sim.state.control.owner).toBe('lead');
    expect(dist(sim.state.player.pos, here)).toBeLessThan(1);
  });

  it('waits for the Lead’s call at a decision point rather than make it', () => {
    const sim = onTheMountain();
    expect(sim.switchCharacter().ok).toBe(true);
    let waited = '';
    for (let t = 0; t < 120 && !waited; t += DT) {
      sim.step(DT);
      if (/waiting at Bowl Rim/.test(sim.hd.aiLead)) waited = sim.hd.aiLead;
    }
    expect(waited).toMatch(/Bowl Rim/);
    expect(sim.hd.decisions.some((d) => d.stop === 'bowl-rim')).toBe(false);
  });
});

describe('expert guests behind a Lead who rides like a player', () => {
  // Cut the corners at speed, pop every takeoff, never stop, never make a call: the group still gets down whole.
  it('ridden straight past Bowl Rim with no call, the group goes one at a time: the loaded slab is not released', () => {
    const sim = onTheMountain('glacier-bowl');
    const out = rideHard(sim);
    expect(sim.hd.decisions.find((d) => d.stop === 'bowl-rim')?.choice).toBe('no call');
    expect(out.incidents).toEqual([]);
    expect(out.tumbles).toBe(0);
    expect(out.down).toBe(true);
  });

  it('through Timber Ghost’s old growth the guests pick their gaps: no trunk hit, no fall and no tree well', () => {
    const sim = onTheMountain('timber-ghost');
    const out = rideHard(sim);
    expect(out.incidents).toEqual([]);
    expect(out.tumbles).toBe(0);
    expect(sim.hd.freeride.leadership.collisions).toBe(0);
    expect(out.down).toBe(true);
  });

  it('down the Black Fang behind a Lead who commits, the guests ride the Lead’s line clean: no wall, no sluff', () => {
    const sim = new HeliDropSim(HELI_DROP_EXPERT_SEED);
    doChecklist(sim);
    flyToRouteBoard(sim, true);
    expect(sim.requestAuthorisation().ok).toBe(true);
    expect(sim.chooseRoute('black-fang').ok).toBe(true);
    waitForDescent(sim);
    const out = rideHard(sim);
    expect(out.incidents).toEqual([]);
    expect(out.tumbles).toBe(0);
    expect(sim.hd.freeride.leadership.collisions).toBe(0);
    expect(out.down).toBe(true);
  });
});

describe('the Black Fang', () => {
  it('opens wide at the top, pinches, and runs an S down to the apron; the guide line keeps to its centre', () => {
    expect(fangHalf(FANG.top)).toBeGreaterThanOrEqual(78);
    expect(fangHalf(FANG.pinch)).toBeLessThan(fangHalf(FANG.top) / 2);
    const xs = Array.from({ length: 40 }, (_, i) => fangCentre(FANG.gate + ((FANG.bottom - FANG.gate) * i) / 39));
    // Out one way and back the other, by most of the S's swing either side of its run.
    expect(Math.max(...xs) - fangCentre(FANG.gate)).toBeGreaterThan(60);
    expect(fangCentre(FANG.gate) - Math.min(...xs)).toBeGreaterThan(100);
    const line = WILD_ROUTES['black-fang'].line.filter((p) => p.y > FANG.gate && p.y < FANG.bottom);
    expect(line.length).toBeGreaterThan(8);
    for (const p of line) expect(inCouloir(p)).toBe(true);
    // The apron's regroup is out of the narrows: nobody waits under the line of fire.
    const apron = WILD_ROUTES['black-fang'].stops.find((x) => x.id === 'fang-apron')!;
    expect(inCouloir(apron.pos)).toBe(false);
  });
});

describe('one at a time', () => {
  it('a guest gathered in behind the Lead counts as at the stop for the rider behind them, so the group always closes up', () => {
    const sim = onTheMountain();
    const bench = WILD_ROUTES['glacier-bowl'].stops.find((s) => s.id === 'bowl-floor')!;
    // Down to the bench one at a time, the Lead stopping just inside the stop, so the gather slots behind the Lead
    // are beyond the stop's own radius: the regroup counts them as here, and so must the order they go in.
    rideDown(sim, { choose: () => 'one-at-a-time', onStep: () => sim.hd.stopIndex === 1 && dist(sim.state.player.pos, bench.pos) < 88 });
    expect(sim.hd.spacing).toBe('one-at-a-time');
    sim.setMoveInput({ x: 0, y: 0 });
    sim.setBrake(true);
    stepFor(sim, 3);
    expect(dist(sim.state.player.pos, bench.pos)).toBeLessThan(90);
    expect(stepFor(sim, 240, () => !!sim.hd.regroup?.gathered)).toBe(true);
    expect(sim.hd.regroup?.here).toBe(4);
  });
});

describe('leadership', () => {
  it('safety outweighs speed and style, and a run with an incident earns no style', () => {
    const clean = newLeadership();
    clean.tricks.push({ name: 'Mute Grab', feature: null, landing: 'clean', points: 600, peak: 4 });
    const run = { seconds: 600, guestsStarted: 4, guestsDown: 4, incidents: 0, regroups: 4, regroupsMissed: 0, fatal: false };
    const good = scoreLeadership(clean, run);
    const risky = newLeadership();
    risky.tricks.push({ name: 'Mute Grab', feature: null, landing: 'clean', points: 800, peak: 4 });
    risky.cliffSeconds = 30;
    risky.closestLip = 10;
    const bad = scoreLeadership(risky, run);
    expect(good.total).toBeGreaterThan(bad.total);
    expect(scoreLeadership(clean, { ...run, incidents: 1 }).style).toBe(0);
    expect(scoreLeadership(clean, { ...run, fatal: true }).safety).toBe(0);
  });
});
