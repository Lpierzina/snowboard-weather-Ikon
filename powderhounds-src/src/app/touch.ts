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

/**
 * The longest side, in CSS pixels, of what is held in the hands as a tablet: 10 and 11-inch ones are 1024 to 1280 long.
 * A 12.9-inch one (1366) is past it, with the small touchscreen laptops of the same size, and has room for the desktop's layout.
 */
export const TABLET_MAX = 1280;

export function layoutOf(width: number, height: number, touch: boolean): Layout {
  // Thumb controls flank the view on a short, wide screen. With a mouse that window keeps the desktop layout it always had.
  if (touch && width > height && height < 640) return 'landscape';
  if (width < 720) return 'portrait';
  // A tablet is held in the hands like a phone: thumbs at the corners, and the picture in the middle is the point of it.
  // It gets the phone's layouts, not the desktop's columns of cards. A touchscreen bigger than a tablet keeps the desktop's.
  if (touch && Math.max(width, height) <= TABLET_MAX) return width > height ? 'landscape' : 'portrait';
  return 'wide';
}

/**
 * The fast sled under two thumbs: the stick is its handlebar and nothing else, and the pedals are buttons. Left and
 * right on the stick steer, gently near the middle so a thumb resting off-centre does not swerve it; up and down do
 * nothing. Gas is held to go and Brake to stop; with both held the brake wins.
 */
export const SLED_STICK = { dead: 0.12, curve: 1.7 } as const;

export function touchSledInput(stickX: number, gas: boolean, brake: boolean): { throttle: number; brake: number; steer: number } {
  const x = Math.max(-1, Math.min(1, Number.isFinite(stickX) ? stickX : 0));
  const past = Math.max(0, (Math.abs(x) - SLED_STICK.dead) / (1 - SLED_STICK.dead));
  return { throttle: gas && !brake ? 1 : 0, brake: brake ? 1 : 0, steer: Math.sign(x) * past ** SLED_STICK.curve };
}

/**
 * What a phone adds to the two thumbs, since a thumb on glass is not a handlebar. With Auto on the gas holds itself
 * open, lifts for a bend the road's own driver would lift for and touches the brake where that driver would; the
 * Brake pedal still brakes. And the sled leans into the road's bends by itself: `steer` of what the road's driver
 * would do, never more than `most` of full lock, and less the further the thumb is over, so a thumb hard over is
 * all the player's. Left alone it will follow an easy road and run wide where the road is hard. On a short cut
 * there is no help at all (`pilot` null): the trestle and the tunnel are the player's to drive.
 */
export const SLED_ASSIST = { steer: 1, most: 0.7 } as const;

export function assistedSled(
  hand: { throttle: number; brake: number; steer: number },
  pilot: { throttle: number; brake?: number; steer: number } | null,
  autoGas: boolean,
): { throttle: number; brake: number; steer: number } {
  const lean = pilot ? Math.max(-SLED_ASSIST.most, Math.min(SLED_ASSIST.most, pilot.steer * SLED_ASSIST.steer)) * (1 - Math.min(1, Math.abs(hand.steer))) : 0;
  const steer = Math.max(-1, Math.min(1, hand.steer + lean));
  const throttle = hand.brake > 0 ? 0 : autoGas ? (pilot && pilot.throttle <= 0 ? 0 : 1) : hand.throttle;
  // Coming too fast into a bend with the gas held for you, the brake is touched for you too.
  const brake = Math.max(hand.brake, autoGas && pilot ? pilot.brake ?? 0 : 0);
  return { throttle: brake > 0 ? 0 : throttle, brake, steer };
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

/** Everything the action button can be asked to do, the snowcat's own two included wherever the rules offer them. */
type ActionId = Interaction['id'] | 'drive-snowcat' | 'recover-snowcat';

const ACTION: Record<ActionId, ActionLabel> = {
  'board-lift': { title: 'Board lift', note: 'Join the queue' },
  mount: { title: 'Mount', note: 'Snowmobile' },
  dismount: { title: 'Dismount', note: 'Snowmobile' },
  'recover-snowmobile': { title: 'Recover', note: 'Snowmobile' },
  'take-recovery-shovel': { title: 'Take shovel', note: 'Snowmobile kit' },
  'shovel-snowmobile': { title: 'Dig out track', note: 'Hold still' },
  recheck: { title: 'Inspect', note: 'Control point' },
  investigate: { title: 'Investigate', note: "Moxie's find" },
  dig: { title: 'Excavate', note: 'Hold' },
  stabilize: { title: 'Stabilise', note: 'Patient' },
  'load-snowcat': { title: 'Load Patient', note: 'Snowcat' },
  'drive-snowcat': { title: 'Drive', note: 'Snowcat' },
  'recover-snowcat': { title: 'Recover', note: 'Snowcat' },
  'handoff-helicopter': { title: 'Hand Off', note: 'Flight crew' },
  'deliver-snowcat': { title: 'Unload', note: 'Aid Station' },
  'deliver-sled': { title: 'Deliver', note: 'Aid Station' },
  rejoin: { title: 'Bring Back', note: 'To the group' },
  handover: { title: 'Hand Over', note: 'To Tomas' },
  'heli-meet': { title: 'Check in', note: 'Guest' },
  'heli-check': { title: 'Check', note: 'Guest kit' },
  'heli-fix': { title: 'Fix', note: 'Guest kit' },
  'heli-moxie': { title: 'Ready Moxie', note: 'Harness' },
  'heli-briefing': { title: 'Briefing', note: 'Pilot' },
  'heli-board': { title: 'Board', note: 'Helicopter' },
  'heli-handoff': { title: 'Hand Off', note: 'Flight crew' },
  'heli-board-pickup': { title: 'Board', note: 'Helicopter' },
  'heli-flag': { title: 'Flag', note: 'Rock' },
  'cat-saw': { title: 'Saw', note: 'Tomas out' },
  'cat-cut': { title: 'Cut', note: 'Hold still' },
  'cat-board': { title: 'Get in', note: 'Snowcat' },
};

/** The action button says what it will do. With nothing in reach it says so instead of "Interact". */
export function actionLabel(action: Interaction | null, s: MissionState): ActionLabel {
  if (!action) return { title: 'No action', note: 'Nothing in reach' };
  const base = ACTION[action.id as ActionId] ?? { title: action.label, note: '' };
  if (action.id === 'recover-snowmobile' || (action.id === 'dismount' && s.snowmobile.motion?.status === 'bogged')) {
    return { title: action.label, note: 'Snowmobile' };
  }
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
  if ((s.phase === 'incident' || s.phase === 'evacuation') && s.patient && s.facts.deliveredAt === null &&
    s.player.mode !== 'snowcat' && s.patient.carrier !== 'snowcat' && s.patient.carrier !== 'helicopter') {
    return ['snowcat', 'helicopter'];
  }
  if (s.phase === 'opening' && atControlPoint) return ['patrol-charge'];
  return [];
}
