import type { App } from '../app/app';
import { padGlyph } from '../app/gamepad-ui';
import type { GamepadSettings } from '../app/gamepad';
import { padRideHelpRows, padRideHelpShown } from '../app/pad-ride-help';
import { probeTakesA } from '../app/probe-pad';
import { rosterWord } from '../app/roster';
import { actionLabel } from '../app/touch';
import type { AbilityId } from '../sim/types';
import { esc } from './morph';
import { moxiePadRows, switchOffered, switchSheetRow } from './moxie-panels';
import { probePadCard, probePadTutorial } from './probe-panels';
import { canRockSnowmobile, isSnowmobileDeepStuck } from '../sim/snowmobile';

const TOOL_NAME: Record<AbilityId, string> = {
  'moxie-search': 'Moxie: Search', 'moxie-recall': 'Moxie: Recall', probe: 'Echo Probe',
  'patrol-charge': 'Patrol Charge', 'ridge-cannon': 'Ridge Cannon', drone: 'Drone',
  snowcat: 'Snowcat · Call Ines', helicopter: 'Helicopter',
};

export { padGlyph } from '../app/gamepad-ui';

/**
 * The controller at the snowcat's sticks: the machine's own controls, the camera's, and what A will do here.
 * R3 names the camera a click goes to, so the row says where the picture is about to be.
 */
export function catPadRows(app: App): [string, string][] {
  const s = app.sim.state;
  const action = app.sim.currentInteraction();
  const shown = app.catViewShown;
  return [
    ['LS', 'Steer'], ['RT', 'Throttle'], ['LT', 'Brake / Reverse'],
    ['RS', shown === 'cab' ? 'Glance' : 'Look'],
    ['R3', shown === 'cab' ? 'Outside' : shown === 'exterior' ? 'Cab' : 'Camera'],
    // Held against something, A puts it back on its road. X does the same, as it rights the snowmobile.
    [action?.id === 'recover-snowcat' ? 'A/X' : 'A', action ? actionLabel(action, s).title : 'Interact'],
    ['View', 'Map'], ['Menu', 'Pause'],
  ];
}

export function gamepadPrompts(app: App): string {
  if (!app.controllerActive || app.title) return '';
  const { phase, paused, player } = app.sim.state;
  const sled = app.sim.state.snowmobile.motion;
  const action = app.sim.currentInteraction();
  // A, by priority: whatever is offered (a rescue step, a door), a trick in the air, a push at a crawl, a jump at speed.
  const trick = !action ? app.sim.trickOffered({ x: app.pad.left.x, y: -app.pad.left.y }) : null;
  const style = trick ? app.sim.trickOffered({ x: app.pad.left.x, y: -app.pad.left.y }, true) : null;
  const takeoff = !action && !trick && app.sim.canPopRide() ? app.sim.takeoffAhead() : null;
  const riderA = action ? esc(actionLabel(action, app.sim.state).title)
    : trick ? `Trick: ${esc(trick)}`
    : app.sim.rideAHint() ?? (app.sim.canPropelRide() ? player.gear === 'ski' ? 'Hold: Pole push' : 'Hold: Kick push'
    : takeoff ? `Jump: ${esc(takeoff)}`
    : app.sim.canPopRide() ? 'Jump' : 'Interact');
  const glyphs = (rows: readonly (readonly [string, string])[]): string =>
    rows.map(([button, action]) => `<span>${padGlyph(button)} ${action}</span>`).join('');
  if (app.modal || paused || app.padHud) {
    const bonusDecision = !paused && !app.overlay && !app.dialog && app.bonusDecision;
    const finishTour = phase === 'debrief' && app.bonus?.stage === 'offered' && !app.overlay && !app.dialog;
    return `<div class="pad-prompts pad-prompts--menu">
      <span>${padGlyph('D-pad ↑ ↓')} Navigate</span>
      <span class="pad-prompts__select">${padGlyph('A')} Select</span>
      <span class="pad-prompts__adjust">${padGlyph('D-pad ← →')} Adjust</span>
      <span>${bonusDecision ? `${padGlyph('Menu')} Pause` : `${padGlyph('B')} ${finishTour ? 'Finish Tour' : 'Back'}`}</span>
      <span class="pad-prompts__scroll">${padGlyph('RS')} Scroll</span>
    </div>`;
  }
  const controls = app.playingMoxie && app.view === 'field' ? moxiePadRows(app) : app.view === 'ops'
      ? [['LS', 'Pan'], ['RS', 'Aim'], ['LT/RT', 'Zoom'], ['D-pad', 'Snap'],
        ['A', app.targeting ? 'Target' : app.tourTool || app.tourMove !== null ? 'Place' : 'Select'], ['X', 'HUD'],
        ...(!app.targeting && !app.tourTool && app.tourMove === null ? [['Y', 'Waypoint']] : []), ['B', 'Back']]
      : player.mode === 'snowcat' ? catPadRows(app)
      : [
        ['LS', player.mode === 'snowmobile' ? 'Steer' : player.mode === 'ski' ? 'Carve' : 'Move'],
        ['RS', 'Look'], ['R3', app.leadFollowShown && app.leadRig.turned ? 'Recenter' : 'Camera'],
        ...(player.mode === 'ski' && !player.hike ? [['LT/RT', 'Brake / Tuck'], ['L3', 'Hike']] : player.hike ? [['L3', 'Clip in']] : []),
        ...(player.mode === 'snowmobile' ? [['RT', 'Throttle'], ['LT', 'Brake / Reverse'],
          ['X', sled?.status === 'tipped' || sled?.status === 'crashed' ? 'Right sled' : 'Hold + steer: pivot'],
          ...(sled && (canRockSnowmobile(sled) || (sled.status === 'bogged' && !isSnowmobileDeepStuck(sled))) ? [['B', 'Rock']] : []),
          ['A', 'Dismount stopped'], ['D-pad ↑', 'Commands']]
          : app.dayOff ? [['A', riderA], ...(style ? [['X', `Style: ${esc(style)}`]] : []), ...(player.mode === 'ski' && !player.hike ? [['RB', 'Jump']] : []), ['D-pad ↑', 'Day controls']]
          : [['A', probeTakesA(app) ? 'Ping' : riderA], ...(style ? [['X', `Style: ${esc(style)}`]] : []), ['D-pad ↑', 'Commands'], ['LB/RB', 'Tools']]),
        ...(app.tour && phase !== 'muster' ? [['X/Y', 'Hold / Follow']] : []),
        ...(switchOffered(app) ? [['D-pad ←', 'Hold: Moxie']] : []),
        ['View', 'Map'], ['Menu', 'Pause'],
      ];
  return `<div class="pad-prompts">${glyphs(controls as [string, string][])}</div>`;
}

const btn = (act: string, label: string, extra = '', note = ''): string =>
  `<button type="button" class="btn" data-act="${act}" ${extra}><span class="btn__label">${esc(label)}${note ? `<small>${esc(note)}</small>` : ''}</span></button>`;

export function selectedGuestText(app: App): string {
  const g = app.sim.state.tour?.guests.find((guest) => guest.id === app.selectedGuest);
  return g ? `${g.name} · ${rosterWord(g, 'full')} · ${g.line}` : '';
}

export function gamepadStatus(app: App): string {
  if (!app.controllerActive || app.title || app.modal || app.sim.state.paused || app.padHud) return '';
  // In a search the Echo Probe has its own card, picked or not. Any other picked tool keeps the line below.
  const card = probePadCard(app, app.probePad);
  if (app.padTool && !card) {
    const tool = app.sim.abilities(app.selection.zone ?? app.sim.state.mark).find((a) => a.id === app.padTool);
    return `<div class="pad-status" role="status">${esc(TOOL_NAME[app.padTool])}${tool && !tool.ok ? ` · ${esc(tool.reason)}` : ''} ${padGlyph('A')} Use ${padGlyph('B')} Cancel</div>`;
  }
  const guest = selectedGuestText(app);
  const gp = app.settings.gamepad;
  return `${card}${padRideHelp(app)}${probePadTutorial(app, gp.enabled && gp.vibration)}${guest ? `<div class="pad-status" role="status">${esc(guest)}</div>` : ''}`;
}

/** First Tracks' first run with a controller: every riding control on one card, until B puts it away. */
export function padRideHelp(app: App): string {
  if (!padRideHelpShown(app)) return '';
  const gear = app.sim.state.player.gear;
  const rows = padRideHelpRows(gear).map(([button, text]) => `<li><span class="pad-ride-help__key">${padGlyph(button)}</span><span>${esc(text)}</span></li>`).join('');
  return `<div class="pad-ride-help" role="note" data-key="pad-ride-help">
    <b class="pad-ride-help__title">Riding with a controller · ${gear === 'ski' ? 'skis' : 'snowboard'}</b>
    <ul>${rows}</ul>
    <p class="pad-ride-help__foot"><span>${padGlyph('View')} Map ${padGlyph('Menu')} Pause</span><b>${padGlyph('B')} Got it</b></p>
  </div>`;
}

export function commandsOverlay(app: App): string {
  const t = app.sim.state.tour;
  const h = t?.headcount;
  const guest = selectedGuestText(app);
  const g = t?.guests.find((q) => q.id === app.selectedGuest);
  const to = app.bonusWaypoint();
  const available = app.sim.abilities(app.selection.zone ?? app.sim.state.mark);
  const recovery = app.sim.vehicleRecoveryOffered();
  const recoveryReason = recovery ? app.sim.checkCallTomasRecovery() ?? '' : '';
  const tool = (id: AbilityId): string => {
    const found = available.find((a) => a.id === id);
    return btn('pad-command', TOOL_NAME[id], `data-id="${id}"`, found && !found.ok ? found.reason : '');
  };
  return `<div class="overlay" role="dialog" aria-modal="true" aria-labelledby="pad-commands"><div class="sheet sheet--narrow">
    <h2 id="pad-commands">${h ? 'Group & patrol commands' : 'Patrol commands'}</h2>
    ${h ? `<p>${h.withGroup} with group · ${h.separated} separated · ${h.awaitingRescue} needing assistance · ${h.atLodge + h.handedOff} home · ${h.total} total</p>
      <div class="sheet__row">${btn('pad-guest', 'Previous guest', 'data-dir="-1"')}${btn('pad-guest', 'Next guest', 'data-dir="1"')}</div>
      <p role="status">${guest ? esc(guest) : 'Select a guest to inspect.'}${g && app.sim.state.phase === 'muster' ? `<br>${esc(g.note)} · ${t.beaconsChecked && g.beacon ? 'Beacon checked' : 'Beacon not checked'}` : ''}</p>
      <div class="sheet__row">${btn('pad-command', 'Hold / Regroup', 'data-id="hold"')}${btn('pad-command', 'Follow Me', 'data-id="follow"')}
      ${app.tour?.paceControl ? btn('pad-command', 'Slow the Pace', 'data-id="slow"') : ''}</div>` : ''}
    ${app.playground ? '' : `<h3>Moxie & rescue</h3><div class="sheet__row">${tool('moxie-search')}${tool('moxie-recall')}${tool('probe')}${tool('snowcat')}</div>`}
    ${recovery ? `<h3>Vehicle recovery</h3><div class="sheet__row">${btn('pad-command', 'Call Tomas — Vehicle Recovery', 'data-id="vehicle-recovery"', recoveryReason)}</div>` : ''}
    <h3>Riding & HUD</h3>
    <div class="sheet__row">${app.playground ? '' : btn('pad-command', to ? to.retreat ? 'Walk Back' : 'Go to the Lift' : t ? 'Ride the Line' : 'Follow Route', 'data-id="ride"')}
    ${app.sim.canHike() ? btn('pad-command', app.sim.state.player.gear === 'board' ? 'Switch to skis' : 'Switch to snowboard', 'data-id="gear"') : ''}
    ${btn('pad-command', 'Toggle Riding HUD', 'data-id="hud"')}${btn('pad-command', 'Browse all HUD controls', 'data-id="browse"')}</div>
    ${switchSheetRow(app)}
    ${btn('close-overlay', 'Back to the snow')}
  </div></div>`;
}

export const PAD_TOGGLES = ['enabled', 'invertY', 'invertX', 'autoRecenter', 'vibration', 'swapBumpers'] as const;
export const PAD_RANGES = {
  steerSensitivity: [0.5, 1.6, 0.05],
  leftDeadZone: [0.05, 0.4, 0.01],
  rightDeadZone: [0.05, 0.4, 0.01],
  cameraSensitivity: [0.5, 1.6, 0.05],
  followDistance: [0.8, 1.45, 0.05],
  recenterSpeed: [0.5, 1.6, 0.05],
  recenterDelay: [0.5, 2.5, 0.05],
  rearGlanceTime: [1, 2, 0.05],
  intensity: [0, 1, 0.05],
  ridingIntensity: [0, 1, 0.05],
  alertIntensity: [0, 1, 0.05],
} as const satisfies Partial<Record<keyof GamepadSettings, readonly number[]>>;

export function gamepadSettingsPanel(app: App, vibrationStatus: string): string {
  const gp = app.settings.gamepad;
  const toggle = (id: typeof PAD_TOGGLES[number], label: string, note: string): string => {
    const on = gp[id];
    return `<button type="button" class="toggle${on ? ' is-on' : ''}" role="switch" aria-checked="${on}" data-act="pad-toggle" data-key="${id}" data-value="${on ? '0' : '1'}"><span class="toggle__knob"></span><span><b>${label}</b><small>${note}</small></span></button>`;
  };
  const range = (id: keyof typeof PAD_RANGES, label: string): string => {
    const [min, max, step] = PAD_RANGES[id];
    return `<label class="pad-range" data-key="${id}"><b>${label} <output>${Math.round(gp[id] * 100)}%</output></b><input type="range" aria-label="${label}" data-pad-range="${id}" min="${min}" max="${max}" step="${step}" value="${gp[id]}"></label>`;
  };
  return `<section class="pad-settings" aria-labelledby="gamepad-title">
    <h3 id="gamepad-title">Gamepad &amp; follow camera</h3>
    ${toggle('enabled', 'Xbox controller', 'Turning this off leaves keyboard, mouse and touch enabled')}
    ${range('steerSensitivity', 'Steering sensitivity')}${range('leftDeadZone', 'Left-stick dead zone')}
    ${range('rightDeadZone', 'Right-stick dead zone')}${range('cameraSensitivity', 'Camera sensitivity')}
    ${toggle('invertY', 'Invert camera Y', 'Field camera only; map cursor stays screen-relative')}
    ${toggle('invertX', 'Invert camera X', 'Third-Person Follow only: stick right turns the view left')}
    ${toggle('autoRecenter', 'Recenter the follow camera', gp.autoRecenter ? 'Goes back behind the Lead once you let the stick go and are moving' : 'Off: the view stays where the stick leaves it. Click R3 to put it back')}
    ${range('followDistance', 'Lead follow distance')}
    ${range('recenterSpeed', 'Lead recenter speed')}${range('recenterDelay', 'Lead recenter delay')}
    ${range('rearGlanceTime', 'Rear glance duration (tap)')}
    ${toggle('swapBumpers', 'Swap bumpers', 'Reverse previous and next bindings')}
    <h4>Vibration</h4>
    <p class="sheet__note">${esc(vibrationStatus)}. Turning vibration off does not disable visual or audio alerts.</p>
    ${toggle('vibration', 'Vibration', 'Optional gameplay feedback')}
    ${range('intensity', 'Master intensity')}${range('ridingIntensity', 'Riding intensity')}${range('alertIntensity', 'Alert intensity')}
    <div class="sheet__row">${btn('pad-vibration-test', 'Test vibration')}${btn('pad-reset', 'Reset gamepad defaults')}</div>
  </section>`;
}
