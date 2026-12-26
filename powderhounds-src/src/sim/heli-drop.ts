// HELI-DROP — THE WILD MOUNTAIN.
//
// One trip, start to finish: four guests met and checked at the resort helipad, Moxie harnessed, the pilot's
// briefing, the flight out, a route chosen over the summit, the drop, a guided descent of a mountain twice the
// resort's vertical, the valley pickup, at most one more drop, and the flight home.
//
// Nothing here is a second engine. The Lead and the guests ride on `stepRide`, Moxie is MissionSim's Moxie with her
// own brain and controls, a buried guest is found by her scent work and the Echo Probe and dug out, stabilised
// and towed on the rescue sled exactly as on a patrol shift. What is new is the trip around them: the helicopter
// and its flights, the checks, the routes, the group's order on a mountain with no lifts, and the rules for when
// the aircraft may fly. The Wild Mountain is entered as a region, so every terrain query answers for it while the
// party is there; the resort is never touched.

import { add, clamp, closestPointOnPolyline, dist, length, lerp, normalize, pointAlong, polylineLength, rotate, scale, sub } from './geometry';
import type { Vec } from './geometry';
import type { DepartureChecklist, ExplanationId, GearCheck, GuestChecks, HeliGuestDef, HeliSky, Recon, RouteOption, WildConditions } from './heli-drop-plan';
import {
  EXPLANATIONS,
  FUEL,
  GEAR_CHECKS,
  HELIPAD,
  HELI_LIMITS,
  LAST_RESORT_LZ,
  bonusBlock,
  canAuthoriseCouloir,
  departureBlock,
  fix,
  heliGuests,
  heliSky,
  inspect,
  landingZoneStatus,
  lzHold,
  newGuestChecks,
  routeOptions,
  seenFromAir,
  transitHold,
  tripHour,
  wildConditions,
} from './heli-drop-plan';
import { MissionSim, TUNING, type LeadRideStyle } from './mission';
import { CAT_ROAD, CAT_ROAD_LINE, catRoadGap } from './cat-road';
import {
  CAT_FOOT_PAD, CAT_NIGHT, catCold, catNightResult, cutRounds, nextSawMark, offTheTrunk, overTheTrunk, SAW_FOOT, settleRounds, plantCliffBands, inCatHull, outOfCatHull, sawStand, catNightWorld, catRoadDown, catStorm, driftAt, newCatNight, newCatScene, plantRidgeWindfall, sawMarkNear, stepCatNight,
  windfallFrame, windfallNear, type CatNightState, type CatSaw, type CatNote, type CatScene, type CatWindfall,
} from './snowcat-night';
import { haltSnowcat, newSnowcatMotion, recoverSnowcatMotion, snowcatHeading, type SnowcatDriveEvent, type SnowcatWorld } from './snowcat-drive';
import { plantVictims, slideSiteAt } from './point-rescue';
import { OBSTACLE, allObstacles, clearAt, moveThrough, nearestClear, nearestObstacle, obstaclesIn } from './obstacles';
import type { RegionId, RegionTerrain } from './region';
import { activeTerrain, enterRegion, withRegion } from './region';
import { elevation, smoothstep } from './relief';
import type { RideResult, RideState } from './riding';
import { RIDE, RIDE_RULES, carveLine, haltRide, headingVec, newRide, stepRide } from './riding';
import { terrainHeight } from './terrain-height';
import { canopyTop } from './canopy';
import { CRAFT } from './craft';
import { walkable } from './resort';
import { MOXIE } from './search';
import { CLIFF_GUARD, canCutOff, driftLine, lineOverCliff } from './cliff-guard';
import { EVAC } from './evacuation';
import { HELI_DROP_TRANSITIONS, OK, no } from './types';
import type { AbilityId, AbilityStatus, Interaction, PatientState, Phase, Result, RiderKind } from './types';
import type { ZoneId } from './resort';
import { kmh, metresText, toMetres } from './units';
import type { LandingZoneId, WildRoute, WildRouteId, WildStop } from './wild-mountain';
import { FANG, GHOST_GLADES, LANDING_ZONES, LANDING_ZONE_IDS, WILD_ROUTES, WILD_TERRAIN, inCouloir, spineX, wildForest, wildWhere } from './wild-mountain';
import { cliffMargin, cliffRelief, cliffsHere, cliffWarnBand, crossedHuck, huckBypass, lethalCliffAt, readCliff, wentOver, type LethalCliff } from './wild-hazards';
import { CLEAN_IMPACT, EXPERT, bypassPoint, forecastFlight, hopKick, hopNow, isDrop, judgeJump, newLeadership, scoreLeadership, type JumpRecord, type Leadership, type LeadershipScore } from './heli-freeride';
import { crossedFeature, featureAhead, featureById, featureCoordinates, jumpKey, type NaturalFeature } from './natural-features';
import { type DogMove, diveClear, leapClear, moveHeight, moveSpeedCap, startDive, startLeap, stepMove } from './dog-moves';
import { TRICKS, TRICK_SET, canStartTrick, pickTrick, scoreTrick, startTrick, type TrickId, type TrickState } from './tricks';
import { stream } from './rng';
import { REPLAY_RULES, heroDue, heroRoll, heroWorthy, replayLength, tumbleRoll, type LeadTumble, type ReplayCue } from './replay-rules';
import { AVOID, logAcross, terrainAt, wayAround } from './obstacles';
import { AIR_GRAVITY, HOP_SPEED, MOGUL_POP, POP_SPEED, groundAt, groundGrade, launchKick } from './ride-air';
import { isCatDay, isMoxieDay, isNightDay, isPointDay, isRoadDay, isTitanDay, isTomasDay } from './scenario';
import { CARS, CAR_SOUNDS, NIGHT_PARKED, NIGHT_RUN, NIGHT_SCENES, carsLine, namesOf, newCarsState, nightCatPath, nightWeather, peopleIn, peopleOut } from './night-road';
import { RIVER_COURSE, VALLEY_COURSE, courseOf, isRoadRegion, type RoadCourse } from './road-course';
import { RIVER_LENGTH, RIVER_ROAD, RIVER_TERRAIN, inRiver, riverSpot, riverWalkable } from './river-road';
import { ROAD_RUN, catAt, catPath, newRoadState, newScene, newWellsState, roadWeather, wellsLine, type RoadSceneId, type RoadState } from './road-run';

import { newSnowmobile, seatSnowmobile, stepSnowmobile, type SnowmobileEvent, type SnowmobileInput, type SnowmobileMode, type SnowmobileWorld } from './snowmobile';
import { sledAssist } from './snowmobile-assist';
import type { DogInput } from './control';
import {
  POINT, TELL_WORDS, bonusLine, compassWords, friendHints, inHand, markFound, markSeen, newPointState, nextForLift, pointClock, pointResult, pointer, radioHint, scentOf as victimScent, senseWords, stepRescuers, stepSignals, stillUnder,
  stormAt, stormWords, sweepPath, takeAboard,
  type PointEvent, type PointResult, type PointState, type PointWorld, type Rescuer, type Victim,
} from './point-rescue';
import {
  HUNT, SQUIRRELS, callOff, comeDown, huntClock, huntResult, plantSquirrels, scentOf, sendUpTree, scentWords, squirrelForLead, squirrelInSight, stepSquirrels, treedCount, watchSquirrels,
  type HuntResult, type HuntTree, type HuntWorld, type Scent, type Squirrel,
} from './squirrels';
import {
  TOMAS, TOMAS_CHEERS, TOMAS_HUNT, alongLine, footRing, atCopter, gapText, jumpSpeed, lineLength, newTomasRun, recordProgress, secondsBehind, tomasLineFor, tomasRoute, tomasVerdict,
  type TomasLine, type TomasResult, type TomasRun,
} from './heli-tomas';
import { pointInPolygon } from './geometry';
import { TITAN_APRES, TITAN_CAT, TITAN_FINISH, TITAN_LINES, TITAN_PADS, TITAN_ROAD, TITAN_TERRAIN, inCreekWater, creekAt, titanLineFrom, titanLinesFrom, titanRoadAt, titanRoadPoint, titanTreeline, titanWellAt, type TitanLine, type TitanPadId } from './titan-mountain';
import { TITAN_CLIFFS } from './titan-hazards';
import {
  TITAN_BOARD, TITAN_DAY, TITAN_DOORWAY, TITAN_DROP_PADS, newTitanCat, newTitanDay, plowStep, plowedShare, sceneLines, titanBoarding, titanCatAim, titanCatCap, titanNext, titanPadHold, titanPadsFor, titanRun, titanRunDone,
  titanDoorOut, titanDoorStep, titanQueueStep, titanScene, titanSky, type TitanDayState, type TitanRunResult, type TitanScene, type TitanStuck,
} from './titan-day';
import { stepSnowcatDrive, snowcatAssist, SNOWCAT_DRIVE } from './snowcat-drive';

// --- tuning -------------------------------------------------------------------------

export const HELI = {
  /** Cruise and approach speed, world units a second: about 190 and 90 km/h on the speedometer's scale. */
  cruise: 260,
  approach: 120,
  /** How fast it gains and sheds speed. */
  accel: 70,
  /** The share of that it brakes at, coming in to a given speed: short of all it has, so it holds to the curve. */
  brake: 0.8,
  /** Height above the ground it flies at, and climbs and settles at. */
  cruiseAgl: 220,
  hoverAgl: 60,
  climbRate: 55,
  /** Seconds to bring the rotor up to flight speed, and down again. */
  spool: 3.5,
  spindown: 4,
  /** Game seconds the cross-country leg between the two mountains takes. */
  transit: 24,
  /**
   * Seconds of it spent between the two pictures: the view cuts to the mountain ahead after this, and the rest of the
   * crossing is flown in over it, the camera with the aircraft.
   */
  cut: 1.2,
  /** People and Moxie move to and from the door at this pace, on foot. */
  walk: 26,
  /** How close the Lead has to be to a guest, Moxie or the aircraft to act there. */
  reach: 55,
  aircraftReach: 80,
  /** How near the Lead's own riding leaves them to the aircraft at the valley pickup: enough to board from while Moxie is played. */
  pickupReach: 150,
  /** Moxie's speed coming in to a waiting aircraft from a long way off, units a second: her flat-out run. */
  moxieCalled: 320,
  /** Seconds between one passenger and the next at the door. */
  doorEvery: 0.9,
  /**
   * Over the timber it flies clear of the trees, the giants too (sim/canopy.ts): its skids `clear` over the highest
   * tree top within `reach` of its middle, which is as far as its rotor and its tail reach and the widest crown
   * besides. It looks `ahead` seconds along its way, at least `look` units, and climbs for what is coming; if that is
   * not enough it holds where it is until it is clear. It climbs gently off the snow and faster the higher it is,
   * `lift` of its height a second more, up to `climb`; it comes down only over a pad, which is a clearing, again the
   * faster the higher it is: `settle` of its height a second, up to `descend`.
   */
  canopy: { reach: 220, clear: 40, ahead: 6, look: 400, climb: 150, lift: 0.4, descend: 160, settle: 0.45 },
} as const;

/** The group's order on the hill. Hold, Follow Me and Slow the Pace are the tour's own commands. */
export const GROUP = {
  /** Gap along the Lead's track between one guest and the next, by spacing. */
  gap: { together: 45, pairs: [30, 70, 30], spread: 120, 'one-at-a-time': 340 } as const,
  /** Gathering at a regroup point: close up behind the Lead. */
  gather: 18,
  /** The pace a guest holds through the timber, plus up to 14 more for the most precise. */
  timberSpeed: 20,
  /** Seconds an expert who has fallen on a landing takes to get up and go without help. */
  selfUp: 6,
  /** Within this of a regroup point is "here". */
  here: 115,
  /** The AI Lead's share of a steady cruise: an expert's, all of it. */
  aiPace: 1,
  /**
   * The AI Lead's speeds: open snow, light trees (it rides through them, round the trunks), thick timber and
   * technical ground. It waits for anyone this far back along the track, or the spacing's own gap if longer.
   */
  ai: { open: 52, light: 40, tight: 28, dense: 0.6, behind: 620 },
  slowPace: 0.55,
  lookahead: 70,
  /**
   * Seconds a guest can sit stalled asking to go before skating it out: an expert on a flat or rising traverse (a
   * snowboarder cannot pole) skates along the Lead's track until the snow falls away again, then rides on from there.
   */
  stuckWalk: 1.2,
  /** The pace of that skate, the speed they glide off at when the snow tips down again, and the fall it waits for. */
  skate: { speed: 30, off: 16, grade: 0.035 },
  /**
   * In the couloir, on whatever route: never in the narrows this close behind the rider ahead along the track, so
   * nobody's sluff runs onto anyone below (HAZARD.sluff reaches 170). Every guide's rule, called or not.
   */
  couloirGap: 320,
  /** "Out of the narrows": the one ahead is this far below the pinch before the next drops in, on a one-at-a-time call. */
  narrowsOut: 150,
  /** The pace a guest holds in the couloir and on the way into it, plus up to 10 more for the most precise. */
  couloirSpeed: 38,
  /** On the ice at the couloir's foot an edge will not hold that pace: it runs this much faster before the brake bites. */
  iceRun: 26,
  /**
   * A powder mogul: the speed a guest sets themselves up to hit it at, checking down to it on the way in; how far
   * before its lip they read it again, at the speed they really have; and the share of a clean landing's impact they
   * will take there.
   */
  mogulSpeed: 48,
  mogulRecheck: 12,
  mogulImpact: 0.95,
  /** Seconds of track ahead a guest reads for the couloir's entrance. */
  couloirLook: 2.5,
  /** The fastest an expert guest lets it run on open snow. */
  openSpeed: 72,
} as const;

/** The modelled hazards: where each lives and what sets it off. Nothing here fires by chance. */
export const HAZARD = {
  /** The wind slab under the Glacier Bowl rim, and how many riders crowding into it release it. */
  rim: { centre: { x: 1430, y: 1470 } as Vec, radius: 125, riders: 2 },
  /** The crust on the spine's crest catches an edge above this speed, after this much time over it. */
  crust: { speed: 30, half: 80, strain: 4, from: 1300, to: 4300 },
  /**
   * Tree wells: alone this far from anyone for this long, then slowed right down this close to a trunk. A moment's
   * gap behind a quick Lead is not it; out of contact for a while and stopping by a tree is.
   */
  well: { alone: 110, seconds: 8, trunk: 10, slow: 12 },
  /** Sluff in the narrows: a rider coming down on another this close below them, this fast. */
  sluff: { below: 170, speed: 26 },
} as const;

// --- state ----------------------------------------------------------------------------

export type HeliStage = 'helipad' | 'flight-out' | 'route-plan' | 'drop' | 'descent' | 'pickup' | 'complete' | 'bonus-offer' | 'return-flight' | 'results' | 'road-out' | 'road-back' | 'cat-up' | 'cat-down' | 'lodge';
export type HeliGuestMode = 'arriving' | 'waiting' | 'boarding' | 'seated' | 'unloading' | 'ready' | 'riding' | 'held' | 'walking' | 'buried' | 'patient' | 'evacuated';
export type FlightCamera = 'cabin' | 'exterior' | 'tactical';
export type GroupOrder = 'follow' | 'hold' | 'slow';
export type Spacing = 'together' | 'pairs' | 'spread' | 'one-at-a-time';
export type CraftPhase = 'parked' | 'spooling' | 'climbing' | 'cruise' | 'transit' | 'hover' | 'landing' | 'landed' | 'spindown';

export interface HeliGuestView {
  id: number;
  name: string;
  kind: RiderKind;
  ability: HeliGuestDef['ability'];
  note: string;
  outfit: number;
  /** Drawn as Tomas, not in a guest's outfit. */
  look?: 'tomas';
  mode: HeliGuestMode;
  region: RegionId;
  pos: Vec;
  facing: Vec;
  speed: number;
  seat: number | null;
  checks: GuestChecks;
  met: boolean;
}

export interface HeliCraftView {
  /** The mountain it is over, or between them. */
  region: RegionId | 'transit';
  pos: Vec;
  heading: number;
  /** Above the ground under it, in height units, and above the datum. */
  agl: number;
  altitude: number;
  speed: number;
  phase: CraftPhase;
  /** 0..1 rotor speed. */
  rotor: number;
  doorOpen: boolean;
  /** Where it is on the ground, when it is. */
  at: LandingZoneId | TitanPadId | 'helipad' | 'slide-lz' | null;
  dest: string;
  transit: { from: RegionId; to: RegionId; progress: number } | null;
  fuel: number;
  status: string;
  hold: string | null;
  /** Who is aboard, seat by seat: guest ids, 'lead', 'moxie', 'patient'. */
  seats: (number | 'lead' | 'moxie' | 'patient' | null)[];
  /** Pairs of skis and boards strapped in the basket on the left skid (Titan Mountain's loading-up), and who is belted in. */
  basket?: number;
  belted?: { tomas: boolean; moxie: boolean; lead: boolean };
}

/**
 * Where the aircraft is drawn over `region`: where it is, and through the moment between the two mountains, flying
 * on from where it left along its heading at its speed, so a camera with it sees it go before the picture cuts to the
 * other mountain. Null when it is over neither this mountain nor on its way from it.
 */
export function drawnCraft(h: HeliCraftView, region: RegionId): { x: number; y: number; heading: number; agl: number } | null {
  if (h.region === region) return { x: h.pos.x, y: h.pos.y, heading: h.heading, agl: h.agl };
  if (h.region !== 'transit' || !h.transit || h.transit.from !== region) return null;
  const on = h.speed * HELI.cut * h.transit.progress;
  return { x: h.pos.x + Math.cos(h.heading) * on, y: h.pos.y + Math.sin(h.heading) * on, heading: h.heading, agl: h.agl };
}

export interface HeliChoice {
  id: string;
  label: string;
  detail: string;
}

export interface HeliDialogue {
  speaker: string;
  text: string;
  options: HeliChoice[];
}

export interface HeliDecision {
  stopId: string;
  title: string;
  text: string;
  options: HeliChoice[];
}

export interface HeliRunStats {
  drop: number;
  /** The route, or on Titan Mountain the id of Tomas's line. */
  route: WildRouteId | string;
  name: string;
  /** Height lost by the Lead from the drop to the pickup, in height units; and its reading in metres. */
  vertical: number;
  distance: number;
  seconds: number;
  topSpeed: number;
  regroups: number;
  regroupsMissed: number;
  guestsStarted: number;
  guestsDown: number;
  incidents: number;
  moxieDistance: number;
  highest: number;
  lowest: number;
  /** How the Lead led it, scored when the run ends. */
  leadership?: LeadershipScore;
  /** A Keep Up with Tomas lap: how far behind him the Lead got to the copter, and the jumps matched. */
  tomas?: TomasResult;
  /** A run of Moxie's day off: squirrels treed, rocks flagged, and whether both jobs were done in the time. */
  hunt?: HuntResult;
  /** Keep Up with Tomas: Moxie's fifteen at the foot of the lap, before the next ride. */
  foot?: HuntResult;
  /** A Moxie Takes Point rescue: who was found, dug out and flown out, and whether the search was called off. */
  point?: PointResult;
  /** A run on Titan Mountain: both missions, Tomas's and Moxie's. */
  titan?: TitanRunResult;
}

/** A rock near the Lead's line on Moxie's day off: one that wants a flag by it. */
export interface HuntRock {
  id: number;
  pos: Vec;
  r: number;
  /** How far down the Lead's line it lies. */
  along: number;
  flagged: boolean;
  by: 'lead' | 'ai-lead' | null;
}

/** A run of Moxie's day off, while it is on (see squirrels.ts for the rules). */
export interface HuntState {
  lap: number;
  /**
   * The bonus round after a rescue (Moxie Takes Point): no count to reach and no rocks to flag, and its clock is
   * what is left of the rescue's.
   */
  bonus: boolean;
  /** Seconds the run has gone, and seconds left on its clock. */
  seconds: number;
  left: number;
  /** The clock has run out, or the party has boarded: nothing treed after this counts. */
  over: boolean;
  /** The last minute: every squirrel is out and on the move. */
  frenzy: boolean;
  squirrels: Squirrel[];
  treed: number;
  rocks: HuntRock[];
  flags: number;
  /** What Moxie's nose has now. */
  scent: Scent;
  /** The squirrel Moxie is after when she is choosing for herself, and whether the Lead sent her. */
  chase: { id: number; sent: boolean } | null;
  /** The run's clock when the Lead got to the copter. */
  leadAt: number | null;
  /** The Lead has called her in. */
  called: boolean;
  /** The squirrels along the valley road: nothing to count, they are only there, until Moxie takes a break for them. */
  road?: boolean;
  /** A run's own count and clock, where they are not Moxie's day off's (Titan Mountain's runs). */
  goal?: number;
  limit?: number;
  /**
   * Keep Up with Tomas, at the foot of a lap: no clock (`seconds` counts up, `left` stays 0); the count opens the
   * next ride. `briefAt` is the shift clock when Moxie was handed over and told the job, null until then.
   */
  gate?: boolean;
  briefAt?: number | null;
}

export interface HeliIncident {
  kind: 'slab' | 'crust' | 'tree-well' | 'sluff';
  guestId: number;
  name: string;
  at: Vec;
  cause: string;
  when: number;
  personId: number;
  located: 'moxie' | 'probe' | null;
  lz: LandingZoneId | null;
  outcome: string | null;
}

/** How far off Moxie's ears pick up a squirrel that is chirping, running or climbing. */
export const SQUIRREL_EARSHOT = 340;

export interface HeliDropState {
  stage: HeliStage;
  /** The mountain the party is on: the terrain every query answers for. */
  region: RegionId;
  hour: number;
  tripSeconds: number;
  guests: HeliGuestView[];
  checklist: DepartureChecklist;
  explanation: { id: ExplanationId; title: string; text: string } | null;
  learned: ExplanationId[];
  heli: HeliCraftView;
  camera: FlightCamera;
  dialogue: HeliDialogue | null;
  recon: Recon;
  authorised: boolean;
  routes: RouteOption[];
  route: WildRouteId | null;
  drops: number;
  order: GroupOrder;
  spacing: Spacing;
  stopIndex: number;
  regroup: { name: string; here: number; total: number; gathered: boolean } | null;
  decision: HeliDecision | null;
  decisions: { stop: string; choice: string; at: number }[];
  incidents: HeliIncident[];
  extraction: { lz: LandingZoneId; status: string } | null;
  skies: { resort: HeliSky; wild: HeliSky; titan?: HeliSky };
  lzs: Record<LandingZoneId, string | null>;
  bonus: 'pending' | 'offered' | 'accepted' | 'declined' | 'unavailable';
  bonusReason: string | null;
  runs: HeliRunStats[];
  current: HeliRunStats | null;
  completion: { title: string; run: HeliRunStats } | null;
  results: { title: string; runs: HeliRunStats[]; guestsHome: number; evacuated: string[]; incidents: number; fuelLeft: number; hour: number; outcome: string; ended?: string } | null;
  /** What Tomas is doing on base radio at the helipad. He never leaves the resort. */
  base: string;
  leadAboard: boolean;
  moxieAboard: boolean;
  /** The AI Lead's own word on why it has stopped, when it has. */
  aiLead: string;
  /** The freeride itself: the measures of the Lead's leading, the last trick, the warning showing, and how it ended. */
  freeride: HeliFreeride;
  /** A Keep Up with Tomas day: Tomas leads, the Lead and Moxie follow. Null on a guided trip. */
  tomasDay: boolean;
  /** This lap's chase, while it is on. */
  tomas: TomasRun | null;
  /** Moxie's day off: the Lead and Moxie alone, squirrels to tree and rocks to flag. */
  moxieDay: boolean;
  hunt: HuntState | null;
  /** Moxie takes point: a slide above the trees with four under it (see point-rescue.ts). Null on any other trip. */
  pointDay: boolean;
  /** The valley road run (see road-run.ts): a rescue reached by sled, with `point` its tree wells. Null on any other day. */
  road: RoadState | null;
  point: PointState | null;
  /** The Snowcat Night (see snowcat-night.ts): the drive, the blade and the night in the machine, with `point` its slide. Null on any other day. */
  cat: CatNightState | null;
  /** Titan Mountain (see titan-day.ts): the pads, the two missions, the snowcat up to the lodge. Null on any other day. */
  titan: TitanDayState | null;
  /** A replay of the Lead asked for or playing (see replay-rules.ts): while it plays, the day holds still. */
  replay: ReplayCue | null;
  /** The Lead tumbling down the snow after a crash at speed. */
  tumble: LeadTumble | null;
  /** Moxie, following on her own, barking the Lead off a line that runs over a lethal cliff (see cliff-guard.ts). */
  guard: MoxieGuard | null;
  /** How many replays, landings worth one and crashes at speed there have been today: each rolls its own dice. */
  /** Replays so far, landings worth one and crashes at speed, and how many landings worth one in a row went by without. */
  replays: { played: number; landings: number; crashes: number; dry: number };
}

/** Moxie's cliff guard as it stands: barking only, running to cut him off, or planted across his line. */
export interface MoxieGuard {
  /** The cliff, by id and by name. */
  id: string;
  cliff: string;
  state: 'warning' | 'cutting' | 'holding';
  /** Where she stands, or would, across his line; where his line goes over the lip, and his gap to it. */
  stand: Vec;
  lip: Vec;
  gap: number;
  /** He has already checked at her on this approach. */
  checked: boolean;
}

export interface HeliFreeride {
  leadership: Leadership;
  /** The Lead's last trick, its points and how it was scored, for the HUD. */
  lastTrick: { name: string; landing: 'clean' | 'rough' | 'fall'; points: number; lines: string[]; at: number } | null;
  /** A guest's last call at a feature, for the HUD: who, what and why. */
  lastCall: { guestId: number; text: string; at: number } | null;
  /** The warning on screen: a lethal cliff close ahead. Always shown as text as well as felt. */
  warning: string | null;
  /** Features the Lead has shown the group this drop: jumped, or stopped above to look at. */
  shown: string[];
  /** Guests who went down on a landing and are waiting for help up, with the seconds they have waited. */
  assist: { guestId: number; waited: number; feature: string }[];
  /** A fall from a lethal cliff ends the expedition. Recorded once, plainly. */
  fatal: { who: 'lead' | number; name: string; cliff: string; where: string; at: Vec; when: number } | null;
  /** The last team bonus, for the HUD. */
  cleanLine: { feature: string; riders: number; at: number } | null;
}

// --- the flight plan ----------------------------------------------------------------

type Leg =
  | { kind: 'spool'; hold: () => string | null }
  | { kind: 'climb'; agl: number }
  /**
   * On over `path` at `speed`, `agl` over the snow at the least and clear of the trees. With `end`, it is brought down
   * to that speed by the end of the way (`FLY_THERE` short of it), on a curve it can brake to (`HELI.brake`), for a landing taken up from there
   * at the speed it comes in at; without, it brakes as it can for a hover or a turn there.
   */
  | { kind: 'fly'; path: Vec[]; agl: number; speed: number; recon?: boolean; end?: number }
  | { kind: 'transit'; to: RegionId; entry: Vec; heading: number; seconds?: number }
  | { kind: 'hover'; why: 'dialogue' | 'route' | 'weather'; until: () => boolean; hold?: () => string | null }
  | { kind: 'land'; at: PadId; hold: () => string | null }
  | { kind: 'spindown' };

/** How near a point of its way the aircraft is at it, flying on. */
const FLY_THERE = 2;

const SEAT_OFFSETS: readonly Vec[] = [
  { x: 2, y: -5 },
  { x: 2, y: 5 },
  { x: -3, y: -5 },
  { x: -3, y: 5 },
  { x: 7, y: -5 },
  { x: -8, y: 0 },
  { x: 7, y: 5 },
];
/** Seats: four guests, the Lead up front, Moxie clipped to the floor ring beside the Lead, a stretcher bay. */
const SEAT = { lead: 4, moxie: 6, patient: 5 } as const;

/** Where the aircraft leaves the resort's frame and comes into the Wild Mountain's. */
// Out over the resort's east side and away: inside the resort's own ground, so the camera with the aircraft never stops at its edge.
const RESORT_EXIT: readonly Vec[] = [{ x: 2600, y: 4000 }, { x: 2950, y: 3600 }, { x: 3120, y: 3200 }];
const RESORT_ENTRY: readonly Vec[] = [{ x: 3900, y: 3100 }, { x: 3060, y: 3700 }, { x: 2500, y: 4150 }, { x: HELIPAD.pos.x + 30, y: HELIPAD.pos.y - 160 }];
/**
 * Where the aircraft comes into the picture on each mountain after the cut, well inside it, so the camera that rides
 * with it is over the mountain from the first frame: up the Wild Mountain's valley, or in over the resort's east side.
 */
const WILD_APPROACH: Vec = { x: 2700, y: 9650 };
const RESORT_APPROACH: Vec = { x: 3120, y: 3050 };

/** The crossing between the mountains: a short cut, then in over the mountain ahead toward `next`. */
function crossing(to: RegionId, next: Vec): Leg[] {
  const from = to === 'wild' ? WILD_APPROACH : to === 'titan' ? TITAN_APPROACH : RESORT_APPROACH;
  return [{ kind: 'transit', to, entry: { ...from }, heading: Math.atan2(next.y - from.y, next.x - from.x), seconds: HELI.cut }];
}
const WILD_EXIT: Vec = { x: 4250, y: 8000 };
/** The recon pass: down the Fang Band, along the couloir, then up the spine. */
const RECON_PATH: readonly Vec[] = [{ x: 3200, y: 4200 }, { x: 2160, y: 3400 }, { x: 2190, y: 2100 }, { x: 2210, y: 1500 }, { x: 2860, y: 1800 }, { x: 2900, y: 2800 }, { x: 2600, y: 1300 }];
const SUMMIT_HOVER: Vec = { x: 2200, y: 1060 };
/** The length of a run on Moxie's day off, in words: "Six". */
function huntMinutes(): string {
  const n = Math.round(HUNT.seconds / 60);
  return ['Zero', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'][n] ?? String(n);
}

/** Moxie's day off goes down through the timber: where the squirrels live. */
const HUNT_ROUTE: WildRouteId = 'timber-ghost';
/** The AI Lead's pace on Moxie's day off: unhurried, with rocks to flag, and at the copter well inside the time. */
const HUNT_PACE = { open: 78, light: 60, tight: 46, rock: 46 } as const;

/** The Wild Mountain as the rescue's rules ask about it (point-rescue.ts). One for everybody: it holds no state. */
let pointWorld: PointWorld | null = null;
/** The slide off the East Col and the lift crew under it, for a play of a Snowcat Night. */
export function catPointState(seed: string, attempt: number): PointState {
  return withRegion(WILD_TERRAIN, () => {
    const world = wildPointWorld();
    const n = CAT_NIGHT.toes.length;
    const i = ((Math.floor(attempt) % n) + n) % n;
    const toe = CAT_NIGHT.toes[i];
    const site = slideSiteAt(world, 500 + i, { x: toe.x, y: world.treeline(toe.x) - toe.up });
    if (!site) throw new Error('No slide path under the East Col');
    site.where = 'under the East Col';
    const state = newPointState(seed, attempt, world, CAT_ROAD.base);
    state.site = site;
    state.victims = plantVictims(seed, attempt, site, world).map((v, k) => ({ ...v, name: CAT_NIGHT.crew[k] ?? v.name }));
    state.left = CAT_NIGHT.seconds;
    state.storm = catStorm(0);
    return state;
  });
}

export function wildPointWorld(): PointWorld {
  if (pointWorld) return pointWorld;
  const wild = <T>(fn: () => T): T => withRegion(WILD_TERRAIN, fn);
  const open = (p: Vec): boolean => !WILD_TERRAIN.inRock(p) && !inCouloir(p) && cliffRelief(p.x, p.y) < 1 && (cliffMargin(p)?.gap ?? Infinity) > 70 && clearAt(p, OBSTACLE.rider, false);
  pointWorld = {
    bounds: WILD_TERRAIN.playBounds,
    treeline: (x) => WILD_TERRAIN.treelineY(x),
    slope: (p) => WILD_TERRAIN.slopeAt(p),
    open: (p) => wild(() => open(p)),
    clear: (p, margin) => wild(() => WILD_TERRAIN.openSnow(p, margin) && open(p) && !nearestObstacle(p, margin)),
    walk: (from, to, far) => wild(() => {
      const gap = dist(from, to);
      if (gap < 0.01 || far <= 0) return { ...from };
      const aim = wayAround(from, to, OBSTACLE.rider);
      const reach = dist(from, aim);
      const next = reach < 0.01 ? to : add(from, scale(sub(aim, from), Math.min(far, gap) / reach));
      return moveThrough(from, next, OBSTACLE.rider, false).pos;
    }),
    where: (p) => wildWhere(p),
  };
  return pointWorld;
}

/** The River Road as the same rules ask about it: the cars are down the grade from it, and the river is nobody's to stand in. */
let riverWorld: PointWorld | null = null;
export function riverPointWorld(): PointWorld {
  if (riverWorld) return riverWorld;
  const river = <T>(fn: () => T): T => withRegion(RIVER_TERRAIN, fn);
  const open = (p: Vec): boolean => riverWalkable(p) && !inRiver(p.x, p.y) && clearAt(p, OBSTACLE.rider, false);
  riverWorld = {
    bounds: RIVER_TERRAIN.playBounds,
    treeline: () => 0,
    slope: (p) => RIVER_TERRAIN.slopeAt(p),
    open: (p) => river(() => open(p)),
    clear: (p, margin) => river(() => open(p) && !nearestObstacle(p, margin)),
    walk: (from, to, far) => river(() => {
      const gap = dist(from, to);
      if (gap < 0.01 || far <= 0) return { ...from };
      const aim = wayAround(from, to, OBSTACLE.rider);
      const reach = dist(from, aim);
      const next = reach < 0.01 ? to : add(from, scale(sub(aim, from), Math.min(far, gap) / reach));
      const at = moveThrough(from, next, OBSTACLE.rider, false).pos;
      return inRiver(at.x, at.y) ? { ...from } : at;
    }),
    where: () => 'the slide below the River Road',
  };
  return riverWorld;
}

/** Where the aircraft sets down, by name: a landing zone of the mountain's, the resort pad, or the site beside a slide. */
type PadId = LandingZoneId | TitanPadId | 'helipad' | 'slide-lz';

/** The height the shared helicopter view draws as fully aloft, in terrain height units. */
const AIRCRAFT_DRAW_HEIGHT = 460;

const RESORT_ONLY = 'Stays at the resort on a heli trip';
const HELI_TOOLS: ReadonlySet<AbilityId> = new Set<AbilityId>(['moxie-search', 'moxie-recall', 'probe']);

function regionTerrain(id: RegionId): RegionTerrain | null {
  return id === 'wild' ? WILD_TERRAIN : id === 'titan' ? TITAN_TERRAIN : courseOf(id)?.terrain ?? null;
}

/** A Titan pad, not one of the Wild Mountain's or the resort's. */
function isTitanPad(at: PadId | null | undefined): at is TitanPadId {
  return !!at && at in TITAN_PADS;
}

/** Where the aircraft hovers over Titan Mountain's face with the pad board open: every pad in sight below it. */
const TITAN_HOVER: Vec = { x: 3300, y: 2700 };
/** Where it comes into the picture over Titan Mountain after the cut, low over the timber, and where it leaves from. */
const TITAN_APPROACH: Vec = { x: 5900, y: 7600 };
const TITAN_EXIT: Vec = { x: 6000, y: 9000 };
/** Down the mountain to the pad at its foot, high over the east timber between the Keyhole and the East Edge. */
const TITAN_DOWN: readonly Vec[] = [{ x: 5700, y: 6000 }, { x: 5600, y: 11000 }, { x: 4500, y: 14250 }];

/** A drop's route: the Wild Mountain's, or a line of Tomas's on Titan Mountain, by its own id. */
type DropRoute = Omit<WildRoute, 'id'> & { id: WildRouteId | string };

/** Tomas's Titan line as the route the run runs on: no stops, no regroups, as on his Wild Mountain days. */
function titanRoute(l: TitanLine): DropRoute {
  return {
    id: l.id, name: l.name, difficulty: l.rating === 'extreme' ? 'extreme' : 'expert', rating: l.rating === 'extreme' ? 'Extreme' : 'Expert', summary: l.says,
    hazards: ['Cliff bands', 'Tree wells', 'The creek'], line: l.line, stops: [], corridor: 140, minAbility: 'expert',
  };
}

/** How far down a Titan line each jump on it is, in order: every lip near enough it for Tomas to go for, but the moguls. */
function jumpsAlong(line: readonly Vec[]): number[] {
  const out: number[] = [];
  for (const f of TITAN_TERRAIN.features) {
    if (f.mogul) continue;
    const c = closestPointOnPolyline(f.lip, line);
    if (c.distance <= TOMAS.jumpReach + f.width * 0.5) out.push(c.along);
  }
  return out.sort((a, b) => a - b);
}

/** His Titan line in the shape his chase is kept in. */
function titanTomasLine(l: TitanLine): TomasLine {
  return { id: l.id, name: l.name, line: l.line, says: l.says };
}

function groundUnder(region: RegionId | 'transit', p: Vec): number {
  if (region === 'transit') return 0;
  return withRegion(regionTerrain(region), () => terrainHeight(p.x, p.y));
}

/** How high over the snow at `p` the aircraft has to be for its skids to clear every tree within its reach. 0 over open snow. */
export function overTrees(region: RegionId | 'transit', p: Vec, reach: number = HELI.canopy.reach): number {
  if (region === 'transit') return 0;
  const top = canopyTop(region, regionTerrain(region), p, reach);
  return top === -Infinity ? 0 : Math.max(0, top + HELI.canopy.clear - groundUnder(region, p));
}

/**
 * The most `overTrees` asks for from `from` on along `path`, as far as `far`: past the path's end, on along its last
 * leg, for an aircraft that flies on out of the picture or round to the next. Sampled every `STEP`, each sample
 * reaching half a step further, so nothing between two of them is missed.
 */
/** How fast it climbs at `agl` over the snow: gently off it, faster the higher it is (HELI.canopy). */
function rise(agl: number): number {
  return clamp(HELI.climbRate + Math.max(0, agl) * HELI.canopy.lift, HELI.climbRate, HELI.canopy.climb);
}

export function treesAlong(region: RegionId | 'transit', from: Vec, path: readonly Vec[], far: number, past = true): number {
  const STEP = 60;
  const reach = HELI.canopy.reach + STEP / 2;
  let need = overTrees(region, from, reach);
  let at = from;
  let left = far;
  let dir: Vec | null = null;
  for (let i = 0; i <= path.length && left > 0; i++) {
    const to: Vec | null = i < path.length ? path[i] : dir && past ? add(at, scale(dir, left)) : null;
    if (!to) break;
    const span = dist(at, to);
    if (span < 1e-6) continue;
    dir = normalize(sub(to, at));
    const run = Math.min(span, left);
    for (let d = Math.min(STEP, run); ; d = Math.min(d + STEP, run)) {
      need = Math.max(need, overTrees(region, add(at, scale(dir, d)), reach));
      if (d >= run) break;
    }
    at = add(at, scale(dir, run));
    left -= run;
  }
  return need;
}

interface Rider {
  ride: RideState | null;
  arc: number;
  stuck: number;
  alone: number;
  strain: number;
  walkTo: Vec | null;
  hereAtStop: boolean;
  /** The call made at the feature ahead: go, or the way round, and the record it is kept in. */
  call: { feature: NaturalFeature; take: boolean; around: Vec | null; record: JumpRecord; checked?: boolean } | null;
  /** Seconds held still before setting off again: each rider's own reaction to the one ahead going. */
  waiting: number;
  /** Seconds of riding, hard landings, and a knock that ends their jumping for the day. */
  riding: number;
  hard: number;
  tweaked: boolean;
  /** Features already called this drop. */
  called: Set<string>;
}

/** How well Tomas brings his skis to the landing's slope in the air. */
const TOMAS_STYLE_AIR = 0.95;

/**
 * Tomas's pace for the ground a ride is on and the ground just ahead of it: open snow, light trees, thick timber or
 * technical ground, the couloir and the ice at its foot. `tight` is where nobody tucks.
 */
/** The forest's density on the mountain the party is on: the Wild Mountain's own, or the region's. */
function forestHere(x: number, y: number): number {
  const t = activeTerrain();
  return t && t.id !== 'wild' ? t.forestDensity(x, y) : wildForest(x, y);
}

/** In the Black Fang: only ever on the Wild Mountain. */
function couloirHere(p: Vec): boolean {
  const t = activeTerrain();
  return (!t || t.id === 'wild') && inCouloir(p);
}

/**
 * Tomas's pace on the ground he is on. With `steepRuns` (Titan Mountain's extreme top third) steep open snow is not
 * technical ground to him: he lets it run there, faster than his open pace (TITAN_DAY.steepRun).
 */
function tomasPace(ride: RideState, steepRuns = false): { limit: number; tight: boolean } {
  const heading = { x: Math.cos(ride.heading), y: Math.sin(ride.heading) };
  const look = Math.max(20, ride.speed * 1.1);
  const ahead = { x: ride.pos.x + heading.x * look, y: ride.pos.y + heading.y * look };
  const forest = Math.max(forestHere(ride.pos.x, ride.pos.y), forestHere(ahead.x, ahead.y));
  const couloir = couloirHere(ride.pos) || couloirHere(ahead);
  const ground = terrainAt(ride.pos);
  const steep = steepRuns && forest <= GROUP.ai.dense && (ground === 'technical' || (ground === 'rideable' && forest <= 0.3 && ride.grade >= TITAN_DAY.steepFrom));
  const tight = (ground !== 'rideable' && !steep) || forest > GROUP.ai.dense;
  const limit = couloir ? TOMAS.pace.couloir + (ride.surface === 'icy' ? TOMAS.iceRun : 0) : tight ? TOMAS.pace.tight
    : steep ? TOMAS.pace.open * TITAN_DAY.steepRun : forest > 0.3 ? TOMAS.pace.light : TOMAS.pace.open;
  return { limit, tight: tight || couloir };
}

/** A guest's flight as the view draws it: how high, rising or falling, tipped how far, and any trick under way. */
function guestAir(ride: RideState): { height: number; vertical: number; pitch: number; trick?: TrickState } {
  const air = ride.air as NonNullable<RideState['air']>;
  return { height: air.height, vertical: air.vertical, pitch: air.pitch, ...(ride.trick ? { trick: { ...ride.trick } } : {}) };
}

/**
 * Seconds of flight a ride has left: the flight it is on, carried on over the snow under it as the ride's own air
 * step carries it (fly, in riding.ts), to where the two meet, or to whatever it would hit first (a rock band, the
 * wall of a cliff), which ends a flight as surely.
 */
function airLeft(ride: RideState): number {
  const air = ride.air;
  if (!air) return 0;
  const d = headingVec(ride);
  // In the ride's own steps: a flight that skims a lip touches down between two longer ones.
  const dt = RIDE_RULES.step;
  let pos = { ...ride.pos };
  let z = air.z;
  let vertical = air.vertical;
  let speed = ride.speed;
  let t = 0;
  for (let i = 0; i < 1200; i++) {
    speed = Math.max(0, speed - Math.min(7, speed * 0.07) * dt);
    const to = { x: pos.x + d.x * speed * dt, y: pos.y + d.y * speed * dt };
    const res = moveThrough(pos, to, OBSTACLE.rider, true, z - groundAt(pos));
    pos = res.pos;
    z += (vertical - (AIR_GRAVITY * dt) / 2) * dt;
    vertical -= AIR_GRAVITY * dt;
    t += dt;
    if (res.hit || z <= groundAt(pos)) break;
  }
  return t;
}

/** A trick's time from entry to letting go, and a beat to spot the landing after. */
const trickTime = (id: TrickId): number => TRICKS[id].entry + TRICKS[id].execution + TRICKS[id].recovery + 0.04;

/**
 * The trick a rider throws with `left` seconds of air: the stick's pick if it has room, otherwise their grab, then a
 * shifty, and none if there is not air for even that (a trick then would only put them down).
 */
export function trickThatFits(kind: RiderKind, stick: Vec, left: number): { id: TrickId; dir: -1 | 1 } | null {
  const want = pickTrick(kind, stick);
  if (trickTime(want.id) <= left) return want;
  const grab = TRICK_SET[kind].neutral;
  if (trickTime(grab) <= left) return { id: grab, dir: 1 };
  return trickTime('shifty') <= left ? { id: 'shifty', dir: want.dir } : null;
}

/**
 * A ledge (a drop) has no ramp to it: rolled off, it throws hardly any air, and on a straight run-in none at all
 * (see launchKick). With a trick asked for, the Lead pops it instead: the spring of a pop on the flat, sprung at
 * most this far short of its lip at `speed`, before the lip's own takeoff (2.5 short, see crossedFeature) comes in
 * the step's first slice of riding.
 */
const ledgePopLast = (speed: number): number => 2.5 + speed * RIDE_RULES.step + 0.1;

/** How far short of `f`'s lip, at `speed`, the Lead can leave the snow: the earliest an armed pop springs. */
function takeoffBefore(f: NaturalFeature, speed: number): number {
  const pop = 1.5 * speed * TUNING.maxStep;
  if (f.mogul) return 2 + pop;
  if (isDrop(f)) return ledgePopLast(speed) + pop;
  return 2.5;
}

/** The flights off `f` at `speed` the Lead's speed check plans on: a ledge's pop sprung anywhere in its window. */
function trickFlights(f: NaturalFeature, speed: number): ReturnType<typeof forecastFlight>[] {
  if (!isDrop(f)) return [forecastFlight(f, speed)];
  const kick = launchKick(speed, null);
  return [0, 0.75, 1.5].map((k) => forecastFlight(f, speed, { back: ledgePopLast(speed) + k * speed * TUNING.maxStep, kick }));
}

/**
 * The speed the Lead checks to coming into `f` for a trick off it: the fastest, from `speed` down, whose flight
 * forecasts a clean landing with time in the air for at least a shifty, with a little to spare. Where no speed leaves
 * that much air, the fastest that still lands clean: the trick then goes if the flight has room after all. Null where
 * nothing lands clean: the Lead rides it as they are. Clean is as hard a hit as the Lead rides away from: `absorb`
 * times harder on Titan Mountain (TITAN_DAY.absorb), so they are not checked down for a landing they would ride out.
 */
export function trickSpeed(f: NaturalFeature, speed: number, absorb = 1): number | null {
  // Asked every frame the HUD names a jump ahead: the lips never move, so each answer is kept, to the whole speed.
  const key = `${f.id}@${Math.round(speed)}@${absorb}`;
  const known = TRICK_SPEEDS.get(key);
  if (known !== undefined) return known;
  const v = scanTrickSpeed(f, Math.round(speed), absorb);
  TRICK_SPEEDS.set(key, v);
  return v;
}

const TRICK_SPEEDS = new Map<string, number | null>();

function scanTrickSpeed(f: NaturalFeature, speed: number, absorb: number): number | null {
  // Nobody leaves the snow below a pop's speed (see stepRide), off any lip, so no slower than that.
  const least = Math.max(f.minSpeed + 4, POP_SPEED + 1);
  const air = trickTime('shifty') + 0.04;
  // Clean a little either side as well: the Lead comes in at it or a touch under, and a real flight is not quite the
  // forecast, so a speed with a hard landing next to it is no speed to aim for.
  // A rider who rides away from harder hits (`absorb`, the Lead on Titan Mountain) lands harder ones clean.
  const lands = (v: number): boolean => [v - 6, v - 3, v, v + 2].every((u) => trickFlights(f, u).every((x) => x.impact <= CLEAN_IMPACT * EXPERT.trickLanding * absorb));
  let clean: number | null = null;
  for (let v = Math.max(speed, least); v >= least; v -= 2) {
    if (!lands(v)) continue;
    if (trickFlights(f, v - 4).every((x) => x.airtime >= air)) return v;
    clean ??= v;
  }
  return clean;
}

/** How far short of `f`'s lip, at `speed`, the Lead lets their speed check off: a step at the longest the sim takes before the takeoff, and a little more. */
const checkOff = (f: NaturalFeature, speed: number): number => takeoffBefore(f, speed) + speed * TUNING.maxStep + EXPERT.trickCheckOff;

/**
 * The speed the Lead checks to before letting off for `f`, so as to reach its lip at `limit`: the slope into it runs
 * them on over the last of the approach (friction and drag left out, so they come in at it or a touch under).
 */
export function checkTo(f: NaturalFeature, limit: number, kind: RiderKind): number {
  const at = { x: f.lip.x - f.forward.x * 1.5, y: f.lip.y - f.forward.y * 1.5 };
  // A grade read this way is negative downhill (see forecastFlight).
  const pull = RIDE[kind].gravity * Math.max(0, -groundGrade(at, f.forward, 5, 0.5));
  return Math.max(POP_SPEED + 1, Math.sqrt(Math.max(0, limit * limit - 2 * pull * checkOff(f, limit))));
}

export class HeliDropSim extends MissionSim {
  private readonly defs: HeliGuestDef[];
  private readonly conditions: WildConditions;
  /** A Keep Up with Tomas day, his line this lap, the route it runs as, and when he drops in. */
  private readonly tomasDay: boolean;
  private tomasLine: TomasLine | null = null;
  /** Titan Mountain, at the foot: the way Moxie runs back to the Lead, down the line the run was skied. */
  private regroupPath: Vec[] = [];
  private tomasRouteNow: DropRoute | null = null;
  private tomasDropAt = 0;
  private tomasStuck = 0;
  private tomasSkate: Vec | null = null;
  /** Whether Tomas has thrown his trick off the spines this run, and shouted about it. */
  private tomasWhooped = false;
  /** How far down his Titan line each jump on it is (TITAN_DAY.swish dies away into each one). */
  private tomasJumps: number[] = [];
  /**
   * Titan Mountain: a Tomas day (`tomasDay` is set too) with Moxie's squirrels on it at the same time, on its own
   * mountain, with its own pads, the snowcat up to the lodge, and a second run.
   */
  private readonly titanDay: boolean;
  /** Titan's squirrels know their mountain, as the Wild Mountain's know theirs. */
  private titanHuntWorld: HuntWorld | null = null;
  /** Tomas's Titan line this run, as the mountain has it. */
  private titanLine: TitanLine | null = null;
  /** Moxie's day off; the rock the AI Lead is riding to flag, since when, and the ones it has given up on. */
  private readonly moxieDay: boolean;
  private aiRock: { id: number; since: number } | null = null;
  private aiRockSkipped = new Set<number>();
  private huntWorld: HuntWorld | null = null;
  private valleyHuntWorld: HuntWorld | null = null;
  /** The squirrels along the valley road, kept for the way home; when the next one is put out on the road, and how many have been. */
  private roadCritters: Squirrel[] | null = null;
  /** Which leg of the Snowcat Night the squirrels along the way were planted for. */
  private catCrittersLeg: string | null = null;
  private critterAlong = new Map<number, number>();
  private dartIn = 3;
  private darts = 0;
  /** Moxie takes point: which play of the seed this is, and the small things the rescue keeps between ticks. */
  private readonly pointDay: boolean;
  private readonly roadDay: boolean;
  /** A road run after dark, up the River Road to three buried cars (night-road.ts). Set together with `roadDay`. */
  private readonly nightDay: boolean;
  /** The Snowcat Night: up the East Road in the machine, a rescue on the slide, a night in it and the drive down. */
  private readonly catDay: boolean;
  private catWorld: SnowcatWorld | null = null;
  private catWarnedAt = -Infinity;
  private catTold = new Set<string>();
  /** The road a road run is driven along. */
  readonly course: RoadCourse;
  private barkHeld = false;
  private barkedAt = -Infinity;
  private moxieDug = 0;
  private castAt = 0;
  private digBeats = new Map<number, number>();
  /** The air search: which way along the tree line the aircraft set out (1 east, -1 west), and whether it has turned for home. */
  private sweepOut = 1;
  private sweepTurned = false;
  /** Whose hole Moxie has her paws in, the press that started it, and how hard the stick is over. */
  private moxieHelp: number | null = null;
  /** How long she has stood still at a marked place under the player's hands: long enough and she starts digging unasked. */
  private helpSettle = 0;
  private helpTold = false;
  /** In the bonus round after a rescue: whoever is played has been off down to the timber. */
  private bonusAway = false;
  private digPress = false;
  private digHeld = false;
  private dogStick = 0;
  private readonly riders: Rider[];
  /** Moxie's leap or dive under way while she follows on her own (see dog-moves.ts), and when she may dive again. */
  private dogMove: DogMove | null = null;
  private dogDiveAt = 0;
  /** The Lead's line as Moxie reads it, when she last barked it, how long it has been clear, and where she has checked him. */
  private leadDrift: Vec | null = null;
  private guardBarkAt = -Infinity;
  private guardClear = 0;
  private guardChecks = new Map<string, number>();
  private dogDives = 0;
  private legs: Leg[] = [];
  private trail: Vec[] = [];
  private trailArc: number[] = [];
  private leadArc = 0;
  private doorClock = 0;
  /** The run's own measures. */
  private runStart = 0;
  private moxieLast: Vec | null = null;
  private rimReleased = false;
  private gatheredAt = new Set<string>();
  private stopArc: number[] = [];
  /** The guest a rescue is about, and the leg that takes them home. */
  private extractionGuest: number | null = null;
  private patientAboard = false;
  private reconFlown = false;
  /** The Lead stopped above a feature, looking at it, and for how long. */
  private leadScoping: { id: string; seconds: number } | null = null;
  /** When the Lead stopped at the current regroup, for how long the group took to gather. */
  private stoppedAt: { stop: string; at: number } | null = null;
  private warnedAt = -Infinity;

  constructor(seed: string, opts: { learned?: readonly ExplanationId[]; attempt?: number } = {}) {
    super(seed);
    const s = this.state;
    this.defs = heliGuests(seed);
    this.conditions = wildConditions(seed);
    this.titanDay = isTitanDay(seed);
    this.tomasDay = isTomasDay(seed) || this.titanDay;
    this.moxieDay = isMoxieDay(seed);
    this.roadDay = isRoadDay(seed);
    this.nightDay = isNightDay(seed);
    this.course = this.nightDay ? RIVER_COURSE : VALLEY_COURSE;
    // A road run is a rescue with Moxie on point as well: what differs is how they get there and who digs.
    this.catDay = isCatDay(seed);
    this.pointDay = isPointDay(seed) || this.roadDay || this.catDay;
    this.riders = this.defs.map(() => ({ ride: null, arc: 0, stuck: 0, alone: 0, strain: 0, walkTo: null, hereAtStop: false, call: null, waiting: 0, riding: 0, hard: 0, tweaked: false, called: new Set<string>() }));
    s.guests = [];
    s.liftRunning = false;
    s.phase = 'heli-drop';
    s.radio.length = 0;
    s.player.pos = nearestClear(add(HELIPAD.muster, { x: -70, y: 40 }));
    s.player.facing = normalize(sub(HELIPAD.pos, s.player.pos));
    s.player.mode = 'foot';
    s.player.ride = null;
    s.moxie.pos = nearestClear(add(s.player.pos, { x: -16, y: 12 }));
    s.tomas.pos = { ...HELIPAD.radio };
    s.tomas.facing = { x: 1, y: 0 };
    s.tomas.status = 'Base radio at the helipad';
    s.heli.state = 'standby';
    const resort = heliSky(seed, 'resort', 0);
    const wild = heliSky(seed, 'wild', 0);
    s.heliDrop = {
      stage: 'helipad',
      region: 'resort',
      hour: tripHour(0),
      tripSeconds: 0,
      guests: this.defs.map((d) => ({
        id: d.id, name: d.name, kind: d.kind, ability: d.ability, note: d.note, outfit: d.outfit, look: d.look, mode: 'arriving', region: 'resort',
        pos: { ...d.arrives }, facing: normalize(sub(HELIPAD.muster, d.arrives)), speed: 0, seat: null, checks: newGuestChecks(d), met: false,
      })),
      checklist: { guests: [], moxieReady: false, briefing: false, boarded: false },
      explanation: null,
      learned: [...(opts.learned ?? [])],
      heli: {
        region: 'resort', pos: { ...HELIPAD.pos }, heading: Math.atan2(HELIPAD.facing.y, HELIPAD.facing.x), agl: 0, altitude: groundUnder('resort', HELIPAD.pos),
        speed: 0, phase: 'parked', rotor: 0, doorOpen: true, at: 'helipad', dest: 'On the resort pad', transit: null, fuel: FUEL.capacity,
        status: 'On the pad, doors open', hold: null, seats: SEAT_OFFSETS.map(() => null),
      },
      camera: 'exterior',
      dialogue: null,
      recon: { flown: false, fang: 'unseen', spine: 'unseen', rim: 'unseen' },
      authorised: false,
      routes: [],
      route: null,
      drops: 0,
      order: 'follow',
      spacing: 'together',
      stopIndex: 0,
      regroup: null,
      decision: null,
      decisions: [],
      incidents: [],
      extraction: null,
      skies: { resort, wild },
      lzs: landingZoneStatus(wild),
      bonus: 'pending',
      bonusReason: null,
      runs: [],
      current: null,
      completion: null,
      results: null,
      base: 'Tomas on base radio at the helipad',
      leadAboard: false,
      moxieAboard: false,
      aiLead: '',
      freeride: { leadership: newLeadership(), lastTrick: null, lastCall: null, warning: null, shown: [], assist: [], fatal: null, cleanLine: null },
      tomasDay: this.tomasDay,
      tomas: null,
      moxieDay: this.moxieDay,
      hunt: null,
      pointDay: this.pointDay,
      road: null,
      cat: null,
      titan: this.titanDay ? newTitanDay() : null,
      replay: null,
      tumble: null,
      guard: null,
      replays: { played: 0, landings: 0, crashes: 0, dry: 0 },
      point: this.catDay ? catPointState(seed, opts.attempt ?? 0) : this.nightDay ? newCarsState(seed, opts.attempt ?? 0) : this.roadDay ? withRegion(WILD_TERRAIN, () => newWellsState(seed, opts.attempt ?? 0, wildPointWorld(), LANDING_ZONES['valley-lz'].pos, WILD_TERRAIN.scenery().filter((q) => q.kind !== 'rock').map((q) => q.pos)))
        : this.pointDay ? newPointState(seed, opts.attempt ?? 0, wildPointWorld(), HELIPAD.pos) : null,
    };
    // The checklist reads the same objects the guests carry, so a fix shows everywhere at once.
    this.hd.checklist.guests = this.hd.guests.map((g) => g.checks);
    if (this.titanDay) {
      this.startTitanDay();
    } else if (this.tomasDay) {
      // Tomas is crew, on his day off: at the pad already, his own kit checked. Ines runs base radio today.
      const tomas = this.hd.guests[0];
      tomas.met = true;
      tomas.mode = 'waiting';
      tomas.checks.present = true;
      for (const item of GEAR_CHECKS) {
        tomas.checks[item] = 'ready';
        tomas.checks.findings[item] = 'Checked by Tomas himself';
      }
      this.hd.base = 'Ines on base radio at the helipad';
      s.tomas.status = 'Riding with you today';
      this.syncGuests();
      this.say('Tomas', `Day off, Lead! You, me and Moxie on the Wild Mountain. I’m not waiting for anybody today: keep up, and be at the copter right behind me.`, 'info');
      this.say('Ines', `Morning both. I’ve got base radio. ${this.hd.skies.resort.label} here. Ready Moxie, take Kai’s briefing and board.`, 'info');
    } else if (this.moxieDay) {
      // Nobody to check in. The Lead's own kit and Moxie's harness were seen to over breakfast, and Kai has said his piece.
      this.hd.checklist.moxieReady = true;
      this.hd.checklist.briefing = true;
      this.syncGuests();
      this.startAs('moxie');
      this.say('Lead', `Day off, Moxie. Just you and me on the Wild Mountain. I’ve ${HUNT.flags} rocks to flag on the way down; the squirrels are all yours.`, 'info');
      this.say('Kai', 'Doors are open. Run on over and load up, Moxie.', 'info');
    } else if (this.catDay) {
      withRegion(WILD_TERRAIN, () => this.startCatNight(seed, opts.attempt ?? 0));
    } else if (this.roadDay) {
      // A call-out by road: nobody to check in and nothing to brief. The sled is running at the top of the valley road.
      const hd = this.hd;
      hd.checklist.moxieReady = true;
      hd.checklist.briefing = true;
      hd.base = 'Ines on base radio at the resort';
      s.tomas.status = 'Bringing the snowcat down the valley road';
      s.cat.status = 'On the valley road, ten minutes out';
      hd.hour = POINT.hour;
      hd.heli.status = 'Grounded: the ceiling is on the deck';
      hd.heli.doorOpen = false;
      this.syncGuests();
      hd.stage = 'road-out';
      hd.region = this.course.id;
      hd.road = newRoadState(this.course.length, this.course.start.s, this.nightDay ? NIGHT_PARKED : add(LANDING_ZONES['valley-lz'].pos, { x: -44, y: 26 }));
      if (this.nightDay) {
        if (hd.road.scene) Object.assign(hd.road.scene, { title: NIGHT_SCENES.depart.title, lines: [...NIGHT_SCENES.depart.lines] });
        s.tomas.status = 'Bringing the snowcat up the River Road';
        s.cat.status = 'On the River Road, ten minutes out';
        hd.heli.status = 'Grounded: dark, and snowing hard';
      }
      this.seatRoadSled(this.course.start.s, 1);
      if (this.nightDay) {
        const p = hd.point as PointState;
        this.say('Ines', `Emergency! A slide has come down across the River Road and taken three cars off it, down toward the river. One driver got a call out before the line went: ${peopleIn(p.victims)} people in the three of them, all alive under the snow. The road is the only way in.`, 'warn');
        this.say('Kai', 'I can’t lift in this, and not in the dark.', 'warn');
        this.say('Tomas', `I’m rolling in the snowcat now, but it’s ${Math.round(ROAD_RUN.seconds / 60)} minutes up that road. Take the fast sled, and put the headlight on: it will be night before you are there.`, 'warn');
        this.say('Lead', 'Up you get, Moxie. Hold on.', 'info');
      } else {
        this.say('Ines', 'Call-out! Four riders overdue at the foot of the Wild Mountain. Rafe got through on a radio: all four are down in tree wells in the timber round the Valley Pickup. No transceivers, no shovels. They have whistles.', 'warn');
        this.say('Kai', 'I can’t lift in this. The ceiling is on the deck.', 'warn');
        this.say('Tomas', `I’m rolling in the snowcat now, but it’s ${Math.round(ROAD_RUN.seconds / 60)} minutes down the valley road. Take the new sled: flat out it’s two.`, 'warn');
        this.say('Lead', 'Up you get, Moxie. Hold on.', 'info');
      }
    } else if (this.pointDay) {
      // A call-out. Tomas is crew and at the aircraft already, the kit is on the sleds, and there is nothing to brief
      // that Kai has not said on the run across the pad.
      const tomas = this.hd.guests[0];
      tomas.met = true;
      tomas.mode = 'waiting';
      tomas.checks.present = true;
      for (const item of GEAR_CHECKS) {
        tomas.checks[item] = 'ready';
        tomas.checks.findings[item] = 'Checked by Tomas himself';
      }
      this.hd.checklist.moxieReady = true;
      this.hd.checklist.briefing = true;
      this.hd.base = 'Ines on base radio at the helipad';
      s.tomas.status = 'On the rescue with you';
      this.hd.hour = POINT.hour;
      this.syncGuests();
      this.startAs('moxie');
      this.say('Ines', `Call-out! Four snowboarders overdue on the Wild Mountain: no guide, no transceivers, no shovels. One of them, Rafe, got through on a radio: a slide took all four, somewhere just above the tree line. He can’t say where.`, 'warn');
      this.say('Ines', 'Two of the others have whistles. The fourth has nothing but her voice.', 'warn');
      this.say('Kai', `It’s snowing hard over there and getting worse. I can give you ${Math.round(POINT.seconds / 60)} minutes over the mountain, no more. Load up!`, 'warn');
      this.say('Lead', 'Nobody finds them without a transceiver but you, Moxie. You take point. Tomas and I dig where you mark, a sled each.', 'info');
    } else {
      this.syncGuests();
      this.say('Tomas', `Morning, Lead. Heli day: four booked for the Wild Mountain. I’m on base radio at the helipad. ${this.hd.skies.resort.label} here.`, 'info');
      this.explain('meet');
    }
    // One boundary for the region: every call from outside (the app, the input layer, a test) runs with this
    // sim's mountain active, so an inherited command (probe, dig, step out of the skis, what the interact key
    // offers) asks the Wild Mountain's terrain when the Lead is on it, and the resort's when not. Nothing is left
    // active between calls, so another sim in the same page always sees the resort.
    return new Proxy(this, {
      get(target, key) {
        const value = Reflect.get(target, key, target) as unknown;
        if (typeof value !== 'function' || key === 'constructor') return value;
        return (...args: unknown[]) => withRegion(regionTerrain(target.hd.region), () => (value as (...a: unknown[]) => unknown).apply(target, args));
      },
      set(target, key, value) {
        return Reflect.set(target, key, value, target);
      },
    });
  }

  /** Who is in the patient seat on the way to the resort, after the search is closed. */
  private patientName: string | null = null;

  get hd(): HeliDropState {
    return this.state.heliDrop as HeliDropState;
  }

  protected override transitions(): Record<Phase, readonly Phase[]> {
    return HELI_DROP_TRANSITIONS;
  }

  /** The conditions the seed set: for tests and the debrief, never shown before they are seen. */
  get truth(): WildConditions {
    return this.conditions;
  }

  // =====================================================================================
  // Explanations
  // =====================================================================================

  private explain(id: ExplanationId): void {
    // A call-out is no time for a card about how a guided day works.
    if (this.pointDay) return;
    if (this.hd.learned.includes(id) || this.hd.explanation?.id === id) return;
    this.hd.explanation = { id, ...EXPLANATIONS[id] };
  }

  /** Close the explanation card. Read or skipped, it is learned: it will not come up again. The check it explains still has to be done. */
  dismissExplanation(): void {
    const e = this.hd.explanation;
    if (!e) return;
    if (!this.hd.learned.includes(e.id)) this.hd.learned.push(e.id);
    this.hd.explanation = null;
  }

  // =====================================================================================
  // The helipad: meet, check, Moxie, briefing, board
  // =====================================================================================

  private guestNear(range = HELI.reach, toCheck = false): HeliGuestView | null {
    let best: HeliGuestView | null = null;
    for (const g of this.hd.guests) {
      if (g.mode !== 'waiting' && g.mode !== 'arriving') continue;
      if (toCheck && g.met && GEAR_CHECKS.every((c) => g.checks[c] === 'ready')) continue;
      const d = dist(g.pos, this.state.player.pos);
      if (d <= range && (!best || d < dist(best.pos, this.state.player.pos))) best = g;
    }
    return best;
  }

  private atPad(): string | null {
    if (this.hd.stage !== 'helipad') return 'Only at the resort helipad';
    if (this.state.control.owner !== 'lead') return 'Switch to the Lead';
    return null;
  }

  checkMeet(id: number): string | null {
    const blocked = this.atPad();
    if (blocked) return blocked;
    const g = this.hd.guests[id];
    if (!g) return 'No such guest';
    if (g.met) return `${g.name} is already here`;
    if (dist(g.pos, this.state.player.pos) > HELI.reach) return `Walk over to ${g.name.split(' ')[0]}`;
    return null;
  }

  meetGuest(id: number): Result {
    const reason = this.checkMeet(id);
    if (reason) return no(reason);
    const g = this.hd.guests[id];
    g.met = true;
    g.checks.present = true;
    if (g.mode === 'arriving') g.mode = 'waiting';
    const here = this.hd.guests.filter((x) => x.met).length;
    this.toast(`${g.name} checked in · ${here} of 4`, 'good');
    this.log('crew', `Met ${g.name} at the helipad (${here} of 4).`);
    if (here === 4) {
      this.say('Lead', 'All four here. Transceivers, helmets, radios.', 'info');
      this.explain('transceiver');
    }
    return OK;
  }

  /**
   * Check a guest in, in one go: meet them, look at each piece of kit, and put right on the spot whatever is wrong,
   * looking again after each fix. What was found and fixed is read out, and every step is in the log as before.
   */
  checkIn(id: number): Result {
    const g = this.hd.guests[id];
    if (!g) return no('No such guest');
    if (!g.met) {
      const r = this.checkMeet(id);
      if (r) return no(r);
    } else if (dist(g.pos, this.state.player.pos) > HELI.reach) return no(`Walk over to ${g.name.split(' ')[0]}`);
    if (this.atPad()) return no(this.atPad()!);
    const first = g.name.split(' ')[0];
    if (!g.met) {
      g.met = true;
      g.checks.present = true;
      if (g.mode === 'arriving') g.mode = 'waiting';
      this.log('crew', `Met ${g.name} at the helipad (${this.hd.guests.filter((x) => x.met).length} of 4).`);
    }
    const fixed: string[] = [];
    for (const item of GEAR_CHECKS) {
      if (g.checks[item] === 'ready') continue;
      if (g.checks[item] === 'unchecked') {
        const out = inspect(g.checks, item);
        g.checks[item] = out.status;
        g.checks.findings[item] = out.finding;
        this.log('crew', `${item[0].toUpperCase()}${item.slice(1)} check, ${g.name}: ${out.finding}.`);
      }
      if (g.checks[item] === 'fault') {
        const done = fix(g.checks, item);
        const out = inspect(g.checks, item);
        g.checks[item] = out.status;
        g.checks.findings[item] = out.finding;
        fixed.push(done);
        this.log('crew', `${g.name}: ${done}. Rechecked: ${out.finding}.`);
      }
    }
    const ready = GEAR_CHECKS.every((item) => g.checks[item] === 'ready');
    const here = this.hd.guests.filter((x) => x.met && GEAR_CHECKS.every((item) => x.checks[item] === 'ready')).length;
    this.toast(`${first} checked in${fixed.length ? ` · ${fixed.join(' · ')}` : ' · transceiver, helmet, radio all good'} · ${here} of 4 ready`, ready ? 'good' : 'warn');
    this.explain('transceiver');
    if (here === 4) this.say('Lead', 'All four checked in. To the aircraft.', 'info');
    return OK;
  }

  checkGearItem(id: number, item: GearCheck): string | null {
    const blocked = this.atPad();
    if (blocked) return blocked;
    const g = this.hd.guests[id];
    if (!g?.met) return 'Meet the guest first';
    if (g.checks[item] === 'ready') return 'Already checked';
    if (g.checks[item] === 'fault') return `Fix it first: ${g.checks.findings[item]}`;
    if (dist(g.pos, this.state.player.pos) > HELI.reach) return `Walk over to ${g.name.split(' ')[0]}`;
    return null;
  }

  /** Look at one piece of a guest's kit. A transceiver check says nothing about GPS tracking: that is the flight's. */
  checkGuest(id: number, item: GearCheck): Result {
    const reason = this.checkGearItem(id, item);
    if (reason) return no(reason);
    const g = this.hd.guests[id];
    const out = inspect(g.checks, item);
    g.checks[item] = out.status;
    g.checks.findings[item] = out.finding;
    this.explain(item);
    this.toast(`${g.name.split(' ')[0]} · ${item}: ${out.finding}`, out.status === 'ready' ? 'good' : 'warn');
    this.log('crew', `${item[0].toUpperCase()}${item.slice(1)} check, ${g.name}: ${out.finding}.`);
    return OK;
  }

  checkFix(id: number, item: GearCheck): string | null {
    const blocked = this.atPad();
    if (blocked) return blocked;
    const g = this.hd.guests[id];
    if (!g || g.checks[item] !== 'fault') return 'Nothing to fix';
    if (dist(g.pos, this.state.player.pos) > HELI.reach) return `Walk over to ${g.name.split(' ')[0]}`;
    return null;
  }

  /** Put a fault right, then look again: a fixed item is only ready once it passes. */
  fixGuest(id: number, item: GearCheck): Result {
    const reason = this.checkFix(id, item);
    if (reason) return no(reason);
    const g = this.hd.guests[id];
    const done = fix(g.checks, item);
    const out = inspect(g.checks, item);
    g.checks[item] = out.status;
    g.checks.findings[item] = out.finding;
    this.toast(`${g.name.split(' ')[0]} · ${done}`, 'good');
    this.log('crew', `${g.name}: ${done}. Rechecked: ${out.finding}.`);
    return OK;
  }

  checkMoxieReady(): string | null {
    const blocked = this.atPad();
    if (blocked) return blocked;
    if (this.hd.checklist.moxieReady) return 'Moxie is ready';
    if (dist(this.state.moxie.pos, this.state.player.pos) > HELI.reach) return 'Call Moxie to you';
    return null;
  }

  readyMoxie(): Result {
    const reason = this.checkMoxieReady();
    if (reason) return no(reason);
    this.hd.checklist.moxieReady = true;
    this.explain('moxie');
    this.toast('Moxie · harness on, cabin lead clipped', 'good');
    this.log('crew', 'Moxie harnessed for the cabin.');
    return OK;
  }

  private nearAircraft(): boolean {
    const h = this.hd.heli;
    return h.region === this.hd.region && dist(h.pos, this.state.player.pos) <= HELI.aircraftReach;
  }

  checkBriefing(): string | null {
    const blocked = this.atPad();
    if (blocked) return blocked;
    if (this.hd.checklist.briefing) return 'Briefing done';
    if (this.hd.guests.some((g) => !g.met)) return 'Meet the whole group first';
    if (!this.nearAircraft()) return 'Walk to the helicopter';
    return null;
  }

  /** The pilot's safety briefing. Its explanation can be skipped; the briefing itself is still received and recorded. */
  takeBriefing(): Result {
    const reason = this.checkBriefing();
    if (reason) return no(reason);
    this.hd.checklist.briefing = true;
    this.explain('briefing');
    this.say('Kai', 'Front of the aircraft, where I can see you. Nobody uphill of the disc, nobody past the tail. Boards and skis to me for the basket.', 'info');
    this.log('crew', 'Pilot safety briefing received by the group.');
    return OK;
  }

  checkBoard(): string | null {
    const blocked = this.atPad();
    if (blocked) return blocked;
    if (!this.nearAircraft()) return 'Walk to the helicopter';
    const block = departureBlock({ ...this.hd.checklist, boarded: true }, this.hd.guests.map((g) => g.name));
    return block;
  }

  /**
   * What stands between the Lead at the aircraft and boarding, when the briefing and Moxie's harness are done on the
   * way aboard: only the guests' own check-in.
   */
  checkBoardNow(): string | null {
    const blocked = this.atPad();
    if (blocked) return blocked;
    const waiting = this.hd.guests.find((g) => !g.met || GEAR_CHECKS.some((item) => g.checks[item] !== 'ready'));
    if (waiting) return `Check in ${waiting.name.split(' ')[0]} first`;
    if (!this.nearAircraft()) return 'Walk to the helicopter';
    return null;
  }

  /**
   * At the aircraft with everyone checked in: Kai's briefing, Moxie's harness, and aboard, in one. Each is still
   * done and recorded; nothing is skipped.
   */
  boardNow(): Result {
    const reason = this.checkBoardNow();
    if (reason) return no(reason);
    if (!this.hd.checklist.briefing) {
      this.hd.checklist.briefing = true;
      this.say('Kai', 'Front of the aircraft, where I can see you. Nobody uphill of the disc, nobody past the tail. Boards and skis to me for the basket.', 'info');
      this.log('crew', 'Pilot safety briefing received by the group.');
    }
    if (!this.hd.checklist.moxieReady) {
      this.hd.checklist.moxieReady = true;
      this.log('crew', 'Moxie harnessed for the cabin.');
    }
    return this.board();
  }

  /** Guests board first, one at a time, then Moxie, then the Lead. The aircraft lifts when the weather lets it. */
  board(): Result {
    const reason = this.checkBoard();
    if (reason) return no(reason);
    this.explain('boarding');
    // Skis and boards off and carried: everyone walks to the door.
    const p = this.state.player;
    p.mode = 'foot';
    p.ride = null;
    p.hike = null;
    p.moveTarget = null;
    for (const g of this.hd.guests) g.mode = 'boarding';
    this.doorClock = 0;
    this.hd.stage = 'flight-out';
    this.state.player.channel = null;
    this.legs = [];
    this.say('Kai', 'Load from the left door. One at a time.', 'info');
    return OK;
  }

  // =====================================================================================
  // Flight
  // =====================================================================================

  private seatPos(seat: number): Vec {
    const h = this.hd.heli;
    return add(h.pos, rotate(scale(SEAT_OFFSETS[seat], CRAFT.size), h.heading));
  }

  private door(): Vec {
    const h = this.hd.heli;
    return add(h.pos, rotate({ x: 0, y: -13 * CRAFT.size }, h.heading));
  }

  private firstFreeSeat(): number {
    return this.hd.heli.seats.findIndex((x, i) => x === null && i < 4);
  }

  /** Every passenger is in a seat: the doors can close and the aircraft can go. */
  private allAboard(): boolean {
    const h = this.hd;
    const guests = h.guests.filter((g) => g.mode !== 'evacuated' && g.mode !== 'patient' && g.mode !== 'buried');
    return guests.every((g) => g.mode === 'seated') && h.moxieAboard && h.leadAboard;
  }

  /** Walk everyone in through the door, one at a time. */
  private stepBoarding(dt: number): boolean {
    const h = this.hd;
    this.doorClock -= dt;
    const door = this.door();
    // On Titan Mountain the party skates over to the aircraft together, and takes its turn at the door: the way round
    // to it past the front of the basket and over the skid, never through the basket or the hull (titanDoorStep).
    const titan = this.titanDay;
    const pace = titan ? TITAN_DAY.skate : HELI.walk;
    const toward = (p: Vec): Vec => (titan ? this.towardDoor(p) : door);
    for (const g of h.guests) {
      if (g.mode !== 'boarding') continue;
      const aim = toward(g.pos);
      const from = g.pos;
      g.pos = this.walk(from, aim, dt, pace);
      g.facing = normalize(sub(aim, from));
      if (dist(g.pos, door) < 4 && this.doorClock <= 0) {
        const seat = this.firstFreeSeat();
        h.heli.seats[seat] = g.id;
        g.seat = seat;
        g.mode = 'seated';
        if (titan && g === h.guests[0]) this.state.tomas.status = 'In the copter, buckled in';
        this.doorClock = HELI.doorEvery;
        this.emit({ kind: 'heli', cue: 'door', strength: 0.3 });
        break;
      }
    }
    const guestsIn = h.guests.every((g) => g.mode !== 'boarding');
    const s = this.state;
    if (titan) this.queueForDoor(door, guestsIn, dt);
    if (guestsIn && !h.moxieAboard) {
      const from = s.moxie.pos;
      // Called in from wherever she is: at a run while she is far off, at the party's walk over the last of it.
      // On Titan Mountain she trots over at the Lead's side at her run; elsewhere she is called in flat out from far off.
      const far = dist(from, door) > HELI.aircraftReach * 1.5;
      const aim = toward(from);
      s.moxie.pos = this.walk(from, aim, dt, titan ? (far ? TITAN_DAY.boardRun : TITAN_DAY.skate) : far ? HELI.moxieCalled : HELI.walk * 1.2);
      s.moxie.moving = dist(from, s.moxie.pos) > 0.01;
      if (s.moxie.moving) s.moxie.facing = normalize(sub(aim, from));
      if (dist(s.moxie.pos, door) < 5 && this.doorClock <= 0) {
        s.moxie.moving = false;
        s.moxie.cue = '';
        h.moxieAboard = true;
        h.heli.seats[SEAT.moxie] = 'moxie';
        this.doorClock = HELI.doorEvery;
      }
    }
    if (guestsIn && h.moxieAboard && !h.leadAboard) {
      // Out of the skis or off the board at the skids, and walked aboard.
      if (s.player.mode === 'ski') {
        s.player.mode = 'foot';
        s.player.ride = null;
        s.player.hike = null;
      }
      const from = s.player.pos;
      const aim = toward(from);
      s.player.pos = this.walk(from, aim, dt, pace);
      s.player.moving = dist(from, s.player.pos) > 0.01;
      if (s.player.moving) s.player.facing = normalize(sub(aim, from));
      if (dist(s.player.pos, door) < 5 && this.doorClock <= 0) {
        s.player.moving = false;
        h.leadAboard = true;
        h.heli.seats[SEAT.lead] = 'lead';
        s.player.mode = 'foot';
        s.player.ride = null;
        s.player.hike = null;
      }
    }
    return this.allAboard();
  }

  /**
   * Titan Mountain: while Tomas is still on his way in, the Lead skates over and Moxie lopes at the Lead's side, round
   * the aircraft to the front of the door (titanQueueStep), and both wait out there until it is their turn.
   */
  private queueForDoor(door: Vec, guestsIn: boolean, dt: number): void {
    const h = this.hd;
    const s = this.state;
    const Q = TITAN_DOORWAY.queue;
    const lead = this.onCraft(Q.lead);
    if (!h.leadAboard && !(guestsIn && h.moxieAboard) && dist(s.player.pos, lead) > 1) {
      if (s.player.mode === 'ski') {
        s.player.mode = 'foot';
        s.player.ride = null;
        s.player.hike = null;
      }
      const from = s.player.pos;
      const to = this.onCraft(titanQueueStep(this.craftAxes(from), Q.lead));
      s.player.pos = this.walk(from, to, dt, TITAN_DAY.skate);
      s.player.moving = dist(from, s.player.pos) > 0.01;
      if (s.player.moving) s.player.facing = normalize(sub(to, from));
      else s.player.facing = normalize(sub(door, from));
    }
    const moxie = this.onCraft(Q.moxie);
    if (!h.moxieAboard && !guestsIn && dist(s.moxie.pos, moxie) > 1) {
      const from = s.moxie.pos;
      const to = this.onCraft(titanQueueStep(this.craftAxes(from), Q.moxie));
      const far = dist(from, moxie);
      s.moxie.pos = this.walk(from, to, dt, far > 60 ? TITAN_DAY.boardRun : TITAN_DAY.skate);
      s.moxie.moving = dist(from, s.moxie.pos) > 0.01;
      if (s.moxie.moving) s.moxie.facing = normalize(sub(to, from));
    } else if (!h.moxieAboard && !guestsIn) s.moxie.moving = false;
  }

  /** A point given in the aircraft's own axes and units (x to the nose, y to its left: TITAN_DOORWAY's), on the map. */
  private onCraft(p: Vec): Vec {
    return this.byCraft(p.x, -p.y);
  }

  /** Where a point on the map is in the aircraft's own axes and units: x to the nose, y to its left (TITAN_DOORWAY's). */
  private craftAxes(p: Vec): Vec {
    const h = this.hd.heli;
    const d = rotate(sub(p, h.pos), -h.heading);
    return { x: d.x / CRAFT.size, y: -d.y / CRAFT.size };
  }

  /** The next point on the way to the door round the aircraft from `p`, on the map: titanDoorStep. */
  private towardDoor(p: Vec): Vec {
    return this.onCraft(titanDoorStep(this.craftAxes(p)));
  }

  private walk(from: Vec, to: Vec, dt: number, speed: number = HELI.walk): Vec {
    const gap = dist(from, to);
    if (gap < 0.01) return { ...to };
    return lerp(from, to, Math.min(1, (speed * dt) / gap));
  }

  /** Pin everyone aboard to their seat as the aircraft moves. */
  private pinAboard(): void {
    const h = this.hd;
    const s = this.state;
    for (const g of h.guests) {
      if (g.mode === 'seated' && g.seat !== null) {
        g.pos = this.seatPos(g.seat);
        g.region = h.heli.region === 'transit' ? g.region : h.heli.region;
      }
    }
    if (h.moxieAboard) s.moxie.pos = this.seatPos(SEAT.moxie);
    if (h.leadAboard) {
      s.player.pos = this.seatPos(SEAT.lead);
      s.player.facing = { x: Math.cos(h.heli.heading), y: Math.sin(h.heli.heading) };
    }
    if (this.patientAboard && s.patient) s.patient.pos = this.seatPos(SEAT.patient);
  }

  private plan(...legs: Leg[]): void {
    this.legs.push(...legs);
  }

  private get flying(): boolean {
    return this.legs.length > 0;
  }

  /** The aircraft follows its plan one leg at a time. It never jumps: it flies, climbs, hovers, lands. */
  private stepCraft(dt: number): void {
    const h = this.hd.heli;
    const held = h.hold;
    this.flyLeg(dt);
    // A hold beginning is felt once, as the pilot says it.
    if (h.hold && !held) this.emit({ kind: 'heli', cue: 'hold', at: { ...h.pos }, strength: 0.6 });
  }

  /**
   * How far the aircraft still has to fly before it crosses to the other mountain: 0 while it is crossing, null when
   * no crossing is next. For the picture only (the flurry it flies into); nothing in the rules reads it.
   */
  crossingAhead(): number | null {
    const [leg, next] = this.legs;
    if (leg?.kind === 'transit') return 0;
    if (leg?.kind !== 'fly' || next?.kind !== 'transit' || !leg.path.length) return null;
    let far = dist(this.hd.heli.pos, leg.path[0]);
    for (let i = 1; i < leg.path.length; i++) far += dist(leg.path[i - 1], leg.path[i]);
    return far;
  }

  private flyLeg(dt: number): void {
    const h = this.hd.heli;
    const leg = this.legs[0];
    const burn = (rate: number): void => {
      h.fuel = Math.max(0, h.fuel - rate * dt);
    };
    if (!leg) {
      if (h.phase === 'landed' && h.rotor > 0) burn(FUEL.idlePerSecond);
      return;
    }
    h.hold = null;
    switch (leg.kind) {
      case 'spool': {
        const hold = leg.hold();
        if (hold) {
          h.hold = hold;
          h.status = `Holding on the ground: ${hold}`;
          if (h.rotor > 0) h.rotor = Math.max(0.35, h.rotor - dt / HELI.spindown);
          return;
        }
        h.doorOpen = false;
        h.phase = 'spooling';
        h.status = 'Rotor spooling up';
        if (h.rotor < 0.05) this.emit({ kind: 'heli', cue: 'spool', at: { ...h.pos }, strength: 0.5 });
        h.rotor = Math.min(1, h.rotor + dt / HELI.spool);
        burn(FUEL.idlePerSecond);
        if (h.rotor >= 1) this.legs.shift();
        return;
      }
      case 'climb': {
        if (h.agl < 1) {
          this.emit({ kind: 'heli', cue: 'liftoff', at: { ...h.pos }, strength: 0.8 });
          // Flight following starts with the aircraft: the operator tracks it and everyone in it. The transceivers are untouched.
          const tracked = this.hd.guests.filter((g) => g.mode === 'seated' && g.checks.gps === 'off');
          for (const g of tracked) g.checks.gps = 'tracking';
          if (tracked.length) {
            this.log('crew', 'Flight following on: base is tracking the aircraft and its passengers.');
            this.explain('gps');
          }
        }
        h.phase = 'climbing';
        h.at = null;
        // Straight up off the pad, clear of the timber round it and of the first of its way out before it goes
        // anywhere, so it can fly on from the top of the climb without stopping to climb again.
        const out = this.legs[1]?.kind === 'fly' ? (this.legs[1] as Extract<Leg, { kind: 'fly' }>).path : [];
        const want = Math.max(leg.agl, overTrees(h.region, h.pos), out.length ? treesAlong(h.region, h.pos, out, HELI.canopy.look, false) : 0);
        h.agl = Math.min(want, h.agl + rise(h.agl) * dt);
        h.status = 'Lifting';
        burn(FUEL.flyPerSecond);
        if (h.agl >= want - 0.01) this.legs.shift();
        break;
      }
      case 'fly': {
        h.phase = 'cruise';
        h.status = leg.recon ? 'Recon pass' : `Flying · ${h.dest}`;
        burn(FUEL.flyPerSecond);
        const target = leg.path[0];
        const gap = dist(h.pos, target);
        const final = leg.path.length === 1;
        const want = !final ? leg.speed : leg.end !== undefined ? Math.min(leg.speed, Math.sqrt(leg.end * leg.end + 2 * HELI.accel * HELI.brake * Math.max(0, gap - FLY_THERE))) : Math.min(leg.speed, Math.sqrt(2 * HELI.accel * gap) + 8);
        h.speed += clamp(want - h.speed, -HELI.accel * dt, HELI.accel * dt);
        // Clear of the trees along its way: it climbs for what is coming, and goes no further than it is clear.
        const C = HELI.canopy;
        let step = Math.min(gap, h.speed * dt);
        const next = gap > 0.01 ? overTrees(h.region, add(h.pos, scale(normalize(sub(target, h.pos)), step))) : 0;
        // Past the end of its way only if it flies on from there: not over a pad it comes down on, or hovers over.
        const on = this.legs[1]?.kind === 'fly' || this.legs[1]?.kind === 'transit';
        const high = Math.max(leg.agl, next, treesAlong(h.region, h.pos, leg.path, Math.max(C.look, Math.max(h.speed, leg.speed) * C.ahead), on));
        h.agl += clamp(high - h.agl, -HELI.climbRate * dt, rise(h.agl) * dt);
        if (gap > 0.01 && step > 0 && h.agl < next - 0.5) {
          step = 0;
          h.speed = Math.max(0, h.speed - HELI.accel * 2 * dt);
          h.status = 'Climbing over the timber';
        }
        if (gap > 0.01 && step > 0) {
          const dir = normalize(sub(target, h.pos));
          h.pos = add(h.pos, scale(dir, step));
          const want = Math.atan2(dir.y, dir.x);
          let turn = want - h.heading;
          while (turn > Math.PI) turn -= Math.PI * 2;
          while (turn < -Math.PI) turn += Math.PI * 2;
          h.heading += clamp(turn, -1.6 * dt, 1.6 * dt);
        }
        if (dist(h.pos, target) < FLY_THERE) {
          leg.path.shift();
          if (!leg.path.length) {
            this.legs.shift();
            if (leg.recon) this.finishRecon();
          }
        }
        if (h.speed > 60 && Math.floor(this.state.clock.shift * 2) !== Math.floor((this.state.clock.shift - dt) * 2)) this.emit({ kind: 'heli', cue: 'cruise', at: { ...h.pos }, strength: 0.25 });
        break;
      }
      case 'transit': {
        h.phase = 'transit';
        burn(FUEL.flyPerSecond);
        if (!h.transit) {
          const from = h.region === 'transit' ? 'resort' : h.region;
          h.transit = { from, to: leg.to, progress: 0 };
          h.region = 'transit';
          h.status = `Crossing to ${leg.to === 'wild' ? 'the Wild Mountain' : leg.to === 'titan' ? 'Titan Mountain' : 'the resort'}`;
        }
        h.transit.progress = Math.min(1, h.transit.progress + dt / (leg.seconds ?? HELI.transit));
        if (h.transit.progress >= 1) {
          h.region = leg.to;
          h.transit = null;
          h.pos = { ...leg.entry };
          h.heading = leg.heading;
          h.speed = HELI.cruise;
          // It comes into the picture over the timber, clear of the tallest of it ahead.
          h.agl = Math.max(HELI.cruiseAgl, treesAlong(leg.to, leg.entry, [add(leg.entry, scale({ x: Math.cos(leg.heading), y: Math.sin(leg.heading) }, 1))], HELI.cruise * HELI.canopy.ahead));
          this.legs.shift();
          this.arrivedIn(leg.to);
        }
        break;
      }
      case 'hover': {
        h.phase = 'hover';
        h.speed = Math.max(0, h.speed - HELI.accel * dt);
        const over = overTrees(h.region, h.pos);
        h.agl += clamp(Math.max(HELI.hoverAgl * 2, over) - h.agl, -HELI.climbRate * dt, rise(h.agl) * dt);
        burn(FUEL.flyPerSecond * 0.8);
        const hold = leg.hold?.() ?? null;
        h.hold = hold;
        if (leg.why === 'weather') h.status = hold ? `Holding: ${hold}` : 'Weather clearing';
        if (leg.until()) this.legs.shift();
        break;
      }
      case 'land': {
        const at = this.padPos(leg.at);
        const hold = leg.hold();
        if (hold) {
          h.hold = hold;
          h.phase = 'hover';
          h.status = `Holding off ${leg.at === 'helipad' ? 'the pad' : this.padName(leg.at)}: ${hold}`;
          const over = overTrees(h.region, h.pos);
          h.agl += clamp(Math.max(HELI.hoverAgl * 2, over) - h.agl, -HELI.climbRate * dt, rise(h.agl) * dt);
          burn(FUEL.flyPerSecond * 0.8);
          return;
        }
        h.phase = 'landing';
        h.status = `Landing at ${this.padName(leg.at)}`;
        burn(FUEL.flyPerSecond * 0.7);
        const gap = dist(h.pos, at);
        h.speed = Math.min(30, Math.max(4, gap));
        // On over the timber to the pad, never into it; then straight down into the clearing, faster from high up.
        const toward = gap > 0.5 ? add(h.pos, scale(normalize(sub(at, h.pos)), Math.min(gap, h.speed * dt))) : null;
        const ahead = toward && gap >= 20 ? overTrees(h.region, toward) : 0;
        // Faster the higher it is, slowing to settle as it nears the snow.
        const fall = clamp(h.agl * HELI.canopy.settle, HELI.climbRate * 0.8, HELI.canopy.descend);
        if (gap >= 20) {
          // Up to what the next step asks as well as this one, or it would wait under it for ever; down to it if
          // it is higher than that, coming in.
          const over = Math.max(overTrees(h.region, h.pos), ahead, HELI.hoverAgl);
          h.agl += clamp(over - h.agl, -fall * dt, rise(h.agl) * dt);
        }
        if (toward && (gap < 20 || h.agl >= ahead - 0.5)) h.pos = toward;
        if (gap < 20) h.agl = Math.max(0, h.agl - fall * dt);
        if (h.agl < 25 && h.agl > 0) this.emit({ kind: 'heli', cue: 'downwash', at: { ...h.pos }, strength: 0.4 * (1 - h.agl / 25) });
        if (h.agl <= 0 && gap < 1) {
          h.pos = { ...at };
          h.agl = 0;
          h.speed = 0;
          h.phase = 'landed';
          h.at = leg.at;
          h.doorOpen = true;
          h.status = `On the ground at ${this.padName(leg.at)}`;
          this.emit({ kind: 'heli', cue: 'touchdown', at: { ...h.pos }, strength: 1 });
          // A bench on the mountain is never quite level: the skids settle onto it. Open snow beside a slide still less.
          if (leg.at === 'slide-lz' || (leg.at !== 'helipad' && (isTitanPad(leg.at) ? TITAN_PADS[leg.at] : LANDING_ZONES[leg.at]).exposure >= 0.45)) this.emit({ kind: 'heli', cue: 'skid', at: { ...h.pos }, strength: 0.6 });
          this.legs.shift();
          this.landed(leg.at);
        }
        break;
      }
      case 'spindown': {
        h.phase = 'spindown';
        h.rotor = Math.max(0, h.rotor - dt / HELI.spindown);
        h.status = 'Shutting down';
        if (h.rotor <= 0) {
          h.phase = 'parked';
          h.status = h.at === 'helipad' ? 'On the resort pad' : `Parked at ${h.at && h.at !== 'slide-lz' ? this.padName(h.at) : 'the pad'}`;
          this.emit({ kind: 'heli', cue: 'shutdown', at: { ...h.pos }, strength: 0.4 });
          this.legs.shift();
        }
        return;
      }
    }
    h.altitude = groundUnder(h.region, h.pos) + h.agl;
  }

  private padPos(at: PadId): Vec {
    if (isTitanPad(at)) return TITAN_PADS[at].pos;
    return at === 'helipad' ? HELIPAD.pos : at === 'slide-lz' ? (this.hd.point as PointState).site.lz : LANDING_ZONES[at].pos;
  }

  private padName(at: PadId): string {
    if (isTitanPad(at)) return TITAN_PADS[at].name;
    return at === 'helipad' ? 'the resort pad' : at === 'slide-lz' ? 'the slide' : LANDING_ZONES[at].name;
  }

  /** The first leg out: lift from the pad, climb out east, cross to the Wild Mountain, and ask about a recon pass. */
  private planOutbound(): void {
    const hd = this.hd;
    if (this.titanDay) {
      this.planTitanOutbound();
      return;
    }
    hd.heli.dest = 'the Wild Mountain';
    if (hd.point) {
      // A call-out comes in over the mountain where the search starts: below the tree line, wherever the sweep begins.
      const sweep = sweepPath(hd.point.site, wildPointWorld(), hd.point.attempt);
      const b = WILD_TERRAIN.playBounds;
      const entry = { x: clamp(sweep[0].x, b.minX + 300, b.maxX - 300), y: Math.min(sweep[0].y + 1100, b.maxY - 400) };
      this.plan(
        { kind: 'spool', hold: () => transitHold(this.skyNow('resort'), this.skyNow('wild')) },
        { kind: 'climb', agl: HELI.cruiseAgl },
        { kind: 'fly', path: RESORT_EXIT.map((p) => ({ ...p })), agl: HELI.cruiseAgl, speed: HELI.cruise },
        { kind: 'transit', to: 'wild', entry, heading: Math.atan2(sweep[0].y - entry.y, sweep[0].x - entry.x), seconds: HELI.cut },
      );
      return;
    }
    this.plan(
      { kind: 'spool', hold: () => transitHold(this.skyNow('resort'), this.skyNow('wild')) },
      { kind: 'climb', agl: HELI.cruiseAgl },
      { kind: 'fly', path: RESORT_EXIT.map((p) => ({ ...p })), agl: HELI.cruiseAgl, speed: HELI.cruise },
      ...crossing('wild', { x: 3900, y: 6000 }),
      { kind: 'fly', path: [{ x: 3900, y: 6000 }, { x: 3400, y: 4600 }], agl: HELI.cruiseAgl, speed: HELI.cruise },
      { kind: 'hover', why: 'dialogue', until: () => this.hd.dialogue === null },
    );
  }

  private arrivedIn(region: RegionId): void {
    const hd = this.hd;
    const aboard = hd.leadAboard;
    if (aboard) hd.region = region;
    if (region === 'wild' && aboard) {
      for (const g of hd.guests) if (g.mode === 'seated') g.region = 'wild';
      this.log('crew', 'Over the Wild Mountain.');
      if (hd.point) {
        if (hd.point.phase === 'standby') this.beginAirSearch();
      } else if (hd.drops === 0 && (this.tomasDay || this.moxieDay)) {
        // Tomas has picked the line already and isn't saying: straight up to the summit. On Moxie's day the timber is the only way down she will hear of.
        this.say('Kai', this.moxieDay ? 'Summit Landing. Somebody back there can smell the timber already.' : 'Summit Landing. Tomas says it’s his call today.', 'info');
        this.plan({ kind: 'fly', path: [{ ...SUMMIT_HOVER }], agl: HELI.hoverAgl * 2, speed: HELI.approach });
        this.plan({ kind: 'hover', why: 'route', until: () => this.hd.route !== null || this.hd.stage === 'return-flight', hold: () => lzHold(this.skyNow('wild'), LANDING_ZONES['summit-lz']) });
      } else if (hd.drops === 0 && !this.reconFlown) {
        hd.dialogue = {
          speaker: 'Kai',
          text: 'That’s the Wild Mountain. I can run a recon pass down the Fang and along the Spine on the way up: you get eyes on the couloir and the crest, and it costs us fuel. Or straight up to Summit Landing.',
          options: [
            { id: 'recon', label: 'Fly the recon pass', detail: 'See the couloir, the spine and the bowl rim from the air. Costs fuel.' },
            { id: 'direct', label: 'Straight to the summit', detail: 'Save fuel. The couloir stays unseen and cannot be authorised.' },
          ],
        };
      }
    }
    if (region === 'titan' && aboard) {
      for (const g of hd.guests) if (g.mode === 'seated') g.region = 'titan';
      this.log('crew', 'Over Titan Mountain.');
      this.openTitanBoard();
    }
    if (region === 'resort') {
      hd.heli.dest = 'the resort pad';
    }
  }

  /** Answer the pilot. Each choice changes the flight: what is seen, what fuel is left, which routes open. */
  chooseDialogue(id: string): Result {
    const d = this.hd.dialogue;
    if (!d) return no('Nobody is asking');
    const option = d.options.find((o) => o.id === id);
    if (!option) return no('Not one of the choices');
    const hd = this.hd;
    hd.dialogue = null;
    hd.decisions.push({ stop: 'pilot', choice: option.label, at: this.state.clock.shift });
    if (id === 'recon') {
      this.reconFlown = true;
      this.plan({ kind: 'fly', path: RECON_PATH.map((p) => ({ ...p })), agl: HELI.cruiseAgl * 0.6, speed: HELI.approach, recon: true });
      this.say('Kai', 'Recon pass. Down the Fang Band first.', 'info');
    } else {
      this.say('Kai', 'Straight up, then.', 'info');
    }
    this.plan({ kind: 'fly', path: [{ ...SUMMIT_HOVER }], agl: HELI.hoverAgl * 2, speed: HELI.approach });
    this.plan({ kind: 'hover', why: 'route', until: () => this.hd.route !== null || this.hd.stage === 'return-flight', hold: () => lzHold(this.skyNow('wild'), LANDING_ZONES['summit-lz']) });
    return OK;
  }

  private finishRecon(): void {
    const hd = this.hd;
    hd.recon = seenFromAir(this.conditions);
    this.log('recon', `Recon pass: couloir ${hd.recon.fang}, spine ${hd.recon.spine === 'crust' ? 'wind crust on the crest' : 'firm'}, bowl rim ${hd.recon.rim}.`);
    this.say('Lead', `From the air: the Fang looks ${hd.recon.fang}. ${hd.recon.spine === 'crust' ? 'Wind crust on the spine.' : 'The spine looks firm.'} ${hd.recon.rim === 'loaded' ? 'Slab under the bowl rim.' : 'Bowl rim settled.'}`, 'info');
  }

  /** Over the summit: the route board is open. */
  private get routeBoardOpen(): boolean {
    const leg = this.legs[0];
    return leg?.kind === 'hover' && leg.why === 'route';
  }

  private guestsForRoutes(): { name: string; ability: HeliGuestDef['ability']; aboard: boolean }[] {
    return this.hd.guests.map((g) => ({ name: g.name, ability: g.ability, aboard: g.mode === 'seated' }));
  }

  checkAuthorise(): string | null {
    if (!this.routeBoardOpen) return 'Only from the route board';
    if (this.hd.authorised) return 'Already authorised';
    if (!canAuthoriseCouloir(this.guestsForRoutes(), this.hd.recon, this.skyNow('wild'))) {
      const fang = routeOptions(this.guestsForRoutes(), this.hd.recon, this.skyNow('wild'), true).find((r) => r.id === 'black-fang') as RouteOption;
      return fang.reasons[0] ?? 'Not now';
    }
    return null;
  }

  /** Ask base to authorise the couloir. Granted only when the recon, the group and the weather all allow it. */
  requestAuthorisation(): Result {
    const reason = this.checkAuthorise();
    if (reason) return no(reason);
    this.hd.authorised = true;
    this.hd.routes = routeOptions(this.guestsForRoutes(), this.hd.recon, this.skyNow('wild'), true);
    this.say('Tomas', 'Base copies the recon. Black Fang is authorised for this group, one at a time.', 'good');
    this.log('crew', 'Base authorised Black Fang Couloir after the recon pass.');
    return OK;
  }

  checkRoute(id: WildRouteId): string | null {
    if (!this.routeBoardOpen) return 'The route board opens over the summit';
    const option = this.hd.routes.find((r) => r.id === id);
    if (!option) return 'Unknown route';
    return option.available ? null : option.reasons[0];
  }

  chooseRoute(id: WildRouteId): Result {
    const reason = this.checkRoute(id);
    if (reason) return no(reason);
    const hd = this.hd;
    hd.route = id;
    hd.decisions.push({ stop: 'route', choice: WILD_ROUTES[id].name, at: this.state.clock.shift });
    this.say('Kai', `${WILD_ROUTES[id].name}. Setting down on Summit Landing.`, 'info');
    this.log('crew', `Route chosen: ${WILD_ROUTES[id].name} (${WILD_ROUTES[id].rating}).`);
    this.plan({ kind: 'land', at: 'summit-lz', hold: () => lzHold(this.skyNow('wild'), LANDING_ZONES['summit-lz']) });
    return OK;
  }

  /** Called off over the summit: the weather will not let the aircraft land. Fly everyone home. */
  checkAbort(): string | null {
    if (!this.routeBoardOpen) return 'Only over the summit';
    return null;
  }

  abortDrop(): Result {
    const reason = this.checkAbort();
    if (reason) return no(reason);
    this.log('crew', 'Drop called off over the summit. Flying home.');
    this.say('Lead', 'We’re not dropping today. Take us home, Kai.', 'info');
    this.legs.shift();
    this.planHome(false);
    return OK;
  }

  private landed(at: PadId): void {
    const hd = this.hd;
    const point = hd.point;
    if (point && at !== 'helipad') {
      if (at === 'slide-lz' && hd.leadAboard && point.phase === 'landing') {
        hd.stage = 'drop';
        this.doorClock = 0.6;
        for (const g of hd.guests) if (g.mode === 'seated') g.mode = 'unloading';
      } else if (at === 'slide-lz' && point.lift.phase === 'inbound') {
        point.lift.phase = 'pad';
        if (point.phase === 'rescue') this.say('Kai', nextForLift(point) ? 'Back on the pad. Next one to the door!' : 'Back on the pad, rotor turning. Bring me the next one.', 'info');
      } else if (at === 'valley-lz' && point.lift.phase === 'outbound') {
        point.lift.phase = 'aid';
        point.lift.timer = POINT.unload;
      }
      return;
    }
    if (at === 'slide-lz') return;
    if (at === 'helipad' && hd.titan?.refuel && !hd.leadAboard) {
      this.titanRefuelled();
      return;
    }
    if (isTitanPad(at)) {
      if (at === 'lodge-lz' && hd.titan?.refuel) {
        hd.titan.refuel = false;
        this.say('Kai', 'Back on the lodge pad, tanks full.', 'good');
      }
      if (hd.leadAboard && hd.titan?.pad === at && hd.stage === 'flight-out') {
        hd.stage = 'drop';
        this.doorClock = 0.6;
        for (const g of hd.guests) if (g.mode === 'seated') g.mode = 'unloading';
      } else if (!hd.leadAboard && !this.legs.length) {
        // Down where the party will want it next: shut down and wait.
        this.plan({ kind: 'spindown' });
      }
      return;
    }
    if (at === 'summit-lz' && hd.leadAboard) {
      hd.stage = 'drop';
      this.doorClock = 0.6;
      for (const g of hd.guests) if (g.mode === 'seated') g.mode = 'unloading';
      return;
    }
    if (at === 'valley-lz' && this.extractionGuest === null && this.patientAboard === false && !hd.leadAboard) {
      // Staged for the pickup: shut down and wait.
      this.plan({ kind: 'spindown' });
      return;
    }
    if (at !== 'helipad' && hd.extraction && at === hd.extraction.lz) {
      hd.extraction.status = `On the ground at ${LANDING_ZONES[at].name}. Bring the sled to the door.`;
      this.say('Kai', `On the ground at ${LANDING_ZONES[at].name}. Rotor turning: bring them to the door from the front.`, 'good');
      return;
    }
    if (at === 'helipad' && this.patientAboard) {
      this.handPatientToBase();
      if (!hd.leadAboard) {
        // Back to the valley to wait for the group: refuelled and crossing again.
        hd.heli.fuel = FUEL.capacity;
        this.planToValley();
      }
      return;
    }
    if (at === 'helipad' && hd.leadAboard) {
      hd.stage = 'return-flight';
      this.doorClock = 0.6;
      for (const g of hd.guests) if (g.mode === 'seated') g.mode = 'unloading';
      this.plan({ kind: 'spindown' });
    }
  }

  /** From the drop, or after an extraction: to the valley pickup, to land and wait for the group. */
  private planToValley(): void {
    const h = this.hd.heli;
    h.dest = 'Valley Pickup';
    if (h.region === 'resort' || h.at === 'helipad') {
      this.plan(
        { kind: 'spool', hold: () => transitHold(this.skyNow('resort'), this.skyNow('wild')) },
        { kind: 'climb', agl: HELI.cruiseAgl },
        { kind: 'fly', path: RESORT_EXIT.map((p) => ({ ...p })), agl: HELI.cruiseAgl, speed: HELI.cruise },
        ...crossing('wild', { x: 3000, y: 9000 }),
      );
    } else {
      this.plan({ kind: 'climb', agl: HELI.cruiseAgl * 0.6 });
    }
    this.plan(
      { kind: 'fly', path: [{ x: 3000, y: 9000 }, { x: 2300, y: 9300 }], agl: HELI.cruiseAgl * 0.6, speed: HELI.cruise },
      { kind: 'land', at: 'valley-lz', hold: () => lzHold(this.skyNow('wild'), LANDING_ZONES['valley-lz']) },
    );
  }

  /** Everyone aboard at the valley, or the drop called off: across to the resort and down on the pad. */
  private planHome(spool = true): void {
    this.hd.heli.dest = 'the resort pad';
    this.hd.stage = 'return-flight';
    const titan = this.hd.heli.region === 'titan';
    if (spool) this.plan({ kind: 'spool', hold: () => (this.boardingHome ? 'everyone climbing in' : transitHold(this.skyNow('resort'), this.skyNow(titan ? 'titan' : 'wild'))) }, { kind: 'climb', agl: HELI.cruiseAgl });
    this.plan(
      { kind: 'fly', path: [{ ...(titan ? TITAN_EXIT : WILD_EXIT) }], agl: HELI.cruiseAgl, speed: HELI.cruise },
      ...crossing('resort', RESORT_ENTRY[1]),
      { kind: 'fly', path: RESORT_ENTRY.slice(1).map((p) => ({ ...p })), agl: HELI.cruiseAgl * 0.5, speed: HELI.approach },
      { kind: 'land', at: 'helipad', hold: () => null },
    );
  }

  checkSkip(): string | null {
    if (!this.flying) return 'Nothing to skip';
    const leg = this.legs[0];
    if (leg.kind === 'hover' && leg.why !== 'weather' && !leg.until()) return 'The pilot is waiting for you';
    if (!this.hd.leadAboard) return 'Only aboard';
    const point = this.hd.point;
    if (point && (point.phase === 'air-search' || point.phase === 'landing')) return 'Eyes out: the slide is down there somewhere';
    return null;
  }

  /**
   * Skip to the end of the flight leg. Not a cut: the simulation runs every tick it would have run, faster than
   * it is drawn, so fuel, weather, the clock and where everyone sits are exactly what watching would have left.
   */
  skipFlight(): Result {
    const reason = this.checkSkip();
    if (reason) return no(reason);
    {
      for (let i = 0; i < 4000; i++) {
        const leg = this.legs[0];
        if (!leg || !this.hd.leadAboard) break;
        if (leg.kind === 'hover' && leg.why !== 'weather' && !leg.until()) break;
        if (this.hd.heli.phase === 'landed' && this.legs.length === 0) break;
        this.tick(0.25);
        if (this.hd.stage === 'results' || this.hd.stage === 'drop') break;
      }
    }
    return OK;
  }

  cycleCamera(): FlightCamera {
    const order: FlightCamera[] = ['exterior', 'cabin', 'tactical'];
    this.hd.camera = order[(order.indexOf(this.hd.camera) + 1) % order.length];
    return this.hd.camera;
  }

  // =====================================================================================
  // The drop and the descent
  // =====================================================================================

  private get route(): DropRoute | null {
    if (this.tomasDay && this.tomasRouteNow && (this.hd.route || this.titanDay)) return this.tomasRouteNow;
    return this.hd.route ? WILD_ROUTES[this.hd.route] : null;
  }

  /** Over the summit on a Tomas day: Tomas picks the way down, a different one each lap, and doesn't say which. */
  private tomasPicks(): void {
    const hd = this.hd;
    const line = tomasLineFor(this.scenario.seed, hd.drops + 1);
    this.tomasLine = line;
    this.tomasRouteNow = tomasRoute(line);
    hd.route = line.via ?? null;
    hd.decisions.push({ stop: 'route', choice: line.name, at: this.state.clock.shift });
    this.say('Tomas', line.says, 'info');
    this.say('Kai', 'Setting down on Summit Landing.', 'info');
    this.log('crew', `Lap ${hd.drops + 1} with Tomas: ${line.name}.`);
    this.plan({ kind: 'land', at: 'summit-lz', hold: () => lzHold(this.skyNow('wild'), LANDING_ZONES['summit-lz']) });
  }

  /** Unload at the summit: guests, Moxie, then the Lead. Each steps out of the door and walks clear of the disc. */
  private stepUnloading(dt: number): void {
    const hd = this.hd;
    const s = this.state;
    this.doorClock -= dt;
    const door = this.door();
    const lz = hd.heli.at === 'helipad' ? HELIPAD.pos : LANDING_ZONES[hd.heli.at as LandingZoneId]?.pos ?? hd.heli.pos;
    const away = hd.heli.at === 'helipad' ? HELIPAD.muster : add(lz, { x: -46, y: 30 });
    // On Titan Mountain each steps out over the skid and round the front of the basket to a place clear of it, out on
    // the door's side (titanDoorOut), as they got in; elsewhere they walk to the muster.
    const titan = !!hd.titan;
    const O = TITAN_DOORWAY.out;
    const spot = (i: number): Vec => (titan ? this.onCraft({ x: O.guest.x + i * O.apart, y: O.guest.y + (i % 2) * 6 }) : add(away, { x: (i - 1.5) * 14, y: (i % 2) * 8 }));
    const stepOut = (from: Vec, to: Vec): Vec => (titan ? this.onCraft(titanDoorOut(this.craftAxes(from), this.craftAxes(to))) : to);
    const next = hd.guests.find((g) => g.mode === 'unloading');
    if (next && this.doorClock <= 0) {
      hd.heli.seats[next.seat as number] = null;
      next.seat = null;
      next.mode = 'walking';
      next.pos = { ...door };
      this.doorClock = HELI.doorEvery;
      this.emit({ kind: 'heli', cue: 'door', strength: 0.3 });
    }
    for (const g of hd.guests) {
      if (g.mode !== 'walking') continue;
      const to = spot(g.id);
      const aim = stepOut(g.pos, to);
      if (dist(g.pos, aim) > 1) g.facing = normalize(sub(aim, g.pos));
      g.pos = this.walk(g.pos, aim, dt);
      if (dist(g.pos, to) < 1) g.mode = hd.stage === 'return-flight' ? 'waiting' : 'ready';
    }
    if (!next && hd.moxieAboard && this.doorClock <= 0) {
      hd.moxieAboard = false;
      hd.heli.seats[SEAT.moxie] = null;
      s.moxie.pos = { ...door };
      this.doorClock = HELI.doorEvery;
    }
    if (!next && !hd.moxieAboard && hd.leadAboard && this.doorClock <= 0) {
      hd.leadAboard = false;
      hd.heli.seats[SEAT.lead] = null;
      s.player.pos = titan ? { ...door } : nearestClear(add(door, { x: -6, y: 6 }));
      s.player.mode = 'foot';
    }
    if (titan) {
      // Moxie and the Lead out of the door and clear of it too, the way the others went.
      if (!hd.moxieAboard) this.stepOutTo(s.moxie, this.onCraft(O.moxie), dt, stepOut);
      if (!hd.leadAboard) this.stepOutTo(s.player, this.onCraft(O.lead), dt, stepOut);
    }
  }

  /** Walks the Lead or Moxie a step on the way out of the door to `to`, and stops them there. */
  private stepOutTo(who: { pos: Vec; facing: Vec; moving: boolean }, to: Vec, dt: number, stepOut: (from: Vec, to: Vec) => Vec): void {
    const from = who.pos;
    if (dist(from, to) <= 1) {
      who.moving = false;
      return;
    }
    const aim = stepOut(from, to);
    who.pos = this.walk(from, aim, dt);
    who.moving = true;
    who.facing = normalize(sub(aim, from));
  }

  /** On Titan Mountain, the Lead and Moxie are out of the door and stood clear of it; elsewhere nobody waits on them. */
  private clearOfDoor(): boolean {
    const hd = this.hd;
    if (!hd.titan) return true;
    const O = TITAN_DOORWAY.out;
    return !hd.moxieAboard && !hd.leadAboard && dist(this.state.moxie.pos, this.onCraft(O.moxie)) <= 1 && dist(this.state.player.pos, this.onCraft(O.lead)) <= 1;
  }

  private startDescent(): void {
    this.leadPrev = null;
    this.leadHopped.clear();
    this.hopArmed = null;
    this.popArmed = null;
    const hd = this.hd;
    const s = this.state;
    const route = this.route as DropRoute;
    hd.stage = 'descent';
    hd.drops++;
    hd.stopIndex = 0;
    hd.order = 'follow';
    hd.spacing = 'together';
    hd.decision = null;
    this.gatheredAt.clear();
    this.rimReleased = this.rimReleased && hd.drops > 1;
    this.stopArc = route.stops.map((stop) => closestPointOnPolyline(stop.pos, route.line).along);
    // The Lead clicks in on the bench, ready to lead out. On Titan Mountain, beside the top of Tomas's line.
    s.player.pos = nearestClear(hd.titan ? add(pointAlong(route.line, 70), { x: -18, y: 0 }) : add(LANDING_ZONES['summit-lz'].pos, { x: -20, y: 42 }));
    if (hd.titan && hd.guests[0]) {
      const tomas = hd.guests[0];
      tomas.pos = nearestClear(add(pointAlong(route.line, 64), { x: 16, y: -4 }));
      tomas.region = 'titan';
      if (tomas.mode !== 'ready') tomas.mode = 'ready';
    }
    s.player.facing = normalize(sub(pointAlong(route.line, 120), s.player.pos));
    s.player.mode = 'ski';
    this.mount();
    this.trail = [{ ...s.player.pos }];
    this.trailArc = [0];
    this.leadArc = 0;
    hd.freeride.leadership = newLeadership();
    hd.freeride.lastTrick = null;
    hd.freeride.lastCall = null;
    hd.freeride.cleanLine = null;
    hd.freeride.shown = [];
    hd.freeride.assist = [];
    hd.freeride.warning = null;
    this.leadScoping = null;
    for (const r of this.riders) {
      r.call = null;
      r.called.clear();
      r.waiting = 0;
    }
    for (const [i, g] of hd.guests.entries()) {
      if (g.mode !== 'ready') continue;
      g.mode = 'held';
      const r = this.riders[i];
      r.ride = newRide(g.kind, g.pos, s.player.facing);
      r.ride.surface = this.snow.surfaceAt(g.pos);
      r.arc = 0;
      r.stuck = 0;
      r.alone = 0;
      r.strain = 0;
      r.walkTo = null;
    }
    const active = hd.guests.filter((g) => g.mode === 'held').length;
    hd.current = {
      drop: hd.drops, route: route.id, name: route.name, vertical: 0, distance: 0, seconds: 0, topSpeed: 0, regroups: 0, regroupsMissed: 0,
      guestsStarted: active, guestsDown: 0, incidents: 0, moxieDistance: 0, highest: elevation(s.player.pos.x, s.player.pos.y), lowest: elevation(s.player.pos.x, s.player.pos.y),
    };
    this.runStart = s.clock.shift;
    this.moxieLast = { ...s.moxie.pos };
    if (this.tomasDay && this.tomasLine) {
      hd.tomas = newTomasRun(hd.drops, this.tomasLine, this.titanDay ? TITAN_DAY.keepUp : TOMAS.keepUp);
      this.tomasDropAt = s.clock.shift + TOMAS.dropIn;
      this.tomasStuck = 0;
      this.tomasSkate = null;
      if (hd.titan) {
        this.say('Kai', 'Lifting. I’ll be on the pad at the foot, by the snowcat.', 'info');
        const pad = hd.titan.pad;
        // Out of the aircraft on top: the camera shows them where they are first, and the run starts after it.
        if (pad && TITAN_PADS[pad].top) hd.titan.scene = titanScene('reveal', TITAN_PADS[pad].name);
        else this.beginTitanRun();
      } else {
        this.startFootHunt();
        this.say('Kai', 'Lifting. I’ll be at the valley pickup. Race you both down.', 'info');
        this.say('Tomas', `Lap ${hd.drops}. Three, two, one… see you at the copter!`, 'info');
      }
    } else if (this.moxieDay) {
      this.startHunt(route);
    } else {
      this.explain('regroup');
      this.say('Kai', 'Lifting. I’ll be waiting at the valley pickup. Have a good one.', 'info');
      this.say('Lead', `${route.name}. Follow me, ${active === 1 ? 'one guest' : `${active} guests`}, and stop where I stop.`, 'info');
    }
    if (hd.titan) this.planToTitanBase();
    else {
      this.plan({ kind: 'climb', agl: HELI.cruiseAgl * 0.6 });
      this.planToValley();
    }
  }

  // --- group commands -----------------------------------------------------------

  private onHill(): string | null {
    if (this.hd.stage !== 'descent') return 'Only on the mountain';
    return null;
  }

  checkGroupOrder(order: GroupOrder): string | null {
    if (this.hd.point) return 'No group to order: Tomas knows his job';
    const blocked = this.onHill();
    if (blocked) return blocked;
    if (this.hd.order === order) return order === 'hold' ? 'The group is holding' : order === 'slow' ? 'The pace is already down' : 'The group is following';
    return null;
  }

  /** Hold, Follow Me, Slow the Pace. Follow Me closes the group up again, whatever spacing was set. */
  orderGroup(order: GroupOrder): Result {
    const reason = this.checkGroupOrder(order);
    if (reason) return no(reason);
    const hd = this.hd;
    hd.order = order;
    if (order === 'follow' && hd.spacing !== 'together') {
      hd.spacing = 'together';
      this.toast('Group closing up behind you', 'info');
    }
    this.emit({ kind: 'tour', cue: order === 'hold' ? 'hold' : order === 'slow' ? 'slow' : 'follow' });
    this.say('Lead', order === 'hold' ? 'Hold where you are.' : order === 'slow' ? 'Bring the pace down.' : 'Follow me.', 'info');
    return OK;
  }

  private nextStop(): WildStop | null {
    const route = this.route;
    return route ? route.stops[this.hd.stopIndex] ?? null : null;
  }

  private decisionFor(stop: WildStop): HeliDecision | null {
    switch (stop.id) {
      case 'bowl-rim':
        return {
          stopId: stop.id,
          title: 'Bowl Rim',
          text: 'The rim is where the wind leaves its slab. How does the group go in?',
          options: [
            { id: 'one-at-a-time', label: 'Ski cut, one at a time', detail: 'Lead cuts the rim and goes first. Each guest waits until the last is at the bench.' },
            { id: 'together', label: 'Drop in together', detail: 'Faster. Everyone on the slope at once.' },
          ],
        };
      case 'spine-head':
        return {
          stopId: stop.id,
          title: 'Spine Head',
          text: 'The crest is narrow with cliffs on the east side. Pace?',
          options: [
            { id: 'slow', label: 'Hold the pace down on the crest', detail: 'Slower, in control on any crust.' },
            { id: 'open', label: 'Own pace', detail: 'Let the strong riders open it up.' },
          ],
        };
      case 'ghost-gate':
        return {
          stopId: stop.id,
          title: 'Ghost Gate',
          text: 'Old growth and deep snow round every trunk. How does the group ride the glades?',
          options: [
            { id: 'pairs', label: 'Buddy pairs, voice contact', detail: 'Each guest keeps a partner in sight.' },
            { id: 'spread', label: 'Spread out, find your own lines', detail: 'More fresh snow each. Riders out of sight of each other.' },
          ],
        };
      case 'fang-entrance':
        return {
          stopId: stop.id,
          title: 'Fang Entrance',
          text: 'Rock both sides and sluff in the narrows. Only the Lead commits a group to the couloir.',
          options: [
            { id: 'commit', label: 'Commit: one at a time', detail: 'Lead first. Each guest goes when the last is out of the narrows.' },
            { id: 'reroute', label: 'Traverse to Glacier Bowl instead', detail: 'Back along the summit bench to the bowl rim.' },
          ],
        };
      default:
        return null;
    }
  }

  checkDecision(id: string): string | null {
    const d = this.hd.decision;
    if (!d) return 'Nothing to decide';
    if (!d.options.some((o) => o.id === id)) return 'Not one of the choices';
    if (id === 'commit' && this.state.control.owner !== 'lead') return 'Only the Lead commits the group to the couloir: switch to the Lead';
    return null;
  }

  /** Make the call at a decision point. The group rides by it; the AI Lead waits for it. */
  decide(id: string): Result {
    const reason = this.checkDecision(id);
    if (reason) return no(reason);
    const hd = this.hd;
    const d = hd.decision as HeliDecision;
    hd.decision = null;
    hd.decisions.push({ stop: d.stopId, choice: id, at: this.state.clock.shift });
    this.applyCall(id);
    this.say('Lead', d.options.find((o) => o.id === id)?.label ?? id, 'info');
    this.log('tour', `${d.title}: ${d.options.find((o) => o.id === id)?.label}.`);
    return OK;
  }

  /** What a call at a decision point does to the group's spacing and pace. */
  private applyCall(id: string): void {
    const hd = this.hd;
    if (id === 'one-at-a-time' || id === 'commit') hd.spacing = 'one-at-a-time';
    else if (id === 'pairs') hd.spacing = 'pairs';
    else if (id === 'spread') hd.spacing = 'spread';
    else if (id === 'together' || id === 'open') hd.spacing = 'together';
    if (id === 'slow') hd.order = 'slow';
    if (id === 'open' && hd.order === 'slow') hd.order = 'follow';
    if (id === 'reroute') this.rerouteToBowl();
  }

  /** Off the Fang's entrance and across to the bowl rim: the same group on a new line, from where it stands. */
  private rerouteToBowl(): void {
    const hd = this.hd;
    hd.route = 'glacier-bowl';
    const route = WILD_ROUTES['glacier-bowl'];
    if (hd.current) {
      hd.current.route = route.id;
      hd.current.name = `${route.name} (from the Fang Entrance)`;
    }
    this.stopArc = route.stops.map((stop) => closestPointOnPolyline(stop.pos, route.line).along);
    hd.stopIndex = 0;
    hd.spacing = 'together';
    this.say('Lead', 'Change of plan: we traverse to the bowl rim. Stay on my track.', 'info');
  }

  // --- the Lead -----------------------------------------------------------------

  private pushTrail(p: Vec): void {
    const last = this.trail[this.trail.length - 1];
    const d = dist(last, p);
    if (d < 6) return;
    this.trail.push({ ...p });
    this.trailArc.push(this.trailArc[this.trailArc.length - 1] + d);
    this.leadArc = this.trailArc[this.trailArc.length - 1];
  }

  private trailPoint(arc: number): Vec {
    const n = this.trail.length;
    if (n === 1 || arc <= 0) return { ...this.trail[0] };
    if (arc >= this.trailArc[n - 1]) return { ...this.trail[n - 1] };
    let lo = 0;
    let hi = n - 1;
    while (hi - lo > 1) {
      const mid = (lo + hi) >> 1;
      if (this.trailArc[mid] <= arc) lo = mid;
      else hi = mid;
    }
    const t = (arc - this.trailArc[lo]) / Math.max(1e-6, this.trailArc[hi] - this.trailArc[lo]);
    return lerp(this.trail[lo], this.trail[hi], t);
  }

  /** Where a rider is along the Lead's track, searched near where they were. */
  private trailArcOf(p: Vec, near: number): number {
    let best = near;
    let bestD = Infinity;
    const from = Math.max(0, near - 60);
    const to = Math.min(this.leadArc, near + 260);
    for (let a = from; a <= to; a += 6) {
      const d = dist(this.trailPoint(a), p);
      if (d < bestD) {
        bestD = d;
        best = a;
      }
    }
    return best;
  }

  private routeArc(p: Vec): number {
    const route = this.route;
    return route ? closestPointOnPolyline(p, route.line).along : 0;
  }

  /** The AI Lead: down the route at a moderate pace, stopping at every regroup and every decision. Never into the couloir, never past a closure. */
  protected override stepInactiveLead(dt: number): void {
    const s = this.state;
    const hd = this.hd;
    if (s.phase === 'incident' || s.phase === 'evacuation') {
      super.stepInactiveLead(dt);
      return;
    }
    if (hd.stage !== 'descent') return;
    if (this.tomasDay) {
      this.chaseTomas(dt);
      return;
    }
    if (this.moxieDay) {
      this.huntLead(dt);
      return;
    }
    const route = this.route;
    if (!route) return;
    if (!s.player.ride) {
      s.player.mode = 'ski';
      this.mount();
    }
    const ride = s.player.ride as RideState;
    ride.pos = { ...s.player.pos };
    const stop = this.nextStop();
    const at = this.routeArc(s.player.pos);
    let wait: string | null = null;
    let goal = pointAlong(route.line, at + GROUP.lookahead + Math.min(60, ride.speed));
    if (stop) {
      const stopArc = this.stopArc[hd.stopIndex];
      const gap = dist(s.player.pos, stop.pos);
      const gathered = this.gatheredAt.has(stop.id);
      if (at > stopArc - 90 && gap < 90) {
        if (hd.decision?.stopId === stop.id) wait = `AI Lead waiting at ${stop.name} for your call`;
        else if (!gathered) wait = `AI Lead holding at ${stop.name} for the group`;
        if (wait) goal = stop.pos;
      } else if (at < stopArc) {
        if (stopArc - at < GROUP.lookahead + 40) goal = stop.pos;
      }
    }
    // The couloir is the Lead's call alone; the AI Lead never takes a group in.
    if (!wait && route.id === 'black-fang' && !inCouloir(s.player.pos) && inCouloir(pointAlong(route.line, at + 50))) {
      wait = 'AI Lead will not take the group into the couloir. Switch to the Lead to commit.';
      goal = s.player.pos;
    }
    // Nor past ground it knows is loaded, unless the group is going one at a time.
    if (!wait && this.conditions.rimLoaded && hd.recon.rim === 'loaded' && hd.spacing !== 'one-at-a-time') {
      const ahead = pointAlong(route.line, at + 60);
      if (dist(ahead, HAZARD.rim.centre) < HAZARD.rim.radius && dist(s.player.pos, HAZARD.rim.centre) >= HAZARD.rim.radius) {
        wait = 'AI Lead stopped above the loaded rim: make the call on how the group goes in';
        goal = s.player.pos;
      }
    }
    // Someone down on a landing, or the group strung out behind: the AI Lead stops and waits for them.
    if (!wait && hd.freeride.assist.length) {
      wait = `AI Lead stopped: ${hd.guests[hd.freeride.assist[0].guestId].name.split(' ')[0]} is down at ${hd.freeride.assist[0].feature}`;
      goal = s.player.pos;
    }
    // Behind along the track and really back up the hill: a guest gathered in beside it is not behind, however much
    // track the Lead has laid circling at a stop.
    const behind = this.activeGuests().filter((g) => this.riders[g.id].arc < this.leadArc - Math.max(GROUP.ai.behind, this.gapFor(this.activeGuests().length) + 200) && dist(g.pos, s.player.pos) > GROUP.ai.behind * 0.5);
    if (!wait && behind.length && hd.order !== 'hold') {
      wait = `AI Lead waiting for ${behind.map((g) => g.name.split(' ')[0]).join(' and ')} to close up`;
      goal = s.player.pos;
    }
    let jumping = false;
    if (!wait) {
      // The rolls and the small drops it rides straight off, as the expert it is, and shows them to the group. The
      // Rim Cliffs need a trick to land: that huck is the player's, so it goes round.
      const toward = normalize(sub(goal, s.player.pos));
      const f = featureAhead(s.player.pos, toward, 80);
      if (f && (f.trickToLand || hd.order === 'slow')) goal = bypassPoint(f, s.player.pos);
      else if (f && ride.speed >= f.minSpeed * 0.8) {
        goal = add(f.lip, scale(f.forward, 40));
        jumping = true;
      } else if (f) goal = bypassPoint(f, s.player.pos);
      // Never toward a lethal cliff: back to the route's own line, which stands off every one of them.
      const lip = cliffMargin(goal);
      if (lip && lip.gap < 90) goal = pointAlong(route.line, at + 40);
    }
    hd.aiLead = wait ?? '';
    if (wait) this.leadStatus(wait);
    else this.leadStatus(`AI Lead guiding · ${stop ? `next: ${stop.name}` : 'to the valley pickup'}`);
    this.aiLeadRide(dt, goal, !!wait && dist(goal, s.player.pos) < 30, jumping);
  }

  /** The AI Lead's riding toward `goal`: an expert's pace for the ground, round the trunks, off the jump it is going for. */
  private aiLeadRide(dt: number, goal: Vec, stopping: boolean, jumping: boolean, chase?: { limit: number; brake: boolean; tuck: boolean }): void {
    const s = this.state;
    const hd = this.hd;
    const ride = s.player.ride as RideState;
    // An expert's pace: quick on open snow, through light trees round the trunks, steadier in thick timber and on
    // technical ground, and in the group's own pace when it has been held down. Chasing Tomas, the pace it is given.
    const forest = forestHere(s.player.pos.x, s.player.pos.y);
    const tight = terrainAt(s.player.pos) !== 'rideable' || forest > GROUP.ai.dense || couloirHere(s.player.pos);
    const limit = chase ? chase.limit : (tight ? GROUP.ai.tight : forest > 0.3 ? GROUP.ai.light : GROUP.ai.open) * (hd.order === 'slow' ? GROUP.slowPace : 1);
    const aim = stopping || jumping || ride.air ? (stopping ? s.player.pos : goal) : wayAround(s.player.pos, goal);
    // A powder mogul it is going for, it pops at the lip, as a player does with A.
    // Chasing Tomas the lip is looked for one step ahead, however long the step, so the pop is never stepped over.
    const mogulLip = jumping && !ride.air ? featureAhead(ride.pos, { x: Math.cos(ride.heading), y: Math.sin(ride.heading) }, ride.speed * (chase ? Math.max(dt, 1 / 60) : 1 / 60) + 2) : null;
    const over = ride.speed > (jumping && !chase ? Math.max(limit, 40) : limit);
    const out = stepRide(ride, {
      steer: stopping ? { x: 0, y: 0 } : sub(aim, ride.pos), brake: stopping || over || !!chase?.brake, target: null, through: true,
      pace: GROUP.aiPace, naturalJumps: jumping || !!ride.air, pop: !!mogulLip?.mogul,
      ...(chase?.tuck && !over ? { tuck: 1, tuckBoost: EXPERT.tuck } : {}),
      ...(this.titanDay ? { absorb: TITAN_DAY.absorb, landsTricks: true } : {}),
    }, this.snow, dt);
    this.leadRode(out);
    s.player.pos = { ...ride.pos };
    s.player.facing = { x: Math.cos(ride.heading), y: Math.sin(ride.heading) };
    s.player.moving = ride.speed > 1.5;
  }

  // --- the Lead's riding: tricks, features shown, cliffs ------------------------------

  /** What the Lead's own ride did this step: a takeoff shows the feature, a landing scores the trick. */
  /**
   * After the Lead's step: a clean landing worth it (a big air, or a trick brought round off a jump) is replayed one
   * time in four, never more than three in a row going by without, and a crash at speed is a tumble one time in two,
   * replayed every time (see REPLAY_RULES). `was` is the speed and the time in the air before the step.
   */
  private cueReplay(out: RideResult, was: { speed: number; air: number }): void {
    const hd = this.hd;
    const s = this.state;
    const ride = s.player.ride;
    if (!ride || s.control.owner !== 'lead' || hd.replay || hd.tumble) return;
    const R = REPLAY_RULES;
    if (out.tumbled && was.speed >= R.crash.speed) {
      const roll = tumbleRoll(this.scenario.seed, hd.replays.crashes++);
      if (!roll.tumble) return;
      const kind = roll.kind;
      const dir = tumbleAway(ride.pos, headingVec(ride));
      hd.tumble = { kind, t: 0, seconds: R.crash.seconds, dir, speed: was.speed, spin: roll.spin, gear: kind === 'yard-sale' ? { ...ride.pos } : null };
      ride.down = RIDE_RULES.tumbleTime;
      const clip = R.crash.before + R.crash.seconds + R.crash.after;
      const shot = roll.shot;
      const words: Record<typeof kind, string> = { cartwheel: 'Cartwheel', tomahawk: 'Tomahawk', barrel: 'Barrel roll', 'yard-sale': 'Yard sale' };
      hd.replay = { id: ++hd.replays.played, kind: 'crash', what: `${words[kind]} at ${kmh(was.speed)} km/h`, wait: R.crash.seconds + R.crash.after, on: false, length: replayLength(clip, 'crash'), left: replayLength(clip, 'crash'), clip, ...shot };
      this.log('tour', `The Lead went down at ${kmh(was.speed)} km/h: a ${words[kind].toLowerCase()}.`);
      this.tomasSeesReplay('crash');
      return;
    }
    const landing = out.landing;
    if (!landing || out.tumbled) return;
    const feature = featureById(landing.feature);
    const brought = !!out.trick?.completed;
    if (!heroWorthy(landing, brought, !!feature?.mogul)) return;
    const roll = heroRoll(this.scenario.seed, hd.replays.landings++);
    if (!heroDue(roll, hd.replays.dry)) {
      hd.replays.dry++;
      return;
    }
    hd.replays.dry = 0;
    const clip = R.hero.before + Math.max(0.3, was.air) + R.hero.wait;
    const shot = roll.shot;
    const what = brought && out.trick ? `${out.trick.name}${feature ? ` off ${feature.name}` : ''}` : feature ? `Off ${feature.name}` : 'Big air';
    hd.replay = { id: ++hd.replays.played, kind: 'jump', what, wait: R.hero.wait, on: false, length: replayLength(clip, 'jump'), left: replayLength(clip, 'jump'), clip, ...shot };
    this.tomasSeesReplay('jump');
  }

  /**
   * On every Tomas day, the Wild Mountain's and Titan's, Tomas slows for the Lead only for what the hero camera shows:
   * a landing it replays has him ease off, and an epic crash has him pull up and wait, if he is ahead and still
   * riding to the copter or the snowcat.
   */
  private tomasSeesReplay(kind: 'jump' | 'crash'): void {
    const run = this.hd.tomas;
    if (!run || run.startedAt === null || run.tomasAt !== null) return;
    if (kind === 'jump') {
      run.easeLeft = Math.max(run.easeLeft, TOMAS.ease.seconds);
      this.say('Tomas', 'Huge! I saw that one. Okay, I’ll ease off a bit.', 'good');
      return;
    }
    if (run.gapUnits <= 0) return;
    run.waitLeft = TOMAS.crashWait.max;
    run.easeLeft = 0;
    this.say('Tomas', 'Whoa! Epic wipeout! I’ll wait: shake it off.', 'info');
  }

  /** A replay asked for comes on once its wait is up; it goes if the Lead is not the one being played. */
  private stepReplayCue(dt: number): void {
    const r = this.hd.replay;
    if (!r || r.on) return;
    if (this.state.control.owner !== 'lead' || this.hd.stage !== 'descent') {
      this.hd.replay = null;
      return;
    }
    r.wait -= dt;
    if (r.wait <= 0) r.on = true;
  }

  /** The trick button during a replay puts the day back, as A does. */
  override requestRideTrick(stick: Vec, style = false): boolean {
    if (this.hd.replay?.on) return this.skipReplay();
    return super.requestRideTrick(stick, style);
  }

  /** A replay on screen is over at once: A, the trick button or the pause key. */
  skipReplay(): boolean {
    const r = this.hd.replay;
    if (!r?.on) return false;
    r.left = 0;
    this.hd.replay = null;
    return true;
  }

  /**
   * The tumble: carried on down the snow the way they were going, slowing as the snow takes it, stopped by a trunk or
   * a rock and never over the lip of a cliff, the snow knocked up at each bounce. Down the whole way; up once it ends.
   */
  private stepLeadTumble(dt: number): boolean {
    const tb = this.hd.tumble;
    const s = this.state;
    const ride = s.player.ride;
    if (!tb || !ride) return false;
    tb.t += dt;
    const T = REPLAY_RULES.tumble;
    const v = tb.speed * T.carry * T.bleed * Math.exp(-T.bleed * tb.t);
    const from = { ...s.player.pos };
    const want = add(from, scale(tb.dir, v * dt));
    const moved = moveThrough(from, want, OBSTACLE.rider);
    const edge = cliffMargin(moved.pos);
    const safe = !lethalCliffAt(moved.pos) && !wentOver(from, moved.pos) && !(edge && edge.gap < 16)
      && !(this.hd.heli.region === 'titan' && inCreekWater(moved.pos));
    if (safe) {
      s.player.pos = { ...moved.pos };
      ride.pos = { ...moved.pos };
    }
    // Into a trunk or a rock it is turned off round it; at the edge of something it ends there, in a heap.
    if (moved.hit) {
      tb.dir = tumbleAway(s.player.pos, tb.dir);
      tb.speed *= 0.5;
    }
    if (!safe) tb.speed *= 0.25;
    ride.speed = 0;
    ride.air = null;
    ride.down = RIDE_RULES.tumbleTime;
    const bounce = Math.floor((tb.t / tb.seconds) * 3);
    if (bounce !== Math.floor(((tb.t - dt) / tb.seconds) * 3) && bounce < 3) this.emit({ kind: 'ride', cue: 'tumble-bounce', at: { ...s.player.pos } });
    if (tb.t >= tb.seconds) this.hd.tumble = null;
    return true;
  }

  private leadRode(out: RideResult): void {
    const hd = this.hd;
    const ride = this.state.player.ride;
    // A pop sprung at a ledge's lip goes off it: the flight is the ledge's, as the jump the Lead hit and landed.
    const ledge = this.ledgePopped;
    this.ledgePopped = null;
    if (ledge && out.launched && ride?.air && !ride.air.feature) ride.air.feature = ledge;
    this.throwQueuedTrick(out);
    this.aiLeadTrick(out);
    if (out.launched && ride) this.matchJump(this.tomasJumpAt(ride), 'lead');
    const took = out.launched ? featureById(ride?.air?.feature ?? null) : null;
    if (took && !took.mogul && !hd.freeride.shown.includes(jumpKey(took))) {
      hd.freeride.shown.push(jumpKey(took));
      hd.freeride.leadership.shown++;
    }
    if (out.trick && out.landing) {
      // The lip on the mountain the Lead is on: the Wild Mountain's, or Titan's.
      const feature = featureById(out.landing.feature);
      const score = scoreTrick({
        landing: out.trick, quality: out.landing.quality, peak: out.landing.height, impact: out.landing.impact,
        feature: feature ? { drop: isDrop(feature) ? feature.drop : feature.rise } : null, carves: this.leadCarves,
      });
      hd.freeride.lastTrick = { name: out.trick.name, landing: out.landing.quality, points: score.points, lines: [...score.lines, ...(out.trick.why ? [out.trick.why] : [])], at: this.state.clock.shift };
      hd.freeride.leadership.tricks.push({ name: out.trick.name, feature: feature?.name ?? null, landing: out.landing.quality, points: score.points, peak: out.landing.height });
      this.log('tour', `${out.trick.name}${feature ? ` off ${feature.name}` : ''}: ${out.landing.quality} landing, ${score.points} points.`);
    }
    if (out.launched && ride?.air?.feature && featureById(ride.air.feature)?.trickToLand) {
      this.toast(`Off the ${featureById(ride.air.feature)!.name}: throw a trick (A) to land it`, 'info');
    }
    if (out.landing?.noTrick) {
      const name = featureById(out.landing.feature)?.name ?? 'the cliff';
      this.say('Lead', `No trick off ${name}, nothing to set me up for that landing. Down, but OK.`, 'warn');
      this.log('tour', `Off ${name} with no trick: down on the landing.`);
    }
    if (out.hit && (out.impact ?? 0) > 14 && out.hit.kind !== 'edge') hd.freeride.leadership.collisions++;
  }

  /** Edges the Lead has set in the last few seconds: linked turns carried into a jump. */
  private leadCarves = 0;
  private leadEdges: { edge: number; at: number }[] = [];
  /** Where the Lead was last step, to tell going over a lip from arriving at the foot of a face. */
  private leadPrev: Vec | null = null;
  /** The logs the Lead has hopped this drop: a guest following hops the same ones. */
  private readonly leadHopped = new Set<number>();
  /** A pop armed for a powder mogul's lip, by its id. */
  private popArmed: { id: string; left: number } | null = null;
  /** The ledge the Lead's armed pop was just sprung at, for the takeoff it makes (see leadRode). */
  private ledgePopped: string | null = null;
  /**
   * A trick asked for with the A that took the Lead into a jump: the stick's pick, held until the takeoff and thrown
   * as soon as the flight off it has room. Let go if no takeoff comes in time.
   */
  private trickQueued: { stick: Vec; left: number; launched: boolean; feature: string; limit: number | null; check: number } | null = null;
  /** Flights a guest has already weighed a trick for. */
  private readonly trickWeighed = new WeakSet<object>();
  /** Seconds until the next skate-hop: A held down does not machine-gun them. */
  private skateCooldown = 0;
  /** A hop the Lead asked for, waiting for the log it is for, and the seconds it stays armed. */
  private hopArmed: { id: number; left: number } | null = null;

  /** On the Wild Mountain the Lead rides as the expert they are: a tighter tuck for more speed. */
  protected override leadRideStyle(): LeadRideStyle {
    if (this.hd.stage !== 'descent' || (this.hd.region !== 'wild' && this.hd.region !== 'titan')) return {};
    // On Titan Mountain the slopes under the bands and cliffs take an air that would flatten anyone elsewhere, and a
    // trick off one is ridden away from (TITAN_DAY.absorb).
    const style: LeadRideStyle = { tuckBoost: EXPERT.tuck, ...(this.titanDay ? { absorb: TITAN_DAY.absorb, landsTricks: true } : {}) };
    const q = this.trickQueued;
    const ride = this.state.player.ride;
    const f = q && !q.launched && ride && !ride.air && ride.down <= 0 ? featureById(q.feature) : null;
    if (!q || !ride || !f) return style;
    const c = featureCoordinates(f, ride.pos);
    // Into a jump with a trick asked for, the Lead's line is held on its lip: a mogul is popped only from on it.
    // Turned off it, the trick is let go, and with it the speed check.
    const aim = this.lipAim(ride, f, c);
    if (aim === 'away') {
      this.trickQueued = null;
      if (this.popArmed?.id === f.id) this.popArmed = null;
      return style;
    }
    if (aim) {
      style.steer = aim;
      style.carve = null;
    }
    // And their speed is checked to the one that lands it (see trickSpeed), as late as the brake allows: down to
    // the speed that runs on to it by the lip, over by then so that nobody takes off with the brake on (see stepRide).
    if (q.limit === null || ride.speed <= q.check) return style;
    const room = -c.along - checkOff(f, ride.speed);
    if (room <= 0) return style;
    const allowed = Math.sqrt(q.check * q.check + 2 * RIDE[this.state.player.gear].brake * EXPERT.trickBrake * room);
    if (ride.speed <= allowed) return style;
    return { ...style, tuck: 0, brake: true, brakeAmount: Math.min(1, (ride.speed - allowed) / 2 + 0.3) };
  }

  /**
   * Where the Lead's line crosses `f`'s lip, on the line held (the stick, the carve axis, or the heading): null on
   * it, a direction onto it a little wide of it, and 'away' when it is turned off it or well wide of it.
   */
  private lipAim(ride: RideState, f: NaturalFeature, c: { along: number; side: number }): Vec | null | 'away' {
    if (c.along > -2) return null;
    const want = this.heldLine(ride);
    const toward = want.x * f.forward.x + want.y * f.forward.y;
    if (toward < 0.7) return 'away';
    const side = c.side + ((want.x * f.forward.y - want.y * f.forward.x) / toward) * -c.along;
    if (Math.abs(side) > f.width * 0.52 + EXPERT.lipLetGo) return 'away';
    const band = f.width * EXPERT.lipAim;
    if (Math.abs(side) <= band) return null;
    const s = Math.max(-band, Math.min(band, side));
    return normalize(sub({ x: f.lip.x + f.forward.y * s, y: f.lip.y - f.forward.x * s }, ride.pos));
  }

  /** The line the player holds the Lead on: the stick, the carve axis (centred, straight down), or the heading. */
  private heldLine(ride: RideState): Vec {
    if (Math.hypot(this.input.x, this.input.y) >= 0.01) return normalize(this.input);
    if (this.carve !== null) return Math.abs(this.carve) >= RIDE_RULES.carveDead ? carveLine(this.carve) : { x: 0, y: 1 };
    const to = this.state.player.moveTarget;
    if (to && dist(to, ride.pos) > 1) return normalize(sub(to, ride.pos));
    return headingVec(ride);
  }

  /**
   * A on the snow, on the Wild Mountain. A log across the line just ahead: a hop sized to clear it, which the guests
   * behind follow. A lip just ahead: the pop. Open snow at any pace: a skate-hop, off the snow and a little faster.
   * Slower than a hop, or anywhere else, it is the push it always was.
   */
  /** What A does for the Lead on the wild descent, if anything: hop the log ahead, pop the lip ahead, or skate on. */
  private rideAChoice():
    | { kind: 'log'; id: number; height: number }
    | { kind: 'lip'; armed: string | null; feature: NaturalFeature }
    | { kind: 'jump'; feature: NaturalFeature }
    | { kind: 'skate' }
    | null {
    const s = this.state;
    const p = s.player;
    const ride = p.ride;
    if (this.hd.stage !== 'descent' || (this.hd.region !== 'wild' && this.hd.region !== 'titan') || s.paused || s.control.owner !== 'lead') return null;
    if (p.mode !== 'ski' || p.hike || p.channel || !ride || ride.air || ride.down > 0 || ride.speed < HOP_SPEED) return null;
    const dir = { x: Math.cos(ride.heading), y: Math.sin(ride.heading) };
    const log = logAcross(ride.pos, dir, Math.max(10, ride.speed * 0.45), EXPERT.logUnder);
    if (log) return { kind: 'log', id: log.id, height: log.height };
    // A powder mogul or a ledge is armed from as far off as the HUD names it (see takeoffAhead): A then pops at its
    // lip. A ledge is popped only at a speed that lands the pop clean; otherwise it is rolled off as it always was.
    // Only one the line held goes to: a lip the Lead is only glancing toward is not offered (see lipAim).
    const seen = featureAhead(ride.pos, dir, Math.max(40, ride.speed * 1.6));
    const ahead = seen && this.lipAim(ride, seen, featureCoordinates(seen, ride.pos)) !== 'away' ? seen : null;
    if (ahead && (ahead.mogul || (isDrop(ahead) && trickSpeed(ahead, ride.speed, this.absorb) !== null))) return { kind: 'lip', armed: ahead.id, feature: ahead };
    const lip = featureAhead(ride.pos, dir, Math.max(6, ride.speed * 0.25));
    if (lip) return { kind: 'lip', armed: null, feature: lip };
    // Any other jump the HUD names ahead: its own lip throws the Lead, so A asks for the trick off it, not a skate-hop.
    if (ahead) return { kind: 'jump', feature: ahead };
    return { kind: 'skate' };
  }

  /**
   * A pressed coming up to a powder mogul or a ledge: popped when the lip is under the next step, or let go when it
   * is passed.
   */
  protected override armedPop(dt: number): boolean {
    const armed = this.popArmed;
    const ride = this.state.player.ride;
    if (!armed || !ride || ride.air || ride.down > 0) {
      this.popArmed = null;
      return false;
    }
    // Held for that lip until it comes, by its id: not by the range the HUD names one from, which shrinks as a speed
    // check slows the Lead on the way in. Past where it can be popped, it is let go: a mogul's lip (see MOGUL_POP),
    // or a ledge's own takeoff, which would come first and roll the Lead off it.
    const f = featureById(armed.id);
    const c = f ? featureCoordinates(f, ride.pos) : null;
    const last = f && !f.mogul ? -ledgePopLast(ride.speed) : -2;
    if (!f || !c || c.along > last) {
      this.popArmed = null;
      return false;
    }
    // Sprung within a step and a half of that, however long the step: one step, or a little speed gained in it,
    // must not carry the Lead through the window.
    if (c.along < last - ride.speed * Math.max(dt, 1 / 60) * 1.5) return false;
    this.popArmed = null;
    const heading = { x: Math.cos(ride.heading), y: Math.sin(ride.heading) };
    // There, a mogul pops only from on it, facing over it, as the ride's own pop off one does (see stepRide).
    if (f.mogul) return featureAhead(ride.pos, heading, MOGUL_POP.reach)?.id === f.id;
    // A ledge the same: on its lip and squared up to it. The flight is then the ledge's (see leadRode).
    const on = Math.abs(c.side) <= f.width * 0.52 && heading.x * f.forward.x + heading.y * f.forward.y >= (f.square ?? 0.89);
    this.ledgePopped = on ? f.id : null;
    return on;
  }

  protected override armedHop(): { kick: number; boost: number; to: number } | null {
    const armed = this.hopArmed;
    const ride = this.state.player.ride;
    if (!armed || !ride || ride.air || ride.down > 0) return null;
    const log = logAcross(ride.pos, { x: Math.cos(ride.heading), y: Math.sin(ride.heading) }, Math.max(10, ride.speed * 0.45), EXPERT.logUnder);
    if (!log || log.id !== armed.id || !hopNow(log.gap, log.span, log.height, ride.speed)) return null;
    this.hopArmed = null;
    return { kick: hopKick(log.height, log.gap, log.span, ride.speed, ride.pos, { x: Math.cos(ride.heading), y: Math.sin(ride.heading) }), boost: 0, to: 0 };
  }

  /**
   * Holds the trick asked for into `f`, and the speed the Lead checks to for it. It waits as long as getting to the
   * lip takes at that speed, and a little more; a mogul's armed pop waits as long.
   */
  private queueTrick(stick: Vec | undefined, f: NaturalFeature): void {
    const ride = this.state.player.ride;
    const held = this.trickQueued;
    // A again into the same jump changes the trick, not the speed already being checked to.
    if (held && !held.launched && held.feature === f.id) {
      held.stick = { x: stick?.x ?? 0, y: stick?.y ?? 0 };
      return;
    }
    const speed = ride?.speed ?? 0;
    const gear = this.state.player.gear;
    const limit = trickSpeed(f, speed, this.absorb);
    const check = limit === null ? Infinity : checkTo(f, limit, gear);
    const to = ride ? Math.max(0, -featureCoordinates(f, ride.pos).along) : 0;
    const left = Math.max(EXPERT.mogulArmed, to / Math.max(10, Math.min(speed, check)) + 1);
    this.trickQueued = { stick: { x: stick?.x ?? 0, y: stick?.y ?? 0 }, left, launched: false, feature: f.id, limit, check };
    if (this.popArmed?.id === f.id) this.popArmed.left = Math.max(this.popArmed.left, left);
  }

  /**
   * The trick the Lead asked for on the way into the jump, thrown once the flight off it is high enough to start
   * one: the stick's pick when the air left has room for it, otherwise the quickest, and none in air too short for
   * even that. A takeoff counts once; landing, or nothing taking off in time, lets it go.
   */
  private throwQueuedTrick(out: RideResult): void {
    const q = this.trickQueued;
    if (!q) return;
    const ride = this.state.player.ride;
    if (!ride || this.state.control.owner !== 'lead' || this.state.player.mode !== 'ski') {
      this.trickQueued = null;
      return;
    }
    if (out.launched) q.launched = true;
    if (!ride.air) {
      if (q.launched) this.trickQueued = null;
      return;
    }
    if (!q.launched) return;
    if (ride.trick) {
      this.trickQueued = null;
      return;
    }
    // Asked for on the way in, it goes with the takeoff: no waiting to get high enough, as an A in the air must
    // (canStartTrick), since it was never A pressed just before the snow came up.
    this.trickQueued = null;
    const pick = trickThatFits(this.state.player.gear, q.stick, airLeft(ride));
    if (!pick) return;
    ride.trick = startTrick(pick.id, pick.dir, ride.air.height);
    this.emit({ kind: 'ride', cue: 'trick', at: { ...ride.pos } });
  }

  /**
   * The AI Lead on a Tomas day, chasing him while the player is Moxie, throws a trick off every jump as the played
   * Lead does with A: one picked by a seeded stick if the air has room for it, otherwise the grab, then a shifty.
   */
  private aiLeadTrick(out: RideResult): void {
    const ride = this.state.player.ride;
    if (!out.launched || !this.tomasDay || this.state.control.owner === 'lead' || !ride?.air || ride.trick) return;
    const r = stream(this.scenario.seed, `ai-lead-trick-${this.hd.freeride.leadership.tricks.length}-${ride.air.feature ?? 'pop'}`);
    const stick = [{ x: 0, y: 0 }, { x: 0, y: 1 }, { x: 0, y: -1 }, { x: r.range(0, 1) < 0.5 ? -1 : 1, y: 0 }][Math.floor(r.range(0, 4)) % 4];
    const pick = trickThatFits(this.state.player.gear, stick, airLeft(ride));
    if (!pick) return;
    ride.trick = startTrick(pick.id, pick.dir, ride.air.height);
    this.emit({ kind: 'ride', cue: 'trick', at: { ...ride.pos } });
  }

  override rideAHint(): string | null {
    if (this.hd.cat && this.state.player.mode === 'snowcat') return this.hd.cat.scene ? null : this.hd.cat.blade ? 'Raise the blade' : 'Drop the blade';
    const c = this.rideAChoice();
    if (this.trickQueued && !this.trickQueued.launched && c && c.kind !== 'log') return 'Trick ready';
    return !c ? null : c.kind === 'log' ? 'Hop the log' : c.kind === 'lip' || c.kind === 'jump' ? `Jump + trick: ${c.feature.name}` : 'Skate-hop';
  }

  /**
   * A on the snow. At a jump, with the speed for it, one A does it all: the pop (at a mogul's lip), and a trick off it,
   * picked by `stick` as a trick in the air is. The trick goes as soon as the flight has room for it.
   */
  override requestRideA(stick?: Vec): boolean {
    // A replay on screen: A puts the day back.
    if (this.hd.replay?.on) return this.skipReplay();
    if ((this.hd.cat || this.hd.titan?.cat) && this.state.player.mode === 'snowcat') return this.toggleCatBlade().ok;
    const c = this.rideAChoice();
    const ride = this.state.player.ride;
    if (!c || !ride) return false;
    if (c.kind === 'jump') {
      this.queueTrick(stick, c.feature);
      return true;
    }
    if (c.kind === 'log') {
      // Armed, and sprung at the trunk by armedHop: the A can come early, the hop never does.
      this.hopArmed = { id: c.id, left: EXPERT.hopArmed };
      this.leadHopped.add(c.id);
      return true;
    }
    if (c.kind === 'lip') {
      // At a powder mogul or a ledge A is armed, and pops at its lip: off it, not off the flat snow before it.
      if (c.armed && this.canPopRide()) {
        this.popArmed = { id: c.armed, left: EXPERT.mogulArmed };
        this.queueTrick(stick, c.feature);
        return true;
      }
      if (!this.requestRidePop()) return false;
      this.queueTrick(stick, c.feature);
      return true;
    }
    if (this.skateCooldown > 0) return true;
    this.rideHop = { kick: EXPERT.skate.kick, boost: EXPERT.skate.boost, to: EXPERT.skate.to[ride.kind] };
    this.skateCooldown = EXPERT.skate.cooldown;
    return true;
  }

  /**
   * Every step, whoever is playing: the Lead against the lethal cliffs. Close above a lip it is shown and felt;
   * over one, the expedition ends. Also notes the Lead stopped above a feature to look at it, which shows it.
   */
  private watchLead(dt: number): void {
    const hd = this.hd;
    const s = this.state;
    const p = s.player;
    this.skateCooldown = Math.max(0, this.skateCooldown - dt);
    if (this.hopArmed && (this.hopArmed.left -= dt) <= 0) this.hopArmed = null;
    if (this.popArmed && (this.popArmed.left -= dt) <= 0) this.popArmed = null;
    if (this.trickQueued && !this.trickQueued.launched && (this.trickQueued.left -= dt) <= 0) this.trickQueued = null;
    if (hd.freeride.fatal || hd.stage !== 'descent') return;
    const ride = p.ride;
    const now = s.clock.shift;
    if (ride) {
      if (!this.leadEdges.length || this.leadEdges[this.leadEdges.length - 1].edge !== ride.edge) this.leadEdges.push({ edge: ride.edge, at: now });
      this.leadEdges = this.leadEdges.filter((e) => now - e.at < 4);
      this.leadCarves = Math.max(0, this.leadEdges.length - 1);
    }
    // On the face, or over the lip since the last step, on the snow or in the air: a fall from the cliff.
    const prev = this.leadPrev ?? p.pos;
    this.leadPrev = { ...p.pos };
    const cliff = p.mode === 'ski' ? (ride?.air ? wentOver(prev, p.pos) : lethalCliffAt(p.pos) ?? wentOver(prev, p.pos)) : null;
    if (cliff) {
      this.fatality('lead', cliff, p.pos);
      return;
    }
    const near = cliffMargin(p.pos);
    const lead = hd.freeride.leadership;
    // The warning reaches further out the less there is to see: in cloud a lip shows late, so it is called early.
    const band = cliffWarnBand(hd.skies.wild.visibility);
    if (near && near.gap < band) {
      lead.cliffSeconds += dt;
      lead.closestLip = Math.min(lead.closestLip, near.gap);
      hd.freeride.warning = `CLIFF AHEAD — ${near.cliff.name} · ${Math.max(0, Math.round(toMetres(near.gap)))} m to the edge`;
      if (now - this.warnedAt > 3) {
        this.warnedAt = now;
        if (s.control.owner === 'lead') this.emit({ kind: 'freeride', cue: 'cliff', strength: clamp(1 - near.gap / band, 0.4, 1) });
      }
    } else hd.freeride.warning = null;
    // Scoping a feature: the Lead stopped just above its lip for a moment.
    if (ride && ride.speed < 2 && !ride.air) {
      const f = (activeTerrain()?.features ?? WILD_TERRAIN.features).find((x) => {
        if (x.mogul) return false;
        const c = featureCoordinates(x, p.pos);
        return c.along > -90 && c.along < -3 && Math.abs(c.side) < x.width + 40;
      });
      if (f && !hd.freeride.shown.includes(jumpKey(f))) {
        const key = jumpKey(f);
        this.leadScoping = this.leadScoping?.id === key ? { id: key, seconds: this.leadScoping.seconds + dt } : { id: key, seconds: 0 };
        if (this.leadScoping.seconds > 1.5) {
          hd.freeride.shown.push(key);
          hd.freeride.leadership.shown++;
          this.say('Lead', `${f.name}: take it if it suits you, the way round is either side.`, 'info');
        }
      }
    } else this.leadScoping = null;
  }

  /** The group as a group: spacing kept, nobody left out of contact, the Lead not riding away from them. */
  private measureGroup(dt: number): void {
    const hd = this.hd;
    const s = this.state;
    const lead = hd.freeride.leadership;
    const active = this.activeGuests();
    if (!active.length || hd.order === 'hold') return;
    const want = hd.spacing === 'one-at-a-time' ? GROUP.gap['one-at-a-time'] * (active.length + 1) : hd.spacing === 'spread' ? GROUP.gap.spread * (active.length + 1) : 260;
    const last = Math.min(...active.map((g) => this.riders[g.id].arc));
    if (this.leadArc - last > want * 1.4) lead.spreadSeconds += dt;
    const far = active.some((g) => dist(g.pos, s.player.pos) > 650 && this.riders[g.id].arc < this.leadArc - 400);
    if (far) {
      lead.separatedSeconds += dt;
      if (s.clock.shift - this.separatedAt > 12) {
        this.separatedAt = s.clock.shift;
        this.emit({ kind: 'freeride', cue: 'separated', strength: 0.7 });
        this.toast('A guest is well behind: slow down or stop and regroup', 'warn');
      }
    }
    const slowest = Math.min(...active.map((g) => this.defs[g.id].pace));
    if ((s.player.ride?.speed ?? 0) > 70 * slowest && this.leadArc - last > 400) lead.outrunSeconds += dt;
    const route = this.route;
    if (route && closestPointOnPolyline(s.player.pos, route.line).distance > route.corridor * 1.6) lead.offRouteSeconds += dt;
  }

  private separatedAt = -Infinity;

  /**
   * Someone has gone over a lethal cliff. Riding ends at once; the record says who, where and how, plainly; base is
   * told and the aircraft is recalled for the group. Nothing scores it, no bonus drop follows, and no rescue
   * sequence is played out as if there were someone to treat.
   */
  private fatality(who: 'lead' | number, cliff: LethalCliff, at: Vec): void {
    const hd = this.hd;
    const s = this.state;
    if (hd.freeride.fatal) return;
    const name = who === 'lead' ? 'The Lead' : hd.guests[who].name;
    hd.freeride.fatal = { who, name, cliff: cliff.name, where: cliff.where, at: { ...at }, when: s.clock.shift };
    hd.freeride.warning = null;
    hd.guard = null;
    hd.order = 'hold';
    hd.decision = null;
    hd.bonus = 'unavailable';
    hd.bonusReason = 'The expedition was ended';
    if (s.player.ride) haltRide(s.player.ride);
    for (const g of this.activeGuests()) {
      const r = this.riders[g.id];
      if (r.ride) haltRide(r.ride);
      g.speed = 0;
      g.mode = 'held';
    }
    if (who !== 'lead') hd.guests[who].mode = 'evacuated';
    const run = hd.current;
    if (run) {
      run.seconds = s.clock.shift - this.runStart;
      run.incidents++;
      run.vertical = run.highest - run.lowest;
      run.guestsDown = this.activeGuests().length;
      run.leadership = scoreLeadership(hd.freeride.leadership, { ...run, fatal: true });
      hd.runs.push(run);
      hd.current = null;
    }
    this.emit({ kind: 'freeride', cue: 'fatal', strength: 0.4 });
    this.say('Lead', `Base, emergency: ${name === 'The Lead' ? 'the Lead has' : `${name} has`} gone over the ${cliff.name}, ${cliff.where}. Ending the descent.`, 'warn');
    this.say('Tomas', 'Base copies. Emergency response is under way. Kai is coming for the group; everyone stays where they are.', 'warn');
    this.log('dispatch', `${name} fell from the ${cliff.name}, ${cliff.where}. The expedition was ended and emergency services called.`);
  }

  checkEndExpedition(): string | null {
    return this.hd.freeride.fatal && this.hd.stage === 'descent' ? null : 'Nothing to end';
  }

  /** After a fatal fall: the group is flown out, and the trip's record is closed. A cut, not a flight to play. */
  endExpedition(): Result {
    const reason = this.checkEndExpedition();
    if (reason) return no(reason);
    const hd = this.hd;
    const s = this.state;
    const fatal = hd.freeride.fatal!;
    hd.region = 'resort';
    enterRegion(null);
    hd.heli.region = 'resort';
    hd.heli.pos = { ...HELIPAD.pos };
    hd.heli.at = 'helipad';
    hd.heli.phase = 'parked';
    hd.heli.agl = 0;
    hd.heli.speed = 0;
    hd.heli.status = 'On the resort pad';
    hd.heli.seats = SEAT_OFFSETS.map(() => null);
    hd.leadAboard = false;
    hd.moxieAboard = false;
    this.legs = [];
    s.player.ride = null;
    s.player.mode = 'foot';
    s.player.pos = nearestClear(add(HELIPAD.muster, { x: -40, y: 30 }));
    s.moxie.pos = nearestClear(add(s.player.pos, { x: -16, y: 12 }));
    for (const g of hd.guests) {
      g.region = 'resort';
      if (g.mode === 'evacuated') continue;
      g.mode = 'waiting';
      g.pos = nearestClear(add(HELIPAD.muster, { x: (g.id - 1.5) * 16, y: (g.id % 2) * 10 }));
    }
    if (s.control.owner === 'moxie') s.control.owner = 'lead';
    const home = hd.guests.filter((g) => g.mode === 'waiting').length;
    hd.stage = 'results';
    hd.results = {
      title: 'HELI-DROP — EXPEDITION ENDED',
      runs: hd.runs,
      guestsHome: home,
      evacuated: [],
      incidents: hd.incidents.length + 1,
      fuelLeft: Math.round(hd.heli.fuel),
      hour: hd.hour,
      outcome: `${fatal.name} fell from the ${fatal.cliff}, ${fatal.where}. Emergency services were called and the group was flown out. No bonus drop. No score is given for this trip.`,
      ended: `${fatal.name} · ${fatal.cliff}`,
    };
    this.log('crew', `Expedition ended: ${hd.results.outcome}`);
    this.transition('debrief');
    return OK;
  }

  // --- the guests --------------------------------------------------------------

  private activeGuests(): HeliGuestView[] {
    return this.hd.guests.filter((g) => g.mode === 'riding' || g.mode === 'held' || g.mode === 'walking');
  }

  private gapFor(order: number): number {
    const sp = this.hd.spacing;
    if (sp === 'pairs') {
      const steps = GROUP.gap.pairs;
      let total = steps[0];
      for (let i = 1; i <= order; i++) total += steps[(i - 1) % steps.length] ?? 30;
      return total;
    }
    const each = GROUP.gap[sp];
    return each * (order + 1);
  }

  private stepGuests(dt: number): void {
    const hd = this.hd;
    const s = this.state;
    if (hd.freeride.fatal) return;
    const stop = this.nextStop();
    const leadStill = (s.player.ride?.speed ?? 0) < 2;
    // Gather in at a stop, or at the valley pickup once the last stop is behind.
    // At the valley pickup the run is over: the group closes up on the Lead as soon as the Lead is in it.
    const gathering = stop ? leadStill && dist(s.player.pos, stop.pos) < 90 : this.atValley(s.player.pos);
    const active = this.activeGuests();
    const order = [...active].sort((a, b) => this.riders[b.id].arc - this.riders[a.id].arc);
    for (const [rank, g] of order.entries()) {
      const r = this.riders[g.id];
      const style = this.defs[g.id].style;
      if (!r.ride) {
        r.ride = newRide(g.kind, g.pos, g.facing);
        r.ride.surface = this.snow.surfaceAt(g.pos);
      }
      const ride = r.ride;
      ride.pos = { ...g.pos };
      r.arc = this.trailArcOf(g.pos, r.arc);
      const ahead = rank > 0 ? order[rank - 1] : null;
      // Down on a landing: they stay down until the Lead gets to them, or until they have got themselves up.
      const down = hd.freeride.assist.find((a) => a.guestId === g.id);
      if (down) {
        down.waited += dt;
        g.mode = 'held';
        g.speed = 0;
        // Experts are up on their own in a few seconds; the Lead riding over is quicker still.
        if (dist(s.player.pos, g.pos) < 60 || down.waited > GROUP.selfUp) {
          hd.freeride.assist = hd.freeride.assist.filter((a) => a !== down);
          this.say(g.name.split(' ')[0], dist(s.player.pos, g.pos) < 60 ? 'Thanks. I’m good to go.' : 'Up again. Took a minute.', 'info');
        }
        continue;
      }
      let allowed = gathering ? this.leadArc - GROUP.gather * (rank + 1) : this.leadArc - this.gapFor(rank);
      // The couloir: on any route, whatever was called, nobody drops into the narrows or rides them close behind the
      // rider ahead, so nobody's sluff runs onto anyone. Entering, they wait at the top until the one ahead is far enough down.
      const nearCouloir = (pos: Vec, arc: number, speed: number): boolean =>
        inCouloir(pos) || inCouloir(this.trailPoint(Math.min(this.leadArc, arc + Math.max(GROUP.lookahead, speed * GROUP.couloirLook))));
      const entering = nearCouloir(g.pos, r.arc, ride.speed);
      const aheadIn = !!ahead && nearCouloir(ahead.pos, this.riders[ahead.id].arc, ahead.speed);
      if (entering && ahead && aheadIn) allowed = Math.min(allowed, this.riders[ahead.id].arc - GROUP.couloirGap);
      // One at a time: nobody goes until the rider ahead is at the stop, as the regroup counts them. Into the couloir
      // it is as the call says: each goes when the one ahead is out of the narrows.
      if (hd.spacing === 'one-at-a-time' && ahead && stop) {
        const narrows = entering || aheadIn;
        const clear = narrows ? !aheadIn || ahead.pos.y > FANG.pinch + GROUP.narrowsOut : this.atStop(ahead.pos, stop);
        if (!clear) allowed = Math.min(allowed, this.riders[ahead.id].arc - (narrows ? GROUP.couloirGap : GROUP.gap['one-at-a-time']));
      }
      let hold = hd.order === 'hold' || r.arc >= allowed - 4 || (!!ahead && dist(ahead.pos, g.pos) < 14 && this.riders[ahead.id].arc > r.arc);
      // Each rider sets off a beat after the one ahead, in their own time: nobody moves in step.
      if (hold) r.waiting = 0;
      else if (ride.speed < 1 && r.waiting < style.reaction) {
        r.waiting += dt;
        hold = true;
      }
      if (r.walkTo) {
        // Skating it out along the Lead's track: across a flat or up a short rise. They go on until the snow ahead
        // tips down again (or the track says wait), then glide off it at a skating speed, not from a standstill.
        const before = g.pos;
        const next = this.trailPoint(Math.min(allowed, r.arc + GROUP.lookahead));
        if (dist(next, g.pos) > 8) r.walkTo = next;
        g.pos = moveThrough(g.pos, this.walk(g.pos, r.walkTo, dt, GROUP.skate.speed), OBSTACLE.rider, false).pos;
        g.mode = 'walking';
        const way = normalize(sub(r.walkTo, g.pos));
        if (Math.hypot(way.x, way.y) > 0.5) g.facing = way;
        const fall = (terrainHeight(g.pos.x, g.pos.y) - terrainHeight(g.pos.x + g.facing.x * 20, g.pos.y + g.facing.y * 20)) / 20;
        const done = hold || dist(g.pos, r.walkTo) < 6 || dist(before, g.pos) < 0.05 || fall > GROUP.skate.grade;
        if (done) {
          r.walkTo = null;
          r.stuck = 0;
          r.ride = newRide(g.kind, g.pos, g.facing);
          if (!hold && fall > GROUP.skate.grade) r.ride.speed = GROUP.skate.off;
        }
        continue;
      }
      const track = this.trailPoint(Math.min(allowed, r.arc + GROUP.lookahead));
      let aim = this.ownLine(g.id, track, r.arc, allowed, ride);
      // The feature ahead: their own call, made once as they come up to it.
      const call = this.callFeature(g, r, aim, ride, hold);
      let jump = false;
      if (call) {
        if (call.take) {
          const f = call.feature;
          aim = { x: f.lip.x + f.forward.x * 40, y: f.lip.y + f.forward.y * 40 };
          jump = true;
        } else if (call.around) {
          // Round the end of it, then on down past the lip on that side.
          const f = call.feature;
          aim = dist(ride.pos, call.around) < 18 || featureCoordinates(f, ride.pos).along > -4 ? add(call.around, scale(f.forward, 60)) : call.around;
        }
      }
      // A lethal cliff is never ridden at: their line comes back to the Lead's track, and close to a lip they stop.
      let brake = hold;
      const lip = cliffMargin(aim);
      if (lip && lip.gap < 45) aim = track;
      const heading = { x: Math.cos(ride.heading), y: Math.sin(ride.heading) };
      const soon = add(ride.pos, scale(heading, Math.max(12, ride.speed * 0.9)));
      const edge = cliffMargin(soon);
      if (lethalCliffAt(soon) || wentOver(ride.pos, soon) || (edge && edge.gap < 14)) {
        brake = true;
        aim = track;
      }
      // The Rim Cliffs are the Lead's to huck. A guest whose line runs off the lip takes the way round its end.
      const huck = crossedHuck(ride.pos, soon) ?? crossedHuck(ride.pos, aim);
      if (huck && !ride.air) {
        aim = huckBypass(huck, ride.pos);
        if (ride.speed > GROUP.timberSpeed) brake = true;
      }
      // Through the trees an expert looks ahead and picks the gap: round the next trunk or log on their line, at a
      // pace their precision holds. Off a feature they are committed to, the line is the feature's.
      // The timber read ahead as well as underfoot: an expert is down to their tree pace by the time they are in it.
      const lookTo = Math.max(20, ride.speed * 1.1);
      const timber = wildForest(ride.pos.x, ride.pos.y) > 0.3 || wildForest(ride.pos.x + Math.cos(ride.heading) * lookTo, ride.pos.y + Math.sin(ride.heading) * lookTo) > 0.3;
      // A log across their line that the Lead hopped: they hop it too, timed to be over it at the top of the hop.
      // Any other log, and every trunk, they ride round.
      let hop: number | undefined;
      const along = { x: Math.cos(ride.heading), y: Math.sin(ride.heading) };
      // Seen as far ahead as they would start to ride round it, so they commit to the Lead's line over it instead.
      const log = !jump && !hold && !ride.air ? logAcross(ride.pos, along, AVOID.look, EXPERT.logUnder) : null;
      if (log && this.leadHopped.has(log.id) && ride.speed >= HOP_SPEED && hd.order !== 'slow') {
        aim = track;
        if (hopNow(log.gap, log.span, log.height, ride.speed)) hop = hopKick(log.height, log.gap, log.span, ride.speed, ride.pos, { x: Math.cos(ride.heading), y: Math.sin(ride.heading) });
      } else if (!jump && !hold) aim = wayAround(ride.pos, aim);
      if (timber && !entering && ride.speed > GROUP.timberSpeed + 14 * style.precision) brake = true;
      // Into the couloir and down it under control, and never run away with it on the open slope above.
      // On the ice at the bottom the edges cannot hold that: it runs away with them until the apron's powder slows them.
      const icy = ride.surface === 'icy';
      if (entering && ride.speed > GROUP.couloirSpeed + 10 * style.precision + (icy ? GROUP.iceRun : 0)) brake = true;
      if (ride.speed > GROUP.openSpeed) brake = true;
      const deep = ride.surface === 'deep';
      const pace = this.defs[g.id].pace * (hd.order === 'slow' ? GROUP.slowPace : 1) * (deep ? style.powder : 1) * (1 - 0.15 * this.fatigue(g.id));
      const steer = hold ? { x: 0, y: 0 } : sub(aim, ride.pos);
      // Going for a powder mogul, they read it again coming up to the lip at the speed they really have: carrying
      // more than the landing below wants, they let it go and ride over the hump instead.
      if (jump && call?.feature.mogul && !ride.air && !call.checked && featureCoordinates(call.feature, ride.pos).along > -GROUP.mogulRecheck) {
        call.checked = true;
        if (forecastFlight(call.feature, ride.speed).impact > CLEAN_IMPACT * GROUP.mogulImpact) call.take = false;
      }
      if (jump && call && !call.take) jump = false;
      // Setting up for it: down to the speed they meant to hit it at, and off the brake before the lip.
      if (jump && call?.feature.mogul && !ride.air && ride.speed > GROUP.mogulSpeed + 2 && featureCoordinates(call.feature, ride.pos).along < -GROUP.mogulRecheck) brake = true;
      // Going for a powder mogul, they pop it at its lip, as the Lead does with A.
      const at = jump && call?.feature.mogul && !ride.air ? featureCoordinates(call.feature, ride.pos).along : null;
      const pop = at !== null && at > -(ride.speed / 60 + 2) && at < 0;
      const out: RideResult = stepRide(ride, {
        steer, brake, target: null, through: true, pace, push: !hold && ride.speed < 4, hop, pop,
        naturalJumps: jump, spot: style.airControl,
      }, this.snow, dt);
      this.guestTrick(g, r, ride);
      const moved = dist(g.pos, ride.pos);
      g.pos = { ...ride.pos };
      g.facing = { x: Math.cos(ride.heading), y: Math.sin(ride.heading) };
      g.speed = ride.speed;
      g.mode = hold && ride.speed < 1 ? 'held' : 'riding';
      if (!hold) r.riding += dt;
      if (out.moved > 0 || moved > 0) this.snow.ride(sub(g.pos, scale(g.facing, moved)), g.pos);
      if (out.hit && (out.impact ?? 0) > 14 && out.hit.kind !== 'edge') hd.freeride.leadership.collisions++;
      if (out.landing) this.guestLanded(g, r, out);
      // Over the edge of a lethal cliff: only a path that went there gets there.
      const cliff = lethalCliffAt(g.pos) ?? wentOver(sub(g.pos, scale(g.facing, Math.max(moved, out.moved ?? 0))), g.pos);
      if (cliff) {
        this.fatality(g.id, cliff, g.pos);
        return;
      }
      // Asked to go and getting nowhere (stalled, or pushing and sliding back): skate it out.
      if (!hold && !ride.air && ride.speed < 4 && (dist(aim, g.pos) > 20 || allowed - r.arc > 30)) r.stuck += dt;
      else r.stuck = 0;
      if (r.stuck > GROUP.stuckWalk) r.walkTo = aim;
      this.watchHazards(g, r, dt);
    }
  }

  // =====================================================================================
  // Titan Mountain: an extreme day with Tomas (rules in titan-day.ts)
  // =====================================================================================

  /** Moxie's squirrels are on: her day off, Titan Mountain's runs, or her fifteen at the foot of a lap with Tomas. */
  private get hunting(): boolean {
    return this.moxieDay || this.titanDay || !!this.hd.hunt?.gate;
  }

  /** Tomas's pace against his Wild Mountain pace: faster on Titan, and faster again on the second run. */
  private get tomasTuck(): number {
    return this.hd.titan ? titanRun(this.hd.titan.run).tuck : 1;
  }

  private get tomasShare(): number {
    return this.hd.titan ? titanRun(this.hd.titan.run).pace : 1;
  }

  /** How far from the Lead Moxie goes after a squirrel she has chosen herself: close round the Lead on Titan. */
  private get moxieLeash(): number {
    return this.hd.titan ? TITAN_DAY.leash : this.hd.hunt?.gate ? TOMAS_HUNT.leash : HUNT.leash;
  }

  /** How much harder a landing Tomas and the Lead ride away from: on Titan Mountain only. */
  private get absorb(): number {
    return this.titanDay ? TITAN_DAY.absorb : 1;
  }

  /** At the end of the run: the valley pickup's aircraft, or on Titan Mountain the snowcat at its foot. */
  private atFinish(p: Vec): boolean {
    return this.titanDay ? atCopter(p, TITAN_FINISH.pos, TITAN_FINISH.reach) : atCopter(p);
  }

  /**
   * First light at the resort pad: the doors open and the rotor ticking over, and loading up is the first scene
   * (`stepTitanBoarding`). Tomas's kit is his own to check and Moxie's harness was seen to over breakfast.
   */
  private startTitanDay(): void {
    const hd = this.hd;
    const s = this.state;
    const tomas = hd.guests[0];
    hd.checklist.moxieReady = true;
    hd.checklist.briefing = true;
    hd.base = 'Ines on base radio at the helipad';
    hd.hour = TITAN_DAY.dawn;
    s.tomas.status = 'Riding with you today';
    if (tomas) {
      tomas.met = true;
      tomas.checks.present = true;
      tomas.checks.gps = 'tracking';
      for (const item of GEAR_CHECKS) {
        tomas.checks[item] = 'ready';
        tomas.checks.findings[item] = 'Checked by Tomas himself';
      }
      tomas.mode = 'waiting';
    }
    s.player.mode = 'foot';
    s.player.ride = null;
    hd.heli.doorOpen = true;
    hd.heli.rotor = 0.35;
    hd.heli.status = 'On the pad at first light, doors open, rotor ticking over';
    hd.stage = 'flight-out';
    this.stepTitanBoarding(0);
    this.syncGuests();
    this.log('crew', 'First light on the resort pad: the Lead, Tomas and Moxie loading up for Titan Mountain.');
  }

  /** A point by the aircraft, from its own frame: `x` toward the nose, `y` toward its right (the door is on its left). */
  private byCraft(x: number, y: number): Vec {
    const h = this.hd.heli;
    return add(h.pos, rotate({ x: x * CRAFT.size, y: y * CRAFT.size }, h.heading));
  }

  /**
   * Loading up on the resort pad, by the scene's clock (`titanBoarding`): Tomas and the Lead carry their gear from the
   * muster to the basket on the left skid, Moxie at the Lead's heel; then in through the door, Tomas, Moxie and the
   * Lead, into their seats; then belts, the doors and the spool. Nothing here is the player's to steer.
   */
  private stepTitanBoarding(dt: number): void {
    const hd = this.hd;
    const s = this.state;
    const t = hd.titan as TitanDayState;
    const k = t.scene?.id === 'board' ? t.scene.t : TITAN_BOARD.length;
    const B = TITAN_BOARD;
    const b = titanBoarding(k);
    // Along a path of points, each reached at its time: standing at the first before, at the last after.
    const along = (path: readonly [number, Vec][], at: number): { pos: Vec; moving: boolean; facing: Vec | null } => {
      if (at <= path[0][0]) return { pos: { ...path[0][1] }, moving: false, facing: null };
      for (let i = 1; i < path.length; i++) {
        const [t1, p1] = path[i];
        const [t0, p0] = path[i - 1];
        if (at < t1) {
          const u = (at - t0) / Math.max(1e-6, t1 - t0);
          const moving = dist(p0, p1) > 0.5;
          return { pos: lerp(p0, p1, u), moving, facing: moving ? normalize(sub(p1, p0)) : null };
        }
      }
      return { pos: { ...path[path.length - 1][1] }, moving: false, facing: null };
    };
    const door = this.door();
    const muster = (dx: number, dy: number): Vec => this.byCraft(44 + dx, -52 + dy);
    // Stood clear of the basket's frame and the skis in it, not in them.
    const basket = (dx: number): Vec => this.byCraft(-14 + dx, -31);
    // In at the door the long way round: past the front of the basket, where the ski tips stick out, then up over
    // the skid and in (the picture lifts them over it: see WorldScene.boardStep).
    const past = this.byCraft(16, -31);
    const skid = this.byCraft(13, -20);
    const tomas = hd.guests[0];
    if (tomas && tomas.mode !== 'seated') {
      const w = along([[B.carry[0], muster(0, 0)], [B.carry[1], basket(0)], [B.loaded + 0.6, basket(0)], [B.tomasIn - 0.8, past], [B.tomasIn - 0.35, skid], [B.tomasIn, door]], k);
      tomas.pos = w.pos;
      tomas.region = 'resort';
      tomas.mode = w.moving ? 'boarding' : 'waiting';
      tomas.facing = w.facing ?? (k < B.carry[1] ? normalize(sub(basket(0), tomas.pos)) : k < B.loaded + 0.6 ? normalize(sub(this.byCraft(-14, 0), tomas.pos)) : normalize(sub(door, tomas.pos)));
      if (b.aboard.tomas) {
        const seat = this.firstFreeSeat();
        hd.heli.seats[seat] = tomas.id;
        tomas.seat = seat;
        tomas.mode = 'seated';
        this.emit({ kind: 'heli', cue: 'door', strength: 0.3 });
      }
    }
    if (!hd.leadAboard) {
      const w = along([[B.carry[0] + 0.3, muster(8, 12)], [B.carry[1] + 0.3, basket(10)], [B.tomasIn + 0.6, basket(10)], [B.leadIn - 1.1, past], [B.leadIn - 0.5, skid], [B.leadIn, door]], k);
      const from = s.player.pos;
      s.player.pos = w.pos;
      s.player.moving = w.moving;
      s.player.facing = w.facing ?? normalize(sub(k < B.carry[1] ? basket(10) : k < B.tomasIn ? this.byCraft(-14, 0) : door, from));
      if (b.aboard.lead) {
        s.player.moving = false;
        hd.leadAboard = true;
        hd.heli.seats[SEAT.lead] = 'lead';
        this.emit({ kind: 'heli', cue: 'door', strength: 0.3 });
      }
    }
    if (!hd.moxieAboard) {
      // At the Lead's heel to the basket, then in at the door the moment Tomas is in.
      // Out beside the Lead, not underfoot; then waiting forward of the basket, and up and in after Tomas.
      const w = along([[B.carry[0] + 0.3, muster(2, 22)], [B.carry[1] + 0.3, this.byCraft(-8, -41)], [B.tomasIn + 0.2, this.byCraft(18, -38)], [B.moxieIn - 0.35, skid], [B.moxieIn, door]], k);
      s.moxie.pos = w.pos;
      s.moxie.moving = w.moving;
      if (w.facing) s.moxie.facing = w.facing;
      if (b.aboard.moxie) {
        s.moxie.moving = false;
        hd.moxieAboard = true;
        hd.heli.seats[SEAT.moxie] = 'moxie';
      }
    }
    hd.heli.basket = b.basket;
    hd.heli.belted = { ...b.belted };
    if (!b.door && hd.heli.doorOpen) {
      hd.heli.doorOpen = false;
      hd.heli.status = 'Doors shut, belts on';
      if (!this.flying) this.planOutbound();
    }
    void dt;
  }

  /** The end of a Titan scene that has a length: the loading-up becomes the flight, the top hands over to the run, lunch is done. */
  private endTitanScene(scene: TitanScene): void {
    const t = this.hd.titan as TitanDayState;
    if (scene.id === 'board') {
      this.finishTitanBoarding();
      t.scene = titanScene('dawn');
      return;
    }
    t.scene = null;
    if (scene.id === 'reveal') this.beginTitanRun();
    if (scene.id === 'lunch') this.afterLunch();
  }

  /** Everyone into their seats, belted, the doors shut and the flight planned: the loading-up done, or skipped. */
  private finishTitanBoarding(): void {
    const t = this.hd.titan as TitanDayState;
    if (t.scene?.id === 'board') t.scene.t = TITAN_BOARD.length;
    this.stepTitanBoarding(0);
    this.pinAboard();
  }

  /**
   * Out to Titan Mountain from the resort, east and two valleys on; or, from the lodge or the pad at the foot, straight
   * up over the face. Either way the pad board opens in the hover there.
   */
  private planTitanOutbound(): void {
    const hd = this.hd;
    hd.heli.dest = 'Titan Mountain';
    if (hd.heli.region === 'titan') {
      this.plan(
        { kind: 'spool', hold: () => null },
        { kind: 'climb', agl: HELI.cruiseAgl },
        { kind: 'fly', path: [{ ...TITAN_HOVER }], agl: HELI.cruiseAgl, speed: HELI.cruise },
      );
      this.openTitanBoard();
      return;
    }
    this.plan(
      { kind: 'spool', hold: () => transitHold(this.skyNow('resort'), this.skyNow('titan')) },
      { kind: 'climb', agl: HELI.cruiseAgl },
      { kind: 'fly', path: RESORT_EXIT.map((p) => ({ ...p })), agl: HELI.cruiseAgl, speed: HELI.cruise },
      ...crossing('titan', { x: 4600, y: 4600 }),
      { kind: 'fly', path: [{ x: 4600, y: 4600 }, { ...TITAN_HOVER }], agl: HELI.cruiseAgl, speed: HELI.cruise },
    );
  }

  /** A hover over the face with the pad board open, until a pad is chosen. */
  private openTitanBoard(): void {
    const t = this.hd.titan as TitanDayState;
    t.pad = null;
    t.pads = titanPadsFor(t.run, this.skyNow('titan'));
    this.plan({ kind: 'hover', why: 'route', until: () => t.pad !== null || this.hd.stage === 'return-flight' });
  }

  /** Each step: the pad board open or shut, what the wind allows on each pad, and the scene over the picture. */
  private stepTitanBoard(dt: number): void {
    const t = this.hd.titan as TitanDayState;
    const open = this.routeBoardOpen && t.pad === null;
    if (open) t.pads = titanPadsFor(t.run, this.skyNow('titan'));
    if (open && !t.board) {
      // The dawn flight is over once the face is under the aircraft.
      if (t.scene?.id === 'dawn') t.scene = null;
      const shut = TITAN_DROP_PADS.filter((id) => t.pads[id]);
      const why = shut.length ? ` ${shut.map((id) => TITAN_PADS[id].name).join(' and ')} ${shut.length === 1 ? 'is' : 'are'} shut: ${t.pads[shut[0]]}.` : ' Every pad is open.';
      if (t.run >= TITAN_DAY.finale.run) this.say('Kai', 'Titan Summit, open at last. Which of Tomas’s two lines off it?', 'info');
      else this.say('Kai', `Titan Mountain. Which pad?${why}`, 'info');
      if (t.run === 1 && t.attempt === 1) this.say('Tomas', 'Your call, Lead. Every pad has two lines of mine under it: pick one.', 'info');
    }
    t.board = open;
    if (t.scene) {
      const before = t.scene.t;
      t.scene.t += dt;
      // A line over the headset comes in with the click of the intercom.
      if (t.scene.lines.some((l) => l.radio && l.at > before && l.at <= t.scene!.t)) this.emit({ kind: 'titan', cue: 'intercom' });
      if (t.scene.id === 'board' && Object.values(TITAN_BOARD.belts).some((at) => at > before && at <= t.scene!.t)) this.emit({ kind: 'titan', cue: 'buckle' });
      if (t.scene.length !== null && t.scene.t >= t.scene.length) this.endTitanScene(t.scene);
    }
  }

  /** The scene over the picture can be closed; the dawn flight's skips the flight to the pad board. */
  checkTitanScene(): string | null {
    return this.hd.titan?.scene ? null : 'No scene playing';
  }

  skipTitanScene(): Result {
    const reason = this.checkTitanScene();
    if (reason) return no(reason);
    const t = this.hd.titan as TitanDayState;
    const scene = t.scene as TitanScene;
    // Skipping the loading-up skips the flight too: everyone is belted in and the next thing is the pad board.
    if (scene.id === 'board') this.finishTitanBoarding();
    const flight = scene.id === 'dawn' || scene.id === 'board';
    if (scene.id === 'reveal' || scene.id === 'lunch') {
      this.endTitanScene(scene);
      return OK;
    }
    t.scene = null;
    if (flight && !this.checkSkip()) this.skipFlight();
    return OK;
  }

  /** The lines of the scene that are up so far, for the panel. */
  titanSceneLines(): { speaker: string | null; text: string; radio: boolean; brief: boolean }[] {
    const sc = this.hd.titan?.scene;
    return sc ? sceneLines(sc).map((l) => ({ speaker: l.speaker, text: l.text, radio: !!l.radio, brief: !!l.brief })) : [];
  }

  checkTitanPad(id: TitanPadId, line?: string | null): string | null {
    const t = this.hd.titan;
    if (!t) return 'Only on Titan Mountain';
    if (!this.routeBoardOpen || t.pad !== null) return 'The pad board opens over the face';
    if (!TITAN_DROP_PADS.includes(id)) return 'Not a pad to drop from';
    if (line && !titanLinesFrom(id).some((l) => l.id === line)) return 'Not one of Tomas’s lines from that pad';
    return t.pads[id] ?? null;
  }

  /**
   * The pad, and with it Tomas's line: he has two under every pad, and goes down the one picked, or else the two
   * turn and turn about, run by run.
   */
  chooseTitanPad(id: TitanPadId, line?: string | null): Result {
    const reason = this.checkTitanPad(id, line);
    if (reason) return no(reason);
    const hd = this.hd;
    const t = hd.titan as TitanDayState;
    this.setTitanLine(id, line);
    const pad = TITAN_PADS[id];
    hd.decisions.push({ stop: 'pad', choice: pad.name, at: this.state.clock.shift });
    this.say('Tomas', (this.titanLine as TitanLine).says, 'info');
    this.say('Kai', `${pad.name}. Setting down.`, 'info');
    this.log('crew', `Run ${t.run} on Titan Mountain: ${pad.name}, then ${t.lineName}.`);
    // Off the hover and across to it at a brisk run over the timber, not the crawl of the last of a landing the whole
    // way (well over a minute to the far pads): to just short of it, then down onto it as onto any pad.
    const A = TITAN_DAY.padRun;
    const at = this.padPos(id);
    const from = hd.heli.pos;
    hd.heli.dest = pad.name;
    // In at the speed the landing takes it up at from there (`min(30, gap)`), so there is no lurch at the change.
    if (dist(from, at) > A.short + 1) this.plan({ kind: 'fly', path: [add(at, scale(normalize(sub(from, at)), A.short))], agl: HELI.hoverAgl * 2, speed: A.speed, end: A.short + FLY_THERE / 2 });
    this.plan({ kind: 'land', at: id, hold: () => titanPadHold(this.skyNow('titan'), id) });
    return OK;
  }

  private setTitanLine(pad: TitanPadId, id?: string | null): void {
    const t = this.hd.titan as TitanDayState;
    const line = titanLineFrom(pad, t.run, id);
    t.pad = pad;
    t.line = line.id;
    t.lineName = line.name;
    this.titanLine = line;
    this.tomasLine = titanTomasLine(line);
    this.tomasRouteNow = titanRoute(line);
    this.tomasWhooped = false;
    this.tomasJumps = jumpsAlong(line.line);
  }

  /** The aircraft, once the party is off it: down to the pad at the foot, to wait by the snowcat. */
  private planToTitanBase(): void {
    const h = this.hd.heli;
    h.dest = 'Titan Base';
    if (h.rotor < 1) this.plan({ kind: 'spool', hold: () => null });
    this.plan(
      { kind: 'climb', agl: HELI.cruiseAgl * 0.6 },
      { kind: 'fly', path: TITAN_DOWN.filter((p) => p.y > h.pos.y + 200).map((p) => ({ ...p })), agl: HELI.cruiseAgl * 0.6, speed: HELI.cruise },
      { kind: 'land', at: 'titan-base-lz', hold: () => null },
    );
  }

  /** Low on fuel at the foot: out to the resort pad to refuel while the snowcat goes up, then back to the lodge pad. */
  private planTitanRefuel(): void {
    const h = this.hd.heli;
    (this.hd.titan as TitanDayState).refuel = true;
    h.dest = 'the resort pad, to refuel';
    if (h.rotor < 1) this.plan({ kind: 'spool', hold: () => null });
    this.plan(
      { kind: 'climb', agl: HELI.cruiseAgl },
      { kind: 'fly', path: [{ ...TITAN_EXIT }], agl: HELI.cruiseAgl, speed: HELI.cruise },
      ...crossing('resort', RESORT_ENTRY[1]),
      { kind: 'fly', path: RESORT_ENTRY.slice(1).map((p) => ({ ...p })), agl: HELI.cruiseAgl * 0.5, speed: HELI.approach },
      { kind: 'land', at: 'helipad', hold: () => null },
    );
  }

  /** Refuelled at the resort pad: tanks full, and back across to the lodge pad. */
  private titanRefuelled(): void {
    const h = this.hd.heli;
    h.fuel = FUEL.capacity;
    h.dest = 'Lodge Helipad';
    this.say('Kai', 'Topped up at the resort. Heading back for you: the lodge pad.', 'info');
    this.log('crew', 'Kai refuelled at the resort pad, back to Titan Lodge.');
    this.plan(
      { kind: 'spool', hold: () => transitHold(this.skyNow('resort'), this.skyNow('titan')) },
      { kind: 'climb', agl: HELI.cruiseAgl },
      { kind: 'fly', path: RESORT_EXIT.map((p) => ({ ...p })), agl: HELI.cruiseAgl, speed: HELI.cruise },
      ...crossing('titan', { x: 4600, y: 4600 }),
      { kind: 'fly', path: [{ x: 4600, y: 4600 }, { x: 4300, y: 5000 }], agl: HELI.cruiseAgl * 0.6, speed: HELI.cruise },
      { kind: 'land', at: 'lodge-lz', hold: () => null },
    );
  }

  /** The aircraft up to the lodge pad to meet the snowcat. */
  private planToTitanLodge(): void {
    const h = this.hd.heli;
    h.dest = 'Lodge Helipad';
    if (h.rotor < 1) this.plan({ kind: 'spool', hold: () => null });
    this.plan(
      { kind: 'climb', agl: HELI.cruiseAgl * 0.6 },
      { kind: 'fly', path: [{ x: 5600, y: 11000 }, { x: 5700, y: 6000 }, { x: 4300, y: 5000 }], agl: HELI.cruiseAgl * 0.6, speed: HELI.cruise },
      { kind: 'land', at: 'lodge-lz', hold: () => null },
    );
  }

  /**
   * The run under way: Tomas counts them in and Moxie's clock starts. Off a top pad this is once the camera has shown
   * them the mountain (the reveal); everything that runs on the clock was held until then.
   */
  private beginTitanRun(): void {
    const hd = this.hd;
    if (!hd.titan || hd.stage !== 'descent' || !this.route) return;
    this.say('Tomas', hd.titan.run > 1 ? 'Second run, and I’m not holding back. Three, two, one… see you at the snowcat!' : 'Three, two, one… see you at the snowcat!', 'info');
    this.startHunt(this.route as DropRoute);
  }

  /** The top of the mountain on the screen: nobody moves and no clock runs, and Tomas's drop-in waits for it. */
  private holdForReveal(dt: number): boolean {
    const t = this.hd.titan;
    if (t?.scene?.id !== 'reveal') return false;
    this.tomasDropAt += dt;
    this.runStart += dt;
    const s = this.state;
    if (s.player.ride) s.player.ride.speed = 0;
    s.player.moving = false;
    s.moxie.moving = false;
    return true;
  }

  // --- the Après Restaurant & Bar ---------------------------------------------------------------

  checkTitanLunch(): string | null {
    const hd = this.hd;
    const t = hd.titan;
    if (!t?.lodge || hd.stage !== 'lodge') return 'Only at Titan Lodge';
    if (t.scene) return 'Wait for the scene to finish';
    if (t.lunched) return 'Lunch is eaten';
    return null;
  }

  /** A break at the Après: out on the patio, the Lead and Tomas with a burger and a beer, Moxie at their feet with a treat. */
  lunchAtApres(): Result {
    const reason = this.checkTitanLunch();
    if (reason) return no(reason);
    const hd = this.hd;
    const s = this.state;
    const t = hd.titan as TitanDayState;
    this.reclaimLeadForTransition(s.control.owner === 'moxie');
    t.lunched = true;
    t.scene = titanScene('lunch');
    const table = TITAN_APRES.table;
    s.player.mode = 'foot';
    s.player.ride = null;
    s.player.moving = false;
    s.player.pos = { ...TITAN_APRES.seats.lead };
    s.player.facing = normalize(sub(table, s.player.pos));
    const tomas = hd.guests[0];
    if (tomas) {
      tomas.pos = { ...TITAN_APRES.seats.tomas };
      tomas.facing = normalize(sub(table, tomas.pos));
      tomas.mode = 'ready';
    }
    s.moxie.pos = { ...TITAN_APRES.dog };
    s.moxie.facing = normalize(sub(table, s.moxie.pos));
    s.moxie.moving = false;
    hd.decisions.push({ stop: 'lodge', choice: 'Lunch at the Après', at: s.clock.shift });
    this.emit({ kind: 'titan', cue: 'cheers' });
    this.log('tour', 'Lunch on the Après patio at Titan Lodge: burgers and a beer, and a treat for Moxie.');
    return OK;
  }

  /** Up from the table and out on the patio's steps, ready for the second run. */
  private afterLunch(): void {
    const hd = this.hd;
    const s = this.state;
    s.player.pos = nearestClear({ ...TITAN_APRES.steps });
    s.player.facing = { x: 0, y: 1 };
    s.moxie.pos = nearestClear(add(s.player.pos, { x: -14, y: 10 }));
    const tomas = hd.guests[0];
    if (tomas) {
      tomas.pos = nearestClear(add(s.player.pos, { x: 22, y: 4 }));
      tomas.facing = { x: 0, y: 1 };
    }
    this.say('Tomas', 'Good lunch. Now: ski from here, or the copter to the top?', 'info');
  }

  /**
   * At the foot with a run done: Moxie comes back to the Lead on her own four feet, round the trees, at her run,
   * before anyone goes anywhere. She is not carried along by the walk to the aircraft.
   */
  private stepTitanRegroup(dt: number): void {
    const t = this.hd.titan;
    const s = this.state;
    if (!t?.regroup) return;
    const m = s.moxie;
    if (this.regroupPath.length) {
      const from = { ...m.pos };
      let budget = TITAN_DAY.runBack * dt;
      while (budget > 0 && this.regroupPath.length) {
        const target = this.regroupPath.length === 1 ? s.player.pos : this.regroupPath[0];
        const d = dist(m.pos, target);
        if (d <= budget) {
          m.pos = { ...target };
          budget -= d;
          this.regroupPath.shift();
        } else {
          m.pos = add(m.pos, scale(normalize(sub(target, m.pos)), budget));
          budget = 0;
        }
        if (dist(m.pos, s.player.pos) <= TITAN_DAY.regroup * 0.6) this.regroupPath = [];
      }
      m.moving = dist(from, m.pos) > 0.01;
      if (m.moving) m.facing = normalize(sub(m.pos, from));
      if (!this.regroupPath.length) m.state = 'heel';
    } else this.stepMoxie(dt);
    if (s.moxie.state !== 'returning' && dist(s.moxie.pos, s.player.pos) <= TITAN_DAY.regroup && !s.moxie.aboard) {
      t.regroup = false;
      s.moxie.moving = false;
      s.moxie.cue = '';
      this.say('Lead', 'Here she is. Good girl, Moxie!', 'good');
    }
  }

  /**
   * Moxie's way back to the Lead at the foot when she is well up the mountain: onto the line the run was skied where it
   * passes nearest her, down it, and in to the Lead. Nearby, none: she comes in round the trunks by herself.
   */
  private runBackPath(from: Vec, line: readonly Vec[], to: Vec): Vec[] {
    if (line.length < 2 || dist(from, to) < TITAN_DAY.runPath) return [];
    const at = closestPointOnPolyline(from, line);
    const path: Vec[] = [{ ...at.point }];
    let along = 0;
    for (let i = 0; i < line.length - 1; i++) {
      along += dist(line[i], line[i + 1]);
      if (along > at.along) path.push({ ...line[i + 1] });
    }
    path.push({ ...to });
    return path;
  }

  checkSkipTitanRegroup(): string | null {
    return this.hd.titan?.regroup && this.hd.stage === 'complete' ? null : 'Moxie is with you';
  }

  /** Skip her run back: she is at the Lead's heel. */
  skipTitanRegroup(): Result {
    const reason = this.checkSkipTitanRegroup();
    if (reason) return no(reason);
    const s = this.state;
    const m = s.moxie;
    this.regroupPath = [];
    m.pos = add(s.player.pos, add(scale(s.player.facing, -40), { x: -s.player.facing.y * 24, y: s.player.facing.x * 24 }));
    m.facing = { ...s.player.facing };
    m.state = 'heel';
    m.moving = false;
    this.stepTitanRegroup(0);
    return OK;
  }

  /** Titan's squirrels: a count for the run, in the timber down Tomas's line, and a few more above the snowcat. */
  private startTitanHunt(route: DropRoute): void {
    const hd = this.hd;
    const t = hd.titan as TitanDayState;
    const goals = titanRun(t.run);
    const world = this.huntGround();
    const lap = hd.drops;
    const squirrels = plantSquirrels(this.scenario.seed, lap, route.line, world, Math.round(goals.goal * TITAN_DAY.perGoal), TITAN_DAY.onFields);
    // The timber above the snowcat, for the dog the player is handed once the Lead is down.
    const length = polylineLength(route.line);
    const foot: Vec[] = [];
    for (let a = Math.max(0, length - TITAN_DAY.footReach); a <= length; a += 200) foot.push(pointAlong(route.line, a));
    if (foot.length > 1) {
      for (const q of plantSquirrels(this.scenario.seed, lap + 1000, foot, world, Math.round(goals.goal * TITAN_DAY.foot), 0)) {
        if (squirrels.some((o) => dist(o.home, q.home) < HUNT.home.apart)) continue;
        q.id = squirrels.length;
        squirrels.push(q);
      }
    }
    hd.hunt = {
      lap, bonus: false, seconds: 0, left: goals.seconds, over: false, frenzy: false, squirrels, treed: 0, rocks: [], flags: 0,
      scent: { strength: 0, id: null, toward: null, distance: null, under: false }, chase: null, leadAt: null, called: false,
      goal: goals.goal, limit: goals.seconds,
    };
    t.wells = 0;
    t.creek = 0;
    t.stuck = null;
    t.warning = null;
    t.handed = false;
    t.prompt = null;
    // The snowcat is already down at the yard, idling, for whoever makes the bottom.
    const yard = TITAN_CAT.waits;
    const out = titanRoadPoint(160);
    const heading = Math.atan2(out.y - yard.y, out.x - yard.x);
    this.state.cat.pos = { ...yard };
    this.state.cat.facing = { x: Math.cos(heading), y: Math.sin(heading) };
    this.state.cat.state = 'waiting';
    this.state.cat.motion = undefined;
    this.state.cat.status = 'Waiting at the yard at the foot of Titan Mountain';
    this.say('Lead', `${Math.round(goals.seconds / 60)} minutes, Moxie: ${goals.goal} squirrels. I’m after Tomas. Go!`, 'info');
    const onFields = squirrels.filter((q) => q.field).length;
    this.log('tour', `Run ${t.run} on Titan Mountain: ${squirrels.length - onFields} squirrels in the timber, ${onFields} white ones out on the snow.`);
  }

  /** In a tree well or the creek: the Lead digs or climbs out, and is set on the snow beside it. True while stuck. */
  private stepTitanStuck(dt: number): boolean {
    const t = this.hd.titan;
    const s = this.state;
    const k = t?.stuck;
    if (!t || !k) return false;
    if (k.kind === 'well') this.stepTitanWell(k);
    const digging = k.kind === 'well' && k.tomas === 'digging' && !!k.found;
    if (k.kind !== 'well' || digging) k.left -= dt;
    const ride = s.player.ride;
    if (ride) {
      ride.speed = 0;
      ride.pos = { ...s.player.pos };
    }
    s.player.moving = false;
    if (k.kind === 'well' && !digging) {
      this.leadStatus(k.found ? 'In a tree well: Moxie found you, Tomas is on his way back up' : 'In a tree well, stuck to the shoulders: Moxie is looking for you');
      return true;
    }
    if (k.left > 0) {
      this.leadStatus(k.kind === 'well' ? `In a tree well: Tomas is digging you out · ${k.left.toFixed(1)} s` : `In the creek: climbing out · ${k.left.toFixed(1)} s`);
      return true;
    }
    s.player.pos = nearestClear(k.out);
    if (ride) {
      ride.pos = { ...s.player.pos };
      ride.speed = 0;
      ride.air = null;
    }
    t.stuck = null;
    this.toast(k.kind === 'well' ? 'Out of the tree well: Tomas dug you out' : 'Out of the creek, on the bank', 'info');
    if (k.kind === 'well') {
      this.say('Tomas', 'There. Out you come! Give those small spruce room.', 'good');
      if (s.moxie.cue.startsWith('Found the Lead')) s.moxie.cue = '';
    }
    return false;
  }

  /**
   * In a tree well: Moxie getting to the Lead is the find (whoever plays her), and she barks it; Tomas's climb back
   * and his digging are his own step (tomasToWell).
   */
  private stepTitanWell(k: TitanStuck): void {
    const s = this.state;
    if (k.found || dist(s.moxie.pos, s.player.pos) > TITAN_DAY.well.find) return;
    k.found = true;
    s.moxie.cue = 'Found the Lead: barking at the tree well';
    this.emit({ kind: 'moxie', cue: 'bark' });
    this.say('Moxie', 'Woof! Woof!', 'dog');
    this.say('Lead', k.tomas === 'digging' ? 'Good girl, Moxie!' : 'Good girl, Moxie! Over here, Tomas: she’s found me!', 'good');
    this.log('tour', 'The Lead in a tree well on Titan Mountain: Moxie found them.');
  }

  /**
   * Tomas out of his bindings and back up to the Lead in a tree well, at a boot-pack (faster from far off), and once
   * Moxie has found them, digging. Where he stands is beside them, off the tree.
   */
  private tomasToWell(k: TitanStuck, dt: number): void {
    const s = this.state;
    const g = this.hd.guests[0];
    const r = this.riders[0];
    const W = TITAN_DAY.well;
    const at = k.at ?? s.player.pos;
    const out = normalize(sub(k.out, at));
    const spot = nearestClear(add(at, add(scale(out, 6), scale({ x: -out.y, y: out.x }, 9))));
    r.ride = null;
    g.speed = 0;
    if (k.tomas === 'coming') {
      if (dist(g.pos, spot) > W.reach) {
        // From the foot of the run, or far down it: the long part of his climb is out of sight, the end of it is not.
        g.pos = nearestClear(add(spot, scale(normalize(sub(g.pos, spot)), W.reach)));
        this.tomasClimb = null;
      }
      this.tomasClimb ??= dist(g.pos, spot);
      const pace = Math.max(W.climb, this.tomasClimb / W.climbMax);
      const next = this.walk(g.pos, spot, dt, pace);
      const through = moveThrough(g.pos, next, OBSTACLE.rider, false).pos;
      // Round a trunk where he can; straight on where the timber has him boxed.
      g.pos = dist(through, g.pos) > pace * dt * 0.3 ? through : next;
      g.facing = normalize(sub(spot, g.pos));
      g.mode = 'walking';
      s.tomas.status = `Climbing back up to dig you out · ${metresText(dist(g.pos, spot))}`;
      if (dist(g.pos, spot) < 4) {
        k.tomas = 'digging';
        this.tomasClimb = null;
        this.say('Tomas', k.found ? 'Got you. Digging!' : 'Where are you? Moxie, find the Lead!', 'info');
      }
      return;
    }
    g.pos = { ...spot };
    g.facing = normalize(sub(at, g.pos));
    g.mode = 'walking';
    if (!k.found) {
      s.tomas.status = 'At the tree well, waiting for Moxie to find you';
      return;
    }
    s.tomas.status = 'Digging you out of the tree well';
    this.tomasDigBeat += dt;
    if (this.tomasDigBeat >= W.beat) {
      this.tomasDigBeat = 0;
      this.emit({ kind: 'point', cue: 'dig', at: { ...at }, strength: 0.6 });
    }
  }

  /** On her own, with the Lead in a tree well: nose in to them round the trunks, not at heel, and there till they are out. */
  private moxieToWell(dt: number): void {
    const s = this.state;
    const k = this.hd.titan?.stuck;
    const m = s.moxie;
    if (!k || k.kind !== 'well' || s.control.owner !== 'lead') return;
    m.cue = k.found ? 'Found the Lead: barking at the tree well' : 'Nose down for the Lead in the tree well';
    if (dist(m.pos, s.player.pos) <= TITAN_DAY.well.find * 0.6) return;
    const from = { ...m.pos };
    const next = this.walk(m.pos, s.player.pos, dt, TITAN_DAY.skate);
    const through = moveThrough(m.pos, next, OBSTACLE.rider, false).pos;
    m.pos = dist(through, from) > TITAN_DAY.skate * dt * 0.3 ? through : next;
    m.moving = true;
    m.facing = normalize(sub(m.pos, from));
  }

  /** How far Tomas had to climb back to a tree well, which sets his pace, and the beat of his shovel there. */
  private tomasClimb: number | null = null;
  private tomasDigBeat = 0;

  /**
   * After the Lead's ride each step: into a tree well round a small or medium spruce, or into the creek off a snow
   * bridge, and the warning of one close ahead. Only on the snow: in the air the Lead is over both.
   */
  private watchTitanHazards(): void {
    const t = this.hd.titan;
    const s = this.state;
    const ride = s.player.ride;
    if (!t) return;
    if (t.stuck || s.player.mode !== 'ski' || !ride || ride.air) {
      t.warning = null;
      return;
    }
    const p = s.player.pos;
    if (inCreekWater(p)) {
      const c = creekAt(p);
      const away = c ? normalize(sub(p, c.point)) : { x: -1, y: 0 };
      const out = c ? add(c.point, scale(Number.isFinite(away.x) && length(away) > 0.5 ? away : { x: -1, y: 0 }, c.half + TITAN_DAY.creek.bank)) : p;
      t.stuck = { kind: 'creek', left: TITAN_DAY.creek.seconds, out, name: 'the creek' };
      t.creek++;
      this.emit({ kind: 'tour', cue: 'fall' });
      this.toast('Into the creek! Climbing out on the bank', 'warn');
      if (t.creek === 1) this.say('Tomas', 'Out of the water, Lead! Cross on the snow bridges, where I cross.', 'warn');
      return;
    }
    const well = ride.speed > 4 ? titanWellAt(p, -3) : null;
    if (well) {
      const from = normalize(sub(p, well.tree.pos));
      const outDir = Number.isFinite(from.x) && length(from) > 0.5 ? from : { x: 0, y: -1 };
      t.stuck = { kind: 'well', left: TITAN_DAY.well.seconds, out: add(well.tree.pos, scale(outDir, 9 + 5 * well.tree.scale + 10)), name: 'a tree well', at: { ...p }, found: false, tomas: 'coming' };
      t.wells++;
      this.emit({ kind: 'tour', cue: 'fall' });
      this.toast('Tree well! Stuck to the shoulders: Moxie has to find you, and Tomas dig you out', 'warn');
      this.say('Lead', 'Tree well! I’m stuck! Moxie! Tomas!', 'warn');
      this.say('Tomas', `${t.wells === 1 ? 'Tree well! Give the small spruce room: the big old ones are safe to ride under. ' : ''}Hold on, I’m coming back up to dig you out. Moxie, find the Lead!`, 'warn');
      return;
    }
    const ahead = add(p, scale(headingVec(ride), Math.min(70, TITAN_DAY.well.warn + ride.speed * 0.4)));
    t.warning = inCreekWater(ahead) ? 'The creek ahead: cross on a snow bridge' : titanWellAt(ahead, 4) ? 'Tree well ahead: keep off the small spruce' : null;
  }

  /**
   * Keeping the action going: a played Lead down at the snowcat with Moxie's count still to make is handed Moxie,
   * once a run, the moment the Lead is stopped there; and while the Lead is played with her count to make, a prompt
   * says how many and how long, once the Lead is down or her time is short.
   */
  private stepTitanHandoff(): void {
    const hd = this.hd;
    const t = hd.titan;
    const hunt = hd.hunt;
    const s = this.state;
    if (!t) return;
    const well = t.stuck?.kind === 'well' ? t.stuck : null;
    if (well) {
      t.prompt = well.found ? null : s.control.owner === 'lead' ? 'Stuck in a tree well · switch to Moxie to find the Lead' : 'The Lead is in a tree well · find them, Moxie!';
      return;
    }
    const goal = hunt?.goal ?? HUNT.goal;
    const short = !!hunt && !hunt.over && hunt.treed < goal && (hd.stage === 'descent' || hd.stage === 'pickup');
    if (!short || !hunt || s.control.owner !== 'lead') {
      t.prompt = null;
      return;
    }
    const left = Math.max(0, hunt.left);
    const clock = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
    const need = goal - hunt.treed;
    const down = hd.stage === 'pickup';
    if (down && !t.handed && (s.player.ride?.speed ?? 0) < 12 && !this.characterSwitchBlock()) {
      t.handed = true;
      if (this.switchCharacter().ok) {
        t.prompt = null;
        this.toast(`You’re Moxie now: ${need} more ${need === 1 ? 'squirrel' : 'squirrels'}, ${clock} on the clock!`, 'info');
        this.say('Lead', `I’m at the snowcat. Your turn, Moxie: ${need} more. Go get ’em!`, 'info');
        return;
      }
    }
    t.prompt = down || left <= TITAN_DAY.hurry ? `Moxie needs ${need} more · ${clock} left · switch to Moxie` : null;
  }

  /** On Titan Mountain the run is done once Tomas's verdict is in and Moxie has her count or is out of time. */
  private titanRunOver(): void {
    const hd = this.hd;
    const hunt = hd.hunt;
    if (!hd.titan || hd.stage !== 'pickup' || !hunt) return;
    if (!hunt.over && hunt.treed < (hunt.goal ?? HUNT.goal)) return;
    this.completeTitanRun();
  }

  /** A run done: both missions scored, and the way on from here, by the snowcat or by the aircraft. */
  private completeTitanRun(): void {
    const hd = this.hd;
    const s = this.state;
    const t = hd.titan as TitanDayState;
    const run = hd.current as HeliRunStats;
    const v = run.tomas ?? null;
    const hunt = this.closeHunt(run);
    const goal = titanRun(t.run).goal;
    const result: TitanRunResult = {
      run: t.run, attempt: t.attempt, pad: t.pad ?? 'lodge-lz', line: t.lineName ?? run.name, gap: v?.gap ?? null, keptUp: !!v?.keptUp, matched: v?.matched ?? 0, jumps: v?.jumps ?? 0,
      treed: hunt?.treed ?? 0, goal, huntSeconds: hunt?.seconds ?? 0, treedInTime: !!hunt?.moxieDone, wells: t.wells, creek: t.creek, done: false,
    };
    result.done = titanRunDone(result);
    run.titan = result;
    run.leadership = scoreLeadership(hd.freeride.leadership, { ...run, fatal: false });
    hd.runs.push(run);
    t.results.push(result);
    t.last = result;
    t.stuck = null;
    t.warning = null;
    hd.stage = 'complete';
    hd.completion = {
      title: result.done ? (t.run === 1 ? 'BOTH MISSIONS DONE — THE SNOWCAT IS WAITING' : t.run === 2 ? 'BOTH MISSIONS DONE AGAIN — THE SUMMIT IS OPEN' : 'THE SUMMIT — TITAN MOUNTAIN THREE TIMES!')
        : !result.keptUp && !result.treedInTime ? `TOMAS BY ${result.gap === null ? '—' : result.gap.toFixed(1)} S · ${result.treed} OF ${goal} TREED`
          : !result.keptUp ? `TOMAS BY ${result.gap === null ? '—' : result.gap.toFixed(1)} SECONDS` : `${result.treed} OF ${goal} SQUIRRELS TREED`,
      run,
    };
    hd.tomas = null;
    hd.current = null;
    s.player.ride = null;
    s.player.mode = 'foot';
    // Whoever was played, the Lead has the controls at the foot, and Moxie comes back to them through the trees on
    // her own four feet, at her run, before anyone goes anywhere.
    this.reclaimLeadForTransition(s.control.owner === 'moxie');
    s.player.moving = false;
    t.regroup = !s.moxie.aboard && !hd.moxieAboard && dist(s.moxie.pos, s.player.pos) > TITAN_DAY.regroup;
    if (t.regroup) {
      // Called in: she comes back at a flat-out run. From up the mountain she comes down the line the run was skied,
      // clear of the cliff bands; from nearby, round the trunks, the way she comes back from a search.
      this.say('Lead', 'Moxie! Here, girl!', 'info');
      s.moxie.state = 'returning';
      s.moxie.cue = 'Running back to the Lead';
      this.regroupPath = this.runBackPath(s.moxie.pos, TITAN_LINES.find((l) => l.id === t.line)?.line ?? [], s.player.pos);
    }
    // Whatever the run, the way on is the player's: the snowcat up the road to the lodge, or the copter on the pad,
    // for the next run or home. Nobody climbs into anything till it is chosen.
    const next = titanNext(result);
    const way = next ? (next.retry ? 'Another go by copter, or the snowcat up to the lodge?' : next.run === TITAN_DAY.finale.run ? 'The copter up to it, or the snowcat to the lodge first?' : 'Snowcat up to the lodge, or the copter back to the top? Your call.')
      : 'The copter home, or the snowcat up to the lodge for one at the bar?';
    this.say('Tomas', `${result.done ? (t.run === 1 ? 'Both done!' : t.run === 2 ? 'That’s Titan Mountain, twice! And the Summit’s finally open.' : 'The Summit, and Titan three times! What a day.')
      : !result.keptUp ? 'Too slow for Titan today.' : 'Moxie came up short.'} ${way}`, result.done ? 'good' : 'info');
    this.titanFuelCall(next);
    this.log('tour', `Titan run ${t.run}${t.attempt > 1 && t.run === 1 ? ` (try ${t.attempt})` : ''}: ${result.gap === null ? 'no gap' : gapText(result.gap)}, ${result.treed} of ${goal} treed${result.treedInTime ? ' in the time' : ''}; ${result.wells} tree ${result.wells === 1 ? 'well' : 'wells'}, ${result.creek} in the creek.`);
    this.emit({ kind: 'tour', cue: 'lodge' });
  }

  /**
   * At the foot with a run done, the way on, whichever run it was: the snowcat up the road to the lodge, plowing it;
   * the copter at Titan Base for the next run (the second or third, or the first again); or the copter home.
   */
  checkTitanOnward(by: 'cat' | 'fly' | 'home'): string | null {
    const hd = this.hd;
    const t = hd.titan;
    const foot = hd.stage === 'complete' ? !!hd.completion : hd.stage === 'bonus-offer';
    if (!t || !foot) return 'Only at the foot with a run done';
    if (t.regroup) return 'Moxie is running back to you';
    if (by === 'cat') return null;
    if (hd.heli.at !== 'titan-base-lz' || (hd.heli.phase !== 'landed' && hd.heli.phase !== 'parked')) return 'Kai is on his way to the pad at the foot';
    if (by === 'home') return null;
    if (!titanNext(t.last)) return 'That’s the day: the copter home, or the snowcat to the lodge';
    if (this.titanLowFuel()) return 'Kai is low on fuel: home, or the snowcat while he refuels';
    return null;
  }

  /** At the foot with a run done, waiting on the player: the snowcat, the copter up, or home. */
  private titanChoosing(): boolean {
    const hd = this.hd;
    return !!hd.titan && hd.stage === 'complete' && !!hd.completion;
  }

  /** Not enough in the tanks for another lift up the face (from the foot or the lodge pad) and home after it, with the reserve left. */
  private titanLowFuel(from: 'foot' | 'lodge' = 'foot'): boolean {
    const F = TITAN_DAY.fuel;
    return this.hd.heli.fuel - (from === 'lodge' ? F.lodge : F.retry) - F.home < FUEL.reserve;
  }

  /**
   * Kai on the radio to the Lead at the foot when there is a run to come and not the fuel for it: home now, or the
   * snowcat up to the lodge while he flies out to refuel and comes back to the lodge pad.
   */
  private titanFuelCall(next: { run: number; retry: boolean } | null): void {
    if (!next || !this.titanLowFuel()) return;
    const run = next.retry ? 'another go at it' : next.run === TITAN_DAY.finale.run ? 'the Summit' : `run ${next.run}`;
    this.say('Kai', `Lead, Kai. I’m low on fuel: not enough for ${run} and home. It’s home now, or take the snowcat up to the lodge while I go and refuel, and I’ll come back for you at the lodge pad.`, 'warn');
    this.log('crew', `Kai low on fuel at the foot of Titan Mountain (${Math.round(this.hd.heli.fuel)} min): home, or the snowcat to the lodge while he refuels.`);
  }

  titanOnward(by: 'cat' | 'fly' | 'home'): Result {
    const reason = this.checkTitanOnward(by);
    if (reason) return no(reason);
    const hd = this.hd;
    const t = hd.titan as TitanDayState;
    const next = titanNext(t.last);
    hd.completion = null;
    if (hd.stage === 'bonus-offer') hd.bonus = by === 'fly' ? 'accepted' : 'declined';
    const up = !next ? '' : next.retry ? 'Copter: another try' : next.run === TITAN_DAY.finale.run ? 'Copter to the Summit' : 'Copter to the top';
    hd.decisions.push({ stop: 'foot', choice: by === 'cat' ? 'Snowcat to the lodge' : by === 'home' ? 'Copter home' : up, at: this.state.clock.shift });
    if (by === 'cat') {
      this.startTitanCat();
      return OK;
    }
    if (by === 'home') {
      this.titanHome();
      return OK;
    }
    // The next run from the top: everyone walks over to Kai at Titan Base, Moxie at the Lead's heel, and up over the face.
    this.advanceTitanRun(next as { run: number; retry: boolean });
    hd.stage = 'flight-out';
    this.boardEveryone();
    this.say('Kai', t.run >= TITAN_DAY.finale.run ? 'Climb in. Up to the Summit for run three.' : next?.retry ? 'Climb in. Back up over the face for another go.' : 'Climb in. Back up over the face for run two.', 'info');
    this.log('crew', `From the foot of Titan Mountain: the copter back to the top for ${next?.retry ? `the first run again (try ${t.attempt})` : `run ${t.run}`}.`);
    return OK;
  }

  /** The day's next run set up: the next one, or the first again, its pad and line still to choose. */
  private advanceTitanRun(next: { run: number; retry: boolean }): void {
    const hd = this.hd;
    const t = hd.titan as TitanDayState;
    // Each run starts with the player on the Lead, after Tomas.
    this.reclaimLeadForTransition(this.state.control.owner === 'moxie');
    if (next.retry) t.attempt++;
    else t.run = next.run;
    t.pad = null;
    t.handed = false;
    t.prompt = null;
    t.scene = null;
    hd.route = null;
    hd.hunt = null;
    this.tomasLine = null;
    this.tomasRouteNow = null;
    this.titanLine = null;
  }

  /** Everyone still out walked over and in at the aircraft's door, one at a time: the Lead, Moxie and Tomas. */
  private boardEveryone(): void {
    for (const g of this.activeGuests()) g.mode = 'boarding';
    for (const g of this.hd.guests) if (g.mode === 'ready') g.mode = 'boarding';
    this.doorClock = 0;
    this.state.tomas.status = 'Skating over to the copter';
  }

  /** The copter home off Titan Mountain: everyone in at the door first, then across to the resort pad. */
  private titanHome(): void {
    const hd = this.hd;
    const t = hd.titan as TitanDayState;
    t.lodge = false;
    t.scene = null;
    t.prompt = null;
    this.reclaimLeadForTransition(this.state.control.owner === 'moxie');
    this.boardEveryone();
    this.boardingHome = true;
    this.say('Kai', 'Climb in. What a day on Titan Mountain: taking you all home.', 'good');
    this.log('crew', 'Home off Titan Mountain.');
    this.planHome();
  }

  /** Climbing in for the flight home off Titan Mountain: the rotor holds on the ground until the last is in. */
  private boardingHome = false;

  /** Off the completion screen on Titan Mountain: the snowcat after a first run done, the offer of the next run, or home. */
  private continueTitan(): Result {
    const hd = this.hd;
    const t = hd.titan as TitanDayState;
    const next = titanNext(t.last);
    if (t.run === 1 && t.last?.done) return this.titanOnward('cat');
    if (next) {
      hd.completion = null;
      hd.bonus = 'offered';
      hd.bonusReason = null;
      hd.stage = 'bonus-offer';
      return OK;
    }
    hd.bonus = 'unavailable';
    hd.bonusReason = 'The day is done';
    return this.titanOnward('home');
  }

  /** Into the snowcat at the foot, the Lead at the sticks and Tomas and Moxie in the back; Kai flies up to meet it. */
  private startTitanCat(): void {
    const hd = this.hd;
    const s = this.state;
    const t = hd.titan as TitanDayState;
    // The Lead drives: whoever was being played, the controls are the Lead's at the sticks.
    this.reclaimLeadForTransition(s.control.owner === 'moxie');
    // Nobody is left in the aircraft: Kai flies up to the lodge alone, and the three of them go in the snowcat.
    this.outOfAircraft();
    t.cat = newTitanCat(this.scenario.seed, t.attempt);
    t.scene = titanScene('snowcat');
    hd.stage = 'cat-up';
    const at = TITAN_CAT.waits;
    const next = titanRoadPoint(160);
    this.seatCat(at, Math.atan2(next.y - at.y, next.x - at.x));
    s.cat.status = 'At the yard at the foot of Titan Mountain, engine running';
    s.tomas.status = 'In the back of the snowcat';
    this.titanAutoDrive = false;
    if (this.titanLowFuel()) {
      this.planTitanRefuel();
      this.say('Kai', 'Copy, snowcat. I’m off to the resort to refuel: see you at the lodge pad.', 'info');
    } else this.planToTitanLodge();
    this.log('crew', `Into the snowcat at the foot of Titan Mountain: up the road to the lodge${t.refuel ? ', Kai off to refuel' : ''}.`);
  }

  /** The Lead, Moxie and the guests out of their seats in the aircraft, wherever it is. */
  private outOfAircraft(): void {
    const hd = this.hd;
    if (hd.leadAboard) {
      hd.leadAboard = false;
      hd.heli.seats[SEAT.lead] = null;
    }
    if (hd.moxieAboard) {
      hd.moxieAboard = false;
      hd.heli.seats[SEAT.moxie] = null;
    }
    for (const g of this.activeGuests()) {
      if (g.seat === null) continue;
      hd.heli.seats[g.seat] = null;
      g.seat = null;
    }
  }

  /** Drives itself up the road while the picture catches up: the skip of the drive. */
  private titanAutoDrive = false;

  /** The snowcat's world on Titan Mountain: its own ground, held to the road's cut through the timber. */
  private titanCatWorld(): SnowcatWorld {
    return {
      heightAt: (x, y) => TITAN_TERRAIN.terrainHeight(x, y),
      depthAt: (x, y) => {
        const c = this.hd.titan?.cat;
        const at = titanRoadAt({ x, y }, 200);
        if (!c || !at || at.distance > TITAN_ROAD.half) return 0.8;
        return c.plowed[Math.floor(at.along / TITAN_DAY.cat.cell)] ? 0.12 : 0.5;
      },
      confine: (from, to) => {
        const at = titanRoadAt(to, 300);
        if (at && at.distance <= TITAN_ROAD.clear) return null;
        return { pos: from, reason: 'The edge of the road: timber and steep ground beyond it' };
      },
    };
  }

  /** The drive up the road: the Lead's hands on the sticks, the blade plowing, the drifts, and the park at the barn. */
  private stepTitanCat(dt: number): void {
    const s = this.state;
    const hd = this.hd;
    const t = hd.titan as TitanDayState;
    const c = t.cat;
    if (!c || c.parked) return;
    let m = s.cat.motion;
    if (!m) m = s.cat.motion = newSnowcatMotion(s.cat.pos, snowcatHeading(s.cat.facing));
    const top = SNOWCAT_DRIVE.topSpeed;
    const at = { x: m.x, y: m.y };
    const cap = titanCatCap(c, at, top);
    const hands = this.titanAutoDrive ? snowcatAssist(at, m.heading, m.speed, { x: 0, y: 0 }, titanCatAim(c, at), true)
      : s.control.owner === 'lead' && this.leadAcceptsInput() ? this.catInput : null;
    const input = hands ?? { steer: 0, throttle: 0, brake: 0 };
    const step = stepSnowcatDrive(m, { steer: input.steer, throttle: Math.min(input.throttle, cap / top), brake: input.brake }, this.titanCatWorld(), dt);
    if (m.speed > cap) m.speed = Math.max(cap, m.speed - 60 * dt);
    this.syncCat();
    const plow = plowStep(c, s.cat.pos, dt);
    for (const e of step.events) this.catEvent(e);
    if (plow.cut) {
      this.emit({ kind: 'snowcat', cue: 'tracks', at: { ...s.cat.pos }, strength: 1 });
      this.toast(`Drift cut · ${c.driftsCut} of ${c.drifts.length}`, 'good');
      if (c.driftsCut === 1) this.say('Tomas', 'Straight through it! Lift the blade on the plowed bits to make time.', 'good');
    }
    if (plow.wallow) {
      this.emit({ kind: 'snowcat', cue: 'impact', at: { ...s.cat.pos }, strength: 0.5 });
      this.toast('Into a drift blade up: she’s wallowing. Blade down (A) to cut them', 'warn');
      if (c.wallowed === 1) this.say('Tomas', 'She’s swimming! Blade down for the drifts.', 'warn');
    }
    s.cat.status = c.blade ? `Plowing the road, blade down · ${Math.round(plowedShare(c) * 100)}% plowed` : 'Up the road, blade up';
    if (dist(s.cat.pos, TITAN_CAT.park) <= TITAN_CAT.reach) this.arriveAtLodge();
  }

  checkSkipTitanDrive(): string | null {
    const c = this.hd.titan?.cat;
    if (!c || this.hd.stage !== 'cat-up' || c.parked) return 'Not on the road';
    return null;
  }

  /**
   * Skip the drive. Not a cut: the machine drives itself up the road, blade down, through every tick it would have
   * taken, faster than it is drawn, and parks at the barn.
   */
  skipTitanDrive(): Result {
    const reason = this.checkSkipTitanDrive();
    if (reason) return no(reason);
    const c = this.hd.titan?.cat as NonNullable<TitanDayState['cat']>;
    c.blade = true;
    c.skipped = true;
    this.titanAutoDrive = true;
    for (let i = 0; i < 6000 && this.hd.stage === 'cat-up'; i++) this.tick(0.25);
    this.titanAutoDrive = false;
    return OK;
  }

  /** Parked by the barn at Titan Lodge: everyone out, and the choice of the second run's way down. */
  private arriveAtLodge(): void {
    const hd = this.hd;
    const s = this.state;
    const t = hd.titan as TitanDayState;
    const c = t.cat as NonNullable<TitanDayState['cat']>;
    if (s.cat.motion) haltSnowcat(s.cat.motion);
    c.parked = true;
    hd.stage = 'lodge';
    t.lodge = true;
    t.pad = null;
    t.scene = titanScene('lodge');
    this.emit({ kind: 'snowcat', cue: 'parked', at: { ...s.cat.pos }, strength: 1 });
    s.cat.state = 'parked';
    s.cat.status = 'Parked by the snowcat barn at Titan Lodge';
    s.tomas.status = 'At Titan Lodge';
    s.player.mode = 'foot';
    s.player.ride = null;
    s.player.pos = nearestClear(add(TITAN_CAT.park, { x: -40, y: 50 }));
    s.player.facing = { x: 0, y: 1 };
    s.moxie.aboard = false;
    s.moxie.cue = '';
    s.moxie.pos = nearestClear(add(s.player.pos, { x: -16, y: 12 }));
    const tomas = hd.guests[0];
    if (tomas) {
      tomas.mode = 'ready';
      tomas.region = 'titan';
      tomas.pos = nearestClear(add(s.player.pos, { x: 24, y: 6 }));
      tomas.facing = { x: 0, y: 1 };
    }
    t.pads = titanPadsFor(t.run, this.skyNow('titan'));
    this.say('Lead', `At the lodge: ${Math.round(plowedShare(c) * 100)}% of the road plowed and ${c.driftsCut} of ${c.drifts.length} drifts cut in ${huntClock(c.seconds)}.`, 'good');
    this.log('tour', `Snowcat at Titan Lodge: ${Math.round(plowedShare(c) * 100)}% of the road plowed, ${c.driftsCut} of ${c.drifts.length} drifts cut, ${c.wallowed} wallowed, in ${huntClock(c.seconds)}.`);
  }

  /**
   * The ways on from the lodge: down one of its lines or up to the top for the day's next run (the third is the
   * Summit's, by copter), or home off the lodge pad.
   */
  checkTitanLodge(by: 'ski' | 'fly' | 'home'): string | null {
    const hd = this.hd;
    const t = hd.titan;
    if (!t?.lodge || hd.stage !== 'lodge') return 'Only at Titan Lodge';
    if (t.scene?.id === 'lunch') return 'At lunch on the patio';
    const next = titanNext(t.last);
    if (by !== 'home' && !next) return 'That’s the day: Kai flies you home';
    if (by === 'ski') return next && next.run >= TITAN_DAY.finale.run ? 'Run 3 is off the Summit: the copter' : null;
    if (t.refuel) return 'Kai is away refuelling, on his way back to the lodge pad';
    if (hd.heli.at !== 'lodge-lz' || hd.heli.phase === 'landing') return 'Kai is on his way up to the lodge pad';
    if (by === 'fly' && this.titanLowFuel('lodge')) return 'Kai is low on fuel';
    return null;
  }

  /** The second run straight from the lodge, down one of Tomas's two lines from it. */
  skiFromLodge(): Result {
    const reason = this.checkTitanLodge('ski');
    if (reason) return no(reason);
    const hd = this.hd;
    const t = hd.titan as TitanDayState;
    this.advanceTitanRun(titanNext(t.last) as { run: number; retry: boolean });
    t.lodge = false;
    this.setTitanLine('lodge-lz');
    hd.decisions.push({ stop: 'lodge', choice: 'Ski from the lodge', at: this.state.clock.shift });
    this.say('Tomas', (this.titanLine as TitanLine).says, 'info');
    this.log('crew', `Run ${t.run} on Titan Mountain: from the lodge, ${t.lineName}.`);
    this.startDescent();
    return OK;
  }

  /** The second run from the top: everyone aboard at the lodge pad, up over the face, and the pad board again. */
  flyFromLodge(): Result {
    const reason = this.checkTitanLodge('fly');
    if (reason) return no(reason);
    const hd = this.hd;
    const t = hd.titan as TitanDayState;
    this.advanceTitanRun(titanNext(t.last) as { run: number; retry: boolean });
    t.lodge = false;
    const summit = t.run >= TITAN_DAY.finale.run;
    hd.decisions.push({ stop: 'lodge', choice: summit ? 'Fly to the Summit' : 'Fly to the top', at: this.state.clock.shift });
    hd.stage = 'flight-out';
    this.boardEveryone();
    this.say('Kai', summit ? 'Climb in. Up to the Summit for run three.' : 'Climb in. Back up over the face.', 'info');
    return OK;
  }

  /** Home off the lodge pad, after lunch or instead of another run. */
  flyHomeFromLodge(): Result {
    const reason = this.checkTitanLodge('home');
    if (reason) return no(reason);
    this.hd.decisions.push({ stop: 'lodge', choice: 'Fly home', at: this.state.clock.shift });
    this.titanHome();
    return OK;
  }

  /** The day on Titan Mountain, for the results screen. */
  private titanOutcome(): string {
    const t = this.hd.titan as TitanDayState;
    if (!t.results.length) return 'No run ridden.';
    const parts = t.results.map((r) => `Run ${r.run}${r.run === 1 && r.attempt > 1 ? ` (try ${r.attempt})` : ''} from ${TITAN_PADS[r.pad].name}: ${r.gap === null ? 'Tomas not caught' : r.keptUp ? `kept up (${gapText(r.gap)})` : `Tomas by ${r.gap.toFixed(1)} s`}, ${r.matched} of ${r.jumps} of his jumps matched; Moxie ${r.treed} of ${r.goal}${r.treedInTime ? ' in the time' : ''}.`);
    const c = t.cat;
    const drive = c?.parked ? ` The snowcat plowed ${Math.round(plowedShare(c) * 100)}% of the road to the lodge${c.skipped ? '' : ` in ${huntClock(c.seconds)}`}, cutting ${c.driftsCut} of ${c.drifts.length} drifts.` : '';
    return `${parts.join(' ')}${drive}`;
  }

  // =====================================================================================
  // Keep Up with Tomas
  // =====================================================================================

  /**
   * Tomas rides his line: fast, round the trunks, off every jump on it he can land clean, a trick when the air allows,
   * easing off only for a landing the hero camera replays and pulled up only for an epic crash it replays (see
   * tomasSeesReplay). All of it on `stepRide`.
   */
  private rideTomas(dt: number): void {
    const hd = this.hd;
    const s = this.state;
    const run = hd.tomas;
    const line = this.tomasLine;
    const g = hd.guests[0];
    const r = this.riders[0];
    if (!run || !line || !g || g.mode === 'seated') return;
    const well = this.titanDay ? hd.titan?.stuck : null;
    if (well?.kind === 'well' && well.tomas) {
      this.tomasToWell(well, dt);
      return;
    }
    if (!r.ride) {
      r.ride = newRide(g.kind, g.pos, g.facing);
      r.ride.surface = this.snow.surfaceAt(g.pos);
    }
    const ride = r.ride;
    ride.pos = { ...g.pos };
    const now = s.clock.shift;
    if (run.startedAt === null) {
      // On the bench, looking down his line, until he drops in.
      g.facing = normalize(sub(pointAlong(line.line, 140), g.pos));
      g.mode = 'held';
      g.speed = 0;
      if (now < this.tomasDropAt) return;
      run.startedAt = now;
      run.history.push({ t: now, along: alongLine(line.line, g.pos) });
      this.say('Tomas', 'Dropping in!', 'info');
    }
    const at = alongLine(line.line, g.pos);
    if (run.tomasAt === null) recordProgress(run, now, at);
    run.easeLeft = Math.max(0, run.easeLeft - dt);
    const done = run.tomasAt !== null;
    if (run.waitLeft > 0) {
      run.waitLeft = done ? 0 : Math.max(0, run.waitLeft - dt);
      const lead = s.player.ride;
      const going = !this.hd.tumble && !!lead && lead.down <= 0 && lead.speed >= TOMAS.crashWait.moving;
      if (going || run.waitLeft === 0) {
        run.waitLeft = 0;
        if (!done) this.say('Tomas', 'There you go! Let’s ride!', 'good');
      }
    }
    const waiting = run.waitLeft > 0;
    // At the copter he pulls up beside it, uphill of the disc, and waits. On Titan Mountain, beside the snowcat.
    const spot = this.titanDay ? add(TITAN_FINISH.pos, { x: -40, y: -50 }) : add(LANDING_ZONES['valley-lz'].pos, { x: -40, y: -60 });
    const end = lineLength(line.line);
    let aim = done || at > end - 160 ? spot : this.tomasAim(line.line, at + TOMAS.lookahead + Math.min(90, ride.speed));
    // His pace for the ground he is on and the ground just ahead, less while he is easing off for the Lead.
    const heading = { x: Math.cos(ride.heading), y: Math.sin(ride.heading) };
    const pace = tomasPace(ride, this.titanDay);
    const tight = pace.tight;
    // On Titan Mountain he is faster than on the Wild one, and faster again on the second run.
    let limit = pace.limit * this.tomasShare;
    if (run.easeLeft > 0) limit *= TOMAS.ease.share;
    let jump = false;
    let feature: NaturalFeature | null = null;
    if (!done && !ride.air) {
      const toward = normalize(sub(aim, ride.pos));
      const f = featureAhead(ride.pos, toward, TOMAS.jumpLook);
      if (f && !f.trickToLand && closestPointOnPolyline(f.lip, line.line).distance <= TOMAS.jumpReach + f.width * 0.5) {
        // He goes for it at the fastest speed he lands it clean from, checking into it; one he never would, he skirts.
        // No faster than he can be going by the lip: a speed he cannot reach is no speed to aim for.
        const v = jumpSpeed(f, Math.min(limit, ride.speed + TOMAS.jumpGain), this.absorb);
        if (v !== null) {
          aim = add(f.lip, scale(f.forward, 40));
          jump = true;
          feature = f;
          // Checked as late as his brake allows (as the Lead's is, see leadRideStyle): down to the speed the slope
          // runs on to that one by the lip, and off the brake for the takeoff.
          const room = -featureCoordinates(f, ride.pos).along - checkOff(f, ride.speed);
          const to = checkTo(f, v, g.kind);
          limit = room > 0 ? Math.min(limit, Math.sqrt(to * to + 2 * RIDE[g.kind].brake * EXPERT.trickBrake * room)) : Infinity;
        } else aim = bypassPoint(f, ride.pos);
      }
    }
    // Never toward a lethal cliff: his line stands off every one, and close to a lip he brakes back onto it.
    let brake = false;
    const soon = add(ride.pos, scale(heading, Math.max(12, ride.speed * 0.9)));
    const edge = cliffMargin(soon);
    if (lethalCliffAt(soon) || wentOver(ride.pos, soon) || (edge && edge.gap < 14)) {
      brake = true;
      aim = pointAlong(line.line, at + 30);
      jump = false;
    }
    const huck = crossedHuck(ride.pos, soon) ?? crossedHuck(ride.pos, aim);
    if (huck && !ride.air) {
      aim = huckBypass(huck, ride.pos);
      jump = false;
    }
    if (done) limit = dist(g.pos, spot) < 40 ? 0 : 20;
    if (ride.speed > limit) brake = true;
    if (!jump && !ride.air && !done) aim = wayAround(ride.pos, aim);
    const lip = jump && feature?.mogul && !ride.air ? featureCoordinates(feature, ride.pos).along : null;
    const pop = lip !== null && lip > -(ride.speed * Math.max(dt, 1 / 60) + 2) && lip < 0;
    const stopped = (done && dist(g.pos, spot) < 40) || waiting;
    if (this.tomasSkate && !stopped) {
      // Skating it out across a flat, as any expert does, until the snow tips down again.
      if (dist(this.tomasSkate, g.pos) < 6 || dist(aim, this.tomasSkate) > 8) this.tomasSkate = aim;
      const before = g.pos;
      g.pos = moveThrough(g.pos, this.walk(g.pos, this.tomasSkate, dt, GROUP.skate.speed), OBSTACLE.rider, false).pos;
      g.facing = normalize(sub(this.tomasSkate, g.pos));
      g.mode = 'walking';
      const fall = (terrainHeight(g.pos.x, g.pos.y) - terrainHeight(g.pos.x + g.facing.x * 20, g.pos.y + g.facing.y * 20)) / 20;
      if (fall > GROUP.skate.grade || dist(before, g.pos) < 0.05) {
        this.tomasSkate = null;
        this.tomasStuck = 0;
        r.ride = newRide(g.kind, g.pos, g.facing);
        if (fall > GROUP.skate.grade) r.ride.speed = GROUP.skate.off;
      }
      return;
    }
    const out = stepRide(ride, {
      steer: stopped ? { x: 0, y: 0 } : sub(aim, ride.pos), brake: brake || stopped, target: null, through: true,
      // He lets it run: an expert's tuck wherever he is not checking his speed, and he holds more than most would.
      pace: stopped || done ? 1 : TOMAS.hold, tuck: brake || stopped || done || tight ? 0 : 1, tuckBoost: EXPERT.tuck * this.tomasTuck,
      push: !stopped && ride.speed < 4, pop, naturalJumps: jump || !!ride.air, spot: TOMAS_STYLE_AIR,
      ...(this.titanDay ? { absorb: TITAN_DAY.absorb, landsTricks: true } : {}),
    }, this.snow, dt);
    if (out.launched && ride.air?.feature) {
      const f = featureById(ride.air.feature);
      if (f && !run.jumps.some((j) => j.id === jumpKey(f))) run.jumps.push({ id: jumpKey(f), name: f.mogul ? 'the powder mogul' : f.name, at: now });
    }
    this.tomasTrick(ride, run.lap);
    const moved = dist(g.pos, ride.pos);
    g.pos = { ...ride.pos };
    g.facing = { x: Math.cos(ride.heading), y: Math.sin(ride.heading) };
    g.speed = ride.speed;
    g.mode = stopped && ride.speed < 1 ? 'held' : 'riding';
    if (out.moved > 0 || moved > 0) this.snow.ride(sub(g.pos, scale(g.facing, moved)), g.pos);
    if (out.landing?.quality === 'fall') this.say('Tomas', 'Ha! Even I eat it sometimes. Up and going!', 'info');
    // The copter: he is there, and the clock on the Lead starts.
    if (!done && this.atFinish(g.pos)) {
      run.tomasAt = now;
      this.say('Tomas', run.leadAt !== null ? 'You beat me down! Okay, okay, that one’s yours.' : this.titanDay ? `Snowcat! Come on, Lead, ${run.keepUp} seconds!` : `Copter! Come on, Lead, ${run.keepUp} seconds!`, 'good');
      this.log('tour', `Tomas at the copter: ${line.name}.`);
    }
    if (!stopped && !ride.air && ride.speed < 4 && dist(aim, g.pos) > 20) this.tomasStuck += dt;
    else this.tomasStuck = 0;
    if (this.tomasStuck > GROUP.stuckWalk) this.tomasSkate = aim;
  }

  /**
   * The point Tomas aims for, `s` down his line. On Titan Mountain it swishes side to side of the line
   * (TITAN_DAY.swish), and the turns die away coming up to a jump on it, so he goes into the jump square.
   */
  private tomasAim(line: readonly Vec[], s: number): Vec {
    const p = pointAlong(line, s);
    if (!this.titanDay) return p;
    const W = TITAN_DAY.swish;
    const t = normalize(sub(pointAlong(line, s + 10), pointAlong(line, s - 10)));
    const near = this.tomasJumps.reduce((m, a) => Math.min(m, Math.abs(a - s)), Infinity);
    const fade = smoothstep(W.clear * 0.4, W.clear, near);
    const side = (p.y < titanTreeline(p.x) + 40 ? W.open : W.forest) * Math.sin((2 * Math.PI * s) / W.wave) * fade;
    return { x: p.x - t.y * side, y: p.y + t.x * side };
  }

  /** In the air off one of his jumps, he throws something when the flight has room for it and a beat to spot the landing. */
  private tomasTrick(ride: RideState, lap: number): void {
    const air = ride.air;
    if (!air || ride.trick || !air.feature || this.trickWeighed.has(air)) return;
    const f = featureById(air.feature);
    // A powder mogul he just pops and rides on: the tricks are for the lips with the air for them.
    if (!f || f.mogul || !canStartTrick(air.height, air.vertical, false)) return;
    this.trickWeighed.add(air);
    const left = forecastFlight(f, ride.speed).airtime - air.duration;
    const fits = (id: TrickId): boolean => left >= TRICKS[id].entry + TRICKS[id].execution + TRICKS[id].recovery + 0.2;
    // On Titan Mountain, the first toe of the spines on a run that gives him the air for anything at all gets one,
    // the shortest that fits if it has to be: we are up here to have fun.
    const whoop = this.titanDay && !this.tomasWhooped && !!f.group?.startsWith('titan-spines-');
    let pick = pickTrick('ski', { x: 0, y: 0 });
    if (whoop && !fits(pick.id)) pick = { id: (['grab', 'shifty'] as const).find(fits) ?? pick.id, dir: pick.dir };
    if (!fits(pick.id)) return;
    // Off the cat road's berm, back down into the trees, he always throws one; elsewhere most times.
    if (!whoop && jumpKey(f) !== 'titan-road-berm' && stream(this.scenario.seed, `tomas-trick-${lap}-${f.id}`).range(0, 1) > 0.85) return;
    ride.trick = startTrick(pick.id, pick.dir, air.height);
    if (whoop) {
      this.tomasWhooped = true;
      this.say('Tomas', TITAN_DAY.whoop, 'good');
    }
  }

  /**
   * The AI Lead on a Tomas day, while the player is Moxie: after Tomas down his line, at near his pace
   * (`TOMAS.aiShare`), off the jumps on it, to keep up with him. It waits for nobody: there is nobody to wait for.
   */
  private chaseTomas(dt: number): void {
    const s = this.state;
    const hd = this.hd;
    const run = hd.tomas;
    const line = this.tomasLine;
    if (!run || !line) return;
    if (!s.player.ride) {
      s.player.mode = 'ski';
      this.mount();
    }
    const ride = s.player.ride as RideState;
    ride.pos = { ...s.player.pos };
    const at = alongLine(line.line, s.player.pos);
    const there = run.leadAt !== null;
    const spot = this.titanDay ? add(TITAN_FINISH.pos, { x: 10, y: -60 }) : add(LANDING_ZONES['valley-lz'].pos, { x: 10, y: -66 });
    let goal = there || at > lineLength(line.line) - 160 ? spot : pointAlong(line.line, at + GROUP.lookahead + Math.min(60, ride.speed));
    const waiting = run.startedAt === null;
    let jumping = false;
    // Near his pace, as the Lead riding hard would: the same ground read the same way, a little short of his.
    const pace = tomasPace(ride, this.titanDay);
    let limit = pace.limit * TOMAS.aiShare * this.tomasShare;
    let brake = false;
    if (!waiting && !there) {
      const toward = normalize(sub(goal, s.player.pos));
      const f = featureAhead(s.player.pos, toward, 80);
      const v = f && !f.trickToLand && ride.speed >= f.minSpeed * 0.8 ? jumpSpeed(f, Math.min(limit, ride.speed + TOMAS.jumpGain), this.absorb) : null;
      if (f && v !== null) {
        goal = add(f.lip, scale(f.forward, 40));
        jumping = true;
        // Checked into it as late as he checks into his (see rideTomas).
        const room = -featureCoordinates(f, ride.pos).along - checkOff(f, ride.speed);
        const to = checkTo(f, v, this.state.player.gear);
        limit = room > 0 ? Math.min(limit, Math.sqrt(to * to + 2 * RIDE[this.state.player.gear].brake * EXPERT.trickBrake * room)) : Infinity;
      } else if (f) goal = bypassPoint(f, s.player.pos);
      const lip = cliffMargin(goal);
      if (lip && lip.gap < 90) goal = pointAlong(line.line, at + 40);
      // Close to any lethal lip it brakes back onto his line, as he does.
      const soon = add(ride.pos, scale({ x: Math.cos(ride.heading), y: Math.sin(ride.heading) }, Math.max(12, ride.speed * 0.9)));
      const edge = cliffMargin(soon);
      if (lethalCliffAt(soon) || wentOver(ride.pos, soon) || (edge && edge.gap < 14)) {
        brake = true;
        jumping = false;
        goal = pointAlong(line.line, at + 30);
      }
    }
    hd.aiLead = waiting ? 'AI Lead ready: Tomas drops in first' : there ? (this.titanDay ? 'AI Lead at the snowcat' : 'AI Lead at the copter') : `AI Lead chasing Tomas · ${gapText(run.gap ?? 0)}`;
    this.leadStatus(hd.aiLead);
    const chase = waiting || there ? undefined : { limit, brake, tuck: !pace.tight && !brake && !jumping };
    this.aiLeadRide(dt, goal, waiting || (there && dist(s.player.pos, spot) < 30), jumping, chase);
  }

  /**
   * The jump the Lead just took off from, as Tomas counts it: the feature the flight left, or, for a pop just
   * short of one of his lips, that lip (the pop carries the Lead over it all the same).
   */
  private tomasJumpAt(ride: RideState): string | null {
    if (ride.air?.feature) {
      const off = featureById(ride.air.feature);
      return off ? jumpKey(off) : ride.air.feature;
    }
    const run = this.hd.tomas;
    if (!run || !ride.air) return null;
    const f = featureAhead(ride.pos, { x: Math.cos(ride.heading), y: Math.sin(ride.heading) }, TOMAS.popReach);
    return f && run.jumps.some((j) => j.id === jumpKey(f)) ? jumpKey(f) : null;
  }

  /** The Lead or Moxie hit a jump: one of Tomas's, after him, and not matched yet? He cheers it, and rides on fast. */
  private matchJump(taken: string | null | undefined, by: 'lead' | 'moxie'): void {
    const hd = this.hd;
    const run = hd.tomas;
    if (!this.tomasDay || !run || !taken || hd.stage !== 'descent') return;
    // A lip of a run of them (the cat road's berm) is matched as the one feature they make.
    const off = featureById(taken);
    const id = off ? jumpKey(off) : taken;
    const his = run.jumps.find((j) => j.id === id);
    if (!his || run.matched.some((m) => m.id === id)) return;
    run.matched.push({ id, name: his.name, by, at: this.state.clock.shift });
    const mogul = !!featureById(id)?.mogul;
    // He slows only for the hero camera (tomasSeesReplay): a matched jump is counted and cheered, and he rides on.
    const named = run.matched.filter((m) => !featureById(m.id)?.mogul).length;
    if (!mogul) this.say('Tomas', TOMAS_CHEERS[(named - 1) % TOMAS_CHEERS.length](his.name, by), 'good');
    // Whoever is played is "you"; the other one is named.
    const who = by === 'moxie' ? (this.state.control.owner === 'moxie' ? 'You (Moxie) matched' : 'Moxie matched') : this.state.control.owner === 'moxie' ? 'The Lead matched' : 'You matched';
    this.toast(`${who} Tomas off ${his.name}`, 'good');
    this.emit({ kind: 'freeride', cue: 'clean-line', strength: 0.5 });
  }

  /**
   * Every step of a Tomas day's descent: the gap to him, a jump Moxie took while played, and the copter. The Lead
   * counts as there at the aircraft; once both are, the lap's verdict stands and the party is at the pickup.
   */
  private stepKeepUp(): void {
    const hd = this.hd;
    const s = this.state;
    const run = hd.tomas;
    const line = this.tomasLine;
    if (!run || !line || hd.stage !== 'descent') return;
    const now = s.clock.shift;
    const c = s.control.moxie;
    if (c.lastLeap) {
      this.matchJump(c.lastLeap, 'moxie');
      c.lastLeap = null;
    }
    const at = alongLine(line.line, s.player.pos);
    run.gapUnits = run.along - at;
    run.gap = run.leadAt !== null && run.tomasAt !== null ? run.leadAt - run.tomasAt
      : run.tomasAt !== null ? now - run.tomasAt
        : secondsBehind(run, at, now);
    const g = hd.guests[0];
    // Back up at a tree well, his own step says what he is doing.
    if (!hd.titan?.stuck?.tomas) s.tomas.status = run.startedAt === null ? 'On the bench, about to drop in'
      : run.tomasAt !== null ? (this.titanDay ? 'At the snowcat' : 'At the copter')
        : `${run.waitLeft > 0 ? 'Pulled up, waiting for you' : run.easeLeft > 0 ? 'Easing off for you' : 'Riding fast'} · ${metresText(Math.max(0, dist(g.pos, s.player.pos)))} away`;
    if (run.leadAt === null && this.atFinish(s.player.pos)) {
      run.leadAt = now;
      if (run.tomasAt === null) this.say('Lead', this.titanDay ? 'Snowcat! Where are you, Tomas?' : 'Copter! Where are you, Tomas?', 'good');
    }
    if (run.leadAt === null || run.tomasAt === null || run.result) return;
    run.result = tomasVerdict(run);
    const v = run.result as TomasResult;
    hd.stage = 'pickup';
    hd.order = 'hold';
    // Not played, the Lead pulls up where the run ended: it waits there, by the snowcat or the copter.
    if (s.control.owner !== 'lead' && s.player.ride) haltRide(s.player.ride);
    const current = hd.current as HeliRunStats;
    current.seconds = now - this.runStart;
    current.guestsDown = 1;
    current.vertical = current.highest - current.lowest;
    current.tomas = v;
    if (v.gap < 0) this.say('Tomas', `You beat me by ${(-v.gap).toFixed(1)} seconds! Who taught you to ski like that?`, 'good');
    else if (v.keptUp) this.say('Tomas', `${v.gap.toFixed(1)} seconds behind me. You kept up! Nice riding.`, 'good');
    else this.say('Tomas', `${v.gap.toFixed(1)} seconds. Gotta be within ${run.keepUp}! I don’t wait: ${this.titanDay ? 'stay on me and ride it out.' : 'next lap, stay on me and let it run.'}`, 'info');
    this.toast(v.keptUp ? `Kept up with Tomas · ${gapText(v.gap)}` : `Tomas by ${v.gap.toFixed(1)} s · within ${run.keepUp} s keeps up`, v.keptUp ? 'good' : 'warn');
    this.log('tour', `Lap ${run.lap}, ${run.name}: ${gapText(v.gap)} at the ${this.titanDay ? 'snowcat' : 'copter'}; ${v.matched} of ${v.jumps} of his jumps matched.`);
    // Planted at the drop-in, with a few down his line for the way down (a lap started without them gets them now).
    if (!this.titanDay && !hd.hunt?.gate) this.startFootHunt();
    if (this.titanDay) {
      const hunt = hd.hunt;
      const goal = hunt?.goal ?? HUNT.goal;
      if (hunt && !hunt.over && hunt.treed < goal) this.say('Lead', `${hunt.treed} of ${goal}, Moxie, and ${huntClock(hunt.left)} on the clock. Go get the rest!`, 'info');
    }
  }

  /**
   * Keep Up with Tomas, at the drop-in: Moxie's fifteen. Most of her squirrels are in the timber round the valley
   * pickup, a different spread each lap; more are close by his line, for her to tree on the way down (as many as ten)
   * if one is close to the Lead. She sticks to the Lead (TOMAS_HUNT.leash), so the riding is as fast as Tomas rides it.
   */
  private startFootHunt(): void {
    const hd = this.hd;
    const pad = LANDING_ZONES['valley-lz'].pos;
    const world = this.huntGround();
    const squirrels = plantSquirrels(this.scenario.seed, 2000 + hd.drops, footRing(pad), world, TOMAS_HUNT.population, TOMAS_HUNT.onFields);
    const atFoot = squirrels.length;
    const line = this.tomasLine?.line;
    if (line && line.length > 1) {
      for (const q of plantSquirrels(this.scenario.seed, 2100 + hd.drops, line, world, TOMAS_HUNT.line, 0)) {
        if (closestPointOnPolyline(q.home, line).distance > TOMAS_HUNT.lineReach) continue;
        if (squirrels.some((o) => dist(o.home, q.home) < HUNT.home.apart)) continue;
        q.id = squirrels.length;
        squirrels.push(q);
      }
    }
    hd.hunt = {
      lap: hd.drops, bonus: false, seconds: 0, left: 0, over: false, frenzy: false, squirrels, treed: 0, rocks: [], flags: 0,
      scent: { strength: 0, id: null, toward: null, distance: null, under: false }, chase: null, leadAt: null, called: false,
      goal: TOMAS_HUNT.goal, gate: true, briefAt: null,
    };
    const onFields = squirrels.filter((q) => q.field).length;
    this.log('tour', `Lap ${hd.drops}: ${atFoot - onFields} squirrels in the timber round the valley pickup, ${onFields} white ones out on the snow, and ${squirrels.length - atFoot} close by Tomas's line. Moxie has ${TOMAS_HUNT.goal} to tree before the next ride.`);
  }

  /**
   * The foot of a lap with Tomas: a played Lead, once stopped, is handed Moxie, seen from behind her, and the Lead
   * tells her the job; the copter waits on the count. Once she has it she is called in, and played, she boards them
   * by running to the door.
   */
  private stepFootHunt(): void {
    const hd = this.hd;
    const s = this.state;
    const hunt = hd.hunt;
    if (!hunt?.gate || hd.stage !== 'pickup') return;
    const goal = hunt.goal ?? TOMAS_HUNT.goal;
    if (hunt.briefAt === null || hunt.briefAt === undefined) {
      if (s.control.owner === 'lead') {
        if ((s.player.ride?.speed ?? 0) >= TOMAS_HUNT.handSpeed || this.characterSwitchBlock()) return;
        if (!this.switchCharacter().ok) return;
      }
      s.control.camera = 'follow';
      hunt.briefAt = s.clock.shift;
      // Her time is counted from her briefing; what she treed on the way down counts toward her fifteen.
      hunt.seconds = 0;
      this.toast(`You’re Moxie now: tree ${goal} squirrels for the next ride`, 'info');
      const early = Math.min(goal, hunt.treed);
      this.say('Lead', `Your turn, Moxie! ${goal} squirrels up trees round the pickup${early ? `: ${early} on the way down, ${goal - early} to go` : ''}, and then Kai flies us again. Go get ’em!`, 'info');
      this.say('Kai', `Rotor’s turning, but I’m not lifting till Moxie has her ${goal}.`, 'info');
      this.emit({ kind: 'moxie', cue: 'bark' });
      return;
    }
    if (!hunt.over && hunt.treed >= goal) this.endHunt();
    if (hunt.over && s.control.owner === 'moxie' && !this.checkBoardPickup() && dist(s.moxie.pos, hd.heli.pos) <= HUNT.padReach) this.boardPickup();
  }

  /** 0..1: how tired a guest is, from their time on the snow against their stamina and their hard landings. */
  private fatigue(id: number): number {
    const r = this.riders[id];
    return clamp(r.riding / this.defs[id].style.stamina * 0.5 + r.hard * 0.15, 0, 1);
  }

  /**
   * A guest's own line beside the Lead's track: their lane, and their turns swung across it. Pulled back onto the
   * track wherever the lane would put them into a trunk or near a cliff, and in Spread to their own wide lines.
   */
  private ownLine(id: number, track: Vec, arc: number, allowed: number, ride: RideState): Vec {
    const style = this.defs[id].style;
    const next = this.trailPoint(Math.min(this.leadArc, arc + GROUP.lookahead + 10));
    const side = normalize({ x: -(next.y - track.y), y: next.x - track.x });
    if (!Number.isFinite(side.x) || (side.x === 0 && side.y === 0)) return track;
    const spread = this.hd.spacing === 'spread' ? (id % 2 === 0 ? 1 : -1) * 70 : 0;
    const swing = Math.sin((ride.odometer / style.weaveLength) * Math.PI * 2 + id * 1.7) * style.weave * (this.hd.order === 'slow' ? 0.5 : 1);
    const offset = (spread || style.lane) + swing;
    // Between rock walls there is one line, and it is the one the Lead rode.
    if (arc >= allowed - 6 || inCouloir(track) || inCouloir(ride.pos)) return track;
    const wide = add(track, scale(side, offset));
    if (!clearAt(wide, OBSTACLE.rider + 2)) {
      const half = add(track, scale(side, offset * 0.4));
      return clearAt(half, OBSTACLE.rider + 2) ? half : track;
    }
    const edge = cliffMargin(wide);
    if (edge && edge.gap < 60) return track;
    // Precision: how tightly they come back to their line through the timber.
    if (wildForest(wide.x, wide.y) > 0.3) return add(track, scale(side, offset * style.precision));
    return wide;
  }

  /** The feature ahead of a guest, and their call on it: made once a drop, kept until they are past it. */
  private callFeature(g: HeliGuestView, r: Rider, aim: Vec, ride: RideState, hold: boolean): Rider['call'] {
    const hd = this.hd;
    if (r.call) {
      const c = featureCoordinates(r.call.feature, g.pos);
      if (c.along > r.call.feature.tail + 10 || Math.abs(c.side) > r.call.feature.width + 120 || c.along < -220) r.call = null;
      else return r.call;
    }
    if (hold) return null;
    const toward = normalize(sub(aim, ride.pos));
    const f = featureAhead(ride.pos, toward, Math.max(70, ride.speed * 2.2)) ?? (ride.speed < 1 ? null : featureAhead(ride.pos, { x: Math.cos(ride.heading), y: Math.sin(ride.heading) }, 60));
    // A huck is the Lead's: the guests ride round the band (see the guests' steering), never off it.
    if (!f || f.trickToLand || r.called.has(f.id)) return null;
    r.called.add(f.id);
    const style = this.defs[g.id].style;
    const landingBusy = this.riderPositions().some((x) => x.who !== g.id && (() => {
      const c = featureCoordinates(f, x.pos);
      return c.along > -2 && c.along < 70 && Math.abs(c.side) < f.width + 12;
    })());
    const wobble = stream(this.scenario.seed, `jump-${g.id}-${f.id}-${hd.drops}`).range(-1, 1);
    // The speed they would carry to the lip: what they have, up to what their pace on this ground gives. A powder
    // mogul they set themselves up for: they will check down to a speed for it on the way in (see stepGuests).
    const speed = f.mogul ? Math.max(f.minSpeed + 6, Math.min(ride.speed + 8, GROUP.mogulSpeed))
      : Math.max(ride.speed, Math.min(ride.speed + 8, f.minSpeed + 6));
    const verdict = judgeJump({
      style, feature: f, drop: isDrop(f) ? f.drop : 0, speed,
      // A powder mogul is anyone's: nobody waits for the Lead to show one.
      shown: !!f.mogul || hd.freeride.shown.includes(jumpKey(f)), slow: hd.order === 'slow', landingBusy,
      surface: this.snow.surfaceAt(add(f.lip, scale(f.forward, 25))), fatigue: this.fatigue(g.id), tweaked: r.tweaked, wobble,
      visibility: hd.skies.wild.visibility,
    });
    let around: Vec | null = null;
    if (!verdict.take) {
      around = bypassPoint(f, ride.pos);
      if (!clearAt(around, OBSTACLE.rider + 2) || cliffMargin(around)?.gap !== undefined && (cliffMargin(around)?.gap ?? Infinity) < 60) {
        const other = bypassPoint(f, add(f.lip, scale(sub(f.lip, ride.pos), 1)));
        around = clearAt(other, OBSTACLE.rider + 2) ? other : null;
      }
    }
    const record: JumpRecord = { run: hd.drops, guestId: g.id, feature: f.name, took: verdict.take, reasons: verdict.reasons, landing: null, impact: null, drop: isDrop(f) ? f.drop : 0 };
    // The moguls are popped or ridden round without a word: only the bigger lips are calls on anyone's record.
    if (f.mogul) {
      r.call = { feature: f, take: verdict.take, around, record };
      return r.call;
    }
    hd.freeride.leadership.calls.push(record);
    const first = g.name.split(' ')[0];
    hd.freeride.lastCall = { guestId: g.id, text: verdict.take ? `${first} is going for ${f.name}` : `${first} rides round ${f.name}: ${verdict.reasons[0]}`, at: this.state.clock.shift };
    this.log('tour', hd.freeride.lastCall.text + '.');
    r.call = { feature: f, take: verdict.take, around, record };
    return r.call;
  }

  /**
   * Off a powder mogul a guest who has the air for it throws a grab of their own: a bolder rider more often. Only
   * with time to bring it round before the snow comes up: a trick that would not be finished is not started.
   */
  private guestTrick(g: HeliGuestView, r: Rider, ride: RideState): void {
    const air = ride.air;
    if (!air || ride.trick || !air.feature || r.call?.feature.id !== air.feature || !r.call.feature.mogul || !r.call.take) return;
    if (!canStartTrick(air.height, air.vertical, false) || this.trickWeighed.has(air)) return;
    this.trickWeighed.add(air);
    const pick = pickTrick(g.kind, { x: 0, y: 0 });
    const def = TRICKS[pick.id];
    // What is left of the flight, as they read it off the mogul at this speed, against the trick and a beat to spot the landing.
    const left = forecastFlight(r.call.feature, ride.speed).airtime - air.duration;
    if (left < def.entry + def.execution + def.recovery + 0.2) return;
    const style = this.defs[g.id].style;
    const roll = stream(this.scenario.seed, `mogul-trick-${g.id}-${air.feature}-${this.hd.drops}`).range(0, 1);
    if (roll > 0.25 + 0.55 * style.confidence) return;
    ride.trick = startTrick(pick.id, pick.dir, air.height);
  }

  /** A guest back on the snow: how it went goes on their record, on the leadership measures, and on their legs. */
  private guestLanded(g: HeliGuestView, r: Rider, out: RideResult): void {
    const hd = this.hd;
    const landing = out.landing!;
    const call = r.call;
    const record = call && call.take && landing.feature === call.feature.id ? call.record : null;
    if (record) {
      record.landing = landing.quality;
      record.impact = Math.round(landing.impact);
    }
    if (landing.quality !== 'clean') r.hard++;
    if (landing.quality === 'fall' || landing.impact > 40) r.tweaked = true;
    if (landing.quality === 'fall') {
      hd.freeride.assist.push({ guestId: g.id, waited: 0, feature: call?.feature.name ?? 'a landing' });
      this.emit({ kind: 'tour', cue: 'fall', guestId: g.id });
      this.say(g.name.split(' ')[0], `Down on ${call?.feature.name ?? 'the landing'}. I’m OK, give me a hand.`, 'warn');
      this.toast(`${g.name} fell on ${call?.feature.name ?? 'a landing'}: ride to them`, 'warn');
    }
    if (record && call && !call.feature.mogul) this.checkCleanLine(call.feature);
  }

  /** CLEAN LINE: every guest still riding took this feature and landed it clean. Counted only from their records. */
  private checkCleanLine(f: NaturalFeature): void {
    const hd = this.hd;
    const calls = hd.freeride.leadership.calls.filter((c) => c.feature === f.name && this.callThisDrop(c));
    const riding = this.activeGuests().length;
    if (calls.length < riding || calls.some((c) => !c.took || c.landing === null)) return;
    if (!calls.every((c) => c.landing === 'clean')) return;
    const key = `${f.name} · drop ${hd.drops}`;
    if (hd.freeride.leadership.cleanLines.includes(key)) return;
    hd.freeride.leadership.cleanLines.push(key);
    hd.freeride.cleanLine = { feature: f.name, riders: calls.length, at: this.state.clock.shift };
    this.emit({ kind: 'freeride', cue: 'clean-line', strength: 0.6 });
    this.toast(`CLEAN LINE — ${calls.length} OF ${riding} RIDERS LANDED · ${f.name}`, 'good');
    this.log('tour', `Clean line on ${f.name}: ${calls.length} of ${riding} landed clean.`);
  }

  private callThisDrop(c: JumpRecord): boolean {
    return c.run === this.hd.drops;
  }

  // --- hazards: only what the conditions and the group's own riding set off ----------------

  private riderPositions(): { pos: Vec; speed: number; who: number | 'lead' }[] {
    const s = this.state;
    const out: { pos: Vec; speed: number; who: number | 'lead' }[] = [{ pos: s.player.pos, speed: s.player.ride?.speed ?? 0, who: 'lead' }];
    for (const g of this.activeGuests()) out.push({ pos: g.pos, speed: g.speed, who: g.id });
    return out;
  }

  private watchHazards(g: HeliGuestView, r: Rider, dt: number): void {
    const hd = this.hd;
    if (this.state.phase !== 'heli-drop') return;
    const c = this.conditions;
    // The rim slab: two or more riders on it at once.
    if (c.rimLoaded && !this.rimReleased && dist(g.pos, HAZARD.rim.centre) < HAZARD.rim.radius) {
      const on = this.riderPositions().filter((x) => dist(x.pos, HAZARD.rim.centre) < HAZARD.rim.radius);
      if (on.length >= HAZARD.rim.riders) {
        this.rimReleased = true;
        const caught = on.filter((x) => x.who !== 'lead').map((x) => x.who as number);
        for (const id of caught) {
          const v = hd.guests[id];
          this.incident('slab', id, add(v.pos, { x: -20, y: 70 }), `The wind slab under the Glacier Bowl rim released with ${on.length} riders on it at once`);
        }
        return;
      }
    }
    // The crust on the spine: too fast on the crest catches an edge.
    if (c.spineCrust && g.pos.y > HAZARD.crust.from && g.pos.y < HAZARD.crust.to && Math.abs(g.pos.x - spineX(g.pos.y)) < HAZARD.crust.half) {
      const surface = this.snow.surfaceAt(g.pos);
      if (surface === 'wind-packed' && g.speed > HAZARD.crust.speed) r.strain += dt * (g.speed - HAZARD.crust.speed);
      else r.strain = Math.max(0, r.strain - dt * 2);
      if (r.strain > HAZARD.crust.strain) {
        const off = { x: spineX(g.pos.y) - 120, y: g.pos.y + 60 };
        this.incident('crust', g.id, nearestClear(off), `caught an edge on the wind crust at ${Math.round(g.speed * 0.72)} km/h and slid off the west side of the crest`);
        return;
      }
    }
    // Tree wells: alone in the old growth, beside a trunk.
    if (c.deepWells && pointInPolygon(g.pos, GHOST_GLADES)) {
      const nearest = Math.min(...this.riderPositions().filter((x) => x.who !== g.id).map((x) => dist(x.pos, g.pos)));
      if (nearest > HAZARD.well.alone) r.alone += dt;
      else r.alone = 0;
      const trunk = nearestObstacle(g.pos, HAZARD.well.trunk);
      if (r.alone > HAZARD.well.seconds && g.speed < HAZARD.well.slow && trunk && trunk.obstacle.kind === 'tree') {
        this.incident('tree-well', g.id, add(trunk.obstacle.pos, scale(normalize(sub(g.pos, trunk.obstacle.pos)), trunk.obstacle.r + 3)), `fell into a tree well out of sight of anyone, ${Math.round(toMetres(nearest))} m from the nearest rider`);
        return;
      }
    }
    // Sluff in the narrows: someone coming down fast on another rider below them in the couloir.
    if (inCouloir(g.pos) && g.speed > HAZARD.sluff.speed) {
      const below = this.riderPositions().find((x) => x.who !== g.id && x.who !== 'lead' && inCouloir(x.pos) && x.pos.y > g.pos.y && x.pos.y - g.pos.y < HAZARD.sluff.below);
      if (below) {
        const victim = below.who as number;
        this.incident('sluff', victim, add(hd.guests[victim].pos, { x: 0, y: 60 }), `was knocked down by sluff from a rider above in the narrows`);
      }
    }
  }

  // --- regroup points ------------------------------------------------------------

  /** Here is at the stop, or gathered in behind a Lead who has stopped at it: one test for the count and the order. */
  private atStop(p: Vec, stop: { pos: Vec }): boolean {
    const lead = this.state.player.pos;
    return dist(p, stop.pos) < GROUP.here || (dist(lead, stop.pos) < 90 && dist(p, lead) < GROUP.here);
  }

  private stepStops(): void {
    const hd = this.hd;
    const s = this.state;
    const stop = this.nextStop();
    if (!stop) {
      hd.regroup = null;
      return;
    }
    const near = dist(s.player.pos, stop.pos) < 90;
    const active = this.activeGuests();
    const here = active.filter((g) => this.atStop(g.pos, stop)).length;
    if (near || hd.regroup?.name === stop.name) hd.regroup = { name: stop.name, here, total: active.length, gathered: this.gatheredAt.has(stop.id) };
    if (near && stop.kind === 'decision' && !hd.decisions.some((d) => d.stop === stop.id && d.at >= this.runStart) && !hd.decision) {
      hd.decision = this.decisionFor(stop);
    }
    if (near && (s.player.ride?.speed ?? 0) < 3 && this.stoppedAt?.stop !== stop.id) this.stoppedAt = { stop: stop.id, at: s.clock.shift };
    if (near && !this.gatheredAt.has(stop.id) && here === active.length && (s.player.ride?.speed ?? 0) < 3) {
      this.gatheredAt.add(stop.id);
      if (this.stoppedAt?.stop === stop.id) hd.freeride.leadership.regroupWaits.push(s.clock.shift - this.stoppedAt.at);
      if (hd.current) hd.current.regroups++;
      this.emit({ kind: 'tour', cue: 'gathered' });
      this.toast(`${stop.name}: everyone here · ${here} of ${active.length}`, 'good');
      this.log('tour', `Regrouped at ${stop.name}, ${here} of ${active.length}.`);
      // A spacing call covers the pitch it was made for: regrouped below it, the group closes up again.
      if (hd.spacing !== 'together' && !hd.decisions.some((d) => d.stop === stop.id && d.at >= this.runStart)) {
        hd.spacing = 'together';
        this.say('Lead', 'Pitch done. Back to normal spacing.', 'info');
      }
    }
    // Moving on: past the stop along the route and away from it.
    if (this.routeArc(s.player.pos) > this.stopArc[hd.stopIndex] + 40 && dist(s.player.pos, stop.pos) > 120) {
      if (!this.gatheredAt.has(stop.id)) {
        if (hd.current) hd.current.regroupsMissed++;
        this.log('tour', `Lead rode on from ${stop.name} before the group had gathered.`);
      }
      if (hd.decision?.stopId === stop.id) {
        // Ridden past without a call: the guests take the careful way, as a guided group does by standing protocol.
        // The first choice offered at every decision point is that way (one at a time, the pace held down, buddy
        // pairs, the couloir one at a time behind the Lead), so a slope only sees the riskier option when it is called.
        const careful = hd.decision.options[0];
        this.applyCall(careful.id);
        hd.decisions.push({ stop: stop.id, choice: 'no call', at: s.clock.shift });
        hd.decision = null;
        this.say(this.activeGuests()[0]?.name.split(' ')[0] ?? 'Lead', `No call at ${stop.name}: the group takes it the careful way, ${careful.label.toLowerCase()}.`, 'info');
      }
      hd.stopIndex++;
      hd.regroup = null;
    }
  }

  // --- incidents and rescue ------------------------------------------------------------

  private incident(kind: HeliIncident['kind'], guestId: number, at: Vec, cause: string): void {
    const hd = this.hd;
    const s = this.state;
    const g = hd.guests[guestId];
    if (g.mode === 'buried' || g.mode === 'patient' || g.mode === 'evacuated') return;
    const r = this.riders[guestId];
    if (r.ride) haltRide(r.ride);
    const spot = nearestClear(at);
    g.mode = 'buried';
    g.pos = { ...spot };
    g.speed = 0;
    const [personId] = this.addMissing([{ name: g.name, buried: spot, scent: add(spot, { x: 9, y: -6 }), alertPoint: add(spot, { x: -24, y: -22 }) }]);
    const record: HeliIncident = { kind, guestId, name: g.name, at: { ...spot }, cause, when: s.clock.shift, personId, located: null, lz: null, outcome: null };
    hd.incidents.push(record);
    if (hd.current) hd.current.incidents++;
    s.incident ??= { dispatchedAt: s.clock.shift, lastKnown: { ...spot }, searchArea: { center: add(spot, { x: 30, y: -40 }), radius: 150 }, intel: false, reachedSearchArea: false };
    s.clock.incident = 0;
    s.clock.incidentRunning = true;
    hd.order = 'hold';
    hd.decision = null;
    if (s.phase === 'heli-drop') this.transition('incident');
    this.moxieResume = true;
    this.emit({ kind: 'tour', cue: 'missing', guestId });
    const what = kind === 'slab' ? `${g.name} is caught in a slide under the rim` : kind === 'tree-well' ? `${g.name} is missing in the glades` : kind === 'crust' ? `${g.name} went off the crest` : `${g.name} is down in the narrows`;
    this.say('Lead', `${what}. Group: hold where you are. Moxie, search.`, 'warn');
    this.say('Tomas', 'Base copies. The aircraft is at the valley pickup: call it when you have a patient and a landing zone.', 'info');
    this.log('dispatch', `${g.name} ${cause}.`);
  }

  protected override afterStabilized(patient: PatientState): void {
    const s = this.state;
    const hd = this.hd;
    const record = hd.incidents.find((i) => i.personId === patient.personId && !i.outcome);
    const guest = record ? hd.guests[record.guestId] : null;
    if (guest) guest.mode = 'patient';
    patient.carrier = 'sled';
    s.player.mode = 'towing';
    s.player.ride = null;
    this.transition('evacuation');
    const lz = this.chooseExtractionLz(patient.pos);
    hd.extraction = { lz, status: `Tow to ${LANDING_ZONES[lz].name}. Call the aircraft.` };
    if (record) {
      record.lz = lz;
      record.located = s.people[patient.personId]?.locatedBy ?? null;
    }
    this.extractionGuest = guest?.id ?? null;
    this.setWaypoint(LANDING_ZONES[lz].pos, `${LANDING_ZONES[lz].name} · landing zone`);
    this.log('rescue', `${patient.name} stabilised and packaged in the rescue sled. Nearest landing zone the aircraft can use: ${LANDING_ZONES[lz].name}.`);
    this.say('Lead', `${patient.name} is packaged. Towing to ${LANDING_ZONES[lz].name}.`, 'info');
    this.callExtraction();
  }

  /**
   * The landing zone a sled can reach that the aircraft can land at now: the shortest tow, with climbing weighed
   * heavily. The valley pickup is always on the list, so there is always somewhere to go.
   */
  private chooseExtractionLz(from: Vec): LandingZoneId {
    const sky = this.skyNow('wild');
    let best: LandingZoneId = LAST_RESORT_LZ;
    let bestCost = Infinity;
    for (const id of LANDING_ZONE_IDS) {
      if (lzHold(sky, LANDING_ZONES[id]) && id !== LAST_RESORT_LZ) continue;
      const lz = LANDING_ZONES[id];
      const climb = Math.max(0, elevation(lz.pos.x, lz.pos.y) - elevation(from.x, from.y));
      const cost = dist(from, lz.pos) + climb * 14;
      if (cost < bestCost) {
        bestCost = cost;
        best = id;
      }
    }
    return best;
  }

  private callExtraction(): void {
    const hd = this.hd;
    const ex = hd.extraction;
    if (!ex) return;
    const h = hd.heli;
    const lz = LANDING_ZONES[ex.lz];
    this.legs = this.legs.filter((leg) => leg.kind === 'spindown');
    if (h.phase === 'parked' || h.rotor < 1) this.plan({ kind: 'spool', hold: () => lzHold(this.skyNow('wild'), LANDING_ZONES['valley-lz']) });
    if (h.agl < 1) this.plan({ kind: 'climb', agl: HELI.cruiseAgl * 0.5 });
    this.plan(
      { kind: 'fly', path: [add(lz.pos, { x: 0, y: 180 })], agl: HELI.cruiseAgl * 0.5, speed: HELI.cruise },
      { kind: 'land', at: ex.lz, hold: () => lzHold(this.skyNow('wild'), LANDING_ZONES[(this.hd.extraction?.lz ?? ex.lz) as LandingZoneId]) },
    );
    h.dest = lz.name;
    this.emit({ kind: 'vehicle', what: 'heli-called' });
    this.state.facts.heli.calledAt ??= this.state.clock.shift;
    this.say('Kai', `Lifting from the valley for ${lz.name}.`, 'info');
  }

  /** The tow arrives and the aircraft is down: the patient goes in through the door, and the flight crew has them. */
  private handOff(): Result {
    const s = this.state;
    const hd = this.hd;
    const patient = s.patient;
    if (!patient || !hd.extraction) return no('No patient');
    patient.carrier = 'helicopter';
    this.patientAboard = true;
    this.patientName = patient.name;
    hd.heli.seats[SEAT.patient] = 'patient';
    s.facts.deliveredAt = s.clock.shift;
    s.facts.evacMode = 'helicopter';
    s.facts.vitalityAtDelivery = patient.vitality;
    s.facts.heli.handoffAt = s.clock.shift;
    s.clock.incidentRunning = false;
    s.player.mode = 'foot';
    const record = hd.incidents.find((i) => i.personId === patient.personId && !i.outcome);
    if (record) record.outcome = `flown out from ${LANDING_ZONES[hd.extraction.lz].name}, condition ${patient.condition.toLowerCase()}`;
    if (this.extractionGuest !== null) hd.guests[this.extractionGuest].mode = 'evacuated';
    this.emit({ kind: 'vehicle', what: 'heli-departed' });
    this.log('evac', `${patient.name} handed to the flight crew at ${LANDING_ZONES[hd.extraction.lz].name}. Condition: ${patient.condition}.`);
    this.say('Kai', `Got them. Straight to the resort, then back to the valley for you.`, 'good');
    hd.extraction = null;
    this.clearWaypoint();
    this.plan(
      { kind: 'climb', agl: HELI.cruiseAgl },
      { kind: 'fly', path: [{ ...WILD_EXIT }], agl: HELI.cruiseAgl, speed: HELI.cruise },
      ...crossing('resort', RESORT_ENTRY[1]),
      { kind: 'fly', path: RESORT_ENTRY.slice(1).map((p) => ({ ...p })), agl: HELI.cruiseAgl * 0.5, speed: HELI.approach },
      { kind: 'land', at: 'helipad', hold: () => null },
    );
    // The group goes on with the Lead.
    s.player.mode = 'ski';
    this.mount();
    this.transition('heli-drop');
    hd.order = 'follow';
    this.clearMissing();
    this.extractionGuest = null;
    return OK;
  }

  private handPatientToBase(): void {
    const s = this.state;
    const name = this.patientName ?? s.patient?.name ?? 'The patient';
    this.patientName = null;
    this.patientAboard = false;
    this.hd.heli.seats[SEAT.patient] = null;
    this.hd.base = `${name} handed to the aid team at the helipad`;
    this.log('evac', `${name} landed at the resort helipad and handed to Tomas and the aid team.`);
    this.say('Tomas', `${name} is with the aid team at the helipad. Aircraft refuelling and heading back to the valley for you.`, 'good');
    s.patient = null;
  }

  // =====================================================================================
  // Pickup, completion, bonus, home
  // =====================================================================================

  private atValley(p: Vec): boolean {
    return dist(p, LANDING_ZONES['valley-lz'].pos) < 150;
  }

  private stepPickup(): void {
    const hd = this.hd;
    const s = this.state;
    if (hd.stage !== 'descent' || s.phase !== 'heli-drop') return;
    if (!this.atValley(s.player.pos)) return;
    const active = this.activeGuests();
    if (!active.every((g) => this.atValley(g.pos))) return;
    if (dist(s.moxie.pos, LANDING_ZONES['valley-lz'].pos) > 190) return;
    hd.stage = 'pickup';
    hd.order = 'hold';
    const run = hd.current as HeliRunStats;
    run.seconds = s.clock.shift - this.runStart;
    run.guestsDown = active.length;
    run.vertical = run.highest - run.lowest;
    this.say('Lead', `Everyone at the valley pickup: ${active.length} of ${run.guestsStarted}.`, 'good');
    this.log('tour', `${run.name}: at the valley pickup with ${active.length} of ${run.guestsStarted} guests.`);
  }

  checkBoardPickup(): string | null {
    const hd = this.hd;
    if (hd.stage !== 'pickup') return 'Get the group to the valley pickup first';
    const hunt = hd.hunt;
    const need = hunt?.gate && !hunt.over ? (hunt.goal ?? TOMAS_HUNT.goal) - hunt.treed : 0;
    if (need > 0) return `Kai lifts off once Moxie has treed ${hunt!.goal ?? TOMAS_HUNT.goal}: ${need} more to go`;
    if (hd.heli.at !== 'valley-lz' || hd.heli.phase === 'spindown') return hd.heli.at === null ? 'The aircraft is on its way back' : 'Wait for the aircraft';
    if (!this.nearAircraft() && !this.moxieAtPickup()) return 'Walk to the helicopter';
    return null;
  }

  /**
   * Played as Moxie, the Lead is not the player's to walk the last steps to the door: the Lead where their own
   * riding stopped them at the pickup, or Moxie herself at the aircraft, is the party there to board.
   */
  private moxieAtPickup(): boolean {
    const s = this.state;
    if (s.control.owner !== 'moxie') return false;
    const h = this.hd.heli;
    if (h.region !== this.hd.region) return false;
    return dist(h.pos, s.player.pos) <= HELI.pickupReach || (!s.moxie.aboard && dist(h.pos, s.moxie.pos) <= HELI.aircraftReach);
  }

  /** Everyone back aboard at the valley: the run is done and its results stand. */
  boardPickup(): Result {
    const reason = this.checkBoardPickup();
    if (reason) return no(reason);
    const hd = this.hd;
    const s = this.state;
    for (const g of this.activeGuests()) g.mode = 'boarding';
    s.player.ride = null;
    s.player.mode = 'foot';
    this.doorClock = 0;
    hd.stage = 'complete';
    const run = hd.current as HeliRunStats;
    run.leadership = scoreLeadership(hd.freeride.leadership, { ...run, fatal: false });
    hd.runs.push(run);
    const v = run.tomas;
    const hunt = this.closeHunt(run);
    hd.completion = {
      title: hunt ? (hunt.done ? `MOXIE TREED ${hunt.treed} SQUIRRELS!` : hunt.moxieDone ? `${hunt.treed} TREED — ${hunt.flags} OF ${HUNT.flags} ROCKS FLAGGED` : `${hunt.treed} OF ${HUNT.goal} SQUIRRELS TREED`)
        : !v ? 'WILD MOUNTAIN — DESCENT COMPLETE!' : v.gap < 0 ? 'YOU BEAT TOMAS DOWN!' : v.keptUp ? 'YOU KEPT UP WITH TOMAS!' : `TOMAS BY ${v.gap.toFixed(1)} SECONDS`,
      run,
    };
    if (this.tomasDay) hd.tomas = null;
    hd.current = null;
    this.emit({ kind: 'tour', cue: 'lodge' });
    return OK;
  }

  checkContinue(): string | null {
    if (this.hd.stage !== 'complete') return 'Nothing to continue';
    // On Titan Mountain nobody boards anything at the foot till the way on is chosen.
    const t = this.hd.titan;
    if (t?.regroup) return 'Moxie is running back to you';
    if (t && t.run === 1 && t.last?.done) return this.checkTitanOnward('cat');
    if (t) return titanNext(t.last) ? null : this.checkTitanOnward('home');
    if (!this.allAboard()) return 'Wait for everyone to board';
    return null;
  }

  /** Off the completion screen: one more drop is offered if it can be flown, otherwise home. */
  continueFromCompletion(): Result {
    const hd = this.hd;
    const reason = this.checkContinue();
    if (reason) return no(reason);
    if (hd.titan) return this.continueTitan();
    hd.completion = null;
    // Moxie's fifteen at the foot are counted: the next lap's squirrels are planted at its own foot.
    if (hd.hunt?.gate) hd.hunt = null;
    if (hd.point) {
      hd.bonus = 'unavailable';
      hd.bonusReason = 'The storm has shut the mountain';
      this.say('Kai', hd.point.result?.allSaved ? 'All four out, and all of you in. Taking you home.' : 'I can’t stay over this mountain another minute. Taking you home.', 'info');
      this.planHome();
      return OK;
    }
    const block = this.huntBlock() ?? bonusBlock({ drops: hd.drops, fuel: hd.heli.fuel, hour: hd.hour, sky: this.skyNow('wild'), openIncident: this.state.phase !== 'heli-drop', groupSize: this.ridersAboard(), maxDrops: this.maxDrops });
    hd.bonusReason = block;
    if (block) {
      hd.bonus = 'unavailable';
      this.say('Kai', this.tomasDay || this.moxieDay ? `${block}. Taking you both home.` : `No second drop today: ${block}. Taking you home.`, 'info');
      this.planHome();
      return OK;
    }
    hd.bonus = 'offered';
    hd.stage = 'bonus-offer';
    return OK;
  }

  checkBonus(): string | null {
    const hd = this.hd;
    if (hd.stage !== 'bonus-offer') return 'Not offered';
    if (hd.titan) return this.checkTitanOnward('fly');
    return bonusBlock({ drops: hd.drops, fuel: hd.heli.fuel, hour: hd.hour, sky: this.skyNow('wild'), openIncident: false, groupSize: this.ridersAboard(), maxDrops: this.maxDrops });
  }

  /** Who there is to ride another drop: the guests in their seats, or on Moxie's day off the two of them. */
  private ridersAboard(): number {
    return this.moxieDay ? 1 : this.hd.guests.filter((g) => g.mode === 'seated').length;
  }

  /** Moxie's day off: another run is for a run that was completed in the time, twenty treed and five flagged. */
  private huntBlock(): string | null {
    if (!this.moxieDay) return null;
    const last = this.hd.runs[this.hd.runs.length - 1]?.hunt;
    if (!last || last.done) return null;
    return last.moxieDone ? `Only ${last.flags} of ${HUNT.flags} rocks flagged that run` : `${last.treed} of ${HUNT.goal} treed that run`;
  }

  /** Drops the day allows: one more after the first on a guided trip; a few laps with Tomas. */
  private get maxDrops(): number {
    return this.tomasDay ? TOMAS.laps : 2;
  }

  /** ONE MORE HELI DROP? Yes: back up to the summit, the route board again. */
  acceptBonus(): Result {
    const reason = this.checkBonus();
    if (reason) return no(reason);
    if (this.hd.titan) return this.titanOnward('fly');
    const hd = this.hd;
    hd.bonus = 'accepted';
    hd.route = null;
    hd.stage = 'flight-out';
    hd.heli.dest = 'Summit Landing';
    this.log('crew', this.tomasDay ? `Lap ${hd.drops + 1} with Tomas: back to the summit.` : this.moxieDay ? `Run ${hd.drops + 1} for Moxie: back to the summit.` : 'One more drop: back to the summit.');
    if (this.moxieDay) hd.hunt = null;
    this.tomasLine = null;
    this.tomasRouteNow = null;
    this.plan(
      { kind: 'spool', hold: () => lzHold(this.skyNow('wild'), LANDING_ZONES['valley-lz']) },
      { kind: 'climb', agl: HELI.cruiseAgl },
      { kind: 'fly', path: [{ x: 2600, y: 6000 }, { ...SUMMIT_HOVER }], agl: HELI.cruiseAgl, speed: HELI.cruise },
      { kind: 'hover', why: 'route', until: () => this.hd.route !== null || this.hd.stage === 'return-flight', hold: () => lzHold(this.skyNow('wild'), LANDING_ZONES['summit-lz']) },
    );
    return OK;
  }

  declineBonus(): Result {
    if (this.hd.stage !== 'bonus-offer') return no('Not offered');
    if (this.hd.titan) return this.titanOnward('home');
    this.hd.bonus = 'declined';
    this.planHome();
    return OK;
  }

  private finishTrip(): void {
    const hd = this.hd;
    if (hd.stage === 'results') return;
    const evacuated = hd.guests.filter((g) => g.mode === 'evacuated').map((g) => g.name);
    const home = hd.guests.filter((g) => g.mode === 'waiting').length;
    hd.stage = 'results';
    hd.results = {
      title: 'HELI-DROP — TRIP RESULTS',
      runs: hd.runs,
      guestsHome: home,
      evacuated,
      incidents: hd.incidents.length,
      fuelLeft: Math.round(hd.heli.fuel),
      hour: hd.hour,
      outcome: hd.runs.length === 0 ? 'No drop flown.' : evacuated.length ? `${home} guests flown home with the group; ${evacuated.join(', ')} flown out to the aid team.` : `All ${home} guests flown home.`,
    };
    if (this.tomasDay) {
      const laps = hd.runs.filter((r) => r.tomas);
      const kept = laps.filter((r) => r.tomas!.keptUp).length;
      hd.results.title = 'KEEP UP WITH TOMAS — THE DAY';
      hd.results.outcome = laps.length === 0 ? 'No lap ridden.' : `Kept up with Tomas on ${kept} of ${laps.length} ${laps.length === 1 ? 'lap' : 'laps'}.`;
    }
    if (hd.titan) {
      hd.results.title = 'TITAN MOUNTAIN — AN EXTREME DAY WITH TOMAS';
      hd.results.outcome = this.titanOutcome();
      hd.hunt = null;
    }
    if (this.moxieDay) {
      const runs = hd.runs.filter((r) => r.hunt);
      const treed = runs.reduce((n, r) => n + r.hunt!.treed, 0);
      const flags = runs.reduce((n, r) => n + r.hunt!.flags, 0);
      const done = runs.filter((r) => r.hunt!.done).length;
      hd.results.title = 'MOXIE’S DAY OFF — THE DAY';
      hd.results.outcome = runs.length === 0 ? 'No run made.'
        : `Moxie treed ${treed} ${treed === 1 ? 'squirrel' : 'squirrels'} and the Lead flagged ${flags} ${flags === 1 ? 'rock' : 'rocks'} in ${runs.length} ${runs.length === 1 ? 'run' : 'runs'}; ${done} of ${runs.length} done in the time.`;
      hd.hunt = null;
    }
    if (hd.cat) {
      const r = hd.runs[hd.runs.length - 1]?.point;
      const c = hd.cat.result ?? catNightResult(hd.cat);
      hd.results.title = 'THE SNOWCAT NIGHT — THE MORNING AFTER';
      const drive = `${c.up !== null ? `The East Road took ${pointClock(c.up)}, ${Math.round(c.groomed * 100)}% of it groomed and ${c.driftsCut} of ${c.drifts} drifts cut` : 'The storm stopped the snowcat on the East Road'}${c.down !== null ? `; the way down ${c.up !== null ? 'the Glacier Bowl' : 'the road'} took ${pointClock(c.down)}${c.runaways ? `, with ${c.runaways} ${c.runaways === 1 ? 'runaway' : 'runaways'}` : ', and the hill never had the machine'}` : ''}.${c.windfallsCut ? ` Tomas cut ${c.windfallsCut === 1 ? 'a fallen tree' : `${c.windfallsCut} fallen trees`} out of the way with the chainsaw.` : ''}${c.windfallsRound ? ` The rock band on the ridge was driven round on the sidehill over the Black Fang${c.brinks ? `, and the machine slid against the edge ${c.brinks === 1 ? 'once' : `${c.brinks} times`}` : ''}.` : ''}${c.cliffsRound ? ` ${c.cliffsRound === 1 ? 'A cliff band' : `${c.cliffsRound} cliff bands`} in the timber went round through the trees.` : ''}`;
      hd.results.outcome = !r ? `Nobody was reached. ${drive}`
        : r.saved === 0 ? `None of the lift crew was in the snowcat when the storm shut the mountain. ${drive}`
        : `${r.allSaved ? 'All four of the lift crew were' : `${r.saved} of ${r.of} of the lift crew ${r.saved === 1 ? 'was' : 'were'}`} in the snowcat when the storm shut the mountain${r.allSaved ? '' : `; the search for ${r.of - r.saved === 1 ? 'the last one' : `the other ${r.of - r.saved}`} was called off`}. ${drive}`;
    } else if (hd.road) {
      const r = hd.runs[hd.runs.length - 1]?.point;
      const dug = r ? r.victims.filter((v) => v.outAt !== null).length : 0;
      const marked = r ? r.victims.filter((v) => v.status === 'saved' && v.outAt === null).length : 0;
      const missed = r ? r.of - dug - marked : 0;
      hd.results.title = this.nightDay ? 'THE NIGHT AVALANCHE — THE NIGHT' : 'THE VALLEY ROAD RUN — THE DAY';
      const cars = hd.point?.victims ?? [];
      hd.results.outcome = !r ? (this.nightDay ? 'The sled never reached the slide.' : 'The sled never reached the Wild Mountain.')
        : this.nightDay ? `${dug === r.of ? `All three cars were open, and all ${peopleIn(cars)} people` : `${dug} of ${r.of} cars ${dug === 1 ? 'was' : 'were'} open, and ${peopleOut(cars)} of ${peopleIn(cars)} people`} out of the snow when the snowcat pulled in${marked ? `, and ${marked} more ${marked === 1 ? 'car was' : 'cars were'} marked for its crew to dig` : ''}${missed ? `. ${missed} ${missed === 1 ? 'car was' : 'cars were'} still to find` : ''}. The road out took ${pointClock(hd.road.out)}, the road home ${pointClock(hd.road.back)}.`
        : `${dug === r.of ? 'All four were' : `${dug} of ${r.of} ${dug === 1 ? 'was' : 'were'}`} out of the snow when the snowcat pulled in${marked ? `, and ${marked} more ${marked === 1 ? 'was' : 'were'} marked for its crew to dig` : ''}${missed ? `. ${missed} ${missed === 1 ? 'was' : 'were'} still to find` : ''}. The road out took ${pointClock(hd.road.out)}, the road home ${pointClock(hd.road.back)}.`;
    } else if (hd.point) {
      const r = hd.runs[hd.runs.length - 1]?.point;
      hd.results.title = 'MOXIE TAKES POINT — THE RESCUE';
      hd.results.outcome = !r ? 'The search never began.'
        : r.allSaved ? `All four found, dug out and flown out, with ${pointClock(POINT.seconds - r.seconds)} to spare.`
          : `${r.saved} of ${r.of} flown out before the storm shut the mountain. The search for ${r.of - r.saved === 1 ? 'the last one' : `the other ${r.of - r.saved}`} was called off.`;
    }
    this.log('crew', `Trip over at the resort helipad: ${hd.results.outcome}`);
    this.transition('debrief');
  }

  // =====================================================================================
  // Moxie's day off: squirrels to tree, rocks to flag (rules in squirrels.ts)
  // =====================================================================================

  /** The mountain as the squirrels know it: its trees, the ground they can be on, the snow they can dive into. */
  private huntGround(): HuntWorld {
    if (isRoadRegion(this.hd.region)) return this.valleyHuntGround();
    if (this.hd.region === 'titan') return this.titanHuntGround();
    if (this.huntWorld) return this.huntWorld;
    const props = WILD_TERRAIN.scenery();
    const b = WILD_TERRAIN.playBounds;
    // Never on a cliff's face, close above its lip, or down in the run-out under it: nowhere Moxie would have to
    // go round a cliff to reach, and nowhere a chase would take her to an edge.
    const open = (p: Vec): boolean => p.x > b.minX + 20 && p.x < b.maxX - 20 && p.y > b.minY + 20 && p.y < b.maxY - 20
      && !WILD_TERRAIN.inRock(p) && cliffRelief(p.x, p.y) < 1 && (cliffMargin(p)?.gap ?? Infinity) > 40;
    this.huntWorld = {
      treesNear: (p, reach) => {
        const out: HuntTree[] = [];
        for (const o of obstaclesIn(p.x - reach, p.y - reach, p.x + reach, p.y + reach)) {
          if (o.kind !== 'tree' || o.prop < 0 || dist(o.pos, p) > reach || !open(o.pos)) continue;
          out.push({ prop: o.prop, pos: o.pos, r: o.r, scale: props[o.prop].scale });
        }
        return out;
      },
      noField: (p) => catRoadGap(p) < CAT_ROAD.half + 30,
      open,
      soft: (p) => {
        const k = this.snow.surfaceAt(p);
        return k === 'deep' || k === 'powder';
      },
    };
    return this.huntWorld;
  }

  /**
   * Titan Mountain as its squirrels know it: its timber, off the cliffs and the rock, out of the creek's water and off
   * the snowcat road; the white ones never out on the road's open bed.
   */
  private titanHuntGround(): HuntWorld {
    if (this.titanHuntWorld) return this.titanHuntWorld;
    const T = TITAN_TERRAIN;
    const props = T.scenery();
    const b = T.playBounds;
    const open = (p: Vec): boolean => p.x > b.minX + 20 && p.x < b.maxX - 20 && p.y > b.minY + 20 && p.y < b.maxY - 20
      && !T.inRock(p) && cliffRelief(p.x, p.y, TITAN_CLIFFS) < 1 && withRegion(T, () => (cliffMargin(p)?.gap ?? Infinity) > 40) && !inCreekWater(p);
    this.titanHuntWorld = {
      treesNear: (p, reach) => withRegion(T, () => {
        const out: HuntTree[] = [];
        for (const o of obstaclesIn(p.x - reach, p.y - reach, p.x + reach, p.y + reach)) {
          if (o.kind !== 'tree' || o.prop < 0 || dist(o.pos, p) > reach || !open(o.pos)) continue;
          out.push({ prop: o.prop, pos: o.pos, r: o.r, scale: props[o.prop].scale });
        }
        return out;
      }),
      noField: (p) => (titanRoadAt(p, 200)?.distance ?? Infinity) < TITAN_ROAD.half + 30,
      open,
      soft: (p) => {
        const k = this.snow.surfaceAt(p);
        return k === 'deep' || k === 'powder';
      },
    };
    return this.titanHuntWorld;
  }

  /** The valley as its squirrels know it: timber both sides of the road, all of it ground they can be on. */
  private valleyHuntGround(): HuntWorld {
    if (this.valleyHuntWorld) return this.valleyHuntWorld;
    const course = this.course;
    const props = course.terrain.scenery();
    const b = course.play;
    // On the River Road nothing lives in the river, on a cliff or up the mountain's wall: nowhere Moxie could not follow.
    const open = (p: Vec): boolean => p.x > b.minX + 20 && p.x < b.maxX - 20 && p.y > b.minY + 20 && p.y < b.maxY - 20 && (course.id !== 'river' || riverWalkable(p));
    this.valleyHuntWorld = {
      treesNear: (p, reach) => withRegion(course.terrain, () => {
        const out: HuntTree[] = [];
        for (const o of obstaclesIn(p.x - reach, p.y - reach, p.x + reach, p.y + reach)) {
          if (o.kind !== 'tree' || o.prop < 0 || dist(o.pos, p) > reach || !open(o.pos)) continue;
          out.push({ prop: o.prop, pos: o.pos, r: o.r, scale: props[o.prop].scale });
        }
        return out;
      }),
      open,
      soft: (p) => course.wayAt(p.x, p.y).d > course.shoulder,
    };
    return this.valleyHuntWorld;
  }

  /** Rocks within reach of the Lead's line that the Lead can ride up to: the ones that want a flag by them. */
  private huntRocks(line: readonly Vec[]): HuntRock[] {
    const out: HuntRock[] = [];
    for (const o of allObstacles()) {
      if (o.kind !== 'boulder') continue;
      const c = closestPointOnPolyline(o.pos, line);
      if (c.distance > HUNT.rockReach) continue;
      if (lethalCliffAt(o.pos) || (cliffMargin(o.pos)?.gap ?? Infinity) < 80) continue;
      // Somewhere to stand above it or beside it.
      const stand = [{ x: 0, y: -1 }, { x: 1, y: 0 }, { x: -1, y: 0 }].some((d) => {
        const q = add(o.pos, scale(d, o.r + 20));
        const ground = terrainAt(q);
        return ground !== 'impassable' && ground !== 'cliff-edge' && clearAt(q);
      });
      if (!stand) continue;
      out.push({ id: 0, pos: { ...o.pos }, r: o.r, along: c.along, flagged: false, by: null });
    }
    out.sort((a, b) => a.along - b.along || a.pos.y - b.pos.y);
    out.forEach((r, i) => (r.id = i));
    return out;
  }

  /** Moxie's day off at the pad: the Lead walks over to the aircraft and waits by the door; Moxie at the door loads them both. */
  private stepMoxiePad(dt: number): void {
    const s = this.state;
    const hd = this.hd;
    if (hd.stage !== 'helipad') return;
    if (s.control.owner === 'moxie') {
      const spot = add(this.door(), rotate(scale({ x: 12, y: -16 }, CRAFT.size), hd.heli.heading));
      const from = s.player.pos;
      s.player.pos = this.walk(from, spot, dt);
      s.player.moving = dist(from, s.player.pos) > 0.01;
      const look = s.player.moving ? sub(spot, from) : sub(s.moxie.pos, s.player.pos);
      if (length(look) > 0.5) s.player.facing = normalize(look);
      s.control.moxie.interaction = 'Run to the helicopter to load up';
      hd.aiLead = s.player.moving ? 'The Lead is walking to the helicopter' : 'The Lead is waiting at the door';
    }
    // On a call-out Tomas is at the door with the sleds already.
    const tomas = this.pointDay ? hd.guests[0] : null;
    if (tomas) {
      const spot = add(this.door(), rotate(scale({ x: -14, y: -18 }, CRAFT.size), hd.heli.heading));
      if (dist(tomas.pos, spot) > 1) {
        tomas.facing = normalize(sub(spot, tomas.pos));
        tomas.pos = this.walk(tomas.pos, spot, dt);
      } else tomas.facing = normalize(sub(hd.heli.pos, tomas.pos));
    }
    if (dist(s.moxie.pos, hd.heli.pos) <= HUNT.padReach) this.loadUp();
  }

  checkLoadUp(): string | null {
    if (!this.moxieDay && !this.pointDay) return 'Only on Moxie’s day off';
    if (this.hd.stage !== 'helipad') return 'Already loaded';
    return null;
  }

  /** Moxie's day off: nobody to check in and nothing left to brief. Moxie in through the door, then the Lead. */
  loadUp(): Result {
    const reason = this.checkLoadUp();
    if (reason) return no(reason);
    const p = this.state.player;
    p.mode = 'foot';
    p.ride = null;
    p.hike = null;
    p.moveTarget = null;
    p.channel = null;
    this.settleDog();
    this.doorClock = 0;
    this.hd.stage = 'flight-out';
    this.hd.aiLead = '';
    this.legs = [];
    if (this.pointDay) {
      for (const g of this.hd.guests) g.mode = 'boarding';
      this.say('Kai', 'In, in, in! Tomas, Moxie, Lead. Doors!', 'info');
      this.log('crew', 'Tomas, Moxie and the Lead aboard for the Wild Mountain.');
      return OK;
    }
    this.say('Kai', 'In you get, Moxie. Lead, you’re up front.', 'info');
    this.log('crew', 'Moxie and the Lead aboard for the Wild Mountain.');
    return OK;
  }

  /** Over the summit on Moxie's day off: down through the timber, every run. */
  private huntPicks(): void {
    const hd = this.hd;
    const route = WILD_ROUTES[HUNT_ROUTE];
    hd.route = route.id;
    hd.decisions.push({ stop: 'route', choice: route.name, at: this.state.clock.shift });
    this.say('Lead', `${route.name}, Kai. The timber is where the squirrels are.`, 'info');
    this.say('Kai', 'Setting down on Summit Landing.', 'info');
    this.log('crew', `Run ${hd.drops + 1} of Moxie’s day off: ${route.name}.`);
    this.plan({ kind: 'land', at: 'summit-lz', hold: () => lzHold(this.skyNow('wild'), LANDING_ZONES['summit-lz']) });
  }

  /** On the bench at the summit: the squirrels are in the timber, the rocks are by the line, and the clock starts. */
  private startHunt(route: DropRoute): void {
    const hd = this.hd;
    if (hd.titan) {
      this.startTitanHunt(route);
      return;
    }
    const squirrels = plantSquirrels(this.scenario.seed, hd.drops, route.line, this.huntGround());
    const rocks = this.huntRocks(route.line);
    hd.hunt = {
      lap: hd.drops, bonus: false, seconds: 0, left: HUNT.seconds, over: false, frenzy: false, squirrels, treed: 0, rocks, flags: 0,
      scent: { strength: 0, id: null, toward: null, distance: null, under: false }, chase: null, leadAt: null, called: false,
    };
    this.aiRock = null;
    this.aiRockSkipped.clear();
    this.say('Kai', 'Lifting. I’ll be at the valley pickup with the doors open.', 'info');
    this.say('Lead', `${huntMinutes()} minutes, Moxie: ${HUNT.goal} squirrels. I’ll flag my ${HUNT.flags} rocks and wait for you at the copter. Go!`, 'info');
    const onFields = squirrels.filter((q) => q.field).length;
    this.log('tour', `Run ${hd.drops}: ${squirrels.length - onFields} squirrels in the timber, ${onFields} white ones out on the snowfields, ${rocks.length} rocks near the line.`);
  }

  /**
   * Where Moxie closes on a squirrel while the Lead has the controls: told that the Lead is standing just so, the
   * heel slot (search.ts: 44 behind, 26 to the side) is the squirrel itself.
   */
  private quarryAnchor(): { pos: Vec; facing: Vec; cue: string } | null {
    const s = this.state;
    const hunt = this.hd.hunt;
    if (!hunt || !(this.hunting || hunt.bonus) || hunt.over || !hunt.chase || s.control.owner !== 'lead' || s.moxie.state !== 'heel') return null;
    if (this.hd.stage !== 'descent' && this.hd.stage !== 'pickup') return null;
    // The Lead in a tree well: it is the Lead she goes to, not the squirrel.
    if (this.hd.titan?.stuck?.kind === 'well') return null;
    const q = hunt.squirrels[hunt.chase.id];
    if (!q || q.mode === 'treed') return null;
    // Under the snow she has it by nose once she is close; until then she goes to where it went down.
    const at = q.mode !== 'tunnel' || dist(q.pos, s.moxie.pos) <= HUNT.nose ? q.pos : q.lastSeen ?? q.pos;
    const name = SQUIRRELS[q.kind].name.toLowerCase();
    const cue = q.mode === 'tunnel' ? `Nose down: a ${name} under the snow` : q.mode === 'climb' ? `Treeing a ${name}` : `After a ${name}${hunt.chase.sent ? ', sent by the Lead' : ''}`;
    return { pos: add(at, { x: 44, y: -26 }), facing: { x: 1, y: 0 }, cue };
  }

  /** Every step of a run on Moxie's day off: the clock, the squirrels, her nose, who she is after, and the copter. */
  private stepHunt(dt: number): void {
    const hd = this.hd;
    const s = this.state;
    const hunt = hd.hunt;
    if (!hunt) return;
    const m = s.moxie;
    const played = s.control.owner === 'moxie';
    const onSnow = hd.stage === 'descent' || hd.stage === 'pickup';
    const goal = hunt.goal ?? HUNT.goal;
    if (!hunt.over && onSnow) {
      hunt.seconds += dt;
      // The foot of a lap with Tomas has no clock: the copter waits on the count.
      hunt.left = hunt.gate ? 0 : Math.max(0, (hunt.limit ?? HUNT.seconds) - hunt.seconds);
    }
    // The last minute: they are all out, and the Lead says so.
    const frenzy = onSnow && !hunt.over && !hunt.gate && hunt.left <= HUNT.frenzy.last;
    if (frenzy && !hunt.frenzy) {
      this.emit({ kind: 'hunt', cue: 'frenzy', at: { ...m.pos } });
      this.toast('Last minute: every squirrel is out!', 'info');
      this.say('Lead', hunt.treed >= goal ? `One minute left, Moxie, and they’re all out now. Any more?` : `One minute, Moxie! They’re all out now: ${goal - hunt.treed} to go. Get them!`, 'info');
    }
    hunt.frenzy = frenzy;
    this.stepQuarry(hunt, dt, onSnow, frenzy);
    if (!onSnow) return;
    if (hunt.gate) {
      this.stepFootHunt();
      return;
    }
    if (hd.titan) {
      // On Titan Mountain the run is over when Tomas's verdict is in and Moxie's count is made or her time is up.
      if (!hunt.over && hunt.left <= 0) this.endHunt();
      this.stepTitanHandoff();
      this.titanRunOver();
      return;
    }
    const leadThere = !hd.leadAboard && this.atValley(s.player.pos);
    if (hunt.leadAt === null && leadThere) {
      hunt.leadAt = hunt.seconds;
      if (!hunt.over) this.say('Lead', played ? `I’m at the copter, Moxie. ${huntClock(hunt.left)} left: go on, get them!` : `At the copter with ${huntClock(hunt.left)} on the clock.`, 'info');
    }
    if (!hunt.over && hunt.left <= 0) this.endHunt();
    if (hd.stage === 'descent' && leadThere && (hunt.over || !played || (hunt.treed >= HUNT.goal && hunt.flags >= HUNT.flags))) {
      hd.stage = 'pickup';
      hd.order = 'hold';
      const run = hd.current as HeliRunStats;
      run.seconds = s.clock.shift - this.runStart;
      run.guestsDown = 0;
      run.vertical = run.highest - run.lowest;
      this.log('tour', `${run.name}: the Lead at the valley pickup, ${hunt.treed} treed and ${hunt.flags} flagged so far.`);
    }
    // Played as Moxie, the Lead calls her in when the time is up; before that she loads them both by running to the door.
    if (hd.stage === 'pickup' && played && !this.checkBoardPickup() && (hunt.over || dist(m.pos, hd.heli.pos) <= HUNT.padReach)) this.boardPickup();
  }

  /**
   * The squirrels themselves, on a run of Moxie's day off or in the bonus round after a rescue: what they do about
   * her, which of them she has put up a tree, what her nose has, and, left to herself, which one she is after.
   */
  private stepQuarry(hunt: HuntState, dt: number, onSnow: boolean, frenzy: boolean): void {
    const hd = this.hd;
    const s = this.state;
    const m = s.moxie;
    const c = s.control.moxie;
    const played = s.control.owner === 'moxie';
    const hunting = onSnow && !hunt.over && !hd.moxieAboard;
    const nose = played ? c.gait === 'sniff' || c.gait === 'dig' : !!hunt.chase;
    const dog = hunting ? { pos: m.pos, under: (m.height ?? 0) < 0, nose } : null;
    for (const e of stepSquirrels(hunt.squirrels, dog, this.huntGround(), dt, hunt.seconds, [m.pos, s.player.pos], frenzy)) {
      this.emit({ kind: 'hunt', cue: e.kind, at: e.at });
      if (e.kind !== 'treed') continue;
      if (hd.road?.chase) {
        this.breakTreed(e.squirrel);
        continue;
      }
      const under = hd.road && hd.point?.phase === 'rescue' ? hd.point.victims.filter((v) => v.status === 'buried').length : 0;
      if (hd.road && hd.point?.phase === 'rescue') {
        // Not what she is here for: it counts for nothing, and the Lead says so. One that goes up a tree as she
        // passes on her own search is nobody's doing.
        if (!played) continue;
        hd.road.distracted++;
        m.barkAge = 0;
        this.emit({ kind: 'moxie', cue: 'bark' });
        this.toast(under ? `A squirrel up a tree, and ${under} ${under === 1 ? 'person' : 'people'} still under the snow` : 'A squirrel up a tree: the digging is not done', 'warn');
        if (hd.road.distracted % 3 === 1) this.say('Lead', under ? 'Leave it, Moxie! People first. Find them!' : 'Leave it, Moxie. Not yet.', 'warn');
        continue;
      }
      hunt.treed++;
      m.barkAge = 0;
      this.emit({ kind: 'moxie', cue: 'bark' });
      const goal = hunt.goal ?? HUNT.goal;
      this.toast(`${played ? 'Treed' : 'Moxie treed'} a ${SQUIRRELS[e.squirrel].name.toLowerCase()} · ${hunt.bonus ? `${hunt.treed} for the bonus` : `${hunt.treed} of ${goal}`}`, 'good');
      if (hunt.gate && hd.stage === 'descent' && !played && hunt.treed === TOMAS_HUNT.onTheWay && hunt.treed < goal) {
        this.say('Lead', `That’s ${hunt.treed} on the way down, Moxie! Heel now: the other ${goal - hunt.treed} are at the pickup.`, 'good');
      }
      if (!hunt.bonus && hunt.treed === goal) {
        this.say('Lead', hunt.gate ? `That’s ${goal}, Moxie! Good dog. Back to the copter: Kai’s ready.` : `That’s ${goal}, Moxie! Good dog. ${huntClock(hunt.left)} to spare.`, 'good');
        this.emit({ kind: 'freeride', cue: 'clean-line', strength: 0.6 });
      }
    }
    watchSquirrels(hunt.squirrels, hd.moxieAboard ? null : m.pos, hd.leadAboard ? null : s.player.pos, dt);
    hunt.scent = hunting ? scentOf(hunt.squirrels, m.pos, nose) : { strength: 0, id: null, toward: null, distance: null, under: false };
    if (!onSnow) return;
    if (played && hd.cat) {
      // On the snowcat night her nose has people and squirrels both, and what it has is the rescue's to say
      // (see stepPointMoxie): this only keeps the squirrels' scent for it.
      hunt.chase = null;
    } else if (played) {
      // Her nose is on squirrels today: the air carries them a long way, the snow only close to and nose down.
      c.clue = Math.round(hunt.scent.strength * 12) / 12;
      c.interaction = hd.road?.chase ? (hunt.scent.strength <= 0 ? 'Nothing on the air • Into the trees beside the road' : scentWords(hunt.scent, m.facing))
        : hunt.over ? (hunt.gate ? `${hunt.treed} up trees! Back to the copter: Kai is ready` : hd.titan ? 'Time! The Lead is calling: down to the snowcat' : 'Time! The Lead is calling: back to the copter')
        : hunt.scent.strength <= 0 ? 'Nothing on the air • Head for the trees'
          : `${scentWords(hunt.scent, m.facing)}${hunt.scent.under ? ' • Dive in beside it: run, A, then RT' : ''}`;
      hunt.chase = null;
    } else if (hd.road && hd.point?.phase === 'rescue') {
      // On her own with people under the snow she has no time for squirrels.
      hunt.chase = null;
    } else if (!hunt.over) {
      // Choosing for herself: the one she is on until it is treed or lost, then the nearest she can see near the Lead.
      const cur = hunt.chase ? hunt.squirrels[hunt.chase.id] : null;
      if (hunt.chase && cur) {
        const leash = (hunt.chase.sent ? HUNT.sendLeash : this.moxieLeash) * 1.25;
        const lost = Math.min(cur.seenByMoxie, cur.seenByLead) > HUNT.remember * 1.6 && dist(cur.pos, m.pos) > HUNT.nose;
        if (cur.mode === 'treed' || lost || dist(cur.pos, s.player.pos) > leash || m.state !== 'heel') hunt.chase = null;
      }
      // Keep Up with Tomas: on the way down she trees as many as ten, and then stays at the Lead's heel.
      const enough = hunt.gate && hd.stage === 'descent' && hunt.treed >= TOMAS_HUNT.onTheWay;
      if (enough && hunt.chase && !hunt.chase.sent) hunt.chase = null;
      if (!hunt.chase && m.state === 'heel' && !enough) {
        const next = squirrelInSight(hunt.squirrels, m.pos, s.player.pos, this.moxieLeash);
        if (next) hunt.chase = { id: next.id, sent: false };
      }
    }
  }

  /** The time is up, or the party is boarding: Moxie is called off and the count stands. */
  private endHunt(): void {
    const hunt = this.hd.hunt;
    if (!hunt || hunt.over) return;
    const timeUp = !hunt.gate && hunt.left <= 0;
    hunt.over = true;
    hunt.frenzy = false;
    hunt.called = true;
    hunt.chase = null;
    hunt.treed += callOff(hunt.squirrels, hunt.seconds);
    this.emit({ kind: 'hunt', cue: 'time', at: { ...this.state.moxie.pos } });
    if (!timeUp) return;
    const enough = hunt.treed >= (hunt.goal ?? HUNT.goal);
    this.toast(`Time! ${hunt.treed} ${hunt.treed === 1 ? 'squirrel' : 'squirrels'} treed`, enough ? 'good' : 'warn');
    const minutes = Math.round((hunt.limit ?? HUNT.seconds) / 60);
    this.say('Lead', hunt.leadAt !== null ? `Time, Moxie! ${hunt.treed} up trees. Come on in!` : `That’s the ${minutes} minutes: ${hunt.treed} up trees. Down to the ${this.hd.titan ? 'snowcat' : 'copter'}.`, enough ? 'good' : 'info');
  }

  /** Boarding at the valley: the run's verdict. */
  private closeHunt(run: HeliRunStats): HuntResult | null {
    const hunt = this.hd.hunt;
    if (!this.hunting || !hunt) return null;
    this.endHunt();
    if (this.state.control.owner === 'moxie') this.settleDog();
    if (hunt.gate) {
      // The foot of a lap with Tomas: Moxie's fifteen stand beside the lap's verdict, which is the one shown.
      const f = huntResult(hunt.lap, hunt.squirrels, 0, hunt.seconds, hunt.goal, 0, Number.MAX_SAFE_INTEGER);
      run.foot = f;
      this.log('tour', `Lap ${hunt.lap} at the valley pickup: Moxie treed ${f.treed} (${f.white} white, ${f.gray} gray, ${f.brown} brown) in ${huntClock(f.seconds)}.`);
      return null;
    }
    const v = this.hd.titan ? huntResult(hunt.lap, hunt.squirrels, hunt.flags, hunt.seconds, hunt.goal, 0, hunt.limit) : huntResult(hunt.lap, hunt.squirrels, hunt.flags, hunt.seconds);
    run.hunt = v;
    this.log('tour', `Run ${hunt.lap}: ${v.treed} treed (${v.white} white, ${v.gray} gray, ${v.brown} brown), ${v.flags} rocks flagged in ${huntClock(v.seconds)}: ${v.done ? 'done in the time' : 'not done'}.`);
    return v;
  }

  checkSendMoxie(): string | null {
    const hunt = this.hd.hunt;
    const s = this.state;
    if (!hunt || !(this.hunting || hunt.bonus)) return 'Only on Moxie’s day off';
    if (this.hd.stage !== 'descent' && this.hd.stage !== 'pickup') return 'Only on the mountain';
    if (s.control.owner !== 'lead') return 'You are Moxie: go yourself';
    if (hunt.over) return 'Time is up';
    if (s.moxie.state !== 'heel') return 'Moxie is busy';
    if (!squirrelForLead(hunt.squirrels, s.player.pos, hunt.chase?.id ?? null)) return 'No squirrel in sight';
    return null;
  }

  /** The Lead has seen one: Moxie is sent after it, further from the Lead than she would go for herself. */
  sendMoxie(): Result {
    const reason = this.checkSendMoxie();
    if (reason) return no(reason);
    const hunt = this.hd.hunt as HuntState;
    const q = squirrelForLead(hunt.squirrels, this.state.player.pos, hunt.chase?.id ?? null) as Squirrel;
    hunt.chase = { id: q.id, sent: true };
    this.emit({ kind: 'moxie', cue: 'send' });
    this.say('Lead', `Moxie! ${SQUIRRELS[q.kind].name}! Go on!`, 'dog');
    return OK;
  }

  /** The rock the Lead is close enough to flag, while the run's clock is running. */
  private rockInReach(): HuntRock | null {
    const hunt = this.hd.hunt;
    if (!hunt || hunt.over || (this.hd.stage !== 'descent' && this.hd.stage !== 'pickup')) return null;
    const p = this.state.player.pos;
    let best: HuntRock | null = null;
    let gap: number = HUNT.flagReach;
    for (const r of hunt.rocks) {
      if (r.flagged) continue;
      const d = dist(p, r.pos) - r.r;
      if (d <= gap) {
        gap = d;
        best = r;
      }
    }
    return best;
  }

  checkFlag(): string | null {
    if (!this.moxieDay || !this.hd.hunt) return 'Only on Moxie’s day off';
    if (!this.leadAcceptsInput()) return 'Switch to the Lead';
    if (this.hd.hunt.over) return 'Time is up';
    if (!this.rockInReach()) return 'Ride up to a rock';
    return null;
  }

  /** A flag beside a rock near the line, so the next party down sees it in time. */
  flagRock(): Result {
    const reason = this.checkFlag();
    if (reason) return no(reason);
    this.plantFlag(this.rockInReach() as HuntRock, this.state.control.owner === 'lead' ? 'lead' : 'ai-lead');
    return OK;
  }

  private plantFlag(rock: HuntRock, by: 'lead' | 'ai-lead'): void {
    const hunt = this.hd.hunt as HuntState;
    rock.flagged = true;
    rock.by = by;
    hunt.flags++;
    this.emit({ kind: 'hunt', cue: 'flag', at: { ...rock.pos } });
    this.toast(`${by === 'ai-lead' ? 'The Lead flagged a rock' : 'Rock flagged'} · ${hunt.flags} of ${HUNT.flags}`, hunt.flags >= HUNT.flags ? 'good' : 'info');
    if (hunt.flags === HUNT.flags) this.say('Lead', `That’s my ${HUNT.flags} rocks flagged.`, 'good');
    this.log('tour', `Rock flagged by the Lead (${hunt.flags}).`);
  }

  /** The rock the AI Lead goes for next: the next one down the hill that it can ride to without climbing back up. */
  private aiRockNow(hunt: HuntState): HuntRock | null {
    const s = this.state;
    const now = s.clock.shift;
    const pos = s.player.pos;
    const cur = this.aiRock ? hunt.rocks[this.aiRock.id] : null;
    if (this.aiRock && cur && (cur.flagged || cur.pos.y < pos.y - 24 || now - this.aiRock.since > 30)) {
      if (!cur.flagged) this.aiRockSkipped.add(cur.id);
      this.aiRock = null;
    }
    if (this.aiRock) return hunt.rocks[this.aiRock.id];
    if (hunt.flags >= HUNT.flags || hunt.over) return null;
    let best: HuntRock | null = null;
    for (const r of hunt.rocks) {
      if (r.flagged || this.aiRockSkipped.has(r.id)) continue;
      const dy = r.pos.y - pos.y;
      const dx = Math.abs(r.pos.x - pos.x);
      if (dy < 50 || dy > 1500 || dy < dx * 0.42) continue;
      if (!best || r.pos.y < best.pos.y) best = r;
    }
    if (best) this.aiRock = { id: best.id, since: now };
    return best;
  }

  /**
   * The AI Lead on Moxie's day off, while the player is Moxie: down the line through the timber at an easy pace,
   * out to each rock near it to plant a flag, and then to the copter, to wait there for the time to run out.
   */
  private huntLead(dt: number): void {
    const s = this.state;
    const hd = this.hd;
    const hunt = hd.hunt;
    const route = this.route;
    if (!hunt || !route) return;
    if (!s.player.ride) {
      s.player.mode = 'ski';
      this.mount();
    }
    const ride = s.player.ride as RideState;
    ride.pos = { ...s.player.pos };
    const at = this.routeArc(s.player.pos);
    const spot = add(LANDING_ZONES['valley-lz'].pos, { x: 10, y: -66 });
    const home = hunt.leadAt !== null || at > polylineLength(route.line) - 160;
    let goal = home ? spot : pointAlong(route.line, at + GROUP.lookahead + Math.min(60, ride.speed));
    let jumping = false;
    let rock = home ? null : this.aiRockNow(hunt);
    if (rock) {
      const gap = dist(s.player.pos, rock.pos) - rock.r;
      if (gap <= HUNT.flagReach - 8) {
        this.plantFlag(rock, 'ai-lead');
        this.aiRock = null;
        rock = null;
      } else goal = add(rock.pos, scale(normalize(sub(s.player.pos, rock.pos)), rock.r + 24));
    }
    if (!home) {
      const toward = normalize(sub(goal, s.player.pos));
      const f = featureAhead(s.player.pos, toward, 80);
      if (f && !f.trickToLand && !rock && ride.speed >= f.minSpeed * 0.8) {
        goal = add(f.lip, scale(f.forward, 40));
        jumping = true;
      } else if (f) goal = bypassPoint(f, s.player.pos);
      // Never toward a lethal cliff: a rock that would take it there is left, and it keeps the line.
      const lip = cliffMargin(goal);
      if (lip && lip.gap < 90) {
        if (rock && this.aiRock) {
          this.aiRockSkipped.add(rock.id);
          this.aiRock = null;
          rock = null;
        }
        jumping = false;
        goal = pointAlong(route.line, at + 40);
      }
    }
    const stopped = home && dist(s.player.pos, spot) < 30;
    hd.aiLead = stopped ? (hunt.over ? 'AI Lead at the copter' : 'AI Lead at the copter, waiting for Moxie')
      : rock ? `AI Lead riding to flag a rock · ${hunt.flags} of ${HUNT.flags}`
        : `AI Lead riding to the copter · ${hunt.flags} of ${HUNT.flags} rocks flagged`;
    this.leadStatus(hd.aiLead);
    const forest = wildForest(s.player.pos.x, s.player.pos.y);
    const tight = terrainAt(s.player.pos) !== 'rideable' || forest > GROUP.ai.dense;
    const near = !!rock && dist(s.player.pos, rock.pos) - rock.r < 170;
    const limit = near ? HUNT_PACE.rock : tight ? HUNT_PACE.tight : forest > 0.3 ? HUNT_PACE.light : HUNT_PACE.open;
    this.aiLeadRide(dt, goal, stopped, jumping, stopped ? undefined : { limit, brake: false, tuck: false });
  }

  // =====================================================================================
  // Moxie takes point: a slide above the trees, four under it, ten minutes (rules in point-rescue.ts)
  // =====================================================================================

  /** The rescue's clock and its weather, from the moment the aircraft is over the mountain; and the look-out from the air. */
  private stepPointClock(dt: number): void {
    const hd = this.hd;
    const p = hd.point;
    if (!p || p.phase === 'standby' || p.phase === 'over') return;
    const before = p.left;
    // The weather keeps coming through the bonus round too: it is what ends it.
    if (!p.calledOff && (p.saved < p.victims.length || p.phase === 'bonus')) {
      p.seconds += dt;
      p.left = Math.max(0, POINT.seconds - p.seconds);
    }
    p.storm = stormAt(p.seconds);
    // The debris shows on the snow once it is near enough to pick out, and stays in sight from then on.
    if (!p.inSight && dist(hd.heli.pos, p.site.centre) <= POINT.spot.bark * p.storm.sight) p.inSight = true;
    if (p.phase === 'air-search') {
      // Going out along the tree line the crew are looking through the snow for a whole mountain's worth of slope and
      // go straight over it. They pick it out for themselves only on the way back, close under the aircraft; or at
      // the end of the line, where there is nowhere else it can be. Her bark is what saves the time in between.
      const swept = this.legs[0]?.kind === 'hover';
      const back = Math.cos(hd.heli.heading) * this.sweepOut < -0.5;
      if (back && !this.sweepTurned) {
        this.sweepTurned = true;
        this.say('Kai', 'End of the mountain and nothing. Coming back along it. Moxie, anything?', 'warn');
      }
      if (swept || (back && dist(hd.heli.pos, p.site.centre) <= POINT.spot.crew * p.storm.sight)) this.slideSeen('crew');
    }
    if (p.phase === 'bonus') {
      if (before > POINT.bonus.warn && p.left <= POINT.bonus.warn) {
        this.emit({ kind: 'point', cue: 'minute', at: { ...p.site.lz }, strength: 1 });
        this.toast(`${pointClock(POINT.bonus.warn)} of weather left · ${stormWords(p.storm)}`, 'warn');
        this.say('Kai', 'One more minute of this and I can’t lift. Make it count, Moxie.', 'warn');
      }
      if (p.left <= 0) this.endBonus('storm');
      return;
    }
    if (p.phase !== 'rescue') return;
    for (const mark of [300, 120, 60] as const) {
      if (before > mark && p.left <= mark) {
        const under = stillUnder(p).length;
        this.emit({ kind: 'point', cue: 'minute', at: { ...p.site.lz }, strength: 1 });
        this.toast(`${pointClock(mark)} left · ${stormWords(p.storm)}`, 'warn');
        this.say('Kai', mark === 300 ? `Five minutes. It’s closing in: ${under ? `${under} still under.` : 'get them to me.'}` : mark === 120 ? 'Two minutes! I can barely see the trees.' : 'One minute, and then I’m pulling you all out.', 'warn');
        const radio = p.victims.find((v) => v.signal === 'radio');
        if (radio?.status === 'buried' && mark !== 60) {
          this.say('Ines', mark === 300 ? `Base. ${radio.name} is still talking to me, but he says the snow has set like concrete round him. Find him, Moxie.` : `Base. ${radio.name} has stopped answering the radio.`, 'warn');
        }
      }
    }
    if (p.left <= 0 && !p.calledOff) this.callOffSearch();
  }

  /** Over the mountain: the clock starts, and Kai runs the tree line looking for debris. */
  private beginAirSearch(): void {
    const hd = this.hd;
    const p = hd.point as PointState;
    p.phase = 'air-search';
    this.legs = [];
    hd.heli.dest = 'the tree line';
    const sweep = sweepPath(p.site, wildPointWorld(), p.attempt);
    const going = sweep[1].x > sweep[0].x ? 'east' : 'west';
    this.sweepOut = going === 'east' ? 1 : -1;
    this.sweepTurned = false;
    this.plan(
      { kind: 'fly', path: sweep.map((q) => ({ ...q })), agl: HELI.hoverAgl * 2.4, speed: 135 },
      { kind: 'hover', why: 'dialogue', until: () => (this.hd.point as PointState).spotted },
    );
    this.emit({ kind: 'point', cue: 'minute', at: { ...hd.heli.pos }, strength: 1 });
    this.toast('Find the slide! Bark when you see it', 'info');
    this.say('Kai', `Over the Wild Mountain, and the clock is running: ${Math.round(POINT.seconds / 60)} minutes. I’ll run the tree line ${going}. Eyes out for debris.`, 'warn');
    this.say('Lead', 'You’ll see it before we do, Moxie. Sing out!', 'info');
    this.log('crew', `Air search begun along the tree line: ${stormWords(p.storm).toLowerCase()}.`);
  }

  checkSpot(): string | null {
    const p = this.hd.point;
    if (!p) return 'Only on a rescue';
    if (p.phase !== 'air-search') return p.spotted ? 'The slide is found' : 'Not over the mountain yet';
    return null;
  }

  /** Moxie barks at the window. If the debris is where she can see it, the slide is found there and then. */
  spotSlide(): Result {
    const reason = this.checkSpot();
    if (reason) return no(reason);
    const s = this.state;
    const p = this.hd.point as PointState;
    if (s.clock.shift - this.barkedAt < 0.7) return no('She has only just barked');
    this.barkedAt = s.clock.shift;
    s.moxie.barkAge = 0;
    this.emit({ kind: 'moxie', cue: 'bark' });
    // Once it has been in sight a bark still counts for a while after the aircraft has gone over: she saw it back there.
    const far = dist(this.hd.heli.pos, p.site.centre);
    const range = POINT.spot.bark * p.storm.sight;
    if (!p.inSight || far > range * POINT.spot.behind) {
      this.toast(p.inSight ? 'It is well behind now: Kai is coming back along the line' : 'Nothing down there yet: keep looking', 'info');
      return no(p.inSight ? 'Too far behind now' : 'Nothing in sight yet');
    }
    this.slideSeen('moxie');
    return OK;
  }

  private slideSeen(by: 'moxie' | 'crew'): void {
    const hd = this.hd;
    const p = hd.point as PointState;
    if (p.spotted) return;
    p.spotted = true;
    p.inSight = true;
    p.spottedBy = by;
    p.spottedAt = p.seconds;
    p.phase = 'landing';
    this.legs = [];
    hd.heli.dest = 'the slide';
    this.plan(
      { kind: 'fly', path: [add(p.site.lz, { x: 0, y: 150 })], agl: HELI.hoverAgl * 1.5, speed: HELI.cruise },
      { kind: 'land', at: 'slide-lz', hold: () => null },
    );
    this.emit({ kind: 'point', cue: 'spotted', at: { ...p.site.centre }, strength: 1 });
    this.toast(`${by === 'moxie' ? 'Moxie has seen the slide!' : 'Slide found'} · ${pointClock(p.left)} left`, 'good');
    if (by === 'moxie') this.say('Kai', `Good dog! I have it: debris just above the trees, ${p.site.where.toLowerCase()}. Putting you down beside the toe.`, 'good');
    else {
      this.say('Tomas', 'There! Debris, just above the trees.', 'warn');
      this.say('Kai', `I have it, ${p.site.where.toLowerCase()}. Putting you down beside the toe.`, 'info');
    }
    this.log('search', `Slide found from the air ${pointClock(p.seconds)} in, ${by === 'moxie' ? 'by Moxie' : 'by the crew'}: ${p.site.where}.`);
  }

  /** On the snow beside the slide: everyone out, the clock running, and Moxie in front. */
  private startRescue(): void {
    const hd = this.hd;
    const s = this.state;
    const p = hd.point as PointState;
    hd.stage = 'descent';
    hd.drops++;
    hd.order = 'follow';
    hd.decision = null;
    p.phase = 'rescue';
    s.player.mode = 'foot';
    s.player.ride = null;
    s.player.hike = null;
    const tomas = hd.guests[0];
    tomas.mode = 'ready';
    p.rescuers.lead.pos = { ...s.player.pos };
    p.rescuers.tomas.pos = { ...tomas.pos };
    const h = elevation(s.player.pos.x, s.player.pos.y);
    hd.current = {
      drop: hd.drops, route: 'timber-ghost', name: `The slide · ${p.site.where}`, vertical: 0, distance: 0, seconds: 0, topSpeed: 0, regroups: 0, regroupsMissed: 0,
      guestsStarted: 0, guestsDown: 0, incidents: 0, moxieDistance: 0, highest: h, lowest: h,
    };
    this.runStart = s.clock.shift;
    this.moxieLast = { ...s.moxie.pos };
    this.moxieDug = 0;
    this.castAt = 0;
    this.moxieHelp = null;
    this.say('Kai', 'Rotor’s turning. Bring them to me here, one at a time: I’ll run each one down to the aid tent in the valley.', 'info');
    const hint = radioHint(p);
    if (hint) this.say('Ines', `Base. I have ${hint.name} on the radio from under the snow. He says: “${hint.words}”`, 'info');
    this.say('Lead', `Find them, Moxie! ${pointClock(p.left)} on the clock.`, 'info');
    this.toast('Moxie takes point: nose down across the debris', 'info');
    this.log('tour', `On the debris ${pointClock(p.seconds)} after coming over the mountain. Four to find.`);
  }

  /** On a road run, with both on the air: which of the two her nose is reporting. */
  private noseOn: 'human' | 'squirrel' | null = null;

  /**
   * What Moxie's ears are turned to, for the views: on a search, the last whistle, shout or radio crackle from someone
   * under the snow; with nobody left to find, or on her day off, the squirrel her nose has or the nearest one chirping
   * or on the move within earshot. Null when there is nothing to listen to: her ears sit forward.
   */
  moxieEars(): { toward: Vec; on: 'human' | 'squirrel' } | null {
    const hd = this.hd;
    const m = this.state.moxie;
    const p = hd.point;
    if (p?.phase === 'rescue') return p.sense.heard ? { toward: { ...p.sense.heard.toward }, on: 'human' } : null;
    const hunt = hd.hunt;
    if (!hunt || hunt.over || hd.moxieAboard || m.aboard) return null;
    if (hunt.scent.strength > 0 && hunt.scent.toward) return { toward: { ...hunt.scent.toward }, on: 'squirrel' };
    let best: Vec | null = null;
    let gap = SQUIRREL_EARSHOT;
    for (const q of hunt.squirrels) {
      if (q.mode === 'treed' || q.mode === 'tunnel' || (q.mode === 'forage' && q.chirp <= 0)) continue;
      const far = dist(m.pos, q.pos);
      if (far < gap && far > 1) { gap = far; best = q.pos; }
    }
    return best ? { toward: normalize(sub(best, m.pos)), on: 'squirrel' } : null;
  }

  /** What Moxie's nose is on, for the HUD: people, or a squirrel that is in the way of them. */
  noseSubject(): 'human' | 'squirrel' | null {
    return this.noseOn;
  }

  private digBeat(v: Victim): boolean {
    const now = this.state.clock.shift;
    if (now < (this.digBeats.get(v.id) ?? 0)) return false;
    this.digBeats.set(v.id, now + POINT.dig.beat);
    return true;
  }

  /** Every step of the rescue on the snow: the Lead and Tomas, Moxie and what she has, the aircraft's shuttle, the end. */
  private stepRescue(dt: number): void {
    const s = this.state;
    const hd = this.hd;
    const p = hd.point as PointState;
    const tomas = hd.guests[0];
    const lead = p.rescuers.lead;
    const tm = p.rescuers.tomas;
    const leadPlayed = s.control.owner === 'lead';
    const before = { ...s.player.pos };
    if (leadPlayed) {
      // Under the player's hands the Lead walks as on any call-out: on foot, or hauling a loaded sled.
      s.player.mode = lead.carrying !== null ? 'towing' : 'foot';
      this.movePlayer(dt);
      if (this.offLimits(s.player.pos)) s.player.pos = before;
      lead.pos = { ...s.player.pos };
      lead.facing = { ...s.player.facing };
      lead.moving = s.player.moving;
    }
    tm.pos = { ...tomas.pos };
    const events = stepRescuers(p, this.rescueWorld(), dt, { played: leadPlayed ? 'lead' : null, moxie: s.moxie.pos, moxieDigs: this.moxieHelp, digBeat: (v) => this.digBeat(v) });
    if (!leadPlayed) {
      s.player.pos = { ...lead.pos };
      s.player.facing = { ...lead.facing };
      s.player.moving = lead.moving;
      s.player.mode = lead.carrying !== null ? 'towing' : 'foot';
      s.player.ride = null;
      hd.aiLead = lead.status ? `AI Lead · ${lead.status}` : '';
      if (hd.aiLead) this.leadStatus(hd.aiLead);
    } else hd.aiLead = '';
    tomas.pos = { ...tm.pos };
    tomas.facing = { ...tm.facing };
    tomas.speed = tm.moving ? (tm.carrying !== null ? POINT.tow : POINT.walk) : 0;
    tomas.mode = tm.moving ? 'walking' : 'ready';
    // His card says what he is doing, as the Lead's does.
    s.tomas.status = tm.status || 'On the debris, with the rescue sled';
    for (const e of events) this.pointEvent(e);
    this.stepPointMoxie(dt);
    if (hd.cat) this.stepCatCamp(dt);
    else {
      this.stepLift(dt);
      if (p.phase === 'bonus') this.stepBonus(dt);
      if (p.phase === 'wrap-up') this.stepWrapUp(dt);
    }
    const run = hd.current;
    if (run) {
      run.distance += dist(before, s.player.pos);
      const h = elevation(s.player.pos.x, s.player.pos.y);
      run.highest = Math.max(run.highest, h);
      run.lowest = Math.min(run.lowest, h);
      if (this.moxieLast) run.moxieDistance += dist(this.moxieLast, s.moxie.pos);
      this.moxieLast = { ...s.moxie.pos };
    }
  }

  private pointEvent(e: PointEvent): void {
    const s = this.state;
    const p = this.hd.point as PointState;
    const v = p.victims[e.victim];
    const who = (id: 'lead' | 'tomas' | null): string => (id === 'tomas' ? 'Tomas' : 'Lead');
    switch (e.kind) {
      case 'signal': {
        // Moxie hears it from several times as far off as a person does.
        const loud = s.control.owner === 'moxie' ? e.moxie : e.people;
        if (loud > 0) this.emit({ kind: 'point', cue: e.signal, at: e.at, strength: loud });
        if (e.people > 0) p.leadHears = { kind: e.signal, loud: e.people, age: 0 };
        break;
      }
      case 'dig':
        this.emit({ kind: 'point', cue: 'dig', at: e.at, strength: 0.5 });
        break;
      case 'claimed':
        this.log('rescue', `${who(e.by)} to Moxie’s mark.`);
        break;
      case 'out': {
        const state = p.seconds < 300 ? 'cold, awake and talking' : p.seconds < 480 ? 'very cold and drowsy' : 'barely awake';
        this.emit({ kind: 'point', cue: 'out', at: { ...v.hole }, strength: 1 });
        this.emit({ kind: 'found' });
        if (v.car) {
          const n = v.car.people.length;
          this.toast(`${v.name} is open: ${namesOf(v.car.people)} ${n === 1 ? 'is' : 'are'} out`, 'good');
          this.say(who(e.by), `${v.name}: the door’s open! ${namesOf(v.car.people)} ${n === 1 ? 'is' : 'are'} out. ${state[0].toUpperCase()}${state.slice(1)}. Wrapped up by the road for the snowcat.`, 'good');
          this.log('rescue', `${v.name} dug down to ${pointClock(p.seconds)} in: ${namesOf(v.car.people)} out, ${state}. ${peopleOut(p.victims)} of ${peopleIn(p.victims)} people out.`);
          break;
        }
        this.toast(`${v.name} is out of the snow`, 'good');
        this.say(who(e.by), `${v.name} is out! ${state[0].toUpperCase()}${state.slice(1)}. ${p.wells ? 'Wrapped up at the tree for the snowcat.' : 'Into the sled.'}`, 'good');
        this.log('rescue', `${v.name} dug out ${pointClock(p.seconds)} in: ${state}.`);
        break;
      }
      case 'packed':
        this.log('rescue', `${v.name} packed into ${e.by === 'lead' ? 'the Lead’s' : 'Tomas’s'} sled.`);
        break;
      case 'staged':
        this.emit({ kind: 'point', cue: 'staged', at: { ...v.pos }, strength: 1 });
        this.toast(this.catDay ? `${v.name} is at the snowcat` : `${v.name} is at the landing site`, 'good');
        this.log('rescue', `${v.name} at the ${this.catDay ? 'snowcat' : 'landing site'} ${pointClock(p.seconds)} in.`);
        break;
    }
  }

  /**
   * Where Moxie works to while the Lead has the controls: along whatever her nose or her ears have, and with
   * nothing on the air, across the debris from the top of the deposit to its toe. The same trick as a squirrel
   * (see quarryAnchor): told the Lead is standing just so, her heel slot is the place.
   */
  private pointAnchor(): { pos: Vec; facing: Vec; cue: string } | null {
    const p = this.hd.point as PointState;
    const m = this.state.moxie;
    if (m.state !== 'heel') return null;
    const heel = (to: Vec, cue: string): { pos: Vec; facing: Vec; cue: string } => ({ pos: add(to, { x: 44, y: -26 }), facing: { x: 1, y: 0 }, cue });
    // With nobody left to find she digs where digging is going on; once the search is over she stays with it to the end.
    if (p.phase !== 'rescue' || !p.victims.some((v) => v.status === 'buried')) {
      let hole: Victim | null = null;
      for (const v of p.victims) {
        if (v.status !== 'digging' && !(v.status === 'found' && p.phase === 'rescue')) continue;
        if (!hole || dist(m.pos, v.hole) < dist(m.pos, hole.hole)) hole = v;
      }
      return hole ? heel(add(hole.hole, { x: 0, y: -17 }), `Digging for ${hole.name}`) : null;
    }
    const at = pointer(p.sense);
    const v = p.sense.id !== null ? p.victims[p.sense.id] : null;
    if (at.under && v) return heel(v.pos, 'Nose down: someone is under here');
    // Left to herself she works at a steady pace, nose down: a player's Moxie covers the ground faster.
    let way: Vec;
    let cue: string;
    if (at.toward) {
      way = at.toward;
      cue = at.what === 'scent' ? 'On a scent' : `Going to a ${at.what === 'whistle' ? 'whistle' : at.what === 'voice' ? 'voice' : 'radio crackle'}`;
    } else if (p.hints?.length) {
      // Nothing on the air: she works the ground somebody has pointed her at, the nearest of it first.
      const near = p.hints.reduce((best, h) => (dist(m.pos, h.area) < dist(m.pos, best.area) ? h : best));
      const turn = Math.floor(p.seconds / 6) * 2.4 + near.about;
      const spot = add(near.area, { x: Math.cos(turn) * near.radius * 0.55, y: Math.sin(turn) * near.radius * 0.55 });
      way = normalize(sub(spot, m.pos));
      cue = `Working where ${p.victims[near.from].name} pointed`;
    } else {
      const casts = p.site.casts;
      if (dist(m.pos, casts[this.castAt % casts.length]) < 40) this.castAt++;
      way = normalize(sub(casts[this.castAt % casts.length], m.pos));
      cue = p.wells && !p.cars ? 'Casting through the timber' : 'Casting across the debris';
    }
    return heel(add(m.pos, scale(way, POINT.moxie.reach)), cue);
  }

  /** Her paws in a hole that is already marked: she digs beside whoever is there, or makes a start on her own. */
  private stepMoxieHelp(played: boolean, dt: number): void {
    const s = this.state;
    const p = this.hd.point as PointState;
    const m = s.moxie;
    const c = s.control.moxie;
    const pressed = this.digPress;
    this.digPress = false;
    const open = (v: Victim): boolean => v.status === 'found' || v.status === 'digging';
    const near = (v: Victim): boolean => dist(m.pos, v.hole) <= POINT.dig.reach;
    if (p.phase !== 'rescue' && p.phase !== 'wrap-up') {
      this.moxieHelp = null;
      return;
    }
    if (played) {
      const cur = this.moxieHelp !== null ? p.victims[this.moxieHelp] : null;
      if (cur && (!open(cur) || !near(cur) || this.dogStick > 0.25)) this.moxieHelp = null;
      // Standing at a mark is digging it, for her as for the Lead: the press starts it at once, and stood still a
      // moment she starts on her own. A thumb on a phone has nothing to find.
      const at = this.moxieHelp === null && c.speed < 38 && c.jumpHeight === 0 && c.digProgress <= 0 ? p.victims.find((v) => open(v) && near(v)) : undefined;
      this.helpSettle = at && this.dogStick <= 0.25 && c.speed < 6 ? this.helpSettle + dt : 0;
      if (at && (pressed || this.helpSettle >= POINT.moxie.settle)) {
        this.moxieHelp = at.id;
        this.helpSettle = 0;
        if (!this.helpTold) {
          this.helpTold = true;
          this.toast(`Moxie is digging for ${at.name} too · move off to stop`, 'good');
        }
      }
    } else {
      const at = p.victims.find((v) => open(v) && dist(m.pos, v.hole) <= 26 && !m.moving);
      this.moxieHelp = at && (p.phase !== 'rescue' || !p.victims.some((v) => v.status === 'buried')) ? at.id : null;
    }
    const v = this.moxieHelp !== null ? p.victims[this.moxieHelp] : null;
    if (!v) return;
    if (played) c.gait = 'dig';
    m.cue = `Digging for ${v.name}`;
    if (this.digBeat(v)) this.emit({ kind: 'moxie', cue: 'dig' });
  }

  /** With nothing on the air on the snowcat night: where the debris is from her, so the dark does not hide it. */
  private slideWords(): string {
    const p = this.hd.point as PointState;
    const m = this.state.moxie;
    if (pointInPolygon(m.pos, p.site.deposit)) return 'On the debris, nothing yet: work across it';
    const way = sub(p.site.centre, m.pos);
    return `The debris is ${compassWords(way)} of here, ${Math.max(10, Math.round(toMetres(Math.hypot(way.x, way.y)) / 10) * 10)} m`;
  }

  private stepPointMoxie(dt: number): void {
    const s = this.state;
    const hd = this.hd;
    const p = hd.point as PointState;
    const m = s.moxie;
    const c = s.control.moxie;
    const played = s.control.owner === 'moxie';
    const searching = p.phase === 'rescue';
    const before = { ...m.pos };
    // In the bonus round it is a squirrel she closes on, the way she does on her day off.
    const anchor = played ? null : p.phase === 'bonus' ? this.quarryAnchor() : this.pointAnchor();
    this.stepMoxieControl(dt, {
      playerPos: anchor?.pos ?? s.player.pos, playerFacing: anchor?.facing ?? s.player.facing, playerMode: 'foot', catPos: s.cat.pos,
      // Under the player's hands she digs where she is close enough to: the same press as on any search.
      truth: played && searching ? { targets: p.victims.filter((v) => v.status === 'buried').map((v) => ({ id: v.id, scent: v.pos, alertPoint: v.pos })), clues: [] } : null,
      emit: (e) => this.emit(e),
      say: () => {},
      mark: () => {},
      onAlert: (id) => this.moxieFound(id),
      onInterest: () => {},
    });
    // Moxie is never hurt and never falls: the lip of a lethal cliff is as far as she goes.
    if (this.offLimits(m.pos)) m.pos = before;
    if (!played) m.height = 0;
    this.stepMoxieHelp(played, dt);

    const nose = played ? c.gait === 'sniff' || c.gait === 'dig' : true;
    Object.assign(p.sense, searching ? victimScent(p.victims, m.pos, nose, p.storm, this.rescueWorld()) : { scent: 0, id: null, toward: null, distance: null, under: false });
    if (!searching) p.sense.heard = null;
    else for (const e of stepSignals(p.victims, p.sense, p.seconds, dt, p.storm, m.pos, hd.guests[0] ? [s.player.pos, hd.guests[0].pos] : [s.player.pos], !nose)) this.pointEvent(e);
    if (p.leadHears && (p.leadHears.age += dt) > POINT.hear.hold) p.leadHears = null;
    // In the tree wells some of them left something showing: whoever comes near enough to see it has found them.
    if (searching && p.wells) {
      const see = (p.cars ? NIGHT_RUN.see : ROAD_RUN.wells.see) * (0.55 + 0.45 * p.storm.sight);
      for (const v of p.victims) {
        if (v.status !== 'buried' || !v.tell) continue;
        const by = dist(m.pos, v.hole) <= see ? 'moxie' : s.player.mode === 'foot' && dist(s.player.pos, v.hole) <= see ? 'lead' : null;
        if (!by || !markSeen(p, v.id)) continue;
        const n = p.victims.filter((q) => q.foundAt !== null).length;
        this.emit({ kind: 'point', cue: 'found', at: { ...v.hole }, strength: 1 });
        if (by === 'moxie') this.emit({ kind: 'moxie', cue: 'bark' });
        this.toast(`${TELL_WORDS[v.tell]}: ${v.name} is under it. ${n} of ${p.victims.length} marked`, 'good');
        this.log('crew', `${by === 'moxie' ? 'Moxie' : 'The Lead'} saw ${TELL_WORDS[v.tell].toLowerCase()}: ${v.name}, marked.`);
      }
    }
    // Whoever is out of a tree well says where they last saw a friend riding, and points that way.
    if (p.wells) {
      const hints = searching ? friendHints(p.victims) : [];
      const had = p.hints ?? [];
      for (const h of hints) {
        if (had.some((q) => q.from === h.from && q.about === h.about)) continue;
        const from = p.victims[h.from];
        const about = p.victims[h.about];
        const way = sub(h.area, from.hole);
        const where = `${compassWords(way)} of here, ${Math.max(10, Math.round(toMetres(Math.hypot(way.x, way.y)) / 10) * 10)} m or so`;
        if (from.car) {
          this.say(from.car.people[0], `${about.name} was right behind us. It went down ${where}. Look there, Moxie!`, 'info');
          this.log('crew', `${from.car.people[0]} saw ${about.name.toLowerCase()} go down ${where}: the area is marked.`);
          continue;
        }
        this.say(from.name, `I last saw ${about.name} riding ${where}. Look there, Moxie!`, 'info');
        this.log('crew', `${from.name} last saw ${about.name} riding ${where}: the area is marked.`);
      }
      p.hints = hints;
    }
    // The one with the radio can say when she is close: he hears her before she is over him.
    for (const v of p.victims) {
      if (!searching || v.status !== 'buried' || v.signal !== 'radio' || v.heardHer || dist(m.pos, v.pos) > 110) continue;
      v.heardHer = true;
      this.say(v.car ? v.car.people[0] : v.name, v.car ? '…something’s scratching on the roof. Is that a dog? We’re here! We’re in here!' : '…something’s scratching up there. Is that a dog? I’m here! I’m right here!', 'warn');
    }

    if (played) {
      this.moxieDug = 0;
      this.noseOn = null;
      // The bonus round: her nose is on squirrels, and what it has is the hunt's to say (see stepQuarry).
      if (p.phase === 'bonus') return;
      const at = pointer(p.sense);
      c.clue = Math.round(at.strength * 12) / 12;
      const helping = this.moxieHelp !== null ? p.victims[this.moxieHelp] : null;
      const hole = helping ? null : p.victims.find((v) => (v.status === 'found' || v.status === 'digging') && dist(m.pos, v.hole) <= POINT.dig.reach);
      if (helping) c.interaction = `Digging for ${helping.name}: ${Math.round(helping.dig * 100)}% • Move to stop`;
      else if (searching) {
        const left = p.victims.filter((v) => v.status === 'buried').length;
        c.interaction = c.digProgress > 0 ? p.cars ? 'Digging: there is a car under here!' : 'Digging: someone is under here!'
          : p.sense.under ? 'Right under you • Dig: Investigate'
            : hole ? `${hole.name} is marked here • Stay to dig, or Investigate`
              : !left ? `${this.everyone} are found • Help dig, or switch to the Lead`
                : `${at.what || !hd.cat ? senseWords(p.sense, m.facing, p.cars ? CAR_SOUNDS : undefined) : this.slideWords()}${at.toward ? '' : nose ? ' • Head up hears further' : ' • Nose down (Focus) smells further'}`;
      } else if (p.phase === 'wrap-up') {
        c.interaction = hole ? `${hole.name} is still under • Stay to dig, or Investigate`
          : hd.cat ? 'All four are in the snowcat • In you get'
          : p.wells ? `${this.everyone} are out • The snowcat is nearly here`
            : p.calledOff ? 'Search called off • Back to the helicopter' : 'All four are out • Back to the helicopter';
      }
      // In the timber a squirrel that is nearer than anyone under the snow is what her nose is full of.
      const squirrel = (p.wells || hd.cat) && searching && !helping && !p.sense.under && c.digProgress <= 0 ? hd.hunt?.scent : null;
      if (squirrel && squirrel.strength > 0 && squirrel.strength > at.strength * ROAD_RUN.mask) {
        c.clue = Math.round(squirrel.strength * 12) / 12;
        c.interaction = `Squirrel! ${scentWords(squirrel, m.facing)} • ${at.strength > 0 ? 'There is a person under it: stay on the people' : 'Not who you are after: cast on'}`;
        this.noseOn = 'squirrel';
      } else this.noseOn = searching && at.strength > 0 ? 'human' : null;
      return;
    }
    if (!searching) return;
    // On her own she digs where her nose puts her, and that is the find.
    const v = p.sense.under && p.sense.id !== null ? p.victims[p.sense.id] : null;
    if (v && m.state === 'heel') {
      this.moxieDug += dt;
      m.cue = 'Digging: she has someone!';
      if (this.digBeat(v)) this.emit({ kind: 'moxie', cue: 'dig' });
      if (this.moxieDug >= POINT.moxie.dig) {
        this.moxieDug = 0;
        this.emit({ kind: 'moxie', cue: 'alert' });
        this.moxieFound(v.id);
      }
    } else {
      this.moxieDug = 0;
      if (anchor && m.state === 'heel') m.cue = anchor.cue;
    }
  }

  /** Her mark: this is where to dig. She is free again at once; the digging is the Lead's and Tomas's. */
  private moxieFound(id: number): void {
    const s = this.state;
    const p = this.hd.point as PointState;
    if (!markFound(p, id)) return;
    // Nobody goes on pointing at someone who has just been found.
    if (p.hints) p.hints = p.hints.filter((h) => h.about !== id);
    const v = p.victims[id];
    const m = s.moxie;
    m.state = 'heel';
    m.target = null;
    m.barkAge = 0;
    this.moxieBrain.alertId = null;
    this.moxieBrain.alertStand = null;
    const n = p.victims.filter((q) => q.foundAt !== null).length;
    const left = p.victims.length - n;
    this.emit({ kind: 'point', cue: 'found', at: { ...v.hole }, strength: 1 });
    this.emit({ kind: 'moxie', cue: 'bark' });
    this.toast(`${s.control.owner === 'moxie' ? 'Found one!' : 'Moxie has found one!'} ${n} of ${p.victims.length} marked`, 'good');
    this.say('Lead', left ? `Moxie’s marked one! ${p.wells ? 'I’ve' : 'We’ve'} got this one, girl: go and find the ${left === 1 ? 'last one' : `other ${left}`}.` : p.cars ? 'That’s all three cars marked! Good dog, Moxie. Good dog!' : 'That’s the fourth mark! Good dog, Moxie. Good dog!', 'good');
    this.log('search', `Moxie marked a burial ${pointClock(p.seconds)} in: ${n} of ${p.victims.length}.`);
  }

  /** The aircraft takes one at a time: from the landing site to the aid tent in the valley, and back for the next. */
  private stepLift(dt: number): void {
    const hd = this.hd;
    const p = hd.point as PointState;
    const h = hd.heli;
    const lift = p.lift;
    const onPad = h.at === 'slide-lz' && h.phase === 'landed';
    if (lift.phase === 'pad') {
      // Once the search is over nothing leaves alone: the last lift takes everybody.
      const next = onPad && p.phase === 'rescue' ? nextForLift(p) : null;
      if (!next) return;
      lift.phase = 'loading';
      lift.carrying = next.id;
      lift.timer = POINT.load;
      this.emit({ kind: 'heli', cue: 'door', strength: 0.3 });
      return;
    }
    if (lift.phase === 'loading') {
      lift.timer -= dt;
      if (lift.timer > 0 || lift.carrying === null) return;
      const v = p.victims[lift.carrying];
      takeAboard(p, v.id);
      h.seats[SEAT.patient] = 'patient';
      this.emit({ kind: 'point', cue: 'saved', at: { ...h.pos }, strength: 1 });
      this.toast(`${v.name} is aboard · ${p.saved} of ${p.victims.length} saved`, 'good');
      this.log('evac', `${v.name} aboard the aircraft ${pointClock(p.seconds)} in: ${p.saved} of ${p.victims.length}.`);
      const last = p.saved >= p.victims.length;
      if (last && (p.phase !== 'rescue' || p.left < POINT.bonus.least)) {
        // No weather left to speak of: the fourth goes out with everybody.
        lift.phase = 'pad';
        this.allOut();
        return;
      }
      if (p.phase !== 'rescue') {
        lift.phase = 'pad';
        return;
      }
      lift.phase = 'outbound';
      h.dest = 'Valley Pickup';
      // With time in hand the fourth is flown down like the rest, and the three on the snow have what is left.
      if (last) this.startBonus(v);
      else this.say('Kai', `Got ${v.name}. Down to the aid tent and straight back.`, 'good');
      this.emit({ kind: 'point', cue: 'lift', at: { ...h.pos }, strength: 1 });
      this.plan(
        { kind: 'climb', agl: HELI.cruiseAgl * 0.5 },
        { kind: 'fly', path: [add(LANDING_ZONES['valley-lz'].pos, { x: 0, y: -160 })], agl: HELI.cruiseAgl * 0.5, speed: HELI.cruise },
        { kind: 'land', at: 'valley-lz', hold: () => null },
      );
      return;
    }
    if (lift.phase === 'aid') {
      lift.timer -= dt;
      if (lift.timer > 0) return;
      const v = lift.carrying !== null ? p.victims[lift.carrying] : null;
      h.seats[SEAT.patient] = null;
      lift.carrying = null;
      lift.flown++;
      // Hot refuel at the valley: the shuttle is never short.
      h.fuel = FUEL.capacity;
      lift.phase = 'inbound';
      h.dest = 'the slide';
      if (v) this.log('evac', `${v.name} handed to the aid team in the valley.`);
      this.plan(
        { kind: 'climb', agl: HELI.cruiseAgl * 0.5 },
        { kind: 'fly', path: [add(p.site.lz, { x: 0, y: 150 })], agl: HELI.cruiseAgl * 0.5, speed: HELI.cruise },
        { kind: 'land', at: 'slide-lz', hold: () => null },
      );
    }
  }

  /** All four are aboard or flown: the rescue is done, and everyone goes home in the aircraft that is on the pad. */
  private allOut(): void {
    const p = this.hd.point as PointState;
    if (p.phase !== 'rescue') return;
    p.phase = 'wrap-up';
    p.wrapping = 0;
    this.emit({ kind: 'point', cue: 'all-out', at: { ...p.site.lz }, strength: 1 });
    this.emit({ kind: 'freeride', cue: 'clean-line', strength: 0.8 });
    this.toast(`All four saved · ${pointClock(p.left)} to spare`, 'good');
    this.say('Kai', 'That’s all four! Everybody in: Moxie, that means you!', 'good');
    this.say('Lead', 'All four, Moxie. You found every one of them. Come on in!', 'good');
    this.log('rescue', `All four aboard ${pointClock(p.seconds)} in.`);
  }

  /**
   * All four aboard with weather to spare: Kai runs the last of them down and comes back for the party, and until
   * the storm shuts the mountain the timber under the slide is Moxie's. She has earned it.
   */
  private startBonus(last: Victim): void {
    const hd = this.hd;
    const p = hd.point as PointState;
    if (p.phase !== 'rescue') return;
    p.phase = 'bonus';
    p.allOutAt = p.seconds;
    p.wrapping = 0;
    this.moxieHelp = null;
    this.bonusAway = false;
    const squirrels = plantSquirrels(this.scenario.seed, 100 + p.attempt, bonusLine(p.site, wildPointWorld()), this.huntGround(), POINT.bonus.population, 0);
    hd.hunt = {
      lap: 0, bonus: true, seconds: 0, left: p.left, over: false, frenzy: false, squirrels, treed: 0, rocks: [], flags: 0,
      scent: { strength: 0, id: null, toward: null, distance: null, under: false }, chase: null, leadAt: null, called: false,
    };
    const played = this.state.control.owner === 'moxie';
    this.emit({ kind: 'point', cue: 'all-out', at: { ...p.site.lz }, strength: 1 });
    this.emit({ kind: 'freeride', cue: 'clean-line', strength: 0.8 });
    this.toast(`All four saved · ${pointClock(p.left)} to spare · Bonus: squirrels!`, 'good');
    this.say('Kai', `That’s all four! I’ll run ${last.name} down to the aid tent and come back for you three. The weather gives us ${pointClock(p.left)}, no more.`, 'good');
    this.say('Lead', played ? 'All four, Moxie. You found every one of them. Good dog! There are squirrels in that timber below us: go on, go and get them!'
      : 'All four, Moxie. You found every one of them. Good dog! Come on: there are squirrels in that timber below us.', 'good');
    this.log('rescue', `All four aboard ${pointClock(p.seconds)} in.`);
    this.log('tour', `Bonus: ${squirrels.length} squirrels in the timber under the slide, and ${pointClock(p.left)} before the weather shuts the mountain.`);
  }

  /** The bonus round, each step: the squirrels and her nose, and whoever is played coming back to the aircraft early. */
  private stepBonus(dt: number): void {
    const hd = this.hd;
    const s = this.state;
    const p = hd.point as PointState;
    const hunt = hd.hunt;
    if (!hunt) {
      this.endBonus('early');
      return;
    }
    hunt.seconds += dt;
    hunt.left = p.left;
    this.stepQuarry(hunt, dt, true, false);
    const who = s.control.owner === 'moxie' ? s.moxie.pos : s.player.pos;
    const gap = dist(who, p.site.lz);
    if (gap > POINT.bonus.away) this.bonusAway = true;
    const down = hd.heli.at === 'slide-lz' && hd.heli.phase === 'landed' && p.lift.phase === 'pad';
    if (this.bonusAway && down && gap <= POINT.bonus.back) this.endBonus('early');
    // Every one of them up a tree: there is nothing left to chase.
    else if (hunt.squirrels.length > 0 && hunt.squirrels.every((q) => q.mode === 'treed')) this.endBonus('all');
  }

  /** The storm has shut the mountain, or they have had enough: Moxie is called off the squirrels, and everyone goes. */
  private endBonus(why: 'storm' | 'early' | 'all'): void {
    const hd = this.hd;
    const p = hd.point as PointState;
    if (p.phase !== 'bonus') return;
    p.phase = 'wrap-up';
    p.wrapping = 0;
    const hunt = hd.hunt;
    if (hunt) {
      if (!hunt.over) {
        hunt.over = true;
        hunt.called = true;
        hunt.chase = null;
        hunt.treed += callOff(hunt.squirrels, hunt.seconds);
        this.emit({ kind: 'hunt', cue: 'time', at: { ...this.state.moxie.pos } });
      }
      const c = treedCount(hunt.squirrels);
      p.bonus = { treed: c.all, white: c.white, gray: c.gray, brown: c.brown, seconds: hunt.seconds, ended: why };
    } else p.bonus = { treed: 0, white: 0, gray: 0, brown: 0, seconds: 0, ended: why };
    const n = p.bonus.treed;
    const count = `${n} ${n === 1 ? 'squirrel' : 'squirrels'} up trees`;
    if (why === 'storm') {
      this.emit({ kind: 'point', cue: 'time', at: { ...p.site.lz }, strength: 1 });
      this.toast(`The snow is too heavy: time to go · ${count}`, 'warn');
      this.say('Kai', 'That’s the weather. Everybody in, now: I can’t hold here.', 'warn');
      this.say('Lead', n ? `Leave them, Moxie! ${count[0].toUpperCase()}${count.slice(1)}, and all four people home. Come on in, girl!` : 'Leave them, Moxie! All four people home: that’s the day. Come on in, girl!', 'good');
    } else if (why === 'all') {
      this.toast(`Every squirrel on the hill is up a tree · ${n}`, 'good');
      this.say('Lead', `That’s every squirrel in the timber, Moxie: ${n} of them! Come on in, girl. Let’s go home.`, 'good');
    } else {
      this.toast(`Back at the helicopter · ${count}`, 'good');
      this.say('Kai', 'Everybody in. Let’s go while I can still see the valley.', 'info');
    }
    this.log('tour', `Bonus over after ${pointClock(p.bonus.seconds)}: ${count} (${p.bonus.white} white, ${p.bonus.gray} gray, ${p.bonus.brown} brown).`);
  }

  /** The ten minutes are gone and the weather has shut the mountain: whoever is in hand comes out, and nobody else. */
  private callOffSearch(): void {
    const p = this.hd.point as PointState;
    if (p.calledOff || p.phase !== 'rescue') return;
    p.calledOff = true;
    p.phase = 'wrap-up';
    p.wrapping = 0;
    const under = stillUnder(p);
    const digging = under.filter((v) => v.status === 'digging').length;
    this.emit({ kind: 'point', cue: 'time', at: { ...p.site.lz }, strength: 1 });
    this.toast('Time! The storm has shut the mountain: the search is called off', 'warn');
    this.say('Kai', digging ? 'That’s the weather. I’m pulling you out. Finish the one you’re digging and nothing else: I can’t hold here.' : 'That’s the weather, and it’s not coming back. I’m pulling you all out now.', 'warn');
    this.say('Lead', under.length - digging > 0 ? 'Search is off, Moxie. Come in, girl. We can’t reach the rest tonight.' : 'Time, Moxie. Come in, girl.', 'warn');
    this.log('search', `Search called off at ${pointClock(POINT.seconds)}: ${p.saved} flown out, ${inHand(p).length} in hand, ${under.length - digging} not reached.`);
  }

  /** After the last one is aboard, or the call: everyone to the pad, and into the aircraft when it is there. */
  private stepWrapUp(dt: number): void {
    const s = this.state;
    const hd = this.hd;
    const p = hd.point as PointState;
    p.wrapping += dt;
    // A dig that was under way is finished, inside the overtime; after that the hole is left.
    if (p.calledOff && p.wrapping > POINT.overtime) {
      for (const v of p.victims) {
        if (v.status !== 'digging') continue;
        v.status = 'lost';
        v.by = null;
        v.helper = null;
      }
    }
    const pending = p.victims.some((v) => v.status === 'out' || v.status === 'sled' || v.status === 'digging');
    const h = hd.heli;
    if (pending || h.at !== 'slide-lz' || h.phase !== 'landed' || p.lift.phase !== 'pad') return;
    const at = (q: Vec, reach: number): boolean => dist(q, p.site.lz) <= reach;
    const played = s.control.owner;
    // Whoever is not played is at the pad already when they have nothing else to do; whoever is played comes, or is called.
    if (played !== 'lead' && !at(s.player.pos, 110)) return;
    if (!at(hd.guests[0].pos, 110)) return;
    const waited = p.wrapping > (played === 'moxie' ? 14 : 30);
    const there = played === 'moxie' ? dist(s.moxie.pos, h.pos) <= HUNT.padReach + 30 : dist(s.player.pos, h.pos) <= HELI.aircraftReach + 30;
    if (!there && !waited) return;
    this.boardRescue();
  }

  /** Into the aircraft: whoever is at the landing site goes too, and the rescue's verdict is written. */
  private boardRescue(): void {
    const s = this.state;
    const hd = this.hd;
    const p = hd.point as PointState;
    for (const v of p.victims) {
      if (v.status !== 'staged') continue;
      takeAboard(p, v.id);
      this.log('evac', `${v.name} lifted out with the party on the last flight.`);
    }
    p.phase = 'over';
    const result = pointResult(p);
    p.result = result;
    // The squirrels have the timber to themselves again.
    if (hd.hunt?.bonus) hd.hunt = null;
    for (const g of hd.guests) g.mode = 'boarding';
    s.tomas.status = 'Aboard with the sleds';
    s.player.mode = 'foot';
    s.player.ride = null;
    s.player.moveTarget = null;
    this.doorClock = 0;
    if (s.control.owner === 'moxie') this.settleDog();
    hd.stage = 'complete';
    hd.aiLead = '';
    const run = hd.current as HeliRunStats;
    run.seconds = s.clock.shift - this.runStart;
    run.vertical = run.highest - run.lowest;
    run.point = result;
    hd.runs.push(run);
    hd.current = null;
    hd.completion = {
      title: result.allSaved ? `ALL FOUR SAVED — ${pointClock(POINT.seconds - result.seconds)} TO SPARE` : result.saved === 0 ? 'SEARCH CALLED OFF' : `${result.saved} OF ${result.of} SAVED — SEARCH CALLED OFF`,
      run,
    };
    this.emit({ kind: 'tour', cue: 'lodge' });
    this.log('tour', `The rescue: ${result.saved} of ${result.of} flown out, ${result.found} found, ${result.dugOut} dug out${result.calledOff ? '; search called off' : ''}${result.bonus ? `; ${result.bonus.treed} squirrels treed after` : ''}.`);
  }

  // =====================================================================================
  // The valley road run: the sled out, the tree wells, the snowcat, the sled home (rules in road-run.ts)
  // =====================================================================================

  private roadWorld: SnowmobileWorld | null = null;
  private catRoute: { from: Vec; to: Vec } | null = null;
  private roadWarnedAt = -Infinity;

  /** The valley as the sled meets it: its snow, its edges, and whatever stands in the timber. */
  private roadSled(): SnowmobileWorld {
    return this.roadWorld ??= this.course.sledWorld((from, to) => withRegion(this.course.terrain, () => {
      const hit = moveThrough(from, to, 8, false).hit;
      if (!hit) return null;
      const step = sub(to, from);
      if (step.x * hit.normal.x + step.y * hit.normal.y > 0) return null;
      return { normal: hit.normal, kind: hit.kind === 'boulder' ? 'rock' : hit.kind };
    }));
  }

  /** The Lead at the bars and Moxie on the back, stopped on the road `at` along it, facing up it (`way` 1) or home. */
  private seatRoadSled(at: number, way: 1 | -1, place?: { pos: Vec; tangent: Vec }): void {
    const s = this.state;
    const here = place ?? this.course.roadPoint(at);
    const heading = Math.atan2(here.tangent.y * way, here.tangent.x * way);
    const facing = { x: Math.cos(heading), y: Math.sin(heading) };
    const p = s.player;
    p.mode = 'snowmobile';
    p.ride = null;
    p.hike = null;
    p.moveTarget = null;
    p.channel = null;
    p.moving = false;
    p.pos = { ...here.pos };
    p.facing = facing;
    const motion = newSnowmobile(here.pos, heading, 'sport');
    seatSnowmobile(motion, this.roadSled(), here.pos, heading);
    s.snowmobile = { pos: { ...here.pos }, facing: { ...facing }, motion };
    s.moxie.aboard = true;
    s.moxie.pos = { ...here.pos };
    s.moxie.state = 'heel';
    s.moxie.cue = 'On the back of the sled';
    if (this.hd.road) this.hd.road.down = 0;
  }

  /** The resort's new sled keeps its own tuning whatever the settings say the patrol sleds are. */
  override setSnowmobilePreset(preset: SnowmobileMode): void {
    if (this.roadDay) return;
    super.setSnowmobilePreset(preset);
  }

  override recoverSnowmobile(): Result {
    if (this.roadDay) return no('It rights itself: hold on');
    return super.recoverSnowmobile();
  }

  /** The ground the rescue is on, as its rules ask about it. */
  private rescueWorld(): PointWorld {
    return this.nightDay ? riverPointWorld() : wildPointWorld();
  }

  /** Ground nobody on foot goes onto: the lip of a lethal cliff on the Wild Mountain, the river beside the River Road. */
  private offLimits(p: Vec): boolean {
    return this.nightDay ? inRiver(p.x, p.y) || !riverWalkable(p) : !!lethalCliffAt(p);
  }

  /** "All four" in the tree wells; "All three cars" on the River Road. */
  private get everyone(): string {
    return this.nightDay ? 'All three cars' : 'All four';
  }

  /** Where the rescue is, as the radio calls it. */
  private get scene(): string {
    return this.nightDay ? 'the slide' : 'the Valley Pickup';
  }

  private startScene(id: RoadSceneId): void {
    const road = this.hd.road as RoadState;
    road.scene = newScene(id);
    if (this.nightDay) Object.assign(road.scene, { title: NIGHT_SCENES[id].title, lines: [...NIGHT_SCENES[id].lines] });
    this.sledInput = null;
  }

  checkSkipScene(): string | null {
    return this.hd.road?.scene || this.hd.cat?.scene ? null : 'Nothing to skip';
  }

  /** On with it: the scene that is playing ends where it was going to end. */
  skipScene(): Result {
    const scene = this.hd.road?.scene ?? this.hd.cat?.scene;
    if (!scene) return no('Nothing to skip');
    scene.t = scene.of;
    return OK;
  }

  private endScene(): void {
    const hd = this.hd;
    const road = hd.road as RoadState;
    const id = road.scene?.id;
    road.scene = null;
    if (id === 'depart') {
      const p = hd.point as PointState;
      this.emit({ kind: 'point', cue: 'minute', at: { ...this.state.player.pos }, strength: 1 });
      this.toast(`Full throttle! ${pointClock(p.left)} until the snowcat is there`, 'info');
      if (this.nightDay) {
        this.say('Ines', 'Clock’s running. Mountain on your right, river on your left, and nothing between you and it. The old trestle and the spur tunnel cut the hairpins, if you dare.', 'info');
        this.log('crew', 'The Lead and Moxie away up the River Road on the high-speed sled, headlight on.');
      } else {
        this.say('Ines', 'Clock’s running. Mind the creek: the road jumps it more than once.', 'info');
        this.log('crew', 'The Lead and Moxie away down the valley road on the high-speed sled.');
      }
    } else if (id === 'arrive') this.arriveAtWells();
    else if (id === 'snowcat') this.loadSnowcat();
    else if (id === 'home') this.finishRoad();
  }

  private roadSledEvent(event: SnowmobileEvent): void {
    const s = this.state;
    const road = this.hd.road as RoadState;
    if (event.kind === 'blocked') {
      if (road.scene || s.clock.shift < this.roadWarnedAt) return;
      this.toast(event.reason, 'warn');
      this.roadWarnedAt = s.clock.shift + 3;
      return;
    }
    const kind = event.kind;
    if (kind === 'launch') {
      road.flights++;
      return;
    }
    if (kind === 'rock') return;
    if (kind === 'impact' && event.crash && !road.scene) this.toast(`Hit a ${event.what === 'terrain' ? 'bank' : event.what}! Hold on…`, 'warn');
    this.emit({ kind: 'snowmobile', cue: kind === 'bog' && event.deep ? 'deep-stuck' : kind, at: event.at, strength: event.strength });
  }

  /** The sled, each step of a drive: under the player's hands, or the road's own driver's while a scene plays. */
  private stepRoad(dt: number): void {
    const s = this.state;
    const hd = this.hd;
    const road = hd.road as RoadState;
    const way: 1 | -1 = hd.stage === 'road-out' ? 1 : -1;
    const sled = s.snowmobile;
    const p = s.player;
    const motion = sled.motion ??= newSnowmobile(p.pos, Math.atan2(sled.facing.y, sled.facing.x), 'sport');
    motion.mode = 'sport';
    const scene = road.scene;
    let input: SnowmobileInput;
    if (scene) {
      scene.t += dt;
      const stopping = scene.id === 'arrive' || scene.id === 'home';
      const pilot = this.course.pilot(p.pos, motion.heading, motion.speed, way, stopping ? 0.3 : 0.62);
      // Pulling in: no faster than the road that is left can stop, and stopped before the end of it.
      const left = Math.max(0, (way === 1 ? road.of - road.s : road.s) - ROAD_RUN.stop);
      const most = Math.sqrt(2 * ROAD_RUN.slowing * left);
      input = !stopping ? pilot
        : left <= 0 || scene.t > scene.of - 2 || motion.speed > most ? { throttle: 0, brake: 1, steer: pilot.steer }
          : { ...pilot, throttle: motion.speed < most * 0.7 ? pilot.throttle : 0 };
    } else if (road.thrown || road.chase) {
      // Nobody drives off without her. The brake only while it is still rolling: held at a standstill it is reverse.
      input = { throttle: 0, brake: motion.forward > 8 ? 1 : 0, steer: 0 };
    } else if (this.leadAcceptsInput() && !s.paused) {
      input = this.sledInput ?? sledAssist(p.pos, sled.facing, motion.speed, this.input, null, false);
    } else input = { throttle: 0, brake: 0.4, steer: 0 };
    if (road.fell) {
      // Through the trestle: nothing to drive until it is stood at the end of the planks again. The clock does not wait.
      road.fell.t += dt;
      road.speed = road.throttle = road.over = road.accel = 0;
      road.airborne = false;
      if (way === 1) road.out += dt;
      else road.back += dt;
      if (road.fell.t >= (this.course.fall ?? 2)) {
        const mouth = this.course.cutMouth?.(road.fell.cut, way);
        road.fell = null;
        this.seatRoadSled(road.s, way, mouth);
        road.s = this.course.wayAt(this.state.player.pos.x, this.state.player.pos.y).s;
        this.emit({ kind: 'snowmobile', cue: 'recovered', at: { ...this.state.player.pos }, strength: 0.6 });
        this.toast('Hauled out. Back at the end of the trestle', 'info');
      }
      return;
    }
    const was = motion.status;
    // Down, or wedged in the timber going nowhere: the sled is stood back on the road, and the time is what it costs.
    const here = this.course.wayAt(motion.x, motion.y);
    const stuck = motion.status === 'crashed' || motion.status === 'tipped' || motion.status === 'bogged'
      || (here.d > (here.on === 'cut' ? this.course.cutSoft(here.cut) * here.wide : this.course.timber) && motion.speed < 24 && !scene);
    if (stuck) {
      road.down += dt;
      if (road.down >= ROAD_RUN.reset || scene) this.resetRoadSled(way);
    } else road.down = 0;
    road.throttle = input.throttle;
    const { events, moved } = stepSnowmobile(motion, input, this.roadSled(), dt);
    sled.pos = p.pos = { x: motion.x, y: motion.y };
    sled.facing = p.facing = { x: Math.cos(motion.heading), y: Math.sin(motion.heading) };
    p.moving = moved > 0.01;
    // A hard crash throws her off the back.
    const down = motion.status === 'crashed' || motion.status === 'tipped';
    if (down && was !== 'crashed' && was !== 'tipped' && !scene && !road.thrown && !road.chase && road.speed >= ROAD_RUN.toss.speed) this.tossMoxie(motion.heading);
    if (road.chase) this.stepSquirrelBreak(dt);
    else this.stepThrown(dt, scene !== null);
    this.stepRoadSquirrels(dt, way, motion.heading);
    for (const e of events) this.roadSledEvent(e);
    const fix = this.course.wayAt(motion.x, motion.y);
    road.s = fix.s;
    // Planks gone under the runners: only a sled in the air crosses a hole in the trestle.
    if (!scene && fix.on === 'cut' && motion.status !== 'airborne' && motion.clearance < 2 && this.course.gapAt?.(motion.x, motion.y)) {
      road.fell = { t: 0, cut: fix.cut, at: { x: motion.x, y: motion.y } };
      road.plunges++;
      road.resets++;
      this.emit({ kind: 'snowmobile', cue: 'plunge', at: { x: motion.x, y: motion.y }, strength: Math.min(1, 0.5 + motion.speed / 300) });
      this.toast('Through the trestle! The planks are gone on that side', 'warn');
      this.say('Lead', road.plunges === 1 ? 'Planks! Hold on, Moxie!' : 'The gap again. Other side of the deck, other side!', 'warn');
      this.log('crew', `The sled went through a gap in the old trestle (${road.plunges}).`);
      return;
    }
    if (dt > 0) road.accel += ((motion.speed - road.speed) / dt - road.accel) * Math.min(1, dt * 6);
    road.speed = motion.speed;
    road.over = motion.overboost;
    road.airborne = motion.status === 'airborne';
    road.topSpeed = Math.max(road.topSpeed, motion.speed);
    if (scene) {
      if (scene.t >= scene.of) this.endScene();
      return;
    }
    if (way === 1) road.out += dt;
    else road.back += dt;
    if (way === 1 && road.s >= road.of - ROAD_RUN.arrive) this.startScene('arrive');
    else if (way === -1 && road.s <= ROAD_RUN.arrive) this.startScene('home');
  }

  /** Thrown off the back in a crash: she lands clear of the sled, in the snow beside the way it was going. */
  private tossMoxie(heading: number): void {
    const s = this.state;
    const road = this.hd.road as RoadState;
    const T = ROAD_RUN.toss;
    const side = road.falls % 2 ? -1 : 1;
    const from = { ...s.player.pos };
    const to = { x: from.x + Math.cos(heading) * T.far * 0.8 - Math.sin(heading) * T.far * 0.6 * side, y: from.y + Math.sin(heading) * T.far * 0.8 + Math.cos(heading) * T.far * 0.6 * side };
    road.falls++;
    road.tossed++;
    road.thrown = { t: 0, from, to };
    this.emit({ kind: 'moxie', cue: 'bark' });
    const last = road.falls >= T.falls;
    this.toast(last ? `Moxie was thrown off again: ${road.falls} times. She has had enough of the sled` : `Moxie was thrown off! Fall ${road.falls} of ${T.falls}: at ${T.falls} she is off after squirrels`, 'warn');
    this.say('Lead', last ? 'Moxie? Come on, girl… No. She’s not having it. Squirrels, then.' : road.falls === 1 ? 'Moxie! Sorry, girl. Up you get.' : 'Again! I’m sorry, Moxie. Easy now, up you get.', 'warn');
    this.log('crew', `Moxie thrown off the sled in a crash (${road.falls} of ${T.falls}).`);
  }

  /**
   * Moxie and the sled, each step of a drive: on the back of it, or thrown clear and on her way back. She flies,
   * lands, shakes it off, barks at whoever was driving and runs back to hop on once the sled is stood up. After the
   * last fall she stays where she is.
   */
  private stepThrown(dt: number, scene: boolean): void {
    const s = this.state;
    const road = this.hd.road as RoadState;
    const m = s.moxie;
    const th = road.thrown;
    if (!th || scene) {
      if (th) road.thrown = null;
      m.aboard = true;
      m.pos = { ...s.player.pos };
      m.height = undefined;
      return;
    }
    const T = ROAD_RUN.toss;
    const before = th.t;
    th.t += dt;
    const fly = 0.75;
    m.aboard = false;
    if (th.t < fly) {
      const k = th.t / fly;
      m.pos = { x: th.from.x + (th.to.x - th.from.x) * k, y: th.from.y + (th.to.y - th.from.y) * k };
      m.height = 16 * 4 * k * (1 - k) + 8 * (1 - k);
      m.moving = true;
    } else {
      m.height = undefined;
      // Sat in the snow telling the driver what she thinks, then back to the sled at a run.
      const back = Math.max(0, Math.min(1, (th.t - (T.off - 1)) / 0.85));
      const sled = s.player.pos;
      m.pos = { x: th.to.x + (sled.x - th.to.x) * back, y: th.to.y + (sled.y - th.to.y) * back };
      m.moving = back > 0 && back < 1;
      const d = Math.hypot(sled.x - m.pos.x, sled.y - m.pos.y) || 1;
      m.facing = { x: (sled.x - m.pos.x) / d, y: (sled.y - m.pos.y) / d };
      if (before < 1.3 && th.t >= 1.3) {
        this.emit({ kind: 'moxie', cue: 'bark' });
        // The last straw: she is not coming back until she has had her squirrels.
        if (road.falls >= T.falls) {
          this.startSquirrelBreak();
          return;
        }
      }
    }
    const up = s.snowmobile.motion?.status === 'riding';
    if (th.t >= T.off && up) {
      road.thrown = null;
      m.aboard = true;
      m.pos = { ...s.player.pos };
      m.moving = false;
      this.emit({ kind: 'vehicle', what: 'mount' });
      this.toast('Moxie is back on. Go easy', 'info');
    }
  }

  /**
   * Thrown off for the last time, she will not ride until she has put squirrels up trees: the player is Moxie, in the
   * timber beside the road, and the sled waits. The snowcat's clock does not.
   */
  private startSquirrelBreak(): void {
    const s = this.state;
    const road = this.hd.road as RoadState;
    const m = s.moxie;
    const at = road.thrown?.to ?? m.pos;
    road.thrown = null;
    road.chase = { treed: 0, need: ROAD_RUN.toss.chase, t: 0 };
    road.breaks++;
    m.aboard = false;
    m.pos = { ...at };
    m.height = undefined;
    m.moving = false;
    m.state = 'heel';
    m.cue = 'After squirrels';
    const hunt = this.roadHunt();
    hunt.chase = null;
    // Whatever the sled put up a tree near here comes down: there has to be something to chase.
    // (and one on its way up one is not hers to count.)
    for (const q of hunt.squirrels) {
      if (dist(q.pos, m.pos) > 1100) continue;
      if (q.mode !== 'forage' && q.mode !== 'tunnel') comeDown(q);
      // None of them starts with its back against a trunk or under her feet: each has to be run down.
      const from = sub(q.pos, m.pos);
      const gap = length(from);
      if (gap < 150) q.pos = add(m.pos, scale(gap > 1 ? normalize(from) : { x: 1, y: 0 }, 150));
    }
    this.settleDog();
    this.startAs('moxie');
    this.moxieLast = { ...m.pos };
    this.toast(`Moxie will not ride. Tree ${road.chase.need} squirrels and she will get back on`, 'warn');
    this.log('crew', `Moxie off the sled after ${ROAD_RUN.toss.falls} falls: a squirrel break (${road.breaks}).`);
  }

  /** The break, each step: Moxie under the player's hands, the squirrels minding her and not the sled. */
  private stepSquirrelBreak(dt: number): void {
    const s = this.state;
    const road = this.hd.road as RoadState;
    const chase = road.chase;
    if (!chase) return;
    chase.t += dt;
    s.moxie.aboard = false;
    this.stepMoxie(dt);
    const hunt = this.roadHunt();
    hunt.seconds += dt;
    this.stepQuarry(hunt, dt, true, false);
  }

  /** One of hers is up a tree. Three, and she is ready to ride. */
  private breakTreed(kind: Squirrel['kind']): void {
    const s = this.state;
    const road = this.hd.road as RoadState;
    const chase = road.chase;
    if (!chase) return;
    chase.treed++;
    s.moxie.barkAge = 0;
    this.emit({ kind: 'moxie', cue: 'bark' });
    if (chase.treed < chase.need) {
      this.toast(`Treed a ${SQUIRRELS[kind].name.toLowerCase()} · ${chase.treed} of ${chase.need}`, 'good');
      return;
    }
    // Back to the sled at a run, and on.
    const cost = chase.t;
    road.chase = null;
    road.falls = 0;
    this.roadHunt().chase = null;
    this.startAs('lead');
    road.thrown = { t: ROAD_RUN.toss.off - 1, from: { ...s.moxie.pos }, to: { ...s.moxie.pos } };
    s.moxie.cue = 'Back to the sled';
    this.toast(`${chase.need} squirrels treed: Moxie will ride again · ${pointClock(cost)} lost`, 'good');
    this.say('Lead', 'Happy now? Good girl. Up you get: we have people to find.', 'good');
    this.log('crew', `Moxie treed ${chase.need} squirrels in ${pointClock(cost)} and got back on the sled.`);
  }

  /** The squirrels along the road, planted once and kept for the way home. */
  private roadHunt(): HuntState {
    const hd = this.hd;
    if (hd.hunt?.road) return hd.hunt;
    if (!this.roadCritters) {
      this.roadCritters = plantSquirrels(this.scenario.seed, 300, this.course.roadLine(60), this.valleyHuntGround(), ROAD_RUN.critters.population, 0);
      for (const q of this.roadCritters) this.critterAlong.set(q.id, this.course.wayAt(q.home.x, q.home.y).s);
    }
    hd.hunt = {
      lap: 0, bonus: true, seconds: 0, left: hd.point?.left ?? 0, over: false, frenzy: false, squirrels: this.roadCritters, treed: 0, rocks: [], flags: 0,
      scent: { strength: 0, id: null, toward: null, distance: null, under: false }, chase: null, leadAt: null, called: false, road: true,
    };
    return hd.hunt;
  }

  /**
   * The squirrels and the sled. They go about their business in the timber; one that the sled is bearing down on
   * bolts for a tree on its own side of the road and goes up it; every so often one is sat out on the road ahead,
   * and darts off as the sled comes; and once the sled is well gone they come down again. During Moxie's break
   * they mind her and not the sled (see stepSquirrelBreak).
   */
  private stepRoadSquirrels(dt: number, way: 1 | -1, heading: number): void {
    const s = this.state;
    const road = this.hd.road as RoadState;
    if (road.chase) return;
    const hunt = this.roadHunt();
    const C = ROAD_RUN.critters;
    const world = this.valleyHuntGround();
    const sled = s.player.pos;
    hunt.seconds += dt;
    for (const e of stepSquirrels(hunt.squirrels, null, world, dt, hunt.seconds, [sled])) {
      if (e.kind !== 'treed') this.emit({ kind: 'hunt', cue: e.kind, at: e.at });
    }
    const dir = { x: Math.cos(heading), y: Math.sin(heading) };
    const speed = road.speed;
    const reach = C.reach + speed * C.perSpeed;
    for (const q of hunt.squirrels) {
      const rel = sub(q.pos, sled);
      const far = Math.abs(rel.x) + Math.abs(rel.y);
      if (q.mode === 'treed') {
        if (far > C.down * 1.4 && dist(q.pos, sled) > C.down) comeDown(q);
        continue;
      }
      if (speed < 30 || far > reach + C.side || (q.mode !== 'forage' && q.mode !== 'alert' && q.mode !== 'flee')) continue;
      const along = rel.x * dir.x + rel.y * dir.y;
      const lat = rel.y * dir.x - rel.x * dir.y;
      if (along < -40 || along > reach || Math.abs(lat) > C.side) continue;
      // Off to its own side of the road: away from the way the sled is going, toward the tree it lives by.
      const home = sub(q.home, q.pos);
      const side = length(home) > 25 ? normalize(home) : scale({ x: -dir.y, y: dir.x }, lat === 0 ? (q.id % 2 ? 1 : -1) : Math.sign(lat));
      sendUpTree(q, sub(q.pos, scale(side, 60)), world);
      this.emit({ kind: 'hunt', cue: 'bolt', at: { ...q.pos } });
    }
    // One out on the road ahead, now and then.
    if (road.scene || speed < C.dart.least) return;
    this.dartIn -= dt;
    if (this.dartIn > 0) return;
    const rng = stream(this.scenario.seed, `road-dart-${this.darts++}`);
    this.dartIn = rng.range(C.dart.every[0], C.dart.every[1]);
    const from = road.s + way * C.dart.ahead[0];
    const to = road.s + way * C.dart.ahead[1];
    const lo = Math.min(from, to);
    const hi = Math.max(from, to);
    const q = hunt.squirrels.find((c) => {
      const at = this.critterAlong.get(c.id) ?? -1;
      return c.mode === 'forage' && at >= lo && at <= hi && at > 200 && at < road.of - 200;
    });
    if (!q) return;
    const spot = this.course.roadPoint(this.critterAlong.get(q.id) as number);
    const off = rng.range(-0.55, 0.55) * this.course.packed;
    q.pos = { x: spot.pos.x - spot.tangent.y * off, y: spot.pos.y + spot.tangent.x * off };
    q.goal = null;
    q.height = 0;
    q.t = 0;
    q.left = 30;
    q.moving = false;
  }

  private resetRoadSled(way: 1 | -1): void {
    const road = this.hd.road as RoadState;
    // Back on whichever it left: the road, or the short cut it was on.
    const fix = this.course.wayAt(this.state.player.pos.x, this.state.player.pos.y);
    this.seatRoadSled(fix.s, way, fix);
    road.resets++;
    this.emit({ kind: 'snowmobile', cue: 'recovered', at: { ...this.state.player.pos }, strength: 0.6 });
    if (!road.scene) this.toast('Back on the road', 'info');
  }

  /** Ten minutes from the sled leaving the resort to the snowcat pulling in, and the snow that falls through them. */
  private stepRoadClock(dt: number): void {
    const hd = this.hd;
    const road = hd.road as RoadState;
    const p = hd.point as PointState;
    if (road.scene || road.cat || p.phase === 'over') return;
    if (road.leg !== 'out' && road.leg !== 'rescue') return;
    const before = p.left;
    p.seconds += dt;
    p.left = Math.max(0, ROAD_RUN.seconds - p.seconds);
    p.storm = this.nightDay ? nightWeather(p.seconds) : roadWeather(p.seconds);
    if (hd.hunt) hd.hunt.left = p.left;
    for (const mark of [300, 120, 60] as const) {
      if (before <= mark || p.left > mark) continue;
      const under = p.victims.filter((v) => v.status === 'buried').length;
      this.emit({ kind: 'point', cue: 'minute', at: { ...this.state.player.pos }, strength: 1 });
      this.toast(`${pointClock(mark)} until the snowcat`, 'warn');
      this.say('Tomas', road.leg === 'out' ? `Snowcat. ${pointClock(mark)} out, and you are not there yet. Go!`
        : mark === 300 ? `Snowcat. Halfway ${this.nightDay ? 'up the gorge' : 'down the valley'}: five minutes. ${under ? `${under} still to find?` : 'Good work.'}`
          : mark === 120 ? (this.nightDay ? 'Snowcat. Two minutes out. I can see your headlight.' : 'Snowcat. Two minutes out. I can see the Wild Mountain.') : 'Snowcat. One minute. Have them ready for me.', 'warn');
    }
    if (p.left <= 0 && road.leg === 'rescue') this.snowcatArrives('time');
  }

  /** The end of the road: the sled is left at the landing site, and it is Moxie's rescue from here. */
  private arriveAtWells(): void {
    const s = this.state;
    const hd = this.hd;
    const road = hd.road as RoadState;
    const p = hd.point as PointState;
    if (!this.nightDay) {
      hd.region = 'wild';
      enterRegion(WILD_TERRAIN);
    }
    hd.stage = 'descent';
    hd.drops++;
    hd.order = 'follow';
    hd.decision = null;
    road.leg = 'rescue';
    road.scene = null;
    road.speed = 0;
    road.airborne = false;
    s.snowmobile = { pos: { ...road.parked }, facing: this.nightDay ? normalize(sub(riverSpot(RIVER_LENGTH, 0), road.parked)) : { x: 0, y: -1 } };
    s.player.mode = 'foot';
    s.player.ride = null;
    s.player.hike = null;
    s.player.moving = false;
    const ahead = RIVER_LENGTH - RIVER_ROAD.slide.from;
    s.player.pos = this.nightDay ? riverSpot(ahead - 20, -40) : nearestClear(add(road.parked, { x: -24, y: 8 }));
    s.player.facing = this.nightDay ? normalize(sub(p.site.centre, s.player.pos)) : { x: 0, y: -1 };
    s.moxie.aboard = false;
    s.moxie.pos = this.nightDay ? riverSpot(ahead, -62) : nearestClear(add(s.player.pos, { x: -20, y: -16 }));
    s.moxie.state = 'heel';
    s.moxie.cue = 'Off the sled, nose up';
    p.phase = 'rescue';
    p.inSight = true;
    p.rescuers.lead.pos = { ...s.player.pos };
    const h = elevation(s.player.pos.x, s.player.pos.y);
    hd.current = {
      drop: hd.drops, route: 'timber-ghost', name: this.nightDay ? 'Three cars · the River Road' : 'Tree wells · the Valley Pickup', vertical: 0, distance: 0, seconds: 0, topSpeed: 0, regroups: 0, regroupsMissed: 0,
      guestsStarted: 0, guestsDown: 0, incidents: 0, moxieDistance: 0, highest: h, lowest: h,
    };
    this.runStart = s.clock.shift;
    this.moxieLast = { ...s.moxie.pos };
    this.moxieDug = 0;
    this.castAt = 0;
    this.moxieHelp = null;
    this.plantWellSquirrels(0);
    this.startAs('moxie');
    const radio = p.victims.find((v) => v.signal === 'radio');
    this.emit({ kind: 'vehicle', what: 'dismount' });
    if (this.nightDay) {
      if (radio) this.say('Ines', `Base. The phone in ${CARS[radio.car?.kind ?? 0].short} is still ringing through: they can hear your engine. All three went off the road and down toward the river, and not together.`, 'info');
      this.say('Lead', `Torch on. Find them, Moxie! Never mind the squirrels, and stay out of that river. ${pointClock(p.left)} until the snowcat.`, 'info');
    } else {
      if (radio) this.say('Ines', `Base. ${radio.name} is still on the radio: he can hear your engine. He says they all went into the trees, not far from the landing site, and not together.`, 'info');
      this.say('Lead', `Find them, Moxie! Never mind the squirrels. ${pointClock(p.left)} until the snowcat.`, 'info');
    }
    this.toast(`Moxie takes point · ${pointClock(road.out)} on the road`, 'info');
    this.log('tour', `At ${this.scene} ${pointClock(p.seconds)} after leaving the resort: ${road.flights} ${road.flights === 1 ? 'jump' : 'jumps'}, ${road.resets} ${road.resets === 1 ? 'spill' : 'spills'}. ${this.nightDay ? `Three cars to find, ${peopleIn(p.victims)} people in them` : 'Four to find'}.`);
    if (p.left <= 0) this.snowcatArrives('time');
  }

  /** Squirrels in the timber the four went into: in the way while anyone is under the snow, and Moxie's after. */
  private plantWellSquirrels(lap: number): void {
    const hd = this.hd;
    const p = hd.point as PointState;
    const squirrels = plantSquirrels(this.scenario.seed, 200 + lap * 10 + p.attempt, this.nightDay ? carsLine() : wellsLine(p), this.huntGround(), this.nightDay ? NIGHT_RUN.squirrels : ROAD_RUN.squirrels, 0);
    hd.hunt = {
      lap, bonus: true, seconds: 0, left: p.left, over: false, frenzy: false, squirrels, treed: 0, rocks: [], flags: 0,
      scent: { strength: 0, id: null, toward: null, distance: null, under: false }, chase: null, leadAt: null, called: false,
    };
  }

  /** The rescue in the timber, each step: the Lead alone with a shovel, Moxie and both things on the air, the squirrels. */
  private stepWells(dt: number): void {
    const s = this.state;
    const hd = this.hd;
    const road = hd.road as RoadState;
    const p = hd.point as PointState;
    if (road.scene) {
      this.stepCatScene(dt);
      return;
    }
    const lead = p.rescuers.lead;
    const leadPlayed = s.control.owner === 'lead';
    const before = { ...s.player.pos };
    if (leadPlayed) {
      s.player.mode = 'foot';
      this.movePlayer(dt);
      if (this.offLimits(s.player.pos)) s.player.pos = before;
      lead.pos = { ...s.player.pos };
      lead.facing = { ...s.player.facing };
      lead.moving = s.player.moving;
    }
    const events = stepRescuers(p, this.rescueWorld(), dt, { played: leadPlayed ? 'lead' : null, moxie: s.moxie.pos, moxieDigs: this.moxieHelp, digBeat: (v) => this.digBeat(v) });
    if (!leadPlayed) {
      s.player.pos = { ...lead.pos };
      s.player.facing = { ...lead.facing };
      s.player.moving = lead.moving;
      s.player.mode = 'foot';
      s.player.ride = null;
      hd.aiLead = lead.status ? `AI Lead · ${lead.status}` : '';
      if (hd.aiLead) this.leadStatus(hd.aiLead);
    } else hd.aiLead = '';
    for (const e of events) this.pointEvent(e);
    const hunt = hd.hunt;
    if (hunt) {
      hunt.seconds += dt;
      hunt.left = p.left;
      this.stepQuarry(hunt, dt, true, false);
    }
    this.stepPointMoxie(dt);
    if (p.phase === 'rescue' && p.victims.every((v) => v.status === 'staged' || v.status === 'saved')) this.wellsAllOut();
    else if (p.phase === 'bonus' && hunt && hunt.squirrels.length > 0 && hunt.squirrels.every((q) => q.mode === 'treed')) this.snowcatArrives('all');
    const run = hd.current;
    if (run) {
      run.distance += dist(before, s.player.pos);
      const h = elevation(s.player.pos.x, s.player.pos.y);
      run.highest = Math.max(run.highest, h);
      run.lowest = Math.min(run.lowest, h);
      if (this.moxieLast) run.moxieDistance += dist(this.moxieLast, s.moxie.pos);
      this.moxieLast = { ...s.moxie.pos };
    }
  }

  /** The fourth is out of the snow with the snowcat still on the road: what is left of the ten minutes is Moxie's. */
  private wellsAllOut(): void {
    const hd = this.hd;
    const p = hd.point as PointState;
    const road = hd.road as RoadState;
    if (p.phase !== 'rescue') return;
    p.allOutAt = p.seconds;
    p.wrapping = 0;
    this.moxieHelp = null;
    this.emit({ kind: 'point', cue: 'all-out', at: { ...p.site.lz }, strength: 1 });
    this.emit({ kind: 'freeride', cue: 'clean-line', strength: 0.8 });
    this.log('rescue', `${this.everyone} dug out, ${this.nightDay ? `${peopleOut(p.victims)} people` : 'all'} out of the snow ${pointClock(p.seconds)} after leaving the resort${road.distracted ? `, ${road.distracted} ${road.distracted === 1 ? 'squirrel' : 'squirrels'} on the way` : ''}.`);
    if (p.left < ROAD_RUN.bonusLeast) {
      p.phase = 'wrap-up';
      this.toast(`${this.everyone} out · the snowcat is nearly here`, 'good');
      this.say('Lead', `${this.everyone}, Moxie! Good dog. Here comes Tomas.`, 'good');
      return;
    }
    p.phase = 'bonus';
    this.plantWellSquirrels(1);
    const played = this.state.control.owner === 'moxie';
    this.toast(`${this.everyone} out · ${pointClock(p.left)} until the snowcat · Bonus: squirrels!`, 'good');
    this.say('Tomas', `Snowcat. ${this.everyone} out? Then keep them warm: I’m ${pointClock(p.left)} away.`, 'good');
    this.say('Lead', played ? `${this.everyone}, Moxie. You found every one of them. Good dog! Now you can have the squirrels: go on!` : `${this.everyone}, Moxie. Good dog! Now you can have the squirrels.`, 'good');
    this.log('tour', `Bonus: ${hd.hunt?.squirrels.length ?? 0} squirrels in the timber, and ${pointClock(p.left)} before the snowcat is in.`);
  }

  /** Ten minutes, or nothing left to chase: the snowcat comes up to the landing site. */
  private snowcatArrives(why: 'time' | 'all'): void {
    const hd = this.hd;
    const p = hd.point as PointState;
    const road = hd.road as RoadState;
    if (road.cat) return;
    const hunt = hd.hunt;
    if (p.phase === 'bonus') {
      if (hunt && !hunt.over) hunt.treed += callOff(hunt.squirrels, hunt.seconds);
      const c = hunt ? treedCount(hunt.squirrels) : { all: 0, white: 0, gray: 0, brown: 0 };
      p.bonus = { treed: c.all, white: c.white, gray: c.gray, brown: c.brown, seconds: hunt?.seconds ?? 0, ended: why === 'all' ? 'all' : 'storm' };
      this.log('tour', `Bonus over after ${pointClock(p.bonus.seconds)}: ${c.all} ${c.all === 1 ? 'squirrel' : 'squirrels'} up trees (${c.white} white, ${c.gray} gray, ${c.brown} brown).`);
    } else if (p.phase === 'rescue') p.calledOff = true;
    if (hunt) {
      hunt.over = true;
      hunt.called = true;
      hunt.chase = null;
    }
    p.phase = 'wrap-up';
    p.wrapping = 0;
    this.moxieHelp = null;
    this.catRoute = this.nightDay ? nightCatPath() : catPath(p.site.lz, WILD_TERRAIN.playBounds.maxY - 30);
    road.cat = catAt(this.catRoute, 0);
    this.state.cat.pos = { ...road.cat.pos };
    this.state.cat.facing = { ...road.cat.facing };
    this.state.cat.state = 'waiting';
    // Called in: the Lead and Moxie are at the landing site to see it pull up.
    const s = this.state;
    const meet = this.catRoute.to;
    // Below where it stops, looking up at it: it comes past them and pulls up ahead.
    const by = RIVER_LENGTH - RIVER_ROAD.slide.from;
    s.player.pos = this.nightDay ? riverSpot(by - 120, -34) : { x: meet.x - 64, y: meet.y + 66 };
    s.moxie.pos = this.nightDay ? riverSpot(by - 100, -50) : { x: meet.x - 34, y: meet.y + 84 };
    s.tomas.status = `At ${this.scene} with the snowcat`;
    s.player.facing = normalize(sub(meet, s.player.pos));
    s.moxie.facing = normalize(sub(meet, s.moxie.pos));
    s.moxie.state = 'heel';
    this.setMoveInput({ x: 0, y: 0 });
    this.startScene('snowcat');
    const out = p.victims.filter((v) => v.status === 'staged').length;
    const marked = p.victims.filter((v) => v.status === 'found' || v.status === 'digging').length;
    const scene = road.scene;
    if (scene) {
      scene.lines = [
        out === p.victims.length ? (this.nightDay ? `All three cars are open, and all ${peopleIn(p.victims)} people are wrapped up by the road, waiting.` : 'All four are out of the snow and wrapped up, waiting.') : `${out} of ${p.victims.length} ${out === 1 ? 'is' : 'are'} out of the snow${marked ? `, and ${marked} more ${marked === 1 ? 'is' : 'are'} marked for the snowcat’s crew` : ''}.`,
        p.bonus ? `And ${p.bonus.treed} ${p.bonus.treed === 1 ? 'squirrel is up a tree' : 'squirrels are up trees'}.` : 'The snowcat takes it from here.',
      ];
    }
    this.emit({ kind: 'vehicle', what: 'cat-arrived' });
    this.emit({ kind: 'point', cue: 'time', at: { ...p.site.lz }, strength: 1 });
    this.say('Tomas', out === p.victims.length ? (this.nightDay ? `Snowcat’s in. ${peopleIn(p.victims)} for the warm! Good dog, Moxie.` : 'Snowcat’s in. Four for the warm! Good dog, Moxie.') : `Snowcat’s in. ${out ? `I’ll take the ${out === 1 ? 'one' : out} you have` : 'Nobody out yet'}${marked ? ', and we’ll dig where she’s marked' : ''}. My crew has it from here.`, out === p.victims.length ? 'good' : 'warn');
    this.log('crew', `The snowcat at ${this.scene} ${pointClock(p.seconds)} after the call: ${out} out of the snow, ${marked} marked.`);
  }

  private stepCatScene(dt: number): void {
    const road = this.hd.road as RoadState;
    const scene = road.scene;
    if (!scene) return;
    scene.t += dt;
    const s = this.state;
    if (this.catRoute) {
      road.cat = catAt(this.catRoute, scene.t / (scene.of * 0.62));
      // The resort's own snowcat, as every view draws it: here now.
      s.cat.pos = { ...road.cat.pos };
      s.cat.facing = { ...road.cat.facing };
      s.cat.state = 'waiting';
      s.cat.status = road.cat.k < 1 ? `Pulling in at ${this.scene}` : `Loading at ${this.scene}`;
    }
    s.player.moving = false;
    if (scene.t >= scene.of) this.endScene();
  }

  /** Everyone who is out, and everyone Moxie marked, goes down the road in the snowcat. The sled goes home the way it came. */
  private loadSnowcat(): void {
    const s = this.state;
    const hd = this.hd;
    const p = hd.point as PointState;
    const road = hd.road as RoadState;
    for (const v of p.victims) {
      if (v.status === 'staged') takeAboard(p, v.id);
      else if (v.status === 'found' || v.status === 'digging') {
        // Her mark is where the crew dig: found by her, out by them.
        takeAboard(p, v.id);
        this.log('evac', `${v.car ? `${v.name} (${namesOf(v.car.people)})` : v.name} dug out by the snowcat’s crew at Moxie’s mark.`);
      }
    }
    p.phase = 'over';
    s.tomas.status = 'Driving the snowcat home';
    s.cat.status = this.nightDay ? 'On the River Road, heading home' : 'On the valley road, heading home';
    const result = pointResult(p);
    p.result = result;
    hd.hunt = null;
    this.noseOn = null;
    const run = hd.current as HeliRunStats;
    run.seconds = s.clock.shift - this.runStart;
    run.vertical = run.highest - run.lowest;
    run.point = result;
    hd.runs.push(run);
    hd.current = null;
    this.log('tour', `The rescue: ${result.dugOut} dug out, ${result.found} found, ${result.saved} of ${result.of}${this.nightDay ? ` cars’ people (${peopleIn(p.victims)} in all)` : ''} away in the snowcat${road.distracted ? `; ${road.distracted} squirrels chased while people were under` : ''}${result.bonus ? `; ${result.bonus.treed} squirrels treed after` : ''}.`);
    road.cat = null;
    hd.region = this.course.id;
    enterRegion(this.course.terrain);
    hd.stage = 'road-back';
    road.leg = 'back';
    road.scene = null;
    this.startAs('lead');
    this.seatRoadSled(this.nightDay ? this.course.length - 200 : this.course.end.s, -1);
    this.emit({ kind: 'vehicle', what: 'mount' });
    this.toast(this.nightDay ? 'Home along the River Road' : 'Home along the valley road', 'info');
    this.say('Tomas', 'I’ve got them. See you back at the resort: don’t wait for me.', 'good');
    this.say('Lead', 'Up you get, Moxie. Let’s go home.', 'info');
  }

  private finishRoad(): void {
    const hd = this.hd;
    const road = hd.road as RoadState;
    const p = hd.point as PointState;
    road.leg = 'done';
    road.scene = null;
    road.speed = 0;
    road.result = { out: road.out, back: road.back, flights: road.flights, resets: road.resets, topSpeed: road.topSpeed, distracted: road.distracted, bonus: p.result?.bonus?.treed ?? 0, falls: road.tossed, breaks: road.breaks };
    this.log('crew', `Back at the resort: ${pointClock(road.out)} out, ${pointClock(road.back)} home${road.breaks ? `; ${road.breaks} squirrel ${road.breaks === 1 ? 'break' : 'breaks'} for Moxie` : ''}.`);
    this.finishTrip();
  }

  // =====================================================================================
  // The Snowcat Night (snowcat-night.ts)
  // =====================================================================================

  /** The valley road at the foot of the Wild Mountain, in the dark: the Lead at the sticks, Tomas and Moxie in the back. */
  private startCatNight(seed: string, attempt: number): void {
    const s = this.state;
    const hd = this.hd;
    const p = hd.point as PointState;
    const tomas = hd.guests[0];
    tomas.met = true;
    tomas.checks.present = true;
    for (const item of GEAR_CHECKS) {
      tomas.checks[item] = 'ready';
      tomas.checks.findings[item] = 'Checked by Tomas himself';
    }
    hd.checklist.moxieReady = true;
    hd.checklist.briefing = true;
    hd.base = 'Ines on base radio at the resort';
    hd.heli.status = 'Grounded: dark, and a blizzard';
    hd.heli.doorOpen = false;
    hd.stage = 'cat-up';
    hd.region = 'wild';
    hd.cat = newCatNight(seed, attempt, p.site);
    this.catCrittersLeg = null;
    hd.hour = CAT_NIGHT.hour;
    p.inSight = false;
    this.syncGuests();
    const first = CAT_ROAD_LINE[1];
    this.seatCat(CAT_ROAD.base, Math.atan2(first.y - CAT_ROAD.base.y, first.x - CAT_ROAD.base.x));
    s.tomas.status = 'In the back of the snowcat with Moxie';
    s.cat.status = 'On the valley road, engine running';
    const radio = p.victims.find((v) => v.signal === 'radio');
    this.say('Ines', `Emergency! The slope above the East Col top station has let go, a big one, and the four of the lift crew who were closing it for the storm are under it. ${radio ? `${radio.name} got a call out on the radio from under the snow.` : ''} No transceivers on any of them.`, 'warn');
    this.say('Kai', 'I can’t lift in this, and not in the dark.', 'warn');
    this.say('Tomas', `Then it’s the snowcat, up the old East Road. Moxie and I are in the back. This storm gives us ${Math.round(CAT_NIGHT.seconds / 60)} minutes before nothing moves up there: drive!`, 'warn');
  }

  private catGroundNow(): SnowcatWorld {
    if (!this.catWorld) {
      this.catWorld = catNightWorld(
        () => this.hd.point?.site.deposit ?? null,
        (q) => {
          const c = this.hd.cat;
          if (!c || c.leg !== 'up') return false;
          const d = driftAt(c.drifts, q);
          return !!d && !d.cut;
        },
        () => this.hd.cat?.windfalls ?? [],
      );
    }
    return this.catWorld;
  }

  /** Everyone in the machine at `at`, pointed along `heading`, the Lead at the sticks. */
  private seatCat(at: Vec, heading: number): void {
    const s = this.state;
    const tomas = this.hd.guests[0];
    s.cat.pos = { ...at };
    s.cat.facing = { x: Math.cos(heading), y: Math.sin(heading) };
    s.cat.state = 'driven';
    s.cat.motion = newSnowcatMotion(at, heading);
    s.player.mode = 'snowcat';
    s.player.ride = null;
    s.player.hike = null;
    s.player.moving = false;
    s.player.moveTarget = null;
    s.player.pos = { ...at };
    s.player.facing = { ...s.cat.facing };
    s.moxie.aboard = true;
    s.moxie.pos = { ...at };
    s.moxie.state = 'heel';
    s.moxie.cue = 'In the back of the snowcat';
    if (tomas) {
      tomas.mode = 'seated';
      tomas.region = this.hd.region === 'titan' ? 'titan' : 'wild';
      tomas.pos = { ...at };
      tomas.speed = 0;
    }
  }

  private syncCat(): void {
    const s = this.state;
    const m = s.cat.motion;
    if (!m) return;
    s.cat.pos = { x: m.x, y: m.y };
    s.cat.facing = { x: Math.cos(m.heading), y: Math.sin(m.heading) };
    s.player.pos = { ...s.cat.pos };
    s.player.facing = { ...s.cat.facing };
    s.player.moving = Math.abs(m.speed) > 1;
    s.moxie.pos = { ...s.cat.pos };
    const tomas = this.hd.guests[0];
    if (tomas) tomas.pos = { ...s.cat.pos };
  }

  /** The blade, down onto the snow or up off it. A at the sticks. */
  toggleCatBlade(): Result {
    const titan = this.hd.titan?.cat;
    if (titan) {
      const s = this.state;
      if (s.player.mode !== 'snowcat' || titan.parked || !this.leadAcceptsInput()) return no('Not at the snowcat’s sticks');
      titan.blade = !titan.blade;
      this.emit({ kind: 'snowcat', cue: 'secured', at: { ...s.cat.pos }, strength: titan.blade ? 0.8 : 0.5 });
      this.leadStatus(titan.blade ? 'Blade down: plowing' : 'Blade up');
      return OK;
    }
    const c = this.hd.cat;
    const s = this.state;
    if (!c || s.player.mode !== 'snowcat' || c.scene || !this.leadAcceptsInput()) return no('Not at the snowcat’s sticks');
    c.blade = !c.blade;
    this.emit({ kind: 'snowcat', cue: 'secured', at: { ...s.cat.pos }, strength: c.blade ? 0.8 : 0.5 });
    this.leadStatus(c.blade ? 'Blade down' : 'Blade up');
    return OK;
  }

  /** The storm's own clock, the weather and the cold: from the valley road until nothing moves. */
  private stepCatClock(dt: number): void {
    const hd = this.hd;
    const c = hd.cat as CatNightState;
    const p = hd.point as PointState;
    if (c.morning > 0) {
      p.storm = { k: 0, snow: 0, sense: 1, sight: 1, windKmh: 6 };
      return;
    }
    if (c.scene || (c.leg !== 'up' && c.leg !== 'rescue')) return;
    const before = p.left;
    if (!p.calledOff && p.phase !== 'wrap-up' && p.phase !== 'over') {
      p.seconds += dt;
      p.left = Math.max(0, CAT_NIGHT.seconds - p.seconds);
    }
    p.storm = catStorm(p.seconds);
    c.cold = catCold(p.seconds);
    c.snowed = Math.min(0.75, 0.15 + 0.6 * p.storm.k);
    if (hd.hunt) hd.hunt.left = p.left;
    for (const mark of [600, 300, 120, 60] as const) {
      if (before <= mark || p.left > mark) continue;
      const under = p.victims.filter((v) => v.status === 'buried').length;
      this.emit({ kind: 'point', cue: 'minute', at: { ...this.state.player.pos }, strength: 1 });
      this.toast(`${pointClock(mark)} until the storm shuts the mountain · ${c.cold}°C`, 'warn');
      this.say(c.leg === 'up' ? 'Tomas' : 'Ines', c.leg === 'up' ? `${pointClock(mark)} of weather left and we are not there yet. Keep her moving!`
        : mark === 600 ? `Base. Ten minutes of this before it shuts you in. ${c.cold} degrees with the wind, and dropping.`
          : mark === 300 ? `Base. Five minutes. ${under ? `${under} still to find.` : 'Get them into the warm.'}`
            : mark === 120 ? 'Base. Two minutes. I can’t hear you over the wind any more.' : 'Base. One minute. Whoever is out, get them in the snowcat.', 'warn');
    }
    if (p.left > 0) return;
    if (c.leg === 'up') this.catStormStops();
    else if (p.phase === 'rescue') {
      p.calledOff = true;
      p.phase = 'wrap-up';
      p.wrapping = 0;
      const under = stillUnder(p);
      const digging = under.filter((v) => v.status === 'digging').length;
      this.emit({ kind: 'point', cue: 'time', at: { ...p.site.lz }, strength: 1 });
      this.toast('Time! The storm has shut the mountain: everyone into the snowcat', 'warn');
      this.say('Tomas', digging ? 'That’s the storm. Finish the hole we’re in and nothing else, then everybody in the snowcat!' : 'That’s the storm. I can’t see my own hands. Everybody in the snowcat, now!', 'warn');
      this.say('Lead', under.length - digging > 0 ? 'Search is off, Moxie. Come in, girl. We can’t reach the rest tonight.' : 'Time, Moxie. Come in, girl.', 'warn');
      this.log('search', `Search called off at ${pointClock(CAT_NIGHT.seconds)}: ${p.saved} in the snowcat, ${inHand(p).length} in hand, ${under.length - digging} not reached.`);
    }
  }

  /** The machine each step of a drive: under the player's hands, or standing while a scene plays. */
  private stepCatDrive(dt: number): void {
    const s = this.state;
    const hd = this.hd;
    const c = hd.cat as CatNightState;
    let m = s.cat.motion;
    if (!m) m = s.cat.motion = newSnowcatMotion(s.cat.pos, snowcatHeading(s.cat.facing));
    if (c.scene) {
      haltSnowcat(m);
      this.syncCat();
      this.stepNightScene(dt);
      return;
    }
    if (c.leg !== 'up' && c.leg !== 'down') return;
    settleRounds(c.windfalls, dt);
    if (c.saw) {
      // Tomas is out with the chainsaw: the machine stands, engine running, the Lead at the sticks and Moxie in the back.
      haltSnowcat(m);
      if (c.leg === 'up') c.up += dt;
      else c.down += dt;
      this.stepSaw(dt);
      return;
    }
    const hands = s.control.owner === 'lead' && this.leadAcceptsInput() && m.status !== 'blocked' ? this.catInput : null;
    const before = { ...s.cat.pos };
    const step = stepCatNight(c, m, hands ?? { steer: 0, throttle: 0, brake: 0 }, this.catGroundNow(), dt);
    this.syncCat();
    this.stepCatSquirrels(dt, m.heading, m.speed);
    for (const e of step.events) this.catEvent(e);
    for (const n of step.notes) this.catNote(n);
    const run = hd.current;
    if (run) {
      run.distance += dist(before, s.cat.pos);
      run.topSpeed = Math.max(run.topSpeed, Math.abs(m.speed));
    }
    if (c.leg === 'up') {
      c.up += dt;
      s.cat.status = c.blade ? 'Climbing the East Road, blade down' : 'Climbing the East Road, blade up';
      if (dist(s.cat.pos, c.park) <= CAT_NIGHT.park.reach) {
        haltSnowcat(m);
        c.scene = newCatScene('arrive');
        this.emit({ kind: 'snowcat', cue: 'parked', at: { ...s.cat.pos }, strength: 1 });
      }
    } else {
      c.down += dt;
      // Moving off, the night's snow slides off it in slabs: most of it in the first few seconds, the rest as it goes.
      const K = CAT_NIGHT.shake;
      const moving = Math.abs(m.speed) > K.moving;
      if (moving && c.snowed > K.to) {
        const was = c.snowed;
        c.snowed = Math.max(K.to, c.snowed - dt * K.rate);
        c.shed = 1;
        // Said once, as the first slab goes.
        if (was > 0.9 && c.snowed <= 0.9) {
          this.emit({ kind: 'snowcat', cue: 'impact', at: { ...s.cat.pos }, strength: 0.25 });
          this.say('Tomas', 'There goes the night’s snow off the roof. Mind your heads in the back!', 'info');
        }
      } else c.shed = Math.max(0, c.shed - dt * 1.5);
      if (Math.abs(m.speed) > 8) c.snowed = Math.max(0.12, c.snowed - dt * 0.012);
      s.cat.status = 'Coming down off the Wild Mountain';
      if (dist(s.cat.pos, CAT_ROAD.base) <= 120) {
        haltSnowcat(m);
        c.scene = newCatScene('home');
        this.emit({ kind: 'snowcat', cue: 'parked', at: { ...s.cat.pos }, strength: 1 });
      }
    }
  }

  /**
   * The squirrels in the timber either side of the way, up at night and down in the morning: about their business
   * under the trees until the machine comes grinding at them, when one bolts up its tree, and down again once it has
   * gone by. Moxie, in the back, can only watch.
   */
  private stepCatSquirrels(dt: number, heading: number, speed: number): void {
    const hd = this.hd;
    const c = hd.cat as CatNightState;
    const C = CAT_NIGHT.critters;
    if (!hd.hunt?.road || this.catCrittersLeg !== c.leg) {
      const squirrels = plantSquirrels(this.scenario.seed, c.leg === 'up' ? 400 : 401, c.road, this.huntGround(), C.population, 0);
      hd.hunt = {
        lap: 0, bonus: true, seconds: 0, left: 0, over: false, frenzy: false, squirrels, treed: 0, rocks: [], flags: 0,
        scent: { strength: 0, id: null, toward: null, distance: null, under: false }, chase: null, leadAt: null, called: false, road: true,
      };
      this.catCrittersLeg = c.leg;
    }
    const hunt = hd.hunt;
    const world = this.huntGround();
    const at = this.state.cat.pos;
    hunt.seconds += dt;
    for (const e of stepSquirrels(hunt.squirrels, null, world, dt, hunt.seconds, [at])) {
      if (e.kind !== 'treed') this.emit({ kind: 'hunt', cue: e.kind, at: e.at });
    }
    const dir = { x: Math.cos(heading), y: Math.sin(heading) };
    for (const q of hunt.squirrels) {
      const rel = sub(q.pos, at);
      if (q.mode === 'treed') {
        if (Math.abs(rel.x) + Math.abs(rel.y) > C.down * 1.4 && dist(q.pos, at) > C.down) comeDown(q);
        continue;
      }
      if (Math.abs(speed) < 4 || (q.mode !== 'forage' && q.mode !== 'alert' && q.mode !== 'flee')) continue;
      const along = rel.x * dir.x + rel.y * dir.y;
      const lat = rel.y * dir.x - rel.x * dir.y;
      if (along < -40 || along > C.reach || Math.abs(lat) > C.side) continue;
      const home = sub(q.home, q.pos);
      const side = length(home) > 25 ? normalize(home) : scale({ x: -dir.y, y: dir.x }, lat === 0 ? (q.id % 2 ? 1 : -1) : Math.sign(lat));
      sendUpTree(q, sub(q.pos, scale(side, 60)), world);
      this.emit({ kind: 'hunt', cue: 'bolt', at: { ...q.pos } });
    }
  }

  private catEvent(event: SnowcatDriveEvent): void {
    const at = { ...event.at };
    switch (event.kind) {
      case 'tracks':
      case 'brake':
        this.emit({ kind: 'snowcat', cue: event.kind, at, strength: event.strength });
        break;
      case 'impact':
        if (this.state.clock.shift >= this.catWarnedAt) {
          this.toast(`The snowcat is against ${event.what}. Back off and steer round.`, 'warn');
          this.catWarnedAt = this.state.clock.shift + 4;
        }
        this.emit({ kind: 'snowcat', cue: 'impact', at, strength: event.strength });
        break;
      case 'blocked':
        this.toast(`${event.reason}. Back out, or recover the snowcat.`, 'warn');
        this.emit({ kind: 'snowcat', cue: 'blocked', at, strength: event.strength });
        break;
      case 'recovered':
        this.emit({ kind: 'snowcat', cue: 'recovered', at, strength: event.strength });
        break;
      default:
        break;
    }
  }

  private catNote(note: CatNote): void {
    const c = this.hd.cat as CatNightState;
    const first = !this.catTold.has(note.kind);
    this.catTold.add(note.kind);
    switch (note.kind) {
      case 'wallow':
        if (first) this.say('Tomas', 'She’s swimming! Blade down for the drifts, Lead: cut through them.', 'warn');
        this.emit({ kind: 'snowcat', cue: 'impact', at: note.at, strength: 0.5 });
        break;
      case 'cut':
        this.emit({ kind: 'snowcat', cue: 'tracks', at: note.at, strength: 1 });
        if (first) this.say('Tomas', 'That’s it: straight through the drift. You can lift the blade between them to make time.', 'good');
        break;
      case 'runaway':
        if (first) this.say('Tomas', 'She’s running away with us! Blade down, Lead: let the blade hold her!', 'warn');
        this.emit({ kind: 'snowcat', cue: 'brake', at: note.at, strength: 1 });
        break;
      case 'held':
        if (first) this.say('Tomas', 'There. The blade has her. Easy down the steep.', 'good');
        break;
      case 'turbo':
        this.emit({ kind: 'snowcat', cue: 'turbo', at: note.at, strength: note.why === 'drift' ? 1 : 0.7 });
        if (first) this.say('Tomas', 'Hear that? The turbo: two seconds of it every time she pulls away, and when she bites into a drift. Use it.', 'info');
        break;
      case 'windfall': {
        const w = c.windfalls.find((f) => f.id === note.id) ?? c.windfalls.find((f) => f.leg === c.leg);
        if (w?.kind === 'cliff') {
          const first = !this.catTold.has('cliff');
          this.catTold.add('cliff');
          this.toast('Cliff band across the fall line! Round its end through the trees, slowly', 'warn');
          this.say('Tomas', first ? 'Cliff band. Somebody on a board would send that; we go round it. Through the trees off its end, Lead, and slow: she won’t fit between them at speed.' : 'Another band. Same again: round the end, through the trees, slow.', 'warn');
          break;
        }
        if (w?.lane !== undefined) {
          this.toast('A pine down across the gap through the trees! Stop short of it', 'warn');
          this.say('Tomas', 'And there’s a pine down right across the gap. Stop her short: I’ll have it out in rounds. Moxie stays in.', 'warn');
          break;
        }
        if (w?.kind === 'rocks') {
          this.toast('Rock across the ridge track! Round its end, close by the couloir', 'warn');
          this.say('Tomas', 'The wind’s stripped the crest to bare rock, right across the track. No saw for that. The only way is round the end of it, on the Fang side: blade down, nose uphill, and slow.', 'warn');
          break;
        }
        this.toast('A tree down across the way! Stop short of it', 'warn');
        if (c.leg === 'up') this.say('Tomas', 'Whoa, whoa! Tree down across the road, and the whole stand beside it is flattened. There’s no way round that. Stop her short and I’ll get the saw on it.', 'warn');
        else this.say('Tomas', 'Pine down across the ridge track, roots up on the crest. Its tip’s on the Fang side: you could squeeze round it, but that’s the sidehill over the couloir. Or stop and I’ll cut it.', 'warn');
        break;
      }
      case 'tight':
        if (first) this.say('Lead', 'Easy through here. Tight as a glove between the trunks.', 'info');
        break;
      case 'rounds':
        this.emit({ kind: 'snowcat', cue: 'impact', at: note.at, strength: 0.3 });
        if (first) this.say('Tomas', 'That’s it, shove them off. Plenty of firewood for somebody.', 'good');
        break;
      case 'round':
        if (c.windfalls.find((w) => w.id === note.id)?.kind === 'cliff') {
          this.toast('Round the cliff band', 'info');
          if (!this.catTold.has('cliff-round')) this.say('Tomas', 'Round. Lovely little drop, that. Not in this thing.', 'info');
          this.catTold.add('cliff-round');
          this.log('crew', 'The snowcat driven round a cliff band through the trees.');
          break;
        }
        this.toast('Round the rock band', 'info');
        this.say('Tomas', 'We’re round. Don’t do that to me again, Lead.', 'info');
        this.log('crew', 'The snowcat driven round the rock band on the sidehill over the Black Fang.');
        break;
      case 'slip':
        if (first) this.say('Tomas', 'She’s sliding sideways off the hill! Steer up it, and get the blade down to dig in.', 'warn');
        this.emit({ kind: 'snowcat', cue: 'brake', at: note.at, strength: 0.6 });
        break;
      case 'brink':
        this.toast(`The snowcat has slid down against ${note.what ?? 'the edge'}! Steer up the hill`, 'warn');
        this.say('Tomas', note.what === 'the couloir' ? 'That’s the Fang right under the belts! Uphill, Lead, uphill!' : 'That’s the edge! Uphill, Lead!', 'warn');
        this.emit({ kind: 'snowcat', cue: 'impact', at: note.at, strength: 0.7 });
        break;
    }
    void c;
  }

  /** Back on the middle of the way it was going, standing, pointed along it. */
  override recoverSnowcat(): Result {
    const c = this.hd.cat;
    if (!c) return super.recoverSnowcat();
    const s = this.state;
    const m = s.cat.motion;
    if (s.player.mode !== 'snowcat' || !m) return no('You are not driving the snowcat');
    if (m.status !== 'blocked') return no('The snowcat does not need recovery');
    const hit = closestPointOnPolyline({ x: m.x, y: m.y }, c.road);
    // Never back on the road through a tree that is still across it: on the side of it the machine was on.
    let along = hit.along;
    for (const w of c.windfalls) {
      if (w.cleared || w.round || Math.abs(along - w.s) > 150) continue;
      const before = (closestPointOnPolyline(w.pos, c.road).along);
      along = w.side > 0 ? before + 150 : before - 150;
    }
    const at = pointAlong(c.road, Math.max(0, along));
    const next = pointAlong(c.road, Math.min(polylineLength(c.road), along + 60));
    this.catEvent(recoverSnowcatMotion(m, at, Math.atan2(next.y - at.y, next.x - at.x)));
    this.syncCat();
    this.toast('Snowcat back on the road', 'good');
    return OK;
  }

  private stepNightScene(dt: number): void {
    const c = this.hd.cat as CatNightState;
    const scene = c.scene;
    if (!scene) return;
    scene.t += dt;
    // The night goes by while the second scene comes up: dark to first light, and a night's snow on the machine.
    if (scene.id === 'hunker') c.snowed = Math.min(1, c.snowed + dt / scene.of);
    // Waking up in the back: grey light at the windows, the storm over.
    if (scene.id === 'wake') {
      c.snowed = 1;
      c.morning = Math.min(CAT_NIGHT.wakeLight, c.morning + dt / scene.of * CAT_NIGHT.wakeLight);
      c.dark = 1 - c.morning;
    }
    if (scene.id === 'dawn') {
      c.morning = Math.min(1, c.morning + dt / 6);
      c.dark = 1 - c.morning;
      c.snowed = 1;
    }
    this.state.player.moving = false;
    if (scene.t < scene.of) return;
    const id = scene.id;
    c.scene = null;
    if (id === 'depart') c.scene = newCatScene('aboard');
    else if (id === 'aboard') {
      const p = this.hd.point as PointState;
      this.emit({ kind: 'snowcat', cue: 'engine', at: { ...this.state.cat.pos }, strength: 1 });
      this.toast(`Up the East Road! ${pointClock(p.left)} until the storm shuts the mountain`, 'info');
      this.say('Ines', 'Clock’s running. The East Road is the cut through the timber on the far right: follow it up. The wind is laying drifts across it.', 'info');
      this.say('Tomas', 'Blade’s down: you’re grooming, and it will cut a drift. Lift it between them if you want speed, and get it down again before the next one.', 'info');
      this.log('crew', 'The Lead away up the East Road in the snowcat, Tomas and Moxie in the back.');
    } else if (id === 'arrive') this.startCatRescue();
    else if (id === 'hunker') c.scene = this.wakeScene(c);
    else if (id === 'wake') {
      c.scene = newCatScene('dawn');
      this.emit({ kind: 'snowcat', cue: 'engine', at: { ...this.state.cat.pos }, strength: 0.6 });
    } else if (id === 'dawn') this.startCatDescent();
    else if (id === 'home') this.finishCat();
  }

  /** The morning in the back of the machine, told for whoever is in it. */
  private wakeScene(c: CatNightState): CatScene {
    const scene = newCatScene('wake');
    const n = c.aboard.length;
    scene.lines[1] = n === 0 ? 'Nobody came out of the snow last night. The blankets along the benches are folded and unused.'
      : n === 1 ? 'The one of the lift crew who came out of the snow is asleep under a blanket on the bench.'
        : `The ${n} of the lift crew who came out of the snow are asleep under blankets along the benches, shoulder to shoulder.`;
    return scene;
  }

  /** Beside the slide: the machine is parked with its engine running, and it is Moxie's rescue from here. */
  private startCatRescue(): void {
    const s = this.state;
    const hd = this.hd;
    const c = hd.cat as CatNightState;
    const p = hd.point as PointState;
    const tomas = hd.guests[0];
    const m = s.cat.motion;
    if (m) haltSnowcat(m);
    hd.stage = 'descent';
    hd.drops++;
    hd.order = 'follow';
    hd.decision = null;
    c.leg = 'rescue';
    p.phase = 'rescue';
    p.inSight = true;
    p.spotted = true;
    s.cat.state = 'waiting';
    s.cat.status = 'Parked beside the slide, engine running';
    // Out of the doors on the side the debris is on.
    const toward = normalize(sub(p.site.lz, s.cat.pos));
    const side = { x: -s.cat.facing.y, y: s.cat.facing.x };
    const out = (along: number, across: number): Vec => nearestClear(add(add(s.cat.pos, scale(toward, along)), scale(side, across)));
    s.player.mode = 'foot';
    s.player.ride = null;
    s.player.hike = null;
    s.player.moving = false;
    s.player.pos = out(150, -30);
    s.player.facing = normalize(sub(p.site.centre, s.player.pos));
    s.moxie.aboard = false;
    s.moxie.pos = out(185, 10);
    s.moxie.state = 'heel';
    s.moxie.cue = 'Out of the snowcat, nose up';
    tomas.mode = 'ready';
    tomas.region = 'wild';
    tomas.pos = out(150, 40);
    p.rescuers.lead.pos = { ...s.player.pos };
    p.rescuers.tomas.pos = { ...tomas.pos };
    const h = elevation(s.player.pos.x, s.player.pos.y);
    hd.current = {
      drop: hd.drops, route: 'timber-ghost', name: 'The East Col slide', vertical: 0, distance: 0, seconds: 0, topSpeed: 0, regroups: 0, regroupsMissed: 0,
      guestsStarted: 0, guestsDown: 0, incidents: 0, moxieDistance: 0, highest: h, lowest: h,
    };
    this.runStart = s.clock.shift;
    this.moxieLast = { ...s.moxie.pos };
    this.moxieDug = 0;
    this.castAt = 0;
    this.moxieHelp = null;
    // Squirrels in the timber under the slide: on the air with the people, and in the way.
    const squirrels = plantSquirrels(this.scenario.seed, 300 + p.attempt, bonusLine(p.site, wildPointWorld()), this.huntGround(), CAT_NIGHT.squirrels, 0);
    hd.hunt = {
      lap: 0, bonus: true, seconds: 0, left: p.left, over: false, frenzy: false, squirrels, treed: 0, rocks: [], flags: 0,
      scent: { strength: 0, id: null, toward: null, distance: null, under: false }, chase: null, leadAt: null, called: false,
    };
    this.startAs('moxie');
    this.emit({ kind: 'vehicle', what: 'dismount' });
    const hint = radioHint(p);
    if (hint) this.say('Ines', `Base. I still have ${hint.name} on the radio from under the snow. He says: “${hint.words}”`, 'info');
    this.say('Tomas', 'Sleds off the back. Lead and I dig where she marks, and everyone we get out goes straight into the snowcat: the heater’s on.', 'info');
    this.say('Lead', `Find them, Moxie! Never mind the squirrels. ${pointClock(p.left)} before this storm shuts us in.`, 'info');
    this.toast(`Moxie takes point · ${pointClock(c.up)} up the East Road`, 'info');
    this.log('tour', `At the East Col slide ${pointClock(p.seconds)} after leaving the valley road: ${Math.round((c.groomed / Math.max(1, polylineLength(CAT_ROAD_LINE))) * 100)}% of the East Road groomed, ${c.driftsCut} of ${c.drifts.length} drifts cut. Four to find.`);
    if (p.left <= 0) this.stepCatClock(0);
  }

  /** On the debris, each step: whoever is at the snowcat goes into the warm, the squirrels, and the end of it. */
  private stepCatCamp(dt: number): void {
    const hd = this.hd;
    const c = hd.cat as CatNightState;
    const p = hd.point as PointState;
    const hunt = hd.hunt;
    if (hunt) {
      hunt.seconds += dt;
      hunt.left = p.left;
      this.stepQuarry(hunt, dt, true, false);
    }
    const staged = p.victims.find((v) => v.status === 'staged');
    if (staged) {
      c.loading += dt;
      if (c.loading >= POINT.load) {
        c.loading = 0;
        takeAboard(p, staged.id);
        c.aboard.push(staged.id);
        this.emit({ kind: 'point', cue: 'saved', at: { ...this.state.cat.pos }, strength: 1 });
        this.toast(`${staged.name} is in the snowcat, in the warm · ${p.saved} of ${p.victims.length}`, 'good');
        this.log('evac', `${staged.name} into the snowcat ${pointClock(p.seconds)} in: ${p.saved} of ${p.victims.length}.`);
      }
    } else c.loading = 0;
    if (p.phase === 'rescue' && p.saved >= p.victims.length) {
      p.phase = 'wrap-up';
      p.wrapping = 0;
      p.allOutAt = p.seconds;
      this.moxieHelp = null;
      this.emit({ kind: 'point', cue: 'all-out', at: { ...p.site.lz }, strength: 1 });
      this.emit({ kind: 'freeride', cue: 'clean-line', strength: 0.8 });
      this.toast(`All four are in the snowcat · ${pointClock(p.left)} to spare`, 'good');
      this.say('Tomas', 'That’s all four in the warm! And that’s as far as anybody goes tonight: look at it out there.', 'good');
      this.say('Lead', 'All four, Moxie. You found every one of them. Good dog! In you get.', 'good');
      this.log('rescue', `All four in the snowcat ${pointClock(p.seconds)} in.`);
    }
    if (p.phase !== 'wrap-up') return;
    p.wrapping += dt;
    if (p.calledOff && p.wrapping > POINT.overtime) {
      for (const v of p.victims) {
        if (v.status !== 'digging') continue;
        v.status = 'lost';
        v.by = null;
        v.helper = null;
      }
    }
    const pending = p.victims.some((v) => v.status === 'out' || v.status === 'sled' || v.status === 'digging' || v.status === 'staged');
    if (!pending && p.wrapping > 3) this.hunkerDown();
  }

  /** The storm has shut the mountain with the machine still on the road: they stop where they are. */
  private catStormStops(): void {
    const c = this.hd.cat as CatNightState;
    c.park = { ...this.state.cat.pos };
    this.toast('The storm has shut the mountain: the snowcat can go no further', 'warn');
    this.say('Tomas', 'That’s it. I can’t see the road and neither can you. Stop her here: we sit it out.', 'warn');
    this.log('search', `The storm stopped the snowcat on the East Road ${pointClock(CAT_NIGHT.seconds)} after it left the valley.`);
    this.hunkerDown();
  }

  /** Nothing moves until morning: everyone into the back of the machine, and the two scenes. */
  private hunkerDown(): void {
    const s = this.state;
    const hd = this.hd;
    const c = hd.cat as CatNightState;
    const p = hd.point as PointState;
    const reached = c.leg === 'rescue';
    c.reached = reached;
    p.phase = 'over';
    const result = pointResult(p);
    p.result = result;
    hd.hunt = null;
    this.noseOn = null;
    this.moxieHelp = null;
    if (hd.current) {
      const run = hd.current;
      run.seconds = s.clock.shift - this.runStart;
      run.vertical = run.highest - run.lowest;
      run.point = result;
      hd.runs.push(run);
      hd.current = null;
    }
    this.log('tour', `The night: ${result.dugOut} dug out, ${result.found} found, ${result.saved} of ${result.of} of the lift crew in the snowcat at ${c.cold}°C.`);
    // The way home in the morning: over the ridge and down the bowl from the slide, or back down the road it never finished.
    c.park = { ...s.cat.pos };
    c.saw = null;
    if (reached) {
      c.road = catRoadDown(c.park);
      // The night's wind strips the crest to a band of bare rock across the ridge track; lower down, in the timber, two
      // small cliff bands cross the fall line, and a pine is down across the way round the second.
      c.windfalls.push(plantRidgeWindfall(c.road));
      c.windfalls.push(...plantCliffBands(c.road, c.windfalls.length));
    } else {
      const along = closestPointOnPolyline(c.park, CAT_ROAD_LINE).along;
      const back: Vec[] = [{ ...c.park }];
      let run = 0;
      const kept: Vec[] = [];
      for (let i = 0; i < CAT_ROAD_LINE.length; i++) {
        if (i > 0) run += dist(CAT_ROAD_LINE[i - 1], CAT_ROAD_LINE[i]);
        if (run < along - 40) kept.push({ ...CAT_ROAD_LINE[i] });
      }
      c.road = [...back, ...kept.reverse()];
      if (c.road.length < 2) c.road.push({ ...CAT_ROAD.base });
    }
    c.leg = 'night';
    c.scene = newCatScene('hunker');
    c.blade = true;
    hd.stage = 'cat-down';
    this.startAs('lead');
    const next = c.road[1];
    this.seatCat(c.park, reached ? snowcatHeading(s.cat.facing) : Math.atan2(next.y - c.park.y, next.x - c.park.x));
    s.cat.status = 'Shut in for the night, heater on';
    s.tomas.status = 'In the back of the snowcat';
  }

  /** Early morning, the storm gone: the Lead takes the machine home a different way. */
  private startCatDescent(): void {
    const s = this.state;
    const hd = this.hd;
    const c = hd.cat as CatNightState;
    const reached = (hd.point as PointState).result !== null && hd.runs.length > 0;
    c.leg = 'down';
    hd.heli.status = 'Iced in on the pad at the resort: thawing out';
    c.morning = 1;
    c.dark = 0;
    c.blade = false;
    c.topSpeed = 0;
    c.running = false;
    this.catTold.delete('runaway');
    this.catTold.delete('held');
    this.emit({ kind: 'vehicle', what: 'mount' });
    this.toast(reached ? 'Home over the ridge and down the Glacier Bowl' : 'Home down the East Road', 'info');
    if (reached) {
      this.say('Ines', 'Morning, snowcat! Good to hear that engine. The East Road is gone under the drifts: come up to the East Col, along under the summit, and down the Glacier Bowl. I’ll have the valley road ploughed to meet you.', 'good');
      this.say('Tomas', 'It’s steep off the rim, Lead. She’ll want to run. Blade down on the steep and let the blade hold her; lift it on the apron.', 'info');
    } else this.say('Ines', 'Morning, snowcat! The storm’s gone through. Bring her back down the road.', 'good');
    this.say('Lead', 'Everybody hold on. Moxie, lie down.', 'info');
    this.log('crew', `First light, ${c.cold}°C and clear: the snowcat starts down with ${c.aboard.length} of the lift crew aboard.`);
    hd.current = {
      drop: hd.drops, route: 'glacier-bowl', name: reached ? 'Home by the Glacier Bowl' : 'Home down the East Road', vertical: 0, distance: 0, seconds: 0, topSpeed: 0, regroups: 0, regroupsMissed: 0,
      guestsStarted: 0, guestsDown: 0, incidents: 0, moxieDistance: 0, highest: elevation(s.cat.pos.x, s.cat.pos.y), lowest: elevation(s.cat.pos.x, s.cat.pos.y),
    };
    hd.current = null;
  }

  /** A tree across the way that the machine, stopped where it is, is near enough to send Tomas out to. */
  private catWindfallInReach(): CatWindfall | null {
    const c = this.hd.cat;
    if (!c || (c.leg !== 'up' && c.leg !== 'down')) return null;
    // Only a tree: the saw does nothing to rock.
    return windfallNear(c.windfalls.filter((w) => w.kind === 'tree'), this.state.cat.pos);
  }

  /** Tomas out of the snowcat with the chainsaw. He is the one played until he is back in; Moxie stays in the back. */
  private sawOut(): Result {
    const s = this.state;
    const c = this.hd.cat as CatNightState;
    const m = s.cat.motion;
    const w = this.catWindfallInReach();
    if (!w || !m) return no('Nothing across the way');
    haltSnowcat(m);
    const h = m.heading;
    const forward = { x: Math.cos(h), y: Math.sin(h) };
    const left = { x: Math.sin(h), y: -Math.cos(h) };
    const side = Math.sign(windfallFrame(w, s.cat.pos).u) || -1;
    // Stopped with the blade hard on the trunk, there is no room for him to stand at the cuts: the Lead backs her off
    // a length first, along her own track.
    let backed = 0;
    while (backed < 120 && w.cuts.some((_, i) => inCatHull(sawStand(w, i, side), s.cat.pos, h, CAT_FOOT_PAD + 4))) {
      s.cat.pos = sub(s.cat.pos, scale(forward, 4));
      backed += 4;
    }
    if (backed > 0) {
      m.x = s.cat.pos.x;
      m.y = s.cat.pos.y;
      this.say('Lead', 'Backing her off so you’ve room at the trunk.', 'info');
    }
    const door = nearestClear(add(add(s.cat.pos, scale(forward, -20)), scale(left, 72)));
    c.saw = { windfall: w.id, door, side, at: null, t: 0, out: 0, cat: { ...s.cat.pos }, heading: h, from: side, hop: null, lean: 0, pull: 0, goto: null };
    s.player.mode = 'foot';
    s.player.ride = null;
    s.player.hike = null;
    s.player.moving = false;
    s.player.moveTarget = null;
    s.player.pos = { ...door };
    s.player.facing = normalize(sub(w.pos, door));
    s.cat.status = 'Stopped at a fallen tree, engine running';
    s.tomas.status = 'Out in the storm with the chainsaw';
    s.moxie.cue = 'In the back of the snowcat, watching Tomas';
    this.emit({ kind: 'vehicle', what: 'dismount' });
    this.toast(`You are Tomas: E walks you to the next mark on the trunk and cuts it. ${w.cuts.length} cuts, then back in at the door`, 'info');
    this.say('Tomas', 'Hold her here, Lead. I’ll take it out in rounds. Moxie, stay!', 'info');
    this.say('Lead', 'Moxie, down. Stay. He won’t be long.', 'info');
    this.log('crew', `Tomas out of the snowcat with the chainsaw at a fallen tree ${c.leg === 'up' ? 'across the East Road' : w.lane !== undefined ? 'across the gap round a cliff band' : 'across the ridge track'}.`);
    return OK;
  }

  private sawCut(): Result {
    const c = this.hd.cat;
    const saw = c?.saw;
    if (!c || !saw) return no('No saw out');
    if (saw.at !== null) return no('The saw is already in the trunk');
    if (saw.hop) return no('Climbing over the trunk');
    const w = c.windfalls[saw.windfall];
    const i = sawMarkNear(w, saw.side, this.state.player.pos);
    if (i === null) {
      // Not at a mark: he walks to the nearest one still to cut on his side of the trunk, and cuts when he gets there.
      const next = nextSawMark(w, this.state.player.pos);
      if (next === null) return no('Every cut is through');
      saw.goto = next;
      this.state.player.moveTarget = sawStand(w, next, this.sawSide(w));
      return OK;
    }
    this.startCut(w, saw, i);
    return OK;
  }

  /** The side of the trunk Tomas is on. */
  private sawSide(w: CatWindfall): number {
    return Math.sign(windfallFrame(w, this.state.player.pos).u) || this.hd.cat?.saw?.from || -1;
  }

  /** The saw into the trunk at mark `i`: he steps onto the mark, square to the trunk, and holds still. */
  private startCut(w: CatWindfall, saw: CatSaw, i: number): void {
    const p = this.state.player;
    const side = this.sawSide(w);
    saw.from = side;
    saw.at = i;
    saw.t = 0;
    saw.goto = null;
    saw.pull = 0;
    p.pos = sawStand(w, i, side);
    p.facing = { x: -w.along.x * side, y: -w.along.y * side };
    p.moving = false;
    p.moveTarget = null;
    this.emit({ kind: 'snowcat', cue: 'tracks', at: { ...p.pos }, strength: 0.4 });
  }

  /** Tomas back in through the door: the Lead drives again. */
  private sawBack(): Result {
    const s = this.state;
    const c = this.hd.cat;
    const saw = c?.saw;
    if (!c || !saw) return no('No saw out');
    const w = c.windfalls[saw.windfall];
    c.saw = null;
    this.input = { x: 0, y: 0 };
    this.seatCat(s.cat.pos, snowcatHeading(s.cat.facing));
    s.tomas.status = 'In the back of the snowcat with Moxie';
    s.cat.status = w.cleared ? 'The way is open' : 'Stopped at a fallen tree';
    this.emit({ kind: 'vehicle', what: 'mount' });
    if (w.cleared) this.say('Tomas', 'Saw’s stowed. Drive!', 'good');
    else if (w.leg === 'up') this.say('Tomas', 'We’re not getting by that without the saw, Lead.', 'warn');
    else if (w.lane !== undefined) this.say('Tomas', 'It’s still across the gap, Lead. Nothing else gets us round that band.', 'warn');
    else this.say('Tomas', 'Your call. Round the tip is the sidehill over the Fang: blade down and keep her pointed uphill.', 'warn');
    return OK;
  }

  /** Tomas on foot at the windfall: walking, climbing over the trunk, the saw in a cut while he stands still, and the rounds off the way. */
  private stepSaw(dt: number): void {
    const s = this.state;
    const c = this.hd.cat as CatNightState;
    const saw = c.saw;
    if (!saw) return;
    const W = CAT_NIGHT.windfall;
    const F = SAW_FOOT;
    const w = c.windfalls[saw.windfall];
    saw.out += dt;
    // Over the trunk: a climb, hands on the bark and a leg over, not a walk through it.
    if (saw.hop) {
      saw.hop.t += dt;
      const k = Math.min(1, saw.hop.t / F.hop);
      s.player.pos = { x: saw.hop.from.x + (saw.hop.to.x - saw.hop.from.x) * k, y: saw.hop.from.y + (saw.hop.to.y - saw.hop.from.y) * k };
      s.player.moving = true;
      if (k >= 1) {
        saw.hop = null;
        saw.lean = 0;
        saw.from = this.sawSide(w);
        s.player.moving = false;
      }
      return;
    }
    if (saw.at === null) {
      const pushed = Math.hypot(this.input.x, this.input.y) > 0.5;
      // Walking to a mark: a push on the stick is his own way instead.
      if (saw.goto != null && pushed) {
        saw.goto = null;
        s.player.moveTarget = null;
      }
      const before = { ...s.player.pos };
      this.stepOnFoot(dt);
      // He never goes out of the lamps.
      const off = dist(s.player.pos, s.cat.pos);
      if (off > W.leash) s.player.pos = add(s.cat.pos, scale(sub(s.player.pos, s.cat.pos), W.leash / off));
      // The machine is solid: he walks round the blade, the belts and the cab, not through them.
      s.player.pos = outOfCatHull(s.player.pos, saw.cat, saw.heading);
      // And so is the trunk. Leaning into it a moment, he climbs over.
      const kept = offTheTrunk(w, s.player.pos, before);
      if (kept.blocked) {
        s.player.pos = kept.pos;
        saw.lean = kept.pushing ? (saw.lean ?? 0) + dt : 0;
        if ((saw.lean ?? 0) >= F.lean) {
          saw.hop = { from: { ...s.player.pos }, to: overTheTrunk(w, s.player.pos, kept.side), t: 0 };
          saw.goto = null;
          s.player.moveTarget = null;
          this.emit({ kind: 'snowcat', cue: 'tracks', at: { ...s.player.pos }, strength: 0.25 });
        }
      } else saw.lean = 0;
      if (saw.goto != null) {
        const stand = sawStand(w, saw.goto, this.sawSide(w));
        if (w.done[saw.goto]) saw.goto = null;
        else if (dist(s.player.pos, stand) <= F.arrive) this.startCut(w, saw, saw.goto);
        else if (!s.player.moveTarget) s.player.moveTarget = stand;
      }
      return;
    }
    // The saw in the trunk: he stays at the mark. Only a firm push on the stick takes it out of the cut.
    const pushed = Math.hypot(this.input.x, this.input.y) > 0.5;
    saw.pull = pushed ? (saw.pull ?? 0) + dt : 0;
    if ((saw.pull ?? 0) >= F.pull) {
      saw.at = null;
      saw.t = 0;
      saw.pull = 0;
      this.toast('The saw is out of the trunk: E to go back in', 'warn');
      return;
    }
    s.player.pos = sawStand(w, saw.at, saw.from ?? saw.side);
    s.player.moving = false;
    saw.t += dt;
    if (saw.t < W.cut) return;
    w.done[saw.at] = true;
    saw.at = null;
    saw.t = 0;
    this.emit({ kind: 'snowcat', cue: 'impact', at: { ...s.player.pos }, strength: 0.4 });
    const left = w.done.filter((d) => !d).length;
    if (left > 0) {
      this.toast(`Through! ${left} more ${left === 1 ? 'cut' : 'cuts'}`, 'info');
      return;
    }
    w.cleared = true;
    w.rounds = cutRounds(w, saw.side);
    this.emit({ kind: 'snowcat', cue: 'impact', at: { ...s.player.pos }, strength: 0.8 });
    this.toast('Cut through: back in the snowcat (E at the door), and shove the rounds off with the blade', 'good');
    this.say('Tomas', 'That’s it through. She’s in rounds: put the blade on them and shove them off. Coming in!', 'good');
    this.log('crew', `Tomas cut the fallen tree out of the way in ${Math.round(saw.out)} s.`);
  }

  private finishCat(): void {
    const hd = this.hd;
    const c = hd.cat as CatNightState;
    c.leg = 'done';
    c.scene = null;
    c.result = catNightResult(c);
    this.state.cat.status = 'On the valley road';
    this.log('crew', `On the valley road: ${c.result.up !== null ? `${pointClock(c.result.up)} up the East Road` : 'the storm stopped them on the East Road'}, ${pointClock(c.down)} home${c.runaways ? `, ${c.runaways} ${c.runaways === 1 ? 'runaway' : 'runaways'} on the steep` : ''}.`);
    this.finishTrip();
  }

  // =====================================================================================
  // Interactions, abilities, switching
  // =====================================================================================

  override currentInteraction(): Interaction | null {
    const s = this.state;
    const hd = this.hd;
    if (!this.leadAcceptsInput() || s.phase === 'debrief') return null;
    const good = (id: Interaction['id'], label: string): Interaction => ({ id, label, ok: true, reason: '' });
    const bad = (id: Interaction['id'], label: string, reason: string): Interaction => ({ id, label, ok: false, reason });
    if (hd.stage === 'helipad') {
      // One press a guest checks them in; one press at the aircraft boards everyone.
      const g = this.guestNear(HELI.reach, true);
      if (g) return good('heli-meet', `Check in ${g.name.split(' ')[0]}`);
      if (this.nearAircraft()) {
        const r = this.checkBoardNow();
        return r ? bad('heli-board', 'Board the helicopter', r) : good('heli-board', 'Board the helicopter');
      }
      return null;
    }
    if (s.player.mode === 'towing' && hd.extraction) {
      const lz = LANDING_ZONES[hd.extraction.lz];
      if (dist(s.player.pos, lz.pos) < EVAC.handoffRange) {
        if (hd.heli.at !== hd.extraction.lz) return bad('heli-handoff', 'Hand off to the flight crew', hd.heli.hold ? `Aircraft holding: ${hd.heli.hold}` : 'The aircraft is on its way');
        return good('heli-handoff', 'Hand off to the flight crew');
      }
      // The resort's snowcat and its helicopter pad are not out here: the tow ends at the landing zone.
      return null;
    }
    if (hd.cat && s.player.mode === 'snowcat') {
      if (hd.cat.scene) return null;
      if (s.cat.motion?.status === 'blocked') return good('recover-snowcat', 'Recover Snowcat');
      if (this.catWindfallInReach()) return Math.abs(s.cat.motion?.speed ?? 0) < 4 ? good('cat-saw', 'Tomas out with the saw') : bad('cat-saw', 'Tomas out with the saw', 'Stop the snowcat first');
      return null;
    }
    if (hd.cat?.saw) {
      const saw = hd.cat.saw;
      const w = hd.cat.windfalls[saw.windfall];
      if (saw.at !== null) return bad('cat-cut', 'Cutting', 'Hold still: the saw is in the trunk');
      if (saw.hop) return bad('cat-cut', 'Climbing over', 'Climbing over the trunk');
      if (dist(s.player.pos, saw.door) <= CAT_NIGHT.windfall.door) return good('cat-board', w.cleared ? 'Back in the snowcat' : 'Back in the snowcat, tree still across');
      if (sawMarkNear(w, saw.side, s.player.pos) !== null) return good('cat-cut', 'Cut the trunk');
      if (!w.cleared && saw.goto == null && nextSawMark(w, s.player.pos) !== null) return good('cat-cut', 'To the next mark and cut');
      if (saw.goto != null) return bad('cat-cut', 'Walking to the mark', 'Walking to the next mark');
      return null;
    }
    // On a rescue the Lead's hands are full already: standing at Moxie's mark is digging it.
    if (hd.point) return null;
    if (hd.stage === 'pickup' && this.nearAircraft()) {
      const r = this.checkBoardPickup();
      return r ? bad('heli-board-pickup', 'Board for the flight', r) : good('heli-board-pickup', 'Board for the flight');
    }
    if (this.moxieDay && this.rockInReach()) return good('heli-flag', 'Flag the rock');
    return super.currentInteraction();
  }

  override interact(): Result {
    if (this.hd.road?.scene || this.hd.cat?.scene) return this.skipScene();
    const action = this.currentInteraction();
    if (!action) return no('Nothing to do here');
    if (!action.ok) return no(action.reason);
    const g = this.guestNear(HELI.reach, action.id === 'heli-meet');
    switch (action.id) {
      case 'heli-meet':
        return g ? this.checkIn(g.id) : no('Nobody here');
      case 'heli-check': {
        const item = g && GEAR_CHECKS.find((c) => g.checks[c] === 'unchecked');
        return g && item ? this.checkGuest(g.id, item) : no('Nothing to check');
      }
      case 'heli-fix': {
        const item = g && GEAR_CHECKS.find((c) => g.checks[c] === 'fault');
        return g && item ? this.fixGuest(g.id, item) : no('Nothing to fix');
      }
      case 'heli-moxie':
        return this.readyMoxie();
      case 'heli-briefing':
        return this.takeBriefing();
      case 'heli-board':
        return this.boardNow();
      case 'heli-handoff':
        return this.handOff();
      case 'heli-board-pickup':
        return this.boardPickup();
      case 'heli-flag':
        return this.flagRock();
      case 'cat-saw':
        return this.sawOut();
      case 'cat-cut':
        return this.sawCut();
      case 'cat-board':
        return this.sawBack();
      default:
        return super.interact();
    }
  }

  /**
   * The rescue tools travel with the Lead and Moxie: her search and recall, and the Echo Probe. The resort's own
   * (patrol charges, the ridge cannon, the drone, the snowcat, the resort helicopter call) stay at the resort.
   */
  override abilities(target?: ZoneId | null): AbilityStatus[] {
    // With no transceivers under the snow there is nothing for a probe to hear, and Moxie needs no sending.
    if (this.pointDay) return super.abilities(target ?? null).map((a) => ({ ...a, ok: false, active: false, reason: HELI_TOOLS.has(a.id) ? 'No transceivers under the snow: only Moxie can find them' : RESORT_ONLY }));
    return super.abilities(target ?? null).map((a) => (HELI_TOOLS.has(a.id) ? a : { ...a, ok: false, active: false, reason: RESORT_ONLY }));
  }

  override characterSwitchBlock(): string | null {
    const hd = this.hd;
    if (hd.leadAboard || hd.moxieAboard) return 'Everyone is in the helicopter';
    if (hd.road?.scene || hd.cat?.scene) return 'Not now';
    if (hd.cat?.saw) return 'Moxie stays in the snowcat while Tomas clears the tree';
    if (hd.cat && hd.stage !== 'descent') return 'The Lead is driving, and Moxie is in the back';
    if (hd.road?.chase) return 'Moxie is after squirrels: three up trees and she will ride again';
    if (hd.road && hd.stage !== 'descent') return 'The Lead is driving, and Moxie is holding on';
    if (hd.point) {
      // On the debris either of them is the player's at any moment, sled or no sled.
      if (hd.stage !== 'descent') return 'Switch once you are on the snow';
      return this.state.paused ? 'Resume play to switch characters' : null;
    }
    if (hd.stage === 'helipad' || hd.stage === 'results') return 'Switch once you are on the mountain';
    if (hd.stage !== 'descent' && !(this.hunting && hd.stage === 'pickup')) return this.moxieDay ? 'Switch once you are both on the snow' : 'Wait for the group to be on the snow';
    if (hd.freeride.fatal) return 'The expedition has ended';
    return super.characterSwitchBlock();
  }

  override checkMoxieSearch(target: Vec | null): string | null {
    if (this.pointDay) return 'Moxie has point: she is searching already';
    if (this.hd.stage !== 'descent') return 'Moxie works on the mountain';
    return super.checkMoxieSearch(target);
  }

  // The resort's machines and explosives stay at the resort. The calls are refused here as well as greyed in the
  // dock, so no path round the HUD reaches them.
  override launchDrone(_zoneId: ZoneId | null): Result {
    return no(RESORT_ONLY);
  }

  override callSnowcat(): Result {
    return no(RESORT_ONLY);
  }

  override fireCannon(_zoneId: ZoneId): Result {
    return no(RESORT_ONLY);
  }

  override useCharge(): Result {
    return no(RESORT_ONLY);
  }

  override checkCallHelicopter(): string | null {
    return 'The aircraft is called with the patient packaged';
  }

  /**
   * Where Moxie ranges next on her own: the middle of the search area and a ring round it, from what the crew can
   * see (the area dispatch drew and the patches marked as worked), nearest first. Nothing here knows the burial.
   */
  protected override resumePockets(area: { center: Vec; radius: number }): Vec[] {
    const s = this.state;
    const worked = s.search.markers.filter((m) => m.kind === 'cleared').map((m) => m.center);
    const spots: Vec[] = [{ ...area.center }];
    const ring = area.radius * 0.65;
    for (let i = 0; i < 6; i++) spots.push(add(area.center, { x: Math.cos((i * Math.PI) / 3) * ring, y: Math.sin((i * Math.PI) / 3) * ring }));
    const from = s.moxie.pos;
    return spots
      .filter((p) => walkable(p) && !worked.some((w) => dist(w, p) < MOXIE.pocketWorked * 0.6))
      .sort((a, b) => dist(a, from) - dist(b, from));
  }

  /** The ground Moxie and the Lead may walk on during a response: the whole mountain, rock aside. */
  protected override dogGroundOpen(): boolean {
    return true;
  }

  protected override responseGroundOpen(): boolean {
    return true;
  }

  // =====================================================================================
  // The tick
  // =====================================================================================

  private skyNow(region: RegionId): HeliSky {
    if (region === 'titan' && this.hd.titan) return titanSky(this.hd.titan.run, this.hd.tripSeconds);
    const base = heliSky(this.scenario.seed, region, this.hd.tripSeconds);
    const point = this.hd.point;
    if (!point) return base;
    const cat = this.hd.cat;
    // The morning after: the storm has blown itself out.
    if (cat && cat.morning > 0) return { label: 'Clear and very cold', windKmh: 6, visibility: 1, ceiling: base.ceiling, snowRate: 0, cloudCover: 0.12 };
    // The last of the afternoon with a storm coming in: over the Wild Mountain it is the rescue's own weather.
    if (region === 'resort') return { ...base, label: 'Snow coming in', visibility: 0.8, snowRate: 0.3, cloudCover: 0.9, windKmh: Math.min(base.windKmh, 24) };
    const st = point.storm;
    return { label: stormWords(st), windKmh: st.windKmh, visibility: st.sight, ceiling: base.ceiling, snowRate: st.snow, cloudCover: 0.9 + 0.1 * st.k };
  }

  /** In the aircraft Moxie's bark is the news that she has seen the slide; on the snow it is only a bark. */
  override setDogInput(input: DogInput): void {
    if (this.pointDay) {
      if (input.bark && !this.barkHeld && this.hd.point?.phase === 'air-search') this.spotSlide();
      if (input.investigate && !this.digHeld) this.digPress = true;
      this.digHeld = !!input.investigate;
      this.dogStick = Math.hypot(input.x, input.y);
    }
    this.barkHeld = !!input.bark;
    super.setDogInput(input);
  }

  override step(dt: number): void {
    // A replay on screen holds the day still: no clock, no riding, nobody moves till it is over.
    const replay = this.hd.replay;
    if (replay?.on) {
      if (!this.state.paused && this.state.phase !== 'debrief') {
        replay.left -= Math.min(0.5, Math.max(0, dt));
        if (replay.left <= 0) this.hd.replay = null;
      }
      return;
    }
    // The step runs on the party's mountain; whatever the caller had entered is put back after.
    const before = activeTerrain();
    enterRegion(regionTerrain(this.hd.region));
    try {
      super.step(dt);
    } finally {
      enterRegion(before);
    }
  }

  protected override tick(dt: number): void {
    const s = this.state;
    const hd = this.hd;
    enterRegion(regionTerrain(hd.region));
    s.clock.shift += dt;
    s.clock.phaseElapsed += dt;
    if (s.clock.incidentRunning && s.clock.incident !== null) s.clock.incident += dt;
    s.search.pingCooldown = Math.max(0, s.search.pingCooldown - dt);
    s.search.digCooldown = Math.max(0, s.search.digCooldown - dt);
    hd.tripSeconds += dt;
    this.stepReplayCue(dt);
    hd.hour = hd.titan ? TITAN_DAY.dawn + hd.tripSeconds * TITAN_DAY.hoursPerSecond : hd.cat ? (hd.cat.morning > 0 ? CAT_NIGHT.dawn + hd.cat.down * CAT_NIGHT.hoursPerSecond : CAT_NIGHT.hour + (hd.point?.seconds ?? 0) * CAT_NIGHT.hoursPerSecond)
      : hd.point ? POINT.hour + hd.tripSeconds * POINT.hoursPerSecond : tripHour(hd.tripSeconds);
    if (hd.cat) this.stepCatClock(dt);
    else if (hd.road) this.stepRoadClock(dt);
    else this.stepPointClock(dt);
    hd.skies = { resort: this.skyNow('resort'), wild: this.skyNow('wild'), ...(hd.titan ? { titan: this.skyNow('titan') } : {}) };
    hd.lzs = landingZoneStatus(hd.skies.wild);
    const sky = hd.region === 'titan' && hd.skies.titan ? hd.skies.titan : hd.region === 'wild' || hd.region === 'river' ? hd.skies.wild : hd.skies.resort;
    s.weather = { label: sky.label, windKmh: sky.windKmh, ceiling: !this.roadDay && !this.catDay && sky.visibility >= HELI_LIMITS.visibility ? 'flyable' : 'grounded', snowRate: sky.snowRate, visibility: sky.visibility, cloudCover: sky.cloudCover };
    this.snow.setWind(sky.windKmh);

    this.stepCraft(dt);
    if (hd.titan) this.stepTitanBoard(dt);
    else if (this.tomasDay && this.routeBoardOpen && hd.route === null) this.tomasPicks();
    else if (this.moxieDay && this.routeBoardOpen && hd.route === null) this.huntPicks();
    else if (this.routeBoardOpen) hd.routes = routeOptions(this.guestsForRoutes(), hd.recon, hd.skies.wild, hd.authorised);

    switch (hd.stage) {
      case 'helipad':
        this.stepHelipad(dt);
        break;
      case 'flight-out':
        if (hd.titan?.scene?.id === 'board') this.stepTitanBoarding(dt);
        else if (!hd.leadAboard || !this.allAboardOrBoarding()) {
          if (this.stepBoarding(dt) && !this.flying) this.planOutbound();
        } else if (!this.flying && hd.heli.at === 'valley-lz') this.planOutbound();
        break;
      case 'drop': {
        // Nobody steps out until the skids are down on the bench.
        const dropAt: PadId = hd.point ? 'slide-lz' : hd.titan?.pad ?? 'summit-lz';
        if (hd.heli.at !== dropAt || hd.heli.phase !== 'landed') break;
        this.stepUnloading(dt);
        if (!hd.leadAboard && hd.guests.every((g) => g.mode !== 'unloading' && g.mode !== 'walking') && this.clearOfDoor()) {
          if (hd.point) this.startRescue();
          else this.startDescent();
        }
        break;
      }
      case 'descent':
        if (hd.road) this.stepWells(dt);
        else if (hd.point) this.stepRescue(dt);
        else if (!this.holdForReveal(dt)) this.stepDescent(dt);
        break;
      case 'road-out':
      case 'road-back':
        this.stepRoad(dt);
        break;
      case 'cat-up':
      case 'cat-down':
        if (hd.titan) this.stepTitanCat(dt);
        else this.stepCatDrive(dt);
        break;
      case 'lodge':
        // At the patio table nobody walks off: lunch is the scene.
        if (hd.titan?.scene?.id === 'lunch') break;
        this.stepOnFoot(dt);
        this.stepMoxie(dt);
        break;
      case 'pickup':
        this.stepOnFoot(dt);
        this.stepMoxie(dt);
        if (this.hunting) this.stepHunt(dt);
        break;
      case 'complete':
        // On Titan Mountain Moxie runs back to the Lead at the foot first; nobody boards anything until she is there.
        // Then, with the way on the player's to choose, they wait at the foot: only the copter to the top boards them.
        if (hd.titan?.regroup) this.stepTitanRegroup(dt);
        else if (!this.titanChoosing()) this.stepBoarding(dt);
        if (this.moxieDay) this.stepHunt(dt);
        break;
      case 'return-flight':
        // Off Titan Mountain they climb in on the pad first; the rotor holds till they are all in.
        if (this.boardingHome && this.stepBoarding(dt)) this.boardingHome = false;
        if (hd.heli.at === 'helipad' && hd.heli.phase !== 'cruise') {
          this.stepUnloading(dt);
          if (!hd.leadAboard && hd.guests.every((g) => g.mode !== 'unloading' && g.mode !== 'walking')) this.finishTrip();
        }
        break;
      default:
        break;
    }
    this.pinAboard();
    this.syncGuests();
  }

  private allAboardOrBoarding(): boolean {
    return this.allAboard();
  }

  private stepHelipad(dt: number): void {
    const hd = this.hd;
    // Guests make their own way to the pad.
    for (const [i, g] of hd.guests.entries()) {
      if (this.pointDay || (g.mode !== 'arriving' && g.mode !== 'waiting')) continue;
      if (hd.tripSeconds < this.defs[i].arrivesAfter) continue;
      const spot = add(HELIPAD.muster, { x: (i - 1.5) * 16, y: (i % 2) * 10 });
      if (dist(g.pos, spot) > 1) {
        g.pos = this.walk(g.pos, spot, dt);
        g.facing = normalize(sub(spot, g.pos));
      } else g.facing = normalize(sub(HELIPAD.pos, g.pos));
    }
    this.stepOnFoot(dt);
    this.stepMoxie(dt);
    if (this.moxieDay || this.pointDay) this.stepMoxiePad(dt);
  }

  private stepOnFoot(dt: number): void {
    const s = this.state;
    if (s.control.owner !== 'lead') return;
    const before = s.player.pos;
    if (s.player.mode === 'ski') this.ridePlayer(dt);
    else this.movePlayer(dt);
    this.keepLeadOnOpenGround(before);
    this.stepChannel(dt);
  }

  private stepMoxie(dt: number): void {
    const s = this.state;
    const p = s.player;
    // On the descent, following on her own, Moxie is the sweep: she keeps behind the last guest, not at the Lead's
    // heel, so nobody at the back is ever out of sight of the team. Sent to search, she goes where she is sent.
    const sweep = this.sweepAnchor();
    // After a squirrel on her day off, it is the squirrel she closes on, the way she closes on a heel.
    const quarry = this.quarryAnchor();
    // Before either: the Lead on a line over a lethal cliff, and her racing to stand across it.
    const guard = this.cliffGuard(dt);
    const anchor = guard ?? quarry;
    const from = { ...s.moxie.pos };
    this.stepMoxieControl(dt, {
      playerPos: anchor?.pos ?? sweep?.pos ?? p.pos, playerFacing: anchor?.facing ?? sweep?.facing ?? p.facing, playerMode: anchor ? 'foot' : p.mode, catPos: s.cat.pos,
      truth: this.moxieTruth(),
      emit: (e) => this.emit(e),
      say: (text) => this.say('Moxie', text, 'dog'),
      mark: (kind, center, radius, label, personId) => this.addMarker(kind, center, radius, label, undefined, personId),
      onAlert: (personId) => {
        this.locate(personId, 'moxie');
        s.facts.moxieAlertAt ??= s.clock.shift;
        const record = this.hd.incidents.find((i) => i.personId === personId);
        if (record) record.located = 'moxie';
        this.log('search', `Moxie alerted on ${s.people[personId]?.name ?? 'the missing guest'}.`);
      },
      onInterest: () => {
        s.facts.moxieInterests++;
      },
    });
    this.stepMoxieResume();
    // Her heel step stops short of the slot; cutting the Lead off she takes the last of it, onto his line.
    const g = this.hd.guard;
    if (guard && g) {
      const gap = dist(s.moxie.pos, g.stand);
      if (gap > 0.5 && gap < 40) {
        s.moxie.pos = add(s.moxie.pos, scale(sub(g.stand, s.moxie.pos), Math.min(1, (MOXIE.speedHeel * dt) / gap)));
        s.moxie.moving = true;
      }
      if (g.state === 'holding' && dist(s.moxie.pos, p.pos) > 1) s.moxie.facing = normalize(sub(p.pos, s.moxie.pos));
    }
    this.stepMoxieMoves(from, dt);
    if (sweep && s.moxie.state === 'heel') s.moxie.cue = `Sweeping behind ${sweep.name}`;
    if (quarry && s.moxie.state === 'heel') s.moxie.cue = quarry.cue;
    if (this.hd.guard && s.moxie.state === 'heel') s.moxie.cue = guard?.cue ?? `Barking: the Lead is heading for ${this.hd.guard.cliff}`;
  }

  /**
   * The Lead riding a line that runs over the lip of a lethal cliff, with Moxie following on her own: she barks it,
   * every second or so, and if she can be there first she runs to stand across his line on the safe side of the lip.
   * Riding into her there he checks hard, down to a crawl, once at that cliff; at the same lip again soon after, she
   * barks and stands but the line is his. Returns where she runs to, as a heel anchor, while she cuts him off.
   */
  private cliffGuard(dt: number): { pos: Vec; facing: Vec; cue: string } | null {
    const s = this.state;
    const hd = this.hd;
    const p = s.player;
    const m = s.moxie;
    const ride = p.ride;
    const on = hd.stage === 'descent' && s.control.owner === 'lead' && p.mode === 'ski' && !!ride && !hd.freeride.fatal
      && !hd.replay && !hd.tumble && !hd.titan?.stuck && !m.aboard && !hd.moxieAboard && (m.state === 'heel' || m.state === 'returning');
    if (!on || !ride) {
      this.leadDrift = null;
      this.guardClear = 0;
      hd.guard = null;
      return null;
    }
    this.leadDrift = driftLine(this.leadDrift, ride.heading, ride.speed, dt);
    const threat = lineOverCliff(p.pos, this.leadDrift);
    const was = hd.guard;
    const now = s.clock.shift;
    const anchor = (g: MoxieGuard) => g.state === 'warning' ? null : {
      // The heel slot sits 44 behind and 26 to the side of what she follows, facing east: offset so the slot is the stand.
      pos: add(g.stand, { x: 44, y: -26 }), facing: { x: 1, y: 0 },
      cue: g.state === 'holding' ? `Across the Lead's line above ${g.cliff}: barking the Lead off it` : `Racing to cut the Lead off above ${g.cliff}`,
    };
    const bark = () => {
      if (now - this.guardBarkAt < CLIFF_GUARD.bark) return;
      this.guardBarkAt = now;
      m.barkAge = 0;
      this.emit({ kind: 'moxie', cue: 'bark' });
    };
    if (!threat) {
      if (!was) return null;
      // Slowed to a crawl by her the line reads clear, but the Lead is still at the lip: she stays, and barks, until
      // the Lead turns away or is clear of it.
      const held = this.holdBack(was, ride, p.pos, m.pos);
      this.guardClear = held ? 0 : this.guardClear + dt;
      if (this.guardClear >= CLIFF_GUARD.clear) {
        hd.guard = null;
        this.guardClear = 0;
        return null;
      }
      if (held) bark();
      return anchor(was);
    }
    this.guardClear = 0;
    const his = Math.max(CLIFF_GUARD.least, Math.hypot(this.leadDrift.x, this.leadDrift.y));
    const same = was?.id === threat.cliff.id;
    const keep = same && was?.state === 'holding' && dist(was.stand, threat.stand) < CLIFF_GUARD.shift;
    const stand = keep && was ? was.stand : threat.stand;
    const state: MoxieGuard['state'] = keep || dist(m.pos, stand) <= CLIFF_GUARD.planted ? 'holding'
      : canCutOff(threat, m.pos, MOXIE.speedHeel, his) || (same && was?.state === 'cutting') ? 'cutting' : 'warning';
    const g: MoxieGuard = { id: threat.cliff.id, cliff: threat.cliff.name, state, stand, lip: threat.lip, gap: dist(p.pos, threat.lip), checked: (same && was?.checked) || false };
    hd.guard = g;
    if (!was) {
      this.say('Moxie', 'WOOF! WOOF! WOOF!', 'dog');
      this.log('tour', `Moxie barked the Lead off a line over ${threat.cliff.name}.`);
    }
    bark();
    // Planted across the line, she is in the way: riding into her the Lead checks hard, a hockey stop the first time at
    // this cliff, skis swung across along the lip toward its nearer end, where it rolls out and is the way round.
    const checkedAt = this.guardChecks.get(threat.cliff.id) ?? -Infinity;
    if (state === 'holding' && !g.checked && !ride.air && now - checkedAt >= CLIFF_GUARD.again && dist(p.pos, m.pos) <= CLIFF_GUARD.check) {
      g.checked = true;
      this.guardChecks.set(threat.cliff.id, now);
      const edge = threat.cliff.edge;
      const hit = closestPointOnPolyline(threat.lip, edge);
      const end = hit.along < polylineLength(edge) / 2 ? edge[0] : edge[edge.length - 1];
      const across = { x: -threat.cliff.toward.y, y: threat.cliff.toward.x };
      const way = (end.x - threat.lip.x) * across.x + (end.y - threat.lip.y) * across.y >= 0 ? across : scale(across, -1);
      ride.heading = Math.atan2(way.y, way.x);
      ride.speed = Math.min(ride.speed, CLIFF_GUARD.slowTo);
      ride.braking = 1;
      this.leadDrift = scale(way, ride.speed);
      this.emit({ kind: 'freeride', cue: 'cliff', strength: 1 });
      this.say('Moxie', `Woof! — Moxie cuts across your line above ${threat.cliff.name}: you check hard beside her.`, 'warn');
      this.log('tour', `Moxie cut the Lead off above ${threat.cliff.name}: the Lead checked hard beside her.`);
    } else this.holdBack(g, ride, p.pos, m.pos);
    return anchor(g);
  }

  /**
   * Moxie planted across the Lead's line, and the Lead beside her in the strip between where she stands and the lip,
   * skis pointed at it: she is in the way, and the Lead gets no faster than a crawl. Pointed along the lip or away from
   * it, or out from beside her, the Lead is free. True when it held the Lead back.
   */
  private holdBack(g: MoxieGuard, ride: RideState, lead: Vec, dog: Vec): boolean {
    if (g.state !== 'holding' || ride.air || dist(lead, dog) > CLIFF_GUARD.reach) return false;
    const cliff = cliffsHere().find((c) => c.id === g.id);
    const at = cliff ? readCliff(cliff, lead) : null;
    if (!cliff || !at || -at.beyond > CLIFF_GUARD.stand + CLIFF_GUARD.check) return false;
    if (Math.cos(ride.heading) * cliff.toward.x + Math.sin(ride.heading) * cliff.toward.y < CLIFF_GUARD.facing) return false;
    ride.speed = Math.min(ride.speed, CLIFF_GUARD.slowTo);
    return true;
  }

  /**
   * Following the group down on her own, Moxie takes the moguls and lips in her way as a leap, and every so often
   * dives into the powder and comes up a metre or so on, in stride with the group. Played, she does both herself
   * (see moxie-player.ts): this is only while the Lead has the controls.
   */
  private stepMoxieMoves(from: Vec, dt: number): void {
    const s = this.state;
    const m = s.moxie;
    const following = this.hd.stage === 'descent' && s.control.owner === 'lead' && (m.state === 'heel' || m.state === 'returning')
      && !m.aboard && !this.hd.moxieAboard;
    if (!following) {
      this.dogMove = null;
      // Played, her height is her own driver's to publish (see moxie-player.ts).
      if (s.control.owner !== 'moxie') m.height = 0;
      return;
    }
    let moved = dist(from, m.pos);
    const dir = moved > 0.01 ? scale(sub(m.pos, from), 1 / moved) : m.facing;
    if (!this.dogMove && moved > 0.01 && dt > 0) {
      const speed = moved / dt;
      // The whole mountain is hers to cross (see dogGroundOpen), but never a leap or a dive toward a cliff's edge.
      const allowed = (p: Vec) => !lethalCliffAt(p) && (cliffMargin(p)?.gap ?? Infinity) > 60;
      const lip = crossedFeature(from, m.pos, dir, speed, true);
      const leap = lip ? leapClear(from, dir, speed, allowed, MOXIE.girth, lip) : null;
      if (lip && leap) {
        this.dogMove = startLeap(from, leap.vertical, lip.id);
        this.matchJump(lip.id, 'moxie');
      }
      // Never a dive into a lip she would leap off instead: the road's berm, a pillow, a mogul just ahead.
      else if (s.clock.shift >= this.dogDiveAt && !featureAhead(m.pos, dir, Math.max(30, speed * 0.9))?.dog
        && diveClear(m.pos, dir, speed, (p) => this.snow.surfaceAt(p), allowed, MOXIE.girth)) {
        this.dogMove = startDive();
        this.dogDiveAt = s.clock.shift + stream(this.scenario.seed, `moxie-dive-${this.dogDives++}`).range(5, 10);
      }
    }
    if (this.dogMove) {
      // Under the snow the powder holds her back: she covers less of the way this step, and catches up after.
      const cap = moveSpeedCap(this.dogMove) * dt;
      if (moved > cap) {
        m.pos = add(from, scale(dir, cap));
        moved = cap;
      }
      const step = stepMove(this.dogMove, m.pos, moved, dt);
      if (step.entered) this.emit({ kind: 'moxie-motion', cue: 'dive' });
      if (step.surfaced) this.emit({ kind: 'moxie-motion', cue: 'surface' });
      if (step.done) {
        if (this.dogMove.kind === 'leap' && this.dogMove.distance > 5) s.control.moxie.featureJumps++;
        this.dogMove = null;
        this.emit({ kind: 'moxie-motion', cue: 'land' });
      }
    }
    m.height = this.dogMove ? moveHeight(this.dogMove, m.pos) : 0;
  }

  /** Where Moxie sweeps from: the last guest on the Lead's track, while the Lead has the controls on the descent. */
  private sweepAnchor(): { pos: Vec; facing: Vec; name: string } | null {
    const s = this.state;
    if (this.hd.stage !== 'descent' || s.control.owner !== 'lead' || s.moxie.state !== 'heel' || this.tomasDay) return null;
    const active = this.activeGuests();
    if (!active.length) return null;
    const last = active.reduce((a, b) => (this.riders[b.id].arc < this.riders[a.id].arc ? b : a));
    return { pos: last.pos, facing: last.facing, name: last.name.split(' ')[0] };
  }

  private stepDescent(dt: number): void {
    const s = this.state;
    const hd = this.hd;
    const before = { ...s.player.pos };
    if (s.control.owner === 'lead') {
      if (s.player.mode === 'towing' || s.player.mode === 'foot') {
        this.movePlayer(dt);
        this.keepLeadOnOpenGround(before);
      } else if (s.player.hike) this.hikePlayer(dt);
      else if (this.stepTitanStuck(dt)) {
        // In a tree well or the creek, digging or climbing out.
      } else if (this.stepLeadTumble(dt)) {
        // Tumbling down the snow after a crash at speed.
      } else if (!hd.freeride.fatal) {
        const was = { speed: s.player.ride?.speed ?? 0, air: s.player.ride?.air?.duration ?? 0 };
        const out = this.ridePlayer(dt, 1);
        this.leadRode(out);
        this.cueReplay(out, was);
        this.watchTitanHazards();
      }
      this.stepChannel(dt);
    } else if (!this.stepTitanStuck(dt)) {
      this.driveInactiveLead(dt);
    }
    if (s.player.mode === 'ski' || s.player.mode === 'towing') this.pushTrail(s.player.pos);
    this.watchLead(dt);
    if (hd.freeride.fatal) return;
    this.stepPatient(dt);
    if (this.tomasDay) this.rideTomas(dt);
    else this.stepGuests(dt);
    if (hd.freeride.fatal) return;
    if (!this.tomasDay && !this.moxieDay) this.stepStops();
    const moxieBefore = { ...s.moxie.pos };
    this.stepMoxie(dt);
    if (this.titanDay) this.moxieToWell(dt);
    // Moxie is never hurt and never falls: the lip of a lethal cliff is as far as she goes.
    if (lethalCliffAt(s.moxie.pos)) s.moxie.pos = moxieBefore;
    if (this.tomasDay) {
      this.stepKeepUp();
      // Both missions run at once: Tomas's chase, and Moxie's squirrels (on the Wild Mountain, any she trees on the way
      // down count toward her fifteen at the foot).
      if (this.hunting) this.stepHunt(dt);
    } else if (this.moxieDay) {
      this.stepHunt(dt);
    } else {
      this.measureGroup(dt);
      this.stepPickup();
    }
    const run = hd.current;
    if (run) {
      run.distance += dist(before, s.player.pos);
      run.topSpeed = Math.max(run.topSpeed, s.player.ride?.speed ?? 0);
      const h = elevation(s.player.pos.x, s.player.pos.y);
      run.highest = Math.max(run.highest, h);
      run.lowest = Math.min(run.lowest, h);
      if (this.moxieLast) run.moxieDistance += dist(this.moxieLast, s.moxie.pos);
      this.moxieLast = { ...s.moxie.pos };
    }
    // An extraction landing zone the weather has shut: the next one down that is open.
    if (hd.extraction && hd.lzs[hd.extraction.lz] && hd.extraction.lz !== LAST_RESORT_LZ) {
      const next = this.chooseExtractionLz(s.player.pos);
      if (next !== hd.extraction.lz) {
        hd.extraction.lz = next;
        hd.extraction.status = `Weather shut the zone: tow to ${LANDING_ZONES[next].name}`;
        this.setWaypoint(LANDING_ZONES[next].pos, `${LANDING_ZONES[next].name} · landing zone`);
        this.say('Kai', `Can’t get in there now. ${LANDING_ZONES[next].name} instead.`, 'warn');
        this.callExtraction();
      }
    }
  }

  /** The renderer's and the HUD's view of the guests: everyone drawn where they are, nobody drawn who is in a seat or under the snow. */
  /**
   * The shared helicopter every view already draws, set from the aircraft when it is over the party's mountain: on
   * the ground, or in the air at its height. Over the other mountain, or between them, it is not drawn here.
   */
  private syncAircraftView(): void {
    const s = this.state;
    const h = this.hd.heli;
    const here = h.region === this.hd.region;
    s.heli.state = !here ? 'gone' : h.agl < 1 ? 'landed' : 'inbound';
    s.heli.pos = { ...h.pos };
    s.heli.altitude = here ? clamp(h.agl / AIRCRAFT_DRAW_HEIGHT, 0, 1) : 0;
    s.heli.status = h.status;
  }

  private syncGuests(): void {
    this.syncAircraftView();
    const s = this.state;
    const hd = this.hd;
    s.guests = hd.guests.map((g) => ({
      id: g.id,
      pos: { ...g.pos },
      // On foot and going somewhere (to the door, off it, up a rise) is drawn as walking, gear carried: 'skiing' with
      // `hiking` is the walking figure. Standing about is 'waiting'.
      // Waiting a turn at the door to get out, still in a seat, is still aboard: not on the snow under the cabin.
      state: g.mode === 'seated' || (g.mode === 'unloading' && g.seat !== null) || g.mode === 'buried' || g.mode === 'patient' || g.mode === 'evacuated' || g.region !== hd.region ? 'away'
        // On a rescue Tomas is on foot the whole time, standing or not: the walking figure, with whatever his hands are doing.
        : g.mode === 'riding' || g.mode === 'boarding' || g.mode === 'unloading' || g.mode === 'walking' || g.mode === 'arriving' || (hd.point && g.mode === 'ready') ? 'skiing'
          : g.mode === 'held' ? 'held' : 'waiting',
      variant: g.outfit,
      outfit: g.outfit,
      look: g.look,
      facing: { ...g.facing },
      kind: g.kind,
      lean: this.riders[g.id].ride?.lean ?? 0,
      carve: 0,
      edge: this.riders[g.id].ride?.edge ?? 0,
      air: g.mode === 'riding' && this.riders[g.id].ride?.air
        ? guestAir(this.riders[g.id].ride as RideState)
        : undefined,
      hiking: g.mode === 'walking' || g.mode === 'waiting' || g.mode === 'arriving' || g.mode === 'boarding' || g.mode === 'unloading' || g.mode === 'ready',
      work: hd.point ? this.crewWork(hd.point.rescuers.tomas) : g.id === 0 && hd.titan?.stuck?.tomas === 'digging' && hd.titan.stuck.found ? 'dig' : undefined,
    }));
  }

  /** What a rescuer's hands are doing, for whoever draws them: on a rescue nobody is carrying a board about. */
  private crewWork(r: Rescuer): 'dig' | 'pack' | 'tow' | 'free' {
    return r.task === 'dig' ? 'dig' : r.task === 'pack' ? 'pack' : r.carrying !== null ? 'tow' : 'free';
  }

  /** Readable run figures for panels. */
  static runLines(run: HeliRunStats): { label: string; value: string }[] {
    return [
      { label: 'Route', value: run.name },
      { label: 'Vertical', value: metresText(run.vertical) },
      { label: 'Distance', value: metresText(run.distance, 10) },
      { label: 'Time', value: `${Math.floor(run.seconds / 60)}:${String(Math.round(run.seconds % 60)).padStart(2, '0')}` },
      { label: 'Top speed', value: `${Math.round(run.topSpeed * 0.72)} km/h` },
      { label: 'Regroups', value: `${run.regroups}${run.regroupsMissed ? ` · ${run.regroupsMissed} missed` : ''}` },
      { label: 'Guests down', value: `${run.guestsDown} of ${run.guestsStarted}` },
      { label: 'Incidents', value: String(run.incidents) },
      { label: 'Moxie ran', value: metresText(run.moxieDistance, 10) },
    ];
  }
}

export function isHeliDrop(sim: MissionSim): sim is HeliDropSim {
  return sim instanceof HeliDropSim;
}

/** For tests: how far the route still runs from a point. */
export function routeRemaining(id: WildRouteId, p: Vec): number {
  const line = WILD_ROUTES[id].line;
  return polylineLength(line) - closestPointOnPolyline(p, line).along;
}

export { length as vecLength };

/**
 * Which way a tumble goes on from `at`, going `dir`: straight on over open snow, and off round whatever it went
 * into, wheeling past the side of it the rider was already leaning toward and on down the hill.
 */
function tumbleAway(at: Vec, dir: Vec): Vec {
  const near = nearestObstacle(at, OBSTACLE.rider + 8);
  if (!near) return dir;
  const o = near.obstacle.pos;
  const d = Math.hypot(at.x - o.x, at.y - o.y) || 1;
  const n = { x: (at.x - o.x) / d, y: (at.y - o.y) / d };
  const side = -n.y * dir.x + n.x * dir.y >= 0 ? 1 : -1;
  const along = { x: -n.y * side, y: n.x * side };
  // Off round it, a little away from it, and never back up the hill.
  const out = { x: along.x + n.x * 0.35, y: along.y + n.y * 0.35 + 0.25 };
  const l = Math.hypot(out.x, out.y) || 1;
  return { x: out.x / l, y: out.y / l };
}
