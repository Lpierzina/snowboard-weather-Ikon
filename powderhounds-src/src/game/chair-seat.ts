// Where somebody sits on a chair of the Summit Express, as numbers.
//
// A chair is a frame of its own: it hangs from its grip on the haul rope going up, its bench runs across the lift
// line, and it travels up the line. Everything a rider is drawn with while aboard is placed in that frame, in
// world units measured from the grip:
//
//   along   up the lift line, the way the chair is travelling (the way a seated rider faces)
//   across  along the bench, toward the rider's right as they sit
//   drop    down from the grip
//
// A seat is a place on the bench, fixed by the seat the lift network gave the rider when they boarded (`slot`), so
// nobody changes places on the way up and nobody sits on anybody else. The bench is as wide as the lift's capacity.
// The rider's pelvis rests on the bench just in front of the backrest, their legs hang over its front edge and their
// skis or board hang from their boots. The chair, the rider and their equipment are all placed from these numbers
// in every view: the field view from above, the Dimensional Map and the follow camera. Nothing here reads a camera.
//
// A chair is sized for the people on it. Where people are drawn smaller against the mountain (see figure-scale.ts),
// the chair is drawn smaller by the same `carrier` share, its seats closer together and its bench nearer the grip,
// so everybody still sits in their own seat. The rope and the towers it hangs from keep their size.
//
// Getting on and off is a short blend at each terminal: the rider stands at the loading point and the chair scoops
// them up, and at the top they stand up off the bench and slide down the unload ramp to where the network let them
// off. The network decides when; this only says how far through it a rider is.
//
// Pure numbers: no Phaser, no DOM, no WebGL.

import type { Vec } from '../sim/geometry';
import { clamp, normalize, smoothstep, sub } from '../sim/geometry';
import type { LiftDefinition, LiftOperation, LiftPassenger } from '../sim/lifts';
import { LIFT_ROPE } from '../sim/lift-profile';

/** The chair as drawn (see `def('chair')` in the atlas): measured down from the grip, in world units at scale 1. */
export const CHAIR_ART = {
  /** The width of a one-seat chair, and how much wider it is drawn for each further seat on the bench. */
  width: 34,
  widen: 0.36,
  height: 50,
  /** The top of the backrest and the top of the bench. */
  backrest: 30,
  bench: 39,
} as const;

/** Tunable. How riders sit: world units. */
export const CHAIR_SEAT = {
  /** From the middle of one seat to the middle of the next along the bench. */
  pitch: 14,
  /** The pelvis sits this far in front of the backrest, on the bench. */
  sit: 3,
  /** The boots hang this far in front of the pelvis and this far below the bench, at a rider's standing size. */
  thigh: 7,
  shin: 11,
  /** The backrest is drawn this far behind the pelvis: enough for the views to put it on the right side of the rider. */
  back: 3,
  /** The rider is drawn at this share of their standing size, and so is what they ride. */
  body: 0.88,
  gear: 0.74,
  /** Seconds the chair takes to scoop a rider up at the bottom, and to let them stand and slide off at the top. */
  board: 0.7,
  unload: 0.9,
} as const;

/** Everything hanging under the rope stays inside what the lift's clearance rules allow for a loaded chair. */
export const CARRIER_DROP = LIFT_ROPE.carrier;

export interface ChairFrame {
  /** Unit vector up the lift line: the way the chair travels and a seated rider faces. */
  forward: Vec;
  /** Unit vector along the bench, to a seated rider's right. */
  across: Vec;
}

/** The chair's own frame on a lift: from the line it runs on, never from a camera. */
export function chairFrame(lift: Pick<LiftDefinition, 'base' | 'top'>): ChairFrame {
  const forward = normalize(sub(lift.top, lift.base));
  // Facing up the map, a rider's right is east: y down, so right of (x, y) is (-y, x).
  return { forward, across: { x: -forward.y, y: forward.x } };
}

/** Where a seat is along the bench, from the middle of the chair: seats are spaced evenly about the middle. */
export function seatAcross(capacity: number, slot: number, carrier = 1): number {
  const seats = Math.max(1, Math.round(capacity));
  const s = clamp(Math.round(slot), 0, seats - 1);
  return (s - (seats - 1) / 2) * CHAIR_SEAT.pitch * carrier;
}

/** How wide the chair is drawn for a lift's capacity, as a share of the one-seat drawing. */
export function chairWidth(capacity: number): number {
  return 1 + CHAIR_ART.widen * (Math.max(1, Math.round(capacity)) - 1);
}

export interface SeatPlace {
  /** Chair-local, from the grip (see the top of the file). */
  along: number;
  across: number;
  drop: number;
}

/** Where a seated rider's pelvis is, in the chair's frame, on a chair drawn at `carrier` of its full size. */
export function pelvisPlace(capacity: number, slot: number, carrier = 1): SeatPlace {
  return { along: CHAIR_SEAT.sit * carrier, across: seatAcross(capacity, slot, carrier), drop: CHAIR_ART.bench * carrier };
}

/**
 * Where skis or a board hang, for a rider drawn at `scale`: from the boots, which are a lower leg below the bench and
 * a thigh in front of the pelvis. The middle of the skis is there, and they point the way the rider faces.
 */
export function gearPlace(capacity: number, slot: number, scale: number, carrier = 1): SeatPlace {
  const pelvis = pelvisPlace(capacity, slot, carrier);
  return { along: pelvis.along + CHAIR_SEAT.thigh * scale, across: pelvis.across, drop: pelvis.drop + CHAIR_SEAT.shin * scale };
}

/** Where the chair's own picture is hung: at the grip, set back by the backrest so views sort it behind the pelvis. */
export function chairPlace(carrier = 1): SeatPlace {
  return { along: (-CHAIR_SEAT.back + CHAIR_SEAT.sit) * carrier, across: 0, drop: 0 };
}

/** A chair-local place as a world point, given where the grip is on the map. Height is returned as a drop below the grip. */
export function chairToWorld(frame: ChairFrame, grip: Vec, place: SeatPlace): { x: number; y: number; drop: number } {
  return {
    x: grip.x + frame.forward.x * place.along + frame.across.x * place.across,
    y: grip.y + frame.forward.y * place.along + frame.across.y * place.across,
    drop: place.drop,
  };
}

/**
 * The riders on one chair: everyone who boarded together, with the same time aboard. Which of them draws the chair
 * (the one in the lowest seat), and their seats. Seats come from the network's `slot`, so they never change.
 */
export function chairRiders(op: Pick<LiftOperation, 'passengers'>, passenger: LiftPassenger): { first: boolean; slots: number[] } {
  const slots: number[] = [];
  for (const other of op.passengers) {
    if (other.returning !== passenger.returning || Math.abs(other.elapsed - passenger.elapsed) > 0.02) continue;
    slots.push(other.slot);
  }
  slots.sort((a, b) => a - b);
  return { first: slots[0] === passenger.slot, slots };
}

/** 0 standing at the loading point, 1 seated: how far the chair has scooped a rider up. */
export function boardBlend(elapsed: number): number {
  return smoothstep(0, CHAIR_SEAT.board, elapsed);
}

/** 0 seated, 1 stood up at the top of the unload ramp: how far a rider has got off the chair. Never while returning. */
export function unloadBlend(elapsed: number, duration: number, returning = false): number {
  if (returning) return 0;
  return smoothstep(duration - CHAIR_SEAT.unload, duration - 0.15, elapsed);
}

/**
 * The art's own offsets for a seated figure: where its pelvis and its boots are in the picture, from the figure's
 * ground anchor, in art units with y down the picture. `hips` and `soles` are the rig's joints (see `riderJoints`).
 * `rise` is how far up the picture a unit of height goes in the art's projection.
 */
export interface SeatedArt {
  pelvis: Vec;
  boots: Vec;
}

export const ART_RISE = 0.87;

export function seatedArt(hips: { x: number; y: number; z: number }, soles: readonly { x: number; y: number; z: number }[]): SeatedArt {
  const bx = soles.reduce((n, s) => n + s.x, 0) / soles.length;
  const by = soles.reduce((n, s) => n + (s.y - s.z * ART_RISE), 0) / soles.length;
  return { pelvis: { x: hips.x, y: hips.y - hips.z * ART_RISE }, boots: { x: bx, y: by } };
}

/**
 * Where to stand a seated figure's anchor so its pelvis lands on its seat: `seat` is the seat as it appears on the
 * screen (or map), `scale` the size the figure is drawn at. Returns the anchor, and where its boots appear.
 */
export function anchorForSeat(seat: Vec, art: SeatedArt, scale: number): { anchor: Vec; boots: Vec } {
  const anchor = { x: seat.x - art.pelvis.x * scale, y: seat.y - art.pelvis.y * scale };
  return { anchor, boots: { x: anchor.x + art.boots.x * scale, y: anchor.y + art.boots.y * scale } };
}
