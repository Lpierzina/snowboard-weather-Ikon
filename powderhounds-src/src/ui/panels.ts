// HUD markup. Each function reads the shared simulation state and returns a
// string; hud.ts patches the result into the page. Nothing here changes state.

import type { App } from '../app/app';
import { ABILITY_ORDER } from '../app/app';
import { dist } from '../sim/geometry';
import { STABILIZE_STEPS, TUNING } from '../sim/mission';
import type { LandmarkId, ManagedZoneId, ZoneId } from '../sim/resort';
import { LANDMARKS, MANAGED_ZONE_IDS, ZONES, controlPointOf, treelineY, zoneAt } from '../sim/resort';
import { ALTERNATE_SEED, DEFAULT_SEED } from '../sim/scenario';
import { clockText } from '../sim/scoring';
import { bandWords } from '../sim/search';
import { HAZARD_LABELS, bandLabel, loadLabel, slopeLabel, trendLabel } from '../sim/snowpack';
import type { AbilityId, AbilityStatus, MissionState, Observation, Phase, ZoneStatus } from '../sim/types';
import type { IconName } from './icons';
import { ICON } from './icons';
import { esc } from './morph';

const PHASE_NAME: Record<Phase, string> = {
  briefing: 'Briefing at the Patrol Hut',
  opening: 'Opening window',
  storm: 'Storm pulse',
  incident: 'Incident response',
  evacuation: 'Evacuation',
  debrief: 'Debrief',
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

const STATUS_LABEL: Record<ZoneStatus, string> = {
  open: 'Open',
  closed: 'Closed',
  'needs-recheck': 'Needs recheck',
  rechecked: 'Rechecked, still closed',
};
const STATUS_ICON: Record<ZoneStatus, IconName> = { open: 'ring', closed: 'cross', 'needs-recheck': 'query', rechecked: 'check' };

interface ButtonOptions {
  reason?: string | null;
  primary?: boolean;
  data?: Record<string, string>;
  icon?: IconName;
  hint?: string;
  small?: boolean;
  selected?: boolean;
}

/** A button that stays pressable when unavailable, so pressing it can say why. The reason is also printed under it. */
function button(act: string, label: string, o: ButtonOptions = {}): string {
  const data = Object.entries(o.data ?? {})
    .map(([k, v]) => ` data-${k}="${esc(v)}"`)
    .join('');
  const cls = ['btn', o.primary ? 'btn--primary' : '', o.reason ? 'btn--locked' : '', o.small ? 'btn--small' : '', o.selected ? 'btn--selected' : ''].filter(Boolean).join(' ');
  return `<button type="button" class="${cls}" data-act="${act}"${data}${o.reason ? ' aria-disabled="true"' : ''}${o.selected ? ' aria-pressed="true"' : ''}>${
    o.icon ? ICON[o.icon] : ''
  }<span class="btn__label">${esc(label)}${o.hint ? `<small>${esc(o.hint)}</small>` : ''}</span>${o.reason ? `<span class="btn__why">${ICON.lock}${esc(o.reason)}</span>` : ''}</button>`;
}

function statusChip(app: App, id: ZoneId): string {
  const s = app.sim.state;
  if (ZONES[id].kind === 'boundary') return `<span class="chip chip--boundary">${ICON.cross}Out of bounds</span>`;
  const status = s.zones[id].status;
  return `<span class="chip chip--${status}">${ICON[STATUS_ICON[status]]}${STATUS_LABEL[status]}</span>`;
}

export function whereAmI(s: MissionState): string {
  const p = s.player.pos;
  const zone = zoneAt(p);
  if (zone) return zone.name;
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
  if (s.phase === 'briefing') {
    clock = `<div class="clock">${ICON.clock}<span>Recon time left</span><b>${s.briefing.budgetTotal - s.briefing.budgetUsed} min</b></div>`;
  } else if (s.phase === 'opening') {
    const low = s.clock.openingRemaining < 45;
    clock = `<div class="clock${low ? ' clock--warn' : ''}">${ICON.clock}<span>Storm pulse in</span><b>${clockText(s.clock.openingRemaining)}</b></div>`;
  } else if (s.phase === 'storm') {
    clock = `<div class="clock clock--warn">${ICON.wind}<span>Storm pulse</span><b>hold</b></div>`;
  } else {
    clock = `<div class="clock clock--incident${s.clock.incidentRunning ? ' is-running' : ''}" role="timer" aria-label="Incident clock">${ICON.clock}<span>Incident clock</span><b id="incident-clock">${clockText(s.clock.incident ?? 0)}</b></div>`;
  }
  const ceiling = s.weather.ceiling;
  const heli = ceiling === 'grounded' ? 'Helicopter grounded' : ceiling === 'flyable' ? 'Helicopter flyable' : 'Helicopter on standby';
  return `<div class="status">
    <div class="status__phase"><b>${PHASE_NAME[s.phase]}</b><span id="where">${esc(whereAmI(s))}</span></div>
    ${clock}
    <div class="status__wx"><span>${ICON.wind}${esc(s.weather.label)} · ${Math.round(s.weather.windKmh)} km/h</span><span class="heli heli--${ceiling}">${ICON[ceiling === 'grounded' ? 'cross' : ceiling === 'flyable' ? 'check' : 'query']}${heli}</span></div>
  </div>`;
}

export function topButtons(app: App): string {
  const s = app.sim.state;
  const ops = app.view === 'ops';
  return `<div class="topbtns">
    <button type="button" class="tbtn tbtn--wide" data-act="view" aria-label="${ops ? 'Switch to field view' : 'Open the operations map'} (M)">${ICON[ops ? 'field' : 'map']}<span>${ops ? 'Field' : 'Map'}</span><kbd>M</kbd></button>
    <button type="button" class="tbtn${s.paused ? ' is-on' : ''}" data-act="pause" aria-label="${s.paused ? 'Resume' : 'Pause'} (Space)" aria-pressed="${s.paused}">${ICON[s.paused ? 'play' : 'pause']}</button>
    <button type="button" class="tbtn" data-act="help" aria-label="Controls and help (H)">${ICON.help}</button>
    <button type="button" class="tbtn" data-act="settings" aria-label="Settings">${ICON.gear}</button>
  </div>`;
}

// --- party -------------------------------------------------------------------

function bar(value: number, cls: string, label: string): string {
  const pct = Math.round(Math.max(0, Math.min(1, value)) * 100);
  return `<span class="bar ${cls}" role="img" aria-label="${esc(label)} ${pct}%"><i style="width:${pct}%"></i></span>`;
}

function member(key: string, portrait: string, name: string, line: string, extra = '', cls = ''): string {
  return `<div class="member ${cls}" data-key="${key}"><span class="portrait portrait--${portrait}"></span><div class="member__body"><b>${esc(name)}</b><span class="member__line">${esc(line)}</span>${extra}</div></div>`;
}

export function party(app: App): string {
  const s = app.sim.state;
  const p = s.player;
  const mode = p.mode === 'foot' ? 'On foot' : p.mode === 'snowmobile' ? 'On the snowmobile' : p.mode === 'towing' ? 'Towing the rescue sled' : 'Driving the snowcat';
  const channel = p.channel ? bar(p.channel.elapsed / p.channel.duration, 'bar--amber', p.channel.kind === 'recheck' ? 'Inspecting' : 'Stabilising') : '';
  const lead = member('lead', 'lead', 'Lead (you)', p.channel ? (p.channel.kind === 'recheck' ? `Inspecting ${p.channel.zoneId ? ZONES[p.channel.zoneId].name : ''}` : 'Stabilising the patient') : mode, channel);

  const m = s.moxie;
  const moxieClass = m.state === 'alert' ? 'member--alert' : m.state === 'clue' || m.state === 'interest' ? 'member--clue' : m.state === 'recovering' ? 'member--rest' : '';
  const stateIcon = m.state === 'alert' ? '<span class="badge badge--alert">!</span>' : m.state === 'clue' || m.state === 'interest' ? '<span class="badge badge--clue">?</span>' : m.state === 'recovering' ? '<span class="badge badge--rest">z</span>' : '';
  const cue = m.state === 'recovering' ? `Recovering: ${Math.ceil(m.recoverIn)} s` : m.aboard ? 'Riding with the patient' : m.cue;
  const moxie = member('moxie', 'moxie', 'Moxie', cue, bar(m.stamina / 100, m.stamina < 30 ? 'bar--low' : 'bar--teal', 'Stamina') + stateIcon, moxieClass);

  const tomas = member('tomas', 'tomas', 'Tomas', s.tomas.status);
  const cat = member('ines', 'ines', 'Ines · Snowcat', s.cat.state === 'enroute' ? `Climbing: ${Math.round(s.cat.remaining)} m to Bowl Bench` : s.cat.status);
  const flight = s.phase === 'briefing' ? '' : member('flight', 'flight', 'Flight', s.heli.status, '', s.heli.state === 'grounded' ? 'member--off' : '');

  let patient = '';
  if (s.patient) {
    const c = s.patient.condition;
    const level = c === 'Stable' ? 4 : c === 'Guarded' ? 3 : c === 'Serious' ? 2 : 1;
    const pips = [1, 2, 3, 4].map((i) => `<i class="${i <= level ? 'on' : ''}"></i>`).join('');
    const where = s.patient.carrier === 'snow' ? (s.patient.stabilized ? 'Packaged' : `Needs stabilising (${s.patient.stabilizeStep} of ${TUNING.stabilizeSteps})`) : s.patient.carrier === 'sled' ? 'In the rescue sled' : s.patient.carrier === 'snowcat' ? 'Warm in the snowcat' : s.patient.carrier === 'helicopter' ? 'With the flight crew' : 'Delivered';
    patient = member('patient', 'patient', `${s.patient.name} · ${c}`, where, `<span class="pips pips--${c.toLowerCase()}" role="img" aria-label="Condition ${c}">${pips}</span>`, `member--patient member--${c.toLowerCase()}`);
  }
  return `<div class="party">${lead}${moxie}${tomas}${cat}${flight}${patient}</div>`;
}

// --- tracker -----------------------------------------------------------------

interface Objective {
  done: boolean;
  text: string;
  optional?: boolean;
}

function objectives(app: App): { title: string; items: Objective[]; extra: string } {
  const s = app.sim.state;
  const closed = MANAGED_ZONE_IDS.filter((id) => s.zones[id].status !== 'open');
  const pending = MANAGED_ZONE_IDS.filter((id) => s.zones[id].status === 'needs-recheck');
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
      return {
        title: 'Burial in Hourglass Gully',
        items: [
          { done: reached, text: 'Reach the debris in Hourglass Gully' },
          { done: alerted || strike, text: 'Send Moxie (1) to narrow the search', optional: true },
          { done: strike, text: 'Confirm the spot with the Echo Probe (3)' },
          { done: out, text: 'Dig (hold E)' },
          { done: false, text: out ? `Stabilise the patient (E): ${s.patient?.stabilizeStep ?? 0} of ${TUNING.stabilizeSteps}` : 'Stabilise the patient (E)' },
        ],
        extra: '',
      };
    }
    case 'evacuation': {
      const flyable = s.weather.ceiling === 'flyable';
      const cat = s.cat.state;
      const items: Objective[] = [];
      if (s.player.mode === 'snowcat') items.push({ done: false, text: 'Drive Homeward to the Base Aid Station, then unload (E)' });
      else {
        items.push({ done: false, text: cat === 'parked' ? 'Snowcat: call it (7), then tow the sled to Bowl Bench' : cat === 'enroute' ? `Snowcat: tow the sled to Bowl Bench. ${Math.round(s.cat.remaining)} m out` : 'Snowcat is at Bowl Bench: tow the sled to it and load (E)' });
        if (flyable) items.push({ done: false, text: s.heli.state === 'landed' ? 'Helicopter is on the pad: tow to Bench Landing Zone and hand off (E)' : s.heli.state === 'inbound' ? 'Helicopter inbound: tow to Bench Landing Zone' : 'Helicopter: call it (8), then tow to Bench Landing Zone' });
        items.push({ done: false, text: 'Or tow the sled down Homeward to the Base Aid Station', optional: true });
      }
      return { title: s.facts.deliveredAt !== null ? 'Patient delivered' : 'Get the patient to care', items, extra: '' };
    }
    default:
      return { title: 'Shift over', items: [], extra: '' };
  }
}

export function tracker(app: App, open: boolean): string {
  const o = objectives(app);
  const current = o.items.find((i) => !i.done && !i.optional) ?? o.items.find((i) => !i.done);
  const wp = app.sim.state.waypoint;
  const p = app.sim.state.player.pos;
  const waypoint = wp
    ? `<div class="tracker__wp">${ICON.flag}<span>${esc(wp.label)} · ${Math.round(dist(wp.pos, p))} m</span><button type="button" class="link" data-act="ride" aria-label="Follow the route to the waypoint (G)">Go <kbd>G</kbd></button><button type="button" class="link" data-act="clear-waypoint" aria-label="Clear waypoint">${ICON.cross}</button></div>`
    : '';
  return `<section class="tracker${open ? ' is-open' : ''}" aria-label="Objectives">
    <button type="button" class="tracker__head" data-act="tracker-toggle" aria-expanded="${open}"><b>${esc(o.title)}</b><span class="tracker__now">${current ? esc(current.text) : ''}</span></button>
    <ol class="tracker__list">${o.items.map((i) => `<li class="${i.done ? 'done' : ''}${i.optional ? ' optional' : ''}"><span class="tick">${i.done ? ICON.check : ''}</span><span>${esc(i.text)}</span></li>`).join('')}</ol>
    ${o.extra}${waypoint}
  </section>`;
}

// --- ability bar -------------------------------------------------------------

export function abilityBar(app: App): string {
  const s = app.sim.state;
  const droneTarget = app.selection.zone ?? s.mark;
  const statuses = app.sim.abilities(droneTarget);
  const cell = (id: AbilityId, index: number): string => {
    const a = statuses.find((x) => x.id === id) as AbilityStatus;
    const info = ABILITY_INFO[id];
    const targeting = (id === 'moxie-search' && app.targeting === 'moxie') || (id === 'ridge-cannon' && app.targeting === 'cannon');
    const cd = a.cooldown > 0 && a.cooldownTotal > 0 ? Math.min(1, a.cooldown / a.cooldownTotal) : 0;
    const state = a.ok ? 'Ready' : a.reason;
    return `<button type="button" class="ab${a.ok ? '' : ' ab--locked'}${a.active ? ' ab--active' : ''}${targeting ? ' ab--targeting' : ''}" data-act="ability" data-id="${id}" data-key="${id}" aria-label="${index + 1}: ${esc(info.name)}. ${esc(state)}"${a.ok ? '' : ' aria-disabled="true"'}>
      <span class="ab__key">${index + 1}</span>${ICON[id]}
      ${a.uses !== null ? `<span class="ab__uses">${a.uses}</span>` : ''}
      ${cd > 0 ? `<span class="ab__cd" style="height:${Math.round(cd * 100)}%"></span><span class="ab__sec">${Math.ceil(a.cooldown)}</span>` : ''}
      ${a.ok ? '' : `<span class="ab__lock">${ICON.lock}</span>`}
      <span class="ab__tip" role="tooltip"><b>${esc(info.name)}</b><span>${esc(info.text)}</span><em class="${a.ok ? 'ok' : 'no'}">${a.ok ? 'Ready' : esc(a.reason)}</em></span>
    </button>`;
  };
  return `<div class="abilities" role="toolbar" aria-label="Abilities">${ABILITY_ORDER.map(cell).join('')}</div>`;
}

export function prompt(app: App): string {
  const s = app.sim.state;
  const parts: string[] = [];
  if (app.targeting === 'moxie') parts.push(`<div class="hintline hintline--target">${ICON['moxie-search']}Click where Moxie should search, within ${650} m of you. <kbd>Esc</kbd> cancels</div>`);
  if (app.targeting === 'cannon') parts.push(`<div class="hintline hintline--target">${ICON['ridge-cannon']}Pick a preset zone on the map: North Bowl or Kestrel Chutes. <kbd>Esc</kbd> cancels</div>`);
  if (app.route.length > 0) parts.push(`<div class="hintline">${ICON.flag}Following the route. Any move key takes over</div>`);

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
    const what = channel.kind === 'recheck' ? `Inspecting ${channel.zoneId ? ZONES[channel.zoneId].name : ''}` : `Stabilising: ${s.patient ? STABILIZE_STEPS[Math.min(s.patient.stabilizeStep, STABILIZE_STEPS.length - 1)] : ''}`;
    parts.push(`<div class="progress" role="progressbar"><span>${esc(what)}</span>${bar(channel.elapsed / channel.duration, 'bar--amber', what)}<b>hold still</b></div>`);
  }

  const action = app.sim.currentInteraction();
  if (action && !channel) {
    const label = action.id === 'dig' ? 'Dig (hold)' : action.label;
    parts.push(`<button type="button" class="prompt${action.ok ? '' : ' prompt--locked'}" data-act="interact"${action.ok ? '' : ' aria-disabled="true"'}><kbd>E</kbd><span>${esc(label)}</span>${action.ok ? '' : `<em>${ICON.lock}${esc(action.reason)}</em>`}</button>`);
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

export function toasts(app: App): string {
  const banner = app.banner && !app.modal ? `<div class="banner">${esc(app.banner.text)}</div>` : '';
  return `${banner}<div class="toasts" role="status" aria-live="polite">${app.toasts.map((t) => `<div class="toast toast--${t.tone}" data-key="t${t.id}">${t.tone === 'warn' ? ICON.lock : t.tone === 'good' ? ICON.check : ''}${esc(t.text)}</div>`).join('')}</div>`;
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
function panelToggle(min: boolean): string {
  return `<button type="button" class="tbtn panel__toggle" data-act="panel-toggle" aria-expanded="${!min}" aria-label="${min ? 'Expand panel' : 'Collapse panel to see the map'}">${min ? ICON['chevron-up'] : ICON['chevron-down']}</button>`;
}

export function zonePanel(app: App, id: ZoneId, min = false): string {
  const s = app.sim.state;
  const sim = app.sim;
  const zone = ZONES[id];
  const z = s.zones[id];
  const boundary = zone.kind === 'boundary';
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
  actions.push(button('zone', s.mark === id ? 'Unmark zone' : 'Mark zone', { data: { ...zd, action: 'mark' }, icon: 'pin', small: true, selected: s.mark === id }));
  actions.push(button('zone', 'Set waypoint', { data: { ...zd, action: 'waypoint' }, icon: 'flag', small: true }));

  const work: string[] = [];
  if (s.phase === 'briefing') {
    work.push(button('zone', 'Visit the field site', { data: { ...zd, action: 'field' }, hint: `${TUNING.fieldMinutes} min · hands in the snow`, reason: sim.checkRecon('field', id) }));
    work.push(button('zone', 'Fly the drone', { data: { ...zd, action: 'drone' }, icon: 'drone', hint: `${TUNING.droneMinutes} min · surface look, ${s.drone.batteries} batter${s.drone.batteries === 1 ? 'y' : 'ies'}`, reason: sim.checkRecon('drone', id) }));
  }
  if (!boundary) {
    if (z.status === 'open') work.push(button('zone', 'Close zone', { data: { ...zd, action: 'close' }, icon: 'cross', reason: sim.checkClose(id) }));
    else work.push(button('zone', 'Reopen zone', { data: { ...zd, action: 'reopen' }, icon: 'ring', reason: sim.checkReopen(id) }));
  }
  if (!boundary && s.phase !== 'briefing') {
    work.push(button('zone', 'Ridge Cannon', { data: { ...zd, action: 'cannon' }, icon: 'ridge-cannon', hint: 'preset zone, confirm to fire', reason: sim.checkCannon(id) }));
    work.push(button('zone', 'Send the drone', { data: { ...zd, action: 'drone' }, icon: 'drone', hint: `${s.drone.batteries} batter${s.drone.batteries === 1 ? 'y' : 'ies'} left`, reason: sim.checkDrone(id) }));
    work.push(button('zone', `Post Tomas at ${controlPointOf(id as ManagedZoneId).name}`, { data: { ...zd, action: 'tomas' }, hint: 'he rechecks from there', reason: sim.checkSendTomas(id) }));
  }
  if (boundary && s.phase === 'incident') {
    work.push(button('zone', 'Send the drone over the debris', { data: { ...zd, action: 'drone' }, icon: 'drone', hint: 'marks surface objects only', reason: sim.checkDrone(id) }));
  }

  const note = boundary
    ? '<p class="panel__note">Outside the operating area. Permanently closed, never controlled, and nobody is posted here.</p>'
    : `<p class="panel__note">${ICON['patrol-charge']}Patrol Charge and hands-on rechecks happen at <b>${esc(controlPointOf(id as ManagedZoneId).name)}</b>, the amber pole above the zone. After any control work the zone reads <b>Needs recheck</b>, never Safe.</p>`;

  return `<aside class="panel panel--zone${min ? ' is-min' : ''}" aria-label="${esc(zone.name)}">
    <header class="panel__head"><div><h2>${esc(zone.name)}</h2>${statusChip(app, id)}</div><div class="panel__btns">${panelToggle(min)}<button type="button" class="tbtn" data-act="deselect" aria-label="Close panel">${ICON.cross}</button></div></header>
    ${min ? '' : `<div class="panel__scroll">
      <div class="estimate"><h3>Hazard estimate <small>fictional game model</small></h3><div class="band band--${band.confidence}" role="img" aria-label="Estimate ${esc(bandLabel(band))}, ${band.confidence}">${segments}</div><p><b>${esc(bandLabel(band))}</b> · ${confidence}</p></div>
      <dl class="readings">${rows}</dl>
      <div class="panel__actions">${actions.join('')}</div>
      <div class="panel__work">${work.join('')}</div>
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
  const d = Math.round(dist(l.pos, s.player.pos));
  return `<aside class="panel panel--landmark${min ? ' is-min' : ''}" aria-label="${esc(l.name)}">
    <header class="panel__head"><div><h2>${esc(l.name)}</h2><span class="chip">${kind[l.kind]}${l.memorable ? ' · landmark' : ''}</span></div><div class="panel__btns">${panelToggle(min)}<button type="button" class="tbtn" data-act="deselect" aria-label="Close panel">${ICON.cross}</button></div></header>
    ${min ? '' : `<div class="panel__scroll">
      <p>${esc(l.blurb)}</p>
      ${here.map((h) => `<p class="panel__note">${esc(h)}</p>`).join('')}
      <p class="panel__dist">${d} m from you</p>
      <div class="panel__actions">${button('landmark-waypoint', 'Set waypoint', { data: { id }, icon: 'flag', selected: s.waypoint?.landmarkId === id })}</div>
    </div>`}
  </aside>`;
}

export function mapTools(app: App): string {
  if (app.view !== 'ops') return '';
  return `<div class="maptools" role="group" aria-label="Map view">
    <button type="button" class="tbtn" data-act="zoom" data-dir="1" aria-label="Zoom in">${ICON.plus}</button>
    <button type="button" class="tbtn" data-act="zoom" data-dir="-1" aria-label="Zoom out">${ICON.minus}</button>
    <button type="button" class="tbtn tbtn--wide tbtn--fit" data-act="fit" aria-label="Fit Resort: show the whole mountain (F)" title="Fit Resort (F)">${ICON.fit}<span>Fit<b> Resort</b></span></button>
  </div>
  <div class="legend" aria-label="Map legend">
    <span><i class="lg lg--groomed"></i>Groomed run</span><span><i class="lg lg--cat"></i>Cat track</span><span><i class="lg lg--traverse"></i>Patrol traverse</span><span><i class="lg lg--lift"></i>Chairlift</span>
    <span><i class="lg lg--open"></i>Open to guests</span><span><i class="lg lg--closed"></i>Closed</span><span><i class="lg lg--recheck"></i>Needs recheck</span><span><i class="lg lg--oob"></i>Out of bounds</span>
    <span class="legend__tip">Open is access, not a snowpack verdict. Click a zone or landmark · right-click sets a waypoint · drag and scroll to move</span>
  </div>`;
}

// --- briefing ----------------------------------------------------------------

export function stormBoard(app: App): string {
  const sc = app.sim.scenario;
  const seedButton = (seed: string, title: string, note: string): string =>
    `<button type="button" class="seed${app.seed === seed ? ' is-on' : ''}" data-act="restart" data-seed="${seed}" aria-pressed="${app.seed === seed}"><b>${title}</b><code>${seed}</code><small>${note}</small></button>`;
  return `<div class="overlay overlay--board" role="dialog" aria-modal="true" aria-labelledby="board-title">
    <div class="board">
      <p class="board__kicker">PowderHounds · Stormline Ridge Ski Patrol</p>
      <h1 id="board-title">First Chair After the Storm</h1>
      <p class="board__lead">You are the patrol lead. One shift, about ten minutes: read the storm, set your terrain, then answer whatever the mountain does next. Your partner is <b>Moxie</b>, the rescue dog.</p>
      <div class="board__storm">
        <h2>${ICON.wind}Storm board · ${esc(sc.name)}</h2>
        <ul>${sc.stormBoard.map((line) => `<li>${esc(line)}</li>`).join('')}</ul>
      </div>
      <div class="board__seeds" role="group" aria-label="Shift seed">
        ${seedButton(DEFAULT_SEED, 'Default shift', 'Storm closing in')}
        ${seedButton(ALTERNATE_SEED, 'Alternate shift', 'Storm breaking')}
      </div>
      <p class="board__controls"><kbd>WASD</kbd>/<kbd>arrows</kbd> move · click to move · <kbd>E</kbd> interact · <kbd>1</kbd>–<kbd>8</kbd> abilities · <kbd>M</kbd> map · <kbd>G</kbd> follow route to waypoint · <kbd>Space</kbd> pause</p>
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
      <ol class="steps">
        ${step(1, s.mark !== null && s.waypoint !== null, 'Mark a zone and set a waypoint', '<p>Click a zone on the map. Both marks show in the field view too: it is the same mountain.</p>')}
        ${step(2, s.facts.recon.length > 0, 'Look before you decide <small>optional</small>', `<p>Uninspected zones show a wide range, not a score. A <b>field site visit</b> (${TUNING.fieldMinutes} min) narrows it most. The <b>drone</b> (${TUNING.droneMinutes} min) is a quicker surface look and cannot fly in strong ridge wind. Both are in the zone panel.</p>`)}
        ${step(
          3,
          decision !== null,
          'Where does the snowcat wait?',
          `<p>Ines can drive the snowcat up to <b>Timberline Cache</b> before first chair. Staging takes <b>${TUNING.stageMinutes} min</b> of recon time, the same as a field site visit. Staged, it starts the day just above Spruce Line, a short drive from the upper mountain. Left at <b>Base Lodge</b>, it has to climb all of Cache Road when you call it, or you take the slower groomed route down by sled.</p>
          <div class="choice" role="group" aria-label="Snowcat staging">
            ${button('stage', 'Stage at Timberline Cache', { data: { staged: '1' }, hint: `costs ${TUNING.stageMinutes} min of recon time`, selected: decision === 'staged', reason: sim.checkSnowcatDecision(true), icon: 'snowcat' })}
            ${button('stage', 'Leave at Base Lodge', { data: { staged: '0' }, hint: 'keeps the time for observations', selected: decision === 'base', reason: sim.checkSnowcatDecision(false), icon: 'snowcat' })}
          </div>`,
        )}
        ${step(4, MANAGED_ZONE_IDS.some((id) => s.zones[id].status !== 'open'), 'Close terrain <small>optional now</small>', '<p>You can close zones from here or once you are on the hill. Guests stay out of closed zones.</p>')}
      </ol>
      ${button('head-out', 'Head out for first chair', { primary: true, reason: sim.checkHeadOut() })}
      <p class="panel__note">Press <kbd>M</kbd> to look at the hut in the field view. Your marks will be there.</p>
    </div>`}
  </aside>`;
}

// --- overlays ----------------------------------------------------------------

const CONTROLS: [string, string][] = [
  ['W A S D / arrows', 'Move. On the snowmobile and snowcat you stay on the route network'],
  ['Click', 'Field: move there. Map: select a zone or landmark'],
  ['Right-click / Shift-click', 'Set a waypoint'],
  ['G', 'Follow the route to the waypoint'],
  ['E', 'Interact: mount, inspect, investigate, dig (hold), stabilise, load, hand off, deliver'],
  ['1 – 8', 'Abilities, left to right'],
  ['M', 'Operations map / field view'],
  ['Scroll / drag', 'Map: zoom and pan. Opening or closing a panel leaves the view where you put it'],
  ['F', 'Map: Fit Resort, the whole mountain back in view'],
  ['Space', 'Pause'],
  ['Esc', 'Cancel targeting or close a panel'],
];

export function helpOverlay(): string {
  return `<div class="overlay" role="dialog" aria-modal="true" aria-labelledby="help-title"><div class="sheet">
    <h2 id="help-title">Controls</h2>
    <dl class="keys">${CONTROLS.map(([k, v]) => `<div><dt>${k}</dt><dd>${v}</dd></div>`).join('')}</dl>
    <h3>Your tools</h3>
    <dl class="tools">
      <div><dt>Snowmobile</dt><dd>Fast solo travel on connected routes. Stops at dense debris and cannot carry a patient.</dd></div>
      ${ABILITY_ORDER.filter((id) => id !== 'moxie-recall').map((id) => `<div><dt>${ABILITY_INFO[id].name}</dt><dd>${ABILITY_INFO[id].text}</dd></div>`).join('')}
    </dl>
    ${button('close-overlay', 'Back to the shift', { primary: true })}
  </div></div>`;
}

export function settingsOverlay(app: App): string {
  const st = app.settings;
  const toggle = (key: string, on: boolean, label: string, note: string): string =>
    `<button type="button" class="toggle${on ? ' is-on' : ''}" role="switch" aria-checked="${on}" data-act="set" data-key="${key}" data-value="${on ? '0' : '1'}"><span class="toggle__knob"></span><span><b>${label}</b><small>${note}</small></span></button>`;
  return `<div class="overlay" role="dialog" aria-modal="true" aria-labelledby="settings-title"><div class="sheet sheet--narrow">
    <h2 id="settings-title">Settings</h2>
    ${toggle('sound', st.sound, 'Sound', 'Every sound cue also has a visible cue')}
    ${toggle('reducedMotion', st.reducedMotion, 'Reduced motion', 'Instant view changes, less snow, no shake')}
    ${toggle('shake', st.shake === 'subtle', 'Camera shake', st.shake === 'subtle' ? 'Subtle' : 'Off')}
    ${button('close-overlay', 'Done', { primary: true })}
  </div></div>`;
}

export function pauseOverlay(app: App): string {
  const s = app.sim.state;
  return `<div class="overlay overlay--pause" role="dialog" aria-modal="true" aria-labelledby="pause-title"><div class="sheet sheet--narrow">
    <h2 id="pause-title">${ICON.pause}Paused</h2>
    <p>The shift clock, the weather, Moxie, the snowcat and every cooldown are stopped.${s.clock.incident !== null ? ` Incident clock holds at <b>${clockText(s.clock.incident)}</b>.` : ''}</p>
    ${button('pause', 'Resume', { primary: true, icon: 'play', hint: 'Space' })}
    <div class="sheet__row">${button('help', 'Controls', { small: true, icon: 'help' })}${button('settings', 'Settings', { small: true, icon: 'gear' })}${button('restart', 'Restart shift', { small: true, data: { seed: app.seed } })}</div>
  </div></div>`;
}

export function dialogOverlay(app: App): string {
  const d = app.dialog;
  if (!d) return '';
  return `<div class="overlay overlay--dialog" role="alertdialog" aria-modal="true" aria-labelledby="dialog-title"><div class="sheet sheet--narrow">
    <h2 id="dialog-title">${esc(d.title)}</h2><p>${esc(d.body)}</p>
    <div class="sheet__row">${button('dialog-ok', d.confirm, { primary: true })}${button('dialog-cancel', 'Cancel')}</div>
  </div></div>`;
}

export function hintCard(): string {
  return `<div class="hint" role="note"><b>Controls</b><span><kbd>WASD</kbd> move · <kbd>E</kbd> interact · <kbd>1</kbd>–<kbd>8</kbd> abilities · <kbd>M</kbd> map · <kbd>G</kbd> follow route · <kbd>Space</kbd> pause</span><button type="button" class="link" data-act="hint-ok">Got it</button></div>`;
}

export function debriefOverlay(app: App): string {
  const d = app.sim.state.debrief;
  if (!d) return '';
  const other = app.seed === DEFAULT_SEED ? ALTERNATE_SEED : DEFAULT_SEED;
  const otherName = other === DEFAULT_SEED ? 'the default shift' : 'the alternate shift';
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
    <div class="debrief__again">
      ${button('restart', 'Play Again', { primary: true, data: { seed: app.seed }, hint: `same seed: ${app.seed}` })}
      ${button('restart', `Try ${otherName}`, { data: { seed: other }, hint: other })}
    </div>
    <section class="debrief__try"><h2>Try this next time</h2><h3>${esc(d.suggestion.title)}</h3><p>${esc(d.suggestion.text)}</p></section>
    <section><h2>What your morning decisions changed</h2><ul class="links">${d.connections.map((c) => `<li><span class="links__cause">${esc(c.cause)}</span><span class="links__arrow" aria-hidden="true">→</span><span class="links__effect">${esc(c.effect)}</span></li>`).join('')}</ul></section>
    <section><h2>Scores</h2><div class="scores">${cards}</div></section>
    <section><h2>Shift timeline</h2><ol class="timeline">${d.timeline.map((t) => `<li class="tl tl--${t.tag}"><span class="tl__t">${t.at < 0 ? 'Briefing' : clockText(t.at)}</span>${tagIcon(t.tag)}<span>${esc(t.text)}</span></li>`).join('')}</ol></section>
    <section><h2>Numbers</h2><dl class="stats">${d.stats.map((st) => `<div><dt>${esc(st.label)}</dt><dd>${esc(st.value)}</dd></div>`).join('')}</dl></section>
    <p class="board__fiction">PowderHounds is a game. Its snowpack model, tools and procedures are invented for play. It is not avalanche forecasting, training or safety guidance.</p>
  </div></div>`;
}

// --- screen-edge markers -----------------------------------------------------

export function edgeMarkers(app: App, width: number, height: number): string {
  const s = app.sim.state;
  if (app.modal) return '';
  const targets: { key: string; label: string; pos: { x: number; y: number }; cls: string }[] = [];
  if (s.waypoint) targets.push({ key: 'wp', label: s.waypoint.label, pos: s.waypoint.pos, cls: 'wp' });
  if (s.incident && !s.patient && !s.incident.reachedSearchArea) targets.push({ key: 'sa', label: 'Search area', pos: s.incident.searchArea.center, cls: 'alert' });
  if (s.phase === 'evacuation' && s.player.mode === 'towing') {
    if (s.cat.state !== 'parked') targets.push({ key: 'cat', label: 'Snowcat pickup', pos: LANDMARKS['bowl-bench'].pos, cls: 'cat' });
    if (s.heli.state === 'inbound' || s.heli.state === 'landed') targets.push({ key: 'lz', label: 'Landing zone', pos: LANDMARKS['bench-lz'].pos, cls: 'aid' });
  }
  if (s.phase === 'evacuation' && s.facts.deliveredAt === null && (s.player.mode === 'snowcat' || s.cat.state === 'parked')) targets.push({ key: 'aid', label: 'Base Aid Station', pos: LANDMARKS['aid-station'].pos, cls: 'aid' });

  // The clear part of the screen, inside the HUD panels.
  const narrow = width < 720;
  const box = narrow ? { l: 34, r: width - 34, t: 210, b: height - 270 } : { l: 356, r: width - 336, t: 104, b: height - 196 };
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
