// The machines on the Dimensional Map: the snowmobiles, the snowcat and the rescue sleds, as the same solid
// meshes the follow camera draws, stood on the map's own relief. The map draws its figures larger than life
// the further it is zoomed out, and exaggerates height, so each machine is built in a space of its own where
// the mountain has been shrunk to its size: it then sits on the slope it is drawn on, however big it is drawn.
// Pure numbers: no Phaser, no DOM, no WebGL.

import type { SolidMachine } from '../chase/machine-mesh';
import { CAT_MAX_VERTICES, type SnowcatPose } from '../chase/snowcat';
import { RESCUE_SLED_MAX_VERTICES, type RescueSledPose } from '../chase/rescue-sled';
import { MAX_AIRCRAFT, MAX_RESCUE_SLEDS, MAX_SNOWCATS, MachineVisuals } from '../chase/machine-visuals';
import { AIRCRAFT_MAX_VERTICES, type AircraftPose } from '../chase/aircraft';
import { SLED_MAX_VERTICES, type SnowmobilePose } from '../chase/snowmobile';
import { MAX_SLEDS, SnowmobileVisuals } from '../chase/snowmobile-visuals';

/** What the map is asked to draw solid this frame. Poses are in world units, as the follow camera takes them. */
export interface MapMachines {
  snowmobiles?: readonly SnowmobilePose[];
  snowcats?: readonly SnowcatPose[];
  rescueSleds?: readonly RescueSledPose[];
  /** The helicopter, and how many times life size it is drawn (left out, as `scale`). */
  aircraft?: readonly AircraftPose[];
  aircraftScale?: number;
  /** How many times life size the map draws its figures, and the snowcat (left out, the same). */
  scale: number;
  catScale?: number;
  /** Seconds, for what moves: belts, a beacon. */
  time: number;
  /** The map is marking people with its own symbols: the machines are drawn without anyone on them. */
  unmanned?: boolean;
}

/** The first six vertices of the buffer are a square for the shadows; the machines follow. */
export const MAP_SHADOW_VERTICES = 6;
const SLED_FIRST = MAP_SHADOW_VERTICES;
const CAT_FIRST = SLED_FIRST + MAX_SLEDS * SLED_MAX_VERTICES;
const RESCUE_FIRST = CAT_FIRST + MAX_SNOWCATS * CAT_MAX_VERTICES;
const AIRCRAFT_FIRST = RESCUE_FIRST + MAX_RESCUE_SLEDS * RESCUE_SLED_MAX_VERTICES;
export const MAP_MACHINE_VERTICES = AIRCRAFT_FIRST + MAX_AIRCRAFT * AIRCRAFT_MAX_VERTICES;
export const MAP_MACHINE_SLOTS = MAX_SLEDS + MAX_SNOWCATS + MAX_RESCUE_SLEDS + MAX_AIRCRAFT;

/** One machine as the map draws it. */
export interface MapDraw {
  /** Which of the buffer's places it has, where that starts and how many vertices it may hold. */
  slot: number;
  first: number;
  capacity: number;
  machine: SolidMachine;
  /** Where its middle is on the mountain, the snow's true height there, and how many times life size it is. */
  x: number;
  y: number;
  ground: number;
  scale: number;
  /** Its shadow on the snow: half its length and half its width, life size, and how dark. */
  shadow: { length: number; width: number; strength: number };
}

const SHADOW = {
  sled: { length: 52, width: 24, strength: 0.62 },
  cat: { length: 104, width: 58, strength: 0.7 },
  rescue: { length: 44, width: 16, strength: 0.5 },
} as const;

export class MapVehicles {
  readonly draws: MapDraw[] = [];
  /** Changes whenever the picture of the machines would: the map is redrawn when it has. */
  signature = '';
  private readonly sleds = new SnowmobileVisuals();
  private readonly cats = new MachineVisuals(false);
  private readonly rescue = new MachineVisuals(false);
  private readonly flown = new MachineVisuals(false);
  /** The helicopter's shadow: fainter the higher it is. */
  private readonly heliShadow = { length: 70, width: 30, strength: 0.6 };
  private readonly pool: MapDraw[] = Array.from({ length: MAP_MACHINE_SLOTS }, () => ({
    slot: 0, first: 0, capacity: 0, machine: null as unknown as SolidMachine, x: 0, y: 0, ground: 0, scale: 1, shadow: SHADOW.sled,
  }));
  private stagedAt = -Infinity;
  private shown = false;

  /**
   * Brings the machines up to this frame. `height` is the map's own relief, `exaggeration` how much taller than
   * true it is drawn, `pixels` how many screen pixels a map unit is. `every` holds the machines still between
   * updates that many seconds apart, for a renderer that cannot afford a redraw a frame.
   */
  stage(input: MapMachines | null | undefined, height: (x: number, y: number) => number, exaggeration: number, pixels: number, every = 0): string {
    if (!input) {
      if (this.shown) this.clear();
      return this.signature;
    }
    if (this.shown && every > 0 && input.time >= this.stagedAt && input.time - this.stagedAt < every) return this.signature;
    this.stagedAt = input.time;
    this.shown = true;
    const scale = Math.max(0.05, input.scale);
    const catScale = Math.max(0.05, input.catScale ?? scale);
    const unmanned = !!input.unmanned;
    const draws = this.draws;
    draws.length = 0;
    let used = 0;
    const add = (slot: number, first: number, capacity: number, machine: SolidMachine, size: number, shadow: MapDraw['shadow']): void => {
      const d = this.pool[used++];
      d.slot = slot;
      d.first = first;
      d.capacity = capacity;
      d.machine = machine;
      d.x = machine.x * size;
      d.y = machine.y * size;
      d.ground = height(d.x, d.y);
      d.scale = size;
      d.shadow = shadow;
      draws.push(d);
    };
    // The mountain as a machine drawn `size` times life size stands on it.
    const relief = (size: number) => (u: number, v: number): number => (height(u * size, v * size) * exaggeration) / size;

    const sleds = (input.snowmobiles ?? []).map((pose): SnowmobilePose => ({
      ...pose,
      x: pose.x / scale, y: pose.y / scale,
      speed: pose.speed / scale,
      airHeight: pose.airHeight === undefined ? undefined : pose.airHeight / scale,
      rider: unmanned ? null : pose.rider,
      effects: false, reduced: true,
    }));
    // Small on the screen, a machine is built coarse.
    this.sleds.update(sleds, input.time, pixels * scale < 0.9, relief(scale));
    for (const actor of this.sleds.shown) {
      const slot = this.sleds.actors.indexOf(actor);
      add(slot, SLED_FIRST + slot * SLED_MAX_VERTICES, SLED_MAX_VERTICES, actor, scale, SHADOW.sled);
    }

    const cats = (input.snowcats ?? []).map((pose): SnowcatPose => ({
      ...pose,
      x: pose.x / catScale, y: pose.y / catScale,
      speed: pose.speed / catScale,
      tracks: pose.tracks ? { left: pose.tracks.left / catScale, right: pose.tracks.right / catScale } : undefined,
      operator: unmanned ? null : pose.operator,
      // Seen from across the valley whoever is looking is never in the cab.
      view: 'outside',
      effects: false, reduced: true,
    }));
    this.cats.update(cats, undefined, input.time, pixels * catScale < 0.7, relief(catScale));
    for (const actor of this.cats.shownCats) {
      const slot = this.cats.cats.indexOf(actor);
      add(MAX_SLEDS + slot, CAT_FIRST + slot * CAT_MAX_VERTICES, CAT_MAX_VERTICES, actor, catScale, SHADOW.cat);
    }

    const ground = relief(scale);
    const rescue = (input.rescueSleds ?? []).map((pose): RescueSledPose => {
      // What it is made fast to stays where it is on the map; the sled keeps its life-size distance from it.
      const by = pose.anchor ?? pose;
      const place = (x: number, y: number): { x: number; y: number } => ({ x: by.x / scale + (x - by.x), y: by.y / scale + (y - by.y) });
      const at = place(pose.x, pose.y);
      let tow: RescueSledPose['tow'] = null;
      if (pose.tow) {
        const end = place(pose.tow.x, pose.tow.y);
        tow = { x: end.x, y: end.y, z: ground(end.x, end.y) + (pose.tow.z - height(pose.tow.x, pose.tow.y)), kind: pose.tow.kind };
      }
      return { ...pose, x: at.x, y: at.y, speed: pose.speed === undefined ? undefined : pose.speed / scale, tow, effects: false, reduced: true };
    });
    this.rescue.update(undefined, rescue, input.time, pixels * scale < 0.9, ground);
    for (const actor of this.rescue.shownSleds) {
      const slot = this.rescue.sleds.indexOf(actor);
      add(MAX_SLEDS + MAX_SNOWCATS + slot, RESCUE_FIRST + slot * RESCUE_SLED_MAX_VERTICES, RESCUE_SLED_MAX_VERTICES, actor, scale, SHADOW.rescue);
    }

    const heliScale = Math.max(0.05, input.aircraftScale ?? scale);
    const aircraft = (input.aircraft ?? []).map((pose): AircraftPose => ({
      ...pose,
      x: pose.x / heliScale, y: pose.y / heliScale,
      // Its height over the snow drawn as tall as the mountain under it is.
      agl: (pose.agl * exaggeration) / heliScale,
      speed: pose.speed === undefined ? undefined : pose.speed / heliScale,
      reduced: true,
    }));
    this.flown.update(undefined, undefined, input.time, pixels * heliScale < 0.7, relief(heliScale), undefined, aircraft);
    for (const actor of this.flown.shownAircraft) {
      const slot = this.flown.aircraft.indexOf(actor);
      const shadow = this.heliShadow;
      shadow.strength = 0.6 * (1 - Math.min(0.75, (actor.agl * heliScale) / (400 * Math.max(1, exaggeration))));
      add(MAX_SLEDS + MAX_SNOWCATS + MAX_RESCUE_SLEDS + slot, AIRCRAFT_FIRST + slot * AIRCRAFT_MAX_VERTICES, AIRCRAFT_MAX_VERTICES, actor, heliScale, shadow);
    }

    let signature = '';
    for (const d of draws) signature += `${d.slot}:${d.machine.version}:${d.scale.toFixed(3)};`;
    this.signature = signature;
    return signature;
  }

  /** Nothing to draw: the map without its machines. */
  clear(): void {
    this.draws.length = 0;
    this.signature = '';
    this.shown = false;
    this.stagedAt = -Infinity;
  }

  /** Forgets every machine: a new shift, or a context that has come back with empty buffers. */
  reset(): void {
    this.sleds.reset();
    this.cats.reset();
    this.rescue.reset();
    this.flown.reset();
    this.clear();
  }
}
