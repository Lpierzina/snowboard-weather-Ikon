// The driver's navigation, worked out once and shared: the Operations Map, the minimap, the navigation card and
// the posted signs all read the same readout, so none of them can disagree about the road ahead or what is shut.
// Nothing here steers anything. It reads the shift and says where the road goes.

import type { Vec } from '../sim/geometry';
import { dist } from '../sim/geometry';
import type { ZoneId } from '../sim/resort';
import type { MissionState } from '../sim/types';
import type { NavReadout, NavTarget, RouteClosure } from '../sim/wayfinding';
import { driverNav, driverTarget, routeClosures } from '../sim/wayfinding';

/**
 * How much the game marks the way for a driver. `guided` draws the road ahead on the maps, rings the next
 * junction and lights the board to follow. `signs` leaves the driver the posted signs, the compass and the
 * distance to run, and marks nothing else.
 */
export type NavAid = 'guided' | 'signs';

const AID_KEY = 'powderhounds.navAid.v1';
let aid: NavAid | null = null;

export function navAid(): NavAid {
  if (aid) return aid;
  aid = 'guided';
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem(AID_KEY) === 'signs') aid = 'signs';
  } catch {
    // No storage here: the default stands for this session.
  }
  return aid;
}

export function setNavAid(next: NavAid): void {
  aid = next;
  try {
    if (typeof localStorage !== 'undefined') localStorage.setItem(AID_KEY, next);
  } catch {
    // Not persisted; still applies for this session.
  }
}

export function toggleNavAid(): NavAid {
  setNavAid(navAid() === 'guided' ? 'signs' : 'guided');
  return navAid();
}

/** What the navigation needs of the game: the shift, the mission's own closure rule, and the clock. */
export interface NavHost {
  sim: { state: MissionState; isRestricted?: (id: ZoneId) => boolean };
  now: number;
  /**
   * Where the mission is sending the snowcat, when the mission says. Left out, the target is read from the shift:
   * the Base Aid Station with a patient aboard, else the waypoint, else the pickup.
   */
  catTarget?: () => NavTarget | null;
}

export interface NavView {
  /** The player is at the snowcat's controls. */
  driving: boolean;
  /** The patient hasn't been handed over; the end of the road is the unloading bay. */
  evacuating: boolean;
  /** The readout, or null when the player is not driving or has no target. */
  nav: NavReadout | null;
  /** Every trail shut right now, driving or not: the boards show it either way. */
  closures: RouteClosure[];
  aid: NavAid;
  /** Where the snowcat is and which way it points. */
  cat: { pos: Vec; facing: Vec };
}

interface Cached {
  at: number;
  pos: Vec;
  key: string;
  view: NavView;
}

const cache = new WeakMap<object, Cached>();
/** Seconds a readout stands before it is worked out again, and the metres of travel that work it out sooner. */
const REFRESH = { seconds: 0.25, metres: 6 } as const;

function signature(s: MissionState, target: NavTarget | null): string {
  const zones = (Object.keys(s.zones) as ZoneId[]).map((id) => s.zones[id].status[0]).join('');
  const debris = s.debris.map((d) => `${d.zoneId}${d.coverage > 0.5 ? 1 : 0}`).join('');
  const facing = Math.round(Math.atan2(s.cat.facing.y, s.cat.facing.x) * 20);
  return `${s.player.mode}|${s.phase}|${s.patient?.carrier ?? '-'}|${zones}|${s.timberline?.status ?? '-'}|${debris}|${facing}|${target ? `${target.name}@${Math.round(target.pos.x)},${Math.round(target.pos.y)}` : '-'}|${navAid()}`;
}

/** The navigation as it stands. Cheap to ask every frame: it is worked out a few times a second at most. */
export function navView(host: NavHost): NavView {
  const sim = host.sim;
  const s = sim.state;
  const driving = s.player.mode === 'snowcat';
  const target = driving ? (host.catTarget ? host.catTarget() : driverTarget(s)) : null;
  const key = signature(s, target);
  const held = cache.get(s);
  if (held && held.key === key && host.now >= held.at && host.now - held.at < REFRESH.seconds && dist(held.pos, s.cat.pos) < REFRESH.metres) return held.view;
  const restricted = sim.isRestricted ? (id: ZoneId): boolean => !!sim.isRestricted?.(id) : undefined;
  const view: NavView = {
    driving,
    evacuating: s.patient?.carrier === 'snowcat' && s.facts.deliveredAt === null,
    nav: driving ? driverNav(s, restricted, target) : null,
    closures: routeClosures(s, restricted),
    aid: navAid(),
    cat: { pos: { ...s.cat.pos }, facing: { ...s.cat.facing } },
  };
  cache.set(s, { at: host.now, pos: { ...s.cat.pos }, key, view });
  return view;
}
