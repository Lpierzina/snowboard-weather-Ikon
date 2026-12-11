// The controller's riding card for First Tracks: on the first run down, with a controller in hand, what each stick,
// trigger and button does on skis or a board. It does not stop play, B puts it away for good, and it is never the
// only place these are written (the prompt bar, XBOX.md and the Help sheet say the same).

import type { MissionState } from '../sim/types';

export interface PadRideHelpHost {
  readonly controllerActive: boolean;
  readonly title: boolean;
  readonly view: string;
  readonly modal: boolean;
  readonly padHud: boolean;
  readonly settings: { readonly padRideHintSeen: boolean };
  readonly sim: { readonly state: MissionState };
  /** First Tracks' own day, or null anywhere else. */
  readonly dayOff: { readonly day: { readonly stage: string; readonly results: readonly unknown[] } } | null;
  saveSettings(patch: { padRideHintSeen: boolean }): void;
}

/** On First Tracks' first run, riding with a controller, the Lead in hand, until B has put it away once. */
export function padRideHelpShown(host: PadRideHelpHost): boolean {
  if (!host.controllerActive || host.title || host.view !== 'field' || host.modal || host.padHud) return false;
  if (host.settings.padRideHintSeen || !host.dayOff) return false;
  const s = host.sim.state;
  if (s.paused || s.control.owner !== 'lead') return false;
  const day = host.dayOff.day;
  // The first run: down from the first summit, before any run has been finished.
  if (day.results.length > 0 || (day.stage !== 'riding' && day.stage !== 'choose-line')) return false;
  return s.player.mode === 'ski' || !!s.player.hike;
}

/** B on the card: put it away for good. False when it is not up, so B goes on to mean what it meant. */
export function dismissPadRideHelp(host: PadRideHelpHost): boolean {
  if (!padRideHelpShown(host)) return false;
  host.saveSettings({ padRideHintSeen: true });
  return true;
}

/** The rows of the card, button then what it does, for skis or a board. */
export function padRideHelpRows(gear: 'ski' | 'board'): [string, string][] {
  return [
    ['LS', 'Steer and carve: across the hill to check speed, down it to run'],
    ['RT', 'Tuck: less drag where the hill is pulling. It never pushes you'],
    ['LT', 'Brake: squeeze lightly to check speed, fully to stop'],
    ['A', `Hold at low speed: ${gear === 'ski' ? 'pole push' : 'one-foot kick'}. Tap at speed: jump`],
    ['RB', 'Jump (pop) off a lip or a roll'],
    ['R3', 'Camera: back behind you, or the next view'],
    ['L3', 'Walk / Hike when the hill takes your speed'],
  ];
}
