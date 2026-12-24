// Moxie's cliff guard: following on her own while the Lead rides, she reads the Lead's line, barks it when it runs
// over the lip of a lethal cliff, and if she can be there first races to stand across it on the safe side, where
// the Lead checks hard and gets past her only at a crawl. The line is still the Lead's: she never steers, and too
// far off to get there, she can only bark. Everything deterministic.

import { describe, expect, it } from 'vitest';
import type { Vec } from '../src/sim/geometry';
import { HeliDropSim } from '../src/sim/heli-drop';
import { CLIFF_GUARD, canCutOff, driftLine, lineOverCliff } from '../src/sim/cliff-guard';
import { HELI_DROP_SEED } from '../src/sim/scenario';
import { LETHAL_CLIFFS, cliffMargin, lethalCliffAt, readCliff, type LethalCliff } from '../src/sim/wild-hazards';
import { moxieGuardLine } from '../src/ui/guard-line';
import { DT, doChecklist, flyToRouteBoard, waitForDescent } from './heli-drive';

const cliff = (id: string): LethalCliff => LETHAL_CLIFFS.find((c) => c.id === id)!;

/** A point `beyond` units square off a cliff's lip (negative: on the safe side), a share `t` of the way along it. */
function offLip(c: LethalCliff, t: number, beyond: number): Vec {
  const i = Math.min(c.edge.length - 2, Math.floor(t * (c.edge.length - 1)));
  const f = t * (c.edge.length - 1) - i;
  const a = c.edge[i];
  const b = c.edge[i + 1];
  return { x: a.x + (b.x - a.x) * f + c.toward.x * beyond, y: a.y + (b.y - a.y) * f + c.toward.y * beyond };
}

const gapTo = (c: LethalCliff, p: Vec): number => -(readCliff(c, p)?.beyond ?? -Infinity);
const along = (c: LethalCliff): Vec => ({ x: -c.toward.y, y: c.toward.x });

interface Run {
  sim: HeliDropSim;
  c: LethalCliff;
  states: string[];
  barks: number;
  /** Seconds from the start when the Lead first came within the check of her planted, and when the Lead went over. */
  contactAt: number | null;
  fatalAt: number | null;
  /** The Lead's fastest speed from contact on, while still in the strip between her and the lip, and anywhere after. */
  crawl: number;
  after: number;
  /** Her closest to the lip while planted, and whether she ever stood over a face. */
  herGap: number;
  herOver: boolean;
}

/**
 * The Lead on the Glacier Bowl drop, put 300 units above a lethal lip riding square at it, with Moxie heeling close
 * beside (or `far` off); the stick held at the lip, then after the Lead checks, `after` it.
 */
function rideAtLip(id: string, opts: { far?: boolean; after?: 'hold' | 'along' | 'let-go'; seconds?: number } = {}): Run {
  const sim = new HeliDropSim(HELI_DROP_SEED);
  doChecklist(sim);
  flyToRouteBoard(sim, false);
  expect(sim.chooseRoute('glacier-bowl').ok).toBe(true);
  waitForDescent(sim);
  const c = cliff(id);
  const p = sim.state.player;
  const ride = p.ride!;
  p.pos = offLip(c, 0.5, -300);
  ride.pos = { ...p.pos };
  ride.heading = Math.atan2(c.toward.y, c.toward.x);
  ride.speed = 70;
  ride.air = null;
  const m = sim.state.moxie;
  m.state = 'heel';
  m.pos = opts.far ? { x: p.pos.x - c.toward.x * 2500, y: p.pos.y - c.toward.y * 2500 }
    : { x: p.pos.x - c.toward.x * 40 + c.toward.y * 25, y: p.pos.y - c.toward.y * 40 - c.toward.x * 25 };
  sim.drainEvents();
  const run: Run = { sim, c, states: [], barks: 0, contactAt: null, fatalAt: null, crawl: 0, after: 0, herGap: Infinity, herOver: false };
  const seconds = opts.seconds ?? 16;
  for (let t = 0; t < seconds && !sim.hd.freeride.fatal; t += DT) {
    const input = run.contactAt === null || (opts.after ?? 'hold') === 'hold' ? c.toward : opts.after === 'along' ? along(c) : { x: 0, y: 0 };
    sim.setMoveInput(input);
    sim.step(DT);
    for (const e of sim.drainEvents()) if (e.kind === 'moxie' && e.cue === 'bark') run.barks++;
    const g = sim.hd.guard;
    if (g && run.states.at(-1) !== g.state) run.states.push(g.state);
    if (g?.state === 'holding') {
      run.herGap = Math.min(run.herGap, gapTo(c, m.pos));
      if (run.contactAt === null && g.checked) run.contactAt = t;
    }
    if (lethalCliffAt(m.pos)) run.herOver = true;
    if (run.contactAt !== null && t > run.contactAt + 0.2 && p.ride && gapTo(c, p.pos) < CLIFF_GUARD.stand + CLIFF_GUARD.check && gapTo(c, p.pos) > 0) {
      run.crawl = Math.max(run.crawl, p.ride.speed);
    }
    if (run.contactAt !== null && t > run.contactAt + 0.5 && p.ride) run.after = Math.max(run.after, p.ride.speed);
    if (sim.hd.freeride.fatal) run.fatalAt = t;
  }
  return run;
}

describe("Moxie reads the Lead's line", () => {
  it('a line square at a lethal lip is read seconds out, and she would stand on it, the set gap short of the lip', () => {
    for (const c of LETHAL_CLIFFS) {
      const from = offLip(c, 0.5, -200);
      const threat = lineOverCliff(from, { x: c.toward.x * 80, y: c.toward.y * 80 });
      expect(threat, c.id).not.toBeNull();
      expect(threat!.cliff.id).toBe(c.id);
      expect(threat!.seconds).toBeCloseTo(200 / 80, 0);
      // Where she would stand: on the line, on the safe side, the stand gap from the lip.
      expect(cliffMargin(threat!.stand)?.gap ?? 0).toBeGreaterThan(CLIFF_GUARD.stand - 6);
      expect(cliffMargin(threat!.stand)?.gap ?? 0).toBeLessThan(CLIFF_GUARD.stand + 6);
      expect(threat!.along).toBeCloseTo(200 - CLIFF_GUARD.stand, -1);
    }
  });

  it('along the lip, away from it, too slow to be going anywhere, or too far out to matter: nothing to bark at', () => {
    for (const c of LETHAL_CLIFFS) {
      const from = offLip(c, 0.5, -60);
      const a = along(c);
      expect(lineOverCliff(from, { x: a.x * 80, y: a.y * 80 }), `${c.id} along`).toBeNull();
      expect(lineOverCliff(from, { x: -c.toward.x * 80, y: -c.toward.y * 80 }), `${c.id} away`).toBeNull();
      expect(lineOverCliff(from, { x: c.toward.x * (CLIFF_GUARD.least - 2), y: c.toward.y * (CLIFF_GUARD.least - 2) }), `${c.id} slow`).toBeNull();
      // Six seconds out at this speed: past what she reads ahead.
      const far = offLip(c, 0.5, -480);
      expect(lineOverCliff(far, { x: c.toward.x * 80, y: c.toward.y * 80 }), `${c.id} far`).toBeNull();
    }
  });

  it('through a run of turns her read is the way the turns carry the Lead, not the way the skis point this instant', () => {
    const mean = Math.PI / 2;
    let drift: Vec | null = null;
    let worst = 0;
    for (let t = 0; t < 6; t += 1 / 30) {
      const heading = mean + (Math.floor(t / 0.5) % 2 === 0 ? 0.6 : -0.6);
      drift = driftLine(drift, heading, 80, 1 / 30);
      if (t > 1.5) worst = Math.max(worst, Math.abs(Math.atan2(drift.y, drift.x) - mean));
    }
    // The skis swing 0.6 either side; her read of the line swings less than half that.
    expect(worst).toBeLessThan(0.3);
  });

  it('she goes to cut the Lead off only when she can be there first', () => {
    const c = cliff('fang-band-east');
    const threat = lineOverCliff(offLip(c, 0.5, -300), { x: c.toward.x * 80, y: c.toward.y * 80 })!;
    expect(canCutOff(threat, offLip(c, 0.45, -280), 195, 80)).toBe(true);
    expect(canCutOff(threat, offLip(c, 0.5, -2500), 195, 80)).toBe(false);
  });
});

describe('Moxie cuts the Lead off above a lethal cliff', () => {
  it('heeling close, she barks the line, races to stand across it on the safe side, and the Lead checks hard beside her', () => {
    for (const id of ['fang-band-east', 'ghost-dropoff']) {
      const r = rideAtLip(id, { after: 'let-go', seconds: 12 });
      const s = r.sim.state;
      expect(r.states.slice(0, 2), id).toEqual(['cutting', 'holding']);
      expect(r.barks, id).toBeGreaterThanOrEqual(2);
      expect(s.radio.some((x) => x.from === 'Moxie' && /WOOF/.test(x.text)), id).toBe(true);
      expect(s.radio.some((x) => x.from === 'Moxie' && /cuts across your line/.test(x.text)), id).toBe(true);
      // She stands on the safe side of the lip, never on the face.
      expect(r.herGap, id).toBeGreaterThan(CLIFF_GUARD.stand - 12);
      expect(r.herOver, id).toBe(false);
      // The Lead checked hard at her, and with the stick let go never went over.
      expect(r.contactAt, id).not.toBeNull();
      expect(r.fatalAt, id).toBeNull();
      expect(r.sim.hd.freeride.fatal, id).toBeNull();
    }
  });

  it('a Lead who turns along the lip after the stop rides on, and she stands down', () => {
    // Along the Ghost Dropoff's lip one way runs downhill: turned that way the Lead is off again at once.
    const r = rideAtLip('ghost-dropoff', { after: 'along', seconds: 12 });
    expect(r.contactAt).not.toBeNull();
    expect(r.fatalAt).toBeNull();
    expect(r.sim.hd.guard).toBeNull();
    // Nothing holds the Lead back once turned away: off again at riding speed.
    expect(r.after).toBeGreaterThan(40);
  });

  it('a Lead who keeps the skis at the lip gets past her only at a crawl, for seconds: the line is still the Lead’s', () => {
    const r = rideAtLip('fang-band-east', { after: 'hold', seconds: 20 });
    expect(r.contactAt).not.toBeNull();
    // From the stop to the lip, never faster than a crawl (the riding step adds a little before she holds it back).
    expect(r.crawl).toBeLessThan(CLIFF_GUARD.slowTo + 4);
    // She never steers and never stops the Lead for good: held at the lip, the Lead goes over, but only after seconds.
    expect(r.fatalAt).not.toBeNull();
    expect(r.fatalAt! - r.contactAt!).toBeGreaterThan(4);
    // And after the fall, nothing of her guard is left on the panel or in her pose.
    expect(r.sim.hd.guard).toBeNull();
  });

  it('too far off to be there first she can only bark, and the same line goes over: it is her cutting in that saves the Lead', () => {
    const r = rideAtLip('fang-band-east', { far: true, seconds: 12 });
    expect(r.states).toEqual(['warning']);
    expect(r.barks).toBeGreaterThanOrEqual(1);
    expect(r.contactAt).toBeNull();
    expect(r.fatalAt).not.toBeNull();
    expect(r.sim.hd.guard).toBeNull();
  });
});

describe('Moxie’s cliff guard stays out of the way otherwise', () => {
  it('riding along above a lip, clear of it, she never barks or cuts in', () => {
    const sim = new HeliDropSim(HELI_DROP_SEED);
    doChecklist(sim);
    flyToRouteBoard(sim, false);
    expect(sim.chooseRoute('glacier-bowl').ok).toBe(true);
    waitForDescent(sim);
    const c = cliff('fang-band-east');
    const a = along(c);
    const p = sim.state.player;
    p.pos = offLip(c, 0.3, -120);
    p.ride!.pos = { ...p.pos };
    p.ride!.heading = Math.atan2(a.y, a.x);
    p.ride!.speed = 40;
    sim.drainEvents();
    let barks = 0;
    for (let t = 0; t < 3; t += DT) {
      sim.setMoveInput(a);
      sim.step(DT);
      for (const e of sim.drainEvents()) if (e.kind === 'moxie' && e.cue === 'bark') barks++;
      expect(sim.hd.guard).toBeNull();
    }
    expect(barks).toBe(0);
  });

  it('played, she is the player’s own: the AI Lead is never guarded, and nothing is said', () => {
    const sim = new HeliDropSim(HELI_DROP_SEED);
    doChecklist(sim);
    flyToRouteBoard(sim, false);
    expect(sim.chooseRoute('glacier-bowl').ok).toBe(true);
    waitForDescent(sim);
    expect(sim.switchCharacter().ok).toBe(true);
    expect(sim.state.control.owner).toBe('moxie');
    for (let t = 0; t < 4; t += DT) {
      sim.step(DT);
      expect(sim.hd.guard).toBeNull();
    }
  });
});

describe('The Lead’s panel says what she is barking at', () => {
  it('one line for each of barking, cutting in and planted across the line, with the cliff and how far', () => {
    const sim = new HeliDropSim(HELI_DROP_SEED);
    expect(moxieGuardLine(sim)).toBe('');
    const base = { id: 'fang-band-east', cliff: 'the Fang Band', stand: { x: 0, y: 0 }, lip: { x: 0, y: 0 }, gap: 250, checked: false };
    sim.hd.guard = { ...base, state: 'warning' };
    expect(moxieGuardLine(sim)).toMatch(/MOXIE’S BARKING.*the Fang Band · 50 m/);
    sim.hd.guard = { ...base, state: 'cutting' };
    expect(moxieGuardLine(sim)).toMatch(/MOXIE’S CUTTING YOU OFF.*the Fang Band/);
    sim.hd.guard = { ...base, state: 'holding', gap: 60 };
    expect(moxieGuardLine(sim)).toMatch(/MOXIE’S ACROSS YOUR LINE.*the Fang Band 12 m ahead: turn away/);
    expect(moxieGuardLine(sim)).toContain('data-moxie-guard="holding"');
  });
});
