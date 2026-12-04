// Puts the Dimensional Map together: the height grid, the camera, what stands on the mountain, and the
// renderer that draws it. Returns null where WebGL2 is not to be had, before any of the work is done,
// and the game carries on with the classic map alone.

import type { Prop } from '../../sim/scenery';
import type { Frame } from '../art/atlas';
import { paintSurface } from '../art/ground';
import type { Heightfield, Sun } from './heightfield';
import { buildHeightfield, shadeHeightfield } from './heightfield';
import { EDGES } from '../../sim/resort';
import { DRAPE, paintShade } from './masks';
import type { HiddenRoutes } from './pick';
import { findHiddenRoutes } from './pick';
import { MapProjection } from './projection';
import type { TerrainDetail, TerrainMemory, TerrainStats } from './renderer';
import { SOFTWARE, TerrainRenderer } from './renderer';
import { buildSpriteSheet } from './sprites';
import { buildStanding } from './standing';
import type { Visibility } from './visibility';
import { buildVisibility } from './visibility';

/** Tunable: a low sun in the east-south-east. Rock faces that look east are lit; Hourglass Gully lies in its wall's shadow. */
const SUN_AT = { east: 0.74, up: 0.44, south: 0.5 } as const;
const sunLength = Math.hypot(SUN_AT.east, SUN_AT.up, SUN_AT.south);
export const SUN: Sun = { x: SUN_AT.east / sunLength, up: SUN_AT.up / sunLength, y: SUN_AT.south / sunLength };

export interface Terrain {
  field: Heightfield;
  projection: MapProjection;
  renderer: TerrainRenderer;
  /** What the fixed camera cannot see, and the stretches of the routes that lie there. */
  visibility: Visibility;
  hiddenRoutes: HiddenRoutes;
  /** How long the one-off build took, in milliseconds, and where it went. */
  buildMs: number;
  buildSteps: BuildSteps;
}

/** The one-off build, step by step, in milliseconds. */
export interface BuildSteps {
  heights: number;
  shading: number;
  visibility: number;
  scenery: number;
  textures: number;
  gpu: number;
}

export interface TerrainProbe {
  /** WebGL2 can be had: the Dimensional Map can be built. */
  available: boolean;
  /** The "GPU" is the processor pretending: the Dimensional Map works, slowly, so the classic map is the better default. */
  software: boolean;
  gpu: string;
}

/** Asks the browser what it can draw with, without building anything. */
export function probeTerrain(): TerrainProbe {
  try {
    const probe = document.createElement('canvas');
    const gl = probe.getContext('webgl2');
    if (!gl) return { available: false, software: false, gpu: '' };
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const gpu = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return { available: true, software: SOFTWARE.test(gpu), gpu };
  } catch {
    return { available: false, software: false, gpu: '' };
  }
}

export function createTerrain(props: readonly Prop[], frames: readonly Frame[], detail: TerrainDetail): Terrain | null {
  if (!probeTerrain().available) return null;
  try {
    const started = performance.now();
    let last = started;
    const lap = (): number => {
      const now = performance.now();
      const took = now - last;
      last = now;
      return took;
    };
    const steps: BuildSteps = { heights: 0, shading: 0, visibility: 0, scenery: 0, textures: 0, gpu: 0 };
    const field = buildHeightfield();
    const projection = new MapProjection(field);
    steps.heights = lap();
    const shading = shadeHeightfield(field, projection.exaggeration, SUN);
    steps.shading = lap();
    const visibility = buildVisibility(field, projection);
    const hiddenRoutes = findHiddenRoutes(projection, EDGES);
    steps.visibility = lap();
    const standing = buildStanding(props);
    const sheet = buildSpriteSheet(frames);
    steps.scenery = lap();
    const texel = detail === 'low' ? 5 : 2.5;
    const decal = paintSurface(DRAPE.x, DRAPE.y, DRAPE.w, DRAPE.h, texel);
    const shade = paintShade(standing, sheet, SUN, texel * 2);
    steps.textures = lap();
    const renderer = TerrainRenderer.create({ field, shading, projection, sun: SUN, standing, sheet, decal, shade }, detail);
    if (!renderer) return null;
    steps.gpu = lap();
    return { field, projection, renderer, visibility, hiddenRoutes, buildMs: performance.now() - started, buildSteps: steps };
  } catch (error) {
    console.warn('Dimensional Map unavailable; using the classic map.', error);
    return null;
  }
}

/** What the Dimensional Map costs to build, hold and draw. Read by the developer overlay (src/dev/perf.ts). */
export interface TerrainCost {
  /** True while the terrain canvas is the map on screen. */
  showing: boolean;
  tilt: number;
  detail: TerrainDetail;
  stats: TerrainStats;
  buildMs: number;
  buildSteps: BuildSteps;
  memory: TerrainMemory;
  /** The terrain canvas in device pixels. */
  canvas: { width: number; height: number };
}

export type { TerrainDetail, TerrainMemory, TerrainStats, TerrainView } from './renderer';
export { MapProjection } from './projection';
export type { SightHit } from './projection';
export type { TapTarget } from './pick';
export { resolveTap } from './pick';
export { OCCLUSION } from './visibility';
