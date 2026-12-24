// How much snow a rider throws, a puff at a time: off a working edge, off a skidded stop, and on a powder day the wake
// a fast pair of skis leaves running straight through it. Decoration only: nothing in the game reads it. The scene
// draws the puffs (WorldScene: feedPlume and throwSnow); the rates are worked out here, where a test can read them.

/**
 * Snow coming off an edge. A plume is fed while the edge is working, by how hard the turn is and what the snow is
 * like, so a hard turn in deep powder throws a cloud. All of it tunable.
 */
export const PLUME = {
  /** Below this intensity an edge throws nothing. */
  from: 0.14,
  /** Puffs a second at full intensity on fresh powder, for skis and for a board; a guest's plume is this share of the Lead's. */
  rate: { ski: 40, board: 66 },
  guestShare: 0.7,
  /** Puffs a second from a full skidded stop. */
  brake: 52,
  /**
   * Running straight in soft snow at speed, the skis still plough it up: up to `rate` puffs a second, coming in from
   * `from` to `to` world units a second, on snow that sprays at least `spray` (fresh powder and deeper; not groomed,
   * packed or icy). Thrown up and back, low, from between the skis.
   */
  wake: { rate: 16, from: 50, to: 170, spray: 0.9 },
  /** How fast the snow leaves the edge, how quickly it slows, and how long it hangs. */
  throw: 120,
  drag: 2.9,
  life: 0.95,
  /** Size of one puff, for skis and for a board. */
  size: { ski: 0.78, board: 0.95 },
  /** One puff in this many is a thrown chunk: small, fast, and it keeps its shape. */
  chunkEvery: 3,
} as const;

/**
 * Snow knocked up where something comes down or digs in: puffs for a full-strength one on fresh powder, and how
 * fast they leave. A hard landing also jolts the picture. A rider's shadow shrinks to nothing by `shadow` up.
 */
export const KICKED = {
  takeoff: { count: 5, power: 0.6, out: 30 },
  land: { count: 10, power: 0.8, out: 52 },
  hard: { count: 16, power: 1, out: 70, shake: [0.0024, 170] },
  push: { count: 2, power: 0.35, out: 16 },
  moxie: { count: 4, power: 0.5, out: 26 },
  // A shovelful thrown onto the heap beside the hole, and what Moxie's forepaws rake out behind her: both go one way.
  shovel: { count: 4, power: 0.6, out: 9, carry: 46 },
  paws: { count: 3, power: 0.4, out: 7, carry: 38 },
  // Moxie shaking herself off: the snow off her coat goes out all round her, three times over.
  shake: { count: 9, power: 0.45, out: 34 },
  // A crash at speed: the snow goes up in a burst where they go down, and again at each bounce of the tumble.
  crash: { count: 18, power: 1, out: 64 },
  shadow: 90,
} as const;

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const smooth = (a: number, b: number, v: number): number => {
  const t = clamp((v - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};

export interface PlumeInput {
  /** How hard the edge is working, 0..1. */
  intensity: number;
  /** World units a second. */
  speed: number;
  /** How hard they are skidding to a stop, 0..1. */
  braking: number;
  /** The snow's own spray (SNOW[surface].spray): 1 on fresh powder, 1.5 on deep, 0.4 groomed. */
  spray: number;
  kind: 'ski' | 'board';
}

/** Puffs a second off an edge working this hard: how much carving, how much a skidded stop, how much the wake. */
export function plumeRates(p: PlumeInput): { carving: number; stopping: number; wake: number } {
  const drive = p.intensity > PLUME.from ? (p.intensity - PLUME.from) / (1 - PLUME.from) : 0;
  const pace = clamp(p.speed / 90, 0, 1.2);
  const carving = drive * pace * p.spray * (p.kind === 'board' ? PLUME.rate.board : PLUME.rate.ski);
  const stopping = p.braking * clamp(p.speed / 50, 0, 1) * PLUME.brake * Math.sqrt(p.spray);
  // The wake is what a straight run throws: a hard turn's plume takes over from it.
  const soft = p.spray >= PLUME.wake.spray ? Math.min(1.5, p.spray) : 0;
  const wake = PLUME.wake.rate * soft * smooth(PLUME.wake.from, PLUME.wake.to, p.speed) * (1 - 0.7 * drive) * (1 - p.braking);
  return { carving, stopping, wake };
}
