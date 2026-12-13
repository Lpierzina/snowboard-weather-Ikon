// The look of the follow camera: the people built solid like Moxie, the helicopter's eased flight, the time of day on
// a Keep Up with Tomas day, and Moxie's own size and face.
import { describe, expect, it } from 'vitest';
import { RIDER_CLIPS } from '../src/game/characters/manifest';
import { riderJoints, type RiderPose } from '../src/game/characters/rider-art';
import { lightTerms, tomasDaylight } from '../src/game/chase/daylight';
import { DOG_VERTEX, DogMesh } from '../src/game/chase/dog';
import { FLIGHT_EASE, FlightEase, type FlownCraft } from '../src/game/chase/flight-ease';
import { HELI_SHOT, HeliShot } from '../src/game/chase/heli-shot';
import { FIGURE_MAX_VERTICES, FIGURE_VERTEX, FigureBatch, type RiderShape } from '../src/game/chase/rider-mesh';
import { FIGURE } from '../src/game/figure-scale';
import { HeliDropSim } from '../src/sim/heli-drop';

const shape = (over: Partial<RiderShape> = {}): RiderShape => ({ look: 'lead', gear: 'ski', angle: 0.3, pose: 'ride', phase: 0.2, lean: 0.2, ...over });
const bounds = (batch: FigureBatch, from = 0, to = batch.count): { min: number[]; max: number[] } => {
  const min = [Infinity, Infinity, Infinity];
  const max = [-Infinity, -Infinity, -Infinity];
  for (let i = from; i < to; i++) for (let k = 0; k < 3; k++) {
    const v = batch.data[i * FIGURE_VERTEX + k];
    min[k] = Math.min(min[k], v);
    max[k] = Math.max(max[k], v);
  }
  return { min, max };
};

describe('people in the follow camera', () => {
  it('builds every rider solid in every pose: whole triangles, unit normals, real colours, nothing missing', () => {
    const batch = new FigureBatch();
    const looks = ['lead', 'tomas', 'ines', 0, 3, 7] as const;
    for (const pose of Object.keys(RIDER_CLIPS) as RiderPose[]) {
      for (const gear of ['foot', 'ski', 'board'] as const) {
        const look = looks[(pose.length + gear.length) % looks.length];
        batch.begin(0, 0, 0);
        expect(batch.add(shape({ look, gear, pose, phase: 0.37, lean: -0.4 }), 0, 0, 0, 1, 0), `${pose}/${gear}`).toBe(true);
        expect(batch.count % 3, `${pose}/${gear}`).toBe(0);
        // A body, two legs, two arms and a head, each a closed skin: well over a thousand triangles.
        expect(batch.count, `${pose}/${gear}`).toBeGreaterThan(3000);
        let finite = true;
        let unit = true;
        let colour = true;
        const d = batch.data;
        for (let i = 0; i < batch.count * FIGURE_VERTEX; i += FIGURE_VERTEX) {
          finite &&= Number.isFinite(d[i] + d[i + 1] + d[i + 2]);
          unit &&= Math.abs(Math.hypot(d[i + 3], d[i + 4], d[i + 5]) - 1) < 1e-3;
          for (let k = 6; k < 9; k++) colour &&= d[i + k] >= 0 && d[i + k] <= 1;
        }
        expect([finite, unit, colour], `${pose}/${gear}`).toEqual([true, true, true]);
      }
    }
  });

  it('stands the figure on its anchor, at the size and the way round it is asked for, where the rig has its joints', () => {
    const batch = new FigureBatch();
    batch.begin(1000, 2000, 300);
    const s = shape({ pose: 'stand', gear: 'foot', lean: 0, phase: 0 });
    batch.add(s, 1040, 2010, 312, 0.5, 0);
    const a = bounds(batch);
    const joints = riderJoints(s.look, s.gear, s.angle, s.pose, s.phase, s.lean);
    // Feet on the anchor's snow, head where the rig has it (the helmet a little over the joint), at half size.
    expect(a.min[2]).toBeGreaterThan(12 - 0.5);
    expect(a.min[2]).toBeLessThan(12 + 1.5);
    expect(a.max[2]).toBeGreaterThan(12 + joints.head.z * 0.5);
    expect(a.max[2]).toBeLessThan(12 + (joints.head.z + 9) * 0.5);
    expect((a.min[0] + a.max[0]) / 2).toBeCloseTo(40, -1);
    expect((a.min[1] + a.max[1]) / 2).toBeCloseTo(10, -1);

    // Turned a quarter round the anchor, what was east of it is south of it.
    const first = batch.count;
    batch.add(s, 1040, 2010, 312, 0.5, Math.PI / 2);
    for (let i = 0; i < first; i += 97) {
      const p = i * FIGURE_VERTEX;
      const q = (first + i) * FIGURE_VERTEX;
      expect(batch.data[q] - 40).toBeCloseTo(-(batch.data[p + 1] - 10), 4);
      expect(batch.data[q + 1] - 10).toBeCloseTo(batch.data[p] - 40, 4);
      expect(batch.data[q + 2]).toBeCloseTo(batch.data[p + 2], 4);
      expect(batch.data[q + 3]).toBeCloseTo(-batch.data[p + 4], 4);
    }
    expect(batch.figures).toBe(2);
  });

  it('wears the rider’s own colours: the Lead’s red shell, Tomas’s blue, and a trick moves the mesh as it moves the rig', () => {
    const share = (look: RiderShape['look'], test: (r: number, g: number, b: number) => boolean): number => {
      const batch = new FigureBatch();
      batch.begin(0, 0, 0);
      batch.add(shape({ look }), 0, 0, 0, 1, 0);
      let hits = 0;
      for (let i = 0; i < batch.count; i++) {
        const o = i * FIGURE_VERTEX + 6;
        if (test(batch.data[o], batch.data[o + 1], batch.data[o + 2])) hits++;
      }
      return hits / batch.count;
    };
    expect(share('lead', (r, g, b) => r > 0.8 && g < 0.4 && b < 0.35)).toBeGreaterThan(0.1);
    expect(share('tomas', (r, g, b) => r > 0.8 && g < 0.4 && b < 0.35)).toBe(0);
    expect(share('tomas', (r, _g, b) => b > 0.6 && r < 0.3)).toBeGreaterThan(0.05);

    const fit = (grab: number) => ({ scale: 1, skiHalf: 4.6, skiLead: 0, skiFan: 0.065, stance: 1, pace: 0.5, motion: { tuck: 0, side: 1, pitch: 0.1, gather: 0.6, press: 0, grab } });
    const tall = (grab: number): number => {
      const batch = new FigureBatch();
      batch.begin(0, 0, 0);
      batch.add(shape({ pose: 'air', fit: fit(grab) }), 0, 0, 0, 1, 0);
      return bounds(batch).max[2];
    };
    // Folded over the skis for a grab, the rider is shorter in the air.
    expect(tall(1)).toBeLessThan(tall(0) - 3);
  });

  it('leaves the stitching and patches off a figure a long way away: the same body in fewer triangles', () => {
    const near = new FigureBatch();
    const far = new FigureBatch();
    near.begin(0, 0, 0);
    far.begin(0, 0, 0);
    near.add(shape(), 0, 0, 0, 1, 0, true);
    far.add(shape(), 0, 0, 0, 1, 0, false);
    expect(far.count).toBeLessThan(near.count * 0.8);
    expect(far.count).toBeGreaterThan(2500);
    const a = bounds(near);
    const b = bounds(far);
    for (let k = 0; k < 3; k++) {
      expect(b.min[k]).toBeCloseTo(a.min[k], 0);
      expect(b.max[k]).toBeCloseTo(a.max[k], 0);
    }
  });

  it('never writes past its buffer, and says when there is no room for another', () => {
    const batch = new FigureBatch();
    batch.begin(0, 0, 0);
    let added = 0;
    while (batch.add(shape({ look: added % 10 }), added * 10, 0, 0, 1, 0)) added++;
    expect(added).toBeGreaterThan(12);
    expect(batch.count).toBeLessThanOrEqual(FIGURE_MAX_VERTICES);
    expect(batch.figures).toBe(added);
  });
});

describe('the helicopter’s flight as it is drawn', () => {
  const hills = (x: number, y: number): number => 400 + 60 * Math.sin(x / 55) + 45 * Math.cos(y / 40) + 0.2 * x;
  /** The rules' flight: straight legs between waypoints at a fixed height over the snow, the nose turning at its limit. */
  const fly = (ground: (x: number, y: number) => number): { raw: FlownCraft[]; eased: FlownCraft[] } => {
    const path = [{ x: 0, y: 0 }, { x: 1500, y: 0 }, { x: 1900, y: 900 }, { x: 900, y: 1700 }];
    const craft = { x: 0, y: 0, heading: 0, agl: 220 };
    const ease = new FlightEase();
    const raw: FlownCraft[] = [];
    const eased: FlownCraft[] = [];
    let leg = 1;
    for (let i = 0; i < 60 * 16 && leg < path.length; i++) {
      const to = path[leg];
      const d = Math.hypot(to.x - craft.x, to.y - craft.y);
      const step = Math.min(d, 260 / 60);
      craft.x += ((to.x - craft.x) / d) * step;
      craft.y += ((to.y - craft.y) / d) * step;
      let turn = Math.atan2(to.y - craft.y, to.x - craft.x) - craft.heading;
      while (turn > Math.PI) turn -= Math.PI * 2;
      while (turn < -Math.PI) turn += Math.PI * 2;
      if (d > step) craft.heading += Math.max(-1.6 / 60, Math.min(1.6 / 60, turn));
      if (d - step < 2) leg++;
      raw.push({ ...craft });
      const e = ease.step(1 / 60, craft, ground);
      eased.push({ x: e.x, y: e.y, heading: e.heading, agl: e.agl });
    }
    return { raw, eased };
  };
  /** The hardest change of rate between frames: of the height over the sea, and of the way it is going. */
  const jolt = (list: FlownCraft[], ground: (x: number, y: number) => number): { climb: number; swerve: number; yaw: number } => {
    let climb = 0;
    let swerve = 0;
    let yaw = 0;
    for (let i = 2; i < list.length; i++) {
      const [a, b, c] = [list[i - 2], list[i - 1], list[i]];
      const alt = (p: FlownCraft): number => ground(p.x, p.y) + p.agl;
      climb = Math.max(climb, Math.abs(alt(c) - 2 * alt(b) + alt(a)));
      swerve = Math.max(swerve, Math.hypot(c.x - 2 * b.x + a.x, c.y - 2 * b.y + a.y));
      yaw = Math.max(yaw, Math.abs((c.heading - b.heading) - (b.heading - a.heading)));
    }
    return { climb, swerve, yaw };
  };

  it('rounds the corners, brings the nose round gently and holds a height over the lie of the country, not over each bump', () => {
    const { raw, eased } = fly(hills);
    const before = jolt(raw, hills);
    const after = jolt(eased, hills);
    // The flown path turns on the spot at a waypoint and the nose starts and stops turning at once; drawn, neither does.
    expect(after.swerve).toBeLessThan(before.swerve * 0.2);
    expect(after.yaw).toBeLessThan(before.yaw * 0.35);
    expect(after.climb).toBeLessThan(before.climb * 0.5);
    // How much it rides up and down over the same country.
    const rise = (list: FlownCraft[]): number => {
      let sum = 0;
      for (let i = 1; i < list.length; i++) sum += Math.abs(hills(list[i].x, list[i].y) + list[i].agl - hills(list[i - 1].x, list[i - 1].y) - list[i - 1].agl);
      return sum;
    };
    expect(rise(eased)).toBeLessThan(rise(raw) * 0.6);
  });

  it('stays with the flight: never far from where the rules have it, and never low over the snow', () => {
    const { raw, eased } = fly(hills);
    for (let i = 0; i < raw.length; i++) {
      expect(Math.hypot(eased[i].x - raw[i].x, eased[i].y - raw[i].y)).toBeLessThan(260);
      expect(eased[i].agl).toBeGreaterThanOrEqual(raw[i].agl * FLIGHT_EASE.floor - 1e-6);
    }
  });

  it('is exactly where the rules have it on the ground and close to it, so it lands and lifts on the spot', () => {
    const ease = new FlightEase();
    // Coming to a stop at height, then down on to the snow.
    const craft = { x: 0, y: 0, heading: 0.4, agl: 120 };
    for (let i = 0; i < 300; i++) {
      craft.x += Math.max(0, 200 - i) / 60;
      if (i > 200) craft.agl = Math.max(0, craft.agl - 55 / 60);
      ease.step(1 / 60, craft, hills);
      if (craft.agl <= FLIGHT_EASE.from) {
        expect(ease.x).toBeCloseTo(craft.x, 9);
        expect(ease.y).toBeCloseTo(craft.y, 9);
        expect(ease.heading).toBeCloseTo(craft.heading, 9);
        expect(ease.agl).toBeCloseTo(craft.agl, 9);
      }
    }
    // A change of mountain is not eased across: it starts again from where the aircraft now is.
    ease.step(1 / 60, { x: 9000, y: 9000, heading: 2, agl: 220 }, hills);
    expect([ease.x, ease.y, ease.heading]).toEqual([9000, 9000, 2]);
  });

  it('lifts the camera over a ridge as a swell: it starts to rise before it must and settles back slowly', () => {
    // Flat country with one sharp ridge across the way. The aircraft crosses it at its height over the snow, and is
    // down the far side while the camera behind it is still over the crest.
    const ridge = (x: number): number => 300 + 300 * Math.exp(-(((x - 2000) / 90) ** 2));
    const shot = new HeliShot();
    const eased: number[] = [];
    const hard: number[] = [];
    for (let i = 0; i < 60 * 14; i++) {
      const x = i * (260 / 60);
      shot.step({ dt: 1 / 60, mode: 'exterior', x, y: 0, heading: 0, agl: 220, ground: (gx) => ridge(gx), peak: null });
      expect(shot.eye[2]).toBeGreaterThanOrEqual(ridge(shot.eye[0]) + HELI_SHOT.clearance - 1e-6);
      // How far the snow has pushed it up from where it rides behind the aircraft: as drawn, and as it was before,
      // pushed up by the snow under it and no sooner.
      const rides = ridge(x) + 220 + HELI_SHOT.body + HELI_SHOT.above;
      const ex = x - HELI_SHOT.back;
      eased.push(shot.eye[2] - rides);
      hard.push(Math.max(0, ridge(ex) + HELI_SHOT.clearance - rides, ridge((ex + x) / 2) + HELI_SHOT.clearance - rides));
    }
    const kink = (list: number[]): number => {
      let worst = 0;
      for (let i = 2; i < list.length; i++) worst = Math.max(worst, Math.abs(list[i] - 2 * list[i - 1] + list[i - 2]));
      return worst;
    };
    const first = (list: number[]): number => list.findIndex((z, i) => i > 0 && z > list[0] + 1);
    // The ridge did push it up, it started up no later than it had to, rose higher over the crest, and the sharpest change of its rise is far gentler.
    expect(Math.max(...hard)).toBeGreaterThan(hard[0] + 20);
    expect(first(eased)).toBeLessThanOrEqual(first(hard));
    expect(kink(eased)).toBeLessThan(kink(hard) * 0.4);
    // And it comes back down to where it rides.
    expect(Math.max(...eased)).toBeGreaterThan(Math.max(...hard));
    expect(Math.abs(eased[eased.length - 1] - eased[0])).toBeLessThan(2);
  });

  it('knows a crossing is coming: far out on the leg, nearer as it flies, nothing once it is over the other mountain', () => {
    const sim = new HeliDropSim('HELI-DROP-TOMAS');
    expect(sim.crossingAhead()).toBeNull();
    const s = sim.state;
    const hd = sim.hd;
    s.player.pos = { x: s.moxie.pos.x + 10, y: s.moxie.pos.y };
    sim.readyMoxie();
    s.player.pos = { x: hd.heli.pos.x - 60, y: hd.heli.pos.y + 30 };
    sim.takeBriefing();
    sim.board();
    const seen: number[] = [];
    let crossed = false;
    for (let i = 0; i < 60 * 120 && hd.heli.region !== 'wild'; i++) {
      sim.dismissExplanation();
      sim.step(1 / 60);
      const ahead = sim.crossingAhead();
      if (ahead !== null) seen.push(ahead);
      if (hd.heli.region === 'transit') {
        crossed = true;
        expect(ahead).toBe(0);
      }
    }
    expect(crossed).toBe(true);
    expect(seen[0]).toBeGreaterThan(1000);
    for (let i = 1; i < seen.length; i++) expect(seen[i]).toBeLessThanOrEqual(seen[i - 1] + 1e-6);
    sim.step(1 / 60);
    expect(sim.crossingAhead()).toBeNull();
  });
});

describe('the time of day on a Keep Up with Tomas day', () => {
  it('is morning for the first run and a clear midday for every run after it, turning once the first is done', () => {
    expect(tomasDaylight(0, false)).toEqual({ morning: 1, noon: 0 });
    expect(tomasDaylight(1, false)).toEqual({ morning: 1, noon: 0 });
    expect(tomasDaylight(1, true)).toEqual({ morning: 0, noon: 1 });
    expect(tomasDaylight(2, false)).toEqual({ morning: 0, noon: 1 });
    expect(tomasDaylight(5, true)).toEqual({ morning: 0, noon: 1 });
  });

  it('leaves every other day exactly as it was lit', () => {
    for (const storm of [0, 0.4, 1]) {
      const t = lightTerms(undefined, storm);
      expect(t.grade).toEqual([1, 1, 1]);
      expect(t.sun).toEqual([1, 1, 1]);
      expect(t.fill).toEqual([1, 1, 1]);
      expect(t.fog).toEqual([0, 0, 0]);
      expect([t.clarity, t.dawn, t.noon]).toEqual([1, 0, 0]);
    }
  });

  it('lights the morning warm and low with blue in the shade, and midday brighter, whiter and clearer', () => {
    const morning = lightTerms({ morning: 1, noon: 0 }, 0);
    const noon = lightTerms({ morning: 0, noon: 1 }, 0);
    // Morning sun: redder than it is blue, and no brighter overall; the shade is lit bluer.
    expect(morning.sun[0]).toBeGreaterThan(morning.sun[2] + 0.3);
    expect(morning.fill[2]).toBeGreaterThan(morning.fill[0]);
    expect(morning.dawn).toBeGreaterThan(0.2);
    expect(morning.clarity).toBe(1);
    // Midday: every channel of the sun up, the blue most (a whiter light), and the eye carries further.
    for (let k = 0; k < 3; k++) {
      expect(noon.sun[k]).toBeGreaterThan(1.1);
      expect(noon.grade[k]).toBeGreaterThan(1);
      expect(noon.sun[k]).toBeGreaterThan(morning.sun[k] - 1e-9);
    }
    expect(noon.sun[2]).toBeGreaterThan(noon.sun[0]);
    expect(noon.clarity).toBeGreaterThan(1.2);
    expect(noon.dawn).toBe(0);
    // A storm takes the time of day away.
    expect(lightTerms({ morning: 1, noon: 0 }, 1).sun).toEqual([1, 1, 1]);
    expect(lightTerms({ morning: 0, noon: 1 }, 1).clarity).toBe(1);
  });
});

describe('Moxie in the follow camera', () => {
  const build = (gait: 'stand' | 'run' | 'bark', scale?: number): DogMesh => {
    const mesh = new DogMesh();
    for (let k = 0; k < 3; k++) mesh.build({ gait: gait as never, phase: 0.3, speed: gait === 'run' ? 200 : 0, jump: 0, rise: 0, time: 10 + k * 0.016, heading: 0, reduced: false, ground: () => 0, scale });
    return mesh;
  };
  const coloured = (mesh: DogMesh, test: (r: number, g: number, b: number, x: number, z: number) => boolean): number => {
    let hits = 0;
    for (let i = 0; i < mesh.count; i++) {
      const o = i * DOG_VERTEX;
      if (test(mesh.data[o + 6], mesh.data[o + 7], mesh.data[o + 8], mesh.data[o], mesh.data[o + 2])) hits++;
    }
    return hits;
  };

  it('is drawn at nine tenths of her old size beside a person', () => {
    expect(FIGURE.dog).toBe(0.9);
    const full = build('stand', FIGURE.follow);
    const now = build('stand', FIGURE.follow * FIGURE.dog);
    expect(now.extent.top / full.extent.top).toBeCloseTo(0.9, 5);
    expect(now.extent.front / full.extent.front).toBeCloseTo(0.9, 5);
    expect(now.nose.x / full.nose.x).toBeCloseTo(0.9, 5);
  });

  it('has a face: dark brown eyes set in the fur with a glint in each, and the lighter insides of her ears, all on her head', () => {
    const mesh = build('stand');
    const like = (to: readonly number[]) => (r: number, g: number, b: number): boolean => Math.abs(r - to[0]) < 0.02 && Math.abs(g - to[1]) < 0.02 && Math.abs(b - to[2]) < 0.02;
    const brown = like([0.357, 0.208, 0.09]);
    const glint = like([0.992, 0.984, 0.961]);
    const inner = like([0.663, 0.439, 0.353]);
    const head = (x: number, z: number): boolean => x > 12 && z > 22;
    expect(coloured(mesh, (r, g, b, x, z) => brown(r, g, b) && head(x, z))).toBeGreaterThan(40);
    expect(coloured(mesh, (r, g, b, x, z) => brown(r, g, b) && !head(x, z))).toBe(0);
    // A point of light in each eye, and nowhere else on her.
    expect(coloured(mesh, (r, g, b, x, z) => glint(r, g, b) && head(x, z))).toBeGreaterThan(20);
    expect(coloured(mesh, (r, g, b, x, z) => glint(r, g, b) && !head(x, z))).toBe(0);
    // The flat amber discs she had for eyes are gone.
    expect(coloured(mesh, like([0.784, 0.525, 0.165]))).toBe(0);
    expect(coloured(mesh, (r, g, b, x, z) => inner(r, g, b) && head(x, z))).toBeGreaterThan(40);
  });

  it('wears an orange snow bootie on every paw, strapped above it, in every gait', () => {
    const orange = (r: number, g: number, b: number): boolean => Math.abs(r - 0.973) < 0.02 && Math.abs(g - 0.455) < 0.02 && Math.abs(b - 0.141) < 0.02;
    for (const gait of ['stand', 'run', 'bark', 'dig', 'sit', 'sniff'] as const) {
      const mesh = new DogMesh();
      for (let k = 0; k < 3; k++) mesh.build({ gait: gait as never, phase: 0.3, speed: gait === 'run' ? 200 : 0, jump: 0, rise: 0, time: 10 + k * 0.016, heading: 0, reduced: false, ground: () => 0 });
      // Orange low on each of her four legs: fore and hind, left and right. Her vest is orange too, and well above it.
      const paws = [0, 0, 0, 0];
      let lowest = Infinity;
      for (let i = 0; i < mesh.count; i++) {
        const o = i * DOG_VERTEX;
        if (!orange(mesh.data[o + 6], mesh.data[o + 7], mesh.data[o + 8])) continue;
        const z = mesh.data[o + 2];
        lowest = Math.min(lowest, z);
        if (z < 7) paws[(mesh.data[o] > 0 ? 0 : 2) + (mesh.data[o + 1] > 0 ? 0 : 1)]++;
      }
      for (const n of paws) expect(n, gait).toBeGreaterThan(20);
      expect(lowest, gait).toBeLessThan(2.5);
    }
  });

  it('pants with her tongue out at a run and when she barks, and keeps her mouth shut standing', () => {
    const pink = (r: number, g: number, b: number): boolean => Math.abs(r - 0.898) < 0.02 && Math.abs(g - 0.541) < 0.02 && Math.abs(b - 0.561) < 0.02;
    expect(coloured(build('stand'), pink)).toBe(0);
    expect(coloured(build('run'), pink)).toBeGreaterThan(30);
    expect(coloured(build('bark'), pink)).toBeGreaterThan(30);
  });
});
