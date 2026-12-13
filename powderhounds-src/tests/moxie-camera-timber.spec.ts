// Moxie's follow camera down in the timber. Hunting squirrels, she is in among standing trunks, fallen logs, leaning
// trees and boulders the whole way down, and the picture has to stay up: every frame her camera had nowhere to stand
// used to show as a flash of the field view. No browser: the rig is pure numbers, and the mountain is the real one.
import { describe, expect, it } from 'vitest';
import { CAMERA_SOLID_PAD, cameraBlocker } from '../src/game/chase/collision';
import { ChaseRig, type RigInput } from '../src/game/chase/rig';
import { TREE3D_VERT, TREE_VERT } from '../src/game/chase/shaders';
import { buildWildField, buildWildStanding, buildWildStructures } from '../src/game/chase/wild-site';
import { FIGURE } from '../src/game/figure-scale';
import type { SpriteSheet } from '../src/game/terrain3d/sprites';
import type { Standing } from '../src/game/terrain3d/standing';
import { WILD_TERRAIN } from '../src/sim/wild-mountain';
import { FRAME, huntAsMoxie, toDescent } from './moxie-hunt';

const sheet = { frames: new Map([['spruce', { h: 130, oy: 0.96 }], ['old-spruce', { h: 190, oy: 0.96 }]]) } as unknown as SpriteSheet;
const flat = (): number => 0;
const tree = (name: string, x: number, y: number): Standing => ({ name, x, y, scale: 1, fill: 0 }) as Standing;

/** Standing still on flat ground, facing +x: the camera stands behind her, on the −x side. */
const view: RigInput = {
  dt: FRAME,
  width: 1280, height: 800,
  clear: { l: 250, t: 70, r: 960, b: 640 },
  pos: { x: 0, y: 0 }, heading: 0, speed: 0, jump: 0,
  orbit: 0, distance: undefined, reduced: false, swoop: 1,
  field: { x: 0, y: 0, zoom: 1 },
  figure: FIGURE.follow,
};
const asLead: RigInput = { ...view, lead: { pitch: 0, bank: 0, groupRoom: 0, groupSide: 0, groupAhead: 0, direct: true } };
const settle = (rig: ChaseRig, input: RigInput, frames = 300): ChaseRig => {
  for (let i = 0; i < frames; i++) rig.step(input);
  return rig;
};
const lens = (rig: ChaseRig): number[] => [rig.eye[0], rig.eye[1], rig.eye[2]];

describe('Moxie’s camera and standing trees', () => {
  // An old spruce close behind her: where she ends up every time she trees a squirrel and turns to look for the next.
  const timber = [tree('old-spruce', -18, 0), tree('spruce', -46, 9), tree('spruce', -75, -12), tree('old-spruce', -120, 4)];
  const wood = cameraBlocker([], timber, sheet, flat);

  it('looks through them: trunks behind her neither pull her camera in nor tip it up', () => {
    const open = settle(new ChaseRig(flat), view);
    const among = settle(new ChaseRig(flat, flat, wood), view);
    expect(among.safe).toBe(true);
    expect(among.boom).toBeCloseTo(open.boom, 6);
    expect(among.pitch).toBeCloseTo(open.pitch, 6);
    expect(lens(among)).toEqual(lens(open));
    // And the boom does run through the wood: this is the case, not a near miss.
    let through = false;
    for (let t = 0.05; t < 1 && !through; t += 0.01) through = wood(among.eye[0] * t, among.eye[1] * t, among.focus[2] + (among.eye[2] - among.focus[2]) * t, 0);
    expect(through).toBe(true);
  });

  it('has a picture every frame while she turns on the spot with her back to a trunk', () => {
    const rig = new ChaseRig(flat, flat, wood);
    let unsafe = 0;
    for (let i = 0; i < 600; i++) {
      rig.step({ ...view, heading: (i / 600) * Math.PI * 4, orbit: Math.sin(i / 40) * 1.2, tilt: Math.sin(i / 90) * 0.6 });
      if (!rig.safe) unsafe++;
    }
    expect(unsafe).toBe(0);
  });

  it('the Lead’s camera is as it was: a trunk is wood, and the lens goes round it', () => {
    const open = settle(new ChaseRig(flat), asLead);
    const among = settle(new ChaseRig(flat, flat, wood), asLead);
    expect(wood(among.eye[0], among.eye[1], among.eye[2], 0)).toBe(false);
    expect(Math.hypot(among.eye[0] - open.eye[0], among.eye[1] - open.eye[1], among.eye[2] - open.eye[2])).toBeGreaterThan(5);
    // Asked plainly, a tree is still solid; only a caller that says so leaves it out.
    expect(wood(-18, 0, 40, 0)).toBe(true);
    expect(wood(-18, 0, 40, 0, false)).toBe(false);
  });
});

describe('the tree at Moxie’s back', () => {
  it('thins in front of her, as one ahead of her does: a camera that looks through a trunk must not lose her behind its boughs', () => {
    // A tree thins whole when its trunk stands ahead of her. One she is under, trunk beside or behind her, thins by
    // the part of it that is on the lens's side of her, and only for a camera that looks through timber (on = 2).
    expect(TREE3D_VERT).toMatch(/float own = dot\(rel - uEye, uForward\);/);
    expect(TREE3D_VERT).toMatch(/step\(1\.5, uDogView\.w\) \* \(1\.0 - smoothstep\(uDogView\.z - 10\.0, uDogView\.z - 2\.0, own\)\)/);
    // Either way it is on or off: the 2 never reaches the mix as a 2.
    for (const src of [TREE_VERT, TREE3D_VERT]) {
      expect(src).toMatch(/vAhead = min\(uDogView\.w, 1\.0\) \* /);
      expect(src).not.toMatch(/vAhead = uDogView\.w/);
    }
  });
});

describe('Moxie’s camera and what is built or fallen', () => {
  it('a wall behind her is still a wall: the lens stays on her side of it', () => {
    const wall = cameraBlocker([{ x0: -80, x1: -60, y0: -200, y1: 200, lo: -10, hi: 400 }], [], sheet, flat);
    const open = settle(new ChaseRig(flat), view);
    const rig = settle(new ChaseRig(flat, flat, wall), view);
    expect(open.eye[0]).toBeLessThan(-80);
    expect(rig.safe).toBe(true);
    expect(rig.eye[0]).toBeGreaterThan(-60);
    // Left out with the trees, it would not be: leaving wood out leaves only wood out.
    expect(wall(-70, 0, 40, 0, false)).toBe(true);
  });

  it('with nowhere at all to stand, the lens is still not put inside her: the picture that fades out is of her', () => {
    const rig = settle(new ChaseRig(flat, flat, () => true), view, 60);
    expect(rig.safe).toBe(false);
    expect(Math.hypot(rig.eye[0] - rig.focus[0], rig.eye[1] - rig.focus[1], rig.eye[2] - rig.focus[2])).toBeGreaterThanOrEqual(23.9);
  });
});

describe('the Wild Mountain’s downed timber', () => {
  const field = buildWildField();
  const structures = buildWildStructures(field);
  const ground = WILD_TERRAIN.terrainHeight;
  const standing = buildWildStanding().map((t) => ({ ...t, scale: t.scale * FIGURE.trees }));
  const solid = cameraBlocker(structures.cameraSolids, standing, sheet, ground);

  it('is solid where the wood is and not in the box round it: beside a fallen trunk there is room for a lens', () => {
    const trunks = WILD_TERRAIN.debris!().filter((d) => (d.kind === 'log' || d.kind === 'leaning') && Math.abs(d.b.x - d.a.x) > 22 && Math.abs(d.b.y - d.a.y) > 22);
    expect(trunks.length).toBeGreaterThan(40);
    let onWood = 0, beside = 0, corners = 0;
    for (const d of trunks) {
      // On the wood, a third of the way along it.
      const x = d.a.x + (d.b.x - d.a.x) / 3, y = d.a.y + (d.b.y - d.a.y) / 3;
      const lift = d.kind === 'leaning' ? (22 + 5) / 3 : 0;
      if (solid(x, y, field.sample(x, y) + d.r * 0.6 + lift, 0, false)) onWood++;
      // The two corners of the box round it that the trunk does not run to, brought a quarter of the way in: inside the
      // one box each piece used to be, and well clear of the trunk.
      for (const [cx, cy] of [[d.a.x, d.b.y], [d.b.x, d.a.y]]) {
        const mx = (d.a.x + d.b.x) / 2, my = (d.a.y + d.b.y) / 2;
        const px = cx + (mx - cx) / 4, py = cy + (my - cy) / 4;
        corners++;
        if (!solid(px, py, field.sample(px, py) + 9, 0, false)) beside++;
      }
    }
    expect(onWood / trunks.length).toBeGreaterThan(0.9);
    // A few have a boulder or another log lying in that corner. Every one of them used to be solid.
    expect(beside / corners).toBeGreaterThan(0.9);
  });

  it('keeps Moxie’s picture up for the whole of a hunt down through the trees, however she tips the camera', () => {
    const sim = toDescent();
    const s = sim.state;
    const tilts = [0, -0.6, 0.5];
    const rigs = tilts.map(() => new ChaseRig(ground, ground, solid));
    const unsafe = tilts.map(() => 0);
    let frames = 0, close = 0;
    huntAsMoxie(sim, {
      seconds: 200,
      each: () => {
        const d = s.control.moxie;
        frames++;
        if (solid(s.moxie.pos.x - Math.cos(d.heading + d.cameraYaw) * 40, s.moxie.pos.y - Math.sin(d.heading + d.cameraYaw) * 40, ground(s.moxie.pos.x, s.moxie.pos.y) + 20, CAMERA_SOLID_PAD)) close++;
        rigs.forEach((rig, i) => {
          rig.step({ ...view, pos: s.moxie.pos, heading: d.heading, speed: d.speed, jump: Math.max(0, d.jumpHeight ?? 0), orbit: d.cameraYaw, distance: d.cameraDistance, tilt: tilts[i], field: { x: s.moxie.pos.x, y: s.moxie.pos.y, zoom: 1 } });
          if (!rig.safe) unsafe[i]++;
        });
      },
    });
    // She was in it: squirrels treed, and something solid close behind her for a good part of the run.
    expect(frames).toBeGreaterThan(9000);
    expect(sim.hd.hunt!.treed).toBeGreaterThanOrEqual(15);
    expect(close).toBeGreaterThan(300);
    // 158 frames of this run had no picture, in nine flashes, the longest over two seconds, before the camera looked
    // through standing timber and a fallen trunk was only as solid as its wood.
    expect(unsafe).toEqual([0, 0, 0]);
  }, 120_000);
});
