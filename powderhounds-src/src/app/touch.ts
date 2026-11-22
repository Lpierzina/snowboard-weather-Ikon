// Touch-control rules with no DOM in them: the screen layout a viewport gets,
// what the thumbstick reads, what the action button is called and which tools
// sit beside it. The HUD draws these; the specs test them.

import type { Vec } from '../sim/geometry';
import { TUNING } from '../sim/mission';
import type { AbilityId, Interaction, MissionState } from '../sim/types';

/**
 * wide: the desktop layout, also used by tablets. portrait: a phone held upright, or any narrow window.
 * landscape: a touchscreen on its side that is too short for the desktop columns.
 */
export type Layout = 'wide' | 'portrait' | 'landscape';

export function layoutOf(width: number, height: number, touch: boolean): Layout {
  // Thumb controls flank the view on a short, wide screen. With a mouse that window keeps the desktop layout it always had.
  if (touch && width > height && height < 640) return 'landscape';
  if (width < 720) return 'portrait';
  return 'wide';
}

/** The thumb has to leave this fraction of the stick's radius before the patroller moves. */
export const STICK_DEAD_ZONE = 0.24;

/**
 * A thumb's offset from the stick centre, as a movement direction and a place to draw the knob.
 * The simulation normalises movement, so the stick gives a direction, not a speed.
 */
export function stickVector(dx: number, dy: number, radius: number): { move: Vec; knob: Vec } {
  const len = Math.hypot(dx, dy);
  if (!(radius > 0) || len === 0) return { move: { x: 0, y: 0 }, knob: { x: 0, y: 0 } };
  const reach = Math.min(len, radius);
  const knob = { x: (dx / len) * reach, y: (dy / len) * reach };
  if (len < radius * STICK_DEAD_ZONE) return { move: { x: 0, y: 0 }, knob };
  return { move: { x: dx / len, y: dy / len }, knob };
}

export interface ActionLabel {
  /** One or two words: what pressing the button does. */
  title: string;
  /** What it acts on, or how to press it. */
  note: string;
}

const ACTION: Record<Interaction['id'], ActionLabel> = {
  mount: { title: 'Mount', note: 'Snowmobile' },
  dismount: { title: 'Dismount', note: 'Snowmobile' },
  recheck: { title: 'Inspect', note: 'Control point' },
  investigate: { title: 'Investigate', note: "Moxie's find" },
  dig: { title: 'Excavate', note: 'Hold' },
  stabilize: { title: 'Stabilise', note: 'Patient' },
  'load-snowcat': { title: 'Load Patient', note: 'Snowcat' },
  'handoff-helicopter': { title: 'Hand Off', note: 'Flight crew' },
  'deliver-snowcat': { title: 'Unload', note: 'Aid Station' },
  'deliver-sled': { title: 'Deliver', note: 'Aid Station' },
  rejoin: { title: 'Bring Back', note: 'To the group' },
  handover: { title: 'Hand Over', note: 'To Tomas' },
};

/** The action button says what it will do. With nothing in reach it says so instead of "Interact". */
export function actionLabel(action: Interaction | null, s: MissionState): ActionLabel {
  if (!action) return { title: 'No action', note: 'Nothing in reach' };
  const base = ACTION[action.id];
  if (action.id === 'stabilize' && s.patient) {
    return { title: base.title, note: s.player.channel ? 'Hold still' : `Step ${Math.min(s.patient.stabilizeStep + 1, TUNING.stabilizeSteps)} of ${TUNING.stabilizeSteps}` };
  }
  return base;
}

export const TOOL_SHORT: Record<AbilityId, string> = {
  'moxie-search': 'Search',
  'moxie-recall': 'Recall',
  probe: 'Probe',
  'patrol-charge': 'Charge',
  'ridge-cannon': 'Cannon',
  drone: 'Drone',
  snowcat: 'Snowcat',
  helicopter: 'Helicopter',
};

/**
 * The tools that get their own button beside the action button, because the moment calls for them.
 * Everything else stays one tap away in the tools tray.
 */
export function quickTools(s: MissionState, atControlPoint: boolean): AbilityId[] {
  if (s.tour) {
    // A tour keeps the two group commands beside the action button, so only what a rescue needs joins them.
    if (s.phase !== 'incident') return [];
    if (!s.patient && s.people.some((p) => p.status !== 'rescued')) return s.search.strike ? ['snowcat'] : ['moxie-search', 'probe'];
    return s.tour.guests.some((g) => g.status === 'awaiting-rescue') && s.cat.state === 'parked' ? ['snowcat'] : [];
  }
  if (s.phase === 'incident' && !s.patient) {
    // Searching: direct the dog and the probe. Once the spot is confirmed, the calls that get the patient out.
    return s.search.strike ? ['snowcat', 'helicopter'] : ['moxie-search', 'moxie-recall', 'probe'];
  }
  if ((s.phase === 'incident' || s.phase === 'evacuation') && s.patient && s.facts.deliveredAt === null && s.player.mode !== 'snowcat' && s.patient.carrier !== 'helicopter') {
    return ['snowcat', 'helicopter'];
  }
  if (s.phase === 'opening' && atControlPoint) return ['patrol-charge'];
  return [];
}

/** A controller stick inside this share of its travel is at rest: worn sticks never sit at exactly zero. */
export const PAD_DEAD = 0.2;

/**
 * A game controller's stick as a steering input: nothing inside the dead zone, then a direction with a length from
 * 0 to 1 that grows with how far the stick is pushed. The length is what makes it analog: a light push is a gentle
 * turn at part speed.
 */
export function padSteer(x: number, y: number): { x: number; y: number } {
  const len = Math.hypot(x, y);
  if (!Number.isFinite(len) || len < PAD_DEAD) return { x: 0, y: 0 };
  const push = Math.min(1, (len - PAD_DEAD) / (1 - PAD_DEAD));
  return { x: (x / len) * push, y: (y / len) * push };
}
