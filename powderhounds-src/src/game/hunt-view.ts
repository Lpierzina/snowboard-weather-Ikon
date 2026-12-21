// MOXIE'S DAY OFF as the scene draws it: the squirrels on the snow between the trees, up the trunks and out on the
// boughs, the holes where they went under the snow and came up again, and the Lead's flags by the rocks.
//
// A squirrel on the snow is drawn where the rules have it. One in a tree is put on the tree as each view draws that
// tree: up the picture of it on the Classic map, and on the ridge of a real bough of the solid tree in the follow
// camera (chase/tree-mesh.ts), on the side the dog is on, so it sits where she can see it and it can scold her.
//
// On the map a squirrel is a painted figure. In the follow camera the ones near whoever is played are solid
// (chase/squirrel-mesh.ts): this works out, for every squirrel it draws, the pose and the place its solid figure
// would have, and the scene builds the near ones from that and leaves their painted figures out.

import type Phaser from 'phaser';
import type { Vec } from '../sim/geometry';
import { clamp, dist } from '../sim/geometry';
import type { HuntState } from '../sim/heli-drop';
import { SQUIRRELS, type Squirrel, type SquirrelKind, type SquirrelMode } from '../sim/squirrels';
import { WILD_TERRAIN } from '../sim/wild-mountain';
import { SUPERSAMPLE } from './art/atlas';
import type { SquirrelPose } from './chase/squirrel-mesh';
import { activeRegion } from '../sim/region';
import { courseOf } from '../sim/road-course';
import { wildStandingOf } from './chase/wild-site';
import { treeForm, treePerch, treeTurn, trunkFoot } from './chase/tree-mesh';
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

/**
 * Squirrels this near whoever is played are solid in the follow camera, the nearest `most` of them; further off they
 * stay painted, as a crowd of people does.
 */
export const SOLID_SQUIRRELS = { reach: 460, most: 16 } as const;

/** A squirrel as the follow camera would stand it up solid. */
export interface SolidSquirrel {
  /** Its painted figure, which is left out of the picture when this is built. */
  img: Img;
  kind: SquirrelKind;
  x: number;
  y: number;
  /** Above the snow at (x, y). */
  h: number;
  /** The way it faces on the map, radians round from east. */
  yaw: number;
  /** World units to one unit of its mesh. */
  size: number;
  pose: SquirrelPose;
}

interface Shown {
  img: Img;
  shadow: Img;
  chirp: Img | null;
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
  // Whichever mountain the hunt is on: the Wild Mountain's timber, or the valley's beside the road.
  const region = activeRegion();
  const prop = (courseOf(region)?.terrain ?? WILD_TERRAIN).scenery()[tree.prop];
  if (!prop) return null;
  const standing = wildStandingOf(prop, region === 'resort' ? 'wild' : region);
  const form = treeForm(standing.name);
  if (!form) return null;
  const scale = standing.scale * FIGURE.trees;
  // A giant is taller than it is wide: up the tree is by its height.
  const upScale = scale * standing.rise;
  const tall = (prop.kind === 'old-spruce' ? MAP_TREE.old : MAP_TREE.spruce) * prop.scale;
  const cos = Math.cos(s.side);
  const sin = Math.sin(s.side);
  // Up the trunk, on the side she is on.
  const trunk = trunkFoot(standing.name) * scale + 1.2;
  const top = s.up * form.height * upScale;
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
  const wh = top + (perch.z * upScale + 1.4 - top) * ease;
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
  /** Every squirrel drawn this frame as its solid figure would be: the follow camera builds the near ones. */
  readonly solids: SolidSquirrel[] = [];

  sync(view: { hunt: HuntState; dt: number; time: number; centre: Vec; still: boolean; size: number }): void {
    const { hunt, dt, time, centre } = view;
    const host = this.host;
    if (hunt.lap !== this.lap) {
      // A new run: new squirrels, and yesterday's flags and holes are gone with the old ones.
      this.clear();
      this.lap = hunt.lap;
    }
    let drawn = 0;
    this.solids.length = 0;
    for (const s of hunt.squirrels) {
      let had = this.shown.get(s.id);
      const was = had?.mode ?? s.mode;
      // Into the snow, or out of it: a hole where it happened.
      if (had && was !== s.mode && (s.mode === 'tunnel' || was === 'tunnel')) this.hole(s.pos);
      if (had) had.mode = s.mode;
      const far = dist(s.pos, centre) > REACH;
      if (far || s.mode === 'tunnel') {
        if (had) this.hide(had);
        else if (!far) this.shown.set(s.id, this.make(s));
        continue;
      }
      if (!had) {
        had = this.make(s);
        this.shown.set(s.id, had);
      }
      const img = had.img;
      const def = SQUIRRELS[s.kind];
      const size = (def.size / SUPERSAMPLE) * view.size;
      // World units to one unit of the painted figure, which is the unit its solid one is built in.
      const unit = def.size * view.size;
      let pose: 'sit' | 'run-0' | 'run-1' = 'sit';
      let rotation = 0;
      let face = host.seen(s.facing).x;
      const solid: SolidSquirrel = { img, kind: s.kind, x: s.pos.x, y: s.pos.y, h: 0, yaw: Math.atan2(s.facing.y, s.facing.x), size: unit, pose: { stance: 'sit', phase: 0, flick: 0.5 } };
      // Chirping, its tail goes like a whip.
      const chirping = s.chirp > 0 && !view.still;
      if (s.mode === 'climb' || s.mode === 'treed') {
        const at = squirrelInTree(s);
        if (!at) {
          this.hide(had);
          continue;
        }
        // Toward whichever side of the tree it is on.
        face = host.seen({ x: Math.cos(s.side), y: Math.sin(s.side) }).x;
        if (s.mode === 'climb' || at.out < 1) {
          // Head up the trunk, then along the bough.
          pose = view.still || Math.floor(time * 14 + s.id) % 2 ? 'run-0' : 'run-1';
          rotation = (face < 0 ? 1 : -1) * (Math.PI / 2) * (1 - at.out);
          const phase = view.still ? 0.5 : (time * 3.4 + s.id * 0.37) % 1;
          // Belly to the trunk on the way up; then out along the bough, away from it.
          solid.pose = { stance: s.mode === 'climb' ? 'climb' : 'run', phase, flick: 0.5 };
          solid.yaw = s.mode === 'climb' ? s.side + Math.PI : s.side;
        } else {
          // Up there and not coming down: it scolds, with a flick of the tail.
          const scolding = !view.still && Math.sin(time * 1.7 + s.id) > 0.2;
          if (scolding) rotation = Math.sin(time * 11 + s.id * 2.3) * 0.07;
          solid.pose = { stance: 'sit', phase: 0, flick: scolding ? 0.5 + 0.5 * Math.sin(time * 11 + s.id * 2.3) : 0.5 };
          solid.yaw = s.side;
        }
        img.setPosition(at.map.x, at.map.y - at.map.up).setDepth(at.map.y + 1.5);
        host.raise(img, 0);
        host.place(img, { x: at.world.x, y: at.world.y, h: at.world.h, aside: 0 });
        solid.x = at.world.x;
        solid.y = at.world.y;
        solid.h = at.world.h;
        had.shadow.setVisible(false);
      } else {
        const up = Math.max(0, s.height);
        if (s.moving) {
          pose = view.still || Math.floor(s.t * (s.mode === 'forage' ? 7 : 13) + s.id) % 2 ? 'run-0' : 'run-1';
          solid.pose = { stance: 'run', phase: view.still ? 0.5 : (s.t * (s.mode === 'forage' ? 3.5 : 6.5) + s.id * 0.37) % 1, flick: 0.5 };
        } else if (s.mode === 'forage' && !chirping && (time * 0.6 + s.id * 0.37) % 1 >= 0.3) {
          // Looking for food it has its nose in the snow, and sits up now and again to look about.
          pose = 'run-1';
          solid.pose = { stance: 'nose', phase: 0, flick: 0.5 };
        } else {
          solid.pose = { stance: 'sit', phase: 0, flick: chirping ? 0.5 + 0.5 * Math.sin(time * 38 + s.id) : 0.5 };
        }
        img.setPosition(s.pos.x, s.pos.y - up).setDepth(s.pos.y);
        host.raise(img, up);
        host.place(img, null);
        solid.h = up;
        // Its shadow stays on the snow under a hop, and shrinks as it goes up.
        const spread = clamp(1 - up / (26 * unit), 0.55, 1);
        had.shadow.setPosition(s.pos.x, s.pos.y).setDepth(s.pos.y - 0.6).setScale(size * spread).setAlpha(0.5 + 0.5 * spread).setVisible(true);
      }
      const frame = `squirrel-${s.kind}-${pose}`;
      if (had.frame !== frame) {
        had.frame = frame;
        host.setFrame(img, frame);
      }
      img.setScale(size).setFlipX(face < 0).setRotation(rotation).setVisible(true);
      // The chirp of one that has been spooked: a mark by its head for as long as it lasts.
      if (s.chirp > 0 && s.mode !== 'climb' && s.mode !== 'treed') {
        had.chirp ??= host.sprite('squirrel-chirp', s.pos.x, s.pos.y);
        const top = solid.h + 13 * unit;
        const side = face < 0 ? -1 : 1;
        had.chirp.setPosition(s.pos.x + side * 7 * unit, s.pos.y - top).setDepth(s.pos.y + 0.5).setScale(size).setFlipX(side < 0).setAlpha(clamp(s.chirp / 0.25, 0, 1)).setVisible(true);
        host.raise(had.chirp, top);
      } else if (had.chirp) {
        had.chirp.setVisible(false);
      }
      this.solids.push(solid);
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

  private make(s: Squirrel): Shown {
    const shadow = this.host.sprite('squirrel-shadow', s.pos.x, s.pos.y, s.pos.y - 0.6).setVisible(false);
    this.host.lay(shadow);
    return { img: this.host.sprite(`squirrel-${s.kind}-sit`, s.pos.x, s.pos.y).setVisible(false), shadow, chirp: null, mode: s.mode, frame: '' };
  }

  private hide(shown: Shown): void {
    shown.img.setVisible(false);
    shown.shadow.setVisible(false);
    shown.chirp?.setVisible(false);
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

  /** The Lead's flags as they stand: the follow camera builds each one solid, and leaves its painted figure out. */
  get standing(): ReadonlyMap<number, Img> {
    return this.flags;
  }

  clear(): void {
    for (const { img, shadow, chirp } of this.shown.values()) {
      img.destroy();
      shadow.destroy();
      chirp?.destroy();
    }
    this.solids.length = 0;
    for (const img of this.flags.values()) img.destroy();
    for (const { img } of this.holes) img.destroy();
    this.shown.clear();
    this.flags.clear();
    this.holes = [];
    this.drawn = 0;
  }
}
