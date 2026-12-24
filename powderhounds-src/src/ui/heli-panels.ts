// The Heli-Drop panels: the departure checklist, an explanation card, the pilot's questions, the route board, the
// calls at the stops, the group commands, the rescue's next step, the completion screen, one more drop and the
// trip results. Every button carries the sim's own reason when it is refused, and every choice is a real button, so
// the controller reaches them all by browsing the HUD (D-pad Up) or when a question takes the controller itself.

import { CAT_NIGHT } from '../sim/snowcat-night';
import type { App } from '../app/app';
import type { HeliDropSim, HeliDropState, HeliRunStats } from '../sim/heli-drop';
import { routeRemaining } from '../sim/heli-drop';
import { GEAR_CHECKS } from '../sim/heli-drop-plan';
import { TOMAS, TOMAS_HUNT, gapText } from '../sim/heli-tomas';
import { HUNT, SQUIRRELS, SQUIRREL_KINDS, huntClock, scentWords, treedCount } from '../sim/squirrels';
import type { GearCheck } from '../sim/heli-drop-plan';
import type { PointResult, PointState } from '../sim/point-rescue';
import { POINT, RIDERS, SIGNALS, inHand, pointClock, radioHint, senseWords, stillUnder, stormWords, victimWords } from '../sim/point-rescue';
import { LANDING_ZONES, LANDING_ZONE_IDS, WILD_ROUTES } from '../sim/wild-mountain';
import { clockText } from '../sim/scoring';
import { kmh, metresText } from '../sim/units';
import { esc } from './morph';
import { moxieGuardLine } from './guard-line';
import { NIGHT_HEAD, ROAD_HEAD, roadDebrief, roadPanel, roadStatus } from './road-panel';
import { CAT_HEAD, catDebrief, catLine, catPanel, catStatus } from './cat-panel';
import { button, otherScenarios } from './panels';
import { TITAN_HEAD, titanBody, titanDebrief, titanLine } from './titan-panel';

const STAGE_HEAD: Record<HeliDropState['stage'], string> = {
  helipad: 'Heli-Drop · Resort helipad',
  'flight-out': 'In the air · to the Wild Mountain',
  'route-plan': 'Route board',
  drop: 'Summit Landing',
  descent: 'On the Wild Mountain',
  pickup: 'Valley pickup',
  complete: 'Descent complete',
  'bonus-offer': 'One more heli drop?',
  'return-flight': 'In the air · home to the resort',
  results: 'Trip over',
  'road-out': 'Valley Road Run · to the Wild Mountain',
  'road-back': 'Valley Road Run · home',
  'cat-up': 'Snowcat Night · up the East Road',
  'cat-down': 'Snowcat Night · the morning after',
  lodge: 'Titan Lodge',
};

/** Moxie's day off reads as its own day at the top of the panel. */
const MOXIE_HEAD: Partial<Record<HeliDropState['stage'], string>> = {
  helipad: 'Moxie’s Day Off · Resort helipad',
  descent: 'Moxie’s Day Off · the Wild Mountain',
  pickup: 'Moxie’s Day Off · at the copter',
  complete: 'Run complete',
  'bonus-offer': 'One more run?',
  results: 'Day over',
};

/** A call-out is neither a drop nor a day off: the panel says where the rescue has got to. */
const POINT_HEAD: Partial<Record<HeliDropState['stage'], string>> = {
  helipad: 'Moxie Takes Point · Resort helipad',
  'flight-out': 'Moxie Takes Point · in the air',
  drop: 'Moxie Takes Point · landing at the slide',
  descent: 'Moxie Takes Point · on the debris',
  complete: 'Moxie Takes Point · the rescue',
  results: 'Rescue over',
};

const ITEM: Record<GearCheck, string> = { transceiver: 'Transceiver', helmet: 'Helmet', radio: 'Radio' };

const heli = (cmd: string, label: string, o: Parameters<typeof button>[2] = {}): string => button('heli', label, { small: true, ...o, data: { cmd, ...(o.data ?? {}) } });

function hourText(hour: number): string {
  const h = Math.floor(hour);
  return `${h}:${String(Math.floor((hour - h) * 60)).padStart(2, '0')}`;
}

/** One line for the top of the panel: where the party is, what the aircraft is doing, fuel, weather, open landing zones. */
export function heliStatus(app: App): string {
  const sim = app.heli!;
  const hd = sim.hd;
  const sky = hd.region === 'titan' ? hd.skies.titan ?? hd.skies.wild : hd.region === 'wild' ? hd.skies.wild : hd.skies.resort;
  const open = LANDING_ZONE_IDS.filter((id) => hd.lzs[id] === null).length;
  if (hd.cat) return catStatus(sim);
  if (hd.road) return roadStatus(sim);
  if (hd.point) {
    // A call-out: no landing zones to choose between. The weather is the rescue's own, and it only gets worse.
    const bits = [hd.region === 'wild' ? 'Wild Mountain' : 'Resort', hourText(hd.hour), `Aircraft: ${hd.heli.status}`, `Fuel ${Math.round(hd.heli.fuel)} min`, `${sky.label}, wind ${Math.round(sky.windKmh)} km/h`];
    return `<p class="heli__status" data-heli-status>${bits.map(esc).join(' · ')}</p>`;
  }
  if (hd.titan) {
    const bits = [hd.region === 'titan' ? 'Titan Mountain' : 'Resort', hourText(hd.hour), `Aircraft: ${hd.heli.status}`, `Fuel ${Math.round(hd.heli.fuel)} min`, `${sky.label}, wind ${Math.round(sky.windKmh)} km/h`];
    return `<p class="heli__status" data-heli-status>${bits.map(esc).join(' · ')}</p>`;
  }
  const bits = [
    hd.region === 'wild' ? 'Wild Mountain' : 'Resort',
    hourText(hd.hour),
    `Aircraft: ${hd.heli.status}${hd.heli.hold ? ` (holding: ${hd.heli.hold})` : ''}`,
    `Fuel ${Math.round(hd.heli.fuel)} min`,
    `${sky.label}, wind ${Math.round(sky.windKmh)} km/h`,
    `Landing zones open ${open}/${LANDING_ZONE_IDS.length}`,
  ];
  return `<p class="heli__status" data-heli-status>${bits.map(esc).join(' · ')}</p>`;
}

function explanationCard(hd: HeliDropState): string {
  const e = hd.explanation;
  if (!e) return '';
  return `<div class="heli__explain" role="note" data-explain="${e.id}"><b>${esc(e.title)}</b><p>${esc(e.text)}</p>
    ${heli('explained', 'Got it', { primary: true, hint: 'Shown once. The check itself is still required.' })}</div>`;
}

function checklist(app: App, sim: HeliDropSim): string {
  const hd = sim.hd;
  // Three steps, said plainly: check each guest in (one press does the kit and fixes it), walk to the helicopter,
  // board. The kit's findings are shown once a guest is checked in, so what was put right is on the record.
  const ready = (g: (typeof hd.guests)[number]): boolean => g.met && GEAR_CHECKS.every((item) => g.checks[item] === 'ready');
  const done = hd.guests.filter(ready).length;
  const press = app.controllerActive ? 'A' : 'E';
  const rows = hd.guests.map((g) => {
    const chips = g.met ? GEAR_CHECKS.map((item) => {
      const st = g.checks[item];
      const finding = g.checks.findings[item] ? ` · ${esc(g.checks.findings[item] as string)}` : '';
      return `<span class="chip chip--${st === 'ready' ? 'open' : st === 'fault' ? 'closed' : 'unknown'}">${ITEM[item]}${st === 'ready' ? '' : st === 'fault' ? ': fault' : ': not checked'}${finding}</span>`;
    }).join('') : '';
    const next = ready(g) ? '<span class="chip chip--open">Checked in</span>'
      : heli('checkin', `Check in ${g.name.split(' ')[0]}`, { reason: g.met ? null : sim.checkMeet(g.id), data: { a: String(g.id) } });
    return `<li class="heli__guest${ready(g) ? ' is-done' : ''}" data-guest="${g.id}"><b>${esc(g.name)}</b> <span>${g.kind === 'board' ? 'Snowboard' : 'Skis'} · ${esc(g.ability)}</span>
      <div class="heli__chips">${chips}
      <span class="chip chip--${g.checks.gps === 'tracking' ? 'open' : 'unknown'}" title="The operator's flight-following, not the avalanche transceiver">GPS tracking: ${g.checks.gps === 'tracking' ? 'on' : 'starts with the flight'}</span></div>
      ${next}</li>`;
  }).join('');
  const boardReason = sim.checkBoardNow();
  const total = hd.guests.length;
  const step = done < total ? `1 · Walk to each guest and press ${press} to check them in (${done} of ${total}).`
    : boardReason ? `2 · Walk to the helicopter. Moxie comes with you.`
      : `3 · Press ${press} to board: Kai’s briefing, Moxie’s harness, and ${hd.tomasDay ? 'Tomas' : 'everyone'} aboard.`;
  return `<p class="heli__step" data-heli-step>${esc(step)}</p>
    <ol class="heli__checklist">${rows}</ol>
    <div class="heli__row">${heli('board', 'Board the helicopter', { primary: !boardReason, reason: boardReason })}</div>`;
}

/** Moxie's day off at the pad: nobody to check in. Run her to the aircraft, or press the button and she runs herself. */
function moxiePad(app: App, sim: HeliDropSim): string {
  const move = app.controllerActive ? 'the left stick' : app.touch ? 'the stick' : 'WASD';
  return `<p class="heli__step" data-heli-step>${esc(`You are Moxie. Run to the helicopter with ${move}: at the door she loads you both. The Lead is on the way over.`)}</p>
    <p class="panel__note">Today: tree ${HUNT.goal} squirrels in ${huntClock(HUNT.seconds)} on the way down the Wild Mountain. The Lead flags ${HUNT.flags} rocks and waits at the copter.</p>
    <div class="heli__row">${heli('load-up', 'Load up', { primary: true, reason: sim.checkLoadUp(), hint: 'Moxie runs to the door and the Lead follows her in' })}</div>`;
}

/** The call-out at the pad: who is under the snow, what they have with them, and the one thing to do. */
function pointPad(app: App, sim: HeliDropSim): string {
  const p = sim.hd.point as PointState;
  const move = app.controllerActive ? 'the left stick' : app.touch ? 'the stick' : 'WASD';
  const who = p.victims.map((v) => `<span class="chip heli__sig heli__sig--${v.signal}">${esc(v.name)} · ${esc(SIGNALS[v.signal].has)}</span>`).join('');
  return `<p class="heli__step" data-heli-step>${esc(`You are Moxie. Run to the helicopter with ${move}: Tomas has the sleds at the door and the Lead is right behind you.`)}</p>
    <p class="panel__note"><b>The call:</b> four snowboarders went up the Wild Mountain with no guide and no avalanche gear. A slide has taken all four, somewhere just above the tree line. Nobody knows where.</p>
    <div class="heli__chips" data-point-riders>${who}</div>
    <p class="panel__note">No transceivers under the snow: only Moxie’s nose and ears can find them. ${pointClock(POINT.seconds)} from the moment you are over the mountain, and the storm is closing in.</p>
    <div class="heli__row">${heli('load-up', 'Load up', { primary: true, reason: sim.checkLoadUp(), hint: 'Moxie runs to the door and the Lead follows her in' })}</div>`;
}

/** The clock and the weather, the same line all through the rescue. */
function pointHead(p: PointState): string {
  const head = p.phase === 'standby' ? `${pointClock(POINT.seconds)} once over the mountain`
    : p.phase === 'over' ? 'Aboard' : p.calledOff ? 'Search called off' : p.phase === 'bonus' ? `All four are out · ${pointClock(p.left)} of weather left`
      : p.saved >= p.victims.length ? 'All four are out' : `${pointClock(p.left)} left`;
  const urgent = p.phase === 'bonus' ? p.left <= POINT.bonus.warn : p.left <= 120 && !p.calledOff && p.saved < p.victims.length;
  return `<p class="heli__gap"><b data-point-clock${urgent ? ' class="heli__late"' : ''}>${esc(head)}</b> · <span data-point-storm="${p.storm.k.toFixed(2)}">${esc(stormWords(p.storm))}</span></p>`;
}

/** Looking for the slide from the aircraft: the clock is running, and her bark is the news. */
function pointAir(app: App, sim: HeliDropSim): string {
  const p = sim.hd.point as PointState;
  if (p.phase === 'standby') return '';
  const bark = app.controllerActive ? 'Y' : app.touch ? 'Bark' : 'the bark key';
  const body = p.phase === 'air-search'
    ? `<p class="panel__note">Kai is running the tree line. Watch the snow just above the trees for a torn slope and blocks of debris, and bark (${esc(bark)}) the moment you see it: she will see it long before the crew do.</p>
      <div class="heli__row">${heli('spot', 'Bark: there it is!', { primary: true, reason: sim.checkSpot(), hint: 'Only counts with the debris in sight' })}</div>`
    : `<p class="panel__note">${esc(p.spottedBy === 'moxie' ? 'Moxie saw it first.' : 'The crew have it.')} ${esc(p.site.where)}. Kai is putting you down beside the toe of the debris.</p>`;
  return `<div class="heli__keepup heli__point" role="status" data-point-phase="${p.phase}">${pointHead(p)}${body}</div>`;
}

/**
 * On the debris: the clock, the four of them and where each is in the rescue, the aircraft's shuttle, and what
 * whoever is being played has to go on. Playing Moxie that is her nose and ears; playing the Lead it is her, and
 * the little the Lead can hear for themselves.
 */
function pointRescue(app: App, sim: HeliDropSim): string {
  const hd = sim.hd;
  const p = hd.point as PointState;
  const s = app.sim.state;
  const moxie = s.control.owner === 'moxie';
  const pad = app.controllerActive;
  const rows = p.victims.map((v) => {
    // Until she has marked them nobody knows where anyone is: the row says what they have, and nothing else.
    const chip = v.status === 'saved' ? 'open' : v.status === 'lost' ? 'closed' : v.status === 'buried' ? 'unknown' : 'warn';
    return `<li class="heli__victim" data-victim="${v.id}" data-status="${v.status}"><b>${esc(v.name)}</b> <span>${esc(SIGNALS[v.signal].has)}</span> <span class="chip chip--${chip}">${esc(victimWords(v, p.rescuers, hd.cat ? 'snowcat' : 'aircraft'))}</span></li>`;
  }).join('');
  const cat = hd.cat;
  const home = cat ? 'snowcat' : 'helicopter';
  const lift = cat ? `Engine running, heater on${cat.loading > 0 ? ' · loading' : ''}` : p.lift.phase === 'pad' ? (hd.heli.at === 'slide-lz' && hd.heli.phase === 'landed' ? 'On the pad, rotor turning' : 'Coming in to the pad')
    : p.lift.phase === 'loading' ? `Loading ${p.victims[p.lift.carrying as number]?.name ?? ''}`
      : p.lift.phase === 'outbound' ? `Flying ${p.victims[p.lift.carrying as number]?.name ?? ''} to the valley`
        : p.lift.phase === 'aid' ? 'At the aid tent in the valley' : p.saved >= p.victims.length ? 'On its way back for the three of you' : 'On its way back for the next one';
  const found = p.victims.filter((v) => v.foundAt !== null).length;
  const hint = radioHint(p);
  const radio = hint && p.victims.some((v) => v.signal === 'radio' && v.status === 'buried') ? `<p class="panel__note"><b>${esc(hint.name)}, on the radio:</b> “${esc(hint.words)}”</p>` : '';
  const crew = `<p class="panel__note" data-point-crew><b>Lead:</b> ${esc(moxie ? p.rescuers.lead.status || 'With you' : 'You')} · <b>Tomas:</b> ${esc(p.rescuers.tomas.status || 'Standing by')}</p>`;
  const searching = p.phase === 'rescue';
  let who: string;
  const h = hd.hunt?.bonus ? hd.hunt : null;
  if (h && (p.phase === 'bonus' || p.bonus)) {
    // The bonus round: the squirrels in the timber under the slide, until the weather says go.
    const count = treedCount(h.squirrels);
    const kinds = SQUIRREL_KINDS.map((k) => `<span class="chip heli__sq heli__sq--${k}">${count[k]} ${k}</span>`).join('');
    const back = hd.heli.at === 'slide-lz' && hd.heli.phase === 'landed' ? 'The helicopter is back on the pad' : 'Kai is on his way back for you';
    const tip = h.over ? `<p class="panel__note">${esc(p.bonus?.ended === 'storm' ? 'The snow is too heavy now: back to the helicopter.' : 'Back to the helicopter.')}</p>`
      : moxie
        ? `<p class="heli__scent" data-scent="${h.scent.strength.toFixed(2)}"><b>Nose:</b> ${esc(h.scent.strength > 0 ? scentWords(h.scent, s.moxie.facing) : 'Nothing on the air. Head down into the trees.')}</p>
          <p class="panel__note">The rescue is done, and what is left of the weather is hers. Squirrels run from her and dive under the snow; stay on one and it trees. ${esc(pad ? 'Hold RT to smell one under the snow; run, A, then RT to dive in beside it.' : 'Hold the nose key to smell one under the snow, and dive in beside it (sprint + jump).')} ${esc(back)}: run back to it to finish early.</p>`
        : `<p class="panel__note"><b>Moxie:</b> ${esc(s.moxie.cue || 'At heel')}</p>
          <div class="heli__row">${heli('send-moxie', 'Send Moxie', { primary: !sim.checkSendMoxie(), reason: sim.checkSendMoxie(), hint: pad ? 'Y' : 'After the squirrel you can see' })}</div>
          <p class="panel__note">The rescue is done. Walk down into the timber below the slide: Moxie chases what she sees near you. ${esc(back)}: walk back to it to finish early.</p>`;
    who = `<p data-point-bonus="${h.over ? 'over' : 'on'}"><span class="chip chip--open">Bonus</span> Squirrels treed <b data-bonus-treed>${h.treed}</b> ${kinds}</p>${tip}`;
  } else if (moxie) {
    const nose = searching ? (stillUnder(p).some((v) => v.status === 'buried') ? senseWords(p.sense, s.moxie.facing) : 'All four are found: help them dig') : p.calledOff ? `The Lead is calling: back to the ${home}` : `Back to the ${home}`;
    who = `<p class="heli__scent" data-scent="${p.sense.scent.toFixed(2)}"><b>Nose &amp; ears:</b> ${esc(nose)}</p>
      <p class="panel__note">${esc(pad ? 'Hold RT to put her nose down: slower, and she smells much further.' : 'Hold the nose key (Focus) to put her nose down: slower, and she smells much further.')} A whistle or a shout gives a bearing, never a distance. Right over someone, ${esc(pad ? 'press X' : 'press Investigate')} to dig and mark them; press it again at a marked hole to help dig. The snow is burying the scent as it falls: the longer it takes, the closer she has to be.</p>`;
  } else {
    const ears = p.leadHears ? `${SIGNALS[p.leadHears.kind].heard}, close by` : 'Nothing over the wind';
    who = `<p class="panel__note"><b>Moxie:</b> ${esc(s.moxie.cue || 'Working the debris')} · <b>Your ears:</b> ${esc(ears)}</p>
      <p class="panel__note">You cannot find them: she can. Stand still at a place she has marked to dig, stay to pack the sled, then walk it to the ${cat ? 'snowcat' : 'landing site (H on the minimap)'}. Tomas takes whatever you leave.</p>`;
  }
  return `<div class="heli__keepup heli__point" role="status" data-point-phase="${p.phase}" data-keep-up="${!p.calledOff}">
    ${pointHead(p)}
    <p>Found <b data-point-found>${found}</b> of ${p.victims.length} · ${cat ? 'in the snowcat' : 'flown out'} <b data-point-saved>${p.saved}</b> of ${p.victims.length}${inHand(p).length ? ` · ${inHand(p).length} in hand` : ''}${cat ? ` · ${cat.cold}°C` : ''}</p>
    <ol class="heli__victims">${rows}</ol>
    <p class="panel__note" data-point-lift="${p.lift.phase}">${cat ? `<b>Snowcat:</b> ${esc(lift)} · ${cat.aboard.length} in the warm` : `<b>Kai:</b> ${esc(lift)} · one at a time, ${p.lift.flown} flown`}</p>
    ${crew}${radio}${who}
  </div>`;
}

/**
 * A run of Moxie's day off: the clock, squirrels treed against the twenty, the Lead's flags against the five, and
 * what whoever is being played can do about either. Playing Moxie: what her nose has. Playing the Lead: send her.
 */
function hunt(app: App, sim: HeliDropSim): string {
  const hd = sim.hd;
  const h = hd.hunt;
  if (!h) return '';
  const s = app.sim.state;
  const moxie = s.control.owner === 'moxie';
  const count = treedCount(h.squirrels);
  const kinds = SQUIRREL_KINDS.map((k) => `<span class="chip heli__sq heli__sq--${k}">${count[k]} ${k}</span>`).join('');
  const done = h.treed >= HUNT.goal && h.flags >= HUNT.flags;
  const head = h.over ? (h.left <= 0 ? 'Time!' : 'Run over') : `${huntClock(h.left)} left`;
  const pad = app.controllerActive;
  const who = moxie
    ? `<p class="heli__scent" data-scent="${h.scent.strength.toFixed(2)}"><b>Nose:</b> ${esc(h.over ? 'The Lead is calling: back to the copter' : h.scent.strength > 0 ? scentWords(h.scent, s.moxie.facing) : 'Nothing on the air. Head for the trees.')}</p>
      ${hd.aiLead ? `<p class="panel__note">${esc(hd.aiLead)}</p>` : ''}
      <p class="panel__note">Squirrels run from her and dive under the snow; a spooked one chirps and the ones near it dart. Stay on one and it trees; ${esc(pad ? 'hold RT to smell one under the snow, and run, A, then RT to dive in beside it' : 'hold the nose key to smell one under the snow, and dive in beside it (sprint + jump)')}. White ones out on the snowfields run back to the trees.</p>`
    : `<p class="panel__note"><b>Moxie:</b> ${esc(s.moxie.cue || 'At heel')}</p>
      <div class="heli__row">${heli('send-moxie', 'Send Moxie', { primary: !sim.checkSendMoxie(), reason: sim.checkSendMoxie(), hint: pad ? 'Y' : 'After the squirrel you can see' })}${heli('flag', 'Flag the rock', { reason: sim.checkFlag(), hint: pad ? 'A at a rock' : 'E at a rock' })}</div>
      <p class="panel__note">Ride easy through the timber: Moxie chases what she sees near you. Rocks by the line are on the minimap.</p>`;
  return `<div class="heli__keepup heli__hunt" role="status" data-keep-up="${!h.over || done}" data-hunt-over="${h.over}" data-hunt-frenzy="${h.frenzy}">
    <p class="heli__gap"><b data-hunt-clock>${esc(head)}</b> · Run ${h.lap} of 2${h.frenzy ? ' · <span class="chip chip--warn">Last minute: they are all out</span>' : ''}</p>
    <p>Treed <b data-hunt-treed>${h.treed}</b> of ${h.goal ?? HUNT.goal} ${kinds}</p>
    <p>Rocks flagged <b data-hunt-flags>${h.flags}</b> of ${HUNT.flags}${h.leadAt !== null ? ' · <span class="chip chip--open">Lead at the copter</span>' : ''}</p>
    ${who}
  </div>`;
}

/** How to change Moxie's camera on whatever is in the player's hands: V on a keyboard (C turns her camera round). */
function dogCameraKey(app: App): string {
  return app.controllerActive ? 'click the right stick' : app.touch ? 'the Camera button' : 'V';
}

/**
 * Moxie's job at the foot of a lap with Tomas, in three short lines: the count, the three cameras and what each is
 * good for. The same words on the briefing card and in the panel.
 */
export function footBriefLines(app: App, goal: number): { head: string; job: string; ways: [string, string][] } {
  const key = dogCameraKey(app);
  // What she treed beside the Lead on the way down counts toward them.
  const early = Math.min(goal, app.heli?.hd.hunt?.gate ? app.heli.hd.hunt.treed : 0);
  return {
    head: `MOXIE’S JOB · ${goal} SQUIRRELS`,
    job: `Tree ${goal} squirrels in the timber round the pickup${early ? ` (${early} treed on the way down: ${goal - early} to go)` : ''}. Kai lifts off for the next ride once you have them.`,
    ways: [
      ['Behind her', 'see them dart and cut one off before it reaches a trunk.'],
      ['From above (2-D)', `${key}: every squirrel near her on one screen. Plan a loop through the trees.`],
      ['Her eyes', `${key} again: follow her nose to the ones under the snow, and dive in beside them.`],
    ],
  };
}

function footBriefHtml(app: App, goal: number, attrs: string): string {
  const b = footBriefLines(app, goal);
  return `<div class="heli__brief heli__brief--foot" ${attrs}><b>${esc(b.head)}</b><p>${esc(b.job)}</p><ul class="heli__ways">${b.ways.map(([w, t]) => `<li><b>${esc(w)}:</b> ${esc(t)}</li>`).join('')}</ul></div>`;
}

/** The job in a line, once the card in the middle of the screen has gone: the panel stays short beside her card. */
function footBriefReminder(app: App, goal: number): string {
  const key = dogCameraKey(app);
  return `<p class="heli__brief heli__brief--foot heli__brief--short" data-foot-brief><b>Moxie’s job:</b> ${goal} up trees for the next ride. ${esc(key === 'V' ? 'V' : key.charAt(0).toUpperCase() + key.slice(1))}: behind her, from above (2-D), her eyes.</p>`;
}

/**
 * The briefing in the middle of the screen, for a few seconds after Moxie is handed over at the foot of a lap with
 * Tomas. It is the simulation's clock that says how long, so a pause holds it.
 */
export function footBriefCard(app: App): string {
  const sim = app.heli;
  const h = sim?.hd.hunt;
  if (!sim || !h?.gate || h.over || h.briefAt === null || h.briefAt === undefined || app.modal) return '';
  if (app.sim.state.clock.shift - h.briefAt > TOMAS_HUNT.brief) return '';
  return `<div class="foot-brief" role="status" data-key="foot-brief">${footBriefHtml(app, h.goal ?? TOMAS_HUNT.goal, 'data-foot-card')}</div>`;
}

/** The foot of a lap with Tomas: Moxie's count, the job, and, played as the Lead, sending her. */
function footHunt(app: App, sim: HeliDropSim): string {
  const h = sim.hd.hunt;
  if (!h) return '';
  const s = app.sim.state;
  const moxie = s.control.owner === 'moxie';
  const goal = h.goal ?? TOMAS_HUNT.goal;
  const count = treedCount(h.squirrels);
  const kinds = SQUIRREL_KINDS.map((k) => `<span class="chip heli__sq heli__sq--${k}">${count[k]} ${k}</span>`).join('');
  const pad = app.controllerActive;
  const head = h.over ? `${h.treed} up trees: back to the copter` : h.briefAt === null || h.briefAt === undefined ? 'Stopping at the copter' : `${goal - h.treed} to go · ${huntClock(h.seconds)}`;
  const who = moxie
    ? `<p class="heli__scent" data-scent="${h.scent.strength.toFixed(2)}"><b>Nose:</b> ${esc(h.over ? 'Kai is ready: run to the copter' : h.scent.strength > 0 ? scentWords(h.scent, s.moxie.facing) : 'Nothing on the air. Head for the trees round the pad.')}</p>`
    : `<p class="panel__note"><b>Moxie:</b> ${esc(s.moxie.cue || 'At heel')}</p>
      <div class="heli__row">${heli('send-moxie', 'Send Moxie', { primary: !sim.checkSendMoxie(), reason: sim.checkSendMoxie(), hint: pad ? 'Y' : 'After the squirrel you can see' })}</div>
      <p class="panel__note">Walk her toward the trees round the pad: she chases what she sees near you. Or switch to Moxie and go yourself.</p>`;
  return `<div class="heli__keepup heli__hunt" role="status" data-foot-hunt data-hunt-over="${h.over}">
    <p class="heli__gap"><b data-hunt-clock>${esc(head)}</b></p>
    <p>Treed <b data-hunt-treed>${h.treed}</b> of ${goal} ${kinds}</p>
    ${h.over || footBriefCard(app) ? '' : footBriefReminder(app, goal)}
    ${who}
  </div>`;
}

/** The one thing to do now in the aircraft, in a sentence: usually nothing but sit tight, then answer Kai, then pick a line. */
function flightStep(app: App, sim: HeliDropSim): string {
  const hd = sim.hd;
  const panel = app.controllerActive ? 'D-pad ↑, then A on your choice' : 'click your choice';
  const point = hd.point;
  const text = point && hd.stage !== 'return-flight'
    ? (point.phase === 'air-search' ? `Find the slide! Look down at the snow just above the trees, and bark (${app.controllerActive ? 'Y' : app.touch ? 'Bark' : 'the bark key'}) when you see the debris.`
      : point.phase === 'landing' ? 'Kai is landing beside the slide. You are out first, Moxie: the clock is running.'
        : 'Sit tight: Kai is flying the three of you to the Wild Mountain. The clock starts when you are over it.')
    : hd.dialogue ? `Kai is asking: ${panel}.`
    : hd.routes.length && !hd.route && hd.heli.phase === 'hover' ? `Pick your line: read each route card below, then ${app.controllerActive ? 'D-pad ↑ and A on' : 'press'} “Drop for …”. Greyed lines say why they are shut.`
      : hd.stage === 'return-flight' ? 'Flying home. Sit tight: nothing to do until the pad.'
        : hd.stage === 'drop' ? 'Landing on the summit. You step out with the group when the skids are down.'
          : hd.tomasDay ? 'Sit tight: Kai flies you to the summit. Tomas picks the line today; you follow it.'
            : hd.moxieDay ? 'Sit tight: Kai flies you both to the summit. The clock starts when you step out.'
            : 'Sit tight: Kai flies you over. Watch the Wild Mountain come up; he will ask you about a recon pass.';
  return `<p class="heli__step" data-heli-step>${esc(text)}</p>`;
}

function flight(sim: HeliDropSim): string {
  const hd = sim.hd;
  const d = hd.dialogue;
  const ask = d ? `<div class="heli__dialogue" role="group" aria-label="${esc(d.speaker)}"><p><b>${esc(d.speaker)}:</b> ${esc(d.text)}</p>
    ${d.options.map((o) => heli('dialogue', o.label, { hint: o.detail, data: { a: o.id } })).join('')}</div>` : '';
  const recon = hd.recon.flown ? `<p class="panel__note">Recon: couloir ${hd.recon.fang}, spine ${hd.recon.spine}, bowl rim ${hd.recon.rim}.</p>` : '';
  // Who is in the cabin, read from the aircraft's own seats: Moxie flies harnessed in hers, every leg.
  const names = hd.heli.seats.filter((x) => x !== null).map((x) => x === 'lead' ? 'Lead' : x === 'moxie' ? 'Moxie (harnessed)' : x === 'patient' ? 'Patient' : hd.guests[x as number].name.split(' ')[0]);
  const manifest = names.length ? `<p class="panel__note heli__manifest" data-moxie-aboard="${hd.moxieAboard}">Aboard: ${names.map(esc).join(' · ')}</p>` : '';
  return `${ask}${manifest}${recon}<div class="heli__row">
    ${heli('skip', 'Skip to the end of this leg', { reason: sim.checkSkip(), hint: 'The flight still runs: fuel, weather and time pass as flown' })}
    ${heli('camera', `Camera: ${hd.camera}`, { hint: 'Exterior · cabin · tactical' })}
  </div>`;
}

/** Each line in a few words: what it is like and what to watch for, so the choice reads at a glance. */
const ROUTE_KEY: Record<string, string> = {
  'glacier-bowl': 'Open and fast. Watch the rim slab; the Rim Cliffs under the traverse are a huck: trick to land.',
  'eagle-spine': 'A narrow crest. Lethal cliffs all down the east flank: stay on the crest.',
  'timber-ghost': 'Tree skiing. Dart the gaps, hop the downed logs with A, mind the tree wells.',
  'black-fang': 'The couloir: wide at the top, an S through the pinch. Needs base authorisation and an expert group.',
};

function routeBoard(sim: HeliDropSim): string {
  const hd = sim.hd;
  const cards = hd.routes.map((r) => `<li class="heli__route" data-route="${r.id}" data-available="${r.available}">
    <b>${esc(r.name)}</b> <span class="chip">${esc(r.rating)}</span>
    <p>${esc(r.summary)}</p>
    <p class="heli__route-key">${esc(ROUTE_KEY[r.id] ?? '')}</p>
    ${r.seen ? `<p class="panel__note">From the air: ${esc(r.seen)}</p>` : ''}
    <p class="panel__note">Hazards: ${r.hazards.map(esc).join(', ')}</p>
    ${heli('route', `Drop for ${r.name}`, { primary: r.available, reason: r.available ? null : r.reasons.join(' · '), data: { a: r.id } })}
  </li>`).join('');
  const fang = hd.routes.find((r) => r.id === 'black-fang');
  const auth = fang && !hd.authorised ? heli('authorise', 'Ask base to authorise Black Fang', { reason: sim.checkAuthorise() }) : '';
  return `<ul class="heli__routes">${cards}</ul><div class="heli__row">${auth}${heli('abort', 'No drop: fly home', { reason: sim.checkAbort() })}</div>`;
}

/**
 * A Tomas day on the way down: how far behind him the Lead is, in seconds and metres, his jumps matched, and the rule:
 * at the copter within ten seconds of him. No group, so no group commands.
 */
function keepUp(app: App, sim: HeliDropSim): string {
  const hd = sim.hd;
  const run = hd.tomas;
  if (!run) return '';
  const s = app.sim.state;
  const tomas = hd.guests[0];
  const gap = run.gap ?? 0;
  const there = run.tomasAt !== null;
  const late = there ? s.clock.shift - (run.tomasAt as number) : null;
  const head = run.startedAt === null ? 'Tomas drops in first. Go with him!'
    : run.leadAt !== null ? 'At the copter'
      : late !== null ? `Tomas is at the copter · ${late.toFixed(1)} s ago`
        : gapText(gap);
  const ok = run.startedAt === null || (late !== null ? late <= run.keepUp : gap <= run.keepUp);
  const away = tomas && run.startedAt !== null && !there ? ` · ${metresText(Math.hypot(tomas.pos.x - s.player.pos.x, tomas.pos.y - s.player.pos.y))} away` : '';
  const ease = there ? '' : run.waitLeft > 0 ? '<span class="chip chip--open">Tomas waiting for you</span>' : run.easeLeft > 0 ? '<span class="chip chip--open">Tomas easing off for you</span>' : '';
  return `<div class="heli__keepup" role="status" data-keep-up="${ok}">
    <p class="heli__gap"><b>${esc(head)}</b>${esc(away)}</p>
    <p>Lap ${run.lap} of ${TOMAS.laps} · his jumps matched: <b>${run.matched.length}</b> of ${run.jumps.length} ${ease}</p>
    <p class="panel__note">Be at the copter within ${run.keepUp} s of Tomas. Hit the jumps he hits, after him: he cheers them, but he keeps moving fast. He slows only for a landing the hero camera replays, and waits out an epic wreck.</p>
  </div>`;
}

function descent(app: App, sim: HeliDropSim): string {
  const hd = sim.hd;
  if (hd.point) return pointRescue(app, sim);
  if (hd.moxieDay && !hd.freeride.fatal) return `${freeride(app, sim)}${hunt(app, sim)}`;
  if (hd.tomasDay && !hd.freeride.fatal) {
    const ai = hd.aiLead && app.sim.state.control.owner === 'moxie' ? `<p class="panel__note">${esc(hd.aiLead)}</p>` : '';
    return `${freeride(app, sim)}${keepUp(app, sim)}${ai}`;
  }
  const route = hd.route ? WILD_ROUTES[hd.route] : null;
  const stop = route?.stops[hd.stopIndex] ?? null;
  const active = hd.guests.filter((g) => g.mode === 'riding' || g.mode === 'held' || g.mode === 'walking').length;
  const d = hd.decision;
  const call = d ? `<div class="heli__decision" role="group" aria-label="${esc(d.title)}"><p><b>${esc(d.title)}:</b> ${esc(d.text)}</p>
    ${d.options.map((o) => heli('decide', o.label, { hint: o.detail, reason: sim.checkDecision(o.id), data: { a: o.id } })).join('')}</div>` : '';
  const rescue = hd.extraction ? `<p class="heli__rescue" aria-live="polite"><b>Extraction:</b> ${esc(hd.extraction.status)} · ${esc(LANDING_ZONES[hd.extraction.lz].name)}</p>` : '';
  const incident = app.sim.state.phase === 'incident' ? `<p class="heli__rescue" aria-live="assertive"><b>Incident:</b> ${esc(hd.incidents.at(-1)?.cause ?? 'A guest is missing')}. Moxie searches; probe, dig and stabilise, then tow to a landing zone.</p>` : '';
  const left = route ? routeRemaining(route.id, app.sim.state.player.pos) : null;
  const orders = (['hold', 'follow', 'slow'] as const).map((o) => heli('order', o === 'hold' ? 'Hold' : o === 'follow' ? 'Follow me' : 'Slow the pace', {
    selected: hd.order === o, reason: sim.checkGroupOrder(o), data: { a: o }, hint: app.controllerActive ? (o === 'hold' ? 'X' : o === 'follow' ? 'Y' : 'D-pad ↓') : '',
  })).join('');
  // After a fall from a lethal cliff the panel is what happened and the one thing left to do, nothing else. Otherwise
  // the freeride's lines (a cliff ahead first) come before the route, so a panel short of room never hides them.
  if (hd.freeride.fatal) return freeride(app, sim);
  const aiLead = hd.aiLead && app.sim.state.control.owner === 'moxie' ? hd.aiLead : '';
  return `${freeride(app, sim)}<p>${esc(route?.name ?? '')} · next: ${esc(stop ? stop.name : 'valley pickup')} · group ${active} of ${hd.guests.filter((g) => g.mode !== 'evacuated').length} · spacing ${esc(hd.spacing)}${left !== null ? ` · ${metresText(left)} to go` : ''}</p>
    ${hd.regroup ? `<p class="panel__note">Regroup at ${esc(hd.regroup.name)}: ${hd.regroup.here} of ${hd.regroup.total} here${hd.regroup.gathered ? ' · everyone in' : ''}</p>` : ''}
    ${aiLead ? `<p class="panel__note">${esc(aiLead)}</p>` : ''}
    ${incident}${rescue}${call}<div class="heli__row">${orders}</div>`;
}

/** How long a passing line (a trick, a guest's call, a clean line) stays on the panel, in seconds of the game clock. */
const PASSING = 6;

/**
 * The freeride's own lines: a lethal cliff close ahead (always as text as well as felt), guests down on a landing
 * waiting for help up, the last trick and the last call a guest made at a feature, and a clean line for the group.
 * After a fall from a lethal cliff, only what happened and the one thing left to do.
 */
function freeride(app: App, sim: HeliDropSim): string {
  const f = sim.hd.freeride;
  const now = app.sim.state.clock.shift;
  if (f.fatal) {
    return `<div class="heli__fatal" role="alert"><p><b>EXPEDITION ENDED.</b> ${esc(f.fatal.name)} fell from ${esc(f.fatal.cliff)}. Riding has stopped; the emergency services are called and the aircraft is coming for the group.</p>
      <div class="heli__row">${heli('end-expedition', 'End the expedition', { primary: true, reason: sim.checkEndExpedition() })}</div></div>`;
  }
  const out: string[] = [];
  if (f.warning) out.push(`<p class="heli__warn" role="alert">${esc(f.warning)}</p>`);
  const guard = moxieGuardLine(sim);
  if (guard) out.push(guard);
  for (const a of f.assist) {
    const g = sim.hd.guests.find((x) => x.id === a.guestId);
    if (g) out.push(`<p class="heli__rescue" aria-live="polite"><b>${esc(g.name)}</b> is down below ${esc(a.feature)}: get to them to help them up (${Math.round(a.waited)} s).</p>`);
  }
  const passing = (at: number): boolean => now - at < PASSING && now >= at;
  if (f.lastTrick && passing(f.lastTrick.at)) {
    const t = f.lastTrick;
    out.push(`<p class="heli__trick" aria-live="polite"><b>${esc(t.name)}</b> · ${t.landing === 'clean' ? 'clean landing' : t.landing === 'rough' ? 'rough landing' : 'fell'} · ${t.points} pts${t.lines.length ? ` <span class="panel__note">${t.lines.map(esc).join(' · ')}</span>` : ''}</p>`);
  }
  if (f.lastCall && passing(f.lastCall.at)) out.push(`<p class="panel__note" aria-live="polite">${esc(f.lastCall.text)}</p>`);
  if (f.cleanLine && passing(f.cleanLine.at)) out.push(`<p class="heli__clean" role="status"><b>CLEAN LINE — ${f.cleanLine.riders} OF ${f.cleanLine.riders} RIDERS LANDED</b> · ${esc(f.cleanLine.feature)}</p>`);
  return out.join('');
}

/** The leadership score of a drop, measure by measure, as the simulation worked it out. */
function leadershipFacts(run: HeliRunStats): string {
  const l = run.leadership;
  if (!l) return '';
  return `<dl class="stats stats--leadership"><div><dt>Leadership</dt><dd><b>${l.total}</b> / 100</dd></div>
    ${l.lines.map((line) => `<div><dt>${esc(line.label)}</dt><dd>${esc(line.value)}</dd></div>`).join('')}</dl>`;
}

const CAT_SLIDE = 'The East Col slide';
const mmss = (seconds: number | null): string => (seconds === null ? '—' : pointClock(seconds));

/** The rescue as it went: each of the four, and when she found them, when they were out and when they flew. */
function pointFacts(run: HeliRunStats, r: PointResult): string {
  // The Snowcat Night's rescue ends in the back of the machine, not in the air, and its storm gives longer.
  const cat = run.name === CAT_SLIDE;
  const away = cat ? 'In the snowcat' : 'Flown out';
  const clock = cat ? CAT_NIGHT.seconds : POINT.seconds;
  const end: Record<string, string> = { saved: away, staged: cat ? 'At the snowcat' : 'At the landing site', sled: 'On a sled', out: 'Dug out', lost: 'Not reached', buried: 'Not found', found: 'Found, not dug out', digging: 'Found, not dug out' };
  // Who came out and who did not is the news: the four of them first, then the figures.
  return `<table class="heli__rescued"><thead><tr><th>Rider</th><th>Had</th><th>Found</th><th>Out</th><th>${away}</th></tr></thead><tbody>
    ${r.victims.map((v) => `<tr data-status="${v.status}"><th>${esc(v.name)}</th><td>${esc(SIGNALS[v.signal].name)}</td><td>${mmss(v.foundAt)}</td><td>${mmss(v.outAt)}</td><td>${v.savedAt !== null ? mmss(v.savedAt) : esc(end[v.status] ?? v.status)}</td></tr>`).join('')}
  </tbody></table>
  <dl class="stats">
    <div><dt>${away}</dt><dd><b>${r.saved}</b> of ${r.of}${r.allSaved || cat ? '' : ` · ${r.inTime} inside the ${pointClock(POINT.seconds)}`}</dd></div>
    <div><dt>Found by Moxie</dt><dd>${r.found} of ${r.of}</dd></div>
    <div><dt>Dug out</dt><dd>${r.dugOut} of ${r.of}</dd></div>
    <div><dt>The slide</dt><dd>${esc(r.where)}</dd></div>
    ${cat ? '' : `<div><dt>Seen from the air</dt><dd>${r.spottedAt === null ? 'Never' : `${mmss(r.spottedAt)} in, by ${r.spottedBy === 'moxie' ? 'Moxie' : 'the crew'}`}</dd></div>`}
    <div><dt>${r.allSaved ? 'All aboard at' : 'Search'}</dt><dd>${r.allSaved ? `${mmss(r.seconds)} · ${pointClock(Math.max(0, clock - (cat ? run.point?.victims.reduce((t, v) => Math.max(t, v.savedAt ?? 0), 0) ?? 0 : r.seconds)))} to spare` : r.calledOff ? `Called off at ${pointClock(clock)}` : mmss(r.seconds)}</dd></div>
    ${r.bonus ? `<div data-point-bonus-result><dt>Bonus: squirrels treed</dt><dd><b>${r.bonus.treed}</b> in ${pointClock(r.bonus.seconds)}${r.bonus.treed ? ` · ${SQUIRREL_KINDS.map((k) => `${r.bonus![k]} ${k}`).join(' · ')}` : ''} · ${r.bonus.ended === 'storm' ? 'until the storm shut the mountain' : r.bonus.ended === 'all' ? 'every one on the hill' : 'back to the helicopter early'}</dd></div>` : ''}
    <div><dt>Moxie ran</dt><dd>${metresText(run.moxieDistance)}</dd></div>
  </dl>`;
}

export function runFacts(run: HeliRunStats): string {
  const t = run.tomas;
  const q = run.hunt;
  if (run.point) return pointFacts(run, run.point);
  if (q) {
    return `<dl class="stats">
    <div><dt>Squirrels treed</dt><dd><b>${q.treed}</b> of ${HUNT.goal}${q.moxieDone ? '' : ' · not enough'}</dd></div>
    <div><dt>By kind</dt><dd>${SQUIRREL_KINDS.map((k) => `${q[k]} ${esc(SQUIRRELS[k].name.toLowerCase().replace(' squirrel', ''))}`).join(' · ')}</dd></div>
    <div><dt>Rocks flagged</dt><dd><b>${q.flags}</b> of ${HUNT.flags}${q.leadDone ? '' : ' · not enough'}</dd></div>
    <div><dt>Time</dt><dd>${huntClock(q.seconds)} of ${huntClock(HUNT.seconds)}</dd></div>
    <div><dt>Done in the time</dt><dd>${q.done ? 'Yes' : 'No'}</dd></div>
    <div><dt>Moxie ran</dt><dd>${metresText(run.moxieDistance)}</dd></div>
    <div><dt>Vertical</dt><dd>${metresText(run.vertical)}</dd></div>
  </dl>`;
  }
  if (t) {
    return `<dl class="stats">
    <div><dt>Tomas’s line</dt><dd>${esc(t.line)}</dd></div>
    <div><dt>At the copter</dt><dd>${esc(t.gap < 0 ? `${(-t.gap).toFixed(1)} s ahead of him` : `${t.gap.toFixed(1)} s after him`)}</dd></div>
    <div><dt>Kept up</dt><dd>${t.keptUp ? 'Yes' : `No: within ${t.keepUp} s keeps up`}</dd></div>
    <div><dt>His jumps matched</dt><dd>${t.matched} of ${t.jumps}</dd></div>
    ${run.foot ? `<div data-foot-result><dt>Moxie at the pickup</dt><dd><b>${run.foot.treed}</b> treed in ${huntClock(run.foot.seconds)}</dd></div>` : ''}
    <div><dt>Vertical</dt><dd>${metresText(run.vertical)}</dd></div>
    <div><dt>Distance</dt><dd>${metresText(run.distance)}</dd></div>
    <div><dt>Time</dt><dd>${clockText(run.seconds)}</dd></div>
    <div><dt>Top speed</dt><dd>${kmh(run.topSpeed)} km/h</dd></div>
    <div><dt>Moxie ran</dt><dd>${metresText(run.moxieDistance)}</dd></div>
  </dl>`;
  }
  return `<dl class="stats">
    <div><dt>Route</dt><dd>${esc(run.name)}</dd></div>
    <div><dt>Vertical</dt><dd>${metresText(run.vertical)}</dd></div>
    <div><dt>Distance</dt><dd>${metresText(run.distance)}</dd></div>
    <div><dt>Time</dt><dd>${clockText(run.seconds)}</dd></div>
    <div><dt>Top speed</dt><dd>${kmh(run.topSpeed)} km/h</dd></div>
    <div><dt>Guests down</dt><dd>${run.guestsDown} of ${run.guestsStarted}</dd></div>
    <div><dt>Regroups</dt><dd>${run.regroups}${run.regroupsMissed ? ` (${run.regroupsMissed} missed)` : ''}</dd></div>
    <div><dt>Incidents</dt><dd>${run.incidents || 'None'}</dd></div>
    <div><dt>Moxie ran</dt><dd>${metresText(run.moxieDistance)}</dd></div>
  </dl>`;
}

/**
 * Whether the panel has to be read or pressed right now: on a touchscreen it is folded to its heading whenever it
 * does not, so the snow, the sled and the dog are what the screen shows.
 */
export function heliPanelNeeded(sim: HeliDropSim): boolean {
  const hd = sim.hd;
  if (hd.road?.scene || hd.cat?.scene) return false;
  if (hd.decision || hd.freeride.fatal) return true;
  if (hd.titan) {
    if (hd.titan.board || hd.titan.prompt) return true;
    if (hd.stage === 'descent' || hd.stage === 'cat-up' || hd.stage === 'flight-out' || hd.stage === 'return-flight' || hd.stage === 'drop') return false;
  }
  switch (hd.stage) {
    case 'descent':
    case 'road-out':
    case 'road-back':
    case 'cat-up':
    case 'cat-down':
      return false;
    case 'flight-out':
    case 'return-flight':
    case 'drop':
      return hd.routes.length > 0 && !hd.route && hd.heli.phase === 'hover';
    default:
      return true;
  }
}

/** The folded panel's one line: the count that matters in this part of the day. */
export function heliLine(app: App): string {
  const sim = app.heli;
  if (!sim) return '';
  const hd = sim.hd;
  const road = hd.road;
  if (road?.scene) return road.scene.title;
  if (hd.cat && (hd.cat.scene || hd.stage !== 'descent')) return catLine(sim);
  const titan = titanLine(sim);
  if (titan) return titan;
  // Something to read once is waiting in the panel: it says so, and does not open over the picture to say it.
  if (hd.explanation) return `Note: ${hd.explanation.title} · tap to read`;
  if (road && hd.stage !== 'descent') {
    const out = hd.stage === 'road-out';
    const done = Math.round(Math.min(1, Math.max(0, out ? road.s / road.of : 1 - road.s / road.of)) * 100);
    return `${done}% of the way ${out ? 'to the Wild Mountain' : 'home'} · jumps ${road.flights}`;
  }
  const p = hd.point;
  if (p && hd.stage === 'descent') {
    if (p.phase === 'bonus' && hd.hunt) return `${p.cars ? 'All three cars open' : 'All four out'} · squirrels treed ${hd.hunt.treed}`;
    const found = p.victims.filter((v) => v.status !== 'buried').length;
    const out = p.victims.filter((v) => v.status !== 'buried' && v.status !== 'found' && v.status !== 'digging').length;
    return p.cars ? `Cars found ${found} of ${p.victims.length} · dug out ${out}` : p.wells ? `Found ${found} of ${p.victims.length} · out of the snow ${out}` : `Found ${found} of ${p.victims.length} · ${hd.cat ? 'in the snowcat' : 'flown out'} ${p.saved}`;
  }
  if (hd.hunt?.gate && hd.stage === 'pickup') return hd.hunt.over ? `Moxie treed ${hd.hunt.treed} · back to the copter` : `Moxie’s job: treed ${hd.hunt.treed} of ${hd.hunt.goal ?? TOMAS_HUNT.goal} for the next ride`;
  if (hd.hunt && hd.stage === 'descent') return hd.hunt.over ? `Time! ${hd.hunt.treed} treed` : `Squirrels treed ${hd.hunt.treed} of ${hd.hunt.goal ?? HUNT.goal}`;
  if (hd.tomas && hd.stage === 'descent') return `Lap ${hd.tomas.lap} of ${TOMAS.laps} · jumps matched ${hd.tomas.matched.length}`;
  if (hd.stage === 'descent' && hd.route) {
    const route = WILD_ROUTES[hd.route];
    const stop = route.stops[hd.stopIndex] ?? null;
    return `${route.name} · next: ${stop ? stop.name : 'valley pickup'}`;
  }
  return hd.base;
}

export function heliPanel(app: App, open = true): string {
  const sim = app.heli;
  if (!sim) return '';
  const hd = sim.hd;
  // A scene has the screen to itself on a touchscreen: its words are in the bars.
  if (app.touch && (hd.road?.scene || hd.cat?.scene)) return '';
  if (app.touch && !open && hd.cat && hd.stage !== 'descent') return '';
  // On the road the bar over the picture has the clock, the road and the speed: folded, the panel would only repeat it.
  if (app.touch && !open && hd.road && hd.stage !== 'descent') return '';
  let body = '';
  const titan = titanBody(app, sim);
  if (titan !== null) body = titan;
  else if (hd.road) body = roadPanel(app, sim);
  else if (hd.cat && (hd.cat.scene || hd.stage === 'cat-up' || hd.stage === 'cat-down')) body = catPanel(app, sim);
  else switch (hd.stage) {
    case 'helipad':
      body = hd.point ? pointPad(app, sim) : hd.moxieDay ? moxiePad(app, sim) : checklist(app, sim);
      break;
    case 'flight-out':
    case 'return-flight':
    case 'drop':
      body = flightStep(app, sim) + (hd.point && hd.stage !== 'return-flight' ? pointAir(app, sim) : '') + flight(sim);
      if (hd.routes.length && !hd.route && hd.heli.phase === 'hover') body += routeBoard(sim);
      break;
    case 'route-plan':
      body = flightStep(app, sim) + routeBoard(sim);
      break;
    case 'descent':
      body = descent(app, sim);
      break;
    case 'pickup':
      if (hd.moxieDay) {
        const moxie = app.sim.state.control.owner === 'moxie';
        const early = hd.hunt && !hd.hunt.over ? `<p class="panel__note">Boarding now ends the run with ${hd.hunt.treed} treed and ${huntClock(hd.hunt.left)} unused.</p>` : '';
        body = `${hunt(app, sim)}${early}<div class="heli__row">${heli('board-pickup', moxie ? 'Run to the copter' : 'Board for the flight', { primary: !!hd.hunt?.over, reason: sim.checkBoardPickup() })}</div>`;
        break;
      }
      if (hd.hunt?.gate) {
        body = `${footHunt(app, sim)}<div class="heli__row">${heli('board-pickup', app.sim.state.control.owner === 'moxie' ? 'Run to the copter' : 'Board for the flight', { primary: !!hd.hunt.over, reason: sim.checkBoardPickup() })}</div>`;
        break;
      }
      body = `<p>${hd.tomasDay ? 'You and Tomas are at the copter.' : 'Everyone is at the valley pickup.'}</p><div class="heli__row">${heli('board-pickup', 'Board for the flight', { primary: true, reason: sim.checkBoardPickup() })}</div>`;
      break;
    case 'complete': {
      const c = hd.completion;
      body = c ? `<div class="heli__complete" role="status"><h2>${esc(c.title)}</h2>${runFacts(c.run)}</div>
        <div class="heli__row">${heli('continue', 'Continue', { primary: true, reason: sim.checkContinue() })}</div>` : '';
      break;
    }
    case 'bonus-offer':
      body = hd.moxieDay ? `<div class="heli__bonus" role="group" aria-label="One more run for Moxie"><h2>ONE MORE RUN, MOXIE?</h2>
        <p>Fuel ${Math.round(hd.heli.fuel)} min · ${hourText(hd.hour)} · ${esc(hd.skies.wild.label)}. Back up to the summit for another ${huntClock(HUNT.seconds)} in the timber, then home.</p>`
        : hd.tomasDay ? `<div class="heli__bonus" role="group" aria-label="One more lap with Tomas"><h2>ONE MORE LAP WITH TOMAS?</h2>
        <p>Fuel ${Math.round(hd.heli.fuel)} min · ${hourText(hd.hour)} · ${esc(hd.skies.wild.label)}. Lap ${hd.drops + 1} of ${TOMAS.laps}: he picks a different way down.</p>`
        : `<div class="heli__bonus" role="group" aria-label="One more heli drop"><h2>ONE MORE HELI DROP?</h2>
        <p>Fuel ${Math.round(hd.heli.fuel)} min · ${hourText(hd.hour)} · ${esc(hd.skies.wild.label)}. One more is the most the day allows.</p>`;
      body += `
        ${heli('bonus-yes', 'Yes: back to the summit', { primary: true, reason: sim.checkBonus() })}${heli('bonus-no', 'No: fly home')}</div>`;
      break;
    case 'results':
      body = '<p>Trip over. Results on the debrief.</p>';
      break;
  }
  const title = (hd.titan ? TITAN_HEAD[hd.stage] : hd.cat ? CAT_HEAD[hd.stage] : hd.road ? (hd.point?.cars ? NIGHT_HEAD : ROAD_HEAD)[hd.stage] : hd.point ? POINT_HEAD[hd.stage] : hd.moxieDay ? MOXIE_HEAD[hd.stage] : undefined) ?? STAGE_HEAD[hd.stage];
  // Under a finger the heading is the fold: a tap opens the panel and another puts it away.
  const fold = app.touch;
  const head = `<b aria-live="polite">${esc(title)}</b><span class="tracker__now">${esc(fold && !open ? heliLine(app) : hd.base)}</span>`;
  return `<section class="tracker heli${fold ? ` tracker--touch heli--fold${open ? ' is-open' : ''}` : ''}" aria-label="${hd.titan ? 'Titan Mountain' : hd.cat ? 'Snowcat Night' : hd.road ? (hd.point?.cars ? 'Night Avalanche' : 'Valley Road Run') : 'Heli-Drop'}" data-stage="${hd.stage}">
    <div class="tracker__row">${fold ? `<button type="button" class="tracker__head" data-act="tracker-toggle" aria-expanded="${open}">${head}<i class="heli__chev" aria-hidden="true"></i></button>` : `<div class="tracker__head">${head}</div>`}</div>
    ${fold && !open ? '' : `<div class="heli__body">${heliStatus(app)}${explanationCard(hd)}${body}
    ${app.controllerActive && !app.padHud ? '<p class="panel__note">D-pad ↑ to use this panel.</p>' : ''}</div>`}
  </section>`;
}

/** The trip results, on the debrief. Every figure is the simulation's own. */
export function heliDebrief(app: App): string {
  const hd = app.heli!.hd;
  const r = hd.results;
  const titan = !!hd.titan;
  const tomas = hd.tomasDay && !titan;
  const kept = hd.runs.filter((run) => run.tomas?.keptUp).length;
  const day = hd.moxieDay;
  const hunts = hd.runs.filter((run) => run.hunt);
  const treed = hunts.reduce((n, run) => n + (run.hunt?.treed ?? 0), 0);
  const huntsDone = hunts.filter((run) => run.hunt?.done).length;
  const road = !!hd.road;
  const cat = !!hd.cat;
  const rescue = hd.pointDay && !road;
  const saved = hd.runs.reduce((n, run) => n + (run.point?.saved ?? 0), 0);
  // A Tomas day is two friends' laps, not a guided trip: the day is laps kept up, with no guests and no leadership score.
  const trip = titan ? titanDebrief(app.heli!) : tomas ? `<section><h2>The day</h2><dl class="stats">
      <div><dt>Laps kept up</dt><dd>${kept} of ${hd.runs.length}</dd></div>
      <div><dt>His jumps matched</dt><dd>${hd.runs.reduce((n, run) => n + (run.tomas?.matched ?? 0), 0)} of ${hd.runs.reduce((n, run) => n + (run.tomas?.jumps ?? 0), 0)}</dd></div>
      ${hd.runs.some((run) => run.foot) ? `<div data-foot-day><dt>Squirrels Moxie treed at the pickup</dt><dd>${hd.runs.reduce((n, run) => n + (run.foot?.treed ?? 0), 0)}</dd></div>` : ''}
      <div><dt>Fuel left</dt><dd>${r?.fuelLeft ?? 0} min</dd></div>
      <div><dt>Back at</dt><dd>${hourText(r?.hour ?? hd.hour)}</dd></div>
      <div><dt>Laps</dt><dd>${hd.runs.length} of ${TOMAS.laps}${hd.bonus === 'unavailable' && hd.runs.length < TOMAS.laps ? ` · ${esc(hd.bonusReason ?? '')}` : ''}</dd></div>
    </dl></section>` : day ? `<section><h2>The day</h2><dl class="stats">
      <div><dt>Squirrels treed</dt><dd>${treed}</dd></div>
      <div><dt>Rocks flagged</dt><dd>${hunts.reduce((n, run) => n + (run.hunt?.flags ?? 0), 0)}</dd></div>
      <div><dt>Runs done in the time</dt><dd>${huntsDone} of ${hunts.length}</dd></div>
      <div><dt>Fuel left</dt><dd>${r?.fuelLeft ?? 0} min</dd></div>
      <div><dt>Back at</dt><dd>${hourText(r?.hour ?? hd.hour)}</dd></div>
      <div><dt>One more run</dt><dd>${esc(hd.bonus === 'unavailable' ? `Not offered: ${hd.bonusReason ?? ''}` : hd.bonus)}</dd></div>
    </dl></section>` : cat ? catDebrief(app.heli!) : rescue ? `<section><h2>The call-out</h2><dl class="stats">
      <div><dt>Flown out</dt><dd>${saved} of ${RIDERS.length}</dd></div>
      <div><dt>Lifts flown</dt><dd>${hd.point?.lift.flown ?? 0}</dd></div>
      ${hd.runs.some((run) => run.point?.bonus) ? `<div><dt>Bonus: squirrels treed</dt><dd>${hd.runs.reduce((n, run) => n + (run.point?.bonus?.treed ?? 0), 0)}</dd></div>` : ''}
      <div><dt>Fuel left</dt><dd>${r?.fuelLeft ?? 0} min</dd></div>
      <div><dt>Back at</dt><dd>${hourText(r?.hour ?? hd.hour)}</dd></div>
    </dl><p class="panel__note">The slide comes down somewhere else along the tree line every time this is played, and the four lie in different places under it.</p></section>` : '';
  return `<div class="overlay overlay--debrief" role="dialog" aria-modal="true" aria-labelledby="debrief-title"><div class="debrief debrief--heli">
    <header class="debrief__head"><div><p class="board__kicker">${titan ? 'TITAN MOUNTAIN' : cat ? 'THE SNOWCAT NIGHT' : road ? (hd.point?.cars ? 'THE NIGHT AVALANCHE' : 'THE VALLEY ROAD RUN') : tomas ? 'KEEP UP WITH TOMAS' : day ? 'MOXIE’S DAY OFF' : rescue ? 'MOXIE TAKES POINT' : 'HELI-DROP'} — ${titan ? 'Extreme day with Tomas' : road && hd.point?.cars ? 'The River Road' : 'The Wild Mountain'} · ${esc(app.seed)}</p><h1 id="debrief-title">${esc(r?.title ?? 'HELI-DROP — TRIP RESULTS')}</h1><p>${esc(r?.outcome ?? '')}</p></div>
      <div class="debrief__total"><b>${titan ? `${hd.titan!.results.filter((x) => x.done).length}/${hd.titan!.results.length}` : road ? `${hd.runs.reduce((n, run) => n + (run.point?.dugOut ?? 0), 0)}/${hd.point?.cars ? hd.point.victims.length : RIDERS.length}` : tomas ? `${kept}/${hd.runs.length}` : day ? treed : rescue ? `${saved}/${RIDERS.length}` : hd.runs.length}</b><span>${titan ? 'Runs with both missions' : road ? (hd.point?.cars ? 'Cars open before the snowcat' : 'Out before the snowcat') : tomas ? 'Laps kept up' : day ? 'Squirrels treed' : rescue ? (cat ? 'In the snowcat' : 'Flown out') : hd.runs.length === 1 ? 'Drop flown' : 'Drops flown'}</span></div></header>
    <div class="debrief__again">${button('restart', cat ? 'Drive again' : road ? 'Ride again' : 'Fly again', { primary: true, data: { seed: app.seed }, hint: road ? (hd.point?.cars ? 'The cars are somewhere else under the slide every time' : 'The four are in different trees every time') : rescue ? 'A new slide, somewhere else on the tree line' : 'Same seed, same day' })}${button('heli', 'Show explanations again', { data: { cmd: 'explain-reset' } })}</div>
    ${otherScenarios(app)}
    ${road ? roadDebrief(app.heli!) : trip}${titan || tomas || day || rescue || road ? '' : `<section><h2>The trip</h2><dl class="stats">
      <div><dt>Guests flown home</dt><dd>${r?.guestsHome ?? 0}</dd></div>
      <div><dt>Flown out to the aid team</dt><dd>${r?.evacuated.length ? r.evacuated.map(esc).join(', ') : 'Nobody'}</dd></div>
      <div><dt>Incidents</dt><dd>${r?.incidents ?? 0}</dd></div>
      <div><dt>Fuel left</dt><dd>${r?.fuelLeft ?? 0} min</dd></div>
      <div><dt>Back at</dt><dd>${hourText(r?.hour ?? hd.hour)}</dd></div>
      <div><dt>One more drop</dt><dd>${esc(hd.bonus === 'unavailable' ? `Not offered: ${hd.bonusReason ?? ''}` : hd.bonus)}</dd></div>
    </dl></section>`}
    ${road || titan ? '' : hd.runs.map((run) => `<section><h2>${rescue ? 'The rescue' : `${tomas ? 'Lap' : day ? 'Run' : 'Drop'} ${run.drop} · ${esc(run.name)}`}</h2>${runFacts(run)}${tomas || day || rescue ? '' : leadershipFacts(run)}</section>`).join('')}
    ${hd.freeride.fatal ? `<section><h2>Expedition ended</h2><p>${esc(hd.freeride.fatal.name)} fell from ${esc(hd.freeride.fatal.cliff)}, ${esc(hd.freeride.fatal.where)}. The expedition ended there: no further riding, no bonus drop and no score for the run.</p></section>` : ''}
    ${hd.incidents.length ? `<section><h2>Incidents</h2><ul>${hd.incidents.map((i) => `<li><b>${esc(i.name)}</b>: ${esc(i.cause)}. ${i.located ? `Located by ${i.located === 'moxie' ? 'Moxie' : 'the probe'}. ` : ''}${esc(i.outcome ?? 'Open')}</li>`).join('')}</ul></section>` : ''}
  </div></div>`;
}
