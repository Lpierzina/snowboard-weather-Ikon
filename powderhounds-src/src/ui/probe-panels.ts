// The Echo Probe's controller card and its first-time tutorial. Words and state come from app/probe-pad.ts.

import { padGlyph } from '../app/gamepad-ui';
import type { ProbeCue, ProbeGuide, ProbeHost, ProbePad } from '../app/probe-pad';
import { probeGuide, probeTutorialShown } from '../app/probe-pad';
import { ICON } from './icons';
import { esc } from './morph';

const CUE_MARK: Record<ProbeCue, string> = {
  ready: '○',
  weak: '●',
  steady: '■',
  improving: '▲',
  confirmed: '✓',
  invalid: '✕',
};

/** Escaped text, with a button written `[A]` drawn as the controller's. */
function withGlyphs(text: string): string {
  return esc(text).replace(/\[([A-Z0-9/]+)\]/g, (_, button: string) => padGlyph(button));
}

function prompt(guide: ProbeGuide): string {
  const p = guide.prompt;
  const cancel = guide.by === 'player' ? `<span class="probe-pad__key">${padGlyph('B')} Cancel</span>` : '';
  if (!p) return cancel;
  const settle = p.locked ? `<span class="probe-pad__settle" aria-hidden="true"><i style="width:${Math.round((1 - guide.settling) * 100)}%"></i></span>` : '';
  return `<span class="probe-pad__key${p.locked ? ' is-locked' : ''}">${padGlyph('A')} ${esc(p.label)}${settle}</span>${cancel}`;
}

/**
 * The tool in hand, what A does, what the last press said and what to do next. Coloured and marked by the cue, with
 * a flash that plays once for each reading or refusal: the node carrying it is replaced when `serial` changes.
 */
export function probePadCard(host: ProbeHost, pad: ProbePad): string {
  const guide = probeGuide(host, pad);
  if (!guide) return '';
  const keys = prompt(guide);
  return `<div class="pad-status probe-pad probe-pad--${guide.cue}" role="status" data-key="probe-pad" data-cue="${guide.cue}">
    <span class="probe-pad__flash" data-key="flash-${esc(guide.serial)}" aria-hidden="true"></span>
    <div class="probe-pad__tool">${ICON.probe}<b>Echo Probe</b><span class="probe-pad__cue"><i aria-hidden="true">${CUE_MARK[guide.cue]}</i> ${esc(guide.headline)}</span></div>
    ${keys || guide.next ? `<div class="probe-pad__row">${keys}${guide.next ? `<span class="probe-pad__next"><b>Next</b> ${withGlyphs(guide.next)}</span>` : ''}</div>` : ''}
  </div>`;
}

/**
 * The first search with a controller in hand: what A does and how each answer looks and feels. It stays up, over
 * nothing that is needed, until B puts it away for good. `vibration` off leaves the pulses out: nothing would be felt.
 */
export function probePadTutorial(host: ProbeHost, vibration: boolean): string {
  if (!probeTutorialShown(host)) return '';
  const row = (cue: ProbeCue, seen: string, felt: string, then: string): string =>
    `<li class="probe-tutorial__cue probe-tutorial__cue--${cue}"><i aria-hidden="true">${CUE_MARK[cue]}</i><span><b>${seen}</b>${vibration ? ` · ${felt}` : ''}: ${withGlyphs(then)}</span></li>`;
  return `<div class="probe-tutorial" role="note" data-key="probe-tutorial">
    <b class="probe-tutorial__title">${ICON.probe}Echo Probe</b>
    <p>${padGlyph('A')} pings where you stand, on foot. Walk with ${padGlyph('LS')} and ping again.</p>
    <ul>
      ${row('weak', 'Weak', 'one light tick', 'try another direction')}
      ${row('improving', 'Improving', 'a rising double pulse', 'keep going')}
      ${row('confirmed', 'Confirmed', 'a solid thump', 'hold [A] to dig')}
      ${row('invalid', 'Refused', 'a double knock', 'the card says why')}
    </ul>
    <p class="probe-tutorial__foot"><span>${padGlyph('LB/RB')} still pick any tool</span><b>${padGlyph('B')} Got it</b></p>
  </div>`;
}
