// A road a call-out is driven along, as the rules of a road run ask about it: the Valley Road by day, the River Road
// by night. The rules (heli-drop.ts) hold one of these and never ask which it is.

import type { Vec } from './geometry';
import type { RegionId, RegionTerrain } from './region';
import {
  RIVER_END, RIVER_LENGTH, RIVER_PLAY, RIVER_ROAD, RIVER_START, RIVER_TERRAIN, riverCutMouth, riverPilot, riverPlankGap, riverRoadLine, riverRoadPoint, riverSledWorld, riverWayAt,
} from './river-road';
import type { SnowmobileInput, SnowmobileSolid, SnowmobileWorld } from './snowmobile';
import { ROAD, ROAD_END, ROAD_LENGTH, ROAD_START, VALLEY_PLAY, VALLEY_TERRAIN, roadLine, roadPilot, roadPoint, valleySledWorld, wayAt, type WayFix } from './valley-road';

export type RoadCourseId = 'valley' | 'river';

export interface RoadCourse {
  readonly id: RoadCourseId;
  readonly terrain: RegionTerrain;
  readonly play: { minX: number; maxX: number; minY: number; maxY: number };
  readonly length: number;
  readonly start: { s: number; pos: Vec; tangent: Vec };
  readonly end: { s: number; pos: Vec; tangent: Vec };
  /** Half the packed width, where the soft shoulder ends, where the timber starts, and where a short cut's soft edge ends (times its own width). */
  readonly packed: number;
  readonly shoulder: number;
  readonly timber: number;
  cutSoft(cut: number): number;
  roadPoint(s: number): { pos: Vec; tangent: Vec };
  roadLine(step?: number): Vec[];
  wayAt(x: number, y: number): WayFix;
  pilot(pos: Vec, heading: number, speed: number, way: 1 | -1, pace?: number): SnowmobileInput;
  sledWorld(solid: (from: Vec, to: Vec) => SnowmobileSolid | null): SnowmobileWorld;
  /** A hole in the way a sled on its runners goes through, where the road has one; and where it is stood again afterwards. */
  gapAt?(x: number, y: number): boolean;
  cutMouth?(cut: number, way: 1 | -1): { pos: Vec; tangent: Vec };
  /** Seconds a sled that went through a hole is gone for. */
  readonly fall?: number;
}

export const VALLEY_COURSE: RoadCourse = {
  id: 'valley', terrain: VALLEY_TERRAIN, play: VALLEY_PLAY, length: ROAD_LENGTH, start: ROAD_START, end: ROAD_END,
  packed: ROAD.packed, shoulder: ROAD.shoulder, timber: ROAD.timber, cutSoft: () => ROAD.cut.soft,
  roadPoint, roadLine, wayAt, pilot: roadPilot, sledWorld: valleySledWorld,
};

export const RIVER_COURSE: RoadCourse = {
  id: 'river', terrain: RIVER_TERRAIN, play: RIVER_PLAY, length: RIVER_LENGTH, start: RIVER_START, end: RIVER_END,
  packed: RIVER_ROAD.packed, shoulder: RIVER_ROAD.shoulder, timber: RIVER_ROAD.timber, cutSoft: (cut) => RIVER_ROAD.cuts[cut]?.soft ?? RIVER_ROAD.cuts[0].soft,
  roadPoint: riverRoadPoint, roadLine: riverRoadLine, wayAt: riverWayAt, pilot: riverPilot, sledWorld: riverSledWorld,
  gapAt: riverPlankGap, cutMouth: riverCutMouth, fall: RIVER_ROAD.planks.fall,
};

/** The road a region is, or null for a mountain. */
export function courseOf(region: string | null | undefined): RoadCourse | null {
  return region === 'valley' ? VALLEY_COURSE : region === 'river' ? RIVER_COURSE : null;
}

/** A region that is a road and what stands beside it, not a mountain. */
/** On foot at a rescue or a hunt: on a mountain (the Wild Mountain, Titan Mountain), or at the slide across the River Road. */
export function onRescueGround(hd: { region: RegionId; stage: string }): boolean {
  return hd.region === 'wild' || hd.region === 'titan' || (hd.region === 'river' && hd.stage === 'descent');
}

export function isRoadRegion(region: string | null | undefined): region is RoadCourseId {
  return region === 'valley' || region === 'river';
}
