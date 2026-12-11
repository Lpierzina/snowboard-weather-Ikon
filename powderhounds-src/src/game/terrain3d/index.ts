// Puts the Dimensional Map together: the height grid, the camera, what stands on the mountain, and the
// renderer that draws it. Returns null where WebGL2 is not to be had, before any of the work is done,
// and the game carries on with the classic map alone.

import type { Prop } from '../../sim/scenery';
import { paintSurface } from '../art/ground';
import type { Heightfield } from './heightfield';
import { buildHeightfield, shadeHeightfield } from './heightfield';
import { DAYLIGHT, lightDirection, type AlpineLight } from './light';
import { DRAPE, paintShade, paintStructureGround } from './masks';
import { MapProjection, VIEW, type MapCamera } from './projection';
import type { TerrainDetail } from './renderer';
import { SOFTWARE, TerrainRenderer } from './renderer';
import { buildSpriteSheet } from './sprites';
import { buildStanding } from './standing';
import { buildStructures, type Structures } from './structures';

export interface Terrain {
  field: Heightfield;
  projection: MapProjection;
  renderer: TerrainRenderer;
  lift: NonNullable<Structures['lift']>;
  /** How long the one-off build took, in milliseconds. */
  buildMs: number;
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

export function createTerrain(props: readonly Prop[], detail: TerrainDetail, camera: MapCamera = VIEW, light: AlpineLight = DAYLIGHT): Terrain | null {
  if (!probeTerrain().available) return null;
  try {
    const started = performance.now();
    const field = buildHeightfield();
    const projection = new MapProjection(field, camera);
    const sun = lightDirection(light);
    const shading = shadeHeightfield(field, projection.exaggeration, sun);
    const standing = buildStanding(props, field);
    const sheet = buildSpriteSheet();
    const structures = buildStructures(field, props);
    const texel = detail === 'low' ? 5 : 2.5;
    const decal = paintSurface(DRAPE.x, DRAPE.y, DRAPE.w, DRAPE.h, texel);
    paintStructureGround(decal, structures.shadows, structures.lights, sun, texel, false);
    const shade = paintShade(standing, sheet, structures.shadows, sun, texel * 2, projection.exaggeration);
    const renderer = TerrainRenderer.create({ field, shading, projection, sun, standing, sheet, decal, shade, structures }, detail);
    if (!renderer) return null;
    return { field, projection, renderer, lift: structures.lift as NonNullable<Structures['lift']>, buildMs: performance.now() - started };
  } catch (error) {
    console.warn('Dimensional Map unavailable; using the classic map.', error);
    return null;
  }
}

export type { TerrainDetail, TerrainView } from './renderer';
export { MapProjection } from './projection';
