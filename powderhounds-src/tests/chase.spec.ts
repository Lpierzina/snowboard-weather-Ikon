// Moxie's follow camera on the real mountain: the ground it stands on is the rules' own height, all of her is
// inside what the HUD leaves clear wherever she is and whichever way the camera has been turned, and the solid
// figure it draws is a whole dog with her paws on the snow.
import { describe, expect, it } from 'vitest';
import { DOG_VERTEX, DogMesh, type DogPose } from '../src/game/chase/dog';
import { strokes } from '../src/game/chase/overlay';
import { BOOM, ChaseRig, DOG_BOUND, type RigInput, wrap } from '../src/game/chase/rig';
import type { DogGait } from '../src/sim/control';
import { clearAt } from '../src/sim/obstacles';
import { WORLD } from '../src/sim/resort';
import { terrainHeight } from '../src/sim/terrain-height';

const SCREENS = [
  { name: 'desktop', width: 1440, height: 900, clear: { l: 230, t: 90, r: 1180, b: 820 } },
  { name: 'laptop', width: 1200, height: 760, clear: { l: 220, t: 85, r: 1000, b: 695 } },
  { name: 'phone, upright', width: 412, height: 860, clear: { l: 0, t: 150, r: 412, b: 560 } },
  { name: 'phone, on its side', width: 860, height: 412, clear: { l: 190, t: 50, r: 680, b: 400 } },
] as const;

const input = (screen: (typeof SCREENS)[number], over: Partial<RigInput>): RigInput => ({
  dt: 1 / 60, width: screen.width, height: screen.height, clear: screen.clear,
  pos: { x: 1600, y: 2600 }, heading: 0, speed: 0, jump: 0, orbit: 0, distance: undefined, reduced: false, swoop: 1,
  field: { x: 1600, y: 2600, zoom: 1 },
  ...over,
});

/** Open snow all over the mountain, steep and gentle, in the trees and above them. */
const PLACES = (() => {
  const out: { x: number; y: number }[] = [];
  for (let y = 260; y < WORLD.height - 200; y += 610) {
    for (let x = 240; x < WORLD.width - 200; x += 590) if (clearAt({ x, y }, 8)) out.push({ x, y });
  }
  return out;
})();

const settle = (rig: ChaseRig, view: RigInput, frames = 3): void => {
  rig.snap();
  for (let i = 0; i < frames; i++) rig.step(view);
};

describe('the follow camera on the mountain', () => {
  it('has ground to stand on all over the mountain', () => {
    expect(PLACES.length).toBeGreaterThan(24);
  });

  it.each(SCREENS)('keeps all of her inside the clear part of a $name screen', (screen) => {
    const rig = new ChaseRig(terrainHeight);
    const on = { x: 0, y: 0, depth: 0, visible: false };
    for (const pos of PLACES) {
      for (let k = 0; k < 8; k++) {
        const heading = (k * Math.PI) / 4;
        const orbit = k % 3 === 0 ? 0 : k % 3 === 1 ? 1.1 : -2.4;
        settle(rig, input(screen, { pos, heading, orbit, jump: k === 5 ? 2.5 : 0 }));
        const ground = terrainHeight(pos.x, pos.y);
        // Nose, tail, both flanks, the snow under her and the tips of her ears.
        for (const [along, across, up] of [[DOG_BOUND.radius - 2, 0, 12], [-(DOG_BOUND.radius - 2), 0, 12], [0, 8, 12], [0, -8, 12], [0, 0, 0], [12, 0, 30]]) {
          const x = pos.x + Math.cos(heading) * along - Math.sin(heading) * across;
          const y = pos.y + Math.sin(heading) * along + Math.cos(heading) * across;
          rig.project(x, y, ground + up, on);
          const where = `${screen.name} at ${pos.x},${pos.y} heading ${heading.toFixed(2)} orbit ${orbit}: ${on.x.toFixed(0)},${on.y.toFixed(0)}`;
          expect(on.visible, where).toBe(true);
          expect(on.x, where).toBeGreaterThanOrEqual(screen.clear.l - 1);
          expect(on.x, where).toBeLessThanOrEqual(screen.clear.r + 1);
          expect(on.y, where).toBeGreaterThanOrEqual(screen.clear.t - 1);
          expect(on.y, where).toBeLessThanOrEqual(screen.clear.b + 1);
        }
      }
    }
  });

  it('never puts the lens under the snow, or a ridge between the lens and her', () => {
    const rig = new ChaseRig(terrainHeight);
    for (const pos of PLACES) {
      for (let k = 0; k < 12; k++) {
        const heading = (k * Math.PI) / 6;
        settle(rig, input(SCREENS[1], { pos, heading, distance: k % 2 ? 60 : 18 }));
        expect(rig.eye[2], `lens at ${pos.x},${pos.y} heading ${heading.toFixed(2)}`).toBeGreaterThan(terrainHeight(rig.eye[0], rig.eye[1]) + 3);
        for (let i = 1; i < 10; i++) {
          const t = i / 10;
          const x = rig.focus[0] + (rig.eye[0] - rig.focus[0]) * t;
          const y = rig.focus[1] + (rig.eye[1] - rig.focus[1]) * t;
          const h = rig.focus[2] + (rig.eye[2] - rig.focus[2]) * t;
          expect(h, `sight line at ${pos.x},${pos.y} heading ${heading.toFixed(2)}, ${t} of the way`).toBeGreaterThan(terrainHeight(x, y));
        }
      }
    }
  });

  it('looks along the snow, not down on it, wherever the hill allows', () => {
    const rig = new ChaseRig(terrainHeight);
    let low = 0;
    let all = 0;
    for (const pos of PLACES) {
      for (let k = 0; k < 8; k++) {
        const heading = (k * Math.PI) / 4;
        settle(rig, input(SCREENS[1], { pos, heading }));
        // The angle between the line of sight and the hill it looks along: a ground-level view keeps it shallow.
        const ahead = terrainHeight(pos.x + Math.cos(heading) * 40, pos.y + Math.sin(heading) * 40);
        const behind = terrainHeight(pos.x - Math.cos(heading) * 40, pos.y - Math.sin(heading) * 40);
        const over = rig.pitch + Math.atan((ahead - behind) / 80);
        all++;
        if (over < 0.75) low++;
      }
    }
    expect(low / all).toBeGreaterThan(0.85);
  });

  it('finds the snow a point of the screen shows, and puts it back where it was', () => {
    const rig = new ChaseRig(terrainHeight);
    const screen = SCREENS[1];
    let found = 0;
    let exact = 0;
    for (const pos of PLACES) {
      settle(rig, input(screen, { pos, heading: 1.1, orbit: 0.4 }));
      for (const [sx, sy] of [[600, 520], [420, 600], [800, 470], [600, 680]]) {
        const world = rig.unproject(sx, sy);
        if (!world) continue;
        const back = rig.project(world.x, world.y, terrainHeight(world.x, world.y));
        if (!back.visible) continue;
        found++;
        // On the face of a cliff band the snow found is the face itself, between the height above it and below.
        const off = Math.hypot(back.x - sx, back.y - sy);
        if (off < 4) exact++;
        expect(off, `at ${pos.x},${pos.y} screen ${sx},${sy}`).toBeLessThan(90);
      }
    }
    expect(found).toBeGreaterThan(70);
    expect(exact / found).toBeGreaterThan(0.9);
  });

  it('comes round behind her as she turns, and is not whipped round when she runs at it', () => {
    const rig = new ChaseRig(() => 0);
    const screen = SCREENS[1];
    settle(rig, input(screen, { heading: 0, speed: 120 }));
    for (let i = 0; i < 90; i++) rig.step(input(screen, { heading: 1.2, speed: 120 }));
    expect(Math.abs(wrap(rig.yaw - 1.2))).toBeLessThan(0.02);

    settle(rig, input(screen, { heading: 0, speed: 120 }));
    for (let i = 0; i < 120; i++) rig.step(input(screen, { heading: wrap(rig.yaw + Math.PI), speed: 120 }));
    expect(Math.abs(wrap(rig.yaw))).toBeLessThan(0.02);
    // Turned a little off that line she is no longer coming straight at it, and it starts round.
    for (let i = 0; i < 120; i++) rig.step(input(screen, { heading: 2.4, speed: 120 }));
    expect(Math.abs(wrap(rig.yaw - 2.4))).toBeLessThan(0.05);

    // The orbit is the player's own hand on the camera: it is not smoothed away.
    settle(rig, input(screen, { heading: 0 }));
    rig.step(input(screen, { heading: 0, orbit: 0.8 }));
    expect(rig.yaw).toBeCloseTo(0.8, 5);
  });

  it('holds the view steadier with reduced motion: no sprint kick, a slower swing, less of the jump', () => {
    const screen = SCREENS[1];
    const full = new ChaseRig(() => 0);
    const calm = new ChaseRig(() => 0);
    settle(full, input(screen, { heading: 0, speed: 200 }));
    settle(calm, input(screen, { heading: 0, speed: 200, reduced: true }));
    const rest = calm.fov;
    for (let i = 0; i < 20; i++) {
      full.step(input(screen, { heading: 1, speed: 200, jump: 2.5 }));
      calm.step(input(screen, { heading: 1, speed: 200, jump: 2.5, reduced: true }));
    }
    expect(calm.fov).toBeCloseTo(rest, 6);
    expect(full.fov).toBeGreaterThan(calm.fov);
    expect(Math.abs(wrap(calm.yaw))).toBeLessThan(Math.abs(wrap(full.yaw)));
    expect(calm.focus[2]).toBeLessThan(full.focus[2]);
  });

  it('takes the distance the player chose, between its limits', () => {
    expect(ChaseRig.boomFor(undefined)).toBe(ChaseRig.boomFor(BOOM.fallback));
    expect(ChaseRig.boomFor(18)).toBeLessThan(ChaseRig.boomFor(34));
    expect(ChaseRig.boomFor(34)).toBeLessThan(ChaseRig.boomFor(60));
    expect(ChaseRig.boomFor(1)).toBe(BOOM.min);
    expect(ChaseRig.boomFor(1e6)).toBe(BOOM.max);
    const near = new ChaseRig(() => 0);
    const far = new ChaseRig(() => 0);
    settle(near, input(SCREENS[0], { distance: 18 }));
    settle(far, input(SCREENS[0], { distance: 60 }));
    expect(far.boom).toBeGreaterThan(near.boom * 1.5);
  });
});

describe('Moxie as a solid figure', () => {
  const GAITS: DogGait[] = ['idle', 'walk', 'trot', 'run', 'sprint', 'bound', 'jump', 'climb', 'sniff', 'dig', 'bark', 'sit'];
  const pose = (over: Partial<DogPose>): DogPose => ({
    gait: 'idle', phase: 0, speed: 0, jump: 0, rise: 0, time: 0, heading: 0, reduced: false, ground: () => 0, ...over,
  });

  it.each(GAITS)('is a whole dog while she is on %s', (gait) => {
    const mesh = new DogMesh();
    for (let i = 0; i < 40; i++) {
      mesh.build(pose({ gait, phase: (i * 0.137) % 1, speed: gait === 'sprint' ? 200 : 90, time: i / 30, jump: gait === 'jump' ? 2.5 * Math.sin((i / 40) * Math.PI) : 0, rise: i < 20 ? 1 : -1 }));
      expect(mesh.count).toBeGreaterThan(600);
      expect(mesh.count % 3).toBe(0);
      let low = Infinity;
      let high = -Infinity;
      let reach = 0;
      let finite = true;
      for (let v = 0; v < mesh.count; v++) {
        const at = v * DOG_VERTEX;
        for (let k = 0; k < DOG_VERTEX; k++) finite &&= Number.isFinite(mesh.data[at + k]);
        low = Math.min(low, mesh.data[at + 2]);
        high = Math.max(high, mesh.data[at + 2]);
        reach = Math.max(reach, Math.hypot(mesh.data[at], mesh.data[at + 1]));
      }
      expect(finite).toBe(true);
      // Paws on the snow or just clear of it, ears no higher than the camera frames, nose and tail inside its sphere.
      expect(low).toBeGreaterThan(-1.5);
      expect(low).toBeLessThan(gait === 'jump' ? 12 : 6);
      expect(high).toBeGreaterThan(14);
      expect(high).toBeLessThan(DOG_BOUND.height * 2 + 8);
      expect(reach).toBeLessThan(DOG_BOUND.radius + 4);
    }
  });

  it('faces the way she is heading', () => {
    const mesh = new DogMesh();
    for (const heading of [0, 1.2, Math.PI, -2]) {
      for (let i = 0; i < 20; i++) mesh.build(pose({ gait: 'trot', phase: i / 20, speed: 80, time: i / 30, heading }));
      let ahead = 0;
      let aside = 0;
      for (let v = 0; v < mesh.count; v++) {
        const at = v * DOG_VERTEX;
        ahead = Math.max(ahead, mesh.data[at] * Math.cos(heading) + mesh.data[at + 1] * Math.sin(heading));
        aside = Math.max(aside, Math.abs(-mesh.data[at] * Math.sin(heading) + mesh.data[at + 1] * Math.cos(heading)));
      }
      expect(ahead).toBeGreaterThan(20);
      expect(aside).toBeLessThan(12);
      expect(mesh.nose.x).toBeGreaterThan(20);
    }
  });

  it('stands on the slope she is on, uphill paws higher than downhill ones', () => {
    const mesh = new DogMesh();
    const slope = (dx: number): number => dx * 0.5;
    for (let i = 0; i < 30; i++) mesh.build(pose({ gait: 'idle', time: i / 30, ground: slope }));
    let front = Infinity;
    let back = Infinity;
    let under = Infinity;
    for (let v = 0; v < mesh.count; v++) {
      const at = v * DOG_VERTEX;
      const x = mesh.data[at];
      under = Math.min(under, mesh.data[at + 2] - slope(x));
      if (x > 6) front = Math.min(front, mesh.data[at + 2]);
      if (x < -6) back = Math.min(back, mesh.data[at + 2]);
    }
    expect(under).toBeGreaterThan(-2.5);
    expect(front).toBeGreaterThan(back + 4);
  });

  it('holds her pose with reduced motion', () => {
    const a = new DogMesh();
    const b = new DogMesh();
    for (let i = 0; i < 30; i++) a.build(pose({ gait: 'idle', time: 1 + i / 30, reduced: true }));
    for (let i = 0; i < 30; i++) b.build(pose({ gait: 'idle', time: 7 + i / 30, reduced: true }));
    expect(a.count).toBe(b.count);
    let moved = 0;
    for (let k = 0; k < a.count * DOG_VERTEX; k++) moved = Math.max(moved, Math.abs(a.data[k] - b.data[k]));
    expect(moved).toBeLessThan(0.6);
  });
});

describe('what the scene has drawn, read back for the follow camera', () => {
  it('reads a rope line as the pieces the scene stroked', () => {
    const LINE_STYLE = 6, BEGIN_PATH = 1, MOVE_TO = 5, LINE_TO = 4, STROKE_PATH = 9, FILL_STYLE = 7, FILL_RECT = 3;
    const layer = {
      visible: true, alpha: 1, depth: 0,
      commandBuffer: [
        FILL_STYLE, 0xffffff, 1, FILL_RECT, 0, 0, 10, 10,
        LINE_STYLE, 2, 0xff6600, 0.9, BEGIN_PATH, MOVE_TO, 10, 20, LINE_TO, 30, 20, LINE_TO, 30, 60, STROKE_PATH,
        BEGIN_PATH, MOVE_TO, 100, 100, LINE_TO, 140, 100, STROKE_PATH,
      ],
    };
    const out: number[] = [];
    strokes(layer, out);
    expect(out).toEqual([
      10, 20, 30, 20, 2, 0xff6600, 0.9,
      30, 20, 30, 60, 2, 0xff6600, 0.9,
      100, 100, 140, 100, 2, 0xff6600, 0.9,
    ]);
  });
});
