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
// At the end of the file is the other camera, the scene's view of the mountain: the look a
// controller's right stick asks of it. That is arithmetic too. The scene decides where the
// view points and adds the look to it.

import { droneAirborne, droneStatus } from '../sim/drone';
import type { Vec } from '../sim/geometry';
import { clamp, dist, smoothstep } from '../sim/geometry';
import { LANDMARKS, ZONES } from '../sim/resort';
import { bandWords } from '../sim/search';
import { TOURS } from '../sim/tours';
import type { AbilityId, AbilityStatus, MissionState } from '../sim/types';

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
  if (p.channel) return p.channel.kind === 'recheck' ? `Inspecting ${p.channel.zoneId ? ZONES[p.channel.zoneId].name : 'the zone'}` : 'Stabilising the patient';
  if (digging(s)) return `Digging: ${Math.round(s.search.digProgress * 100)}%`;
  const charge = recentBlast(s, 'patrol-charge');
  if (charge) return `Patrol Charge used on ${ZONES[charge.zoneId].name}`;
  if (s.phase === 'briefing') return s.tour ? 'At the Patrol Hut, planning the tour' : 'At the Patrol Hut for the briefing';
  const def = s.tour ? TOURS[s.tour.tourId] : null;
  if (s.phase === 'muster') return def && def.backcountry.length > 0 ? `At ${def.startName}, reading the upper route` : `At ${def?.startName ?? 'the top'}, at the front of the group`;
  if (p.mode === 'ski') return s.tour?.committed ? 'On skis, leading the group outside the resort' : 'On skis, leading the group';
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
  return s.cat.state === 'enroute' ? `Climbing: ${Math.round(s.cat.remaining)} m to ${LANDMARKS['bowl-bench'].name}` : s.cat.status;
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
  if (droneAirborne(s.drone)) add('drone', 'drone', 35);
  // Tomas sent to a control point is the player's doing. His own ride to an incident is not, and does not take the camera.
  if (s.tomas.state === 'traveling' || s.tomas.state === 'rechecking') add('tomas', 'tomas', 30);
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
