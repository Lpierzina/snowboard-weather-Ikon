// Moxie's cliff guard on the Lead's panel: the line she is barking about, in words, whichever day's panel is up.

import type { HeliDropSim } from '../sim/heli-drop';
import { metresText } from '../sim/units';
import { esc } from './morph';

export function moxieGuardLine(sim: HeliDropSim): string {
  const g = sim.hd.guard;
  if (!g) return '';
  const said = g.state === 'holding' ? `<b>MOXIE’S ACROSS YOUR LINE</b> · ${esc(g.cliff)} ${metresText(g.gap)} ahead: turn away`
    : g.state === 'cutting' ? `<b>MOXIE’S CUTTING YOU OFF</b> · your line runs over ${esc(g.cliff)} · ${metresText(g.gap)}`
      : `<b>MOXIE’S BARKING</b> · your line runs over ${esc(g.cliff)} · ${metresText(g.gap)}`;
  return `<p class="heli__warn" role="alert" data-moxie-guard="${g.state}">${said}</p>`;
}
