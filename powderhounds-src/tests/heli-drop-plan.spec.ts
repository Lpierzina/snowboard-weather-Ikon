// The Heli-Drop rules that need no simulation: the guests, the departure checks, the weather limits, which routes a
// group may be dropped for, and the one-more-drop offer.
import { describe, expect, it } from 'vitest';
import {
  FUEL,
  GEAR_CHECKS,
  HELIPAD,
  HELI_LIMITS,
  MIN_BATTERY,
  TRIP_CHANNEL,
  bonusBlock,
  canAuthoriseCouloir,
  departureBlock,
  fix,
  heliGuests,
  heliSky,
  inspect,
  landingZoneStatus,
  lzHold,
  newGuestChecks,
  routeOptions,
  seenFromAir,
  wildConditions,
} from '../src/sim/heli-drop-plan';
import type { DepartureChecklist, HeliSky, Recon } from '../src/sim/heli-drop-plan';
import { HELI_DROP_EXPERT_SEED, HELI_DROP_SEED, HELI_DROP_STORM_SEED, scenarioKind } from '../src/sim/scenario';
import { LIFTS } from '../src/sim/lifts';
import { routeClearance, walkable, zoneAt } from '../src/sim/resort';
import { slopeAt } from '../src/sim/relief';
import { dist } from '../src/sim/geometry';
import { LANDING_ZONES } from '../src/sim/wild-mountain';

const CALM: HeliSky = { label: 'test', windKmh: 10, visibility: 0.95, ceiling: 7000, snowRate: 0, cloudCover: 0.1 };
const UNSEEN: Recon = { flown: false, fang: 'unseen', spine: 'unseen', rim: 'unseen' };
const aboard = (seed: string) => heliGuests(seed).map((g) => ({ name: g.name, ability: g.ability, aboard: true }));

describe('heli-drop plan', () => {
  it('the seeds open the Heli-Drop scenario', () => {
    for (const seed of [HELI_DROP_SEED, HELI_DROP_EXPERT_SEED, HELI_DROP_STORM_SEED, 'HELI-DROP-77']) expect(scenarioKind(seed)).toBe('heli-drop');
    expect(HELI_DROP_SEED).toBe('HELI-DROP-1201');
  });

  it('always four distinct guests, skiers and snowboarders mixed, on every seed', () => {
    for (const seed of [HELI_DROP_SEED, HELI_DROP_EXPERT_SEED, HELI_DROP_STORM_SEED, 'HELI-DROP-5', 'HELI-DROP-ABC']) {
      const g = heliGuests(seed);
      expect(g).toHaveLength(4);
      expect(new Set(g.map((x) => x.name)).size).toBe(4);
      expect(new Set(g.map((x) => x.outfit)).size).toBe(4);
      expect(g.some((x) => x.kind === 'ski')).toBe(true);
      expect(g.some((x) => x.kind === 'board')).toBe(true);
      expect(g.map((x) => x.id)).toEqual([0, 1, 2, 3]);
    }
  });

  it('the default seed brings one fault per guest, each a different kind', () => {
    const findings = heliGuests(HELI_DROP_SEED).map((g) => {
      const c = newGuestChecks(g);
      return GEAR_CHECKS.map((item) => inspect(c, item)).filter((r) => r.status === 'fault').map((r) => r.finding);
    });
    expect(findings.map((f) => f.length)).toEqual([1, 1, 1, 1]);
    expect(findings[0][0]).toMatch(/SEARCH, not SEND/);
    expect(findings[1][0]).toMatch(/channel 4/);
    expect(findings[2][0]).toMatch(/Chin strap/);
    expect(findings[3][0]).toMatch(new RegExp(`below ${MIN_BATTERY}%`));
  });

  it('a fix puts the fault right and the recheck passes', () => {
    for (const g of heliGuests(HELI_DROP_SEED)) {
      const c = newGuestChecks(g);
      for (const item of GEAR_CHECKS) {
        if (inspect(c, item).status === 'fault') fix(c, item);
        expect(inspect(c, item).status).toBe('ready');
      }
      expect(c.kit.radioChannel).toBe(TRIP_CHANNEL);
    }
  });

  it('the transceiver check is not GPS tracking: passing it leaves flight-following off', () => {
    const c = newGuestChecks(heliGuests(HELI_DROP_SEED)[0]);
    fix(c, 'transceiver');
    c.transceiver = inspect(c, 'transceiver').status;
    expect(c.transceiver).toBe('ready');
    expect(c.gps).toBe('off');
    expect(inspect(c, 'transceiver').finding).not.toMatch(/GPS|track/i);
  });

  it('the departure checklist names the first thing still in the way, in order', () => {
    const defs = heliGuests(HELI_DROP_SEED);
    const names = defs.map((d) => d.name);
    const list: DepartureChecklist = { guests: defs.map(newGuestChecks), moxieReady: false, briefing: false, boarded: false };
    expect(departureBlock(list, names)).toBe('Meet the group: 0 of 4 here');
    for (const g of list.guests) g.present = true;
    expect(departureBlock(list, names)).toBe('Priya Raman: transceiver check not done');
    list.guests[0].transceiver = inspect(list.guests[0], 'transceiver').status;
    expect(departureBlock(list, names)).toBe('Priya Raman: transceiver check needs fixing');
    for (const g of list.guests) {
      for (const item of GEAR_CHECKS) {
        fix(g, item);
        g[item] = inspect(g, item).status;
      }
    }
    expect(departureBlock(list, names)).toBe('Get Moxie ready: harness and cabin lead');
    list.moxieReady = true;
    expect(departureBlock(list, names)).toMatch(/briefing/);
    list.briefing = true;
    expect(departureBlock(list, names)).toBe('Board the helicopter');
    list.boarded = true;
    expect(departureBlock(list, names)).toBeNull();
  });

  it('the helipad sits on flat, open ground away from the lifts, the roads and the buildings', () => {
    const p = HELIPAD.pos;
    expect(slopeAt(p).pitch).toBeLessThan(0.08);
    expect(zoneAt(p)).toBeNull();
    expect(walkable(p)).toBe(true);
    expect(routeClearance(p)).toBeLessThan(-150);
    for (const lift of Object.values(LIFTS)) {
      expect(dist(p, lift.base)).toBeGreaterThan(250);
      expect(dist(p, lift.top)).toBeGreaterThan(250);
    }
  });

  it('weather is the seed’s: the same seed is the same day, and the storm seed holds flying until it clears', () => {
    expect(heliSky(HELI_DROP_SEED, 'wild', 400)).toEqual(heliSky(HELI_DROP_SEED, 'wild', 400));
    for (const t of [0, 300, 900, 1800]) expect(lzHold(heliSky(HELI_DROP_SEED, 'wild', t), LANDING_ZONES['summit-lz'])).toBeNull();
    expect(lzHold(heliSky(HELI_DROP_STORM_SEED, 'wild', 10), LANDING_ZONES['summit-lz'])).toMatch(/visibility/);
    expect(lzHold(heliSky(HELI_DROP_STORM_SEED, 'wild', 150), LANDING_ZONES['summit-lz'])).not.toBeNull();
    expect(lzHold(heliSky(HELI_DROP_STORM_SEED, 'wild', 400), LANDING_ZONES['summit-lz'])).toBeNull();
    // The resort clears first: the hold is the mountain's weather, not the pad's.
    expect(heliSky(HELI_DROP_STORM_SEED, 'resort', 100).visibility).toBeGreaterThan(HELI_LIMITS.visibility);
  });

  it('wind closes the exposed landing zones first and the valley last', () => {
    const windy: HeliSky = { ...CALM, windKmh: 60 };
    const status = landingZoneStatus(windy);
    expect(status['summit-lz']).toMatch(/wind/);
    expect(status['valley-lz']).toBeNull();
    expect(landingZoneStatus({ ...CALM, visibility: HELI_LIMITS.visibility - 0.05 })['valley-lz']).toMatch(/visibility/);
  });

  it('expert routes need every guest to be expert, with the reason given', () => {
    // The storm day flies two strong advanced riders with two experts; the canonical day flies four experts.
    const opts = routeOptions(aboard(HELI_DROP_STORM_SEED), UNSEEN, CALM, false);
    const by = Object.fromEntries(opts.map((o) => [o.id, o]));
    expect(by['glacier-bowl'].available).toBe(true);
    expect(by['timber-ghost'].available).toBe(true);
    expect(by['eagle-spine'].available).toBe(false);
    expect(by['eagle-spine'].reasons).toEqual(['Jonas and Dale are not an expert rider']);
    expect(routeOptions(aboard(HELI_DROP_EXPERT_SEED), UNSEEN, CALM, false).find((o) => o.id === 'eagle-spine')!.available).toBe(true);
    expect(heliGuests(HELI_DROP_SEED).every((g) => g.ability === 'expert')).toBe(true);
    expect(routeOptions(aboard(HELI_DROP_SEED), UNSEEN, CALM, false).find((o) => o.id === 'eagle-spine')!.available).toBe(true);
  });

  it('the couloir needs expert guests, a recon look, good weather and authorisation, every one of them', () => {
    const experts = aboard(HELI_DROP_EXPERT_SEED);
    const fang = (recon: Recon, sky: HeliSky, auth: boolean, guests = experts) => routeOptions(guests, recon, sky, auth).find((o) => o.id === 'black-fang')!;
    expect(fang(UNSEEN, CALM, true).reasons).toContain('Not seen from the air: fly the recon pass first');
    const stable = seenFromAir(wildConditions(HELI_DROP_EXPERT_SEED));
    expect(stable.fang).toBe('stable');
    expect(fang(stable, CALM, false).reasons).toEqual(['Needs authorisation from base']);
    expect(canAuthoriseCouloir(experts, stable, CALM)).toBe(true);
    expect(fang(stable, CALM, true).available).toBe(true);
    expect(fang(stable, { ...CALM, visibility: 0.6 }, true).reasons).toContain('Visibility is below the couloir minimum');
    expect(fang(stable, { ...CALM, windKmh: 40 }, true).reasons).toContain('Too windy on top for the couloir');
    expect(fang(stable, CALM, true, aboard(HELI_DROP_STORM_SEED)).available).toBe(false);
    const storm = seenFromAir(wildConditions(HELI_DROP_STORM_SEED));
    expect(fang(storm, CALM, true).reasons).toContain('Fresh sluff and slab in the couloir from the air');
    expect(canAuthoriseCouloir(experts, storm, CALM)).toBe(false);
  });

  it('one more drop at most, and only with the fuel, the daylight and the weather for it', () => {
    const ok = { drops: 1, fuel: 110, hour: 12, sky: CALM, openIncident: false, groupSize: 4 };
    expect(bonusBlock(ok)).toBeNull();
    expect(bonusBlock({ ...ok, drops: 2 })).toBe('One more drop has already been flown');
    expect(bonusBlock({ ...ok, openIncident: true })).toMatch(/incident/);
    expect(bonusBlock({ ...ok, hour: 15.2 })).toMatch(/late/);
    expect(bonusBlock({ ...ok, fuel: FUEL.reserve + FUEL.homeCost + FUEL.bonusCost - 1 })).toMatch(/fuel/);
    expect(bonusBlock({ ...ok, sky: { ...CALM, windKmh: 70 } })).toMatch(/Weather/);
    expect(bonusBlock({ ...ok, groupSize: 0 })).toMatch(/Nobody/);
  });
});
