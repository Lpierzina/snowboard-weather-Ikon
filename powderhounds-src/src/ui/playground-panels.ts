// HUD markup for riding: the one-line readout every rider gets, and the Riding
// Playground's panel of stations, measurements and tuning. Like panels.ts,
// everything here reads shared state and returns a string.

import type { App } from '../app/app';
import { findLiftRider } from '../sim/lifts';
import { TERRAIN_WORDS, terrainAt } from '../sim/obstacles';
import { PLAYGROUND, STATIONS, carveWords } from '../sim/playground';
import { RIDE, RIDE_RULES, TUNABLE, rideTuned } from '../sim/riding';
import { DEFAULT_SEED } from '../sim/scenario';
import { SNOW } from '../sim/snow';
import type { RiderKind } from '../sim/types';
import { ICON } from './icons';
import { keyHint } from '../app/gamepad-ui';
import { esc } from './morph';
import { button, panelToggle } from './panels';
import { kmh, metresText, toMetres } from '../sim/units';

/**
 * Speeds are shown in kilometres an hour and distances in metres, both from the one scale the whole game reads
 * world units with (`sim/units.ts`), so the speedometer and a run's length agree.
 */
export { KMH_PER_UNIT as KMH, kmh } from '../sim/units';

const GEAR_NAME: Record<RiderKind, string> = { ski: 'Skis', board: 'Snowboard' };

/** Skis or a snowboard: two buttons, with why not when the rider is still moving. */
export function gearSwitch(app: App, small = true): string {
  const gear = app.sim.state.player.gear;
  const why = app.sim.checkGear();
  const one = (kind: RiderKind): string =>
    button('gear', GEAR_NAME[kind], { icon: kind, small, selected: gear === kind, reason: gear === kind ? null : why, data: { kind } });
  return `<div class="gear" role="group" aria-label="What you ride">${one('ski')}${one('board')}</div>`;
}

/** Whether the Riding HUD has anything to show: on skis or a board, or walking with them carried, out on the snow. */
export function riderOut(app: App): boolean {
  const s = app.sim.state;
  const p = s.player;
  if (app.view !== 'field' || s.phase === 'muster' || s.phase === 'briefing' || s.phase === 'debrief') return false;
  if (s.dayOff && (s.dayOff.stage === 'ascending' || findLiftRider(s.lifts, 'lead'))) return false;
  return p.hike !== null || (p.mode === 'ski' && p.ride !== null);
}

/** What the rider is doing right now, in a word or two: the riding state on the Riding HUD. */
export function rideState(app: App): { text: string; cls: string } {
  const p = app.sim.state.player;
  const hike = p.hike;
  if (hike) {
    if (hike.speed < 1) return { text: 'On foot', cls: 'hike' };
    if (hike.grade < -0.08) return { text: hike.effort >= 0.75 ? 'Hiking: steep climb' : 'Hiking uphill', cls: 'hike' };
    return { text: hike.surface === 'deep' || hike.surface === 'powder' ? 'Wading on foot' : 'Walking', cls: 'hike' };
  }
  const ride = p.ride;
  if (!ride) return { text: '', cls: '' };
  if (ride.air) return { text: `Airborne · ${toMetres(Math.max(0, ride.air.height)).toFixed(1)} m`, cls: 'accel' };
  if (ride.down > 0) return { text: 'Down: getting up', cls: 'down' };
  if (ride.compression > 0.12 && ride.lastLanding) {
    return ride.lastLanding === 'clean' ? { text: 'Clean landing', cls: 'carve' } : { text: 'Hard landing', cls: 'brake' };
  }
  if (ride.pushPose > 0) return { text: p.gear === 'ski' ? 'Pole plant' : 'One-foot push', cls: 'accel' };
  if (ride.speed < 3) return ride.stalled > 0 && ride.grade < -0.01 ? { text: 'Stopped: out of momentum', cls: 'stalled' } : { text: 'Stopped', cls: 'stopped' };
  if (ride.phase === 'brake' || ride.braking > 0.25) return { text: 'Braking', cls: 'brake' };
  // A tuck says what it buys: less drag, nothing else.
  if (ride.tuck > 0.5) return { text: 'TUCK — Reduced Drag', cls: 'tuck' };
  const accel = app.rideHud.accel;
  if (ride.grade < -0.02 && accel < -1.5) return { text: 'Uphill: losing speed', cls: 'climb' };
  if (ride.phase === 'carve' || ride.phase === 'engage') return { text: `Carving ${ride.side < 0 ? 'left' : 'right'}`, cls: 'carve' };
  if (accel > 5) return { text: 'Accelerating', cls: 'accel' };
  if (accel < -6 && ride.grade < 0.05) return { text: 'Slowing', cls: 'climb' };
  return { text: 'Gliding', cls: 'glide' };
}

/** The ground underfoot, in words: what kind of terrain it is, or how the slope lies along the way the rider is pointed. */
export function groundWords(app: App): { text: string; cls: string } {
  const p = app.sim.state.player;
  const terrain = terrainAt(p.pos);
  if (terrain !== 'rideable') return { text: TERRAIN_WORDS[terrain], cls: terrain };
  const pitch = p.ride?.pitch ?? Math.abs(p.hike?.grade ?? 0);
  const grade = p.ride?.grade ?? p.hike?.grade ?? 0;
  if (pitch < 0.06) return { text: 'Flat', cls: 'flat' };
  if (grade < -0.03) return { text: 'Uphill', cls: 'uphill' };
  if (Math.abs(grade) < pitch * 0.35) return { text: 'Traverse', cls: 'traverse' };
  return { text: pitch < 0.22 ? 'Gentle slope' : pitch < 0.45 ? 'Moderate slope' : 'Steep slope', cls: 'rideable' };
}

/** The Walk / Hike switch: step out and carry the skis or the board, or clip back in. The V key and this button are the same thing. */
function hikeButton(app: App, cls: string): string {
  const p = app.sim.state.player;
  const walking = p.hike !== null;
  const why = app.checkHike();
  const ride = p.ride;
  // Worth pointing at: out of momentum with the hill against them, or on foot with the hill ahead ready to carry them.
  const urgent = walking ? p.hike !== null && p.hike.grade > 0.1 && p.hike.speed > 1 : !!ride && ride.stalled >= RIDE_RULES.stallFor && ride.grade < -0.01;
  const label = walking ? 'Clip In' : 'Walk / Hike';
  const about = walking ? `Clip back in to your ${p.gear === 'board' ? 'board' : 'skis'}` : `Walk / Hike: carry your ${p.gear === 'board' ? 'board' : 'skis'} and walk, uphill included`;
  return `<button type="button" class="${cls}${why ? ` ${cls.split(' ')[0]}--locked` : ''}${urgent ? ' is-urgent' : ''}${walking ? ' is-on' : ''}" data-act="hike" data-key="hike" aria-pressed="${walking}" aria-label="${esc(about)}${app.touch ? '' : ' (V)'}${why ? `. ${esc(why)}` : ''}"${why ? ' aria-disabled="true"' : ''}>${app.touch ? '' : keyHint('V')}${ICON[walking ? p.gear : 'hike']}<span>${label}</span></button>`;
}

/** The thumb version, beside the brake. */
export function hikeDeckButton(app: App): string {
  const p = app.sim.state.player;
  const walking = p.hike !== null;
  const why = app.checkHike();
  const ride = p.ride;
  const urgent = walking ? p.hike !== null && p.hike.grade > 0.1 && p.hike.speed > 1 : !!ride && ride.stalled >= RIDE_RULES.stallFor && ride.grade < -0.01;
  return `<button type="button" class="qt qt--hike${why ? ' qt--locked' : ''}${urgent ? ' qt--targeting' : ''}${walking ? ' is-on' : ''}" data-act="hike" data-key="hike" aria-pressed="${walking}" aria-label="${walking ? 'Clip back in' : 'Walk / Hike: carry your gear and walk'}. ${esc(why ?? 'Ready')}"${why ? ' aria-disabled="true"' : ''}>${ICON[walking ? p.gear : 'hike']}<span class="qt__name">${walking ? 'Clip In' : 'Hike'}</span></button>`;
}

/** Speed, snow, ground and riding state, as the spans both forms of the readout share. */
function rideFacts(app: App): { speed: number; icon: string; surface: string; snow: string; ground: { text: string; cls: string }; state: { text: string; cls: string } } {
  const p = app.sim.state.player;
  const surface = p.hike?.surface ?? p.ride?.surface ?? 'groomed';
  return { speed: kmh(p.hike ? p.hike.speed : (p.ride?.speed ?? 0)), icon: ICON[p.hike ? 'hike' : p.gear], surface, snow: SNOW[surface].label, ground: groundWords(app), state: rideState(app) };
}

/**
 * The Riding HUD's own panel, bottom left: speed, the snow underfoot, the ground, and what the rider is doing. Below
 * the readout: Walk / Hike, the riding controls, and the switch that keeps the whole HUD up. See-through, so the
 * snow behind it still reads.
 */
export function ridePanel(app: App, tutorialOpen: boolean): string {
  if (!riderOut(app)) return '';
  const f = rideFacts(app);
  const auto = app.settings.rideHud;
  const following = app.riding || app.route.length > 0;
  return `<section class="ridepanel ridepanel--${f.state.cls}" aria-label="Riding">
    <div class="ridepanel__read" role="status" aria-label="Ride">
      <div class="ridepanel__speed">${f.icon}<b id="ride-speed">${f.speed}</b><small>km/h</small></div>
      <div class="ridepanel__facts">
        <span id="ride-surface" class="rideline__snow rideline__snow--${f.surface}">${esc(f.snow)}</span>
        <span id="ride-terrain" class="rideline__terrain rideline__terrain--${f.ground.cls}">${esc(f.ground.text)}</span>
        <span id="ride-turn" class="ridepanel__state">${esc(f.state.text)}</span>
      </div>
    </div>
    ${following ? `<div class="ridepanel__auto" data-key="auto">${ICON.flag}<span>${app.tour ? 'Riding the marked line' : 'Riding to that spot'}. ${app.touch ? 'The stick takes over' : 'Any move key takes over'}</span></div>` : ''}
    <div class="ridepanel__btns">
      ${hikeButton(app, 'rbtn')}
      <button type="button" class="rbtn rbtn--icon${tutorialOpen ? ' is-on' : ''}" data-act="ride-controls" data-key="controls" aria-expanded="${tutorialOpen}" aria-label="Riding controls${app.touch ? '' : ' (H for every control)'}">${ICON.help}<span>Controls</span></button>
      <button type="button" class="rbtn rbtn--icon${auto ? '' : ' is-on'}" data-act="hud-toggle" data-key="hud" aria-pressed="${!auto}" aria-label="${auto ? 'Riding HUD: panels step back while you ride. Press to keep the whole HUD up' : 'Full HUD: every panel stays up. Press to let them step back while you ride'}${app.touch ? '' : ' (U)'}">${app.touch ? ICON.eye : '<kbd>U</kbd>'}<span>${auto ? 'HUD: Auto' : 'HUD: Full'}</span></button>
    </div>
  </section>`;
}

/**
 * The same readout as one line, for the thumb layouts, where the corners belong to the stick and the buttons: speed,
 * snow, ground and state, and two small buttons for the riding controls and the whole HUD.
 */
export function rideLine(app: App, tutorialOpen = false): string {
  if (!riderOut(app)) return '';
  const f = rideFacts(app);
  const auto = app.settings.rideHud;
  const following = app.riding || app.route.length > 0;
  const state = following && f.state.cls !== 'down' && f.state.cls !== 'stalled' && f.state.cls !== 'hike' ? 'Riding the line' : f.state.text;
  const buttons = app.touch
    ? `<button type="button" class="rideline__btn${tutorialOpen ? ' is-on' : ''}" data-act="ride-controls" data-key="controls" aria-expanded="${tutorialOpen}" aria-label="Riding controls">${ICON.help}</button><button type="button" class="rideline__btn${auto ? '' : ' is-on'}" data-act="hud-toggle" data-key="hud" aria-pressed="${!auto}" aria-label="${auto ? 'Riding HUD: panels step back while you ride. Tap to keep the whole HUD up' : 'Full HUD: every panel stays up. Tap to let them step back while you ride'}">${ICON.eye}</button>`
    : '';
  return `<div class="rideline rideline--${f.state.cls}${app.touch ? ' rideline--touch' : ''}" aria-label="Ride">
    <span class="rideline__read" role="status">${f.icon}<b id="ride-speed">${f.speed}</b><small>km/h</small>
    <span id="ride-surface" class="rideline__snow rideline__snow--${f.surface}">${esc(f.snow)}</span>
    <span id="ride-terrain" class="rideline__terrain rideline__terrain--${f.ground.cls}">${esc(f.ground.text)}</span>
    <span class="rideline__turn" id="ride-turn">${esc(state)}</span></span>${buttons}
  </div>`;
}

/**
 * The riding controls, as a card. It shows itself for a few seconds the first time someone rides, then folds into the
 * Controls button; Got it is remembered, and the button brings the card back whenever it is wanted.
 */
export function rideTutorial(app: App): string {
  const tour = app.tour !== null;
  if (app.touch) {
    return `<div class="hint hint--touch hint--ride" role="note" data-key="ride-tutorial"><b>Riding</b><span>Left thumb on the stick to steer: point down the hill for speed, across it to slow. Let go to glide to a stop, or hold <em>Brake</em>. Going, hold <em>Tuck</em> to crouch low and go faster. Uphill you run out of speed: stop, then <em>Hike</em> walks you up and <em>Clip In</em> puts you back on the snow.${tour ? ' <em>Ride</em> follows the marked line for you.' : ''}</span><button type="button" class="btn btn--small" data-act="hint-ok"><span class="btn__label">Got it</span></button></div>`;
  }
  const row = (keys: string, text: string): string => `<li><span class="hint__keys">${keys}</span><span>${text}</span></li>`;
  return `<div class="hint hint--ride" role="note" data-key="ride-tutorial">
    <div class="hint__head"><b>Riding</b><button type="button" class="link" data-act="hint-ok">Got it</button></div>
    <ul class="hint__rows">
      ${row('<kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd>', 'Steer. Downhill for speed, across to slow')}
      ${row('<kbd>B</kbd>', 'Brake. Let go to glide to a stop')}
      ${row('<kbd>Z</kbd>', `Hold at low speed: ${app.sim.state.player.gear === 'board' ? 'one-foot kick' : 'pole push'}`)}
      ${row('<kbd>X</kbd>', 'Jump (pop) once you have approach speed')}
      ${row('<kbd>V</kbd>', 'Walk / Hike when the hill takes your speed')}
      ${tour ? row('<kbd>G</kbd>', 'Ride the marked line') : ''}
      ${tour ? row('<kbd>R</kbd><kbd>T</kbd>', 'Hold / Regroup, Follow Me') : ''}
      ${row('<kbd>U</kbd>', 'Whole HUD, or let it step back')}
      ${row('<kbd>M</kbd><kbd>Space</kbd><kbd>H</kbd>', 'Map, pause, every control')}
    </ul>
  </div>`;
}

const num = (v: number | null, digits = 0, unit = ''): string => (v === null ? '–' : `${v.toFixed(digits)}${unit}`);

function readouts(app: App): string {
  const s = app.sim.state;
  const pg = s.playground;
  const ride = s.player.ride;
  if (!pg || !ride) return '';
  const r = pg.readout;
  const row = (label: string, value: string, id = ''): string => `<div><dt>${label}</dt><dd${id ? ` id="${id}"` : ''}>${value}</dd></div>`;
  const terrain = terrainAt(ride.pos);
  return `<dl class="pgread">
    ${row('Speed', `${kmh(ride.speed)} km/h`, 'pg-speed')}
    ${row('Top speed', `${kmh(r.topSpeed)} km/h`, 'pg-top')}
    ${row('Snow', esc(SNOW[ride.surface].label), 'pg-surface')}
    ${row('Ground', `${esc(TERRAIN_WORDS[terrain])} · pitch ${ride.pitch.toFixed(2)}`, 'pg-terrain')}
    ${row('Turn', esc(ride.down > 0 ? 'Down' : carveWords(ride.phase, ride.side)), 'pg-turn')}
    ${row('Lean', `${Math.round(Math.abs(ride.lean) * 100)}%${ride.lean < -0.05 ? ' left' : ride.lean > 0.05 ? ' right' : ''}`, 'pg-lean')}
    ${row('Turn radius', `${num(r.radius === null ? null : toMetres(r.radius), 0, ' m')} <small>tightest ${num(r.tightest === null ? null : toMetres(r.tightest), 0, ' m')}</small>`, 'pg-radius')}
    ${row(`0 to ${kmh(PLAYGROUND.toSpeed)} km/h`, num(r.toSpeed, 1, ' s'), 'pg-accel')}
    ${row('Last hard stop', r.brakeDistance === null ? '–' : `${metresText(r.brakeDistance)} from ${kmh(r.brakeFrom ?? 0)} km/h`, 'pg-brake')}
    ${row('Edges · bumps · tumbles', `${ride.edge} · ${ride.bumps} · ${ride.tumbles}`, 'pg-hits')}
  </dl>`;
}

function course(app: App): string {
  const pg = app.sim.state.playground;
  if (!pg) return '';
  const c = pg.course;
  const gates = pg.gates.map((g) => `<i class="pggate pggate--${g.state}"></i>`).join('');
  const state = c.state === 'ready' ? 'Ride through the first gate to start the clock' : c.state === 'running' ? `${c.time.toFixed(1)} s` : `${c.time.toFixed(1)} s · ${c.missed === 0 ? 'clean' : `${c.missed} missed`}`;
  const stop = pg.stop;
  const stopWords =
    stop.state === 'ready'
      ? `Cross the line at ${kmh(PLAYGROUND.measureFrom)} km/h or more, then stop`
      : stop.state === 'stopping'
        ? `Over the line at ${kmh(stop.from)} km/h: stop`
        : `${metresText(stop.distance ?? 0)} from ${kmh(stop.from)} km/h${(stop.distance ?? 0) <= stop.length ? ', inside the box' : ', past the box'}`;
  return `<div class="pgcourse">
    <div><b>Linked turns</b><span class="pggates" aria-label="${c.cleared} of ${pg.gates.length} gates cleared, ${c.missed} missed">${gates}</span><span id="pg-course">${esc(state)}</span>${c.best !== null ? `<small id="pg-best">best ${c.best.toFixed(1)} s</small>` : ''}</div>
    <div><b>Stopping area</b><span id="pg-stop">${esc(stopWords)}</span></div>
  </div>`;
}

function tuning(app: App): string {
  const kind = app.sim.state.player.gear;
  const rows = TUNABLE.map((t) => {
    const v = RIDE[kind][t.key];
    const digits = t.step < 1 ? 2 : 0;
    return `<div class="pgtune__row"><span>${esc(t.label)}</span>
      <button type="button" class="tbtn" data-act="pg-tune" data-key="${t.key}" data-dir="-1" aria-label="${esc(t.label)}: less">${ICON.minus}</button>
      <b id="pg-tune-${t.key}">${v.toFixed(digits)}</b>
      <button type="button" class="tbtn" data-act="pg-tune" data-key="${t.key}" data-dir="1" aria-label="${esc(t.label)}: more">${ICON.plus}</button>
      <small>${esc(t.unit)}</small></div>`;
  }).join('');
  return `<div class="pgtune" role="group" aria-label="Tuning for ${GEAR_NAME[kind]}">
    ${rows}
    <p class="panel__note">Game numbers for <b>${GEAR_NAME[kind]}</b>, not physics. Speeds are world units a second (${RIDE[kind].down.toFixed(0)} shows as ${kmh(RIDE[kind].down)} km/h). A hit above ${kmh(RIDE_RULES.tumbleAt)} km/h is a tumble. Changes last until the page reloads or you leave the playground.</p>
    ${button('pg-tune-reset', 'Reset to the shipped numbers', { small: true, reason: rideTuned() ? null : 'Nothing has been changed' })}
  </div>`;
}

function perf(app: App): string {
  const p = app.perf;
  return `<p class="pgperf" id="pg-perf">Frame ${p.frameMs.toFixed(1)} ms · game ${p.updateMs.toFixed(2)} ms · effects ${Math.round(p.quality * 100)}% · ${p.spray} snow · ${p.trackPoints} track</p>`;
}

export function playgroundPanel(app: App, min: boolean, tune: boolean): string {
  const s = app.sim.state;
  const pg = s.playground;
  if (!pg) return '';
  const here = STATIONS.find((x) => x.id === pg.station) ?? STATIONS[0];
  const stations = STATIONS.map(
    (x, i) =>
      `<button type="button" class="pgstation${x.id === pg.station ? ' is-on' : ''}" data-act="pg-station" data-id="${x.id}" aria-pressed="${x.id === pg.station}" aria-label="${esc(x.name)}: ${esc(x.text)}">${app.touch ? '' : `<kbd>${i + 1}</kbd>`}<span>${esc(x.name)}</span></button>`,
  ).join('');
  const toggle = (act: string, on: boolean, label: string, note: string): string =>
    `<button type="button" class="toggle${on ? ' is-on' : ''}" role="switch" aria-checked="${on}" data-act="${act}"><span class="toggle__knob"></span><span><b>${label}</b><small>${note}</small></span></button>`;
  const cinematic = app.settings.camera === 'cinematic' && !app.settings.reducedMotion;
  return `<aside class="panel panel--briefing panel--playground${min ? ' is-min' : ''}" aria-label="Riding Playground">
    <header class="panel__head"><div><h2>Riding Playground</h2><span class="chip">${esc(here.name)} · ${esc(SNOW[s.player.ride?.surface ?? 'groomed'].label)}</span></div><div class="panel__btns">${panelToggle(min)}</div></header>
    ${min ? '' : `<div class="panel__scroll">
      ${gearSwitch(app)}
      <h3>Stations <small>${app.touch ? 'tap to be set down there' : 'or keys 1 to 8'}</small></h3>
      <div class="pgstations">${stations}</div>
      <p class="panel__note">${esc(here.text)}</p>
      <h3>Readout</h3>
      ${readouts(app)}
      ${course(app)}
      ${toggle('pg-traffic', pg.traffic, 'Guests on the hill', pg.traffic ? 'The chair is turning: skiers and boarders ride the runs' : 'The mountain to yourself')}
      <button type="button" class="toggle${cinematic ? ' is-on' : ''}" role="switch" aria-checked="${cinematic}" data-act="set" data-key="camera" data-value="${cinematic ? '0' : '1'}"><span class="toggle__knob"></span><span><b>Riding camera</b><small>${app.settings.reducedMotion ? 'Off with reduced motion' : cinematic ? 'Looks ahead, eases back with speed' : 'Classic: fixed on you'}</small></span></button>
      <h3>Tuning <small>${GEAR_NAME[s.player.gear]}</small></h3>
      ${tune ? tuning(app) : ''}
      ${button('pg-tune-toggle', tune ? 'Hide the tuning numbers' : 'Show the tuning numbers', { small: true })}
      ${perf(app)}
      <div class="panel__actions">${button('pg-station', 'Back to the top of this station', { small: true, data: { id: pg.station }, hint: app.touch || app.controllerActive ? undefined : 'R' })}${button('restart', 'Back to patrol', { small: true, data: { seed: DEFAULT_SEED } })}</div>
      <p class="panel__note">A practice slope on the same mountain, snow and rules as every scenario. Invented conditions, no forecast, no score.</p>
    </div>`}
  </aside>`;
}

/** The thumb controls in the playground: the brake, and skis or board. */
export function playgroundDeck(app: App): string {
  const gear = app.sim.state.player.gear;
  const other: RiderKind = gear === 'ski' ? 'board' : 'ski';
  const why = app.sim.checkGear();
  const p = app.sim.state.player;
  const ride = p.mode === 'ski' ? p.ride : null;
  const hike = riderOut(app) && (p.hike || (ride && ride.speed <= RIDE_RULES.hikeBelow && !app.holdBrake)) ? hikeDeckButton(app) : '';
  return `<div class="deck" role="toolbar" aria-label="Riding">
    ${hike ? `<div class="deck__quick">${hike}</div>` : ''}
    <div class="deck__main">
      <button type="button" class="qt${why ? ' qt--locked' : ''}" data-act="gear" data-kind="${other}" data-key="gear" aria-label="Change to ${GEAR_NAME[other].toLowerCase()}${why ? `. ${esc(why)}` : ''}"${why ? ' aria-disabled="true"' : ''}>${ICON[other]}<span class="qt__name">${other === 'ski' ? 'Skis' : 'Board'}</span></button>
      ${brakeButton(app)}
    </div>
  </div>`;
}

/**
 * The thumb's Jump button while the Lead rides and nothing else is offered: Trick in the air, the scenario's own
 * word at a jump or a log, Jump otherwise. Empty when the Lead is not riding.
 */
export function jumpButton(app: App): string {
  const s = app.sim.state;
  const ride = s.control.owner === 'lead' && s.player.mode === 'ski' && !s.player.hike ? s.player.ride : null;
  if (!ride) return '';
  const air = app.sim.canTrickRide();
  const hint = air ? null : app.sim.rideAHint();
  const ready = air || hint !== null || app.sim.canPopRide();
  const title = air ? 'Trick' : hint && hint.length <= 14 ? hint : 'Jump';
  const note = air ? 'Stick picks it' : hint && hint.length > 14 ? hint : ready ? 'Pop off the snow' : ride.air ? 'In the air' : 'Needs speed';
  return `<button type="button" class="action action--jump${ready ? '' : ' action--wait'}${hint && !air ? ' action--now' : ''}" data-act="ride-jump" data-key="ride-jump" aria-label="${esc(title)}: ${esc(note)}"><b>${esc(title)}</b><small>${esc(note)}</small></button>`;
}

/** Held to brake. The pointer's version of holding B. */
export function brakeButton(app: App): string {
  return `<button type="button" class="action action--brake${app.holdBrake ? ' is-held' : ''}" data-act="brake" data-key="brake" aria-label="Brake: hold to stop"><b>Brake</b><small>Hold to stop</small></button>`;
}
