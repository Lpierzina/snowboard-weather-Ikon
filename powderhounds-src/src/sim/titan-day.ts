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
   * Kai's fuel for another lift (up from the foot, the board, the drop and down again: 42 to 45 as measured, with some
   * over) or the shorter one up from the lodge pad (32 to 33 measured), and for the flight home from the foot: a lift is flown only
   * with it and the flight home and the reserve left after them. Short of that, he goes to refuel. Tanks fit for a lift
   * from the foot are still fit for one from the lodge after the hop up to it.
   */
  fuel: { retry: 60, lodge: 41, home: 18 },
  /**
   * Each run's missions: Moxie's count and her clock; Tomas's pace against his Wild Mountain pace, and his tuck
   * against an expert's (`RideInput.tuckBoost`), which is where his speed in the timber comes from: there the snow,
   * not his nerve, sets how fast anyone goes, and his tuck sheds more of the air than anyone's.
   */
  runs: [
    { goal: 30, seconds: 600, pace: 1.1, tuck: 1.1 },
    { goal: 35, seconds: 480, pace: 1.25, tuck: 1.1 },
    // The third, for a second run with both missions done: the copter to the Summit, open at last, and her 35 again.
    { goal: 35, seconds: 480, pace: 1.25, tuck: 1.1 },
  ],
  /**
   * At the snowcat the Lead has to be no more than this many seconds after Tomas. Titan's own, not Keep Up with
   * Tomas's ten: here he never eased off for a jump matched, and the rule was set for that.
   */
  keepUp: 5,
  /** The last run of the day is the Summit's alone, by copter: the other pads have had their turn. */
  finale: { run: 3, pad: 'titan-summit-lz' as const },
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
   * A tree well: how far ahead the HUD warns of one, and how the Lead is got out. A small or medium spruce in the
   * timber holds one; the big old ones and the brush do not. Stuck to the shoulders, the Lead cannot dig out alone:
   * Moxie has to find them (within `find`), and Tomas climbs back up to them at a boot-pack (`climb`, faster when he
   * is far off, so it is never more than `climbMax` seconds) and digs for `seconds`, a shovelful every `beat`. Further
   * off than `reach`, already down at the snowcat say, his climb is taken up from `reach` below them, out of sight.
   */
  well: { seconds: 3.2, warn: 34, speed: 18, find: 26, climb: 22, climbMax: 25, reach: 300, beat: 0.55 },
  /**
   * Tomas swishes down his line rather than riding it like a rail: his aim weaves this far either side of it, a turn
   * each way every `wave` of it, wide on the open snow up top and tight in his lane through the trees. Into a jump on it
   * the turns die away over `clear`, so he comes in square to the lip.
   */
  swish: { open: 26, forest: 14, wave: 230, clear: 150 },
  /** What he shouts the first time on a run that he throws a trick off the spines. */
  whoop: 'WHAAHOOO!',
  /** The creek: in the water off a snow bridge, how long the Lead takes to climb out on the near bank. */
  creek: { seconds: 4, bank: 18 },
  /**
   * Moxie on her own while the Lead is played: she goes for a squirrel no further than this from the Lead, and lets
   * one go past a quarter more, so she hunts round the Lead all the way down rather than across the mountain.
   */
  leash: 240,
  /** With this little of her time left and her count still to make, a played Lead is told to go and be her. */
  hurry: 150,
  /** At the foot with a run done, Moxie is back with the Lead within this of them. */
  regroup: 90,
  /** Her flat-out run back to the Lead at the foot, and how far off she comes down the line the run was skied. */
  runBack: 245,
  runPath: 600,
  /**
   * Kai's run in from the hover over the face to the pad picked: at this speed (a brisk approach, under the cruise),
   * to `short` short of it, then down onto it as onto any pad.
   */
  padRun: { speed: 170, short: 22 },
  /** Over the snow at the foot to the aircraft the party skates, not walks (and waits its turn at TITAN_DOORWAY.queue). */
  skate: 64,
  /** Her run, coming in to the aircraft beside the Lead: not the flat-out dash that carries her across a valley. */
  boardRun: 135,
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

/**
 * What the day has next after a run: with both missions done, the next run while there is one; with the first run's
 * not done, another try at it; and after a second or third run short of both, nothing: home.
 */
export function titanNext(last: Pick<TitanRunResult, 'run' | 'done'> | null): { run: number; retry: boolean } | null {
  if (!last) return { run: 1, retry: false };
  if (last.done) return last.run < TITAN_DAY.runs.length ? { run: last.run + 1, retry: false } : null;
  return last.run === 1 ? { run: 1, retry: true } : null;
}

/** The pads as a run finds them: the third is the Summit's alone, whatever the wind says of the others. */
export function titanPadsFor(run: number, sky: HeliSky): Record<TitanPadId, string | null> {
  const pads = titanPadStatus(sky);
  if (run < TITAN_DAY.finale.run) return pads;
  for (const id of Object.keys(pads) as TitanPadId[]) if (id !== TITAN_DAY.finale.pad && !pads[id]) pads[id] = 'run 3 is the Summit, open at last';
  return pads;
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
    ? { label: 'Light snow, the wind dropping', windKmh: wind, visibility: 0.95, ceiling: 9800, snowRate: 0.1, cloudCover: 0.35 }
    : { label: 'First light, light snow, wind on the summit', windKmh: wind, visibility: 0.93, ceiling: 9600, snowRate: 0.16, cloudCover: 0.4 };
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

export type TitanSceneId = 'board' | 'dawn' | 'reveal' | 'snowcat' | 'lodge' | 'lunch';

/** A scene over the live picture: a title, lines that come up one by one, and when it is over. */
export interface TitanScene {
  id: TitanSceneId;
  title: string;
  /**
   * `radio` marks a line spoken over the headsets in the aircraft, `brief` a line of the day's missions; `{old}` in a
   * line is what Tomas calls the Lead, filled in by whoever shows it.
   */
  lines: { at: number; speaker: string | null; text: string; radio?: boolean; brief?: boolean }[];
  /** Seconds it has played, and how long it plays before it closes by itself (null: until the moment it is for). */
  t: number;
  length: number | null;
}

/**
 * Loading up on the resort pad at first light, seconds into the scene: Tomas and the Lead carry their skis and board
 * to the basket on the left skid and strap them in; Tomas climbs in, then Moxie, then the Lead; belts on and
 * Moxie's harness clipped to the floor ring; the doors slide shut and the rotor spools up.
 */
export const TITAN_BOARD = {
  length: 17,
  /** Carried from the muster to the basket, and strapped in it from `loaded`. */
  carry: [0.8, 3.4],
  loaded: 3.9,
  /** Each one into the cabin. */
  tomasIn: 6.4,
  moxieIn: 7.7,
  leadIn: 9.2,
  /** Each one belted in: the four-point harnesses, and Moxie's tether to the floor ring. */
  belts: { tomas: 11.2, lead: 12.1, moxie: 13.0 },
  /** The doors slide shut and Kai spools up, the left one over this long. */
  door: 15.2,
  slide: 1.1,
  /** The three shots: by the basket, at the door, and inside. */
  shots: [5.4, 10.4],
} as const;

export type TitanBoardShot = 'gear' | 'door' | 'cabin';

/** Who is where in the loading-up, `t` seconds into it. Pure: the sim moves everyone by it, the picture draws it. */
export interface TitanBoarding {
  shot: TitanBoardShot;
  /** Carrying their skis or board, and how many of the three pairs are strapped in the basket. */
  carrying: { tomas: boolean; lead: boolean };
  basket: number;
  /** In the cabin, and belted in. */
  aboard: { tomas: boolean; moxie: boolean; lead: boolean };
  belted: { tomas: boolean; moxie: boolean; lead: boolean };
  door: boolean;
}

export function titanBoarding(t: number): TitanBoarding {
  const B = TITAN_BOARD;
  const aboard = { tomas: t >= B.tomasIn, moxie: t >= B.moxieIn, lead: t >= B.leadIn };
  return {
    shot: t < B.shots[0] ? 'gear' : t < B.shots[1] ? 'door' : 'cabin',
    carrying: { tomas: t < B.loaded, lead: t < B.loaded },
    basket: t >= B.loaded ? 2 : 0,
    aboard,
    belted: { tomas: t >= B.belts.tomas, lead: t >= B.belts.lead, moxie: t >= B.belts.moxie },
    door: t < B.door,
  };
}

/**
 * The way to and from the left door round the aircraft standing on a pad, in its own axes and units: x to the nose,
 * y to its left (the door's side), as the picture's AIRCRAFT_CABIN has them. The ski basket hangs on the outside of
 * the left skid aft of the door, the tips of the skis in it out forward past the door's middle, and the hull stands
 * out over the skids either side of the door's gap. So the way in is the loading-up's: past the front of the basket
 * (`past`), over the skid by the door's forward edge (`skid`), and in (`door`, the sim's door).
 */
export const TITAN_DOORWAY = {
  door: { x: 0, y: 13 },
  skid: { x: 14, y: 20 },
  past: { x: 16, y: 31 },
  /** Stepping out: off the step past the skid, the way in turned round. */
  off: { x: 15.4, y: 20.7 },
  /** In the doorway: between the hull and the skid's outer edge, across the door's gap. */
  doorway: { x0: -6, x1: 16, y0: 11, y1: 20.5 },
  /** Forward of this beside the door, clear of the ski tips; out past `outside`, off the skid; past `basketOut`, clear of the basket. */
  lane: 10,
  outside: 21,
  basketOut: 27,
  /** Between the skids, and how far along they run (with the hull over them). */
  skids: { half: 18, x0: -30 },
  /** Out this far from either side; round ahead of the nose and the skids' front ends at `front`, or behind them at `aft`. */
  clear: 36,
  front: 60,
  aft: -32,
  /** How near a corner of the way counts as at it. */
  near: 0.5,
  /** Where the Lead and Moxie wait their turn at the door, out in front of it. */
  queue: { lead: { x: 22, y: 38 }, moxie: { x: 30, y: 44 } },
  /** Where each stands clear on getting out: the Lead, Moxie, and the guests from the first. */
  out: { lead: { x: 18, y: 42 }, moxie: { x: 26, y: 50 }, guest: { x: 34, y: 44 }, apart: 12 },
} as const;

const inDoorway = (p: Vec): boolean => {
  const d = TITAN_DOORWAY.doorway;
  return p.x >= d.x0 && p.x <= d.x1 && p.y >= d.y0 && p.y <= d.y1;
};

/**
 * The next point on the way in from `p` (in the aircraft's axes: see TITAN_DOORWAY), the door last. From in front
 * of the door: to the step on the skid and in. From aft of it on the left: out past the basket and forward round its
 * front. From ahead of the nose: out to the left side. From between the skids: along them to their front ends (or
 * their back ends, aft of the door) and out. From the right side: out from it and round ahead of the nose. Never
 * through the basket, the skis in it or the hull, and over the skid only at the step.
 */
export function titanDoorStep(p: Vec): Vec {
  const W = TITAN_DOORWAY;
  // Each corner of the way counts as reached a little short of it (`W.near`): got to, it is never asked for again
  // by someone standing a hair short of it, as the sim's walkers do in the aircraft's axes, turned and back.
  // In the doorway, still forward of the step on the skid outside its tube: to the step, then in.
  if (inDoorway(p)) return p.y > W.skids.half && p.x > W.skid.x + W.near ? W.skid : W.door;
  if (p.x >= W.lane && p.y >= W.outside) return W.skid;
  if (p.y >= W.basketOut) return p.y >= W.clear - 2 ? W.past : { x: p.x, y: W.clear };
  if (p.x >= W.front - W.near) return { x: p.x, y: W.clear };
  if (Math.abs(p.y) < W.skids.half && p.x > W.skids.x0) return { x: p.x > W.door.x ? W.front : W.aft, y: p.y };
  if (p.y < 0) return p.y > 2 - W.clear ? { x: p.x, y: -W.clear } : { x: W.front, y: Math.min(p.y, -W.clear) };
  return p.x >= W.lane ? W.skid : { x: p.x, y: W.clear };
}

/** The next point on the way out of the door to `to` (out on the left side, forward of the basket): titanDoorStep backwards. */
export function titanDoorOut(p: Vec, to: Vec): Vec {
  const W = TITAN_DOORWAY;
  if (inDoorway(p)) return W.off;
  if (p.y < W.basketOut && p.x >= W.lane) return W.past;
  return to;
}

/**
 * The next point on the way to `spot` out in front of the door, where the Lead or Moxie waits a turn at it: round to
 * the front of the door by titanDoorStep's way, then out to the spot by titanDoorOut's.
 */
export function titanQueueStep(p: Vec, spot: Vec): Vec {
  const W = TITAN_DOORWAY;
  return inDoorway(p) || (p.x >= W.lane && p.y >= W.skids.half) ? titanDoorOut(p, spot) : titanDoorStep(p);
}

/** How far the left door stands open, `t` seconds into the loading-up: wide until Kai's word, then sliding shut. */
export function titanDoorOpen(t: number): number {
  const k = Math.min(1, Math.max(0, (t - TITAN_BOARD.door) / TITAN_BOARD.slide));
  return 1 - k * k * (3 - 2 * k);
}

/**
 * Flying in to the pad that was picked: from the board to the pad's snow, the camera goes round the aircraft. Not
 * while the board is up, a scene is playing, or the aircraft has set down.
 */
export function titanOrbit(hd: {
  region: string;
  stage: string;
  heli: { phase: string };
  titan?: { board: boolean; pad: string | null; scene: unknown } | null;
}): boolean {
  const t = hd.titan;
  if (hd.region !== 'titan' || hd.stage !== 'flight-out' || !t || t.board || !t.pad || t.scene) return false;
  return hd.heli.phase !== 'landed' && hd.heli.phase !== 'parked' && hd.heli.phase !== 'spindown';
}

/** What Tomas calls the Lead over the headset: Old Man, or Old Timer for a Lead who is a woman. */
export function titanNickname(female: boolean): string {
  return female ? 'Old Timer' : 'Old Man';
}

/** A line as it is shown, with what Tomas calls the Lead filled in. */
export function titanSays(text: string, female: boolean): string {
  return text.replace(/\{old\}/g, titanNickname(female));
}

/** The top pads a drop is flown to: the group gets out on the snow over the face, and the camera shows them it. */
export const TITAN_REVEAL = { length: 7.5 } as const;

/** Lunch on the Après patio at the lodge, and how long it is. */
export const TITAN_LUNCH = { length: 15 } as const;

export function titanScene(id: TitanSceneId, place?: string): TitanScene {
  if (id === 'board') {
    return {
      id, t: 0, length: TITAN_BOARD.length, title: 'FIRST LIGHT — LOADING UP',
      lines: [
        { at: 0, speaker: null, text: 'Six twenty in the morning on the resort pad. The rotor ticking over, the doors open, the resort still asleep under its lights.' },
        { at: 0.8, speaker: 'Kai', text: 'Skis and boards to the basket. Strap them down tight: it’s windy up there.' },
        { at: TITAN_BOARD.loaded, speaker: 'Tomas', text: 'Basket’s loaded. Strapped down.' },
        { at: 5.6, speaker: 'Kai', text: 'In you get. Tomas, then Moxie, then the Lead.' },
        { at: TITAN_BOARD.shots[1] + 0.4, speaker: 'Kai', text: 'Belts on: all four straps, click it and pull it tight. Headsets on.' },
        { at: TITAN_BOARD.belts.moxie, speaker: 'Lead', text: 'Moxie’s harness to the floor ring… clipped. Good girl.' },
        { at: TITAN_BOARD.door, speaker: 'Kai', text: 'Doors shut. Spooling up.' },
      ],
    };
  }
  if (id === 'dawn') {
    const run = titanRun(1);
    return {
      id, t: 0, length: null, title: 'FIRST LIGHT — TO TITAN MOUNTAIN',
      lines: [
        { at: 0, speaker: 'Kai', radio: true, text: 'Off the pad. East over the resort, then two valleys on, into the sun coming up.' },
        { at: 3.5, speaker: 'Tomas', radio: true, text: 'Try to keep up with me today, {old}!!' },
        { at: 6, speaker: null, text: 'Tomas laughs over the headset, then turns round in his seat to Moxie.' },
        { at: 8, speaker: 'Tomas', radio: true, text: 'And you, Moxie: when we get to the bottom you need to get those SQUIRRELS!' },
        { at: 12, speaker: 'Today', brief: true, text: `Run 1: chase Tomas down Titan Mountain to the snowcat at the foot. Hit the jumps he hits, and be there within five seconds of him.` },
        { at: 15.5, speaker: 'Today', brief: true, text: `Moxie: tree ${run.goal} squirrels in ${run.seconds / 60} minutes. Switch between the Lead and Moxie any time.` },
        { at: 19, speaker: 'Tomas', radio: true, text: 'Top third’s all spines and cliff bands. On the steep stuff small cliffs are fine: the slope catches you.' },
        { at: 23, speaker: 'Kai', radio: true, text: 'The snowcat’s waiting at the bottom. Pick a pad when we’re over the face.' },
      ],
    };
  }
  if (id === 'reveal') {
    return {
      id, t: 0, length: TITAN_REVEAL.length, title: 'THE TOP OF TITAN MOUNTAIN',
      lines: [
        { at: 0, speaker: null, text: `${place ?? 'The pad'}: the rotor wash dies away down the face.` },
        { at: 2.2, speaker: 'Tomas', text: 'Look at it. Spines, cliff bands, and the forest way down there.' },
        { at: 5, speaker: 'Tomas', text: 'Steep enough for you? Don’t lose me.' },
      ],
    };
  }
  if (id === 'lunch') {
    return {
      id, t: 0, length: TITAN_LUNCH.length, title: 'LUNCH ON THE APRÈS PATIO',
      lines: [
        { at: 0, speaker: null, text: 'Out on the patio of the Après Restaurant & Bar, in the sun, with all of Titan Mountain falling away below.' },
        { at: 3, speaker: 'Tomas', text: 'Burger and a cold one. We earned it.' },
        { at: 6, speaker: 'Lead', text: 'Cheers. To the spines.' },
        { at: 8.5, speaker: null, text: 'Moxie lies at their feet, a dog treat between her paws.' },
        { at: 11.5, speaker: 'Tomas', text: 'Right. Back out there?' },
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
      { at: 0, speaker: null, text: 'The one level place on the mountain: the lodge, the Après Restaurant & Bar, the first aid station, the heli pad and the snowcat barn.' },
      { at: 3, speaker: 'Tomas', text: 'Second run. I’m going faster this time, Lead. Lunch first? Then ski from here, or fly to the top.' },
      { at: 6, speaker: 'Lead', text: 'Thirty-five this time, Moxie, in eight minutes.' },
    ],
  };
}

/** The scenes with a camera of their own, which hold the riders where they are while they play. */
export function titanSceneShot(id: TitanSceneId): boolean {
  return id === 'board' || id === 'reveal' || id === 'lunch';
}

/** The lines of a scene up to now. */
export function sceneLines(scene: TitanScene): TitanScene['lines'] {
  return scene.lines.filter((l) => l.at <= scene.t);
}

// --- the hazards in the timber ----------------------------------------------------------------

/** A hazard the Lead is in: a tree well, or the creek. */
export interface TitanStuck {
  kind: 'well' | 'creek';
  /** Seconds left in it (in a tree well, of Tomas's digging), and where they are got out to. */
  left: number;
  out: Vec;
  name: string;
  /**
   * A tree well: where the Lead went in; Moxie has found them (played or on her own, she has to get to them); and
   * Tomas, climbing back up to them or digging them out. Nobody gets out of one alone.
   */
  at?: Vec;
  found?: boolean;
  tomas?: 'coming' | 'digging';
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
  /** Lunch eaten on the Après patio this visit to the lodge. */
  lunched: boolean;
  /** At the foot with a run done: Moxie running back to the Lead before the way on is chosen. */
  regroup: boolean;
  /** Kai away to the resort to refuel while the snowcat goes up, and back to the lodge pad after. */
  refuel: boolean;
}

export function newTitanDay(): TitanDayState {
  return {
    run: 1, attempt: 1, scene: titanScene('board'), board: false, pads: titanPadStatus(titanSky(1, 0)), pad: null, line: null, lineName: null,
    stuck: null, warning: null, wells: 0, creek: 0, cat: null, lodge: false, handed: false, prompt: null, results: [], last: null,
    lunched: false, regroup: false, refuel: false,
  };
}

/** Both of a run's missions done: within Tomas's five seconds at the snowcat, and Moxie's count inside her time. */
export function titanRunDone(r: Pick<TitanRunResult, 'keptUp' | 'treedInTime'>): boolean {
  return r.keptUp && r.treedInTime;
}
