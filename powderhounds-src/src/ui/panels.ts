// HUD markup. Each function reads the shared simulation state and returns a
// string; hud.ts patches the result into the page. Nothing here changes state.

import type { App } from '../app/app';
import { ABILITY_ORDER } from '../app/app';
import type { CameraSubject, LeadCameraMode } from '../app/camera';
import { ABILITY_SUBJECT, CAMERA, LEAD_CAMERAS, LEAD_CAMERA_NAME, LEAD_CAMERA_NOTE, ROSTER_SUBJECT, SNOWCAT_CAMERA_NAME, nextLeadCamera } from '../app/camera';
import { dist } from '../sim/geometry';
import { actionLabel, quickTools, TOOL_SHORT } from '../app/touch';
import { DRONE_STAGE_LABEL, droneStatus, flightProgress } from '../sim/drone';
import { ENCOUNTER_FIXTURES } from '../sim/fixtures';
import { findLiftRider, LIFTS, LIFT_IDS, liftAccepting, liftStatusWord } from '../sim/lifts';
import { STABILIZE_STEPS, TUNING, rescueProgress } from '../sim/mission';
import type { LandmarkId, ManagedZoneId, ZoneId } from '../sim/resort';
import { LANDMARKS, MANAGED_ZONE_IDS, NODES, ZONES, controlPointOf, treelineY, zoneAt } from '../sim/resort';
import { SNOW } from '../sim/snow';
import { ALTERNATE_SEED, DEFAULT_SEED, PLAYGROUND_SEED, HOURGLASS_CLOSED_SEED, HOURGLASS_FIVE_SEED, HOURGLASS_LOADED_SEED, HOURGLASS_SEED, HOURGLASS_TEN_SEED, SCENARIOS, TOUR_FIVE_SEED, TOUR_LOADED_SEED, TOUR_SEED, TOUR_TEN_SEED } from '../sim/scenario';
import { clockText } from '../sim/scoring';
import { MOXIE, bandWords } from '../sim/search';
import { canRockSnowmobile, isSnowmobileDeepStuck } from '../sim/snowmobile';
import { HAZARD_LABELS, bandLabel, loadLabel, slopeLabel, trendLabel } from '../sim/snowpack';
import type { AbilityId, AbilityStatus, MissionState, Observation, PersonState, Phase, ZoneStatus } from '../sim/types';
import type { IconName } from './icons';
import { ICON } from './icons';
import { keyHint } from '../app/gamepad-ui';
import { GOGGLES_MODES, GOGGLES_NAME, GOGGLES_NOTE, LEAD_APPEARANCES, LEAD_APPEARANCE_NAME, LENS_NAME, LENS_NOTE, LENS_TINTS } from '../game/characters/appearance';
import { esc } from './morph';
import { gamepadSettingsPanel, padGlyph } from './gamepad-panels';
import { RIDE_RULES } from '../sim/riding';
import { hikeDeckButton, jumpButton, riderOut } from './playground-panels';
import { bonusCancelButton, bonusDebriefSection, bonusPhaseName, bonusTransit } from './bonus-panels';
import { gatherBar, tourBoardControls, tourBoardIntro, tourClock, tourCommands, tourDebriefSection, tourDeckCommands, tourGroupCard, tourNotices, tourObjectives, tourSectorLine } from './tour-panels';
import { moxieHelp, switchCommand, switchTool } from './moxie-panels';
import { GAIT_WORD } from '../app/character';
import { dayClock, DAY_OFF_LIMIT } from '../sim/day-off';
import { metres, metresText } from '../sim/units';
import { LANDING_ZONE_IDS, LANDING_ZONES, wildWhere } from '../sim/wild-mountain';
import { titanWhere } from '../sim/titan-mountain';
import { HUNT, huntClock } from '../sim/squirrels';
import { POINT, atTheSlide, pointClock } from '../sim/point-rescue';

const PHASE_NAME: Record<Phase, string> = {
  briefing: 'Briefing at the Patrol Hut',
  opening: 'Opening window',
  storm: 'Storm pulse',
  incident: 'Incident response',
  evacuation: 'Evacuation',
  debrief: 'Debrief',
  muster: 'Meeting the group',
  tour: 'Leading the tour',
  practice: 'Riding Playground',
  'day-off': 'Day Off & First Tracks',
  'heli-drop': 'HELI-DROP',
};

const ABILITY_INFO: Record<AbilityId, { name: string; text: string }> = {
  'moxie-search': { name: 'Moxie: Search', text: 'Send Moxie to work a pattern around a point you click. She narrows the search to an area. She never gives an exact spot.' },
  'moxie-recall': { name: 'Moxie: Recall', text: 'Call Moxie back to heel.' },
  probe: { name: 'Echo Probe', text: 'Ping where you stand: signal bars and a closer or farther trend. A strike confirms the spot to dig.' },
  'patrol-charge': { name: 'Patrol Charge', text: 'Limited-use control work from a marked control point (amber pole). The zone needs a recheck afterwards.' },
  'ridge-cannon': { name: 'Ridge Cannon', text: 'Remote control work on the two preset ridge zones. Needs closed, empty terrain. The crew resets between uses.' },
  drone: { name: 'Drone', text: 'A remote look at the selected zone. Limited by wind and batteries. It cannot see under the snow.' },
  snowcat: { name: 'Snowcat', text: 'Call Ines to Bowl Bench. Carries crew and patients on roads and groomed runs. Where it started the morning decides how long this takes.' },
  helicopter: { name: 'Helicopter', text: 'Fast evacuation from Bench Landing Zone, when the ceiling and the pad allow.' },
};

/** The same tools on a guided tour, where a few of them do a different job. The control work is named for the tour's own sector. */
function tourAbilityText(app: App, id: AbilityId): string | undefined {
  const def = app.tour?.tourDef;
  if (!def) return undefined;
  const zone = ZONES[def.controlZone].name;
  const beyond = def.backcountry.length > 0 ? ` It does not reach ${def.backcountry.map((z) => ZONES[z].name).join(' or ')}: nothing controls terrain outside the resort.` : '';
  switch (id) {
    case 'moxie-search':
      return 'Moxie sweeps behind the last guest and goes looking on her own when someone is missing. During a search, send her to a point you click. She narrows it to an area, never an exact spot.';
    case 'patrol-charge':
      return `Not carried on a tour. Control work on ${zone} is the Ridge Cannon, from the plan.`;
    case 'ridge-cannon':
      return `Remote control work on ${zone} while it is closed and empty. The sector needs a recheck from Tomas afterwards, and it does not open itself.${beyond}`;
    case 'drone':
      return 'A remote look at the selected zone while you plan. It stays on its pad once guests are on the hill.';
    case 'snowcat':
      return def.backcountry.length > 0
        ? 'Call Ines to the nearest road once someone is found. The cat keeps to the roads: Tomas brings the patient out to her and she drives them to the Base Aid Station.'
        : 'Call Ines to the nearest road once someone is found. Tomas sleds the patient to her and she drives them to the Base Aid Station.';
    case 'helicopter':
      return 'Not used on a tour: Tomas takes patients down by sled.';
    default:
      return undefined;
  }
}

/** The zones the cannon crew has a preset for today, as the targeting prompt names them. */
function cannonTargets(app: App): string {
  const def = app.tour?.tourDef;
  return def ? ZONES[def.controlZone].name : 'North Bowl or Kestrel Chutes';
}

const STATUS_LABEL: Record<ZoneStatus, string> = {
  open: 'Open',
  closed: 'Closed',
  'needs-recheck': 'Needs recheck',
  rechecked: 'Rechecked, still closed',
};
const STATUS_ICON: Record<ZoneStatus, IconName> = { open: 'ring', closed: 'cross', 'needs-recheck': 'query', rechecked: 'check' };

export interface ButtonOptions {
  reason?: string | null;
  primary?: boolean;
  data?: Record<string, string>;
  icon?: IconName;
  hint?: string;
  small?: boolean;
  selected?: boolean;
}

/** A button that stays pressable when unavailable, so pressing it can say why. The reason is also printed under it. */
export function button(act: string, label: string, o: ButtonOptions = {}): string {
  const data = Object.entries(o.data ?? {})
    .map(([k, v]) => ` data-${k}="${esc(v)}"`)
    .join('');
  const cls = ['btn', o.primary ? 'btn--primary' : '', o.reason ? 'btn--locked' : '', o.small ? 'btn--small' : '', o.selected ? 'btn--selected' : ''].filter(Boolean).join(' ');
  return `<button type="button" class="${cls}" data-act="${act}"${data}${o.reason ? ' aria-disabled="true"' : ''}${o.selected ? ' aria-pressed="true"' : ''}>${
    o.icon ? ICON[o.icon] : ''
  }<span class="btn__label">${esc(label)}${o.hint ? `<small>${esc(o.hint)}</small>` : ''}</span>${o.reason ? `<span class="btn__why">${ICON.lock}${esc(o.reason)}</span>` : ''}</button>`;
}

export function statusChip(app: App, id: ZoneId): string {
  const s = app.sim.state;
  if (ZONES[id].kind === 'boundary') return `<span class="chip chip--boundary">${ICON.cross}Out of bounds</span>`;
  const status = s.zones[id].status;
  return `<span class="chip chip--${status}">${ICON[STATUS_ICON[status]]}${STATUS_LABEL[status]}</span>`;
}

export function whereAmI(s: MissionState, p = s.player.pos): string {
  if (s.heliDrop?.region === 'wild') return wildWhere(p);
  if (s.heliDrop?.region === 'titan') return titanWhere(p);
  if (s.heliDrop?.region === 'valley') return 'On the valley road';
  if (s.heliDrop?.region === 'river') return s.heliDrop.stage === 'descent' ? 'At the slide, below the River Road' : 'On the River Road';
  const zone = zoneAt(p);
  if (zone) return zone.name;
  if (s.dayOff) {
    if (dist(p, LIFTS['summit-express'].base) < 70) return 'At Summit Express loading';
    if (dist(p, NODES.plaza) < 170) return 'At the Base Lodge runout';
  }
  let best: { name: string; d: number } | null = null;
  for (const id of Object.keys(LANDMARKS) as LandmarkId[]) {
    const l = LANDMARKS[id];
    if (l.kind === 'zone') continue;
    const d = l.kind === 'treeline' ? Math.abs(p.y - treelineY(p.x)) + (p.x < 780 ? 400 : 0) : dist(p, l.pos);
    if (d < 300 && (!best || d < best.d)) best = { name: l.name, d };
  }
  if (best) return best.d < 90 ? `At ${best.name}` : `Near ${best.name}`;
  return p.y > treelineY(p.x) ? 'In the trees below Spruce Line' : 'Alpine, above Spruce Line';
}

// --- top bar -----------------------------------------------------------------

export function statusBar(app: App): string {
  const s = app.sim.state;
  let clock: string;
  if (s.dayOff) {
    const day = s.dayOff;
    const run = day.stage === 'run-complete' || day.stage === 'finished' ? day.results.length : day.results.length + 1;
    clock = `<div class="clock${day.rescue && day.rescue.stage !== 'handed-off' ? ' clock--warn' : ''}">${ICON.clock}<span>${dayClock(day.hour)}</span><b>${day.rescue ? 'Rescue' : `Run ${run}/${DAY_OFF_LIMIT}`}</b></div>`;
  } else if (s.playground) {
    const c = s.playground.course;
    clock = `<div class="clock${c.state === 'running' ? ' is-running' : ''}" role="timer" aria-label="Course clock">${ICON.clock}<span>${c.state === 'ready' ? (c.best !== null ? 'Best run' : 'Linked turns') : c.state === 'running' ? 'On the course' : 'Last run'}</span><b id="course-clock">${c.state === 'ready' ? (c.best !== null ? `${c.best.toFixed(1)} s` : 'ready') : `${c.time.toFixed(1)} s`}</b></div>`;
  } else if (s.tour) {
    clock = tourClock(app);
  } else if (s.phase === 'briefing') {
    clock = `<div class="clock">${ICON.clock}<span>Recon time left</span><b>${s.briefing.budgetTotal - s.briefing.budgetUsed} min</b></div>`;
  } else if (s.phase === 'opening') {
    const low = s.clock.openingRemaining < 45;
    clock = `<div class="clock${low ? ' clock--warn' : ''}">${ICON.clock}<span>Storm pulse in</span><b>${clockText(s.clock.openingRemaining)}</b></div>`;
  } else if (s.phase === 'storm') {
    clock = `<div class="clock clock--warn">${ICON.wind}<span>Storm pulse</span><b>hold</b></div>`;
  } else if (app.heli?.hd.hunt && !app.heli.hd.hunt.road && !((app.heli.hd.point?.wells || app.heli.hd.cat) && app.heli.hd.point?.phase === 'rescue')) {
    // Moxie's day off: the only clock that matters is how long she has left with the squirrels.
    const hunt = app.heli.hd.hunt;
    // Keep Up with Tomas on the way down: what she has treed toward her fifteen, and no clock till she is told the job.
    const onTheWay = !!hunt.gate && (hunt.briefAt === null || hunt.briefAt === undefined);
    // The bonus round after a rescue has no count to reach: what is treed, and the weather's clock.
    const label = hunt.gate ? (hunt.over ? `Treed ${hunt.treed} · to the copter` : `Treed ${hunt.treed} of ${hunt.goal ?? HUNT.goal}`) : hunt.bonus ? (hunt.over ? `${app.heli.hd.point?.cars ? 'All out' : 'All four out'} · ${hunt.treed} treed` : `Bonus · treed ${hunt.treed}`) : hunt.over ? 'Time' : `${hunt.frenzy ? 'Last minute · ' : 'Treed '}${hunt.treed} of ${hunt.goal ?? HUNT.goal}`;
    clock = onTheWay ? `<div class="clock" role="status" aria-label="Moxie's count">${ICON.clock}<span>Moxie on the way</span><b id="hunt-clock">${hunt.treed}/${hunt.goal ?? HUNT.goal}</b></div>`
      : `<div class="clock${hunt.over ? '' : hunt.frenzy || (hunt.bonus && hunt.left <= POINT.bonus.warn) ? ' clock--warn is-running' : ' is-running'}" role="timer" aria-label="Squirrel clock">${ICON.clock}<span>${label}</span><b id="hunt-clock">${hunt.gate ? (hunt.over ? 'go' : huntClock(hunt.seconds)) : hunt.over ? (hunt.bonus ? 'go' : 'up') : huntClock(hunt.left)}</b></div>`;
  } else if (app.heli?.hd.point) {
    // A call-out: ten minutes from over the mountain, and nothing else is counted.
    const point = app.heli.hd.point;
    const done = point.calledOff || point.saved >= point.victims.length || point.phase === 'over';
    const running = !done && point.phase !== 'standby';
    clock = `<div class="clock${running ? (point.left <= 120 ? ' clock--warn is-running' : ' is-running') : ''}" role="timer" aria-label="Rescue clock">${ICON.clock}<span>${point.calledOff ? 'Search called off' : point.saved >= point.victims.length ? (point.cars ? 'All away in the snowcat' : 'All four out') : point.wells && point.saved < point.victims.length ? (point.bonus ? (point.cars ? 'All three cars open · snowcat in' : 'All four out · snowcat in') : 'Snowcat in') : point.phase === 'standby' ? 'Rescue clock' : point.phase === 'air-search' ? 'Find the slide' : `${app.heli.hd.cat ? 'In the snowcat' : 'Flown out'} ${point.saved} of ${point.victims.length}`}</span><b id="point-clock">${pointClock(done ? Math.max(0, POINT.seconds - (point.allOutAt ?? point.seconds)) : point.left)}</b></div>`;
  } else {
    clock = `<div class="clock clock--incident${s.clock.incidentRunning ? ' is-running' : ''}" role="timer" aria-label="Incident clock">${ICON.clock}<span>Incident clock</span><b id="incident-clock">${clockText(s.clock.incident ?? 0)}</b></div>`;
  }
  const ceiling = s.weather.ceiling;
  const heli = ceiling === 'grounded' ? 'Helicopter grounded' : ceiling === 'flyable' ? 'Helicopter flyable' : 'Helicopter on standby';
  const transit = findLiftRider(s.lifts, 'lead');
  const lift = transit ? LIFTS[transit.id] : null;
  const liftStatus = transit?.passenger && lift
    ? transit.passenger.returning ? 'Returning to loading terminal' : `Uphill · ${Math.round(transit.passenger.elapsed / lift.duration * 100)}%`
    : app.controllerActive ? 'In lift queue · B to cancel' : 'In lift queue · Esc to cancel';
  return `<div class="status">
    <div class="status__phase"><b>${lift ? esc(lift.name) : esc(bonusPhaseName(app) ?? (app.heli?.hd.cat ? 'THE SNOWCAT NIGHT' : app.heli?.hd.road ? (app.heli.hd.point?.cars ? 'NIGHT AVALANCHE' : 'VALLEY ROAD RUN') : PHASE_NAME[s.phase]))}</b><span id="where">${lift ? liftStatus : esc(whereAmI(s, app.playingMoxie ? s.moxie.pos : s.player.pos))}</span></div>
    ${clock}
    <div class="status__wx"><span>${ICON.wind}${esc(s.weather.label)} · ${Math.round(s.weather.windKmh)} km/h</span>${s.playground || s.dayOff ? `<span>${esc(SNOW[s.player.ride?.surface ?? 'groomed'].label)} underfoot</span>` : s.tour ? tourSectorLine(app) : `<span class="heli heli--${ceiling}">${ICON[ceiling === 'grounded' ? 'cross' : ceiling === 'flyable' ? 'check' : 'query']}${heli}</span>`}</div>
  </div>`;
}

export function topButtons(app: App, radio: { open: boolean; unread: boolean } = { open: false, unread: false }): string {
  const s = app.sim.state;
  const ops = app.view === 'ops';
  if (app.touch) {
    // Fingers get the name of each button under its icon, and no key to press.
    const last =
      app.layout === 'wide'
        ? `<button type="button" class="tbtn" data-act="help" aria-label="Controls and help">${ICON.help}<span>Help</span></button>`
        : `<button type="button" class="tbtn${radio.open ? ' is-on' : ''}" data-act="radio-toggle" aria-expanded="${radio.open}" aria-label="Radio log${radio.unread ? ': new message' : ''}">${ICON.radio}<span>Radio</span>${radio.unread ? '<i class="tbtn__dot"></i>' : ''}</button>`;
    return `<div class="topbtns">
      <button type="button" class="tbtn" data-act="view" aria-label="${ops ? 'Switch to field view' : 'Open the operations map'}">${ICON[ops ? 'field' : 'map']}<span>${ops ? 'Field' : 'Map'}</span></button>
      <button type="button" class="tbtn${s.paused ? ' is-on' : ''}" data-act="pause" aria-label="${s.paused ? 'Resume' : 'Pause'}" aria-pressed="${s.paused}">${ICON[s.paused ? 'play' : 'pause']}<span>${s.paused ? 'Resume' : 'Pause'}</span></button>
      ${last}
    </div>`;
  }
  return `<div class="topbtns">
    <button type="button" class="tbtn tbtn--wide" data-act="view" aria-label="${ops ? 'Switch to field view' : 'Open the operations map'} (M)">${ICON[ops ? 'field' : 'map']}<span>${ops ? 'Field' : 'Map'}</span>${keyHint('M')}</button>
    <button type="button" class="tbtn${s.paused ? ' is-on' : ''}" data-act="pause" aria-label="${s.paused ? 'Resume' : 'Pause'} (Space)" aria-pressed="${s.paused}">${ICON[s.paused ? 'play' : 'pause']}</button>
    <button type="button" class="tbtn" data-act="help" aria-label="Controls and help (H)">${ICON.help}</button>
    <button type="button" class="tbtn" data-act="settings" aria-label="Settings">${ICON.gear}</button>
  </div>`;
}

// --- party -------------------------------------------------------------------

export function bar(value: number, cls: string, label: string): string {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return `<span class="bar ${cls}" role="img" aria-label="${esc(label)} ${pct}%"><i style="width:${pct}%"></i></span>`;
}

/** How the crew strip ties into the Patrol Camera: which card is pinned, and whether the cards can be pressed. */
export interface RosterCamera {
  pin: CameraSubject | null;
  /** False on a phone, where the portraits are too small to be buttons: the camera card beside them opens the photo. */
  press: boolean;
  /** On a touchscreen: who is being played, so that a touch on the Lead's or Moxie's own card plays that one. */
  play?: 'lead' | 'moxie' | null;
  /** Why they cannot change places right now, if they cannot. */
  locked?: string | null;
}

let roster: RosterCamera = { pin: null, press: false };

function member(key: string, portrait: string, name: string, line: string, extra = '', cls = ''): string {
  const subject = ROSTER_SUBJECT[key];
  const pinned = subject !== undefined && roster.pin === subject;
  const body = `<span class="portrait portrait--${portrait}"></span><span class="member__body"><b>${esc(name)}</b><span class="member__line">${esc(line)}</span>${extra}</span>${pinned ? `<span class="member__pin">${ICON.pin}</span>` : ''}`;
  const classes = `member ${cls}${pinned ? ' is-pinned' : ''}`;
  // Under a finger, the Lead's card and Moxie's are how you choose who to play: touch the one you want.
  if (roster.play && (key === 'lead' || key === 'moxie')) {
    const you = roster.play === key;
    const who = key === 'lead' ? 'the Lead' : 'Moxie';
    const why = you ? null : roster.locked ?? null;
    return `<button type="button" class="${classes} member--play${you ? ' is-you' : ''}${why ? ' is-locked' : ''}" data-key="${key}" data-act="play-as" data-who="${key}" aria-pressed="${you}" aria-label="${you ? `Playing ${who}` : `Play as ${who}${why ? `. ${esc(why)}` : ''}`}"${why ? ' aria-disabled="true"' : ''}>${body}${you ? '' : `<span class="member__swap" aria-hidden="true">${ICON.swap}</span>`}</button>`;
  }
  // A card with a photo is a button: hover or focus previews it, a press pins it. The card's text is its name.
  if (subject && roster.press) {
    return `<button type="button" class="${classes}" data-key="${key}" data-act="cam-pin" data-cam="${subject}" aria-pressed="${pinned}" aria-description="${pinned ? 'Unpin' : 'Pin'} this photo in the Patrol Camera">${body}</button>`;
  }
  return `<div class="${classes}" data-key="${key}"${subject ? ` data-cam="${subject}"` : ''}>${body}</div>`;
}

/**
 * The drone's one flight, as words and a bar. Every place that shows it reads the same flight from
 * the shared state, so the stage and the coverage agree wherever the player is looking.
 */
export function droneLine(app: App, cls = ''): string {
  const flight = app.sim.state.drone.flight;
  if (!flight) return '';
  const pct = Math.round(flightProgress(flight) * 100);
  return `<div class="droneline droneline--${flight.stage} ${cls}" data-key="droneline" role="status" aria-label="Drone: ${esc(droneStatus(app.sim.state.drone))}">${ICON.drone}<div class="droneline__body"><span class="droneline__text"><b>${DRONE_STAGE_LABEL[flight.stage]}</b>${esc(droneStatus(app.sim.state.drone))}</span>${bar(pct / 100, 'bar--teal', 'Drone flight')}</div></div>`;
}

/** One buried person's state, in the words the crew would use on the radio. */
function personWords(p: PersonState): string {
  if (p.status === 'rescued') return p.name ? `${p.name}: rescued` : 'Rescued';
  if (p.excavated) return p.name ? `${p.name}: dug out` : 'Dug out';
  if (p.status === 'located') return p.locatedBy === 'moxie' ? 'Located by Moxie' : 'Located by probe';
  return 'Not found yet';
}

/** `1 of 2 rescued`, for a call where dispatch gave a count above one. Empty for the usual single burial. */
function rescueCount(s: MissionState): string {
  return s.people.length > 1 ? rescueProgress(s) : '';
}

export function party(app: App, camera: RosterCamera = { pin: null, press: false }): string {
  roster = camera;
  const s = app.sim.state;
  const p = s.player;
  const tour = s.tour;
  const stuck = p.mode === 'ski' ? s.heliDrop?.titan?.stuck : null;
  const mode =
    stuck
      ? stuck.kind === 'well'
        ? stuck.tomas === 'digging' && stuck.found ? 'In a tree well: Tomas is digging you out' : stuck.found ? 'In a tree well: Moxie found you' : 'In a tree well, stuck to the shoulders'
        : 'In the creek, climbing out'
    : p.mode === 'ski'
      ? s.phase === 'muster'
        ? 'On skis, at the front of the group'
        : s.heliDrop?.tomasDay ? 'On skis, chasing Tomas' : s.heliDrop?.moxieDay ? 'On skis, flagging rocks' : 'On skis, leading the group'
      : p.mode === 'foot'
        ? tour && s.phase === 'briefing'
          ? 'Planning the tour at the Patrol Hut'
          : s.heliDrop?.point && atTheSlide(s.heliDrop.point)
            ? s.heliDrop.point.rescuers.lead.status || 'On the debris, with the rescue sled'
            : s.heliDrop?.leadAboard
              ? 'In the copter'
            : p.hike
            ? `${p.hike.grade < -0.08 && p.hike.speed > 1 ? 'Hiking up' : 'On foot'}, ${p.gear === 'board' ? 'board' : 'skis'} carried`
            : 'On foot'
        : p.mode === 'snowmobile'
          ? 'On the snowmobile'
          : p.mode === 'towing'
            ? 'Towing the rescue sled'
            : 'Driving the snowcat';
  const channel = p.channel ? bar(p.channel.elapsed / p.channel.duration, 'bar--amber', p.channel.kind === 'recheck' ? 'Inspecting' : 'Stabilising') : '';
  // Whoever is being played is "you". The other carries on by themselves, and says what they are doing.
  const dog = app.playingMoxie;
  const lead = member('lead', 'lead', dog ? 'Lead' : 'Lead (you)', p.channel ? (p.channel.kind === 'recheck' ? `Inspecting ${p.channel.zoneId ? ZONES[p.channel.zoneId].name : ''}` : 'Stabilising the patient') : dog && s.control.leadStatus ? s.control.leadStatus : mode, channel);

  const m = s.moxie;
  const moxieClass = m.state === 'alert' ? 'member--alert' : m.state === 'clue' || m.state === 'interest' ? 'member--clue' : m.state === 'recovering' ? 'member--rest' : '';
  const stateIcon = m.state === 'alert' ? '<span class="badge badge--alert">!</span>' : m.state === 'clue' || m.state === 'interest' ? '<span class="badge badge--clue">?</span>' : m.state === 'recovering' ? '<span class="badge badge--rest">z</span>' : '';
  // In the patrol shuttle she is aboard with her handler, not with a patient, and her cue says where she is.
  const cue = dog ? (m.state === 'alert' ? m.cue : GAIT_WORD[s.control.moxie.gait]) : m.shuttle ? m.cue : s.heliDrop?.moxieAboard ? 'In the copter, by the Lead' : m.state === 'recovering' ? `Recovering: ${Math.ceil(m.recoverIn)} s` : m.aboard && (s.heliDrop?.cat || s.player.mode === 'snowcat') ? 'In the back of the snowcat' : m.aboard && s.player.mode !== 'snowmobile' ? 'Riding with the patient' : m.cue;
  const moxie = member('moxie', 'moxie', dog ? 'Moxie (you)' : 'Moxie', cue, bar(m.stamina / 100, m.stamina < 30 ? 'bar--low' : 'bar--teal', 'Stamina') + stateIcon, moxieClass);

  const tomas = member('tomas', 'tomas', 'Tomas', s.tomas.status);
  const cat = member('ines', 'ines', 'Ines · Snowcat', s.cat.state === 'enroute' && !tour ? `Climbing: ${metresText(s.cat.remaining)} to Bowl Bench` : s.cat.status);
  // A tour has no flight crew. Its fifth card is the group itself: one pip per guest.
  const flight = tour || s.phase === 'briefing' ? '' : member('flight', 'flight', 'Flight', s.heli.status, '', s.heli.state === 'grounded' ? 'member--off' : '');
  const g = tourGroupCard(app);
  const group = g ? member('group', 'group', g.name, g.line, g.extra + gatherBar(app), g.cls) : '';

  let patient = '';
  if (s.patient) {
    const c = s.patient.condition;
    const level = c === 'Stable' ? 4 : c === 'Guarded' ? 3 : c === 'Serious' ? 2 : 1;
    const pips = [1, 2, 3, 4].map((i) => `<i class="${i <= level ? 'on' : ''}"></i>`).join('');
    const where = s.patient.carrier === 'snow' ? (s.patient.stabilized ? 'Packaged' : `Needs stabilising (${s.patient.stabilizeStep} of ${TUNING.stabilizeSteps})`) : s.patient.carrier === 'sled' ? 'In the rescue sled' : s.patient.carrier === 'snowcat' ? 'Warm in the snowcat' : s.patient.carrier === 'helicopter' ? 'With the flight crew' : 'Delivered';
    patient = member('patient', 'patient', `${s.patient.name} · ${c}`, where, `<span class="pips pips--${c.toLowerCase()}" role="img" aria-label="Condition ${c}">${pips}</span>`, `member--patient member--${c.toLowerCase()}`);
  }
  // The drone joins the crew strip for as long as its flight lasts: stage in words, progress as a bar.
  const flying = s.drone.flight;
  const drone = flying ? member('drone', 'drone', 'Drone', droneStatus(s.drone), bar(flightProgress(flying), 'bar--teal', 'Drone flight'), `member--drone member--${flying.stage}`) : '';

  // More than one person missing: each of them, and how far along they are.
  let people = '';
  if (s.people.length > 1) {
    const pips = s.people.map((x) => `<i class="${x.status === 'rescued' ? 'on' : x.status === 'located' ? 'half' : ''}"></i>`).join('');
    people = member('people', 'people', rescueProgress(s), s.people.map(personWords).join(' · '), `<span class="pips pips--people" role="img" aria-label="${esc(rescueProgress(s))}">${pips}</span>`, 'member--people');
  }
  const crowded = [lead, moxie, tomas, cat, flight, group, drone, patient].filter(Boolean).length > 6;
  return `<div class="party${crowded ? ' party--crowded' : ''}">${lead}${group}${moxie}${tomas}${cat}${flight}${drone}${people}${patient}</div>`;
}

// --- tracker -----------------------------------------------------------------

interface Objective {
  done: boolean;
  text: string;
  optional?: boolean;
}

function objectives(app: App): { title: string; items: Objective[]; extra: string } {
  const s = app.sim.state;
  // The same steps, named by the key on a keyboard and by the button on a touchscreen.
  const how = (key: string, button: string): string => (app.touch ? button : key);
  const closed = MANAGED_ZONE_IDS.filter((id) => s.zones[id].status !== 'open');
  const pending = MANAGED_ZONE_IDS.filter((id) => s.zones[id].status === 'needs-recheck');
  const tour = tourObjectives(app);
  if (app.playingMoxie) {
    const alert = s.tour?.alert;
    const lead = s.control.leadStatus;
    if (s.phase === 'incident') {
      const missing = alert?.kind === 'missing';
      const indicated = s.moxie.state === 'alert' || s.people.some((p) => p.status === 'located');
      const items: Objective[] = [
        { done: s.control.moxie.clue > 0 || indicated, text: missing ? 'Focus and sweep for the missing guest' : 'Focus and sweep for scent at the debris' },
        { done: indicated, text: missing ? 'Bark nearby to signal the Lead' : 'Investigate the loose snow to mark a strong scent' },
        { done: false, text: missing ? 'Switch to Lead to check on the guest' : 'Switch to Lead to confirm and treat the patient' },
      ];
      if (alert) items.unshift({ done: alert.held, text: alert.held ? `Group holding ${alert.holdName}` : 'Lead is gathering the group' });
      return { title: tour?.title ?? 'Burial in Hourglass Gully', items, extra: '' };
    }
    const next = app.view === 'field' ? app.tour?.moxieContinueWaypoint() : null;
    if (next) return {
      title: tour?.title ?? 'Group gathered',
      items: [{ done: true, text: 'All guests accounted for' }],
      extra: button('dog', 'Bark to continue', {
        data: { id: 'bark', key: 'dog-continue' }, icon: 'sound', small: true,
        hint: `${app.controllerActive ? 'Y · ' : app.touch ? '' : 'B · '}${next}`,
      }),
    };
    return {
      title: tour?.title ?? (s.phase === 'evacuation' ? 'Get the patient to care' : s.phase === 'storm' ? 'Storm pulse' : 'Patrol opening'),
      items: [
        { done: false, text: lead || 'Stay near the Lead and look out for the group' },
        ...(s.tour?.warnings.length ? [{ done: false, text: 'Check on stopped guests and bark nearby to signal the Lead' }] : []),
        ...(s.phase === 'evacuation' ? [{ done: false, text: 'Switch to Lead to coordinate transport' }] : []),
      ],
      extra: '',
    };
  }
  if (tour) return tour;
  switch (s.phase) {
    case 'briefing':
      return {
        title: 'First Chair After the Storm',
        items: [
          { done: s.mark !== null, text: 'Mark a zone on the operations map' },
          { done: s.waypoint !== null, text: 'Set a waypoint' },
          { done: s.briefing.budgetUsed > (s.briefing.catDecision === 'staged' ? TUNING.stageMinutes : 0), text: 'Look at terrain: field site or drone', optional: true },
          { done: s.briefing.catDecision !== null, text: 'Decide where the snowcat waits' },
          { done: false, text: 'Head out for first chair' },
        ],
        extra: '',
      };
    case 'opening':
      return {
        title: 'Set your terrain before the storm pulse',
        items: [
          { done: closed.length > 0, text: closed.length ? `Closed: ${closed.map((id) => ZONES[id].name).join(', ')}` : 'Close terrain you do not trust (map)' },
          { done: s.facts.mitigations.length > 0, text: 'Control work, or keep it closed. Both are valid', optional: true },
          { done: s.facts.mitigations.length > 0 && pending.length === 0, text: pending.length ? `Recheck: ${pending.map((id) => `${ZONES[id].name} at ${controlPointOf(id).name}`).join('; ')}` : 'Recheck anything you controlled', optional: s.facts.mitigations.length === 0 },
        ],
        extra: button('report', 'Report terrain set', { small: true, hint: 'ends the window early' }),
      };
    case 'storm':
      return { title: 'Storm pulse', items: [{ done: false, text: 'Hold. Dispatch has the ridge' }], extra: '' };
    case 'incident': {
      const reached = !!s.incident?.reachedSearchArea;
      const alerted = s.search.markers.some((m) => m.kind === 'alert');
      const strike = !!s.search.strike;
      const out = !!s.patient;
      const rescued = s.people.filter((x) => x.status === 'rescued').length;
      // After a rescue with someone still missing, Moxie is already out again without being sent.
      const again = rescued > 0 && rescued < s.people.length && !out;
      return {
        title: s.people.length > 1 ? `${s.people.length} buried in Hourglass Gully` : 'Burial in Hourglass Gully',
        items: [
          { done: reached, text: 'Reach the debris in Hourglass Gully' },
          again
            ? { done: alerted || strike, text: 'Moxie is ranging again on her own: follow her to the next alert', optional: true }
            : { done: alerted || strike, text: how('Send Moxie (1) to narrow the search', 'Send Moxie to narrow the search: Search, then tap the snow'), optional: true },
          { done: strike, text: how('Confirm the spot with the Echo Probe (3)', 'Confirm the spot with the Echo Probe: tap Probe as you walk') },
          { done: out, text: how('Dig (hold E)', 'Dig: hold Excavate') },
          { done: false, text: out ? `${how('Stabilise the patient (E)', 'Stabilise the patient')}: ${s.patient?.stabilizeStep ?? 0} of ${TUNING.stabilizeSteps}` : how('Stabilise the patient (E)', 'Stabilise the patient') },
        ],
        extra: '',
      };
    }
    case 'evacuation': {
      const flyable = s.weather.ceiling === 'flyable';
      const cat = s.cat.state;
      const items: Objective[] = [];
      if (s.player.mode === 'snowcat') {
        const unload = app.sim.currentInteraction();
        items.push({ done: unload?.id === 'deliver-snowcat' && unload.ok, text: 'Follow Homeward to the signed Aid Station Y connector.' });
        items.push({ done: false, text: 'Stop in the bay and select Unload. The medical team will meet you there.' });
      } else if (s.patient?.carrier === 'snowcat') {
        items.push({ done: true, text: 'Patient secured aboard the snowcat.' });
        items.push({ done: false, text: 'At the cab, choose Drive Evacuation Snowcat. Ines rides with the patient.' });
      }
      else {
        items.push({ done: false, text: cat === 'parked' ? how('Snowcat: call it (7), then tow the sled to Bowl Bench', 'Snowcat: tap Snowcat to call it, then tow the sled to Bowl Bench') : cat === 'enroute' ? `Snowcat: tow the sled to Bowl Bench. ${Math.round(s.cat.remaining)} m out` : how('Snowcat is at Bowl Bench: tow the sled to it and load (E)', 'Snowcat is at Bowl Bench: tow the sled to it, then Load Patient') });
        if (flyable) items.push({ done: false, text: s.heli.state === 'landed' ? how('Helicopter is on the pad: tow to Bench Landing Zone and hand off (E)', 'Helicopter is on the pad: tow to Bench Landing Zone, then Hand Off') : s.heli.state === 'inbound' ? 'Helicopter inbound: tow to Bench Landing Zone' : how('Helicopter: call it (8), then tow to Bench Landing Zone', 'Helicopter: tap Helicopter to call it, then tow to Bench Landing Zone') });
        items.push({ done: false, text: 'Or tow the sled down Homeward to the Base Aid Station', optional: true });
      }
      return { title: s.facts.deliveredAt !== null ? 'Patient delivered' : 'Get the patient to care', items, extra: '' };
    }
    default:
      return { title: 'Shift over', items: [], extra: '' };
  }
}

/** Follow Route, or Stop while a route is being followed. The touch version of the G key, with the reason printed when it cannot start. */
export function routeButton(app: App, withPlace: boolean): string {
  const wp = app.sim.state.waypoint;
  if (app.riding) return button('stop-route', 'Stop', { icon: 'stop', small: true, hint: withPlace ? (app.tour ? 'riding the marked line' : 'following the route') : undefined, selected: true });
  if (app.tour) {
    // Before a bonus descent the only place to walk the group to is the one the lift transfer names.
    if (bonusTransit(app)) {
      const to = app.bonusWaypoint();
      return button('ride', to?.retreat ? 'Walk Back' : 'Go to the Lift', { icon: 'flag', small: true, hint: to && withPlace ? `${to.name} · ${metresText(dist(to.pos, app.sim.state.player.pos))}` : undefined, reason: app.checkRide() });
    }
    const next = app.sim.state.tour?.route.find((p) => !p.reached);
    return button('ride', 'Ride the Line', { icon: 'flag', small: true, hint: next && withPlace ? `${next.name} · ${metresText(dist(next.pos, app.sim.state.player.pos))}` : undefined, reason: app.checkRide() });
  }
  const place = !withPlace ? undefined
    : app.sim.state.player.mode === 'snowcat' && app.sim.state.patient?.carrier === 'snowcat' ? 'Base Aid Station bay'
    : wp ? `${wp.label} · ${metresText(dist(wp.pos, app.sim.state.player.pos))}` : undefined;
  return button('ride', 'Follow Route', { icon: 'flag', small: true, hint: place, reason: app.checkRide() });
}

function touchTracker(app: App, open: boolean): string {
  const s = app.sim.state;
  const o = objectives(app);
  const current = o.items.find((i) => !i.done && !i.optional) ?? o.items.find((i) => !i.done);
  const wp = s.waypoint;
  const evacuating = s.player.mode === 'snowcat' && s.patient?.carrier === 'snowcat';
  const m = s.moxie;
  // What the dog is doing, in words, while she is out working: her portrait is too small to carry it on a phone.
  const working = s.phase === 'incident' && !s.patient && !m.aboard && m.state !== 'heel';
  // The drone's stage takes the line while it flies, unless the dog has something to say that cannot wait.
  const urgent = m.state === 'alert' || m.state === 'clue' || m.state === 'interest';
  const flight = s.drone.flight;
  const cue =
    flight && !(working && urgent)
      ? `<span class="tracker__drone" data-key="tracker-drone">Drone: ${esc(droneStatus(s.drone))}</span>`
      : working
        ? `<span class="tracker__moxie tracker__moxie--${m.state}">Moxie: ${esc(m.state === 'recovering' ? `recovering, ${Math.ceil(m.recoverIn)} s` : m.cue)}</span>`
        : '';
  const count = rescueCount(s);
  const dog = app.playingMoxie;
  // During a bonus-run lift transfer the waypoint is the simulation's, and the route button beside the heading names it.
  const transit = bonusTransit(app);
  const waypoint = wp && !transit && !evacuating
    ? `<div class="tracker__wp">${ICON.flag}<span>${esc(wp.label)} · ${metresText(dist(wp.pos, dog ? s.moxie.pos : s.player.pos))}</span>${dog ? '' : `<button type="button" class="btn btn--small" data-act="clear-waypoint">${ICON.cross}<span class="btn__label">Clear</span></button>`}</div>`
    : '';
  return `<section class="tracker tracker--touch${open ? ' is-open' : ''}" aria-label="Objectives">
    <div class="tracker__row">
      <button type="button" class="tracker__head" data-act="tracker-toggle" aria-expanded="${open}"><b>${esc(o.title)}${count ? `<span class="tracker__count" id="rescue-progress">${esc(count)}</span>` : ''}</b><span class="tracker__now">${current ? esc(current.text) : ''}</span>${cue}</button>
      ${!dog && (transit ? app.riding || app.bonusWaypoint() : evacuating || wp || (app.tour && s.phase === 'tour')) ? routeButton(app, true) : ''}
    </div>
    <ol class="tracker__list">${o.items.map((i) => `<li class="${i.done ? 'done' : ''}${i.optional ? ' optional' : ''}"><span class="tick">${i.done ? ICON.check : ''}</span><span>${esc(i.text)}</span></li>`).join('')}</ol>
    ${o.extra}${waypoint}
  </section>`;
}

export function tracker(app: App, open: boolean): string {
  if (app.touch) return touchTracker(app, open);
  const o = objectives(app);
  const current = o.items.find((i) => !i.done && !i.optional) ?? o.items.find((i) => !i.done);
  const wp = app.sim.state.waypoint;
  const evacuating = app.sim.state.player.mode === 'snowcat' && app.sim.state.patient?.carrier === 'snowcat';
  const dog = app.playingMoxie;
  const p = dog ? app.sim.state.moxie.pos : app.sim.state.player.pos;
  const count = rescueCount(app.sim.state);
  // On a narrow window the crew strip is portraits only, so the drone's stage is spelled out here.
  const drone = app.sim.state.drone.flight ? `<span class="tracker__drone" data-key="tracker-drone">Drone: ${esc(droneStatus(app.sim.state.drone))}</span>` : '';
  // During a bonus-run lift transfer the tour's marked line is behind the group: the place to walk to is the transfer's.
  const transit = bonusTransit(app);
  const to = transit ? app.bonusWaypoint() : null;
  const next = app.tour && app.sim.state.phase === 'tour' && !transit ? app.sim.state.tour?.route.find((x) => !x.reached) : null;
  const dogWaypoint = next ? { pos: next.pos, label: next.name } : wp;
  const waypoint = dog
    ? dogWaypoint ? `<div class="tracker__wp">${ICON.flag}<span>${esc(dogWaypoint.label)} · ${metresText(dist(dogWaypoint.pos, p))}</span></div>` : ''
    : transit
    ? to
      ? `<div class="tracker__wp" id="bonus-waypoint">${ICON.flag}<span>${esc(to.name)} · ${metresText(dist(to.pos, p))}</span>${app.riding ? `<button type="button" class="link" data-act="stop-route" aria-label="Stop walking to ${esc(to.name)}">Stop</button>` : `<button type="button" class="link" data-act="ride" aria-label="Walk to ${esc(to.name)} (G)">Go <kbd>G</kbd></button>`}</div>`
      : ''
    : next
    ? `<div class="tracker__wp">${ICON.flag}<span>${esc(next.name)} · ${metresText(dist(next.pos, p))}</span>${app.riding ? `<button type="button" class="link" data-act="stop-route" aria-label="Stop riding the marked line">Stop</button>` : `<button type="button" class="link" data-act="ride" aria-label="Ride the marked line to the next regroup point (G)">Ride <kbd>G</kbd></button>`}</div>`
    : evacuating
      ? `<div class="tracker__wp">${routeButton(app, true)}</div>`
    : wp
      ? `<div class="tracker__wp">${ICON.flag}<span>${esc(wp.label)} · ${metresText(dist(wp.pos, p))}</span><button type="button" class="link" data-act="ride" aria-label="Follow the route to the waypoint (G)">Go <kbd>G</kbd></button><button type="button" class="link" data-act="clear-waypoint" aria-label="Clear waypoint">${ICON.cross}</button></div>`
      : '';
  return `<section class="tracker${open ? ' is-open' : ''}" aria-label="Objectives">
    <button type="button" class="tracker__head" data-act="tracker-toggle" aria-expanded="${open}"><b>${esc(o.title)}${count ? `<span class="tracker__count" id="rescue-progress">${esc(count)}</span>` : ''}</b><span class="tracker__now">${current ? esc(current.text) : ''}</span>${drone}</button>
    <ol class="tracker__list">${o.items.map((i) => `<li class="${i.done ? 'done' : ''}${i.optional ? ' optional' : ''}"><span class="tick">${i.done ? ICON.check : ''}</span><span>${esc(i.text)}</span></li>`).join('')}</ol>
    ${o.extra}${waypoint}
  </section>`;
}

// --- touch controls ----------------------------------------------------------

function abilityStatus(app: App): (id: AbilityId) => AbilityStatus {
  const statuses = app.sim.abilities(app.selection.zone ?? app.sim.state.mark);
  return (id) => statuses.find((x) => x.id === id) as AbilityStatus;
}

const isTargeting = (app: App, id: AbilityId): boolean => (id === 'moxie-search' && app.targeting === 'moxie') || (id === 'ridge-cannon' && app.targeting === 'cannon');

function cooldownMarks(a: AbilityStatus): string {
  const cd = a.cooldown > 0 && a.cooldownTotal > 0 ? Math.min(1, a.cooldown / a.cooldownTotal) : 0;
  return cd > 0 ? `<span class="ab__cd" style="height:${Math.round(cd * 100)}%"></span><span class="ab__sec">${Math.ceil(a.cooldown)}</span>` : '';
}

/**
 * The thumb controls on the right: the tools the moment calls for, the tray with the rest, and one button
 * that is named for what it will do. They call the same App actions as the keys and the ability bar.
 */
export function deck(app: App, trayOpen: boolean): string {
  const s = app.sim.state;
  const status = abilityStatus(app);
  const field = app.view === 'field';
  const quick = (id: AbilityId): string => {
    const a = status(id);
    const targeting = isTargeting(app, id);
    return `<button type="button" class="qt${a.ok ? '' : ' qt--locked'}${a.active ? ' qt--active' : ''}${targeting ? ' qt--targeting' : ''}" data-act="ability" data-id="${id}" data-key="q-${id}" aria-label="${esc(ABILITY_INFO[id].name)}. ${esc(a.ok ? 'Ready' : a.reason)}"${a.ok ? '' : ' aria-disabled="true"'}>
      ${ICON[id]}<span class="qt__name">${TOOL_SHORT[id]}</span>
      ${a.uses !== null ? `<span class="ab__uses">${a.uses}</span>` : ''}${cooldownMarks(a)}${a.ok ? '' : `<span class="ab__lock">${ICON.lock}</span>`}
    </button>`;
  };
  // The Snowcat Night, at the sticks: the brake under the thumb and the blade beside it. Stuck, the one button is the way out.
  const night = app.heli?.hd.cat;
  if (field && night && !night.scene && s.player.mode === 'snowcat' && s.control.owner === 'lead') {
    const stuck = app.sim.currentInteraction();
    return `<div class="deck deck--pedals deck--cat" role="toolbar" aria-label="Snowcat controls">
      <div class="deck__main"><button type="button" class="action action--brake action--pedal${app.holdBrake ? ' is-held' : ''}" data-act="brake" data-key="brake" aria-label="Brake: hold to stop, and held at a standstill to back up"><b>Brake</b><small>Hold</small></button>${stuck
        ? `<button type="button" class="action" data-act="interact" data-id="${stuck.id}" aria-label="${esc(stuck.label)}"><b>Recover</b><small>Snowcat</small></button>`
        : `<button type="button" class="action action--jump action--now" data-act="ride-jump" data-key="cat-blade" data-blade="${night.blade ? 'down' : 'up'}" aria-label="Blade: ${night.blade ? 'down. Press to lift it' : 'up. Press to drop it'}"><b>Blade</b><small>${night.blade ? 'Down · press to lift' : 'Up · press to drop'}</small></button>`}</div>
    </div>`;
  }
  // The fast sled on the valley road: two pedals under the right thumb, and nothing else to press by mistake.
  if (field && app.touchPedals) {
    return `<div class="deck deck--pedals" role="toolbar" aria-label="Snowmobile pedals">
      <div class="deck__quick"><button type="button" class="qt${app.autoGas ? ' is-on' : ''}" data-act="auto-gas" data-key="auto-gas" aria-pressed="${app.autoGas}" aria-label="Auto: the gas holds itself and the sled leans into the bends. ${app.autoGas ? 'On' : 'Off'}">${ICON.snowmobile ?? ''}<span class="qt__name">Auto ${app.autoGas ? 'on' : 'off'}</span></button></div>
      <div class="deck__main"><button type="button" class="action action--brake action--pedal${app.holdBrake ? ' is-held' : ''}" data-act="brake" data-key="brake" aria-label="Brake: hold to slow down"><b>Brake</b><small>Hold</small></button><button type="button" class="action action--gas action--pedal${app.holdGas || app.autoGas ? ' is-held' : ''}" data-act="gas" data-key="gas" aria-label="${app.autoGas ? 'Gas: held for you. Brake to slow down' : 'Gas: hold to go'}"><b>Gas</b><small>${app.autoGas ? 'Auto' : 'Hold to go'}</small></button></div>
    </div>`;
  }
  const tools = field ? quickTools(s, app.sim.controlPointZoneNear(s.player.pos) !== null) : [];
  const commands = tourDeckCommands(app);

  const action = app.sim.currentInteraction();
  const channel = s.player.channel;
  let main: string;
  if (channel) {
    main = `<div class="action action--busy" role="status"><b>${channel.kind === 'shovel-snowmobile' ? 'Digging out track' : channel.kind === 'recheck' ? 'Inspecting' : 'Stabilising'}</b><small>Hold still</small></div>`;
  } else if (!action && field && jumpButton(app)) {
    main = jumpButton(app);
  } else if (!action) {
    // The map has no stick: it is dragged with one finger. With nothing else to offer there, the button says where the stick is.
    const how = s.player.mode === 'snowmobile' || s.player.mode === 'snowcat' ? 'Steer' : s.player.mode === 'ski' ? 'Lead' : 'Walk';
    main = field
      ? `<button type="button" class="action action--none" data-act="interact" aria-disabled="true" aria-label="No action: nothing in reach"><b>No action</b><small>Nothing in reach</small></button>`
      : `<button type="button" class="action action--view" data-act="view" data-key="to-field" aria-label="Field view: ${how.toLowerCase()} with the thumbstick"><b>Field View</b><small>${how} with the stick</small></button>`;
  } else {
    const label = actionLabel(action, s);
    main = `<button type="button" class="action${action.ok ? '' : ' action--locked'}${action.id === 'dig' ? ' action--hold' : ''}" data-act="interact" data-id="${action.id}" aria-label="${esc(action.label)}${action.ok ? '' : `. ${esc(action.reason)}`}"${action.ok ? '' : ' aria-disabled="true"'}><b>${esc(label.title)}</b><small>${action.ok ? esc(label.note) : `${ICON.lock}${esc(action.reason)}`}</small></button>`;
  }
  // On skis or a board the brake is a thumb button of its own, held like the B key.
  const ride = s.player.mode === 'ski' ? s.player.ride : null;
  // Under way there is something to brake. At a standstill the same thumb gets Walk / Hike instead.
  const moving = !!ride && (ride.speed > RIDE_RULES.hikeBelow || app.holdBrake);
  const sledMoving = s.player.mode === 'snowmobile' && ((s.snowmobile.motion?.speed ?? 0) > 14 || app.holdBrake);
  const underWay = !!ride && moving && rideDay(app);
  const brake = field && (sledMoving || underWay) ? `<button type="button" class="qt qt--brake${app.holdBrake ? ' is-on' : ''}" data-act="brake" data-key="brake" aria-label="Brake: hold to stop">${ICON.stop}<span class="qt__name">Brake</span></button>` : '';
  const tuck = tuckButton(app);
  const hike = riderOut(app) && (s.player.hike || (ride && !moving)) ? hikeDeckButton(app) : '';
  return `<div class="deck" role="toolbar" aria-label="Actions and tools">
    ${tools.length || commands || brake || tuck || hike ? `<div class="deck__quick">${tuck}${brake}${hike}${commands}${tools.map(quick).join('')}</div>` : ''}
    <div class="deck__main"><button type="button" class="qt qt--tools${trayOpen ? ' is-on' : ''}" data-act="tray-toggle" aria-expanded="${trayOpen}" aria-label="${trayOpen ? 'Close the tools tray' : 'Tools: every ability'}">${ICON.tools}<span class="qt__name">Tools</span></button>${main}</div>
  </div>`;
}

/** A day the Lead rides for themselves: a tour, a shift's incident, or a heli day. */
const rideDay = (app: App): boolean => {
  const phase = app.sim.state.phase;
  return phase === 'tour' || phase === 'incident' || app.heli !== null;
};

/**
 * Beside the brake, the way to go faster: Tuck, held under a thumb, crouches the rider low over their skis or board and
 * takes some of the air's drag off. It is there whenever there is speed to keep, in every camera, and stays under a
 * finger holding it even as the speed drops. Lit while held, or while the rider is down in a tuck.
 */
export function tuckButton(app: App): string {
  const s = app.sim.state;
  const p = s.player;
  const ride = p.mode === 'ski' && !p.hike ? p.ride : null;
  if (app.view !== 'field' || app.playingMoxie || !ride || !rideDay(app)) return '';
  if (ride.speed <= RIDE_RULES.hikeBelow && !app.holdTuck) return '';
  const tucked = app.holdTuck || ride.tuck > 0.5;
  return `<button type="button" class="qt qt--tuck${tucked ? ' is-on' : ''}" data-act="tuck" data-key="tuck" aria-label="Tuck: hold to crouch low for less drag and more speed" aria-pressed="${tucked}">${ICON.tuck}<span class="qt__name">Tuck</span></button>`;
}

/** Every ability, each with its name and its state in words, so a locked tool explains itself without a hover. */
export function toolsTray(app: App, info = false): string {
  const status = abilityStatus(app);
  const cell = (id: AbilityId): string => {
    const a = status(id);
    const targeting = isTargeting(app, id);
    const state = targeting ? 'Choosing a target' : a.ok ? (a.active ? 'Working' : 'Ready') : a.reason;
    return `<button type="button" class="tool${a.ok ? '' : ' tool--locked'}${a.active ? ' tool--active' : ''}${targeting ? ' tool--targeting' : ''}" data-act="ability" data-id="${id}" data-key="${id}" data-cam="${ABILITY_SUBJECT[id]}" data-cam-ability="${id}"${a.ok ? '' : ' aria-disabled="true"'}${info ? ` aria-description="Shows the ${esc(CAMERA[ABILITY_SUBJECT[id]].name)} photo. Nothing is used"` : ''}>
      <span class="tool__icon">${ICON[id]}${a.uses !== null ? `<span class="ab__uses">${a.uses}</span>` : ''}${cooldownMarks(a)}</span>
      <span class="tool__body"><b>${esc(ABILITY_INFO[id].name)}</b><span class="tool__state ${a.ok ? 'ok' : 'no'}">${a.ok ? '' : ICON.lock}${esc(state)}</span></span>
    </button>`;
  };
  // Info is the touch stand-in for hovering a tool: the next tool pressed shows its photo and is not used.
  return `<section class="tray${info ? ' tray--info' : ''}" aria-label="Tools">
    <header class="tray__head"><h2>Tools</h2><span>${info ? 'Tap a tool to see its photo. Nothing is used' : 'A locked tool says what it is waiting for'}</span><button type="button" class="tbtn tray__info${info ? ' is-on' : ''}" data-act="tray-info" aria-pressed="${info}" aria-label="Info: show a tool's photo without using it">${ICON.info}<span>Info</span></button><button type="button" class="tbtn" data-act="tray-toggle" aria-label="Close the tools tray">${ICON.cross}</button></header>
    <div class="tray__grid">${ABILITY_ORDER.map(cell).join('')}${switchTool(app)}</div>
  </section>`;
}

/** Targeting on a touchscreen: what the next tap will do, and a button that backs out of it. */
export function targetBar(app: App): string {
  const moxie = app.targeting === 'moxie';
  return `<div class="targetbar" role="status">${ICON[moxie ? 'moxie-search' : 'ridge-cannon']}<span><b>${moxie ? 'Moxie: Search' : 'Ridge Cannon'}</b>${moxie ? `Tap the snow within ${MOXIE.maxSendDistance} m of you. She works a pattern around that point` : `Tap a preset zone on the map: ${cannonTargets(app)}`}</span><button type="button" class="btn btn--cancel" data-act="cancel-target">${ICON.cross}<span class="btn__label">Cancel</span></button></div>`;
}

// --- ability bar -------------------------------------------------------------

export function abilityBar(app: App): string {
  const s = app.sim.state;
  const droneTarget = app.selection.zone ?? s.mark;
  const statuses = app.sim.abilities(droneTarget);
  const cell = (id: AbilityId, index: number): string => {
    const a = statuses.find((x) => x.id === id) as AbilityStatus;
    const info = { name: ABILITY_INFO[id].name, text: tourAbilityText(app, id) ?? ABILITY_INFO[id].text };
    const targeting = (id === 'moxie-search' && app.targeting === 'moxie') || (id === 'ridge-cannon' && app.targeting === 'cannon');
    const cd = a.cooldown > 0 && a.cooldownTotal > 0 ? Math.min(1, a.cooldown / a.cooldownTotal) : 0;
    const state = a.ok ? 'Ready' : a.reason;
    return `<button type="button" class="ab${a.ok ? '' : ' ab--locked'}${a.active ? ' ab--active' : ''}${targeting ? ' ab--targeting' : ''}" data-act="ability" data-id="${id}" data-key="${id}" data-cam="${ABILITY_SUBJECT[id]}" data-cam-ability="${id}" aria-label="${index + 1}: ${esc(info.name)}. ${esc(state)}"${a.ok ? '' : ' aria-disabled="true"'}>
      <span class="ab__key">${index + 1}</span>${ICON[id]}
      ${a.uses !== null ? `<span class="ab__uses">${a.uses}</span>` : ''}
      ${cd > 0 ? `<span class="ab__cd" style="height:${Math.round(cd * 100)}%"></span><span class="ab__sec">${Math.ceil(a.cooldown)}</span>` : ''}
      ${a.ok ? '' : `<span class="ab__lock">${ICON.lock}</span>`}
      <span class="ab__tip" role="tooltip"><b>${esc(info.name)}</b><span>${esc(info.text)}</span><em class="${a.ok ? 'ok' : 'no'}">${a.ok ? 'Ready' : esc(a.reason)}</em></span>
    </button>`;
  };
  return `<div class="abilities" role="toolbar" aria-label="Abilities">${ABILITY_ORDER.map(cell).join('')}</div>`;
}

/**
 * What needs saying about the way on: a guest in trouble, the marked line left behind, a route being followed, a
 * rider out of momentum. Lines of words, never buttons. On a wide screen in the field they sit under the status bar,
 * out of the way of the snow ahead; elsewhere they head the prompts.
 */
export function notices(app: App): string {
  const s = app.sim.state;
  const parts: string[] = [];
  const touch = app.touch;
  // Played as Moxie, the Lead's ride is the Lead's own business: none of its hints are for the hands on her.
  const rider = !app.playingMoxie && riderOut(app);
  const tour = tourNotices(app);
  if (tour) parts.push(tour);
  // The Riding HUD's own readout says a line is being followed; everyone else is told here.
  if (!rider && (app.route.length > 0 || (app.tour && app.riding))) {
    const to = bonusTransit(app) ? app.bonusWaypoint() : null;
    parts.push(`<div class="hintline">${ICON.flag}${to ? `Heading for ${esc(to.name)}` : app.tour ? 'Riding the marked line' : 'Following the route'}. ${touch ? 'The stick takes over' : 'Any move key takes over'}</div>`);
  }
  const ride = s.player.mode === 'ski' ? s.player.ride : null;
  if (rider && ride && ride.down <= 0 && ride.stalled >= RIDE_RULES.stallFor && ride.grade < -0.01) {
    parts.push(`<div class="hintline hintline--warn hintline--nav" role="status" data-key="stalled">${ICON.hike}<span>Out of momentum: the hill is against you. <b>${touch ? 'Hike' : 'Walk / Hike'}</b>${touch ? '' : ` ${keyHint('V')}`} to carry on up on foot, or turn back down the hill.</span></div>`);
  }
  return parts.join('');
}

/** `lines` puts the notices at the head of the prompts; `commands` adds the group commands for a keyboard. */
/**
 * Field view on a wide screen: the group commands and the eight abilities, docked in the bottom right corner so the
 * snow ahead of a rider stays clear. `folded` is the Riding HUD stepped back: the commands stay, the abilities wait
 * behind one button that brings everything back.
 */
export function dock(app: App, folded: boolean): string {
  const commands = tourCommands(app);
  const more = `<button type="button" class="dock__more" data-act="hud-show" data-key="more" aria-label="Show all controls: the abilities and every panel (U keeps them up)">${ICON.tools}<span>Abilities and panels</span><kbd>U</kbd></button>`;
  return `<div class="dock${folded ? ' dock--folded' : ''}${commands ? ' dock--cmds' : ''}">
    ${switchCommand(app)}
    ${commands}
    ${folded ? more : abilityBar(app)}
  </div>`;
}

export function prompt(app: App, o: { lines?: boolean; commands?: boolean } = {}): string {
  const s = app.sim.state;
  const parts: string[] = [];
  // On a touchscreen the target bar and the action button carry these, so the lines here are the readouts alone.
  const touch = app.touch;
  if (app.targeting === 'moxie' && !touch) parts.push(`<div class="hintline hintline--target">${ICON['moxie-search']}${app.controllerActive ? `${padGlyph('RS')} Aim · ${padGlyph('A')} Send Moxie` : 'Click where Moxie should search'}, within ${MOXIE.maxSendDistance} m of you. ${app.controllerActive ? padGlyph('B') : '<kbd>Esc</kbd>'} cancels</div>`);
  if (app.targeting === 'cannon' && !touch) parts.push(`<div class="hintline hintline--target">${ICON['ridge-cannon']}Pick a preset zone${app.controllerActive ? ` with ${padGlyph('A')}` : ' on the map'}: ${cannonTargets(app)}. ${app.controllerActive ? padGlyph('B') : '<kbd>Esc</kbd>'} cancels</div>`);
  if (o.lines ?? true) {
    const lines = notices(app);
    if (lines) parts.push(lines);
  }

  const reading = s.search.lastReading;
  if (s.phase === 'incident' && !s.patient && reading) {
    const bars = [1, 2, 3, 4, 5].map((i) => `<i class="${i <= reading.bars ? 'on' : ''}"></i>`).join('');
    const trend = reading.trend === 'closer' ? 'closer' : reading.trend === 'farther' ? 'farther' : reading.trend === 'same' ? 'about the same' : 'first ping';
    parts.push(`<div class="probe probe--${reading.band}" role="status">${ICON.probe}<span class="probe__bars" aria-hidden="true">${bars}</span><b>${esc(bandWords(reading.band))}</b><span class="probe__trend probe__trend--${reading.trend}">${reading.trend === 'closer' ? '▲' : reading.trend === 'farther' ? '▼' : '■'} ${trend}</span></div>`);
  }
  if (s.search.strike && !s.patient) {
    parts.push(`<div class="progress" role="progressbar" aria-valuenow="${Math.round(s.search.digProgress * 100)}" aria-valuemin="0" aria-valuemax="100"><span>Digging</span>${bar(s.search.digProgress, 'bar--amber', 'Dig progress')}<b>${Math.round(s.search.digProgress * 100)}%</b></div>`);
  }
  const channel = s.player.channel;
  if (channel) {
    const what = channel.kind === 'shovel-snowmobile' ? 'Clearing the snowmobile track'
      : channel.kind === 'recheck' ? `Inspecting ${channel.zoneId ? ZONES[channel.zoneId].name : ''}` : `Stabilising: ${s.patient ? STABILIZE_STEPS[Math.min(s.patient.stabilizeStep, STABILIZE_STEPS.length - 1)] : ''}`;
    const share = channel.elapsed / channel.duration;
    parts.push(`<div class="progress" role="progressbar" aria-valuenow="${Math.round(share * 100)}" aria-valuemin="0" aria-valuemax="100"><span>${esc(what)}</span>${bar(share, 'bar--amber', what)}<b>hold still</b></div>`);
  }

  const action = app.sim.currentInteraction();
  const motion = s.snowmobile.motion;
  const mounted = s.player.mode === 'snowmobile';
  const nearby = s.player.mode === 'foot' && dist(s.player.pos, s.snowmobile.pos) < TUNING.mountRange;
  if (!app.playingMoxie && app.view === 'field' && (mounted || nearby) && !channel && !s.snowmobile.recovery?.rope.hitched) {
    const surface = app.sim.snow.surfaceAt(s.player.pos);
    const label = surface === 'deep' ? 'Deep powder' : surface === 'powder' ? 'Soft powder' : surface === 'wind-packed' ? 'Wind-packed' : surface === 'icy' ? 'Icy' : 'Packed trail';
    if (motion && isSnowmobileDeepStuck(motion)) {
      parts.push(`<div class="hintline hintline--warn" role="status">${ICON.snowmobile}<span><b>${s.snowmobile.recovery ? 'Snowmobile Stuck — Tomas En Route' : 'Snowmobile Stuck — Shovel or Call Tomas'}</b></span></div>`);
    } else if (mounted && motion && (canRockSnowmobile(motion) || motion.status === 'bogged')) {
      parts.push(`<button type="button" class="prompt" data-act="rock-snowmobile">${app.controllerActive ? padGlyph('B') : touch ? ICON.snowmobile : keyHint('Z')}<span><b>LOW TRACTION</b> — ${app.controllerActive ? 'Tap B to Rock Snowmobile' : 'Rock Snowmobile'}</span></button>`);
      if (motion.status === 'bogged') parts.push(`<div class="progress" role="progressbar" aria-label="Rocking progress" aria-valuenow="${Math.round(motion.rock * 100)}" aria-valuemin="0" aria-valuemax="100">
        <span>Rocking</span>${bar(motion.rock, 'bar--amber', 'Rocking progress')}<b>${Math.round(motion.rock * 100)}%</b></div>`);
    } else if (mounted) {
      parts.push(`<div class="hintline">${ICON.snowmobile}<span>${label}</span></div>`);
    }
    if (mounted && (motion?.pivot ?? 0) > .1) parts.push(`<div class="hintline" role="status"><b>PIVOT MODE — Hold X and steer</b></div>`);
    if (!s.snowmobile.recovery && app.sim.vehicleRecoveryOffered()) {
      const reason = app.sim.checkCallTomasRecovery();
      parts.push(`<button type="button" class="prompt${reason ? ' prompt--locked' : ''}" data-act="vehicle-recovery"${reason ? ' aria-disabled="true"' : ''}>
        ${ICON.radio}<span>Call Tomas — Vehicle Recovery</span>${reason ? `<em>${esc(reason)}</em>` : ''}</button>`);
    }
  }
  if (s.snowmobile.recovery) parts.push(`<div class="hintline" role="status">${ICON.radio}<span>${esc(s.tomas.status)}</span></div>`);
  if (action && !channel && !touch) {
    const label = action.id === 'dig' ? 'Dig (hold)' : action.label;
    parts.push(`<button type="button" class="prompt${action.ok ? '' : ' prompt--locked'}" data-act="interact"${action.ok ? '' : ' aria-disabled="true"'}>${app.controllerActive ? padGlyph('A') : '<kbd>E</kbd>'}<span>${esc(label)}</span>${action.ok ? '' : `<em>${ICON.lock}${esc(action.reason)}</em>`}</button>`);
  }
  if (!touch && (o.commands ?? true)) {
    const commands = tourCommands(app);
    if (commands) parts.push(commands);
    const change = switchCommand(app);
    if (change) parts.push(change);
  }
  return `<div class="prompts">${parts.join('')}</div>`;
}

// --- radio and toasts --------------------------------------------------------

export function radio(app: App, open: boolean): string {
  const s = app.sim.state;
  const shown = s.radio.slice(open ? -12 : -3);
  return `<section class="radio${open ? ' is-open' : ''}" aria-label="Radio log">
    <button type="button" class="radio__head" data-act="radio-toggle" aria-expanded="${open}">${ICON.radio}<span>Radio</span><small>${open ? 'less' : 'more'}</small></button>
    <ol class="radio__list" aria-live="polite">${shown.map((m) => `<li class="tone-${m.tone}" data-key="r${m.id}"><b>${esc(m.from)}</b> ${esc(m.text)}</li>`).join('')}</ol>
  </section>`;
}

/** Compact touch layouts: the whole log, newest first, in a sheet that scrolls like any page. */
export function radioLog(app: App): string {
  const s = app.sim.state;
  const lines = s.radio.slice(-40).reverse();
  return `<section class="radio radio--log is-open" aria-label="Radio log">
    <header class="radio__bar">${ICON.radio}<h2>Radio</h2><button type="button" class="tbtn" data-act="radio-toggle" aria-label="Close the radio log">${ICON.cross}</button></header>
    <ol class="radio__list">${lines.length ? lines.map((m) => `<li class="tone-${m.tone}" data-key="r${m.id}"><b>${esc(m.from)}</b> ${esc(m.text)}</li>`).join('') : '<li>Nothing on the radio yet.</li>'}</ol>
  </section>`;
}

/** Compact touch layouts: a new radio call shows for a few seconds, then leaves the mountain clear. */
export function radioFresh(app: App): string {
  const m = app.sim.state.radio[app.sim.state.radio.length - 1];
  if (!m) return '';
  return `<div class="radio-fresh tone-${m.tone}" role="status" data-key="f${m.id}">${ICON.radio}<span><b>${esc(m.from)}</b> ${esc(m.text)}</span></div>`;
}

/** How many toasts a touchscreen shows at once. */
export const TOUCH_TOASTS = 2;

export function toasts(app: App): string {
  const banner = app.banner && !app.modal ? `<div class="banner">${esc(app.banner.text)}</div>` : '';
  // A guest in trouble has a line of their own above the controls for as long as it lasts: it is not said twice.
  const tour = app.sim.state.tour;
  const said = new Set(tour && (app.sim.state.phase === 'tour' || app.sim.state.phase === 'incident') ? tour.warnings.slice(0, 2).map((w) => w.text) : []);
  // A scene has the screen to itself.
  const all = app.heli?.hd.road?.scene || app.heli?.hd.cat?.scene ? [] : app.toasts.filter((t) => !said.has(t.text));
  // Under a finger the screen is small and the picture is the point: the two newest, not a column of four down it.
  const shown = app.touch ? all.slice(-TOUCH_TOASTS) : all;
  return `${banner}<div class="toasts" role="status" aria-live="polite">${shown.map((t) => `<div class="toast toast--${t.tone}" data-key="t${t.id}">${t.tone === 'warn' ? ICON.lock : t.tone === 'good' ? ICON.check : ''}${esc(t.text)}</div>`).join('')}</div>`;
}

// --- selection panels --------------------------------------------------------

function observationAge(o: Observation, s: MissionState): string {
  if (o.source === 'archive') {
    const minutes = o.ageMinutesAtBriefing ?? 0;
    const age = minutes >= 90 ? `${Math.round(minutes / 60)} h old` : `${minutes} min old`;
    return o.stale ? `${age} · from before the storm` : age;
  }
  if (o.takenAt === null) return 'This morning, at the briefing';
  const ago = s.clock.shift - o.takenAt;
  return ago < 15 ? 'Just now' : `${clockText(ago)} ago`;
}

const SOURCE_NAME: Record<Observation['source'], string> = { archive: 'Log', field: 'Field site', drone: 'Drone', recheck: 'Recheck', result: 'Control result' };

/** Narrow screens only: fold a panel down to its header so the map behind it can be seen and used. */
export function panelToggle(min: boolean): string {
  return `<button type="button" class="tbtn panel__toggle" data-act="panel-toggle" aria-expanded="${!min}" aria-label="${min ? 'Expand panel' : 'Collapse panel to see the map'}">${min ? ICON['chevron-up'] : ICON['chevron-down']}</button>`;
}

export function zonePanel(app: App, id: ZoneId, min = false): string {
  const s = app.sim.state;
  const sim = app.sim;
  const zone = ZONES[id];
  const z = s.zones[id];
  const boundary = zone.kind === 'boundary';
  if (s.dayOff) {
    return `<aside class="panel panel--zone${min ? ' is-min' : ''}" aria-label="${esc(zone.name)}">
      <header class="panel__head"><div><h2>${esc(zone.name)}</h2>${statusChip(app, id)}</div><div class="panel__btns">${panelToggle(min)}<button type="button" class="tbtn" data-act="deselect" aria-label="Close panel">${ICON.cross}</button></div></header>
      ${min ? '' : `<div class="panel__scroll"><p class="panel__note">${boundary ? 'Out of bounds. Choose a resort line instead.' : z.status !== 'open' ? 'This terrain is not open for recreational riding.' : 'Open resort terrain.'}</p>
        ${!boundary && z.status === 'open' ? button('zone', 'Set waypoint', { data: { zone: id, action: 'waypoint' }, icon: 'flag', small: true }) : ''}</div>`}
    </aside>`;
  }
  const band = z.estimate;
  const segments = HAZARD_LABELS.map((label, i) => `<span class="seg${i >= band.min && i <= band.max ? ' seg--in' : ''} seg--${i}">${label}</span>`).join('');
  const confidence =
    band.confidence === 'uncertain'
      ? z.inspected
        ? 'Still a wide range. A hands-on look at a field site or control point would narrow it.'
        : 'Not inspected today. This range is the storm board alone, and it is wide on purpose.'
      : band.confidence === 'narrowed'
        ? 'Narrowed by what the crew has seen.'
        : 'Confident: someone has had hands in this snow since it last changed.';

  const rows = [
    ['Recent snowfall', `${z.readings.snowfallCm} cm`],
    ['Wind loading', `${loadLabel(z.readings.loadEstimate)} <small>${z.released ? 'after the release' : 'ridge-station estimate'}</small>`],
    ['Slope', `${slopeLabel(z.readings.slope)} · ${esc(zone.aspect)} aspect`],
    ['Temperature trend', trendLabel(z.readings.tempTrend)],
    ['Guests inside', boundary ? 'Unknown: out of bounds' : String(z.guestsInside)],
  ]
    .map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`)
    .join('');

  const observations = z.observations.length
    ? z.observations.map((o, i) => `<li class="obs obs--${o.source}${o.stale ? ' obs--stale' : ''}" data-key="o${z.observations.length - i}"><span class="obs__meta"><b>${SOURCE_NAME[o.source]}</b>${esc(observationAge(o, s))}</span>${esc(o.text)}</li>`).join('')
    : '<li class="obs obs--none">Nothing on file.</li>';

  const actions: string[] = [];
  const zd = { zone: id };
  // A tour has its own marked line. The patrol waypoint comes back when the Lead has to go and find someone.
  const flags = !s.tour || s.phase === 'incident';
  if (app.touch) {
    // Pinned under the header, so the route actions stay on screen whether the sheet is open or folded.
    if (flags) actions.push(button('zone', 'Set Waypoint', { data: { ...zd, action: 'waypoint' }, icon: 'flag', small: true, selected: s.waypoint?.landmarkId === id }));
    if (s.phase !== 'briefing' && !s.tour && !app.playingMoxie) actions.push(routeButton(app, false));
    actions.push(button('zone', s.mark === id ? 'Unmark' : 'Mark', { data: { ...zd, action: 'mark' }, icon: 'pin', small: true, selected: s.mark === id }));
  } else {
    actions.push(button('zone', s.mark === id ? 'Unmark zone' : 'Mark zone', { data: { ...zd, action: 'mark' }, icon: 'pin', small: true, selected: s.mark === id }));
    if (flags) actions.push(button('zone', 'Set waypoint', { data: { ...zd, action: 'waypoint' }, icon: 'flag', small: true }));
  }

  const work: string[] = [];
  // On a tour the control work is part of the plan: it happens before the group drops in, or not at all.
  const control = s.tour ? s.phase === 'briefing' || s.phase === 'muster' : s.phase !== 'briefing';
  if (s.phase === 'briefing') {
    work.push(button('zone', 'Visit the field site', { data: { ...zd, action: 'field' }, hint: `${TUNING.fieldMinutes} min · hands in the snow`, reason: sim.checkRecon('field', id) }));
    work.push(button('zone', 'Fly the drone', { data: { ...zd, action: 'drone', cam: 'drone' }, icon: 'drone', hint: `${TUNING.droneMinutes} min · surface look, ${s.drone.batteries} batter${s.drone.batteries === 1 ? 'y' : 'ies'}`, reason: sim.checkRecon('drone', id) }));
  }
  if (!boundary) {
    if (z.status === 'open') work.push(button('zone', 'Close zone', { data: { ...zd, action: 'close' }, icon: 'cross', reason: sim.checkClose(id) }));
    else work.push(button('zone', 'Reopen zone', { data: { ...zd, action: 'reopen' }, icon: 'ring', reason: sim.checkReopen(id) }));
  }
  if (!boundary && control) {
    work.push(button('zone', 'Ridge Cannon', { data: { ...zd, action: 'cannon', cam: 'cannon' }, icon: 'ridge-cannon', hint: 'preset zone, confirm to fire', reason: sim.checkCannon(id) }));
    if (s.phase !== 'briefing') work.push(button('zone', 'Send the drone', { data: { ...zd, action: 'drone', cam: 'drone' }, icon: 'drone', hint: `${s.drone.batteries} batter${s.drone.batteries === 1 ? 'y' : 'ies'} left`, reason: sim.checkDrone(id) }));
    work.push(button('zone', `Post Tomas at ${controlPointOf(id as ManagedZoneId).name}`, { data: { ...zd, action: 'tomas', cam: 'tomas' }, hint: 'he rechecks from there', reason: sim.checkSendTomas(id) }));
  }
  if (boundary && s.phase === 'incident') {
    work.push(button('zone', 'Send the drone over the debris', { data: { ...zd, action: 'drone', cam: 'drone' }, icon: 'drone', hint: 'marks surface objects only', reason: sim.checkDrone(id) }));
  }

  // The map is still the map while Moxie is played. Working a sector takes the Lead.
  if (app.playingMoxie) work.length = 0;
  const leadWork = app.playingMoxie && !boundary ? '<p class="panel__note">Closing a zone, control work and posting Tomas are the Lead\'s. Switch back to the Lead to work this sector.</p>' : '';
  const onTour = boundary && !!app.tour?.tourDef.backcountry.includes(id);
  const note = onTour
    ? '<p class="panel__note">Outside the resort. Never controlled and never swept, and the Ridge Cannon is not fired out here. The gates are the only ways in, and a gate posted closed stays closed. These readings are what can be seen from the ridge: nothing here says the gully is safe, and whether to go is the Lead\'s call.</p>'
    : boundary
    ? '<p class="panel__note">Outside the operating area. Permanently closed, never controlled, and nobody is posted here.</p>'
    : s.tour
      ? `<p class="panel__note">${ICON['ridge-cannon']}The Ridge Cannon tests the snow and nothing else. A result does not move a cliff, a rock rib or a tree well, and the zone reads <b>Needs recheck</b> until Tomas has looked at it from <b>${esc(controlPointOf(id as ManagedZoneId).name)}</b>.</p>`
      : `<p class="panel__note">${ICON['patrol-charge']}Patrol Charge and hands-on rechecks happen at <b>${esc(controlPointOf(id as ManagedZoneId).name)}</b>, the amber pole above the zone. After any control work the zone reads <b>Needs recheck</b>, never Safe.</p>`;

  return `<aside class="panel panel--zone${min ? ' is-min' : ''}" aria-label="${esc(zone.name)}">
    <header class="panel__head"><div><h2>${esc(zone.name)}</h2>${statusChip(app, id)}</div><div class="panel__btns">${panelToggle(min)}<button type="button" class="tbtn" data-act="deselect" aria-label="Close panel">${ICON.cross}</button></div></header>
    ${app.touch ? `<div class="panel__pin">${actions.join('')}</div>` : ''}
    ${min ? '' : `<div class="panel__scroll">
      <div class="estimate"><h3>Hazard estimate <small>fictional game model</small></h3><div class="band band--${band.confidence}" role="img" aria-label="Estimate ${esc(bandLabel(band))}, ${band.confidence}">${segments}</div><p><b>${esc(bandLabel(band))}</b> · ${confidence}</p></div>
      <dl class="readings">${rows}</dl>
      ${app.touch ? '' : `<div class="panel__actions">${actions.join('')}</div>`}
      ${droneLine(app)}
      <div class="panel__work">${work.join('')}</div>
      ${leadWork}
      ${note}
      <h3>Observations</h3>
      <ol class="observations">${observations}</ol>
    </div>`}
  </aside>`;
}

export function landmarkPanel(app: App, id: LandmarkId, min = false): string {
  const l = LANDMARKS[id];
  const s = app.sim.state;
  const kind: Record<string, string> = { building: 'Building', tower: 'Lift tower', treeline: 'Treeline', 'control-point': 'Control point', gate: 'Gate', pickup: 'Snowcat pickup', lz: 'Helicopter landing zone', station: 'Lift station', zone: 'Zone' };
  const here: string[] = [];
  if (id === 'timberline-cache' && s.cat.staged && s.cat.state === 'parked') here.push('The snowcat is staged here.');
  if (id === 'base-lodge' && !s.cat.staged && s.cat.state === 'parked') here.push('The snowcat is parked here.');
  if (id === 'bowl-bench' && s.cat.state === 'waiting') here.push('The snowcat is waiting here.');
  if (id === 'bench-lz') here.push(s.heli.status);
  if (id === 'ridge-cannon') here.push(s.cannonCooldown > 0 ? `Crew resetting: ${Math.ceil(s.cannonCooldown)} s` : 'Crew standing by.');
  const d = metres(dist(l.pos, app.playingMoxie ? s.moxie.pos : s.player.pos));
  const flags = !s.tour || s.phase === 'incident';
  const setWaypoint = !flags ? '' : button('landmark-waypoint', app.touch ? 'Set Waypoint' : 'Set waypoint', { data: { id }, icon: 'flag', small: app.touch, selected: s.waypoint?.landmarkId === id });
  return `<aside class="panel panel--landmark${min ? ' is-min' : ''}" aria-label="${esc(l.name)}">
    <header class="panel__head"><div><h2>${esc(l.name)}</h2><span class="chip">${kind[l.kind]}${l.memorable ? ' · landmark' : ''}</span></div><div class="panel__btns">${panelToggle(min)}<button type="button" class="tbtn" data-act="deselect" aria-label="Close panel">${ICON.cross}</button></div></header>
    ${app.touch && flags ? `<div class="panel__pin">${setWaypoint}${s.phase !== 'briefing' && !s.tour && !app.playingMoxie ? routeButton(app, false) : ''}</div>` : ''}
    ${min ? '' : `<div class="panel__scroll">
      <p>${esc(l.blurb)}</p>
      ${here.map((h) => `<p class="panel__note">${esc(h)}</p>`).join('')}
      <p class="panel__dist">${d} m from you</p>
      ${app.touch || !flags ? '' : `<div class="panel__actions">${setWaypoint}</div>`}
    </div>`}
  </aside>`;
}

/** Dimensional Map or Classic Top-Down Map. Left out where the Dimensional Map cannot be drawn: there is nothing to switch to. */
function mapModeButton(app: App): string {
  if (!app.map.available) return '';
  const dimensional = app.mapMode === 'dimensional';
  const key = app.touch ? '' : ' (P)';
  const now = dimensional ? 'Dimensional Map' : 'Classic Top-Down Map';
  const other = dimensional ? 'Classic Top-Down Map' : 'Dimensional Map';
  return `<button type="button" class="tbtn tbtn--wide tbtn--fit tbtn--mode${dimensional ? ' is-on' : ''}" data-act="map-mode" data-mode="${app.mapMode}" aria-pressed="${dimensional}" aria-label="Map view: ${now}. Switch to the ${other}${key}"${app.touch ? '' : ` title="Switch to the ${other} (P)"`}>${dimensional ? ICON.relief : ICON.flat}<span>${dimensional ? '3D' : '2D'}<b> ${dimensional ? 'Dimensional' : 'Classic'}</b></span></button>`;
}

/** The Wild Mountain's map: its own legend, one sheet (the Dimensional Map is the resort's), Fit shows this mountain. */
function wildMapTools(app: App): string {
  const hd = app.heli!.hd;
  if (hd.region === 'titan') {
    return `<div class="maptools" role="group" aria-label="Map view">
    <button type="button" class="tbtn" data-act="zoom" data-dir="1" aria-label="Zoom in">${ICON.plus}</button>
    <button type="button" class="tbtn" data-act="zoom" data-dir="-1" aria-label="Zoom out">${ICON.minus}</button>
    <button type="button" class="tbtn tbtn--wide tbtn--fit" data-act="fit" aria-label="Fit: show the whole of Titan Mountain${app.touch ? '' : ' (F)'}">${ICON.fit}<span>Fit<b> Mountain</b></span></button>
  </div>
  <div class="legend legend--wild" aria-label="Titan Mountain map legend">
    <span><i class="lg lg--line"></i>Tomas’s line</span><span><i class="lg lg--fang"></i>Extreme line</span><span><i class="lg lg--lz"></i>Helipad</span>
    <span><i class="lg lg--cliff"></i>Lethal cliff · cliff band (huck it on the steep)</span><span><i class="lg lg--drop"></i>Small drop</span><span><i class="lg lg--log"></i>Downed timber</span>
    <span>Snowcat road: its berm is a jump · creek and brush: keep out</span>
  </div>`;
  }
  const closed = LANDING_ZONE_IDS.filter((id) => hd.lzs[id] !== null);
  return `<div class="maptools" role="group" aria-label="Map view">
    <button type="button" class="tbtn" data-act="zoom" data-dir="1" aria-label="Zoom in">${ICON.plus}</button>
    <button type="button" class="tbtn" data-act="zoom" data-dir="-1" aria-label="Zoom out">${ICON.minus}</button>
    <button type="button" class="tbtn tbtn--wide tbtn--fit" data-act="fit" aria-label="Fit: show the whole Wild Mountain${app.touch ? '' : ' (F)'}">${ICON.fit}<span>Fit<b> Mountain</b></span></button>
  </div>
  <div class="legend legend--wild" aria-label="Wild Mountain map legend">
    <span><i class="lg lg--line"></i>Guided line</span><span><i class="lg lg--fang"></i>Black Fang Couloir (Extreme)</span>
    <span><i class="lg lg--lz"></i>Landing zone</span><span><i class="lg lg--lz-closed"></i>Landing zone closed by weather</span><span><i class="lg lg--next"></i>Next stop</span>
    <span><i class="lg lg--cliff"></i>Lethal cliff: no line crosses it</span><span><i class="lg lg--drop"></i>Small drop: jump it or ride round</span><span><i class="lg lg--log"></i>Downed timber</span>
    ${closed.map((id) => `<span class="legend__tip"><b>${esc(LANDING_ZONES[id].name)}</b>: ${esc(hd.lzs[id] ?? '')}</span>`).join('')}
    <span class="legend__tip">Unpatrolled backcountry: no groomers, lifts or closures ropes here. The lines are the guide's, not a promise about the snow.</span>
  </div>`;
}

export function mapTools(app: App): string {
  if (app.view !== 'ops') return '';
  if (app.heli?.hd.region === 'wild' || app.heli?.hd.region === 'titan') return wildMapTools(app);
  const touch = app.touch;
  return `<div class="maptools" role="group" aria-label="Map view">
    <button type="button" class="tbtn" data-act="zoom" data-dir="1" aria-label="Zoom in">${ICON.plus}</button>
    <button type="button" class="tbtn" data-act="zoom" data-dir="-1" aria-label="Zoom out">${ICON.minus}</button>
    <button type="button" class="tbtn tbtn--wide tbtn--fit" data-act="fit" aria-label="Fit Resort: show the whole mountain${touch ? '' : ' (F)'}"${touch ? '' : ' title="Fit Resort (F)"'}>${ICON.fit}<span>Fit<b> Resort</b></span></button>
    ${mapModeButton(app)}
  </div>
  <div class="legend" aria-label="Map legend">
    <span><i class="lg lg--groomed"></i>Groomed run</span><span><i class="lg lg--cat"></i>Cat track</span><span><i class="lg lg--traverse"></i>Patrol traverse</span><span><i class="lg lg--trail"></i>Ski trail</span><span><i class="lg lg--lift"></i>Chairlift</span>
    <span><i class="lg lg--open"></i>Open to guests</span><span><i class="lg lg--closed"></i>Closed</span><span><i class="lg lg--recheck"></i>Needs recheck</span><span><i class="lg lg--oob"></i>Out of bounds</span>
    ${LIFT_IDS.map((id) => {
      const op = app.sim.state.lifts[id];
      return `<span title="${esc(op.reason || `${op.queue.length} waiting`)}"><i class="lg lg--${liftAccepting(op) ? 'open' : 'closed'}"></i>${LIFTS[id].name} · ${liftStatusWord(op)}</span>`;
    }).join('')}
    <span class="legend__tip">Open is access, not a snowpack verdict. ${touch ? 'Tap a zone or landmark, then Set Waypoint · drag to move · pinch to zoom' : 'Click a zone or landmark · right-click sets a waypoint · drag and scroll to move'}</span>
  </div>`;
}

// --- briefing ----------------------------------------------------------------

/**
 * Every results screen ends with the way into any other scenario, so a finished run never has to go back
 * through the title or the address bar. Each card starts that scenario fresh and goes straight into it, as the
 * scenario board's own cards do.
 */
export function otherScenarios(app: App): string {
  const others = SCENARIOS.filter((x) => x.seed !== app.seed);
  return `<section class="debrief__others" aria-labelledby="debrief-others"><h2 id="debrief-others">Play another scenario</h2>
    <div class="board__seeds" role="group" aria-label="Another scenario">${others
      .map((x) => `<button type="button" class="seed" data-act="play-scenario" data-seed="${x.seed}"><b>${esc(x.label)}</b><small>${esc(x.title)}</small></button>`)
      .join('')}</div></section>`;
}

export function stormBoard(app: App): string {
  const sc = app.sim.scenario;
  // One click on a card plays that scenario: the board closes and the scenario starts, as Open the operations map
  // does for the one already dealt.
  const seedButton = (seed: string, title: string, note: string): string =>
    `<button type="button" class="seed${app.seed === seed ? ' is-on' : ''}" data-act="play-scenario" data-seed="${seed}" aria-pressed="${app.seed === seed}"><b>${title}</b><code>${seed}</code><small>${note}</small></button>`;
  const tour = app.tour !== null;
  return `<div class="overlay overlay--board" role="dialog" aria-modal="true" aria-labelledby="board-title">
    <div class="board">
      <p class="board__kicker">PowderHounds · Stormline Ridge Ski Patrol</p>
      ${
        tour
          ? tourBoardIntro(app)
          : `<h1 id="board-title" tabindex="-1">First Chair After the Storm</h1>
      <p class="board__lead">You are the patrol lead. One shift, about ten minutes: read the storm, set your terrain, then answer whatever the mountain does next. Your partner is <b>Moxie</b>, the rescue dog.</p>`
      }
      <div class="board__storm">
        <h2>${ICON.wind}${tour ? 'Conditions board' : 'Storm board'} · ${esc(sc.name)}</h2>
        <ul>${sc.stormBoard.map((line) => `<li>${esc(line)}</li>`).join('')}</ul>
      </div>
      <div class="board__seeds" role="group" aria-label="Scenario">
        ${SCENARIOS.map((x) => seedButton(x.seed, x.label, x.blurb)).join('')}
      </div>
      ${
        app.qa && app.tour?.tourDef.id === 'hourglass'
          ? `<div class="board__seeds board__seeds--qa" role="group" aria-label="Test fixtures">
        ${seedButton(HOURGLASS_FIVE_SEED, 'Fixture: five guests', 'The smallest group')}
        ${seedButton(HOURGLASS_TEN_SEED, 'Fixture: ten guests', 'The largest group')}
        ${seedButton(HOURGLASS_LOADED_SEED, 'Fixture: loaded gully', 'The day does not support it')}
        ${seedButton(HOURGLASS_CLOSED_SEED, 'Fixture: gates closed', 'Both ways in are roped')}
      </div>`
          : app.qa && tour
          ? `<div class="board__seeds board__seeds--qa" role="group" aria-label="Test fixtures">
        ${seedButton(TOUR_FIVE_SEED, 'Fixture: five guests', 'The smallest group')}
        ${seedButton(TOUR_TEN_SEED, 'Fixture: ten guests', 'The largest group')}
        ${seedButton(TOUR_LOADED_SEED, 'Fixture: loaded chutes', 'The cannon gets a result')}
      </div>`
          : app.qa
          ? `<div class="board__seeds board__seeds--qa" role="group" aria-label="Test fixtures">
        ${seedButton(ENCOUNTER_FIXTURES.one, 'Fixture: one buried', 'The usual call')}
        ${seedButton(ENCOUNTER_FIXTURES.two, 'Fixture: two buried', 'Moxie resumes once')}
        ${seedButton(ENCOUNTER_FIXTURES.three, 'Fixture: three buried', 'Moxie resumes twice')}
      </div>`
          : ''
      }
      ${
        app.controllerActive
          ? `<p class="board__controls">${padGlyph('D-pad')} Choose a scenario or read the briefing · ${padGlyph('A')} Play it · ${padGlyph('B')} Open the map</p>`
          : tour
          ? tourBoardControls(app)
          : app.touch
          ? '<p class="board__controls">Left thumb on the stick to move · the big button on the right is named for what it does · <b>Tools</b> holds every ability · <b>Map</b> to plan, set a waypoint and follow the route</p>'
          : '<p class="board__controls"><kbd>WASD</kbd>/<kbd>arrows</kbd> move · click to move · <kbd>E</kbd> interact · <kbd>1</kbd>–<kbd>8</kbd> abilities · <kbd>M</kbd> map · <kbd>G</kbd> follow route to waypoint · <kbd>Space</kbd> pause</p>'
      }
      ${button('close-overlay', 'Open the operations map', { primary: true, icon: 'map' })}
      <p class="board__fiction">PowderHounds is a game. Its snowpack model, tools and procedures are invented for play. It is not avalanche forecasting, training or safety guidance.</p>
    </div>
  </div>`;
}

export function briefingPanel(app: App, min = false): string {
  const s = app.sim.state;
  const sim = app.sim;
  const left = s.briefing.budgetTotal - s.briefing.budgetUsed;
  const decision = s.briefing.catDecision;
  const step = (n: number, done: boolean, title: string, body: string): string => `<li class="step${done ? ' done' : ''}"><span class="step__n">${done ? ICON.check : n}</span><div><h3>${title}</h3>${body}</div></li>`;
  const next =
    s.mark === null || s.waypoint === null
      ? 'Next: mark a zone and set a waypoint'
      : decision === null
        ? 'Next: decide where the snowcat waits'
        : 'Ready: head out for first chair';
  return `<aside class="panel panel--briefing${min ? ' is-min' : ''}" aria-label="Briefing">
    <header class="panel__head"><div><h2>Briefing · Patrol Hut</h2><span class="chip">${min ? next : esc(app.sim.scenario.name)}</span></div><div class="panel__btns">${panelToggle(min)}</div></header>
    ${min ? '' : `<div class="panel__scroll">
      <div class="budget"><div class="budget__top"><span>Recon time before first chair</span><b>${left} of ${s.briefing.budgetTotal} min left</b></div>${bar(left / s.briefing.budgetTotal, 'bar--amber', 'Recon time left')}</div>
      ${droneLine(app)}
      <ol class="steps">
        ${step(1, s.mark !== null && s.waypoint !== null, 'Mark a zone and set a waypoint', `<p>${app.controllerActive ? 'Aim at a zone and press <b>A</b>, then <b>X</b> to browse its panel. Choose <b>Mark</b> and <b>Set Waypoint</b>.' : app.touch ? 'Tap a zone on the map, then <b>Mark</b> and <b>Set Waypoint</b>. Fold this sheet with the arrow to see more of the mountain.' : 'Click a zone on the map.'} Both marks show in the field view too: it is the same mountain.</p>`)}
        ${step(2, s.facts.recon.length > 0, 'Look before you decide <small>optional</small>', `<p>Uninspected zones show a wide range, not a score. A <b>field site visit</b> (${TUNING.fieldMinutes} min) narrows it most. The <b>drone</b> (${TUNING.droneMinutes} min) is a quicker surface look and cannot fly in strong ridge wind. Both are in the zone panel.</p>`)}
        ${step(
          3,
          decision !== null,
          'Where does the snowcat wait?',
          `<p>Ines can drive the snowcat up to <b>Timberline Cache</b> before first chair. Staging takes <b>${TUNING.stageMinutes} min</b> of recon time, the same as a field site visit. Staged, it starts the day just above Spruce Line, a short drive from the upper mountain. Left at <b>Base Lodge</b>, it has to climb all of Cache Road when you call it, or you take the slower groomed route down by sled.</p>
          <div class="choice" role="group" aria-label="Snowcat staging">
            ${button('stage', 'Stage at Timberline Cache', { data: { staged: '1', cam: 'ines' }, hint: `costs ${TUNING.stageMinutes} min of recon time`, selected: decision === 'staged', reason: sim.checkSnowcatDecision(true), icon: 'snowcat' })}
            ${button('stage', 'Leave at Base Lodge', { data: { staged: '0', cam: 'ines' }, hint: 'keeps the time for observations', selected: decision === 'base', reason: sim.checkSnowcatDecision(false), icon: 'snowcat' })}
          </div>`,
        )}
        ${step(4, MANAGED_ZONE_IDS.some((id) => s.zones[id].status !== 'open'), 'Close terrain <small>optional now</small>', '<p>You can close zones from here or once you are on the hill. Guests stay out of closed zones.</p>')}
      </ol>
      ${button('head-out', 'Head out for first chair', { primary: true, reason: sim.checkHeadOut() })}
      <p class="panel__note">${app.touch ? 'Tap <b>Field</b>, top right,' : `Press ${keyHint('M')}`} to look at the hut in the field view. Your marks will be there.</p>
    </div>`}
  </aside>`;
}

// --- overlays ----------------------------------------------------------------

const CONTROLS: [string, string][] = [
  ['W A S D / arrows', 'Move. Snowmobile and snowcat travel is limited to authorized patrol routes'],
  ['Snowmobile: W / S / A D', 'Throttle / brake (reverse from rest) / steer. Let go to coast. Stop before dismounting'],
  ['Snowmobile: Z / hold X + A D', 'Rock in low traction / pivot at a crawl. Dig out a buried track or call Tomas from the radio prompt'],
  ['Snowcat: W / S / A D', "From the driver's seat or the view outside: throttle / brake (reverse from rest) / steer. C changes between the two and J looks behind. Seen from above, the keys point the way on the map"],
  ['Click', 'Field: move there. Map: select a zone or landmark'],
  ['Right-click / Shift-click', 'Set a waypoint'],
  ['G', 'Follow the route to the waypoint'],
  ['E', 'Interact: mount, dismount at a stop, right or push the snowmobile, inspect, dig (hold), stabilise, load or deliver'],
  ['Riding: hold Z / tap X', 'Pole push on skis, one-foot kick on a board, at low speed / jump (pop) once you have approach speed'],
  ['1 – 8', 'Abilities, left to right'],
  ['Hover / click a crew card', 'Patrol Camera: preview that photo, or pin it. Illustrative stills, not a live feed'],
  ['M', 'Operations map / field view'],
  ['Scroll / drag', 'Map: zoom and pan. Opening or closing a panel leaves the view where you put it'],
  ['F', 'Map: Fit Resort, the whole mountain back in view'],
  ['P', 'Map: Dimensional Map, the mountain in relief, or the Classic Top-Down Map. The same places and routes in both'],
  ['Space', 'Pause'],
  ['Esc', 'Cancel targeting or close a panel'],
];

const TOUCH_CONTROLS: [string, string][] = [
  ['Stick, lower left', 'Field view: move. On a snowmobile the stick guides the sled; release it to coast. Use the action button to recover or dismount at a stop'],
  ['Snowcat', "From the driver's seat or the view outside the stick is the machine's own controls: up to drive, down to brake and back up, sideways to steer. Camera changes between the two"],
  ['Tap the snow', 'Field: go there'],
  ['Action button, lower right', 'Named for what it does: Mount, Inspect, Investigate, Excavate (hold), Stabilise, Load Patient, Hand Off, Unload'],
  ['Search · Recall · Probe', 'Beside the action button during a search. Search, then tap the snow to send Moxie. Cancel backs out'],
  ['Tools', 'Every ability, and what each locked one is waiting for. Info, then a tool, shows its photo without using it'],
  ['Camera card, beside the crew', 'Patrol Camera: open the photo, tap it for the next subject, tap the caption to pin. Illustrative stills, not a live feed'],
  ['Map / Field', 'The operations map and the field view of the same mountain. The stick is in the field view; the map is dragged'],
  ['Map: drag and pinch', 'One finger moves the map, two fingers zoom. The + and − buttons and Fit Resort do the same'],
  ['Map: tap', 'Select a zone or landmark, then Set Waypoint'],
  ['Map: 3D / 2D', 'Beside Fit Resort. The Dimensional Map shows the mountain in relief; the Classic Top-Down Map is the flat sheet. The same places and routes in both'],
  ['Follow Route', 'Travel to the waypoint. Stop, or the stick, takes over'],
  ['Pause', 'Pause, settings and this list'],
];

/** What a guided tour adds, listed ahead of the patrol controls it shares. */
/** Riding on skis or a board: the same rows on a tour and in the playground. */
const RIDE_KEYS: [string, string][] = [
  ['W A S D / arrows', 'Steer. You ride on momentum: point down the hill to pick up speed, across it to check it. Let go and you glide to a stop'],
  ['B', 'Brake: hold to throw the skis or the board sideways and stop'],
  ['Shift', 'Tuck: hold to crouch low. Less drag, so more speed wherever the hill is pulling; it never pushes. Held with no direction, you run straight on'],
  ['V', 'Walk / Hike: step out and carry your skis or board. Uphill the hill takes your speed until you stop; this is the way on up, slowly, and the way back to a marker you rode past. V again clips you back in. You have to be stopped'],
  ['N', 'Change between skis and a snowboard. You have to be stopped'],
  ['U', 'Riding HUD: let the panels step back while you ride, or keep the whole HUD up. Resting the pointer on a panel brings it back'],
];

const RIDE_TOUCH: [string, string][] = [
  ['Stick, lower left', 'Steer. A light push is a gentle turn. Let go and you glide to a stop'],
  ['Brake', 'Hold to stop'],
  ['Tuck', 'Beside the brake while you are going. Hold to crouch low: less drag, so more speed wherever the hill is pulling. It never pushes. Let go of the stick while holding it and you run straight on'],
  ['Hike · Clip In', 'Beside the brake once you have stopped. Hike carries your skis or board and walks you uphill, slowly. Clip In puts you back on the snow'],
  ['? and the eye', 'On the ride readout. ? shows the riding controls again. The eye keeps every panel up, or lets them step back while you ride'],
];

const PLAYGROUND_KEYS: [string, string][] = [
  ['1 – 8', 'Be set down at a station: groomed run, linked turns, stopping area, fresh powder, deep powder, wind-pack, trees, rocks'],
  ['R', 'Back to the top of this station'],
  ['Click', 'Ride to that spot'],
  ['M', 'Operations map / field view'],
  ['Space', 'Pause'],
];

const TOUR_KEYS: [string, string][] = [
  ['R', 'Hold / Regroup: the group gathers at the next regroup point, and anyone wandering is called back'],
  ['T', 'Follow Me: the group rides on behind you'],
  ['G', 'Ride the marked line to the next regroup point. Any move key takes over'],
  ['Map: marker tools', 'Pick Waypoint, Regroup, Cliff, Rock or No entry, then click the map. Click a marker to move, switch or remove it'],
];

const TOUR_TOUCH: [string, string][] = [
  ['Hold · Follow', 'Beside the action button. Hold gathers the group at the next regroup point and calls back anyone wandering. Follow brings them on behind you'],
  ['Ride', 'Rides the marked line to the next regroup point. The stick takes over'],
  ['Map: marker tools', 'Tap Waypoint, Regroup, Cliff, Rock or No entry, then tap the map. Tap a marker to move, switch or remove it. Nothing is dragged'],
];

/** The third command, on a tour that has one. */
const PACE_KEY: [string, string] = ['Y', 'Slow the Pace: you ease off, the back of the group closes up, and a rider who has stopped above something steep gets moving again'];
const PACE_TOUCH: [string, string] = ['Slow', 'Beside Hold and Follow. Eases the pace so the back of the group closes up and a rider who has stopped gets moving again. Follow picks the pace back up'];

const CONTROLLER_KEYS: [string, string][] = [
  ['Left stick / L3', 'Steer gently or carve hard; click to Walk / Hike or clip back in. Move in any direction when on foot'],
  ['Right stick', 'Turn and tip the follow camera round the Lead. It stays where you leave it, and goes back behind them by itself once you are moving. It never changes which way the left stick steers'],
  ['R3 (click)', 'Next camera: Third-Person Follow, Elevated Guided View, Tactical Top-Down, First-Person. With the view turned, the first click puts it back behind the Lead. Moxie’s camera is RB: behind her, from above, her own eyes'],
  ['R3 (hold)', 'Look behind for as long as it is held. From either view above, brings the camera down to Third-Person Follow'],
  ['B, then Goggles', 'Goggles down, up or Auto on the go, from the field HUD. Up, the wind and snow get in your eyes'],
  ['LT / RT', 'Brake progressively / tuck: less drag where the hill is pulling, never a push of its own (the ride readout says TUCK — Reduced Drag). Zoom out / in on the Operations Map'],
  ['A / B', 'Interact (hold to dig), use a tool or confirm. With no interaction in reach, hold A to pole push (skis) or kick (board) at low speed, or tap A to jump at riding speed. The prompt bar names which before you press. B cancels or browses the field HUD'],
  ['X / Y', 'Field: Hold / Regroup; Follow Me. Map: browse HUD controls; set waypoint'],
  ['D-pad', 'Menus: move focus. Map: snap to features. Field: up for group and Moxie, down for Slow the Pace, left/right to inspect guests. Hold left to change places with Moxie'],
  ['LB / RB', 'Cycle equipment in the field; on First Tracks, RB jumps (pops) while riding. Cycle map tools during planning'],
  ['View / Menu', 'Operations Map or field / Pause and Settings'],
  ['Snowmobile: LS · RT · LT · A', 'Steer · throttle · brake or reverse from rest · mount or dismount at a stop'],
  ['Snowmobile: B · hold X + LS', 'Rock in low traction · pivot at a crawl. Use A for the recovery shovel or D-pad Up → Call Tomas'],
  ['Snowcat: LS · RT · LT · RS · R3 · A', "Steer · throttle · brake or reverse from rest · glance round from the driver's seat · change between the seat and the view outside · interact"],
];

export function helpOverlay(app: App): string {
  const table = (rows: [string, string][]): string => `<dl class="keys">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
  const tour = !!app.sim.state.tour;
  const pace = !!app.tour?.tourDef.pace;
  const tourKeys = pace ? [...TOUR_KEYS.slice(0, 2), PACE_KEY, ...TOUR_KEYS.slice(2)] : TOUR_KEYS;
  const tourTaps = pace ? [TOUR_TOUCH[0], PACE_TOUCH, ...TOUR_TOUCH.slice(1)] : TOUR_TOUCH;
  const playground = app.playground !== null;
  const keys: [string, string][] = [
    ...(playground ? [...RIDE_KEYS, ...PLAYGROUND_KEYS] : tour ? [...RIDE_KEYS, ...tourKeys, ...CONTROLS.filter(([k]) => k !== 'G' && k !== 'W A S D / arrows')] : CONTROLS),
    ['C', 'Next camera: Third-Person Follow, Elevated Guided View, Tactical Top-Down, First-Person. K goes straight to Third-Person Follow and back. Moxie’s camera is V: behind her, from above, her own eyes'],
    ['O', 'Goggles on the go: Down, Up, Auto. Up, the wind and snow get in your eyes, worse the faster you go'],
    ['J', 'Look behind in Third-Person Follow: tap for a glance, hold to keep looking. It never changes which way the keys steer'],
  ];
  const taps = playground
    ? [...RIDE_TOUCH, ['Skis / Board', 'Beside the brake. Changes what you ride. You have to be stopped'] as [string, string], ['Stations', 'Open the sheet and tap a station to be set down there'] as [string, string]]
    : tour
      ? [...RIDE_TOUCH, ...tourTaps, ...TOUCH_CONTROLS.filter(([k]) => k !== 'Follow Route' && k !== 'Stick, lower left')]
      : TOUCH_CONTROLS;
  // A touchscreen gets the touch controls first; the keyboard list follows only where there is a keyboard to use.
  const controls = app.controllerActive ? table(CONTROLLER_KEYS) : app.touch
    ? `${table([...taps, ['Camera', 'Above the prompt line, out on the snow. Tap to step through Third-Person Follow, Elevated Guided View, Tactical Top-Down and First-Person. Look behind is beside it in Third-Person Follow. Goggles, beside them, puts yours down, up or on Auto']])}${app.hybrid ? `<h3>Keyboard and mouse</h3>${table(keys)}` : ''}`
    : table(keys);
  const text = (id: AbilityId): string => tourAbilityText(app, id) ?? ABILITY_INFO[id].text;
  if (playground) {
    return `<div class="overlay" role="dialog" aria-modal="true" aria-labelledby="help-title"><div class="sheet">
    <h2 id="help-title">Riding Playground</h2>
    ${controls}
    <p class="sheet__note">Skis make quick, linked turns and hold a tight line between trees. A snowboard rolls slowly from edge to edge, carves a wider arc with a deeper lean, and floats in deep powder. Every number is a game number and can be changed under Tuning.</p>
    ${button('close-overlay', 'Back to the snow', { primary: true })}
  </div></div>`;
  }
  return `<div class="overlay" role="dialog" aria-modal="true" aria-labelledby="help-title"><div class="sheet">
    <h2 id="help-title">Controls</h2>
    ${app.playingMoxie ? `${moxieHelp(app)}<h3>Playing as the Lead</h3>${controls}` : `${controls}${moxieHelp(app)}`}
    <h3>Your tools</h3>
    <dl class="tools">
      ${tour ? '' : '<div><dt>Snowmobile</dt><dd>Fast patrol travel on connected routes. Moxie can board while stopped. Dense debris stops the sled, and it cannot carry a patient.</dd></div>'}
      ${ABILITY_ORDER.filter((id) => id !== 'moxie-recall').map((id) => `<div><dt>${ABILITY_INFO[id].name}</dt><dd>${text(id)}</dd></div>`).join('')}
    </dl>
    ${button('close-overlay', tour ? 'Back to the tour' : 'Back to the shift', { primary: true })}
    <p class="sheet__note">Want to just ride? The <b>Riding Playground</b> is a practice slope on this mountain: groomed runs, powder, trees and rocks, on skis or a snowboard, with no shift to run.</p>
    ${button('restart', 'Open the Riding Playground', { small: true, icon: 'ski', data: { seed: PLAYGROUND_SEED } })}
  </div></div>`;
}

export function settingsOverlay(app: App): string {
  const st = app.settings;
  const toggle = (key: string, on: boolean, label: string, note: string): string =>
    `<button type="button" class="toggle${on ? ' is-on' : ''}" role="switch" aria-checked="${on}" data-act="set" data-key="${key}" data-value="${on ? '0' : '1'}"><span class="toggle__knob"></span><span><b>${label}</b><small>${note}</small></span></button>`;
  return `<div class="overlay" role="dialog" aria-modal="true" aria-labelledby="settings-title"><div class="sheet sheet--narrow">
    <h2 id="settings-title">Settings</h2>
    ${leadLookPicker(app)}
    ${gearPicker(app)}
    ${gogglesPicker(app)}
    ${lensPicker(app)}
    ${toggle('sound', st.sound, 'Sound', 'Every sound cue also has a visible cue')}
    ${toggle('reducedMotion', st.reducedMotion, 'Reduced motion', 'Instant view changes, less snow, no shake')}
    ${toggle('shake', st.shake === 'subtle', 'Camera shake', st.shake === 'subtle' ? 'Subtle' : 'Off')}
    ${leadCameraPicker(app)}
    ${toggle('rideHud', st.rideHud, 'Riding HUD', st.rideHud ? 'Panels step back while you ride. Hover, focus or U brings them up' : 'Off: every panel stays up while you ride')}
    ${toggle('sledPreset', st.sledPreset === 'sim-lite', 'Snowmobile handling', st.sledPreset === 'sim-lite' ? 'Simulation Lite: more drift and powder resistance' : 'Arcade (recommended): more stability and grip')}
    ${button('sled-vibration', `Snowmobile vibration: ${st.sledVibration >= .75 ? 'Full' : st.sledVibration > 0 ? 'Half' : 'Off'}`, { hint: 'Relative to your controller riding vibration setting' })}
    ${
      app.map.available
        ? toggle('mapMode', app.mapMode === 'dimensional', 'Dimensional map', app.mapMode === 'dimensional' ? 'The operations map shows the mountain in relief. Off for the classic top-down map' : 'Off: the classic top-down map. Does not change the field camera') +
          toggle('terrain', st.terrain === 'high', 'Terrain detail', st.terrain === 'high' ? 'High: the full mountain mesh and every tree' : 'Low: a lighter mesh and forest, for a slower machine')
        : '<p class="sheet__note">Dimensional map: not available. This browser is not providing WebGL 2, so the classic top-down map is in use.</p>'
    }
    ${gamepadSettingsPanel(app, app.vibrationStatus)}
    ${button('close-overlay', 'Done', { primary: true })}
  </div></div>`;
}

/**
 * Lead Appearance, in Settings: the same choice as the title screen's cards, saved the moment it is made and drawn
 * from the next frame on, mid-shift included. Only how the Lead looks: nothing in the shift reads it.
 */
function leadLookPicker(app: App): string {
  const now = app.settings.leadLook;
  const options = LEAD_APPEARANCES.map((look) => button('lead-look', look === 'female' ? 'Female' : 'Male', {
    small: true,
    selected: look === now,
    data: { look },
    hint: LEAD_APPEARANCE_NAME[look],
  })).join('');
  return `<div class="camera-pick" role="group" aria-labelledby="lead-look-title" data-key="lead-look">
    <b id="lead-look-title">Lead Appearance</b>
    <small>How your Lead looks. The same gear, moves and rules either way</small>
    <div class="camera-pick__row">${options}</div>
  </div>`;
}

/** Skis or a snowboard, in Settings: the same as the title screen's Ride row. */
function gearPicker(app: App): string {
  const now = app.settings.gear;
  const options = (['ski', 'board'] as const).map((kind) => button('ride-gear', kind === 'ski' ? 'Skis' : 'Snowboard', {
    small: true,
    selected: kind === now,
    data: { kind },
    hint: kind === 'ski' ? 'Quick turns, tight lines' : 'Wider arcs, deeper lean',
  })).join('');
  return `<div class="camera-pick" role="group" aria-labelledby="ride-title" data-key="ride-gear">
    <b id="ride-title">Ride</b>
    <small>What your Lead rides on every run</small>
    <div class="camera-pick__row">${options}</div>
  </div>`;
}

/** The patrol's goggles, in Settings: down on the move and up otherwise, or always one or the other. */
function gogglesPicker(app: App): string {
  const now = app.settings.goggles;
  const options = GOGGLES_MODES.map((mode) => button('goggles', GOGGLES_NAME[mode], {
    small: true,
    selected: mode === now,
    data: { mode },
    hint: GOGGLES_NOTE[mode],
  })).join('');
  return `<div class="camera-pick" role="group" aria-labelledby="goggles-title" data-key="goggles">
    <b id="goggles-title">Goggles</b>
    <small>The Leads' and Tomas's goggles: down over the eyes or up on the helmet</small>
    <div class="camera-pick__row">${options}</div>
  </div>`;
}

/** The tint of the patrol's goggle lenses, in Settings: a mirror, smoke, photochromic or ice blue. */
function lensPicker(app: App): string {
  const now = app.settings.lens;
  const options = LENS_TINTS.map((tint) => button('lens', LENS_NAME[tint], {
    small: true,
    selected: tint === now,
    data: { tint },
    hint: LENS_NOTE[tint],
  })).join('');
  return `<div class="camera-pick" role="group" aria-labelledby="lens-title" data-key="lens">
    <b id="lens-title">Lens</b>
    <small>The tint of their goggle lenses</small>
    <div class="camera-pick__row">${options}</div>
  </div>`;
}

/** The Lead's three cameras, in Settings: one is always on, and the one that cannot be drawn here says so. */
function leadCameraPicker(app: App): string {
  const now = app.leadCamera;
  const options = LEAD_CAMERAS.map((mode) => button('lead-camera', LEAD_CAMERA_NAME[mode], {
    small: true,
    selected: mode === now,
    data: { mode },
    hint: mode === 'elevated' && app.settings.reducedMotion ? 'From above, fixed on you with reduced motion' : LEAD_CAMERA_NOTE[mode],
    reason: mode === 'follow' && !app.dogFollowAvailable ? 'Needs WebGL 2' : null,
  })).join('');
  return `<div class="camera-pick" role="group" aria-labelledby="camera-pick-title" data-key="camera-pick">
    <b id="camera-pick-title">Camera</b>
    <small>${app.touch ? 'Also on the Camera button, out on the snow' : `Also on ${app.controllerActive ? 'a click of the right stick' : 'C'}, out on the snow`}</small>
    <div class="camera-pick__row">${options}</div>
  </div>`;
}

/** The Lead's cameras in a word or two, for the face of the Camera button on a touchscreen. */
const LEAD_CAMERA_SHORT: Record<LeadCameraMode, string> = { follow: 'Behind', elevated: 'Above', tactical: '2-D map', first: 'First person' };

/** Moxie's three cameras in a word or two, in the order a press goes round them, as the briefing names them. */
export const DOG_CAMERA_SHORT = { follow: 'Behind her', tactical: 'From above', eyes: 'Her eyes' } as const;

/** Which of Moxie's three cameras is on screen. */
export function dogCameraNow(app: App): keyof typeof DOG_CAMERA_SHORT {
  const c = app.sim.state.control.camera;
  return c === 'tactical' ? 'tactical' : app.settings.moxieEyes ? 'eyes' : 'follow';
}

/**
 * The Camera button on a touchscreen: the same button in the same place whoever is played, with the view on screen
 * written on it, so a thumb can find it and a glance says what a press has done. Each press is the next view round.
 */
function cameraButton(now: string, next: string | null): string {
  return `<button type="button" class="btn btn--small btn--camera" data-act="lead-camera-next" data-key="camera-next" aria-label="Camera: ${esc(now)}. ${next ? `Tap for ${esc(next)}` : 'Tap for the next view'}">${ICON.camera}<span class="btn__label">Camera<small class="btn__now">${esc(now)}</small></span></button>`;
}

/**
 * Over the field view: who is out of the picture, why the follow camera is not the one on screen when it is the one
 * picked, and on a touchscreen the camera controls that a keyboard and a controller have keys for. Played as Moxie,
 * a touchscreen gets her Camera button in the same place: behind her, from above, her eyes.
 */
export function leadCameraStrip(app: App): string {
  if (app.view !== 'field' || app.modal) return '';
  const s = app.sim.state;
  if (s.phase === 'briefing' || s.phase === 'debrief') return '';
  if (app.playingMoxie) {
    if (!app.touch) return '';
    const order = app.dogFollowAvailable ? (['follow', 'tactical', 'eyes'] as const) : (['tactical'] as const);
    const now = dogCameraNow(app);
    const next = order.length > 1 ? DOG_CAMERA_SHORT[order[(order.indexOf(now as never) + 1) % order.length]] : null;
    return `<div class="lead-camera-strip lead-camera-strip--moxie" data-key="lead-camera-strip">${cameraButton(DOG_CAMERA_SHORT[now], next)}</div>`;
  }
  const follow = app.leadFollowActive;
  // At the snowcat's sticks the same two buttons work the machine's own cameras: the seat and the view from outside.
  const driving = app.drivingCat;
  const cat = app.catCamera;
  // Aboard the helicopter the same button goes round the flight's own cameras.
  const aboard = !!app.heli?.hd.leadAboard;
  const short = aboard ? 'Flight' : driving && cat !== 'above' ? SNOWCAT_CAMERA_NAME[cat] : LEAD_CAMERA_SHORT[app.leadCamera];
  const next = driving || aboard ? null : LEAD_CAMERA_SHORT[nextLeadCamera(app.leadCamera, app.dogFollowAvailable)];
  const parts = [
    follow && !driving && app.leadAwareness ? `<span aria-label="Off-screen group">${esc(app.leadAwareness)}</span>` : '',
    app.leadFollowHold ? `<span role="status" data-key="lead-camera-hold">${esc(app.leadFollowHold)}</span>` : '',
    app.touch ? cameraButton(short, next === short ? null : next) : '',
    app.touch && (follow || app.catViewShown === 'cab') ? button('lead-rear', 'Look behind', { small: true }) : '',
    // Goggles up or down, or Auto, on the go: O on a keyboard, this on a touchscreen or from a controller's HUD.
    app.touch || app.controllerActive ? button('goggles-flip', 'Goggles', { small: true, hint: GOGGLES_NAME[app.settings.goggles] }) : '',
  ].filter(Boolean);
  return parts.length ? `<div class="lead-camera-strip" data-key="lead-camera-strip">${parts.join('')}</div>` : '';
}

export function pauseOverlay(app: App): string {
  const s = app.sim.state;
  return `<div class="overlay overlay--pause" role="dialog" aria-modal="true" aria-labelledby="pause-title"><div class="sheet sheet--narrow">
    <h2 id="pause-title">${ICON.pause}Paused</h2>
    <p>${app.dayOff ? 'The resort, weather and your run are paused.' : app.playground ? 'The playground is stopped where you left it.' : `The shift clock, the weather, Moxie, the snowcat and every cooldown are stopped.${s.clock.incident !== null ? ` Incident clock holds at <b>${clockText(s.clock.incident)}</b>.` : ''}`}</p>
    ${button('pause', 'Resume', { primary: true, icon: 'play', hint: app.controllerActive ? 'A or Menu' : app.touch ? undefined : 'Space' })}
    <div class="sheet__row">${button('help', 'Controls', { small: true, icon: 'help' })}${button('settings', 'Settings', { small: true, icon: 'gear' })}${app.playground || app.dayOff ? button('restart', 'Scenario board', { small: true, data: { seed: DEFAULT_SEED } }) : button('restart', 'Restart shift', { small: true, data: { seed: app.seed } })}</div>
    ${bonusCancelButton(app)}
  </div></div>`;
}

export function dialogOverlay(app: App): string {
  const d = app.dialog;
  if (!d) return '';
  return `<div class="overlay overlay--dialog" role="alertdialog" aria-modal="true" aria-labelledby="dialog-title"><div class="sheet sheet--narrow">
    <h2 id="dialog-title">${esc(d.title)}</h2><p>${esc(d.body)}</p>
    <div class="sheet__row">${button('dialog-ok', d.confirm, { primary: true })}${button('dialog-cancel', d.dismiss ?? 'Cancel')}</div>
  </div></div>`;
}

export function hintCard(app: App): string {
  if (app.touch) {
    if (app.sim.state.player.ride) {
      return `<div class="hint hint--touch" role="note"><b>Riding</b><span>Left thumb on the stick to steer: point down the hill for speed, across it to slow. Let go to glide to a stop, or hold <em>Brake</em>. Going, hold <em>Tuck</em> to crouch low and go faster.</span><button type="button" class="btn btn--small" data-act="hint-ok"><span class="btn__label">Got it</span></button></div>`;
    }
    const words = app.touchPedals
      ? 'Left thumb on the bar steers: left and right. The gas holds itself and the sled leans into the bends. <em>Brake</em> slows it. Tap <em>Auto</em> off to work the Gas yourself.'
      : 'Left thumb on the stick to move. The big button is named for what it does. <em>Tools</em> has every ability, <em>Map</em> has the route.';
    return `<div class="hint hint--touch" role="note"><b>Touch controls</b><span>${words}</span><button type="button" class="btn btn--small" data-act="hint-ok"><span class="btn__label">Got it</span></button></div>`;
  }
  if (app.sim.state.player.ride) {
    return `<div class="hint" role="note"><b>Riding</b><span><kbd>WASD</kbd> steer · <kbd>B</kbd> brake · let go to glide to a stop · <kbd>M</kbd> map · <kbd>Space</kbd> pause · <kbd>H</kbd> every control</span><button type="button" class="link" data-act="hint-ok">Got it</button></div>`;
  }
  return `<div class="hint" role="note"><b>Controls</b><span><kbd>WASD</kbd> move · <kbd>E</kbd> interact · <kbd>1</kbd>–<kbd>8</kbd> abilities · <kbd>M</kbd> map · <kbd>G</kbd> follow route · <kbd>Space</kbd> pause</span><button type="button" class="link" data-act="hint-ok">Got it</button></div>`;
}

export function debriefOverlay(app: App): string {
  const d = app.sim.state.debrief;
  if (!d) return '';
  const tour = app.tour !== null;
  const other = app.seed === DEFAULT_SEED ? ALTERNATE_SEED : DEFAULT_SEED;
  const otherName = other === DEFAULT_SEED ? 'the default shift' : 'the alternate shift';
  const otherTour = app.tour?.tourDef.id === 'hourglass' ? { seed: TOUR_SEED, title: 'Kestrel to the Cache' } : { seed: HOURGLASS_SEED, title: 'The Hourglass Traverse' };
  const cards = d.scores
    .map(
      (c) => `<section class="score"><header><h3>${esc(c.label)}</h3><b>${Math.round(c.score)}</b></header><span class="bar bar--amber" role="img" aria-label="${esc(c.label)} ${Math.round(c.score)} of 100"><i style="width:${Math.round(c.score)}%"></i></span>
      <ul>${c.lines.map((l) => `<li><span>${esc(l.text)}</span><em>${Math.round(l.points)}/${l.max}</em></li>`).join('')}</ul></section>`,
    )
    .join('');
  const tagIcon = (tag: string): string => (tag === 'staging' || tag === 'evac' ? ICON.snowcat : tag === 'search' ? ICON['moxie-search'] : tag === 'weather' ? ICON.wind : tag === 'mitigation' ? ICON['patrol-charge'] : tag === 'recon' ? ICON.drone : tag === 'dispatch' || tag === 'release' ? ICON.radio : ICON.flag);
  return `<div class="overlay overlay--debrief" role="dialog" aria-modal="true" aria-labelledby="debrief-title"><div class="debrief">
    <header class="debrief__head">
      <div><p class="board__kicker">Debrief · seed <code>${esc(d.seed)}</code></p><h1 id="debrief-title">${esc(d.headline)}</h1></div>
      <div class="debrief__total"><b>${Math.round(d.total)}</b><span>${esc(d.rank)}</span></div>
    </header>
    ${bonusDebriefSection(app)}
    <div class="debrief__again debrief__again--three">
      ${button('restart', 'Play Again', { primary: true, data: { seed: app.seed }, hint: `same seed: ${app.seed}` })}
      ${tour ? button('restart', `Try ${otherTour.title}`, { data: { seed: otherTour.seed }, hint: otherTour.seed }) : ''}
      ${button('restart', `Try ${otherName}`, { data: { seed: other }, hint: other })}
      ${tour ? '' : button('restart', 'Try the guided tour', { data: { seed: TOUR_SEED }, hint: TOUR_SEED })}
    </div>
    ${otherScenarios(app)}
    ${tourDebriefSection(app)}
    <section class="debrief__try"><h2>Try this next time</h2><h3>${esc(d.suggestion.title)}</h3><p>${esc(d.suggestion.text)}</p></section>
    <section><h2>What your morning decisions changed</h2><ul class="links">${d.connections.map((c) => `<li><span class="links__cause">${esc(c.cause)}</span><span class="links__arrow" aria-hidden="true">→</span><span class="links__effect">${esc(c.effect)}</span></li>`).join('')}</ul></section>
    <section><h2>Scores</h2><div class="scores">${cards}</div></section>
    <section><h2>${tour ? 'Tour timeline' : 'Shift timeline'}</h2><ol class="timeline">${d.timeline.map((t) => `<li class="tl tl--${t.tag}"><span class="tl__t">${t.at < 0 ? (tour ? 'Plan' : 'Briefing') : clockText(t.at)}</span>${tagIcon(t.tag)}<span>${esc(t.text)}</span></li>`).join('')}</ol></section>
    <section><h2>Numbers</h2><dl class="stats">${d.stats.map((st) => `<div><dt>${esc(st.label)}</dt><dd>${esc(st.value)}</dd></div>`).join('')}</dl></section>
    <p class="board__fiction">PowderHounds is a game. Its snowpack model, tools and procedures are invented for play. It is not avalanche forecasting, training or safety guidance.</p>
  </div></div>`;
}

// --- screen-edge markers -----------------------------------------------------

export function edgeMarkers(app: App, width: number, height: number): string {
  const s = app.sim.state;
  if (app.modal) return '';
  const targets: { key: string; label: string; pos: { x: number; y: number }; cls: string }[] = [];
  // During a bonus-run lift transfer the one marker is where the group walks next, which is not always the station
  // the simulation's waypoint names: a lift that shuts sends them back the way they came.
  const transit = bonusTransit(app);
  const to = transit ? app.bonusWaypoint() : null;
  if (to) targets.push({ key: 'wp', label: to.name, pos: to.pos, cls: 'wp' });
  else if (s.waypoint && !transit && s.player.mode !== 'snowcat') targets.push({ key: 'wp', label: s.waypoint.label, pos: s.waypoint.pos, cls: 'wp' });
  const t = s.tour;
  if (t && s.phase === 'tour') {
    const next = transit ? null : t.route.find((p) => !p.reached);
    const hold = t.order === 'hold' ? t.hold : null;
    if (hold && dist(hold.pos, s.player.pos) > 160) targets.push({ key: 'grp', label: 'Your group', pos: hold.pos, cls: 'cat' });
    else if (next) targets.push({ key: 'nxt', label: t.nav?.uphill && t.nav.distance > 60 ? `${next.name} · uphill` : next.name, pos: next.pos, cls: 'wp' });
    // A marker left above, with a place further down the line that can be ridden to instead.
    if (!hold && t.nav?.uphill && t.nav.rejoin) targets.push({ key: 'rjn', label: `Rejoin at ${t.nav.rejoin.name}`, pos: t.nav.rejoin.pos, cls: 'cat' });
  }
  if (t?.transport && t.transport.carrier === 'sled' && s.phase !== 'debrief') targets.push({ key: 'sled', label: 'Tomas and the sled', pos: t.transport.pos, cls: 'aid' });
  if (s.incident && !s.patient && !s.incident.reachedSearchArea) targets.push({ key: 'sa', label: 'Search area', pos: s.incident.searchArea.center, cls: 'alert' });
  if (s.phase === 'evacuation' && s.player.mode === 'towing') {
    if (s.cat.state !== 'parked') targets.push({ key: 'cat', label: 'Snowcat pickup', pos: LANDMARKS['bowl-bench'].pos, cls: 'cat' });
    if (s.heli.state === 'inbound' || s.heli.state === 'landed') targets.push({ key: 'lz', label: 'Landing zone', pos: LANDMARKS['bench-lz'].pos, cls: 'aid' });
  }
  if (s.phase === 'evacuation' && s.facts.deliveredAt === null && s.player.mode === 'towing' && s.cat.state === 'parked') {
    targets.push({ key: 'aid', label: 'Base Aid Station', pos: LANDMARKS['aid-station'].pos, cls: 'aid' });
  }

  // The clear part of the screen, inside the HUD panels.
  const narrow = width < 720;
  const c = app.markers;
  const f = app.play;
  const field = app.view === 'field' && app.layout === 'wide' && f.r - f.l > 240 && f.b - f.t > 200;
  const box =
    app.touch && app.layout !== 'wide'
      ? { l: c.l + 34, r: c.r - 34, t: c.t + 22, b: c.b - 44 }
      : narrow
        ? { l: 34, r: width - 34, t: 210, b: height - 270 }
        : field
          ? { l: f.l + 46, r: f.r - 46, t: f.t + 44, b: f.b - 52 }
          : { l: 356, r: width - 336, t: 104, b: height - 196 };
  const out: string[] = [];
  const centre = app.project(s.player.pos);
  for (const t of targets) {
    const p = app.project(t.pos);
    if (p.x > box.l && p.x < box.r && p.y > box.t - 40 && p.y < box.b + 40) continue;
    const dx = p.x - centre.x;
    const dy = p.y - centre.y;
    const x = Math.max(box.l, Math.min(box.r, p.x));
    const y = Math.max(box.t, Math.min(box.b, p.y));
    const angle = Math.atan2(dy, dx) + Math.PI / 2;
    const meters = Math.round(dist(t.pos, s.player.pos) / 10) * 10;
    out.push(`<div class="edge edge--${t.cls}" data-key="${t.key}" style="transform:translate(${x.toFixed(0)}px,${y.toFixed(0)}px)"><span class="edge__arrow" style="transform:rotate(${angle.toFixed(2)}rad)">${ICON.arrow}</span><span class="edge__text">${esc(t.label)} · ${meters} m</span></div>`);
  }
  return out.join('');
}
