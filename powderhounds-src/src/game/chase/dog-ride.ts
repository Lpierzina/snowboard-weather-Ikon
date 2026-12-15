// Moxie on the back of the sled: how she moves with it. Plain numbers from the sled's own state, so a test can read
// them: she leans into a turn with the machine, is pressed back as it pulls away and thrown forward as it brakes,
// sits down into a landing with the springs, and stretches up off the rack while it is in the air.

export const DOG_RIDE = {
  /** Radians she leans into a turn at full lock at speed, and with the machine's own roll. */
  lean: 0.3,
  roll: 0.6,
  /** Radians she tips back at full acceleration (`hard` units a second each second), and with the nose in the air. */
  back: 0.2,
  hard: 120,
  wheelie: 0.24,
  /** The most she leans or tips either way. */
  most: 0.42,
  /** How fast she follows: she is a dog on a seat, not bolted to it. */
  follow: 7,
} as const;

export interface DogRideInput {
  /** The bars, -1..1, and the sled's speed as a share of its top speed. */
  steer: number;
  pace: number;
  /** The machine's roll in radians, its nose-up 0..1, and how hard it is gaining speed (world units a second each second). */
  roll: number;
  wheelie: number;
  accel: number;
  /** The springs: -1 topped out, 0 at rest, 1 bottomed. And whether it is off the ground. */
  suspension: number;
  airborne: boolean;
}

export interface DogRide {
  /** Radians about her spine: positive to her right. */
  lean: number;
  /** Radians nose up and back. */
  tip: number;
  /** 0..1 sat down into the seat; below zero, stretched up off it. */
  squat: number;
}

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);

/** Where she would be if she followed the sled at once. */
export function dogRideTarget(i: DogRideInput): DogRide {
  const R = DOG_RIDE;
  const pace = clamp(i.pace, 0, 1);
  return {
    lean: clamp(i.steer * (0.25 + 0.75 * pace) * R.lean + i.roll * R.roll, -R.most, R.most),
    tip: clamp((clamp(i.accel / R.hard, -1.4, 1) * R.back) + i.wheelie * R.wheelie, -R.most, R.most),
    squat: i.airborne ? -0.45 : clamp(i.suspension, -0.3, 1),
  };
}

/** One step of her following it. */
export function stepDogRide(now: DogRide, i: DogRideInput, dt: number, reduced = false): DogRide {
  const want = dogRideTarget(i);
  if (reduced) return { lean: want.lean * 0.4, tip: want.tip * 0.4, squat: 0 };
  const k = 1 - Math.exp(-Math.max(0, dt) * DOG_RIDE.follow);
  // A landing is felt at once; getting back up off the seat takes a moment.
  const ks = want.squat > now.squat ? 1 - Math.exp(-Math.max(0, dt) * 26) : k;
  return { lean: now.lean + (want.lean - now.lean) * k, tip: now.tip + (want.tip - now.tip) * k, squat: now.squat + (want.squat - now.squat) * ks };
}
