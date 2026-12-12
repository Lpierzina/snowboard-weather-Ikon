// What the snow is like underfoot. Six surfaces, read off what the resort and
// the scenario already say: which runs the cat has groomed, how much fell in
// each sector overnight, what the ridge wind did to it, and where people have
// since ridden. A fictional game model with tunable numbers, not a forecast.

import type { Vec } from './geometry';
import { closestPointOnPolyline } from './geometry';
import { windExposure } from './relief';
import type { ZoneId } from './resort';
import { EDGES, LIFT, LIFT_HALF_WIDTH, RUN_HALF_WIDTH, WORLD, treelineY, zoneAt } from './resort';
import type { RegionId } from './region';
import { activeTerrain } from './region';
import type { Scenario } from './scenario';

export type Surface = 'groomed' | 'powder' | 'deep' | 'wind-packed' | 'tracked' | 'icy';

export interface SurfaceFeel {
  label: string;
  /** How fast it runs: a share of a rider's cruising speed. */
  glide: number;
  /** How quickly it gives speed back when the rider stops pushing: higher is more drag. */
  drag: number;
  /** How well an edge holds: a share of the turn rate. */
  grip: number;
  /** How much snow a turn throws. */
  spray: number;
  /** How far a thrown plume hangs and billows, as a share of the usual. */
  billow: number;
  /** How rough the ride is, 0..1: wind-pack chatters. */
  chop: number;
  /** How deep a track cuts, 0..1, and how long it lasts as a share of the usual. */
  trench: number;
  linger: number;
}

/** Tunable. Riding rules and views both read this table; nothing else decides how a surface feels. */
export const SNOW: Record<Surface, SurfaceFeel> = {
  groomed: { label: 'Groomed', glide: 1.06, drag: 0.8, grip: 1.08, spray: 0.4, billow: 0.6, chop: 0, trench: 0.3, linger: 0.8 },
  powder: { label: 'Fresh powder', glide: 0.97, drag: 1.1, grip: 0.94, spray: 1, billow: 1, chop: 0, trench: 0.75, linger: 1.3 },
  deep: { label: 'Deep powder', glide: 0.88, drag: 1.5, grip: 0.82, spray: 1.5, billow: 1.5, chop: 0, trench: 1, linger: 1.6 },
  'wind-packed': { label: 'Wind-packed', glide: 1.01, drag: 0.95, grip: 0.84, spray: 0.55, billow: 0.7, chop: 1, trench: 0.2, linger: 0.7 },
  tracked: { label: 'Tracked snow', glide: 1, drag: 0.95, grip: 0.98, spray: 0.65, billow: 0.8, chop: 0.25, trench: 0.5, linger: 1 },
  // Scoured hard and polished by everything that has slid down it: it runs away with a rider and an edge barely bites.
  icy: { label: 'Icy', glide: 1.24, drag: 0.42, grip: 0.55, spray: 0.15, billow: 0.3, chop: 0.4, trench: 0.06, linger: 0.5 },
};

/** Tunable thresholds for reading a surface off the scenario. */
export const SNOW_RULES = {
  /** Overnight snowfall, in centimetres, at and above which a sheltered or loaded sector rides as deep powder. */
  deepCm: 40,
  /** A sector the wind loaded this heavily holds deep snow whatever fell; one it stripped this bare is wind-pack. */
  loadedAt: 0.7,
  scouredAt: 0.4,
  /** How exposed to the ridge wind open alpine snow has to be, and how hard it has to blow, to pack it. */
  exposedAt: 0.55,
  windKmh: 20,
  /** Riders crossing the same patch this many times leave it tracked. */
  trackedAfter: 4,
  cell: 16,
  /** Below this height the valley floor is packed by the base area's traffic. */
  baseY: 4200,
} as const;

/** What the scenario says about each sector's snow, in the public numbers the storm board shows. */
export interface SnowConditions {
  windKmh: number;
  zones: Record<ZoneId, { snowfallCm: number; loadEstimate: number }>;
}

export function conditionsOf(scenario: Scenario, windKmh: number): SnowConditions {
  const zones = {} as SnowConditions['zones'];
  for (const id of Object.keys(scenario.zones) as ZoneId[]) {
    const r = scenario.zones[id].readings;
    zones[id] = { snowfallCm: r.snowfallCm, loadEstimate: r.loadEstimate };
  }
  return { windKmh, zones };
}

/** The surface with nobody having ridden it yet. */
export function baseSurface(p: Vec, cond: SnowConditions): Surface {
  const region = activeTerrain();
  if (region) return region.baseSurface(p, cond.windKmh);
  let packed: Surface | null = null;
  for (const e of EDGES) {
    // A rated run is nobody's road and sees too few riders to pack: it keeps the snow that fell on it.
    if (e.rating) continue;
    if (closestPointOnPolyline(p, e.points).distance > RUN_HALF_WIDTH[e.kind]) continue;
    // The cat grooms what it can drive; a traverse or a ski trail is packed by the people on it.
    if (e.kind === 'groomed' || e.kind === 'cat-track') return 'groomed';
    packed = 'tracked';
  }
  if (packed) return packed;
  if (p.y > SNOW_RULES.baseY) return 'groomed';
  if (closestPointOnPolyline(p, [LIFT.base, LIFT.top]).distance < LIFT_HALF_WIDTH * 0.5) return 'tracked';
  const zone = zoneAt(p);
  const timber = p.y > treelineY(p.x);
  if (zone) {
    const z = cond.zones[zone.id];
    if (zone.id === 'spruce-glades' || zone.id === 'hourglass') return z.snowfallCm >= SNOW_RULES.deepCm - 4 ? 'deep' : 'powder';
    if (z.loadEstimate <= SNOW_RULES.scouredAt) return 'wind-packed';
    return z.loadEstimate >= SNOW_RULES.loadedAt || z.snowfallCm >= SNOW_RULES.deepCm ? 'deep' : 'powder';
  }
  // Under the trees nothing has touched it: sheltered, soft and deep.
  if (timber) return 'deep';
  if (cond.windKmh >= SNOW_RULES.windKmh && windExposure(p) >= SNOW_RULES.exposedAt) return 'wind-packed';
  return 'powder';
}

interface Grid {
  cols: number;
  rows: number;
  base: Uint8Array;
  passes: Uint8Array;
}

const SURFACES: readonly Surface[] = ['groomed', 'powder', 'deep', 'wind-packed', 'tracked', 'icy'];

/**
 * The mountain's snow for one shift: the surface under any point, and the passes that turn powder into
 * tracked snow. Surfaces are worked out once per patch and kept, so asking is cheap.
 */
export class SnowField {
  /** One grid per mountain, made the first time a rider is on it. Tracks on one never show on the other. */
  private readonly grids = new Map<RegionId, Grid>();

  constructor(private cond: SnowConditions) {}

  private grid(): Grid {
    const region = activeTerrain();
    const id = region ? region.id : 'resort';
    let g = this.grids.get(id);
    if (!g) {
      const cols = Math.ceil((region ? region.width : WORLD.width) / SNOW_RULES.cell);
      const rows = Math.ceil((region ? region.height : WORLD.height) / SNOW_RULES.cell);
      g = { cols, rows, base: new Uint8Array(cols * rows), passes: new Uint8Array(cols * rows) };
      this.grids.set(id, g);
    }
    return g;
  }

  /** The wind has changed with the weather: surfaces that depend on it are read again. Tracks stay. */
  setWind(windKmh: number): void {
    if ((windKmh >= SNOW_RULES.windKmh) === (this.cond.windKmh >= SNOW_RULES.windKmh)) {
      this.cond = { ...this.cond, windKmh };
      return;
    }
    this.cond = { ...this.cond, windKmh };
    for (const g of this.grids.values()) g.base.fill(0);
  }

  private index(g: Grid, p: Vec): number {
    const cx = Math.max(0, Math.min(g.cols - 1, Math.floor(p.x / SNOW_RULES.cell)));
    const cy = Math.max(0, Math.min(g.rows - 1, Math.floor(p.y / SNOW_RULES.cell)));
    return cy * g.cols + cx;
  }

  surfaceAt(p: Vec): Surface {
    const g = this.grid();
    const i = this.index(g, p);
    let code = g.base[i];
    if (code === 0) {
      const c = SNOW_RULES.cell;
      const centre = { x: (Math.floor(p.x / c) + 0.5) * c, y: (Math.floor(p.y / c) + 0.5) * c };
      code = SURFACES.indexOf(baseSurface(centre, this.cond)) + 1;
      g.base[i] = code;
    }
    const surface = SURFACES[code - 1];
    if ((surface === 'powder' || surface === 'deep') && g.passes[i] >= SNOW_RULES.trackedAfter) return 'tracked';
    return surface;
  }

  feelAt(p: Vec): SurfaceFeel {
    return SNOW[this.surfaceAt(p)];
  }

  /** A rider has moved from `from` to `to`: each new patch they enter counts one pass. */
  ride(from: Vec, to: Vec): void {
    const g = this.grid();
    const i = this.index(g, to);
    if (i === this.index(g, from)) return;
    if (g.passes[i] < 255) g.passes[i]++;
  }

  /** How many times a patch has been ridden. */
  passesAt(p: Vec): number {
    const g = this.grid();
    return g.passes[this.index(g, p)];
  }
}
