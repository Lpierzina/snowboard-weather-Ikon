// MOXIE'S DAY OFF: the squirrels of the Wild Mountain's timber, and the rules of treeing them.
//
// Three kinds live in the trees and come down to look for food on the snow between them: the white ones, small
// and fast and hard to see on the snow; the gray ones, bigger and slower; and the brown ones, which hop and jink.
// All of them run from Moxie. None of them wants to be up a tree with a dog under it: they dash and stop to look
// back, they dive into the snow and tunnel out somewhere else, and only when she has pressed them (close on their
// heels, or dash after dash without shaking her, or a dive into the snow beside them) do they bolt for the nearest
// trunk and climb. Once up they stay up, scolding: a treed squirrel is treed for the rest of the run.
//
// Moxie smells them long before she sees them. With her nose down she can smell one under the snow when she is
// close, and a dive into the snow beside one flushes it out and up a tree.
//
// Pure rules: no Phaser, no DOM. The mountain is asked through `HuntWorld`, so the rules never know which one it is.

import type { Vec } from './geometry';
import { add, clamp, closestPointOnPolyline, dist, normalize, pointAlong, polylineLength, rotate, scale, sub } from './geometry';
import { stream } from './rng';

export type SquirrelKind = 'white' | 'gray' | 'brown';
export const SQUIRREL_KINDS: readonly SquirrelKind[] = ['white', 'gray', 'brown'];

/**
 * - `forage`: on the snow near its own tree, hopping about and stopping to dig.
 * - `alert`: sat up, watching. It has noticed Moxie, or has just come up out of the snow.
 * - `flee`: a dash away from her, then a stop to look back.
 * - `tunnel`: under the snow, on its way to somewhere else. Out of sight; in reach of her nose only close to.
 * - `to-tree`: bolting for a trunk.
 * - `climb`: going up it.
 * - `treed`: up it, and staying there.
 */
export type SquirrelMode = 'forage' | 'alert' | 'flee' | 'tunnel' | 'to-tree' | 'climb' | 'treed';

export interface SquirrelDef {
  kind: SquirrelKind;
  name: string;
  /** Drawn size against a gray squirrel's. */
  size: number;
  /** World units a second at a dash, and under the snow. */
  speed: number;
  tunnelSpeed: number;
  /** Seconds a dash lasts, and the stop to look back after it. */
  dash: number;
  pause: number;
  /** How near Moxie gets before it sits up, and how near before it runs without waiting. */
  notice: number;
  bolt: number;
  /** Moxie this close behind it and it makes for a tree. */
  press: number;
  /** Dashes it will run with her still on it before it gives in and makes for a tree. */
  nerve: number;
  /** The chance, at the end of a dash, that it dives into the snow instead of running again. */
  tunnel: number;
  /** How far off Moxie or the Lead can pick it out on the snow. */
  sight: number;
  /** How high it hops as it runs, and how hard it jinks from side to side, radians. */
  hop: number;
  jink: number;
  /** Seconds up the trunk. */
  climb: number;
}

export const SQUIRRELS: Record<SquirrelKind, SquirrelDef> = {
  // Small, quick and the colour of the snow: seen late, and gone under it more often than not.
  white: { kind: 'white', name: 'White squirrel', size: 0.8, speed: 185, tunnelSpeed: 78, dash: 0.9, pause: 0.5, notice: 170, bolt: 90, press: 44, nerve: 4, tunnel: 0.45, sight: 200, hop: 2.2, jink: 0.35, climb: 0.55 },
  // The big ones: slower, seen from a long way off, and soonest up a tree.
  gray: { kind: 'gray', name: 'Gray squirrel', size: 1.25, speed: 122, tunnelSpeed: 56, dash: 1.2, pause: 0.9, notice: 135, bolt: 70, press: 56, nerve: 2, tunnel: 0.16, sight: 340, hop: 2.8, jink: 0.25, climb: 0.9 },
  // The jumpy ones: high hops and a change of direction every few strides.
  brown: { kind: 'brown', name: 'Brown squirrel', size: 1, speed: 150, tunnelSpeed: 64, dash: 0.75, pause: 0.6, notice: 150, bolt: 80, press: 50, nerve: 3, tunnel: 0.28, sight: 290, hop: 6.5, jink: 1.05, climb: 0.7 },
};

/** Tunable. Distances are world units; `× 0.72` of a unit a second is a km/h on the speedometer. */
export const HUNT = {
  /** The run: this long from the drop, this many treed, and this many rocks flagged by the Lead. */
  seconds: 300,
  goal: 20,
  flags: 5,
  /** Squirrels on the mountain for a run, and how the three kinds share it. */
  population: 56,
  share: { gray: 0.4, brown: 0.33, white: 0.27 } as Record<SquirrelKind, number>,
  /** A home tree is this far off the Lead's line at least and at most, and this far from the next home. */
  home: { near: 40, far: 430, apart: 95 },
  /** How far a forager strays from its tree, how fast it hops about, and how often it digs for food under the snow. */
  forage: { range: 62, speed: 34, rest: [0.6, 2.4] as const, dig: 0.22, digFor: [1.1, 2.2] as const, digReach: [18, 46] as const },
  /** A tunnel comes up this far from where it went down. */
  tunnel: [85, 170] as const,
  /** With Moxie this far off after a dash it has shaken her: it stops running and goes back to looking for food. */
  safe: 270,
  /** A squirrel looks this far for a trunk to climb; with none in reach it keeps running toward the nearest timber. */
  treeReach: 230,
  /** It never runs or tunnels to where there is no tree within this: the timber is where it lives, and it stays in it. */
  cover: 150,
  /** How far up a tree it sits, as a share of the tree, and how far out from the trunk as a share of its spread. */
  perch: { up: [0.24, 0.36] as const, out: 0.3 },
  /** Moxie's nose: any squirrel on the snow this far off is in the air; one under the snow only this close, nose down. */
  scent: 520,
  nose: 150,
  /**
   * A dive into the snow by Moxie: one under the snow this close comes out and makes for a tree, and so does one on
   * the snow this close. Stood right over a tunnel she flushes it without diving.
   */
  flush: 58,
  scare: 74,
  over: 15,
  /** A squirrel that was in sight stays on the map this long after it is lost to sight, fading, where it was last seen. */
  remember: 5,
  /** The Lead's eyes are higher off the snow than a dog's: this much further than hers. */
  leadSight: 1.35,
  /** A flag goes in from this close to a rock's edge. */
  flagReach: 56,
  /** Rocks the Lead is asked about lie within this of the Lead's line. */
  rockReach: 480,
  /**
   * Choosing for herself with the Lead at the controls, Moxie goes for a squirrel no further than this from the
   * Lead; sent by the Lead, this far.
   */
  leash: 460,
  sendLeash: 820,
  /** Moxie this near the aircraft loads the party. */
  padReach: 46,
  /** A squirrel looking for food further than this from anyone is left as it is until somebody comes near. */
  asleep: 1150,
} as const;

/** A tree as the squirrels know it: where its trunk is, how thick, and how big the tree is against an ordinary one. */
export interface HuntTree {
  /** Index into the mountain's scenery, so a view can find the same tree. */
  prop: number;
  pos: Vec;
  r: number;
  scale: number;
}

/** What the rules ask of the mountain. */
export interface HuntWorld {
  treesNear(p: Vec, reach: number): readonly HuntTree[];
  /** Ground a squirrel can be on: inside the mountain, off bare rock and away from a cliff's edge. */
  open(p: Vec): boolean;
  /** Snow soft enough to dive into. */
  soft(p: Vec): boolean;
}

export interface Squirrel {
  id: number;
  kind: SquirrelKind;
  pos: Vec;
  facing: Vec;
  mode: SquirrelMode;
  /** Seconds in the mode. */
  t: number;
  /** Its own tree, where it forages. */
  home: Vec;
  /** Where it is going: a spot to forage at, the end of a dash, where a tunnel comes up, the foot of a trunk. */
  goal: Vec | null;
  /** The tree it is climbing or sitting in, which side of the trunk it is on, and how far up, 0..1 of the tree. */
  tree: HuntTree | null;
  side: number;
  up: number;
  /** 0 at the foot of the trunk, 1 on its perch. */
  climbed: number;
  /** Height above the snow as it hops; under the snow in a tunnel this is negative. */
  height: number;
  /** Seconds left of the dash or the rest it is in, and how long the tunnel it is in takes. */
  left: number;
  span: number;
  /** Dashes run with Moxie still on it. */
  nerve: number;
  /** Its own run of chance: the same squirrel does the same thing in the same place every time. */
  rng: number;
  /** Moving this step. */
  moving: boolean;
  /** The run's clock when it was treed, and who treed it. */
  treedAt: number | null;
  /** Seconds since Moxie and since the Lead last saw it, and where that was. Infinity: never. */
  seenByMoxie: number;
  seenByLead: number;
  lastSeen: Vec | null;
}

export type SquirrelEvent =
  | { kind: 'treed'; id: number; squirrel: SquirrelKind; at: Vec }
  | { kind: 'dive'; id: number; at: Vec }
  | { kind: 'surface'; id: number; at: Vec }
  | { kind: 'flushed'; id: number; at: Vec }
  | { kind: 'bolt'; id: number; at: Vec };

/** What the squirrels need to know about Moxie this step. */
export interface HuntDog {
  pos: Vec;
  /** Under the snow in a dive. */
  under: boolean;
  /** Digging, or stood with her nose in the snow. */
  nose: boolean;
}

function chance(s: Squirrel): number {
  s.rng = (s.rng + 0x6d2b79f5) >>> 0;
  let t = s.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const between = (s: Squirrel, lo: number, hi: number): number => lo + (hi - lo) * chance(s);

/**
 * Where the squirrels live on a run: home trees spread down the timber either side of the Lead's line, no two close
 * together, the three kinds mixed. The same seed and lap plant the same squirrels at the same trees.
 */
export function plantSquirrels(seed: string, lap: number, line: readonly Vec[], world: HuntWorld, population: number = HUNT.population): Squirrel[] {
  const rng = stream(seed, `squirrels-${lap}`);
  const length = polylineLength(line);
  // Every tree a squirrel could call home, by how far down the line it stands.
  const homes: { tree: HuntTree; along: number }[] = [];
  const seenTree = new Set<number>();
  for (let along = 0; along <= length; along += 120) {
    const p = pointAlong(line, along);
    for (const tree of world.treesNear(p, HUNT.home.far)) {
      if (seenTree.has(tree.prop)) continue;
      seenTree.add(tree.prop);
      const c = closestPointOnPolyline(tree.pos, line);
      if (c.distance < HUNT.home.near || c.distance > HUNT.home.far) continue;
      homes.push({ tree, along: c.along });
    }
  }
  if (!homes.length) return [];
  homes.sort((a, b) => a.along - b.along || a.tree.prop - b.tree.prop);
  const first = homes[0].along;
  const last = homes[homes.length - 1].along;
  const out: Squirrel[] = [];
  const taken: Vec[] = [];
  // One squirrel to each stretch of the timbered line, so they are spread down the whole of it.
  for (let i = 0; i < population; i++) {
    const from = first + ((last - first) * i) / population;
    const to = first + ((last - first) * (i + 1)) / population;
    const stretch = homes.filter((h) => h.along >= from && h.along <= to && !taken.some((q) => dist(q, h.tree.pos) < HUNT.home.apart));
    const roll = rng.next();
    const kindRoll = rng.next();
    const turn = rng.range(0, Math.PI * 2);
    const out0 = rng.range(14, 40);
    if (!stretch.length) continue;
    const home = stretch[Math.floor(roll * stretch.length) % stretch.length].tree;
    const kind: SquirrelKind = kindRoll < HUNT.share.gray ? 'gray' : kindRoll < HUNT.share.gray + HUNT.share.brown ? 'brown' : 'white';
    let pos = add(home.pos, scale({ x: Math.cos(turn), y: Math.sin(turn) }, home.r + out0));
    if (!world.open(pos)) pos = add(home.pos, scale({ x: Math.cos(turn + Math.PI), y: Math.sin(turn + Math.PI) }, home.r + out0));
    if (!world.open(pos)) continue;
    taken.push(home.pos);
    out.push({
      id: out.length, kind, pos, facing: { x: Math.cos(turn), y: Math.sin(turn) }, mode: 'forage', t: 0, home: { ...home.pos }, goal: null, tree: null, side: 0, up: 0,
      climbed: 0, height: 0, left: rng.range(0.2, 2), span: 0, nerve: 0, rng: (Math.floor(rng.next() * 4294967296) ^ (out.length * 2654435761)) >>> 0, moving: false,
      treedAt: null, seenByMoxie: Infinity, seenByLead: Infinity, lastSeen: null,
    });
  }
  return out;
}

/** The trunk a pressed squirrel makes for: a near one, and not one it would have to run at the dog to reach. */
function pickTree(s: Squirrel, dog: Vec, world: HuntWorld, reach: number): HuntTree | null {
  let best: HuntTree | null = null;
  let cost = Infinity;
  const gap = Math.max(1, dist(s.pos, dog));
  for (const tree of world.treesNear(s.pos, reach)) {
    const d = dist(s.pos, tree.pos);
    const toward = d > 1 ? ((tree.pos.x - s.pos.x) * (dog.x - s.pos.x) + (tree.pos.y - s.pos.y) * (dog.y - s.pos.y)) / (d * gap) : 0;
    // A trunk beyond the dog is no good; one to the side or behind is as good as it is near.
    const c = d + (toward > 0.5 && d > gap * 0.6 ? 400 : toward > 0 ? 60 * toward : 0);
    if (c < cost) {
      cost = c;
      best = tree;
    }
  }
  return best;
}

function head(s: Squirrel, to: Vec): void {
  const d = sub(to, s.pos);
  if (Math.hypot(d.x, d.y) > 0.01) s.facing = normalize(d);
}

/** One stride toward a point, on ground it can be on. False when the way is shut. */
function run(s: Squirrel, to: Vec, speed: number, dt: number, world: HuntWorld): boolean {
  const d = dist(s.pos, to);
  if (d < 0.01) return true;
  const stepLen = Math.min(d, speed * dt);
  const dir = scale(sub(to, s.pos), 1 / d);
  for (const turn of [0, 0.7, -0.7, 1.4, -1.4]) {
    const way = turn ? rotate(dir, turn) : dir;
    const next = add(s.pos, scale(way, stepLen));
    if (!world.open(next)) continue;
    s.pos = next;
    s.facing = way;
    s.moving = true;
    return true;
  }
  return false;
}

function toTree(s: Squirrel, dog: Vec, world: HuntWorld): void {
  const tree = pickTree(s, dog, world, HUNT.treeReach) ?? pickTree(s, dog, world, HUNT.treeReach * 3);
  s.mode = 'to-tree';
  s.t = 0;
  s.height = 0;
  s.tree = tree;
  s.goal = tree ? { ...tree.pos } : null;
}

/** Ground it will run to: open, and with a tree near enough to make for. */
function inCover(p: Vec, world: HuntWorld): boolean {
  return world.open(p) && world.treesNear(p, HUNT.cover).length > 0;
}

/**
 * A dash away from her: straight away if that keeps it in the timber, else the nearest way round that does. With
 * no way to run that is not out into the open, it makes for a tree there and then. False when it did that.
 */
function startDash(s: Squirrel, dog: Vec, def: SquirrelDef, world: HuntWorld): boolean {
  const away = normalize(sub(s.pos, dog));
  const dir = rotate(Math.hypot(away.x, away.y) > 0.01 ? away : s.facing, between(s, -def.jink, def.jink));
  const span = def.dash * between(s, 0.85, 1.15);
  const side = chance(s) < 0.5 ? 1 : -1;
  for (const turn of [0, 0.7 * side, -0.7 * side, 1.3 * side, -1.3 * side, 1.9 * side, -1.9 * side]) {
    const way = turn ? rotate(dir, turn) : dir;
    if (!inCover(add(s.pos, scale(way, def.speed * span)), world)) continue;
    s.mode = 'flee';
    s.t = 0;
    s.left = span;
    s.facing = way;
    s.goal = null;
    return true;
  }
  toTree(s, dog, world);
  return false;
}

function startTunnel(s: Squirrel, dog: Vec | null, world: HuntWorld, reach: readonly [number, number], speed: number): boolean {
  if (!world.soft(s.pos)) return false;
  const away = dog ? normalize(sub(s.pos, dog)) : s.facing;
  for (let tries = 0; tries < 6; tries++) {
    const dir = rotate(away, between(s, -1.1, 1.1));
    const exit = add(s.pos, scale(dir, between(s, reach[0], reach[1])));
    if (!inCover(exit, world) || !world.soft(exit)) continue;
    s.mode = 'tunnel';
    s.t = 0;
    s.goal = exit;
    s.span = dist(s.pos, exit) / speed;
    s.left = s.span;
    s.height = 0;
    head(s, exit);
    return true;
  }
  return false;
}

/**
 * Move every squirrel on by `dt`. `now` is the run's own clock. Moxie's dive, her nose and how close she is are all
 * the squirrels answer to; the Lead rides past and they sit up and watch.
 */
export function stepSquirrels(list: Squirrel[], dog: HuntDog | null, world: HuntWorld, dt: number, now: number, watchers: readonly Vec[] = []): SquirrelEvent[] {
  const events: SquirrelEvent[] = [];
  for (const s of list) {
    const def = SQUIRRELS[s.kind];
    s.moving = false;
    if (s.mode === 'treed') {
      s.t += dt;
      continue;
    }
    if (s.mode === 'forage' && watchers.length && watchers.every((w) => dist(w, s.pos) > HUNT.asleep)) continue;
    s.t += dt;
    const gap = dog ? dist(s.pos, dog.pos) : Infinity;

    if (s.mode === 'climb') {
      s.climbed = clamp(s.t / def.climb, 0, 1);
      if (s.climbed >= 1) {
        s.mode = 'treed';
        s.t = 0;
        s.treedAt = now;
        events.push({ kind: 'treed', id: s.id, squirrel: s.kind, at: { ...s.pos } });
      }
      continue;
    }

    if (s.mode === 'tunnel') {
      // Under the snow: a shallow arc down and back up, along the way to where it comes out.
      const through = s.span > 0 ? clamp(1 - s.left / s.span, 0, 1) : 1;
      if (s.t - dt <= 0) events.push({ kind: 'dive', id: s.id, at: { ...s.pos } });
      const flushed = dog && ((dog.under && gap < HUNT.flush) || gap < HUNT.over || (dog.nose && gap < HUNT.over * 2));
      if (flushed && dog) {
        events.push({ kind: 'flushed', id: s.id, at: { ...s.pos } });
        s.nerve = def.nerve;
        toTree(s, dog.pos, world);
        continue;
      }
      if (s.goal) run(s, s.goal, s.span > 0 ? dist(s.pos, s.goal) / Math.max(dt, s.left) : def.tunnelSpeed, dt, world);
      s.left -= dt;
      s.height = -3.2 * Math.sin(Math.PI * through);
      if (s.left <= 0 || !s.goal || dist(s.pos, s.goal) < 1) {
        s.mode = 'alert';
        s.t = 0;
        s.left = def.pause;
        s.height = 0;
        s.goal = null;
        events.push({ kind: 'surface', id: s.id, at: { ...s.pos } });
      }
      continue;
    }

    // A dive into the snow beside it is more than it can stand.
    if (dog?.under && gap < HUNT.scare && s.mode !== 'to-tree') {
      events.push({ kind: 'bolt', id: s.id, at: { ...s.pos } });
      s.nerve = def.nerve;
      toTree(s, dog.pos, world);
    }

    if (s.mode === 'to-tree') {
      const tree = s.tree;
      if (!tree) {
        // No trunk in reach: on toward the nearest timber there is, or away from her.
        const far = dog ? pickTree(s, dog.pos, world, HUNT.treeReach * 3) : null;
        if (far) {
          s.tree = far;
          s.goal = { ...far.pos };
        } else if (dog && world.treesNear(s.pos, HUNT.treeReach * 3).length) {
          startDash(s, dog.pos, def, world);
        } else {
          // No tree anywhere near: it stops where it is and watches her.
          s.mode = 'alert';
          s.t = 0;
          s.left = def.pause;
        }
        continue;
      }
      const foot = dist(s.pos, tree.pos);
      if (foot <= tree.r + 2.5) {
        s.mode = 'climb';
        s.t = 0;
        s.climbed = 0;
        s.height = 0;
        s.up = between(s, HUNT.perch.up[0], HUNT.perch.up[1]);
        // It goes up the side away from her and sits where it can look down at her.
        const from = dog ? sub(dog.pos, tree.pos) : s.facing;
        s.side = Math.atan2(from.y, from.x) + between(s, -0.5, 0.5);
        s.pos = add(tree.pos, scale(normalize(sub(s.pos, tree.pos)), Math.min(foot, tree.r)));
        continue;
      }
      // Straight at the trunk: nothing is in a squirrel's way that it cannot go over or round.
      const stride = Math.min(foot, def.speed * 1.15 * dt);
      s.facing = normalize(sub(tree.pos, s.pos));
      s.pos = add(s.pos, scale(s.facing, stride));
      s.moving = true;
      s.height = def.hop * Math.abs(Math.sin(s.t * 13));
      continue;
    }

    if (s.mode === 'flee') {
      if (dog && gap < def.press) {
        toTree(s, dog.pos, world);
        continue;
      }
      s.left -= dt;
      if (s.left > 0) {
        // Jinking as it goes: the brown ones most of all.
        if (def.jink > 0.5 && Math.floor(s.t / 0.28) !== Math.floor((s.t - dt) / 0.28)) s.facing = rotate(s.facing, between(s, -def.jink, def.jink) * 0.6);
        if (!run(s, add(s.pos, scale(s.facing, 40)), def.speed, dt, world) && dog) startDash(s, dog.pos, def, world);
        s.height = def.hop * Math.abs(Math.sin(s.t * 12));
        continue;
      }
      // The end of a dash: a look back.
      s.height = 0;
      if (dog && gap < HUNT.safe) {
        s.nerve++;
        if (s.nerve >= def.nerve) {
          toTree(s, dog.pos, world);
          continue;
        }
        if (chance(s) < def.tunnel && startTunnel(s, dog.pos, world, HUNT.tunnel, def.tunnelSpeed)) continue;
      }
      s.mode = 'alert';
      s.t = 0;
      s.left = def.pause;
      if (dog) head(s, dog.pos);
      continue;
    }

    if (s.mode === 'alert') {
      s.left -= dt;
      if (dog && gap < def.bolt) {
        startDash(s, dog.pos, def, world);
        continue;
      }
      if (s.left > 0) {
        if (dog && gap < HUNT.safe) head(s, dog.pos);
        continue;
      }
      if (dog && gap < Math.max(def.notice, s.nerve > 0 ? HUNT.safe : 0)) {
        startDash(s, dog.pos, def, world);
        continue;
      }
      // She has gone: where it has ended up is home now, by the nearest tree.
      const near = world.treesNear(s.pos, 120);
      if (near.length) s.home = { ...near.reduce((a, b) => (dist(b.pos, s.pos) < dist(a.pos, s.pos) ? b : a)).pos };
      s.nerve = Math.max(0, s.nerve - 1);
      s.mode = 'forage';
      s.t = 0;
      s.left = between(s, HUNT.forage.rest[0], HUNT.forage.rest[1]);
      s.goal = null;
      continue;
    }

    // Foraging.
    if (dog && gap < def.bolt) {
      startDash(s, dog.pos, def, world);
      continue;
    }
    if (dog && gap < def.notice) {
      s.mode = 'alert';
      s.t = 0;
      s.left = def.pause * 0.8;
      s.goal = null;
      s.height = 0;
      head(s, dog.pos);
      continue;
    }
    if (s.goal) {
      const there = dist(s.pos, s.goal) < 2 || !run(s, s.goal, HUNT.forage.speed, dt, world);
      s.height = s.moving ? def.hop * 0.5 * Math.abs(Math.sin(s.t * 9)) : 0;
      if (there) {
        s.goal = null;
        s.height = 0;
        s.left = between(s, HUNT.forage.rest[0], HUNT.forage.rest[1]);
      }
      continue;
    }
    s.left -= dt;
    if (s.left > 0) continue;
    // Something under the snow: down after it, and up again a little way off.
    if (chance(s) < HUNT.forage.dig && startTunnel(s, null, world, HUNT.forage.digReach, between(s, HUNT.forage.digReach[0], HUNT.forage.digReach[1]) / between(s, HUNT.forage.digFor[0], HUNT.forage.digFor[1]))) continue;
    const turn = between(s, 0, Math.PI * 2);
    const spot = add(s.home, scale({ x: Math.cos(turn), y: Math.sin(turn) }, between(s, 10, HUNT.forage.range)));
    if (world.open(spot)) s.goal = spot;
    else s.left = 0.3;
  }
  return events;
}

/** Whether a squirrel is where eyes can find it: on the snow or on a trunk, never under the snow. */
export function inTheOpen(s: Squirrel): boolean {
  return s.mode !== 'tunnel';
}

/**
 * What Moxie and the Lead can see this step. A squirrel in the open inside a watcher's sight is seen; one that was
 * seen is remembered where it was for a few seconds after. A treed squirrel is known for good.
 */
export function watchSquirrels(list: Squirrel[], moxie: Vec | null, lead: Vec | null, dt: number): void {
  for (const s of list) {
    s.seenByMoxie += dt;
    s.seenByLead += dt;
    if (s.mode === 'treed') {
      s.seenByMoxie = 0;
      s.seenByLead = 0;
      s.lastSeen = { ...s.pos };
      continue;
    }
    if (!inTheOpen(s)) continue;
    const sight = SQUIRRELS[s.kind].sight;
    const byMoxie = !!moxie && dist(moxie, s.pos) <= sight;
    const byLead = !!lead && dist(lead, s.pos) <= sight * HUNT.leadSight;
    if (byMoxie) s.seenByMoxie = 0;
    if (byLead) s.seenByLead = 0;
    if (byMoxie || byLead) s.lastSeen = { ...s.pos };
  }
}

/** Seen now or a moment ago, by either of them: what the map shows. Treed ones always. */
export function known(s: Squirrel): boolean {
  return s.mode === 'treed' || Math.min(s.seenByMoxie, s.seenByLead) <= HUNT.remember;
}

export interface Scent {
  /** 0 nothing in the air, 1 right on top of one. */
  strength: number;
  /** The squirrel it is, which way it lies from her, and how far. */
  id: number | null;
  toward: Vec | null;
  distance: number | null;
  /** It is under the snow. */
  under: boolean;
}

/**
 * What Moxie's nose has: the nearest squirrel not yet treed. One on the snow carries a long way on the air; one
 * under the snow she has only with her nose down, and only close.
 */
export function scentOf(list: readonly Squirrel[], moxie: Vec, noseDown: boolean): Scent {
  let best: Squirrel | null = null;
  let strength = 0;
  let gap = Infinity;
  for (const s of list) {
    if (s.mode === 'treed' || s.mode === 'climb') continue;
    const d = dist(moxie, s.pos);
    const under = s.mode === 'tunnel';
    const reach = under ? (noseDown ? HUNT.nose : 0) : HUNT.scent;
    if (d > reach) continue;
    // Nose down, what is close is stronger; what is under the snow is as strong as it is near.
    const k = under ? 0.45 + 0.55 * (1 - d / HUNT.nose) : (1 - d / HUNT.scent) ** 0.8 * (noseDown ? 1 : 0.85);
    if (k > strength) {
      strength = k;
      best = s;
      gap = d;
    }
  }
  if (!best) return { strength: 0, id: null, toward: null, distance: null, under: false };
  return { strength: clamp(strength, 0, 1), id: best.id, toward: gap > 0.5 ? normalize(sub(best.pos, moxie)) : null, distance: gap, under: best.mode === 'tunnel' };
}

/** Which way a scent lies from the way she is facing, in the words a dog would use if she had any. */
export function scentWords(scent: Scent, facing: Vec): string {
  if (scent.strength <= 0 || !scent.toward) return scent.strength > 0 ? 'Right here!' : 'Nothing on the air';
  const along = scent.toward.x * facing.x + scent.toward.y * facing.y;
  const across = facing.x * scent.toward.y - facing.y * scent.toward.x;
  const where = along > 0.75 ? 'ahead' : along < -0.6 ? 'behind' : across > 0 ? (along > 0.2 ? 'ahead, right' : 'to the right') : along > 0.2 ? 'ahead, left' : 'to the left';
  const how = scent.strength > 0.8 ? 'Very close' : scent.strength > 0.55 ? 'Strong' : scent.strength > 0.3 ? 'Squirrel' : 'Faint';
  return scent.under ? `Under the snow, ${where}` : `${how} scent, ${where}`;
}

/** How many are up a tree, of each kind and in all. */
export function treedCount(list: readonly Squirrel[]): { all: number; white: number; gray: number; brown: number } {
  const out = { all: 0, white: 0, gray: 0, brown: 0 };
  for (const s of list) {
    if (s.mode !== 'treed') continue;
    out.all++;
    out[s.kind]++;
  }
  return out;
}

/**
 * The squirrel Moxie goes for when she is choosing for herself: the nearest one she can see on the snow that is
 * within `leash` of where the Lead is. Null when there is none.
 */
export function squirrelInSight(list: readonly Squirrel[], moxie: Vec, lead: Vec, leash: number): Squirrel | null {
  let best: Squirrel | null = null;
  let gap = Infinity;
  for (const s of list) {
    if (s.mode === 'treed' || s.mode === 'climb' || !inTheOpen(s)) continue;
    const d = dist(moxie, s.pos);
    if (d > SQUIRRELS[s.kind].sight || dist(lead, s.pos) > leash) continue;
    if (d < gap) {
      gap = d;
      best = s;
    }
  }
  return best;
}

/**
 * The clock has run out: Moxie is called off. One already going up a trunk is treed; one still running is let go.
 * Returns how many that puts up a tree.
 */
export function callOff(list: Squirrel[], now: number): number {
  let treed = 0;
  for (const s of list) {
    if (s.mode === 'climb') {
      s.mode = 'treed';
      s.climbed = 1;
      s.t = 0;
      s.treedAt = now;
      treed++;
    } else if (s.mode === 'to-tree' || s.mode === 'flee') {
      s.mode = 'alert';
      s.t = 0;
      s.left = 1.2;
      s.tree = null;
      s.goal = null;
      s.height = 0;
    }
  }
  return treed;
}

/** The squirrel the Lead would send her after: the nearest one the Lead has in sight on the snow, other than `skip`. */
export function squirrelForLead(list: readonly Squirrel[], lead: Vec, skip: number | null = null): Squirrel | null {
  let best: Squirrel | null = null;
  let gap = Infinity;
  for (const s of list) {
    if (s.id === skip || s.mode === 'treed' || s.mode === 'climb' || !inTheOpen(s) || s.seenByLead > 0.5) continue;
    const d = dist(lead, s.pos);
    if (d < gap) {
      gap = d;
      best = s;
    }
  }
  return best;
}

/** The verdict on a run. */
export interface HuntResult {
  lap: number;
  treed: number;
  white: number;
  gray: number;
  brown: number;
  flags: number;
  /** Seconds the hunt ran: the full time, or less when the party boarded early. */
  seconds: number;
  /** Twenty or more up a tree inside the time, and the Lead's five rocks flagged. */
  moxieDone: boolean;
  leadDone: boolean;
  done: boolean;
}

export function huntResult(lap: number, list: readonly Squirrel[], flags: number, seconds: number): HuntResult {
  const c = treedCount(list);
  const moxieDone = c.all >= HUNT.goal;
  const leadDone = flags >= HUNT.flags;
  return { lap, treed: c.all, white: c.white, gray: c.gray, brown: c.brown, flags, seconds: Math.min(seconds, HUNT.seconds), moxieDone, leadDone, done: moxieDone && leadDone };
}

/** m:ss left on the run's clock. */
export function huntClock(left: number): string {
  const total = Math.max(0, Math.ceil(left));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}
