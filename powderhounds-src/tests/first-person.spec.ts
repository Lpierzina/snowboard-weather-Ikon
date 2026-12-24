import { describe, expect, it } from 'vitest';
import { EYES, blendAngle, easeLook, eyeShot, gradeAlong } from '../src/game/chase/eyes';
import { FIGURE } from '../src/game/figure-scale';
import { GOGGLE_SCAN, JUMP_WORDS, callJump, goggleMarks, inCone } from '../src/game/chase/goggle-marks';
import { DOG_SENSE, dogSense, senseMetres } from '../src/game/chase/dog-sense';
import { BARE_EYES, BRIDGE, TIPS, bareEyes, bareEyesLook, drawDogEyes, drawTips, easeBareEyes, edgePointer, placeLabel, tipsLayout, type LensFrame } from '../src/game/chase/goggle-view';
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

  it("has the Lead's eyes a fifth higher than they first were, upright and in a tuck", () => {
    // A play-test on a phone found the view too low at 31 and 21 (follow-size units): they are raised by a fifth.
    expect(EYES.lead.stand).toBeGreaterThanOrEqual(31 * FIGURE.follow * 1.19);
    expect(EYES.lead.tuck).toBeGreaterThanOrEqual(21 * FIGURE.follow * 1.19);
    expect(EYES.lead.tuck).toBeLessThan(EYES.lead.stand);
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

describe("First-Person: Moxie's nose and ears, better at finding", () => {
  const at = { x: 0, y: 0 };
  const none = { victims: [], lead: null, tomas: null, bottom: null };
  const q = (id: number, x: number, y: number, more: { treed?: boolean; running?: boolean; goal?: { x: number; y: number } } = {}) =>
    ({ id, pos: { x, y }, treed: !!more.treed, height: 0, running: more.running, goal: more.goal ?? null });

  it('picks the squirrel to go after: the nearest on the snow, one ahead of her before one a little nearer behind', () => {
    const marks = dogSense({ at, ...none, facing: { x: 1, y: 0 }, squirrels: [q(1, -100, 0), q(2, 130, 0), q(3, 60, 0, { treed: true })] });
    const best = marks.filter((m) => m.best);
    expect(best.map((m) => m.key)).toEqual(['sq:2']);
    expect(marks[0].key).toBe('sq:2');
    // Facing the other way it is the other one.
    expect(dogSense({ at, ...none, facing: { x: -1, y: 0 }, squirrels: [q(1, -100, 0), q(2, 130, 0)] }).find((m) => m.best)?.key).toBe('sq:1');
    // Never one up a tree, and none at all when every one is treed.
    expect(dogSense({ at, ...none, squirrels: [q(3, 60, 0, { treed: true })] }).some((m) => m.best)).toBe(false);
  });

  it("always has the one to go after, however far: a squirrel past her nose's reach is still pointed at", () => {
    const marks = dogSense({ at, ...none, squirrels: [q(1, 0, DOG_SENSE.reach.squirrel + 900), q(2, 0, 120, { treed: true })] });
    const best = marks.find((m) => m.best);
    expect(best?.key).toBe('sq:1');
    expect(best!.far).toBe(DOG_SENSE.reach.squirrel + 900);
  });

  it('shows where the one she is after is running to, and only while it runs', () => {
    const running = dogSense({ at, ...none, squirrels: [q(1, 100, 0, { running: true, goal: { x: 180, y: 40 } })] });
    expect(running[0].run).toEqual({ x: 180, y: 40 });
    const sitting = dogSense({ at, ...none, squirrels: [q(1, 100, 0, { goal: { x: 180, y: 40 } })] });
    expect(sitting[0].run).toBeNull();
  });

  it('marks a sound on its bearing only, a set way out along it, never where it came from', () => {
    const marks = dogSense({ at, ...none, squirrels: [], heard: { toward: { x: 0, y: -1 }, loud: 0.7, word: 'Whistle' } });
    const sound = marks.find((m) => m.kind === 'sound')!;
    expect(sound.x).toBeCloseTo(0, 6);
    expect(sound.y).toBeCloseTo(-DOG_SENSE.bearing.sound, 6);
    expect(sound.strength).toBeCloseTo(0.7, 6);
    expect(sound.label).toBe('Whistle');
    expect(dogSense({ at, ...none, squirrels: [], heard: null }).some((m) => m.kind === 'sound')).toBe(false);
    expect(dogSense({ at, ...none, squirrels: [], heard: { toward: { x: 1, y: 0 }, loud: 0, word: 'Chirp' } }).some((m) => m.kind === 'sound')).toBe(false);
  });

  it('warms to a scent: nothing when faint, a bearing once the rules give one, warmer or colder, and dig right over them', () => {
    const scent = (strength: number, toward: { x: number; y: number } | null, trend = 0, under = false) =>
      dogSense({ at, ...none, squirrels: [], scent: { strength, toward, under, trend } }).find((m) => m.kind === 'scent');
    expect(scent(DOG_SENSE.faint / 2, null)).toBeUndefined();
    const vague = scent(0.2, null)!;
    expect([vague.x, vague.y, vague.label]).toEqual([0, 0, 'Scent']);
    const bearing = scent(0.5, { x: 1, y: 0 }, 0.05)!;
    // Out along the bearing a set way: the rules give a direction, not a place.
    expect(bearing.x).toBeCloseTo(DOG_SENSE.bearing.scent, 6);
    expect(bearing.run).toEqual({ x: 1, y: 0 });
    expect(bearing.label).toBe('Scent · warmer');
    expect(scent(0.5, { x: 1, y: 0 }, -0.05)!.label).toBe('Scent · colder');
    expect(scent(0.5, { x: 1, y: 0 }, DOG_SENSE.steady / 2)!.label).toBe('Scent');
    const over = scent(0.9, { x: 1, y: 0 }, 0, true)!;
    expect(over.dig).toBe(true);
    expect([over.x, over.y]).toEqual([0, 0]);
    expect(over.label).toMatch(/dig/);
  });

  it('draws all of it, in sight and out of it, without a throw, and the one to go after gets more than the rest', () => {
    let arcs = 0;
    let fills = 0;
    const target: Record<string, unknown> = {};
    const c = new Proxy(target, {
      get(t, key: string) {
        if (key in t) return t[key];
        if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop: () => {} });
        if (key === 'measureText') return (text: string) => ({ width: text.length * 6 });
        if (key === 'arc') return () => { arcs++; };
        if (key === 'fill') return () => { fills++; };
        return () => {};
      },
      set(t, key: string, value) { t[key] = value; return true; },
    }) as unknown as CanvasRenderingContext2D;
    // Looking north (-y): ahead is in sight, behind is not.
    const frame: LensFrame = {
      width: 800, height: 500, scale: 1, time: 3.2, reduced: false,
      project: (x, y, h) => ({ x: 400 + x * 2, y: 250 - h * 2 + Math.max(0, 300 + y) * 0.2, visible: y < 0 && Math.abs(x) < 200, depth: -y }),
    };
    const draw = (marks: ReturnType<typeof dogSense>): number => {
      arcs = 0;
      drawDogEyes(c, frame, marks, 1);
      return arcs;
    };
    const plain = draw(dogSense({ at, ...none, squirrels: [q(1, 10, -150)] }));
    expect(draw(dogSense({ at, ...none, squirrels: [q(1, 10, -150, { treed: true })] }))).toBeLessThan(plain);
    for (const y of [-150, 150]) {
      expect(() => draw(dogSense({
        at, ...none, lead: { x: 0, y: 500 }, squirrels: [q(1, 10, y, { running: true, goal: { x: 40, y: y - 60 } }), q(2, -20, y * 2)],
        heard: { toward: { x: 0, y: Math.sign(y) }, loud: 0.6, word: 'Chirp' },
        scent: { strength: 0.6, toward: { x: 0, y: Math.sign(y) }, under: false, trend: 0.1 },
      }))).not.toThrow();
    }
    expect(() => draw(dogSense({ at, ...none, squirrels: [], scent: { strength: 1, toward: null, under: true, trend: 0 } }))).not.toThrow();
    expect(fills).toBeGreaterThan(0);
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

describe("First-Person: the Lead's own skis or board", () => {
  const still = { lean: 0, tuck: 0, air: 0, speed: 0 };
  // Phones held upright and on their side, and a desktop window.
  const screens: [number, number][] = [[412, 915], [915, 412], [1280, 720]];

  it('shows two ski tips with skis on, one each side of the middle, a boot apart and closing toward their tips', () => {
    for (const [w, h] of screens) {
      const skis = tipsLayout(w, h, { gear: 'ski', ...still });
      expect(skis).toHaveLength(2);
      const [left, right] = skis;
      expect(left.base.x).toBeLessThan(w / 2);
      expect(right.base.x).toBeGreaterThan(w / 2);
      expect(left.tip.x).toBeLessThan(w / 2);
      expect(right.tip.x).toBeGreaterThan(w / 2);
      // They close in toward the tips, and the tips are narrower than where the skis leave the view.
      expect(right.tip.x - left.tip.x).toBeLessThan(right.base.x - left.base.x);
      for (const ski of skis) {
        expect(ski.tip.half).toBeLessThan(ski.base.half);
        // Up from the foot of the view, by the same share of the short side however the phone is held.
        expect(ski.base.y).toBeGreaterThanOrEqual(h);
        expect((h - ski.tip.y) / Math.min(w, h)).toBeCloseTo(TIPS.ski.up, 5);
      }
    }
  });

  it('shows one board, across the foot of the view, its nose up to one side, with a board on', () => {
    for (const [w, h] of screens) {
      const board = tipsLayout(w, h, { gear: 'board', ...still });
      expect(board).toHaveLength(1);
      const [deck] = board;
      // Regular: the tail off to the right, the nose up on the left; goofy the other way round.
      expect(deck.base.x).toBeGreaterThan(w / 2);
      expect(deck.tip.x).toBeLessThan(w / 2);
      expect(deck.tip.y).toBeLessThan(h);
      const goofy = tipsLayout(w, h, { gear: 'board', ...still, goofy: true })[0];
      expect(goofy.tip.x).toBeGreaterThan(w / 2);
      // A board is wider than a ski.
      expect(deck.tip.half).toBeGreaterThan(tipsLayout(w, h, { gear: 'ski', ...still })[0].tip.half);
    }
  });

  it('reaches the tips up past the nose bridge, so the bridge cannot be taken for a board nose', () => {
    for (const [w, h] of screens) {
      const bridgeTop = h - BRIDGE.high * Math.min(w, h);
      // The bridge is a low bump at the foot of the lens: on an upright phone it rises less than 3% of the height.
      if (h > w) expect(bridgeTop).toBeGreaterThan(h * 0.97);
      for (const ski of tipsLayout(w, h, { gear: 'ski', ...still })) expect(ski.tip.y).toBeLessThan(bridgeTop - 0.1 * Math.min(w, h));
      // The skis stand either side of it.
      const [left, right] = tipsLayout(w, h, { gear: 'ski', ...still });
      expect(left.base.x + left.base.half).toBeLessThan(w / 2);
      expect(right.base.x - right.base.half).toBeGreaterThan(w / 2);
    }
  });

  it('moves the tips with the ride: up in a tuck and in the air, across the view in a carve with the inside ski leading', () => {
    const [w, h] = [412, 915];
    const at = (input: Partial<Parameters<typeof tipsLayout>[2]>) => tipsLayout(w, h, { gear: 'ski', ...still, ...input });
    const stand = at({});
    expect(at({ tuck: 1 })[0].tip.y).toBeLessThan(stand[0].tip.y);
    expect(at({ air: TIPS.airFull })[0].tip.y).toBeLessThan(stand[0].tip.y);
    // Leaning right: the eyes look into the turn, so the tips swing left, and the right (inside) ski leads.
    const right = at({ lean: 1 });
    expect(right[0].tip.x).toBeLessThan(stand[0].tip.x);
    expect(right[1].tip.x).toBeLessThan(stand[1].tip.x);
    expect(right[1].tip.y).toBeLessThan(right[0].tip.y);
    // Even leaning all the way over, the skis do not cross.
    for (const lean of [-1, 1]) {
      const [l, r] = at({ lean, tuck: 1 });
      expect(r.tip.x - r.tip.half).toBeGreaterThan(l.tip.x + l.tip.half);
    }
    // Fast, they chatter a little; with reduced motion they hold still.
    const fast = { speed: TIPS.chatterFrom + 200 };
    expect(tipsLayout(w, h, { gear: 'ski', ...still, ...fast }, 0.37, true)[0].tip.y).toBe(stand[0].tip.y);
  });

  it('draws skis and a board without a throw, and takes the lens colour over them with the goggles down', () => {
    const calls: string[] = [];
    const target: Record<string, unknown> = {};
    const c = new Proxy(target, {
      get(t, key: string) {
        if (key in t) return t[key];
        if (key === 'createLinearGradient' || key === 'createRadialGradient') return () => ({ addColorStop: () => {} });
        return () => { calls.push(key); };
      },
      set(t, key: string, value) {
        if (key === 'globalCompositeOperation') calls.push(`mode:${value}`);
        t[key] = value;
        return true;
      },
    }) as unknown as CanvasRenderingContext2D;
    const frame: LensFrame = { width: 412, height: 915, scale: 1, time: 1, reduced: false, project: () => ({ x: 0, y: 0, depth: 0, visible: false }) };
    for (const gear of ['ski', 'board'] as const) {
      calls.length = 0;
      expect(() => drawTips(c, frame, { gear, lean: 0.4, tuck: 0.5, air: 0, speed: 120 }, null)).not.toThrow();
      // Each ski: its topsheet, the shovel at its tip and the binding's toe; the board: its deck.
      expect(calls.filter((k) => k === 'fill').length).toBe(gear === 'ski' ? 6 : 1);
      expect(calls).not.toContain('mode:multiply');
      calls.length = 0;
      drawTips(c, frame, { gear, lean: 0, tuck: 0, air: 0, speed: 0 }, 'rgb(255,190,120)');
      expect(calls).toContain('mode:multiply');
    }
  });
});
