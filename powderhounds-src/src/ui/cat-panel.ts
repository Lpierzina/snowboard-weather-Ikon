// The Snowcat Night's own words on the screen: the bar over the picture while the machine is driven (the storm's
// clock, the cold, the pace, the blade and the road with its drifts), the panel's body for the two drives, and the
// night's figures on the debrief.

import type { App } from '../app/app';
import { CAT_ROAD_LINE } from '../sim/cat-road';
import { polylineLength, closestPointOnPolyline } from '../sim/geometry';
import type { HeliDropSim } from '../sim/heli-drop';
import { pointClock, stormWords, type PointState } from '../sim/point-rescue';
import { CAT_NIGHT, catNightResult, catWords, type CatNightState } from '../sim/snowcat-night';
import { kmh, metresText } from '../sim/units';
import { esc } from './morph';

export const CAT_HEAD: Record<string, string> = {
  'cat-up': 'Snowcat Night · up the East Road',
  descent: 'Snowcat Night · the East Col slide',
  'cat-down': 'Snowcat Night · the morning after',
  results: 'Snowcat Night · the valley road',
};

const ROAD = polylineLength(CAT_ROAD_LINE);

function bladeKey(app: App): string {
  return app.controllerActive ? 'A' : app.touch ? 'Blade' : 'X';
}

function actKey(app: App): string {
  return app.controllerActive ? 'X' : app.touch ? 'the action button' : 'E';
}

/** Over the picture while Tomas is out with the saw: the cuts, the saw's progress, and the storm still running. */
function sawHud(app: App, c: CatNightState, p: PointState): string {
  const saw = c.saw;
  if (!saw) return '';
  const w = c.windfalls[saw.windfall];
  const cut = w.done.filter(Boolean).length;
  const through = saw.at === null ? 0 : Math.min(1, saw.t / CAT_NIGHT.windfall.cut);
  const words = w.cleared ? `The way is open: back to the lit door, ${actKey(app)} to get in`
    : saw.at !== null ? 'Saw in the trunk: hold still' : `Walk to the next mark on the trunk, ${actKey(app)} to cut`;
  // Which way the door is from where he looks, and how far: the lit ring on the snow is the same place.
  const me = app.sim.state.player;
  const gap = Math.hypot(saw.door.x - me.pos.x, saw.door.y - me.pos.y);
  const turn = Math.atan2(saw.door.y - me.pos.y, saw.door.x - me.pos.x) - Math.atan2(me.facing.y, me.facing.x);
  // The map's y runs down it, so a positive turn is to his right.
  const rel = Math.atan2(Math.sin(turn), Math.cos(turn));
  const arrow = Math.abs(rel) < Math.PI / 8 ? '↑' : Math.abs(rel) > (Math.PI * 7) / 8 ? '↓' : rel > 0 ? (rel < Math.PI / 2 ? '↗' : '↘') : rel > -Math.PI / 2 ? '↖' : '↙';
  const atDoor = gap <= CAT_NIGHT.windfall.door;
  const door = atDoor ? `<b>At the door</b> · ${esc(actKey(app))} to get in` : `Door <b aria-hidden="true">${arrow}</b> ${esc(metresText(gap))}`;
  return `<div class="roadhud cathud" role="status" aria-label="Tomas with the chainsaw" data-cat-hud data-cat-saw data-cat-leg="${c.leg}">
    <div class="roadhud__row"><b class="roadhud__clock${c.leg === 'up' && p.left <= 120 ? ' is-late' : ''}">${esc(c.leg === 'up' ? pointClock(p.left) : pointClock(c.down))}</b><span>${c.leg === 'up' ? `until the storm shuts the mountain · ${c.cold}°C` : 'on the way home'}</span><span class="roadhud__speed">TOMAS<small> (you)</small></span><span class="roadhud__door${atDoor ? ' is-here' : ''}" data-cat-door="${Math.round(gap)}">${door}</span></div>
    <div class="roadhud__gauge" aria-hidden="true"><i class="roadhud__needle" data-cat-saw-cut="${through.toFixed(2)}" style="width:${(through * 100).toFixed(1)}%"></i></div>
    <p class="roadhud__note" data-cat-cuts="${cut}"><b>CHAINSAW</b> · cuts <b>${cut}</b> of ${w.cuts.length} · ${esc(words)} · Moxie stays in the snowcat with the Lead</p>
  </div>`;
}

/** How far along its way the machine is, 0..1. */
function progress(c: CatNightState, at: { x: number; y: number }): number {
  const total = polylineLength(c.road) || 1;
  return Math.max(0, Math.min(1, closestPointOnPolyline(at, c.road).along / total));
}

/** Over the picture while the snowcat is driven. Nothing while a scene plays. */
export function catHud(app: App): string {
  const hd = app.heli?.hd;
  const c = hd?.cat;
  const s = app.sim.state;
  if (!hd || !c || c.scene || (hd.stage !== 'cat-up' && hd.stage !== 'cat-down') || s.phase === 'debrief') return '';
  const p = hd.point as PointState;
  if (c.saw) return sawHud(app, c, p);
  const m = s.cat.motion ?? null;
  const up = c.leg === 'up';
  const speed = Math.abs(m?.speed ?? 0);
  const pace = Math.max(0, Math.min(1, speed / CAT_NIGHT.hill.top));
  const k = progress(c, s.cat.pos);
  const length = up ? ROAD + 150 : polylineLength(c.road) || 1;
  const ticks = [
    ...(up ? c.drifts.filter((d) => !d.cut).map((d) => `<i class="roadhud__creek" style="left:${((d.s / length) * 100).toFixed(1)}%"></i>`) : []),
    ...c.windfalls.filter((w) => w.leg === c.leg && !w.cleared && !w.round).map((w) => `<i class="roadhud__creek cathud__tree" data-cat-windfall style="left:${((w.s / length) * 100).toFixed(1)}%"></i>`),
  ].join('');
  const words = catWords(c, m);
  const bad = c.running || (c.inDrift !== null && !c.blade) || c.slide > 0.05 || c.slip > 0.15;
  const grade = m ? Math.round(Math.abs(m.grade) * 100) : 0;
  return `<div class="roadhud cathud" role="status" aria-label="Snowcat" data-cat-hud data-cat-leg="${c.leg}">
    <div class="roadhud__row"><b class="roadhud__clock${up && p.left <= 120 ? ' is-late' : ''}">${esc(up ? pointClock(p.left) : pointClock(c.down))}</b><span>${up ? `until the storm shuts the mountain · ${c.cold}°C` : 'on the way home · clear and cold'}</span><span class="roadhud__speed" data-cat-speed="${speed.toFixed(0)}">${kmh(speed)}<small> km/h</small></span></div>
    <div class="roadhud__gauge" data-road-gauge data-surge="steady" data-over="${c.running ? 'on' : 'off'}" aria-hidden="true"><i class="roadhud__needle" style="width:${(pace * 100).toFixed(1)}%"></i><i class="roadhud__mark" style="left:${((CAT_NIGHT.hill.runaway / CAT_NIGHT.hill.top) * 100).toFixed(1)}%"></i></div>
    <div class="roadhud__bar"><span class="roadhud__ends">${up ? 'Valley' : 'High camp'}</span><div class="roadhud__track">${ticks}<i class="roadhud__fill" style="width:${(k * 100).toFixed(1)}%"></i><i class="roadhud__sled" style="left:${(k * 100).toFixed(1)}%"></i></div><span class="roadhud__ends">${up ? 'The slide' : 'Valley'}</span></div>
    <p class="roadhud__note${bad ? ' roadhud__note--bad' : ''}" data-cat-blade="${c.blade ? 'down' : 'up'}" data-cat-drift="${c.inDrift === null ? 'none' : 'in'}" data-cat-running="${c.running ? 'on' : 'off'}" data-cat-turbo="${c.turbo > 0 ? 'on' : 'off'}" data-cat-slip="${c.slip > 0.15 ? 'on' : 'off'}"><b>${c.blade ? 'BLADE DOWN' : 'BLADE UP'}</b>${c.turbo > 0 ? ' · <b class="cathud__turbo">TURBO</b>' : ''} · ${esc(words)} · ${m && m.grade > 0.02 ? 'down' : 'up'} ${grade}% · ${esc(bladeKey(app))}: blade${up ? ` · drifts cut <b>${c.driftsCut}</b> of ${c.drifts.length}` : ''}</p>
  </div>`;
}

/** The panel's body for the two drives. */
export function catPanel(app: App, sim: HeliDropSim): string {
  const hd = sim.hd;
  const c = hd.cat as CatNightState;
  const p = hd.point as PointState;
  if (c.scene) return `<p class="heli__step" data-heli-step>${esc(c.scene.title)}</p><p class="panel__note">${esc(c.scene.lines.join(' '))}</p>`;
  const key = bladeKey(app);
  const sticks = app.controllerActive ? 'Left stick steers, RT is the throttle, LT the brake and reverse.' : app.touch ? 'The stick steers and drives; hold Brake to stop and to back up.' : 'W drives, A and D steer, S is the brake and reverse.';
  if (c.saw) {
    return `<p class="heli__step" data-heli-step>You are Tomas, out in the storm with the chainsaw.</p>
      <p class="panel__note">${app.controllerActive ? 'The left stick walks.' : app.touch ? 'The stick walks.' : 'W, A, S and D walk.'} Stand at each mark on the trunk and press <b>${esc(actKey(app))}</b>: the saw goes through while you stand still. Moxie stays in the snowcat with the Lead. When the rounds are off the way, <b>${esc(actKey(app))}</b> at the door gets you back in.</p>`;
  }
  const seat = app.controllerActive ? 'A click of the right stick swaps the driver’s seat for the view from outside.' : app.touch ? 'Camera swaps the driver’s seat for the view from outside.' : 'C swaps the driver’s seat for the view from outside.';
  if (c.leg === 'up') {
    return `<p class="heli__step" data-heli-step>Drive the East Road up the far right of the mountain to the slide.</p>
      <p class="heli__gap"><b data-point-clock>${esc(pointClock(p.left))}</b> · ${esc(stormWords(p.storm))} · ${c.cold}°C</p>
      <p>Road groomed <b data-cat-groomed>${Math.round((c.groomed / ROAD) * 100)}%</b> · drifts cut <b data-cat-cut>${c.driftsCut}</b> of ${c.drifts.length}</p>
      <p class="panel__note">${esc(sticks)} ${esc(seat)} <b>${esc(key)}</b> drops and lifts the blade. Down, it grooms the road and cuts the drifts the wind has laid across it, and the machine is slower. Up, it is quick, and wallows in the first drift. The turbo comes in for two seconds each time it pulls away from a stand and each time it drives into a drift. The belts turn it on the spot. A tree down across the road: stop short of it and <b>${esc(actKey(app))}</b> sends Tomas out with the saw.</p>`;
  }
  return `<p class="heli__step" data-heli-step>Drive home: up to the East Col, along under the summit, and down the Glacier Bowl to the valley road.</p>
    <p>Aboard <b data-cat-aboard>${c.aboard.length}</b> of the lift crew · on the way <b>${esc(pointClock(c.down))}</b></p>
    <p class="panel__note">${esc(sticks)} On the steep the machine’s weight takes it and it runs away. <b>${esc(key)}</b> drops the blade: the blade holds it. Lift it again on the easy ground to make time. Across a steep slope the belts slip downhill; the blade dug in holds most of it. The night’s wind has stripped the ridge to bare rock across the track: no saw cuts that. Drive round its end, on the sidehill over the couloir, blade down and nose uphill.</p>`;
}

export function catStatus(sim: HeliDropSim): string {
  const hd = sim.hd;
  const c = hd.cat as CatNightState;
  const bits = [c.leg === 'up' ? 'Wild Mountain · the East Road' : c.leg === 'rescue' ? 'Wild Mountain · the East Col slide' : 'Wild Mountain', 'Helicopter grounded',
    c.morning > 0 ? 'Clear and very cold' : `${stormWords((hd.point as PointState).storm)} · ${c.cold}°C`, `Snowcat: ${c.aboard.length} of the lift crew aboard`];
  return `<p class="heli__status" data-heli-status>${bits.map(esc).join(' · ')}</p>`;
}

/** One line when the panel is folded. */
export function catLine(sim: HeliDropSim): string {
  const c = sim.hd.cat as CatNightState;
  if (c.scene) return c.scene.title;
  return c.leg === 'up' ? `Blade ${c.blade ? 'down' : 'up'} · drifts cut ${c.driftsCut} of ${c.drifts.length}` : `Blade ${c.blade ? 'down' : 'up'} · ${c.aboard.length} aboard`;
}

/** The two drives' figures, on the debrief. */
export function catDebrief(sim: HeliDropSim): string {
  const c = sim.hd.cat as CatNightState;
  const r = c.result ?? catNightResult(c);
  return `<section><h2>The snowcat</h2><dl class="stats" data-cat-result>
      <div><dt>Up the East Road</dt><dd>${r.up === null ? 'Stopped by the storm' : pointClock(r.up)}</dd></div>
      <div><dt>Road groomed</dt><dd>${Math.round(r.groomed * 100)}%</dd></div>
      <div><dt>Drifts cut</dt><dd>${r.driftsCut} of ${r.drifts}${r.wallowed ? ` · wallowed in ${r.wallowed}` : ''}</dd></div>
      <div><dt>Down the Glacier Bowl</dt><dd>${r.down === null ? '—' : pointClock(r.down)}</dd></div>
      <div><dt>Runaways on the steep</dt><dd>${r.runaways}</dd></div>
      <div><dt>Fastest</dt><dd>${kmh(r.topSpeed)} km/h</dd></div>
      <div><dt>Fallen trees</dt><dd data-cat-windfalls>${r.windfallsCut} cut out</dd></div>
      ${r.windfallsRound ? '<div><dt>The rock band</dt><dd data-cat-rocks>Driven round by the couloir</dd></div>' : ''}
      ${r.cliffsRound ? `<div><dt>Cliff bands</dt><dd data-cat-cliffs>${r.cliffsRound} gone round through the trees</dd></div>` : ''}
      <div><dt>Close calls</dt><dd data-cat-brinks>${r.brinks ? `${r.brinks} against the edge on the sidehill` : 'None'}</dd></div>
    </dl><p class="panel__note">The slide stops in one of two places under the East Col, the four lie in different places under it every time, and the drifts and the blowdown move.</p></section>`;
}

/** Where the snowcat's navigation card is on other days: what the road is doing next. Nothing on a phone, where the bar over the road says it. */
export function catNav(app: App, narrow: boolean): string {
  const c = app.heli?.hd.cat;
  if (!c || narrow || c.scene || app.sim.state.player.mode !== 'snowcat') return '';
  const left = c.drifts.filter((d) => !d.cut).length;
  const words = c.leg === 'up'
    ? `The cut through the timber, up the far right. ${left ? `${left} drift${left === 1 ? '' : 's'} still across it.` : 'No drift left across it.'}`
    : 'Up to the East Col, along the ridge under the summit, and down the Glacier Bowl. Blade down on the steeps.';
  return `<section class="navcard navcard--side" data-key="navcard" data-cat-nav aria-label="${esc(`Snowcat. ${words}`)}"><b class="navcard__title">${c.leg === 'up' ? 'The East Road' : 'The way down'}</b><p class="navcard__none">${esc(words)}</p></section>`;
}
