// HUD markup for the guided tour: the plan on the operations map, the roster at
// the summit, the commands on the way down and the headcount at the end. Like
// panels.ts, everything here reads shared state and returns a string.

import type { App } from '../app/app';
import { OUTFIT_JACKETS } from '../game/art/atlas';
import { dist } from '../sim/geometry';
import type { ManagedZoneId } from '../sim/resort';
import { ZONES } from '../sim/resort';
import { TOUR_PRESETS } from '../sim/tour-terrain';
import type { TourGuest, TourGuestStatus, TourMarkerKind, TourState } from '../sim/types';
import type { IconName } from './icons';
import { ICON } from './icons';
import { esc } from './morph';
import { bar, button, panelToggle, statusChip } from './panels';

const TOUR_ZONES: readonly ManagedZoneId[] = ['kestrel-chutes', 'spruce-glades'];

const STATUS_WORDS: Record<TourGuestStatus, string> = {
  'with-group': 'With the group',
  separated: 'Separated',
  located: 'Located',
  'awaiting-rescue': 'Awaiting rescue',
  'at-lodge': 'At Base Lodge',
  'handed-off': 'Handed off · Aid Station',
};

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

function guestRow(g: TourGuest, t: TourState, muster: boolean): string {
  const tone = g.status === 'separated' ? 'out' : g.status === 'located' || g.status === 'awaiting-rescue' ? 'care' : g.status === 'with-group' ? (g.trouble ? 'warn' : 'ok') : 'home';
  const beacon = muster
    ? `<span class="guest__beacon${g.beacon && t.beaconsChecked ? ' is-on' : ''}" role="img" aria-label="${g.beacon && t.beaconsChecked ? 'Beacon checked' : 'Beacon not checked yet'}">${ICON.beacon}${t.beaconsChecked ? ICON.check : ''}</span>`
    : `<span class="guest__status guest__status--${tone}">${STATUS_WORDS[g.status]}</span>`;
  return `<li class="guest guest--${tone}" data-key="g${g.id}">
    <span class="guest__dot" style="background:${OUTFIT_JACKETS[g.outfit % OUTFIT_JACKETS.length]}">${ICON[g.kind === 'ski' ? 'ski' : 'board']}</span>
    <span class="guest__who"><b>${esc(g.name)}</b><small>${g.kind === 'ski' ? 'Skier' : 'Snowboarder'} · ${esc(muster ? g.note : g.line)}</small></span>
    ${beacon}
  </li>`;
}

function roster(app: App, muster: boolean): string {
  const t = tourOf(app);
  return `<ol class="roster${muster ? ' roster--muster' : ''}" aria-label="Guests">${t.guests.map((g) => guestRow(g, t, muster)).join('')}</ol>`;
}

/**
 * The marker tools and the card for the selected marker, pinned under a tour panel's header so they stay on screen
 * while the sheet is folded and the map is being tapped. Map only: markers are placed and moved there.
 */
function markerPin(app: App): string {
  const tour = app.tour;
  if (!tour || app.view !== 'ops') return '';
  const info = app.tourMarkerInfo();
  const tap = app.touch ? 'Tap' : 'Click';
  const tools = MARKER_TOOLS.map(
    (m) =>
      `<button type="button" class="mtool mtool--${m.kind}${app.tourTool === m.kind ? ' is-on' : ''}" data-act="tour-tool" data-kind="${m.kind}" aria-pressed="${app.tourTool === m.kind}" aria-label="${esc(m.label)} marker. ${esc(m.note)}">${ICON[m.icon]}<span>${esc(m.label)}</span></button>`,
  ).join('');
  let below: string;
  if (info && app.tourMove === info.id) {
    below = `<div class="mcard mcard--armed" data-key="mmove" role="status">${ICON.move}<span><b>Move: ${esc(info.name)}</b>${tap} the map where it should go</span>${button('tour-marker', 'Cancel', { data: { action: 'move' }, small: true })}</div>`;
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
    below = `<div class="mcard mcard--armed" data-key="marm" role="status">${ICON[armed.icon]}<span><b>Place: ${esc(armed.label)}</b>${tap} the map. Each ${tap.toLowerCase()} places one</span>${button('tour-tool-done', 'Done', { small: true, icon: 'check' })}</div>`;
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
  return `<div class="choice" role="group" aria-label="Starter lines">${TOUR_PRESETS.map((p) =>
    button('tour-preset', p.name, { data: { id: p.id }, hint: p.blurb, selected: t.stats.preset === p.name && !t.stats.edited, icon: 'flag' }),
  ).join('')}</div>`;
}

function sectors(app: App): string {
  const tour = app.tour;
  if (!tour) return '';
  return `<ul class="sectors">${TOUR_ZONES.map(
    (id) => `<li><button type="button" class="sector" data-act="select-zone" data-zone="${id}" aria-label="${esc(ZONES[id].name)}: open its readings and control work"><span class="sector__name">${esc(ZONES[id].name)}</span>${statusChip(app, id)}<small>${esc(tour.conditionLine(id).split('. ').slice(1).join('. '))}</small></button></li>`,
  ).join('')}</ul>`;
}

// --- the plan ------------------------------------------------------------------

export function tourPlanPanel(app: App, min = false): string {
  const tour = app.tour;
  if (!tour) return '';
  const s = app.sim.state;
  const t = tourOf(app);
  const step = (n: number, done: boolean, title: string, body: string): string => `<li class="step${done ? ' done' : ''}"><span class="step__n">${done ? ICON.check : n}</span><div><h3>${title}</h3>${body}</div></li>`;
  const marked = t.guideNotes.filter((n) => n.covered).length;
  const decision = s.briefing.catDecision;
  const next = !t.check.connected ? 'Next: fix the break in the line' : !t.check.ok ? 'Next: reroute, or open the closed sector' : marked < t.guideNotes.length ? "Next: mark the hazards in the guide's notes" : 'Ready: meet the group';
  return `<aside class="panel panel--briefing panel--tour${min ? ' is-min' : ''}" aria-label="Tour plan">
    <header class="panel__head"><div><h2>Tour plan · Patrol Hut</h2><span class="chip">${min ? esc(next) : esc(s.scenarioName)}</span></div><div class="panel__btns">${panelToggle(min)}</div></header>
    ${markerPin(app)}
    ${min ? '' : `<div class="panel__scroll">
      <ol class="steps">
        ${step(1, TOUR_ZONES.every((id) => s.zones[id].status === 'open' || !t.check.zones.includes(id)), 'Read the conditions <small>fictional game model</small>', `<ul class="conditions">${t.conditions.map((line) => `<li>${esc(line)}</li>`).join('')}</ul>${sectors(app)}<p>${app.touch ? 'Tap' : 'Click'} a sector for its readings. <b>Ridge Cannon</b> tests a closed slope, <b>Post Tomas</b> rechecks it, and only then can it reopen. A result never clears a cliff, a rib or the trees.</p>`)}
        ${step(2, t.check.ok, 'Lay out the line', `<p>Summit Station → Kestrel Chutes → Spruce Glades → Cache Road → Base Lodge. Start from a line below, then move its markers.</p>${presets(app)}${routeCheck(app)}`)}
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
          `<p>Tomas brings the sled to anyone who is hurt. Ines can stage the snowcat at <b>Timberline Cache</b> to shorten the ride to the Base Aid Station.</p>
          <div class="choice" role="group" aria-label="Snowcat staging">
            ${button('stage', 'Stage at Timberline Cache', { data: { staged: '1', cam: 'ines' }, selected: decision === 'staged', reason: app.sim.checkSnowcatDecision(true), icon: 'snowcat' })}
            ${button('stage', 'Leave at Base Lodge', { data: { staged: '0', cam: 'ines' }, selected: decision === 'base', reason: app.sim.checkSnowcatDecision(false), icon: 'snowcat' })}
          </div>`,
        )}
      </ol>
      ${button('tour-meet', 'Meet the Group at Summit', { primary: true, icon: 'group', reason: tour.checkMeetGroup() })}
      ${t.check.connected && !t.check.ok ? '<p class="panel__note">You can meet the group with a closed sector on the line, but you cannot lead out until you reroute or it opens.</p>' : ''}
      <p class="panel__note">${app.touch ? 'Tap <b>Field</b>, top right,' : 'Press <kbd>M</kbd>'} to see the same markers on the mountain. They are in the same places in both views.</p>
    </div>`}
  </aside>`;
}

// --- the summit ----------------------------------------------------------------

export function tourMusterPanel(app: App, min = false): string {
  const tour = app.tour;
  if (!tour) return '';
  const t = tourOf(app);
  const count = t.guests.length;
  const leadOut = tour.checkLeadOut();
  const blocked = t.beaconsChecked && !t.check.ok;
  const next = !t.beaconsChecked ? 'Next: check beacons' : leadOut ? 'Held at the summit' : 'Ready: lead out';
  return `<aside class="panel panel--briefing panel--tour panel--muster${min ? ' is-min' : ''}" aria-label="Your group">
    <header class="panel__head"><div><h2>Summit Station · your group</h2><span class="chip">${min ? esc(next) : `${count} guests · Moxie sweeping`}</span></div><div class="panel__btns">${panelToggle(min)}</div></header>
    ${markerPin(app)}
    ${min ? '' : `<div class="panel__scroll">
      <p class="panel__note">You are in front, the guests are lined up behind you, and <b>Moxie</b> sits behind the last guest. Nobody moves until you lead out.</p>
      ${roster(app, true)}
      ${button('tour-beacons', t.beaconsChecked ? `Beacons: ${count} of ${count} carrying` : 'Check beacons', { icon: 'beacon', selected: t.beaconsChecked, reason: t.beaconsChecked ? null : tour.checkBeacons(), hint: t.beaconsChecked ? 'confirmed at the summit' : 'every guest, before anyone drops in' })}
      <p class="panel__note">A beacon is carried equipment. It is what the Echo Probe listens for if someone is buried. It does not show where a guest is.</p>
      ${blocked ? `<div class="rcheck rcheck--closed" role="status"><div class="rcheck__top"><span>The marked line is not open</span><b class="no">${ICON.cross}Hold</b></div><p class="panel__note">${esc(t.check.issues[0]?.text ?? '')}. Reroute below, or hold the group here and finish the control work on the map.</p></div>${presets(app)}` : ''}
      ${button('tour-lead-out', 'Lead Out', { primary: true, icon: 'follow', reason: leadOut, hint: leadOut ? undefined : 'the group drops in behind you' })}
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
      ${roster(app, false)}
      <div class="panel__actions">${button('tour-hold', 'Hold / Regroup', { icon: 'hold', small: true, reason: tour.checkHold() })}${button('tour-follow', 'Follow Me', { icon: 'follow', small: true, reason: tour.checkFollow() })}</div>
      <h3>Marked line <small>move a marker if the plan has changed</small></h3>
      ${routeCheck(app)}
    </div>`}
  </aside>`;
}

/** Hold / Regroup and Follow Me for a keyboard: two buttons above the ability bar, each with its key. */
export function tourCommands(app: App): string {
  const tour = app.tour;
  const s = app.sim.state;
  if (!tour || (s.phase !== 'tour' && s.phase !== 'incident')) return '';
  const cmd = (act: string, key: string, label: string, icon: IconName, reason: string | null, urgent: boolean): string =>
    `<button type="button" class="cmd${reason ? ' cmd--locked' : ''}${urgent ? ' cmd--urgent' : ''}" data-act="${act}"${reason ? ' aria-disabled="true"' : ''} aria-label="${esc(label)} (${key})${reason ? `. ${esc(reason)}` : ''}"><kbd>${key}</kbd>${ICON[icon]}<span>${esc(label)}</span></button>`;
  const t = tourOf(app);
  const hold = tour.checkHold();
  const follow = tour.checkFollow();
  const gathered = !!t.hold && t.order === 'hold' && t.hold.gathered >= t.hold.of && s.phase === 'tour';
  return `<div class="cmds" role="group" aria-label="Group commands">${cmd('tour-hold', 'R', 'Hold / Regroup', 'hold', hold, !!t.alert && !t.alert.held)}${cmd('tour-follow', 'T', 'Follow Me', 'follow', follow, gathered && !follow)}</div>`;
}

/** The same two commands as thumb buttons, beside the action button. */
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
  return `${holdButton}${qt('tour-follow', 'Follow Me', 'Follow', 'follow', follow, gathered && !follow)}`;
}

/** What needs the Lead's attention right now: a missing guest first, then anyone starting to go wrong. */
export function tourNotices(app: App): string {
  const s = app.sim.state;
  const t = s.tour;
  if (!t || (s.phase !== 'tour' && s.phase !== 'incident')) return '';
  const out: string[] = [];
  if (t.alert) {
    const where = t.hold?.name ?? '';
    const held = t.alert.held ? `The group is holding ${where.startsWith('where') || where.startsWith('on ') ? where : `at ${where}`}.` : `Tell the group where to wait: <b>Hold / Regroup</b>${app.touch ? '' : ' <kbd>R</kbd>'}.`;
    out.push(`<div class="hintline hintline--alert" role="alert" data-key="tour-alert">${ICON['moxie-search']}<span><b>${esc(t.alert.text)}</b> ${held}</span></div>`);
  }
  for (const w of t.warnings.slice(0, 2)) {
    out.push(`<div class="hintline hintline--warn" role="status" data-key="tw${w.id}">${ICON.group}<span>${esc(w.text)}</span></div>`);
  }
  if (t.offRoute && !t.alert) out.push(`<div class="hintline hintline--warn" role="status" data-key="tour-off">${ICON.flag}<span>You are off the marked line. The group follows your track, not the markers.</span></div>`);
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
  const z = app.sim.state.zones['kestrel-chutes'];
  const words = z.status === 'open' ? 'open' : z.status === 'closed' ? 'closed' : z.status === 'needs-recheck' ? 'needs recheck' : 'rechecked, closed';
  return `<span class="heli heli--${z.status === 'open' ? 'flyable' : z.status === 'closed' ? 'grounded' : 'standby'}">${ICON[z.status === 'open' ? 'check' : z.status === 'closed' ? 'cross' : 'query']}Kestrel Chutes ${words}</span>`;
}

/** The group's card in the crew strip: one pip per guest. */
export function tourGroupCard(app: App): { line: string; extra: string; cls: string; name: string } | null {
  const s = app.sim.state;
  const t = s.tour;
  if (!t || s.phase === 'briefing') return null;
  const pips = t.guests
    .map((g) => `<i class="${g.status === 'separated' ? '' : g.status === 'located' || g.status === 'awaiting-rescue' ? 'half' : 'on'}"></i>`)
    .join('');
  const line =
    s.phase === 'muster'
      ? t.beaconsChecked
        ? 'Ready at Summit Station'
        : 'Waiting at Summit Station'
      : t.hold && t.order === 'hold'
        ? `${t.hold.gathered >= t.hold.of ? 'Gathered' : `${t.hold.gathered} of ${t.hold.of} in`}: ${t.hold.name}`
        : t.headcount.withGroup > 0
          ? `Following · strung out ${Math.round(t.spread / 10) * 10} m`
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
  const how = (key: string, tap: string): string => (app.touch ? tap : key);
  const home = t.headcount.atLodge + t.headcount.handedOff;
  if (s.phase === 'tour') {
    const next = t.route.find((p) => !p.reached);
    const hold = t.order === 'hold' ? t.hold : null;
    const gathered = !!hold && hold.gathered >= hold.of;
    const far = hold ? dist(hold.pos, s.player.pos) : 0;
    const items: TourObjective[] = [];
    if (hold && far > 220) items.push({ done: false, text: `Go back to the group ${hold.name.startsWith('where') || hold.name.startsWith('on ') ? hold.name : `at ${hold.name}`}: ${Math.round(far / 10) * 10} m` });
    else if (hold) items.push({ done: gathered, text: gathered ? `Everyone is in at ${hold.name}` : `Wait for the group: ${hold.gathered} of ${hold.of} in at ${hold.name}` });
    if (hold) items.push({ done: false, text: how('Call them on: Follow Me (T)', 'Call them on: tap Follow') });
    if (next) items.push({ done: false, text: `${how('Ride the marked line (G)', 'Ride the Line')} to ${next.name}: ${Math.round(dist(next.pos, s.player.pos) / 10) * 10} m` });
    for (const w of t.warnings) items.push({ done: false, text: `${w.text}. ${how('Hold / Regroup (R) calls them back', 'Tap Hold to call them back')}` });
    items.push({ done: home === t.headcount.total, text: `Headcount at Base Lodge: ${home} of ${t.headcount.total} accounted for` });
    const title = hold ? (gathered ? `Group gathered: ${hold.name}` : `Regrouping: ${hold.name}`) : next ? `Leading the group to ${next.name}` : 'Bring everyone in to Base Lodge';
    return { title, items, extra: '' };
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
    return { title: alert?.kind === 'avalanche' ? `Slide in Kestrel Chutes: ${names || 'guests'} missing` : `Missing from the group: ${names || 'a guest'}`, items, extra: '' };
  }
  return null;
}

// --- storm board and debrief -----------------------------------------------------

/** The top of the briefing for a tour seed: the same board, with the tour's own heading and summary. */
export function tourBoardIntro(app: App): string {
  const t = tourOf(app);
  return `<h1 id="board-title" tabindex="-1">Kestrel to the Cache</h1>
      <p class="board__lead">An in-bounds guided backcountry tour. <b>${t.guests.length} guests</b> follow the line you mark from Summit Station through Kestrel Chutes and Spruce Glades, out along Cache Road to Base Lodge. You lead, <b>Moxie</b> sweeps behind the last guest, and <b>Tomas</b> is on call with the sled. It ends with a headcount, not a stopwatch.</p>`;
}

export function tourBoardControls(app: App): string {
  return app.touch
    ? '<p class="board__controls"><b>Map</b> to mark the line: pick a marker, tap the mountain · left thumb on the stick to lead · <b>Hold</b> and <b>Follow</b> beside the action button talk to the group · <b>Tools</b> holds every ability</p>'
    : '<p class="board__controls"><kbd>WASD</kbd>/<kbd>arrows</kbd> lead · <kbd>R</kbd> Hold / Regroup · <kbd>T</kbd> Follow Me · <kbd>G</kbd> ride the marked line · <kbd>E</kbd> interact · <kbd>1</kbd>–<kbd>8</kbd> abilities · <kbd>M</kbd> map · <kbd>Space</kbd> pause</p>';
}

export function tourDebriefSection(app: App): string {
  const d = app.sim.state.debrief?.tour;
  if (!d) return '';
  const list = (items: string[]): string => `<ul class="tourlist">${items.map((line) => `<li>${esc(line)}</li>`).join('')}</ul>`;
  const tone = (status: TourGuestStatus): string => (status === 'at-lodge' ? 'home' : status === 'handed-off' ? 'care' : 'out');
  return `<section class="debrief__tour">
    <h2>Headcount</h2>
    <ol class="roster roster--debrief" id="debrief-headcount">${d.headcount.map((g) => `<li class="guest guest--${tone(g.status)}"><span class="tick">${g.status === 'at-lodge' || g.status === 'handed-off' ? ICON.check : ICON.cross}</span><span class="guest__who"><b>${esc(g.name)}</b><small>${esc(g.how)}</small></span><span class="guest__status guest__status--${tone(g.status)}">${STATUS_WORDS[g.status]}</span></li>`).join('')}</ol>
    <h2>Guest experience</h2><p class="debrief__words">${esc(d.experience)}</p>
    <h2>Route and regroup choices</h2>${list([...d.route, ...d.regroups])}
    <h2>Incidents</h2>${d.incidents.length ? list(d.incidents) : '<p class="debrief__words">None. Nobody left the group and nobody was hurt.</p>'}
  </section>`;
}

/** A bar the group card and the tracker share: how many of the group are in at the regroup point. */
export function gatherBar(app: App): string {
  const t = app.sim.state.tour;
  if (!t || !t.hold || t.order !== 'hold') return '';
  return bar(t.hold.of > 0 ? t.hold.gathered / t.hold.of : 1, 'bar--teal', 'Group gathered');
}
