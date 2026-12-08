// The driver's navigation card: the next junction and which way to take it, where the road ends and how far
// that is, which way the snowcat points, and what is shut. It reads the same readout the maps and the signs do.

import type { NavView } from '../app/cat-nav';
import type { NavReadout, Turn } from '../sim/wayfinding';
import { OFF_ROAD, distanceText } from '../sim/wayfinding';
import { esc } from './morph';

/** How far the arrow on the card is turned for each call, in degrees clockwise from straight ahead. */
export const TURN_ARROW: Record<Turn, number> = {
  straight: 0,
  'bear-left': -35,
  'bear-right': 35,
  left: -90,
  right: 90,
  'sharp-left': -135,
  'sharp-right': 135,
  'u-turn': 180,
  arrive: 0,
};

const arrow = (degrees: number): string =>
  `<svg class="navcard__arrow" viewBox="-12 -12 24 24" aria-hidden="true"><g transform="rotate(${Math.round(degrees)})"><path d="M0 -9 L7 1 L2.6 1 L2.6 9 L-2.6 9 L-2.6 1 L-7 1 Z"/></g></svg>`;

const flag = '<svg class="navcard__arrow" viewBox="-12 -12 24 24" aria-hidden="true"><path d="M-6 10 L-6 -10 L8 -5 L-3.4 -0.6 L-3.4 10 Z"/></svg>';

const three = (degrees: number): string => String(Math.round(degrees) % 360).padStart(3, '0');
const evacuationObjective = 'Patient aboard · Stop inside the unloading bay';

/** What the driver should do about the way the snowcat points: nothing, a correction, or turning round. */
export function steerText(nav: NavReadout): string {
  if (nav.reversed) return 'Turn round: the road runs behind you';
  const off = Math.round(nav.relative / 5) * 5;
  if (Math.abs(off) < 15) return 'On the line';
  return `Road bears ${Math.abs(off)}° ${off > 0 ? 'right' : 'left'}`;
}

/** The lines the card says, in order: also what a screen reader hears, and what the tests read. */
export function navLines(view: NavView): string[] {
  const nav = view.nav;
  if (!view.driving) return [];
  if (!nav) return ['No destination set', 'Set a waypoint on the Operations Map', ...view.closures.map((c) => c.text)];
  const objective = view.evacuating ? [evacuationObjective] : [];
  if (!nav.reachable) return [nav.reason ?? `No road to ${nav.target.name}`, ...objective, `Heading ${nav.heading.cardinal} ${three(nav.heading.degrees)}°`, ...view.closures.map((c) => c.text)];
  const next = nav.next;
  return [
    next ? `${next.text} · ${distanceText(next.distance)}` : `Continue to ${nav.target.name}`,
    `${nav.target.name} · ${distanceText(nav.remaining + nav.beyond)}`,
    ...objective,
    `Heading ${nav.heading.cardinal} ${three(nav.heading.degrees)}° · ${steerText(nav)}`,
    ...(nav.beyond > OFF_ROAD ? [`The road stops ${distanceText(nav.beyond)} short`] : []),
    ...(nav.detour ? ['Detour: the short way is shut'] : []),
    ...view.closures.map((c) => c.text),
  ];
}

/** The one thing the driver most needs told, after the turn: turn round, the road stops short, a detour, or how the road bears. */
export function navNote(nav: NavReadout): { text: string; warn: boolean } {
  if (nav.reversed) return { text: 'Turn round', warn: true };
  if (nav.beyond > OFF_ROAD) return { text: `Road stops ${distanceText(nav.beyond)} short`, warn: true };
  if (nav.detour) return { text: 'Detour: short way shut', warn: true };
  return { text: steerText(nav), warn: false };
}

/**
 * Where the card goes. `side`: a tall card standing beside the minimap, as high as it. `full`: the whole readout
 * with every closure, for the Operations Map. `compact`: the one row a narrow screen has room for.
 */
export type NavForm = 'side' | 'full' | 'compact';

/** The navigation card. Empty unless the player is driving the snowcat. */
export function navCard(view: NavView, opts: { form?: NavForm } = {}): string {
  if (!view.driving) return '';
  const form = opts.form ?? 'full';
  const nav = view.nav;
  const guided = view.aid === 'guided';
  const toggle = `<button type="button" class="navcard__aid${guided ? ' is-on' : ''}" data-act="nav-aid" aria-pressed="${guided}" title="${guided ? 'Marking the road on the maps. Press to drive by the posted signs alone.' : 'Driving by the posted signs. Press to mark the road on the maps.'}">${guided ? 'Route line on' : 'Signs only'}</button>`;
  // Every trail that is shut, as the maps and the signs show them. The ones that turned this drive aside stand out.
  const forced = new Set((nav?.closures ?? []).filter((c) => c.detour).map((c) => c.edgeId));
  const closures = view.closures.map((c) => `<li class="navcard__shut${forced.has(c.edgeId) ? ' is-detour' : ''}" data-key="${esc(c.edgeId)}">${esc(c.text)}</li>`).join('');
  const shut = closures ? `<ul class="navcard__closures" aria-label="Closed trails">${closures}</ul>` : '';
  // Beside the minimap there is room for the count: the map next to it shows which.
  const count = view.closures.length;
  const tally = count ? `<p class="navcard__tally" title="${esc(view.closures.map((c) => c.text).join('. '))}">${count === 1 ? esc(`${view.closures[0].trail} closed`) : `${count} trails closed`}</p>` : '';
  const open = (state: string): string => `<section class="navcard navcard--${form}${state}" data-key="navcard" aria-label="${esc(`Snowcat navigation. ${navLines(view).join('. ')}`)}">`;
  const objective = view.evacuating ? `<p class="navcard__detour">${evacuationObjective}</p>` : '';

  if (!nav) {
    if (form === 'side') return `${open('')}<b class="navcard__title">Snowcat</b><p class="navcard__none">No destination set. Mark one on the Operations Map.</p>${tally}${toggle}</section>`;
    return `${open('')}<header class="navcard__head"><b>Snowcat</b>${toggle}</header><p class="navcard__none">No destination set. Mark one on the Operations Map.</p>${form === 'compact' ? '' : shut}</section>`;
  }

  const heading = `<span class="navcard__compass" title="The way the snowcat points"><svg viewBox="-12 -12 24 24" aria-hidden="true"><circle r="10"/><g transform="rotate(${Math.round(nav.heading.degrees)})"><path d="M0 -8 L4 3 L0 1 L-4 3 Z"/></g></svg><b>${nav.heading.cardinal}</b> ${three(nav.heading.degrees)}°</span>`;

  if (!nav.reachable) {
    const reason = `<p class="navcard__none">${esc(nav.reason ?? 'No road leads there')}</p>`;
    if (form === 'side') return `${open(' navcard--blocked')}<b class="navcard__title">${esc(nav.target.name)}</b>${reason}${objective}<div class="navcard__row">${heading}</div>${toggle}</section>`;
    return `${open(' navcard--blocked')}<header class="navcard__head"><b>${esc(nav.target.name)}</b>${toggle}</header>${reason}${objective}<div class="navcard__row">${heading}</div>${form === 'compact' ? '' : shut}</section>`;
  }

  const next = nav.next;
  const glyph = !next || next.turn === 'arrive' ? flag : arrow(TURN_ARROW[next.turn]);
  const call = next ? next.text : `Continue to ${nav.target.name}`;
  const far = next ? distanceText(next.distance) : distanceText(nav.remaining);
  const steer = steerText(nav);
  const note = navNote(nav);
  const total = distanceText(nav.remaining + nav.beyond);
  const state = nav.reversed ? ' is-reversed' : '';

  if (form === 'compact') {
    return `${open(state)}<div class="navcard__next">${glyph}<span class="navcard__call"><b>${esc(call)}</b><i>${far} · ${esc(nav.target.name)} ${total}</i></span>${heading}${toggle}</div>${objective}${note.warn ? `<p class="navcard__note is-warn">${esc(note.text)}</p>` : ''}</section>`;
  }

  if (form === 'side') {
    return (
      open(state) +
      `<div class="navcard__next">${glyph}<b class="navcard__far">${far}</b></div>` +
      `<b class="navcard__call">${esc(call)}</b>` +
      `<div class="navcard__dest"><i>To</i> <b>${esc(nav.target.name)}</b> <span>${total}</span></div>` +
      objective +
      `<div class="navcard__row">${heading}</div>` +
      `<p class="navcard__note${note.warn ? ' is-warn' : ''}">${esc(note.text)}</p>` +
      tally +
      toggle +
      '</section>'
    );
  }

  const on = nav.on ? `<span class="navcard__on">On ${esc(nav.on.trail)}</span>` : '';
  const sign = guided && next?.signpost ? '<span class="navcard__sign">Signposted</span>' : '';
  return (
    open(state) +
    `<header class="navcard__head"><b>Snowcat route</b>${toggle}</header>` +
    `<div class="navcard__next">${glyph}<span class="navcard__call"><b>${esc(call)}</b><i>in ${far}</i></span></div>` +
    `<div class="navcard__row"><span class="navcard__dest"><i>To</i> <b>${esc(nav.target.name)}</b> ${total}</span>${on}${sign}</div>` +
    objective +
    (view.evacuating ? '<p class="navcard__detour">Teal: Aid Station Y · ‖: chairlift crossing</p>' : '') +
    `<div class="navcard__row">${heading}<span class="navcard__steer">${esc(steer)}</span></div>` +
    (nav.beyond > OFF_ROAD ? `<p class="navcard__detour">The road stops ${distanceText(nav.beyond)} short of ${esc(nav.target.name)}.</p>` : '') +
    (nav.detour ? '<p class="navcard__detour">Detour: the short way is shut.</p>' : '') +
    (nav.skirting.length ? '<p class="navcard__detour">The road runs beside closed terrain. Stay on it.</p>' : '') +
    shut +
    '</section>'
  );
}

/** The card and the minimap as the right-hand column takes them: side by side when there are both, else whichever there is. */
export function navRow(card: string, minimap: string): string {
  return card && minimap ? `<div class="navrow" data-key="navrow">${card}${minimap}</div>` : `${minimap}${card}`;
}
