import type { RideState } from '../../sim/riding';
import type { Surface } from '../../sim/snow';
import type { MoxieState } from '../../sim/types';
import type { DogPose } from './dog-art';
import { CHARACTER_ATLAS } from './manifest';
import { TUCK_SHOWN, rideMotion, type RideMotionSource } from './ride-motion';
import type { RiderPose } from './rider-art';

const TAU = Math.PI * 2;
const limit = (t: number, min: number, max: number): number => Math.min(max, Math.max(min, t));

export function directionIndex(angle: number): number {
  const dirs = CHARACTER_ATLAS.directions;
  return ((Math.round(angle * dirs / TAU) % dirs) + dirs) % dirs;
}

export const directionAngle = (index: number): number => index * TAU / CHARACTER_ATLAS.directions;

type RidePosture = Pick<RideState, 'down' | 'speed' | 'braking' | 'phase' | 'intensity'> & Partial<Pick<RideState, 'kind'>> & RideMotionSource;

/**
 * Separate posture from heading: only the simulation decides which way the equipment and feet move.
 * In the air nothing else shows; a push shows even from a standstill, as a pole plant on skis and a kick on a board.
 */
export function ridingPose(ride: RidePosture, holding: boolean, muster: boolean): RiderPose {
  if (ride.down > 0) return ride.down > 0.3 ? 'fall' : 'recover';
  const motion = rideMotion(ride);
  if (motion.air) return 'air';
  if (ride.braking > 0.1 && ride.speed > 2) return ride.speed < 13 ? 'stop' : 'brake';
  if (motion.pushing) return ride.kind === 'board' ? 'kick' : 'push';
  if (ride.speed < 3) return holding ? 'regroup' : 'ready';
  if (muster) return 'ready';
  if (ride.phase === 'carve' && ride.intensity >= 0.34) return 'carve';
  // A tuck is held through an easy turn, banked by the same lean; only a committed carve stands the rider up.
  if (motion.tuck > TUCK_SHOWN) return 'tuck';
  if (ride.phase !== 'glide' && ride.phase !== 'brake' && ride.intensity > 0.08) return 'turn';
  return 'ride';
}

export function guestRidingPose(moving: boolean, holding: boolean, speed: number, lean: number, ability: number): RiderPose {
  if (holding) return 'regroup';
  if (!moving) return 'ready';
  if (speed < 4) return 'ready';
  const commitment = Math.abs(lean) * (0.62 + 0.48 * ability);
  if (commitment > 0.49 && speed > 22) return 'carve';
  if (ability < 0.43 && speed < 24 && commitment > 0.11) return 'brake';
  return commitment > 0.14 ? 'turn' : 'ride';
}

/** Lower confidence changes only the body silhouette, never the direction, skis or snow trail. */
export const guestLean = (lean: number, ability: number, confidence: number): number =>
  limit(lean * (0.48 + 0.34 * ability + 0.18 * confidence), -1, 1);

export function dogPose(state: MoxieState, moving: boolean, speed: number, surface: Surface, barking: boolean, tourAlert: boolean, settled = true): DogPose {
  if (state === 'alert') return barking ? 'alert' : 'dig';
  if (state === 'interest') return barking ? 'alert' : 'investigate';
  if (tourAlert && !moving) return 'alert';
  if (state === 'clue' || (state === 'ranging' && moving)) return 'search';
  if (state === 'ranging') return 'scan';
  if (state === 'recovering') return 'rest';
  if (!moving) return state === 'returning' || !settled ? 'stand' : 'sit';
  if (surface === 'deep' && speed > 42) return 'bound';
  if (state === 'returning' && speed > 20) return 'return';
  if (speed > 76) return 'run';
  return speed > 28 ? 'trot' : 'walk';
}

/** Hysteresis keeps symbols from blinking when the ops camera is right on the threshold. */
export function useMapActors(wasMap: boolean, blend: number, zoom: number): boolean {
  const a = CHARACTER_ATLAS;
  return blend > 0.72 && zoom < (wasMap ? a.mapIconsAbove : a.mapIconsBelow);
}
