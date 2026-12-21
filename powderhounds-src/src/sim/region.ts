// Which mountain the world's coordinates belong to right now.
//
// The resort is the game's first mountain and every terrain query was written for it: `elevation`, `slopeAt`,
// `terrainHeight`, the obstacle grid, `walkable`, the snow field. A second mountain does not get a second copy
// of those rules. It gets its own coordinate frame and its own geometry, and while a party is on it each of
// those queries answers from that geometry instead. Nothing is shared between the two frames: a point on the
// wild mountain is never a point on the resort, and nothing in the resort moves when the other mountain loads.
//
// With no region entered every query answers for the resort exactly as it always has.
//
// This file holds only the switch and the shape a region has to fill in. It imports nothing that answers for
// the resort, so the resort's own modules can ask it which mountain they are on without an import cycle.

import type { Vec } from './geometry';
import type { NaturalFeature } from './natural-features';

export type RegionId = 'resort' | 'wild' | 'valley' | 'river' | 'titan';

/** The scenery a region plants: the same shape the resort's scenery list has, so one painter draws both. */
export interface RegionProp {
  kind: 'spruce' | 'old-spruce' | 'krummholz' | 'rock';
  variant: number;
  pos: Vec;
  scale: number;
}

/** A line of rock a rider cannot cross: a cliff band, a couloir wall. `half` is its half thickness at a share of its length. */
export interface RegionWall {
  line: readonly Vec[];
  half: (t: number) => number;
}

/**
 * Something the forest has dropped that a rider can hit: a fallen trunk from `a` to `b`, or a round thing at `a`
 * (`b` the same point). `r` is its half thickness on the snow and `height` how far it stands above it: a rider in
 * the air higher than that passes over. A leaning tree's top is above head height; only its lower length is in the way.
 */
export interface RegionDebris {
  id: number;
  kind: 'log' | 'buried-log' | 'leaning' | 'branches' | 'rock' | 'stump';
  a: Vec;
  b: Vec;
  r: number;
  height: number;
}

export type RegionSurface = 'groomed' | 'powder' | 'deep' | 'wind-packed' | 'tracked' | 'icy';

/**
 * Everything a terrain query needs from a mountain that is not the resort. Each member answers in the
 * region's own coordinates: +y is downhill there as it is on the resort.
 */
export interface RegionTerrain {
  readonly id: Exclude<RegionId, 'resort'>;
  readonly name: string;
  /** The region's own world rectangle, from 0,0. */
  readonly width: number;
  readonly height: number;
  /** Where anyone can be: inside this, off rock. */
  readonly playBounds: { minX: number; maxX: number; minY: number; maxY: number };
  /** How far the modelled ground runs past the rectangle, for a renderer's skirt. */
  readonly skirt: { left: number; right: number; top: number; bottom: number };
  elevation(x: number, y: number): number;
  terrainHeight(x: number, y: number): number;
  rockAt(x: number, y: number): number;
  forestDensity(x: number, y: number): number;
  slopeAt(p: Vec): { fall: Vec; pitch: number };
  windExposure(p: Vec): number;
  treelineY(x: number): number;
  inRock(p: Vec): boolean;
  /** Rock polygons, for the cliff-edge test. */
  readonly rocks: readonly { id: string; name: string; polygon: readonly Vec[] }[];
  walls(): readonly RegionWall[];
  scenery(): readonly RegionProp[];
  /** Open snow with nothing planted within `margin`: the same question `openSnow` answers for the resort. */
  openSnow(p: Vec, margin: number): boolean;
  /** Positive inside a cleared corridor, negative outside. The wild mountain has none, so it answers far outside. */
  routeClearance(p: Vec): number;
  /** The snow nobody has ridden yet. */
  baseSurface(p: Vec, windKmh: number): RegionSurface;
  /** The region's own lips and rolls a rider can take air off. */
  readonly features: readonly NaturalFeature[];
  /** Steep enough that the region calls it technical whatever the pitch says. */
  steepAt(p: Vec): boolean;
  /** Downed timber and rocks between the trees, with real collision. Left out, there is none. */
  debris?(): readonly RegionDebris[];
}

let active: RegionTerrain | null = null;

/** The region the terrain queries answer for, or null for the resort. */
export function activeTerrain(): RegionTerrain | null {
  return active;
}

export function activeRegion(): RegionId {
  return active ? active.id : 'resort';
}

/** Point every terrain query at a region, or at the resort with null. */
export function enterRegion(region: RegionTerrain | null): void {
  active = region;
}

/** Answer a question about another region and come back, whatever happens inside. */
export function withRegion<T>(region: RegionTerrain | null, fn: () => T): T {
  const before = active;
  active = region;
  try {
    return fn();
  } finally {
    active = before;
  }
}
