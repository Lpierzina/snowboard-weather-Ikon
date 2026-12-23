// What the machines of the shift are doing, as the pictures need it: the Lead's snowmobile, Tomas's while he
// rides it, the snowcat, and the rescue sleds with whoever is packaged in them and whatever is pulling them.
// Read from the shared state every frame and never written back: the rules move a machine, this only says how
// it looks while they do. Both solid views (the follow camera and the Dimensional Map) draw from the one answer.
// Pure numbers: no Phaser, no DOM, no WebGL.

import type { Vec } from '../sim/geometry';
import type { Surface } from '../sim/snow';
import type { MissionState } from '../sim/types';
import type { AircraftPose } from './chase/aircraft';
import { drawnCraft, overTrees, treesAlong } from '../sim/heli-drop';
import { HELI_HOME } from '../sim/evacuation';
import { LANDMARKS } from '../sim/resort';
import { atTheSlide } from '../sim/point-rescue';
import { RESCUE_SLED, type RescueSledPose } from './chase/rescue-sled';
import type { SnowcatPose } from './chase/snowcat';
import { snowmobileHitch, type SnowmobilePose } from './chase/snowmobile';
import { leadSnowmobileLoad } from './chase/snowmobile-visuals';

const clamp = (v: number, lo: number, hi: number): number => (v < lo ? lo : v > hi ? hi : v);
const TAU = Math.PI * 2;
const wrap = (a: number): number => {
  let r = (a + Math.PI) % TAU;
  if (r < 0) r += TAU;
  return r - Math.PI;
};

/** How deep a machine sits and how much snow it throws on each kind of surface: 0 packed to 1 deep. */
export const SURFACE_POWDER: Record<Surface, number> = { groomed: 0.1, 'wind-packed': 0.2, tracked: 0.3, powder: 0.62, deep: 1, icy: 0.02 };

/** The helmets of the tour's guests, in outfit order (art/atlas.ts): the hat of whoever is in the sled. */
const GUEST_HATS = [0xf2c14e, 0xe8eef6, 0x5b6f96, 0x3f6ea8, 0x22324e, 0xe58fb1, 0xe5484d, 0xff9ec2, 0x2a3550, 0x49d6c4] as const;

/** How high the field view draws the helicopter at the top of its climb (WorldScene: altitude 1). */
const AIRCRAFT_DRAWN = 460;

let medevacTop = 0;
/**
 * How high the resort's medevac is drawn at the top of its climb in the 3D picture: the field view's height, or
 * higher where the timber under its way in from the valley stands taller than that (the giants), clear over it.
 */
export function medevacCeiling(): number {
  if (medevacTop > 0) return medevacTop;
  const pad = LANDMARKS['bench-lz'].pos;
  const home = HELI_HOME;
  medevacTop = Math.max(AIRCRAFT_DRAWN, overTrees('resort', home), treesAlong('resort', home, [pad], 0));
  return medevacTop;
}

/** How a sled is made fast: how far its middle trails the point it is pulled by, and how high a hand holds a rope. */
export const TOW = {
  bars: RESCUE_SLED.nose.x + RESCUE_SLED.bars,
  rope: RESCUE_SLED.nose.x + 27,
  hand: 17,
  /** How far behind whoever hauls it their hand is. */
  reach: 5,
} as const;

export interface VehicleOptions {
  reduced: boolean;
  /** The height of the snow, for a hitch and a hand. */
  ground: (x: number, y: number) => number;
  /** 0 packed to 1 deep: the snow at a point. Left out, somewhere between. */
  powder?: (x: number, y: number) => number;
  /**
   * Whatever the snowcat's driving knows better than its place and facing: laid over the pose made here. The
   * cab camera sets `view`; the driving sets `speed`, `yawRate`, `tracks`, `blade`, `door`, `suspension`, `impact`.
   */
  cat?: Partial<SnowcatPose>;
}

export interface VehiclePoses {
  /** The Lead's snowmobile, or on a tour the one Tomas left parked. Null when neither is out. */
  lead: SnowmobilePose | null;
  /** Tomas's snowmobile while he is riding it. */
  tomas: SnowmobilePose | null;
  /** Both of those that there are. */
  snowmobiles: SnowmobilePose[];
  snowcats: SnowcatPose[];
  rescueSleds: RescueSledPose[];
  /** The helicopter, whichever flight it is on, while it is over this mountain. */
  aircraft: AircraftPose[];
  /** Which of the scene's own sprites these stand in for. */
  solid: { lead: 'ridden' | 'parked' | null; tomas: boolean; cat: boolean; patientSled: boolean; tourSled: boolean; heli: boolean };
}

/** Something that goes where the rules put it: its speed and its turning are what it has just been seen to do. */
class Tracked {
  x = 0;
  y = 0;
  heading = 0;
  speed = 0;
  live = false;

  /** `turn` is how fast the heading drawn comes round to the one the rules give, a second. */
  follow(pos: Vec, facing: Vec, dt: number, turn: number): void {
    const want = Math.hypot(facing.x, facing.y) > 1e-6 ? Math.atan2(facing.y, facing.x) : this.heading;
    const jumped = !this.live || Math.hypot(pos.x - this.x, pos.y - this.y) > 160;
    if (jumped) {
      this.heading = want;
      this.speed = 0;
    } else if (dt > 0) {
      this.heading = wrap(this.heading + wrap(want - this.heading) * (1 - Math.exp(-dt * turn)));
      const along = ((pos.x - this.x) * Math.cos(this.heading) + (pos.y - this.y) * Math.sin(this.heading)) / dt;
      this.speed += (clamp(along, -320, 320) - this.speed) * (1 - Math.exp(-dt * 6));
      if (Math.abs(this.speed) < 0.05) this.speed = 0;
    }
    this.x = pos.x;
    this.y = pos.y;
    this.live = true;
  }

  drop(): void {
    this.live = false;
    this.speed = 0;
  }
}

/** A sled on its bars or its rope: it comes after the point it is made fast to, and swings in behind it through a turn. */
export class Trailer {
  x = 0;
  y = 0;
  heading = 0;
  live = false;

  /**
   * `reach` is how far its middle is held from the point. On bars it is held at exactly that; on a rope it is
   * pulled once the rope is taut and lies where it is while there is slack. `behind` is the way whoever pulls
   * it is facing, for the moment it is first made fast.
   */
  follow(tx: number, ty: number, reach: number, behind: number, rigid: boolean): void {
    let dx = tx - this.x;
    let dy = ty - this.y;
    let far = Math.hypot(dx, dy);
    if (!this.live || far > reach + 150) {
      this.heading = behind;
      this.x = tx - Math.cos(behind) * reach;
      this.y = ty - Math.sin(behind) * reach;
      this.live = true;
      return;
    }
    if (far < 1e-3) {
      dx = Math.cos(this.heading);
      dy = Math.sin(this.heading);
      far = 1;
    }
    if (rigid || far > reach * 0.55) this.heading = Math.atan2(dy, dx);
    if (rigid || far > reach) {
      this.x = tx - (dx / far) * reach;
      this.y = ty - (dy / far) * reach;
    }
  }

  drop(): void {
    this.live = false;
  }
}

export class VehiclePoser {
  readonly poses: VehiclePoses = { lead: null, tomas: null, snowmobiles: [], snowcats: [], rescueSleds: [], aircraft: [], solid: { lead: null, tomas: false, cat: false, patientSled: false, tourSled: false, heli: false } };
  private readonly tomas = new Tracked();
  private readonly cat = new Tracked();
  private readonly patientSled = new Trailer();
  private readonly tourSled = new Trailer();
  /** Moxie Takes Point: a rescue sled each for the Lead and Tomas. */
  private readonly pointSleds = { lead: new Trailer(), tomas: new Trailer() };
  private tomasYaw = 0;
  private stamp = NaN;
  /** The resort's helicopter has no heading of its own: it is drawn facing the way it has been seen to go. */
  private readonly heli = new Tracked();
  private readonly heliWas = { x: NaN, y: NaN };

  /**
   * The machines as they are at `now`. Asked again for the same moment it answers as it did, so the follow
   * camera and the map can both ask. `dt` is the time since the last frame, 0 while the shift is paused.
   */
  step(s: MissionState, dt: number, now: number, options: VehicleOptions): VehiclePoses {
    const out = this.poses;
    if (now === this.stamp) return out;
    // Nobody has asked for a while (the field view from above draws its own sprites): what was last seen is stale.
    if (!(Math.abs(now - this.stamp) < 0.5)) this.forget();
    this.stamp = now;
    const { reduced, ground } = options;
    const powderAt = options.powder ?? (() => 0.35);
    const p = s.player;
    const tour = s.tour ?? null;
    const tr = tour?.transport ?? null;

    // The Lead's machine, or the one Tomas rode in on and left standing.
    const mounted = p.mode === 'snowmobile';
    const parked = tour?.parkedSled ?? null;
    const motion = s.snowmobile.motion;
    const shown = parked ? s.phase !== 'debrief' : mounted || !tour;
    const at = parked ? parked.pos : s.snowmobile.pos;
    const recoveryTow = s.snowmobile.recovery?.rope.hitched === true;
    const dig = p.channel?.kind === 'shovel-snowmobile' ? p.channel : null;
    out.lead = shown ? {
      id: parked ? 'tomas-parked' : 'lead',
      x: at.x, y: at.y,
      heading: parked ? 0 : Math.atan2(s.snowmobile.facing.y, s.snowmobile.facing.x),
      speed: mounted || recoveryTow ? motion?.forward ?? 0 : 0,
      rider: mounted ? 'lead' : null,
      roll: parked || !motion ? undefined : motion.status === 'tipped' ? motion.tipped * 1.48 : clamp(motion.roll, -0.68, 0.68),
      pitch: parked || !motion ? undefined : clamp(motion.pitch, -0.66, 0.66),
      ...leadSnowmobileLoad(parked ? undefined : motion, mounted, dig ? dig.elapsed / dig.duration : 0),
      steering: mounted ? motion?.steer : 0,
      airHeight: mounted ? motion?.clearance : 0,
      throttle: mounted ? motion?.throttle : 0,
      brake: mounted ? motion?.brake : 0,
      powder: motion?.snow === 'deep' ? 1 : motion?.snow === 'soft' ? 0.5 : 0,
      cargo: !s.moxie.aboard,
      reduced,
    } : null;
    out.solid.lead = out.lead ? (mounted ? 'ridden' : 'parked') : null;

    // Tomas on his: riding out, answering a call, or towing the sled down.
    const t = s.tomas;
    const hauling = t.state === 'transport' && !!tr?.hauling;
    const riding = !hauling && (t.state === 'traveling' || t.state === 'responding' || t.state === 'transport' || t.state === 'vehicle-recovery');
    const towing = riding && t.state === 'transport' && !!tr && tr.carrier === 'sled';
    if (riding) {
      const was = this.tomas.heading;
      const fresh = !this.tomas.live;
      this.tomas.follow(t.pos, t.facing, dt, 7);
      const turned = fresh || dt <= 0 ? 0 : wrap(this.tomas.heading - was) / dt;
      this.tomasYaw += (clamp(turned, -3, 3) - this.tomasYaw) * (dt > 0 ? 1 - Math.exp(-dt * 8) : 0);
      const pace = Math.abs(this.tomas.speed);
      out.tomas = {
        id: 'tomas',
        x: t.pos.x, y: t.pos.y,
        heading: this.tomas.heading,
        speed: this.tomas.speed,
        rider: 'tomas',
        steering: clamp(this.tomasYaw / 1.6, -1, 1),
        throttle: clamp(pace / 150, 0, 1) * (towing ? 1 : 0.8),
        powder: powderAt(t.pos.x, t.pos.y),
        // His rack carries the patrol pack; the dog's box is the Lead's.
        cargo: true,
        tow: towing || recoveryTow,
        reduced,
      };
    } else {
      this.tomas.drop();
      this.tomasYaw = 0;
      out.tomas = null;
    }
    out.solid.tomas = !!out.tomas;
    out.snowmobiles.length = 0;
    if (out.lead) out.snowmobiles.push(out.lead);
    if (out.tomas) out.snowmobiles.push(out.tomas);

    // The snowcat: Ines at the sticks unless the Lead has it.
    const cat = s.cat;
    const driven = cat.state === 'driven';
    this.cat.follow(cat.pos, cat.facing, dt, driven ? 10 : 5);
    const loaded = s.patient?.carrier === 'snowcat' || tr?.carrier === 'snowcat';
    const working = cat.state === 'enroute' || driven;
    const pose: SnowcatPose = {
      id: 'cat',
      x: cat.pos.x, y: cat.pos.y,
      heading: this.cat.heading,
      speed: this.cat.speed,
      operator: driven ? 'lead' : 'ines',
      patient: loaded,
      lights: working,
      beacon: working,
      // Standing at the pickup with nobody aboard yet, the back is open for the sled.
      rearDoor: cat.state === 'waiting' && !loaded ? 1 : 0,
      powder: powderAt(cat.pos.x, cat.pos.y),
      reduced,
      ...options.cat,
    };
    out.snowcats.length = 0;
    out.snowcats.push(pose);
    out.solid.cat = true;

    // The rescue sleds: the patient's behind the Lead, the tour's behind Tomas or his machine.
    out.rescueSleds.length = 0;
    const patient = s.patient;
    if (patient && patient.carrier === 'sled') {
      const facing = Math.atan2(p.facing.y, p.facing.x);
      const hx = p.pos.x - Math.cos(facing) * TOW.reach;
      const hy = p.pos.y - Math.sin(facing) * TOW.reach;
      const pulled = p.mode === 'towing';
      this.patientSled.follow(hx, hy, TOW.rope, facing, false);
      const sled = this.patientSled;
      out.rescueSleds.push({
        id: 'patient',
        x: sled.x, y: sled.y, heading: sled.heading,
        patient: {},
        tow: pulled ? { x: hx, y: hy, z: ground(hx, hy) + TOW.hand, kind: 'rope' } : null,
        anchor: { x: p.pos.x, y: p.pos.y },
        powder: powderAt(sled.x, sled.y),
        reduced,
      });
      out.solid.patientSled = true;
    } else {
      this.patientSled.drop();
      out.solid.patientSled = false;
    }
    if (tr && tr.carrier === 'sled' && s.phase !== 'debrief') {
      const facing = Math.atan2(t.facing.y, t.facing.x);
      const sled = this.tourSled;
      let tow: RescueSledPose['tow'] = null;
      if (out.tomas && towing) {
        const hitch = snowmobileHitch(out.tomas, ground(out.tomas.x, out.tomas.y));
        sled.follow(hitch.x, hitch.y, TOW.bars, out.tomas.heading, true);
        tow = { ...hitch, kind: 'bars' };
      } else {
        const hx = t.pos.x - Math.cos(facing) * TOW.reach;
        const hy = t.pos.y - Math.sin(facing) * TOW.reach;
        sled.follow(hx, hy, TOW.rope, facing, false);
        if (hauling) tow = { x: hx, y: hy, z: ground(hx, hy) + TOW.hand, kind: 'rope' };
      }
      out.rescueSleds.push({
        id: 'tour',
        x: sled.x, y: sled.y, heading: sled.heading,
        patient: { hat: GUEST_HATS[((tr.outfit % GUEST_HATS.length) + GUEST_HATS.length) % GUEST_HATS.length] },
        tow,
        anchor: { x: t.pos.x, y: t.pos.y },
        powder: powderAt(sled.x, sled.y),
        reduced,
      });
      out.solid.tourSled = true;
    } else {
      this.tourSled.drop();
      out.solid.tourSled = false;
    }
    // Moxie Takes Point: the Lead's sled and Tomas's, empty on its rope until somebody dug out is strapped into it.
    const point = s.heliDrop?.point ?? null;
    const onSnow = !!point && !point.wells && point.inSight && s.heliDrop?.region === 'wild' && atTheSlide(point);
    for (const id of ['lead', 'tomas'] as const) {
      const sled = this.pointSleds[id];
      if (!point || !onSnow) {
        sled.drop();
        continue;
      }
      const r = point.rescuers[id];
      const facing = Math.atan2(r.facing.y, r.facing.x);
      const hx = r.pos.x - Math.cos(facing) * TOW.reach;
      const hy = r.pos.y - Math.sin(facing) * TOW.reach;
      sled.follow(hx, hy, TOW.rope, facing, false);
      const aboard = r.carrying !== null ? point.victims[r.carrying] : null;
      out.rescueSleds.push({
        id: `point-${id}`,
        x: sled.x, y: sled.y, heading: sled.heading,
        patient: aboard ? { hat: GUEST_HATS[((aboard.outfit % GUEST_HATS.length) + GUEST_HATS.length) % GUEST_HATS.length] } : null,
        tow: r.moving ? { x: hx, y: hy, z: ground(hx, hy) + TOW.hand, kind: 'rope' } : null,
        anchor: { x: r.pos.x, y: r.pos.y },
        powder: powderAt(sled.x, sled.y),
        reduced,
      });
    }
    this.aircraft(s, dt, out, reduced);
    return out;
  }

  /** The helicopter: Heli-Drop's own aircraft as it flies, or the resort's medevac, the height of it as the field view draws it. */
  private aircraft(s: MissionState, dt: number, out: VehiclePoses, reduced: boolean): void {
    out.aircraft.length = 0;
    const hd = s.heliDrop ?? null;
    const h: MissionState['heli'] | undefined = s.heli;
    const flying = !!h && (h.state === 'inbound' || h.state === 'landed' || h.state === 'departing');
    if (hd) {
      const craft = hd.heli;
      const drawn = drawnCraft(craft, hd.region);
      if (drawn && flying) {
        out.aircraft.push({ id: 'heli-drop', x: drawn.x, y: drawn.y, heading: drawn.heading, agl: drawn.agl, rotor: craft.rotor, speed: craft.speed, door: craft.doorOpen, reduced });
      }
    } else if (h && flying) {
      const was = this.heliWas;
      const dx = h.pos.x - was.x;
      const dy = h.pos.y - was.y;
      const moving = Number.isFinite(dx + dy) && Math.hypot(dx, dy) > 0.05;
      this.heli.follow(h.pos, moving ? { x: dx, y: dy } : { x: Math.cos(this.heli.heading), y: Math.sin(this.heli.heading) }, dt, 1.5);
      was.x = h.pos.x;
      was.y = h.pos.y;
      out.aircraft.push({ id: 'medevac', x: h.pos.x, y: h.pos.y, heading: this.heli.heading, agl: h.altitude * medevacCeiling(), rotor: 1, reduced });
    }
    if (!out.aircraft.length) {
      this.heli.drop();
      this.heliWas.x = NaN;
    }
    out.solid.heli = out.aircraft.length > 0;
  }

  /** Forgets what it has seen: a new shift, a restart. */
  reset(): void {
    this.forget();
    this.stamp = NaN;
  }

  private forget(): void {
    this.tomas.drop();
    this.cat.drop();
    this.patientSled.drop();
    this.tourSled.drop();
    this.pointSleds.lead.drop();
    this.pointSleds.tomas.drop();
    this.heli.drop();
    this.heliWas.x = NaN;
    this.tomasYaw = 0;
  }
}
