// A guest's place against the marked line, read off snapshots. The snapshots here are made by hand, with only the
// fields the reader looks at; tests/haptic-events.spec.ts runs it against the real rules.

import { describe, expect, it } from 'vitest';
import type { Vec } from '../src/sim/geometry';
import { TOUR } from '../src/sim/tour';
import type { MissionState, TourTrouble } from '../src/sim/types';
import type { BoundaryChange } from '../src/app/haptic-boundary';
import { GUEST_BOUNDARY, GuestBoundary, bandOf } from '../src/app/haptic-boundary';

const B = GUEST_BOUNDARY;

interface GuestAt {
  pos: Vec;
  trouble?: TourTrouble | null;
  status?: string;
  state?: string;
}

interface Scene {
  at: number;
  lead?: Vec;
  guests: GuestAt[];
  route?: Vec[];
  stage?: string;
  phase?: string;
  tour?: boolean;
}

/** A marked line straight down the map, from the top of it to 3 km on. */
const LINE: Vec[] = [
  { x: 1000, y: 0 },
  { x: 1000, y: 1500 },
  { x: 1000, y: 3000 },
];

function snapshot(scene: Scene): MissionState {
  const route = (scene.route ?? LINE).map((pos, id) => ({ id, pos, name: `Waypoint ${id}`, regroup: false }));
  const state = {
    phase: scene.phase ?? 'tour',
    clock: { shift: scene.at },
    player: { pos: scene.lead ?? { x: 1000, y: 0 } },
    guests: scene.guests.map((g) => ({ pos: g.pos, state: g.state ?? 'skiing' })),
    tour:
      scene.tour === false
        ? null
        : {
            stage: scene.stage ?? 'descent',
            route,
            guests: scene.guests.map((g, id) => ({ id, status: g.status ?? 'with-group', trouble: g.trouble ?? null })),
          },
  };
  return state as unknown as MissionState;
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

/** A guest this far to the side of the line, level with `y`. */
const off = (metres: number, y = 800): Vec => ({ x: 1000 + metres, y });

/** Show one guest at a run of distances, a tenth of a second apart, and collect what is reported. */
function ride(boundary: GuestBoundary, from: number, steps: { seconds: number; metres: number; trouble?: TourTrouble | null }[]): { changes: BoundaryChange[]; at: number } {
  const changes: BoundaryChange[] = [];
  let at = from;
  for (const step of steps) {
    for (let t = 0; t < step.seconds - 1e-9; t += 0.1) {
      at += 0.1;
      changes.push(...boundary.update(snapshot({ at, guests: [{ pos: off(step.metres), trouble: step.trouble }] })).changes);
    }
  }
  return { changes, at };
}

const brief = (changes: BoundaryChange[]): string[] => changes.map((c) => `${c.from}>${c.to}:${c.cause}`);

describe('the bands', () => {
  it('are the two distances the rules use themselves', () => {
    expect(B.margin).toBe(TOUR.offWarn);
    expect(B.outside).toBe(TOUR.corridor);
    expect(B.margin).toBeLessThan(B.outside);
    // A guest riding the Lead's track swings less than this off it.
    expect(B.trackWidth).toBeLessThan(B.margin);
  });

  it('are crossed outward at the edge and inward only well inside it', () => {
    expect(bandOf(0, 'inside')).toBe('inside');
    expect(bandOf(B.margin - 0.1, 'inside')).toBe('inside');
    expect(bandOf(B.margin, 'inside')).toBe('margin');
    expect(bandOf(B.outside - 0.1, 'inside')).toBe('margin');
    expect(bandOf(B.outside, 'inside')).toBe('outside');
    // Coming back, an edge holds for `hysteresis` more.
    expect(bandOf(B.margin - 1, 'margin')).toBe('margin');
    expect(bandOf(B.margin - B.hysteresis, 'margin')).toBe('margin');
    expect(bandOf(B.margin - B.hysteresis - 0.1, 'margin')).toBe('inside');
    expect(bandOf(B.outside - 1, 'outside')).toBe('outside');
    expect(bandOf(B.outside - B.hysteresis - 0.1, 'outside')).toBe('margin');
    expect(bandOf(B.outside - 1, 'margin')).toBe('margin');
    expect(bandOf(B.margin - 1, 'outside')).toBe('margin');
    expect(bandOf(0, 'outside')).toBe('inside');
  });
});

describe('a guest crossing the boundary', () => {
  it('is reported once they have stayed across the edge, going out and coming back', () => {
    const boundary = new GuestBoundary();
    const out = ride(boundary, 10, [
      { seconds: 1, metres: 20 },
      { seconds: 1, metres: B.margin + 10 },
      { seconds: 1, metres: B.outside + 20 },
      { seconds: 2, metres: B.margin + 10 },
      { seconds: 2, metres: 20 },
    ]);
    expect(brief(out.changes)).toEqual(['inside>margin:position', 'margin>outside:position', 'outside>margin:position', 'margin>inside:position']);
    const [a, b, c, d] = out.changes;
    // Out after `enterDwell`, back after the longer `leaveDwell`.
    expect(a.at - 11).toBeGreaterThanOrEqual(B.enterDwell);
    expect(a.at - 11).toBeLessThan(B.enterDwell + 0.25);
    expect(b.at - 12).toBeGreaterThanOrEqual(B.enterDwell);
    expect(c.at - 13).toBeGreaterThanOrEqual(B.leaveDwell);
    expect(d.at - 15).toBeGreaterThanOrEqual(B.leaveDwell);
    expect(d.at - 15).toBeLessThan(B.leaveDwell + 0.25);
    expect(a).toMatchObject({ guestId: 0, distance: B.margin + 10 });
    expect(boundary.zoneOf(0)).toBe('inside');
  });

  it('is not reported for a swing across the edge and straight back', () => {
    const boundary = new GuestBoundary();
    const out = ride(boundary, 10, [
      { seconds: 1, metres: 60 },
      { seconds: 0.2, metres: B.margin + 5 },
      { seconds: 1, metres: 60 },
      { seconds: 0.2, metres: B.margin + 5 },
      { seconds: 1, metres: 60 },
    ]);
    expect(out.changes).toEqual([]);
  });

  it('does not flicker for a guest riding along the edge', () => {
    const boundary = new GuestBoundary();
    const steps = [{ seconds: 1, metres: 40 }];
    // Back and forth across the edge, by less than the hysteresis, for ten seconds.
    for (let i = 0; i < 10; i++) steps.push({ seconds: 0.5, metres: B.margin + 4 }, { seconds: 0.5, metres: B.margin - 6 });
    const out = ride(boundary, 10, steps);
    expect(brief(out.changes)).toEqual(['inside>margin:position']);
  });

  it('goes straight to outside for a guest first found beyond the corridor', () => {
    const boundary = new GuestBoundary();
    const out = ride(boundary, 10, [
      { seconds: 0.5, metres: 0 },
      { seconds: 1, metres: B.outside + 60 },
    ]);
    expect(brief(out.changes)).toEqual(['inside>outside:position']);
  });

  it('measures from the line as marked, bends and all', () => {
    const boundary = new GuestBoundary();
    const dogleg: Vec[] = [
      { x: 1000, y: 0 },
      { x: 1000, y: 1000 },
      { x: 2000, y: 1000 },
    ];
    // 20 m below the second leg: 520 m from the first leg's line carried on, and well inside all the same.
    const guest = { x: 1500, y: 1020 };
    let report = boundary.update(snapshot({ at: 1, route: dogleg, guests: [{ pos: guest }] }));
    report = boundary.update(snapshot({ at: 2, route: dogleg, guests: [{ pos: guest }] }));
    expect(report.changes).toEqual([]);
    expect(report.guests[0]).toMatchObject({ id: 0, zone: 'inside' });
    expect(report.guests[0].distance).toBeCloseTo(20, 6);
    expect(report.worst).toBe('inside');
  });

  it('reports the furthest out anyone is, and each guest on their own', () => {
    const boundary = new GuestBoundary();
    const scene = (at: number, a: number, b: number, c: number): MissionState => snapshot({ at, guests: [{ pos: off(a) }, { pos: off(-b, 900) }, { pos: off(c, 1000) }] });
    boundary.update(scene(1, 0, 0, 0));
    boundary.update(scene(2, 0, B.margin + 10, B.outside + 10));
    const report = boundary.update(scene(3, 0, B.margin + 10, B.outside + 10));
    expect(report.changes.map((c) => [c.guestId, c.to])).toEqual([
      [1, 'margin'],
      [2, 'outside'],
    ]);
    expect(report.worst).toBe('outside');
    expect(report.guests.map((g) => g.zone)).toEqual(['inside', 'margin', 'outside']);
    expect([0, 1, 2].map((id) => boundary.zoneOf(id))).toEqual(['inside', 'margin', 'outside']);
  });
});

describe('what is not a crossing', () => {
  it('takes where everyone stands at first sight as the start', () => {
    const boundary = new GuestBoundary();
    const first = boundary.update(snapshot({ at: 5, guests: [{ pos: off(B.outside + 100) }] }));
    const later = boundary.update(snapshot({ at: 9, guests: [{ pos: off(B.outside + 100) }] }));
    expect(first.changes).toEqual([]);
    expect(later.changes).toEqual([]);
    // Coming back in is still worth knowing.
    const back = ride(boundary, 9, [{ seconds: 1, metres: 0 }]);
    expect(brief(back.changes)).toEqual(['outside>inside:position']);
  });

  it('leaves a group alone that is following a Lead who has left the line', () => {
    const boundary = new GuestBoundary();
    const changes: BoundaryChange[] = [];
    // The Lead rides a long arc 300 m off the line and back, with a guest 3 seconds behind on the same track,
    // swinging 40 m either side of it.
    const track = (t: number): Vec => ({ x: 1000 + 300 * Math.sin(Math.min(Math.PI, Math.max(0, t / 20))), y: 30 * t });
    let furthest = 0;
    for (let i = 0; i <= 700; i++) {
      const t = i * 0.1;
      const behind = track(t - 3);
      const guest = { x: behind.x + 40 * Math.sin(t * 1.3), y: behind.y };
      furthest = Math.max(furthest, Math.abs(guest.x - 1000));
      changes.push(...boundary.update(snapshot({ at: t, lead: track(t), guests: [{ pos: guest }] })).changes);
    }
    expect(furthest).toBeGreaterThan(B.outside);
    expect(changes).toEqual([]);
  });

  it('still reports a guest who leaves both the line and the Lead\'s track', () => {
    const boundary = new GuestBoundary();
    const changes: BoundaryChange[] = [];
    for (let i = 0; i <= 300; i++) {
      const t = i * 0.1;
      const lead = { x: 1000, y: 30 * t };
      // On the Lead's track for ten seconds, then away to the side at 12 m/s.
      const guest = { x: 1000 + Math.max(0, t - 10) * 12, y: 30 * (t - 2) };
      changes.push(...boundary.update(snapshot({ at: t, lead, guests: [{ pos: guest }] })).changes);
    }
    expect(brief(changes)).toEqual(['inside>margin:position', 'margin>outside:position']);
    expect(changes[0].distance).toBeGreaterThanOrEqual(B.margin);
    expect(changes[1].distance).toBeGreaterThanOrEqual(B.outside);
  });

  it('remembers where the Lead walked during an incident, since the group is led on from there', () => {
    const boundary = new GuestBoundary();
    const changes: BoundaryChange[] = [];
    const guest = (at: number, pos: Vec, lead: Vec, phase = 'tour'): void => {
      changes.push(...boundary.update(snapshot({ at, lead, phase, guests: [{ pos }] })).changes);
    };
    guest(0, { x: 1000, y: 380 }, { x: 1000, y: 400 });
    // The Lead goes 400 m off the line on foot, looking for someone. Nobody is tracked meanwhile.
    for (let i = 1; i <= 100; i++) guest(i, { x: 1000, y: 380 }, { x: 1000 + 4 * i, y: 400 + i }, 'incident');
    // Back to riding: the guest comes along the way the Lead went.
    for (let i = 0; i <= 100; i++) guest(101 + i * 0.5, { x: 1000 + 4 * i, y: 400 + i + 25 }, { x: 1400, y: 500 });
    expect(changes).toEqual([]);
  });

  it('starts again without a word when the line is re-laid under the group', () => {
    const boundary = new GuestBoundary();
    const moved = LINE.map((p) => ({ x: p.x + 400, y: p.y }));
    boundary.update(snapshot({ at: 1, guests: [{ pos: off(10) }] }));
    const relaid = boundary.update(snapshot({ at: 2, route: moved, guests: [{ pos: off(10) }] }));
    const after = boundary.update(snapshot({ at: 3, route: moved, guests: [{ pos: off(10) }] }));
    expect(relaid.changes).toEqual([]);
    expect(after.changes).toEqual([]);
    expect(after.worst).toBe('outside');
  });

  it('reads nothing off the top of the run, an incident, or a shift with no tour', () => {
    const boundary = new GuestBoundary();
    const far = [{ pos: off(B.outside + 50) }];
    for (const scene of [
      { stage: 'plan' },
      { stage: 'muster' },
      { stage: 'complete' },
      { phase: 'incident' },
      { phase: 'debrief' },
      { tour: false },
      { route: [LINE[0]] },
      { route: [] },
    ]) {
      const report = boundary.update(snapshot({ at: 1, guests: far, ...scene }));
      expect(report).toEqual({ changes: [], worst: 'inside', guests: [] });
    }
  });
});

describe('what the rules say outright', () => {
  it('reports a guest the rules call drifting or off at a missed turn, wherever they are', () => {
    for (const trouble of ['drifting', 'missed-turn'] as const) {
      const boundary = new GuestBoundary();
      const out = ride(boundary, 10, [
        { seconds: 1, metres: 10 },
        { seconds: 1, metres: 10, trouble },
        { seconds: 1, metres: 10 },
      ]);
      expect(brief(out.changes)).toEqual(['inside>margin:trouble', 'margin>inside:trouble']);
      // At once: the rules have already waited as long as they wait.
      expect(out.changes[0].at).toBeCloseTo(11.1, 6);
    }
  });

  it('reports a named trouble even at first sight', () => {
    const boundary = new GuestBoundary();
    const report = boundary.update(snapshot({ at: 4, guests: [{ pos: off(10), trouble: 'drifting' }, { pos: off(0) }] }));
    expect(report.changes).toEqual([{ guestId: 0, from: 'inside', to: 'margin', distance: 10, cause: 'trouble', at: 4 }]);
    expect(report.worst).toBe('margin');
  });

  it('says nothing for troubles that are not about leaving the line', () => {
    for (const trouble of ['lagging', 'stopped', 'refusing', 'hesitating'] as const) {
      const boundary = new GuestBoundary();
      const out = ride(boundary, 10, [
        { seconds: 1, metres: 10 },
        { seconds: 1, metres: 10, trouble },
      ]);
      expect(out.changes).toEqual([]);
    }
  });

  it('goes on from a named trouble to outside by position, and calls that a reading of position', () => {
    const boundary = new GuestBoundary();
    const out = ride(boundary, 10, [
      { seconds: 1, metres: 10 },
      { seconds: 1, metres: 40, trouble: 'missed-turn' },
      { seconds: 1, metres: B.outside + 30, trouble: 'missed-turn' },
    ]);
    expect(brief(out.changes)).toEqual(['inside>margin:trouble', 'margin>outside:position']);
  });

  it('stops following a guest the rules have lost sight of, and says they are no longer tracked', () => {
    for (const gone of [{ status: 'separated' }, { state: 'away' }, { status: 'awaiting-rescue' }, { status: 'at-lodge' }]) {
      const boundary = new GuestBoundary();
      const out = ride(boundary, 10, [
        { seconds: 1, metres: 0 },
        { seconds: 1, metres: B.outside + 30 },
      ]);
      expect(brief(out.changes)).toEqual(['inside>outside:position']);
      // Their position is now only where they were last seen. It is not followed, and going is not coming back.
      const report = boundary.update(snapshot({ at: out.at + 0.1, guests: [{ pos: off(B.outside + 30), ...gone }] }));
      expect(brief(report.changes)).toEqual(['outside>inside:untracked']);
      expect(report.worst).toBe('inside');
      expect(report.guests).toEqual([]);
      const still = boundary.update(snapshot({ at: out.at + 5, guests: [{ pos: off(B.outside + 900), ...gone }] }));
      expect(still.changes).toEqual([]);
    }
  });

  it('lets go of everyone when an incident starts', () => {
    const boundary = new GuestBoundary();
    const out = ride(boundary, 10, [
      { seconds: 1, metres: 0 },
      { seconds: 1, metres: B.margin + 20 },
    ]);
    const report = boundary.update(snapshot({ at: out.at + 0.1, phase: 'incident', guests: [{ pos: off(B.margin + 20) }] }));
    expect(brief(report.changes)).toEqual(['margin>inside:untracked']);
    expect(boundary.zoneOf(0)).toBe('inside');
  });
});

describe('reading and nothing else', () => {
  it('never writes to the state it is shown', () => {
    const boundary = new GuestBoundary();
    const changes: BoundaryChange[] = [];
    // A frozen snapshot: any write would throw.
    for (let i = 0; i <= 40; i++) {
      const state = deepFreeze(snapshot({ at: i * 0.1, lead: { x: 1000, y: i * 20 }, guests: [{ pos: off(i * 6) }, { pos: off(5), trouble: i > 20 ? 'drifting' : null }] }));
      expect(() => changes.push(...boundary.update(state).changes)).not.toThrow();
    }
    expect(changes.length).toBeGreaterThan(0);
  });

  it('gives the same report for the same snapshots, and forgets everything on reset', () => {
    const steps = [
      { seconds: 1, metres: 0 },
      { seconds: 1, metres: B.margin + 30 },
      { seconds: 1, metres: B.outside + 30 },
    ];
    const boundary = new GuestBoundary();
    const first = ride(boundary, 10, steps).changes;
    boundary.reset();
    expect(boundary.zoneOf(0)).toBe('inside');
    const second = ride(boundary, 10, steps).changes;
    expect(second).toEqual(first);
    expect(second.length).toBe(2);
    const other = ride(new GuestBoundary(), 10, steps).changes;
    expect(other).toEqual(first);
  });
});
