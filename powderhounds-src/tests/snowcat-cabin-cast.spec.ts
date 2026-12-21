// The Snowcat Night's scenes up close: Moxie lying in the back of the machine as the same detailed dog she is on the
// snow, the people in it as the same solid figures, where the machine seats them, and the night's snow on the
// machine as rounded pillows, drifts and icicles rather than blocks.
import { describe, expect, it } from 'vitest';
import { DogMesh, type DogPose } from '../src/game/chase/dog';
import { FINISH } from '../src/game/chase/machine-mesh';
import { FigureBatch } from '../src/game/chase/rider-mesh';
import { CABIN_FIGURE, CAT_MAX_VERTICES, CAT_VERTEX, SnowcatMesh, cabinCast, type SnowcatBuild, type SnowcatCabin } from '../src/game/chase/snowcat';
import { riderJoints } from '../src/game/characters/rider-art';
import { DEFAULT_GOGGLES, DEFAULT_LENS, setGoggles, setLens } from '../src/game/characters/appearance';

const flat = (): number => 0;
const build = (over: Partial<SnowcatBuild>): SnowcatMesh => {
  const mesh = new SnowcatMesh();
  mesh.build({
    heading: 0, pitch: 0, roll: 0, compression: 0, bob: 0, trackLeft: 0, trackRight: 0, sink: 0, operator: 'lead', stickLeft: 0, stickRight: 0, sway: 0,
    blade: 0, door: 0, rearDoor: 0, brake: 0, lights: true, beacon: true, spin: 0, patient: false, towing: false, view: 'outside', low: false, ground: flat, ...over,
  });
  return mesh;
};

/** Moxie posed in `gait` and held there long enough for her to have settled into it. */
const dog = (gait: DogPose['gait']): DogMesh => {
  const mesh = new DogMesh();
  for (let i = 0; i < 120; i++) {
    mesh.build({ gait, phase: 0, speed: 0, jump: 0, rise: 0, time: i / 20, heading: 0, reduced: false, ground: flat, scale: CABIN_FIGURE.size, trick: null, ears: 0, ride: null });
  }
  return mesh;
};
const top = (mesh: { data: Float32Array; count: number }, stride: number): number => {
  let z = -Infinity;
  for (let i = 0; i < mesh.count; i++) z = Math.max(z, mesh.data[i * stride + 2]);
  return z;
};
/** How many of a mesh's vertices are painted exactly `rgb` (0..1). */
const painted = (mesh: { data: Float32Array; count: number }, stride: number, at: number, rgb: readonly number[]): number => {
  let n = 0;
  for (let i = 0; i < mesh.count; i++) {
    const o = i * stride + at;
    if (Math.abs(mesh.data[o] - rgb[0]) < 2e-3 && Math.abs(mesh.data[o + 1] - rgb[1]) < 2e-3 && Math.abs(mesh.data[o + 2] - rgb[2]) < 2e-3) n++;
  }
  return n;
};
const hex = (h: string): number[] => [parseInt(h.slice(1, 3), 16) / 255, parseInt(h.slice(3, 5), 16) / 255, parseInt(h.slice(5, 7), 16) / 255];

describe('the Snowcat Night: Moxie lying in the back', () => {
  it('lies down on her chest, head up and watching, and asleep lower still with her chin down and her eyes shut', () => {
    const standing = dog('idle');
    const down = dog('down');
    const asleep = dog('sleep');
    // Down she is well under her standing height; asleep, lower again, with her nose all but on the floor.
    expect(top(down, 9)).toBeLessThan(top(standing, 9) - 6);
    expect(top(asleep, 9)).toBeLessThan(top(down, 9) - 4);
    expect(down.nose.z).toBeLessThan(standing.nose.z - 4);
    expect(down.nose.z).toBeGreaterThan(8);
    expect(asleep.nose.z).toBeLessThan(3);
    // Awake her eyes catch the dome lamp; asleep, their lids are shut over them and there is no glint at all.
    const glint = hex('#fdfbf5');
    expect(painted(down, 9, 6, glint)).toBeGreaterThan(0);
    expect(painted(asleep, 9, 6, glint)).toBe(0);
    // She breathes: lying still, the mesh moves a little from one moment to the next.
    const a = new DogMesh();
    const b = new DogMesh();
    for (let i = 0; i < 120; i++) {
      a.build({ gait: 'down', phase: 0, speed: 0, jump: 0, rise: 0, time: i / 20, heading: 0, reduced: false, ground: flat, scale: 1, trick: null, ears: 0, ride: null });
      b.build({ gait: 'down', phase: 0, speed: 0, jump: 0, rise: 0, time: i / 20 + 0.9, heading: 0, reduced: false, ground: flat, scale: 1, trick: null, ears: 0, ride: null });
    }
    expect(Array.from(a.data.subarray(0, a.count * 9))).not.toEqual(Array.from(b.data.subarray(0, b.count * 9)));
  });
});

describe('the Snowcat Night: who is where in the back', () => {
  const night: SnowcatCabin = { tomas: 0, moxie: 0, crew: [], lead: 'driving', figures: true };
  const morning: SnowcatCabin = { tomas: 1, moxie: 1, crew: [0, 1, 2, 3, 4], lead: 'readying', figures: true };

  it('seats the Lead at the sticks, Tomas on his bench and the crew on theirs, with Moxie on the floor between them', () => {
    const up = cabinCast(night);
    expect(up.seats.map((s) => s.who)).toEqual(['lead', 'tomas']);
    expect(up.seats[0].pose).toBe('drive');
    expect(up.seats[1].pose).toBe('seated');
    expect(up.dog.gait).toBe('down');
    const after = cabinCast(morning);
    // Four benches' worth of crew: no more fit.
    expect(after.seats.filter((s) => s.who === 'crew').map((s) => s.crew)).toEqual([0, 1, 2, 3]);
    expect(after.seats.filter((s) => s.who !== 'lead').every((s) => s.pose === 'doze')).toBe(true);
    expect(after.dog.gait).toBe('sleep');
    for (const cast of [up, after]) {
      for (const seat of cast.seats) {
        if (seat.who === 'lead') {
          // In the cab, facing forward over the sticks.
          expect(seat.hips.x).toBeGreaterThan(2);
          expect(seat.yaw).toBe(0);
          continue;
        }
        // On a bench of the cabin, back to its wall, facing across it.
        expect(seat.hips.x).toBeGreaterThan(-70);
        expect(seat.hips.x).toBeLessThan(-4);
        expect(Math.abs(seat.hips.y)).toBeGreaterThan(14);
        expect(Math.abs(seat.hips.y)).toBeLessThan(23);
        expect(Math.abs(Math.abs(seat.yaw) - Math.PI / 2)).toBeLessThan(1e-9);
        expect(Math.sign(seat.yaw)).toBe(-Math.sign(seat.hips.y));
        // Sat on the bench's cushion (its top is 39.6), not in it or above it.
        expect(seat.hips.z).toBeGreaterThan(39.6);
        expect(seat.hips.z).toBeLessThan(45);
      }
      // Moxie on the floor of the aisle between the benches, nose to the cab, clear of every bench.
      expect(cast.dog.at.z).toBe(CABIN_FIGURE.floor);
      expect(Math.abs(cast.dog.at.y)).toBeLessThan(4);
      expect(cast.dog.at.x).toBeGreaterThan(-60);
      expect(cast.dog.at.x).toBeLessThan(-20);
    }
  });

  it('builds the people as the solid figures they are on the snow, in a pose for the bench, and dozing ones slumped with their heads down', () => {
    for (const pose of ['seated', 'drive', 'doze'] as const) {
      const batch = new FigureBatch();
      batch.begin(0, 0, 0);
      expect(batch.add({ look: 'tomas', gear: 'foot', angle: 0, pose, phase: 0, lean: 0 }, 0, 0, 0, CABIN_FIGURE.size, 0)).toBe(true);
      expect(batch.count).toBeGreaterThan(3000);
    }
    const seated = riderJoints('tomas', 'foot', 0, 'seated', 0, 0);
    const dozing = riderJoints('tomas', 'foot', 0, 'doze', 0, 0);
    // Seated, both of them: the hips down near the knees, not stood up.
    for (const j of [seated, dozing]) expect(j.hips.z).toBeLessThan(j.knees[0].z + 2);
    // Dozing, the chest leans back against the wall rather than forward.
    expect(dozing.chest.x).toBeLessThan(seated.chest.x);
    const shape = (pose: 'seated' | 'doze'): Float32Array => {
      const batch = new FigureBatch();
      batch.begin(0, 0, 0);
      batch.add({ look: 'tomas', gear: 'foot', angle: 0, pose, phase: 0, lean: 0 }, 0, 0, 0, 1, 0);
      return batch.data.slice(0, batch.count * 9);
    };
    expect(Array.from(shape('doze'))).not.toEqual(Array.from(shape('seated')));
  });

  it('leaves its own stand-ins out when the scene draws everyone, and keeps their blankets', () => {
    for (const low of [false, true]) {
      const crude = build({ view: 'cabin', cabin: { ...morning, figures: false }, low });
      const solid = build({ view: 'cabin', cabin: morning, low });
      expect(solid.count).toBeLessThan(crude.count);
      expect(solid.count).toBeLessThanOrEqual(CAT_MAX_VERTICES);
      // A blanket for each of the crew, so four aboard are still more to draw than nobody.
      expect(solid.count).toBeGreaterThan(build({ view: 'cabin', cabin: { ...morning, crew: [] }, low }).count);
      // And no driver of its own in the cab: the scene's Lead is there.
      expect(Array.from(solid.marks.handLeft)).toEqual([0, 0, 0]);
      expect(Array.from(crude.marks.handLeft)).not.toEqual([0, 0, 0]);
    }
  });
});

describe('the Snowcat Night: a night’s snow on the machine', () => {
  const SNOW = hex('#f4f8ff');
  /** The snow's own vertices, and the highest of them over a part of the machine. */
  const snowOver = (mesh: SnowcatMesh, x0: number, x1: number, y0: number, y1: number): number => {
    let z = -Infinity;
    for (let i = 0; i < mesh.count; i++) {
      const o = i * CAT_VERTEX;
      const d = mesh.data;
      if (d[o] < x0 || d[o] > x1 || d[o + 1] < y0 || d[o + 1] > y1) continue;
      if (Math.abs(d[o + 6] - SNOW[0]) < 2e-3 && Math.abs(d[o + 7] - SNOW[1]) < 2e-3 && Math.abs(d[o + 8] - SNOW[2]) < 2e-3) z = Math.max(z, d[o + 2]);
    }
    return z;
  };
  const rime = (mesh: SnowcatMesh): number => {
    let n = 0;
    for (let i = 0; i < mesh.count; i++) if (Math.abs(mesh.data[i * CAT_VERTEX + 9] - FINISH.rime) < 1e-3) n++;
    return n;
  };

  it('piles up as rounded pillows over the roofs, deeper by morning, with the beacon left clear', () => {
    const light = build({ snow: 0.25 });
    const heavy = build({ snow: 1 });
    // Over the cabin roof (its top at 68): a pillow, rounded, deeper by morning.
    expect(snowOver(light, -60, -20, -10, 10)).toBeGreaterThan(68);
    expect(snowOver(heavy, -60, -20, -10, 10)).toBeGreaterThan(snowOver(light, -60, -20, -10, 10) + 8);
    // Rounded: lower at the windward eave than over its crown. (The mesh is laid out with y the map's way, the other
    // way to the machine's own: its left, the windward side, is -y here.)
    expect(snowOver(heavy, -60, -20, -30, -18)).toBeLessThan(snowOver(heavy, -60, -20, -30, 30) - 2);
    // The beacon still stands out of it (its lens from 94.6 to 101 on the cab roof, which is at 93.5).
    expect(snowOver(heavy, 24, 28, -2, 2)).toBeLessThan(heavy.marks.beacon[2]);
    // All of it inside the machine's budget, at its heaviest, and smaller drawn low.
    expect(heavy.count).toBeLessThanOrEqual(CAT_MAX_VERTICES);
    expect(build({ snow: 1, low: true }).count).toBeLessThan(heavy.count);
  });

  it('banks drifts against its sides by morning, deepest to windward, and hangs icicles from its eaves', () => {
    const evening = build({ snow: 0.3 });
    const morning = build({ snow: 1 });
    // Icicles only once the night has gone on; none on a dusting.
    expect(rime(evening)).toBe(0);
    expect(rime(morning)).toBeGreaterThan(30);
    // Beside the belts, out past the fenders at 46: snow on the ground by morning, and more of it on the machine's
    // left, the windward side (-y as the mesh is laid out, the map's way).
    expect(snowOver(evening, -40, 40, -90, -50)).toBe(-Infinity);
    const windward = snowOver(morning, -40, 40, -90, -50);
    const lee = snowOver(morning, -40, 40, 50, 90);
    expect(windward).toBeGreaterThan(8);
    expect(lee).toBeGreaterThan(2);
    expect(windward).toBeGreaterThan(lee);
    // On a slope the drift lies on the snow under it, not out in the air level with the machine: higher with the
    // snow rising away on its left, lower with it falling away.
    const rising = build({ snow: 1, ground: (_dx: number, dy: number) => -dy * 0.2 });
    const falling = build({ snow: 1, ground: (_dx: number, dy: number) => dy * 0.2 });
    expect(snowOver(rising, -40, 40, -90, -50)).toBeGreaterThan(windward + 4);
    expect(snowOver(falling, -40, 40, -90, -50)).toBeLessThan(windward - 2);
  });
});

describe('the operator\'s goggles', () => {
  it('go up on the front of the helmet with goggles off, the same machine otherwise', () => {
    setGoggles('on');
    const down = build({});
    setGoggles('off');
    const up = build({});
    setGoggles(DEFAULT_GOGGLES);
    expect(up.count).toBe(down.count);
    // Only the goggles have moved, their frame and their lens, and they have moved up.
    const moved: number[] = [];
    for (let i = 0; i < down.count; i++) {
      const o = i * CAT_VERTEX;
      if (up.data[o] !== down.data[o] || up.data[o + 1] !== down.data[o + 1] || up.data[o + 2] !== down.data[o + 2]) moved.push(i);
    }
    expect(moved.length).toBe(72);
    const mean = (m: SnowcatMesh): number => moved.reduce((t, i) => t + m.data[i * CAT_VERTEX + 2], 0) / moved.length;
    expect(mean(up)).toBeGreaterThan(mean(down) + 1);
  });

  it('take the lens tint from Settings and nothing else', () => {
    const mirror = build({});
    setLens('photochromic');
    const tinted = build({});
    setLens(DEFAULT_LENS);
    expect(tinted.count).toBe(mirror.count);
    let recoloured = 0;
    for (let i = 0; i < mirror.count; i++) {
      const o = i * CAT_VERTEX;
      for (let k = 0; k < 6; k++) expect(tinted.data[o + k]).toBe(mirror.data[o + k]);
      if (tinted.data[o + 6] !== mirror.data[o + 6] || tinted.data[o + 7] !== mirror.data[o + 7] || tinted.data[o + 8] !== mirror.data[o + 8]) recoloured++;
    }
    expect(recoloured).toBe(36);
  });
});
