// THE NIGHT AVALANCHE: a call-out by road, after dark.
//
// A slide has come down across the River Road, the only road to the resort, and taken three cars off it and down
// the grade toward the river. Each has one, two or three people in it, and all of them are alive under the snow.
// The Lead and Moxie go on the resort's high-speed sled at dusk; it is night by the time they are there, and it is
// snowing harder than it did on the valley road. The snowcat left when they did and is ten minutes behind.
//
// At the slide it is Moxie's rescue, by the sled's headlight and the Lead's head-torch. A car is found the way a
// person is: by scent, by its horn or the people in it shouting, or by its hazard lights blinking up through the
// snow. Dug down to, a car gives up everyone in it at once. The rest is the Valley Road Run's rules: the squirrels,
// the snowcat at ten minutes, and the ride home.
//
// Pure rules: no Phaser, no DOM. The road itself is in river-road.ts; the finding and digging are point-rescue's.

import type { Vec } from './geometry';
import { dist } from './geometry';
import { NO_SENSE, newRescuer, stormAt, type PointState, type SignalKind, type SlideSite, type Victim } from './point-rescue';
import { RIVER_LENGTH, RIVER_ROAD, riverSpot } from './river-road';
import { ROAD_RUN, type RoadSceneId } from './road-run';
import { stream } from './rng';

export const NIGHT_RUN = {
  /** How many cars went off the road, and how few and how many people each can have in it. */
  cars: 3,
  people: [1, 3] as const,
  /**
   * Where the cars lie: this far down the grade from the road's middle, from and to, within this far along the
   * road either side of the slide's middle, and no two nearer each other than `apart`.
   */
  across: [182, 266] as const,
  along: 255,
  apart: 150,
  /** A car is further down than a person in a tree well, and there is a door to get open: a longer dig. */
  depth: [1, 1.2] as const,
  /** How many of the cars have their hazard lights still going under the snow, and from how far that is seen in the dark. */
  lights: 1,
  see: 120,
  /** The weather: it starts as hard as the valley road's ends, and builds faster. */
  weather: { head: 70, rate: 0.5 },
  /** Dusk when the sled leaves; full night by `dark` seconds later. */
  dark: [12, 95] as const,
  /** Squirrels in the timber either side of the slide. */
  squirrels: 14,
  /** How far apart the rows Moxie quarters on her own are. */
  rows: 62,
} as const;

/** The three cars, by what a witness would call them. `paint` is the colour that shows when the snow is off the roof. */
export const CARS: readonly { name: string; short: string; paint: number }[] = [
  { name: 'The red hatchback', short: 'the hatchback', paint: 0xc8362e },
  { name: 'The grey pickup', short: 'the pickup', paint: 0x7d8794 },
  { name: 'The blue estate car', short: 'the estate car', paint: 0x2f5fa8 },
];

const PEOPLE = ['Ana', 'Ben', 'Cora', 'Dev', 'Elsa', 'Finn', 'Gus', 'Hana', 'Ivo', 'Jude', 'Kit', 'Lena'];

/** How each car calls: a phone that got through to base, a horn, and people shouting and banging on the roof. */
const SIGNALS_TONIGHT: readonly SignalKind[] = ['radio', 'whistle', 'voice'];

/** What a sound from a buried car is, in words: the rules know them as a radio, a whistle and a voice. */
export const CAR_SOUNDS: Record<SignalKind, { heard: string; has: string }> = {
  radio: { heard: 'A phone ringing', has: 'phone still working' },
  whistle: { heard: 'A car horn', has: 'sounding the horn' },
  voice: { heard: 'Shouting and banging', has: 'shouting' },
};

export const NIGHT_SCENES: Record<RoadSceneId, { title: string; lines: string[] }> = {
  depart: {
    title: 'The River Road',
    lines: ['A slide across the road to the resort, and three cars under it, down the grade by the river.', 'Dusk, and snowing hard. The snowcat is ten minutes out. The sled is two.'],
  },
  arrive: {
    title: 'The Slide',
    lines: ['Night. Three cars somewhere under that, below the road. One horn, one phone, and somebody shouting.', 'Moxie takes point.'],
  },
  snowcat: {
    title: 'Ten Minutes',
    lines: ['The snowcat is in. Everyone who is out of the snow goes up the road in the warm.'],
  },
  home: {
    title: 'The Resort',
    lines: ['Home.'],
  },
};

/** How far along the road, not kept to its length, the middle of the slide lies. */
export const SLIDE_AT = RIVER_LENGTH + RIVER_ROAD.slide.middle;

/** Where the sled is left: on the road, short of where the snow lies across it. */
export const NIGHT_PARKED: Vec = riverSpot(RIVER_LENGTH - RIVER_ROAD.slide.from - 60, 0);

/** The weather `seconds` after the sled left: snowing hard from the start, very heavily by the end. */
export function nightWeather(seconds: number): ReturnType<typeof stormAt> {
  return stormAt(NIGHT_RUN.weather.head + seconds * NIGHT_RUN.weather.rate);
}

/** 0..1: how dark it is `seconds` after the sled left. Dusk at 0, night at 1. */
export function darkAt(seconds: number): number {
  const k = Math.max(0, Math.min(1, (seconds - NIGHT_RUN.dark[0]) / (NIGHT_RUN.dark[1] - NIGHT_RUN.dark[0])));
  return k * k * (3 - 2 * k);
}

/**
 * A buried car's hazard lights at a moment: 0 off, 1 full on. Bulbs, not LEDs: a little over one flash a second,
 * on for half of it, coming up fast and dying away slower.
 */
export const HAZARD = { every: 0.86, on: 0.5, rise: 0.07, fall: 0.16 } as const;
export function hazardBlink(time: number): number {
  const u = (((time % HAZARD.every) + HAZARD.every) % HAZARD.every) / HAZARD.every;
  if (u < HAZARD.on) return Math.min(1, (u * HAZARD.every) / HAZARD.rise);
  return Math.max(0, 1 - ((u - HAZARD.on) * HAZARD.every) / HAZARD.fall);
}

/**
 * The glow those lights make on the snow, for the follow camera: how wide and how bright, given how far the dig
 * has gone (0 buried under all of it, 1 the car open). Under the snow it is a dim wide glow from inside it; dug
 * out it is the lamps themselves on the snow round the hole.
 */
export function hazardGlow(time: number, dug: number): { radius: number; strength: number } {
  const k = Math.max(0, Math.min(1, dug));
  return { radius: 46 + 44 * k, strength: hazardBlink(time) * (0.75 + 0.85 * k) };
}

/** Half the slide's width at a place across the road: narrow on the mountain, spread at the river. */
function slideHalf(across: number): number {
  const S = RIVER_ROAD.slide;
  const k = Math.max(0, Math.min(1, (RIVER_ROAD.wall.to - across) / (RIVER_ROAD.wall.to + RIVER_ROAD.river.at)));
  return S.half[0] + (S.half[1] - S.half[0]) * k;
}

/** How many people are in the cars, all told. */
export function peopleIn(victims: readonly Victim[]): number {
  return victims.reduce((n, v) => n + (v.car?.people.length ?? 1), 0);
}

/** How many of them are out of the snow. */
export function peopleOut(victims: readonly Victim[]): number {
  return victims.reduce((n, v) => n + (v.outAt !== null ? v.car?.people.length ?? 1 : 0), 0);
}

/** "Ana", "Ana and Ben", "Ana, Ben and Cora". */
export function namesOf(people: readonly string[]): string {
  return people.length <= 1 ? people[0] ?? 'nobody' : `${people.slice(0, -1).join(', ')} and ${people[people.length - 1]}`;
}

/** Where the three cars lie on play `attempt`, and who is in each: different every play, the same for a play. */
export function plantCars(seed: string, attempt: number): Victim[] {
  const rng = stream(seed.trim().toUpperCase(), `night-cars-${attempt}`);
  const N = NIGHT_RUN;
  const spots: Vec[] = [];
  for (let tries = 0; spots.length < N.cars && tries < 400; tries++) {
    const across = -rng.range(N.across[0], N.across[1]);
    const along = SLIDE_AT + rng.range(-N.along, N.along) * (slideHalf(across) / RIVER_ROAD.slide.half[1]);
    const at = riverSpot(along, across);
    if (spots.every((q) => dist(q, at) >= N.apart - Math.floor(tries / 80) * 20)) spots.push(at);
  }
  while (spots.length < N.cars) spots.push(riverSpot(SLIDE_AT + (spots.length - 1) * 170, -200));
  const names = PEOPLE.map((n) => ({ n, roll: rng.next() })).sort((a, b) => a.roll - b.roll).map((o) => o.n);
  const lit = CARS.map((_, i) => ({ i, roll: rng.next() })).sort((a, b) => a.roll - b.roll).slice(0, N.lights).map((o) => o.i);
  const order = CARS.map((_, i) => i);
  for (let i = order.length - 1; i > 0; i--) {
    const j = Math.floor(rng.next() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  let next = 0;
  return CARS.slice(0, N.cars).map((car, id) => {
    const at = spots[order[id]];
    const count = rng.int(N.people[0], N.people[1]);
    const people = names.slice(next, next + count);
    next += count;
    return {
      tell: lit.includes(id) ? 'lights' : null, car: { kind: id, people },
      id, name: car.name, signal: SIGNALS_TONIGHT[id], outfit: id * 2 + 1, pos: { ...at }, hole: { ...at }, depth: rng.range(N.depth[0], N.depth[1]), status: 'buried', foundBy: null,
      foundAt: null, outAt: null, savedAt: null, dig: 0, pack: 0, dug: { people: 0, moxie: false }, by: null, helper: null, nextSignal: rng.range(1.5, 6), signals: 0, heardHer: false,
    };
  });
}

/** The slide as the rescue's rules and the views ask about it: its path off the mountain, what it left, and rows to quarter below the road. */
export function carSite(): SlideSite {
  const W = RIVER_ROAD.wall.to;
  const foot = -(RIVER_ROAD.river.at - RIVER_ROAD.river.half - 6);
  const line: Vec[] = [];
  const half: number[] = [];
  const left: Vec[] = [];
  const right: Vec[] = [];
  for (let across = W; across >= foot; across -= 40) {
    line.push(riverSpot(SLIDE_AT, across));
    half.push(slideHalf(across));
    left.push(riverSpot(SLIDE_AT - slideHalf(across), across));
    right.push(riverSpot(SLIDE_AT + slideHalf(across), across));
  }
  const dl: Vec[] = [];
  const dr: Vec[] = [];
  for (let across = 78; across >= foot; across -= 30) {
    dl.push(riverSpot(SLIDE_AT - slideHalf(across) * 0.96, across));
    dr.push(riverSpot(SLIDE_AT + slideHalf(across) * 0.96, across));
  }
  const casts: Vec[] = [];
  let row = 0;
  for (let across = -128; across >= foot + 8; across -= NIGHT_RUN.rows, row++) {
    const reach = slideHalf(across) - 30;
    const pts: Vec[] = [];
    for (let along = -reach; along <= reach + 1; along += reach / 3) pts.push(riverSpot(SLIDE_AT + along, across));
    casts.push(...(row % 2 ? pts.reverse() : pts));
  }
  return {
    index: 0, sector: 'centre', where: 'the slide across the River Road', crown: line[0], toe: line[line.length - 1], line, half,
    outline: [...left, ...right.reverse()], deposit: [...dl, ...dr.reverse()], crownLine: [riverSpot(SLIDE_AT - slideHalf(W), W), riverSpot(SLIDE_AT, W + 26), riverSpot(SLIDE_AT + slideHalf(W), W)],
    centre: riverSpot(SLIDE_AT, -190), lz: { ...NIGHT_PARKED }, casts,
  };
}

/** The rescue at the slide, before anyone is there: the clock starts with the sled, not here. */
export function newCarsState(seed: string, attempt: number): PointState {
  const site = carSite();
  return {
    attempt, site, phase: 'standby', seconds: 0, left: ROAD_RUN.seconds, allOutAt: null, bonus: null, calledOff: false, wrapping: 0, storm: nightWeather(0),
    spotted: true, inSight: false, spottedBy: null, spottedAt: null, victims: plantCars(seed, attempt),
    rescuers: { lead: newRescuer('lead', site.lz), tomas: newRescuer('tomas', site.lz) },
    sense: { ...NO_SENSE }, leadHears: null, lift: { phase: 'pad', carrying: null, timer: 0, flown: 0 }, saved: 0, result: null, wells: true, cars: true,
  };
}

/** The line the squirrels live along: the timber either side of the slide, below the road and above it. */
export function carsLine(): Vec[] {
  const S = RIVER_ROAD.slide;
  return [
    riverSpot(SLIDE_AT - S.half[1] - 70, -230), riverSpot(SLIDE_AT - S.half[1] - 50, -130), riverSpot(SLIDE_AT - S.half[0] - 90, 150),
    riverSpot(SLIDE_AT - S.half[0] - 260, 170), riverSpot(SLIDE_AT - S.half[1] - 240, -160),
  ];
}

/** The snowcat's drive in: along the road from the resort's side to behind the sled. */
export function nightCatPath(): { from: Vec; to: Vec } {
  return { from: riverSpot(RIVER_LENGTH - RIVER_ROAD.slide.from - 620, 18), to: riverSpot(RIVER_LENGTH - RIVER_ROAD.slide.from - 190, 18) };
}
