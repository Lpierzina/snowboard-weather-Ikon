// Where each guest is against the line the Lead marked, for the controller to say so.
//
// The rules have no event for "a guest has crossed the boundary". They have the marked line, two distances from
// it that they use themselves (`TOUR.offWarn`, where being off the line is worth a word, and `TOUR.corridor`, where
// a cautious guest stops), every visible guest's position, and what is going wrong with each guest. This reads
// those and nothing else, and reports the crossings. It changes nothing: the rules never hear of it.
//
// A guest is at the boundary for one of two reasons. The rules say so: their trouble is drifting off the line or a
// missed turn. Or their own position says so: further from the marked line than those distances, and not on the
// Lead's track. Guests ride the Lead's track, so a Lead who leaves the line takes the group with them; that is the
// Lead's doing, the navigation readout already says it, and it is not reported here.
//
// A guest nobody can see is not tracked. Once the rules call a guest away, their position is where they were last
// seen and stays there, so nothing here can follow someone who has gone.

import type { Vec } from '../sim/geometry';
import { closestPointOnPolyline, dist } from '../sim/geometry';
import { TOUR } from '../sim/tour';
import type { MissionState, TourTrouble } from '../sim/types';

/** Tunable. Distances are metres from the marked line; times are seconds on the shift clock. */
export const GUEST_BOUNDARY = {
  /** The two bands, straight from the rules. */
  margin: TOUR.offWarn,
  outside: TOUR.corridor,
  /** A guest has to come this far back inside a band's edge to leave it, so one riding along the edge does not flicker. */
  hysteresis: 14,
  /** How long a guest has to stay across an edge before it counts, going out and coming back. */
  enterDwell: 0.3,
  leaveDwell: 0.6,
  /** Suppress another warning in the same band for this long. Escalation has a separate cooldown. */
  warningCooldown: 4,
  /** Within this of where the Lead has ridden, a guest is following the Lead: their turns swing about 60 m off the track at most. */
  trackWidth: 70,
  /** How often the Lead's track is noted, and how much of it is kept. */
  crumbStep: 16,
  crumbMax: 1500,
} as const;

export type BoundaryZone = 'inside' | 'margin' | 'outside';

const RANK: Record<BoundaryZone, number> = { inside: 0, margin: 1, outside: 2 };
const ZONE: readonly BoundaryZone[] = ['inside', 'margin', 'outside'];

/** The troubles that are about leaving the line. The others (lagging, stopped, refusing, hesitating) are not. */
const OFF_LINE: readonly TourTrouble[] = ['drifting', 'missed-turn'];

export interface BoundaryChange {
  guestId: number;
  from: BoundaryZone;
  to: BoundaryZone;
  /** Metres from the marked line when it changed. */
  distance: number;
  /**
   * `position`: the guest crossed an edge. `trouble`: the rules named or cleared a trouble that is about leaving the
   * line. `untracked`: the guest stopped being tracked (out of sight, at the lodge, an incident) while over an edge.
   */
  cause: 'position' | 'trouble' | 'untracked';
  /** Shift-clock second. */
  at: number;
}

export interface BoundaryReport {
  changes: BoundaryChange[];
  /** The furthest out any tracked guest is. */
  worst: BoundaryZone;
  guests: { id: number; zone: BoundaryZone; distance: number }[];
}

interface Tracked {
  /** From position alone, and from position and trouble together. */
  geo: BoundaryZone;
  zone: BoundaryZone;
  /** The rules have named a trouble for them that is about leaving the line. */
  named: boolean;
  pending: { zone: BoundaryZone; since: number } | null;
  distance: number;
}

const EMPTY: BoundaryReport = { changes: [], worst: 'inside', guests: [] };

/** The band a distance falls in, given the band it was in: edges are crossed outward at once and inward only by `hysteresis`. */
export function bandOf(distance: number, was: BoundaryZone): BoundaryZone {
  const B = GUEST_BOUNDARY;
  if (distance >= B.outside) return 'outside';
  if (was === 'outside' && distance >= B.outside - B.hysteresis) return 'outside';
  if (distance >= B.margin) return 'margin';
  if (was !== 'inside' && distance >= B.margin - B.hysteresis) return 'margin';
  return 'inside';
}

export class GuestBoundary {
  private readonly tracked = new Map<number, Tracked>();
  /** Where the Lead has been seen to ride on this descent. */
  private crumbs: Vec[] = [];
  private routeKey = '';

  reset(): void {
    this.tracked.clear();
    this.crumbs = [];
    this.routeKey = '';
  }

  zoneOf(guestId: number): BoundaryZone {
    return this.tracked.get(guestId)?.zone ?? 'inside';
  }

  private onLeadTrack(p: Vec): boolean {
    const reach = GUEST_BOUNDARY.trackWidth;
    for (let i = this.crumbs.length - 1; i >= 0; i--) {
      const c = this.crumbs[i];
      if (Math.abs(c.x - p.x) <= reach && Math.abs(c.y - p.y) <= reach && dist(c, p) <= reach) return true;
    }
    return false;
  }

  /** Read a snapshot at a bounded cadence; this never writes to the simulation. */
  update(state: MissionState): BoundaryReport {
    const tour = state.tour;
    const B = GUEST_BOUNDARY;
    // The Lead's track is kept through an incident too: the group is led on from wherever the search took them.
    if (tour && tour.stage === 'descent') {
      const lead = state.player.pos;
      const last = this.crumbs[this.crumbs.length - 1];
      if (!last || dist(last, lead) >= B.crumbStep) {
        this.crumbs.push({ x: lead.x, y: lead.y });
        if (this.crumbs.length > B.crumbMax) this.crumbs.shift();
      }
    } else this.crumbs = [];
    // Only on the descent, with the group riding: at the top nobody has left, and in an incident the Lead is on foot looking.
    if (!tour || tour.stage !== 'descent' || state.phase !== 'tour' || tour.route.length < 2) {
      const changes = this.untrackAll(state.clock.shift);
      return changes.length > 0 ? { changes, worst: 'inside', guests: [] } : EMPTY;
    }
    const now = state.clock.shift;
    const line = tour.route.map((p) => p.pos);
    // A line that has been re-laid (the flagged exit after a slide, the alternate way down) moves under everyone at once.
    const key = tour.route.map((p) => `${p.id}:${p.pos.x}:${p.pos.y}`).join(',');
    const relaid = key !== this.routeKey;
    this.routeKey = key;

    const changes: BoundaryChange[] = [];
    const guests: BoundaryReport['guests'] = [];
    let worst = 0;
    for (const g of tour.guests) {
      const seen = state.guests[g.id];
      const entry = this.tracked.get(g.id);
      if (g.status !== 'with-group' || !seen || seen.state === 'away') {
        if (entry) {
          this.tracked.delete(g.id);
          if (entry.zone !== 'inside') changes.push({ guestId: g.id, from: entry.zone, to: 'inside', distance: entry.distance, cause: 'untracked', at: now });
        }
        continue;
      }
      const distance = closestPointOnPolyline(seen.pos, line).distance;
      const was = entry?.geo ?? 'inside';
      let band = bandOf(distance, was);
      if (band !== 'inside' && this.onLeadTrack(seen.pos)) band = 'inside';
      const named = g.trouble !== null && OFF_LINE.includes(g.trouble);

      let t = entry;
      if (!t || relaid) {
        // First sight of them, or a new line: where they stand now is where they start, and position alone reports nothing.
        const before = t?.zone ?? 'inside';
        const zone = ZONE[Math.max(RANK[band], named ? 1 : 0)];
        t = { geo: band, zone, named, pending: null, distance };
        this.tracked.set(g.id, t);
        // A trouble the rules have named is theirs, not a reading of position, and is reported whenever it is first seen.
        if (named && RANK[before] < RANK.margin) changes.push({ guestId: g.id, from: before, to: zone, distance, cause: 'trouble', at: now });
      } else {
        t.distance = distance;
        if (band === t.geo) t.pending = null;
        else {
          if (!t.pending || t.pending.zone !== band) t.pending = { zone: band, since: now };
          const dwell = RANK[band] > RANK[t.geo] ? B.enterDwell : B.leaveDwell;
          if (now - t.pending.since >= dwell) {
            t.geo = band;
            t.pending = null;
          }
        }
        const zone = ZONE[Math.max(RANK[t.geo], named ? 1 : 0)];
        if (zone !== t.zone) {
          changes.push({ guestId: g.id, from: t.zone, to: zone, distance, cause: named !== t.named ? 'trouble' : 'position', at: now });
          t.zone = zone;
        }
        t.named = named;
      }
      worst = Math.max(worst, RANK[t.zone]);
      guests.push({ id: g.id, zone: t.zone, distance });
    }
    return { changes, worst: ZONE[worst], guests };
  }

  private untrackAll(now: number): BoundaryChange[] {
    const changes: BoundaryChange[] = [];
    for (const [id, entry] of this.tracked) {
      if (entry.zone !== 'inside') changes.push({ guestId: id, from: entry.zone, to: 'inside', distance: entry.distance, cause: 'untracked', at: now });
    }
    this.tracked.clear();
    return changes;
  }
}
