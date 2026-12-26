// The Patrol Camera: which illustrative still the HUD shows, and what it says under it.
//
// Nothing here draws or touches the page. The table maps each subject and action state to
// a photo and a caption, and the director decides which subject is on screen from what the
// player is pointing at, what they pinned, and what the shared mission state says is
// happening. Every image state is read from the mission state, so a photo of a helicopter
// in the air can only come up while the helicopter is in the air.
//
// The stills are illustration. They never show where anyone is buried, and nothing in the
// game reads the camera.
//
// After it is the other camera, the scene's view of the mountain: the look a controller's
// right stick asks of the view from above. That is arithmetic too. The scene decides where
// the view points and adds the look to it.
//
// Then the Lead's field cameras: which of the three is in use and what a saved game
// comes back with, where Third-Person Follow looks, and which way on the mountain a
// direction on the stick means under it. Arithmetic again: the scene draws from it.
//
// Last are the snowcat's two: the driver's seat and the view from outside, and where a
// driver's head turns in the cab.

import { droneAirborne, droneStatus } from '../sim/drone';
import type { Vec } from '../sim/geometry';
import { clamp, dist, smoothstep } from '../sim/geometry';
import { atTheSlide } from '../sim/point-rescue';
import { LANDMARKS, ZONES } from '../sim/resort';
import { bandWords } from '../sim/search';
import { TOURS } from '../sim/tours';
import type { AbilityId, AbilityStatus, MissionState } from '../sim/types';
import type { HeliDropState } from '../sim/heli-drop';
import { metresText } from '../sim/units';

/** The subjects with photographs. */
export type PhotoSubject = 'lead' | 'moxie' | 'tomas' | 'ines' | 'helicopter' | 'drone' | 'cannon' | 'probe';
/** `group` is the guests on a tour. Nobody photographed them: the camera shows the group's game icon and a caption. */
export type CameraSubject = PhotoSubject | 'group';
export type ShotState = 'standby' | 'active' | 'alert';

export interface CameraShot {
  /** File name under src/assets/camera. Empty where there is no photograph: the HUD shows the subject's game icon instead. */
  file: string;
  /** What the photo shows, for a screen reader. */
  alt: string;
  /** The status line under the photo, read from the current shift. */
  caption: (s: MissionState) => string;
}

export interface CameraEntry {
  name: string;
  /** Which of the shots the shift's state calls for right now. */
  state: (s: MissionState) => ShotState;
  shots: { standby: CameraShot; active: CameraShot; alert?: CameraShot };
}

/** Seconds, on the shift clock, that a one-off event stays "in action" on the camera. */
export const CAMERA_HOLD = { blast: 6, ping: 4, moment: 7 } as const;

/** Seconds of real time for the camera's own timers. */
export const CAMERA_TIMING = {
  /** A pointer has to rest this long before its preview comes up. */
  dwell: 0.16,
  /** A preview stays this long after the pointer leaves, so crossing a gap between two cards does not blink. */
  grace: 0.12,
  /** A photo shown because a tool was just used. */
  flash: 3.5,
  /** A photo asked for by name: the Info button, or stepping through the set. */
  info: 8,
  /** The finished status of an action, before the camera goes back to the pinned photo. */
  done: 2.8,
} as const;

export const SUBJECT_ORDER: readonly PhotoSubject[] = ['lead', 'moxie', 'tomas', 'ines', 'helicopter', 'drone', 'cannon', 'probe'];

export const ABILITY_SUBJECT: Record<AbilityId, PhotoSubject> = {
  'moxie-search': 'moxie',
  'moxie-recall': 'moxie',
  probe: 'probe',
  'patrol-charge': 'lead',
  'ridge-cannon': 'cannon',
  drone: 'drone',
  snowcat: 'ines',
  helicopter: 'helicopter',
};

/** Roster cards that have a photo, by the key the crew strip gives them. */
export const ROSTER_SUBJECT: Record<string, PhotoSubject | undefined> = {
  lead: 'lead',
  moxie: 'moxie',
  tomas: 'tomas',
  ines: 'ines',
  flight: 'helicopter',
  drone: 'drone',
};

const TREND_WORDS = { closer: 'closer', farther: 'farther', same: 'about the same', first: 'first ping' } as const;

function recentBlast(s: MissionState, tool: 'patrol-charge' | 'ridge-cannon'): MissionState['facts']['mitigations'][number] | null {
  const last = s.facts.mitigations[s.facts.mitigations.length - 1];
  if (!last || last.tool !== tool) return null;
  const age = s.clock.shift - last.at;
  return age >= 0 && age < CAMERA_HOLD.blast ? last : null;
}

function recentPing(s: MissionState): MissionState['search']['lastReading'] {
  const reading = s.search.lastReading;
  if (!reading || s.patient || s.phase !== 'incident') return null;
  const age = s.clock.shift - reading.at;
  return age >= 0 && age < CAMERA_HOLD.ping ? reading : null;
}

function digging(s: MissionState): boolean {
  return s.phase === 'incident' && !!s.search.strike && !s.patient && s.search.digProgress > 0;
}

function leadLine(s: MissionState): string {
  const p = s.player;
  if (p.channel?.kind === 'shovel-snowmobile') return 'Digging snow away from the track';
  if (p.channel) return p.channel.kind === 'recheck' ? `Inspecting ${p.channel.zoneId ? ZONES[p.channel.zoneId].name : 'the zone'}` : 'Stabilising the patient';
  if (digging(s)) return `Digging: ${Math.round(s.search.digProgress * 100)}%`;
  const charge = recentBlast(s, 'patrol-charge');
  if (charge) return `Patrol Charge used on ${ZONES[charge.zoneId].name}`;
  if (s.phase === 'briefing') return s.tour ? 'At the Patrol Hut, planning the tour' : 'At the Patrol Hut for the briefing';
  const def = s.tour ? TOURS[s.tour.tourId] : null;
  if (s.phase === 'muster') return def && def.backcountry.length > 0 ? `At ${def.startName}, reading the upper route` : `At ${def?.startName ?? 'the top'}, at the front of the group`;
  if (p.mode === 'ski') return s.tour?.committed ? 'On skis, leading the group outside the resort' : s.heliDrop?.tomasDay ? 'On skis, chasing Tomas' : s.heliDrop?.moxieDay ? 'On skis, flagging rocks' : 'On skis, leading the group';
  const point = s.heliDrop?.point;
  if (point && p.mode === 'foot' && atTheSlide(point)) return point.rescuers.lead.status || 'On the debris, with the rescue sled';
  return p.mode === 'foot' ? 'On foot' : p.mode === 'snowmobile' ? 'On the snowmobile' : p.mode === 'towing' ? 'Towing the rescue sled' : 'Driving the snowcat';
}

/** How long Moxie's alert holds the picture when the group was already stopped, in seconds. */
const TOUR_ALERT_SECONDS = 7;

/**
 * On a tour Moxie's alert is the moment she leaves the back of the group. It lasts until the Lead has the
 * group held, and never less than a few seconds, so it is seen even when the group was already standing still.
 */
export function tourAlerting(s: MissionState): boolean {
  const alert = s.tour?.alert;
  if (!alert || s.phase !== 'incident') return false;
  return !alert.held || s.clock.shift - alert.at < TOUR_ALERT_SECONDS;
}

function moxieLine(s: MissionState): string {
  const m = s.moxie;
  if (tourAlerting(s) && s.tour?.alert) return s.tour.alert.kind === 'missing' ? 'Alerting: someone is missing from the group' : 'Alerting: the group is not whole';
  if (m.shuttle) return m.cue;
  if (m.state === 'recovering') return `Recovering: ${Math.ceil(m.recoverIn)} s`;
  if (m.aboard) return 'Riding with the patient';
  return m.cue;
}

function catLine(s: MissionState): string {
  if (s.tour) return s.cat.status;
  return s.cat.state === 'enroute' ? `Climbing: ${metresText(s.cat.remaining)} to ${LANDMARKS['bowl-bench'].name}` : s.cat.status;
}

function probeLine(s: MissionState): string {
  const reading = recentPing(s);
  if (reading) return reading.band === 'strike' ? 'Strike: dig here' : `${bandWords(reading.band)} · ${TREND_WORDS[reading.trend]}`;
  if (s.search.strike && !s.patient) return 'Strike marked';
  const last = s.phase === 'incident' && !s.patient ? s.search.lastReading : null;
  return last ? `Last reading: ${bandWords(last.band)}` : 'In the patrol kit';
}

/**
 * The shared mapping: every photo and caption, keyed by subject and action state. The HUD resolves
 * `file` to a built asset; a file that is missing falls back to the subject's game icon and this text.
 */
export const CAMERA: Record<PhotoSubject, CameraEntry> = {
  lead: {
    name: 'Lead',
    state: (s) => {
      const p = s.player;
      if (s.phase === 'briefing') return 'standby';
      if (p.channel || digging(s) || recentBlast(s, 'patrol-charge')) return 'active';
      return p.mode === 'foot' && !p.moving && dist(p.pos, LANDMARKS['patrol-hut'].pos) < 220 ? 'standby' : 'active';
    },
    shots: {
      standby: { file: 'lead-standby.webp', alt: 'The patrol lead in a red jacket and white helmet outside the Patrol Hut', caption: leadLine },
      active: { file: 'lead-active.webp', alt: 'The patrol lead wading through deep snow with the patrol kit on their back', caption: leadLine },
    },
  },
  moxie: {
    name: 'Moxie',
    state: (s) => {
      const m = s.moxie;
      if (m.aboard) return 'standby';
      // On a tour her alert is the moment she leaves the back of the group, before she has found anyone.
      if (tourAlerting(s)) return 'alert';
      return m.state === 'alert' ? 'alert' : m.state === 'ranging' || m.state === 'clue' || m.state === 'interest' ? 'active' : 'standby';
    },
    shots: {
      standby: { file: 'moxie-standby.webp', alt: 'Moxie, the rescue dog, sitting alert in her amber patrol harness', caption: moxieLine },
      active: { file: 'moxie-search.webp', alt: 'Moxie working across avalanche debris with her nose down', caption: moxieLine },
      alert: { file: 'moxie-alert.webp', alt: 'Moxie braced on the debris, barking her alert', caption: moxieLine },
    },
  },
  tomas: {
    name: 'Tomas',
    state: (s) => (s.tomas.state === 'posted' && s.tomas.post === 'summit' ? 'standby' : 'active'),
    shots: {
      standby: { file: 'tomas-standby.webp', alt: 'Tomas in a blue jacket and amber helmet at Summit Station', caption: (s) => s.tomas.status },
      active: { file: 'tomas-active.webp', alt: 'Tomas on the ridge beside a control pole, reporting by radio', caption: (s) => s.tomas.status },
    },
  },
  ines: {
    name: 'Ines · Snowcat',
    state: (s) => (s.cat.state === 'enroute' || s.cat.state === 'driven' ? 'active' : 'standby'),
    shots: {
      standby: { file: 'ines-standby.webp', alt: 'Ines in the cab of the orange snowcat, parked', caption: catLine },
      active: { file: 'ines-active.webp', alt: 'The orange snowcat climbing a snow road through the trees in falling snow', caption: catLine },
    },
  },
  helicopter: {
    name: 'Helicopter',
    state: (s) => (s.heli.state === 'inbound' || s.heli.state === 'departing' || s.heli.state === 'gone' ? 'active' : 'standby'),
    shots: {
      standby: { file: 'helicopter-standby.webp', alt: 'The blue rescue helicopter on the pad, rotors still', caption: (s) => s.heli.status },
      active: { file: 'helicopter-active.webp', alt: 'The blue rescue helicopter in the air above the snow', caption: (s) => s.heli.status },
    },
  },
  drone: {
    name: 'Drone',
    state: (s) => (droneAirborne(s.drone) ? 'active' : 'standby'),
    shots: {
      standby: { file: 'drone-standby.webp', alt: 'The patrol drone on its pad beside the Patrol Hut', caption: (s) => droneStatus(s.drone) },
      active: { file: 'drone-active.webp', alt: 'The patrol drone in flight over the snow', caption: (s) => droneStatus(s.drone) },
    },
  },
  cannon: {
    name: 'Ridge Cannon',
    state: (s) => (recentBlast(s, 'ridge-cannon') ? 'active' : 'standby'),
    shots: {
      standby: {
        file: 'cannon-standby.webp',
        alt: 'The Ridge Cannon and its shed on the ridge, quiet',
        caption: (s) => (s.cannonCooldown > 0 ? `Crew resetting: ${Math.ceil(s.cannonCooldown)} s` : 'Crew standing by'),
      },
      active: {
        file: 'cannon-active.webp',
        alt: 'The Ridge Cannon seen from a distance during control work, snow running on the far slope',
        caption: (s) => {
          const shot = recentBlast(s, 'ridge-cannon');
          return shot ? `Control shot on ${ZONES[shot.zoneId].name}` : 'Control shot';
        },
      },
    },
  },
  probe: {
    name: 'Echo Probe',
    state: (s) => (recentPing(s) ? 'active' : 'standby'),
    shots: {
      standby: { file: 'probe-standby.webp', alt: 'A gloved patroller holding a rescue probe', caption: probeLine },
      active: { file: 'probe-active.webp', alt: 'Gloved hands pushing a probe into avalanche debris', caption: probeLine },
    },
  },
};

/** What the group did together a moment ago, while it is still worth showing. */
function recentMoment(s: MissionState): NonNullable<NonNullable<MissionState['tour']>['moment']> | null {
  const t = s.tour;
  if (!t?.moment || !TOURS[t.tourId].setPieces || (s.phase !== 'tour' && s.phase !== 'incident')) return null;
  const age = s.clock.shift - t.moment.at;
  return age >= 0 && age < CAMERA_HOLD.moment ? t.moment : null;
}

function groupLine(s: MissionState): string {
  const t = s.tour;
  if (!t) return 'No group on the hill';
  const moment = recentMoment(s);
  if (moment) return moment.text;
  const def = TOURS[t.tourId];
  if (s.phase === 'briefing') return `${t.guests.length} guests booked, waiting to hear the plan`;
  if (s.phase === 'muster') return `${t.guests.length} guests at ${def.startName}`;
  const h = t.headcount;
  if (t.hold && t.order === 'hold') return `${t.hold.gathered} of ${t.hold.of} in at ${t.hold.name}`;
  return h.withGroup > 0 ? `${h.withGroup} following${t.pace === 'slow' ? ' at a slow pace' : ''}` : `${h.atLodge + h.handedOff} of ${h.total} accounted for`;
}

/**
 * The guests on a tour. There is no photograph of them in the set, so both shots are the group's
 * game icon with a caption read from the tour: a missing photo is said to be missing, never stood in for.
 */
export const GROUP_CAMERA: CameraEntry = {
  name: 'The group',
  state: (s) => (recentMoment(s) ? 'active' : 'standby'),
  shots: {
    standby: { file: '', alt: 'The tour group, shown as its game icon: there is no photograph of the guests', caption: groupLine },
    active: { file: '', alt: 'The tour group, shown as its game icon: there is no photograph of the guests', caption: groupLine },
  },
};

export function cameraEntry(subject: CameraSubject): CameraEntry {
  return subject === 'group' ? GROUP_CAMERA : CAMERA[subject];
}

export function shotFor(s: MissionState, subject: CameraSubject): { state: ShotState; shot: CameraShot } {
  const entry = cameraEntry(subject);
  const state = entry.state(s);
  const shot = entry.shots[state];
  return shot ? { state, shot } : { state: 'active', shot: entry.shots.active };
}

/** Something the mission state says is under way. The camera follows these without being asked. */
export interface CameraEvent {
  key: string;
  subject: CameraSubject;
  priority: number;
  /** Rescue events may take the camera from a lower-priority event that is still running. */
  rescue: boolean;
}

/** Everything in progress, read from the mission state alone. */
export function cameraEvents(s: MissionState): CameraEvent[] {
  const out: CameraEvent[] = [];
  if (s.phase === 'debrief') return out;
  const add = (key: string, subject: CameraSubject, priority: number, rescue = false): void => {
    out.push({ key, subject, priority, rescue });
  };
  const p = s.player;
  // Hands on the patient first, then the search for them, then the transport on its way, then everything else.
  if (p.channel?.kind === 'stabilize') add('stabilise', 'lead', 90, true);
  if (digging(s)) add('dig', 'lead', 90, true);
  const ping = recentPing(s);
  if (ping?.band === 'strike') add('strike', 'probe', 85, true);
  if (s.moxie.state === 'alert' && !s.moxie.aboard) add('moxie-alert', 'moxie', 80, true);
  const tour = s.tour;
  if (tourAlerting(s)) add('tour-alert', 'moxie', 82, true);
  if (tour && s.tomas.state === 'transport') add('tomas-sled', 'tomas', 58, true);
  // The group's set pieces: dropping in, gathering, reaching the lodge. Brief, and any rescue takes the camera from them.
  const moment = recentMoment(s);
  if (moment) add(`group-${moment.kind}`, 'group', 25);
  if (!s.moxie.aboard && (s.moxie.state === 'ranging' || s.moxie.state === 'clue' || s.moxie.state === 'interest')) add('moxie-search', 'moxie', 70, true);
  if (s.heli.state === 'inbound' || s.heli.state === 'departing') add('helicopter', 'helicopter', 60, true);
  if (s.cat.state === 'enroute') add('snowcat', 'ines', 55, true);
  if (recentBlast(s, 'ridge-cannon')) add('cannon', 'cannon', 50);
  if (recentBlast(s, 'patrol-charge')) add('charge', 'lead', 50);
  if (ping && ping.band !== 'strike') add('probe', 'probe', 45);
  if (p.channel?.kind === 'recheck') add('recheck', 'lead', 40);
  if (p.channel?.kind === 'shovel-snowmobile') add('shovel-track', 'lead', 32);
  if (droneAirborne(s.drone)) add('drone', 'drone', 35);
  // Tomas sent to a control point is the player's doing. His own ride to an incident is not, and does not take the camera.
  if (s.tomas.state === 'traveling' || s.tomas.state === 'rechecking' || s.tomas.state === 'vehicle-recovery') add('tomas', 'tomas', 30);
  return out;
}

export type CameraMode = 'idle' | 'pinned' | 'info' | 'action' | 'done' | 'preview';

export const MODE_TAG: Record<CameraMode, string> = { idle: '', pinned: 'Pinned', info: 'Info', action: 'In action', done: 'Done', preview: 'Preview' };

export interface CameraPreview {
  subject: CameraSubject;
  /** The ability button being pointed at, so a locked one can give its reason. */
  ability?: AbilityId | null;
  /** Keyboard focus does not wander the way a pointer does: it shows at once. */
  immediate?: boolean;
}

export interface CameraInput {
  /** Real seconds. */
  now: number;
  /** What the pointer or the keyboard focus is on, or null. */
  preview: CameraPreview | null;
  /** A subject the current selection or targeting mode is about, or null. */
  context: CameraSubject | null;
  /** Asked for only when a locked ability's reason is needed. */
  abilities: () => readonly AbilityStatus[];
}

export interface CameraFrame {
  subject: CameraSubject;
  name: string;
  state: ShotState;
  shot: CameraShot;
  /** The caption's status half, from the mission state. */
  status: string;
  mode: CameraMode;
  tag: string;
  /** Why the ability in question is unavailable, or empty. */
  why: string;
  /** True when this subject is the pinned one. */
  pinned: boolean;
}

interface Held {
  subject: CameraSubject;
  ability: AbilityId | null;
}

const heldKey = (h: { subject: CameraSubject; ability?: AbilityId | null } | null): string => (h ? `${h.subject}|${h.ability ?? ''}` : '');

function strongest(events: readonly CameraEvent[]): CameraEvent | null {
  let best: CameraEvent | null = null;
  for (const e of events) if (!best || e.priority > best.priority) best = e;
  return best;
}

/**
 * Decides what the camera shows. In order: a deliberate hover or focus, a photo the player just asked
 * for by using a tool, the action in progress, the finished status of the action that just ended, then
 * the pinned photo or the selection, then the patrol lead.
 *
 * An action in progress keeps the camera until it ends. Only a rescue event of higher priority takes
 * it away early, so two overlapping actions never trade places frame by frame.
 */
export class CameraDirector {
  pin: CameraSubject | null = null;
  private pinAt = 0;
  private context: CameraSubject | null = null;
  private contextAt = 0;
  private wantKey = '';
  private wantAt = 0;
  private shown: Held | null = null;
  private leftAt: number | null = null;
  private flash: (Held & { until: number }) | null = null;
  private current: CameraEvent | null = null;
  private done: { subject: CameraSubject; priority: number; until: number } | null = null;

  /** A new shift: nothing pinned, nothing remembered. */
  reset(): void {
    this.pin = null;
    this.context = null;
    this.wantKey = '';
    this.shown = null;
    this.leftAt = null;
    this.flash = null;
    this.current = null;
    this.done = null;
  }

  togglePin(subject: CameraSubject, now: number): void {
    if (this.pin === subject) {
      this.pin = null;
      return;
    }
    this.pin = subject;
    this.pinAt = now;
  }

  /** Show a subject for a moment because the player just did something with it. It does not pin. */
  note(subject: CameraSubject, now: number, ability: AbilityId | null = null, hold: number = CAMERA_TIMING.flash): void {
    this.flash = { subject, ability, until: now + hold };
  }

  /** The event that holds the camera, if any. */
  get event(): CameraEvent | null {
    return this.current;
  }

  /** A subject the pointer is resting on that is not on screen yet, so its photo can be fetched early. */
  pending(preview: CameraPreview | null): CameraSubject | null {
    return preview && heldKey(preview) !== heldKey(this.shown) ? preview.subject : null;
  }

  update(s: MissionState, input: CameraInput): CameraFrame {
    const now = input.now;

    const want = input.preview;
    const key = heldKey(want);
    if (key !== this.wantKey) {
      this.wantKey = key;
      this.wantAt = now;
    }
    if (want && key !== heldKey(this.shown) && (want.immediate || now - this.wantAt >= CAMERA_TIMING.dwell)) {
      this.shown = { subject: want.subject, ability: want.ability ?? null };
    }
    if (this.shown) {
      if (key === heldKey(this.shown)) this.leftAt = null;
      else if (!want) {
        this.leftAt ??= now;
        if (now - this.leftAt >= CAMERA_TIMING.grace) this.shown = null;
      }
    }
    if (!this.shown) this.leftAt = null;

    if (this.flash && now >= this.flash.until) this.flash = null;

    const events = cameraEvents(s);
    if (this.current) {
      const running = this.current.key;
      if (!events.some((e) => e.key === running)) {
        this.done = { subject: this.current.subject, priority: this.current.priority, until: now + CAMERA_TIMING.done };
        this.current = null;
      }
    }
    if (this.done && now >= this.done.until) this.done = null;
    const floor = this.current?.priority ?? this.done?.priority ?? null;
    if (floor === null) {
      this.current = strongest(events);
    } else {
      const rescue = strongest(events.filter((e) => e.rescue && e.priority > floor));
      if (rescue) {
        this.current = rescue;
        this.done = null;
      }
    }

    if (input.context !== this.context) {
      this.context = input.context;
      this.contextAt = now;
    }

    let subject: CameraSubject;
    let mode: CameraMode;
    let ability: AbilityId | null = null;
    if (this.shown) {
      subject = this.shown.subject;
      ability = this.shown.ability;
      mode = 'preview';
    } else if (this.flash) {
      subject = this.flash.subject;
      ability = this.flash.ability;
      mode = 'info';
    } else if (this.current) {
      subject = this.current.subject;
      mode = 'action';
    } else if (this.done) {
      subject = this.done.subject;
      mode = 'done';
    } else if (this.context && (!this.pin || this.contextAt >= this.pinAt)) {
      subject = this.context;
      mode = 'info';
    } else if (this.pin) {
      subject = this.pin;
      mode = 'pinned';
    } else {
      subject = 'lead';
      mode = 'idle';
    }
    // A preview of the subject that is already working, or already pinned, is not a detour: say what it is.
    if (mode === 'preview' || mode === 'info') {
      if (events.some((e) => e.subject === subject)) mode = 'action';
      else if (!this.current && !this.done && this.pin === subject) mode = 'pinned';
    }

    const { state, shot } = shotFor(s, subject);
    const status = ability ? input.abilities().find((a) => a.id === ability) : undefined;
    return {
      subject,
      name: cameraEntry(subject).name,
      state,
      shot,
      status: shot.caption(s),
      mode,
      tag: MODE_TAG[mode],
      // The reason a tool is unavailable belongs under its standby photo, not over an action in progress.
      why: status && !status.ok && mode !== 'action' ? status.reason : '',
      pinned: this.pin === subject,
    };
  }
}

// ---------------------------------------------------------------------------
// The field camera's look
// ---------------------------------------------------------------------------
//
// The scene's field camera follows the player, and on its riding setting looks ahead of them with speed. A
// controller's right stick leans that view the way the stick is pushed and lets it spring back when the stick is let
// go. The look is added to what the scene already does, never in place of it: the look ahead of a rider stays under
// the stick, and the player never leaves the picture.
//
// Nothing here smooths the stick itself. The spring is the camera's own weight, worked out exactly for whatever
// time has passed, so the view moves the same at any frame rate. With reduced motion there is no spring and no
// pulling back: the view is where the thumb puts it, and back in the middle the moment it lets go.

/** The field camera's settings, as the game's settings name them. */
export type FieldCameraMode = 'cinematic' | 'classic';

export const FIELD_CAMERAS: readonly FieldCameraMode[] = ['cinematic', 'classic'];

/** What each is called when a controller changes it. */
export const FIELD_CAMERA_NAME: Record<FieldCameraMode, string> = { cinematic: 'Guided Descent', classic: 'Classic follow' };

/** The setting after this one, for a button that steps through them. */
export function nextFieldCamera(mode: FieldCameraMode): FieldCameraMode {
  return FIELD_CAMERAS[(FIELD_CAMERAS.indexOf(mode) + 1) % FIELD_CAMERAS.length];
}

export interface LookPreset {
  /** How far the stick leans the view hard over, as a share of the room the scene gives the camera each way. */
  reach: number;
  /**
   * At full speed, looking back the way the player came reaches only this share as far, so the way ahead stays in
   * the picture. 1 leaves it alone.
   */
  behind: number;
  /** The spring, per second: following a held stick, and coming back once it is let go, at a standstill and at full speed. */
  follow: number;
  settle: number;
  settleFast: number;
  /** Pull back by this share with the stick hard over, so there is more to see where it points. */
  widen: number;
  /** False for reduced motion: no spring. The view is where the stick puts it. */
  eased: boolean;
}

/**
 * Tunable. One for each field camera setting, and `still` in place of either with reduced motion.
 *
 * The riding camera gets a softer spring that hurries back at speed, a shorter look behind, and a little room. The
 * classic one stays what it says: fixed on the player and one zoom, with a quick, plain lean.
 */
export const LOOK_PRESETS: Record<FieldCameraMode | 'still', LookPreset> = {
  cinematic: { reach: 0.48, behind: 0.5, follow: 13, settle: 9, settleFast: 15, widen: 0.05, eased: true },
  classic: { reach: 0.48, behind: 1, follow: 16, settle: 12, settleFast: 12, widen: 0, eased: true },
  still: { reach: 0.2, behind: 1, follow: 0, settle: 0, settleFast: 0, widen: 0, eased: false },
};

export function lookPreset(mode: FieldCameraMode, reducedMotion: boolean): LookPreset {
  return reducedMotion ? LOOK_PRESETS.still : (LOOK_PRESETS[mode] ?? LOOK_PRESETS.cinematic);
}

/** Tunable, and the same for every setting. */
export const LOOK_RULES = {
  /** The camera never leans further from the player than this share of its room for a look, so they stay in the picture. */
  margin: 0.78,
  /** The speeds, in metres a second, between which a rider counts as going from slow to flat out. The scene's riding camera uses the same two. */
  fromSpeed: 16,
  fullSpeed: 105,
  /** Closer to the middle than this, with nothing asked, the look is over. */
  rest: 0.002,
} as const;

export interface LookInput {
  /** The right stick after its dead zone: x toward the right of the screen, y toward the bottom, each -1..1. */
  x: number;
  y: number;
  /** False wherever the stick is not the camera's: a menu, a pause, the operations map, another device in the hand. The look goes back to the middle. */
  enabled: boolean;
  /** The player's camera sensitivity: how little of the stick's travel is the whole reach. 1 if left out. */
  sensitivity?: number;
  /** Stick up looks down the screen. */
  invertY?: boolean;
  /**
   * Anything that changes when the view should come back to the middle and stay there until the stick has been let
   * go: a counter bumped when the camera setting changes, say.
   */
  recenter?: number;
  mode: FieldCameraMode;
  reducedMotion: boolean;
  /** How fast the player is going, in metres a second, and which way, in world axes. Left out, they are standing. */
  speed?: number;
  heading?: Vec | null;
}

/** What the stick asks of the field camera right now. The scene adds it to its own framing with `leanWithLook`. */
export interface FieldLook {
  /** The lean, as a share of the camera's room: x toward the right of the map, y toward the bottom. Both 0 at rest. */
  x: number;
  y: number;
  /** A factor for the field zoom: 1 at rest, a little under it with the stick over. */
  zoom: number;
  /** True while the stick is leaning the view or the view is on its way back. */
  active: boolean;
}

const finite = (n: number | undefined, fallback: number): number => (typeof n === 'number' && Number.isFinite(n) ? n : fallback);

/**
 * The right stick's look. One per scene: call `update` every frame, with the stick or without, and read `look`.
 * It keeps no clock and reads nothing but what it is given.
 */
export class LookRig {
  /** The same object every frame, updated in place. */
  readonly look: FieldLook = { x: 0, y: 0, zoom: 1, active: false };
  private vx = 0;
  private vy = 0;
  private token: number | undefined;
  private parked = false;

  /** Back to the middle at once, with nothing remembered: a new shift, a rebuilt scene. */
  reset(): void {
    this.look.x = this.look.y = this.vx = this.vy = 0;
    this.look.zoom = 1;
    this.look.active = false;
    this.token = undefined;
    this.parked = false;
  }

  update(dt: number, input: LookInput): FieldLook {
    const look = this.look;
    const preset = lookPreset(input.mode, input.reducedMotion);
    const sx = clamp(finite(input.x, 0), -1, 1);
    const sy = clamp(finite(input.y, 0), -1, 1);
    const push = Math.hypot(sx, sy);

    // Asked back to the middle: stay there until the stick has been let go, so a held stick does not lean it again.
    if (input.recenter !== this.token) {
      // The first one seen is only where the count starts.
      this.parked = this.token !== undefined;
      this.token = input.recenter;
    }
    if (push === 0) this.parked = false;

    const pace = smoothstep(LOOK_RULES.fromSpeed, LOOK_RULES.fullSpeed, Math.max(0, finite(input.speed, 0)));
    let tx = 0;
    let ty = 0;
    if (input.enabled && !this.parked && push > 0) {
      // Sensitivity is how soon the stick gets to the whole reach. It never makes the reach longer.
      const gain = Math.min(Math.max(0, finite(input.sensitivity, 1)), 1 / push);
      tx = sx * gain;
      ty = sy * gain * (input.invertY ? -1 : 1);
      // At speed the look back up the hill is shorter: what is coming matters more than what has gone.
      const h = input.heading;
      const hl = h ? Math.hypot(h.x, h.y) : 0;
      if (h && hl > 1e-6 && pace > 0 && preset.behind < 1) {
        const hx = h.x / hl;
        const hy = h.y / hl;
        const along = tx * hx + ty * hy;
        if (along < 0) {
          const cut = along * (1 - preset.behind) * pace;
          tx -= hx * cut;
          ty -= hy * cut;
        }
      }
      tx *= preset.reach;
      ty *= preset.reach;
    }
    const asked = tx !== 0 || ty !== 0;

    if (!preset.eased) {
      look.x = tx;
      look.y = ty;
      this.vx = this.vy = 0;
    } else if (dt > 0) {
      // A critically damped spring, solved for the whole step: no overshoot from rest, and the same path whether
      // the step is one long frame or four short ones.
      const rate = asked ? preset.follow : preset.settle + (preset.settleFast - preset.settle) * pace;
      const e = Math.exp(-rate * dt);
      const dx = look.x - tx;
      const dy = look.y - ty;
      const jx = (this.vx + rate * dx) * dt;
      const jy = (this.vy + rate * dy) * dt;
      look.x = tx + (dx + jx) * e;
      look.y = ty + (dy + jy) * e;
      this.vx = (this.vx - rate * jx) * e;
      this.vy = (this.vy - rate * jy) * e;
      // A stick thrown from one side to the other carries the view a little past: never past the reach.
      const far = Math.hypot(look.x, look.y);
      if (far > preset.reach && far > 0) {
        look.x *= preset.reach / far;
        look.y *= preset.reach / far;
        this.vx = this.vy = 0;
      }
      if (!asked && far < LOOK_RULES.rest && Math.hypot(this.vx, this.vy) < LOOK_RULES.rest * Math.max(1, rate)) {
        look.x = look.y = this.vx = this.vy = 0;
      }
    }

    const lean = preset.reach > 0 ? Math.min(1, Math.hypot(look.x, look.y) / preset.reach) : 0;
    look.zoom = 1 - preset.widen * lean;
    look.active = asked || look.x !== 0 || look.y !== 0;
    return look;
  }
}

/**
 * For the scene: the camera's lean from the player with the stick's look added, in world units. `auto` is the lean
 * the scene worked out on its own, the look ahead of a rider and the lean toward the group or the dog; `room` is
 * how far the camera may lean each way, in world units. With the look at rest this is `auto`, untouched.
 *
 * The sum stops at `LOOK_RULES.margin` of the room, so the player stays in the picture whatever the speed, the
 * setting or the stick. Where the scene's own lean was already past that, the look can bring it back in and
 * never takes it further out.
 */
export function leanWithLook(auto: Vec, look: Pick<FieldLook, 'x' | 'y'>, room: Vec): Vec {
  if (look.x === 0 && look.y === 0) return auto;
  const mx = Math.max(LOOK_RULES.margin * Math.max(0, room.x), Math.abs(auto.x));
  const my = Math.max(LOOK_RULES.margin * Math.max(0, room.y), Math.abs(auto.y));
  return { x: clamp(auto.x + look.x * room.x, -mx, mx), y: clamp(auto.y + look.y * room.y, -my, my) };
}

// ---------------------------------------------------------------------------
// The Lead's field cameras
// ---------------------------------------------------------------------------
//
// Four ways of seeing the Lead out on the snow, stepped through with one button, in this order:
//
//   follow    Third-Person Follow: down on the snow behind the Lead, drawn in the mountain's own relief. The default.
//   elevated  Elevated Guided View: from above, north up, looking ahead of a rider and easing back with speed.
//   tactical  Tactical Top-Down: from above, north up, fixed on the Lead and pulled back to show the ground round them.
//   first     First-Person: from the Lead's own eyes, through their goggles, in the same 3-D picture as follow.
//
// The settings keep two older fields and this reads the mode out of them, so everything that already asks "is the
// follow camera wanted" or "does the field camera look ahead" goes on asking the same question.

export type LeadCameraMode = 'follow' | 'elevated' | 'tactical' | 'first';

/** The order one button steps through them: Third-Person, then the two from above, then First-Person. */
export const LEAD_CAMERAS: readonly LeadCameraMode[] = ['follow', 'elevated', 'tactical', 'first'];

export const LEAD_CAMERA_NAME: Record<LeadCameraMode, string> = {
  follow: 'Third-Person Follow',
  elevated: 'Elevated Guided View',
  tactical: 'Tactical Top-Down',
  first: 'First-Person',
};

/** A line about each for the toast, the settings and the help. */
export const LEAD_CAMERA_NOTE: Record<LeadCameraMode, string> = {
  follow: 'Behind the Lead, down on the snow',
  elevated: 'From above, looking ahead as you ride',
  tactical: 'From above, north up, pulled back',
  first: 'Through your own goggles',
};

/** The two of the Lead's cameras drawn down on the snow in 3-D: behind them, and from their own eyes. */
export function onTheSnow(mode: LeadCameraMode): boolean {
  return mode === 'follow' || mode === 'first';
}

/** How far the tactical camera pulls back from the field view's own zoom. */
export const TACTICAL_ZOOM = 0.78;

/** The part of the game's settings that says which camera the Lead has. */
export interface LeadCameraSettings {
  leadView: 'elevated' | 'follow' | 'first';
  camera: FieldCameraMode;
  /** True once the player has picked a camera themselves. Until then the camera is whatever the game opens on. */
  cameraChosen: boolean;
}

export function leadCameraOf(s: Pick<LeadCameraSettings, 'leadView' | 'camera'>): LeadCameraMode {
  return s.leadView === 'follow' || s.leadView === 'first' ? s.leadView : s.camera === 'classic' ? 'tactical' : 'elevated';
}

/**
 * The settings that make `mode` the camera, as a choice the player made. Follow and First-Person leave the view from
 * above as it was, for where it stands in.
 */
export function leadCameraPatch(mode: LeadCameraMode): Partial<LeadCameraSettings> & { cameraChosen: true } {
  if (mode === 'follow' || mode === 'first') return { leadView: mode, cameraChosen: true };
  return { leadView: 'elevated', camera: mode === 'tactical' ? 'classic' : 'cinematic', cameraChosen: true };
}

/**
 * The camera a saved game comes back with.
 *
 * Third-Person Follow is what a new player gets. A saved choice is kept: follow, the top-down classic camera, and
 * anything picked since choices were recorded (`cameraChosen`). The one thing not kept is an old save's
 * `leadView: 'elevated'` with the riding camera untouched. Every save wrote that pair whether or not anyone had
 * picked it, because it was the default, so it says nothing about what the player wants and gets the new default.
 */
export function savedLeadCamera(saved: { leadView?: unknown; camera?: unknown; cameraChosen?: unknown } | null | undefined): LeadCameraSettings {
  const camera: FieldCameraMode = saved?.camera === 'classic' ? 'classic' : 'cinematic';
  const view = saved?.leadView;
  if (saved?.cameraChosen === true && (view === 'follow' || view === 'elevated' || view === 'first')) return { leadView: view, camera, cameraChosen: true };
  if (view === 'follow' || view === 'first') return { leadView: view, camera, cameraChosen: true };
  if (camera === 'classic') return { leadView: 'elevated', camera, cameraChosen: true };
  return { leadView: 'follow', camera, cameraChosen: false };
}

export interface LeadCameraSupport {
  /** False where the follow camera cannot be drawn at all: no WebGL 2, or its context was lost. */
  available: boolean;
  /** WebGL is being run on the processor: the follow camera works, a frame at a time. */
  software: boolean;
}

/**
 * The camera the Lead actually has: the one in the settings, or what stands in for Third-Person Follow where it
 * cannot be drawn. Without graphics hardware follow is still there to be picked, but it is not what the game opens on.
 */
export function resolveLeadCamera(s: LeadCameraSettings, support: LeadCameraSupport): LeadCameraMode {
  const mode = leadCameraOf(s);
  if (!onTheSnow(mode)) return mode;
  if (support.available && (s.cameraChosen || !support.software)) return mode;
  return s.camera === 'classic' ? 'tactical' : 'elevated';
}

/** The camera after this one. Third-Person Follow and First-Person are stepped over where they cannot be drawn. */
export function nextLeadCamera(mode: LeadCameraMode, followAvailable = true): LeadCameraMode {
  const order = followAvailable ? LEAD_CAMERAS : LEAD_CAMERAS.filter((m) => !onTheSnow(m));
  return order[(order.indexOf(mode) + 1) % order.length];
}

// ---------------------------------------------------------------------------
// Third-Person Follow: where the camera looks, and what a direction on the stick means
// ---------------------------------------------------------------------------
//
// Angles are map angles, atan2 of y over x with y down the map: 0 looks east, +PI/2 looks south, down the mountain,
// and -PI/2 looks north, up it, which is the way every view from above faces.
//
// Two things are worked out here, with no scene and no DOM, and they are kept apart on purpose.
//
// `LeadFollowRig` is the camera: where "behind the Lead" is, and what the right stick, a rear glance and the
// recentring have added to it. Riding, behind is up the hill: the camera looks down the fall line and swings a
// little with the rider's line. Walking, hiking or driving, behind is behind: the camera comes round to look the
// way the Lead is going, so nobody walks or drives toward the lens for long.
//
// `ControlFrame` is the hands: the direction on the mountain that "up on the stick" means. It is read from the
// picture on screen when a direction is first held, and held with it, so a view that turns, changes or looks behind
// under a held key never turns the Lead. Any new direction is read against the picture as it is by then, so the
// hands and the eyes cannot stay apart for longer than one held direction.

export const NORTH_UP = -Math.PI / 2;

export const wrapAngle = (a: number): number => {
  let r = (a + Math.PI) % (Math.PI * 2);
  if (r < 0) r += Math.PI * 2;
  return r - Math.PI;
};

/** How the Lead is getting about, as far as the camera cares. */
export type LeadTravel = 'ride' | 'drive' | 'walk';

/** Tunable. */
export const LEAD_FOLLOW = {
  /** Down the mountain. The rules lay every fall line down the map, so this is the same everywhere. */
  downhill: Math.PI / 2,
  /** Riding, the camera swings this far each way with the rider's line, from `rideFrom` to `rideTo` metres a second. */
  rideSwing: 0.82,
  rideFrom: 4,
  rideTo: 45,
  /** The share of the angle left that the camera closes each second, coming round behind the Lead. */
  rate: { ride: 3.2, drive: 3.4, walk: 2.6 } as Record<LeadTravel, number>,
  /** The same, with reduced motion; and a turn wider than `cut` is not swung through at all. */
  reducedRate: 2.3,
  cut: 1.2,
  /** Walking straight at the lens the camera is left to come: this much of its rate is held back between the two angles. */
  reverse: 0.82,
  turnback: [2, 3] as readonly [number, number],
  /** Standing, it turns at this share: a slow settle, not a swing. */
  standing: { ride: 0.6, drive: 0.5, walk: 0.35 } as Record<LeadTravel, number>,
  /** On foot the camera only follows a direction the Lead is actually walking in, faster than this. */
  walkFrom: 3,
  /** Further than this in one step is not travel: a lift, a station, a restart. The camera is put behind at once. */
  jump: 260,
  /** The right stick hard over turns the view this fast, in radians a second, and tips it this fast. */
  orbitRate: 2.5,
  tiltRate: 0.8,
  /** How far the stick can turn the view each way, and tip it down (negative, toward the horizon) and up. */
  orbitMost: Math.PI,
  tilt: [-0.2, 0.42] as readonly [number, number],
  /** With reduced motion the stick turns the view at this share of the rate. */
  reducedLook: 0.6,
  /** The view goes back behind the Lead once the stick has been at rest this long while they travel: slow, and flat out. */
  recenterAfter: 1.1,
  recenterAfterFast: 0.4,
  /** The share of the way back it closes each second, slow and flat out; and how fast the Lead has to be going for it to start. */
  recenterRate: 2.6,
  recenterRateFast: 5,
  recenterFrom: 12,
  /** Closer to the middle than this the view counts as behind the Lead again. */
  rest: 0.004,
  /** Turned or tipped further than this, the view counts as turned: a click of the stick puts it back first. */
  turned: [0.12, 0.06] as readonly [number, number],
  /** The rear glance: the share of the swing closed each second, and the fastest it turns, in radians a second. */
  rearRate: 11,
  rearSpeed: 9,
  /** The stick's own turn is smoothed this much, so a dead zone's edge does not show. */
  lookEase: 22,
} as const;

export interface LeadFollowInput {
  /** Real seconds. */
  dt: number;
  reducedMotion: boolean;
  pos: Vec;
  /** The way the Lead faces, a unit vector in world axes. */
  facing: Vec;
  travel: LeadTravel;
  /** Metres a second, where the rules keep it. Left out, it is measured from where the Lead was last step. */
  speed?: number;
  /** The right stick after its dead zone, its sensitivity and its inversions: x turns the view right, y tips it up over the Lead. Each -1..1. */
  look?: Vec | null;
  /** True while the player is looking behind. */
  rear?: boolean;
  /** Bumped to put the view back behind the Lead. A stick that is still held then waits to be let go. */
  recenter?: number;
  /** False where the player has turned automatic recentring off: the view stays where the stick put it. */
  autoRecenter?: boolean;
  recenterSpeed?: number;
  recenterDelay?: number;
}

/**
 * Where the Lead's follow camera looks. One per game: call `step` every frame the Lead is in the field and read
 * the rest. The scene gives `yaw`, `orbit` and `pitch` to the camera that draws; `App` reads `reference`.
 */
export class LeadFollowRig {
  /** The way the camera looks with the stick at rest: behind the Lead. */
  yaw: number = LEAD_FOLLOW.downhill;
  /** What the stick and a rear glance add to `yaw`, as it is shown this frame. */
  orbit = 0;
  /** What the stick adds to the camera's own pitch, in radians: positive looks down from higher. */
  pitch = 0;
  /** Metres a second the Lead is covering, as given or as measured. */
  speed = 0;
  /** True while a rear glance is in the picture, on its way out or back. */
  glancing = false;
  travel: LeadTravel = 'walk';
  private target: number = LEAD_FOLLOW.downhill;
  private ready = false;
  private last: Vec | null = null;
  private want = 0;
  private tilt = 0;
  private idle = 0;
  private token: number | undefined;
  private parked = false;
  private rearSide = 1;
  private rear = false;

  /** Forget everything: the next step puts the camera straight behind the Lead with the stick's turn undone. */
  reset(): void {
    this.ready = false;
    this.last = null;
    this.want = this.tilt = this.orbit = this.pitch = this.idle = this.speed = 0;
    this.token = undefined;
    this.parked = this.rear = this.glancing = false;
  }

  /** The direction on the mountain that "up on the stick" means in this picture: down the hill for a rider, the way the camera looks for anyone else. */
  get reference(): number {
    return this.travel === 'ride' ? LEAD_FOLLOW.downhill : this.yaw;
  }

  /** The stick has left the view turned or tipped away from behind the Lead. */
  get turned(): boolean {
    return Math.abs(this.want) > LEAD_FOLLOW.turned[0] || Math.abs(this.tilt) > LEAD_FOLLOW.turned[1];
  }

  /** The way the camera is looking along the snow this frame, the stick and any glance included. */
  get viewYaw(): number {
    return wrapAngle(this.yaw + this.orbit);
  }

  step(input: LeadFollowInput): void {
    const F = LEAD_FOLLOW;
    const dt = Math.max(0, finite(input.dt, 0));
    const reduced = input.reducedMotion;
    const moved = this.last ? Math.hypot(input.pos.x - this.last.x, input.pos.y - this.last.y) : 0;
    // Set down somewhere else, or on something else: the camera starts again from behind.
    if (moved > F.jump) this.ready = false;
    const measured = dt > 0 && this.ready ? moved / dt : 0;
    this.last = { x: input.pos.x, y: input.pos.y };
    if (typeof input.speed === 'number' && Number.isFinite(input.speed)) this.speed = Math.max(0, input.speed);
    else this.speed = this.ready ? this.speed + (measured - this.speed) * Math.min(1, dt * 10) : 0;
    const travel = input.travel;
    const speed = this.speed;
    // On foot it is this step's own movement that counts: someone who has just stopped is not still walking.
    const afoot = typeof input.speed === 'number' ? speed : Math.min(speed, measured);
    const facing = Math.atan2(input.facing.y, input.facing.x);

    // Where behind is.
    if (travel === 'ride') {
      this.target = F.downhill + clamp(wrapAngle(facing - F.downhill), -F.rideSwing, F.rideSwing) * smoothstep(F.rideFrom, F.rideTo, speed);
    } else if (travel === 'drive' || !this.ready || travel !== this.travel || afoot > F.walkFrom) {
      // A sled points where it is going whether or not it is moving. Someone on foot may turn on the spot to look at
      // something: the camera waits until they walk that way.
      if (Number.isFinite(facing)) this.target = facing;
    }
    this.travel = travel;
    const delta = wrapAngle(this.target - this.yaw);
    if (!this.ready || (reduced && Math.abs(delta) > F.cut)) this.yaw = wrapAngle(this.target);
    else {
      let rate = reduced ? F.reducedRate : F.rate[travel];
      if (travel === 'walk') rate *= 1 - F.reverse * smoothstep(F.turnback[0], F.turnback[1], Math.abs(delta));
      if (speed < 1) rate *= F.standing[travel];
      this.yaw = wrapAngle(this.yaw + delta * -Math.expm1(-dt * rate));
    }

    // What the stick adds. It turns the view and leaves it there; it is never read as a place to spring back from.
    const lx = clamp(finite(input.look?.x, 0), -1, 1);
    const ly = clamp(finite(input.look?.y, 0), -1, 1);
    const asked = lx !== 0 || ly !== 0;
    if (input.recenter !== this.token) {
      // The first one seen is only where the count starts.
      if (this.token !== undefined) {
        this.want = this.tilt = 0;
        this.parked = asked;
      }
      this.token = input.recenter;
    }
    if (!asked) this.parked = false;
    const pace = smoothstep(LOOK_RULES.fromSpeed, LOOK_RULES.fullSpeed, speed);
    if (asked && !this.parked) {
      const share = reduced ? F.reducedLook : 1;
      this.want = clamp(this.want + lx * F.orbitRate * share * dt, -F.orbitMost, F.orbitMost);
      this.tilt = clamp(this.tilt + ly * F.tiltRate * share * dt, F.tilt[0], F.tilt[1]);
      this.idle = 0;
    } else {
      this.idle += dt;
      const after = (F.recenterAfter + (F.recenterAfterFast - F.recenterAfter) * pace) * clamp(finite(input.recenterDelay, 1), .5, 2.5);
      if (input.autoRecenter !== false && !input.rear && speed >= F.recenterFrom && this.idle >= after && (this.want !== 0 || this.tilt !== 0)) {
        const keep = reduced ? 0 : Math.exp(-dt * (F.recenterRate + (F.recenterRateFast - F.recenterRate) * pace)
          * clamp(finite(input.recenterSpeed, 1), .5, 1.6));
        this.want *= keep;
        this.tilt *= keep;
        if (Math.abs(this.want) < F.rest && Math.abs(this.tilt) < F.rest) this.want = this.tilt = 0;
      }
    }

    // The rear glance turns the picture the shorter way round from where it is, and back the way it came.
    const rear = input.rear === true;
    if (rear && !this.rear) this.rearSide = this.orbit < 0 ? -1 : 1;
    this.rear = rear;
    const goal = rear ? this.rearSide * Math.PI : this.want;
    if (!this.ready || reduced) {
      this.orbit = goal;
      this.pitch = this.tilt;
    } else {
      const gap = goal - this.orbit;
      const glance = rear || this.glancing;
      const step = gap * -Math.expm1(-dt * (glance ? F.rearRate : F.lookEase));
      this.orbit += glance ? clamp(step, -F.rearSpeed * dt, F.rearSpeed * dt) : step;
      if (Math.abs(goal - this.orbit) < F.rest) this.orbit = goal;
      this.pitch += (this.tilt - this.pitch) * -Math.expm1(-dt * F.lookEase);
      if (Math.abs(this.tilt - this.pitch) < F.rest) this.pitch = this.tilt;
    }
    this.glancing = rear || (this.glancing && this.orbit !== goal);
    this.ready = true;
  }
}

/** A direction has to change by more than this, in radians, to count as a new one. */
export const CONTROL_RELATCH = 0.6;

/**
 * The direction on the mountain that "up on the stick" means, for the Lead. Give it the picture's own direction
 * (`LeadFollowRig.reference` under the follow camera, `NORTH_UP` under any view from above) and what the hands are
 * holding, every frame; it returns the direction to read them against.
 *
 * With nothing held it is the picture's. A held direction keeps the one it began with. A direction that changes,
 * a second key going down, a stick swung round, is a new one and is read against the picture as it is now. So the
 * picture can turn, change camera or glance behind without turning the Lead, and nothing stays reversed: the next
 * thing the hands do agrees with the screen.
 */
export class ControlFrame {
  yaw: number = NORTH_UP;
  private held = false;
  private angle = 0;

  reset(yaw: number = NORTH_UP): void {
    this.yaw = yaw;
    this.held = false;
  }

  update(reference: number, x: number, y: number): number {
    if (!(Math.hypot(x, y) > 1e-6)) {
      this.held = false;
      this.yaw = reference;
      return this.yaw;
    }
    const angle = Math.atan2(y, x);
    if (!this.held) {
      this.held = true;
      this.angle = angle;
      this.yaw = reference;
    } else if (Math.abs(wrapAngle(angle - this.angle)) > CONTROL_RELATCH) {
      this.angle = angle;
      this.yaw = reference;
    }
    return this.yaw;
  }
}

/**
 * Screen axes to world axes for a picture facing `yaw`: up on the stick is away from the camera and right is to its
 * right. Facing north the two are the same axes, exactly, and facing south they are each other's opposites, exactly.
 */
export function steerToWorld(v: Vec, yaw: number): Vec {
  if (yaw === NORTH_UP) return { x: v.x, y: v.y };
  if (yaw === LEAD_FOLLOW.downhill) return { x: -v.x || 0, y: -v.y || 0 };
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return { x: -v.x * s - v.y * c, y: v.x * c - v.y * s };
}

/**
 * A rider's carve axis is laid along the map: 1 is hard over toward the right of the map. This is the sign that
 * makes right on the stick the right of the picture: 1 looking up the map, -1 looking down the mountain.
 */
export function carveSide(yaw: number): 1 | -1 {
  return Math.sin(yaw) > 0 ? -1 : 1;
}

// ---------------------------------------------------------------------------
// The snowcat's cameras
// ---------------------------------------------------------------------------
//
// At the snowcat's sticks the Lead has two cameras of the machine's own, and the one button that steps through the
// Lead's cameras anywhere else switches between them:
//
//   cab       Driver's Seat: the lens at the operator's eyes, looking out through the windscreen. It is fixed to the
//             cab, so it goes where the machine goes: forward, backing up or standing still, it never swings round.
//   exterior  Exterior Follow: behind the machine, down on the snow. The same camera as Third-Person Follow, framed
//             for something the size of the snowcat, and kept out of the scenery the same way.
//
// Neither is one of the Lead's three cameras and neither changes which of them is picked: stepping down from the
// machine, the camera is the Lead's own again.

export type SnowcatCameraMode = 'cab' | 'exterior';

/** The order one button steps through them. The seat is what a driver gets until they pick the other. */
export const SNOWCAT_CAMERAS: readonly SnowcatCameraMode[] = ['cab', 'exterior'];

export const SNOWCAT_CAMERA_NAME: Record<SnowcatCameraMode, string> = {
  cab: "Driver's Seat",
  exterior: 'Exterior Follow',
};

export const SNOWCAT_CAMERA_NOTE: Record<SnowcatCameraMode, string> = {
  cab: 'From the seat, through the windscreen',
  exterior: 'Behind the snowcat, down on the snow',
};

export function nextSnowcatCamera(mode: SnowcatCameraMode): SnowcatCameraMode {
  return SNOWCAT_CAMERAS[(SNOWCAT_CAMERAS.indexOf(mode) + 1) % SNOWCAT_CAMERAS.length];
}

/** The snowcat camera a saved game comes back with: the seat, unless the outside view is what was picked. */
export function savedSnowcatCamera(saved: { catCamera?: unknown } | null | undefined): SnowcatCameraMode {
  return saved?.catCamera === 'exterior' ? 'exterior' : 'cab';
}

/**
 * The camera a driver actually has: the one picked, or `above` where neither can be drawn and the view from above
 * stands in, as it does for Third-Person Follow. Software WebGL uses the same camera at reduced detail.
 */
export function resolveSnowcatCamera(choice: SnowcatCameraMode, available: boolean): SnowcatCameraMode | 'above' {
  return available ? choice : 'above';
}

/** Tunable. Angles are radians, measured from straight out through the windscreen. */
export const CAB_LOOK = {
  /** The right stick hard over turns the head this far each way: past the door post, out of the side glass. */
  yaw: 1.3,
  /** And tips it this far down, toward the blade, and up, toward the header. */
  pitch: [-0.38, 0.3] as readonly [number, number],
  /** Looking behind is over the shoulder, as far as someone belted in can turn. */
  rear: 2.3,
  /** The spring, per second: following a held stick, and coming back to the road once it is let go. */
  follow: 12,
  settle: 8,
  /** The look behind closes this share of the turn each second, and never turns faster than this, in radians a second. */
  rearRate: 10,
  rearSpeed: 7,
  /** Closer to the middle than this, with nothing asked, the glance is over. */
  rest: 0.002,
} as const;

export interface CabLookInput {
  /** Real seconds. */
  dt: number;
  reducedMotion: boolean;
  /** The right stick after its dead zone, its sensitivity and its inversions: x toward the right of the screen, y toward the bottom. Each -1..1. */
  look?: Vec | null;
  /** True while the driver is looking behind. */
  rear?: boolean;
  /** Which shoulder a look behind goes over when the stick does not say: positive right. The way the machine is turning, say. */
  side?: number;
}

/**
 * The driver's head, in the cab: what the right stick adds to the way the seat faces. It is a glance, not a turn:
 * the stick holds the look where it is pushed and letting go brings it back to the road, so the view out of the
 * windscreen is always the one the hands come back to. It turns the head and nothing else: the machine is steered
 * by its own sticks, never by where the driver is looking.
 */
export class CabLook {
  /** Radians to the right of straight ahead, and up from it, as shown this frame. */
  yaw = 0;
  pitch = 0;
  /** True while the head is turned or on its way back. */
  active = false;
  private vy = 0;
  private vp = 0;
  private rear = false;
  private rearSide = 1;
  /** A look behind is in the picture, on its way out or back. */
  private turning = false;

  /** Eyes front at once, with nothing remembered: taking the seat, a new shift. */
  reset(): void {
    this.yaw = this.pitch = this.vy = this.vp = 0;
    this.active = this.rear = this.turning = false;
    this.rearSide = 1;
  }

  step(input: CabLookInput): void {
    const C = CAB_LOOK;
    const dt = Math.max(0, finite(input.dt, 0));
    const lx = clamp(finite(input.look?.x, 0), -1, 1);
    const ly = clamp(finite(input.look?.y, 0), -1, 1);
    const rear = input.rear === true;
    if (rear && !this.rear) {
      // Over the shoulder the head is already turned toward, else the one the stick or the turn says, else the last one used.
      const lean = Math.abs(this.yaw) > 0.1 ? this.yaw : lx !== 0 ? lx : finite(input.side, 0);
      if (lean !== 0) this.rearSide = lean < 0 ? -1 : 1;
    }
    this.rear = rear;
    const ty = rear ? this.rearSide * C.rear : lx * C.yaw;
    // Stick up looks up, as the Lead's eyes would: an inverted stick arrives here already turned over.
    const tp = rear ? 0 : ly < 0 ? -ly * C.pitch[1] : ly * C.pitch[0];
    const asked = rear || lx !== 0 || ly !== 0;

    if (input.reducedMotion) {
      this.yaw = ty;
      this.pitch = tp;
      this.vy = this.vp = 0;
      this.turning = false;
    } else if (dt > 0) {
      if (rear || this.turning) {
        // The long turn out and back is paced, so it reads as a head turning and not a cut that was eased.
        const gap = ty - this.yaw;
        const step = gap * -Math.expm1(-dt * C.rearRate);
        this.yaw += clamp(step, -C.rearSpeed * dt, C.rearSpeed * dt);
        this.pitch += (tp - this.pitch) * -Math.expm1(-dt * C.rearRate);
        if (Math.abs(ty - this.yaw) < C.rest) this.yaw = ty;
        if (Math.abs(tp - this.pitch) < C.rest) this.pitch = tp;
        this.vy = this.vp = 0;
        this.turning = rear || this.yaw !== ty;
      } else {
        // A critically damped spring, solved for the whole step: the same path at any frame rate, and no overshoot from rest.
        const rate = asked ? C.follow : C.settle;
        const e = Math.exp(-rate * dt);
        const dy = this.yaw - ty;
        const dp = this.pitch - tp;
        const jy = (this.vy + rate * dy) * dt;
        const jp = (this.vp + rate * dp) * dt;
        this.yaw = ty + (dy + jy) * e;
        this.pitch = tp + (dp + jp) * e;
        this.vy = (this.vy - rate * jy) * e;
        this.vp = (this.vp - rate * jp) * e;
      }
      this.yaw = clamp(this.yaw, -C.rear, C.rear);
      this.pitch = clamp(this.pitch, C.pitch[0], C.pitch[1]);
      if (!asked && Math.abs(this.yaw) < C.rest && Math.abs(this.pitch) < C.rest && Math.hypot(this.vy, this.vp) < C.rest * C.settle) {
        this.yaw = this.pitch = this.vy = this.vp = 0;
      }
    }
    this.active = asked || this.yaw !== 0 || this.pitch !== 0;
  }
}

/** Where a Heli-Drop trip is, as its camera sees it. */
export type HeliShotStage = 'pad' | 'boarding' | 'aboard' | 'snow';

export function heliShotOf(hd: Pick<HeliDropState, 'leadAboard' | 'stage' | 'region' | 'titan'>): HeliShotStage {
  // On Titan Mountain the aircraft's shot stays up while the party gets out at the pad, until all are clear of it.
  if (hd.leadAboard || (!!hd.titan && hd.stage === 'drop')) return 'aboard';
  if (hd.stage === 'helipad') return 'pad';
  if (hd.stage === 'flight-out' && hd.region === 'resort') return 'boarding';
  return 'snow';
}
