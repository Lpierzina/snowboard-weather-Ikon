// Moxie's follow camera: a ground-level view from behind her, drawn from the same height function, scenery,
// structures and scene objects as the field view and the Dimensional Map. This file puts it together, a step
// a frame so the first switch to her does not hold the game up for the whole build.

import { RIVER, riverHeight } from '../../sim/river-road';
import { RIVER_DRAPE, buildRiverField, buildRiverStanding, buildRiverStructures, paintRiverSurface } from './river-site';
import { TITAN_DRAPE, buildTitanField, buildTitanStanding, buildTitanStructures, paintTitanSurface } from './titan-site';
import { TITAN, TITAN_TERRAIN } from '../../sim/titan-mountain';
import { WORLD } from '../../sim/resort';
import type { Prop } from '../../sim/scenery';
import { terrainHeight } from '../../sim/terrain-height';
import { paintSurface } from '../art/ground';
import type { Heightfield, Shading } from '../terrain3d/heightfield';
import { buildHeightfield, shadeHeightfield } from '../terrain3d/heightfield';
import { DAYLIGHT, lightDirection } from '../terrain3d/light';
import { DRAPE, paintStructureGround } from '../terrain3d/masks';
import { buildSpriteSheet, type SpriteSheet } from '../terrain3d/sprites';
import { buildStanding, type Standing } from '../terrain3d/standing';
import { FIGURE } from '../figure-scale';
import { buildStructures, type Structures } from '../terrain3d/structures';
import { DogMesh } from './dog';
import { GroundOverlay } from './overlay';
import { ChaseRenderer, type ChaseDetail } from './renderer';
import { ChaseRig } from './rig';
import { cameraBlocker, crownBlocker } from './collision';
import { WILD, WILD_TERRAIN } from '../../sim/wild-mountain';
import { WILD_DRAPE, buildWildField, buildWildStanding, buildWildStructures, paintWildSurface } from './wild-site';
import { VALLEY_DRAPE, buildValleyField, buildValleyStanding, buildValleyStructures, paintValleySurface } from './valley-site';
import { VALLEY, valleyHeight } from '../../sim/valley-road';
import type { Sun } from '../terrain3d/heightfield';
import type { Drape } from '../terrain3d/masks';

export { ChaseRig, BOOM, BOOM_SCALE, DOG_BOUND, wrap } from './rig';
export type { RigInput } from './rig';
export { DogMesh, EAR_SWING, earTurn } from './dog';
export type { DogPose } from './dog';
export { GroundOverlay, strokes } from './overlay';
export type { DrawnLayer } from './overlay';
export { ChaseRenderer, SHEET } from './renderer';
export type { ChaseDetail, ChaseFrame, ChaseStats } from './renderer';
export { SNOWMOBILE, snowmobileHitch, snowmobileRack } from './snowmobile';
export type { SnowmobilePose, SnowmobileRider } from './snowmobile';
export { SNOWCAT, snowcatDoor, snowcatEye, snowcatHitch, snowcatPoint, snowcatRearDoor } from './snowcat';
export type { SnowcatOperator, SnowcatPose, SnowcatView } from './snowcat';
export { RESCUE_SLED, rescueSledNose } from './rescue-sled';
export type { RescueSledPose } from './rescue-sled';
export type { SnowcatActor, RescueSledActor } from './machine-visuals';

/**
 * Where the follow camera is looking, for whoever turns a stick into a direction on the mountain. Kept up to date
 * by the scene every frame; `active` is false whenever the field view or the map is what the player sees.
 *
 * `yaw` is the map angle the camera looks along, in the convention of `control.moxie.heading` (0 east, +pi/2
 * south). `mapYaw` is the same turn measured from the top-down map's own axes, where 0 is north up: rotating a
 * screen-space stick vector by `mapYaw` gives the world direction that is "away from the camera" for up on the stick.
 */
export const chaseCamera = { active: false, yaw: -Math.PI / 2, mapYaw: 0 };

export interface Chase {
  rig: ChaseRig;
  renderer: ChaseRenderer;
  mesh: DogMesh;
  overlay: GroundOverlay;
  /** The chairlift the camera rides, on the resort; null on a mountain with none. */
  lift: Structures['lift'];
  /** Which mountain this camera was built for. A camera is built per mountain and never moved between them. */
  region: ChaseRegion;
  /** The rules' height under a point. */
  ground: (x: number, y: number) => number;
  buildMs: number;
}

export type ChaseRegion = 'resort' | 'wild' | 'valley' | 'river' | 'titan';

/** What a mountain brings to its follow camera: its ground, its trees, its solids and its painted snow. */
interface ChaseSite {
  field(): Heightfield;
  standing(props: readonly Prop[], field: Heightfield): Standing[];
  structures(field: Heightfield, props: readonly Prop[]): Structures;
  decal(texel: number, built: Structures, sun: Sun): HTMLCanvasElement;
  drape: Drape;
  world: { width: number; height: number };
  ground: (x: number, y: number) => number;
}

const SITES: Record<ChaseRegion, ChaseSite> = {
  resort: {
    field: () => buildHeightfield(),
    // The same trees as every view, where the rules stand them; a little taller against the smaller people the
    // follow camera draws (see figure-scale.ts). The camera's trunk check measures the trees as drawn.
    standing: (props, field) => buildStanding(props, field),
    structures: (field, props) => buildStructures(field, props),
    decal: (texel, built, sun) => {
      const decal = paintSurface(DRAPE.x, DRAPE.y, DRAPE.w, DRAPE.h, texel);
      // Nothing else shades the snow here, so the buildings' shadows and their door light go on the draped surface.
      paintStructureGround(decal, built.shadows, built.lights, sun, texel, true);
      return decal;
    },
    drape: DRAPE,
    world: WORLD,
    ground: terrainHeight,
  },
  wild: {
    field: buildWildField,
    standing: () => buildWildStanding(),
    structures: (field) => buildWildStructures(field),
    decal: paintWildSurface,
    drape: WILD_DRAPE,
    world: WILD,
    ground: WILD_TERRAIN.terrainHeight,
  },
  valley: {
    field: buildValleyField,
    standing: () => buildValleyStanding(),
    structures: (field) => buildValleyStructures(field),
    decal: paintValleySurface,
    drape: VALLEY_DRAPE,
    world: VALLEY,
    ground: valleyHeight,
  },
  titan: {
    field: buildTitanField,
    standing: () => buildTitanStanding(),
    structures: (field) => buildTitanStructures(field),
    decal: paintTitanSurface,
    drape: TITAN_DRAPE,
    world: TITAN,
    ground: TITAN_TERRAIN.terrainHeight,
  },
  river: {
    field: buildRiverField,
    standing: () => buildRiverStanding(),
    structures: (field) => buildRiverStructures(field),
    decal: paintRiverSurface,
    drape: RIVER_DRAPE,
    world: RIVER,
    ground: riverHeight,
  },
};

/** Builds the follow camera over several frames. `step` returns the finished view, null while there is more to do, or 'failed'. */
export class ChaseBuilder {
  private stage = 0;
  private spent = 0;
  private field: Heightfield | null;
  private shading: Shading | null = null;
  private standing: Standing[] = [];
  private sheet: SpriteSheet | null = null;
  private structures: Structures | null = null;
  private decal: HTMLCanvasElement | null = null;

  private readonly site: ChaseSite;

  /** `field` is a heightfield already built for this mountain, to share; the resort's Dimensional Map has one. */
  constructor(private readonly props: readonly Prop[], field: Heightfield | null, private readonly detail: ChaseDetail, private readonly software: boolean, readonly region: ChaseRegion = 'resort') {
    this.field = field;
    this.site = SITES[region];
  }

  step(): Chase | null | 'failed' {
    const started = performance.now();
    try {
      const sun = lightDirection(DAYLIGHT);
      switch (this.stage++) {
        case 0:
          this.field ??= this.site.field();
          break;
        case 1:
          // True relief: the follow camera draws the mountain at the scale the rules measure it.
          this.shading = shadeHeightfield(this.field as Heightfield, 1, sun);
          break;
        case 2:
          this.standing = this.site.standing(this.props, this.field as Heightfield).map((tree) => ({ ...tree, scale: tree.scale * FIGURE.trees }));
          this.sheet = buildSpriteSheet();
          this.structures = this.site.structures(this.field as Heightfield, this.props);
          break;
        case 3: {
          // The Wild Mountain is twice the size and has nothing painted but its pads: a coarser texel holds the same memory.
          const coarse = this.region === 'resort' ? 1 : 2;
          const texel = (this.detail === 'low' || this.software ? 5 : 2.5) * coarse;
          this.decal = this.site.decal(texel, this.structures as Structures, sun);
          break;
        }
        default: {
          const field = this.field as Heightfield;
          const structures = this.structures as Structures;
          const renderer = ChaseRenderer.create({
            field,
            shading: this.shading as Shading,
            sun,
            standing: this.standing,
            sheet: this.sheet as SpriteSheet,
            structures,
            decal: this.decal as HTMLCanvasElement,
            drape: this.site.drape,
            world: this.site.world,
            ground: this.site.ground,
          }, this.detail, this.software);
          if (!renderer) return 'failed';
          const x0 = field.xs.coords[0] + 1;
          const x1 = field.xs.coords[field.nx - 1] - 1;
          const y0 = field.ys.coords[0] + 1;
          const y1 = field.ys.coords[field.ny - 1] - 1;
          const coarse = (x: number, y: number): number => field.sample(x < x0 ? x0 : x > x1 ? x1 : x, y < y0 ? y0 : y > y1 ? y1 : y);
          const ground = this.site.ground;
          const rig = new ChaseRig(ground, coarse, cameraBlocker(structures.cameraSolids, this.standing, this.sheet as SpriteSheet, ground), crownBlocker(this.standing, ground));
          const low = this.detail === 'low' || this.software;
          this.spent += performance.now() - started;
          return { rig, renderer, mesh: new DogMesh(), overlay: new GroundOverlay(low ? 512 : 1024, low ? 768 : 1024), lift: structures.lift, region: this.region, ground, buildMs: this.spent };
        }
      }
    } catch (error) {
      console.warn('Follow camera unavailable; using the tactical view.', error);
      return 'failed';
    }
    this.spent += performance.now() - started;
    return null;
  }
}
