// The Titan Mountain panels: the scene over the picture and its Skip, the pad board over the face, the chase down
// Tomas's line with Moxie's count beside it (and the nudge to go and be her when her time is short), the snowcat
// up the road to the lodge, the choice at the lodge, and the day's debrief. Every button is the sim's own command,
// refused with the sim's own reason.

import type { App } from '../app/app';
import type { HeliDropSim, HeliDropState } from '../sim/heli-drop';
import { gapText } from '../sim/heli-tomas';
import { huntClock, scentWords } from '../sim/squirrels';
import { leadAppearance } from '../game/characters/appearance';
import { TITAN_DAY, TITAN_DROP_PADS, plowedShare, titanNext, titanRun, titanSays, type TitanDayState, type TitanRunResult } from '../sim/titan-day';
import { TITAN_LINES, TITAN_PADS, titanLineFrom, titanLinesFrom, titanWhere } from '../sim/titan-mountain';
import { esc } from './morph';
import { moxieGuardLine } from './guard-line';
import { button } from './panels';

const heli = (cmd: string, label: string, o: Parameters<typeof button>[2] = {}): string => button('heli', label, { small: true, ...o, data: { cmd, ...(o.data ?? {}) } });

/** The panel heading on Titan Mountain, stage by stage. */
export const TITAN_HEAD: Partial<Record<HeliDropState['stage'], string>> = {
  helipad: 'Titan Mountain · Resort helipad',
  'flight-out': 'In the air · to Titan Mountain',
  drop: 'Titan Mountain · setting down',
  descent: 'Titan Mountain · chasing Tomas',
  pickup: 'Titan Mountain · at the snowcat',
  complete: 'Titan Mountain · run complete',
  'bonus-offer': 'Titan Mountain · another try?',
  'return-flight': 'In the air · home to the resort',
  'cat-up': 'Titan Mountain · the snowcat road',
  lodge: 'Titan Lodge',
  results: 'Titan Mountain · day over',
};

/**
 * The scene over the picture, line by line as it plays, and Skip. A line over the aircraft's headsets is marked as
 * the intercom; the day's missions, as they are given in the flight, stand together as a card under the talk.
 */
export function titanScenePanel(app: App, sim: HeliDropSim): string {
  const t = sim.hd.titan;
  if (!t?.scene) return '';
  const female = leadAppearance() === 'female';
  const all = sim.titanSceneLines();
  const talk = all.filter((l) => !l.brief).slice(-4);
  const brief = all.filter((l) => l.brief);
  const say = (l: (typeof all)[number]): string => `<p${l.radio ? ' class="heli__comms" data-titan-comms' : ''}>${l.radio ? '<span class="heli__comms-tag" aria-label="Over the headset">COMMS</span> ' : ''}${l.speaker ? `<b>${esc(l.speaker)}:</b> ` : ''}${esc(titanSays(l.text, female))}</p>`;
  return `<div class="heli__scene" role="status" data-titan-scene="${t.scene.id}"><b>${esc(t.scene.title)}</b>
    ${talk.map(say).join('')}
    ${brief.length ? `<div class="heli__brief" data-titan-brief><b>THE DAY</b>${brief.map((l) => `<p>${esc(titanSays(l.text, female))}</p>`).join('')}</div>` : ''}
    <div class="heli__row">${heli('titan-skip-scene', 'Skip', { primary: true, reason: sim.checkTitanScene(), hint: app.controllerActive ? 'A' : 'Enter' })}</div></div>`;
}

/**
 * Over the face: the four pads to drop from and the lodge's, and under each Tomas's two lines down from it, either
 * one to land for (his turn this run marked), and what the wind says.
 */
export function titanPadBoard(sim: HeliDropSim): string {
  const t = sim.hd.titan as TitanDayState;
  const cards = TITAN_DROP_PADS.map((id) => {
    const pad = TITAN_PADS[id];
    const turn = titanLineFrom(id, t.run);
    const shut = t.pads[id];
    const lines = titanLinesFrom(id).map((l) => heli('titan-pad', `${l === turn ? '★ ' : ''}${l.name}`, {
      primary: !shut && l === turn, reason: sim.checkTitanPad(id, l.id), hint: `${l.rating === 'extreme' ? 'Extreme' : 'Expert'} · ${l.side}`, data: { a: id, b: l.id },
    })).join('');
    return `<li class="heli__route" data-titan-pad="${id}" data-available="${!shut}">
      <b>${esc(pad.name)}</b> <span class="chip">${esc(turn.rating)}</span>
      <p>${esc(pad.where)}. Land, and pick which of Tomas’s two lines down from here: ★ is his this run.</p>
      ${shut ? `<p class="panel__note">Shut: ${esc(shut)}</p>` : ''}
      <div class="heli__row" data-titan-lines>${lines}</div>
    </li>`;
  }).join('');
  const goals = titanRun(t.run);
  return `<p class="heli__step">Pick a pad. Run ${t.run}: be at the snowcat within ${TITAN_DAY.keepUp} s of Tomas, and Moxie trees ${goals.goal} squirrels in ${huntClock(goals.seconds)}.</p><ul class="heli__routes">${cards}</ul>`;
}

/** The chase: the gap to Tomas, his jumps matched, Moxie's count and clock, a hazard ahead, and the hand-off nudge. */
export function titanChase(app: App, sim: HeliDropSim): string {
  const hd = sim.hd;
  const t = hd.titan as TitanDayState;
  const s = app.sim.state;
  const run = hd.tomas;
  const h = hd.hunt;
  const moxie = s.control.owner === 'moxie';
  const goal = h?.goal ?? titanRun(t.run).goal;
  const out: string[] = [];
  const k = t.stuck;
  if (k) {
    const how = k.kind === 'creek' ? `${Math.ceil(k.left)} s to climb out`
      : !k.found ? 'stuck to the shoulders: Moxie has to find you' : k.tomas === 'digging' ? `Tomas digging you out · ${Math.ceil(k.left)} s` : 'Moxie found you: Tomas is climbing back up';
    out.push(`<p class="heli__warn" role="alert" data-titan-stuck="${k.kind}"><b>${k.kind === 'well' ? 'TREE WELL' : 'IN THE CREEK'}</b> · ${esc(k.name)} · ${esc(how)}</p>`);
  }
  else if (t.warning) out.push(`<p class="heli__warn" role="alert">${esc(t.warning)}</p>`);
  const guard = moxieGuardLine(sim);
  if (guard) out.push(guard);
  if (run) {
    const there = run.tomasAt !== null;
    const late = there ? s.clock.shift - (run.tomasAt as number) : null;
    const head = run.startedAt === null ? 'Tomas drops in first. Go with him!'
      : run.leadAt !== null ? 'The Lead is at the snowcat'
        : late !== null ? `Tomas is at the snowcat · ${late.toFixed(1)} s ago` : gapText(run.gap ?? 0);
    const ok = run.startedAt === null || (late !== null ? late <= run.keepUp : (run.gap ?? 0) <= run.keepUp);
    const ease = there ? '' : run.waitLeft > 0 ? ' <span class="chip chip--open">Tomas waiting for you</span>' : run.easeLeft > 0 ? ' <span class="chip chip--open">Tomas easing off for you</span>' : '';
    out.push(`<div class="heli__keepup" role="status" data-keep-up="${ok}" data-titan-chase>
      <p class="heli__gap"><b>${esc(head)}</b> · ${esc(t.lineName ?? '')}</p>
      <p>Run ${t.run}${t.run === 1 && t.attempt > 1 ? ` (try ${t.attempt})` : ''} · his jumps matched <b>${run.matched.length}</b> of ${run.jumps.length}${ease}</p>
    </div>`);
  }
  if (h) {
    const head = h.over ? (h.left <= 0 ? 'Time!' : 'Hunt over') : `${huntClock(h.left)} left`;
    const nose = moxie ? `<p class="heli__scent" data-scent="${h.scent.strength.toFixed(2)}"><b>Nose:</b> ${esc(h.scent.strength > 0 ? scentWords(h.scent, s.moxie.facing) : 'Nothing on the air. Into the trees.')}</p>` : '';
    out.push(`<div class="heli__keepup heli__hunt" role="status" data-hunt-over="${h.over}" data-titan-hunt>
      <p class="heli__gap"><b data-hunt-clock>${esc(head)}</b> · Moxie</p>
      <p>Treed <b data-hunt-treed>${h.treed}</b> of ${goal}${h.treed >= goal ? ' <span class="chip chip--open">Done!</span>' : ''}</p>${nose}</div>`);
  }
  if (t.prompt && !moxie) {
    out.push(`<p class="heli__rescue" role="alert" data-titan-prompt><b>${esc(t.prompt)}</b> ${heli('switch', 'Play Moxie', { primary: true, hint: app.controllerActive ? 'Back / View' : 'Tab' })}</p>`);
  }
  const where = s.player.ride ? titanWhere(s.player.pos) : '';
  out.push(`<p class="panel__note">Hit his jumps after him: A at a lip to jump with a trick, and a trick lands it. Small cliffs are fine on the steep top; stay off the little trees (wells) and out of the creek brush.${where ? ` · ${esc(where)}` : ''}</p>`);
  return out.join('');
}

/** At the foot: the snowcat is waiting, and Moxie's count is still running if she has not made it. */
export function titanPickup(app: App, sim: HeliDropSim): string {
  return `<p>At the snowcat at the foot of Titan Mountain.</p>${titanChase(app, sim)}`;
}

/** The drive up the road to the lodge: the blade, what is plowed, the drifts, and Skip drive. */
export function titanDrive(app: App, sim: HeliDropSim): string {
  const t = sim.hd.titan as TitanDayState;
  const c = t.cat;
  if (!c) return '';
  const pad = app.controllerActive;
  return `<div class="heli__keepup" role="status" data-titan-drive data-blade="${c.blade}">
    <p class="heli__gap"><b>${c.blade ? 'Blade down: plowing' : 'Blade up'}</b> · ${Math.round(plowedShare(c) * 100)}% of the road plowed</p>
    <p>Drifts cut <b>${c.driftsCut}</b> of ${c.drifts.length}${c.wallowed ? ` · wallowed ${c.wallowed}` : ''} · ${huntClock(c.seconds)}</p>
    <p class="panel__note">Tomas and Moxie are in the back. Up the switchbacks to the barn at Titan Lodge: blade down through the drifts, up on the plowed road to make time.</p>
  </div><div class="heli__row">${heli('cat-blade', c.blade ? 'Blade up' : 'Blade down', { hint: pad ? 'A' : 'E' })}${heli('titan-skip-drive', 'Skip drive', { reason: sim.checkSkipTitanDrive(), hint: 'It drives itself up, blade down' })}</div>`;
}

/** At the lodge: ski down again from here, or fly up for the top. */
export function titanLodge(sim: HeliDropSim): string {
  const t = sim.hd.titan as TitanDayState;
  const next = titanNext(t.last);
  const goals = next ? titanRun(next.run) : null;
  const lodgeLines = TITAN_LINES.filter((l) => l.from === 'lodge-lz').map((l) => l.name).join(' or ');
  const summit = !!next && next.run >= TITAN_DAY.finale.run;
  const plan = !next || !goals ? 'That’s the day on Titan Mountain: lunch on the patio if you like, then Kai flies you all home off the lodge pad.'
    : summit ? `Run 3: the Summit, open at last, by copter from the lodge pad. Moxie needs ${goals.goal} in ${huntClock(goals.seconds)}.`
      : next.retry ? `Another try at run 1: ski down from here or fly to the top. Moxie needs ${goals.goal} in ${huntClock(goals.seconds)}.`
        : `Run ${next.run}: Tomas goes faster, and Moxie needs ${goals.goal} in ${huntClock(goals.seconds)}.`;
  const kai = t.refuel ? '<p class="heli__step" data-titan-refuel>Kai is away refuelling at the resort, on his way back to the lodge pad.</p>' : '';
  const ways = [
    next && !summit ? heli('titan-ski', 'Ski down from the lodge', { primary: true, reason: sim.checkTitanLodge('ski'), hint: lodgeLines }) : '',
    next ? heli('titan-fly', summit ? 'Fly to the Summit' : 'Fly to the top', { primary: summit, reason: sim.checkTitanLodge('fly'), hint: summit ? 'Kai at the lodge pad, then the Summit’s two lines' : 'Kai at the lodge pad, then the pad board' }) : '',
    heli('titan-home', 'Fly home', { primary: !next, reason: sim.checkTitanLodge('home'), hint: 'Kai at the lodge pad, everyone aboard' }),
  ].join('');
  return `<div class="heli__bonus" role="group" aria-label="Titan Lodge"><h2>TITAN LODGE</h2>
    <p>The one level place on the mountain: the lodge, the Après Restaurant &amp; Bar, the first aid station, the snowcat barn and the helipad. ${plan}</p>${kai}
    <div class="heli__row">${heli('titan-lunch', t.lunched ? 'Lunch eaten' : 'Lunch at the Après', { reason: sim.checkTitanLunch(), hint: 'Burgers and a beer on the patio, a treat for Moxie' })}</div>
    <div class="heli__row" data-titan-lodge-ways>${ways}</div>
    ${t.results.length ? titanFacts(t.results[t.results.length - 1]) : ''}</div>`;
}

/** The ways on from the foot, whichever run it was: the snowcat to the lodge, the copter for the next run, or home. */
function titanOnwardRow(sim: HeliDropSim, t: TitanDayState): string {
  const next = titanNext(t.last);
  const up = !next ? null : next.retry ? 'Copter: another try' : next.run >= TITAN_DAY.finale.run ? 'Copter to the Summit' : 'Copter to the top';
  const fly = sim.checkTitanOnward('fly');
  // Short of fuel for the run, the snowcat is the way to it: Kai refuels while it goes up.
  const lowFuel = !!fly && /fuel/.test(fly);
  const cat = heli('titan-onward', 'Snowcat to the lodge', { primary: !up || lowFuel || (t.run === 1 && !!t.last?.done), reason: sim.checkTitanOnward('cat'), hint: lowFuel ? 'Up the road while Kai refuels and comes back to the lodge pad' : 'Plow the road up to Titan Lodge, Tomas and Moxie in the back', data: { a: 'cat' } });
  const copter = up ? heli('titan-onward', up, { primary: !lowFuel && !(t.run === 1 && t.last?.done), reason: fly, hint: next?.run === TITAN_DAY.finale.run ? 'Kai at Titan Base, then the Summit’s two lines' : 'Kai at Titan Base, then the pad board', data: { a: 'fly' } }) : '';
  const home = heli('titan-onward', 'Copter home', { reason: sim.checkTitanOnward('home'), hint: 'Everyone in at Titan Base, and across to the resort', data: { a: 'home' } });
  const radio = lowFuel ? `<p class="heli__step" data-titan-fuel>Kai: low on fuel, ${Math.round(sim.hd.heli.fuel)} min. Home now, or the snowcat up to the lodge while he refuels and comes back.</p>` : '';
  return `${radio}<div class="heli__row" data-titan-onward>${cat}${copter}${home}</div>`;
}

/** One run's two missions, as the sim scored them. */
export function titanFacts(r: TitanRunResult): string {
  return `<dl class="stats" data-titan-run="${r.run}">
    <div><dt>Tomas</dt><dd>${r.gap === null ? 'Not caught' : r.keptUp ? `Kept up · ${esc(gapText(r.gap))}` : `By ${r.gap.toFixed(1)} s`}</dd></div>
    <div><dt>His jumps matched</dt><dd>${r.matched} of ${r.jumps}</dd></div>
    <div><dt>Moxie</dt><dd>${r.treed} of ${r.goal}${r.treedInTime ? ` · in ${huntClock(r.huntSeconds)}` : ''}</dd></div>
    <div><dt>Tree wells · creek</dt><dd>${r.wells} · ${r.creek}</dd></div>
    <div><dt>Line</dt><dd>${esc(r.line)} from ${esc(TITAN_PADS[r.pad].name)}</dd></div>
  </dl>`;
}

/** The panel body on Titan Mountain, or null for a stage the shared panels draw. */
export function titanBody(app: App, sim: HeliDropSim): string | null {
  const hd = sim.hd;
  const t = hd.titan;
  if (!t) return null;
  const scene = titanScenePanel(app, sim);
  switch (hd.stage) {
    case 'flight-out':
    case 'drop':
      return `${scene}${t.board ? titanPadBoard(sim) : `<p class="heli__step" data-heli-step>${esc(t.pad ? `Setting down at ${TITAN_PADS[t.pad].name}.` : 'Sit tight: Kai is flying you to Titan Mountain. Pick a pad when the face is under you.')}</p>`}`;
    case 'descent':
      return `${scene}${titanChase(app, sim)}`;
    case 'pickup':
      return `${scene}${titanPickup(app, sim)}`;
    case 'cat-up':
      return `${scene}${titanDrive(app, sim)}`;
    case 'lodge':
      return `${scene}${titanLodge(sim)}`;
    case 'complete': {
      const c = hd.completion;
      const r = t.last;
      if (!c) return '';
      const back = t.regroup ? `<p class="heli__step" data-titan-regroup>Moxie is running back to you down the mountain…</p>
        <div class="heli__row">${heli('titan-regroup-skip', 'Skip: she’s back', { reason: sim.checkSkipTitanRegroup(), hint: app.controllerActive ? 'A' : 'Enter' })}</div>` : '';
      // Whatever the run, the way on is the player's: up the road by snowcat, the copter for the next run, or home.
      return `<div class="heli__complete" role="status"><h2>${esc(c.title)}</h2>${r ? titanFacts(r) : ''}</div>${back}${titanOnwardRow(sim, t)}`;
    }
    case 'bonus-offer': {
      const next = titanNext(t.last);
      const summit = !!next && next.run >= TITAN_DAY.finale.run;
      const goals = titanRun(next?.run ?? t.run);
      return `<div class="heli__bonus" role="group" aria-label="${summit ? 'A third run' : 'Another try'}"><h2>${summit ? 'THE SUMMIT IS OPEN — A THIRD RUN?' : 'ANOTHER TRY AT RUN 1?'}</h2>
        <p>Fuel ${Math.round(hd.heli.fuel)} min. ${summit ? `The copter up to Titan Summit, open at last: Moxie needs ${goals.goal} in ${huntClock(goals.seconds)}, then home.` : 'Both missions done takes the day on to run 2; another try is back up over the face.'} Or the snowcat up to the lodge${sim.checkBonus()?.includes('fuel') ? ' while Kai refuels' : ''}.</p>
        ${heli('bonus-yes', summit ? 'Yes: the copter to the Summit' : 'Yes: back over the face', { primary: true, reason: sim.checkBonus() })}${heli('titan-onward', 'Snowcat to the lodge', { reason: sim.checkTitanOnward('cat'), data: { a: 'cat' } })}${heli('bonus-no', 'No: fly home', { reason: sim.checkTitanOnward('home') })}</div>`;
    }
    default:
      return null;
  }
}

/** The folded panel's one line on Titan Mountain. */
export function titanLine(sim: HeliDropSim): string | null {
  const hd = sim.hd;
  const t = hd.titan;
  if (!t) return null;
  if (t.scene) return t.scene.title;
  if (t.prompt) return t.prompt;
  if (hd.stage === 'cat-up' && t.cat) return `Snowcat · ${Math.round(plowedShare(t.cat) * 100)}% plowed · drifts ${t.cat.driftsCut} of ${t.cat.drifts.length}`;
  if (hd.stage === 'descent' || hd.stage === 'pickup') {
    const goal = hd.hunt?.goal ?? titanRun(t.run).goal;
    return `${hd.tomas ? `${gapText(hd.tomas.gap ?? 0)} · ` : ''}Moxie ${hd.hunt?.treed ?? 0} of ${goal}${hd.hunt ? ` · ${huntClock(hd.hunt.left)}` : ''}`;
  }
  return null;
}

/** The day on the debrief: each run's two missions, and the drive. */
export function titanDebrief(sim: HeliDropSim): string {
  const t = sim.hd.titan as TitanDayState;
  const c = t.cat;
  const done = t.results.filter((r) => r.done).length;
  return `<section><h2>The day on Titan Mountain</h2><dl class="stats">
      <div><dt>Runs with both missions done</dt><dd>${done} of ${t.results.length}</dd></div>
      <div><dt>Snowcat</dt><dd>${c?.parked ? `${Math.round(plowedShare(c) * 100)}% plowed · ${c.driftsCut} of ${c.drifts.length} drifts cut` : 'Not driven'}</dd></div>
      <div><dt>Moxie’s goals</dt><dd>${TITAN_DAY.runs.map((r) => `${r.goal} in ${huntClock(r.seconds)}`).join(', then ')}</dd></div>
    </dl></section>
    ${t.results.map((r) => `<section><h2>Run ${r.run}${r.run === 1 && r.attempt > 1 ? ` · try ${r.attempt}` : ''} · ${esc(r.line)}</h2>${titanFacts(r)}</section>`).join('')}`;
}
