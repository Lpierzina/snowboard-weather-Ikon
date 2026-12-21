// TITAN MOUNTAIN — AN EXTREME DAY WITH TOMAS. The rules of the day that are Titan's own, as plain data and pure
// functions; heli-drop.ts runs them, as it runs the Tomas chase and Moxie's squirrels.
//
// The day: first light, the Lead, Tomas and Moxie lift off the resort pad and fly two valleys east (the dawn flight is
// the cut-scene). Over the face Kai opens the pad board: whichever pads the morning wind allows, and the one they
// choose. Then two missions at once, down to the snowcat at the foot: chase Tomas, hitting his jumps and his cliffs,
// and at the finish be no more than five seconds behind him; and Moxie trees 30 squirrels in 10 minutes. Both done,
// the snowcat that is waiting at the foot drives up the road to Titan Lodge, plowing it, Tomas and Moxie in the back.
// From the lodge they ski again or fly to the top again: run two, Tomas faster, and Moxie 35 squirrels in 8 minutes.
//
// Nothing here is drawn and nothing here moves anyone. It says what is open, what the goals are, what a tree well
// or the creek does to the Lead, and how the road is plowed.

import type { Vec } from './geometry';
import type { HeliSky } from './heli-drop-plan';
import { HELI_LIMITS } from './heli-drop-plan';
import { stream } from './rng';
import { TITAN_PADS, TITAN_ROAD, TITAN_TOP_PADS, titanRoadAt, titanRoadPoint, type TitanPadId } from './titan-mountain';

/** Tunable. Times are seconds on the shift clock; speeds world units a second (× 0.72 is km/h). */
export const TITAN_DAY = {
  /** The hour Kai lifts off the resort pad: first light, and the hours each second of the day is worth. */
  dawn: 6.35,
  hoursPerSecond: 1 / 300,
  /**
   * Kai's fuel for another try at the first run (up from the foot, the board, the drop and down again) and for the
   * flight home from the foot, as measured: a try is offered only with both and the reserve left after them.
   */
  fuel: { retry: 60, home: 18 },
  /**
   * Each run's missions: Moxie's count and her clock; Tomas's pace against his Wild Mountain pace, and his tuck
   * against an expert's (`RideInput.tuckBoost`), which is where his speed in the timber comes from: there the snow,
   * not his nerve, sets how fast anyone goes, and his tuck sheds more of the air than anyone's.
   */
  runs: [
    { goal: 30, seconds: 600, pace: 1.1, tuck: 1.1 },
    { goal: 35, seconds: 480, pace: 1.25, tuck: 1.1 },
  ],
  /**
   * Squirrels planted in the timber down the whole line for each one she has to tree, and the white ones out on the
   * open snow. Most of her count is near the foot (`foot`), so a Lead who rides the top fast costs her nothing.
   */
  perGoal: 1,
  onFields: 10,
  /**
   * Squirrels planted in the timber above the snowcat, for the dog the player is handed once the Lead is down: this
   * share of the run's count, over this much of the bottom of the line.
   */
  foot: 0.9,
  footReach: 3600,
  /**
   * How much harder a landing Tomas and the Lead ride away from on this mountain (`RideInput.absorb`): the slopes
   * under its bands and cliffs are steep enough to take an air that would flatten anyone on the Wild Mountain.
   */
  absorb: 1.6,
  /**
   * On the steep open snow of the top third Tomas lets it run: this much over his open pace, on technical ground and
   * on any open snow falling away under his skis at this grade or more.
   */
  steepRun: 1.45,
  steepFrom: 0.42,
  /**
   * A tree well: how long the Lead is in it, digging out, and how far ahead the HUD warns of one. A small or medium
   * spruce in the timber holds one; the big old ones and the brush do not.
   */
  well: { seconds: 3.2, warn: 34, speed: 18 },
  /** The creek: in the water off a snow bridge, how long the Lead takes to climb out on the near bank. */
  creek: { seconds: 4, bank: 18 },
  /**
   * Moxie on her own while the Lead is played: she goes for a squirrel no further than this from the Lead, and lets
   * one go past a quarter more, so she hunts round the Lead all the way down rather than across the mountain.
   */
  leash: 240,
  /** With this little of her time left and her count still to make, a played Lead is told to go and be her. */
  hurry: 150,
  /** The morning wind in the pads, at dawn and once it has dropped for the second run. */
  wind: { dawn: 49, later: 28 },
  /** The snowcat up the road: the pace blade down, and the snow on the road's bed blade up and blade down. */
  cat: {
    blade: 0.74,
    /** Every so far up the road its plowing is kept, for the share plowed and for the picture. */
    cell: 40,
    /** The drifts across the road: how many, how long, and the pace through one with the blade down or up. */
    drifts: 9,
    driftHalf: 34,
    driftCut: 46,
    wallow: 13,
    /** Unplowed snow on the bed: the pace blade up. */
    deep: 58,
    /** Within this of the barn's park is parked. */
    reach: 70,
  },
} as const;

export type TitanRunNumber = 1 | 2;

/** Run `run`'s missions. */
export function titanRun(run: number): (typeof TITAN_DAY.runs)[number] {
  return TITAN_DAY.runs[Math.min(TITAN_DAY.runs.length, Math.max(1, run)) - 1];
}

// --- the weather and the pads ---------------------------------------------------------------

/**
 * The sky over Titan Mountain: a cold, clear dawn with a wind on the summit that drops through the morning. The
 * pads go by the run, not the clock: a quick first run still finds the summit closed in its wind, and the second
 * run always finds it open.
 */
export function titanSky(run: number, t: number): HeliSky {
  const second = run >= 2;
  const wind = second ? TITAN_DAY.wind.later : TITAN_DAY.wind.dawn - Math.min(4, t / 240);
  return second
    ? { label: 'Clear, the wind dropping', windKmh: wind, visibility: 0.97, ceiling: 9800, snowRate: 0, cloudCover: 0.12 }
    : { label: 'First light, wind on the summit', windKmh: wind, visibility: 0.95, ceiling: 9600, snowRate: 0.02, cloudCover: 0.2 };
}

/** The wind a Titan pad feels, as a Wild Mountain landing zone does: the ridge wind on the summit, a share lower. */
export function titanPadWind(sky: HeliSky, pad: TitanPadId): number {
  return sky.windKmh * (0.5 + 0.7 * TITAN_PADS[pad].exposure);
}

/** Why the aircraft may not land on a pad now, or null. */
export function titanPadHold(sky: HeliSky, pad: TitanPadId): string | null {
  const p = TITAN_PADS[pad];
  if (sky.visibility < HELI_LIMITS.visibility) return `visibility too low at ${p.name}`;
  const wind = titanPadWind(sky, pad);
  if (wind > HELI_LIMITS.windKmh) return `wind ${Math.round(wind)} km/h at ${p.name}, limit ${HELI_LIMITS.windKmh}`;
  return null;
}

/** The pads a drop can be flown to, and why not the others: the top pads and the lodge's. */
export const TITAN_DROP_PADS: readonly TitanPadId[] = [...TITAN_TOP_PADS, 'lodge-lz'];

export function titanPadStatus(sky: HeliSky): Record<TitanPadId, string | null> {
  const out = {} as Record<TitanPadId, string | null>;
  for (const id of Object.keys(TITAN_PADS) as TitanPadId[]) out[id] = titanPadHold(sky, id);
  return out;
}

// --- the scenes ---------------------------------------------------------------------------------

export type TitanSceneId = 'dawn' | 'snowcat' | 'lodge';

/** A scene over the live picture: a title, lines that come up one by one, and when it is over. */
export interface TitanScene {
  id: TitanSceneId;
  title: string;
  lines: { at: number; speaker: string | null; text: string }[];
  /** Seconds it has played, and how long it plays before it closes by itself (null: until the moment it is for). */
  t: number;
  length: number | null;
}

export function titanScene(id: TitanSceneId): TitanScene {
  if (id === 'dawn') {
    return {
      id, t: 0, length: null, title: 'FIRST LIGHT — TO TITAN MOUNTAIN',
      lines: [
        { at: 0, speaker: null, text: 'Six twenty in the morning. The resort is still asleep under its lights.' },
        { at: 3, speaker: 'Kai', text: 'Doors shut, everyone strapped in. Lifting.' },
        { at: 7, speaker: null, text: 'East over the resort, then two valleys on, into the sun coming up.' },
        { at: 11, speaker: 'Tomas', text: 'Titan Mountain. Half as big again as the Wild one, and the top third is all spines and cliff bands.' },
        { at: 16, speaker: 'Tomas', text: 'Extreme day. Hit what I hit. On the steep stuff, small cliffs are fine: the slope catches you.' },
        { at: 21, speaker: 'Lead', text: 'Moxie’s nose is on the window. Thirty squirrels in ten minutes, she says.' },
        { at: 26, speaker: 'Kai', text: 'The snowcat’s waiting at the bottom for you. Pick a pad when we’re over the face.' },
      ],
    };
  }
  if (id === 'snowcat') {
    return {
      id, t: 0, length: 9, title: 'THE SNOWCAT IS WAITING',
      lines: [
        { at: 0, speaker: 'Tomas', text: 'Both done! Into the snowcat. Moxie and I are in the back.' },
        { at: 3, speaker: 'Lead', text: 'Blade down on the snow to plow the road. Up the switchbacks to the lodge.' },
        { at: 6, speaker: 'Kai', text: 'I’ll fly up and meet you at the lodge pad.' },
      ],
    };
  }
  return {
    id, t: 0, length: 8, title: 'TITAN LODGE — AT THE TREE LINE',
    lines: [
      { at: 0, speaker: null, text: 'The one level place on the mountain: the lodge, the first aid station, the heli pad and the snowcat barn.' },
      { at: 3, speaker: 'Tomas', text: 'Second run. I’m going faster this time, Lead. Ski from here, or fly to the top?' },
      { at: 6, speaker: 'Lead', text: 'Thirty-five this time, Moxie, in eight minutes.' },
    ],
  };
}

/** The lines of a scene up to now. */
export function sceneLines(scene: TitanScene): TitanScene['lines'] {
  return scene.lines.filter((l) => l.at <= scene.t);
}

// --- the hazards in the timber ----------------------------------------------------------------

/** A hazard the Lead is in: a tree well, or the creek. */
export interface TitanStuck {
  kind: 'well' | 'creek';
  /** Seconds left in it, and where they are got out to. */
  left: number;
  out: Vec;
  name: string;
}

// --- the snowcat up the road ------------------------------------------------------------------

export interface TitanDrift {
  id: number;
  /** Its middle, up the road from the yard, and half its length along it. */
  s: number;
  half: number;
  cut: boolean;
}

/** The drive up the road: how far up it the machine has got, what it has plowed, the drifts, the blade. */
export interface TitanCatState {
  blade: boolean;
  /** The furthest along the road the machine has been, and the time the drive has taken. */
  s: number;
  seconds: number;
  /** One flag a cell up the road: plowed by the blade. */
  plowed: boolean[];
  drifts: TitanDrift[];
  driftsCut: number;
  wallowed: number;
  /** The drift the machine is in, if any. */
  inDrift: number | null;
  parked: boolean;
  /** Skipped: it drove itself up while the picture caught up. */
  skipped: boolean;
}

export function newTitanCat(seed: string, attempt: number): TitanCatState {
  const C = TITAN_DAY.cat;
  const rng = stream(seed, `titan-drifts-${attempt}`);
  const cells = Math.ceil(TITAN_ROAD.length / C.cell);
  const drifts: TitanDrift[] = [];
  // Spread up the road, none in the yard or at the barn.
  const span = TITAN_ROAD.length - 900;
  for (let i = 0; i < C.drifts; i++) {
    const s = 500 + (span * (i + 0.5)) / C.drifts + rng.range(-span / C.drifts / 3, span / C.drifts / 3);
    drifts.push({ id: i, s, half: C.driftHalf + rng.range(-6, 10), cut: false });
  }
  return { blade: true, s: 0, seconds: 0, plowed: new Array<boolean>(cells).fill(false), drifts, driftsCut: 0, wallowed: 0, inDrift: null, parked: false, skipped: false };
}

/** The drift at a point on the road, if it is in one that is not cut. */
export function titanDriftAt(c: TitanCatState, p: Vec): TitanDrift | null {
  const at = titanRoadAt(p, 120);
  if (!at || at.distance > TITAN_ROAD.half + 10) return null;
  return c.drifts.find((d) => !d.cut && Math.abs(at.along - d.s) <= d.half) ?? null;
}

/** The share of the road plowed, 0..1. */
export function plowedShare(c: TitanCatState): number {
  return c.plowed.length ? c.plowed.filter(Boolean).length / c.plowed.length : 0;
}

/**
 * The pace the machine may make at a point: blade down it plows at its blade pace and cuts a drift at its own; blade
 * up it makes time on plowed road but wallows in the snow on the bed and in a drift.
 */
export function titanCatCap(c: TitanCatState, p: Vec, top: number): number {
  const C = TITAN_DAY.cat;
  const drift = titanDriftAt(c, p);
  if (drift) return c.blade ? C.driftCut : C.wallow;
  if (c.blade) return top * C.blade;
  const at = titanRoadAt(p, 120);
  const cell = at ? Math.floor(at.along / C.cell) : -1;
  return cell >= 0 && c.plowed[cell] ? top : C.deep;
}

/** After a step: plow under the blade, cut a drift driven through blade down, note a wallow, keep the furthest point. */
export function plowStep(c: TitanCatState, p: Vec, dt: number): { cut: TitanDrift | null; wallow: TitanDrift | null } {
  const C = TITAN_DAY.cat;
  c.seconds += dt;
  const at = titanRoadAt(p, 160);
  const out: { cut: TitanDrift | null; wallow: TitanDrift | null } = { cut: null, wallow: null };
  if (!at) return out;
  c.s = Math.max(c.s, at.along);
  const onBed = at.distance <= TITAN_ROAD.half;
  if (c.blade && onBed) {
    const cell = Math.floor(at.along / C.cell);
    if (cell >= 0 && cell < c.plowed.length) c.plowed[cell] = true;
  }
  const drift = onBed ? c.drifts.find((d) => !d.cut && Math.abs(at.along - d.s) <= d.half) ?? null : null;
  if (drift && c.inDrift !== drift.id && !c.blade) {
    c.wallowed++;
    out.wallow = drift;
  }
  if (drift && c.blade && at.along >= drift.s + drift.half - 8) {
    drift.cut = true;
    c.driftsCut++;
    out.cut = drift;
  }
  c.inDrift = drift && !drift.cut ? drift.id : null;
  return out;
}

/** Where the machine starts, and where along the road it heads: the next stretch above it. */
export function titanCatAim(c: TitanCatState, p: Vec, ahead = 140): Vec {
  const at = titanRoadAt(p, 400);
  const s = at ? Math.max(at.along, c.s - 60) : c.s;
  return titanRoadPoint(s + ahead);
}

// --- the record --------------------------------------------------------------------------------

/** One run of the day: the two missions and how they went. */
export interface TitanRunResult {
  run: number;
  attempt: number;
  pad: TitanPadId;
  line: string;
  /** Seconds behind Tomas at the snowcat, and whether within the five. */
  gap: number | null;
  keptUp: boolean;
  matched: number;
  jumps: number;
  /** Moxie's count against the run's goal, and the time it took. */
  treed: number;
  goal: number;
  huntSeconds: number;
  treedInTime: boolean;
  wells: number;
  creek: number;
  done: boolean;
}

/** The day as it stands, kept in the shared state for the HUD, the panels and the picture. */
export interface TitanDayState {
  /** The mission run next or under way (1 or 2), and the tries at the first. */
  run: number;
  attempt: number;
  /** The scene over the picture, if one is playing. */
  scene: TitanScene | null;
  /** The pad board is open over the face, what each pad says, and the pad chosen. */
  board: boolean;
  pads: Record<TitanPadId, string | null>;
  pad: TitanPadId | null;
  /** Tomas's line this run, by id and name. */
  line: string | null;
  lineName: string | null;
  /** In a tree well or the creek, and the warning of one close ahead. */
  stuck: TitanStuck | null;
  warning: string | null;
  /** This run's tree wells and swims. */
  wells: number;
  creek: number;
  /** The drive up the road, while it is on and after. */
  cat: TitanCatState | null;
  /** At the lodge, choosing how to go down again. */
  lodge: boolean;
  /**
   * Moxie handed to the player this run: once the Lead is down at the snowcat with her count still to make, the
   * controls go to her, once a run. And the nudge to go and be her, while the Lead is played and her time is short.
   */
  handed: boolean;
  prompt: string | null;
  /** Every run so far, and the one the completion screen shows. */
  results: TitanRunResult[];
  last: TitanRunResult | null;
}

export function newTitanDay(): TitanDayState {
  return {
    run: 1, attempt: 1, scene: titanScene('dawn'), board: false, pads: titanPadStatus(titanSky(1, 0)), pad: null, line: null, lineName: null,
    stuck: null, warning: null, wells: 0, creek: 0, cat: null, lodge: false, handed: false, prompt: null, results: [], last: null,
  };
}

/** Both of a run's missions done: within Tomas's five seconds at the snowcat, and Moxie's count inside her time. */
export function titanRunDone(r: Pick<TitanRunResult, 'keptUp' | 'treedInTime'>): boolean {
  return r.keptUp && r.treedInTime;
}
