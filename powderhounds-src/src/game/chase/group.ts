import { clamp, smoothstep, type Vec } from '../../sim/geometry';
import type { MissionState } from '../../sim/types';

/** Only riders the simulation still draws as part of the group; an `away`/missing guest has no camera position. */
export interface NearbyRider {
  pos: Vec;
  dog: boolean;
  lagging: boolean;
  offRoute: boolean;
}

export function groupRiders(s: MissionState): NearbyRider[] {
  const riders: NearbyRider[] = [];
  for (const guest of s.tour ? s.guests : []) {
    if (guest.state !== 'held' && guest.state !== 'skiing' && guest.state !== 'waiting' && guest.state !== 'shaken') continue;
    const roster = s.tour?.guests[guest.id];
    if (roster && roster.status !== 'with-group') continue;
    riders.push({
      pos: guest.pos,
      dog: false,
      lagging: roster?.trouble === 'lagging',
      offRoute: roster?.trouble === 'drifting' || roster?.trouble === 'missed-turn',
    });
  }
  const m = s.moxie;
  // Alerting/ranging Moxie may be alongside a hidden person. Don't track her via a follow-camera cue there.
  if (!m.aboard && !m.shuttle && (m.state === 'heel' || m.state === 'returning')) {
    riders.push({ pos: m.pos, dog: true, lagging: false, offRoute: false });
  }
  return riders;
}

/** A bounded composition bias from nearby riders; no tracking a farthest rider. */
export function groupFrame(at: Vec, heading: number, riders: readonly NearbyRider[]): { room: number; side: number; ahead: number } {
  const cos = Math.cos(heading);
  const sin = Math.sin(heading);
  let spread = 0;
  let side = 0;
  let ahead = 0;
  let weight = 0;
  for (const { pos, dog } of riders) {
    const x = pos.x - at.x;
    const y = pos.y - at.y;
    const d = Math.hypot(x, y);
    const w = (1 - smoothstep(210, 405, d)) * (dog ? 0.6 : 1);
    weight += w;
    spread += smoothstep(35, 185, d) * w;
    side += clamp((-x * sin + y * cos) / 170, -1, 1) * w;
    ahead += clamp((x * cos + y * sin) / 140, -1, 1) * w;
  }
  return { room: spread / Math.max(1, weight), side: side / Math.max(2, weight), ahead: ahead / Math.max(2, weight) };
}

/** Summary, not an X-ray marker: projection and line of sight are decided by the scene. */
type Direction = 'behind' | 'left' | 'right' | 'ahead';

export function groupAwareness(riders: readonly NearbyRider[], classify: (pos: Vec, dog: boolean) => Direction | null): string {
  const guests = { behind: 0, left: 0, right: 0, ahead: 0 };
  let lagging = 0, offRoute = 0;
  let moxie: Direction | null = null;
  for (const r of riders) {
    const where = classify(r.pos, r.dog);
    if (!where) continue;
    if (r.dog) moxie = where;
    else {
      guests[where]++;
      if (r.lagging) lagging++;
      if (r.offRoute) offRoute++;
    }
  }
  return [
    moxie ? `Moxie ${moxie}` : '',
    ...(Object.entries(guests) as [Direction, number][]).filter(([, count]) => count > 0)
      .map(([where, count]) => `${count} ${count === 1 ? 'guest' : 'guests'} ${where}`),
    lagging ? `${lagging} falling behind` : '',
    offRoute ? `${offRoute} off route` : '',
  ].filter(Boolean).join(' · ');
}
