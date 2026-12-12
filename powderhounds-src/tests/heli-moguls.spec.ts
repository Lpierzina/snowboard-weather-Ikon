// The Wild Mountain's ice, its powder moguls, and Moxie's leaps and dives, as the playtest asked for them: the bottom
// of the couloir icy, fast and hard to turn on until the powder slows everyone again; small natural moguls anyone can
// pop with A and throw a trick off, the guests on their own; Moxie off them too, followed or played, and diving into
// the powder to come up a metre or so on, in stride with the group. All of it through the riding rules, nothing scripted.
import { describe, expect, it } from 'vitest';
import { DOG_MOVES, diveClear, leapClear, startDive, stepMove } from '../src/sim/dog-moves';
import { add, closestPointOnPolyline, dist, normalize, pointAlong, scale, sub, type Vec } from '../src/sim/geometry';
import { GROUP, HeliDropSim } from '../src/sim/heli-drop';
import { withRegion } from '../src/sim/region';
import { SNOW, SnowField, type Surface } from '../src/sim/snow';
import { HELI_DROP_SEED } from '../src/sim/scenario';
import { cliffMargin, lethalCliffAt } from '../src/sim/wild-hazards';
import { FANG, FANG_ICE, MOGUL, WILD_MOGULS, WILD_ROUTES, WILD_ROUTE_IDS, WILD_TERRAIN, fangCentre, inCouloir, onCouloirIce, wildElevation, type WildRouteId } from '../src/sim/wild-mountain';
import { doChecklist, flyToRouteBoard, waitForDescent } from './heli-drive';

const STEP = 1 / 60;

function onTheMountain(route: WildRouteId = 'glacier-bowl'): HeliDropSim {
  const sim = new HeliDropSim(HELI_DROP_SEED);
  doChecklist(sim);
  flyToRouteBoard(sim, false);
  expect(sim.chooseRoute(route).ok).toBe(true);
  waitForDescent(sim);
  return sim;
}

interface Inside {
  riders: { ride: { air: { feature: string | null; height: number } | null; tumbles: number } | null }[];
  emit(e: { kind: string; cue?: string }): void;
}
const inside = (sim: HeliDropSim): Inside => sim as unknown as Inside;

/** Every moxie-motion cue the rules send, counted. */
function countDogCues(sim: HeliDropSim): Record<string, number> {
  const seen: Record<string, number> = {};
  const own = inside(sim);
  const emit = own.emit.bind(sim);
  own.emit = (e) => {
    if (e.kind === 'moxie-motion' && e.cue) seen[e.cue] = (seen[e.cue] ?? 0) + 1;
    emit(e);
  };
  return seen;
}

/** The Lead down a line as a player rides it: on the stick, braking above `cap`. */
function rideLine(sim: HeliDropSim, line: readonly Vec[], seconds: number, cap: number, each?: () => void): void {
  const s = sim.state;
  for (let t = 0; t < seconds && sim.hd.stage === 'descent'; t += STEP) {
    if (sim.hd.decision) sim.decide(sim.hd.decision.options[0].id);
    const at = closestPointOnPolyline(s.player.pos, line).along;
    sim.setMoveInput(normalize(sub(pointAlong(line, at + 150), s.player.pos)));
    sim.setBrake((s.player.ride?.speed ?? 0) > cap);
    sim.step(STEP);
    each?.();
  }
  sim.setMoveInput({ x: 0, y: 0 });
  sim.setBrake(false);
}

const mean = (a: number[]): number => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);

describe('ice at the foot of the Black Fang', () => {
  it('is the bottom of the couloir and a tongue onto the apron, and nowhere above or beside it', () => {
    const surface = (x: number, y: number): Surface => WILD_TERRAIN.baseSurface({ x, y }, 10);
    for (const y of [FANG_ICE.from + 20, 2600, 2800, FANG.bottom - 10]) expect(surface(fangCentre(y), y)).toBe('icy');
    expect(surface(fangCentre(FANG.bottom + 60), FANG.bottom + 60)).toBe('icy');
    // Above it the couloir is snow, below the tongue the apron is powder again, and beside the couloir there is none.
    expect(surface(fangCentre(2200), 2200)).not.toBe('icy');
    expect(surface(fangCentre(FANG.bottom + FANG_ICE.runout + 40), FANG.bottom + FANG_ICE.runout + 40)).not.toBe('icy');
    expect(surface(fangCentre(2700) + 200, 2700)).not.toBe('icy');
    for (let y = FANG_ICE.from; y <= FANG.bottom; y += 50) expect(onCouloirIce({ x: fangCentre(y), y })).toBe(true);
  });

  it('runs faster than any snow, drags least and holds an edge worst; and riding it never turns it to tracked snow', () => {
    const others = (Object.keys(SNOW) as Surface[]).filter((k) => k !== 'icy');
    for (const k of others) {
      expect(SNOW.icy.glide).toBeGreaterThan(SNOW[k].glide);
      expect(SNOW.icy.drag).toBeLessThan(SNOW[k].drag);
      expect(SNOW.icy.grip).toBeLessThan(SNOW[k].grip);
    }
    withRegion(WILD_TERRAIN, () => {
      const snow = new SnowField({ windKmh: 10, zones: {} as never });
      const p = { x: fangCentre(2700), y: 2700 };
      for (let i = 0; i < 20; i++) snow.ride({ x: p.x, y: p.y - 20 }, p);
      expect(snow.surfaceAt(p)).toBe('icy');
    });
  });

  it('the guests pick up speed on it that their couloir pace never lets them have, and the apron powder slows them again', () => {
    const sim = onTheMountain();
    const speeds = { narrows: [] as number[], ice: [] as number[], apron: [] as number[] };
    rideLine(sim, WILD_ROUTES['black-fang'].line, 200, 60, () => {
      for (const g of sim.hd.guests) {
        if (g.mode !== 'riding') continue;
        if (g.pos.y > 2000 && g.pos.y < FANG_ICE.from && inCouloir(g.pos)) speeds.narrows.push(g.speed);
        else if (onCouloirIce(g.pos)) speeds.ice.push(g.speed);
        else if (g.pos.y > FANG.bottom + FANG_ICE.runout + 200 && g.pos.y < FANG.apron) speeds.apron.push(g.speed);
      }
    });
    expect(sim.hd.incidents).toEqual([]);
    expect(sim.hd.freeride.leadership.collisions).toBe(0);
    expect(speeds.ice.length).toBeGreaterThan(60);
    // Their couloir pace holds them to it in the narrows; on the ice it does not.
    expect(Math.max(...speeds.narrows)).toBeLessThanOrEqual(GROUP.couloirSpeed + 10 + 3);
    expect(mean(speeds.ice)).toBeGreaterThan(mean(speeds.narrows) + 15);
    expect(mean(speeds.apron)).toBeLessThan(mean(speeds.ice));
  });
});

describe('the powder moguls', () => {
  it('are fields of them along every route, on open snow, clear of the couloir, its ice, the cliffs, the lips and the stops', () => {
    for (const id of WILD_ROUTE_IDS) expect(WILD_MOGULS.filter((m) => m.id.startsWith(`mogul-${id}-`)).length).toBeGreaterThan(10);
    const big = WILD_TERRAIN.features.filter((f) => !f.mogul);
    const stops = WILD_ROUTE_IDS.flatMap((id) => WILD_ROUTES[id].stops.map((s) => s.pos));
    for (const m of WILD_MOGULS) {
      expect(m.mogul).toBe(true);
      expect(m.dog).toBe(true);
      expect(WILD_TERRAIN.features).toContain(m);
      expect(WILD_TERRAIN.openSnow(m.lip, 30)).toBe(true);
      expect(inCouloir(m.lip) || onCouloirIce(m.lip)).toBe(false);
      expect(lethalCliffAt(m.lip)).toBeNull();
      expect(cliffMargin(m.lip)?.gap ?? Infinity).toBeGreaterThan(MOGUL.fromCliff);
      for (const f of big) expect(dist(m.lip, f.lip)).toBeGreaterThan(MOGUL.fromFeature);
      for (const s of stops) expect(dist(m.lip, s)).toBeGreaterThan(MOGUL.fromStop);
      // A real hump in the snow the riding rules launch from, not a marker.
      expect(WILD_TERRAIN.terrainHeight(m.lip.x, m.lip.y) - wildElevation(m.lip.x, m.lip.y)).toBeGreaterThan(m.rise * 0.8);
    }
  });

  it('A at one pops the Lead off its lip, higher than rolling over it', () => {
    const peak = (pressA: boolean): { feature: string | null; peak: number } => {
      const sim = onTheMountain();
      const s = sim.state;
      const m = WILD_MOGULS.find((x) => x.id.startsWith('mogul-glacier-bowl-'))!;
      const start = add(m.lip, scale(m.forward, -70));
      s.player.pos = { ...start };
      const ride = s.player.ride!;
      ride.pos = { ...start };
      ride.heading = Math.atan2(m.forward.y, m.forward.x);
      ride.speed = 45;
      let best = { feature: null as string | null, peak: 0 };
      for (let t = 0; t < 3; t += STEP) {
        sim.setMoveInput(m.forward);
        if (pressA && sim.takeoffAhead() === m.name) sim.requestRideA();
        sim.step(STEP);
        const air = s.player.ride?.air;
        if (air?.feature === m.id) best = { feature: air.feature, peak: Math.max(best.peak, air.height) };
      }
      return best;
    };
    const rolled = peak(false);
    const popped = peak(true);
    expect(popped.feature).toMatch(/^mogul-/);
    expect(popped.peak).toBeGreaterThan(rolled.peak + 0.5);
  });

  it('the guests pop them on their own, with no Lead showing one, land them, and throw a grab when there is time', () => {
    const sim = onTheMountain();
    const own = inside(sim);
    const launches = new Set<string>();
    let drawn = 0;
    let grabs = 0;
    rideLine(sim, WILD_ROUTES['glacier-bowl'].line, 200, 60, () => {
      own.riders.forEach((r, i) => {
        const f = r.ride?.air?.feature;
        if (f?.startsWith('mogul-')) launches.add(`${i}:${f}`);
        if ((r.ride as { trick?: unknown } | null)?.trick) grabs++;
      });
      if (sim.state.guests.some((g) => (g.air?.height ?? 0) > 1)) drawn++;
    });
    expect(sim.hd.freeride.shown.some((id) => id.startsWith('mogul-'))).toBe(false);
    expect(launches.size).toBeGreaterThanOrEqual(5);
    expect(grabs).toBeGreaterThan(0);
    // Down in one piece, and the moguls are nobody's call on the leadership record.
    expect(own.riders.reduce((n, r) => n + (r.ride?.tumbles ?? 0), 0)).toBe(0);
    expect(sim.hd.incidents).toEqual([]);
    expect(sim.hd.freeride.leadership.calls.some((c) => c.feature === 'Powder mogul')).toBe(false);
    // The views are told: guests in the air are published in the air.
    expect(drawn).toBeGreaterThan(0);
  });
});

describe('Moxie off her feet', () => {
  it('a dive: up, nose first under the snow for a metre or so, and out again onto her feet', () => {
    const dive = startDive();
    const phases: string[] = [];
    let deepest = 0;
    let under = 0;
    let t = 0;
    let surfaced = false;
    let pos = { x: 0, y: 0 };
    for (; t < 3; t += STEP) {
      const moved = 90 * STEP;
      pos = { x: pos.x, y: pos.y + moved };
      const step = stepMove(dive, pos, moved, STEP);
      if (phases[phases.length - 1] !== dive.phase) phases.push(dive.phase);
      deepest = Math.min(deepest, dive.height);
      if (dive.phase === 'under') under += moved;
      surfaced ||= !!step.surfaced;
      if (step.done) break;
    }
    expect(phases).toEqual(['in', 'under', 'out']);
    expect(deepest).toBe(-DOG_MOVES.dive.depth);
    expect(under).toBeGreaterThanOrEqual(DOG_MOVES.dive.under);
    expect(surfaced).toBe(true);
    expect(t).toBeLessThan(DOG_MOVES.dive.limit);
  });

  it('only into soft snow, at a run, with nothing in the way', () => {
    const open = () => true;
    const at = { x: 0, y: 0 };
    const down = { x: 0, y: 1 };
    for (const s of ['groomed', 'wind-packed', 'tracked', 'icy'] as Surface[]) expect(diveClear(at, down, 90, () => s, open, 3.5)).toBe(false);
    expect(diveClear(at, down, DOG_MOVES.dive.minSpeed - 5, () => 'powder', open, 3.5)).toBe(false);
    expect(diveClear(at, down, 90, () => 'powder', () => false, 3.5)).toBe(false);
  });

  it('following the group down, she leaps moguls and dives into the powder, and comes up in stride with the group', () => {
    const sim = onTheMountain();
    const cues = countDogCues(sim);
    const s = sim.state;
    const jumpsBefore = s.control.moxie.featureJumps;
    let deepest = 0;
    let highest = 0;
    let farthest = 0;
    rideLine(sim, WILD_ROUTES['glacier-bowl'].line, 200, 60, () => {
      const h = s.moxie.height ?? 0;
      deepest = Math.min(deepest, h);
      highest = Math.max(highest, h);
      const group = sim.hd.guests.filter((g) => g.mode === 'riding' || g.mode === 'held');
      if (group.length) farthest = Math.max(farthest, Math.min(...group.map((g) => dist(g.pos, s.moxie.pos))));
    });
    expect(cues.dive ?? 0).toBeGreaterThan(5);
    expect(cues.surface ?? 0).toBeGreaterThan(5);
    expect(deepest).toBeLessThan(-10);
    expect(s.control.moxie.featureJumps - jumpsBefore).toBeGreaterThan(0);
    expect(highest).toBeGreaterThan(2);
    // Never left behind by her own dives: always near one of the group.
    expect(farthest).toBeLessThan(260);
    expect(s.moxie.height ?? 0).toBe(0);
  });

  it('played on the descent, A at a sprint through powder is a dive; without the sprint it is her hop', () => {
    const run = (sprint: boolean): { deepest: number; highest: number; cues: Record<string, number> } => {
      const sim = onTheMountain();
      expect(sim.switchCharacter().ok).toBe(true);
      const s = sim.state;
      const cues = countDogCues(sim);
      // Down the open bowl, in its powder, at a run.
      const line = WILD_ROUTES['glacier-bowl'].line;
      const from = pointAlong(line, 1300);
      const way = normalize(sub(pointAlong(line, 1400), from));
      s.moxie.pos = { ...from };
      s.control.moxie.heading = Math.atan2(way.y, way.x);
      s.control.moxie.velocity = scale(way, 110);
      let deepest = 0;
      let highest = 0;
      let pressed = false;
      for (let t = 0; t < 3; t += STEP) {
        const soft = withRegion(WILD_TERRAIN, () => sim.snow.surfaceAt(s.moxie.pos));
        const ready = !pressed && t > 0.2 && (soft === 'powder' || soft === 'deep');
        sim.setDogInput({ ...way, sprint, jump: ready });
        if (ready) pressed = true;
        sim.step(STEP);
        deepest = Math.min(deepest, s.moxie.height ?? 0);
        highest = Math.max(highest, s.moxie.height ?? 0, s.control.moxie.jumpHeight);
      }
      expect(pressed).toBe(true);
      return { deepest, highest, cues };
    };
    // The other order is the same dive: a running hop, and the sprint pulled once she is in the air.
    const late = ((): { deepest: number; cues: Record<string, number> } => {
      const sim = onTheMountain();
      expect(sim.switchCharacter().ok).toBe(true);
      const s = sim.state;
      const cues = countDogCues(sim);
      const line = WILD_ROUTES['glacier-bowl'].line;
      const from = pointAlong(line, 1300);
      const way = normalize(sub(pointAlong(line, 1400), from));
      s.moxie.pos = { ...from };
      s.control.moxie.heading = Math.atan2(way.y, way.x);
      s.control.moxie.velocity = scale(way, 110);
      let deepest = 0;
      let hopped = false;
      for (let t = 0; t < 3; t += STEP) {
        const up = s.control.moxie.jumpHeight > 0;
        sim.setDogInput({ ...way, sprint: hopped && up, jump: !hopped && t > 0.2 });
        if (t > 0.2) hopped = true;
        sim.step(STEP);
        deepest = Math.min(deepest, s.moxie.height ?? 0);
      }
      return { deepest, cues };
    })();
    expect(late.deepest).toBeLessThan(-10);
    expect(late.cues.dive).toBe(1);
    expect(late.cues.surface).toBe(1);
    const dive = run(true);
    expect(dive.deepest).toBeLessThan(-10);
    expect(dive.cues.dive).toBe(1);
    expect(dive.cues.surface).toBe(1);
    const hop = run(false);
    expect(hop.deepest).toBe(0);
    expect(hop.highest).toBeGreaterThan(1);
  });

  it('played on the descent, run through a mogul at speed she leaps it', () => {
    const sim = onTheMountain();
    expect(sim.switchCharacter().ok).toBe(true);
    const s = sim.state;
    const m = WILD_MOGULS.find((x) => x.id.startsWith('mogul-glacier-bowl-'))!;
    s.moxie.pos = add(m.lip, scale(m.forward, -90));
    s.control.moxie.heading = Math.atan2(m.forward.y, m.forward.x);
    s.control.moxie.velocity = scale(m.forward, 100);
    const before = s.control.moxie.featureJumps;
    let highest = 0;
    for (let t = 0; t < 3; t += STEP) {
      sim.setDogInput({ ...m.forward });
      sim.step(STEP);
      highest = Math.max(highest, s.moxie.height ?? 0);
    }
    expect(s.control.moxie.featureJumps).toBeGreaterThan(before);
    expect(highest).toBeGreaterThan(1);
  });

  it('a mogul’s own lee is no edge to her: she can leap most of them at a lope, and none toward a lethal cliff', () => withRegion(WILD_TERRAIN, () => {
    let clear = 0;
    for (const m of WILD_MOGULS) {
      const from = add(m.lip, scale(m.forward, -3));
      const leap = leapClear(from, m.forward, 120, () => true, 6, m);
      if (!leap) continue;
      clear++;
      for (let d = 0; d <= 120 * DOG_MOVES.leap.mogulLook; d += 6) expect(lethalCliffAt(add(from, scale(m.forward, d)))).toBeNull();
    }
    expect(clear / WILD_MOGULS.length).toBeGreaterThan(0.7);
  }));
});
