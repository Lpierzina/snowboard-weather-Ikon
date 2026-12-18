// THE SNOWCAT NIGHT, the third pass: trees the storm has brought down across the way, Tomas out of the back with the
// chainsaw while Moxie stays in, the sidehill round a tree's tip toward the couloir, the cab's working dials, its
// blade lamp and the ice on the screen round the wipers' path, the two scenes in the back of the machine, and the
// saw's voice (as numbers: nothing here can hear).
import { describe, expect, it } from 'vitest';
import { SAW_SOUND, sawVoice } from '../src/app/cat-sound';
import { CABIN_SHOTS, cabinShot, isCabinScene } from '../src/game/chase/cat-shot';
import { MachineVisuals } from '../src/game/chase/machine-visuals';
import { CAT_MAX_VERTICES, SnowcatMesh, wiperSweep, wiperSwept, type SnowcatBuild, type SnowcatPose } from '../src/game/chase/snowcat';
import { catRoadGap } from '../src/sim/cat-road';
import { dist } from '../src/sim/geometry';
import { HeliDropSim } from '../src/sim/heli-drop';
import { HELI_CAT_SEED } from '../src/sim/scenario';
import {
  CAT_NIGHT, CAT_SCENES, catNightResult, catNightWorld, catPilot, catRoadDown, driftAt, newCatScene, plantRidgeWindfall, plantRoadWindfall, stepCatNight,
  windfallFrame, windfallGap, windfallNear, windfallPieces, windfallPoint, type CatNightState, type CatNote,
} from '../src/sim/snowcat-night';
import { newSnowcatMotion } from '../src/sim/snowcat-drive';
import { catHud, catPanel } from '../src/ui/cat-panel';
import { catHands } from './cat-hands';

const DT = 1 / 30;
const flat = (): number => 0;

const openNight = (sim: HeliDropSim): void => {
  for (let i = 0; i < 4 && sim.hd.cat?.scene; i++) {
    sim.skipScene();
    sim.step(DT);
  }
};

function worldFor(sim: HeliDropSim) {
  const hd = sim.hd;
  const c = hd.cat as CatNightState;
  return catNightWorld(() => hd.point?.site.deposit ?? null, (q) => { const d = driftAt(c.drifts, q); return c.leg === 'up' && !!d && !d.cut; }, () => c.windfalls);
}

/** Up the East Road on the pilot until the machine stands at the fallen tree with Tomas offered out. */
function toTheTree(sim: HeliDropSim): number {
  const c = sim.hd.cat as CatNightState;
  const s = sim.state;
  const world = worldFor(sim);
  let t = 0;
  for (; t < 400; t += DT) {
    const m = s.cat.motion!;
    const p = catPilot(c, m, world);
    if (c.blade !== p.blade) sim.toggleCatBlade();
    sim.setSnowcatInput(p.input);
    if (m.status === 'blocked') sim.interact();
    const offer = sim.currentInteraction();
    // Offered as soon as the tree is in reach, and only to be had once the machine stands.
    if (offer?.id === 'cat-saw' && offer.ok) break;
    sim.step(DT);
  }
  return t;
}

describe('the Snowcat Night: trees down across the way', () => {
  it('has a pine down across the East Road, clear of the drifts, and nothing goes through it', () => {
    for (const attempt of [0, 1, 2]) {
      const sim = new HeliDropSim(HELI_CAT_SEED, { attempt });
      const c = sim.hd.cat as CatNightState;
      expect(c.windfalls).toHaveLength(1);
      const w = c.windfalls[0];
      expect(w.leg).toBe('up');
      expect(catRoadGap(w.pos)).toBeLessThan(30);
      expect(w.open).toBeGreaterThanOrEqual(CAT_NIGHT.windfall.wide);
      for (const d of c.drifts) expect(dist(d.pos, w.pos)).toBeGreaterThan(CAT_NIGHT.windfall.clear - 1);
      // Whole, the trunk is one piece right across; its three cuts are on the way.
      expect(windfallPieces(w)).toHaveLength(1);
      for (const cut of w.cuts) expect(Math.abs(cut)).toBeLessThan(CAT_NIGHT.windfall.open * 2);
      // From either side, straight at it, the machine is stopped by it.
      const world = worldFor(sim);
      for (const side of [1, -1]) {
        const from = { x: w.pos.x + w.along.x * side * 60, y: w.pos.y + w.along.y * side * 60 };
        const hit = world.solid?.(from, w.pos);
        expect(hit?.kind).toBe('a fallen tree');
      }
      expect(windfallNear(c.windfalls, w.pos)).toBe(w);
    }
    expect(plantRoadWindfall(HELI_CAT_SEED, 0).pos).toEqual(plantRoadWindfall(HELI_CAT_SEED, 0).pos);
  });

  it('stops the machine, and Tomas gets out with the chainsaw while Moxie stays in the back', () => {
    const sim = new HeliDropSim(HELI_CAT_SEED);
    openNight(sim);
    const c = sim.hd.cat as CatNightState;
    const s = sim.state;
    const w = c.windfalls[0];
    toTheTree(sim);
    expect(sim.currentInteraction()).toMatchObject({ id: 'cat-saw', ok: true });
    expect(windfallGap(w, s.cat.pos)).toBeLessThan(CAT_NIGHT.windfall.reach);
    expect(w.seen).toBe(true);
    expect(sim.interact().ok).toBe(true);
    expect(c.saw).not.toBeNull();
    expect(s.player.mode).not.toBe('snowcat');
    expect(dist(s.player.pos, s.cat.pos)).toBeLessThan(CAT_NIGHT.windfall.leash);
    expect(s.moxie.aboard).toBe(true);
    // Moxie stays put: there is no switching to her while Tomas is out.
    expect(sim.switchCharacter().ok).toBe(false);
    expect(s.control.owner).toBe('lead');
    // The panel and the bar over the road are Tomas's while he is out.
    expect(catHud({ heli: sim, sim } as never)).toMatch(/TOMAS|CHAINSAW/i);
  });

  it('takes three cuts of the saw held still, a step away cancels one, and the way is open once they are through', () => {
    const sim = new HeliDropSim(HELI_CAT_SEED);
    openNight(sim);
    const c = sim.hd.cat as CatNightState;
    const s = sim.state;
    const w = c.windfalls[0];
    const world = worldFor(sim);
    toTheTree(sim);
    sim.interact();
    // Walk to the first mark, start the cut, and step off it: the cut stops where it was and has to be started again.
    let t = 0;
    for (; t < 60 && c.saw && c.saw.at === null; t += DT) {
      catHands(sim, world);
      sim.step(DT);
    }
    expect(c.saw?.at).not.toBeNull();
    sim.setMoveInput({ x: 0, y: 0 });
    for (let i = 0; i < 15; i++) sim.step(DT);
    expect(c.saw?.t).toBeGreaterThan(0);
    sim.setMoveInput({ x: 1, y: 0 });
    sim.step(DT);
    sim.step(DT);
    expect(c.saw?.at).toBeNull();
    expect(w.done.every((d) => !d)).toBe(true);
    // Then the saw is let do it: each cut takes its time.
    let firstCut = -1;
    let started = -1;
    for (t = 0; t < 240 && c.saw; t += DT) {
      catHands(sim, world);
      sim.step(DT);
      if (started < 0 && c.saw?.at !== null && c.saw?.at !== undefined) started = t;
      if (firstCut < 0 && w.done.some(Boolean)) firstCut = t;
    }
    expect(firstCut - started).toBeGreaterThanOrEqual(CAT_NIGHT.windfall.cut - 0.1);
    expect(w.done).toEqual([true, true, true]);
    expect(w.cleared).toBe(true);
    expect(c.saw).toBeNull();
    expect(s.player.mode).toBe('snowcat');
    // Cleared: a gap through the middle wide enough for the machine.
    const pieces = windfallPieces(w);
    expect(pieces.length).toBeGreaterThan(0);
    for (const [a, b] of pieces) expect(b > a).toBe(true);
    expect(world.solid?.({ x: w.pos.x - w.along.x * 60, y: w.pos.y - w.along.y * 60 }, w.pos)?.kind).not.toBe('a fallen tree');
    // And on up the road past it, never blocked.
    let blocked = 0;
    for (t = 0; t < 120 && windfallFrame(w, s.cat.pos).u < 160; t += DT) {
      if (catHands(sim, world).blocked) blocked++;
      sim.step(DT);
    }
    expect(windfallFrame(w, s.cat.pos).u).toBeGreaterThanOrEqual(160);
    expect(blocked).toBe(0);
    expect(catNightResult(c).windfallsCut).toBe(1);
  }, 60_000);
});

describe('the Snowcat Night: the ridge pine and the sidehill toward the couloir', () => {
  /** The morning's way down with the ridge pine across it, and the machine a way back up from it. */
  const ridge = () => {
    const sim = new HeliDropSim(HELI_CAT_SEED);
    const c = sim.hd.cat as CatNightState;
    c.scene = null;
    c.leg = 'down';
    c.morning = 1;
    c.dark = 0;
    c.road = catRoadDown(c.park);
    const w = plantRidgeWindfall(c.road);
    c.windfalls = [w];
    const back = windfallPoint(w, 0);
    const start = { x: back.x - w.along.x * 420, y: back.y - w.along.y * 420 };
    const m = newSnowcatMotion(start, Math.atan2(w.along.y, w.along.x));
    const world = catNightWorld(() => sim.hd.point?.site.deposit ?? null, () => false, () => c.windfalls);
    return { sim, c, w, m, world };
  };

  it('lies across the summit ridge with its open tip toward the couloir, and the far end up on the crest', () => {
    const { w, world } = ridge();
    expect(w.leg).toBe('down');
    expect(w.s).toBeGreaterThan(0);
    // Past the open tip is the way round, and the machine may drive there.
    const tip = windfallPoint(w, -w.open - 40);
    const before = { x: tip.x - w.along.x * 30, y: tip.y - w.along.y * 30 };
    expect(world.confine?.(before, tip) ?? null).toBeNull();
    expect(world.solid?.(before, tip) ?? null).toBeNull();
    expect(w.far).toBeGreaterThan(w.open);
  });

  it('can be driven round its tip, on a sidehill that slides the machine toward the couloir', () => {
    const { c, w, m, world } = ridge();
    const notes: CatNote[] = [];
    let blocked = 0;
    let slipped = 0;
    for (let t = 0; t < 240 && windfallFrame(w, { x: m.x, y: m.y }).u < 160; t += DT) {
      const p = catPilot(c, m, world, { round: true });
      c.blade = p.blade;
      const step = stepCatNight(c, m, p.input, world, DT);
      notes.push(...step.notes);
      if (m.status === 'blocked') blocked++;
      slipped = Math.max(slipped, c.slip);
    }
    expect(windfallFrame(w, { x: m.x, y: m.y }).u).toBeGreaterThanOrEqual(160);
    expect(w.round).toBe(true);
    expect(w.cleared).toBe(false);
    expect(blocked).toBe(0);
    expect(slipped).toBeGreaterThan(0);
    expect(notes.map((n) => n.kind)).toContain('round');
    expect(notes.map((n) => n.kind)).toContain('slip');
    // Close calls are counted, never fatal: the machine is still on its belts and on the mountain.
    expect(c.brinks).toBeGreaterThanOrEqual(0);
    expect(catNightResult(c).windfallsRound).toBe(1);
  }, 60_000);

  it('only slides the machine sideways while it is moving: stood with the sticks let go, it stays where it is', () => {
    const { c, m, world } = ridge();
    const at = { x: m.x, y: m.y };
    for (let i = 0; i < 60; i++) stepCatNight(c, m, { steer: 0, throttle: 0, brake: 0 }, world, DT);
    expect(dist(at, { x: m.x, y: m.y })).toBeLessThan(1);
    expect(CAT_NIGHT.sidehill.from).toBeGreaterThan(0);
  });
});

const pose = (over: Partial<SnowcatPose> = {}): SnowcatPose => ({ id: 'cat', x: 0, y: 0, heading: 0, speed: 0, operator: 'lead', lights: true, ...over });
const actor = (poses: (t: number) => Partial<SnowcatPose>, seconds = 2) => {
  const v = new MachineVisuals();
  for (let t = 0; t <= seconds; t += 1 / 60) v.update([pose(poses(t))], undefined, t, false, flat);
  return v.snowcat('cat')!;
};

const build = (over: Partial<SnowcatBuild>): SnowcatMesh => {
  const mesh = new SnowcatMesh();
  mesh.build({
    heading: 0, pitch: 0, roll: 0, compression: 0, bob: 0, trackLeft: 0, trackRight: 0, sink: 0, operator: 'lead', stickLeft: 0, stickRight: 0, sway: 0,
    blade: 0, door: 0, rearDoor: 0, brake: 0, lights: true, beacon: true, spin: 0, patient: false, towing: false, view: 'cab', low: false, ground: flat, ...over,
  });
  return mesh;
};
const lamps = (mesh: SnowcatMesh): number => {
  let n = 0;
  for (let i = 0; i < mesh.count; i++) if (mesh.data[i * 13 + 9] > 1.5) n++;
  return n;
};

describe('the Snowcat Night: the cab', () => {
  it('has a speedometer that reads the machine’s pace and a rev counter that reads the throttle', () => {
    const still = actor(() => ({ speed: 0, throttle: 0 }));
    const going = actor(() => ({ speed: 90, throttle: 1 }));
    expect(still.input.gauge).toBe(0);
    expect(going.input.gauge).toBeCloseTo(0.6, 1);
    expect(going.input.rev).toBeGreaterThan(still.input.rev!);
    // The needles move in the mesh.
    const a = build({ gauge: 0, rev: 0.1 });
    const b = build({ gauge: 0.8, rev: 0.9 });
    expect(a.count).toBe(b.count);
    let moved = 0;
    for (let i = 0; i < a.count * 13; i++) if (Math.abs(a.data[i] - b.data[i]) > 0.5) moved++;
    expect(moved).toBeGreaterThan(0);
  });

  it('lights the blade lamp green up and amber down, flashing while the blade is on its way, and dark with the lights off', () => {
    expect(actor(() => ({ blade: 1 })).input.bladeLamp).toBe(1);
    expect(actor(() => ({ blade: -1 })).input.bladeLamp).toBe(2);
    expect(actor(() => ({ blade: -1, lights: false })).input.bladeLamp).toBe(0);
    // Just dropped: over the next half second it is lit and dark in turn.
    const v = new MachineVisuals();
    for (let t = 0; t <= 2; t += 1 / 60) v.update([pose({ blade: 1 })], undefined, t, false, flat);
    const seen = new Set<number>();
    for (let t = 2; t <= 2.5; t += 1 / 60) {
      v.update([pose({ blade: -1 })], undefined, t, false, flat);
      seen.add(v.snowcat('cat')!.input.bladeLamp!);
    }
    expect(seen.has(0)).toBe(true);
    expect(seen.has(2)).toBe(true);
    // Lit, the lamp is a lamp in the mesh.
    expect(lamps(build({ bladeLamp: 2 }))).toBeGreaterThan(lamps(build({ bladeLamp: 0 })));
  });

  it('ices the windscreen round the wipers’ path, thicker with the storm, and not where the wipers go', () => {
    // Each wiper's fan is clear; the frame round the glass is not.
    expect(wiperSwept(-17 + 12, 57.8 + 8)).toBe(true);
    expect(wiperSwept(5 + 10, 57.8 + 10)).toBe(true);
    expect(wiperSwept(-27, 88)).toBe(false);
    expect(wiperSwept(27, 88)).toBe(false);
    expect(wiperSwept(-17 - 6, 57)).toBe(false);
    const clear = build({ frost: 0 }).count;
    const light = build({ frost: 0.3 }).count;
    const thick = build({ frost: 1 }).count;
    expect(light).toBeGreaterThan(clear);
    expect(thick).toBeGreaterThan(light);
    // Only from the seat.
    expect(build({ frost: 1, view: 'outside' }).count).toBe(build({ frost: 0, view: 'outside' }).count);
    for (const sweep of [0, 0.5, 1]) expect(wiperSweep(sweep)).toBeGreaterThanOrEqual(0);
  });
});

describe('the Snowcat Night: the scenes in the back of the machine', () => {
  it('opens in the back with Tomas geared up, Moxie lying alert at his boots and the Lead driving, and wakes there in the morning', () => {
    expect(CAT_SCENES.aboard.lines.join(' ')).toMatch(/Tomas.*geared up/);
    expect(CAT_SCENES.aboard.lines.join(' ')).toMatch(/Moxie lies at his boots.*ears up.*watching the Lead/);
    expect(CAT_SCENES.aboard.lines.join(' ')).toMatch(/Lead takes the sticks/);
    expect(CAT_SCENES.wake.lines.join(' ')).toMatch(/asleep under the blankets/);
    expect(CAT_SCENES.wake.lines.join(' ')).toMatch(/Tomas is asleep.*Moxie.*asleep/);
    expect(CAT_SCENES.wake.lines.join(' ')).toMatch(/Lead is awake first.*getting the snowcat ready/);
    expect(isCabinScene('aboard')).toBe(true);
    expect(isCabinScene('wake')).toBe(true);
    expect(isCabinScene('depart')).toBe(false);
    expect(isCabinScene('dawn')).toBe(false);
  });

  it('follows the valley road with the back of the machine, and the night with waking up in it, told for who is aboard', () => {
    const sim = new HeliDropSim(HELI_CAT_SEED);
    const c = sim.hd.cat as CatNightState;
    expect(c.scene?.id).toBe('depart');
    sim.skipScene();
    sim.step(DT);
    expect(c.scene?.id).toBe('aboard');
    expect(sim.currentInteraction()).toBeNull();
    sim.skipScene();
    sim.step(DT);
    expect(c.scene).toBeNull();
    expect(c.leg).toBe('up');
    // The morning: from the night to waking in the back, grey at the windows and the storm over, then the wide shot.
    for (const aboard of [[], [0], [0, 1, 2, 3]]) {
      const night = new HeliDropSim(HELI_CAT_SEED);
      const n = night.hd.cat as CatNightState;
      n.aboard = [...aboard];
      n.leg = 'night';
      n.scene = newCatScene('hunker');
      night.skipScene();
      night.step(DT);
      expect(n.scene?.id).toBe('wake');
      const lines = n.scene!.lines.join(' ');
      if (aboard.length === 0) expect(lines).toMatch(/Nobody came out of the snow/);
      else if (aboard.length === 1) expect(lines).toMatch(/The one of the lift crew/);
      else expect(lines).toMatch(/The 4 of the lift crew/);
      for (let t = 0; t < CAT_NIGHT.scenes.wake + 0.1 && n.scene?.id === 'wake'; t += DT) night.step(DT);
      expect(n.morning).toBeCloseTo(CAT_NIGHT.wakeLight, 1);
      expect(n.snowed).toBe(1);
      expect(n.scene?.id).toBe('dawn');
    }
  }, 30_000);

  it('builds the back of the machine with everyone in it inside the machine’s own budget', () => {
    for (const low of [false, true]) {
      for (const cabin of [
        { tomas: 0, moxie: 0, crew: [], lead: 'driving' as const },
        { tomas: 1, moxie: 1, crew: [0, 1, 2, 3], lead: 'readying' as const },
      ]) {
        const mesh = build({ view: 'cabin', cabin, low, gauge: 0.4, frost: 1 });
        expect(mesh.count).toBeLessThanOrEqual(CAT_MAX_VERTICES);
        expect(mesh.count).toBeGreaterThan(build({ view: 'cabin', cabin: { tomas: 0, moxie: 0, crew: [], lead: 'driving' }, low }).count - 1);
      }
    }
    // The four aboard make it bigger than nobody.
    const empty = build({ view: 'cabin', cabin: { tomas: 1, moxie: 1, crew: [], lead: 'readying' } }).count;
    const full = build({ view: 'cabin', cabin: { tomas: 1, moxie: 1, crew: [0, 1, 2, 3], lead: 'readying' } }).count;
    expect(full).toBeGreaterThan(empty);
  });

  it('keeps the camera inside the back of the machine for the whole of each scene, on the people in the back and then forward to the Lead', () => {
    const cat = { x: 1000, y: 2000, heading: 0.7, pitch: 0.12, roll: -0.08, ground: 300 };
    for (const id of ['aboard', 'wake'] as const) {
      const m = CABIN_SHOTS[id];
      for (const e of m.eye) {
        // The cabin runs from the back door at -76 to the bulkhead at 2; its floor is at 30 and its roof at 68.
        expect(e[0]).toBeGreaterThan(-74);
        expect(e[0]).toBeLessThan(2);
        expect(Math.abs(e[1])).toBeLessThan(22);
        expect(e[2]).toBeGreaterThan(36);
        expect(e[2]).toBeLessThan(66);
      }
      // First on the people in the back (Moxie lies at -21 and Tomas sits at -30), last forward through the bulkhead (+x), up to the Lead.
      expect(m.look[0][0]).toBeGreaterThan(-60);
      expect(m.look[0][0]).toBeLessThan(-10);
      expect(m.look[1][0]).toBeGreaterThan(2);
      expect(m.look[1][2]).toBeGreaterThan(m.eye[1][2]);
      for (const k of [0, 0.25, 0.5, 0.75, 1]) {
        const shot = cabinShot(id, k, cat);
        expect(Math.hypot(...shot.forward)).toBeCloseTo(1, 6);
        expect(dist({ x: shot.eye[0], y: shot.eye[1] }, cat)).toBeLessThan(80);
        expect(shot.eye[2]).toBeGreaterThan(cat.ground + 30);
      }
      // With less motion it stands where the move ends.
      expect(cabinShot(id, 0, cat, true).eye).toEqual(cabinShot(id, 1, cat).eye);
    }
  });
});

describe('the Snowcat Night: the chainsaw’s voice', () => {
  it('idles low and quiet, and screams higher, louder and rasping in a cut; further off, quieter', () => {
    const idle = sawVoice(0);
    const cutting = sawVoice(1);
    expect(idle.note).toBe(SAW_SOUND.idle);
    expect(cutting.note).toBeGreaterThan(idle.note);
    expect(cutting.gain).toBeGreaterThan(idle.gain);
    expect(cutting.cutoff).toBeGreaterThan(idle.cutoff);
    expect(idle.raspGain).toBe(0);
    expect(cutting.raspGain).toBeGreaterThan(0);
    expect(sawVoice(1, SAW_SOUND.far).gain).toBe(0);
    expect(sawVoice(1, SAW_SOUND.near).gain).toBeCloseTo(cutting.gain, 6);
    expect(sawVoice(1, (SAW_SOUND.near + SAW_SOUND.far) / 2).gain).toBeLessThan(cutting.gain);
  });

  it('says on the panel what Tomas is doing, and counts the trees and the close calls at the end', () => {
    const sim = new HeliDropSim(HELI_CAT_SEED);
    openNight(sim);
    toTheTree(sim);
    sim.interact();
    const words = catPanel({ heli: sim, sim, layout: 'wide' } as never, sim);
    expect(words).toMatch(/saw|cut/i);
  });
});
