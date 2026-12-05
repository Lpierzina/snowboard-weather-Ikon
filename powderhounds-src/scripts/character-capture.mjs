#!/usr/bin/env node
// From powderhounds-src:
//   npm run dev -- --host 127.0.0.1
//   node scripts/character-capture.mjs --url http://127.0.0.1:5173/powderhounds/
// Omit --url to serve the existing ../powderhounds build. Requires Chrome and,
// for the short MP4 clips, FFmpeg (override with CHROME or FFMPEG).
// POWDERHOUNDS_MAP=classic|dimensional selects the same starting map as the
// existing e2e checks. The zoom and HUD remain controlled by the game.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright-core';
import { withMap } from './map-mode.mjs';
import { Player, dist, place, repoRoot, serveRepo, sleep } from './tour-check.mjs';

const { values } = parseArgs({
  options: {
    url: { type: 'string' },
    out: { type: 'string' },
    only: { type: 'string', default: 'tour,rescue' },
    'no-video': { type: 'boolean' },
    'tour-speed': { type: 'string', default: '1' },
    'rescue-speed': { type: 'string', default: '3' },
    help: { type: 'boolean' },
  },
});
if (values.help) {
  console.log('node scripts/character-capture.mjs [--url URL] [--out DIR] [--only tour,rescue,carve] [--tour-speed 1|2|3|4] [--rescue-speed 1|2|3|4] [--no-video]');
  process.exit(0);
}
const scenes = [...new Set(values.only.split(','))];
const tourSpeed = Number(values['tour-speed']);
const rescueSpeed = Number(values['rescue-speed']);
assert(scenes.every((s) => ['tour', 'rescue', 'carve'].includes(s)), '--only accepts tour, rescue, and carve');
assert([1, 2, 3, 4].includes(tourSpeed), '--tour-speed must be 1, 2, 3, or 4');
assert([1, 2, 3, 4].includes(rescueSpeed), '--rescue-speed must be 1, 2, 3, or 4');
const runId = new Date().toISOString().replaceAll(':', '-');
const out = resolve(values.out ?? join(repoRoot, 'powderhounds-src', 'e2e-output', `character-capture-${runId}`));
const viewport = { width: 1440, height: 900 };
const HOURGLASS = 'HOURGLASS-TOUR-0801';
const PATROL = 'STORMLINE-0412';
const TOE = { x: 640, y: 2250 };
const BENCH = { x: 990, y: 1790 };

class CapturePlayer extends Player {
  async press(selector) {
    // The existing check helpers snapshot the HUD immediately. Wait for its
    // next render first when the prior click changed the panel/overlay.
    await this.page.locator(selector).first().waitFor({ state: 'visible', timeout: 12000 });
    return super.press(selector);
  }
}

// Sample public state and project actor anchors; a canvas hit excludes the HUD,
// but does not prove that terrain, another actor, or foliage did not occlude it.
function viewSample(page) {
  return page.evaluate(() => {
    const h = window.__powderhounds;
    const s = h.state;
    const canvas = (x, y) => document.elementFromPoint(x, y)?.tagName === 'CANVAS';
    const frame = (pos) => {
      const { x, y } = h.project(pos);
      return { x: Math.round(x), y: Math.round(y), inFrame: x > 12 && x < innerWidth - 12 && y > 36 && y < innerHeight - 12 && canvas(x, y) && canvas(x, y - 28) };
    };
    const cue = (sel) => document.querySelector(sel)?.textContent?.replace(/\s+/g, ' ').trim() ?? null;
    const { mode, moving, facing, pos, ride } = s.player;
    return {
      phase: s.phase, shift: s.clock.shift, incident: s.clock.incident, view: h.view,
      zoom: h.camera.zoom, map: h.map.mode, software: h.map.software, renderer: h.renderer,
      rideHud: cue('#ride-turn'), patrolCamera: h.patrolCamera?.caption ?? null,
      lead: { ...frame(pos), pos, mode, moving, facing, speed: ride?.speed, lean: ride?.lean, turn: ride?.phase, intensity: ride?.intensity, grade: ride?.grade, edge: ride?.edge },
      moxie: { ...frame(s.moxie.pos), pos: s.moxie.pos, state: s.moxie.state, moving: s.moxie.moving, cue: s.moxie.cue, aboard: s.moxie.aboard },
      tomas: { ...frame(s.tomas.pos), state: s.tomas.state, cue: s.tomas.status },
      snowcat: { ...frame(s.cat.pos), state: s.cat.state, cue: s.cat.status },
      guests: s.guests.filter((g) => g.state !== 'away').map((g) => ({ ...frame(g.pos), pos: g.pos, id: g.id, kind: g.kind, state: g.state, lean: g.lean, edge: g.edge })),
      tour: s.tour && { order: s.tour.order, pace: s.tour.pace, headcount: s.tour.headcount, hold: s.tour.hold?.name },
    };
  });
}

async function screenshot(p, { before, qualify = () => true } = {}) {
  before ??= await viewSample(p.page);
  if (!qualify(before)) return null;
  const png = await p.page.screenshot({ timeout: 12000 });
  const after = await viewSample(p.page);
  return qualify(after) ? { before, after, png } : null;
}

async function saveShot(result, name, { before, after, png }) {
  const file = `${name}.png`;
  await writeFile(join(out, file), png);
  result.screenshots.push({ file, before, after });
  console.log(`  ${file} (${after.phase}, ${after.view}, zoom ${after.zoom.toFixed(2)})`);
}

async function shot(p, result, name, options) {
  const capture = await screenshot(p, options);
  if (!capture) return false;
  await saveShot(result, name, capture);
  return true;
}

// Record only a targeted gameplay window, at the browser's real wall-clock
// pacing. Repeated frames fill gaps in CDP delivery, not intervening game poses.
async function startClip(p) {
  if (values['no-video']) return null;
  const cdp = await p.page.context().newCDPSession(p.page);
  const frames = [];
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    if (Number.isFinite(metadata.timestamp)) frames.push({ jpeg: Buffer.from(data, 'base64'), time: metadata.timestamp });
    void cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });
  try {
    await cdp.send('Page.startScreencast', { format: 'jpeg', quality: 78, maxWidth: 1200, maxHeight: 750 });
    return { cdp, frames };
  } catch (error) {
    await cdp.detach().catch(() => {});
    throw error;
  }
}

async function finishClip(clip, result, name) {
  if (!clip) return;
  const { cdp, frames } = clip;
  await cdp.send('Page.stopScreencast').catch(() => {});
  await cdp.detach().catch(() => {});
  if (!name || frames.length < 2) {
    if (name) result.notes.push(`${name}: fewer than two browser frames, no video saved.`);
    return;
  }
  const file = `${name}.mp4`;
  const fps = 20;
  const start = frames[0].time;
  const duration = frames.at(-1).time - start;
  function* pacedFrames() {
    let j = 0;
    for (let i = 0; i <= duration * fps; i++) {
      while (j + 1 < frames.length && frames[j + 1].time <= start + i / fps) j++;
      yield frames[j].jpeg;
    }
  }
  const encoder = spawn(process.env.FFMPEG ?? 'ffmpeg', [
    '-hide_banner', '-loglevel', 'error', '-y', '-f', 'image2pipe', '-framerate', String(fps), '-vcodec', 'mjpeg', '-i', 'pipe:0',
    '-vf', 'pad=ceil(iw/2)*2:ceil(ih/2)*2', '-c:v', 'libx264', '-preset', 'fast', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', join(out, file),
  ], { stdio: ['pipe', 'ignore', 'inherit'] });
  const [status] = await Promise.all([once(encoder, 'close'), pipeline(Readable.from(pacedFrames()), encoder.stdin)]);
  assert.equal(status[0], 0, `FFmpeg failed encoding ${file}`);
  result.clips.push({ file, receivedFrames: frames.length, durationSeconds: Number(duration.toFixed(2)), encodeFps: fps });
  console.log(`  ${file} (${duration.toFixed(1)} s, ${frames.length} delivered frames)`);
}

function framePacing(page, milliseconds = 2200) {
  return page.evaluate((milliseconds) => new Promise((done) => {
    const gaps = [];
    let first, previous;
    const tick = (now) => {
      first ??= now;
      if (previous !== undefined) gaps.push(now - previous);
      previous = now;
      if (now - first < milliseconds) {
        requestAnimationFrame(tick);
      } else {
        gaps.sort((a, b) => a - b);
        const q = (fraction) => Number(gaps[Math.ceil(gaps.length * fraction) - 1].toFixed(2));
        done({ durationMs: Math.round(now - first), intervals: gaps.length, p50Ms: q(0.5), p95Ms: q(0.95), maxMs: q(1) });
      }
    };
    requestAnimationFrame(tick);
  }), milliseconds);
}

async function clickSnow(p, pos, button = 'left') {
  const at = await p.settle(pos);
  assert(await p.onCanvas(at), `Snow at ${Math.round(pos.x)},${Math.round(pos.y)} was not clickable`);
  await p.page.mouse.click(at.x, at.y, { button });
}

const guestsInFrame = (f) => f.guests.filter((g) => g.inFrame);
const turns = (f, kind) => guestsInFrame(f).filter((g) => g.kind === kind && g.state === 'skiing' && Math.abs(g.lean) >= 0.15);
const leadTurns = (f) => f.lead.mode === 'ski' && f.lead.inFrame && f.lead.speed >= 12 && Math.abs(f.lead.lean) >= 0.15;
const dogFollows = (f) => f.moxie.inFrame && f.moxie.state === 'heel' && f.moxie.moving && !f.moxie.aboard;
const mixedTurns = (f) => turns(f, 'ski').length > 0 && turns(f, 'board').length > 0;

async function tour(p, result) {
  const { page } = p;
  await p.setView('ops');
  await p.openSheet();
  await p.press('[data-act="tour-preset"][data-id="upper-entry"]');
  for (const [tool, x, y] of [['cliff', 280, 1140], ['no-entry', 297, 1915], ['no-entry', 618, 2460], ['no-entry', 2760, 3022]]) {
    await place(p, tool, { x, y });
  }
  if ((await p.info()).tools.tool !== null) await p.press('[data-act="tour-tool-done"]');
  assert.equal((await p.state()).tour.guests.length, 8, 'Expected eight booked Hourglass guests');
  await shot(p, result, 'tour-operations-map');
  await p.press('[data-act="tour-meet"]');
  await p.until((s) => s.phase === 'muster', { timeout: 10, label: 'muster at Bowl Shoulder' });
  await p.setView('field');
  await p.press('[data-act="tour-beacons"]');
  await p.until((s) => s.tour.beaconsChecked, { timeout: 5, label: 'beacons checked' });
  await sleep(900);
  const stand = await shot(p, result, 'lead-standing-eight-guest-muster', {
    qualify: (f) => f.phase === 'muster' && f.lead.inFrame && !f.lead.moving && guestsInFrame(f).length === 8,
  });
  if (!stand) {
    result.notes.push('At muster, the Lead and all eight guests were not simultaneously confirmed in clear frame.');
    await shot(p, result, 'bowl-shoulder-muster');
  }
  result.performance = {
    note: 'Browser requestAnimationFrame pacing at the standing eight-guest muster, no screenshots or recording during the sample; not an isolated animation or GPU benchmark.',
    ...await framePacing(page),
  };
  await p.press('[data-act="tour-lead-out"]');
  await p.dismissHint();

  const wants = [
    ['lead-turning', leadTurns],
    ['eight-guests-ski-and-board-turns', (f) => f.tour?.order === 'follow' && guestsInFrame(f).length === 8 && mixedTurns(f)],
    ['moxie-following-tour', dogFollows],
  ];
  const captured = new Set();
  let best = null, fallback = null, clip = null, clipStart, last;
  let clipDone = false;
  let nextCommand = 0;
  // With the default 1x descent, software WebGL may need extra wall time to
  // reach the first steep, turning section.
  const deadline = Date.now() + 180000;
  try {
    while (Date.now() < deadline) {
      const previous = last;
      const f = last = await viewSample(page);
      if (f.phase !== 'tour') break;
      const movingWithLead = previous && guestsInFrame(f).filter((g) => {
        const from = previous.guests.find((b) => b.id === g.id);
        return g.state === 'skiing' && from && dist(g.pos, from.pos) > 0.6;
      }).length >= 5;
      if (f.tour.order === 'follow' && f.lead.speed >= 12 && movingWithLead && !clipDone && !clip && !values['no-video']) {
        clip = await startClip(p);
        clipStart = Date.now();
      }
      if (clip && Date.now() - clipStart >= 8500) {
        const complete = clip;
        clip = null;
        clipDone = true;
        // Encode asynchronously so a held group can still receive Follow Me.
        result.pendingVideo = finishClip(complete, result, 'hourglass-riding').catch((e) => result.errors.push(e.message));
      }
      const skiers = turns(f, 'ski').length;
      const boards = turns(f, 'board').length;
      const count = guestsInFrame(f).length;
      const score = count * 20 + skiers + boards + (skiers && boards ? 8 : 0) + (f.tour.order === 'follow' ? 3 : 0);
      if (!best || score > best.score) best = { score, inFrame: count, order: f.tour.order, skiers, boards };
      for (const [name, predicate] of wants) {
        if (captured.has(name) || !predicate(f)) continue;
        if (await shot(p, result, name, { qualify: predicate })) captured.add(name);
        break;
      }
      if (!captured.has('eight-guests-ski-and-board-turns') && skiers && boards && score > (fallback?.score ?? 0)) {
        const candidate = await screenshot(p, { qualify: (frame) => guestsInFrame(frame).length >= count && mixedTurns(frame) });
        if (candidate) fallback = { count, score, candidate };
      }
      if (captured.size === wants.length && (clipDone || values['no-video'])) break;
      if (Date.now() >= nextCommand) {
        const s = await p.state();
        const info = await p.info();
        if (s.phase !== 'tour') break;
        if (!s.tour.crest) {
          if (s.tour.order === 'hold' && s.tour.hold?.gathered >= s.tour.hold?.of) await p.follow();
          else if (s.tour.order === 'follow' && s.tour.guests.some((g) => g.trouble === 'hesitating')) await p.follow();
          else if (s.tour.order === 'follow' && !info.controls.riding) await p.go();
        }
        nextCommand = Date.now() + 340;
      }
      await sleep(65);
    }
  } finally {
    if (clip) await finishClip(clip, result, 'hourglass-riding');
    await result.pendingVideo;
    delete result.pendingVideo;
  }
  result.turnOpportunity = best;
  if (!captured.has('eight-guests-ski-and-board-turns') && fallback) await saveShot(result, `ski-and-board-turns-${fallback.count}-guests-confirmed`, fallback.candidate);
  if (!values['no-video'] && !result.clips.length) result.notes.push('No qualifying footage with the group moving alongside the Lead.');
  if (captured.size < wants.length) result.lastState = last;
  for (const [name] of wants) if (!captured.has(name)) result.notes.push(`${name}: not confirmed by state samples bracketing the same screenshot.`);
}

async function rescue(p, result) {
  const { page } = p;
  await p.setView('ops');
  await p.press('[data-act="stage"][data-staged="1"]');
  await p.press('[data-act="head-out"]');
  await p.until((s) => s.phase === 'opening', { timeout: 10, label: 'opening' });
  await p.setView('field');
  await p.dismissHint();
  await page.keyboard.down('d');
  try {
    const following = await p.until(async () => dogFollows(await viewSample(page)), { timeout: 2, every: 60, label: 'Moxie moving at heel' }).catch(() => null);
    if (following) await shot(p, result, 'moxie-following-lead-at-the-hut', { qualify: dogFollows });
  } finally {
    await page.keyboard.up('d');
  }
  const { snowmobile } = await p.state();
  assert(await p.moveTo(snowmobile.pos, 40, 25), 'Could not reach the snowmobile');
  await p.interact();
  await p.until((s) => s.player.mode === 'snowmobile', { timeout: 10, label: 'snowmobile mounted' });
  if (!(await p.visible('[data-act="report"]'))) await p.press('[data-act="tracker-toggle"]');
  await p.press('[data-act="report"]');
  await p.press('[data-act="dialog-ok"]');
  await p.until((s) => s.phase === 'incident', { timeout: 70, label: 'Hourglass dispatch' });
  await p.setView('ops');
  await p.pressMap(TOE);
  await p.press('[data-act="landmark-waypoint"]');
  await p.closePanel();
  await p.go();
  await p.until((s) => dist(s.player.pos, TOE) < 70, { timeout: 160, label: 'ride to Hourglass Toe' });
  await p.setView('field');
  await p.interact();
  await p.until((s) => s.player.mode === 'foot', { timeout: 8, label: 'dismounted at the toe' });
  for (const target of [TOE, { x: 560, y: 2185 }, { x: 500, y: 2080 }]) {
    assert(await p.moveTo(target, 20, 35), 'Could not follow the path onto the debris');
  }

  const area = (await p.state()).incident.searchArea.center;
  const offsets = [[0, 0], [0, 190], [0, -190], [120, 90], [-120, -90]];
  const searchStates = ['ranging', 'clue', 'interest'];
  const dogWorking = (f) => f.moxie.inFrame && searchStates.includes(f.moxie.state);
  let searched = false;
  let recorded = false;
  for (const [dx, dy] of offsets) {
    const target = { x: area.x + dx, y: area.y + dy };
    const ready = await p.until((s) => s.moxie.state === 'heel' && s.moxie.stamina >= 30, { timeout: 70, label: 'Moxie ready' });
    if (dist(ready.player.pos, target) > 280 || !(await p.onCanvas(await p.project(target)))) {
      assert(await p.moveTo(target, 175, 45), 'Could not approach the search sector');
    }
    let clip = !recorded ? await startClip(p) : null;
    let clipMayBeSaved = false;
    try {
      await p.tool('moxie-search');
      await page.waitForSelector('.hintline--target', { timeout: 4000 });
      await clickSnow(p, target);
      await p.until((s) => s.moxie.sends > ready.moxie.sends, { timeout: 5, label: 'Moxie sent' });
      clipMayBeSaved = true;
      if (!searched || clip) {
        const clipEnd = Date.now() + 7500;
        const limit = Date.now() + 17000;
        while (Date.now() < limit) {
          const sample = await viewSample(page);
          if (!searched && dogWorking(sample)) {
            searched = await shot(p, result, 'moxie-working-the-debris', { before: sample, qualify: dogWorking });
          }
          if (!searchStates.includes(sample.moxie.state)) break;
          if (clip && Date.now() >= clipEnd) {
            const complete = clip;
            clip = null;
            await finishClip(complete, result, 'moxie-searching');
            recorded = result.clips.some((entry) => entry.file === 'moxie-searching.mp4');
          }
          if (searched && !clip) break;
          await sleep(100);
        }
      }
    } finally {
      if (clip) {
        await finishClip(clip, result, clipMayBeSaved ? 'moxie-searching' : null);
        recorded = result.clips.some((entry) => entry.file === 'moxie-searching.mp4');
      }
    }
    const s = await p.until((s) => ['alert', 'heel', 'recovering'].includes(s.moxie.state), { timeout: 70, label: 'Moxie finishes her sweep' });
    if (s.moxie.state === 'alert') break;
  }
  if (!searched) result.notes.push('Moxie working the search was not confirmed in frame around a screenshot.');
  const alerted = (await p.state()).search.markers.find((m) => m.kind === 'alert');
  assert(alerted, 'Moxie did not alert on any of the public search sectors');
  if (!(await viewSample(page)).moxie.inFrame) await p.moveTo(alerted.center, 160, 35);
  if (!(await shot(p, result, 'moxie-alert-on-debris', { qualify: (f) => f.moxie.inFrame && f.moxie.state === 'alert' }))) {
    result.notes.push('Moxie alerted, but her field position was not confirmed in clear frame.');
    await shot(p, result, 'moxie-alert-hud-and-search-area');
  }
  assert(await p.moveTo(alerted.center, 12, 45), 'Could not reach Moxie’s alert area');
  assert(await p.homeIn(), 'Could not confirm a probe strike using the HUD readings');
  await p.tool('snowcat');
  await p.until((s) => s.cat.state !== 'parked', { timeout: 8, label: 'Ines called with the snowcat' });
  const atStrike = await p.until((s) => s.tomas.state === 'on-scene' && /Digging with you/i.test(s.tomas.status), { timeout: 55, label: 'Tomas assisting at the strike' });
  // Take a few steps sideways so the Lead does not hide Tomas and the probe
  // flag. Tomas stays on the confirmed strike when the Lead steps away.
  const strike = atStrike.search.strike;
  if (strike) await p.moveTo({ x: strike.x + (strike.x < 400 ? 72 : -72), y: strike.y + 12 }, 14, 12).catch(() => false);
  if (!(await shot(p, result, 'tomas-at-the-probe-strike', { qualify: (f) => f.tomas.inFrame && f.lead.inFrame }))) {
    result.notes.push('Tomas reached the strike, but both field actors could not be confirmed in clear frame.');
    await shot(p, result, 'tomas-digging-crew-status');
  }

  // Return via the toe and trail. Frame the snowcat and use Ines's crew card
  // to identify who is operating it.
  for (const target of [{ x: 560, y: 2185 }, TOE, { x: 770, y: 2232 }, { x: 905, y: 2080 }, BENCH]) {
    assert(await p.moveTo(target, 25, 45), 'Could not take Toe Trail to Bowl Bench');
  }
  await p.until((s) => s.cat.state === 'waiting', { timeout: 120, label: 'Ines waiting at Bowl Bench' });
  const { cat } = await p.state();
  assert(await p.moveTo(cat.pos, 95, 30), 'Could not approach the waiting snowcat');
  await page.locator('.member[data-key="ines"]').hover();
  await sleep(500);
  if (!(await shot(p, result, 'ines-at-bowl-bench-snowcat', { qualify: (f) => f.snowcat.inFrame && f.snowcat.state === 'waiting' }))) {
    result.notes.push('The snowcat reached Bowl Bench, but its field position was not confirmed in clear frame.');
    await shot(p, result, 'ines-waiting-crew-status');
  }
  result.notes.push('Ines evidence covers her snowcat and crew status/Patrol Camera; it does not verify a separate field actor.');
}

async function carve(p, result) {
  const { page } = p;
  await p.setView('field');
  // Drive the normal analogue steering path; keep the stick ahead of the
  // heading during the screenshot so the turn doesn't end at a fixed compass key.
  await page.evaluate(() => {
    const pad = window.capturePad = { index: 0, connected: true, axes: [0, 0, 0, 0], buttons: [] };
    Object.defineProperty(navigator, 'getGamepads', { configurable: true, value: () => [pad] });
  });
  const steer = (offset, steering = true) => page.evaluate(({ offset, steering }) => {
    cancelAnimationFrame(window.captureSteering);
    const { facing } = window.__powderhounds.state.player;
    const initial = Math.atan2(facing.y, facing.x);
    const pointStick = () => {
      const { facing } = window.__powderhounds.state.player;
      const heading = Math.atan2(facing.y, facing.x);
      const turned = Math.atan2(Math.sin(heading - initial), Math.cos(heading - initial));
      const angle = initial + Math.max(-1.65, Math.min(1.65, turned + offset));
      window.capturePad.axes.splice(0, 2, Math.cos(angle), Math.sin(angle));
      window.captureSteering = requestAnimationFrame(pointStick);
    };
    if (steering) pointStick();
    else window.capturePad.axes.splice(0, 2, 0, 0);
  }, { offset, steering });
  const carving = (f) => f.lead.inFrame && f.lead.turn === 'carve' && f.lead.intensity >= 0.34 && f.lead.grade > 0;
  result.turnSamples = [];
  try {
    for (const [station, offset] of [['powder', 0.7], ['groomed', -0.7]]) {
      await page.keyboard.press(station === 'powder' ? '4' : '1');
      await p.until((s) => s.playground?.station === station, { timeout: 5, label: `${station} station` });
      await steer(0);
      // The ski turn model only reaches the deep-carve pose at speed.
      await p.until((s) => s.player.ride?.speed >= 78, { timeout: 55, label: 'building carve speed' }).catch(() => null);
      await steer(offset);
      let peak = null;
      const end = Date.now() + 10000;
      while (Date.now() < end) {
        const frame = await viewSample(page);
        if (!peak || frame.lead.intensity > peak.intensity) peak = frame.lead;
        if (await shot(p, result, 'lead-carving-in-practice', { before: frame, qualify: carving })) return;
        await sleep(25);
      }
      result.turnSamples.push({ station, peak });
      await steer(0, false);
    }
  } finally {
    await steer(0, false);
  }
  result.notes.push('Sustained carve was not confirmed by state samples bracketing the same screenshot.');
}

async function capture(browser, url, scenario, result) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  let page;
  try {
    page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror', (e) => result.errors.push(e.message));
    page.on('console', (m) => { if (m.type() === 'error') result.errors.push(m.text()); });
    page.on('response', (r) => { if (r.status() >= 400) result.errors.push(`${r.status()} ${r.url()}`); });
    const target = new URL(url);
    target.searchParams.delete('fixture');
    target.searchParams.set('seed', scenario === 'tour' ? HOURGLASS : scenario === 'rescue' ? PATROL : 'RIDING-PLAYGROUND');
    target.searchParams.set('speed', String(result.speed));
    result.url = withMap(target.toString());
    await page.goto(result.url, { waitUntil: 'commit', timeout: 30000 });
    // Let the game's own hook signal readiness. Waiting for the browser's
    // load event can time out first on software rendering or a cold Vite run.
    await page.waitForFunction(() => window.__powderhounds && !document.getElementById('boot'), null, { timeout: 60000 });
    const p = new CapturePlayer(page, await context.newCDPSession(page), null, scenario, false);
    if (scenario === 'carve') return await carve(p, result);
    await p.press('#start-patrol');
    await p.press('.overlay--board [data-act="close-overlay"]');
    await page.locator('.overlay--board').waitFor({ state: 'hidden' });
    await ({ tour, rescue })[scenario](p, result);
  } catch (error) {
    result.lastState = await (page ? viewSample(page).catch(() => null) : null);
    throw error;
  } finally {
    await context.close();
  }
}

await mkdir(out, { recursive: true });
const local = values.url ? null : await serveRepo();
const url = new URL(values.url ?? local.origin);
if (url.pathname === '/') url.pathname = '/powderhounds/';
const hardware = process.env.POWDERHOUNDS_GPU === 'hardware';
const report = { viewport, gpu: hardware ? 'hardware requested' : 'SwiftShader', scenarios: {} };
let browser;
try {
  browser = await chromium.launch({
    executablePath: process.env.CHROME ?? '/usr/local/bin/google-chrome',
    args: hardware ? ['--enable-gpu', '--ignore-gpu-blocklist'] : ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
  });
  report.browser = browser.version();
  for (const scenario of scenes) {
    // The existing quarter-speed QA option lets a screenshot straddle a brief
    // loaded edge on software rendering. The clip and physics are still live.
    const result = report.scenarios[scenario] = { speed: scenario === 'tour' ? tourSpeed : scenario === 'rescue' ? rescueSpeed : 0.25, screenshots: [], clips: [], errors: [], notes: [] };
    console.log(`${scenario} (${result.speed}x):`);
    try {
      await capture(browser, url, scenario, result);
    } catch (error) {
      result.errors.push(error.message);
    }
    for (const note of result.notes) console.log(`  note: ${note}`);
    for (const error of result.errors) console.error(`  error: ${error}`);
  }
} finally {
  await browser?.close();
  local?.server.close();
  await writeFile(join(out, 'capture-report.json'), `${JSON.stringify(report, null, 2)}\n`);
}
console.log(`Capture report: ${join(out, 'capture-report.json')}`);
if (Object.values(report.scenarios).some((s) => s.errors.length)) process.exitCode = 1;
