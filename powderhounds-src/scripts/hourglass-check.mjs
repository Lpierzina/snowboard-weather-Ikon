// The Hourglass Traverse check: plays the advanced tour in the built game in system Chrome,
// on a desktop viewport with mouse and keyboard and on a phone-sized viewport with touch only,
// and asserts on what a player can see. The browser, the player and the ride come from
// tour-check.mjs: this file only knows what is different about the Hourglass.
//
//   node scripts/hourglass-check.mjs                       serve the repo root, run every scenario
//   node scripts/hourglass-check.mjs --only route-a,closed some of them (see SCENARIOS below)
//   node scripts/hourglass-check.mjs --url http://localhost:5199/powderhounds/   use a running server
//   node scripts/hourglass-check.mjs --speed 1             real-time pacing (default 3)
//
// Every scenario is a seed and a Lead who makes the same choices each time. Nothing is forced
// inside the game: a guest goes over the cliff band because nobody marked it, and nobody is
// hurt on a line that was marked and ridden with care.
//
// The phone scenarios never send a key or a mouse event. This is Chrome's touch emulation on a
// desktop machine. It is not a phone.

import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { CHROME, Check, DISCLAIMER, SPEED, alertChecks, arg, callCat, closing, dist, groupStayed, inside, open, outDir, place, repoRoot, ride, serveRepo, sleep, stabilise } from './tour-check.mjs';

const ONLY = arg('only', null);
const SEED = 'HOURGLASS-TOUR-0801';
const KESTREL_SEED = 'KESTREL-TOUR-0601';
const LOADED_SEED = 'HOURGLASS-TOUR-LOADED';
const CLOSED_SEED = 'HOURGLASS-TOUR-CLOSED';
const FIVE_SEED = 'HOURGLASS-TOUR-FIVE';
const PREFIX = 'hourglass';

// The places the brief names, where the resort has always had them.
const PLACES = {
  'Bowl Shoulder': { x: 1200, y: 540 },
  'North Bowl': { x: 1180, y: 1080 },
  'Rope Gate': { x: 660, y: 1335 },
  'Hourglass Gully': { x: 400, y: 1010 },
  'Hourglass Toe': { x: 640, y: 2250 },
  'Spruce Line': { x: 1320, y: 2262 },
  'Tower Three': { x: 1680, y: 2540 },
  'Cache Cutoff': { x: 2300, y: 2490 },
  'Spruce Glades': { x: 2590, y: 2800 },
  'Glades Runout': { x: 2150, y: 3625 },
  'Base Lodge': { x: 1450, y: 4500 },
  'Base Aid Station': { x: 1930, y: 4460 },
};
const AID = { x: 1880, y: 4392 };
// Hourglass Gully, as the resort draws it.
const GULLY = [
  { x: 200, y: 720 },
  { x: 520, y: 660 },
  { x: 640, y: 900 },
  { x: 600, y: 1225 },
  { x: 625, y: 1440 },
  { x: 665, y: 1850 },
  { x: 610, y: 2200 },
  { x: 330, y: 2262 },
  { x: 190, y: 1900 },
  { x: 255, y: 1500 },
  { x: 235, y: 1220 },
  { x: 140, y: 960 },
];
const inGully = (q) => inside(q, GULLY);

// Where the guide's notes say the hazards are. A marker within reach of one tells the group about it.
const HAZARDS = {
  'west-pocket': { tool: 'cliff', pos: { x: 280, y: 1140 } },
  'apron-trap': { tool: 'no-entry', pos: { x: 297, y: 1915 } },
  'toe-wells': { tool: 'no-entry', pos: { x: 618, y: 2460 } },
  'lane-wells': { tool: 'no-entry', pos: { x: 2760, y: 3022 } },
};
const DEBRIEF_HEADINGS = ['Guests accounted for', 'Leadership decisions', 'Route chosen', 'Regroup decisions', 'Separation incidents', 'Rescue outcomes', 'Guest experience'];
const ROSTER_WORDS = ['With group', 'Falling behind', 'Separated', 'Needs assistance', 'At lodge', 'At aid station'];

const hook = (p, name) => p.page.evaluate((n) => window.__powderhounds[n](), name);

// --- the briefing, the plan and the top --------------------------------------------

async function board(p, check, plan) {
  const page = p.page;
  const b = await page.evaluate(() => ({
    title: document.getElementById('board-title')?.textContent ?? '',
    seeds: Array.from(document.querySelectorAll('.board__seeds:not(.board__seeds--qa) .seed')).map((el) => ({ code: el.querySelector('code')?.textContent ?? '', pressed: el.getAttribute('aria-pressed') === 'true', text: (el.textContent ?? '').replace(/\s+/g, ' ').trim() })),
    fiction: document.querySelector('.board__fiction')?.textContent?.replace(/\s+/g, ' ').trim() ?? '',
    text: document.querySelector('.overlay--board')?.textContent?.replace(/\s+/g, ' ') ?? '',
  }));
  const s = await p.state();
  const info = await p.info();
  check.ok(info.seed === plan.seed && s.tour?.tourId === 'hourglass' && s.phase === 'briefing', `The link starts The Hourglass Traverse on seed ${plan.seed}`, info.seed);
  check.ok(/The Hourglass Traverse/.test(b.title), 'The briefing is headed The Hourglass Traverse', b.title);
  const codes = b.seeds.map((x) => x.code);
  check.ok(b.seeds.length === 4 && ['STORMLINE-0412', 'CLEARING-0907', KESTREL_SEED, SEED].every((c) => codes.includes(c)), 'The briefing selector offers Stormline, Clearing, Kestrel to the Cache and The Hourglass Traverse', codes.join(', '));
  const pressed = b.seeds.filter((x) => x.pressed);
  if (plan.seed === SEED) check.ok(pressed.length === 1 && pressed[0].code === SEED && /Advanced/.test(pressed[0].text), 'The seed link preselects it, marked Advanced', pressed.map((x) => x.text).join(' | '));
  check.ok(s.tour.guests.length === plan.guests && plan.guests >= 5 && plan.guests <= 10 && new RegExp(`${plan.guests} guests`).test(b.text), `The briefing says how many guests are booked: ${plan.guests}`);
  check.ok(/Moxie/.test(b.text) && /Tomas/.test(b.text) && /Ines/.test(b.text) && /You are the Lead/.test(b.text), 'It names the cast: the Lead, Moxie at the rear, Tomas on call, Ines with the snowcat');
  check.ok(/outside the resort/i.test(b.text) && /nothing on this board says it is safe/i.test(b.text) && /turning round is a result/i.test(b.text), 'It says the gully is outside the resort, that nothing calls it safe, and that turning round is a result');
  check.ok(DISCLAIMER.test(b.fiction), 'The fictional-game disclaimer is on the briefing', b.fiction);
  check.ok(s.guests.every((g) => g.state === 'away') && s.player.mode !== 'ski', 'Nobody is on the hill yet: the group is met at Bowl Shoulder, after the plan');
  await p.shot('briefing');
  await p.press('[data-act="close-overlay"]');
  await page.waitForFunction(() => !document.querySelector('.overlay--board') && window.__powderhounds.view === 'ops', null, { timeout: 8000 });
  await page.waitForFunction(() => Math.abs(window.__powderhounds.camera.blend - 1) < 0.01, null, { timeout: 15000 });
}

const gatesOnScreen = (p) => p.page.evaluate(() => Array.from(document.querySelectorAll('#tour-gates .gate')).map((el) => ({ id: el.getAttribute('data-gate'), open: el.getAttribute('data-open') === 'true', text: (el.textContent ?? '').replace(/\s+/g, ' ').trim() })));

/** Control work on North Bowl: the existing Ridge Cannon, Tomas's recheck, and the reopen. It is the way to the Rope Gate. */
async function openNorthBowl(p, check) {
  const page = p.page;
  if (p.touch) await p.openSheet();
  await p.press('.sector[data-zone="north-bowl"]');
  await page.waitForSelector('.panel--zone', { timeout: 5000 });
  if (p.touch) await p.openSheet();
  await p.press('[data-act="zone"][data-action="cannon"]');
  await page.waitForSelector('.overlay--dialog', { timeout: 3000 }).catch(() => {});
  const dialog = (await p.text('.overlay--dialog')) ?? '';
  check.ok(/Ridge Cannon/.test(dialog) && /North Bowl/.test(dialog), 'The Ridge Cannon works North Bowl, inside the resort, as it does on patrol', dialog.slice(0, 120));
  await p.press('[data-act="dialog-ok"]');
  let s = await p.until((x) => x.cannonCooldown > 0, { timeout: 20, label: 'cannon fired' });
  await p.simWait(4);
  if (p.touch) await p.openSheet();
  await p.press('[data-act="zone"][data-action="tomas"]');
  s = await p.until((x) => x.zones['north-bowl'].status === 'rechecked', { timeout: 300, label: "Tomas's recheck of North Bowl" });
  if (p.touch) await p.openSheet();
  await p.press('[data-act="zone"][data-action="reopen"]');
  s = await p.until((x) => x.zones['north-bowl'].status === 'open', { timeout: 10, label: 'North Bowl open' });
  await p.simWait(1);
  s = await p.state();
  check.ok(s.zones['north-bowl'].status === 'open' && s.zones.hourglass.status !== 'open' && !s.zones.hourglass.released, 'North Bowl is open after the shot and the recheck. Hourglass Gully is exactly as it was: the cannon did nothing to it', `Hourglass Gully: ${s.zones.hourglass.status}`);
  await p.closePanel();
}

async function planning(p, check, plan) {
  const page = p.page;
  await page.waitForSelector('#tour-gates', { state: 'attached', timeout: 8000 }).catch(() => {});
  if (p.touch) await p.openSheet();
  let s = await p.state();
  const panel = (await p.text('.panel')) ?? '';
  check.ok(/Read the conditions/.test(panel) && /fictional game model/i.test(panel), 'The plan opens on the conditions, labelled as a fictional game model');
  let gates = await gatesOnScreen(p);
  check.ok(gates.length === 2 && gates.some((g) => g.id === 'rope-gate') && gates.some((g) => g.id === 'upper-entry'), 'Both ways in are listed with whether they are open: the Rope Gate and the upper entry', gates.map((g) => `${g.text.slice(0, 60)}`).join(' | '));
  if (plan.gatesClosed) check.ok(gates.every((g) => !g.open && /closed/i.test(g.text)), 'Today both gates are posted closed');
  else check.ok(!gates.find((g) => g.id === 'rope-gate').open && /North Bowl/.test(gates.find((g) => g.id === 'rope-gate').text) && gates.find((g) => g.id === 'upper-entry').open, 'The Rope Gate is shut while North Bowl is closed: it is reached through the bowl. The upper entry is posted open');
  if (plan.loaded) check.ok(/slab|crack/i.test(panel), 'The loaded morning is on the board before anything is decided', panel.match(/[^.]*(slab|crack)[^.]*\./i)?.[0] ?? '');

  // The gully itself: out of bounds, and nothing in the kit changes that.
  await p.press('.sector[data-zone="hourglass"]');
  await page.waitForSelector('.panel--zone', { timeout: 5000 });
  if (p.touch) await p.openSheet();
  const zone = (await p.text('.panel--zone')) ?? '';
  const cannon = await p.box('.panel--zone [data-act="zone"][data-action="cannon"]');
  check.ok(/Outside the resort/.test(zone) && /never swept/i.test(zone) && (!cannon || cannon.disabled), 'Hourglass Gully reads as outside the resort, never controlled and never swept, and the Ridge Cannon is not offered on it', cannon ? cannon.text : 'no cannon button');
  check.ok(!/\bis safe\b(?! to say)/i.test(zone.replace(/nothing here says the gully is safe/i, '')), 'Nothing on its panel calls it safe');
  await p.shot('gully-panel');
  await p.closePanel();

  if (p.touch) await p.openSheet();
  await p.press(`[data-act="tour-preset"][data-id="${plan.preset}"]`);
  s = await p.state();
  const names = s.tour.route.map((r) => r.name);
  if (plan.preset === 'rope-gate') check.ok(names.includes('Rope Gate') && names.includes('North Bowl, west side') && names.includes('Hourglass Toe') && !s.tour.check.ok, 'Route A is laid out by North Bowl and the Rope Gate, and cannot be led while North Bowl is closed', s.tour.check.issues[0]?.text ?? '');
  if (plan.preset === 'upper-entry') check.ok(names.includes('Upper Hourglass entry') && names.includes('Hourglass Toe') && s.tour.check.ok === !plan.gatesClosed, plan.gatesClosed ? 'Route B is laid out by the upper entry, and cannot be led: the gate is posted closed' : 'Route B is laid out by the upper entry and can be led: its gate is posted open', s.tour.check.issues[0]?.text ?? '');
  if (plan.preset === 'rope-gate' || plan.preset === 'upper-entry') {
    const lower = ['Hourglass Toe', 'Tower Three', 'Top of the glade lane', 'Glades runout', 'Lower Homeward', 'Base Lodge'];
    const at = lower.map((n) => names.indexOf(n));
    check.ok(at.every((i, k) => i >= 0 && (k === 0 || i > at[k - 1])) && s.tour.check.connected, 'Below the gully the line regroups at Hourglass Toe, crosses to Tower Three, takes the glade lane to the Glades runout and comes home by Lower Homeward to Base Lodge, on one connected line', lower.join(' > '));
    const fewer = names.filter((n, i) => s.tour.route[i].regroup && inGully(s.tour.route[i].pos)).length;
    check.note(`${plan.preset === 'rope-gate' ? 'Route A' : 'Route B'}: ${s.tour.route.filter((r) => r.regroup).length} regroup points, ${fewer} of them in the gully`);
  }

  if (plan.control) {
    await openNorthBowl(p, check);
    if (p.touch) await p.openSheet();
    await page.waitForFunction(() => document.querySelector('#tour-gates .gate[data-gate="rope-gate"]')?.getAttribute('data-open') === 'true', null, { timeout: 5000 }).catch(() => {});
    gates = await gatesOnScreen(p);
    s = await p.state();
    check.ok(gates.find((g) => g.id === 'rope-gate')?.open && s.tour.check.ok, 'With North Bowl open the Rope Gate reads open and Route A can be led', gates.find((g) => g.id === 'rope-gate')?.text.slice(0, 80) ?? '');
  }

  // The guide's notes name hazards. The Lead marks them on the map.
  const before = s.tour.guideNotes.filter((n) => n.covered).length;
  for (const id of plan.mark) await place(p, HAZARDS[id].tool, HAZARDS[id].pos);
  if ((await p.info()).tools.tool !== null) await p.press('[data-act="tour-tool-done"]');
  s = await p.state();
  const notes = s.tour.guideNotes;
  check.ok(plan.mark.every((id) => notes.find((n) => n.id === id)?.covered), `Cliff, rock and no-entry markers go down where the guide's notes say: ${notes.filter((n) => n.covered).length} of ${notes.length} hazards marked`, `${before} were on the starter line`);
  if (plan.gatesClosed) {
    gates = await gatesOnScreen(p);
    check.ok(gates.every((g) => !g.open) && !s.tour.check.ok && s.tour.check.issues.some((i) => /posted closed/.test(i.text)), 'Marking the line does not open a closed gate: the route check still refuses it', s.tour.check.issues.find((i) => /posted closed/.test(i.text))?.text ?? '');
  }
  // The markers are drawn on the next frame: on a slow machine, look again before deciding one is missing.
  let onMap = await p.markers();
  const truth = [...s.tour.route.map((r) => r.pos), ...s.tour.hazards.map((h) => h.pos)];
  for (let i = 0; i < 20 && onMap.length !== truth.length; i++) {
    await sleep(100);
    onMap = await p.markers();
  }
  check.ok(onMap.length === truth.length && onMap.every((m, i) => dist(m.world, truth[i]) < 0.01), 'Every waypoint, regroup flag and hazard marker is drawn at its own world coordinates', `${onMap.length} markers`);
  await page.waitForFunction(() => !document.querySelector('.toast'), null, { timeout: 8000 }).catch(() => {});
  if (!p.touch) await page.mouse.move(8, 8);
  await p.shot('marked-route');
}

/** Meet the group at Bowl Shoulder: the roster, the beacons, and the Lead's four calls. */
async function muster(p, check, plan) {
  const page = p.page;
  if (p.touch) await p.openSheet();
  const meet = await p.box('[data-act="tour-meet"]');
  check.ok(/Bowl Shoulder/.test(meet?.text ?? ''), 'The plan ends on Meet the Group at Bowl Shoulder', meet?.text ?? '');
  await p.press('[data-act="tour-meet"]');
  let s = await p.until((x) => x.phase === 'muster', { timeout: 10, label: 'muster' });
  await page.waitForFunction(() => window.__powderhounds.view === 'field' && window.__powderhounds.camera.blend < 0.01, null, { timeout: 15000 });
  const lead = s.player;
  const along = (q) => (q.x - lead.pos.x) * lead.facing.x + (q.y - lead.pos.y) * lead.facing.y;
  const behind = s.guests.map((g) => along(g.pos));
  check.ok(s.guests.length === plan.guests && s.guests.every((g) => g.state !== 'away') && lead.mode === 'ski' && dist(lead.pos, PLACES['Bowl Shoulder']) < 260, `The Lead and all ${plan.guests} guests are at Bowl Shoulder`, `Lead ${Math.round(dist(lead.pos, PLACES['Bowl Shoulder']))} m from the control point`);
  check.ok(behind.every((d) => d < -30) && along(s.moxie.pos) < Math.min(...behind), 'The Lead is in front, every guest behind, and Moxie behind the last guest', `Moxie ${Math.round(-along(s.moxie.pos))} m back`);
  const labels = await hook(p, 'labels');
  check.ok(labels.includes('Bowl Shoulder'), 'Bowl Shoulder is named on the snow where the group stands', labels.slice(0, 8).join(', '));
  await page.waitForFunction(() => /At Bowl Shoulder/.test(window.__powderhounds.patrolCamera?.caption ?? ''), null, { timeout: 12000 }).catch(() => {});
  const cam = await page.evaluate(() => window.__powderhounds.patrolCamera);
  check.ok(/At Bowl Shoulder/.test(cam?.caption ?? '') && ['lead', 'moxie'].includes(cam?.subject), 'The Patrol Camera shows who is at Bowl Shoulder, as the game has it', cam ? `${cam.caption} (${cam.file || 'icon'})` : 'no camera');

  if (p.touch) await p.openSheet();
  const roster = await page.evaluate(() => Array.from(document.querySelectorAll('.panel .roster .guest')).map((el) => ({ name: el.querySelector('.guest__who b')?.textContent ?? '', text: (el.textContent ?? '').replace(/\s+/g, ' ').trim() })));
  const t = s.tour;
  check.ok(roster.length === plan.guests && roster.every((r, i) => r.name === t.guests[i].name) && roster.some((r) => /Skier/.test(r.text)) && roster.some((r) => /Snowboarder/.test(r.text)), 'The roster lists every guest by name, skiers and snowboarders, with what each is like on snow', roster.map((r) => r.name).join(', '));
  const calls = await Promise.all(['tour-lead-out', 'tour-hold-top', 'tour-cancel'].map((a) => p.box(`.panel [data-act="${a}"]`)));
  const presets = await p.texts('.panel [data-act="tour-preset"]');
  check.ok(calls.every(Boolean) && /Proceed/.test(calls[0].text) && /Hold/.test(calls[1].text) && /Cancel the Traverse/.test(calls[2].text) && presets.length >= 3, 'The call is the Lead\'s: Proceed, Hold, Cancel the Traverse, and the reroutes', `${calls.map((c) => c?.text.split(/\s{2,}| {2}/)[0] ?? '?').join(' | ')} | reroute: ${presets.length} lines`);
  check.ok(calls[0].disabled && /beacon/i.test(calls[0].text + calls[0].label), 'Proceed waits for the beacon check', calls[0].text);

  const spots = s.guests.map((g) => ({ ...g.pos }));
  await p.press('[data-act="tour-beacons"]');
  s = await p.until((x) => x.tour.beaconsChecked, { timeout: 5, label: 'beacon check' });
  await page.waitForFunction((n) => new RegExp(`${n} of ${n}`).test(document.querySelector('.panel')?.textContent ?? ''), plan.guests, { timeout: 3000 }).catch(() => {});
  const note = (await p.text('.panel')) ?? '';
  check.ok(s.tour.guests.every((g) => g.beacon) && new RegExp(`${plan.guests} of ${plan.guests}`).test(note) && /does not show where a guest is/i.test(note), `The beacon check confirms every guest carries one, ${plan.guests} of ${plan.guests}, and says a beacon does not show where a guest is`);
  await p.shot('bowl-shoulder');

  if (plan.holdTop) {
    // Hold: the group stays put while the Lead works the map.
    if (p.touch) await p.openSheet();
    await p.press('.panel [data-act="tour-hold-top"]');
    await page.waitForFunction(() => window.__powderhounds.view === 'ops', null, { timeout: 8000 });
    await sleep(400);
    s = await p.state();
    check.ok(s.phase === 'muster' && s.guests.every((g, i) => dist(g.pos, spots[i]) < 0.5), 'Hold keeps the group at Bowl Shoulder and opens the map for control work');
    await p.closePanel().catch(() => {});
    await p.setView('field');
  }
  if (plan.reroute) {
    if (p.touch) await p.openSheet();
    const stuck = await p.box('.panel [data-act="tour-lead-out"]');
    check.ok(stuck?.disabled && /closed/i.test(stuck.text + stuck.label), 'With the gate closed, Proceed is refused and says why', stuck?.text ?? 'no button');
    await p.press('.panel [data-act="tour-lead-out"]').catch(() => {});
    s = await p.state();
    check.ok(s.phase === 'muster' && s.guests.every((g, i) => dist(g.pos, spots[i]) < 0.5), 'Pressing it anyway takes nobody through a closed gate');
    await p.press(`.panel [data-act="tour-preset"][data-id="${plan.reroute}"]`);
    s = await p.state();
    check.ok(s.tour.check.ok && !s.tour.route.some((r) => inGully(r.pos)) && (await gatesOnScreen(p)).every((g) => !g.open), 'Reroute: the in-bounds line can be led, and both gates are still closed', s.tour.route.filter((r) => r.regroup).map((r) => r.name).join(' > '));
    const leg = { x: s.tour.route[1].pos.x - s.player.pos.x, y: s.tour.route[1].pos.y - s.player.pos.y };
    const back = [...s.guests.map((g) => g.pos), s.moxie.pos].map((q) => ((q.x - s.player.pos.x) * leg.x + (q.y - s.player.pos.y) * leg.y) / Math.hypot(leg.x, leg.y));
    check.ok(back.every((d) => d < -20) && back[back.length - 1] < Math.min(...back.slice(0, -1)), 'The group turns to face the new line: the Lead in front, Moxie still behind the last guest, nobody to ride back through', `nearest guest ${Math.round(-Math.max(...back))} m behind`);
  }
  if (p.touch) await p.openSheet();
  await p.press('.panel [data-act="tour-lead-out"]');
  s = await p.until((x) => x.phase === 'tour', { timeout: 5, label: 'Proceed' });
  check.ok(s.tour.order === 'follow' && s.tour.headcount.withGroup === plan.guests, 'Proceed starts the descent, and only then');
  await p.dismissHint();
  await page.waitForSelector('[data-act="tour-slow"]', { timeout: 5000 }).catch(() => {});
  const cmds = await Promise.all(['tour-hold', 'tour-follow', 'tour-slow'].map((a) => p.box(`[data-act="${a}"]`)));
  check.ok(cmds.every(Boolean) && /Hold/.test(cmds[0].text + cmds[0].label) && /Follow/.test(cmds[1].text + cmds[1].label) && /Slow/.test(cmds[2].text + cmds[2].label), `The three group commands are on screen: Hold / Regroup, Follow Me and Slow the Pace${p.touch ? ', beside the action button' : ', with their keys R, T and Y'}`, cmds.map((b) => (b ? b.text || b.label : 'missing')).join(' | '));
  if (!cmds.every(Boolean)) await p.shot('commands');
  if (p.touch) check.ok(cmds.every((b) => b?.w >= 44 && b.h >= 44), 'All three are thumb-sized', cmds.map((b) => `${Math.round(b.w)}x${Math.round(b.h)}`).join(', '));
}

async function slow(p) {
  if (p.touch) await p.press('[data-act="tour-slow"]');
  else await p.page.keyboard.press('y');
  await sleep(120);
}

/** How fast the Lead is riding the marked line, in metres a game second. */
async function leadSpeed(p) {
  // The Lead carries momentum: read the pace once it has stopped changing, and well before the next regroup point.
  let state = await p.state();
  let last = state.player.ride?.speed ?? 0;
  for (let i = 0; i < 8; i++) {
    const at = state.clock.shift;
    state = await p.until((s) => s.clock.shift >= at + .5, { timeout: 15, label: 'a half-second of ski travel' });
    const now = state.player.ride?.speed ?? 0;
    if (now > 5 && Math.abs(now - last) < Math.max(1, last * 0.03)) return now;
    last = now;
  }
  return last;
}

/** The compact roster on the map: six plain words, counted, and a row for every guest. */
async function rosterOnMap(p, check, where) {
  const before = await p.state();
  const marks = await p.markers();
  await p.setView('ops');
  await sleep(250);
  await p.openSheet();
  const r = await p.page.evaluate(() => ({
    chips: Array.from(document.querySelectorAll('#roster-summary .rsum__item')).map((el) => ({ n: Number(el.querySelector('b')?.textContent ?? '0'), word: (el.textContent ?? '').replace(/^\d+/, '').trim() })),
    rows: Array.from(document.querySelectorAll('.panel .roster .guest')).map((el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim()),
    gauges: document.querySelectorAll('.panel .roster meter, .panel .roster progress, .panel .roster .bar').length,
  }));
  const total = r.chips.reduce((n, c) => n + c.n, 0);
  check.ok(r.chips.length > 0 && r.chips.every((c) => ROSTER_WORDS.includes(c.word)) && total === before.tour.guests.length && r.rows.length === total && r.gauges === 0, `At ${where} the map carries the compact roster: plain words and a count, no gauges`, r.chips.map((c) => `${c.n} ${c.word}`).join(' · '));
  const onMap = await p.markers();
  check.ok(onMap.length === marks.length && onMap.every((m, i) => dist(m.world, marks[i].world) < 0.01), 'On the map the markers are at the same world coordinates as in the field view');
  await p.shot(`map-${where.toLowerCase().replace(/[^a-z]+/g, '-')}`);
  await p.setView('field');
  // The mapped HUD can leave the pointer over an ability when the field opens.
  // Move it back to the snow so we observe automatic Patrol Camera set pieces.
  if (!p.touch) {
    const { width, height } = p.page.viewportSize();
    await p.page.mouse.move(width / 2, height / 2);
  }
  const after = await p.state();
  check.ok(after.phase === before.phase && after.tour.order === before.tour.order && after.guests.every((g, i) => dist(g.pos, before.guests[i].pos) < 80) && after.tour.route.filter((x) => x.reached).length === before.tour.route.filter((x) => x.reached).length, 'Back in the field view the group is where it was: nothing reset');
  await p.dismissHint();
}

/**
 * Lead the group down the marked line as a careful Lead does: Slow the Pace once outside the rope, a word for
 * anyone who stops above a pitch, everyone in at every regroup point. Collects what was seen on the way.
 */
async function lead(p, check, plan, seen, extra = null) {
  const page = p.page;
  return ride(p, check, plan, {
    watch: async (s, r) => {
      const t = s.tour;
      const with_ = t.guests.filter((g) => g.status === 'with-group').map((g) => s.guests[g.id]);
      const moving = with_.filter((g) => g.state === 'skiing');
      for (const name of await hook(p, 'labels')) seen.labels.add(name);
      const fx = await hook(p, 'effects');
      if (inGully(s.player.pos)) {
        seen.drift = Math.max(seen.drift, fx.drift);
        seen.gullySpray = Math.max(seen.gullySpray, fx.spray);
        seen.inGully++;
      }
      seen.driftOutside = Math.max(seen.driftOutside, fx.driftStray);
      if (with_.some((g) => inGully(g.pos)) || inGully(s.player.pos)) seen.enteredGully = true;
      seen.kinds = new Set([...seen.kinds, ...moving.map((g) => g.kind)]);
      // Following: the Lead ahead of every guest and Moxie behind them all, measured along the Lead's own track through the regroup points.
      if (t.order === 'follow' && moving.length === with_.length && with_.length > 1 && s.moxie.state === 'heel') {
        const from = s.player.pos;
        const far = Math.max(...with_.map((g) => dist(g.pos, from)));
        const gaps = with_.map((g) => dist(g.pos, from)).sort((a, b) => a - b);
        seen.orderSamples++;
        if (dist(s.moxie.pos, from) >= far - 25) seen.moxieLast++;
        // On a road that doubles back the straight-line measure misleads: there she is still never up among the front of the group.
        if (dist(s.moxie.pos, from) >= gaps[Math.floor(gaps.length / 2)] && Math.min(...with_.map((g) => dist(g.pos, s.moxie.pos))) < 160) seen.moxieBack++;
      }
      for (let i = 0; i < with_.length; i++) for (let j = i + 1; j < with_.length; j++) if (with_[i].state === 'skiing' && with_[j].state === 'skiing') seen.minGap = Math.min(seen.minGap, dist(with_[i].pos, with_[j].pos));
      const cam = await page.evaluate(() => window.__powderhounds.patrolCamera);
      if (cam?.subject === 'group' && !seen.moments.has(cam.caption)) {
        seen.moments.set(cam.caption, { file: cam.file, missing: cam.missing, committed: t.committed, hold: t.hold?.name ?? null });
        if (!seen.momentShot) {
          seen.momentShot = true;
          await p.shot('camera-group');
        }
      }
      if (t.committed && !seen.sectorLine) seen.sectorLine = (await p.text('#tour-sector')) ?? '';
      if (t.committed && !seen.gullyShot && moving.length >= Math.min(4, with_.length) && s.player.pos.y > 1150 && s.player.pos.y < 1600) {
        seen.gullyShot = true;
        await p.shot('in-the-gully');
      }
      if (extra) await extra(s, r);
      if (s.phase !== 'tour' || t.order !== 'follow') return;
      if (t.guests.some((g) => g.trouble === 'hesitating')) {
        seen.words++;
        await p.follow().catch(() => {});
      } else if (plan.careful !== false && t.committed && t.pace === 'normal') {
        await slow(p).catch(() => {});
        seen.slows++;
      }
    },
  });
}

const newSeen = () => ({ labels: new Set(), drift: 0, driftOutside: 0, gullySpray: 0, inGully: 0, enteredGully: false, kinds: new Set(), orderSamples: 0, moxieLast: 0, minGap: Infinity, moxieBack: 0, moments: new Map(), momentShot: false, sectorLine: '', gullyShot: false, words: 0, slows: 0 });

/** The lodge, the count, and the debrief. */
async function finish(p, check, plan, expect) {
  const page = p.page;
  const s = await p.until((x) => x.phase === 'debrief', { timeout: 900, every: 80, label: 'the final headcount' });
  const h = s.tour.headcount;
  check.ok(h.atLodge + h.handedOff === h.total && h.total === plan.guests && h.separated === 0 && h.awaitingRescue === 0 && h.withGroup === 0, 'The tour ends only when every guest is accounted for', `${h.atLodge} at Base Lodge, ${h.handedOff} handed off at the Base Aid Station, of ${h.total}`);
  if (expect) check.ok(h.atLodge === expect.atLodge && h.handedOff === expect.handedOff, `Headcount: ${expect.atLodge} at Base Lodge and ${expect.handedOff} at the Base Aid Station`);
  await page.waitForSelector('.overlay--debrief', { timeout: 8000 });
  const d = await page.evaluate(() => ({
    title: document.getElementById('debrief-title')?.textContent ?? '',
    rows: Array.from(document.querySelectorAll('#debrief-headcount .guest')).map((el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim()),
    headings: Array.from(document.querySelectorAll('#debrief-tour h2')).map((el) => el.textContent),
    text: document.querySelector('.overlay--debrief')?.textContent?.replace(/\s+/g, ' ') ?? '',
    again: Array.from(document.querySelectorAll('.debrief__again button, .debrief__again a')).map((el) => (el.textContent ?? '').replace(/\s+/g, ' ').trim()),
  }));
  check.ok(DEBRIEF_HEADINGS.every((x) => d.headings.includes(x)), 'The debrief covers guests accounted for, leadership decisions, route chosen, regroup decisions, separation incidents, rescue outcomes and guest experience', d.headings.join(', '));
  check.ok(d.rows.length === plan.guests && d.rows.filter((r) => /At lodge/.test(r)).length === h.atLodge && d.rows.filter((r) => /At aid station/.test(r)).length === h.handedOff, 'It counts every guest by name: at the lodge or at the aid station', `${d.rows.length} rows`);
  check.ok(DISCLAIMER.test(d.text) && !/fastest|speed bonus/i.test(d.text), 'The fictional-game disclaimer is on the debrief, and nothing is awarded for speed');
  check.ok(d.again.some((b) => /Play Again/i.test(b)) && d.again.some((b) => /Kestrel to the Cache/.test(b)), 'From the debrief the tour can be played again, or Kestrel to the Cache tried', d.again.join(' | '));
  await p.shot('debrief');
  return { s, d };
}

// --- incidents ----------------------------------------------------------------------

const TOMAS_FOOT = /on foot/i;

/** Go back to the waiting group and call them on. */
async function rejoin(p, check) {
  let s = await p.state();
  if (s.phase !== 'tour') return;
  if (s.tour.order === 'hold' && s.tour.hold && dist(s.tour.hold.pos, s.player.pos) > 120) {
    await p.walkBack(s.tour.hold.pos, 90);
    await p.moveTo(s.tour.hold.pos, 60, 120);
  }
  s = await p.state();
  if (s.tour.order === 'hold') await p.follow();
  s = await p.until((x) => x.phase !== 'tour' || x.tour.order === 'follow' || x.tour.hold?.gathered >= x.tour.hold?.of, { timeout: 40, label: 'the group moving again' });
  // Walked back up to them, the Lead may still be carrying their skis: riding the line clips back in where the hill runs down.
  check.ok(s.phase === 'tour' && (s.player.mode === 'ski' || !!s.player.hike), 'Back with the group, Follow Me takes the tour on', s.player.hike ? 'on foot, skis carried' : s.player.mode);
  await p.dismissHint();
}

/**
 * Answer Moxie's alert the way the game asks: hold the group, go back, let her narrow it down, then bring the
 * guest back or dig, stabilise and hand over. Returns what kind of incident it was.
 */
async function respond(p, check, plan, s, watchCrew) {
  const page = p.page;
  const first = s;
  const names = await alertChecks(p, check, s, 'missing');
  if (!(await p.state()).tour.alert.held) await p.hold();
  s = await p.until((x) => x.tour.alert?.held && x.tour.order === 'hold', { timeout: 10, label: 'group held' });
  check.ok(!!s.tour.hold, 'Hold / Regroup holds the rest of the group while the Lead goes back', s.tour.hold?.name ?? '');
  await p.simWait(3);
  s = await p.state();
  const held = s.tour.guests.filter((g) => g.status === 'with-group').map((g) => ({ id: g.id, pos: { ...s.guests[g.id].pos } }));
  held.hold = s.tour.hold ? { ...s.tour.hold.pos } : null;
  const guest = s.tour.guests[s.tour.alert.guestIds[0]];
  // From the moment of the alert: she can have them located before the group has finished stopping.
  const statuses = [first.tour.guests[guest.id].status];
  const track = (x) => {
    const now = x.tour.guests[guest.id].status;
    if (statuses[statuses.length - 1] !== now) statuses.push(now);
    watchCrew?.(x);
  };

  // The Lead stays with the group while Moxie investigates, and goes when she has somewhere to go.
  const alerted = (x) => x.search.markers.some((m) => m.kind === 'alert');
  const seenThem = (x) => !!x.patient || x.tour.guests[guest.id].status === 'located';
  const patience = Date.now() + (150 * 1000) / SPEED;
  s = await p.until((x) => (track(x), alerted(x) || seenThem(x) || Date.now() > patience), { timeout: 400, label: 'Moxie working' });
  if (!alerted(s) && !seenThem(s)) {
    await p.walkBack(guest.lastSeen, 70);
    s = await p.until((x) => (track(x), alerted(x) || seenThem(x)), { timeout: 300, label: "Moxie's find" });
  }
  const marker = s.search.markers.find((m) => m.kind === 'alert');
  check.ok(!!marker && dist(marker.center, guest.lastSeen) < 700, 'While the Lead manages the group, Moxie searches the terrain and alerts at a place of interest near where the guest was last seen', `${s.moxie.cue}; ${Math.round(dist(marker?.center ?? guest.lastSeen, guest.lastSeen))} m from the last-seen point`);
  await page.waitForFunction(() => window.__powderhounds.patrolCamera?.subject === 'moxie', null, { timeout: 6000 }).catch(() => {});
  const cam = await page.evaluate(() => window.__powderhounds.patrolCamera);
  check.ok(cam?.subject === 'moxie' && !/standby/.test(cam.file), 'The Patrol Camera shows Moxie at work, as the game has her', `${cam?.caption ?? 'none'} (${cam?.file || 'icon'})`);
  await p.shot('moxie-find');

  // Walk in on her alert, by way of the line already ridden. Someone on the surface is seen before a probe is needed.
  const onSnow = (x) => !!x.patient || (x.tour.guests[guest.id].incident === 'lost' && x.guests[guest.id].state !== 'away');
  const goal = marker?.center ?? guest.lastSeen;
  await p.walkBack(goal, 80).catch(() => {});
  await p.moveTo(goal, 12, 120, onSnow);
  s = await p.state();
  track(s);
  let kind = s.tour.guests[guest.id].incident;
  if (kind === 'lost') {
    await p.moveTo(s.guests[guest.id].pos, 36, 120);
    const offer = await p.until(async () => (await p.action())?.ok, { timeout: 20, every: 150, label: 'the bring-back prompt' }).then(() => p.action());
    check.ok(/Bring .* back|Bring Back/i.test(offer?.label ?? ''), 'An uninjured lost guest is simply brought back: no rescue kit, no sled', offer?.label ?? '');
    await p.interact();
    s = await p.until((x) => (track(x), x.tour.guests[guest.id].status === 'with-group' && x.phase === 'tour'), { timeout: 20, label: 'the guest rejoining' });
    check.ok(s.people.every((x) => x.status === 'rescued'), `${names[0]} is back with the Lead and the incident is closed`);
    await groupStayed(p, check, held);
    return { kind, name: names[0], statuses };
  }
  if (!s.patient) {
    check.ok(s.guests[guest.id].state === 'away', 'Nothing shows on the snow: under it, a guest is found with the beacon tools, not by eye');
    const struck = await p.homeIn();
    check.ok(struck, 'The Echo Probe strikes on their beacon inside her alert area: the beacon is heard up close, never shown on the map');
    if (plan.snowcat) {
      const cat = await callCat(p, check);
      check.ok(cat.facts.cat.calledAt !== null, 'Ines is called on the confirmed strike');
    }
    s = await p.holdInteract((x) => (track(x), !!x.patient), { timeout: 90, every: 100, label: 'digging' });
  }
  kind = s.tour.guests[guest.id].incident;
  check.ok(!!s.patient && (kind === 'tree-well' || kind === 'injury'), kind === 'tree-well' ? 'The Lead digs the guest out of the tree well' : 'The Lead reaches the injured guest', s.patient?.condition ?? '');
  s = await stabilise(p, s);
  track(s);
  check.ok(s.people.every((x) => x.status === 'rescued'), 'The Lead stabilises them with the existing rescue interaction');

  // Tomas: the snowmobile as far as a track goes, then on foot.
  s = await p.state();
  if (plan.snowcat && s.cat.state === 'parked') await callCat(p, check);
  if (s.patient) await p.moveTo(s.patient.pos, 30, 60);
  const early = await p.action();
  if (early && !early.ok) check.ok(/Tomas/.test(early.label), 'Until Tomas arrives the handover is offered and held back, with the reason', early.label);
  await p.until(async (x) => (track(x), (await p.action())?.ok && /Hand .* over|Hand Over/i.test((await p.action())?.label ?? '')), { timeout: 600, every: 200, label: 'Tomas on scene' });
  s = await p.state();
  check.ok(s.tomas.state === 'on-scene' && dist(s.tomas.pos, s.player.pos) < 160, 'Tomas reaches the scene', s.tomas.status);
  await p.shot('tomas-on-scene');
  await p.interact();
  s = await p.until((x) => (track(x), !!x.tour.transport && x.phase === 'tour'), { timeout: 20, label: 'the handover' });
  check.ok(s.tomas.state === 'transport' && s.player.mode === 'ski' && s.tour.guests[guest.id].status === 'awaiting-rescue', 'The Lead hands over to Tomas and is free to go back to the group. The patient is not counted until the aid station has them', s.tomas.status);
  await page.waitForFunction(() => window.__powderhounds.patrolCamera?.subject === 'tomas', null, { timeout: 8000 }).catch(() => {});
  const tomasCam = await page.evaluate(() => window.__powderhounds.patrolCamera);
  check.ok(tomasCam?.subject === 'tomas' && !/standby/.test(tomasCam.file), 'The Patrol Camera cuts to Tomas with the patient, captioned with what he is doing', `${tomasCam?.caption ?? 'none'} (${tomasCam?.file || 'icon'})`);
  // Let the cut finish before the picture is taken.
  await sleep(700);
  await p.shot('tomas-with-patient');
  await groupStayed(p, check, held);
  return { kind, name: names[0], statuses, track };
}

// --- scenarios ----------------------------------------------------------------------

/** The same mountain: the places the brief names sit where they always did, whichever tour is loaded. */
async function sameMountain(browser, origin, plan, check) {
  check.name = plan.title;
  console.log(`\n${plan.title}`);
  const read = async (seed) => {
    const session = await open(browser, origin, { ...plan, seed, check, prefix: PREFIX });
    const p = session.player;
    await p.press('[data-act="close-overlay"]');
    await p.page.waitForFunction(() => window.__powderhounds.view === 'ops' && Math.abs(window.__powderhounds.camera.blend - 1) < 0.01, null, { timeout: 15000 });
    await sleep(600);
    const out = {
      fit: await hook(p, 'fit'),
      at: Object.fromEntries(await Promise.all(Object.entries(PLACES).map(async ([name, pos]) => [name, await p.project(pos)]))),
      labels: await hook(p, 'labels'),
      boxes: await hook(p, 'labelBoxes'),
    };
    if (seed === SEED) await p.shot('map');
    await closing(session, check, plan);
    await session.context.close();
    return out;
  };
  const kestrel = await read(KESTREL_SEED);
  const hourglass = await read(SEED);
  check.ok(Math.abs(kestrel.fit.zoom - hourglass.fit.zoom) < 1e-9 && kestrel.fit.top === hourglass.fit.top && kestrel.fit.bottom === hourglass.fit.bottom, 'The Hourglass Traverse is drawn on the same resort as Kestrel to the Cache: same extent, same scale', `rows ${hourglass.fit.top} to ${hourglass.fit.bottom}`);
  const moved = Object.keys(PLACES).filter((name) => dist(kestrel.at[name], hourglass.at[name]) > 0.5);
  check.ok(moved.length === 0, 'Bowl Shoulder, North Bowl, Rope Gate, Hourglass Gully, Hourglass Toe, Spruce Line, Tower Three, Cache Cutoff, Spruce Glades, Glades Runout, Base Lodge and the Base Aid Station are at the same map coordinates in both tours', moved.join(', '));
  const named = ['North Bowl', 'Hourglass Gully', 'Spruce Line', 'Tower Three', 'Spruce Glades', 'Base Lodge', 'Base Aid Station'];
  check.ok(named.every((n) => hourglass.labels.includes(n) && kestrel.labels.includes(n)), 'The overview map names the same places on both', named.join(', '));
  const chip = hourglass.boxes.find((b) => b.id === 'hourglass');
  check.ok(/OUT OF BOUNDS/i.test(chip?.status ?? ''), 'Hourglass Gully carries its Out of bounds chip on the map', chip?.status ?? '');
  const near = named.filter((n) => {
    const box = hourglass.boxes.find((b) => b.text === n);
    // A zone's name may sit anywhere on the zone, clear of the line drawn across it. A building's sits beside the building.
    const reach = /Bowl|Gully|Glades/.test(n) ? 260 : 150;
    return box && dist({ x: box.x + box.w / 2, y: box.y + box.h / 2 }, hourglass.at[n]) < reach;
  });
  check.ok(near.length === named.length, 'Each label sits on or beside the place it names', near.join(', '));
  return { tag: plan.tag, check, debrief: null };
}

/** A clean traverse: the plan made properly, the pace eased outside the rope, every regroup point used. */
async function clean(browser, origin, plan, check) {
  check.name = plan.title;
  console.log(`\n${plan.title}`);
  const session = await open(browser, origin, { ...plan, check, prefix: PREFIX });
  const p = session.player;
  const page = p.page;
  await board(p, check, plan);
  await planning(p, check, plan);
  await muster(p, check, plan);

  const seen = newSeen();
  const did = { pace: false, hold: false, map: false, toe: false };
  const result = await lead(p, check, plan, seen, async (s, r) => {
    const t = s.tour;
    const riding = (await p.info()).controls.riding;
    // Slow the Pace, on open snow before the gate, with the Lead riding the line.
    if (plan.paceTest && !did.pace && t.order === 'follow' && t.pace === 'normal' && riding && r.regroups.length >= 1 && !t.committed && !inGully(s.player.pos)) {
      did.pace = true;
      const full = await leadSpeed(p);
      await slow(p);
      let now = await p.until((v) => v.tour.pace === 'slow', { timeout: 10, label: 'slow pace' });
      await p.page.waitForFunction(() => [...document.querySelectorAll('.hintline')].some((el) => /Slow pace/.test(el.textContent ?? '')));
      const hint = (await p.texts('.hintline')).join(' | ');
      check.ok(now.tour.pace === 'slow' && now.tour.order === 'follow' && /Slow pace/.test(hint), 'Slow the Pace: the group keeps following, at a slow pace, and the HUD says so in a line', hint);
      // On the same stretch of snow, in the moments after: further down, the hill itself changes what any pace comes to.
      let eased = now.player.ride?.speed ?? full;
      for (let i = 0; i < 5; i++) {
        const at = now.clock.shift;
        now = await p.until((s) => s.clock.shift >= at + .4, { timeout: 15, label: 'slow-pace braking' });
        eased = Math.min(eased, now.player.ride?.speed ?? eased);
      }
      check.ok(eased > 5 && eased < full * 0.85, 'The descent really is slower', `the Lead eases to ${Math.round((eased / full) * 100)}% of full pace`);
      await p.follow();
      now = await p.until((x) => x.tour.pace === 'normal', { timeout: 5, label: 'full pace' });
      check.ok(now.tour.order === 'follow' && now.tour.pace === 'normal', 'Follow Me picks the pace back up');
    }
    // Hold / Regroup inside the gully, between regroup points: the group gathers where the Lead says.
    if (plan.midHold && !did.hold && t.order === 'follow' && t.committed && s.player.pos.y > plan.midHold[0] && s.player.pos.y < plan.midHold[1]) {
      did.hold = true;
      await p.hold();
      await p.until((x) => x.phase !== 'tour' || (x.tour.order === 'hold' && x.tour.hold && x.tour.hold.gathered >= x.tour.hold.of), { timeout: 150, label: 'the group gathering in the gully' });
      // Counted in is a few metres before standing still: give the last rider the moment it takes to stop.
      const held = await p.until((x) => x.phase !== 'tour' || x.tour.guests.every((g) => g.status !== 'with-group' || x.guests[g.id].state === 'waiting'), { timeout: 12, label: 'the last rider stopping' }).catch(() => p.state());
      const in_ = held.tour.guests.filter((g) => g.status === 'with-group');
      const near = in_.filter((g) => dist(held.guests[g.id].pos, held.tour.hold.pos) < 190).length;
      let closest = Infinity;
      in_.forEach((g, i) => in_.forEach((o, j) => (closest = i < j ? Math.min(closest, dist(held.guests[g.id].pos, held.guests[o.id].pos)) : closest)));
      check.ok(held.phase === 'tour' && near === in_.length && dist(held.tour.hold.pos, held.player.pos) < 260, 'Hold / Regroup in the gully stops the group where the Lead is and counts everyone in', `${near} of ${in_.length} at ${held.tour.hold.name}`);
      check.ok(closest > 4 && in_.every((g) => held.guests[g.id].state === 'waiting'), 'They stand as individuals, each on their own patch of snow, not stacked on one spot', `closest two: ${Math.round(closest * 10) / 10} m; ${in_.filter((g) => held.guests[g.id].state !== 'waiting').length} still moving`);
      await p.shot('hold-in-the-gully');
      await rosterOnMap(p, check, 'the hold in the gully');
      await p.follow();
      const on = await p.until((x) => x.tour.order === 'follow', { timeout: 10, label: 'Follow Me' });
      check.ok(on.tour.order === 'follow', 'Follow Me sets them moving again down the planned route');
    }
    if (!did.toe && t.order === 'hold' && t.hold?.name === 'Hourglass Toe' && t.hold.gathered >= t.hold.of) {
      did.toe = true;
      const cam = await page.evaluate(() => window.__powderhounds.patrolCamera);
      check.note(`Patrol Camera at the regroup below the gully: ${cam?.caption ?? 'none'} (${cam?.file || 'icon'})`);
      await p.shot('regroup-hourglass-toe');
      if (!plan.midHold) await rosterOnMap(p, check, 'Hourglass Toe');
    }
  });
  const last = result.state.tour.route[result.state.tour.route.length - 1];
  check.ok(result.stopped === 'debrief' || last.reached, 'The marked line rides all the way from Bowl Shoulder to Base Lodge');
  const s = result.state;
  const wanted = s.tour.route.filter((r) => r.regroup).map((r) => r.name);
  check.ok(wanted.every((n) => result.regroups.includes(n)), 'The group gathered at every regroup point on the line', result.regroups.join(', '));
  const turns = [...result.turns.values()].map((t) => t.n);
  check.ok(result.carving > 40 && turns.length === plan.guests && Math.min(...turns) >= 6 && seen.kinds.size === 2, 'Skiers and snowboarders each carve their own linked turns behind the Lead', `fewest turns by one guest: ${Math.min(...turns)}`);
  check.ok(seen.minGap > 3, 'Nobody rides through anybody else', `closest two moving riders came: ${Math.round(seen.minGap * 10) / 10} m`);
  if (plan.gully) check.ok(seen.orderSamples > 20 && seen.moxieLast / seen.orderSamples > 0.9, 'Moxie sweeps: behind the last guest all the way down', `${seen.moxieLast} of ${seen.orderSamples} looks`);
  else check.ok(seen.orderSamples > 20 && seen.moxieBack / seen.orderSamples > 0.9, 'Moxie sweeps: at the back of the group, close behind it, all the way down', `${seen.moxieBack} of ${seen.orderSamples} looks`);
  if (plan.gully) {
    check.ok(seen.enteredGully && s.tour.stats.entry?.open === true && s.tour.stats.entry.name === plan.entry, `The group went into Hourglass Gully by the ${plan.entry}, which was open`, JSON.stringify(s.tour.stats.entry));
    check.ok(/Out of bounds/i.test(seen.sectorLine), 'Outside the rope the status strip says so: out of bounds, no patrol sweep', seen.sectorLine);
    check.ok(seen.slows >= 1 && s.tour.stats.slows >= 1, 'The Lead eased the pace outside the rope', `${s.tour.stats.slows} times`);
    check.ok(seen.drift > 0 && seen.driftOutside === 0, 'Snow drifts across Hourglass Gully, and nowhere else on the mountain', `up to ${seen.drift} streaks in the gully, ${seen.driftOutside} anywhere off its floor and walls`);
    check.ok(seen.gullySpray > 0, 'Powder is thrown on the steep turns', `up to ${seen.gullySpray} puffs at once`);
    const drops = [...seen.moments.keys()];
    check.ok(drops.some((c) => /Dropping into Hourglass Gully/.test(c)) && drops.some((c) => /Regrouped at Hourglass Toe/.test(c)), 'The Patrol Camera cuts to the group dropping in and regrouping below the gully, as each happens', drops.join(' | '));
    check.ok([...seen.moments.values()].every((m) => m.file === '' && m.missing), 'There is no photograph of the group, so the camera shows its illustrated icon rather than a picture of something else');
  }
  const field = ['Rope Gate', 'Hourglass Toe', 'Tower Three', 'Base Lodge'].filter((n) => plan.gully || !/Rope|Hourglass/.test(n));
  check.ok(field.every((n) => seen.labels.has(n)), 'The landmarks are named on the snow as the group passes them', field.filter((n) => seen.labels.has(n)).join(', '));
  const { s: done, d } = await finish(p, check, plan, { atLodge: plan.guests, handedOff: 0 });
  check.ok(done.tour.incidents.length === 0 && done.people.length === 0 && done.tour.stats.falls === 0, 'A well-managed traverse has no incident forced on it');
  check.ok(done.debrief.rank === 'Lead Guide', 'It earns the best outcome', `${done.debrief.rank}, ${Math.round(done.debrief.total)}`);
  check.ok(/Clean run/.test(d.title + d.text), 'The debrief calls it a clean run', d.title);
  if (plan.gully) check.ok(new RegExp(plan.entry, 'i').test(d.text) && /nobody can call safe/.test(d.text) && !/safely|made safe|(is|was|now) safe\b|safe (line|route|descent|run|way)/i.test(d.text), 'It says which way the group went in, and that it was a fair call on terrain nobody can call safe', d.text.match(/[^.]*nobody can call safe[^.]*\./)?.[0] ?? '');
  if (plan.reroute) {
    check.ok(!seen.enteredGully && done.tour.stats.entry === null && done.tour.stats.closedSeconds === 0, 'Nobody set a ski in Hourglass Gully: the closed gates stayed closed');
    check.ok(/inside the resort/i.test(d.text) && done.tour.stats.decisions.some((x) => x.kind === 'reroute'), 'The debrief credits the reroute as a leadership decision', done.tour.stats.decisions.map((x) => x.kind).join(', '));
  }
  await closing(session, check, plan);
  await session.context.close();
  return { tag: plan.tag, check, debrief: done.debrief };
}

/** Cancel the Traverse: asked for, put back, then taken. */
async function cancelled(browser, origin, plan, check) {
  check.name = plan.title;
  console.log(`\n${plan.title}`);
  const session = await open(browser, origin, { ...plan, check, prefix: PREFIX });
  const p = session.player;
  const page = p.page;
  await board(p, check, plan);
  await planning(p, check, plan);

  // Up to Bowl Shoulder for a look, then the call.
  if (p.touch) await p.openSheet();
  await p.press('[data-act="tour-meet"]');
  let s = await p.until((x) => x.phase === 'muster', { timeout: 10, label: 'muster' });
  await page.waitForFunction(() => window.__powderhounds.view === 'field' && window.__powderhounds.camera.blend < 0.01, null, { timeout: 15000 });
  if (p.touch) await p.openSheet();
  const tomas = s.radio.filter((m) => m.from === 'Tomas').map((m) => m.text);
  check.ok(tomas.some((m) => /crack|slab|load/i.test(m)), 'At the top Tomas says what he is seeing: the load is telegraphed, not sprung', tomas[tomas.length - 1] ?? 'nothing from Tomas');
  await p.press('.panel [data-act="tour-cancel"]');
  await page.waitForSelector('.overlay--dialog', { timeout: 3000 });
  const dialog = (await p.text('.overlay--dialog')) ?? '';
  check.ok(/Cancel the Traverse/.test(dialog) && /Keep the tour/.test(dialog), 'Cancel the Traverse asks first, and offers to keep the tour', dialog.slice(0, 160));
  await p.shot('cancel-dialog');
  await p.press('[data-act="dialog-cancel"]');
  s = await p.state();
  check.ok(s.phase === 'muster' && !(await p.visible('.overlay--dialog')), 'Keep the tour leaves everything as it was');
  if (p.touch) await p.openSheet();
  await p.press('.panel [data-act="tour-cancel"]');
  await page.waitForSelector('.overlay--dialog', { timeout: 3000 });
  await p.press('[data-act="dialog-ok"]');
  const { s: done, d } = await finish(p, check, plan, { atLodge: plan.guests, handedOff: 0 });
  check.ok(done.tour.stats.cancelled === 'muster' && done.tour.incidents.length === 0 && !done.zones.hourglass.released, 'Cancelled at Bowl Shoulder: nobody went near the gully and nothing happened to anyone');
  check.ok(/Cancelled the traverse/i.test(d.text) && /That is the call the day asked for/.test(d.text), 'The debrief records the cancellation as a leadership decision, and says it was the call the day asked for');
  const call = done.debrief.scores.find((c) => c.key === 'plan');
  check.ok(call?.label === 'The call' && call.score === 100 && done.debrief.rank === 'Lead Guide', 'Turning round on a loaded morning is a full success, not a failure', `${done.debrief.rank}, ${Math.round(done.debrief.total)}; ${call?.label} ${call?.score}`);
  await closing(session, check, plan);
  await session.context.close();
  return { tag: plan.tag, check, debrief: done.debrief };
}

/** A hazard left off the plan: someone is lost, hurt or in a tree well, and is found, treated and counted. */
async function incident(browser, origin, plan, check) {
  check.name = plan.title;
  console.log(`\n${plan.title}`);
  const session = await open(browser, origin, { ...plan, check, prefix: PREFIX });
  const p = session.player;
  await board(p, check, plan);
  await planning(p, check, plan);
  await muster(p, check, plan);

  const seen = newSeen();
  const crew = { sledRiding: 0, sledInGully: 0, onFoot: 0, hauling: 0, parked: null, parkedDrawn: false, catRolling: 0, catInGully: 0, tomasSaid: new Set() };
  const watchCrew = (s) => {
    const tm = s.tomas;
    const tr = s.tour.transport;
    if (tm.state === 'responding' || (tm.state === 'transport' && !tr?.hauling)) {
      if (TOMAS_FOOT.test(tm.status)) crew.onFoot++;
      else {
        crew.sledRiding++;
        if (inGully(tm.pos) && !s.tour.parkedSled) crew.sledInGully++;
      }
    }
    if (s.tour.parkedSled) crew.parked = { ...s.tour.parkedSled.pos, name: s.tour.parkedSled.name };
    if (tr?.hauling) crew.hauling++;
    if (s.cat.state === 'enroute') {
      crew.catRolling++;
      if (inGully(s.cat.pos)) crew.catInGully++;
    }
  };
  const answered = [];
  let result = null;
  for (let n = 0; n < 5; n++) {
    result = await lead(p, check, plan, seen, async (s) => {
      watchCrew(s);
      if (s.tour.parkedSled && !crew.parkedDrawn) crew.parkedDrawn = (await hook(p, 'effects')).sledParked;
    });
    if (result.stopped !== 'incident') break;
    const out = await respond(p, check, plan, result.state, watchCrew);
    answered.push(out);
    if (crew.parked && !crew.parkedDrawn) crew.parkedDrawn = (await hook(p, 'effects')).sledParked;
    await rejoin(p, check);
  }
  const kinds = answered.map((a) => a.kind);
  check.ok(kinds.includes(plan.expect), `Left unmarked, the hazard catches someone: ${plan.expect === 'lost' ? 'a lost guest' : plan.expect === 'injury' ? 'an injury' : 'a guest in a tree well'}`, answered.map((a) => `${a.name}: ${a.kind}`).join(', '));
  check.ok(result.stopped === 'debrief' || result.state.tour.route[result.state.tour.route.length - 1].reached, 'After the rescue the tour carries on to Base Lodge');
  const hurt = answered.filter((a) => a.kind !== 'lost').length;
  const { s: done, d } = await finish(p, check, plan, { atLodge: plan.guests - hurt, handedOff: hurt });
  watchCrew(done);
  for (const a of answered) {
    a.track?.(done);
    const row = d.rows.find((r) => r.includes(a.name)) ?? '';
    if (a.kind === 'lost') check.ok(/At lodge/.test(row) && a.statuses.join(' > ') === 'separated > located > with-group', `${a.name} was separated, located, brought back, and is counted at the lodge`, a.statuses.join(' > '));
    else check.ok(/At aid station/.test(row) && a.statuses.join(' > ') === 'separated > located > awaiting-rescue > handed-off', `${a.name} was separated, located, awaiting rescue, and is counted at the aid station`, a.statuses.join(' > '));
  }
  if (hurt > 0) {
    const tr = done.tour.transport;
    check.ok(tr?.carrier === 'delivered' && dist(tr.pos, AID) < 5, 'The patient is delivered to the existing Base Aid Station', `${Math.round(dist(tr?.pos ?? AID, AID))} m from its door`);
    check.ok(crew.sledRiding > 0 && crew.sledInGully === 0, 'Tomas rides the snowmobile on its tracks: it is never in the gully', `${crew.sledRiding} looks at him riding`);
    const said = done.radio.filter((m) => m.from === 'Tomas').map((m) => m.text);
    if (plan.expect === 'injury') {
      check.ok(!!crew.parked && !inGully(crew.parked) && crew.parkedDrawn && said.some((m) => /on foot/i.test(m)), 'He leaves it where the track ends, where it stays drawn on the snow, and comes in on foot, saying so on the radio', crew.parked ? `parked at ${crew.parked.name}` : 'never parked');
      check.ok(crew.hauling > 0 && said.some((m) => /by hand/i.test(m)), 'He pulls the rescue sled out of the gully by hand: nothing drives in', said.find((m) => /by hand/i.test(m)) ?? '');
    }
    if (plan.snowcat) {
      const ines = done.radio.filter((m) => m.from === 'Ines').map((m) => m.text);
      check.ok(done.facts.cat.calledAt !== null && crew.catRolling > 0 && crew.catInGully === 0 && ines.length > 0, 'Ines brings the snowcat only as far as a cat road goes', ines[ines.length - 1] ?? '');
      check.note(`Transport: ${done.facts.evacMode}${done.facts.cat.loadedWhere ? `, loaded at ${done.facts.cat.loadedWhere}` : ''}`);
    }
  }
  check.ok(done.debrief.tour.incidents.length === answered.length && /moxie/i.test(d.text), 'The debrief records each incident, how the guest was found, and what became of them', done.debrief.tour.incidents[0] ?? '');
  check.ok(done.debrief.rank !== 'Lead Guide', 'Getting them back earns credit. It is not the best outcome: that is a traverse where nobody was lost', `${done.debrief.rank}, ${Math.round(done.debrief.total)}`);
  await closing(session, check, plan);
  await session.context.close();
  return { tag: plan.tag, check, debrief: done.debrief };
}

const DESKTOP = { width: 1440, height: 900, touch: false };
const PHONE = { width: 390, height: 844, touch: true };
const LOWER = ['apron-trap', 'toe-wells', 'lane-wells'];

const SCENARIOS = {
  map: (b, o, c) => sameMountain(b, o, { ...DESKTOP, tag: 'map', title: 'One mountain: the Hourglass Traverse on the same map as Kestrel to the Cache' }, c),
  'route-a': (b, o, c) => clean(b, o, { ...DESKTOP, tag: 'route-a', title: 'Route A on a desktop, mouse and keyboard: HOURGLASS-TOUR-0801, eight guests by North Bowl and the Rope Gate', seed: SEED, guests: 8, preset: 'rope-gate', control: true, mark: LOWER, holdTop: true, paceTest: true, midHold: [1700, 1950], gully: true, entry: 'Rope Gate' }, c),
  'route-b-phone': (b, o, c) => clean(b, o, { ...PHONE, tag: 'route-b-phone', title: 'Route B on a phone (390 x 844), touch only: HOURGLASS-TOUR-0801 by the upper entry', seed: SEED, guests: 8, preset: 'upper-entry', mark: ['west-pocket', ...LOWER], gully: true, entry: 'upper entry' }, c),
  'five-phone': (b, o, c) => clean(b, o, { ...PHONE, tag: 'five-phone', title: 'A group of five on a phone, touch only: HOURGLASS-TOUR-FIVE by the upper entry', seed: FIVE_SEED, fixture: 'hourglass-five', guests: 5, preset: 'upper-entry', mark: ['west-pocket', ...LOWER], gully: true, entry: 'upper entry' }, c),
  'cancel-phone': (b, o, c) => cancelled(b, o, { ...PHONE, tag: 'cancel-phone', title: 'Cancel the Traverse on a phone, touch only: HOURGLASS-TOUR-LOADED, a loaded morning', seed: LOADED_SEED, fixture: 'hourglass-loaded', guests: 6, preset: 'upper-entry', mark: [], loaded: true }, c),
  closed: (b, o, c) => clean(b, o, { ...DESKTOP, tag: 'closed', title: 'Both gates posted closed, on a desktop: HOURGLASS-TOUR-CLOSED rerouted inside the resort', seed: CLOSED_SEED, fixture: 'hourglass-closed', guests: 7, preset: 'upper-entry', mark: [], gatesClosed: true, reroute: 'ridge-homeward', gully: false }, c),
  injury: (b, o, c) => incident(b, o, { ...DESKTOP, tag: 'injury', title: 'An injury below the cliff band, on a desktop: the cliff left unmarked, Tomas on foot from where the sled track ends', seed: SEED, guests: 8, preset: 'upper-entry', mark: LOWER, expect: 'injury' }, c),
  'lost-phone': (b, o, c) => incident(b, o, { ...PHONE, tag: 'lost-phone', title: 'A lost guest on a phone, touch only: the dead-end bench left unmarked', seed: SEED, guests: 8, preset: 'upper-entry', mark: ['west-pocket', 'toe-wells', 'lane-wells'], expect: 'lost' }, c),
  'tree-well': (b, o, c) => incident(b, o, { ...DESKTOP, tag: 'tree-well', title: 'A tree well beside the glade lane, on a desktop, with Ines and the snowcat called', seed: SEED, guests: 8, preset: 'upper-entry', mark: ['west-pocket', 'apron-trap', 'toe-wells'], expect: 'tree-well', snowcat: true }, c),
};

async function main() {
  await mkdir(outDir, { recursive: true });
  let origin = arg('url', null);
  let server = null;
  if (origin) origin = origin.replace(/\/powderhounds\/?$/, '');
  else {
    if (!existsSync(join(repoRoot, 'powderhounds', 'index.html'))) throw new Error('No build at ../powderhounds/. Run `npm run build` first.');
    ({ server, origin } = await serveRepo());
  }
  console.log(`PowderHounds Hourglass Traverse check against ${origin}/powderhounds/ at ${SPEED}x`);
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });

  const want = ONLY ? ONLY.split(',') : Object.keys(SCENARIOS);
  const results = [];
  for (const tag of want) {
    if (!SCENARIOS[tag]) throw new Error(`No scenario called ${tag}. There are: ${Object.keys(SCENARIOS).join(', ')}`);
    const check = new Check(tag);
    for (const old of await readdir(outDir)) if (new RegExp(`^${PREFIX}-${tag}-\\d+-`).test(old)) await rm(join(outDir, old));
    try {
      results.push(await SCENARIOS[tag](browser, origin, check));
    } catch (error) {
      check.ok(false, `${tag} ran to the end`, error instanceof Error ? error.message : String(error));
      results.push({ tag, check, debrief: null });
    }
  }
  await browser.close();
  server?.close();

  const all = results.map((r) => r.check);
  const failed = all.flatMap((c) => c.failed.map((f) => `${c.name}: ${f.label}${f.detail ? ` (${f.detail})` : ''}`));
  const total = all.reduce((n, c) => n + c.results.length, 0);
  await writeFile(join(outDir, 'hourglass-summary.json'), JSON.stringify({ speed: SPEED, origin, scenarios: results.map((r) => ({ tag: r.tag, passed: r.check.results.filter((x) => x.pass).length, failed: r.check.failed.length, total: r.check.results.length, rank: r.debrief?.rank ?? null, score: r.debrief ? Math.round(r.debrief.total) : null })), failed }, null, 2));
  console.log(`\n${total - failed.length} of ${total} Hourglass Traverse checks passed.`);
  if (failed.length) {
    console.log('Failed:');
    for (const f of failed) console.log(`  - ${f}`);
    process.exit(1);
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
