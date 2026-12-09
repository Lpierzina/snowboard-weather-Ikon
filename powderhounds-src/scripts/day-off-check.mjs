// Vite-only browser smoke. Scenario entry, Xbox boarding, route selection and
// Moxie use the live UI. The dev fixture feeds targets to the real rider for
// reproducible laps, and stages the dog jump and incident at surveyed starts.
// The simulation alone decides whether a jump, run or rescue succeeds.
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const seed = 'FIRST-TRACKS-1001';
const url = new URL(process.env.DAY_OFF_URL ?? 'http://127.0.0.1:5173/powderhounds/');
const artifacts = process.env.DAY_OFF_ARTIFACTS;
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH ?? '/usr/local/bin/google-chrome',
  args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
});

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } });
  const page = await context.newPage();
  // Keep the run on the modules it started with, as in the patrol evac smoke.
  await page.routeWebSocket('**', () => {});
  page.setDefaultTimeout(90_000);
  const errors = [];
  page.on('pageerror', (e) => { errors.push(e.message); console.error(e.stack); });
  page.on('requestfailed', (r) => console.error(`Request failed: ${r.url()} ${r.failure()?.errorText}`));
  page.on('console', (m) => { if (m.text().startsWith('[first-tracks]')) console.log(m.text()); });
  await page.addInitScript(() => {
    const pad = window.dayOffPad = { buttons: Array(17).fill(0), reads: 0 };
    Object.defineProperty(navigator, 'getGamepads', { value: () => {
      pad.reads++;
      const buttons = pad.buttons.map((value, i) => {
        if (i === pad.tap) value = 1;
        return { value, pressed: value > 0.5, touched: false };
      });
      pad.tap = null;
      return [{ index: 0, id: 'Xbox simulated', connected: true, mapping: 'standard', axes: [0, 0, 0, 0],
        buttons }];
    } });
  });
  const wait = (fn, arg, timeout = 90_000) => page.waitForFunction(fn, arg, { timeout });
  const state = () => page.evaluate(() => window.__powderhounds.state);
  const shot = (name) => artifacts && page.screenshot({ path: join(artifacts, `${name}.png`) });
  const recordClip = (name) => artifacts && process.env.DAY_OFF_VIDEO === '1'
    && page.screencast.start({ path: join(artifacts, `${name}.webm`), size: { width: 960, height: 600 } });
  const endClip = () => artifacts && process.env.DAY_OFF_VIDEO === '1' && page.screencast.stop();
  const updatePad = async (id, value) => {
    const reads = await page.evaluate(([n, v]) => {
      window.dayOffPad.buttons[n] = v;
      return window.dayOffPad.reads;
    }, [id, value]);
    await wait((n) => window.dayOffPad.reads > n + 4, reads);
  };
  const pressPad = async (id) => {
    await updatePad(id, 1);
    await updatePad(id, 0);
  };
  const tapPad = async (id) => {
    const reads = await page.evaluate((i) => {
      window.dayOffPad.tap = i;
      return window.dayOffPad.reads;
    }, id);
    await wait((n) => window.dayOffPad.reads > n + 2, reads);
  };
  const switchPad = async (owner) => {
    if (await page.evaluate(() => window.__powderhounds.controller.hud)) await pressPad(1);
    await updatePad(14, 1);
    await wait((who) => window.__powderhounds.state.control.owner === who, owner);
    await updatePad(14, 0);
  };
  // Use world-space stick input on a few precise side-hit approaches. Only the
  // real simulation moves the actors; pausing the fixture clock holds an
  // authored moment while Playwright captures the game canvas and HUD.
  const installRunDriver = () => page.evaluate(() => {
    const sim = window.__powderhoundsFixture;
    const step = sim.step.bind(sim);
    const drive = window.dayOffDrive = { setup: null, keys: null, freeze: false, stop: null, rideEvent: null, rescue: null, advance: false };
    const drain = sim.drainEvents.bind(sim);
    sim.drainEvents = () => {
      const events = drain();
      for (const event of events) if (event.kind === 'ride') drive.rideEvent = event.cue;
      return events;
    };
    sim.step = (dt) => {
      if (drive.freeze) return;
      // Short rule steps still move everybody normally during the wait for Tomas.
      for (let i = 0; i < (drive.advance ? 5 : drive.keys === 'navigate' ? 4 : 1); i++) {
        drive.setup?.(sim);
        step(drive.advance ? 0.25 : drive.keys?.startsWith('dog') ? 1 / 60
          : drive.keys === 'navigate' ? 1 / 15 : drive.keys ? Math.min(dt, 1 / 30) : dt);
        const rescue = sim.state.dayOff.rescue;
        if (rescue && (rescue.stage !== drive.rescue || rescue.block !== drive.block)) {
          drive.rescue = rescue.stage;
          drive.block = rescue.block;
          console.log(`[first-tracks] ${rescue.stage}: ${rescue.status}`);
        }
        if (drive.stop?.(sim)) {
          drive.stop = null;
          drive.freeze = true;
          break;
        }
      }
    };
  });
  const freezeOn = (moment) => page.evaluate((when) => {
    const d = window.dayOffDrive;
    d.freeze = false;
    if (when.startsWith('dog')) d.keys = when;
    d.stop = {
      airtime: (sim) => sim.state.player.ride?.air?.height > 0.9,
      landing: (sim) => !sim.state.player.ride?.air && sim.state.player.ride?.compression > 0.35,
      dogAir: (sim) => sim.state.control.moxie.jumpHeight > 0.9,
      dogLand: (sim) => sim.state.control.moxie.featureJumps > 0,
    }[when];
  }, moment);
  const freezeShot = async (name) => {
    try {
      await wait(() => window.dayOffDrive?.freeze);
    } catch (error) {
      const { player, moxie, control, dayOff } = await state();
      throw new Error(`Missed ${name}: ${JSON.stringify({ player: player.pos, ride: player.ride, moxie: moxie.pos, dog: control.moxie, run: dayOff.current, rescue: dayOff.rescue })}`, { cause: error });
    }
    // Let the renderer settle after a camera/character handover while holding
    // the actual simulation pose that triggered the capture.
    const reads = await page.evaluate(() => window.dayOffPad.reads);
    await wait((n) => window.dayOffPad.reads >= n + 8, reads);
    await shot(name);
  };
  const resume = () => page.evaluate(() => Object.assign(window.dayOffDrive, { freeze: false, stop: null, keys: null, setup: null }));
  const navigate = (points, { radius = 30, cap = 85 } = {}) => page.evaluate(({ points, radius, cap }) => {
    let active = null;
    window.dayOffDrive.keys = 'navigate';
    window.dayOffDrive.setup = (sim) => {
      const gap = (p) => Math.hypot(p.x - sim.state.player.pos.x, p.y - sim.state.player.pos.y);
      if (!active || gap(active) < radius) {
        active = points.shift();
        sim.setMoveTarget(active ?? null);
      }
      const speed = sim.state.player.ride?.speed ?? 0;
      if (active) sim.strideToward(active);
      const brake = active ? speed > cap : speed > 1;
      sim.setBrake(brake, brake ? (active ? 0.6 : 1) : 0);
    };
  }, { points, radius, cap });
  const pick = async (label, selector) => {
    if (!(await page.evaluate(() => window.__powderhounds.controller.hud))) {
      await pressPad(12);
      await wait(() => window.__powderhounds.controller.hud);
    }
    const focused = () => page.evaluate((s) => document.activeElement?.matches(s), selector);
    for (let i = 0; i < 36 && !(await focused()); i++) await tapPad(13);
    assert.ok(await focused(), `D-pad could not reach ${label}`);
    await pressPad(0);
    console.log(`Selected ${label} using Xbox A`);
  };
  const loadRecord = () => page.evaluate(() => JSON.parse(localStorage.getItem('powderhounds.dayOff.records')));
  const loadPage = async () => {
    const response = await page.goto(url.href, { waitUntil: 'domcontentloaded', timeout: 90_000 });
    assert.ok(response?.ok(), `Game navigation failed: HTTP ${response?.status()} (${page.url()})`);
  };
  const openFixture = async () => {
    url.search = new URLSearchParams({ seed, fixture: 'moxie', speed: '6', perf: '1' });
    await loadPage();
    await wait(() => !!window.__powderhoundsFixture && !!document.querySelector('[data-act="interact"]'), undefined, 180_000);
    await page.addStyleTag({ content: '.dev-perf { display: none !important; }' });
  };

  if (process.env.DAY_OFF_SECTION !== 'rescue') {
  url.search = new URLSearchParams({ fixture: 'moxie', speed: '6', perf: '1' });
  await loadPage();
  await page.locator('#start-patrol').click({ timeout: 180_000 });
  await page.locator(`.seed[data-seed="${seed}"]`).click();
  await wait(() => !!document.querySelector('.hud--day-off') && window.__powderhounds.view === 'field'
    && !document.querySelector('.overlay--board'));
  assert.equal((await state()).guests.length, 0);
  assert.equal(await page.locator('.abilitybar, .party').count(), 0);
  console.log('Scenario board and First Tracks field loaded');

  // The first Xbox A is a context interaction, and this is the same scenario
  // instance selected from the board.
  await page.addStyleTag({ content: '.dev-perf { display: none !important; }' });
  await wait(() => !!window.__powderhoundsFixture && !!document.querySelector('[data-act="interact"]'));
  await pressPad(0);
  await wait(() => window.__powderhounds.state.lifts['summit-express'].passengers.some((p) => p.rider === 'lead'));
  assert.equal((await state()).moxie.shuttle, true);
  await wait(() => {
    const ride = window.__powderhounds.state.lifts['summit-express'].passengers.find((p) => p.rider === 'lead');
    return ride?.elapsed >= 7;
  });
  assert.equal((await state()).guests.length, 0);
  await shot('first_tracks_first_chair');
  await wait(() => window.__powderhounds.state.dayOff.stage === 'choose-line');
  assert.equal((await state()).moxie.aboard, false);
  console.log('First chair and tracked shuttle reunion verified');
  await installRunDriver();
  await pick('Homeward', '[data-act="day-line"][data-id="homeward"]');
  await wait(() => window.__powderhounds.state.dayOff.line === 'homeward');

  await switchPad('moxie');
  await switchPad('lead');
  const startingCamera = await page.evaluate(() => window.__powderhounds.leadCamera.mode);
  await tapPad(11);
  await wait((mode) => window.__powderhounds.leadCamera.mode !== mode, startingCamera);
  for (let i = 0; i < 3 && await page.evaluate(() => window.__powderhounds.leadCamera.mode) !== 'follow'; i++) {
    await tapPad(11);
  }
  assert.equal(await page.evaluate(() => window.__powderhounds.leadCamera.mode), 'follow');
  console.log('Xbox character switching and R3 camera cycle verified');

  await page.keyboard.press('KeyM');
  await wait(() => window.__powderhounds.view === 'ops');
  const mapMode = await page.evaluate(() => window.__powderhounds.map.mode);
  await page.keyboard.press('KeyP');
  await wait((mode) => window.__powderhounds.map.mode !== mode, mapMode);
  await page.keyboard.press('KeyP');
  await wait((mode) => window.__powderhounds.map.mode === mode, mapMode);
  await page.keyboard.press('KeyM');
  await wait(() => window.__powderhounds.view === 'field');
  console.log('Classic and Dimensional operations maps verified');

  const lip = await page.evaluate(async () => {
    const { ITINERARIES } = await import(new URL('src/sim/resort.ts', location.href).href);
    const { NATURAL_FEATURES } = await import(new URL('src/sim/natural-features.ts', location.href).href);
    const f = NATURAL_FEATURES.find((entry) => entry.id === 'homeward-roll');
    const targets = ITINERARIES[0].approach.slice(1, -4);
    const runup = { x: f.lip.x - f.forward.x * 47, y: f.lip.y - f.forward.y * 47 };
    targets.push(runup);
    const driver = window.dayOffDrive;
    let active = null;
    driver.keys = 'navigate';
    driver.setup = (sim) => {
      const gap = (p) => Math.hypot(p.x - sim.state.player.pos.x, p.y - sim.state.player.pos.y);
      if (!active || gap(active) < (active === runup ? 10 : 30)) {
        if (active === runup) {
          driver.setup = (sim) => {
            const { pos, ride } = sim.state.player;
            const reach = (f.lip.x - pos.x) * f.forward.x + (f.lip.y - pos.y) * f.forward.y;
            const x = f.lip.x + f.forward.x * 9 - pos.x;
            const y = f.lip.y + f.forward.y * 9 - pos.y;
            const d = Math.max(1, Math.hypot(x, y));
            sim.setMoveInput(reach > 2.5 ? { x: x / d, y: y / d } : f.forward);
            const check = ride && !ride.air && reach > 8 && ride.speed > 49;
            sim.setBrake(check, check ? 0.3 : 0);
          };
          driver.setup(sim);
          driver.keys = 'side-hit';
          return;
        }
        active = targets.shift();
        if (!active) return;
        sim.setMoveTarget(active);
      }
      sim.strideToward(active);
    };
    return f;
  });
  await freezeOn('airtime');
  await wait(() => (window.__powderhounds.state.dayOff.current?.distance ?? 0) > 400);
  if (process.env.DAY_OFF_VIDEO === '1') {
    await wait(() => window.dayOffDrive.keys === 'side-hit');
    await recordClip('first_tracks_lead_jump');
  }
  const perf = await page.evaluate(() => ({
    field: window.__powderhounds.fieldPerformance,
    map: window.__powderhounds.map.gpu,
  }));
  console.log(JSON.stringify({ frameMs: perf.field.frameMs, sceneMs: perf.field.updateMs,
    simulationMs: perf.field.simulationMs, follow: perf.field.chase?.active, gpu: perf.map }));
  await freezeShot('first_tracks_lead_airborne');
  const beforeLanding = (await state()).player.ride;
  assert.equal(beforeLanding.air.feature, lip.id);
  await freezeOn('landing');
  await freezeShot('first_tracks_lead_landing');
  assert.equal((await state()).player.ride.tumbles, beforeLanding.tumbles);
  assert.equal(await page.evaluate(() => window.dayOffDrive.rideEvent), 'land');
  console.log('Lead launch and clean landing verified');
  await endClip();
  const guestsBeforeFirstResult = (await state()).guests.length;
  await resume();

  await switchPad('moxie');
  await page.evaluate((feature) => {
    const before = { x: feature.lip.x - feature.forward.x * 34, y: feature.lip.y - feature.forward.y * 34 };
    let staged = false;
    window.dayOffDrive.setup = (sim) => {
      if (!staged) {
        // Same initial position and heading as the deterministic physics test.
        // No jump or run statistic is set by the fixture.
        sim.state.moxie.pos = before;
        sim.state.moxie.facing = feature.forward;
        Object.assign(sim.state.control.moxie, {
          heading: Math.atan2(feature.forward.y, feature.forward.x), speed: 0, velocity: { x: 0, y: 0 },
        });
        staged = true;
      }
      sim.setDogInput(feature.forward);
    };
  }, lip);
  await freezeOn('dogAir');
  await freezeShot('first_tracks_moxie_bounding');
  await freezeOn('dogLand');
  await freezeShot('first_tracks_moxie_landing');
  assert.ok((await state()).control.moxie.speed > 20);
  console.log('Moxie launched, landed and kept bounding');
  await resume();
  await switchPad('lead');

  await page.evaluate(async () => {
    const { ITINERARIES } = await import(new URL('src/sim/resort.ts', location.href).href);
    let active = null;
    const targets = ITINERARIES[0].approach.slice(-3);
    window.dayOffDrive.keys = 'navigate';
    window.dayOffDrive.setup = (sim) => {
      if (sim.day.results.length) return;
      if (!active || Math.hypot(active.x - sim.state.player.pos.x, active.y - sim.state.player.pos.y) < 30) {
        active = targets.shift();
        if (!active) return;
        sim.setMoveTarget(active);
      }
      sim.strideToward(active);
    };
  });
  await wait(() => window.__powderhounds.state.dayOff.results.length === 1
    && !!document.querySelector('.day-off__score[data-score]') && !!localStorage.getItem('powderhounds.dayOff.records'));
  const result = (await state()).dayOff.results[0];
  assert.ok(result.distance > 900 && result.topSpeed > 0);
  await shot('first_tracks_run_results');
  assert.equal(guestsBeforeFirstResult, 0);
  await wait(() => window.__powderhounds.state.guests.length > 0);
  const record = await loadRecord();
  assert.ok(result.score > 0);
  assert.equal(record.lines.homeward.score, result.score);
  if (process.env.DAY_OFF_TIMBERLINE !== '0') {
    const timberline = await page.evaluate(async () => {
      const { TIMBERLINE, TIMBERLINE_APPROACH, TIMBERLINE_RETURN } = await import(new URL('src/sim/timberline.ts', location.href).href);
      const { LIFTS } = await import(new URL('src/sim/lifts.ts', location.href).href);
      return { approach: TIMBERLINE_APPROACH.slice(1, -1), line: TIMBERLINE.line, id: TIMBERLINE.id,
        exit: TIMBERLINE_RETURN, loading: LIFTS['summit-express'].base };
    });
    await pick('Ride Again', '[data-act="day-replay"]');
    await navigate([timberline.loading], { radius: 26, cap: 33 });
    await wait(() => {
      const act = window.__powderhoundsFixture.currentInteraction();
      return act?.id === 'board-lift' && act.ok;
    });
    if (await page.evaluate(() => window.__powderhounds.controller.hud)) await pressPad(1);
    await pressPad(0);
    await wait(() => window.__powderhounds.state.dayOff.stage === 'ascending');
    await resume();
    await wait(() => window.__powderhounds.state.dayOff.stage !== 'ascending');
    await pick('Hourglass Timberline', `[data-act="day-line"][data-id="${timberline.id}"]`);
    await wait((id) => window.__powderhounds.state.dayOff.line === id, timberline.id);
    await navigate([...timberline.approach, ...timberline.line.slice(1), ...timberline.exit], { radius: 30, cap: 64 });
    await page.evaluate(() => {
      window.dayOffDrive.stop = (sim) => sim.state.dayOff.lineReached && sim.state.player.pos.y > 2630;
    });
    await freezeShot('first_tracks_hourglass_timberline');
    await page.evaluate(() => { window.dayOffDrive.freeze = false; });
    await wait(() => window.__powderhounds.state.dayOff.results.length === 2);
    assert.equal((await state()).dayOff.results[1].line, timberline.id);
    assert.ok((await loadRecord()).lines[timberline.id].score > 0);
    console.log('Reboarded with public traffic and completed Hourglass Timberline');
  }
  const saved = await loadRecord();
  const runCount = (await state()).dayOff.results.length;
  await wait(() => !window.__powderhoundsFixture.checkFinishDay());
  await pick('Finish the Day', '[data-act="day-finish"]');
  await wait(() => window.__powderhounds.state.phase === 'debrief');
  assert.match(await page.locator('.debrief').innerText(), new RegExp(`${runCount}\\s*/\\s*10`));
  await shot('first_tracks_day_summary');
  const bests = page.locator('.day-off__bests');
  assert.equal(await bests.locator('tbody tr').count(), Object.keys(saved.lines).length);
  await bests.scrollIntoViewIfNeeded();
  await shot('first_tracks_personal_bests');
  await openFixture();
  await wait(() => window.__powderhounds?.state.dayOff?.stage === 'base', undefined, 180_000);
  assert.deepEqual(await loadRecord(), saved);
  const visibleBests = page.locator('.day-off__saved [data-line]');
  assert.equal(await visibleBests.count(), Object.keys(saved.lines).length);
  await shot('first_tracks_reloaded_bests');
  console.log('Passed: Xbox first chair and line selection, shuttle reunion, both maps, Lead and Moxie natural jumps, first-descent exclusivity, public traffic, measured run score, debrief and personal-best reload.');
  } else {
    await openFixture();
  }
  if (process.env.DAY_OFF_RESCUE !== '0') {
    // Controlled hazard fixture: stage both actors at a repeatable, surveyed
    // approach, at rest. The actual collision, alert and rescue are live.
    const saved = await loadRecord();
    await installRunDriver();
    await page.evaluate(async () => {
      const { newRide } = await import(new URL('src/sim/riding.ts', location.href).href);
      const sim = window.__powderhoundsFixture;
      const start = { x: 909.293089809274, y: 1910.764961545111 };
      const south = { x: 0, y: 1 };
      Object.assign(sim.state.player, { pos: start, facing: south, ride: newRide(sim.state.player.gear, start, south) });
      sim.state.moxie.pos = { x: start.x + 10, y: start.y + 40 };
      const driver = window.dayOffDrive;
      driver.setup = (sim) => sim.setMoveInput(south, { carve: null, tuck: 1 });
      driver.stop = (sim) => !!sim.state.dayOff.rescue;
    });
    await freezeShot('first_tracks_serious_incident');
    let active = await state();
    assert.equal(active.control.owner, 'moxie');
    assert.equal(active.dayOff.rescue.cause, 'tree-well');
    assert.equal(active.dayOff.results.length, 0);
    assert.match(await page.locator('[aria-label="Day Off rescue"]').innerText(), /Lead down|Bark/i);
    await page.evaluate(() => {
      const driver = window.dayOffDrive;
      driver.setup = (sim) => {
        const p = sim.state.moxie.pos;
        const at = sim.state.dayOff.rescue.at;
        const x = at.x - p.x;
        const y = at.y - p.y;
        const d = Math.max(24, Math.hypot(x, y));
        sim.setDogInput({ x: x / d, y: y / d });
      };
      driver.stop = (sim) => {
        const p = sim.state.moxie.pos;
        const at = sim.state.dayOff.rescue.at;
        return Math.hypot(p.x - at.x, p.y - at.y) < 15;
      };
      driver.freeze = false;
    });
    await freezeShot('first_tracks_moxie_indication');
    await recordClip('first_tracks_rescue');
    await resume();
    await pressPad(3);
    await wait(() => window.__powderhounds.state.dayOff.rescue.alarm?.by === 'moxie');
    console.log('Moxie indicated the Lead and Tomas acknowledged');
    await page.evaluate(() => {
      window.dayOffDrive.advance = true;
      window.dayOffDrive.stop = (sim) => sim.state.dayOff.rescue.stage === 'extricating';
    });
    await freezeShot('first_tracks_tomas_arrival');
    assert.match(await page.locator('[aria-label="Day Off rescue"]').innerText(), /clearing snow/i);
    await page.evaluate(() => {
      const driver = window.dayOffDrive;
      driver.setup = (sim) => {
        const { tomas, moxie } = sim.state;
        const x = tomas.pos.x - moxie.pos.x;
        const y = tomas.pos.y - moxie.pos.y;
        const d = Math.hypot(x, y);
        sim.setDogInput(d > 25 ? { x: x / d, y: y / d, sprint: d > 65 } : { x: 0, y: 0 });
      };
      driver.stop = (sim) => {
        const r = sim.state.dayOff.rescue;
        return r.stage === 'transport' && r.distance.sledded > 15;
      };
      driver.freeze = false;
    });
    await freezeShot('first_tracks_rescue_transport');
    active = await state();
    assert.equal(active.patient.stabilized, true);
    assert.ok(active.dayOff.rescue.times.dugOutAt !== null);
    assert.ok(active.dayOff.rescue.times.packagedAt !== null);
    await page.evaluate(() => {
      window.dayOffDrive.stop = (sim) => sim.state.dayOff.rescue.stage === 'handed-off';
      window.dayOffDrive.freeze = false;
    });
    await freezeShot('first_tracks_base_aid_station');
    assert.equal((await state()).patient.carrier, 'delivered');
    assert.match(await page.locator('[aria-label="Day Off rescue"]').innerText(), /Base Aid Station handoff/);
    assert.equal((await state()).dayOff.results.length, 0);
    assert.deepEqual(await loadRecord(), saved);
    await resume();
    await wait(() => window.__powderhounds.state.phase === 'debrief');
    await endClip();
    console.log('Live tree collision, Moxie bark, Tomas response, extraction, stabilization, packaging, sled and Base Aid Station handoff verified');
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}
