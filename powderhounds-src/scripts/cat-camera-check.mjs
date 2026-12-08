// The snowcat's two cameras and its controls, in a browser, with a simulated standard Xbox pad.
//
// At the snowcat's sticks the picture is the driver's seat. The right stick turns the driver's head and lets it come
// back, a held R3 looks behind, a click of R3 goes to the view outside and back. The left stick steers, the right
// trigger drives and the left one brakes and backs up, and backing up or standing the camera stays where it was:
// in the seat, or behind the machine. Stepping down, the camera is the Lead's own again, the one that was picked.
//
// Needs the Vite dev server (--url): the snowcat is put under the player through the dev-only fixture, so the check
// is about the cameras and the controls and not about how the mission hands over the keys.
// node scripts/cat-camera-check.mjs --url http://127.0.0.1:5173/powderhounds/ [--captures DIR]
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { chromium } from 'playwright-core';
import { CHROME, arg } from './tour-check.mjs';

const W = 1280;
const H = 800;
const base = arg('url', null);
const captures = arg('captures', null);
assert.ok(base, 'Pass --url for the local Vite server, e.g. --url http://127.0.0.1:5173/powderhounds/');
const url = new URL(base);
url.searchParams.set('map-start', 'classic');
url.searchParams.set('fixture', 'moxie');
url.searchParams.set('seed', 'STORMLINE-0412');
// Third-Person Follow is the Lead's camera for the whole check: where WebGL runs on the processor the solid picture
// is only drawn for someone who has picked it, and the check is of that picture.
url.searchParams.set('camera', 'follow');

const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
try {
  const page = await browser.newPage({ viewport: { width: W, height: H }, reducedMotion: 'no-preference' });
  // Software WebGL draws the solid picture at a few frames a second, and the game's clock runs with the frames.
  page.setDefaultTimeout(180_000);
  const errors = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (m) => { if (m.type() === 'error' || /GL_INVALID|shader.*(fail|invalid)/i.test(m.text())) errors.push(m.text()); });
  await page.routeWebSocket('**', () => {});
  await page.addInitScript(() => {
    if (!localStorage.getItem('powderhounds.settings.v1')) localStorage.setItem('powderhounds.settings.v1', JSON.stringify({ sound: false, hintSeen: true, terrain: 'low' }));
    const pad = window.testPad = { axes: [0, 0, 0, 0], buttons: Array(17).fill(0), reads: 0 };
    Object.defineProperty(navigator, 'getGamepads', { value: () => {
      pad.reads++;
      return [{ id: 'Xbox simulated', index: 0, mapping: 'standard', connected: true, axes: pad.axes,
        buttons: pad.buttons.map((value) => ({ value, pressed: value >= .5, touched: value > 0 })), timestamp: performance.now() }];
    } });
  });
  await page.goto(url.href);
  const until = (fn, value = null) => page.waitForFunction(fn, value);
  const frames = (n = 3) => page.evaluate(async (count) => { for (let i = 0; i < count; i++) await new Promise(requestAnimationFrame); }, n);
  const shot = async (name) => {
    if (!captures) return;
    await mkdir(captures, { recursive: true });
    await page.screenshot({ path: join(captures, `${name}.png`) });
  };
  const BUTTON = { a: 0, x: 2, lt: 6, rt: 7, r3: 11 };
  /** Set the pad and let the game read it. `axes` is [left x, left y, right x, right y]. */
  const pad = async (change, reads = 2) => {
    const target = await page.evaluate(({ change, BUTTON, reads }) => {
      const p = window.testPad;
      if (change.axes) p.axes = change.axes;
      for (const [name, index] of Object.entries(BUTTON)) if (change[name] !== undefined) p.buttons[index] = change[name];
      return p.reads + reads;
    }, { change, BUTTON, reads });
    await until((n) => window.testPad.reads >= n, target);
  };
  const rest = () => pad({ axes: [0, 0, 0, 0], lt: 0, rt: 0, r3: 0, a: 0, x: 0 });
  const click = async (name) => {
    await pad({ [name]: 1 });
    await pad({ [name]: 0 });
  };
  const turn = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));
  const look = () => page.evaluate(() => {
    const game = window.__powderhounds;
    const s = game.state;
    const chase = game.fieldPerformance.chase;
    return {
      cat: { ...game.catCamera }, lead: { ...game.leadCamera },
      chase: chase ? { active: chase.active, subject: chase.subject, seat: chase.seat, mix: chase.mix, yaw: chase.yaw, pitch: chase.pitch, boom: chase.boom } : null,
      pos: { ...s.cat.pos }, heading: Math.atan2(s.cat.facing.y, s.cat.facing.x), speed: s.cat.motion?.speed ?? null, status: s.cat.motion?.status ?? null,
      mode: s.player.mode, onScreen: game.project(s.cat.pos),
      dash: document.querySelector('[data-key="cat-dash"]')?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
      prompts: document.querySelector('.pad-prompts')?.textContent?.replace(/\s+/g, ' ').trim() ?? null,
      toast: [...document.querySelectorAll('.toast')].map((t) => t.textContent.trim()).filter((t) => t.startsWith('Camera: ')),
    };
  });
  /** Along the way the machine points: how far it has gone since `from`. Negative is backwards. */
  const along = (now, from) => (now.pos.x - from.pos.x) * Math.cos(from.heading) + (now.pos.y - from.pos.y) * Math.sin(from.heading);

  await until(() => !document.querySelector('#start-patrol')?.disabled && !!window.__powderhounds);
  await page.locator('#start-patrol').click();
  await page.locator('.overlay--board [data-act="close-overlay"]').click();
  await until(() => window.__powderhounds.view === 'ops' && window.__powderhounds.camera.blend > 0.96);
  await page.evaluate(async () => {
    const { briefing } = await import('/powderhounds/tests/shift.ts');
    const sim = window.__powderhoundsFixture;
    if (!sim) throw new Error('The fixture URL must be served by Vite dev');
    briefing(sim, { stageCat: true, evac: 'snowcat', useMoxie: true });
  });
  await until(() => window.__powderhounds.state.phase !== 'briefing');
  await page.keyboard.press('m');
  await until(() => window.__powderhounds.view === 'field' && window.__powderhounds.camera.blend < 0.04);
  await page.evaluate(() => document.activeElement?.blur());
  await frames(6);

  const onFoot = await look();
  assert.equal(onFoot.lead.mode, 'follow', 'Third-Person Follow is the Lead\'s camera for the check');
  assert.equal(onFoot.cat.driving, false);
  assert.equal(onFoot.cat.shown, null, 'on foot neither of the snowcat\'s cameras is in the picture');
  assert.equal(onFoot.cat.picked, 'cab', 'a save with no snowcat camera in it opens on the driver\'s seat');
  assert.equal(onFoot.dash, null, 'and there is no dash');

  // --- Into the seat --------------------------------------------------------------------------------------------------
  // On the longest straight piece of an open snowcat road, pointing along it, with room ahead and behind.
  const placed = await page.evaluate(async () => {
    const { catRoads } = await import('/powderhounds/src/sim/snowcat-ground.ts');
    const sim = window.__powderhoundsFixture;
    const shut = sim.blockedSnowcatEdges();
    let best = null;
    for (const edge of catRoads()) {
      if (shut.has(edge.id)) continue;
      for (let i = 1; i < edge.points.length; i++) {
        const a = edge.points[i - 1];
        const b = edge.points[i];
        const far = Math.hypot(b.x - a.x, b.y - a.y);
        if (!best || far > best.far) best = { a, b, far, edge: edge.id };
      }
    }
    const s = sim.state;
    const facing = { x: (best.b.x - best.a.x) / best.far, y: (best.b.y - best.a.y) / best.far };
    s.cat.pos = { x: best.a.x + facing.x * best.far * 0.4, y: best.a.y + facing.y * best.far * 0.4 };
    s.cat.facing = facing;
    s.cat.state = 'driven';
    s.cat.motion = undefined;
    s.player.mode = 'snowcat';
    s.player.pos = { ...s.cat.pos };
    s.player.facing = { ...facing };
    s.player.moveTarget = null;
    return { edge: best.edge, far: best.far };
  });
  assert.ok(placed.far > 200, `a straight piece of snowcat road to drive on (${placed.edge}, ${Math.round(placed.far)} units)`);
  await until(() => window.__powderhounds.catCamera.shown === 'cab' && window.__powderhounds.fieldPerformance.chase?.mix === 1);
  // A touch of the right stick, so the game knows a controller is in the hands: the row of prompts is for whoever is holding one.
  await pad({ axes: [0, 0, 0.6, 0] }, 4);
  await rest();
  await until(() => window.__powderhounds.controller.active && window.__powderhounds.catCamera.yaw === 0);
  await frames(4);
  const seated = await look();
  assert.equal(seated.chase.subject, 'cat', 'the picture is the snowcat\'s');
  assert.equal(seated.chase.seat, 'cab', 'from the driver\'s seat, by default');
  assert.equal(seated.chase.boom, 0, 'the lens is at the driver\'s eyes, not on a boom');
  assert.ok(turn(seated.chase.yaw, seated.heading) < 0.05, `looking out along the machine (${seated.chase.yaw.toFixed(2)} against ${seated.heading.toFixed(2)})`);
  assert.equal(seated.lead.mode, 'follow', 'the Lead\'s own camera is still the one picked');
  assert.equal(seated.lead.shown, false, 'and is not the one on screen');
  assert.match(seated.dash, /0 ?km\/h/, 'the dash reads the speed');
  assert.match(seated.dash, /N/, 'and that the machine is standing');
  assert.match(seated.prompts, /Steer/, 'the controller row lists the machine\'s controls');
  assert.match(seated.prompts, /Throttle/);
  assert.match(seated.prompts, /Brake \/ Reverse/);
  assert.match(seated.prompts, /Glance/);
  assert.match(seated.prompts, /Outside/, 'and that a click of the right stick goes outside');
  await shot('cat-01-cab');

  // --- The right stick turns the driver's head, and nothing else ---------------------------------------------------
  await pad({ axes: [0, 0, 1, 0] });
  await until(() => window.__powderhounds.catCamera.yaw > 1);
  const right = await look();
  assert.ok(turn(right.chase.yaw, seated.heading + right.cat.yaw) < 0.08, 'the picture turns to the right with the stick');
  assert.ok(turn(right.heading, seated.heading) < 0.02, 'and the machine does not');
  assert.ok(Math.hypot(right.pos.x - seated.pos.x, right.pos.y - seated.pos.y) < 2, 'nor does it move');
  await shot('cat-02-cab-glance-right');
  await pad({ axes: [0, 0, 0, 0] });
  await until(() => window.__powderhounds.catCamera.yaw === 0 && !window.__powderhounds.catCamera.looking);
  assert.ok(turn((await look()).chase.yaw, seated.heading) < 0.05, 'let go, the eyes come back to the road');

  // A held R3 looks behind for as long as it is held, and does not change any camera.
  await pad({ r3: 1 });
  await until(() => Math.abs(window.__powderhounds.catCamera.yaw) > 2.2);
  const behind = await look();
  assert.equal(behind.cat.shown, 'cab', 'looking behind is still from the seat');
  assert.equal(behind.lead.mode, 'follow');
  await shot('cat-03-cab-look-behind');
  await pad({ r3: 0 });
  await until(() => window.__powderhounds.catCamera.yaw === 0);
  assert.equal((await look()).cat.picked, 'cab', 'and letting go is not a click: the camera is the one it was');

  // --- The left stick steers, the right trigger drives, the left one brakes and backs up ---------------------------
  await pad({ rt: 1 });
  await until((from) => {
    const s = window.__powderhounds.state.cat;
    return (s.pos.x - from.pos.x) * Math.cos(from.heading) + (s.pos.y - from.pos.y) * Math.sin(from.heading) > 30;
  }, seated);
  const forward = await look();
  assert.ok(forward.speed > 5, 'the right trigger drives it forward');
  assert.match(forward.dash, /F/, 'the dash says forward');
  assert.ok(turn(forward.chase.yaw, forward.heading) < 0.08, 'the picture is still straight out of the windscreen');
  await shot('cat-04-cab-driving');
  await pad({ axes: [1, 0, 0, 0] });
  await until((from) => {
    const f = window.__powderhounds.state.cat.facing;
    const d = Math.atan2(f.y, f.x) - from;
    return Math.atan2(Math.sin(d), Math.cos(d)) > 0.12;
  }, forward.heading);
  const steered = await look();
  assert.ok(turn(steered.chase.yaw, steered.heading) < 0.15, 'steering right turns the machine right, and the seat with it');
  await pad({ axes: [0, 0, 0, 0], rt: 0, lt: 1 });
  await until(() => (window.__powderhounds.state.cat.motion?.speed ?? 0) < -3);
  const backing = await look();
  await until((from) => {
    const s = window.__powderhounds.state.cat;
    return (s.pos.x - from.pos.x) * Math.cos(from.heading) + (s.pos.y - from.pos.y) * Math.sin(from.heading) < -12;
  }, backing);
  const reversed = await look();
  assert.ok(along(reversed, backing) < -12, 'the left trigger, held at a standstill, backs it up');
  assert.match(reversed.dash, /R/, 'the dash says reverse');
  assert.equal(reversed.cat.shown, 'cab');
  assert.ok(turn(reversed.chase.yaw, reversed.heading) < 0.08, 'backing up, the picture is still the one out of the windscreen');
  assert.ok(turn(reversed.heading, backing.heading) < 0.1, 'and the machine has not turned round to do it');
  await shot('cat-05-cab-reversing');
  await rest();
  await until(() => Math.abs(window.__powderhounds.state.cat.motion?.speed ?? 0) < 1);
  const stopped = await look();
  assert.ok(turn(stopped.chase.yaw, stopped.heading) < 0.05, 'stopped, it is where it was');
  assert.equal(stopped.cat.shown, 'cab');

  // --- A click of R3: the view from outside, and back ---------------------------------------------------------------
  await click('r3');
  await until(() => window.__powderhounds.catCamera.shown === 'exterior');
  await frames(20);
  const outside = await look();
  assert.equal(outside.chase.subject, 'cat');
  assert.equal(outside.chase.seat, 'exterior');
  assert.ok(outside.chase.boom > 120, `the camera stands off behind the machine (${Math.round(outside.chase.boom)} units)`);
  assert.ok(outside.onScreen.x > W * 0.2 && outside.onScreen.x < W * 0.8 && outside.onScreen.y > H * 0.2 && outside.onScreen.y < H, 'with the machine in the picture');
  assert.ok(turn(outside.chase.yaw, outside.heading) < 0.6, 'from behind it');
  assert.equal(outside.lead.mode, 'follow', 'the Lead\'s camera is not what changed');
  assert.equal(outside.cat.picked, 'exterior', 'the snowcat\'s is, and it is remembered');
  assert.equal(outside.toast.length, 1, 'one line says which camera it is');
  assert.match(outside.toast[0], /Exterior Follow/);
  assert.match(outside.prompts, /Cab/, 'the controller row now says a click goes back to the cab');
  await shot('cat-06-exterior');

  // Backing up seen from outside: the camera stays behind the machine and does not come round to the way it is going.
  await pad({ lt: 1 });
  await until(() => (window.__powderhounds.state.cat.motion?.speed ?? 0) < -3);
  const from = await look();
  await until((start) => {
    const s = window.__powderhounds.state.cat;
    return (s.pos.x - start.pos.x) * Math.cos(start.heading) + (s.pos.y - start.pos.y) * Math.sin(start.heading) < -20;
  }, from);
  const outsideBack = await look();
  assert.equal(outsideBack.cat.shown, 'exterior', 'the view outside is kept while backing up');
  assert.ok(turn(outsideBack.lead.yaw, outsideBack.heading) < 0.2, 'looking the way the machine points');
  assert.ok(turn(outsideBack.chase.yaw, outsideBack.heading) < 0.6, 'from behind it still');
  await shot('cat-07-exterior-reversing');
  await rest();
  await until(() => Math.abs(window.__powderhounds.state.cat.motion?.speed ?? 0) < 1);
  assert.equal((await look()).cat.shown, 'exterior', 'and while standing');

  await click('r3');
  await until(() => window.__powderhounds.catCamera.shown === 'cab');
  assert.equal((await look()).chase.boom, 0, 'a second click is the seat again');

  // --- The keys: C for the other camera, and in the machine's own cameras W is the throttle ---------------------------
  await page.keyboard.press('c');
  await until(() => window.__powderhounds.catCamera.shown === 'exterior');
  await page.keyboard.press('c');
  await until(() => window.__powderhounds.catCamera.shown === 'cab');
  const keyed = await look();
  await page.keyboard.down('w');
  await until((start) => {
    const s = window.__powderhounds.state.cat;
    return (s.pos.x - start.pos.x) * Math.cos(start.heading) + (s.pos.y - start.pos.y) * Math.sin(start.heading) > 15;
  }, keyed);
  await page.keyboard.up('w');
  const keyedOn = await look();
  assert.ok(Math.abs((keyedOn.pos.x - keyed.pos.x) * -Math.sin(keyed.heading) + (keyedOn.pos.y - keyed.pos.y) * Math.cos(keyed.heading)) < 12, 'W drives it the way it points, whichever way that is on the map');
  await until(() => Math.abs(window.__powderhounds.state.cat.motion?.speed ?? 0) < 1);

  // --- Stepping down: the Lead's own camera again ------------------------------------------------------------------
  await page.evaluate(() => {
    const s = window.__powderhoundsFixture.state;
    s.player.mode = 'foot';
    s.player.pos = { x: s.cat.pos.x + 60, y: s.cat.pos.y + 60 };
    s.cat.state = 'waiting';
    s.cat.motion = undefined;
  });
  await until(() => window.__powderhounds.fieldPerformance.chase?.subject === 'lead' && window.__powderhounds.leadCamera.shown);
  const down = await look();
  assert.equal(down.cat.shown, null, 'out of the snowcat its cameras are put away');
  assert.equal(down.lead.mode, 'follow', 'and the camera is the one the Lead had picked');
  assert.equal(down.dash, null);
  await shot('cat-08-on-foot-again');

  assert.deepEqual(errors, [], 'no page errors');
  console.log(`cat-camera-check passed (${await page.evaluate(() => (window.__powderhounds.map.software ? 'software' : 'hardware'))} WebGL; outside the camera stood ${Math.round(outside.chase.boom)} units back, tipped ${outside.chase.pitch.toFixed(2)} rad down, swung ${outside.lead.swing.toFixed(2)} rad aside)`);
} finally {
  await browser.close();
}
