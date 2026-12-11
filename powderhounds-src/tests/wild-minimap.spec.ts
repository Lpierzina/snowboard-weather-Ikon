// The Wild Mountain's minimap: its own coordinates, centred on whoever is played, the line and what is left of it,
// the cliffs and landings, and never anything nobody knows yet.
import { describe, expect, it } from 'vitest';
import { closestPointOnPolyline, dist } from '../src/sim/geometry';
import { HeliDropSim, type HeliIncident } from '../src/sim/heli-drop';
import { HELI_DROP_SEED } from '../src/sim/scenario';
import { LETHAL_CLIFFS } from '../src/sim/wild-hazards';
import { LANDING_ZONES, WILD_ROUTES } from '../src/sim/wild-mountain';
import { WILD_MINIMAP_ZOOMS, wildMinimapModel, wildMinimapText } from '../src/ui/wild-minimap';
import { doChecklist, flyToRouteBoard, waitForDescent } from './heli-drive';

function onTheMountain(): HeliDropSim {
  const sim = new HeliDropSim(HELI_DROP_SEED);
  doChecklist(sim);
  flyToRouteBoard(sim, false);
  expect(sim.chooseRoute('glacier-bowl').ok).toBe(true);
  waitForDescent(sim);
  return sim;
}

const view = (sim: HeliDropSim, playing: 'lead' | 'moxie' = 'lead') => ({
  lead: sim.state.player.pos, leadFacing: sim.state.player.facing, moxie: sim.state.moxie.pos, moxieFacing: sim.state.moxie.facing, playing,
});

describe('the Wild Mountain minimap', () => {
  it('is centred on whoever is played, in the Wild Mountain’s own coordinates, and zooms', () => {
    const sim = onTheMountain();
    const near = wildMinimapModel(sim.hd, view(sim), 0, 1.5);
    const far = wildMinimapModel(sim.hd, view(sim), 2, 1.5);
    expect(near.centre).toEqual(sim.state.player.pos);
    expect(near.window.w).toBe(WILD_MINIMAP_ZOOMS[0] * 2);
    expect(far.window.w).toBeGreaterThan(near.window.w);
    expect(near.window.x + near.window.w / 2).toBeCloseTo(sim.state.player.pos.x);
    // The summit landing the party stands at is the Wild Mountain's, at its own numbers.
    expect(dist(near.lead, LANDING_ZONES['summit-lz'].pos)).toBeLessThan(200);
    const moxie = wildMinimapModel(sim.hd, view(sim, 'moxie'), 1, 1.5);
    expect(moxie.centre).toEqual(sim.state.moxie.pos);
    expect(moxie.playing).toBe('moxie');
  });

  it('shows the line ridden, the others, the next regroup, the landings and every lethal cliff, and what is left', () => {
    const sim = onTheMountain();
    const m = wildMinimapModel(sim.hd, view(sim), 1, 1.5);
    expect(m.route?.id).toBe('glacier-bowl');
    expect(m.others.map((o) => o.id).sort()).toEqual(['black-fang', 'eagle-spine', 'timber-ghost']);
    expect(m.nextStop?.name).toBe(WILD_ROUTES['glacier-bowl'].stops[0].name);
    expect(m.landings.find((l) => l.summit)?.id).toBe('summit-lz');
    expect(m.landings.find((l) => l.pickup)?.id).toBe('valley-lz');
    expect(m.cliffs).toHaveLength(LETHAL_CLIFFS.length);
    expect(m.guests).toHaveLength(4);
    expect(m.remaining!.distance).toBeGreaterThan(5000);
    expect(m.remaining!.vertical).toBeGreaterThan(1000);
    const text = wildMinimapText(m);
    expect(text[0]).toMatch(/Bowl Rim · \d+ m/);
    expect(text[1]).toMatch(/To pickup · \d+\.\d km · \d+ m vert/);
    // The distance left is measured along the line, not as the crow flies.
    const along = closestPointOnPolyline(sim.state.player.pos, WILD_ROUTES['glacier-bowl'].line).along;
    expect(m.remaining!.distance).toBeGreaterThan(dist(sim.state.player.pos, LANDING_ZONES['valley-lz'].pos) - along);
  });

  it('never shows a buried guest or where they are until the incident is located', () => {
    const sim = onTheMountain();
    const g = sim.hd.guests[1];
    g.mode = 'buried';
    const record: HeliIncident = { kind: 'slab', guestId: g.id, name: g.name, at: { ...g.pos }, cause: 'test', when: 0, personId: 0, located: null, lz: null, outcome: null };
    sim.hd.incidents.push(record);
    const hidden = wildMinimapModel(sim.hd, view(sim), 1, 1.5);
    expect(hidden.guests.map((x) => x.id)).not.toContain(g.id);
    expect(hidden.incident).toBeNull();
    record.located = 'moxie';
    const found = wildMinimapModel(sim.hd, view(sim), 1, 1.5);
    expect(found.guests.find((x) => x.id === g.id)?.down).toBe(true);
    expect(found.incident).toEqual(record.at);
  });
});
