// HUD markup for riding: the one-line readout every rider gets, and the Riding
// Playground's panel of stations, measurements and tuning. Like panels.ts,
// everything here reads shared state and returns a string.

import type { App } from '../app/app';
import { TERRAIN_WORDS, terrainAt } from '../sim/obstacles';
import { PLAYGROUND, STATIONS, carveWords } from '../sim/playground';
import { RIDE, RIDE_RULES, TUNABLE, rideTuned } from '../sim/riding';
import { DEFAULT_SEED } from '../sim/scenario';
import { SNOW } from '../sim/snow';
import type { RiderKind } from '../sim/types';
import { ICON } from './icons';
import { esc } from './morph';
import { button, panelToggle } from './panels';

/**
 * Speeds are shown in the game's own kilometres an hour: world units a second, scaled so a fast groomed run
 * reads like one. A display convention, not a measurement.
 */
export const KMH = 0.45;
export const kmh = (speed: number): number => Math.round(speed * KMH);

const GEAR_NAME: Record<RiderKind, string> = { ski: 'Skis', board: 'Snowboard' };

/** Skis or a snowboard: two buttons, with why not when the rider is still moving. */
export function gearSwitch(app: App, small = true): string {
  const gear = app.sim.state.player.gear;
  const why = app.sim.checkGear();
  const one = (kind: RiderKind): string =>
    button('gear', GEAR_NAME[kind], { icon: kind, small, selected: gear === kind, reason: gear === kind ? null : why, data: { kind } });
  return `<div class="gear" role="group" aria-label="What you ride">${one('ski')}${one('board')}</div>`;
}

/** One line under the action prompts while the player rides: speed, the snow underfoot, the ground, and the turn. */
export function rideLine(app: App): string {
  const s = app.sim.state;
  const ride = s.player.ride;
  if (!ride || app.view !== 'field' || s.phase === 'muster' || s.phase === 'briefing') return '';
  const terrain = terrainAt(ride.pos);
  const down = ride.down > 0;
  const turn = down ? 'Down: getting up' : carveWords(ride.phase, ride.side);
  return `<div class="rideline${down ? ' rideline--down' : ''}" role="status" aria-label="Ride">
    ${ICON[ride.kind]}<b id="ride-speed">${kmh(ride.speed)}</b><small>km/h</small>
    <span id="ride-surface" class="rideline__snow rideline__snow--${ride.surface}">${esc(SNOW[ride.surface].label)}</span>
    ${terrain !== 'rideable' ? `<span class="rideline__terrain rideline__terrain--${terrain}">${esc(TERRAIN_WORDS[terrain])}</span>` : ''}
    <span class="rideline__turn" id="ride-turn">${esc(turn)}</span>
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
    ${row('Turn radius', `${num(r.radius, 0, ' m')} <small>tightest ${num(r.tightest, 0, ' m')}</small>`, 'pg-radius')}
    ${row(`0 to ${kmh(PLAYGROUND.toSpeed)} km/h`, num(r.toSpeed, 1, ' s'), 'pg-accel')}
    ${row('Last hard stop', r.brakeDistance === null ? '–' : `${Math.round(r.brakeDistance)} m from ${kmh(r.brakeFrom ?? 0)} km/h`, 'pg-brake')}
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
        : `${Math.round(stop.distance ?? 0)} m from ${kmh(stop.from)} km/h${(stop.distance ?? 0) <= stop.length ? ', inside the box' : ', past the box'}`;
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
      <div class="panel__actions">${button('pg-station', 'Back to the top of this station', { small: true, data: { id: pg.station }, hint: app.touch ? undefined : 'R' })}${button('restart', 'Back to patrol', { small: true, data: { seed: DEFAULT_SEED } })}</div>
      <p class="panel__note">A practice slope on the same mountain, snow and rules as every scenario. Invented conditions, no forecast, no score.</p>
    </div>`}
  </aside>`;
}

/** The thumb controls in the playground: the brake, and skis or board. */
export function playgroundDeck(app: App): string {
  const gear = app.sim.state.player.gear;
  const other: RiderKind = gear === 'ski' ? 'board' : 'ski';
  const why = app.sim.checkGear();
  return `<div class="deck" role="toolbar" aria-label="Riding">
    <div class="deck__main">
      <button type="button" class="qt${why ? ' qt--locked' : ''}" data-act="gear" data-kind="${other}" data-key="gear" aria-label="Change to ${GEAR_NAME[other].toLowerCase()}${why ? `. ${esc(why)}` : ''}"${why ? ' aria-disabled="true"' : ''}>${ICON[other]}<span class="qt__name">${other === 'ski' ? 'Skis' : 'Board'}</span></button>
      ${brakeButton(app)}
    </div>
  </div>`;
}

/** Held to brake. The pointer's version of holding B. */
export function brakeButton(app: App): string {
  return `<button type="button" class="action action--brake${app.holdBrake ? ' is-held' : ''}" data-act="brake" data-key="brake" aria-label="Brake: hold to stop"><b>Brake</b><small>Hold to stop</small></button>`;
}
