// The air on Titan Mountain where someone is standing or riding: how hard the wind is felt there, how thick the light
// snow falls, and how far it is blown sideways. All of it is worst on the summit ridge and the open face, eases to the
// tree line and the valley floor, and the timber takes the edge off the wind round anyone riding through it.
//
// Pure numbers, read by the views and the sound: nothing in the rules reads it.
import type { Vec } from './geometry';
import { smoothstep } from './relief';
import { titanForest } from './titan-mountain';

export const TITAN_AIR = {
  /**
   * How exposed the snow is, down the mountain: all of it above `top`, `treeline` of it at the tree line, and `foot`
   * of it on the valley floor below `floor`.
   */
  exposure: { top: 1700, treeline: 5000, floor: 13800, atTreeline: 0.45, atFoot: 0.16 },
  /** The timber: how much of the wind its thickest stand takes, and how far round a point it is looked for. */
  shelter: { most: 0.62, full: 0.55, reach: 80 },
  /** The light snow, against the weather's own count of flakes: on the ridge, and down in the timber. */
  snow: { top: 2.6, timber: 0.85 },
  /** Blown snow: how much faster the flakes go sideways at `windy` km/h felt, and more. */
  blow: { most: 2.4, windy: 45 },
  /** Gusts: two slow beats, so the wind comes and goes rather than pulsing; how deep they go either way. */
  gust: { rate: 0.13, depth: 0.32 },
} as const;

export interface TitanAir {
  /** 0..1: how open to the wind the snow is here, before the trees. */
  exposure: number;
  /** 0..1: how much of the wind the timber round the point takes. */
  shelter: number;
  /** The wind felt here, in km/h: the weather's, for how high and open it is, less the trees, with its gusts. */
  windKmh: number;
  /** The light snow here, as a share of the weather's own count: more than 1 on the ridge, under 1 in the timber. */
  snow: number;
  /** How much faster than usual the flakes are blown across, 1 or more. */
  blow: number;
}

const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
const clamp01 = (v: number): number => (v > 0 ? (v < 1 ? v : 1) : 0);

/** How open the snow is to the wind at a point down the mountain, before the trees. */
export function titanExposure(y: number): number {
  const E = TITAN_AIR.exposure;
  if (y <= E.top) return 1;
  if (y <= E.treeline) return mix(1, E.atTreeline, smoothstep(E.top, E.treeline, y));
  return mix(E.atTreeline, E.atFoot, smoothstep(E.treeline, E.floor, y));
}

/** How much of the wind the timber round a point takes: the stand at it and four points round it, averaged. */
export function titanShelter(p: Vec): number {
  const S = TITAN_AIR.shelter;
  let sum = titanForest(p.x, p.y) * 2;
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) sum += titanForest(p.x + dx * S.reach, p.y + dy * S.reach);
  return S.most * clamp01(sum / 6 / S.full);
}

/** The gusts, as a factor on the wind: two slow beats, between 1 - depth and 1 + depth. */
export function titanGust(t: number): number {
  const G = TITAN_AIR.gust;
  const w = Math.PI * 2 * G.rate;
  return 1 + G.depth * (0.62 * Math.sin(t * w) + 0.38 * Math.sin(t * w * 2.37 + 1.7));
}

/** The air at a point on Titan Mountain, given the weather's wind there and the time, in seconds, for the gusts. */
export function titanAir(p: Vec, windKmh: number, t: number): TitanAir {
  const exposure = titanExposure(p.y);
  const shelter = titanShelter(p);
  const felt = Math.max(0, windKmh) * exposure * (1 - shelter) * titanGust(t);
  const high = 1 - smoothstep(TITAN_AIR.exposure.top, TITAN_AIR.exposure.treeline + 400, p.y);
  const snow = mix(TITAN_AIR.snow.timber, TITAN_AIR.snow.top, high) * (1 - 0.4 * shelter);
  const blow = 1 + (TITAN_AIR.blow.most - 1) * clamp01(felt / TITAN_AIR.blow.windy);
  return { exposure, shelter, windKmh: felt, snow, blow };
}
