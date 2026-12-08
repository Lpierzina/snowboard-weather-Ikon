// The snowcat's dash: one line for whoever is at its sticks. How fast, which way the belts are turning, and the one
// thing about the machine worth saying. Where the road goes is the navigation card's to say, and it is not said twice.

import type { App } from '../app/app';
import type { SnowcatCameraMode } from '../app/camera';
import { CAT_GEAR_WORD, type CatGear } from '../app/cat-drive';
import { ICON } from './icons';
import { esc } from './morph';
import { kmh } from './playground-panels';

export interface CatDash {
  /** Whole km/h, never negative: the gear says which way. */
  speed: number;
  gear: CatGear;
  /** The gear in a word, for a screen reader and the tests. */
  word: string;
  /** At most one thing more: blocked, the brake held, the patient aboard. Empty when there is nothing to say. */
  status: string;
  tone: 'plain' | 'warn';
}

/** What the dash says, from what the machine is doing. No DOM: the specs read it as it is. */
export function catDash(input: { speed: number; gear: CatGear; brake?: number; blocked?: boolean; reason?: string; patient?: boolean }): CatDash {
  const { gear } = input;
  const status = input.blocked ? (input.reason ? `Blocked: ${input.reason}` : 'Blocked')
    : gear === 'N' && (input.brake ?? 0) > 0.5 ? 'Brake held' : input.patient ? 'Patient aboard' : '';
  return { speed: kmh(Math.abs(input.speed)), gear, word: CAT_GEAR_WORD[gear], status, tone: input.blocked ? 'warn' : 'plain' };
}

/** The dash as the HUD draws it. Empty unless the Lead is at the snowcat's sticks, in the field view, with nothing over it. */
export function catDashLine(app: App): string {
  if (!app.drivingCat || app.view !== 'field' || app.modal) return '';
  const s = app.sim.state;
  if (s.phase === 'briefing' || s.phase === 'debrief') return '';
  const offered: string | undefined = app.sim.currentInteraction()?.id;
  const dash = catDash({
    speed: app.catGauge.speed,
    gear: app.catGauge.gear,
    brake: app.catGauge.brake,
    blocked: app.catGauge.blocked || offered === 'recover-snowcat',
    reason: app.catGauge.reason,
    patient: s.patient?.carrier === 'snowcat',
  });
  const seat: SnowcatCameraMode | null = app.catViewShown;
  return `<div class="rideline catdash catdash--${dash.gear.toLowerCase()}${dash.tone === 'warn' ? ' catdash--warn' : ''}${seat ? ` catdash--${seat}` : ''}" data-key="cat-dash" aria-label="Snowcat">
    <span class="rideline__read" role="status">${ICON.snowcat}<b id="cat-speed">${dash.speed}</b><small>km/h</small>
    <span class="catdash__gear" id="cat-gear" aria-label="${dash.word}">${dash.gear}</span>${dash.status ? `<span class="catdash__status" id="cat-status">${esc(dash.status)}</span>` : ''}</span>
  </div>`;
}
