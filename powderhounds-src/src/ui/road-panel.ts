// The Valley Road Run in the panel and over the picture: the drive's clock, how far along the road the sled is and
// how fast, the tree-well rescue with both things on Moxie's nose, the scenes between them, and the day's figures.

import { SNOWMOBILE_MODE } from '../sim/snowmobile';
import type { App } from '../app/app';
import type { HeliDropSim } from '../sim/heli-drop';
import { pointClock, senseWords, stormWords, type PointState, type Victim } from '../sim/point-rescue';
import { ROAD_RUN, type RoadState } from '../sim/road-run';
import { scentWords, treedCount } from '../sim/squirrels';
import { CREEK_CROSSINGS } from '../sim/valley-road';
import { CAR_SOUNDS, darkAt, namesOf, peopleIn, peopleOut } from '../sim/night-road';
import { RIVER_CUTS } from '../sim/river-road';
import { sledKmh } from '../sim/units';
import { esc } from './morph';

export const ROAD_HEAD: Record<string, string> = {
  'road-out': 'Valley Road Run · to the Wild Mountain',
  descent: 'Valley Road Run · the tree wells',
  'road-back': 'Valley Road Run · home',
  results: 'Road run over',
};

export const NIGHT_HEAD: Record<string, string> = {
  'road-out': 'Night Avalanche · up the River Road',
  descent: 'Night Avalanche · three cars under the slide',
  'road-back': 'Night Avalanche · home',
  results: 'The night is over',
};

/** Is this road run the one after dark? */
const night = (sim: HeliDropSim): boolean => !!sim.hd.point?.cars;

function victimLine(v: Victim): string {
  return v.status === 'buried' ? 'Not found' : v.status === 'found' ? 'Marked: dig here' : v.status === 'digging' ? `Digging: ${Math.round(v.dig * 100)}%`
    : v.status === 'staged' ? 'Out, wrapped up' : v.status === 'saved' ? 'In the snowcat' : v.status === 'lost' ? 'Not found' : 'Out';
}

/** The creek crossings still ahead of the sled, going the way it is going. */
function creeksAhead(road: RoadState, cars = false): number {
  if (cars) return 0;
  return CREEK_CROSSINGS.filter((s) => (road.leg === 'back' ? s < road.s : s > road.s)).length;
}

function drive(app: App, sim: HeliDropSim): string {
  const hd = sim.hd;
  const road = hd.road as RoadState;
  const p = hd.point as PointState;
  const out = road.leg === 'out';
  const done = out ? road.s / road.of : 1 - road.s / road.of;
  const pad = app.controllerActive;
  const how = pad ? 'RT throttle · LT brake · left stick steers' : app.touch ? 'Hold Gas to go · Brake to slow · the stick steers left and right' : 'W throttle · S brake · A / D steer';
  const creeks = creeksAhead(road, !!p.cars);
  const dark = p.cars ? darkAt(p.seconds) : 0;
  const cuts = RIVER_CUTS.filter((c) => (out ? c.from > road.s : c.to < road.s));
  return `<div class="heli__keepup road" role="status" data-road-leg="${road.leg}" data-road-s="${Math.round(road.s)}">
    <p class="heli__gap"><b data-road-clock${out && p.left <= 480 ? ' class="heli__late"' : ''}>${esc(out ? `${pointClock(p.left)} until the snowcat` : `On the road ${pointClock(road.back)}`)}</b> · ${esc(stormWords(p.storm))}</p>
    <p><b data-road-progress>${Math.round(done * 100)}%</b> of the way ${out ? (p.cars ? 'to the slide' : 'to the Wild Mountain') : 'home'} · <b data-road-speed>${sledKmh(road.speed)}</b> km/h${road.airborne ? ' · <span class="chip chip--open">Airborne</span>' : ''}</p>
    <p class="panel__note">${creeks ? `${creeks} creek ${creeks === 1 ? 'crossing' : 'crossings'} ahead: the orange line is the take-off. ` : ''}Jumps <b>${road.flights}</b> · spills <b data-road-resets>${road.resets}</b></p>
    ${p.cars ? `<p class="panel__note" data-night="${dark.toFixed(2)}"><b>${dark < 0.25 ? 'Dusk' : dark < 0.85 ? 'Nearly dark' : 'Night'}</b> · headlight on. ${cuts.length ? `Short ${cuts.length === 1 ? 'cut' : 'cuts'} ahead: ${esc(cuts.map((c) => c.name.toLowerCase()).join(', then '))}.` : 'No short cuts left ahead.'}</p>
    <p class="panel__note">${esc(how)}. The mountain is on one side and the drop to the river on the other: nothing stops a sled going over the edge, and the orange posts are the last of the road. The old trestle cuts the first hairpin, narrow, with planks missing; the spur tunnel cuts the second. Moxie rides on the back: a hard crash throws her off, and after three she wants a squirrel break before she will get back on.</p>` : `<p class="panel__note">${esc(how)}. The road is wide and packed: the banks of snow along its sides are the big jumps, and a tight track through the timber cuts across the inside of each hairpin, with a jump across the way in that puts you up onto it. Moxie rides on the back: a hard crash throws her off, and after three she will not ride until you have treed three squirrels as her. Squirrels live along the road and bolt from the sled. Off the packed snow it is deep, and a tree at this speed costs you the time it takes to stand the sled back up.</p>`}
  </div>`;
}

function wells(app: App, sim: HeliDropSim): string {
  const hd = sim.hd;
  const road = hd.road as RoadState;
  const p = hd.point as PointState;
  const s = app.sim.state;
  const moxie = s.control.owner === 'moxie';
  const pad = app.controllerActive;
  const rows = p.victims.map((v) => {
    const chip = v.status === 'staged' || v.status === 'saved' ? 'open' : v.status === 'buried' ? 'unknown' : 'warn';
    return `<li class="heli__victim" data-victim="${v.id}" data-status="${v.status}"><b>${esc(v.name)}</b> <span>${esc(v.car ? `${v.car.people.length} inside · ${CAR_SOUNDS[v.signal].has}${v.tell === 'lights' ? ' · hazard lights on' : ''}` : v.signal === 'radio' ? 'radio and whistle' : 'whistle')}</span> <span class="chip chip--${chip}">${esc(victimLine(v))}</span></li>`;
  }).join('');
  const found = p.victims.filter((v) => v.foundAt !== null).length;
  const out = p.victims.filter((v) => v.outAt !== null).length;
  const head = road.cat ? 'The snowcat is in' : p.phase === 'bonus' ? `${p.cars ? 'All three cars are open' : 'All four are out'} · ${pointClock(p.left)} until the snowcat` : `${pointClock(p.left)} until the snowcat`;
  const h = hd.hunt;
  let who: string;
  if (p.phase === 'bonus' && h) {
    const count = treedCount(h.squirrels);
    who = `<p data-point-bonus="on"><span class="chip chip--open">Bonus</span> Squirrels treed <b data-bonus-treed>${count.all}</b></p>
      ${moxie ? `<p class="heli__scent" data-scent="${h.scent.strength.toFixed(2)}"><b>Nose:</b> ${esc(h.scent.strength > 0 ? scentWords(h.scent, s.moxie.facing) : 'Nothing on the air. Into the trees.')}</p>
      <p class="panel__note">${p.cars ? 'Everyone is' : 'The four are'} out and warm, and the squirrels are hers until the snowcat pulls in. Stay on one and it trees.</p>`
        : `<p class="panel__note"><b>Moxie:</b> ${esc(s.moxie.cue || 'At heel')}. Walk into the timber and she chases what she sees near you.</p>`}`;
  } else if (moxie) {
    const on = sim.noseSubject();
    const nose = p.phase !== 'rescue' ? 'Wait for the snowcat' : s.control.moxie.interaction || senseWords(p.sense, s.moxie.facing, p.cars ? CAR_SOUNDS : undefined);
    who = `<p class="heli__scent" data-nose-on="${on ?? 'none'}" data-scent="${p.sense.scent.toFixed(2)}"><b>Nose &amp; ears:</b> ${esc(nose)}</p>
      ${p.cars ? `<p class="panel__note">Three cars under the slide, all below the road and above the river. Her nose has the people in them and the squirrels both: the ring round her is <span class="heli__key"></span> <b>orange for people</b> and <span class="heli__key heli__key--squirrel"></span> <b>green for a squirrel</b>. One car’s hazard lights still blink up through the snow; one sounds its horn; in one they are shouting. Head up hears further, nose down smells further. Dig where she is right over one: ${pad ? 'X' : 'Investigate'}. Keep out of the river.</p>` : `<p class="panel__note">Her nose has people and squirrels both, and reports whichever is stronger. The ring round her is <span class="heli__key"></span> <b>orange for a person</b> and <span class="heli__key heli__key--squirrel"></span> <b>green for a squirrel</b>: on green, turn away and cast on. Two of the four left something showing above the snow (ski tails, a board, a hand): get within sight of it and they are marked. ${esc(pad ? 'Hold RT' : 'Hold the nose key (Focus)')} to put her nose down and smell further; head up, her ears carry further and a whistle or a shout gives a bearing. Whoever is out of the snow points to where they last saw a friend riding: the <b>teal ring</b> on the snow and on her map has that friend somewhere in it. Right over someone, ${esc(pad ? 'press X' : 'press Investigate')} to dig and mark them. A squirrel treed now is time thrown away.</p>`}`;
  } else {
    who = `<p class="panel__note"><b>Moxie:</b> ${esc(s.moxie.cue || 'Working the timber')}</p>
      ${p.cars ? `<p class="panel__note">Three cars went off the road with the slide, down the grade toward the river. On foot you mark the one whose hazard lights are blinking by getting within sight of it; the others only she can find, and whoever is out of a car points to where they saw the next one go down: the teal ring. Stand still at a place she has marked and you dig. It is a long dig down to a car door, and quicker with her.</p>` : `<p class="panel__note">Tree wells, not a slide: two of the four left ski tails, a board or a hand showing above the snow, and on foot you mark those by getting within sight of them. The other two only she can find, and whoever is out points to where they last saw a friend riding: the teal ring. Stand still at a place she has marked to dig. Nobody is towed anywhere: whoever is out waits, wrapped up, for the snowcat.</p>`}`;
  }
  return `<div class="heli__keepup heli__point road" role="status" data-point-phase="${p.phase}" data-road-leg="${road.leg}">
    <p class="heli__gap"><b data-point-clock${p.left <= 120 && p.phase === 'rescue' ? ' class="heli__late"' : ''}>${esc(head)}</b> · ${esc(stormWords(p.storm))}</p>
    <p>${p.cars ? 'Cars found' : 'Found'} <b data-point-found>${found}</b> of ${p.victims.length} · ${p.cars ? 'dug out' : 'out of the snow'} <b data-point-out>${out}</b> of ${p.victims.length}${p.cars ? ` · people out <b data-people-out>${peopleOut(p.victims)}</b> of ${peopleIn(p.victims)}` : ''}${road.distracted ? ` · squirrels chased <b data-road-distracted>${road.distracted}</b>` : ''}</p>
    <ol class="heli__victims">${rows}</ol>
    ${who}
  </div>`;
}

/** The body of the panel on a road run, whatever stage it is at. */
export function roadPanel(app: App, sim: HeliDropSim): string {
  const hd = sim.hd;
  const road = hd.road as RoadState;
  if (road.scene) return `<p class="heli__step" data-heli-step>${esc(road.scene.title)}</p><p class="panel__note">${esc(road.scene.lines.join(' '))}</p>`;
  if (hd.stage === 'road-out' || hd.stage === 'road-back') return drive(app, sim);
  if (hd.stage === 'descent') return wells(app, sim);
  return '<p>Road run over. Results on the debrief.</p>';
}

/** One line for the top of the panel. */
export function roadStatus(sim: HeliDropSim): string {
  const hd = sim.hd;
  const road = hd.road as RoadState;
  const where = hd.region === 'river' ? (hd.stage === 'descent' ? 'The slide · River Road' : 'The River Road') : hd.region === 'valley' ? 'The valley road' : 'Wild Mountain · Valley Pickup';
  const bits = [where, 'Helicopter grounded', road.leg === 'back' || road.leg === 'done' ? (night(sim) ? 'Snowcat: bringing them home' : 'Snowcat: bringing the four home') : road.cat ? (night(sim) ? 'Snowcat: at the slide' : 'Snowcat: at the landing site') : `Snowcat: ${pointClock((hd.point as PointState).left)} out`];
  return `<p class="heli__status" data-heli-status>${bits.map(esc).join(' · ')}</p>`;
}

/**
 * Over the picture while the sled is on the road: the clock, the road as a bar with the creek crossings ticked on
 * it, and the speed. Nothing while a scene plays.
 */
export function roadHud(app: App): string {
  const hd = app.heli?.hd;
  const road = hd?.road;
  if (!hd || !road || road.scene || (hd.stage !== 'road-out' && hd.stage !== 'road-back') || app.sim.state.phase === 'debrief') return '';
  const p = hd.point as PointState;
  const out = road.leg === 'out';
  const k = Math.max(0, Math.min(1, out ? road.s / road.of : 1 - road.s / road.of));
  // The gauge: how much of the sled's top speed it has, and a bright head on it that grows with how hard it is pulling.
  // The last sixth of it is the overboost, past the heavy mark: only a throttle held wide open gets the needle there.
  const reach = 1 + (SNOWMOBILE_MODE.sport.overboost?.gain ?? 0);
  const pace = Math.max(0, Math.min(1, road.speed / (SNOWMOBILE_MODE.sport.topSpeed * reach)));
  const over = road.over > 0.05;
  const push = Math.max(0, Math.min(1, road.accel / 110));
  const surge = road.accel > 25 ? 'up' : road.accel < -40 ? 'down' : 'steady';
  const far = p.cars ? 'The slide' : 'Wild Mtn';
  const ticks = (p.cars ? RIVER_CUTS.flatMap((c) => [c.from, c.to]) : CREEK_CROSSINGS).map((s) => `<i class="roadhud__creek" style="left:${((out ? s / road.of : 1 - s / road.of) * 100).toFixed(1)}%"></i>`).join('');
  return `<div class="roadhud" role="status" aria-label="${p.cars ? 'River Road' : 'Valley road'}" data-road-hud>
    <div class="roadhud__row"><b class="roadhud__clock${out && p.left <= 60 ? ' is-late' : ''}">${esc(out ? pointClock(p.left) : pointClock(road.back))}</b><span>${out ? 'until the snowcat' : 'on the road home'}</span><span class="roadhud__falls" data-moxie-falls="${road.falls}" aria-label="Moxie thrown off ${road.falls} of ${ROAD_RUN.toss.falls} times">${Array.from({ length: ROAD_RUN.toss.falls }, (_, i) => `<i class="${i < road.falls ? 'is-gone' : ''}"></i>`).join('')}</span><b class="roadhud__speed">${sledKmh(road.speed)}<small> km/h</small></b></div>
    <div class="roadhud__gauge" data-road-gauge data-surge="${surge}" data-over="${over ? 'on' : 'off'}" aria-hidden="true"><i class="roadhud__needle" style="width:${(pace * 100).toFixed(1)}%"></i><i class="roadhud__push" style="left:${(pace * 100).toFixed(1)}%;width:${(push * 22).toFixed(1)}%"></i><i class="roadhud__mark" style="left:${(33.3 / reach).toFixed(1)}%"></i><i class="roadhud__mark" style="left:${(66.6 / reach).toFixed(1)}%"></i><i class="roadhud__mark roadhud__mark--top" style="left:${(100 / reach).toFixed(1)}%"></i>${over ? '<b class="roadhud__boost" data-road-boost>BOOST</b>' : ''}</div>
    <div class="roadhud__bar"><span class="roadhud__ends">${out ? 'Resort' : far}</span><div class="roadhud__track">${ticks}<i class="roadhud__fill" style="width:${(k * 100).toFixed(1)}%"></i><i class="roadhud__sled" style="left:${(k * 100).toFixed(1)}%"></i></div><span class="roadhud__ends">${out ? far : 'Resort'}</span></div>
    ${road.chase ? `<p class="roadhud__note roadhud__note--bad" data-moxie-chase="${road.chase.treed}">Moxie will not ride: squirrels treed <b>${road.chase.treed}</b> of ${road.chase.need} · ${pointClock(road.chase.t)} lost</p>` : road.thrown ? `<p class="roadhud__note roadhud__note--bad" data-moxie-off>Moxie was thrown off! Waiting for her… (${road.falls} of ${ROAD_RUN.toss.falls})</p>` : road.down > 0.3 ? '<p class="roadhud__note">Standing the sled back up…</p>' : road.airborne ? '<p class="roadhud__note">Airborne!</p>' : ''}
  </div>`;
}

/** A scene: bars top and bottom, its title and lines, and how to get on with it. */
export function roadScene(app: App): string {
  const scene = app.heli?.hd.road?.scene ?? app.heli?.hd.cat?.scene;
  if (!scene || app.sim.state.phase === 'debrief') return '';
  const skip = app.controllerActive ? 'A to skip' : app.touch ? 'Skip' : 'Enter to skip';
  const n = Math.min(scene.lines.length, 1 + Math.floor((scene.t / scene.of) * scene.lines.length));
  return `<div class="scene" role="status" data-scene="${scene.id}">
    <div class="scene__bar scene__bar--top"><b>${esc(scene.title)}</b></div>
    <div class="scene__bar scene__bar--bottom"><p>${scene.lines.slice(0, n).map(esc).join('<br>')}</p>
      <button type="button" class="scene__skip" data-act="heli" data-cmd="skip-scene">${esc(skip)}</button></div>
  </div>`;
}

/** The day's figures, on the debrief. */
export function roadDebrief(sim: HeliDropSim): string {
  const hd = sim.hd;
  const road = hd.road as RoadState;
  const r = hd.runs[hd.runs.length - 1]?.point ?? null;
  const dug = r ? r.victims.filter((v) => v.outAt !== null).length : 0;
  const marked = r ? r.victims.filter((v) => v.status === 'saved' && v.outAt === null).length : 0;
  const cars = hd.point?.cars ? hd.point.victims : null;
  return `<section><h2>${cars ? 'The night run' : 'The road run'}</h2><dl class="stats">
      <div><dt>Road out</dt><dd>${pointClock(road.out)}</dd></div>
      <div><dt>Road home</dt><dd>${pointClock(road.back)}</dd></div>
      <div><dt>Top speed</dt><dd>${sledKmh(road.topSpeed)} km/h</dd></div>
      <div><dt>Jumps</dt><dd>${road.flights}</dd></div>
      <div><dt>Spills</dt><dd>${road.resets}</dd></div>
      <div data-moxie-falls-result><dt>Moxie thrown off</dt><dd>${road.tossed}${road.breaks ? ` · ${road.breaks} squirrel ${road.breaks === 1 ? 'break' : 'breaks'} before she would ride again` : ''}</dd></div>
      <div><dt>${cars ? 'Cars dug out before the snowcat' : 'Out of the snow before the snowcat'}</dt><dd><b>${dug}</b> of ${r?.of ?? 4}${marked ? ` · ${marked} more marked for its crew` : ''}</dd></div>
      ${cars ? `<div data-people-result><dt>People out of the snow</dt><dd><b>${peopleOut(cars)}</b> of ${peopleIn(cars)}${cars.filter((v) => v.outAt !== null).map((v) => ` · ${esc(namesOf(v.car?.people ?? []))}`).join('')}</dd></div>` : ''}
      <div><dt>Squirrels chased while people were under</dt><dd>${road.distracted}</dd></div>
      ${r?.bonus ? `<div data-point-bonus-result><dt>Bonus: squirrels treed</dt><dd><b>${r.bonus.treed}</b> in ${pointClock(r.bonus.seconds)}</dd></div>` : ''}
    </dl><p class="panel__note">${cars ? 'The cars lie somewhere else under the slide, with different people in them, every time this is played.' : 'The four go into different trees every time this is played.'} The snowcat is always ${Math.round(ROAD_RUN.seconds / 60)} minutes behind you.</p></section>`;
}
