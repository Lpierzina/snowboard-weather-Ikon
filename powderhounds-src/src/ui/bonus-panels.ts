// HUD markup for the bonus run a clean tour can earn: the invitation on the debrief, the lift transfer in the
// tracker, the two decisions at the top of a lift, and the result. Like tour-panels.ts, everything here reads
// shared state and returns a string. The tour's own debrief is never rewritten from here.

import type { App } from '../app/app';
import { dist } from '../sim/geometry';
import type { LiftId, LiftStatus } from '../sim/lifts';
import { BOARD_RANGE, findLiftRider, LIFTS, LIFT_IDS, liftAccepting } from '../sim/lifts';
import { MANAGED_ZONE_IDS, ZONES } from '../sim/resort';
import type { BonusRunState } from '../sim/types';
import { characterColor, GUEST_COLORS } from '../game/characters/manifest';
import type { IconName } from './icons';
import { ICON } from './icons';
import { esc } from './morph';
import { padGlyph } from './gamepad-panels';
import { bar, button, statusChip } from './panels';
import type { TourObjective } from './tour-panels';
import { metresText } from '../sim/units';

export const BONUS_TITLE = 'TOUR COMPLETED — BONUS RUN UNLOCKED';

const LIFT_WORDS: Record<LiftStatus, string> = {
  closed: 'Closed',
  ready: 'Ready',
  running: 'Running',
  closing: 'Clearing the line',
  suspended: 'On hold',
  'out-of-service': 'Out of service',
};

/** Where each run starts, for the heading over the word to drop in. */
const TOP_NAME: Record<LiftId, string> = {
  'summit-express': 'Summit Station',
  'kestrel-tow': 'Kestrel Tow upper terminal',
  'boulder-tow': 'Boulder Tow upper terminal',
};

type BonusOption = { id: LiftId; name: string; description: string; reason: string | null };

const bonusOf = (app: App): BonusRunState | null => app.bonus;
const options = (app: App): BonusOption[] => app.tour?.bonusOptions() ?? [];
/** A reason as the simulation words it, closed off as a sentence. */
const stop = (text: string): string => (/[.!?]$/.test(text) ? text : `${text}.`);
const sentence = (text: string): string => text.charAt(0).toUpperCase() + text.slice(1);

/** The stages in which the group is out on the hill for the bonus run. */
export function bonusActive(app: App): boolean {
  const stage = bonusOf(app)?.stage;
  return app.sim.state.phase !== 'debrief' && (stage === 'transfer' || stage === 'summit' || stage === 'tow-top' || stage === 'descent');
}

/** Between the invitation and the descent: the group is being moved by lift, or is waiting at the top for the call. */
export function bonusTransit(app: App): boolean {
  const stage = bonusOf(app)?.stage;
  return app.sim.state.phase === 'tour' && (stage === 'transfer' || stage === 'summit' || stage === 'tow-top');
}

/** What the status bar calls the phase while a bonus run is on. Null leaves the tour's own name for it. */
export function bonusPhaseName(app: App): string | null {
  const b = bonusOf(app);
  if (!b || !bonusActive(app)) return null;
  // The narrow status bar shares space with the headcount. The tracker has the full objective.
  if (app.layout !== 'wide') return 'Bonus run';
  if (b.stage === 'transfer') return b.liftId ? `Bonus run · to ${LIFTS[b.liftId].name}` : 'Bonus run';
  if (b.stage === 'summit') return 'Bonus run · Summit Station';
  if (b.stage === 'tow-top') return b.route ? `Bonus run · ${TOP_NAME[b.route]}` : 'Bonus run';
  return 'Bonus run · leading the group';
}

/** One lift as it stands: its status in words, why it is not loading, and who is waiting for it or riding it. */
function liftDetail(app: App, id: LiftId): { ok: boolean; words: string; detail: string } {
  const op = app.sim.state.lifts[id];
  const waiting = op.queue.length;
  const riding = op.passengers.length;
  const parts = [op.reason, waiting ? `${waiting} waiting to load` : '', riding ? `${riding} on the line` : ''].filter(Boolean);
  return { ok: liftAccepting(op), words: LIFT_WORDS[op.status], detail: parts.join(' · ') };
}

/** The weather, the managed terrain and the three lifts, as the simulation has them this moment. */
function conditions(app: App): string {
  const s = app.sim.state;
  const w = s.weather;
  const gust = w.gustKmh && w.gustKmh >= 5 ? `, gusting ${Math.round(w.windKmh + w.gustKmh)}` : '';
  const zones = MANAGED_ZONE_IDS.map((id) => `<li data-key="bz-${id}" data-zone="${id}" data-status="${s.zones[id].status}"><span>${esc(ZONES[id].name)}</span>${statusChip(app, id)}</li>`).join('');
  const lifts = LIFT_IDS.map((id) => {
    const l = liftDetail(app, id);
    return `<li class="bonus__lift" data-key="bl-${id}" data-lift="${id}" data-status="${s.lifts[id].status}"><span class="bonus__row"><b>${esc(LIFTS[id].name)}</b><span class="chip chip--${l.ok ? 'open' : 'closed'}">${ICON[l.ok ? 'ring' : 'cross']}${l.words}</span></span>${l.detail ? `<small>${esc(l.detail)}</small>` : ''}</li>`;
  }).join('');
  return `<div class="bonus__now" id="bonus-conditions">
    <h3>Right now <small>weather, terrain and lifts as they stand</small></h3>
    <p class="bonus__wx" id="bonus-weather">${ICON.wind}<span><b>${esc(w.label)}</b> · wind ${Math.round(w.windKmh)} km/h${gust} · visibility ${Math.round(w.visibility * 100)}%</span></p>
    <div class="bonus__cols">
      <ul class="bonus__list" id="bonus-terrain" aria-label="Terrain">${zones}</ul>
      <ul class="bonus__list" id="bonus-lifts" aria-label="Lifts">${lifts}</ul>
    </div>
  </div>`;
}

/** The three runs and whether each can be led right now, with the simulation's reason when it cannot. Read, not pressed. */
function routeList(app: App): string {
  const rows = options(app).map((o) => {
    const open = o.reason === null;
    return `<li class="gate gate--${open ? 'open' : 'closed'}" data-key="br-${o.id}" data-route="${o.id}" data-open="${open}"><span class="gate__name"><b>${esc(o.name)}</b><span class="chip chip--${open ? 'open' : 'closed'}">${ICON[open ? 'ring' : 'cross']}${open ? 'Available' : 'Not available'}</span></span><small>${esc(o.description)}${open ? '' : `. ${esc(stop(sentence(o.reason ?? '')))}`}</small></li>`;
  });
  return rows.length ? `<h3>Runs from the top <small>chosen at Summit Station, with everyone there</small></h3><ul class="gates bonus__routes" id="bonus-routes" aria-label="Bonus runs">${rows.join('')}</ul>` : '';
}

/** Every guest by name, each with where they are: the headcount the invitation rests on. */
function guestList(app: App): string {
  const guests = app.sim.state.tour?.guests ?? [];
  return `<ul class="bonus__guests" id="bonus-guests" aria-label="Headcount: every guest">${guests
    .map((g) => {
      const home = g.status === 'at-lodge' || g.status === 'handed-off';
      const outfit = g.outfit % GUEST_COLORS.length;
      return `<li class="bonus__guest${home ? '' : ' bonus__guest--out'}" data-key="bg-${g.id}"><span class="guest__dot" aria-hidden="true" style="background-color:${characterColor(outfit)};background-image:var(--portrait-guest-${outfit})"></span><b>${esc(g.name)}</b><span class="tick">${home ? ICON.check : ''}</span><span class="bonus__sr">${home ? (g.status === 'at-lodge' ? 'at Base Lodge' : 'in patrol care') : 'not in yet'}</span></li>`;
    })
    .join('')}</ul>`;
}

function countBadge(done: number, total: number, label: string): string {
  return `<div class="bonus__count${done >= total ? ' is-full' : ''}" id="bonus-headcount" role="img" aria-label="Headcount: ${done} of ${total} ${esc(label)}"><b>${done}<i>/</i>${total}</b><span>${esc(label)}</span></div>`;
}

// --- the debrief ---------------------------------------------------------------

/**
 * The bonus run's part of the debrief, above the replay buttons. If a clean party cannot go, say why;
 * tours that did not qualify or already declined still show their normal debrief.
 */
export function bonusDebriefSection(app: App): string {
  const b = bonusOf(app);
  const t = app.sim.state.tour;
  if (!b || !t || app.sim.state.phase !== 'debrief') return '';
  if (b.stage === 'unavailable') {
    return `<section class="debrief__bonus bonus bonus--result" id="debrief-bonus" data-stage="unavailable" aria-labelledby="bonus-title">
      <header class="bonus__head"><div><p class="board__kicker">Original tour complete</p><h2 class="bonus__title" id="bonus-title">Another run is not available</h2></div></header>
      <p class="debrief__words" id="bonus-note">${esc(b.note)}</p>
      ${conditions(app)}
    </section>`;
  }
  if (b.stage === 'offered') {
    const home = t.headcount.atLodge + t.headcount.handedOff;
    const lift = options(app).find((o) => o.id === 'summit-express');
    const pad = app.controllerActive ? `<p class="panel__note bonus__pad">${padGlyph('A')} Select · ${padGlyph('B')} Finish Tour</p>` : '';
    return `<section class="debrief__bonus bonus bonus--offered" id="debrief-bonus" data-stage="offered" aria-labelledby="bonus-title">
      <header class="bonus__head">
        <div><p class="board__kicker">All ${t.headcount.total} guests accounted for at Base Lodge</p><h2 class="bonus__title" id="bonus-title">${BONUS_TITLE}</h2></div>
        ${countBadge(home, t.headcount.total, 'guests in')}
      </header>
      <h3>One more ride?</h3>
      <p class="debrief__words" id="bonus-note">${esc(b.note)}</p>
      ${guestList(app)}
      <div class="bonus__actions" role="group" aria-label="Bonus run">
        ${button('bonus-accept', 'Take Another Run', { primary: true, icon: 'ski', data: { 'pad-default': '' }, reason: lift?.reason ?? null, hint: lift?.reason ? undefined : `the whole group, up Summit Express · ${app.sim.state.weather.label.toLowerCase()}` })}
        ${button('bonus-decline', 'Finish Tour', { icon: 'check', hint: 'everyone stays at Base Lodge' })}
      </div>
      ${pad}
      ${conditions(app)}
      ${routeList(app)}
      <p class="panel__note">The debrief below is already on the record. Another run does not change its scores, its rank or its headcount.</p>
    </section>`;
  }
  if (b.stage === 'complete' || b.stage === 'returned') {
    const h = t.headcount;
    const run = b.route ? options(app).find((o) => o.id === b.route) : null;
    const done = b.stage === 'complete';
    const rows: [string, string][] = [
      ['Result', done ? 'Bonus run complete' : 'Returned to Base Lodge'],
      ['Run', run ? `${run.name} · ${run.description}` : 'No run was led: the group turned back before the chair'],
      ['Headcount', `${h.atLodge} of ${h.total} at Base Lodge${h.handedOff ? ` · ${h.handedOff} in patrol care` : ''}`],
    ];
    return `<section class="debrief__bonus bonus bonus--result bonus--${b.stage}" id="debrief-bonus" data-stage="${b.stage}" aria-labelledby="bonus-title">
      <header class="bonus__head">
        <div><p class="board__kicker">Bonus run · after the tour</p><h2 class="bonus__title" id="bonus-title">${done ? 'Bonus run complete' : 'Bonus run: safe return to Base Lodge'}</h2></div>
        ${countBadge(h.atLodge + h.handedOff, h.total, 'guests in')}
      </header>
      <p class="debrief__words" id="bonus-note">${esc(b.note)}</p>
      <dl class="stats" id="bonus-result">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${esc(v)}</dd></div>`).join('')}</dl>
      <p class="panel__note">Everything below is the original tour, as it was recorded before the bonus run: its headline, scores, rank and headcount are unchanged.</p>
    </section>`;
  }
  return '';
}

/** Changes whenever the debrief has a different bonus section on it, so the HUD can put the focus back on its main button. */
export function bonusDebriefKey(app: App): string {
  const stage = bonusOf(app)?.stage;
  return stage === 'offered' || stage === 'complete' || stage === 'returned' ? stage : '';
}

// --- the decisions at the top ----------------------------------------------------

function headcountLine(b: BonusRunState, where: string): string {
  return `<div class="bonus__gather" role="status"><div class="bonus__row">${ICON.group}<span>Headcount</span><b id="bonus-gathered">${b.gathered} of ${b.total} ${esc(where)}</b></div>${bar(b.total > 0 ? b.gathered / b.total : 1, 'bar--teal', 'Group gathered')}</div>`;
}

const pauseButton = (app: App): string => button('pause', 'Pause', { small: true, icon: 'pause', hint: app.controllerActive ? 'Menu' : app.touch ? undefined : 'Space' });
const playMoxieButton = (app: App): string => button('bonus-play-moxie', 'Play as Moxie', {
  small: true, icon: 'moxie-search', reason: app.checkSwitch(),
  hint: 'Stay near the upper terminal while the group waits',
});

/**
 * The call at the top of a lift, as a dialog the game waits behind: which run from Summit Station, or the word to
 * drop in from a tow. Changing to Moxie sets the decision aside without sending the group anywhere.
 */
export function bonusDecisionOverlay(app: App): string {
  const b = bonusOf(app);
  const stage = app.bonusDecision;
  if (!b || !stage) return '';
  const s = app.sim.state;
  const waiting = b.gathered < b.total ? `Waiting for the group: ${b.gathered} of ${b.total} in` : null;
  const moxie = `<p class="panel__note bonus__moxie" id="bonus-moxie">${ICON['moxie-search']}<span><b>Moxie</b> ${esc(s.moxie.cue)}</span></p>`;
  if (stage === 'summit') {
    const list = options(app);
    const first = list.find((o) => !waiting && o.reason === null)?.id ?? list[0]?.id;
    const runs = list.map((o) => {
      const tow = o.id === 'summit-express' ? null : liftDetail(app, o.id);
      const hint = `${o.description}${tow ? ` · ${LIFTS[o.id].name}: ${tow.words.toLowerCase()}` : ''}`;
      return button('bonus-route', o.name, { data: { id: o.id, ...(o.id === first ? { 'pad-default': '' } : {}) }, icon: o.id === 'summit-express' ? 'ski' : 'flag', hint, reason: waiting ?? o.reason });
    });
    return `<div class="overlay overlay--bonus" role="dialog" aria-modal="true" aria-labelledby="bonus-summit-title" data-stage="summit"><div class="sheet bonus bonus--decision">
      <header class="bonus__head"><div><p class="board__kicker">Bonus run · Summit Station</p><h2 class="bonus__title" id="bonus-summit-title">Which run, Lead?</h2></div>${countBadge(b.gathered, b.total, 'at the top')}</header>
      <p id="bonus-note">${esc(b.note)}</p>
      ${headcountLine(b, 'at Summit Station')}
      ${moxie}
      <div class="choice" id="bonus-choices" role="group" aria-label="Bonus runs">${runs.join('')}</div>
      ${conditions(app)}
      <div class="sheet__row">
        ${button('bonus-cancel', 'Return to Base Lodge', { small: true, icon: 'check', hint: 'no bonus run: everyone rides the Summit Descent home', reason: app.tour?.checkCancelBonus() })}
        ${playMoxieButton(app)}
        ${pauseButton(app)}
      </div>
      <p class="sheet__note">The group holds here until you choose. A run that reads Not available says why, and the lifts above are as they stand this moment.</p>
    </div></div>`;
  }
  const run = b.route ? options(app).find((o) => o.id === b.route) : null;
  const blocked = waiting ?? app.tour?.checkLeadBonusOut() ?? null;
  return `<div class="overlay overlay--bonus" role="dialog" aria-modal="true" aria-labelledby="bonus-tow-title" data-stage="tow-top"><div class="sheet bonus bonus--decision">
    <header class="bonus__head"><div><p class="board__kicker">Bonus run · ${esc(b.route ? TOP_NAME[b.route] : 'upper terminal')}</p><h2 class="bonus__title" id="bonus-tow-title">${esc(run?.name ?? 'The run')}: ready to drop in</h2></div>${countBadge(b.gathered, b.total, 'at the top')}</header>
    <p id="bonus-note">${esc(b.note)}</p>
    ${headcountLine(b, 'off the tow')}
    ${moxie}
    ${run ? `<p class="panel__note">${esc(run.description)}. Patrol has marked known hazards on the route. Use Hold / Regroup, Follow Me, and Slow the Pace to keep the group together.</p>` : ''}
    ${button('bonus-lead-out', 'Lead Out', { primary: true, icon: 'follow', data: { 'pad-default': '' }, reason: blocked, hint: blocked ? undefined : 'the group drops in behind you' })}
    ${blocked && !waiting ? '<p class="panel__note">The group holds at the terminal until the run can be led. Nobody is sent down a line that is not open.</p>' : ''}
    ${conditions(app)}
    <div class="sheet__row">${playMoxieButton(app)}${pauseButton(app)}</div>
  </div></div>`;
}

// --- the transfer, in the tracker ------------------------------------------------

type LeadStep = 'approach' | 'queued' | 'riding' | 'returning' | 'top' | 'recovering';

/** Where the Lead is in a lift transfer, worked out from the lift network the HUD already reads. */
function leadStep(app: App, id: LiftId): LeadStep {
  const s = app.sim.state;
  const ride = findLiftRider(s.lifts, 'lead');
  if (ride?.passenger) return ride.passenger.returning ? 'returning' : 'riding';
  if (ride) return 'queued';
  if (app.bonusWaypoint()) return 'approach';
  // The lift crew has the group and the Lead is off the line: up at the terminal, or set back down by a lift that stopped.
  return dist(s.player.pos, LIFTS[id].top) < BOARD_RANGE ? 'top' : 'recovering';
}

/**
 * Calling the bonus run off while the group is still walking to a lift. Before the chair that is done at the Base
 * Lodge plaza; before a tow, from Summit Station by the Summit Descent. Empty when the simulation has no such call to offer.
 */
export function bonusCancelButton(app: App, compact = false): string {
  const b = bonusOf(app);
  if (!b || app.sim.state.phase !== 'tour' || b.stage !== 'transfer' || !b.liftId || leadStep(app, b.liftId) !== 'approach') return '';
  const reason = app.tour?.checkCancelBonus();
  return b.liftId === 'summit-express'
    ? button('bonus-cancel', 'Finish at Base Lodge', { small: true, icon: 'check', hint: compact ? undefined : 'calls the bonus run off: from the plaza, with everyone there', reason })
    : button('bonus-cancel', 'Return to Base Lodge', { small: true, icon: 'check', hint: compact ? undefined : 'no tow: from Summit Station, everyone rides the Summit Descent home', reason });
}

/** The bonus run's objectives while it has its own: the walk to the lift, the ride, and the wait at the top. */
export function bonusObjectives(app: App): { title: string; items: TourObjective[]; extra: string } | null {
  const tour = app.tour;
  const s = app.sim.state;
  const b = bonusOf(app);
  if (!tour || !b || s.phase !== 'tour') return null;
  const key = (keys: string, pad: string, tap: string): string => (app.controllerActive ? pad : app.touch ? tap : keys);
  const moxie = `Moxie: ${s.moxie.cue}`;
  if (b.stage === 'summit' || b.stage === 'tow-top') {
    const summit = b.stage === 'summit';
    return {
      title: summit ? 'Bonus run: your call at Summit Station' : 'Bonus run: ready at the top of the tow',
      items: [
        { done: b.gathered >= b.total, text: `Headcount at the top: ${b.gathered} of ${b.total}` },
        { done: false, text: summit ? 'Choose the run, or return to Base Lodge' : 'Lead out when you are ready' },
      ],
      extra: '',
    };
  }
  if (b.stage !== 'transfer' || !b.liftId) return null;
  const lift = LIFTS[b.liftId];
  const op = s.lifts[b.liftId];
  const step = leadStep(app, b.liftId);
  const waiting = op.queue.filter((r) => r !== 'lead').length;
  const riding = op.passengers.filter((p) => p.rider !== 'lead').length;
  const service = liftAccepting(op) ? null : `${lift.name} is ${LIFT_WORDS[op.status].toLowerCase()}${op.reason ? `: ${op.reason}` : ''}`;
  const note = `<p class="tracker__note" id="bonus-tracker-note">${esc(b.note)}</p>`;
  const items: TourObjective[] = [];
  if (step === 'approach') {
    const next = app.bonusWaypoint();
    const far = next ? dist(next.pos, s.player.pos) : 0;
    const near = far < BOARD_RANGE;
    const action = next?.retreat ? 'Walk Back' : 'Go to the Lift';
    const go = `${key(' (G goes there)', ` (D-pad ↑ → ${action})`, ` (${action} takes you there)`)}: ${metresText(far, 5)}`;
    if (next?.retreat) {
      if (service) items.push({ done: false, text: `${service}. It may reopen` });
      items.push({ done: near, text: near ? `Back at ${next.name} with the group` : `Or walk the group back to ${next.name}${go}` });
      items.push({ done: false, optional: true, text: lift.id === 'summit-express' ? 'Finish at Base Lodge ends the bonus run there' : 'Return to Base Lodge takes everyone down the Summit Descent' });
      items.push({ done: false, optional: true, text: moxie });
      return { title: `Bonus run: ${lift.name} is not loading`, items, extra: note + bonusCancelButton(app) };
    }
    const interaction = tour.currentInteraction();
    const why = interaction && !interaction.ok && !/^Headcount/.test(interaction.reason) ? `: ${interaction.reason}` : '';
    const hold = s.tour?.order === 'hold' ? s.tour.hold : null;
    if (service) items.push({ done: false, text: `${service}. Wait for it to reopen` });
    items.push({ done: near, text: near ? `At ${lift.name} loading` : `Walk the group to ${lift.name} loading${go}` });
    if (hold) items.push({ done: false, text: `The group is holding ${hold.name.startsWith('where') || hold.name.startsWith('on ') ? hold.name : `at ${hold.name}`}. ${key('Follow Me (T)', 'Follow Me (Y)', 'Tap Follow')} brings them on` });
    items.push({ done: b.gathered >= b.total, text: `Headcount in the loading area: ${b.gathered} of ${b.total}` });
    items.push({ done: false, text: `${key(`Board ${lift.name} (E)`, `Board ${lift.name} (A)`, `Board ${lift.name}: the Board lift button`)}${why}` });
    items.push({ done: false, optional: true, text: moxie });
    return { title: `Bonus run: lead the group to ${lift.name}`, items, extra: note + bonusCancelButton(app) };
  }
  const ride = findLiftRider(s.lifts, 'lead')?.passenger;
  const lead =
    step === 'queued'
      ? `In line for ${lift.name}${key(' (Esc steps out)', ' (B steps out)', '')}`
      : step === 'riding'
        ? `Riding ${lift.name}: ${Math.round(((ride?.elapsed ?? 0) / lift.duration) * 100)}% of the way up`
        : step === 'returning'
          ? `${lift.name} is bringing you back down to the loading station`
          : step === 'top'
            ? `You are at the top of ${lift.name}`
            : `Hold at ${lift.name} while the lift crew brings everyone back`;
  if (service) items.push({ done: false, text: service });
  items.push({ done: step === 'top', text: lead });
  items.push({ done: b.gathered >= b.total, text: `Group at the top: ${b.gathered} of ${b.total}${waiting ? ` · ${waiting} waiting to load` : ''}${riding ? ` · ${riding} on the lift` : ''}` });
  items.push({ done: step === 'top' && !s.moxie.shuttle && !s.moxie.aboard, text: moxie });
  const title = step === 'top' ? `Bonus run: regroup at the top of ${lift.name}` : step === 'recovering' || step === 'returning' ? `Bonus run: ${lift.name} has stopped` : `Bonus run: riding ${lift.name}`;
  return { title, items, extra: note };
}

/** The group card's line and bar while the group is being moved by lift. Null leaves the tour's own. */
export function bonusGroupLine(app: App): { line: string; bar: string } | null {
  const b = bonusOf(app);
  if (!b || b.stage !== 'transfer' || !b.liftId || app.sim.state.phase !== 'tour') return null;
  const where = leadStep(app, b.liftId) === 'approach' ? 'in the loading area' : `at the top of ${LIFTS[b.liftId].name}`;
  return { line: `${b.gathered} of ${b.total} ${where}`, bar: bar(b.total > 0 ? b.gathered / b.total : 1, 'bar--teal', 'Group gathered') };
}

/** The bonus run on the map's group panel: the stage in a line, the simulation's note, and the lifts as they stand. */
export function bonusRosterBlock(app: App): string {
  const b = bonusOf(app);
  if (!b || !bonusActive(app)) return '';
  const words: Record<string, [string, IconName]> = {
    transfer: [b.liftId ? `To ${LIFTS[b.liftId].name}` : 'Lift transfer', 'flag'],
    summit: ['Your call at Summit Station', 'group'],
    'tow-top': ['Ready at the top of the tow', 'group'],
    descent: ['Leading the group to Base Lodge', 'follow'],
  };
  const [label, icon] = words[b.stage] ?? ['Bonus run', 'flag'];
  const count = b.stage === 'descent' ? '' : `<b>${b.gathered} of ${b.total}</b>`;
  return `<h3>Bonus run <small>after the tour: the debrief is already recorded</small></h3>
    <div class="rcheck rcheck--ok bonus__status" id="bonus-status" data-stage="${b.stage}" role="status"><div class="rcheck__top"><span>${ICON[icon]}${esc(label)}</span>${count}</div><p class="panel__note">${esc(b.note)}</p></div>
    ${bonusCancelButton(app, true)}
    ${conditions(app)}`;
}
