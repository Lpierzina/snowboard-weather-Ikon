// HELI-DROP: the rules that do not move. Who the four guests are, what each carries and what is wrong with it this
// morning, the departure checks, the weather over each mountain and the limits a flight is held to, which routes
// a group may be dropped for, and what the helicopter burns. Pure functions and data, so each rule is tested on
// its own and the simulation only asks.
//
// The flight limits are game numbers, not an operator's real minimums.

import type { Vec } from './geometry';
import type { RegionId } from './region';
import { stream } from './rng';
import { HELI_DROP_EXPERT_SEED, HELI_DROP_SEED, HELI_DROP_STORM_SEED, isCatDay, isMoxieDay, isPointDay, isRoadDay, isTitanDay, isTomasDay } from './scenario';
import type { RiderKind } from './types';
import type { LandingZone, LandingZoneId, WildRouteId } from './wild-mountain';
import { LANDING_ZONES, LANDING_ZONE_IDS, WILD_ROUTES, WILD_ROUTE_IDS, wildElevation } from './wild-mountain';

// --- the resort end --------------------------------------------------------------

/**
 * The resort helipad: east of the base area on flat, open snow, clear of every lift line, the snowcat roads,
 * the aid-station bay, the Patrol Hut's drone pad and the loading areas. A painted pad and a windsock; nothing
 * the resort's terrain or its landmarks are changed for.
 */
export const HELIPAD = {
  name: 'Resort Helipad',
  pos: { x: 2200, y: 4380 } as Vec,
  /** The nose points up the valley, so the cabin door is on the lodge side. */
  facing: { x: 0, y: -1 } as Vec,
  /** Where the group meets: off the rotor disc, on the door side. */
  muster: { x: 2110, y: 4405 } as Vec,
  /** Tomas runs base radio from here while the group is out. */
  radio: { x: 2080, y: 4440 } as Vec,
} as const;

// --- guests ----------------------------------------------------------------------

export type Ability = 'advanced' | 'expert';

/**
 * How one guest rides, beyond skis or a board: the shape of their turns, where they sit beside the Lead's track,
 * how quickly they set off, and what they will air and how well. Every number here goes into the same riding model
 * the Lead rides on and into the jump call in heli-freeride.ts; nothing is an animation.
 */
export interface RiderStyle {
  /** A few words for the roster. */
  label: string;
  /** How far either side of their own line they swing, and the length of one pair of turns, in world units. */
  weave: number;
  weaveLength: number;
  /** Their own line: this far beside the Lead's track, right of it positive. */
  lane: number;
  /** Seconds after the rider ahead goes before they go. */
  reaction: number;
  /** The tallest drop they land as a matter of course, in height units. */
  maxDrop: number;
  /** 0..1: their appetite for air. */
  confidence: number;
  /** 0..1: how well they bring their skis or board to the landing's slope in the air. */
  airControl: number;
  /** 0..1: how alike one landing is to the next. */
  consistency: number;
  /** 0..1: how tightly they hold a line through tight ground. */
  precision: number;
  /** 0..1: how much of their pace they keep in deep snow. */
  powder: number;
  /** Seconds of hard riding before they tire. */
  stamina: number;
}

export interface HeliGuestDef {
  id: number;
  name: string;
  kind: RiderKind;
  ability: Ability;
  outfit: number;
  /** Drawn as one of the crew instead of in a guest's outfit: Tomas, riding with the Lead on his day off. */
  look?: 'tomas';
  /** One line the roster shows. */
  note: string;
  /** Share of a steady cruise this guest rides at when the pace is open. */
  pace: number;
  style: RiderStyle;
  /** What each carries this morning, before anybody looks. */
  kit: {
    transceiverBattery: number;
    transceiverMode: 'send' | 'search' | 'off';
    helmetFastened: boolean;
    radioChannel: number;
  };
  /** Where they come from: the lodge door, a car, the rental shop. */
  arrives: Vec;
  /** Seconds after the start they set off for the pad. */
  arrivesAfter: number;
}

/** The channel the trip runs on. */
export const TRIP_CHANNEL = 2;
/** A transceiver below this has too little battery for a day in the backcountry. */
export const MIN_BATTERY = 40;

const LODGE_DOOR: Vec = { x: 1530, y: 4470 };

/** Four guests, always four, each different. Skiers and snowboarders, advanced and expert. */
/** The four riders' own ways down. Distinct on purpose: no two share a turn shape, a lane, a timing or a limit. */
export const RIDER_STYLES: readonly RiderStyle[] = [
  { label: 'Long, surfy arcs; reads the landing early', weave: 30, weaveLength: 150, lane: 22, reaction: 0.9, maxDrop: 7, confidence: 0.72, airControl: 0.88, consistency: 0.9, precision: 0.82, powder: 1, stamina: 900 },
  { label: 'Fast, short swings; first to the lip', weave: 16, weaveLength: 70, lane: -16, reaction: 0.35, maxDrop: 8, confidence: 0.95, airControl: 0.72, consistency: 0.7, precision: 0.6, powder: 0.86, stamina: 620 },
  { label: 'Tight, exact turns; steady on steeps', weave: 12, weaveLength: 58, lane: 6, reaction: 1.4, maxDrop: 6, confidence: 0.6, airControl: 0.82, consistency: 0.95, precision: 0.95, powder: 0.9, stamina: 820 },
  { label: 'Big slashes; slow on flats, strong in deep snow', weave: 38, weaveLength: 190, lane: -28, reaction: 2.1, maxDrop: 7.5, confidence: 0.8, airControl: 0.76, consistency: 0.8, precision: 0.7, powder: 0.98, stamina: 980 },
];

/** Tomas on his day off: the surest skier on the patrol, and the fastest. */
export const TOMAS_STYLE: RiderStyle = {
  label: 'Fast, sure, airs everything', weave: 18, weaveLength: 110, lane: 0, reaction: 0.2, maxDrop: 9, confidence: 1, airControl: 0.95,
  consistency: 0.95, precision: 0.95, powder: 1, stamina: 100000,
};

/** On a Keep Up with Tomas day the only other rider is Tomas: kit checked by himself, already at the pad. */
function tomasRider(rescue = false): HeliGuestDef {
  return {
    id: 0, name: 'Tomas', kind: 'ski', ability: 'expert', outfit: 0, look: 'tomas',
    note: rescue ? 'Patrol. Shovel, rescue sled, and a strong back.' : 'Patrol, day off. Skis fast and airs everything. Keep up.', pace: 1, style: TOMAS_STYLE,
    kit: { transceiverBattery: 96, transceiverMode: 'send', helmetFastened: true, radioChannel: TRIP_CHANNEL },
    arrives: { x: HELIPAD.muster.x + 24, y: HELIPAD.muster.y + 8 }, arrivesAfter: 0,
  };
}

export function heliGuests(seed: string): HeliGuestDef[] {
  const key = seed.trim().toUpperCase();
  // Tomas rides with the Lead and Moxie on a rescue as he does on his day off: crew, his own kit seen to.
  // On Titan Mountain too: his day off again, and the Lead's and Moxie's.
  if (isTomasDay(key) || isTitanDay(key) || isPointDay(key) || isCatDay(key)) return [tomasRider(isPointDay(key) || isCatDay(key))];
  // Moxie's day off: the Lead and Moxie, and nobody to look after.
  // The valley road run is the Lead and Moxie on one sled.
  if (isMoxieDay(key) || isRoadDay(key)) return [];
  // The canonical heli day and the expert day fly four expert riders. The storm day and drawn seeds keep two strong
  // advanced riders, so the route board's ability limits still have something to say.
  const expert = key === HELI_DROP_EXPERT_SEED || key === HELI_DROP_SEED;
  const base: HeliGuestDef[] = [
    {
      id: 0, name: 'Priya Raman', kind: 'board', ability: 'expert', outfit: 2,
      note: 'Expert snowboarder. Calm, reads terrain well.', pace: 0.86, style: RIDER_STYLES[0],
      kit: { transceiverBattery: 88, transceiverMode: 'search', helmetFastened: true, radioChannel: TRIP_CHANNEL },
      arrives: LODGE_DOOR, arrivesAfter: 2,
    },
    {
      id: 1, name: 'Jonas Weller', kind: 'ski', ability: expert ? 'expert' : 'advanced', outfit: 5,
      note: expert ? 'Expert skier. Fast and keen to push.' : 'Advanced skier. Fast, keen to push ahead of the group.', pace: 1, style: RIDER_STYLES[1],
      kit: { transceiverBattery: 74, transceiverMode: 'send', helmetFastened: true, radioChannel: 4 },
      arrives: { x: 2560, y: 4520 }, arrivesAfter: 5,
    },
    {
      id: 2, name: 'Mei Okafor', kind: 'ski', ability: 'expert', outfit: 7,
      note: 'Expert skier. Steady in steep terrain.', pace: 0.9, style: RIDER_STYLES[2],
      kit: { transceiverBattery: 92, transceiverMode: 'send', helmetFastened: false, radioChannel: TRIP_CHANNEL },
      arrives: LODGE_DOOR, arrivesAfter: 9,
    },
    {
      id: 3, name: 'Dale Hutchins', kind: 'board', ability: expert ? 'expert' : 'advanced', outfit: 1,
      note: expert ? 'Expert snowboarder. Strong, slower on flats.' : 'Advanced snowboarder. Strong, slower on flats and traverses.', pace: 0.8, style: RIDER_STYLES[3],
      kit: { transceiverBattery: key === HELI_DROP_EXPERT_SEED ? 66 : 18, transceiverMode: 'send', helmetFastened: true, radioChannel: TRIP_CHANNEL },
      arrives: { x: 1700, y: 4600 }, arrivesAfter: 13,
    },
  ];
  // Any other heli seed keeps the same four people and draws what is wrong with their kit.
  if (key !== HELI_DROP_SEED && key !== HELI_DROP_EXPERT_SEED && key !== HELI_DROP_STORM_SEED) {
    const rng = stream(key, 'heli-kit');
    for (const g of base) {
      g.kit.transceiverBattery = rng.chance(0.25) ? rng.int(10, 35) : rng.int(55, 99);
      g.kit.transceiverMode = rng.chance(0.2) ? 'search' : 'send';
      g.kit.helmetFastened = !rng.chance(0.2);
      g.kit.radioChannel = rng.chance(0.25) ? rng.pick([1, 3, 4, 5]) : TRIP_CHANNEL;
    }
  }
  return base;
}

// --- departure checks --------------------------------------------------------------

export type GearCheck = 'transceiver' | 'helmet' | 'radio';
export const GEAR_CHECKS: readonly GearCheck[] = ['transceiver', 'helmet', 'radio'];
export type CheckStatus = 'unchecked' | 'fault' | 'ready';

/**
 * One guest's departure state. The transceiver check is about the avalanche transceiver alone: battery and
 * transmit mode. GPS tracking is the operator's flight-following of the helicopter and its passengers, it is a
 * separate line, and nothing a transceiver check does turns it on or counts it as done.
 */
export interface GuestChecks {
  present: boolean;
  transceiver: CheckStatus;
  helmet: CheckStatus;
  radio: CheckStatus;
  /** What the last look found, for the panel. */
  findings: Partial<Record<GearCheck, string>>;
  gps: 'off' | 'tracking';
  /** The kit as it is now: a fix changes it. */
  kit: HeliGuestDef['kit'];
}

export function newGuestChecks(def: HeliGuestDef): GuestChecks {
  return { present: false, transceiver: 'unchecked', helmet: 'unchecked', radio: 'unchecked', findings: {}, gps: 'off', kit: { ...def.kit } };
}

/** Look at one piece of a guest's kit. Ready if it is right; a fault with what is wrong if it is not. */
export function inspect(checks: GuestChecks, item: GearCheck): { status: 'ready' | 'fault'; finding: string } {
  const kit = checks.kit;
  if (item === 'transceiver') {
    if (kit.transceiverBattery < MIN_BATTERY) return { status: 'fault', finding: `Battery at ${kit.transceiverBattery}%: below ${MIN_BATTERY}% for the day` };
    if (kit.transceiverMode !== 'send') return { status: 'fault', finding: `Set to ${kit.transceiverMode.toUpperCase()}, not SEND` };
    return { status: 'ready', finding: `Transmitting · battery ${kit.transceiverBattery}% · group check passed` };
  }
  if (item === 'helmet') return kit.helmetFastened ? { status: 'ready', finding: 'On and fastened' } : { status: 'fault', finding: 'Chin strap undone' };
  return kit.radioChannel === TRIP_CHANNEL ? { status: 'ready', finding: `On channel ${TRIP_CHANNEL} · radio check heard` } : { status: 'fault', finding: `On channel ${kit.radioChannel}, trip is on ${TRIP_CHANNEL}` };
}

/** Put a fault right: fresh batteries and SEND, the strap done up, the radio on the trip channel. */
export function fix(checks: GuestChecks, item: GearCheck): string {
  const kit = checks.kit;
  if (item === 'transceiver') {
    const was: string[] = [];
    if (kit.transceiverBattery < MIN_BATTERY) {
      kit.transceiverBattery = 100;
      was.push('fresh batteries from the kit');
    }
    if (kit.transceiverMode !== 'send') {
      kit.transceiverMode = 'send';
      was.push('switched to SEND');
    }
    return was.join(', ') || 'nothing to fix';
  }
  if (item === 'helmet') {
    kit.helmetFastened = true;
    return 'chin strap fastened';
  }
  kit.radioChannel = TRIP_CHANNEL;
  return `retuned to channel ${TRIP_CHANNEL}`;
}

export interface DepartureChecklist {
  guests: GuestChecks[];
  moxieReady: boolean;
  briefing: boolean;
  /** Everyone and Moxie aboard, seat belts and her harness done. */
  boarded: boolean;
}

/** The first thing still standing between the group and the helicopter, or null when it can lift. */
export function departureBlock(list: DepartureChecklist, names: readonly string[]): string | null {
  const absent = list.guests.filter((g) => !g.present).length;
  if (absent > 0) return `Meet the group: ${4 - absent} of 4 here`;
  for (const item of GEAR_CHECKS) {
    const i = list.guests.findIndex((g) => g[item] !== 'ready');
    if (i >= 0) return `${names[i]}: ${item} check ${list.guests[i][item] === 'fault' ? 'needs fixing' : 'not done'}`;
  }
  if (!list.moxieReady) return 'Get Moxie ready: harness and cabin lead';
  if (!list.briefing) return 'Take the pilot’s safety briefing';
  if (!list.boarded) return 'Board the helicopter';
  return null;
}

// --- explanations ---------------------------------------------------------------

export type ExplanationId = 'meet' | 'transceiver' | 'helmet' | 'radio' | 'gps' | 'moxie' | 'briefing' | 'boarding' | 'routes' | 'regroup';

/**
 * What a check is for, the first time it comes up. Once read, it is learned and later trips skip it; it can be
 * skipped the first time too. Skipping an explanation never skips the check: the game still asks for it.
 */
export const EXPLANATIONS: Record<ExplanationId, { title: string; text: string }> = {
  meet: { title: 'Meet your group', text: 'Four guests are booked. Count them in at the pad: nobody flies who has not been seen by the Lead.' },
  transceiver: { title: 'Transceiver check', text: 'Each guest’s avalanche transceiver must transmit (SEND) on a healthy battery. You walk past each one with yours on search to hear it. This is the beacon a rescuer finds a buried guest with.' },
  helmet: { title: 'Helmet', text: 'On and fastened before anyone goes near the rotor disc.' },
  radio: { title: 'Radio check', text: 'Every guest on the trip channel. A radio on another channel cannot hear a hold or a regroup call.' },
  gps: { title: 'Flight following', text: 'GPS tracking is the operator following the helicopter and its passengers from base. It starts when the aircraft lifts. It is not an avalanche transceiver and does not replace one.' },
  moxie: { title: 'Moxie', text: 'Moxie flies in her harness, clipped to the cabin floor ring beside the Lead. She is never loose in the cabin and never near the tail rotor.' },
  briefing: { title: 'Pilot briefing', text: 'Approach from the front, in the pilot’s view. Never uphill of the rotor, never past the tail. Skis and boards carried flat, low, and handed to the pilot for the basket.' },
  boarding: { title: 'Boarding', text: 'Guests first, one at a time, then Moxie, then the Lead. The pilot will not lift until every belt and Moxie’s clip is done.' },
  routes: { title: 'Choosing a route', text: 'The pilot will drop you on Summit Landing. Each route says what it asks of the group. A route is only offered when the whole group is up to it, the weather lets the aircraft in and out, and for the couloir, when it has been seen from the air and authorised.' },
  regroup: { title: 'Regroup points', text: 'Every route stops at natural regroup points. The Lead counts everyone in before the next pitch. The AI Lead stops at each one and at every decision.' },
};

// --- weather ---------------------------------------------------------------------

/** The flight limits. Fictional numbers for the game, not real operating minimums. */
export const HELI_LIMITS = {
  /** Sustained wind at a landing zone above this holds a landing or a lift. */
  windKmh: 55,
  /** Visibility below this holds any flight. */
  visibility: 0.45,
  /** Cloud base must clear a landing zone by this much. */
  ceilingMargin: 150,
  /** The couloir is only authorised in better than flying weather. */
  couloirVisibility: 0.7,
  couloirWindKmh: 40,
} as const;

export interface HeliSky {
  label: string;
  windKmh: number;
  /** 0..1, 1 is clear. */
  visibility: number;
  /** Cloud base, in the same height units as the terrain. */
  ceiling: number;
  snowRate: number;
  cloudCover: number;
}

type SkyKey = { at: number } & HeliSky;

/** The weather each seed brings, minute by minute of the trip. Deterministic: the same seed is the same day. */
function profile(seed: string, region: RegionId): SkyKey[] {
  const key = seed.trim().toUpperCase();
  const resort = region === 'resort';
  if (key === HELI_DROP_STORM_SEED) {
    // A front clearing off the peak: everything held at first, the resort clears before the mountain does.
    return resort
      ? [
          { at: 0, label: 'Low cloud, clearing', windKmh: 38, visibility: 0.4, ceiling: 2600, snowRate: 0.35, cloudCover: 0.95 },
          { at: 40, label: 'Clearing', windKmh: 26, visibility: 0.8, ceiling: 4200, snowRate: 0.05, cloudCover: 0.6 },
          { at: 3600, label: 'Clear and cold', windKmh: 16, visibility: 0.95, ceiling: 6000, snowRate: 0, cloudCover: 0.2 },
        ]
      : [
          { at: 0, label: 'Storm on the peak', windKmh: 72, visibility: 0.3, ceiling: 3000, snowRate: 0.8, cloudCover: 1 },
          { at: 150, label: 'Storm on the peak', windKmh: 64, visibility: 0.36, ceiling: 3400, snowRate: 0.6, cloudCover: 1 },
          { at: 260, label: 'Wind easing', windKmh: 44, visibility: 0.62, ceiling: 4800, snowRate: 0.25, cloudCover: 0.8 },
          { at: 360, label: 'Clearing behind the front', windKmh: 32, visibility: 0.84, ceiling: 5800, snowRate: 0.05, cloudCover: 0.5 },
          { at: 3600, label: 'Clear, light wind', windKmh: 24, visibility: 0.92, ceiling: 6200, snowRate: 0, cloudCover: 0.25 },
        ];
  }
  const rng = stream(key, `heli-sky-${region}`);
  const calm = key === HELI_DROP_EXPERT_SEED || isTomasDay(key) || isMoxieDay(key) || isTitanDay(key) ? 0.7 : 1;
  const w0 = (resort ? 10 : 18) * calm + rng.range(-2, 2);
  return [
    { at: 0, label: 'Clear and cold', windKmh: w0, visibility: 0.96, ceiling: 6400, snowRate: 0, cloudCover: 0.15 },
    { at: 900, label: 'High cloud', windKmh: w0 + 8 * calm, visibility: 0.9, ceiling: 6000, snowRate: 0, cloudCover: 0.45 },
    { at: 2100, label: 'Afternoon wind', windKmh: w0 + 24 * calm, visibility: 0.84, ceiling: 5600, snowRate: 0.05, cloudCover: 0.6 },
    { at: 3600, label: 'Wind building', windKmh: w0 + 34 * calm, visibility: 0.78, ceiling: 5200, snowRate: 0.1, cloudCover: 0.7 },
  ];
}

/** The sky over a mountain `t` seconds into the trip. */
export function heliSky(seed: string, region: RegionId, t: number): HeliSky {
  const p = profile(seed, region);
  if (t <= p[0].at) return strip(p[0]);
  for (let i = 0; i < p.length - 1; i++) {
    if (t <= p[i + 1].at) {
      const k = (t - p[i].at) / (p[i + 1].at - p[i].at);
      const a = p[i];
      const b = p[i + 1];
      const mix = (x: number, y: number): number => x + (y - x) * k;
      return { label: k < 0.5 ? a.label : b.label, windKmh: mix(a.windKmh, b.windKmh), visibility: mix(a.visibility, b.visibility), ceiling: mix(a.ceiling, b.ceiling), snowRate: mix(a.snowRate, b.snowRate), cloudCover: mix(a.cloudCover, b.cloudCover) };
    }
  }
  return strip(p[p.length - 1]);
}

function strip(k: SkyKey): HeliSky {
  return { label: k.label, windKmh: k.windKmh, visibility: k.visibility, ceiling: k.ceiling, snowRate: k.snowRate, cloudCover: k.cloudCover };
}

/** The wind a landing zone feels: the ridge wind on the summit, a share of it lower down. */
export function lzWind(sky: HeliSky, lz: LandingZone): number {
  return sky.windKmh * (0.5 + 0.7 * lz.exposure);
}

/** Why the aircraft cannot land at or lift from a landing zone now, or null. */
export function lzHold(sky: HeliSky, lz: LandingZone): string | null {
  if (sky.visibility < HELI_LIMITS.visibility) return `visibility too low at ${lz.name}`;
  const base = wildElevation(lz.pos.x, lz.pos.y);
  if (sky.ceiling < base + HELI_LIMITS.ceilingMargin) return `cloud is down on ${lz.name}`;
  const wind = lzWind(sky, lz);
  if (wind > HELI_LIMITS.windKmh) return `wind ${Math.round(wind)} km/h at ${lz.name}, limit ${HELI_LIMITS.windKmh}`;
  return null;
}

/** Why the aircraft cannot fly between the two mountains now, or null. */
export function transitHold(resort: HeliSky, wild: HeliSky): string | null {
  if (resort.visibility < HELI_LIMITS.visibility) return 'visibility too low at the resort';
  if (wild.visibility < HELI_LIMITS.visibility) return 'visibility too low over the Wild Mountain';
  if (resort.windKmh > HELI_LIMITS.windKmh) return 'too much wind at the resort';
  return null;
}

/** The lowest, most sheltered landing zone: where an extraction can always end up if the weather allows any landing. */
export const LAST_RESORT_LZ: LandingZoneId = 'valley-lz';

// --- conditions and routes -----------------------------------------------------------

/** What the seed decided about the snow on the mountain. Seen from the air only on a recon pass. */
export interface WildConditions {
  /** A wind slab under the Glacier Bowl rim, released by a group crowding into it. */
  rimLoaded: boolean;
  /** A wind crust on the spine's crest that catches an edge at speed. */
  spineCrust: boolean;
  /** Deep, unconsolidated snow round the trunks in the glades: tree wells. */
  deepWells: boolean;
  /** The couloir has no fresh sluff or slab in it. */
  fangStable: boolean;
}

export function wildConditions(seed: string): WildConditions {
  const key = seed.trim().toUpperCase();
  if (key === HELI_DROP_SEED) return { rimLoaded: true, spineCrust: true, deepWells: true, fangStable: true };
  if (key === HELI_DROP_EXPERT_SEED) return { rimLoaded: false, spineCrust: true, deepWells: true, fangStable: true };
  if (key === HELI_DROP_STORM_SEED) return { rimLoaded: true, spineCrust: true, deepWells: true, fangStable: false };
  // Tomas's day off: settled snow everywhere he goes, the couloir included.
  if (isTomasDay(key) || isMoxieDay(key) || isTitanDay(key)) return { rimLoaded: false, spineCrust: false, deepWells: false, fangStable: true };
  const rng = stream(key, 'wild-conditions');
  return { rimLoaded: rng.chance(0.5), spineCrust: rng.chance(0.6), deepWells: rng.chance(0.8), fangStable: rng.chance(0.55) };
}

export interface Recon {
  flown: boolean;
  fang: 'unseen' | 'stable' | 'unstable';
  spine: 'unseen' | 'crust' | 'firm';
  rim: 'unseen' | 'loaded' | 'settled';
}

export function seenFromAir(c: WildConditions): Recon {
  return { flown: true, fang: c.fangStable ? 'stable' : 'unstable', spine: c.spineCrust ? 'crust' : 'firm', rim: c.rimLoaded ? 'loaded' : 'settled' };
}

export interface RouteOption {
  id: WildRouteId;
  name: string;
  rating: string;
  summary: string;
  hazards: readonly string[];
  available: boolean;
  /** Every reason it is not, in the order they matter. Empty when it is. */
  reasons: string[];
  /** What is known about it from the air, if anything. */
  seen: string | null;
}

/** Which routes the group may be dropped for, and why not the others. Nothing here is decided by chance. */
export function routeOptions(guests: readonly { name: string; ability: Ability; aboard: boolean }[], recon: Recon, sky: HeliSky, authorised: boolean): RouteOption[] {
  const group = guests.filter((g) => g.aboard);
  const summitHold = lzHold(sky, LANDING_ZONES['summit-lz']);
  return WILD_ROUTE_IDS.map((id) => {
    const r = WILD_ROUTES[id];
    const reasons: string[] = [];
    if (summitHold) reasons.push(`No drop: ${summitHold}`);
    if (r.minAbility === 'expert') {
      const short = group.filter((g) => g.ability !== 'expert').map((g) => g.name.split(' ')[0]);
      if (short.length) reasons.push(`${short.join(' and ')} ${short.length === 1 ? 'is' : 'are'} not an expert rider`);
    }
    let seen: string | null = null;
    if (id === 'black-fang') {
      if (!recon.flown || recon.fang === 'unseen') reasons.push('Not seen from the air: fly the recon pass first');
      else if (recon.fang === 'unstable') reasons.push('Fresh sluff and slab in the couloir from the air');
      if (sky.visibility < HELI_LIMITS.couloirVisibility) reasons.push('Visibility is below the couloir minimum');
      if (lzWind(sky, LANDING_ZONES['summit-lz']) > HELI_LIMITS.couloirWindKmh) reasons.push('Too windy on top for the couloir');
      if (!reasons.length && !authorised) reasons.push('Needs authorisation from base');
      seen = recon.fang === 'unseen' ? null : recon.fang === 'stable' ? 'Clean from the air' : 'Sluff and slab seen';
    }
    if (id === 'eagle-spine' && recon.spine !== 'unseen') seen = recon.spine === 'crust' ? 'Wind crust on the crest' : 'Firm, carvable';
    if (id === 'glacier-bowl' && recon.rim !== 'unseen') seen = recon.rim === 'loaded' ? 'Wind slab under the rim' : 'Rim settled';
    return { id, name: r.name, rating: r.rating, summary: r.summary, hazards: r.hazards, available: reasons.length === 0, reasons, seen };
  });
}

/** Whether base can authorise the couloir now: everything but the authorisation itself is in place. */
export function canAuthoriseCouloir(guests: readonly { name: string; ability: Ability; aboard: boolean }[], recon: Recon, sky: HeliSky): boolean {
  const fang = routeOptions(guests, recon, sky, true).find((o) => o.id === 'black-fang') as RouteOption;
  return fang.available;
}

// --- fuel and the clock ----------------------------------------------------------------

/** Minutes of flying in the tank, burned by every second the rotor turns. Game numbers. */
export const FUEL = {
  capacity: 150,
  /** Minutes burned per game second at flight power, and on the ground with the rotor turning. */
  flyPerSecond: 0.32,
  idlePerSecond: 0.06,
  /** What has to be left when the aircraft is back on the resort pad. */
  reserve: 20,
  /** What a second drop costs from the valley: up, down, back to the valley. Checked against what is left. */
  bonusCost: 34,
  /** What the flight home costs from the valley. */
  homeCost: 22,
} as const;

/** Game seconds of the trip to clock hours: the trip starts at 9:00 and a descent takes most of the day. */
export const TRIP_CLOCK = { start: 9, hoursPerSecond: 1 / 180, lastDrop: 15 } as const;

export function tripHour(t: number): number {
  return TRIP_CLOCK.start + t * TRIP_CLOCK.hoursPerSecond;
}

/** Why a second drop cannot be offered, or null. At most one is ever flown. */
export function bonusBlock(input: { drops: number; fuel: number; hour: number; sky: HeliSky; openIncident: boolean; groupSize: number; maxDrops?: number }): string | null {
  const most = input.maxDrops ?? 2;
  if (input.drops >= most) return most === 2 ? 'One more drop has already been flown' : `That was the last of ${most} laps`;
  if (input.openIncident) return 'An incident is still open';
  if (input.groupSize === 0) return 'Nobody left to ride';
  if (input.hour >= TRIP_CLOCK.lastDrop) return 'Too late in the day for another drop';
  if (input.fuel - FUEL.bonusCost - FUEL.homeCost < FUEL.reserve) return 'Not enough fuel for another drop and the flight home';
  const hold = lzHold(input.sky, LANDING_ZONES['summit-lz']);
  if (hold) return `Weather: ${hold}`;
  return null;
}

/** Every landing zone the aircraft may use now, with the reason for the others. */
export function landingZoneStatus(sky: HeliSky): Record<LandingZoneId, string | null> {
  const out = {} as Record<LandingZoneId, string | null>;
  for (const id of LANDING_ZONE_IDS) out[id] = lzHold(sky, LANDING_ZONES[id]);
  return out;
}
