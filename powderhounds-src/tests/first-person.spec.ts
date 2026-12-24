import { describe, expect, it } from 'vitest';
import { EYES, blendAngle, easeLook, eyeShot, gradeAlong } from '../src/game/chase/eyes';
import { GOGGLE_SCAN, JUMP_WORDS, callJump, goggleMarks, inCone } from '../src/game/chase/goggle-marks';
import { DOG_SENSE, dogSense, senseMetres } from '../src/game/chase/dog-sense';
import { BARE_EYES, bareEyes, bareEyesLook, easeBareEyes, edgePointer, placeLabel } from '../src/game/chase/goggle-view';
import { GOGGLES_MODES, lensView, nextGoggles, LENS_TINTS } from '../src/game/characters/appearance';
import type { NaturalFeature } from '../src/sim/natural-features';
import type { RegionDebris } from '../src/sim/region';
import type { LethalCliff } from '../src/sim/wild-hazards';
import { TITAN_CLIFFS } from '../src/sim/titan-hazards';
import { titanWellsNear, titanScenery, hasWell, wellRadius } from '../src/sim/titan-mountain';

const flat = (): number => 100;
/** A hill falling away to +y (downhill), 1 in 2. */
const slope = (_x: number, y: number): number => 1000 - y * 0.5;
const DOWN = Math.PI / 2;

describe('First-Person: the eyes', () => {
  it("puts the Lead's eyes at head height over the snow, over the boots, looking the way they are given", () => {
    const shot = eyeShot({ who: 'lead', x: 50, y: 60, ground: flat, yaw: 0, tilt: 0, air: 0, tuck: 0, lean: 0, speed: 0, time: 0, reduced: false });
    expect(shot.eye[2]).toBeCloseTo(100 + EYES.lead.stand, 5);
    expect(shot.eye[0]).toBeCloseTo(50 + EYES.lead.ahead, 5);
    expect(shot.eye[1]).toBeCloseTo(60, 5);
    // Level snow: looking a little down at the snow ahead, along +x.
    expect(shot.pitch).toBeCloseTo(EYES.lead.rest, 5);
    expect(shot.forward[0]).toBeGreaterThan(0.95);
    expect(shot.forward[2]).toBeLessThan(0);
    expect(shot.roll).toBe(0);
  });

  it('comes down in a tuck, rises in the air, and is never under the snow', () => {
    const base = { who: 'lead' as const, x: 0, y: 0, ground: flat, yaw: 0, tilt: 0, lean: 0, speed: 0, time: 0, reduced: false };
    const up = eyeShot({ ...base, air: 0, tuck: 0 });
    const tuck = eyeShot({ ...base, air: 0, tuck: 1 });
    const air = eyeShot({ ...base, air: 30, tuck: 0 });
    expect(tuck.eye[2]).toBeCloseTo(100 + EYES.lead.tuck, 5);
    expect(tuck.eye[2]).toBeLessThan(up.eye[2]);
    expect(air.eye[2]).toBeCloseTo(up.eye[2] + 30, 5);
    const dug = eyeShot({ ...base, air: -50, tuck: 1 });
    expect(dug.eye[2]).toBeGreaterThanOrEqual(100 + EYES.clear);
  });

  it('tips down a slope to see the snow about to be ridden, and holds its tip in the air', () => {
    const base = { who: 'lead' as const, x: 0, y: 0, ground: slope, tilt: 0, tuck: 0, lean: 0, speed: 0, time: 0, reduced: false };
    const down = eyeShot({ ...base, yaw: DOWN, air: 0 });
    const across = eyeShot({ ...base, yaw: 0, air: 0 });
    expect(gradeAlong(slope, 0, 0, DOWN, 40)).toBeCloseTo(-0.5, 5);
    expect(down.pitch).toBeLessThan(across.pitch - 0.2);
    expect(across.pitch).toBeCloseTo(EYES.lead.rest, 5);
    // In the air the snow under the eyes is no guide.
    expect(eyeShot({ ...base, yaw: DOWN, air: 20 }).pitch).toBeCloseTo(EYES.lead.rest, 5);
  });

  it('rolls a little into a carve, never far, and not at all with reduced motion', () => {
    const base = { who: 'lead' as const, x: 0, y: 0, ground: flat, yaw: 0, tilt: 0, air: 0, tuck: 0, speed: 100, time: 0 };
    expect(eyeShot({ ...base, lean: 0.5, reduced: false }).roll).toBeCloseTo(0.5 * EYES.lead.lean, 5);
    expect(Math.abs(eyeShot({ ...base, lean: 9, reduced: false }).roll)).toBeLessThanOrEqual(EYES.lead.roll);
    expect(eyeShot({ ...base, lean: 0.5, reduced: true }).roll).toBe(0);
    // The up vector stays square to the look, rolled or not.
    const s = eyeShot({ ...base, lean: -0.8, reduced: false });
    const dot = s.up[0] * s.forward[0] + s.up[1] * s.forward[1] + s.up[2] * s.forward[2];
    expect(Math.abs(dot)).toBeLessThan(1e-9);
  });

  it('opens the lens wider with speed', () => {
    const base = { who: 'lead' as const, x: 0, y: 0, ground: flat, yaw: 0, tilt: 0, air: 0, tuck: 0, lean: 0, time: 0, reduced: false };
    expect(eyeShot({ ...base, speed: 0 }).fov).toBeCloseTo(EYES.lead.fov, 5);
    expect(eyeShot({ ...base, speed: 999 }).fov).toBeCloseTo(EYES.lead.fov + EYES.lead.rush, 5);
  });

  it("puts Moxie's eyes low over the snow, ahead of the middle of her, and her look tips with the stick", () => {
    const base = { who: 'moxie' as const, x: 0, y: 0, ground: flat, yaw: 0, air: 0, tuck: 0, lean: 0.9, speed: 0, time: 0, reduced: true };
    const shot = eyeShot({ ...base, tilt: 0 });
    expect(shot.eye[2]).toBeCloseTo(100 + EYES.moxie.eye, 5);
    expect(shot.eye[2] - 100).toBeLessThan(EYES.lead.stand / 2);
    expect(shot.eye[0]).toBeCloseTo(EYES.moxie.ahead, 5);
    expect(shot.roll).toBe(0);
    expect(eyeShot({ ...base, tilt: 0.3 }).pitch).toBeLessThan(shot.pitch);
  });

  it('turns the head the short way round', () => {
    expect(blendAngle(3, -3, 0.5)).toBeCloseTo(Math.PI, 1);
    const eased = easeLook(3, -3, 1 / 60);
    expect(eased).toBeGreaterThan(3);
    expect(easeLook(0, 1, 10)).toBeCloseTo(1, 5);
  });
});

describe("First-Person: what the Lead's goggles pick out", () => {
  const lip = (id: string, x: number, y: number, minSpeed: number, extra: Partial<NaturalFeature> = {}): NaturalFeature => ({
    id, name: id, lip: { x, y }, forward: { x: 0, y: 1 }, width: 20, runup: 30, tail: 30, rise: 3, minSpeed, dog: false, rock: false, ...extra,
  });
  const base = {
    at: { x: 0, y: 0 }, look: DOWN, heading: DOWN, speed: 80,
    wells: [] as { pos: { x: number; y: number }; r: number }[], debris: [] as RegionDebris[], cliffs: [] as LethalCliff[], features: [] as NaturalFeature[],
    lands: () => true, kmh: (v: number) => v * 0.72,
  };

  it('calls a jump: green when the speed and the line suit a clean landing, and says what is wrong when not', () => {
    const f = lip('a', 0, 100, 40);
    expect(callJump(f, 80, DOWN, () => true)).toBe('go');
    expect(callJump(f, 20, DOWN, () => true)).toBe('slow');
    expect(callJump(f, 80, DOWN, () => false)).toBe('hot');
    expect(callJump(f, 80, DOWN + 0.8, () => true)).toBe('square');
    expect(callJump({ ...f, trickToLand: true }, 80, DOWN, () => true)).toBe('trick');
    expect(JUMP_WORDS.go).toBe('Green light');
  });

  it('marks tree wells, downfall and cliffs ahead, not behind, nearest first, and so many of each', () => {
    const wells = Array.from({ length: 9 }, (_, i) => ({ pos: { x: 5 * (i % 3), y: 20 + i * 15 }, r: 12 }));
    wells.push({ pos: { x: 0, y: -40 }, r: 12 });
    const debris: RegionDebris[] = [
      { id: 1, kind: 'log', a: { x: -30, y: 90 }, b: { x: 30, y: 90 }, r: 2, height: 3 },
      { id: 2, kind: 'buried-log', a: { x: 0, y: 60 }, b: { x: 0, y: 60 }, r: 1, height: 0.4 },
      { id: 3, kind: 'stump', a: { x: 0, y: 70 }, b: { x: 0, y: 70 }, r: 1, height: 2 },
    ];
    const cliffs: LethalCliff[] = [{ id: 'wall', name: 'Wall', edge: [{ x: -200, y: 300 }, { x: 200, y: 300 }], toward: { x: 0, y: 1 }, height: 150, depth: 40, runout: 100, taper: 0.1, where: '' }];
    const marks = goggleMarks({ ...base, wells, debris, cliffs });
    const of = (kind: string) => marks.filter((m) => m.kind === kind);
    expect(of('well')).toHaveLength(GOGGLE_SCAN.most.well);
    expect(of('well').every((m) => m.y > 0)).toBe(true);
    expect(of('well').map((m) => m.far)).toEqual([...of('well').map((m) => m.far)].sort((a, b) => a - b));
    // A log across the way is downfall; a buried log the snow has covered and a stump are not.
    expect(of('downfall').map((m) => m.key)).toEqual(['down:1']);
    expect(of('downfall')[0].x).toBeCloseTo(0, 5);
    expect(of('cliff')).toHaveLength(1);
    expect(of('cliff')[0].label).toBe('Cliff · 30 m · too big');
  });

  it('calls only a jump come at from its run-in, and a run of lips once', () => {
    const features = [lip('ahead', 0, 120, 40), lip('next-to', 25, 125, 40), lip('behind', 0, -60, 40), lip('mogul', 0, 80, 10, { mogul: true }), lip('sideways', 60, 150, 40, { forward: { x: 1, y: 0 } })];
    const marks = goggleMarks({ ...base, features }).filter((m) => m.kind === 'jump');
    expect(marks.map((m) => m.key)).toEqual(['jump:ahead']);
    expect(marks[0].call).toBe('go');
    const slow = goggleMarks({ ...base, speed: 10, features: [lip('ahead', 0, 120, 40)] })[0];
    expect(slow.call).toBe('slow');
    expect(slow.label).toBe(`Too slow · ${Math.ceil(40 * 0.72)} km/h`);
  });

  it('marks what stands in the line being ridden, a trunk, a boulder or rock, and not what is off to one side or low', () => {
    const tree = { kind: 'tree' as const, pos: { x: 2, y: 120 }, r: 5.5 };
    const aside = { kind: 'tree' as const, pos: { x: 40, y: 60 }, r: 5.5 };
    const stump = { kind: 'stump' as const, pos: { x: 0, y: 50 }, r: 3, height: 0.8 };
    const boulder = { kind: 'boulder' as const, pos: { x: -6, y: 90 }, r: 12 };
    const line = (extra: Partial<typeof base> & { obstacles?: { kind: 'tree' | 'stump' | 'boulder'; pos: { x: number; y: number }; r: number; height?: number }[]; rockAt?: (p: { x: number; y: number }) => boolean }) =>
      goggleMarks({ ...base, ...extra }).filter((m) => m.kind === 'line');
    // The trunk dead ahead is marked; the one off to the side and the stump low enough to ride over are not.
    expect(line({ obstacles: [tree, aside, stump] }).map((m) => m.label)).toEqual(['Tree · in your line']);
    // The nearest of two in the line, and only that one.
    const both = line({ obstacles: [tree, boulder] });
    expect(both.map((m) => m.label)).toEqual(['Boulder · in your line']);
    expect(both[0].far).toBeCloseTo(90 - 12, 5);
    // Further off than the speed reaches, or barely moving, nothing yet.
    expect(line({ obstacles: [{ ...tree, pos: { x: 0, y: 250 } }], speed: 60 })).toHaveLength(0);
    expect(line({ obstacles: [tree], speed: 10 })).toHaveLength(0);
    // Rock across the way, nearer than the trunk: the rock.
    const rock = line({ obstacles: [tree], rockAt: (p) => p.y > 70 && p.y < 100 });
    expect(rock.map((m) => m.label)).toEqual(['Rocks · in your line']);
    expect(rock[0].far).toBeLessThan(80);
  });

  it('calls the next powder pillow up, small, and on a Tomas day says which jumps were his', () => {
    const features = [lip('pillow-1', 0, 60, 10, { mogul: true }), lip('pillow-2', 0, 110, 10, { mogul: true }), lip('pillow-far', 0, 200, 10, { mogul: true }), lip('step', 0, 150, 40)];
    const marks = goggleMarks({ ...base, features, tomasHit: new Set(['pillow-1', 'step']) });
    const pillows = marks.filter((m) => m.kind === 'pillow');
    expect(pillows.map((m) => m.key)).toEqual(['pillow:pillow-1']);
    expect(pillows[0].label).toBe("Pillow · Green light · Tomas's jump");
    expect(pillows[0].call).toBe('go');
    const jumps = marks.filter((m) => m.kind === 'jump');
    expect(jumps.map((m) => m.label)).toEqual(["Green light · Tomas's jump"]);
    // Not his, no word of him; and none past the pillows' reach.
    expect(goggleMarks({ ...base, features: [lip('pillow-2', 0, 110, 10, { mogul: true })] })[0].label).toBe('Pillow · Green light');
    expect(goggleMarks({ ...base, features: [lip('pillow-far', 0, GOGGLE_SCAN.reach.pillow + 20, 10, { mogul: true })] })).toHaveLength(0);
  });

  it('looks only ahead of the eyes', () => {
    expect(inCone({ x: 0, y: 0 }, 0, { x: 10, y: 1 })).toBe(true);
    expect(inCone({ x: 0, y: 0 }, 0, { x: -10, y: 1 })).toBe(false);
  });

  it("finds Titan Mountain's tree wells near a point, as the rules have them", () => {
    const tree = titanScenery().find((q) => hasWell(q))!;
    expect(tree).toBeTruthy();
    const near = titanWellsNear({ x: tree.pos.x + 30, y: tree.pos.y }, 100);
    const it = near.find((w) => w.pos === tree.pos);
    expect(it?.r).toBe(wellRadius(tree));
    expect(near.every((w) => Math.hypot(w.pos.x - tree.pos.x - 30, w.pos.y - tree.pos.y) <= 100)).toBe(true);
    // Titan's big walls are all too big to ride.
    expect(TITAN_CLIFFS.length).toBeGreaterThan(0);
  });
});

describe("First-Person: what Moxie's nose has", () => {
  const squirrel = (id: number, x: number, y: number, treed = false) => ({ id, pos: { x, y }, treed, height: treed ? 30 : 0 });

  it('tracks several squirrels at once from a long way off, those still on the snow first', () => {
    const squirrels = [squirrel(1, 0, 700, true), squirrel(2, 0, 600), ...Array.from({ length: 8 }, (_, i) => squirrel(10 + i, 0, 100 + i * 50)), squirrel(99, 0, 2000)];
    const marks = dogSense({ at: { x: 0, y: 0 }, squirrels, victims: [], lead: null, tomas: null, bottom: null });
    expect(marks).toHaveLength(DOG_SENSE.most.squirrel);
    expect(marks.every((m) => m.kind === 'squirrel' && !m.treed)).toBe(true);
    expect(marks.some((m) => m.key === 'sq:99')).toBe(false);
    expect(marks[0].far).toBe(100);
  });

  it('picks out someone not all the way under the snow, and not someone who is', () => {
    const victims = [{ id: 1, pos: { x: 0, y: 300 }, showing: true, name: 'A' }, { id: 2, pos: { x: 0, y: 200 }, showing: false, name: 'B' }];
    const marks = dogSense({ at: { x: 0, y: 0 }, squirrels: [], victims, lead: null, tomas: null, bottom: null });
    expect(marks.map((m) => m.key)).toEqual(['v:1']);
  });

  it('always knows where the Lead, Tomas and the bottom are', () => {
    const marks = dogSense({ at: { x: 0, y: 0 }, squirrels: [], victims: [], lead: { x: 5000, y: 0 }, tomas: { x: 0, y: 9000 }, bottom: { x: 1, y: 1 } });
    expect(marks.map((m) => m.kind)).toEqual(['lead', 'tomas', 'bottom']);
    // Right beside her, the Lead needs no pointer.
    expect(dogSense({ at: { x: 0, y: 0 }, squirrels: [], victims: [], lead: { x: 3, y: 0 }, tomas: null, bottom: null })).toEqual([]);
    expect(senseMetres(50)).toBe('10 m');
    expect(senseMetres(2591)).toBe('520 m');
  });
});

describe('Goggles on the go, and bare eyes in the wind', () => {
  it('steps Down, Up, Auto and round again', () => {
    expect(nextGoggles('on')).toBe('off');
    expect(nextGoggles('off')).toBe('auto');
    expect(nextGoggles('auto')).toBe('on');
    for (const mode of GOGGLES_MODES) expect(GOGGLES_MODES).toContain(nextGoggles(mode));
  });

  it('is hard to see riding with the goggles up, harder fast, windy and snowing, and clear with them down or stopped', () => {
    const calm = { up: true, riding: true, speed: 20, windKmh: 5, snow: 0 };
    expect(bareEyes({ ...calm, up: false })).toBe(0);
    expect(bareEyes({ ...calm, riding: false })).toBe(0);
    const slow = bareEyes(calm);
    expect(slow).toBeGreaterThanOrEqual(BARE_EYES.base);
    expect(bareEyes({ ...calm, speed: 160 })).toBeGreaterThan(slow);
    expect(bareEyes({ ...calm, windKmh: 50 })).toBeGreaterThan(slow);
    expect(bareEyes({ ...calm, snow: 1 })).toBeGreaterThan(slow);
    expect(bareEyes({ up: true, riding: true, speed: 999, windKmh: 999, snow: 9 })).toBe(1);
    expect(bareEyesLook(0)).toEqual({ haze: 0, blur: 0 });
    const worst = bareEyesLook(1);
    expect(worst.haze).toBeCloseTo(BARE_EYES.haze, 5);
    expect(worst.blur).toBeCloseTo(BARE_EYES.blur, 5);
  });

  it('gets bad quickly once riding and clears more slowly', () => {
    const worse = easeBareEyes(0, 1, 0.5);
    const better = 1 - easeBareEyes(1, 0, 0.5);
    expect(worse).toBeGreaterThan(better);
  });

  it('gives every lens a colour to look through, darker for the dark one', () => {
    for (const tint of LENS_TINTS) expect(lensView(tint, 0.5).multiply).toMatch(/^#[0-9a-f]{6}$/);
    expect(lensView('dark').keeps).toBeLessThan(lensView('blue').keeps);
    // The photochromic lens darkens in bright light.
    expect(lensView('photochromic', 1).keeps).toBeLessThan(lensView('photochromic', 0).keeps);
  });
});

describe('The lens: pointers and words', () => {
  it('points at a mark off the lens from its edge, and along the bottom for one behind', () => {
    const right = edgePointer({ x: 2000, y: 300, depth: 50, visible: false }, 800, 600);
    expect(right.x).toBeGreaterThan(400);
    expect(Math.abs(right.y - 300)).toBeLessThan(5);
    const behind = edgePointer({ x: 400, y: 100, depth: -20, visible: false }, 800, 600);
    expect(behind.y).toBeGreaterThan(300);
  });

  it('lifts a label clear of one already on the lens', () => {
    const first = placeLabel(80, 14, 100, 200);
    const second = placeLabel(80, 14, 110, 200);
    expect(first).toBe(200);
    expect(second).toBeLessThanOrEqual(200 - 14);
  });
});
