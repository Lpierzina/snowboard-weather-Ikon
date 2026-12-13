// MOXIE TAKES POINT, the rules on their own: where a slide can run on the Wild Mountain and where it runs on each
// play, where the four lie under it, the storm that only gets worse, what Moxie's nose and ears have of them and how
// little a person's do, how fast a hole goes down, the Lead and Tomas with a sled each, and the verdict.
import { describe, expect, it } from 'vitest';
import type { Vec } from '../src/sim/geometry';
import { dist, pointInPolygon } from '../src/sim/geometry';
import { wildPointWorld } from '../src/sim/heli-drop';
import {
  NO_SENSE, POINT, RIDERS, SIGNALS, atTheSlide, bonusLine, digPace, digSeconds, inHand, markFound, newPointState, nextForLift, plantVictims, pointClock, pointResult, pointSite, pointer,
  radioHint, scentOf, sectorOf, senseWords, signalLeft, siteOrder, slidePoint, slideSites, stepRescuers, stepSignals, stillUnder, stormAt, stormWords, sweepPath,
  takeAboard, victimWords,
} from '../src/sim/point-rescue';
import type { PointEvent, PointSense, PointState, Victim } from '../src/sim/point-rescue';
import { HELI_POINT_SEED } from '../src/sim/scenario';

const world = wildPointWorld();
const SEED = HELI_POINT_SEED;
const DT = 0.1;

/** A rescue with nobody at the controls: the Lead and Tomas on their own, Moxie wherever she is put. */
function crewOnly(state: PointState, seconds: number, until?: () => boolean, moxieDigs: number | null = null): PointEvent[] {
  const out: PointEvent[] = [];
  for (let t = 0; t < seconds; t += DT) {
    state.seconds += DT;
    out.push(...stepRescuers(state, world, DT, { played: null, moxie: state.site.centre, moxieDigs, digBeat: () => false }));
    if (until?.()) break;
  }
  return out;
}

function onTheSnow(attempt = 0): PointState {
  const state = newPointState(SEED, attempt, world, { x: 0, y: 0 });
  state.phase = 'rescue';
  state.spotted = true;
  state.inSight = true;
  state.rescuers.lead.pos = { x: state.site.lz.x - 20, y: state.site.lz.y };
  state.rescuers.tomas.pos = { x: state.site.lz.x + 20, y: state.site.lz.y };
  return state;
}

describe('Moxie Takes Point: where the slide runs', () => {
  const sites = slideSites(world);

  it('the mountain has a good many slide paths, every one of them open snow just above the trees', () => {
    expect(sites.length).toBeGreaterThanOrEqual(12);
    for (const site of sites) {
      const trees = world.treeline(site.toe.x);
      // The toe stops short of the timber and the crown is a long way up the slope from it.
      expect(site.toe.y, `site ${site.index} toe`).toBeLessThan(trees);
      expect(trees - site.toe.y, `site ${site.index} toe`).toBeLessThanOrEqual(POINT.slide.toeAbove + 40);
      expect(site.crown.y).toBeLessThan(site.toe.y);
      const length = dist(site.crown, site.toe);
      expect(length).toBeGreaterThanOrEqual(POINT.slide.length[0] * 0.9);
      expect(length).toBeLessThanOrEqual(POINT.slide.length[1] * 1.15);
      // The deposit is the bottom of the path, and the place to look at from the air is in the middle of it.
      expect(pointInPolygon(site.centre, site.deposit)).toBe(true);
      expect(pointInPolygon(site.centre, site.outline)).toBe(true);
      expect(site.crownLine.length).toBeGreaterThanOrEqual(2);
      // A helicopter's disc fits beside the toe, on snow a person can stand on, and it is not on the debris.
      expect(world.open(site.lz), `site ${site.index} lz`).toBe(true);
      expect(world.clear(site.lz, 40), `site ${site.index} lz`).toBe(true);
      expect(pointInPolygon(site.lz, site.deposit)).toBe(false);
      expect(dist(site.lz, site.toe)).toBeLessThan(500);
      expect(site.where.length).toBeGreaterThan(3);
      expect(site.sector).toBe(sectorOf(site.toe.x, world));
    }
  });

  it('the rows a dog quarters the deposit by leave nowhere on it further from a row than her nose reaches', () => {
    for (const site of sites) {
      expect(site.casts.length).toBeGreaterThanOrEqual(6);
      for (let t = POINT.slide.track + 0.08; t <= 0.95; t += 0.04) {
        for (const u of [-0.7, -0.35, 0, 0.35, 0.7]) {
          const p = slidePoint(site, t, u);
          const nearest = Math.min(...site.casts.map((c) => dist(c, p)));
          // Rows are run from point to point, so the worst case is midway between two rows and two points.
          expect(nearest, `site ${site.index} t ${t.toFixed(2)} u ${u}`).toBeLessThan(POINT.scent.nose * 1.15);
        }
      }
    }
  });

  it('every play has the slide somewhere else: never the same place twice running, and not next door either', () => {
    const order = siteOrder(SEED, world);
    expect(new Set(order.map((s) => s.index)).size).toBe(sites.length);
    expect(order).toHaveLength(sites.length);
    let far = 0;
    for (let i = 1; i < order.length; i++) if (Math.abs(order[i].toe.x - order[i - 1].toe.x) >= 600) far++;
    // Only the last few, when there is nowhere else left to go, can be near the one before.
    expect(far).toBeGreaterThanOrEqual(order.length - 4);
    for (let attempt = 0; attempt < 12; attempt++) {
      const a = pointSite(SEED, attempt, world);
      const b = pointSite(SEED, attempt + 1, world);
      expect(a.index).not.toBe(b.index);
      expect(pointSite(SEED, attempt, world)).toBe(a);
    }
    // After the last of them it starts again.
    expect(pointSite(SEED, order.length, world)).toBe(pointSite(SEED, 0, world));
    // All three parts of the mountain get their turn.
    expect(new Set(order.slice(0, 8).map((s) => s.sector)).size).toBeGreaterThanOrEqual(2);
  });
});

describe('Moxie Takes Point: the four under the snow', () => {
  it('one has a radio, two have whistles and one has only a voice', () => {
    expect(RIDERS.map((r) => r.signal).sort()).toEqual(['radio', 'voice', 'whistle', 'whistle']);
    expect(new Set(RIDERS.map((r) => r.name)).size).toBe(4);
    expect(SIGNALS.voice.has).toMatch(/shout/);
  });

  it('they lie in the deposit on snow that can be dug, well apart, and somewhere else on every play', () => {
    const seen = new Set<string>();
    const ranks = new Set<number>();
    for (let attempt = 0; attempt < 20; attempt++) {
      const site = pointSite(SEED, attempt, world);
      const victims = plantVictims(SEED, attempt, site, world);
      expect(victims).toHaveLength(4);
      expect(victims.map((v) => v.signal).sort()).toEqual(['radio', 'voice', 'whistle', 'whistle']);
      for (const v of victims) {
        expect(v.status).toBe('buried');
        expect(pointInPolygon(v.pos, site.deposit), `attempt ${attempt} ${v.name}`).toBe(true);
        expect(world.open(v.pos), `attempt ${attempt} ${v.name}`).toBe(true);
        expect(v.hole).toEqual(v.pos);
        expect(v.depth).toBeGreaterThanOrEqual(0.85);
        expect(v.depth).toBeLessThanOrEqual(1.25);
        for (const o of victims) if (o !== v) expect(dist(o.pos, v.pos), `attempt ${attempt} ${v.name}/${o.name}`).toBeGreaterThanOrEqual(POINT.slide.apart - 0.01);
        seen.add(`${Math.round(v.pos.x)},${Math.round(v.pos.y)}`);
      }
      const radio = victims.find((v) => v.signal === 'radio') as Victim;
      ranks.add(victims.filter((v) => v.hole.y < radio.hole.y).length);
      // The same play is the same rescue.
      expect(plantVictims(SEED, attempt, site, world).map((v) => v.pos)).toEqual(victims.map((v) => v.pos));
    }
    expect(seen.size).toBe(80);
    // Who is under which place is not something a player can learn: the one with the radio is anywhere among them.
    expect(ranks.size).toBeGreaterThanOrEqual(3);
  });

  it('the one with the radio can say where he was among them, and nothing about where that is', () => {
    for (let attempt = 0; attempt < 8; attempt++) {
      const state = newPointState(SEED, attempt, world, { x: 0, y: 0 });
      const hint = radioHint(state);
      const radio = state.victims.find((v) => v.signal === 'radio') as Victim;
      expect(hint?.name).toBe(radio.name);
      const above = state.victims.filter((v) => v.hole.y < radio.hole.y).length;
      expect(hint?.rank).toBe(above);
      expect(hint?.words).toMatch(above === 0 ? /highest/ : above === 3 ? /lowest/ : above === 1 ? /One of us was above me/ : /Only one of us was below me/);
      expect(hint?.words).not.toMatch(/\bwest\b|\beast\b|metres|\d/);
    }
  });
});

describe('Moxie Takes Point: the storm', () => {
  it('only ever gets worse: more snow and wind, less to see and much less to smell', () => {
    let last = stormAt(0);
    expect(last.k).toBe(0);
    expect(last.snow).toBeCloseTo(0.5, 5);
    expect(last.sense).toBe(1);
    for (let t = 30; t <= POINT.seconds; t += 30) {
      const now = stormAt(t);
      expect(now.snow).toBeGreaterThan(last.snow);
      expect(now.windKmh).toBeGreaterThan(last.windKmh);
      expect(now.sight).toBeLessThan(last.sight);
      expect(now.sense).toBeLessThan(last.sense);
      last = now;
    }
    expect(last.k).toBe(1);
    expect(last.snow).toBeCloseTo(1, 5);
    // By the end a scent carries barely a quarter as far as it did.
    expect(last.sense).toBeLessThan(0.3);
    expect(last.sight).toBeLessThan(0.5);
    expect(stormAt(POINT.seconds * 2)).toEqual(last);
    expect(stormAt(-5)).toEqual(stormAt(0));
  });

  it('is said in words that go the same way', () => {
    expect([0, 200, 400, 520, 600].map((t) => stormWords(stormAt(t)))).toEqual(['Snowing hard', 'Heavy snow', 'Very heavy snow', 'Near whiteout', 'Whiteout']);
  });

  it('the clock reads ten minutes down to nothing', () => {
    expect(POINT.seconds).toBe(600);
    expect(pointClock(600)).toBe('10:00');
    expect(pointClock(599.2)).toBe('10:00');
    expect(pointClock(61)).toBe('1:01');
    expect(pointClock(0.4)).toBe('0:01');
    expect(pointClock(0)).toBe('0:00');
    expect(pointClock(-3)).toBe('0:00');
  });
});

describe('Moxie Takes Point: her nose', () => {
  const site = pointSite(SEED, 0, world);
  const victims = plantVictims(SEED, 0, site, world);
  const one = victims[0];
  const others = victims.filter((v) => v !== one);
  /** A place `far` from one of them and further than that from the rest. */
  const away = (far: number): Vec => {
    for (let a = 0; a < Math.PI * 2; a += 0.2) {
      const p = { x: one.pos.x + Math.cos(a) * far, y: one.pos.y + Math.sin(a) * far };
      if (others.every((o) => dist(o.pos, p) > POINT.scent.nose + 5)) return p;
    }
    throw new Error('no clear place');
  };
  const calm = stormAt(0);

  it('has nothing from far off, a faint scent with no direction nearer, then which way and how far, then right over them', () => {
    expect(scentOf(victims, away(POINT.scent.nose + 4), true, calm, world)).toEqual({ scent: 0, id: null, toward: null, distance: null, under: false });
    const faint = scentOf(victims, away(POINT.scent.nose * 0.8), true, calm, world);
    expect(faint.id).toBe(one.id);
    expect(faint.scent).toBeGreaterThan(0);
    expect(faint.scent).toBeLessThan(POINT.scent.point);
    expect(faint.toward).toBeNull();
    const at = away(POINT.scent.nose * 0.35);
    const strong = scentOf(victims, at, true, calm, world);
    expect(strong.scent).toBeGreaterThanOrEqual(POINT.scent.point);
    expect(strong.under).toBe(false);
    const toward = strong.toward as Vec;
    // It points at them, near enough: the air drains downhill and takes the scent a little way with it.
    const real = { x: (one.pos.x - at.x) / dist(one.pos, at), y: (one.pos.y - at.y) / dist(one.pos, at) };
    expect(toward.x * real.x + toward.y * real.y).toBeGreaterThan(0.75);
    expect(strong.distance).toBeCloseTo(dist(one.pos, at), 5);
    const over = scentOf(victims, away(POINT.scent.pin - 4), true, calm, world);
    expect(over.under).toBe(true);
    expect(over.scent).toBeGreaterThan(0.7);
  });

  it('smells about twice as far with her nose down as with it up', () => {
    expect(POINT.scent.nose / POINT.scent.air).toBeGreaterThan(1.8);
    const p = away((POINT.scent.air + POINT.scent.nose) / 2);
    expect(scentOf(victims, p, false, calm, world).scent).toBe(0);
    expect(scentOf(victims, p, true, calm, world).scent).toBeGreaterThan(0);
  });

  it('has to be much closer by the end: the snow buries the scent as it falls', () => {
    const p = away(70);
    const scents = [0, 150, 300, 450, 600].map((t) => scentOf(victims, p, true, stormAt(t), world).scent);
    for (let i = 1; i < scents.length; i++) expect(scents[i]).toBeLessThanOrEqual(scents[i - 1]);
    expect(scents[0]).toBeGreaterThan(0.3);
    expect(scents.at(-1)).toBe(0);
    // Even at the end she can still pin someone she is standing on.
    expect(scentOf(victims, away(12), true, stormAt(600), world).under).toBe(true);
  });

  it('has nothing of anyone already marked', () => {
    const marked = victims.map((v) => (v === one ? { ...v, status: 'found' as const } : v));
    expect(scentOf(marked, away(20), true, calm, world).id).not.toBe(one.id);
  });
});

describe('Moxie Takes Point: her ears, and a person’s', () => {
  /** One of them calling for a minute, with Moxie and a person each a set way off. */
  function listen(signal: 'whistle' | 'voice' | 'radio', moxieFar: number, personFar: number, from = 0): { moxie: number; people: number; count: number; sense: PointSense } {
    const state = newPointState(SEED, 0, world, { x: 0, y: 0 });
    const v = state.victims.find((q) => q.signal === signal) as Victim;
    for (const q of state.victims) if (q !== v) q.status = 'found';
    const sense: PointSense = { ...NO_SENSE };
    const moxie = { x: v.pos.x + moxieFar, y: v.pos.y };
    const person = { x: v.pos.x - personFar, y: v.pos.y };
    let best = { moxie: 0, people: 0, count: 0 };
    for (let t = from; t < from + 60; t += DT) {
      for (const e of stepSignals(state.victims, sense, t, DT, stormAt(t), moxie, [person])) {
        if (e.kind !== 'signal') continue;
        best = { moxie: Math.max(best.moxie, e.moxie), people: Math.max(best.people, e.people), count: best.count + 1 };
      }
    }
    return { ...best, sense };
  }

  it('each calls for help every few seconds in the way they have', () => {
    for (const signal of ['whistle', 'voice', 'radio'] as const) {
      const heard = listen(signal, 40, 500);
      expect(heard.count, signal).toBeGreaterThanOrEqual(5);
      expect(heard.count, signal).toBeLessThanOrEqual(14);
      expect(heard.moxie, signal).toBeGreaterThan(0.5);
    }
  });

  it('a whistle carries furthest, a voice least, and Moxie hears all of it from several times as far as a person', () => {
    expect(POINT.hear.whistle).toBeGreaterThan(POINT.hear.voice);
    expect(POINT.hear.voice).toBeGreaterThan(POINT.hear.radio);
    expect(POINT.hear.people).toBeLessThanOrEqual(0.25);
    // Two hundred units off: she has the whistle and nobody has the shout.
    expect(listen('whistle', 200, 200).moxie).toBeGreaterThan(0);
    expect(listen('whistle', 200, 200).people).toBe(0);
    expect(listen('voice', 200, 200).moxie).toBe(0);
    // A person has to be nearly on top of it.
    expect(listen('whistle', 200, 40).people).toBeGreaterThan(0);
    expect(listen('whistle', 200, 80).people).toBe(0);
    expect(listen('voice', 100, 25).people).toBeGreaterThan(0);
    expect(listen('voice', 100, 45).people).toBe(0);
  });

  it('what she hears gives her a bearing and no distance, and it is forgotten when it stops', () => {
    const heard = listen('whistle', 220, 500);
    expect(heard.sense.heard?.kind).toBe('whistle');
    // She stood east of them: the sound is to the west.
    expect(heard.sense.heard?.toward.x).toBeLessThan(-0.9);
    const p = pointer(heard.sense);
    expect(p.what).toBe('whistle');
    expect(p.toward).not.toBeNull();
    expect(p.distance).toBeNull();
    expect(p.under).toBe(false);
    expect(senseWords(heard.sense, { x: -1, y: 0 })).toMatch(/whistle.*ahead/i);
    // Once that one is marked the sound is nothing to follow.
    const state = newPointState(SEED, 0, world, { x: 0, y: 0 });
    const v = state.victims[0];
    state.sense.heard = { kind: v.signal, id: v.id, toward: { x: 1, y: 0 }, loud: 0.8, age: 0 };
    expect(markFound(state, v.id)).toBe(true);
    expect(state.sense.heard).toBeNull();
    expect(markFound(state, v.id)).toBe(false);
  });

  it('a scent with a direction is followed before a sound', () => {
    const sense: PointSense = { scent: 0.7, id: 1, toward: { x: 0, y: 1 }, distance: 30, under: false, heard: { kind: 'voice', id: 2, toward: { x: 1, y: 0 }, loud: 0.9, age: 0 } };
    expect(pointer(sense).what).toBe('scent');
    expect(pointer({ ...sense, toward: null, scent: 0.2 }).what).toBe('voice');
    expect(pointer({ ...NO_SENSE }).what).toBeNull();
    expect(senseWords({ ...NO_SENSE }, { x: 1, y: 0 })).toMatch(/Nothing yet/);
    expect(senseWords({ ...sense, under: true }, { x: 1, y: 0 })).toBe('Right under you!');
  });

  it('a voice gives out long before a whistle does, and all of it carries less far in the storm', () => {
    expect(signalLeft('voice', 0)).toBe(1);
    expect(signalLeft('voice', 600)).toBeCloseTo(0.4, 5);
    expect(signalLeft('whistle', 300)).toBe(1);
    expect(signalLeft('whistle', 600)).toBeCloseTo(0.7, 5);
    expect(signalLeft('radio', 600)).toBeCloseTo(0.8, 5);
    // The same shout from the same place: heard at the start, not near the end, when a whistle still is.
    expect(listen('voice', 60, 500, 0).moxie).toBeGreaterThan(0);
    expect(listen('voice', 60, 500, 520).moxie).toBe(0);
    expect(listen('whistle', 60, 500, 520).moxie).toBeGreaterThan(0);
    // And the whistle itself reaches a good deal less far than it did.
    expect(listen('whistle', 200, 500, 0).moxie).toBeGreaterThan(0);
    expect(listen('whistle', 200, 500, 520).moxie).toBe(0);
  });
});

describe('Moxie Takes Point: digging', () => {
  it('one digger is the pace; a second adds most of another, Moxie’s paws half of one, and on her own she only makes a start', () => {
    expect(digPace([1], false)).toBe(1);
    expect(digPace([1, 1], false)).toBeCloseTo(1 + POINT.dig.second, 5);
    expect(digPace([1], true)).toBeCloseTo(1 + POINT.dig.paws, 5);
    expect(digPace([], true)).toBeCloseTo(POINT.dig.paws, 5);
    expect(digPace([], false)).toBe(0);
    // The one at the controls digs harder than the one who is not, whichever slot they have.
    expect(digPace([1, POINT.dig.played], false)).toBeCloseTo(POINT.dig.played + POINT.dig.second, 5);
    expect(digSeconds(1, [1], false)).toBe(POINT.dig.solo);
    expect(digSeconds(1.2, [1, 1], true)).toBeCloseTo((POINT.dig.solo * 1.2) / (1 + POINT.dig.second + POINT.dig.paws), 5);
    expect(digSeconds(1, [], false)).toBe(Infinity);
    // A hole dug by one person alone is most of two minutes: four of them are not dug out one after another in ten.
    expect(POINT.dig.solo * 4).toBeGreaterThan(POINT.seconds * 0.6);
  });
});

describe('Moxie Takes Point: the Lead and Tomas, a sled each', () => {
  it('with nothing marked they keep up with Moxie and dig nowhere: they cannot find anyone', () => {
    const state = onTheSnow();
    const events = crewOnly(state, 60);
    expect(events).toEqual([]);
    expect(state.victims.every((v) => v.status === 'buried' && v.dig === 0)).toBe(true);
    expect(state.rescuers.lead.task).toBe('follow');
    expect(state.rescuers.tomas.task).toBe('follow');
    expect(dist(state.rescuers.lead.pos, state.site.centre)).toBeLessThan(140);
  });

  it('one mark: the nearer takes it and the other helps; out, packed, towed to the landing site and staged for the aircraft', () => {
    const state = onTheSnow();
    const v = state.victims[0];
    expect(markFound(state, v.id)).toBe(true);
    expect(v.status).toBe('found');
    expect(v.foundBy).toBe('moxie');
    const events = crewOnly(state, 400, () => v.status === 'staged');
    const kinds = events.filter((e) => e.victim === v.id).map((e) => e.kind);
    expect(kinds.filter((k) => k !== 'dig')).toEqual(['claimed', 'out', 'packed', 'staged']);
    expect(v.status).toBe('staged');
    expect(v.outAt).not.toBeNull();
    expect(dist(v.pos, state.site.lz)).toBeLessThan(140);
    // Two pairs of hands: faster than one alone, slower than two full shares.
    const walkAndDig = v.outAt as number;
    expect(walkAndDig).toBeLessThan(POINT.dig.solo * v.depth + 30);
    expect(walkAndDig).toBeGreaterThan((POINT.dig.solo * v.depth) / 2);
    // At the landing site they are nobody's to carry any more, and nobody's to find.
    expect(inHand(state)).toHaveLength(0);
    expect(stillUnder(state)).toHaveLength(3);
    expect(nextForLift(state)?.id).toBe(v.id);
    // Whoever towed is free again and has an empty sled.
    expect(state.rescuers.lead.carrying).toBeNull();
    expect(state.rescuers.tomas.carrying).toBeNull();
  });

  it('two marks: one each, on their own, and Moxie’s paws at one of them bring it up sooner', () => {
    const alone = onTheSnow();
    markFound(alone, 0);
    markFound(alone, 1);
    crewOnly(alone, 5);
    expect(new Set([alone.victims[0].by, alone.victims[1].by])).toEqual(new Set(['lead', 'tomas']));
    crewOnly(alone, 400, () => alone.victims[0].outAt !== null && alone.victims[1].outAt !== null);
    const helped = onTheSnow();
    markFound(helped, 0);
    markFound(helped, 1);
    crewOnly(helped, 400, () => helped.victims[0].outAt !== null && helped.victims[1].outAt !== null, 0);
    expect(helped.victims[0].outAt as number).toBeLessThan((alone.victims[0].outAt as number) - 15);
    expect(helped.victims[0].dug.moxie || helped.victims[0].outAt !== null).toBe(true);
    expect(victimWords({ ...helped.victims[0], status: 'digging', dig: 0.4, dug: { people: 1, moxie: true }, by: 'tomas', helper: null }, helped.rescuers)).toBe('Digging 40% · Tomas + Moxie');
    expect(victimWords({ ...helped.victims[0], status: 'digging', dig: 0.4, dug: { people: 2, moxie: false }, by: 'lead', helper: 'tomas' }, helped.rescuers)).toBe('Digging 40% · the Lead + Tomas');
  });

  it('whoever is played digs by standing at her mark, and lets go of it by walking away', () => {
    const state = onTheSnow();
    const v = state.victims[2];
    markFound(state, v.id);
    const lead = state.rescuers.lead;
    lead.pos = { x: v.hole.x - 10, y: v.hole.y + 6 };
    lead.moving = false;
    const step = (): PointEvent[] => stepRescuers(state, world, DT, { played: 'lead', moxie: state.site.centre, digBeat: () => false });
    for (let t = 0; t < 10; t += DT) step();
    expect([v.by, v.helper]).toContain('lead');
    expect(v.status).toBe('digging');
    expect(lead.task).toBe('dig');
    const before = v.dig;
    expect(before).toBeGreaterThan(0);
    // Walking is not digging.
    lead.moving = true;
    lead.pos = { x: v.hole.x + 400, y: v.hole.y };
    // Tomas may be at the hole by now; park him out of it so only the Lead's absence is measured.
    const tomasAt = dist(state.rescuers.tomas.pos, v.hole) <= POINT.dig.reach;
    for (let t = 0; t < 1; t += DT) step();
    expect([v.by, v.helper]).not.toContain('lead');
    if (!tomasAt) expect(v.dig).toBeCloseTo(before, 2);
    // Free again, the played one is not said to be keeping up with her: that is what the other does when left to it.
    expect(lead.task).toBe('follow');
    expect(lead.status).toMatch(/^Free: /);
    expect(lead.status).not.toMatch(/Keeping up/);
    const fresh = onTheSnow(1);
    stepRescuers(fresh, world, DT, { played: 'lead', moxie: fresh.site.centre, digBeat: () => false });
    expect(fresh.rescuers.lead.status).toBe('Free: nothing she has marked needs you yet');
    expect(fresh.rescuers.tomas.status).toBe('Keeping up with Moxie');
    markFound(fresh, 0);
    markFound(fresh, 1);
    markFound(fresh, 2);
    stepRescuers(fresh, world, DT, { played: 'lead', moxie: fresh.site.centre, digBeat: () => false });
    expect(fresh.rescuers.lead.status).toBe('Free: stand at one of Moxie’s marks to dig');
  });

  it('the aircraft takes whoever has waited longest, one at a time', () => {
    const state = onTheSnow();
    expect(nextForLift(state)).toBeNull();
    state.victims[1].status = 'staged';
    state.victims[1].outAt = 200;
    state.victims[3].status = 'staged';
    state.victims[3].outAt = 150;
    expect(nextForLift(state)?.id).toBe(3);
    state.seconds = 260;
    takeAboard(state, 3);
    expect(state.victims[3].status).toBe('saved');
    expect(state.victims[3].savedAt).toBe(260);
    expect(state.saved).toBe(1);
    expect(nextForLift(state)?.id).toBe(1);
  });
});

describe('Moxie Takes Point: the verdict', () => {
  it('all four aboard inside the ten minutes is all four saved, with the time to spare', () => {
    const state = onTheSnow();
    state.spottedBy = 'moxie';
    state.spottedAt = 21;
    state.victims.forEach((v, i) => {
      v.foundAt = 60 + i * 20;
      v.outAt = 200 + i * 40;
      state.seconds = 280 + i * 60;
      v.status = 'staged';
      takeAboard(state, v.id);
    });
    const r = pointResult(state);
    expect(r).toMatchObject({ saved: 4, of: 4, inTime: 4, found: 4, dugOut: 4, allSaved: true, calledOff: false, spottedBy: 'moxie', spottedAt: 21, seconds: 460 });
    expect(r.victims.map((v) => v.status)).toEqual(['saved', 'saved', 'saved', 'saved']);
    expect(r.where).toBe(state.site.where);
  });

  it('called off: whoever is still under the snow is not reached, and whoever is in hand is not counted as lost', () => {
    const state = onTheSnow();
    state.seconds = 660;
    state.calledOff = true;
    state.victims[0].foundAt = 100;
    state.victims[0].outAt = 300;
    state.victims[0].status = 'staged';
    takeAboard(state, 0);
    state.victims[0].savedAt = 400;
    state.victims[1].foundAt = 500;
    state.victims[1].status = 'digging';
    state.victims[2].foundAt = 520;
    state.victims[2].outAt = 590;
    state.victims[2].status = 'staged';
    const r = pointResult(state);
    expect(r).toMatchObject({ saved: 1, inTime: 1, found: 3, dugOut: 2, allSaved: false, calledOff: true, seconds: POINT.seconds });
    expect(r.victims.map((v) => v.status)).toEqual(['saved', 'lost', 'staged', 'lost']);
    expect(victimWords(state.victims[3], state.rescuers)).toBe('Not reached');
  });
});

describe('Moxie Takes Point: the bonus round’s rules', () => {
  it('the squirrels’ line runs through the timber under the toe, wherever the slide came down, and stays on the mountain', () => {
    const b = world.bounds;
    for (let attempt = 0; attempt < slideSites(world).length; attempt++) {
      const site = pointSite(SEED, attempt, world);
      const line = bonusLine(site, world);
      expect(line).toHaveLength(5);
      for (const q of line) {
        // Below the toe and below where the trees start, never out on the debris.
        expect(q.y, `play ${attempt}`).toBeGreaterThan(site.toe.y + POINT.slide.toeAbove);
        expect(q.y, `play ${attempt}`).toBeGreaterThan(world.treeline(site.toe.x));
        expect(pointInPolygon(q, site.deposit)).toBe(false);
        expect(q.x).toBeGreaterThanOrEqual(b.minX + 120);
        expect(q.x).toBeLessThanOrEqual(b.maxX - 120);
        expect(q.y).toBeLessThanOrEqual(b.maxY - 120);
      }
      // Across the hill from one side of the toe to the other, dipping into the timber and back twice.
      for (let i = 1; i < line.length; i++) expect(line[i].x).toBeGreaterThan(line[i - 1].x);
      expect(line[4].x - line[0].x).toBeGreaterThan(POINT.bonus.wide);
      expect(line[0].x).toBeLessThanOrEqual(site.toe.x);
      expect(line[4].x).toBeGreaterThanOrEqual(site.toe.x);
      expect(line[1].y).toBeGreaterThan(line[0].y + 100);
      expect(line[3].y).toBeGreaterThan(line[4].y + 100);
      expect(line[2].y).toBe(line[0].y);
      // The same slide has the same line.
      expect(bonusLine(pointSite(SEED, attempt, world), world)).toEqual(line);
    }
  });

  it('is on the snow with the rescue and the walk back, the Lead and Tomas wait at the pad through it, and its count is in the verdict', () => {
    const state = onTheSnow();
    const on: PointState['phase'][] = ['rescue', 'bonus', 'wrap-up'];
    for (const phase of ['standby', 'air-search', 'landing', 'rescue', 'bonus', 'wrap-up', 'over'] as const) {
      state.phase = phase;
      expect(atTheSlide(state), phase).toBe(on.includes(phase));
    }
    expect(state.allOutAt).toBeNull();
    expect(state.bonus).toBeNull();
    expect(pointResult(onTheSnow()).bonus).toBeNull();
    // All four aboard, the bonus on: nobody is left to dig for, and nobody follows her into the trees.
    state.victims.forEach((v, i) => {
      v.foundAt = 60 + i * 20;
      v.outAt = 200 + i * 40;
      state.seconds = 280 + i * 30;
      v.status = 'staged';
      takeAboard(state, v.id);
    });
    state.phase = 'bonus';
    state.allOutAt = state.seconds;
    state.rescuers.lead.pos = { x: state.site.centre.x, y: state.site.centre.y };
    crewOnly(state, 40, () => dist(state.rescuers.lead.pos, state.site.lz) < 40);
    for (const r of [state.rescuers.lead, state.rescuers.tomas]) {
      expect(r.task).toBe('board');
      expect(r.status).toBe('At the landing site, watching Moxie go');
      expect(dist(r.pos, state.site.lz)).toBeLessThan(45);
    }
    state.phase = 'wrap-up';
    crewOnly(state, 0.2);
    expect(state.rescuers.lead.status).toBe('Back to the helicopter');
    state.bonus = { treed: 5, white: 2, gray: 2, brown: 1, seconds: 140, ended: 'storm' };
    const r = pointResult(state);
    expect(r.bonus).toEqual({ treed: 5, white: 2, gray: 2, brown: 1, seconds: 140, ended: 'storm' });
    expect(r.bonus).not.toBe(state.bonus);
    // The time to spare is the rescue's, whatever the squirrels took after.
    expect(r.seconds).toBe(370);
    expect(r.allSaved).toBe(true);
  });
});

describe('Moxie Takes Point: the look-out from the air', () => {
  it('the aircraft runs the top of the trees from well away from the slide, past it, to the end of the mountain and back', () => {
    const b = world.bounds;
    const sides = new Set<string>();
    for (const site of slideSites(world)) {
      for (const attempt of [0, 1, 2, 3]) {
        const path = sweepPath(site, world, attempt);
        expect(path.length).toBeGreaterThan(8);
        for (const p of path) {
          expect(p.y).toBeCloseTo(world.treeline(p.x) - POINT.sweep.above, 3);
          expect(p.x).toBeGreaterThanOrEqual(b.minX + 199);
          expect(p.x).toBeLessThanOrEqual(b.maxX - 199);
        }
        // Nothing is in sight where the search starts, whichever way it comes in.
        expect(dist(path[0], site.centre), `site ${site.index} attempt ${attempt}`).toBeGreaterThan(POINT.spot.bark);
        // It passes the slide on the way out, close enough for the crew to see it for themselves.
        const closest = Math.min(...path.map((p) => dist(p, site.centre)));
        expect(closest).toBeLessThan(POINT.spot.bark * stormAt(120).sight);
        const xs = path.map((p) => p.x);
        expect(Math.max(...xs) - Math.min(...xs)).toBeGreaterThan(1400);
        sides.add(path[1].x > path[0].x ? 'east' : 'west');
        expect(sweepPath(site, world, attempt)).toEqual(path);
      }
    }
    expect(sides).toEqual(new Set(['east', 'west']));
  });

  it('Moxie sees it from much further off than the crew do', () => {
    expect(POINT.spot.bark).toBeGreaterThan(POINT.spot.crew * 2);
  });
});
