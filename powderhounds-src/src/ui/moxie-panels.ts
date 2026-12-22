// Playing as Moxie: her HUD, her thumb buttons, the way to change places, and her controls as the help lists them.
// Everything here reads `sim.state.control`, which the simulation owns, and the hands in App. No patrol tool is drawn
// while she is played: she has no hands for one, and the Lead's are a switch away.

import type { App } from '../app/app';
import type { ControlRow } from '../app/character';
import { GAIT_WORD, MOXIE_KEYS, MOXIE_PAD, MOXIE_TOUCH, SCENT_BARS, SWITCH_KEY, SWITCH_PAD, SWITCH_TOUCH, scentBars, scentWord } from '../app/character';
import { padGlyph } from '../app/gamepad-ui';
import { SNOW } from '../sim/snow';
import { ICON } from './icons';
import { esc } from './morph';

/** The key, and beside it the controller button that does the same. CSS shows whichever is in the player's hands. */
const hint = (key: string, pad: string): string => `<kbd>${key}</kbd>${padGlyph(pad, 'if-pad')}`;

const meter = (value: number, cls: string, label: string): string => {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return `<span class="bar ${cls}" role="img" aria-label="${esc(label)} ${pct}%"><i style="width:${pct}%"></i></span>`;
};

/** The Lead and Moxie can change places somewhere in this shift: out on the mountain, and not on the playground. */
export function switchOffered(app: App): boolean {
  const phase = app.sim.state.phase;
  return !app.playground && phase !== 'briefing' && phase !== 'debrief';
}

/**
 * Change places, as a button: for a mouse, and with the key or the controller button that does the same on it. It
 * stays pressable while the switch cannot happen, so pressing it says why.
 */
export function switchCommand(app: App): string {
  if (!switchOffered(app)) return '';
  const dog = app.playingMoxie;
  const why = app.checkSwitch();
  const label = dog ? 'Switch to the Lead' : 'Play as Moxie';
  // Tab changes places in the field view. On the map it is the browser's, so the button does not promise it there.
  const keys = app.view === 'field' ? hint('Tab', 'D-pad ←') : '';
  return `<div class="cmds cmds--switch"><button type="button" class="cmd cmd--switch${why ? ' cmd--locked' : ''}" data-act="switch-character" data-key="switch" aria-label="${label}${why ? `. ${esc(why)}` : ''}"${why ? ' aria-disabled="true"' : ''}>${ICON.swap}<span>${dog ? 'Lead' : 'Play as Moxie'}</span>${keys}</button></div>`;
}

/** Touch, as the Lead: the way to Moxie, at the foot of the Tools tray with its reason on it when it cannot happen. */
export function switchTool(app: App): string {
  if (!switchOffered(app) || app.playingMoxie) return '';
  const why = app.checkSwitch();
  return `<button type="button" class="tool tool--switch${why ? ' tool--locked' : ''}" data-act="switch-character" data-key="switch"${why ? ' aria-disabled="true"' : ''}>
    <span class="tool__icon">${ICON['moxie-search']}</span>
    <span class="tool__body"><b>Play as Moxie</b><span class="tool__state ${why ? 'no' : 'ok'}">${why ? `${ICON.lock}${esc(why)}` : 'Run, jump, sniff and bark. The Lead carries on'}</span></span>
  </button>`;
}

/** NOW PLAYING, for the moment after changing places. One element, in the simulation's own words. */
export function characterNotice(app: App): string {
  const n = app.charNotice;
  if (!n || app.modal) return '';
  return `<div class="nowplaying nowplaying--${app.playingMoxie ? 'moxie' : 'lead'}" role="status" data-key="nowplaying">${esc(n.text)}</div>`;
}

/** A held D-pad Left on its way to changing places: a bar that fills, so a hold is seen to be doing something. */
export function switchHoldStatus(app: App): string {
  if (!app.controllerActive || app.switchHold < 0.3 || app.modal) return '';
  const pct = Math.round(app.switchHold * 100);
  return `<div class="pad-status pad-status--hold" role="status" data-key="switch-hold">${padGlyph('D-pad ←')} Hold: ${app.playingMoxie ? 'the Lead' : 'Moxie'}<span class="bar bar--amber" aria-hidden="true"><i style="width:${pct}%"></i></span></div>`;
}

interface DogRead {
  gait: string;
  /** What is under her paws, when she is on them and moving. */
  snow: string;
  nose: boolean;
  bars: number;
  scent: string;
  say: string;
  dig: number;
  lead: string;
  stamina: number;
}

function read(app: App): DogRead {
  const s = app.sim.state;
  const d = s.control.moxie;
  const nose = d.gait === 'sniff' || d.gait === 'dig' || d.clue > 0;
  return {
    gait: GAIT_WORD[d.gait],
    snow: d.gait === 'idle' || d.gait === 'sit' || d.gait === 'jump' || d.gait === 'bound' ? '' : SNOW[d.surface].label,
    nose,
    bars: scentBars(d.clue),
    scent: scentWord(d.clue, nose),
    say: d.interaction,
    dig: d.digProgress,
    lead: s.control.leadStatus,
    stamina: s.moxie.stamina / 100,
  };
}

const scentMeter = (r: DogRead): string =>
  `<span class="mox__scent${r.nose ? ' is-on' : ''}" role="img" aria-label="Scent: ${esc(r.scent)}">${ICON.nose}<span class="probe__bars" aria-hidden="true">${Array.from({ length: SCENT_BARS }, (_, i) => `<i class="${i < r.bars ? 'on' : ''}"></i>`).join('')}</span><b>${esc(r.scent)}</b></span>`;

const digBar = (r: DogRead): string =>
  r.dig > 0 ? `<div class="mox__dig" role="progressbar" aria-valuenow="${Math.round(r.dig * 100)}" aria-valuemin="0" aria-valuemax="100"><span>Pawing</span>${meter(r.dig, 'bar--amber', 'Pawing at the snow')}</div>` : '';

function leadResponseLabel(app: App): string {
  const s = app.sim.state;
  if (s.phase !== 'incident') return '';
  const r = s.control.leadResponse;
  switch (r.phase) {
    case 'securing-group':
    case 'preparing': return 'Preparing response';
    case 'awaiting-supervision': return 'Holding group · waiting for support';
    case 'approaching': return r.basis === 'alert' ? 'Responding to find' : 'Moving to search area';
    case 'staged': return r.basis === 'alert' ? 'Near the alert · Lead needed' : 'Waiting at staging point';
    case 'blocked': return 'Holding · approach unavailable';
    default: return s.tour ? 'Holding group' : 'Standing by';
  }
}

const KEY_HINTS: readonly (readonly [string, string, string])[] = [
  ['Shift', 'RT', 'Sprint'],
  ['Q', 'LT', 'Nose'],
  ['X', 'A', 'Jump · in the air: Trick'],
  ['E', 'X', 'Investigate'],
  ['B', 'Y', 'Bark'],
  ['Esc', 'B', 'Sit · in the air: Roll'],
  ['V', 'RB', 'Camera: behind, above, her eyes'],
  ['PgUp/PgDn', 'RS', 'Look up / down'],
];

/**
 * Moxie's HUD while she is played. The card is for a wide screen, in the corner the Lead's abilities have; the line
 * is the same readings in one strip, for a narrow screen, the map and a touchscreen, where her buttons are the deck.
 */
export function moxieHud(app: App, form: 'card' | 'line'): string {
  const r = read(app);
  const stamina = meter(r.stamina, r.stamina < 0.3 ? 'bar--low' : 'bar--teal', 'Stamina');
  const say = r.say ? `<span class="mox__say">${esc(r.say)}</span>` : '';
  const response = leadResponseLabel(app);
  const lead = response ? `<p class="mox__lead" role="status" data-key="lead-response"><b>Lead</b> ${esc(response)}</p>` : '';
  if (form === 'line') {
    return `<div class="mox mox--line" data-key="mox" role="group" aria-label="Playing as Moxie">
      <span class="mox__tag">${ICON['moxie-search']}<b>Moxie</b><span class="mox__gait">${esc(r.snow ? `${r.gait} · ${r.snow}` : r.gait)}</span></span>${stamina}${scentMeter(r)}${digBar(r)}
      <span class="mox__status" role="status">${say}</span>
      ${lead}
    </div>`;
  }
  const keys = KEY_HINTS.map(([key, pad, what]) => `<span>${hint(key, pad)} ${what}</span>`).join('');
  return `<section class="mox mox--card" data-key="mox" aria-label="Playing as Moxie">
    <header class="mox__head"><span class="portrait portrait--moxie"></span><span class="mox__who"><b>Moxie</b><span class="mox__gait">${esc(r.gait)}</span></span>${switchCommand(app)}</header>
    <div class="mox__row"><span class="mox__label">Stamina</span>${stamina}</div>
    <div class="mox__row">${scentMeter(r)}<span class="mox__snow">${esc(r.snow)}</span></div>
    ${digBar(r)}
    <p class="mox__status" role="status">${say}</p>
    ${lead || (r.lead ? `<p class="mox__lead"><b>Lead</b> ${esc(r.lead)}</p>` : '')}
    ${lead && r.lead ? `<p class="mox__lead-detail">${esc(r.lead)}</p>` : ''}
    <div class="mox__keys" aria-hidden="true">${keys}</div>
  </section>`;
}

/**
 * Moxie's thumb buttons. The big one is named for what it will do, like the Lead's: Jump, Investigate once her nose
 * is down, Stop while she paws. Sprint is held and Nose stays on until it is pressed again, so the stick thumb is
 * free to work a patch of snow. No patrol tool is here, and no tray. Three across the top row and two along the
 * bottom is what clears the thumbstick on an upright phone, so sitting is left to the keys and the controller.
 */
/** A search for people, where her nose is down from the start: Jump stays on the big button until there is something to dig at. */
function searching(app: App): boolean {
  return app.heli?.hd.point?.phase === 'rescue';
}

export function moxieDeck(app: App): string {
  const d = app.sim.state.control.moxie;
  const field = app.view === 'field';
  const why = app.checkSwitch();
  const lead = `<button type="button" class="qt qt--cmd${why ? ' qt--locked' : ''}" data-act="switch-character" data-key="switch" aria-label="Switch to the Lead${why ? `. ${esc(why)}` : ''}"${why ? ' aria-disabled="true"' : ''}>${ICON.swap}<span class="qt__name">Lead</span></button>`;
  if (!field) {
    return `<div class="deck deck--moxie" role="toolbar" aria-label="Moxie">
      <div class="deck__main">${lead}<button type="button" class="action action--view" data-act="view" data-key="to-field" aria-label="Field view: run with the thumbstick"><b>Field View</b><small>Run with the stick</small></button></div>
    </div>`;
  }
  const nose = app.dogHold.focus;
  // Over someone, the rules offer the dig whatever her nose is doing: the big button is that, at once.
  const offered = /Investigate/.test(d.interaction);
  // At a place already marked she digs beside whoever is there: the button says so, and says when she is.
  const marked = /is marked here|is still under/.test(d.interaction);
  const helping = /^Digging for /.test(d.interaction);
  const main = helping
    ? `<button type="button" class="action action--dog is-held" data-act="dog" data-id="investigate" data-key="dog-main" aria-label="Moxie is digging. Move to stop"><b>Digging</b><small>Move to stop</small></button>`
    : marked && d.digProgress <= 0
      ? `<button type="button" class="action action--dog action--now" data-act="dog" data-id="investigate" data-key="dog-main" aria-label="Dig: help dig here"><b>Dig</b><small>Help dig here</small></button>`
    : d.digProgress > 0
    ? `<button type="button" class="action action--dog" data-act="dog" data-id="cancel" data-key="dog-main" aria-label="Stop pawing"><b>Stop</b><small>Pawing at the snow</small></button>`
    : offered || (nose && !searching(app))
      ? `<button type="button" class="action action--dog${offered ? ' action--now' : ''}" data-act="dog" data-id="investigate" data-key="dog-main" aria-label="Investigate: paw at the snow here"><b>Investigate</b><small>Where the scent is strong</small></button>`
      : `<button type="button" class="action action--dog" data-act="dog" data-id="jump" data-key="dog-main" aria-label="Jump"><b>Jump</b><small>Over a snowbank</small></button>`;
  return `<div class="deck deck--moxie" role="toolbar" aria-label="Moxie">
    <div class="deck__quick">
      ${lead}
      <button type="button" class="qt" data-act="dog" data-id="bark" data-key="dog-bark" aria-label="Bark">${ICON.sound}<span class="qt__name">Bark</span></button>
      <button type="button" class="qt${nose ? ' is-on' : ''}" data-act="dog-nose" data-key="dog-nose" aria-pressed="${nose}" aria-label="Nose down: read the scent">${ICON.nose}<span class="qt__name">Nose</span></button>
    </div>
    <div class="deck__main">
      <button type="button" class="qt${app.dogHold.sprint ? ' is-on' : ''}" data-act="dog-sprint" data-key="dog-sprint" aria-label="Sprint: hold">${ICON.sprint}<span class="qt__name">Sprint</span></button>
      ${main}
    </div>
  </div>`;
}

/** The controller's legend while Moxie is played. */
export function moxiePadRows(app: App): [string, string][] {
  const d = app.sim.state.control.moxie;
  const nose = d.gait === 'sniff' || d.gait === 'dig';
  return [
    ['LS', 'Run'], ['RS', 'Look: turn · up / down'], ['RT', 'Running: Sprint · Still: Nose'], ['LT', 'Nose'],
    // In the air A is a trick by the stick (let go: Superdog, to a side: Helicopter 360, pulled back: Backflip) and B rolls her.
    ['A', nose ? 'Investigate' : d.jumpHeight > 0 ? 'Trick (+ stick)' : 'Jump · again: Trick'], ['X/Y', 'Investigate / Bark'],
    ['B', d.jumpHeight > 0 ? 'Barrel Roll' : d.digProgress > 0 ? 'Stop' : 'Sit'],
    ['LB/RB', 'View'], ['D-pad ←', 'Hold: Lead'], ['D-pad ↑', 'Commands'], ['D-pad ↓/→', 'Camera out / in'], ['View', 'Map'], ['Menu', 'Pause'],
  ];
}

const sheetButton = (id: string, label: string, note = ''): string =>
  `<button type="button" class="btn" data-act="pad-command" data-id="${id}"><span class="btn__label">${esc(label)}${note ? `<small>${esc(note)}</small>` : ''}</span></button>`;

/** The Lead's commands menu: the way to Moxie, with its reason on it when it cannot happen. */
export function switchSheetRow(app: App): string {
  if (!switchOffered(app)) return '';
  return `<h3>Lead and Moxie</h3><div class="sheet__row">${sheetButton('switch', 'Play as Moxie', app.checkSwitch() ?? 'Or hold D-pad Left in the field')}</div>`;
}

/** D-pad Up while Moxie is played: what she can do, and the way back. None of the patrol's tools. */
export function moxieCommandsOverlay(app: App): string {
  const s = app.sim.state;
  const c = s.control;
  const h = s.tour?.headcount;
  const next = app.view === 'field' ? app.tour?.moxieContinueWaypoint() : null;
  return `<div class="overlay" role="dialog" aria-modal="true" aria-labelledby="pad-commands"><div class="sheet sheet--narrow">
    <h2 id="pad-commands">Moxie commands</h2>
    <p>${h ? `${h.withGroup} with group · ${h.separated} separated · ${h.awaitingRescue} needing assistance · ${h.total} total<br>` : ''}${c.leadStatus ? `Lead: ${esc(c.leadStatus)}` : 'The Lead is carrying on without you.'}</p>
    <div class="sheet__row">${sheetButton('switch', 'Switch to the Lead', app.checkSwitch() ?? 'Or hold D-pad Left')}${sheetButton('dog-camera', c.camera === 'tactical' ? "Moxie's eyes" : app.settings.moxieEyes ? 'Follow camera' : 'Tactical camera', c.camera === 'tactical' ? 'First-Person, her nose in front' : app.settings.moxieEyes ? 'Behind Moxie' : 'From above, north up')}</div>
    <h3>Moxie</h3>
    <div class="sheet__row">${sheetButton('dog-bark', next ? 'Bark to continue' : 'Bark', next ?? 'Tell the Lead')}${sheetButton('dog-sit', c.moxie.digProgress > 0 ? 'Stop pawing' : c.moxie.gait === 'sit' ? 'Stand' : 'Sit')}</div>
    <p class="sheet__note">When everyone is gathered, bark to ask the Lead to continue on the approved route. Patrol tools and rescue decisions still need the Lead.</p>
    <div class="sheet__row">${sheetButton('browse', 'Browse all HUD controls')}</div>
    <button type="button" class="btn" data-act="close-overlay"><span class="btn__label">Back to the snow</span></button>
  </div></div>`;
}

/** Her controls, for the help: the rows for the input in the player's hands, and the keyboard's where there is one too. */
export function moxieHelp(app: App): string {
  if (app.playground) return '';
  const table = (rows: readonly ControlRow[]): string => `<dl class="keys">${rows.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>`;
  const keys = table([SWITCH_KEY, ...MOXIE_KEYS]);
  const body = app.controllerActive ? table([SWITCH_PAD, ...MOXIE_PAD]) : app.touch ? `${table([SWITCH_TOUCH, ...MOXIE_TOUCH])}${app.hybrid ? `<h3>Moxie: keyboard</h3>${keys}` : ''}` : keys;
  return `<h3 id="help-moxie">Playing as Moxie</h3>
    <p class="sheet__note">Change places with Moxie out on the mountain. She runs, jumps, reads scent, paws where it is strong and barks to tell the Lead. Probing, digging someone out, patient care, the group and every patrol tool stay with the Lead, who carries on by themselves while you are away. Every cue she gives is on screen, in sound and on the controller.</p>
    ${body}`;
}
