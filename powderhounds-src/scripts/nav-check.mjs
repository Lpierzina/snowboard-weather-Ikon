// The posted trail signs and the snowcat driver's navigation, in a browser.
//
// The signs stand in the field view and on the follow camera's mountain; a closed trail shows CLOSED on its board.
// With the player at the snowcat's controls the navigation card, the minimap and the Operations Map show the road
// ahead, the next junction, the destination, the heading and what is shut, and "Signs only" takes the marked road
// away again. On foot none of the navigation is there and the minimap is the whole mountain, as before.
//
// The snowcat is driven from its own cameras, the driver's seat first, wherever WebGL 2 runs at all: there W is the
// throttle and A and D steer. The boards are looked at from the seat and from the camera outside while it is being
// driven past them, and the Operations Map is watched following the machine up the marked road.
//
// Needs the Vite dev server (--url): the snowcat is put under the player through the dev-only fixture, so the check
// is about the signs and the maps and not about how the mission hands over the keys.
// node scripts/nav-check.mjs --url http://127.0.0.1:5173/powderhounds/ [--captures DIR]
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { CHROME, arg } from './tour-check.mjs';

const SEED = 'STORMLINE-0412';
const base = arg('url', null);
const captures = arg('captures', null);
assert.ok(base, 'Pass --url for the local Vite server, e.g. --url http://127.0.0.1:5173/powderhounds/');
const url = new URL(base);
url.searchParams.set('map-start', 'classic');
url.searchParams.set('fixture', 'moxie');
url.searchParams.set('seed', SEED);

const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, reducedMotion: 'reduce' });
  page.setDefaultTimeout(120_000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (m) => { if (m.type() === 'error' || /GL_INVALID|shader.*(fail|invalid)/i.test(m.text())) errors.push(m.text()); });
  // No hot reloads: a file saved under the dev server must not restart the game in the middle of the check.
  await page.routeWebSocket('**', () => {});
  await page.addInitScript(() => {
    if (!localStorage.getItem('powderhounds.settings.v1')) localStorage.setItem('powderhounds.settings.v1', JSON.stringify({ sound: false, hintSeen: true }));
  });
  await page.goto(url.href);
  const until = (fn, value = null) => page.waitForFunction(fn, value);
  const frames = (n = 3) => page.evaluate(async (count) => { for (let i = 0; i < count; i++) await new Promise(requestAnimationFrame); }, n);
  const shot = async (name) => {
    if (!captures) return;
    await mkdir(captures, { recursive: true });
    await page.screenshot({ path: join(captures, `${name}.png`) });
  };
  const card = () => page.evaluate(() => document.querySelector('.navcard')?.textContent?.replace(/\s+/g, ' ').trim() ?? null);
  /** The snowcat as the rules have it, the camera on it, and what the dash reads. */
  const machine = () => page.evaluate(() => {
    const game = window.__powderhounds;
    const s = game.state;
    const chase = game.fieldPerformance.chase;
    return {
      pos: { ...s.cat.pos }, heading: Math.atan2(s.cat.facing.y, s.cat.facing.x), speed: s.cat.motion?.speed ?? 0,
      shown: game.catCamera.shown, seat: chase?.seat ?? null, subject: chase?.subject ?? null, boom: chase?.boom ?? null,
      onScreen: game.project(s.cat.pos),
      dash: document.querySelector('[data-key="cat-dash"]')?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
    };
  });
  /** The driver's readout, worked out afresh from the shift by the same rules the card and the maps use. */
  const readout = () => page.evaluate(async () => {
    const { driverNav } = await import('/powderhounds/src/sim/wayfinding.ts');
    const sim = window.__powderhoundsFixture;
    const nav = driverNav(sim.state, (id) => sim.isRestricted(id));
    return nav && { reachable: nav.reachable, remaining: nav.remaining, offRoute: nav.offRoute, reversed: nav.reversed, nodes: nav.nodes, path: nav.path, next: nav.next && { text: nav.next.text, signpost: nav.next.signpost, distance: nav.next.distance } };
  });
  /** Stands the snowcat on the marked road `back` metres short of a junction, pointing up the road, at rest. */
  const park = (node, back) => page.evaluate(async ({ node, back }) => {
    const { driverNav } = await import('/powderhounds/src/sim/wayfinding.ts');
    const { NODES } = await import('/powderhounds/src/sim/resort.ts');
    const { closestPointOnPolyline, pointAlong } = await import('/powderhounds/src/sim/geometry.ts');
    const sim = window.__powderhoundsFixture;
    const s = sim.state;
    const nav = driverNav(s, (id) => sim.isRestricted(id));
    const hit = closestPointOnPolyline(NODES[node], nav.path);
    if (!nav.nodes.includes(node) || hit.distance > 1 || hit.along < back) throw new Error(`${node} is not ${back} m up the marked road`);
    const at = pointAlong(nav.path, hit.along - back);
    const ahead = pointAlong(nav.path, hit.along - back + 30);
    const far = Math.hypot(ahead.x - at.x, ahead.y - at.y);
    const facing = { x: (ahead.x - at.x) / far, y: (ahead.y - at.y) / far };
    s.cat.pos = { ...at };
    s.cat.facing = { ...facing };
    s.cat.motion = undefined;
    s.player.pos = { ...at };
    s.player.facing = { ...facing };
    s.player.moveTarget = null;
    return { pos: at, heading: Math.atan2(facing.y, facing.x) };
  }, { node, back });
  /** Waits until the machine has gone `far` units the way it pointed at `from`, and is still going. */
  const driven = (from, far) => until(({ from, far }) => {
    const cat = window.__powderhounds.state.cat;
    return (cat.pos.x - from.pos.x) * Math.cos(from.heading) + (cat.pos.y - from.pos.y) * Math.sin(from.heading) > far && (cat.motion?.speed ?? 0) > 12;
  }, { from, far });
  const stopped = () => until(() => Math.abs(window.__powderhounds.state.cat.motion?.speed ?? 0) < 1);
  /** Clear of the panels down both sides of the picture: where something has to be for the driver to see it. */
  const inWindow = (at) => at.x > 250 && at.x < 960 && at.y > 70 && at.y < 660;
  /**
   * How much of the marked road's orange is drawn round each of some places on the map, as the player sees it:
   * the picture on screen, cut out round where each place is drawn.
   */
  const roadInk = async (places, reach = 9) => {
    let total = 0;
    for (const place of places) {
      const at = await page.evaluate((p) => window.__powderhounds.project(p), place);
      const png = await page.screenshot({ clip: { x: Math.round(at.x) - reach, y: Math.round(at.y) - reach, width: reach * 2, height: reach * 2 } });
      total += await page.evaluate(async (data) => {
        const image = new Image();
        image.src = `data:image/png;base64,${data}`;
        await image.decode();
        const canvas = document.createElement('canvas');
        canvas.width = image.width;
        canvas.height = image.height;
        const c = canvas.getContext('2d');
        c.drawImage(image, 0, 0);
        const px = c.getImageData(0, 0, canvas.width, canvas.height).data;
        let orange = 0;
        for (let i = 0; i < px.length; i += 4) if (Math.abs(px[i] - 0xef) < 14 && Math.abs(px[i + 1] - 0x7d) < 14 && Math.abs(px[i + 2] - 0x22) < 14) orange++;
        return orange;
      }, png.toString('base64'));
    }
    return total;
  };
  const signs = () => page.evaluate(() => ({ faces: window.__powderhoundsSigns.faces(), signs: window.__powderhoundsSigns.info() }));
  /** How much of the minimap is painted in the route's orange: the marked road and the snowcat's pointer. */
  const minimapInk = () => page.evaluate(() => {
    const canvas = document.querySelector('.minimap__canvas');
    if (!canvas) return null;
    const { data } = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
    let orange = 0;
    for (let i = 0; i < data.length; i += 4) if (Math.abs(data[i] - 0xef) < 12 && Math.abs(data[i + 1] - 0x7d) < 12 && Math.abs(data[i + 2] - 0x22) < 12) orange++;
    return orange;
  });

  await until(() => !document.querySelector('#start-patrol')?.disabled && !!window.__powderhounds);
  await page.locator('#start-patrol').click();
  await page.locator('.overlay--board [data-act="close-overlay"]').click();
  await until(() => window.__powderhounds.view === 'ops' && window.__powderhounds.camera.blend > 0.96);

  // The briefing, played by the rules: the North Bowl is closed and the Lead heads out.
  await page.evaluate(async () => {
    const { briefing } = await import('/powderhounds/tests/shift.ts');
    const sim = window.__powderhoundsFixture;
    if (!sim) throw new Error('The fixture URL must be served by Vite dev');
    briefing(sim, { stageCat: true, evac: 'snowcat', useMoxie: true });
  });
  await until(() => window.__powderhounds.state.phase !== 'briefing');
  await page.keyboard.press('m');
  await until(() => window.__powderhounds.view === 'field' && window.__powderhounds.camera.blend < 0.04);
  await frames(6);

  // --- On foot: the signs are there, the navigation is not ----------------------------------------------------------
  const posted = await signs();
  assert.equal(posted.signs.length, 10, 'a sign at each of the ten junctions where a driver chooses');
  assert.ok(posted.signs.every((s) => s.boards >= 2), 'every sign has a board for each trail that leaves it');
  assert.ok(posted.signs.some((s) => s.visible), 'the standing signs are drawn in the field view');
  const gate = posted.signs.find((s) => s.id === 'sign-bowl-gate');
  assert.deepEqual(gate.closed, ['bowl-traverse'], 'with the North Bowl closed, the Bowl Gate sign reads CLOSED on the Bowl Traverse');
  assert.deepEqual(posted.signs.filter((s) => s.closed.length).map((s) => s.id), ['sign-bowl-gate'], 'and no other board is closed');
  assert.equal(await card(), null, 'on foot there is no navigation card');
  const wholeMountain = await minimapInk();
  assert.ok(wholeMountain !== null, 'the minimap is on screen in the field view');
  await shot('nav-01-on-foot');

  // Walk the Lead over to the sign by the lodge and look at it.
  const plaza = posted.signs.find((s) => s.id === 'sign-plaza');
  await page.evaluate(({ x, y }) => {
    const s = window.__powderhoundsFixture.state;
    s.player.pos = { x: x + 40, y: y + 90 };
    s.player.moveTarget = null;
  }, plaza);
  await frames(30);
  const onScreen = await page.evaluate(({ x, y }) => window.__powderhounds.project({ x, y }), plaza);
  assert.ok(onScreen.x > 0 && onScreen.x < 1280 && onScreen.y > 0 && onScreen.y < 800, 'the lodge sign is in the picture beside the Lead');
  await shot('nav-02-field-sign');

  // The follow camera: a sign as a solid post with written boards. Software WebGL draws it at a few frames a
  // second; it is still the same picture, so it is waited for.
  // A sign with open snow due south of it: the Lead stands there and walks up toward it, the camera behind looking north.
  const spot = await page.evaluate(async (signs) => {
    const { routeClearance } = await import('/powderhounds/src/sim/resort.ts');
    for (const sign of signs) {
      for (let d = 150; d <= 260; d += 10) {
        for (const dx of [0, -30, 30, -60, 60]) {
          const at = { x: sign.x + dx, y: sign.y + d };
          const clear = [0, 30, 60, 90].every((up) => routeClearance({ x: at.x, y: at.y - up }) > 12);
          if (!clear) continue;
          const s = window.__powderhoundsFixture.state;
          s.player.pos = { ...at };
          s.player.facing = { x: 0, y: -1 };
          s.player.moveTarget = null;
          return { sign, at };
        }
      }
    }
    return null;
  }, posted.signs.filter((s) => s.id !== 'sign-plaza'));
  assert.ok(spot, 'some sign has open snow to its south to be looked at from');
  const low = spot.sign;
  const start = spot.at;
  if ((await page.evaluate(() => window.__powderhounds.leadCamera.mode)) !== 'follow') await page.keyboard.press('k');
  const followed = await page.waitForFunction(() => window.__powderhounds.fieldPerformance.chase?.active && window.__powderhounds.fieldPerformance.chase.mix === 1, null, { timeout: 90_000 }).then(() => true, () => false);
  if (followed) {
    await page.keyboard.down('w');
    await until((from) => Math.hypot(window.__powderhounds.state.player.pos.x - from.x, window.__powderhounds.state.player.pos.y - from.y) > 40, start);
    await page.keyboard.up('w');
    await frames(20);
    const faces = (await signs()).faces;
    assert.ok(faces >= 3, `the boards of the sign are written under the follow camera (${faces} faces)`);
    await shot('nav-03-follow-sign');
    const seen = await page.evaluate(({ x, y }) => window.__powderhounds.project({ x, y }), low);
    assert.ok(seen && seen.x > 0 && seen.x < 1280 && seen.y > 0 && seen.y < 800, 'and the sign is in the picture ahead of the Lead');
    await page.keyboard.press('k');
    await until(() => !window.__powderhounds.fieldPerformance.chase?.active);
  } else {
    console.log('The follow camera could not be drawn here: the solid signs were not looked at.');
  }

  // --- At the snowcat's controls ------------------------------------------------------------------------------------
  await page.evaluate(() => {
    const s = window.__powderhoundsFixture.state;
    s.cat.pos = { x: 1620, y: 4290 };
    s.cat.facing = { x: 0, y: -1 };
    s.cat.state = 'driven';
    s.cat.motion = undefined;
    s.player.mode = 'snowcat';
    s.player.pos = { ...s.cat.pos };
    s.player.facing = { ...s.cat.facing };
    s.player.moveTarget = null;
    s.waypoint = { pos: { x: 990, y: 1790 }, label: 'Bowl Bench', landmarkId: null };
  });
  await until(() => !!document.querySelector('.navcard'));
  // The driver's seat is the snowcat's camera wherever the solid picture can be drawn at all, whichever camera the
  // Lead had on foot. Where it cannot, the view from above stands in and the keys are directions on the map.
  const seated = await page.waitForFunction(() => window.__powderhounds.catCamera.shown === 'cab' && window.__powderhounds.fieldPerformance.chase?.mix === 1, null, { timeout: 90_000 }).then(() => true, () => false);
  await frames(20);
  const driving = await card();
  assert.match(driving, /Turn right onto Homeward/, 'the card calls the next junction and the turn');
  assert.match(driving, /\d+ m/, 'and how far off it is');
  assert.match(driving, /To Bowl Bench \d\.\d km/, 'the destination and the distance left by road');
  assert.match(driving, /N 000°/, 'and the heading');
  assert.match(driving, /Bowl Traverse closed/, 'the closed trail is counted');
  // The card stands beside the minimap, as tall as it, and the minimap keeps its full height.
  const row = await page.evaluate(() => {
    const box = (q) => { const r = document.querySelector(q)?.getBoundingClientRect(); return r ? { l: r.left, t: r.top, r: r.right, b: r.bottom } : null; };
    return { card: box('.navcard'), map: box('.minimap'), aid: box('.navcard__aid') };
  });
  assert.ok(row.card.r <= row.map.l && Math.abs(row.card.t - row.map.t) < 2 && Math.abs(row.card.b - row.map.b) < 2, 'the card and the minimap share a row');
  assert.ok(row.map.b - row.map.t > 220, 'the minimap is not squeezed by the card');
  assert.ok(row.aid.b <= row.card.b && row.aid.t >= row.card.t, 'the preference is inside the card');
  assert.match(driving, /Route line on/, 'the marker preference is offered, on by default');
  const guidedInk = await minimapInk();
  assert.ok(guidedInk > wholeMountain + 40, `the minimap shows the marked road and the snowcat (${guidedInk} px against ${wholeMountain})`);
  await shot('nav-04-driving-field');

  // Driving up the road: the distance comes down and the readout keeps up. The road runs west from here and the
  // machine points north. From the seat W is the throttle and A steers left, round onto the road; from above the
  // same two keys are north-west on the map. Either way it goes.
  const before = await page.evaluate(() => ({ ...window.__powderhounds.state.cat.pos }));
  await page.keyboard.down('w');
  await page.keyboard.down('a');
  await until((from) => Math.hypot(window.__powderhounds.state.cat.pos.x - from.x, window.__powderhounds.state.cat.pos.y - from.y) > 30, before);
  await page.keyboard.up('a');
  await page.keyboard.up('w');
  await frames(20);
  const moved = await card();
  assert.match(moved, /Homeward|Arrive|Continue|Turn|Bear|Keep/, 'the card still reads after driving');
  assert.notEqual(moved, driving, 'and has changed with the drive');
  await stopped();

  // --- The boards, from the machine -----------------------------------------------------------------------------------
  // The sign at Timberline Cache, where the marked road turns onto the High Traverse: driven up to from the seat, and
  // then again with the camera outside.
  const cache = posted.signs.find((s) => s.id === 'sign-cache');
  if (seated) {
    const from = await park('cache', 365);
    await until(() => /Turn left onto High Traverse/.test(document.querySelector('.navcard')?.textContent ?? ''));
    const called = await readout();
    assert.equal(called.next.signpost, 'sign-cache', 'the junction the card calls is the one this sign stands at: its board is the one to follow');
    await page.keyboard.down('w');
    await driven(from, 40);
    await shot('nav-04b-cab-board');
    const cab = await machine();
    const cabSigns = await signs();
    const cabSign = await page.evaluate(({ x, y }) => window.__powderhounds.project({ x, y }), cache);
    await page.keyboard.up('w');
    assert.equal(cab.shown, 'cab', 'the picture is from the driver\'s seat');
    assert.equal(cab.subject, 'cat');
    assert.ok(cab.speed > 12, `and the machine is being driven (${cab.speed.toFixed(1)} units a second)`);
    assert.match(cab.dash ?? '', /F/, 'the dash says forward');
    assert.ok(cabSigns.faces >= cache.boards, `the boards ahead are written (${cabSigns.faces} faces)`);
    assert.ok(inWindow(cabSign), `the sign is out of the windscreen, clear of the panels (${Math.round(cabSign.x)}, ${Math.round(cabSign.y)})`);
    assert.match(await card(), /Turn left onto High Traverse/, 'and the card calls the same turn its board points');
    await stopped();

    // C is the other camera: behind the machine, looking down the road past it.
    await page.keyboard.press('c');
    await until(() => window.__powderhounds.catCamera.shown === 'exterior' && window.__powderhounds.fieldPerformance.chase?.mix === 1);
    const nearer = await park('cache', 200);
    await frames(10);
    await page.keyboard.down('w');
    await driven(nearer, 40);
    await shot('nav-04c-exterior-board');
    const outside = await machine();
    const outsideSigns = await signs();
    const outsideSign = await page.evaluate(({ x, y }) => window.__powderhounds.project({ x, y }), cache);
    await page.keyboard.up('w');
    assert.equal(outside.shown, 'exterior', 'the picture is from outside the machine');
    assert.ok(outside.boom > 120, 'from behind it');
    assert.ok(outside.speed > 12, 'while it is being driven');
    assert.ok(outside.onScreen.x > 250 && outside.onScreen.x < 960 && outside.onScreen.y > 150 && outside.onScreen.y < 800, 'with the machine in the picture');
    assert.ok(outsideSigns.faces >= cache.boards, `and the boards written (${outsideSigns.faces} faces)`);
    assert.ok(inWindow(outsideSign), `the sign is in the picture beside the road (${Math.round(outsideSign.x)}, ${Math.round(outsideSign.y)})`);
    await stopped();
    await page.keyboard.press('c');
    await until(() => window.__powderhounds.catCamera.shown === 'cab' && window.__powderhounds.fieldPerformance.chase?.mix === 1);
  } else {
    console.log('The snowcat\'s own cameras could not be drawn here: the boards were not looked at from the machine.');
  }

  // Back at the foot of the mountain, with the whole road ahead.
  await page.evaluate(() => {
    const s = window.__powderhoundsFixture.state;
    s.cat.pos = { x: 1620, y: 4290 };
    s.cat.facing = { x: 0, y: -1 };
    s.cat.motion = undefined;
    s.player.pos = { ...s.cat.pos };
    s.player.facing = { ...s.cat.facing };
    s.player.moveTarget = null;
  });
  await until(() => /Turn right onto Homeward/.test(document.querySelector('.navcard')?.textContent ?? ''));

  // The Operations Map: the road, the junction, the destination and the closed trail, over the map as it was.
  await until(() => ![...document.querySelectorAll('.toast')].some((t) => t.textContent.trim().startsWith('Camera: ')));
  await page.keyboard.press('m');
  await until(() => window.__powderhounds.view === 'ops' && window.__powderhounds.camera.blend > 0.96);
  await frames(10);
  const full = await card();
  assert.match(full, /Snowcat route/, 'the card stays up on the Operations Map, in full');
  assert.match(full, /Bowl Traverse closed: North Bowl/, 'with each closed trail listed');
  await shot('nav-05-driving-ops');

  // The map follows the drive. G sends the machine up the road to the waypoint; the marked road is taken up behind
  // it as it goes and still runs on ahead, and the card counts the distance down.
  const setOut = await readout();
  const lay = (path, from, to) => page.evaluate(async ({ path, from, to }) => {
    const { pointAlong } = await import('/powderhounds/src/sim/geometry.ts');
    const out = [];
    for (let d = from; d <= to; d += 60) out.push(pointAlong(path, d));
    return out;
  }, { path, from, to });
  const stretch = await lay(setOut.path, 320, 620);
  const ahead = await roadInk(stretch);
  assert.ok(ahead > stretch.length * 6, `the marked road is drawn on the map ahead of the snowcat (${ahead} px over ${stretch.length} places)`);
  await page.keyboard.press('g');
  await until((from) => {
    const cat = window.__powderhounds.state.cat.pos;
    return Math.hypot(cat.x - from.x, cat.y - from.y) > 60;
  }, setOut.path[0]);
  assert.match(await card(), /Snowcat route/, 'the card stays up while the machine is under way');
  // On past the whole of that stretch, and well clear of it.
  await page.evaluate(async () => {
    const { driverNav } = await import('/powderhounds/src/sim/wayfinding.ts');
    const sim = window.__powderhoundsFixture;
    window.__navCheckRemaining = () => driverNav(sim.state, (id) => sim.isRestricted(id))?.remaining ?? Infinity;
  });
  await until((left) => window.__navCheckRemaining() < left, setOut.remaining - 1000);
  await shot('nav-05b-ops-tracking');
  const underway = await machine();
  const under = await readout();
  const tracked = await card();
  assert.ok(underway.speed > 12, 'the machine is under way up the road');
  assert.ok(under.reachable && !under.reversed, 'the readout leads on the way it is going');
  assert.ok(under.offRoute < 40, `the road the machine was sent up is the road the map marks (${Math.round(under.offRoute)} m off it)`);
  assert.ok(under.remaining < setOut.remaining - 1000, 'the distance left has come down with the drive');
  assert.notEqual(tracked, full, 'and the card has counted it down');
  // A touch of a direction takes the machine back into the hands: it stops where it is, and the map is looked over.
  await page.keyboard.down('s');
  await frames(6);
  await page.keyboard.up('s');
  await stopped();
  await frames(10);
  const here = await readout();
  const behind = await roadInk(stretch);
  const onward = await roadInk(await lay(here.path, 320, 620));
  assert.ok(behind < ahead / 6, `the road already driven is taken up behind the snowcat (${behind} px left of ${ahead})`);
  assert.ok(onward > stretch.length * 6, `and the marked road still runs on ahead of it (${onward} px)`);

  // Signs only: the marked road goes, the card and the closures stay.
  await page.locator('[data-act="nav-aid"]').click();
  await until(() => /Signs only/.test(document.querySelector('.navcard')?.textContent ?? ''));
  assert.equal(await page.evaluate(() => localStorage.getItem('powderhounds.navAid.v1')), 'signs', 'the preference is kept');
  await frames(10);
  await shot('nav-06-signs-only-ops');
  await page.keyboard.press('m');
  await until(() => window.__powderhounds.view === 'field' && window.__powderhounds.camera.blend < 0.04);
  await frames(20);
  const signsInk = await minimapInk();
  assert.ok(signsInk < guidedInk - 20, `without the route line the minimap has only the pointer and the destination (${signsInk} px against ${guidedInk})`);
  assert.match(await card(), /Turn|Bear|Keep|Continue|Arrive/, 'the card still calls the road');
  await shot('nav-07-signs-only-field');
  await page.locator('[data-act="nav-aid"]').click();
  await until(() => /Route line on/.test(document.querySelector('.navcard')?.textContent ?? ''));

  // Out of the snowcat it is all put away again.
  await page.evaluate(() => {
    const s = window.__powderhoundsFixture.state;
    s.player.mode = 'foot';
    s.cat.state = 'staged';
    s.cat.motion = undefined;
    s.waypoint = null;
  });
  await until(() => !document.querySelector('.navcard'));
  await frames(20);
  assert.ok(Math.abs((await minimapInk()) - wholeMountain) < 40, 'and the minimap is the whole mountain again');

  assert.deepEqual(errors, [], 'no page errors');
  console.log(`nav-check passed${followed ? '' : ' (follow camera not checked)'}${seated ? '' : ' (snowcat cameras not checked)'}: on the Operations Map the marked road was ${ahead} px ahead of the snowcat, ${behind} px once driven, ${onward} px on ahead again`);
} finally {
  await browser.close();
}
