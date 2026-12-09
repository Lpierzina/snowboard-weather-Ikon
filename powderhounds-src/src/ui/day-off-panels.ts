import type { App } from '../app/app';
import { dayClock, DAY_OFF_LIMIT, DAY_OFF_LINES } from '../sim/day-off';
import type { DayOffLine, DayOffResult } from '../sim/day-off';
import { findLiftRider } from '../sim/lifts';
import { DEFAULT_SEED } from '../sim/scenario';
import { SNOW } from '../sim/snow';
import { esc } from './morph';
import { button } from './panels';
import { brakeButton, hikeDeckButton, kmh } from './playground-panels';

function runFacts(run: DayOffResult): string {
  return `<dl class="stats">
    <div><dt>Distance</dt><dd>${Math.round(run.distance).toLocaleString()} m</dd></div>
    <div><dt>Top speed</dt><dd>${kmh(run.topSpeed)} km/h</dd></div>
    <div><dt>Clean carves</dt><dd>${run.cleanCarves}</dd></div>
    <div><dt>Best carve radius</dt><dd>${run.bestCarve === null ? '—' : `${Math.round(run.bestCarve)} m`}</dd></div>
    <div><dt>Snow</dt><dd>${esc(SNOW[run.snow].label)}</dd></div>
    <div><dt>Falls</dt><dd>${run.falls || 'Clean run'}</dd></div>
  </dl>`;
}

export function dayOffPanel(app: App): string {
  const sim = app.dayOff!;
  const day = sim.day;
  const current = day.line ? DAY_OFF_LINES[day.line] : null;
  const player = sim.state.player;
  const finish = sim.checkFinishDay() ? '' : button('day-finish', 'Finish the day', { small: true });
  const interact = !app.touch && !app.playingMoxie ? sim.currentInteraction() : null;
  const boarding = interact?.id === 'board-lift' ? button('interact', interact.label, {
    small: true, primary: true, reason: interact.reason, hint: app.controllerActive ? 'A' : 'E',
  }) : '';
  const transit = findLiftRider(sim.state.lifts, 'lead');
  const last = day.results.at(-1);
  const padHint = app.controllerActive && !app.padHud && !app.playingMoxie
    ? '<p class="panel__note">Press ↑ on the D-pad to browse day-off controls.</p>' : '';
  const pick = (day.stage === 'choose-line' || (day.stage === 'riding' && !day.lineReached)) && !app.playingMoxie;
  let headline: string;
  let detail: string;
  switch (day.stage) {
    case 'base':
      headline = 'First Tracks — Take the First Chair';
      detail = transit ? 'In line with Moxie. Summit Express will board when you reach the terminal.'
        : 'Meet Moxie at Summit Express, then board for Summit Station.';
      break;
    case 'ascending':
      headline = day.firstSummit ? 'Uphill with Moxie' : 'First chair of the day';
      detail = transit?.passenger ? 'The mountain is opening up below. Moxie will meet you off the tracked shuttle.'
        : 'You’re off the lift. Wait here for Moxie’s tracked shuttle.';
      break;
    case 'choose-line':
      headline = 'Choose a downhill line';
      detail = 'Follow the signs and find your own turns on open terrain.';
      break;
    case 'riding':
      headline = current?.name ?? 'Ride the mountain';
      detail = `${day.lineReached ? 'Head for the Base Lodge runout' : 'Head toward your selected line'} · ${Math.round(day.current?.distance ?? 0)} m ridden · ${kmh(player.ride?.speed ?? 0)} km/h`;
      break;
    case 'run-complete':
      headline = `Run ${day.results.length} of ${DAY_OFF_LIMIT} complete`;
      detail = `${DAY_OFF_LINES[last!.line].name} · ${last!.weather} · ${dayClock(last!.hour)}`;
      break;
    default: return '';
  }
  const lines = pick ? `<div class="day-off__lines" role="group" aria-label="Downhill lines">${(Object.keys(DAY_OFF_LINES) as DayOffLine[]).map((id) =>
    button('day-line', DAY_OFF_LINES[id].name, { small: true, selected: day.line === id, reason: sim.checkLine(id), hint: DAY_OFF_LINES[id].detail, data: { id } })).join('')}</div>` : '';
  return `<section class="tracker day-off" aria-label="Day Off &amp; First Tracks">
    <div class="tracker__row"><div class="tracker__head"><b>${esc(headline)}</b><span class="tracker__now">${esc(detail)}</span></div></div>
    <div class="day-off__body">
      ${day.intro ? `<p>“Morning, Lead. You’re off duty today. First chair is yours. Enjoy the fresh snow!” <span>— Dispatch</span></p>${button('day-intro', 'Dismiss intro', { small: true })}` : ''}
      ${lines}
      ${day.stage === 'run-complete' && last ? runFacts(last) : ''}
      ${day.stage === 'run-complete' && !boarding ? '<p>Return to Summit Express for another run, or finish at the lodge.</p>' : ''}
      ${boarding || finish ? `<div class="sheet__row">${boarding}${finish}</div>` : ''}
      <p class="panel__note">Moxie · ${esc(sim.state.moxie.cue)}</p>
      ${padHint}
    </div>
  </section>`;
}

export function dayOffDeck(app: App): string {
  const action = app.sim.currentInteraction();
  return `<div class="deck" role="toolbar" aria-label="Free riding">
    <div class="deck__quick">${switchButton(app)}${app.sim.canHike() ? hikeDeckButton(app) : ''}</div>
    <div class="deck__main">${action ? button('interact', action.label, { primary: true, reason: action.reason }) : ''}${brakeButton(app)}</div>
  </div>`;
}

function switchButton(app: App): string {
  return button('switch-character', 'Play Moxie', { small: true, reason: app.sim.characterSwitchBlock() });
}

export function dayOffDebrief(app: App): string {
  const day = app.dayOff!.day;
  return `<div class="overlay overlay--debrief" role="dialog" aria-modal="true" aria-labelledby="debrief-title"><div class="debrief">
    <header class="debrief__head"><div><p class="board__kicker">Day Off &amp; First Tracks · ${esc(app.seed)}</p><h1 id="debrief-title">That’s a day on the mountain</h1><p>${esc(day.endReason)}</p></div>
      <div class="debrief__total"><b>${day.results.length}/${DAY_OFF_LIMIT}</b><span>Runs complete</span></div></header>
    <div class="debrief__again">${button('restart', 'Take first chair again', { primary: true, data: { seed: app.seed } })}${button('restart', 'Scenario board', { data: { seed: DEFAULT_SEED } })}</div>
    ${day.results.map((run, i) => `<section><h2>Run ${i + 1} · ${esc(DAY_OFF_LINES[run.line].name)}</h2><p>${esc(run.weather)} · ${dayClock(run.hour)}</p>${runFacts(run)}</section>`).join('')}
  </div></div>`;
}
