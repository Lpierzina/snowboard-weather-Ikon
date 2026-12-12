// MOXIE'S DAY OFF as the scene draws it: the squirrels on the snow between the trees, up the trunks and out on the
// boughs, the holes where they went under the snow and came up again, and the Lead's flags by the rocks.
//
// A squirrel on the snow is drawn where the rules have it. One in a tree is put on the tree as each view draws that
// tree: up the picture of it on the Classic map, and on the ridge of a real bough of the solid tree in the follow
// camera (chase/tree-mesh.ts), on the side the dog is on, so it sits where she can see it and it can scold her.

import type Phaser from 'phaser';
import type { Vec } from '../sim/geometry';
import { clamp, dist } from '../sim/geometry';
import type { HuntState } from '../sim/heli-drop';
import { SQUIRRELS, type Squirrel, type SquirrelMode } from '../sim/squirrels';
import { WILD_TERRAIN } from '../sim/wild-mountain';
import { SUPERSAMPLE } from './art/atlas';
import { wildStandingOf } from './chase/wild-site';
import { treeForm, treePerch, treeTurn } from './chase/tree-mesh';
import { FIGURE } from './figure-scale';

type Img = Phaser.GameObjects.Image;

export interface HuntViewHost {
  sprite(name: string, x: number, y: number, depth?: number): Img;
  setFrame(img: Img, name: string): void;
  /** Off the snow by this much: drawn that far up the map, and put back at that height by the follow camera. */
  raise(img: Img, height: number): void;
  /** Exactly here in the follow camera's world, whatever the map does with it; null to let it follow the map again. */
  place(img: Img, at: { x: number; y: number; h: number; aside: number } | null): void;
  /** Painted on the snow rather than stood on it. */
  lay(img: Img): void;
  /** A direction on the mountain as the player sees it on the screen. */
  seen(facing: Vec): Vec;
}

/** How tall the Classic map draws a spruce and an old spruce at scale 1, foot to tip, in world units. */
const MAP_TREE = { spruce: 100, old: 144 } as const;
/** Squirrels are drawn within this of whoever is played; a hole in the snow lasts this long. */
const REACH = 1250;
const HOLE_FOR = 9;
/** Seconds from the top of the trunk out to its perch. */
const SETTLE = 0.45;
/**
 * A squirrel against a person in the follow camera, where it is seen from a dog's height and from close by: a
 * little under the size the map draws it at, which is large so that it can be found from above.
 */
export const SQUIRREL_FOLLOW = 0.62;

interface Shown {
  img: Img;
  mode: SquirrelMode;
  frame: string;
}

interface Hole {
  img: Img;
  age: number;
}

/** Where a squirrel in a tree is: on the Classic map (x, y, and how far up the picture), and in the follow camera. */
export function squirrelInTree(s: Squirrel): { map: { x: number; y: number; up: number }; world: { x: number; y: number; h: number }; out: number } | null {
  const tree = s.tree;
  if (!tree) return null;
  const prop = WILD_TERRAIN.scenery()[tree.prop];
  if (!prop) return null;
  const standing = wildStandingOf(prop);
  const form = treeForm(standing.name);
  if (!form) return null;
  const scale = standing.scale * FIGURE.trees;
  const tall = (prop.kind === 'old-spruce' ? MAP_TREE.old : MAP_TREE.spruce) * prop.scale;
  const cos = Math.cos(s.side);
  const sin = Math.sin(s.side);
  // Up the trunk, on the side she is on.
  const trunk = Math.max(1.1, form.height * 0.022) * scale + 1.2;
  const top = s.up * form.height * scale;
  if (s.mode === 'climb') {
    const k = s.climbed;
    return { map: { x: prop.pos.x + cos * 2.5, y: prop.pos.y, up: k * s.up * tall }, world: { x: prop.pos.x + cos * trunk, y: prop.pos.y + sin * trunk, h: k * top }, out: 0 };
  }
  // Then out along the nearest bough to where it sits.
  const turn = treeTurn(prop.pos.x, prop.pos.y);
  const perch = treePerch(standing.name, s.side - turn, s.up);
  if (!perch) return null;
  const c = Math.cos(turn);
  const n = Math.sin(turn);
  const px = (perch.x * c - perch.y * n) * scale;
  const py = (perch.x * n + perch.y * c) * scale;
  const out = clamp(s.t / SETTLE, 0, 1);
  const ease = out * out * (3 - 2 * out);
  const wx = prop.pos.x + cos * trunk + (px - cos * trunk) * ease;
  const wy = prop.pos.y + sin * trunk + (py - sin * trunk) * ease;
  const wh = top + (perch.z * scale + 1.4 - top) * ease;
  const share = perch.z / form.height;
  return {
    map: { x: prop.pos.x + cos * 2.5 + ((px / scale) * prop.scale - cos * 2.5) * ease, y: prop.pos.y, up: (s.up + (share - s.up) * ease) * tall },
    world: { x: wx, y: wy, h: wh },
    out: ease,
  };
}

export class HuntView {
  private readonly shown = new Map<number, Shown>();
  private readonly flags = new Map<number, Img>();
  private holes: Hole[] = [];
  private lap = -1;

  constructor(private readonly host: HuntViewHost) {}

  /** Squirrels drawn this frame, for the browser checks. */
  drawn = 0;

  sync(view: { hunt: HuntState; dt: number; time: number; centre: Vec; still: boolean; size: number }): void {
    const { hunt, dt, time, centre } = view;
    const host = this.host;
    if (hunt.lap !== this.lap) {
      // A new run: new squirrels, and yesterday's flags and holes are gone with the old ones.
      this.clear();
      this.lap = hunt.lap;
    }
    let drawn = 0;
    for (const s of hunt.squirrels) {
      let had = this.shown.get(s.id);
      const was = had?.mode ?? s.mode;
      // Into the snow, or out of it: a hole where it happened.
      if (had && was !== s.mode && (s.mode === 'tunnel' || was === 'tunnel')) this.hole(s.pos);
      if (had) had.mode = s.mode;
      const far = dist(s.pos, centre) > REACH;
      if (far || s.mode === 'tunnel') {
        if (had) had.img.setVisible(false);
        else if (!far) this.shown.set(s.id, { img: this.make(s), mode: s.mode, frame: '' });
        continue;
      }
      if (!had) {
        had = { img: this.make(s), mode: s.mode, frame: '' };
        this.shown.set(s.id, had);
      }
      const img = had.img;
      const def = SQUIRRELS[s.kind];
      const size = (def.size / SUPERSAMPLE) * view.size;
      let pose: 'sit' | 'run-0' | 'run-1' = 'sit';
      let rotation = 0;
      let face = host.seen(s.facing).x;
      if (s.mode === 'climb' || s.mode === 'treed') {
        const at = squirrelInTree(s);
        if (!at) {
          img.setVisible(false);
          continue;
        }
        // Toward whichever side of the tree it is on.
        face = host.seen({ x: Math.cos(s.side), y: Math.sin(s.side) }).x;
        if (s.mode === 'climb' || at.out < 1) {
          // Head up the trunk, then along the bough.
          pose = view.still || Math.floor(time * 14 + s.id) % 2 ? 'run-0' : 'run-1';
          rotation = (face < 0 ? 1 : -1) * (Math.PI / 2) * (1 - at.out);
        } else if (!view.still) {
          // Up there and not coming down: it scolds, with a flick of the tail.
          rotation = Math.sin(time * 11 + s.id * 2.3) * 0.07 * (Math.sin(time * 1.7 + s.id) > 0.2 ? 1 : 0);
        }
        img.setPosition(at.map.x, at.map.y - at.map.up).setDepth(at.map.y + 1.5);
        host.raise(img, 0);
        host.place(img, { x: at.world.x, y: at.world.y, h: at.world.h, aside: 0 });
      } else {
        if (s.moving) pose = view.still || Math.floor(s.t * (s.mode === 'forage' ? 7 : 13) + s.id) % 2 ? 'run-0' : 'run-1';
        // Looking for food it has its nose in the snow, and sits up now and again to look about.
        else if (s.mode === 'forage') pose = (time * 0.6 + s.id * 0.37) % 1 < 0.3 ? 'sit' : 'run-1';
        const up = Math.max(0, s.height);
        img.setPosition(s.pos.x, s.pos.y - up).setDepth(s.pos.y);
        host.raise(img, up);
        host.place(img, null);
      }
      const frame = `squirrel-${s.kind}-${pose}`;
      if (had.frame !== frame) {
        had.frame = frame;
        host.setFrame(img, frame);
      }
      img.setScale(size).setFlipX(face < 0).setRotation(rotation).setVisible(true);
      drawn++;
    }
    this.drawn = drawn;

    for (const rock of hunt.rocks) {
      if (!rock.flagged || this.flags.has(rock.id)) continue;
      // On the uphill side of the rock, where whoever comes down next sees it first.
      const y = rock.pos.y - rock.r - 6;
      this.flags.set(rock.id, host.sprite('flag-rock', rock.pos.x, y, y));
    }

    for (const hole of this.holes) {
      hole.age += dt;
      hole.img.setAlpha(clamp(1 - (hole.age - HOLE_FOR * 0.6) / (HOLE_FOR * 0.4), 0, 1));
    }
    while (this.holes.length && this.holes[0].age >= HOLE_FOR) this.holes.shift()?.img.destroy();
  }

  private make(s: Squirrel): Img {
    return this.host.sprite(`squirrel-${s.kind}-sit`, s.pos.x, s.pos.y).setVisible(false);
  }

  private hole(at: Vec): void {
    const img = this.host.sprite('squirrel-hole', at.x, at.y, at.y - 4);
    this.host.lay(img);
    this.holes.push({ img, age: 0 });
    if (this.holes.length > 40) this.holes.shift()?.img.destroy();
  }

  /** How many flags are standing, for the browser checks. */
  get flagged(): number {
    return this.flags.size;
  }

  clear(): void {
    for (const { img } of this.shown.values()) img.destroy();
    for (const img of this.flags.values()) img.destroy();
    for (const { img } of this.holes) img.destroy();
    this.shown.clear();
    this.flags.clear();
    this.holes = [];
    this.drawn = 0;
  }
}
