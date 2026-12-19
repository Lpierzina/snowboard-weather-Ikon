import type { App } from '../app/app';
import type { RunNote } from '../app/day-off-store';
import { dayClock, DAY_OFF_LIMIT, DAY_OFF_LINES } from '../sim/day-off';
import type { DayOffLine, DayOffResult, DayOffState } from '../sim/day-off';
import type { DayOffRescueState } from '../sim/day-off-rescue';
import { recordedRuns } from '../sim/day-off-records';
import type { BestKind } from '../sim/day-off-records';
import { DAY_OFF_LINE_IDS, scoreRun } from '../sim/day-off-scoring';
import { findLiftRider } from '../sim/lifts';
import { DEFAULT_SEED } from '../sim/scenario';
import { clockText } from '../sim/scoring';
import { SNOW } from '../sim/snow';
import { TIMBERLINE_ID } from '../sim/timberline';
import { esc } from './morph';
import { button, otherScenarios } from './panels';
import { brakeButton, hikeDeckButton, jumpButton, kmh } from './playground-panels';
import { metres as metresWhole, toMetres } from '../sim/units';

const points = (n: number): string => Math.round(n).toLocaleString();
const metres = (units: number): string => `${metresWhole(units).toLocaleString()} m`;
const signed = (n: number): string => (n < 0 ? `−${points(-n)}` : `+${points(n)}`);

const BEST_LABEL: Record<BestKind, string> = {
  score: 'Best score',
  cleanScore: 'Best clean run',
  fastest: 'Fastest descent',
  topSpeed: 'Top speed',
  carves: 'Most clean carves',
  tightestCarve: 'Tightest carve',
  air: 'Biggest air',
};

/** A descent's time on the run's own clock, to the tenth. */
function descentTime(seconds: number): string {
  const tenths = Math.round(seconds * 10);
  return `${Math.floor(tenths / 600)}:${String(Math.floor(tenths / 10) % 60).padStart(2, '0')}.${tenths % 10}`;
}

/** Every jump that came back to the snow: pops off ordinary snow are measured here and score nothing. */
function airText(run: DayOffResult): string {
  if (!run.jumps) return '—';
  const landed = run.cleanLandings + run.roughLandings;
  if (!landed) return `${run.jumps} jumped, none landed`;
  return `${run.cleanLandings} clean${run.roughLandings ? ` · ${run.roughLandings} rough` : ''} · best ${toMetres(run.bestAir).toFixed(1)} m`;
}

/** The mountain's own features, each counted once: the only air that scores. */
function featureText(run: DayOffResult): string {
  const landed = run.featureClean + run.featureRough;
  if (!landed) return '—';
  return `${landed} landed, ${run.featureClean} clean · best ${toMetres(run.featureAir).toFixed(1)} m`;
}

/** What a finished run earned, with what it beat. Every figure is the simulation's own measurement. */
function runScore(run: DayOffResult, note: RunNote | null): string {
  const chips: string[] = [];
  if (run.newLine) chips.push('New line today');
  if (note?.counted) chips.push(...(note.first ? ['First run on this line'] : note.bests.map((kind) => BEST_LABEL[kind])));
  const closed = run.closed ? '<span class="chip chip--closed">Crossed closed terrain: not scored or recorded</span>' : '';
  return `<div class="day-off__score" data-score="${run.score}"><b>${points(run.score)}</b><span>points</span>${closed}${chips.map((text) => `<span class="chip chip--best">${esc(text)}</span>`).join('')}</div>`;
}

function runFacts(run: DayOffResult, full = false): string {
  return `<dl class="stats">
    <div><dt>Distance</dt><dd>${metres(run.distance)}</dd></div>
    <div><dt>Top speed</dt><dd>${kmh(run.topSpeed)} km/h</dd></div>
    <div><dt>Clean carves</dt><dd>${run.cleanCarves}</dd></div>
    <div><dt>Features</dt><dd>${featureText(run)}</dd></div>
    <div><dt>Landings</dt><dd>${airText(run)}</dd></div>
    <div><dt>Moxie’s jumps</dt><dd>${run.moxieJumps}</dd></div>
    <div><dt>Falls</dt><dd>${run.falls || 'Clean run'}</dd></div>
    ${full ? `<div><dt>Vertical</dt><dd>${metres(run.drop)}</dd></div>
    <div><dt>Best carve radius</dt><dd>${run.bestCarve === null ? '—' : metres(run.bestCarve)}</dd></div>
    <div><dt>Descent time</dt><dd>${descentTime(run.elapsed)}${run.full ? '' : ' <small>not a full descent of the line</small>'}</dd></div>
    <div><dt>Snow</dt><dd>${esc(SNOW[run.snow].label)}</dd></div>
    <div><dt>Time moving</dt><dd>${clockText(run.time)}</dd></div>
    <div><dt>On</dt><dd>${run.gear === 'board' ? 'Snowboard' : 'Skis'}</dd></div>` : ''}
  </dl>`;
}

/** The score, line by line: each is a sum over the figures above it, and they add up to the total. */
function runPoints(run: DayOffResult): string {
  const s = scoreRun(run);
  if (run.closed) return '<p class="panel__note">This run crossed closed terrain. It scores nothing and sets no record.</p>';
  const lines: [string, number][] = [['Distance', s.distance], ['Top speed', s.speed], ['Clean carves', s.carving], ['Features', s.air]];
  if (s.falls) lines.push(['Falls', s.falls]);
  if (s.clean) lines.push(['Clean run', s.clean]);
  if (s.explore) lines.push(['New line today', s.explore]);
  return `<ul class="day-off__points" aria-label="How the score adds up">${lines.map(([label, n]) => `<li><span>${label}</span><em>${signed(n)}</em></li>`).join('')}</ul>`;
}

function savedNote(app: App, day: DayOffState): string {
  const store = app.dayRecords;
  if (store.status === 'newer') return 'Personal bests on this device were saved by a newer version of PowderHounds and have been left as they are. Today’s runs are not saved.';
  const unsaved = day.results.some((_, i) => store.note(i)?.saved === false);
  if (!store.available || unsaved) return 'Personal bests could not be saved on this device. They last until this page is closed.';
  return 'Personal bests are saved on this device. Only finished runs are recorded.';
}

function personalBests(app: App, day: DayOffState): string {
  const records = app.dayRecords.records;
  const total = recordedRuns(records);
  const rows = DAY_OFF_LINE_IDS.map((id) => {
    const best = records.lines[id];
    if (!best) return '';
    return `<tr data-line="${id}"><th scope="row">${esc(DAY_OFF_LINES[id].name)}</th><td>${best.runs}</td><td data-best="score">${points(best.score)}</td><td data-best="cleanScore">${best.cleanScore === null ? '—' : points(best.cleanScore)}</td><td data-best="fastest">${best.fastest === null ? '—' : descentTime(best.fastest)}</td><td>${kmh(best.topSpeed)} km/h</td><td>${best.carves}</td><td>${best.tightestCarve === null ? '—' : metres(best.tightestCarve)}</td><td>${best.air > 0 ? `${toMetres(best.air).toFixed(1)} m` : '—'}</td></tr>`;
  }).join('');
  return `<section class="day-off__bests" data-saved="${app.dayRecords.status}"><h2>Personal bests</h2>
    ${rows ? `<table><thead><tr><th scope="col">Line</th><th scope="col">Runs</th><th scope="col">Best score</th><th scope="col">Best clean run</th><th scope="col">Fastest descent</th><th scope="col">Top speed</th><th scope="col">Carves</th><th scope="col">Tightest</th><th scope="col">Feature air</th></tr></thead><tbody>${rows}</tbody></table>
    <p>${total.runs} recorded ${total.runs === 1 ? 'run' : 'runs'}, ${total.cleanRuns} clean · ${metres(records.totals.distance)} ridden · ${metres(records.totals.drop)} vertical</p>` : '<p>No recorded runs yet. Finish a run to set one.</p>'}
    <p class="panel__note">${savedNote(app, day)}</p>
  </section>`;
}

const RESCUE_HEAD: Record<DayOffRescueState['stage'], string> = {
  caught: 'Avalanche in progress', buried: 'Search for the Lead', down: 'Lead down',
  responding: 'Tomas responding', approach: 'Tomas on foot', probing: 'Searching the debris',
  digging: 'Excavating the Lead', extricating: 'Freeing the Lead', stabilizing: 'Stabilizing',
  packaging: 'Preparing the sled', hauling: 'Hauling the sled', transport: 'To Base Aid Station',
  'handed-off': 'Base Aid Station handoff',
};

function rescuePanel(app: App, rescue: DayOffRescueState): string {
  const search = rescue.slideZone && !rescue.located && !app.sim.state.patient && rescue.stage !== 'caught';
  const hint = search ? (app.controllerActive ? 'LT: nose down · X: investigate' : 'Q: nose down · E: investigate')
    : rescue.prompt.includes('Bark') || rescue.prompt.includes('bark') ? (app.controllerActive ? 'Y: bark' : 'B: bark') : '';
  const showProgress = rescue.stage === 'extricating' || rescue.stage === 'digging';
  return `<section class="tracker day-off day-off--rescue" aria-label="Day Off rescue" data-stage="${rescue.stage}">
    <div class="tracker__row"><div class="tracker__head"><b aria-live="polite">${RESCUE_HEAD[rescue.stage]}</b><span class="tracker__now">${esc(rescue.status)}</span></div></div>
    <div class="day-off__body">
      ${showProgress ? `<progress aria-label="${RESCUE_HEAD[rescue.stage]}" max="1" value="${rescue.progress}"></progress>` : ''}
      ${rescue.prompt ? `<p>${esc(rescue.prompt)}</p>` : ''}
      ${hint && !app.touch ? `<p class="panel__note">${hint}</p>` : ''}
      <p class="panel__note">${app.sim.state.patient ? `Lead condition: ${esc(rescue.condition.toLowerCase())}` : `Search reference: ${esc(rescue.place)}`}</p>
    </div>
  </section>`;
}

/** Whether the day's panel has choices on it right now: on a touchscreen it is folded to its heading when it has none. */
export function dayOffPanelNeeded(app: App): boolean {
  const day = app.dayOff?.day;
  if (!day) return false;
  return !!day.rescue || day.stage === 'choose-line' || day.stage === 'run-complete';
}

export function dayOffPanel(app: App, open = true): string {
  const sim = app.dayOff!;
  const day = sim.day;
  if (day.rescue) return rescuePanel(app, day.rescue);
  const current = day.line ? DAY_OFF_LINES[day.line] : null;
  const player = sim.state.player;
  const done = day.stage === 'run-complete';
  const last = day.results.at(-1);
  // After a run both ways on are offered, with why not: Replay lines the same run up again, Finish ends the day.
  const finish = done ? button('day-finish', 'Finish the day', { small: true, reason: sim.checkFinishDay(), hint: 'End the day at the lodge' })
    : sim.checkFinishDay() ? '' : button('day-finish', 'Finish the day', { small: true });
  const replay = done && last ? button('day-replay', 'Ride again', {
    small: true, selected: day.replay === last.line, reason: sim.checkReplay(),
    hint: day.replay === last.line ? 'Lined up for the next chair' : `Replay ${DAY_OFF_LINES[last.line].name} from the next chair`,
  }) : '';
  const interact = !app.touch && !app.playingMoxie ? sim.currentInteraction() : null;
  const boarding = interact?.id === 'board-lift' ? button('interact', interact.label, {
    small: true, primary: true, reason: interact.reason, hint: app.controllerActive ? 'A' : 'E',
  }) : '';
  const transit = findLiftRider(sim.state.lifts, 'lead');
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
      detail = `${day.lineReached ? (day.line === TIMBERLINE_ID ? 'Head for the Patrol Hut runout' : 'Head for the Base Lodge runout') : 'Head toward your selected line'} · ${metres(day.current?.distance ?? 0)} ridden · ${kmh(player.ride?.speed ?? 0)} km/h`;
      break;
    case 'run-complete':
      if (!last) return '';
      headline = `Run ${day.results.length} of ${DAY_OFF_LIMIT} complete`;
      detail = `${DAY_OFF_LINES[last.line].name} · ${last.weather} · ${dayClock(last.hour)}`;
      break;
    default: return '';
  }
  const lines = pick ? `<div class="day-off__lines" role="group" aria-label="Downhill lines">${(Object.keys(DAY_OFF_LINES) as DayOffLine[]).map((id) =>
    button('day-line', DAY_OFF_LINES[id].name, { small: true, selected: day.line === id, reason: sim.checkLine(id), hint: lineHint(app, id), data: { id } })).join('')}</div>` : '';
  // Under a finger the heading is the fold: a tap opens the panel and another puts it away.
  const fold = app.touch;
  const head = `<b>${esc(headline)}</b><span class="tracker__now">${esc(detail)}</span>`;
  if (fold && !open) {
    return `<section class="tracker day-off tracker--touch heli--fold" aria-label="Day Off &amp; First Tracks">
    <div class="tracker__row"><button type="button" class="tracker__head" data-act="tracker-toggle" aria-expanded="false">${head}<i class="heli__chev" aria-hidden="true"></i></button></div>
  </section>`;
  }
  return `<section class="tracker day-off${fold ? ' tracker--touch heli--fold is-open' : ''}" aria-label="Day Off &amp; First Tracks">
    <div class="tracker__row">${fold ? `<button type="button" class="tracker__head" data-act="tracker-toggle" aria-expanded="true">${head}<i class="heli__chev" aria-hidden="true"></i></button>` : `<div class="tracker__head">${head}</div>`}</div>
    <div class="day-off__body">
      ${day.intro ? `<p>“Morning, Lead. You’re off duty today. First chair is yours. Enjoy the fresh snow!” <span>— Dispatch</span></p>${button('day-intro', 'Dismiss intro', { small: true })}` : ''}
      ${day.stage === 'base' ? savedBests(app) : ''}
      ${lines}
      ${done && last ? `${runScore(last, app.dayRecords.note(day.results.length - 1))}${runFacts(last)}` : ''}
      ${done && !boarding ? '<p>Return to Summit Express for another run, or finish at the lodge.</p>' : ''}
      ${boarding || replay || finish ? `<div class="sheet__row">${boarding}${replay}${finish}</div>` : ''}
      <p class="panel__note">Moxie · ${esc(sim.state.moxie.cue)}</p>
      ${padHint}
    </div>
  </section>`;
}

function lineHint(app: App, id: DayOffLine): string {
  const best = app.dayRecords.records.lines[id];
  return best ? `${DAY_OFF_LINES[id].detail} · best ${points(best.score)}` : DAY_OFF_LINES[id].detail;
}

/** What is already on record, shown before the first chair. Nothing at all until a run has been recorded. */
function savedBests(app: App): string {
  const records = app.dayRecords.records;
  const rows = DAY_OFF_LINE_IDS.map((id) => {
    const best = records.lines[id];
    if (!best) return '';
    const extra = [best.cleanScore === null ? '' : `clean ${points(best.cleanScore)}`, best.fastest === null ? '' : `fastest ${descentTime(best.fastest)}`].filter(Boolean).join(' · ');
    return `<li data-line="${id}"><span>${esc(DAY_OFF_LINES[id].name)}</span><em>${points(best.score)} pts${extra ? ` · ${extra}` : ''}</em></li>`;
  }).join('');
  return rows ? `<ul class="day-off__saved" aria-label="Personal bests">${rows}</ul>` : '';
}

export function dayOffDeck(app: App): string {
  const action = app.sim.currentInteraction();
  return `<div class="deck" role="toolbar" aria-label="Free riding">
    <div class="deck__quick">${switchButton(app)}${app.sim.canHike() ? hikeDeckButton(app) : ''}</div>
    <div class="deck__main deck__main--ride">${action ? button('interact', action.label, { primary: true, reason: action.reason }) : jumpButton(app)}${brakeButton(app)}</div>
  </div>`;
}

function switchButton(app: App): string {
  return button('switch-character', 'Play Moxie', { small: true, reason: app.sim.characterSwitchBlock() });
}

function daySummary(day: DayOffState): string {
  const runs = day.results;
  const sum = (pick: (run: DayOffResult) => number): number => runs.reduce((total, run) => total + pick(run), 0);
  const most = (pick: (run: DayOffResult) => number): number => runs.reduce((top, run) => Math.max(top, pick(run)), 0);
  const moxie = sum((run) => run.moxieJumps);
  const dropped = day.unfinished ? `<p class="panel__note">${day.unfinished === 1 ? 'One run was started and not finished. It was' : `${day.unfinished} runs were started and not finished. They were`} not scored.</p>` : '';
  if (!runs.length) return `<section><h2>The day</h2><p>No finished runs today.</p>${dropped}</section>`;
  return `<section><h2>The day</h2><dl class="stats">
    <div><dt>Best run</dt><dd>${points(most((run) => run.score))} points</dd></div>
    <div><dt>All runs</dt><dd>${points(sum((run) => run.score))} points</dd></div>
    <div><dt>Distance</dt><dd>${metres(sum((run) => run.distance))}</dd></div>
    <div><dt>Vertical</dt><dd>${metres(sum((run) => run.drop))}</dd></div>
    <div><dt>Top speed</dt><dd>${kmh(most((run) => run.topSpeed))} km/h</dd></div>
    <div><dt>Clean carves</dt><dd>${sum((run) => run.cleanCarves)}</dd></div>
    <div><dt>Lines ridden</dt><dd>${runs.filter((run) => run.newLine).length} of ${DAY_OFF_LINE_IDS.length}</dd></div>
    <div><dt>Features landed</dt><dd>${sum((run) => run.featureClean + run.featureRough)}</dd></div>
    <div><dt>Jumps landed</dt><dd>${sum((run) => run.cleanLandings + run.roughLandings)}</dd></div>
    <div><dt>Clean runs</dt><dd>${runs.filter((run) => run.falls === 0).length} of ${runs.length}</dd></div>
    ${moxie ? `<div><dt>Moxie’s jumps</dt><dd>${moxie}</dd></div>` : ''}
  </dl>${dropped}</section>`;
}

export function dayOffDebrief(app: App): string {
  const day = app.dayOff!.day;
  const rescue = day.rescue;
  return `<div class="overlay overlay--debrief" role="dialog" aria-modal="true" aria-labelledby="debrief-title"><div class="debrief debrief--day-off">
    <header class="debrief__head"><div><p class="board__kicker">Day Off &amp; First Tracks · ${esc(app.seed)}</p><h1 id="debrief-title">${rescue ? 'Rescue complete' : 'That’s a day on the mountain'}</h1><p>${esc(day.endReason)}</p></div>
      <div class="debrief__total"><b>${day.results.length}/${DAY_OFF_LIMIT}</b><span>Runs complete</span></div></header>
    <div class="debrief__again">${button('restart', 'Replay', { primary: true, data: { seed: app.seed, day: 'replay' }, hint: 'Take first chair again' })}${button('restart', 'Finish', { data: { seed: DEFAULT_SEED, day: 'finish' }, hint: 'Back to the scenario board' })}</div>
    ${otherScenarios(app)}
    ${rescue ? `<section><h2>Base Aid Station</h2><p>${esc(rescue.condition)} at handoff · ${metres(rescue.distance.hauled + rescue.distance.sledded)} transported by rescue sled</p></section>` : ''}
    ${daySummary(day)}
    ${day.results.map((run, i) => `<section class="day-off__run"><h2>Run ${i + 1} · ${esc(DAY_OFF_LINES[run.line].name)}</h2><p>${esc(run.weather)} · ${dayClock(run.hour)}</p>${runScore(run, app.dayRecords.note(i))}${runFacts(run, true)}${runPoints(run)}</section>`).join('')}
    ${personalBests(app, day)}
  </div></div>`;
}
