import { describe, expect, test } from 'vitest';
import { Autopilot, DEBRIS_ENTRY } from '../src/sim/autopilot';
import type { Vec } from '../src/sim/geometry';
import { dist, pointInPolygon } from '../src/sim/geometry';
import { MissionSim } from '../src/sim/mission';
import { ZONES } from '../src/sim/resort';
import { ALTERNATE_SEED, DEFAULT_SEED } from '../src/sim/scenario';
import { MOXIE, PROBE, probeBand, probeReading } from '../src/sim/search';
import type { MoxieState } from '../src/sim/types';
import { playShift, respond } from './shift';

/** A shift advanced to the moment the pilot is standing on the debris. */
function onTheDebris(seed = DEFAULT_SEED): { sim: MissionSim; pilot: Autopilot } {
  const sim = new MissionSim(seed);
  sim.decideSnowcat(false);
  sim.headOut();
  const pilot = new Autopilot(sim);
  sim.reportTerrainSet();
  pilot.runUntil(() => sim.state.phase === 'incident', 30);
  respond({ sim, pilot }, { stageCat: false, evac: 'snowcat' });
  return { sim, pilot };
}

/**
 * Every place the shared state points at, for leak checks: map marks, the
 * dispatch area, and wherever Moxie has stopped to indicate. Her position
 * while she is still running is not an indication, and a target is the
 * player's own click.
 */
function publicPoints(sim: MissionSim): Vec[] {
  const s = sim.state;
  const points: Vec[] = [...s.search.markers.filter((m) => m.kind !== 'strike').map((m) => m.center), ...s.search.spottedClues.map((c) => c.pos)];
  if (!s.moxie.moving && (s.moxie.state === 'alert' || s.moxie.state === 'interest' || s.moxie.state === 'clue')) points.push(s.moxie.pos);
  if (s.incident) points.push(s.incident.searchArea.center, s.incident.lastKnown);
  return points;
}

describe('Moxie follows', () => {
  test('she heels behind the patroller on foot and keeps up with the snowmobile', () => {
    const sim = new MissionSim(DEFAULT_SEED);
    sim.decideSnowcat(false);
    sim.headOut();
    const pilot = new Autopilot(sim);
    pilot.moveTo({ x: 1010, y: 4200 }, 10);
    pilot.run(1);
    expect(sim.state.moxie.state).toBe('heel');
    expect(dist(sim.state.moxie.pos, sim.state.player.pos)).toBeLessThan(90);

    pilot.rideTo('tower-three');
    pilot.run(1.5);
    expect(dist(sim.state.moxie.pos, sim.state.player.pos)).toBeLessThan(140);
    expect(sim.state.moxie.aboard).toBe(true);
    expect(sim.state.moxie.cue).toBe('Riding on the rear pad');
  });

  test('she cannot be sent before dispatch, and the reason says why', () => {
    const sim = new MissionSim(DEFAULT_SEED);
    expect(sim.checkMoxieSearch(null)).toBe('Moxie searches once dispatch gives a search area');
    sim.decideSnowcat(false);
    sim.headOut();
    expect(sim.sendMoxieTo({ x: 1100, y: 4300 }).ok).toBe(false);
    expect(sim.checkMoxieRecall()).toBe('Moxie is already with you');
  });
});

describe('Moxie searches', () => {
  test('she ranges ahead, picks up a clue, doubles back, then alerts on an area that holds the guest but is not centred on them', () => {
    const { sim, pilot } = onTheDebris();
    const buried = sim.debugReveal().buried!;
    const seen: MoxieState[] = [];
    const cues: string[] = [];
    let farthest = 0;
    let doubledBack = false;
    let lastPos = { ...sim.state.moxie.pos };
    let headingAtClue: Vec | null = null;

    // Send her at the middle of the search area; follow up if that patch is empty.
    const targets = [sim.state.incident!.searchArea.center, ...[190, -190].map((dy) => ({ x: sim.state.incident!.searchArea.center.x, y: sim.state.incident!.searchArea.center.y + dy }))];
    for (const target of targets) {
      pilot.runUntil(() => sim.checkMoxieSearch(null) === null, 60);
      if (dist(sim.state.player.pos, target) > 500) pilot.moveTo(target, 420, 60);
      expect(sim.sendMoxieTo(target).ok).toBe(true);
      for (let i = 0; i < 60 * 30; i++) {
        sim.step(1 / 30);
        const m = sim.state.moxie;
        if (seen[seen.length - 1] !== m.state) seen.push(m.state);
        if (cues[cues.length - 1] !== m.cue) cues.push(m.cue);
        farthest = Math.max(farthest, dist(m.pos, sim.state.player.pos));
        const moved = { x: m.pos.x - lastPos.x, y: m.pos.y - lastPos.y };
        if (m.state === 'ranging' && Math.hypot(moved.x, moved.y) > 0.5) headingAtClue = moved;
        if (m.state === 'clue' && headingAtClue && moved.x * headingAtClue.x + moved.y * headingAtClue.y < -0.5) doubledBack = true;
        lastPos = { ...m.pos };
        for (const p of publicPoints(sim)) expect(dist(p, buried)).toBeGreaterThan(30);
        if (m.state === 'alert' || m.state === 'heel' || m.state === 'recovering') break;
      }
      if (sim.state.moxie.state === 'alert') break;
    }

    expect(seen).toContain('ranging');
    expect(seen).toContain('clue');
    expect(seen[seen.length - 1]).toBe('alert');
    expect(seen.indexOf('ranging')).toBeLessThan(seen.indexOf('clue'));
    expect(farthest).toBeGreaterThan(120);
    expect(doubledBack).toBe(true);
    expect(cues).toContain('Doubling back along her own track');
    expect(cues[cues.length - 1]).toBe('ALERT: barking and digging');

    const alert = sim.state.search.markers.find((m) => m.kind === 'alert')!;
    expect(alert.radius).toBe(MOXIE.alertRadius);
    // The area contains the guest, but its centre is well off them.
    expect(dist(alert.center, buried)).toBeLessThan(alert.radius);
    expect(dist(alert.center, buried)).toBeGreaterThan(30);
    // Where she settles to dig is not on top of the guest.
    expect(dist(sim.state.moxie.pos, buried)).toBeGreaterThan(30);
    // No ability press turned into a strike: only the probe can do that.
    expect(sim.state.search.strike).toBeNull();
    // The alert is a readable cue even with sound off.
    expect(sim.state.radio.some((r) => r.from === 'Moxie' && /barking and digging/.test(r.text))).toBe(true);
    pilot.run(4);
    const events = sim.drainEvents();
    expect(events.some((e) => e.kind === 'moxie' && e.cue === 'bark')).toBe(true);
    expect(events.some((e) => e.kind === 'moxie' && e.cue === 'dig')).toBe(true);
  });

  test('nothing the views can read ever holds the buried position, across both seeds and a full shift', () => {
    for (const seed of [DEFAULT_SEED, ALTERNATE_SEED]) {
      const { sim, pilot } = onTheDebris(seed);
      const buried = sim.debugReveal().buried!;
      const check = (): void => {
        const text = JSON.stringify(sim.state);
        expect(text).not.toContain(String(buried.x));
        expect(text).not.toContain(String(buried.y));
        for (const p of publicPoints(sim)) expect(dist(p, buried)).toBeGreaterThan(30);
      };
      check();
      sim.sendMoxieTo(sim.state.incident!.searchArea.center);
      for (let i = 0; i < 40; i++) {
        pilot.run(0.5);
        check();
      }
      // The dispatch area contains the guest without being centred on them.
      const area = sim.state.incident!.searchArea;
      expect(dist(area.center, buried)).toBeLessThan(area.radius);
      expect(dist(area.center, buried)).toBeGreaterThan(40);
    }
  });

  test('recall brings her back, and three sends in a row leave her recovering with a countdown', () => {
    const { sim, pilot } = onTheDebris();
    const far = { x: 300, y: 2050 };
    expect(sim.sendMoxieTo(far).ok).toBe(true);
    pilot.run(0.8);
    expect(sim.state.moxie.state).toBe('ranging');
    expect(sim.checkMoxieSearch(null)).toBe('Moxie is working. Recall her first');
    expect(sim.recallMoxie().ok).toBe(true);
    expect(sim.state.moxie.state).toBe('returning');
    pilot.runUntil(() => sim.state.moxie.state === 'heel', 20);
    expect(sim.state.moxie.state).toBe('heel');

    expect(sim.sendMoxieTo(far).ok).toBe(true);
    pilot.run(0.5);
    sim.recallMoxie();
    pilot.runUntil(() => sim.state.moxie.state === 'heel', 20);
    expect(sim.sendMoxieTo(far).ok).toBe(true);
    pilot.run(0.5);
    sim.recallMoxie();
    pilot.runUntil(() => sim.state.moxie.state === 'recovering' || sim.state.moxie.state === 'heel', 20);
    expect(sim.state.moxie.state).toBe('recovering');
    expect(sim.checkMoxieSearch(null)).toMatch(/^Moxie is recovering: \d+ s$/);
    expect(sim.state.moxie.recoverIn).toBeGreaterThan(5);
    // The probe still works while she rests.
    expect(sim.checkPing()).toBeNull();
    pilot.runUntil(() => sim.state.moxie.state === 'heel', 40);
    expect(sim.checkMoxieSearch(null)).toBeNull();
  });

  test('a surface clue gets a softer cue than an alert, and investigating it shows flow, not a position', () => {
    const { sim, pilot } = onTheDebris();
    const clue = sim.debugReveal().clues[0];
    const buried = sim.debugReveal().buried!;
    // Aim her so the pattern crosses the object but stays clear of the scent.
    let interested = false;
    for (const dy of [-60, -110, -160, 0]) {
      pilot.runUntil(() => sim.checkMoxieSearch(null) === null, 60);
      const target = { x: clue.x, y: clue.y + dy };
      // Walk up the eastern side of the debris so she starts clear of the scent.
      if (dist(sim.state.player.pos, target) > 400) pilot.follow([{ x: 560, y: 1700 }, { x: 540, y: 1420 }], 20);
      expect(sim.sendMoxieTo(target).ok).toBe(true);
      pilot.runUntil(() => ['interest', 'alert', 'heel', 'recovering'].includes(sim.state.moxie.state), 40);
      if (sim.state.moxie.state === 'interest') {
        interested = true;
        break;
      }
      if (sim.state.moxie.state === 'alert') break;
    }
    expect(interested).toBe(true);

    expect(sim.state.moxie.cue).toBe('Interested: sniffing, one bark, not digging');
    const mark = sim.state.search.markers.find((m) => m.kind === 'interest')!;
    expect(mark.radius).toBeLessThan(MOXIE.alertRadius);
    expect(sim.state.search.markers.some((m) => m.kind === 'alert')).toBe(false);
    sim.recallMoxie();
    pilot.moveTo(mark.center, 20, 60);
    expect(sim.currentInteraction()?.id).toBe('investigate');
    expect(sim.interact().ok).toBe(true);
    const found = sim.state.search.markers.find((m) => m.kind === 'clue-found')!;
    expect(found.flow).toBeDefined();
    expect(dist(found.center, buried)).toBeGreaterThan(60);
    // A probe ping here does not strike: the misread costs time, not the rescue.
    pilot.ping();
    expect(sim.state.search.strike).toBeNull();
  });
});

describe('Echo Probe', () => {
  test('readings are bands and a trend, never a distance or a direction', () => {
    const reading = probeReading(73, 110, 12, { x: 1, y: 2 });
    expect(Object.keys(reading).sort()).toEqual(['at', 'band', 'bars', 'pos', 'trend']);
    expect(reading.band).toBe('strong');
    expect(reading.trend).toBe('closer');
    expect(probeBand(PROBE.faint + 1)).toBe('none');
    expect(probeBand(PROBE.strike - 1)).toBe('strike');
  });

  test('manual search without Moxie still finds the guest, and is slower than working with her', () => {
    const manual = playShift(DEFAULT_SEED, { stageCat: true, evac: 'snowcat', useMoxie: false });
    const teamed = playShift(DEFAULT_SEED, { stageCat: true, evac: 'snowcat', useMoxie: true });
    expect(manual.sim.state.phase).toBe('debrief');
    expect(manual.sim.state.facts.moxieSends).toBe(0);
    expect(manual.sim.state.facts.moxieAlertAt).toBeNull();
    expect(manual.sim.state.facts.pings).toBeGreaterThan(teamed.sim.state.facts.pings);
    const manualTime = manual.sim.state.facts.strikeAt! - manual.sim.state.facts.response.arrivedAt!;
    const teamedTime = teamed.sim.state.facts.strikeAt! - teamed.sim.state.facts.response.arrivedAt!;
    expect(manualTime).toBeGreaterThan(teamedTime);
    expect(manual.sim.state.debrief!.scores.find((s) => s.key === 'rescue')!.lines[1].text).toMatch(/manual Echo Probe search/);
  });

  test('the strike is placed where the patroller stands, and digging only works there', () => {
    const { sim, pilot } = onTheDebris();
    expect(sim.checkCallSnowcat()).toBe('The snowcat rolls once a location is confirmed');
    sim.sendMoxieTo(sim.state.incident!.searchArea.center);
    pilot.runUntil(() => sim.state.moxie.state === 'alert', 60);
    if (sim.state.moxie.state !== 'alert') {
      pilot.sweepForSignal();
    } else {
      pilot.moveTo(sim.state.search.markers.find((m) => m.kind === 'alert')!.center, 10, 60);
    }
    expect(pilot.homeIn()).toBe(true);
    const strike = sim.state.search.strike!;
    expect(dist(strike, sim.state.player.pos)).toBeLessThan(1);
    expect(dist(strike, sim.debugReveal().buried!)).toBeLessThan(PROBE.strike);
    expect(pointInPolygon(strike, ZONES.hourglass.debrisPolygon)).toBe(true);
    expect(sim.checkPing()).toBe('Location confirmed. Dig');
    expect(sim.currentInteraction()?.id).toBe('dig');
    pilot.moveTo(DEBRIS_ENTRY['rope-gate'][2], 20, 60);
    expect(sim.currentInteraction()?.id).not.toBe('dig');
  });
});
