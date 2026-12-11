// Scripted play for the heli-drop tests: a player at the controls, pressing what a player presses.
import { closestPointOnPolyline, dist, normalize, pointAlong, sub } from '../src/sim/geometry';
import type { Vec } from '../src/sim/geometry';
import { GEAR_CHECKS } from '../src/sim/heli-drop-plan';
import type { HeliDropSim } from '../src/sim/heli-drop';
import { WILD_ROUTES } from '../src/sim/wild-mountain';

export const DT = 0.1;

export function stepFor(sim: HeliDropSim, seconds: number, until?: () => boolean): boolean {
  for (let t = 0; t < seconds; t += DT) {
    sim.step(DT);
    if (until?.()) return true;
  }
  return until ? until() : true;
}

export function walkTo(sim: HeliDropSim, to: Vec, within = 30, seconds = 30): boolean {
  sim.setMoveTarget(to);
  const ok = stepFor(sim, seconds, () => dist(sim.state.player.pos, to) <= within);
  sim.setMoveTarget(null);
  return ok;
}

/** Meet, check and fix everyone; ready Moxie; take the briefing; board. */
export function doChecklist(sim: HeliDropSim): void {
  const hd = sim.hd;
  stepFor(sim, 30, () => hd.guests.every((g) => dist(g.pos, sim.state.player.pos) < 400 && g.mode !== 'arriving' || g.mode === 'waiting'));
  stepFor(sim, 30);
  for (const g of hd.guests) {
    walkTo(sim, g.pos, 25);
    sim.dismissExplanation();
    expectOk(sim.meetGuest(g.id), `meet ${g.name}`);
    for (const item of GEAR_CHECKS) {
      expectOk(sim.checkGuest(g.id, item), `check ${g.name} ${item}`);
      if (g.checks[item] === 'fault') expectOk(sim.fixGuest(g.id, item), `fix ${g.name} ${item}`);
      sim.dismissExplanation();
    }
  }
  stepFor(sim, 6);
  walkTo(sim, sim.state.moxie.pos, 20);
  expectOk(sim.readyMoxie(), 'moxie');
  sim.dismissExplanation();
  walkTo(sim, sim.hd.heli.pos, 40);
  expectOk(sim.takeBriefing(), 'briefing');
  sim.dismissExplanation();
  expectOk(sim.board(), 'board');
  sim.dismissExplanation();
}

export function expectOk(r: { ok: boolean; reason?: string }, what: string): void {
  if (!r.ok) throw new Error(`${what}: ${r.reason}`);
}

/** Fly out to the pilot's question, answer it, and wait for the route board. */
export function flyToRouteBoard(sim: HeliDropSim, recon: boolean): void {
  if (!stepFor(sim, 200, () => sim.hd.dialogue !== null)) throw new Error(`no dialogue: ${sim.hd.heli.status}`);
  expectOk(sim.chooseDialogue(recon ? 'recon' : 'direct'), 'dialogue');
  sim.dismissExplanation();
  if (!stepFor(sim, 200, () => sim.hd.routes.length > 0 && sim.hd.heli.phase === 'hover')) throw new Error(`no route board: ${sim.hd.heli.status}`);
}

export function waitForDescent(sim: HeliDropSim): void {
  if (!stepFor(sim, 120, () => sim.hd.stage === 'descent')) throw new Error(`no descent: ${sim.hd.stage} ${sim.hd.heli.status}`);
  sim.dismissExplanation();
}

/**
 * Ride the Lead down the chosen route by the stick, stopping at each regroup point until the group is in, taking
 * the first offered choice at each decision unless told otherwise. Returns when the group is at the valley pickup.
 */
export function rideDown(sim: HeliDropSim, opts: { seconds?: number; choose?: (stop: string) => string; onStep?: () => boolean } = {}): boolean {
  const s = sim.state;
  const hd = sim.hd;
  const release = (): void => {
    sim.setMoveInput({ x: 0, y: 0 });
    sim.setBrake(false);
  };
  for (let t = 0; t < (opts.seconds ?? 900); t += DT) {
    if (hd.stage !== 'descent') {
      release();
      return hd.stage === 'pickup';
    }
    if (opts.onStep?.() || sim.state.phase !== 'heli-drop') {
      release();
      return false;
    }
    if (hd.decision) sim.decide(opts.choose?.(hd.decision.stopId) || hd.decision.options[0].id);
    const route = WILD_ROUTES[hd.route!];
    const at = closestPointOnPolyline(s.player.pos, route.line).along;
    const stop = route.stops[hd.stopIndex];
    let aim = pointAlong(route.line, at + 90);
    let brake = (s.player.ride?.speed ?? 0) > 26;
    const waiting = stop && dist(s.player.pos, stop.pos) < 60 && !hd.regroup?.gathered;
    if (waiting) {
      aim = s.player.pos;
      brake = true;
    }
    const d = sub(aim, s.player.pos);
    sim.setMoveInput(waiting ? { x: 0, y: 0 } : normalize(d));
    sim.setBrake(brake);
    sim.step(DT);
  }
  release();
  return false;
}

/**
 * Ride the way a player in a hurry does: the stick on a point well down the line, cutting the corners, the brake only
 * above a high speed, A at every takeoff, and no stop and no call anywhere. Steps at sixty a second, as the game does.
 * Returns the guests' tumbles and the incidents on the way.
 */
export function rideHard(sim: HeliDropSim, opts: { seconds?: number; ahead?: number; cap?: number } = {}): { down: boolean; tumbles: number; incidents: string[] } {
  const s = sim.state;
  const hd = sim.hd;
  const dt = 1 / 60;
  const riders = (sim as unknown as { riders: { ride: { tumbles: number } | null }[] }).riders;
  let down = false;
  for (let t = 0; t < (opts.seconds ?? 900); t += dt) {
    if (hd.stage !== 'descent' || s.phase !== 'heli-drop') {
      down = hd.stage === 'pickup';
      break;
    }
    const line = WILD_ROUTES[hd.route!].line;
    const at = closestPointOnPolyline(s.player.pos, line).along;
    sim.setMoveInput(normalize(sub(pointAlong(line, at + (opts.ahead ?? 200)), s.player.pos)));
    sim.setBrake((s.player.ride?.speed ?? 0) > (opts.cap ?? 60));
    if (sim.takeoffAhead() && (s.player.ride?.speed ?? 0) > 25) sim.requestRidePop();
    sim.step(dt);
  }
  sim.setMoveInput({ x: 0, y: 0 });
  sim.setBrake(false);
  return { down, tumbles: riders.reduce((n, r) => n + (r.ride?.tumbles ?? 0), 0), incidents: hd.incidents.map((i) => i.cause) };
}
