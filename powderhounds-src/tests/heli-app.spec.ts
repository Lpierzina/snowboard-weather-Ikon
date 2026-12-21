// Heli-Drop's app layer: the explanations kept on the device, the panels the HUD draws, and what the controller is
// asked to play for the aircraft. The panels are rendered as the HUD renders them, from a real sim.
import { describe, expect, it } from 'vitest';
import type { App } from '../src/app/app';
import type { KeyValueStorage } from '../src/app/day-off-store';
import { HELI_LEARNED_KEY, loadLearned, resetLearned, saveLearned } from '../src/app/heli-store';
import type { HapticSink } from '../src/app/haptic-events';
import { HELI_HAPTICS, SimHaptics } from '../src/app/haptic-events';
import { HAPTIC_PATTERNS } from '../src/app/haptic-patterns';
import type { PlayOptions, PlayResult } from '../src/app/haptics';
import { HeliDropSim } from '../src/sim/heli-drop';
import { SNOWCAT_NIGHT_SEED, HELI_DROP_EXPERT_SEED, HELI_DROP_SEED, HELI_DROP_STORM_SEED, SCENARIOS } from '../src/sim/scenario';
import type { HeliCue, SimEvent } from '../src/sim/types';
import { LANDMARKS } from '../src/sim/resort';
import { wildWhere } from '../src/sim/wild-mountain';
import { heliDebrief, heliPanel } from '../src/ui/heli-panels';
import { otherScenarios, whereAmI } from '../src/ui/panels';
import { DT, doChecklist, flyToRouteBoard, stepFor, waitForDescent, walkTo } from './heli-drive';
import { GEAR_CHECKS } from '../src/sim/heli-drop-plan';

class Memory implements KeyValueStorage {
  data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
}

class Sink implements HapticSink {
  plays: { id: string; options?: PlayOptions }[] = [];
  play(id: string, options?: PlayOptions): PlayResult {
    this.plays.push({ id, options });
    return { ok: true, voice: this.plays.length };
  }
  cancelPattern(): number {
    return 0;
  }
}

/** The parts of App the panels read. */
const appFor = (sim: HeliDropSim, controller = false): App => ({ heli: sim, sim, controllerActive: controller, padHud: false, touch: false, seed: HELI_DROP_SEED, playingMoxie: false }) as unknown as App;

/** The data-act="heli" buttons a panel offers: command, argument, and whether it is refused. */
function buttons(html: string): { cmd: string; a: string; locked: boolean; label: string }[] {
  const out: { cmd: string; a: string; locked: boolean; label: string }[] = [];
  for (const m of html.matchAll(/<button[^>]*data-act="heli"([^>]*)>(.*?)<\/button>/g)) {
    const attrs = m[1];
    out.push({
      cmd: /data-cmd="([^"]*)"/.exec(attrs)?.[1] ?? '',
      a: /data-a="([^"]*)"/.exec(attrs)?.[1] ?? '',
      locked: attrs.includes('aria-disabled="true"'),
      label: (/<span class="btn__label">([^<]*)/.exec(m[2])?.[1] ?? '').trim(),
    });
  }
  return out;
}

describe('heli-drop explanations on the device', () => {
  it('keeps which explanations were read, never anything about the checks', () => {
    const store = new Memory();
    expect(loadLearned(store)).toEqual([]);
    expect(saveLearned(store, ['gps', 'meet', 'transceiver'])).toBe(true);
    expect(loadLearned(store)).toEqual(['meet', 'transceiver', 'gps']);
    expect(JSON.parse(store.getItem(HELI_LEARNED_KEY)!)).toEqual(['meet', 'transceiver', 'gps']);
    store.setItem(HELI_LEARNED_KEY, '["meet","not-an-id",3]');
    expect(loadLearned(store)).toEqual(['meet']);
    store.setItem(HELI_LEARNED_KEY, '{oops');
    expect(loadLearned(store)).toEqual([]);
    expect(resetLearned(store)).toBe(true);
    expect(loadLearned(store)).toEqual([]);
    expect(loadLearned(null)).toEqual([]);
    expect(saveLearned(null, ['meet'])).toBe(false);
  });
});

describe('heli-drop panels', () => {
  it('the helipad checklist shows every guest, every check, GPS on its own line, and why boarding waits', () => {
    const sim = new HeliDropSim(HELI_DROP_SEED);
    const html = heliPanel(appFor(sim));
    for (const g of sim.hd.guests) expect(html).toContain(g.name);
    expect(html.match(/GPS tracking: starts with the flight/g)).toHaveLength(4);
    expect(html).toContain('data-explain="meet"');
    const b = buttons(html);
    expect(b.find((x) => x.cmd === 'explained')?.locked).toBe(false);
    expect(b.find((x) => x.cmd === 'board')?.locked).toBe(true);
    // One button a guest checks them in: meeting, the kit and any fix, in one.
    expect(b.filter((x) => x.cmd === 'checkin')).toHaveLength(4);
    expect(html).toContain('data-heli-step');
    expect(html).toContain('to check them in (0 of 4)');
  });

  it('one press a guest checks them in, kit fixed on the spot; one press at the aircraft boards everyone', () => {
    const sim = new HeliDropSim(HELI_DROP_SEED);
    stepFor(sim, 30, () => sim.hd.guests.every((g) => g.mode !== 'arriving'));
    stepFor(sim, 30);
    for (const g of sim.hd.guests) {
      walkTo(sim, g.pos, 25);
      sim.dismissExplanation();
      expect(sim.currentInteraction()?.label).toBe(`Check in ${g.name.split(' ')[0]}`);
      expect(sim.interact().ok).toBe(true);
      expect(g.met).toBe(true);
      for (const item of GEAR_CHECKS) expect(g.checks[item], `${g.name} ${item}`).toBe('ready');
    }
    // A guest with a fault in the kit had it put right, and the record says what.
    expect(sim.state.timeline.some((l) => /Rechecked/.test(l.text))).toBe(true);
    expect(sim.currentInteraction()?.id).not.toBe('heli-meet');
    walkTo(sim, sim.hd.heli.pos, 40);
    sim.dismissExplanation();
    expect(sim.currentInteraction()).toMatchObject({ id: 'heli-board', ok: true });
    expect(sim.interact().ok).toBe(true);
    expect(sim.hd.checklist.briefing).toBe(true);
    expect(sim.hd.checklist.moxieReady).toBe(true);
    expect(sim.hd.stage).toBe('flight-out');
    // Everyone walks to the door, skis carried: the Lead off their skis, drawn walking.
    expect(sim.state.player.mode).toBe('foot');
    let walking = false;
    stepFor(sim, 60, () => {
      walking ||= sim.state.guests.some((g) => g.state === 'skiing' && g.hiking);
      return sim.hd.leadAboard;
    });
    expect(walking).toBe(true);
    expect(sim.hd.moxieAboard).toBe(true);
    expect(sim.hd.leadAboard).toBe(true);
  });

  it('every pilot question, route and call is a button, refused routes say why', () => {
    const sim = new HeliDropSim(HELI_DROP_EXPERT_SEED);
    doChecklist(sim);
    stepFor(sim, 400, () => sim.hd.dialogue !== null);
    const ask = buttons(heliPanel(appFor(sim)));
    expect(ask.filter((x) => x.cmd === 'dialogue').map((x) => x.a).sort()).toEqual(['direct', 'recon']);
    flyToRouteBoard(sim, true);
    const html = heliPanel(appFor(sim));
    const board = buttons(html);
    const routes = board.filter((x) => x.cmd === 'route');
    expect(routes.map((x) => x.a)).toEqual(['glacier-bowl', 'eagle-spine', 'timber-ghost', 'black-fang']);
    expect(routes.find((x) => x.a === 'black-fang')?.locked).toBe(true);
    expect(html).toContain('Needs authorisation from base');
    expect(board.find((x) => x.cmd === 'authorise')?.locked).toBe(false);
    expect(sim.requestAuthorisation().ok).toBe(true);
    expect(buttons(heliPanel(appFor(sim))).find((x) => x.a === 'black-fang')?.locked).toBe(false);
  });

  it('the descent panel carries the group commands, the stop and the call to make', () => {
    const sim = new HeliDropSim(HELI_DROP_SEED);
    doChecklist(sim);
    flyToRouteBoard(sim, true);
    sim.chooseRoute('glacier-bowl');
    waitForDescent(sim);
    const html = heliPanel(appFor(sim, true));
    expect(html).toContain('next: Bowl Rim');
    expect(buttons(html).filter((x) => x.cmd === 'order').map((x) => x.a)).toEqual(['hold', 'follow', 'slow']);
    expect(html).toContain('D-pad ↑ to use this panel');
    sim.setMoveTarget({ x: 1540, y: 1260 });
    stepFor(sim, 120, () => sim.hd.decision !== null);
    expect(sim.hd.decision).not.toBeNull();
    const call = buttons(heliPanel(appFor(sim)));
    expect(call.filter((x) => x.cmd === 'decide').length).toBeGreaterThanOrEqual(2);
  });

  it('the debrief shows the measured results and a way to fly again', () => {
    const sim = new HeliDropSim(HELI_DROP_STORM_SEED);
    const html = heliDebrief(appFor(sim));
    expect(html).toContain('HELI-DROP — TRIP RESULTS');
    expect(html).toContain('data-act="restart"');
    expect(html).toContain('data-cmd="explain-reset"');
  });

  it('every results screen offers each other scenario to play next', () => {
    const sim = new HeliDropSim(HELI_DROP_STORM_SEED);
    const html = heliDebrief(appFor(sim));
    expect(html).toContain('Play another scenario');
    // Each card plays its scenario in one click: the act that restarts on it and goes straight in.
    const seeds = [...html.matchAll(/class="seed" data-act="play-scenario" data-seed="([^"]+)"/g)].map((m) => m[1]);
    expect(seeds).toEqual(SCENARIOS.map((x) => x.seed).filter((seed) => seed !== HELI_DROP_SEED));
    expect(otherScenarios({ seed: SNOWCAT_NIGHT_SEED } as unknown as App)).not.toContain(`data-seed="${SNOWCAT_NIGHT_SEED}"`);
  });
});

describe('heli-drop haptics', () => {
  it('the aircraft is felt for its moments and never over an alert', () => {
    const sim = new HeliDropSim(HELI_DROP_SEED);
    const sink = new Sink();
    const adapter = new SimHaptics(sink);
    for (const cue of ['spool', 'liftoff', 'cruise', 'touchdown', 'door', 'hold', 'skid', 'downwash', 'shutdown'] as HeliCue[]) {
      adapter.handleEvent({ kind: 'heli', cue, strength: 0.8 } as SimEvent, sim.state);
    }
    expect(sink.plays.map((p) => p.id)).toEqual(['heli-spool', 'heli-liftoff', 'heli-touchdown', 'heli-hold', 'heli-skid', 'heli-downwash', 'heli-shutdown']);
    for (const id of Object.values(HELI_HAPTICS)) {
      expect(HAPTIC_PATTERNS[id!].priority).toBeLessThan(HAPTIC_PATTERNS['guest-separated'].priority);
      expect(HAPTIC_PATTERNS[id!].priority).toBeLessThan(HAPTIC_PATTERNS['moxie-alert'].priority);
    }
  });

  it('a real trip emits the aircraft’s cues in the order they happen, a hold on the storm seed included', () => {
    const sim = new HeliDropSim(HELI_DROP_STORM_SEED);
    doChecklist(sim);
    const cues: string[] = [];
    for (let t = 0; t < 500 && !sim.hd.dialogue; t += DT) {
      sim.step(DT);
      for (const e of sim.drainEvents()) if (e.kind === 'heli' && e.cue !== 'cruise' && e.cue !== 'door' && e.cue !== 'downwash') cues.push(e.cue);
    }
    expect(cues[0]).toBe('hold');
    expect(cues).toContain('spool');
    expect(cues.indexOf('liftoff')).toBeGreaterThan(cues.indexOf('spool'));
  });
});

describe('heli-drop on the shared views', () => {
  it('the resort’s machines and explosives stay at the resort: greyed in the dock and refused by the sim', () => {
    const sim = new HeliDropSim(HELI_DROP_SEED);
    const tools = sim.abilities();
    for (const a of tools) {
      if (a.id === 'moxie-search' || a.id === 'moxie-recall' || a.id === 'probe') continue;
      expect(a.ok, a.id).toBe(false);
      expect(a.reason).toBe('Stays at the resort on a heli trip');
    }
    for (const r of [sim.launchDrone(null), sim.callSnowcat(), sim.fireCannon('north-bowl'), sim.useCharge(), sim.callHelicopter()]) expect(r.ok).toBe(false);
    expect(sim.state.heli.state).not.toBe('inbound');
  });

  it('the shared aircraft the map draws is the trip’s own helicopter, in the region the party is in', () => {
    const sim = new HeliDropSim(HELI_DROP_SEED);
    stepFor(sim, 1);
    expect(sim.state.heli.state).toBe('landed');
    expect(sim.state.heli.pos).toEqual(sim.hd.heli.pos);
    doChecklist(sim);
    stepFor(sim, 30, () => sim.hd.heli.agl > 100);
    expect(sim.state.heli.state).toBe('inbound');
    expect(sim.state.heli.altitude).toBeGreaterThan(0);
    flyToRouteBoard(sim, false);
    expect(sim.hd.region).toBe('wild');
    expect(sim.state.heli.pos).toEqual(sim.hd.heli.pos);
  });

  it('the HUD names Wild Mountain places there, never the resort’s', () => {
    const sim = new HeliDropSim(HELI_DROP_SEED);
    doChecklist(sim);
    flyToRouteBoard(sim, false);
    expect(sim.chooseRoute('glacier-bowl').ok).toBe(true);
    waitForDescent(sim);
    const where = whereAmI(sim.state);
    expect(where).toBe('At Summit Landing');
    for (const p of [{ x: 1540, y: 1260 }, { x: 2260, y: 6300 }, { x: 600, y: 5000 }, { x: 2200, y: 1500 }]) {
      const w = wildWhere(p);
      for (const id of Object.keys(LANDMARKS)) expect(w).not.toContain(LANDMARKS[id as keyof typeof LANDMARKS].name);
    }
    expect(wildWhere({ x: 1540, y: 1260 })).toBe('At Bowl Rim');
  });
});
