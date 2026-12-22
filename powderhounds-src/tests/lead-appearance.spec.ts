// Choose Your Lead: the female Lead or the male Lead, and the patrol's goggles up or down. How they look and nothing
// else. The value is checked wherever it comes in, both Leads are built on the one rig and move by the one set of
// poses, and no rule of the shift can see what is chosen.
import { afterEach, describe, expect, it } from 'vitest';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import {
  DEFAULT_GOGGLES, DEFAULT_LEAD_APPEARANCE, DEFAULT_LENS, GOGGLES_MODES, LEAD_APPEARANCES, LEAD_APPEARANCE_NAME, LENS_NAME, LENS_TINTS, appearanceStamp,
  drawnAs, goggles, gogglesOf, leadAppearance, leadAppearanceOf, lens, lensLight, lensOf, lensShades, setGoggles, setLeadAppearance, setLens, setLensLight,
} from '../src/game/characters/appearance';
import { gogglesDown, lookStamp, riderJoints, solidRider, type RiderPose } from '../src/game/characters/rider-art';
import { MissionSim } from '../src/sim/mission';
import { DEFAULT_SEED } from '../src/sim/scenario';

afterEach(() => {
  setLeadAppearance(DEFAULT_LEAD_APPEARANCE);
  setGoggles(DEFAULT_GOGGLES);
  setLens(DEFAULT_LENS);
  setLensLight(1);
});

/** How far forward of the middle of the head anything of a figure standing at `angle` reaches, at the height of the eyes and up on the helmet. */
function reach(look: 'lead' | 'tomas', angle: number): { eyes: number; helmet: number } {
  const head = riderJoints(look, 'ski', angle, 'stand', 0.3, 0).head;
  let eyes = -Infinity;
  let helmet = -Infinity;
  solidRider({
    tri(a, b, c) {
      for (const p of [a, b, c]) {
        const ahead = (p.x - head.x) * Math.cos(angle) + (p.y - head.y) * Math.sin(angle);
        const up = p.z - head.z;
        if (up > -1.2 && up < 1.3) eyes = Math.max(eyes, ahead);
        if (up > 1.9 && up < 3.9) helmet = Math.max(helmet, ahead);
      }
    },
  }, look, 'ski', angle, 'stand', 0.3, 0);
  return { eyes, helmet };
}

/** How bright a colour is, 0..1: `#rrggbb` or `rgb(r, g, b)`. */
function luma(colour: string): number {
  const [r, g, b] = colour.startsWith('#')
    ? [1, 3, 5].map((i) => Number.parseInt(colour.slice(i, i + 2), 16))
    : colour.slice(colour.indexOf('(') + 1, -1).split(',').map(Number);
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

/**
 * A face, measured on the solid figure standing at `angle` with its goggles up: how far apart the middles of its eyes
 * are (the whites and the light in them, left and right of the middle of the face), and how far forward anything
 * reaches at the tip of the nose and at the mouth.
 */
function faceOf(look: 'lead' | 'tomas', angle: number): { apart: number; eyes: number; nose: number; mouth: number } {
  const head = riderJoints(look, 'ski', angle, 'stand', 0.3, 0).head;
  const fx = Math.cos(angle);
  const fy = Math.sin(angle);
  const left: number[] = [];
  const right: number[] = [];
  let nose = -Infinity;
  let mouth = -Infinity;
  solidRider({
    tri(a, b, c, _na, _nb, _nc, colour) {
      const x = (a.x + b.x + c.x) / 3 - head.x;
      const y = (a.y + b.y + c.y) / 3 - head.y;
      const z = (a.z + b.z + c.z) / 3 - head.z;
      if (z > -0.5 && z < 0.9 && x * fx + y * fy > 2.5 && luma(colour) > 0.85) (y * fx - x * fy < 0 ? left : right).push(y * fx - x * fy);
      for (const p of [a, b, c]) {
        const ahead = (p.x - head.x) * fx + (p.y - head.y) * fy;
        const up = p.z - head.z;
        if (up > -1.65 && up < -1.3) nose = Math.max(nose, ahead);
        if (up > -3.0 && up < -2.4) mouth = Math.max(mouth, ahead);
      }
    },
  }, look, 'ski', angle, 'stand', 0.3, 0);
  const mean = (l: number[]): number => l.reduce((t, n) => t + n, 0) / l.length;
  return { apart: mean(right) - mean(left), eyes: Math.min(left.length, right.length), nose, mouth };
}

/** Every triangle of a solid figure, as numbers, and the colours it is painted in. */
function solid(look: 'lead' | 'tomas', pose: RiderPose = 'stand'): { tris: number; colours: Set<string>; top: number } {
  let tris = 0;
  let top = -Infinity;
  const colours = new Set<string>();
  solidRider({
    tri(a, b, c, _na, _nb, _nc, colour) {
      tris++;
      top = Math.max(top, a.z, b.z, c.z);
      colours.add(colour);
    },
  }, look, 'ski', -Math.PI / 2, pose, 0.3, 0);
  return { tris, colours, top };
}

describe('the Lead appearance', () => {
  it('is the female Lead or the male Lead, and anything else is the female Lead', () => {
    expect(LEAD_APPEARANCES).toEqual(['female', 'male']);
    expect(DEFAULT_LEAD_APPEARANCE).toBe('female');
    expect(LEAD_APPEARANCE_NAME).toEqual({ female: 'Female Lead', male: 'Male Lead' });
    expect(leadAppearanceOf('male')).toBe('male');
    expect(leadAppearanceOf('female')).toBe('female');
    for (const junk of [undefined, null, '', 'MALE', 'Male', ' male', 'goblin', 1, 0, true, {}, ['male']]) expect(leadAppearanceOf(junk)).toBe('female');
  });

  it('tells a cache when it changes, and only then', () => {
    const start = appearanceStamp();
    expect(setLeadAppearance('female')).toBe(false);
    expect(appearanceStamp()).toBe(start);
    expect(setLeadAppearance('male')).toBe(true);
    expect(leadAppearance()).toBe('male');
    expect(appearanceStamp()).toBe(start + 1);
    expect(setLeadAppearance('nonsense')).toBe(true);
    expect(leadAppearance()).toBe('female');
    expect(appearanceStamp()).toBe(start + 2);
  });

  it('can be drawn either way for the title cards without changing the choice or the stamp', () => {
    setLeadAppearance('male');
    const stamp = appearanceStamp();
    expect(drawnAs('female', () => lookStamp('lead'))).toBe('lead-female');
    expect(leadAppearance()).toBe('male');
    expect(appearanceStamp()).toBe(stamp);
    expect(() => drawnAs('female', () => { throw new Error('mid-draw'); })).toThrow('mid-draw');
    expect(leadAppearance()).toBe('male');
  });

  it('keys a drawing of the Lead by which Lead it is, and nobody else\'s', () => {
    setLeadAppearance('female');
    expect(lookStamp('lead')).toBe('lead-female');
    setLeadAppearance('male');
    expect(lookStamp('lead')).toBe('lead-male');
    for (const look of ['tomas', 'ines', 0, 3, 'moxie'] as const) expect(lookStamp(look)).toBe(String(look));
  });
});

describe('both Leads on one rig', () => {
  const POSES: RiderPose[] = ['stand', 'walk', 'ready', 'ride', 'tuck', 'push', 'air', 'carve', 'brake', 'probe', 'shovel', 'fall', 'radio', 'sled', 'seated', 'drive', 'saw'];

  /** Every joint of both, in one pose. */
  const pair = (equipment: 'foot' | 'ski' | 'board', pose: RiderPose, angle: number, phase: number) => {
    setLeadAppearance('female');
    const female = riderJoints('lead', equipment, angle, pose, phase, 0.3);
    setLeadAppearance('male');
    const male = riderJoints('lead', equipment, angle, pose, phase, 0.3);
    return { female, male };
  };
  const joints = (j: ReturnType<typeof riderJoints>) =>
    [j.hips, j.chest, j.head, ...j.soles, ...j.knees, ...j.hands, ...j.tips.filter((t) => t !== null)];
  const gap = (a: { x: number; y: number; z: number }, b: { x: number; y: number; z: number }) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

  it('stand, ride, dig and fall in the same poses on the same snow, she a little smaller: one skeleton, one set of animations', () => {
    for (const equipment of ['foot', 'ski', 'board'] as const) {
      for (const pose of POSES) {
        for (const angle of [0, 1.1, 2.6, -2]) {
          for (const phase of [0, 0.37, 0.81]) {
            const { female, male } = pair(equipment, pose, angle, phase);
            const her = joints(female);
            const his = joints(male);
            // The same joints, none more or less: a pole tip for a pole tip.
            expect(her.length).toBe(his.length);
            // The same footing: both soles at the same height on the snow, and on skis or a board on the same bindings.
            for (const i of [0, 1]) {
              expect(female.soles[i].z).toBeCloseTo(male.soles[i].z, 9);
              if (equipment !== 'foot') expect(gap(female.soles[i], male.soles[i])).toBeLessThan(1e-9);
              else expect(gap(female.soles[i], male.soles[i])).toBeLessThan(0.3);
            }
            // The same pose at her own size: every joint within a few units of his.
            for (let i = 0; i < her.length; i++) expect(gap(her[i], his[i])).toBeLessThan(3);
          }
        }
      }
    }
  });

  it('move the same way through every animation', () => {
    for (const equipment of ['foot', 'ski', 'board'] as const) {
      for (const pose of POSES) {
        const a = pair(equipment, pose, 1.1, 0);
        const b = pair(equipment, pose, 1.1, 0.37);
        const herJoints = [joints(a.female), joints(b.female)];
        const hisJoints = [joints(a.male), joints(b.male)];
        for (let i = 0; i < herJoints[0].length; i++) {
          const her = { x: herJoints[1][i].x - herJoints[0][i].x, y: herJoints[1][i].y - herJoints[0][i].y, z: herJoints[1][i].z - herJoints[0][i].z };
          const his = { x: hisJoints[1][i].x - hisJoints[0][i].x, y: hisJoints[1][i].y - hisJoints[0][i].y, z: hisJoints[1][i].z - hisJoints[0][i].z };
          const hers = Math.hypot(her.x, her.y, her.z);
          const him = Math.hypot(his.x, his.y, his.z);
          // A joint that moves for him moves for her, the same way and about as far: at her size a little less far,
          // least of all a hand driving a pole back, where her shorter reach makes the stroke about four fifths of his.
          if (him < 0.5) { expect(hers).toBeLessThan(0.6); continue; }
          expect((her.x * his.x + her.y * his.y + her.z * his.z) / (hers * him), `${equipment} ${pose} joint ${i}`).toBeGreaterThan(0.95);
          expect(hers / him, `${equipment} ${pose} joint ${i}`).toBeGreaterThan(0.78);
          expect(hers / him, `${equipment} ${pose} joint ${i}`).toBeLessThan(1.1);
        }
      }
    }
  });

  it('stands her a little shorter than him', () => {
    for (const equipment of ['foot', 'ski', 'board'] as const) {
      const { female, male } = pair(equipment, 'stand', 1.1, 0);
      expect(female.head.z / male.head.z).toBeGreaterThan(0.92);
      expect(female.head.z / male.head.z).toBeLessThan(0.97);
    }
  });

  it('are two different people in the one uniform: her long hair, his stubble, the same helmet and jacket', () => {
    setLeadAppearance('female');
    const female = solid('lead');
    setLeadAppearance('male');
    const male = solid('lead');
    // Her long hair is meshes of its own; his stubble is painted on his face.
    expect(female.tris).toBeGreaterThan(male.tris);
    // The top of her helmet a little lower than his: she is the shorter of the two.
    expect(female.top / male.top).toBeGreaterThan(0.92);
    expect(female.top / male.top).toBeLessThan(0.98);
    const shared = [...female.colours].filter((c) => male.colours.has(c));
    expect(shared.length).toBeGreaterThan(female.colours.size * 0.6);
    expect([...female.colours].some((c) => !male.colours.has(c))).toBe(true);
    expect([...male.colours].some((c) => !female.colours.has(c))).toBe(true);
  });

  it('leaves everyone else as they are', () => {
    setLeadAppearance('female');
    const tomas = solid('tomas', 'radio');
    setLeadAppearance('male');
    expect(solid('tomas', 'radio')).toEqual(tomas);
  });
});

describe('the patrol\'s goggles', () => {
  it('are on, auto or off, start on, and anything else is on', () => {
    expect(GOGGLES_MODES).toEqual(['on', 'auto', 'off']);
    expect(DEFAULT_GOGGLES).toBe('on');
    expect(goggles()).toBe('on');
    for (const mode of GOGGLES_MODES) expect(gogglesOf(mode)).toBe(mode);
    for (const junk of [undefined, null, '', 'ON', 'down', 1, true, {}]) expect(gogglesOf(junk)).toBe('on');
    const stamp = appearanceStamp();
    expect(setGoggles('on')).toBe(false);
    expect(appearanceStamp()).toBe(stamp);
    expect(setGoggles('auto')).toBe(true);
    expect(goggles()).toBe('auto');
    expect(appearanceStamp()).toBe(stamp + 1);
    expect(setGoggles('sideways')).toBe(true);
    expect(goggles()).toBe('on');
  });

  it('are down all the time on, up all the time off, and on auto down to ride and saw and up the rest of the time', () => {
    const riding: RiderPose[] = ['ready', 'ride', 'tuck', 'push', 'kick', 'air', 'turn', 'carve', 'brake', 'stop', 'fall', 'recover', 'saw'];
    const still: RiderPose[] = ['stand', 'walk', 'regroup', 'assist', 'probe', 'shovel', 'radio', 'sled', 'inspect', 'seated', 'aboard', 'drive', 'doze'];
    for (const pose of [...riding, ...still]) expect(gogglesDown(pose), pose).toBe(true);
    setGoggles('auto');
    for (const pose of riding) expect(gogglesDown(pose), pose).toBe(true);
    for (const pose of still) expect(gogglesDown(pose), pose).toBe(false);
    setGoggles('on');
    for (const pose of [...riding, ...still]) expect(gogglesDown(pose)).toBe(true);
    setGoggles('off');
    for (const pose of [...riding, ...still]) expect(gogglesDown(pose)).toBe(false);
  });

  it('are drawn down or up on the Leads and Tomas, and keep a drawing of them apart', () => {
    for (const look of ['lead', 'tomas'] as const) {
      for (const as of look === 'lead' ? (['female', 'male'] as const) : (['male'] as const)) {
        setLeadAppearance(as);
        setGoggles('off');
        const up = solid(look);
        setGoggles('on');
        const on = solid(look);
        setGoggles('auto');
        // Standing on auto they are up; riding on auto they are down.
        expect(solid(look)).toEqual(up);
        setGoggles('on');
        const carving = solid(look, 'carve');
        setGoggles('auto');
        expect(solid(look, 'carve')).toEqual(carving);
        // Down, the eyes are behind the lens; up, the lens is on the helmet and the eyes show. Either way it is the
        // same lens, in the wearer's own mirror colour.
        expect([...up.colours].some((c) => !on.colours.has(c))).toBe(true);
        const coat = lensShades(look === 'lead' ? '#f0875f' : '#eac06d');
        for (const shade of [coat.face, coat.sky, coat.foot]) {
          expect(on.colours.has(shade), shade).toBe(true);
          expect(up.colours.has(shade), shade).toBe(true);
        }
        // On or off the same height to the top of the helmet: the goggles are on the head, not on top of it.
        expect(on.top).toBeCloseTo(up.top, 6);
      }
    }
    // A drawing kept of either is kept apart from the other, and guests are not touched.
    setLeadAppearance('female');
    setGoggles('on');
    expect(lookStamp('lead')).toBe('lead-female');
    expect(lookStamp('tomas')).toBe('tomas');
    expect(lookStamp(3)).toBe('3');
    setGoggles('auto');
    expect(lookStamp('lead')).toBe('lead-female-goggles-auto');
    expect(lookStamp(3)).toBe('3');
    setGoggles('off');
    expect(lookStamp('tomas')).toBe('tomas-goggles-off');
  });

  it('stand well off the face down, and off the helmet up: a piece of their own, not paint', () => {
    for (const look of ['lead', 'tomas'] as const) {
      for (const as of look === 'lead' ? (['female', 'male'] as const) : (['male'] as const)) {
        setLeadAppearance(as);
        for (const angle of [-Math.PI / 2, 0.7, 2.6]) {
          setGoggles('off');
          const up = reach(look, angle);
          setGoggles('on');
          const down = reach(look, angle);
          // Down, the lens is most of a unit proud of the face; up, as far proud of the helmet.
          expect(down.eyes, `${look} ${as} ${angle}`).toBeGreaterThan(up.eyes + 0.7);
          expect(up.helmet, `${look} ${as} ${angle}`).toBeGreaterThan(down.helmet + 0.5);
        }
      }
    }
  });

  it('leave the skeleton alone', () => {
    setGoggles('off');
    const up = riderJoints('lead', 'ski', 1.1, 'carve', 0.37, 0.3);
    setGoggles('on');
    expect(riderJoints('lead', 'ski', 1.1, 'carve', 0.37, 0.3)).toEqual(up);
  });
});

describe('the patrol\'s faces', () => {
  it('have their eyes set well apart, an eye\'s width between them, and a nose that stands out of the face', () => {
    setGoggles('off');
    for (const look of ['lead', 'tomas'] as const) {
      for (const as of look === 'lead' ? (['female', 'male'] as const) : (['male'] as const)) {
        setLeadAppearance(as);
        for (const angle of [-Math.PI / 2, 0.7, 2.6]) {
          const face = faceOf(look, angle);
          const label = `${look} ${as} ${angle}`;
          // Both eyes drawn, their middles about a third of the head's width apart (4.4 either side of its middle).
          expect(face.eyes, label).toBeGreaterThan(3);
          expect(face.apart, label).toBeGreaterThan(2.6);
          expect(face.apart, label).toBeLessThan(3.4);
          // The tip of the nose stands out past the mouth and chin below it.
          expect(face.nose, label).toBeGreaterThan(face.mouth + 0.25);
        }
      }
    }
  });
});

describe('the patrol\'s lenses', () => {
  it('are a mirror, dark, photochromic or ice blue, start a mirror, and anything else is a mirror', () => {
    expect(LENS_TINTS).toEqual(['mirror', 'dark', 'photochromic', 'blue']);
    expect(DEFAULT_LENS).toBe('mirror');
    expect(lens()).toBe('mirror');
    expect(LENS_NAME).toEqual({ mirror: 'Mirror', dark: 'Dark', photochromic: 'Photochromic', blue: 'Ice Blue' });
    for (const tint of LENS_TINTS) expect(lensOf(tint)).toBe(tint);
    for (const junk of [undefined, null, '', 'MIRROR', 'smoke', 1, true, {}]) expect(lensOf(junk)).toBe('mirror');
    const stamp = appearanceStamp();
    expect(setLens('mirror')).toBe(false);
    expect(appearanceStamp()).toBe(stamp);
    expect(setLens('dark')).toBe(true);
    expect(lens()).toBe('dark');
    expect(appearanceStamp()).toBe(stamp + 1);
    expect(setLens('rose')).toBe(true);
    expect(lens()).toBe('mirror');
  });

  it('are tinted dark, each mirror in its wearer\'s colour, and a photochromic lens darker the brighter the light', () => {
    const lead = '#eca148';
    const tomas = '#eac06d';
    const mirror = lensShades(lead);
    // The mirror is the wearer's own, darker in the middle than its colour and catching the light at the top.
    expect(lensShades(tomas).face).not.toBe(mirror.face);
    expect(luma(mirror.face)).toBeLessThan(luma(lead));
    expect(luma(mirror.sky)).toBeGreaterThan(luma(mirror.face));
    setLens('dark');
    const dark = lensShades(lead);
    // Smoke is smoke whoever wears it, and darker than any mirror.
    expect(lensShades(tomas)).toEqual(dark);
    expect(luma(dark.face)).toBeLessThan(0.2);
    expect(luma(dark.face)).toBeLessThan(luma(mirror.face));
    setLens('photochromic');
    const sun = lensShades(lead).face;
    setLensLight(0);
    const night = lensShades(lead).face;
    setLensLight(0.5);
    const flat = lensShades(lead).face;
    expect(luma(sun)).toBeLessThan(luma(flat));
    expect(luma(flat)).toBeLessThan(luma(night));
    expect(luma(sun)).toBeLessThan(0.25);
    expect(luma(night)).toBeGreaterThan(0.6);
  });

  it('take the light in quarters, move only once it is well past one, and only a photochromic lens is drawn again', () => {
    expect(lensLight()).toBe(1);
    const stamp = appearanceStamp();
    // A mirror or smoke lens does not change with the light: the light is kept, the drawings are not touched.
    expect(setLensLight(0.3)).toBe(false);
    expect(lensLight()).toBe(0.25);
    expect(appearanceStamp()).toBe(stamp);
    setLens('photochromic');
    const set = appearanceStamp();
    // Not far enough from a quarter to move it, either way.
    expect(setLensLight(0.4)).toBe(false);
    expect(setLensLight(0.1)).toBe(false);
    expect(lensLight()).toBe(0.25);
    expect(appearanceStamp()).toBe(set);
    expect(setLensLight(0.48)).toBe(true);
    expect(lensLight()).toBe(0.5);
    expect(appearanceStamp()).toBe(set + 1);
    expect(setLensLight(Number.NaN)).toBe(true);
    expect(lensLight()).toBe(1);
    expect(setLensLight(-5)).toBe(true);
    expect(lensLight()).toBe(0);
  });

  it('are drawn on the Leads and Tomas, keep a drawing of each apart, and leave guests and the skeleton alone', () => {
    for (const look of ['lead', 'tomas'] as const) {
      const mirror = solid(look, 'carve');
      setLens('dark');
      const dark = solid(look, 'carve');
      setLens('mirror');
      expect(dark.tris).toBe(mirror.tris);
      expect([...dark.colours].some((c) => !mirror.colours.has(c))).toBe(true);
      expect(dark.top).toBe(mirror.top);
    }
    const guest = (): string[] => {
      const out: string[] = [];
      solidRider({ tri(a, b, c, _na, _nb, _nc, colour) { out.push(`${a.x},${a.y},${a.z},${b.z},${c.z},${colour}`); } }, 3, 'ski', 0.4, 'carve', 0.3, 0);
      return out;
    };
    const before = guest();
    setLens('photochromic');
    setLensLight(0);
    expect(guest()).toEqual(before);
    expect(lookStamp('lead')).toBe('lead-female-lens-photochromic-0');
    expect(lookStamp('tomas')).toBe('tomas-lens-photochromic-0');
    expect(lookStamp(3)).toBe('3');
    setLens('dark');
    setGoggles('off');
    expect(lookStamp('lead')).toBe('lead-female-goggles-off-lens-dark');
    setLens('mirror');
    setGoggles('on');
    expect(lookStamp('lead')).toBe('lead-female');
    const joints = riderJoints('tomas', 'ski', 0.8, 'turn', 0.2, -0.2);
    setLens('dark');
    expect(riderJoints('tomas', 'ski', 0.8, 'turn', 0.2, -0.2)).toEqual(joints);
  });
});

describe('the shift never sees the choice', () => {
  it('no rule of the simulation reads the appearance', () => {
    const files: string[] = [];
    const walk = (dir: string): void => {
      for (const name of readdirSync(dir)) {
        const path = join(dir, name);
        if (statSync(path).isDirectory()) walk(path);
        else if (path.endsWith('.ts')) files.push(path);
      }
    };
    walk(join(__dirname, '..', 'src', 'sim'));
    expect(files.length).toBeGreaterThan(50);
    for (const file of files) {
      const text = readFileSync(file, 'utf8');
      expect(text, file).not.toMatch(/characters\/appearance|leadAppearance|leadLook|gogglesDown|setGoggles|gogglesOf|setLens|lensOf|lensShades|lensGlare/);
    }
  });

  it('runs the same shift to the same numbers with either Lead chosen', () => {
    const run = (look: 'female' | 'male'): string => {
      setLeadAppearance(look);
      setGoggles(look === 'female' ? 'on' : 'off');
      const sim = new MissionSim(DEFAULT_SEED);
      for (let i = 0; i < 900; i++) sim.step(1 / 30);
      return JSON.stringify(sim.state);
    };
    expect(run('male')).toBe(run('female'));
  });
});
