// HUD markup for the guided tour: the plan on the operations map, the roster at
// the summit, the commands on the way down and the headcount at the end. Like
// panels.ts, everything here reads shared state and returns a string.

import type { App } from '../app/app';
import type { RosterStyle } from '../app/roster';
import { rosterSummary, rosterTone, rosterWord } from '../app/roster';
import { characterColor, GUEST_COLORS } from '../game/characters/manifest';
import { dist } from '../sim/geometry';
import { ZONES } from '../sim/resort';
import type { TourId } from '../sim/scenario';
import type { TourDef } from '../sim/tour-terrain';
import type { TourGuest, TourGuestStatus, TourMarkerKind, TourState } from '../sim/types';
import { bonusGroupLine, bonusObjectives, bonusRosterBlock } from './bonus-panels';
import type { IconName } from './icons';
import { ICON } from './icons';
import { esc } from './morph';
import { padGlyph } from './gamepad-panels';
import { bar, button, panelToggle, statusChip } from './panels';
import { gearSwitch } from './playground-panels';

/**
 * What the HUD says about each tour that the simulation has no reason to know: the pitch on the
 * briefing board and the handful of sentences that name the tour's own places. Everything else
 * on these panels is read from the tour's definition and its state.
 */
interface TourCopy {
  /** The paragraph under the title on the briefing board. */
  lead: (guests: number) => string;
  /** How the line runs, above the starter lines in the plan. */
  line: string;
  /** What the control work is for, under the sector list. */
  control: (tap: string) => string;
  meet: string;
  /** Short words for the top of the tour: "at the summit". */
  top: string;
  snowcat: string;
}

const COPY: Record<TourId, TourCopy> = {
  kestrel: {
    lead: (n) =>
      `An in-bounds guided backcountry tour. <b>${n} guests</b> follow the line you mark from Summit Station through Kestrel Chutes and Spruce Glades, out along Cache Road to Base Lodge. You lead, <b>Moxie</b> sweeps behind the last guest, and <b>Tomas</b> is on call with the sled. It ends with a headcount, not a stopwatch.`,
    line: 'Summit Station → Kestrel Chutes → Spruce Glades → Cache Road → Base Lodge. Start from a line below, then move its markers.',
    control: (tap) => `${tap} a sector for its readings. <b>Ridge Cannon</b> tests a closed slope, <b>Post Tomas</b> rechecks it, and only then can it reopen. A result never clears a cliff, a rib or the trees.`,
    meet: 'Meet the Group at Summit',
    top: 'at the summit',
    snowcat: 'Tomas brings the sled to anyone who is hurt. Ines can stage the snowcat at <b>Timberline Cache</b> to shorten the ride to the Base Aid Station.',
  },
  hourglass: {
    lead: (n) =>
      `Fresh snow has transformed the upper mountain. Your <b>${n} guests</b> want a descent through Hourglass Gully and the sheltered glades below. You are the Lead: choose your entry, read the conditions, mark the route, and guide them through the most demanding terrain on the mountain. <b>Moxie</b> brings up the rear. <b>Tomas</b> is on call with the sled, and <b>Ines</b> can bring the snowcat where a cat road goes. The gully is <b>outside the resort</b>: nobody controls it, nobody sweeps it, and nothing on this board says it is safe. Whether to go is your call, and turning round is a result. The goal is a powder day with everyone accounted for at Base Lodge.`,
    line: '<b>Route A:</b> Bowl Shoulder → North Bowl → Rope Gate → Hourglass Gully. <b>Route B:</b> Bowl Shoulder → Upper Hourglass → Hourglass Toe. From the Toe both go by the Tower Trail to Tower Three, the Cache Cutoff, Spruce Glades and the Glades Runout to Base Lodge. The other two lines stay inside the resort.',
    control: (tap) => `${tap} a sector for its readings. The <b>Ridge Cannon</b> and <b>Post Tomas</b> can test and reopen <b>North Bowl</b>, which Route A crosses. Neither reaches the gully: out there the only control is the decision to go. A gate posted closed stays closed.`,
    meet: 'Meet the Group at Bowl Shoulder',
    top: 'at the shoulder',
    snowcat: 'Tomas rides the sled as far as the tracks go and walks from there. Ines can stage the snowcat at <b>Timberline Cache</b>: the cat keeps to the roads, and Tomas brings a patient out to her.',
  },
};

const defOf = (app: App): TourDef | null => app.tour?.tourDef ?? null;
const sentence = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);
const copyOf = (def: TourDef): TourCopy => COPY[def.id];

export const MARKER_TOOLS: readonly { kind: TourMarkerKind; label: string; icon: IconName; note: string }[] = [
  { kind: 'waypoint', label: 'Waypoint', icon: 'waypoint', note: 'A point on the line the group follows' },
  { kind: 'regroup', label: 'Regroup', icon: 'regroup', note: 'A point on the line where the group stops and waits' },
  { kind: 'cliff', label: 'Cliff', icon: 'cliff', note: 'A drop the group keeps away from' },
  { kind: 'rock', label: 'Rock', icon: 'rock', note: 'Rock or thin cover the group rides around' },
  { kind: 'no-entry', label: 'No entry', icon: 'no-entry', note: 'Ground nobody rides into' },
];

const toolOf = (kind: TourMarkerKind): (typeof MARKER_TOOLS)[number] => MARKER_TOOLS.find((m) => m.kind === kind) as (typeof MARKER_TOOLS)[number];

const tourOf = (app: App): TourState => app.sim.state.tour as TourState;

/** How many guests are still the Lead's to bring home, in the words the HUD uses everywhere. */
export function headcountWords(t: TourState): string {
  const h = t.headcount;
  const home = h.atLodge + h.handedOff;
  if (home === h.total) return `All ${h.total} accounted for`;
  const missing = h.separated;
  if (missing > 0) return `${missing} missing · ${h.withGroup} of ${h.total} with you`;
  if (h.awaitingRescue > 0) return `${h.awaitingRescue} awaiting rescue · ${h.withGroup} with you`;
  return home > 0 ? `${h.withGroup} with you · ${home} home` : `${h.withGroup} of ${h.total} with you`;
}

// --- shared pieces -------------------------------------------------------------

function guestRow(g: TourGuest, t: TourState, muster: boolean, style: RosterStyle): string {
  const tone = rosterTone(g);
  const outfit = g.outfit % GUEST_COLORS.length;
  const beacon = muster
    ? `<span class="guest__beacon${g.beacon && t.beaconsChecked ? ' is-on' : ''}" role="img" aria-label="${g.beacon && t.beaconsChecked ? 'Beacon checked' : 'Beacon not checked yet'}">${ICON.beacon}${t.beaconsChecked ? ICON.check : ''}</span>`
    : `<span class="guest__status guest__status--${tone}">${rosterWord(g, style)}</span>`;
  return `<li class="guest guest--${tone}" data-key="g${g.id}">
    <span class="guest__dot" aria-hidden="true" style="background-color:${characterColor(outfit)};background-image:var(--portrait-guest-${outfit})"></span>
    <span class="guest__who"><b>${esc(g.name)}</b><small>${g.kind === 'ski' ? 'Skier' : 'Snowboarder'} · ${esc(muster ? g.note : g.line)}</small></span>
    ${beacon}
  </li>`;
}

function roster(app: App, muster: boolean): string {
  const t = tourOf(app);
  const style = defOf(app)?.roster ?? 'full';
  // The compact roster leads with the count in each state, so the list below it only has to be read when something is wrong.
  const summary =
    style === 'compact' && !muster
      ? `<ul class="rsum" id="roster-summary" aria-label="Group progress">${rosterSummary(t.guests)
          .map((x) => `<li class="rsum__item rsum__item--${x.tone}" data-key="rs-${x.word}"><b>${x.count}</b>${x.word}</li>`)
          .join('')}</ul>`
      : '';
  return `${summary}<ol class="roster${muster ? ' roster--muster' : ''}${style === 'compact' ? ' roster--compact' : ''}" aria-label="Guests">${t.guests.map((g) => guestRow(g, t, muster, style)).join('')}</ol>`;
}

/**
 * The marker tools and the card for the selected marker, pinned under a tour panel's header so they stay on screen
 * while the sheet is folded and the map is being tapped. Map only: markers are placed and moved there.
 */
function markerPin(app: App): string {
  const tour = app.tour;
  if (!tour || app.view !== 'ops') return '';
  const info = app.tourMarkerInfo();
  const tap = app.controllerActive ? 'Aim at and select' : app.touch ? 'Tap' : 'Click';
  const tools = MARKER_TOOLS.map(
    (m) =>
      `<button type="button" class="mtool mtool--${m.kind}${app.tourTool === m.kind ? ' is-on' : ''}" data-act="tour-tool" data-kind="${m.kind}" aria-pressed="${app.tourTool === m.kind}" aria-label="${esc(m.label)} marker. ${esc(m.note)}">${ICON[m.icon]}<span>${esc(m.label)}</span></button>`,
  ).join('');
  let below: string;
  if (info && app.tourMove === info.id) {
    below = `<div class="mcard mcard--armed" data-key="mmove" role="status">${ICON.move}<span><b>Move: ${esc(info.name)}</b>${app.controllerActive ? `${padGlyph('RS')} Aim · ${padGlyph('A')} Place` : `${tap} the map where it should go`}</span>${button('tour-marker', 'Cancel', { data: { action: 'move' }, small: true })}</div>`;
  } else if (info) {
    const locked = tour.checkMoveMarker(info.id);
    below = `<div class="mcard" data-key="mcard">
      <div class="mcard__head">${ICON[info.type === 'hazard' ? 'cliff' : info.regroup ? 'regroup' : 'waypoint']}<b id="tour-marker-name">${esc(info.name)}</b><button type="button" class="link" data-act="tour-marker" data-action="close" aria-label="Deselect marker">${ICON.cross}</button></div>
      ${locked ? `<p class="panel__note">${esc(locked)}.</p>` : `<div class="mcard__row">
        ${button('tour-marker', 'Move', { data: { action: 'move' }, icon: 'move', small: true })}
        ${info.type === 'route' ? button('tour-marker', info.regroup ? 'Make waypoint' : 'Make regroup', { data: { action: 'regroup' }, icon: info.regroup ? 'waypoint' : 'regroup', small: true }) : ''}
        ${button('tour-marker', 'Remove', { data: { action: 'remove' }, icon: 'trash', small: true })}
      </div>`}
    </div>`;
  } else if (app.tourTool) {
    const armed = toolOf(app.tourTool);
    below = `<div class="mcard mcard--armed" data-key="marm" role="status">${ICON[armed.icon]}<span><b>Place: ${esc(armed.label)}</b>${app.controllerActive ? `${padGlyph('RS')} Aim · ${padGlyph('A')} Place · ${padGlyph('B')} Done` : `${tap} the map. Each ${tap.toLowerCase()} places one`}</span>${button('tour-tool-done', 'Done', { small: true, icon: 'check' })}</div>`;
  } else {
    below = '';
  }
  return `<div class="panel__pin panel__pin--tour"><div class="mtools" role="group" aria-label="Marker tools">${tools}</div>${below}</div>`;
}

/** What the check on the marked line found, one line per cause. */
function routeCheck(app: App): string {
  const t = tourOf(app);
  const c = t.check;
  const regroups = t.route.filter((p) => p.regroup && !p.fixed).length;
  const seen = new Set<string>();
  const issues = c.issues.filter((i) => (seen.has(i.what) ? false : (seen.add(i.what), true)));
  const head = `<div class="rcheck__top"><span>${Math.round(c.length / 10) * 10} m · ${regroups} regroup point${regroups === 1 ? '' : 's'} · ${t.hazards.length} hazard marker${t.hazards.length === 1 ? '' : 's'}</span><b class="${c.ok ? 'ok' : 'no'}">${c.ok ? `${ICON.check}Line is open` : c.connected ? `${ICON.cross}Not open` : `${ICON.cross}Broken`}</b></div>`;
  const lines = issues.length
    ? `<ul class="rcheck__issues">${issues.map((i) => `<li class="rcheck__issue rcheck__issue--${i.kind}">${ICON[i.kind === 'closed' || i.kind === 'boundary' ? 'no-entry' : i.kind === 'rock' ? 'rock' : 'cross']}<span>${esc(i.what)}</span></li>`).join('')}</ul>`
    : `<p class="panel__note">Every leg can be ridden, and nothing on it is closed. Through ${c.zones.map((z) => ZONES[z].name).join(', then ') || 'no managed zones'}.</p>`;
  return `<div class="rcheck rcheck--${c.ok ? 'ok' : c.connected ? 'closed' : 'broken'}" role="status">${head}${lines}</div>`;
}

function presets(app: App): string {
  const t = tourOf(app);
  const def = defOf(app);
  if (!def) return '';
  return `<div class="choice" role="group" aria-label="Starter lines">${def.presets.map((p) =>
    button('tour-preset', p.name, { data: { id: p.id }, hint: p.blurb, selected: t.stats.preset === p.name && !t.stats.edited, icon: 'flag' }),
  ).join('')}</div>`;
}

function sectors(app: App): string {
  const tour = app.tour;
  if (!tour) return '';
  return `<ul class="sectors">${tour.tourDef.sectors
    .map(
      (id) =>
        `<li><button type="button" class="sector" data-act="select-zone" data-zone="${id}" aria-label="${esc(ZONES[id].name)}: open its readings${ZONES[id].kind === 'boundary' ? '' : ' and control work'}"><span class="sector__name">${esc(ZONES[id].name)}</span>${statusChip(app, id)}<small>${esc(sentence(tour.conditionLine(id).split(/[.:] /).slice(1).join('. ')))}</small></button></li>`,
    )
    .join('')}</ul>`;
}

/** The ways out of bounds and whether each is open this morning. Nothing here is a button: a gate is read, not operated. */
function gates(app: App): string {
  const t = tourOf(app);
  if (t.access.length === 0) return '';
  return `<ul class="gates" id="tour-gates" aria-label="Access gates">${t.access
    .map(
      (a) =>
        `<li class="gate gate--${a.open ? 'open' : 'closed'}" data-key="gate-${a.id}" data-gate="${a.id}" data-open="${a.open}"><span class="gate__name"><b>${esc(a.name)}</b><span class="chip chip--${a.open ? 'open' : 'closed'}">${ICON[a.open ? 'ring' : 'cross']}${a.open ? 'Gate open' : 'Gate closed'}</span></span><small>${esc(a.note)}</small></li>`,
    )
    .join('')}</ul>`;
}

/** The optional double black off the Toe: how its own gate is posted, and the button that takes it when it is on offer. */
function expertExit(app: App): string {
  const offer = app.tour?.expertExitOffer();
  if (!offer) return '';
  return `<h3>Expert exit <small>optional · strong riders only</small></h3>
      <p class="panel__note" id="tour-expert-status">${esc(offer.status)}</p>
      ${button('tour-expert', `Take ${offer.name}`, { icon: 'flag', small: true, reason: offer.reason, hint: `from ${offer.at} to the Patrol Hut · leave it and ${offer.fallback} is the way down` })}`;
}

// --- the plan ------------------------------------------------------------------

export function tourPlanPanel(app: App, min = false): string {
  const tour = app.tour;
  if (!tour) return '';
  const s = app.sim.state;
  const t = tourOf(app);
  const def = tour.tourDef;
  const copy = copyOf(def);
  const tap = app.touch ? 'Tap' : 'Click';
  const step = (n: number, done: boolean, title: string, body: string): string => `<li class="step${done ? ' done' : ''}"><span class="step__n">${done ? ICON.check : n}</span><div><h3>${title}</h3>${body}</div></li>`;
  const marked = t.guideNotes.filter((n) => n.covered).length;
  const decision = s.briefing.catDecision;
  const next = !t.check.connected ? 'Next: fix the break in the line' : !t.check.ok ? (def.canCancel ? 'Next: reroute, hold for control work, or cancel' : 'Next: reroute, or open the closed sector') : marked < t.guideNotes.length ? "Next: mark the hazards in the guide's notes" : 'Ready: meet the group';
  const read = def.sectors.every((id) => ZONES[id].kind === 'boundary' || s.zones[id].status === 'open' || !t.check.zones.some((z) => z === id));
  return `<aside class="panel panel--briefing panel--tour${min ? ' is-min' : ''}" aria-label="Tour plan">
    <header class="panel__head"><div><h2>Tour plan · Patrol Hut</h2><span class="chip">${min ? esc(next) : esc(s.scenarioName)}</span></div><div class="panel__btns">${panelToggle(min)}</div></header>
    ${markerPin(app)}
    ${min ? '' : `<div class="panel__scroll">
      <ol class="steps">
        ${step(1, read, 'Read the conditions <small>fictional game model</small>', `<ul class="conditions">${t.conditions.map((line) => `<li>${esc(line)}</li>`).join('')}</ul>${sectors(app)}${gates(app)}<p>${copy.control(tap)}</p>`)}
        ${step(2, t.check.ok, def.gates.length > 0 ? 'Choose an entry and lay out the line' : 'Lay out the line', `<p>${copy.line}</p>${presets(app)}${routeCheck(app)}`)}
        ${step(
          3,
          marked === t.guideNotes.length,
          `Mark hazards and regroup points <small>${marked} of ${t.guideNotes.length} noted hazards marked</small>`,
          `<ul class="notes">${t.guideNotes.map((n) => `<li class="note${n.covered ? ' done' : ''}"><span class="tick">${n.covered ? ICON.check : ''}</span><span>${esc(n.text)}</span></li>`).join('')}</ul><p>Pick a marker above, then ${app.touch ? 'tap' : 'click'} the map. ${app.touch ? 'Tap' : 'Click'} a marker to move it, remove it, or make it a regroup point. Round teal markers are the line. Warning signs are hazards and never part of it.</p>`,
        )}
        ${step(
          4,
          decision !== null,
          'Where does the snowcat wait? <small>optional</small>',
          `<p>${copy.snowcat}</p>
          <div class="choice" role="group" aria-label="Snowcat staging">
            ${button('stage', 'Stage at Timberline Cache', { data: { staged: '1', cam: 'ines' }, selected: decision === 'staged', reason: app.sim.checkSnowcatDecision(true), icon: 'snowcat' })}
            ${button('stage', 'Leave at Base Lodge', { data: { staged: '0', cam: 'ines' }, selected: decision === 'base', reason: app.sim.checkSnowcatDecision(false), icon: 'snowcat' })}
          </div>`,
        )}
      </ol>
      ${button('tour-meet', copy.meet, { primary: true, icon: 'group', reason: tour.checkMeetGroup() })}
      ${t.check.connected && !t.check.ok ? `<p class="panel__note">You can meet the group with a closed ${def.gates.length > 0 ? 'sector or gate' : 'sector'} on the line, but you cannot lead out until you reroute or it opens.</p>` : ''}
      ${def.canCancel ? `${button('tour-cancel', 'Cancel the Traverse', { icon: 'cross', reason: tour.checkCancel(), hint: 'call it off from here: everyone stays at Base Lodge' })}<p class="panel__note">If the conditions do not support the tour, calling it off or taking a line inside the resort is a sound result, and the debrief treats it as one.</p>` : ''}
      <p class="panel__note">${app.controllerActive ? `Press ${padGlyph('View')}` : app.touch ? 'Tap <b>Field</b>, top right,' : 'Press <kbd>M</kbd>'} to see the same markers on the mountain. They are in the same places in both views.</p>
    </div>`}
  </aside>`;
}

// --- the summit ----------------------------------------------------------------

export function tourMusterPanel(app: App, min = false): string {
  const tour = app.tour;
  if (!tour) return '';
  const t = tourOf(app);
  const def = tour.tourDef;
  const copy = copyOf(def);
  const count = t.guests.length;
  const leadOut = tour.checkLeadOut();
  const blocked = t.beaconsChecked && !t.check.ok;
  const next = !t.beaconsChecked ? 'Next: check beacons' : leadOut ? `Held ${copy.top}` : def.canCancel ? 'Your call: proceed, reroute, hold or cancel' : 'Ready: lead out';
  const closed = `<div class="rcheck rcheck--closed" role="status"><div class="rcheck__top"><span>The marked line is not open</span><b class="no">${ICON.cross}Hold</b></div><p class="panel__note">${esc(t.check.issues[0]?.text ?? '')}. Reroute below, or hold the group here and finish the control work on the map.</p></div>`;
  // The advanced tour puts the decision in front of the Lead whether or not the line is open: four calls, each a button or a list.
  const calls = def.canCancel
    ? `<h3>Your call <small>nothing past the rope is controlled or swept</small></h3>
      ${gates(app)}
      ${blocked ? closed : ''}
      <div class="calls" role="group" aria-label="Your call">
        ${button('tour-lead-out', 'Proceed', { primary: true, icon: 'follow', reason: leadOut, hint: leadOut ? undefined : `lead out on ${t.stats.preset}${t.stats.edited ? ', adjusted' : ''}` })}
        ${button('tour-hold-top', 'Hold', { icon: 'hold', hint: `keep the group here and work ${ZONES[def.controlZone].name} from the map` })}
        ${button('tour-cancel', 'Cancel the Traverse', { icon: 'cross', reason: tour.checkCancel(), hint: 'everyone goes down by the chair' })}
      </div>
      <h3>Reroute <small>another line from here</small></h3>
      ${presets(app)}
      <p class="panel__note">Calling it off or taking a line inside the resort is a sound result when the day does not support the gully, and the debrief treats it as one. A closed gate stays closed: marking a line through it does not open it.</p>`
    : `${blocked ? `${closed}${presets(app)}` : ''}
      ${button('tour-lead-out', 'Lead Out', { primary: true, icon: 'follow', reason: leadOut, hint: leadOut ? undefined : 'the group drops in behind you' })}`;
  return `<aside class="panel panel--briefing panel--tour panel--muster${min ? ' is-min' : ''}" aria-label="Your group">
    <header class="panel__head"><div><h2>${esc(def.startName)} · your group</h2><span class="chip">${min ? esc(next) : `${count} guests · Moxie sweeping`}</span></div><div class="panel__btns">${panelToggle(min)}</div></header>
    ${markerPin(app)}
    ${min ? '' : `<div class="panel__scroll">
      <p class="panel__note">You are in front, the guests are lined up behind you, and <b>Moxie</b> sits behind the last guest. Nobody moves until you lead out.</p>
      <h3>You ride <small>${app.sim.state.player.gear === 'board' ? 'wide arcs, deep lean, floats in powder' : 'quick linked turns, tight between trees'}</small></h3>
      ${gearSwitch(app)}
      ${roster(app, true)}
      ${button('tour-beacons', t.beaconsChecked ? `Beacons: ${count} of ${count} carrying` : def.canCancel ? 'Check beacons and kit' : 'Check beacons', { icon: 'beacon', selected: t.beaconsChecked, reason: t.beaconsChecked ? null : tour.checkBeacons(), hint: t.beaconsChecked ? `confirmed ${copy.top}` : 'every guest, before anyone drops in' })}
      <p class="panel__note">A beacon is carried equipment. It is what the Echo Probe listens for if someone is buried. It does not show where a guest is.</p>
      ${calls}
    </div>`}
  </aside>`;
}

// --- on the hill ---------------------------------------------------------------

export function tourRosterPanel(app: App, min = false): string {
  const tour = app.tour;
  if (!tour) return '';
  const t = tourOf(app);
  return `<aside class="panel panel--briefing panel--tour panel--roster${min ? ' is-min' : ''}" aria-label="Group">
    <header class="panel__head"><div><h2>Your group</h2><span class="chip" id="tour-headcount">${esc(headcountWords(t))}</span></div><div class="panel__btns">${panelToggle(min)}</div></header>
    ${markerPin(app)}
    ${min ? '' : `<div class="panel__scroll">
      ${bonusRosterBlock(app)}
      ${roster(app, false)}
      <div class="panel__actions">${button('tour-hold', 'Hold / Regroup', { icon: 'hold', small: true, reason: tour.checkHold() })}${button('tour-follow', 'Follow Me', { icon: 'follow', small: true, reason: tour.checkFollow() })}${tour.paceControl ? button('tour-slow', 'Slow the Pace', { icon: 'slow', small: true, reason: tour.checkSlow() }) : ''}</div>
      ${tour.tourDef.alternates.length > 0 ? `<h3>Alternate exit <small>turn round before the gate</small></h3>${button('tour-alternate', 'Take the Alternate Exit', { icon: 'flag', small: true, reason: tour.checkAlternate(), hint: 'moves the rest of the line inside the resort' })}` : ''}
      ${expertExit(app)}
      <h3>Marked line <small>move a marker if the plan has changed</small></h3>
      ${routeCheck(app)}
    </div>`}
  </aside>`;
}

/** The group commands for a keyboard: buttons above the ability bar, each with its key. */
export function tourCommands(app: App): string {
  const tour = app.tour;
  const s = app.sim.state;
  if (!tour || (s.phase !== 'tour' && s.phase !== 'incident')) return '';
  const cmd = (act: string, key: string, label: string, icon: IconName, reason: string | null, urgent: boolean): string =>
    `<button type="button" class="cmd${reason ? ' cmd--locked' : ''}${urgent ? ' cmd--urgent' : ''}" data-act="${act}"${reason ? ' aria-disabled="true"' : ''} aria-label="${esc(label)} (${key})${reason ? `. ${esc(reason)}` : ''}">${app.controllerActive ? padGlyph(key) : `<kbd>${key}</kbd>`}${ICON[icon]}<span>${esc(label)}</span></button>`;
  const t = tourOf(app);
  const hold = tour.checkHold();
  const follow = tour.checkFollow();
  const gathered = !!t.hold && t.order === 'hold' && t.hold.gathered >= t.hold.of && s.phase === 'tour';
  const slow = tour.paceControl ? cmd('tour-slow', app.controllerActive ? 'D-pad ↓' : 'Y', 'Slow the Pace', 'slow', tour.checkSlow(), t.guests.some((g) => g.trouble === 'hesitating') && t.pace !== 'slow') : '';
  return `<div class="cmds" role="group" aria-label="Group commands">${cmd('tour-hold', app.controllerActive ? 'X' : 'R', 'Hold / Regroup', 'hold', hold, !!t.alert && !t.alert.held)}${cmd('tour-follow', app.controllerActive ? 'Y' : 'T', 'Follow Me', 'follow', follow, gathered && !follow)}${slow}</div>`;
}

/** The same commands as thumb buttons, beside the action button. */
export function tourDeckCommands(app: App): string {
  const tour = app.tour;
  const s = app.sim.state;
  if (!tour || (s.phase !== 'tour' && s.phase !== 'incident')) return '';
  const t = tourOf(app);
  const qt = (act: string, label: string, name: string, icon: IconName, reason: string | null, urgent: boolean): string =>
    `<button type="button" class="qt qt--cmd${reason ? ' qt--locked' : ''}${urgent ? ' qt--targeting' : ''}" data-act="${act}" data-key="${act}" aria-label="${esc(label)}. ${esc(reason ?? 'Ready')}"${reason ? ' aria-disabled="true"' : ''}>${ICON[icon]}<span class="qt__name">${name}</span></button>`;
  const hold = tour.checkHold();
  const follow = tour.checkFollow();
  const gathered = !!t.hold && t.order === 'hold' && t.hold.gathered >= t.hold.of && s.phase === 'tour';
  const holdButton = qt('tour-hold', 'Hold / Regroup', 'Hold', 'hold', hold, !!t.alert && !t.alert.held);
  // While someone is missing the search tools need the room, and Follow Me has to wait in any case.
  if (s.phase === 'incident') return t.alert && !t.alert.held ? holdButton : '';
  const slow = tour.paceControl ? qt('tour-slow', 'Slow the Pace', 'Slow', 'slow', tour.checkSlow(), t.guests.some((g) => g.trouble === 'hesitating') && t.pace !== 'slow') : '';
  return `${holdButton}${qt('tour-follow', 'Follow Me', 'Follow', 'follow', follow, gathered && !follow)}${slow}`;
}

/** What needs the Lead's attention right now: a missing guest first, then anyone starting to go wrong. */
export function tourNotices(app: App): string {
  const s = app.sim.state;
  const t = s.tour;
  if (!t || (s.phase !== 'tour' && s.phase !== 'incident')) return '';
  const out: string[] = [];
  if (t.alert) {
    const where = t.hold?.name ?? '';
    const held = t.alert.held ? `The group is holding ${where.startsWith('where') || where.startsWith('on ') ? where : `at ${where}`}.` : `Tell the group where to wait: <b>Hold / Regroup</b>${app.controllerActive ? ` ${padGlyph('X')}` : app.touch ? '' : ' <kbd>R</kbd>'}.`;
    out.push(`<div class="hintline hintline--alert" role="alert" data-key="tour-alert">${ICON['moxie-search']}<span><b>${esc(t.alert.text)}</b> ${held}</span></div>`);
  }
  for (const w of t.warnings.slice(0, 2)) {
    out.push(`<div class="hintline hintline--warn" role="status" data-key="tw${w.id}">${ICON.group}<span>${esc(w.text)}</span></div>`);
  }
  // The marked line and the Lead: a marker left above, and the way back to it; or a line being drifted away from.
  const nav = t.nav;
  if (nav && s.phase === 'tour' && !t.alert) {
    const key = app.controllerActive ? ` ${padGlyph('L3')}` : app.touch ? '' : ' <kbd>V</kbd>';
    if (nav.uphill && nav.distance > 60) {
      const back = s.player.hike ? 'Keep walking up to it' : `<b>${app.touch ? 'Hike' : 'Walk / Hike'}</b>${key} takes you ${nav.behind ? 'back ' : ''}up to it`;
      const on = nav.rejoin
        ? ` Or ride on: the line can be picked up again at <b>${esc(nav.rejoin.name)}</b>, ${Math.round(nav.rejoin.distance / 10) * 10} m on.`
        : nav.regroup
          ? t.hold && t.order === 'hold' && t.hold.name === nav.name
            ? ' The group is waiting there.'
            : ' The group gathers there, so it cannot be ridden round.'
          : '';
      out.push(`<div class="hintline hintline--warn hintline--nav" role="status" data-key="tour-nav">${ICON.flag}<span><b>${esc(nav.name)}</b> is ${Math.round(nav.distance / 10) * 10} m ${nav.behind ? 'back up the hill' : 'up the hill from here'}. ${back}.${on}</span></div>`);
    } else if (nav.warn && !t.offRoute && !(t.hold && t.order === 'hold')) {
      out.push(`<div class="hintline hintline--warn hintline--nav" role="status" data-key="tour-leaving">${ICON.flag}<span>You are leaving the marked line: ${Math.round(nav.off / 10) * 10} m off it. <b>${esc(nav.name)}</b> is ${nav.behind ? 'behind you' : 'ahead'}, ${Math.round(nav.distance / 10) * 10} m.</span></div>`);
    }
  }
  if (t.offRoute && !t.alert) out.push(`<div class="hintline hintline--warn" role="status" data-key="tour-off">${ICON.flag}<span>You are off the marked line. The group follows your track, not the markers.</span></div>`);
  if (t.pace === 'slow' && s.phase === 'tour' && !t.alert && t.warnings.length === 0) out.push(`<div class="hintline" role="status" data-key="tour-pace">${ICON.slow}<span>Slow pace. <b>Follow Me</b>${app.controllerActive ? ` ${padGlyph('Y')}` : app.touch ? '' : ' <kbd>T</kbd>'} picks it back up.</span></div>`);
  return out.join('');
}

// --- status, objectives, crew ----------------------------------------------------

export function tourClock(app: App): string {
  const s = app.sim.state;
  const t = tourOf(app);
  if (s.phase === 'briefing') {
    const c = t.check;
    return `<div class="clock${c.ok ? '' : ' clock--warn'}">${ICON.flag}<span>Marked line</span><b>${c.ok ? 'Open' : c.connected ? 'Closed' : 'Broken'}</b></div>`;
  }
  if (s.phase === 'muster') return `<div class="clock">${ICON.group}<span>Group</span><b>${t.guests.length} guests</b></div>`;
  const h = t.headcount;
  const out = h.separated + h.awaitingRescue;
  return `<div class="clock clock--count${out > 0 ? ' clock--warn' : ''}" role="status" aria-label="Headcount">${ICON.group}<span>Headcount</span><b id="tour-count">${h.withGroup + h.atLodge + h.handedOff} of ${h.total}</b></div>`;
}

export function tourSectorLine(app: App): string {
  const def = defOf(app);
  const t = app.sim.state.tour;
  if (!def || !t) return '';
  // A tour that can leave the resort shows the gate its line goes by. Otherwise it is the sector the control work is for.
  if (def.gates.length > 0) {
    if (t.committed) return `<span class="heli heli--standby" id="tour-sector">${ICON.query}Out of bounds: no patrol sweep</span>`;
    const gate = t.access.find((a) => t.check.entries.some((name) => name.toLowerCase() === a.name.toLowerCase()));
    if (!gate) return `<span class="heli heli--flyable" id="tour-sector">${ICON.check}Line stays in bounds</span>`;
    return `<span class="heli heli--${gate.open ? 'flyable' : 'grounded'}" id="tour-sector">${ICON[gate.open ? 'check' : 'cross']}${esc(gate.name)} ${gate.open ? 'open' : 'closed'}</span>`;
  }
  const z = app.sim.state.zones[def.controlZone];
  const words = z.status === 'open' ? 'open' : z.status === 'closed' ? 'closed' : z.status === 'needs-recheck' ? 'needs recheck' : 'rechecked, closed';
  return `<span class="heli heli--${z.status === 'open' ? 'flyable' : z.status === 'closed' ? 'grounded' : 'standby'}">${ICON[z.status === 'open' ? 'check' : z.status === 'closed' ? 'cross' : 'query']}${esc(ZONES[def.controlZone].name)} ${words}</span>`;
}

/** The group's card in the crew strip: one pip per guest. */
export function tourGroupCard(app: App): { line: string; extra: string; cls: string; name: string } | null {
  const s = app.sim.state;
  const t = s.tour;
  if (!t || s.phase === 'briefing') return null;
  const pips = t.guests
    .map((g) => `<i class="${g.status === 'separated' ? '' : g.status === 'located' || g.status === 'awaiting-rescue' ? 'half' : 'on'}"></i>`)
    .join('');
  const top = defOf(app)?.startName ?? 'the top';
  const lift = bonusGroupLine(app);
  const line =
    s.phase === 'muster'
      ? t.beaconsChecked
        ? `Ready at ${top}`
        : `Waiting at ${top}`
      : t.hold && t.order === 'hold'
        ? `${t.hold.gathered >= t.hold.of ? 'Gathered' : `${t.hold.gathered} of ${t.hold.of} in`}: ${t.hold.name}`
        : lift
          ? lift.line
          : t.headcount.withGroup > 0
            ? `${t.pace === 'slow' ? 'Following at a slow pace' : 'Following'} · strung out ${Math.round(t.spread / 10) * 10} m`
            : 'Nobody on the line';
  return {
    name: `Group · ${headcountWords(t)}`,
    line,
    extra: `<span class="pips pips--people pips--guests" role="img" aria-label="${esc(headcountWords(t))}">${pips}</span>`,
    cls: `member--group${t.alert ? ' member--alert' : t.warnings.length ? ' member--clue' : ''}`,
  };
}

export interface TourObjective {
  done: boolean;
  text: string;
  optional?: boolean;
}

export function tourObjectives(app: App): { title: string; items: TourObjective[]; extra: string } | null {
  const tour = app.tour;
  const s = app.sim.state;
  const t = s.tour;
  if (!tour || !t) return null;
  const how = (key: string, tap: string): string => app.controllerActive
    ? key.replace(/\(R\)/g, '(X)').replace(/\(Y\)/g, '(D-pad ↓)').replace(/\(T\)/g, '(Y)').replace(/\(G\)/g, '(D-pad ↑ menu)')
    : app.touch ? tap : key;
  const home = t.headcount.atLodge + t.headcount.handedOff;
  if (s.phase === 'tour') {
    // Getting the group up the lifts for a bonus run has its own steps. Its descent is led like any other.
    const bonus = bonusObjectives(app);
    if (bonus) return bonus;
    const next = t.route.find((p) => !p.reached);
    const hold = t.order === 'hold' ? t.hold : null;
    const gathered = !!hold && hold.gathered >= hold.of;
    const far = hold ? dist(hold.pos, s.player.pos) : 0;
    const items: TourObjective[] = [];
    if (hold && far > 220) items.push({ done: false, text: `Go back to the group ${hold.name.startsWith('where') || hold.name.startsWith('on ') ? hold.name : `at ${hold.name}`}: ${Math.round(far / 10) * 10} m` });
    else if (hold) items.push({ done: gathered, text: gathered ? `Everyone is in at ${hold.name}` : `Wait for the group: ${hold.gathered} of ${hold.of} in at ${hold.name}` });
    if (hold) items.push({ done: false, text: how('Call them on: Follow Me (T)', 'Call them on: tap Follow') });
    if (next) items.push({ done: false, text: `${how('Ride the marked line (G)', 'Ride the Line')} to ${next.name}: ${Math.round(dist(next.pos, s.player.pos) / 10) * 10} m` });
    // Riders who have stopped above the same pitch are one thing to deal with, and one line.
    const stopped = t.warnings.filter((w) => w.kind === 'hesitating');
    if (stopped.length > 1) {
      items.push({ done: false, text: `${stopped.length} riders have stopped above the steep pitch and want a word. ${how('Slow the Pace (Y) or Follow Me (T) gets them moving', 'Tap Slow or Follow to get them moving')}` });
    }
    for (const w of t.warnings) {
      if (w.kind === 'hesitating' && stopped.length > 1) continue;
      const fix = w.kind === 'hesitating' ? how('Slow the Pace (Y) or Follow Me (T) gets them moving', 'Tap Slow or Follow to get them moving') : how('Hold / Regroup (R) calls them back', 'Tap Hold to call them back');
      items.push({ done: false, text: `${w.text}. ${fix}` });
    }
    items.push({ done: home === t.headcount.total, text: `Headcount at Base Lodge: ${home} of ${t.headcount.total} accounted for` });
    const title = hold ? (gathered ? `Group gathered: ${hold.name}` : `Regrouping: ${hold.name}`) : next ? `Leading the group to ${next.name}` : 'Bring everyone in to Base Lodge';
    return { title: t.bonus?.stage === 'descent' ? `Bonus run · ${title}` : title, items, extra: '' };
  }
  if (s.phase === 'incident') {
    const alert = t.alert;
    const out = t.guests.filter((g) => g.status === 'separated' || g.status === 'located' || g.status === 'awaiting-rescue');
    const names = out.map((g) => g.name).join(', ');
    const located = out.length > 0 && out.every((g) => g.status !== 'separated');
    const lost = out.find((g) => g.status === 'located' && g.incident === 'lost');
    const waiting = out.filter((g) => g.status === 'awaiting-rescue');
    const action = tour.currentInteraction();
    const items: TourObjective[] = [
      { done: !!alert?.held, text: alert?.held ? `Group holding ${t.hold?.name ?? ''}` : how('Tell the group where to wait: Hold / Regroup (R)', 'Tell the group where to wait: tap Hold') },
      { done: located, text: located ? 'Found' : `Go back toward where they were last seen. Moxie is working: follow her${alert?.kind === 'avalanche' ? ', then the Echo Probe' : ''}` },
    ];
    if (lost) items.push({ done: false, text: how(`Bring ${lost.name} back to the group (E)`, `Walk to ${lost.name}, then Bring Back`) });
    else if (s.search.strike && !s.patient) items.push({ done: false, text: how('Dig (hold E)', 'Dig: hold Excavate') });
    else if (s.patient && !s.patient.stabilized) items.push({ done: false, text: `${how('Stabilise (E)', 'Stabilise')}: ${s.patient.stabilizeStep} of 3` });
    if (waiting.length > 0 || (s.patient && s.patient.stabilized)) {
      items.push({ done: false, text: action?.id === 'handover' && !action.ok ? `Wait for Tomas: ${action.reason}` : how('Hand over to Tomas (E). He takes them to the Base Aid Station', 'Hand Over to Tomas. He takes them to the Base Aid Station') });
    }
    items.push({ done: false, text: 'Then go back to the group and call Follow Me', optional: true });
    return { title: alert?.kind === 'avalanche' ? `Slide in ${ZONES[tour.tourDef.slab.zone].name}: ${names || 'guests'} missing` : `Missing from the group: ${names || 'a guest'}`, items, extra: '' };
  }
  return null;
}

// --- storm board and debrief -----------------------------------------------------

/** The top of the briefing for a tour seed: the same board, with the tour's own heading and summary. */
export function tourBoardIntro(app: App): string {
  const t = tourOf(app);
  const def = defOf(app);
  if (!def) return '';
  return `<h1 id="board-title" tabindex="-1">${esc(def.name)}</h1>
      <p class="board__lead">${copyOf(def).lead(t.guests.length)}</p>`;
}

export function tourBoardControls(app: App): string {
  const pace = !!defOf(app)?.pace;
  return app.touch
    ? `<p class="board__controls"><b>Map</b> to mark the line: pick a marker, tap the mountain · left thumb on the stick to steer, <b>Brake</b> to stop · ${pace ? '<b>Hold</b>, <b>Follow</b> and <b>Slow</b>' : '<b>Hold</b> and <b>Follow</b>'} beside the action button talk to the group · <b>Tools</b> holds every ability</p>`
    : `<p class="board__controls"><kbd>WASD</kbd>/<kbd>arrows</kbd> steer · <kbd>B</kbd> brake · <kbd>R</kbd> Hold / Regroup · <kbd>T</kbd> Follow Me · ${pace ? '<kbd>Y</kbd> Slow the Pace · ' : ''}<kbd>G</kbd> ride the marked line · <kbd>E</kbd> interact · <kbd>1</kbd>–<kbd>8</kbd> abilities · <kbd>M</kbd> map · <kbd>Space</kbd> pause</p>`;
}

export function tourDebriefSection(app: App): string {
  const d = app.sim.state.debrief?.tour;
  if (!d) return '';
  const style = defOf(app)?.roster ?? 'full';
  const list = (items: string[]): string => `<ul class="tourlist">${items.map((line) => `<li>${esc(line)}</li>`).join('')}</ul>`;
  const tone = (status: TourGuestStatus): string => (status === 'at-lodge' ? 'home' : status === 'handed-off' ? 'care' : 'out');
  const headcount = `<ol class="roster roster--debrief" id="debrief-headcount">${d.headcount.map((g) => `<li class="guest guest--${tone(g.status)}"><span class="tick">${g.status === 'at-lodge' || g.status === 'handed-off' ? ICON.check : ICON.cross}</span><span class="guest__who"><b>${esc(g.name)}</b><small>${esc(g.how)}</small></span><span class="guest__status guest__status--${tone(g.status)}">${rosterWord({ status: g.status, trouble: null }, style)}</span></li>`).join('')}</ol>`;
  const none = '<p class="debrief__words">None. Nobody left the group and nobody was hurt.</p>';
  // The advanced tour reports the decisions as well as the descent, each under its own heading.
  if (d.decisions && d.rescues) {
    return `<section class="debrief__tour" id="debrief-tour">
    <h2>Guests accounted for</h2>
    ${headcount}
    <h2>Leadership decisions</h2>${list(d.decisions)}
    <h2>Route chosen</h2>${d.route.length ? list(d.route) : '<p class="debrief__words">No route was ridden.</p>'}
    <h2>Regroup decisions</h2>${d.regroups.length ? list(d.regroups) : '<p class="debrief__words">The group was never on the hill to regroup.</p>'}
    <h2>Separation incidents</h2>${d.incidents.length ? list(d.incidents) : none}
    <h2>Rescue outcomes</h2>${list(d.rescues)}
    <h2>Guest experience</h2><p class="debrief__words">${esc(d.experience)}</p>
  </section>`;
  }
  return `<section class="debrief__tour">
    <h2>Headcount</h2>
    ${headcount}
    <h2>Guest experience</h2><p class="debrief__words">${esc(d.experience)}</p>
    <h2>Route and regroup choices</h2>${list([...d.route, ...d.regroups])}
    <h2>Incidents</h2>${d.incidents.length ? list(d.incidents) : none}
  </section>`;
}

/** A bar the group card and the tracker share: how many of the group are in at the regroup point. */
export function gatherBar(app: App): string {
  const t = app.sim.state.tour;
  if (!t || !t.hold || t.order !== 'hold') return bonusGroupLine(app)?.bar ?? '';
  return bar(t.hold.of > 0 ? t.hold.gathered / t.hold.of : 1, 'bar--teal', 'Group gathered');
}
