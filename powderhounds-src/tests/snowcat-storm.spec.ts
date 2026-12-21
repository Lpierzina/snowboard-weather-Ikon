// THE SNOWCAT NIGHT, the second pass: Moxie's nose on the debris with squirrels about, the turbo, what the machine
// and the storm sound like (as numbers: nothing here can hear), the wipers, and how hard it snows.
import { describe, expect, it } from 'vitest';
import { CAT_RADIO, CAT_SOUND, STORM_SOUND, catRev, catVoice, radioStep, stormVoice } from '../src/app/cat-sound';
import { SLED_SOUND } from '../src/app/sled-sound';
import { HAPTIC_PATTERNS } from '../src/app/haptic-patterns';
import { catBlow, catSnow, catVeil, rescueSnow, rescueVeil } from '../src/game/chase/daylight';
import { wiperSweep } from '../src/game/chase/snowcat';
import { dist, normalize, sub } from '../src/sim/geometry';
import { HeliDropSim } from '../src/sim/heli-drop';
import { POINT, pointer } from '../src/sim/point-rescue';
import { SNOWCAT_NIGHT_SEED } from '../src/sim/scenario';
import { CAT_NIGHT, catNightWorld, catPilot, catStorm, driftAt, type CatNightState } from '../src/sim/snowcat-night';
import { SNOWCAT_DRIVE } from '../src/sim/snowcat-drive';
import { catHud } from '../src/ui/cat-panel';
import { catHands } from './cat-hands';

const DT = 1 / 30;

/** Past the night's opening scenes (the valley road, then the back of the machine) to the sticks. */
const openNight = (sim: HeliDropSim): void => {
  for (let i = 0; i < 4 && sim.hd.cat?.scene; i++) {
    sim.skipScene();
    sim.step(DT);
  }
};

function worldFor(sim: HeliDropSim) {
  const hd = sim.hd;
  const c = hd.cat as CatNightState;
  return catNightWorld(() => hd.point?.site.deposit ?? null, (q) => { const d = driftAt(c.drifts, q); return c.leg === 'up' && !!d && !d.cut; }, () => c.windfalls);
}

/** Up the road on the scenario's own pilot, at a share of its pace, until Moxie is out on the snow. */
function toTheSlide(attempt: number, pace = 1): HeliDropSim {
  const sim = new HeliDropSim(SNOWCAT_NIGHT_SEED, { attempt });
  const hd = sim.hd;
  const c = hd.cat as CatNightState;
  const world = worldFor(sim);
  for (let t = 0; t < 1000 && hd.stage !== 'descent'; t += DT) {
    if (c.scene && c.scene.t > 0.5) sim.skipScene();
    catHands(sim, world, { pace });
    sim.step(DT);
  }
  return sim;
}

describe('the Snowcat Night: Moxie’s nose on the debris', () => {
  it('the storm does not take her nose: the wind carries scent further than on a still day, all night', () => {
    for (const t of [0, 300, 600, 900]) expect(catStorm(t).sense).toBeGreaterThanOrEqual(1);
    expect(catStorm(900).sense).toBeLessThan(catStorm(0).sense);
    expect(POINT.scent.nose * catStorm(900).sense).toBeGreaterThanOrEqual(POINT.scent.nose);
  });

  it('played, she is told where the debris is, never sent to the trees, and what her nose says is people', () => {
    const sim = toTheSlide(0);
    const { hd, state: s } = sim;
    const p = hd.point!;
    expect(s.control.owner).toBe('moxie');
    expect(hd.hunt?.squirrels.length).toBeGreaterThan(0);
    sim.step(DT);
    expect(s.control.moxie.interaction).not.toMatch(/trees|Nothing on the air/);
    // Well down the road from it, with nothing on the air: the status says which way the slide lies and how far.
    const was = { ...s.moxie.pos };
    const road = (hd.cat as CatNightState).road;
    s.moxie.pos = { ...road[Math.floor(road.length / 2)] };
    const far = { ...s.moxie.pos };
    for (let u = 0; u < 12; u += DT) {
      s.moxie.pos = { ...far };
      sim.setDogInput({ x: 0, y: 0 });
      sim.step(DT);
    }
    expect(s.control.moxie.interaction).toMatch(/^The debris is (north|south|east|west|north-east|north-west|south-east|south-west) of here, \d+ m • /);
    s.moxie.pos = was;
    const said = new Set<string>();
    const subjects = new Set<string | null>();
    let cast = 0;
    let tick = 0;
    for (let u = 0; u < 420 && p.phase === 'rescue' && p.victims.some((v) => v.foundAt === null); u += DT) {
      tick++;
      const m = s.moxie;
      const at = pointer(p.sense);
      if (dist(m.pos, p.site.casts[cast % p.site.casts.length]) < 34) cast++;
      let to = p.site.casts[cast % p.site.casts.length];
      if (at.toward) to = { x: m.pos.x + at.toward.x * 80, y: m.pos.y + at.toward.y * 80 };
      const over = p.sense.under && p.sense.id !== null;
      const d = normalize(sub(to, m.pos));
      sim.setDogInput(over ? { x: 0, y: 0, focus: true, investigate: tick % 4 === 0 } : { x: d.x, y: d.y, focus: !!at.toward && at.what === 'scent', sprint: !at.toward });
      sim.step(DT);
      said.add(s.control.moxie.interaction.replace(/\d+/g, 'N'));
      subjects.add(sim.noseSubject());
    }
    const all = [...said].join(' | ');
    expect(all).not.toMatch(/Head for the trees|Nothing on the air|copter|helicopter/i);
    expect(all).toMatch(/scent, (ahead|behind|to the)/);
    expect(all).toMatch(/Right under you/);
    expect(subjects.has('human')).toBe(true);
    expect(p.victims.filter((v) => v.foundAt !== null).length).toBe(4);
  }, 90_000);

  it('a squirrel nearer than anyone under the snow is said to be a squirrel, and never as “head for the trees”', () => {
    const sim = toTheSlide(0);
    const { hd, state: s } = sim;
    const sq = hd.hunt!.squirrels[0];
    // Put her nose down beside one, well clear of anyone buried.
    s.moxie.pos = { x: sq.pos.x + 30, y: sq.pos.y };
    let squirrel = false;
    for (let u = 0; u < 3 && !squirrel; u += DT) {
      s.moxie.pos = { x: sq.pos.x + 30, y: sq.pos.y };
      sim.setDogInput({ x: 0, y: 0, focus: true });
      sim.step(DT);
      squirrel ||= sim.noseSubject() === 'squirrel' && /^Squirrel!/.test(s.control.moxie.interaction);
      expect(s.control.moxie.interaction).not.toMatch(/Head for the trees/);
    }
    expect(squirrel).toBe(true);
  }, 60_000);

  it('a slow drive up still leaves her a nose that finds them', () => {
    const sim = toTheSlide(1, 0.6);
    const p = sim.hd.point!;
    expect(p.storm.sense).toBeGreaterThanOrEqual(1);
    expect(POINT.scent.air * p.storm.sense).toBeGreaterThan(POINT.scent.air);
  }, 60_000);
});

describe('the Snowcat Night: the turbo', () => {
  const fresh = () => {
    const sim = new HeliDropSim(SNOWCAT_NIGHT_SEED);
    openNight(sim);
    return sim;
  };
  const drive = (sim: HeliDropSim, seconds: number, blade: boolean, stop: (c: CatNightState) => boolean = () => false, throttle?: number) => {
    const c = sim.hd.cat as CatNightState;
    const world = worldFor(sim);
    for (let t = 0; t < seconds && !stop(c) && !c.scene; t += DT) {
      const m = sim.state.cat.motion;
      if (!m) break;
      if (c.blade !== blade) sim.toggleCatBlade();
      const p = catPilot(c, m, world).input;
      sim.setSnowcatInput(throttle === undefined ? p : { ...p, throttle });
      sim.step(DT);
    }
  };

  it('comes in for two seconds as the machine pulls away, takes it over its pace, and is then out', () => {
    const sim = fresh();
    const c = sim.hd.cat as CatNightState;
    expect(c.turbo).toBe(0);
    drive(sim, 0.2, false);
    expect(c.boosts).toBe(1);
    expect(c.turbo).toBeGreaterThan(CAT_NIGHT.turbo.seconds - 0.3);
    expect(catHud({ heli: sim, sim, layout: 'wide' } as never)).toMatch(/TURBO/);
    let over = 0;
    let seconds = 0;
    const world = worldFor(sim);
    while (c.turbo > 0) {
      sim.setSnowcatInput({ ...catPilot(c, sim.state.cat.motion!, world).input, throttle: 1 });
      sim.step(DT);
      seconds += DT;
      over = Math.max(over, sim.state.cat.motion!.speed);
    }
    expect(seconds).toBeGreaterThan(1.6);
    expect(seconds).toBeLessThan(2.1);
    // Quicker off the line than the engine alone would have it in that time.
    expect(over).toBeGreaterThan(SNOWCAT_DRIVE.accel * 1.9 * 0.7);
    drive(sim, 8, false);
    expect(c.turbo).toBe(0);
    expect(c.boosts).toBe(1);
    expect(catHud({ heli: sim, sim, layout: 'wide' } as never)).not.toMatch(/TURBO/);
    expect(sim.state.radio.some((r) => /turbo/i.test(r.text))).toBe(true);
  });

  it('gets the machine further in its first three seconds than the same machine without it', () => {
    const run = (boost: boolean): number => {
      const sim = fresh();
      const c = sim.hd.cat as CatNightState;
      if (!boost) c.turboArmed = false;
      const from = { ...sim.state.cat.pos };
      drive(sim, 3, false);
      return dist(from, sim.state.cat.pos);
    };
    expect(run(true)).toBeGreaterThan(run(false) * 1.15);
  });

  it('has to stand with the throttle let up before it will come in again on pulling away', () => {
    const sim = fresh();
    const c = sim.hd.cat as CatNightState;
    drive(sim, 4, false);
    expect(c.boosts).toBe(1);
    // Easing off and back on at pace is not a start.
    drive(sim, 0.5, false, undefined, 0);
    drive(sim, 2, false);
    expect(c.boosts).toBe(1);
    for (let t = 0; t < 6 && Math.abs(sim.state.cat.motion!.speed) > 1; t += DT) {
      sim.setSnowcatInput({ steer: 0, throttle: 0, brake: 1 });
      sim.step(DT);
    }
    sim.setSnowcatInput({ steer: 0, throttle: 0, brake: 0 });
    sim.step(DT);
    drive(sim, 0.3, false);
    expect(c.boosts).toBe(2);
  });

  it('kicks in again as it drives into a drift, and takes it through faster than the blade alone cuts', () => {
    const sim = fresh();
    const c = sim.hd.cat as CatNightState;
    drive(sim, 200, true, (x) => x.inDrift !== null);
    expect(c.inDrift).not.toBeNull();
    expect(c.boosts).toBe(2);
    expect(c.turbo).toBeGreaterThan(CAT_NIGHT.turbo.seconds - 0.2);
    drive(sim, 0.8, true);
    expect(c.inDrift).not.toBeNull();
    // The same machine in the same drift with the turbo held out of it: slower, and held to the blade's cutting pace.
    const flat = fresh();
    const cf = flat.hd.cat as CatNightState;
    drive(flat, 200, true, (x) => x.inDrift !== null);
    const world = worldFor(flat);
    for (let t = 0; t < 0.8; t += DT) {
      cf.turbo = 0;
      flat.setSnowcatInput(catPilot(cf, flat.state.cat.motion!, world).input);
      flat.step(DT);
    }
    expect(cf.inDrift).not.toBeNull();
    expect(flat.state.cat.motion!.speed).toBeLessThanOrEqual(CAT_NIGHT.drift.cut + 1);
    expect(sim.state.cat.motion!.speed).toBeGreaterThan(flat.state.cat.motion!.speed * 1.25);
    drive(sim, 40, true, (x) => x.driftsCut > 0);
    expect(c.driftsCut).toBe(1);
    // With the blade up it is a quicker wallow for those two seconds, and still a wallow after.
    const up = fresh();
    const cu = up.hd.cat as CatNightState;
    drive(up, 200, false, (x) => x.wallowed > 0);
    expect(cu.turbo).toBeGreaterThan(0);
    drive(up, 3, false);
    expect(cu.turbo).toBe(0);
    if (cu.inDrift !== null) expect(Math.abs(up.state.cat.motion!.speed)).toBeLessThan(CAT_NIGHT.drift.wallow + 6);
  });

  it('is a short swell in the hands, never a long one', () => {
    const ms = HAPTIC_PATTERNS['cat-turbo'].segments.reduce((n, seg) => n + seg.ms, 0);
    expect(ms).toBeLessThan(500);
  });
});

describe('the Snowcat Night: what the machine sounds like', () => {
  const idle = catRev({ pace: 0, throttle: 0, inDrift: false, turbo: 0 });
  const cruise = catRev({ pace: 1, throttle: 1, inDrift: false, turbo: 0 });

  it('is a big diesel: its idle is low and slow, far under the fast sled’s', () => {
    const v = catVoice(idle.rev, idle.load, 0, false);
    expect(idle.rev).toBe(0);
    expect(v.note).toBe(CAT_SOUND.idle);
    expect(v.note).toBeLessThan(SLED_SOUND.idle * 0.75);
    expect(catVoice(cruise.rev, cruise.load, 0, false).note).toBeLessThan(SLED_SOUND.top * 0.5);
    expect(v.knock).toBeLessThan(10);
    expect(v.knockDepth).toBeGreaterThan(0.5);
    expect(v.gain).toBeGreaterThan(0);
    expect(v.whistleGain).toBe(0);
  });

  it('comes up with the pace and the throttle: higher, louder, brighter, knocking faster', () => {
    const a = catVoice(idle.rev, idle.load, 0, false);
    const b = catVoice(cruise.rev, cruise.load, 0, false);
    expect(b.note).toBeGreaterThan(a.note * 2);
    expect(b.gain).toBeGreaterThan(a.gain * 2);
    expect(b.cutoff).toBeGreaterThan(a.cutoff * 3);
    expect(b.knock).toBeGreaterThan(a.knock * 2);
    expect(b.rumble).toBeGreaterThan(a.rumble);
  });

  it('revs up in a drift though it is hardly moving', () => {
    const crawl = { pace: CAT_NIGHT.drift.cut / SNOWCAT_DRIVE.topSpeed, throttle: 1, turbo: 0 };
    const clear = catRev({ ...crawl, inDrift: false });
    const inIt = catRev({ ...crawl, inDrift: true });
    expect(inIt.rev).toBeGreaterThan(clear.rev + 0.15);
    expect(inIt.rev).toBeGreaterThan(0.85);
    expect(inIt.load).toBe(1);
    expect(catVoice(inIt.rev, inIt.load, 0, false).note).toBeGreaterThan(catVoice(clear.rev, clear.load, 0, false).note * 1.2);
  });

  it('the turbo is a whistle over it for as long as it is in, spooling up, and lifts the revs', () => {
    const off = catVoice(0.5, 0.8, 0, false);
    const start = catVoice(0.5, 0.8, 1, false);
    const mid = catVoice(0.5, 0.8, 0.5, false);
    expect(off.whistleGain).toBe(0);
    expect(start.whistleGain).toBeGreaterThan(0);
    expect(mid.whistleGain).toBeGreaterThan(0);
    expect(mid.whistle).toBeGreaterThan(start.whistle * 2);
    expect(catRev({ pace: 0.3, throttle: 1, inDrift: false, turbo: 1 }).rev).toBeGreaterThan(catRev({ pace: 0.3, throttle: 1, inDrift: false, turbo: 0 }).rev + 0.1);
  });

  it('from the driver’s seat it is the same engine behind the cab: muffled and quieter, the whistle fainter', () => {
    const out = catVoice(cruise.rev, cruise.load, 0.6, false);
    const cab = catVoice(cruise.rev, cruise.load, 0.6, true);
    expect(cab.note).toBe(out.note);
    expect(cab.muffle).toBe(CAT_SOUND.cab.cutoff);
    expect(cab.muffle).toBeLessThan(500);
    expect(out.muffle).toBeGreaterThan(10000);
    expect(cab.gain).toBeLessThan(out.gain);
    expect(cab.whistleGain).toBeLessThan(out.whistleGain);
  });

  it('outside it is quieter the further off, and never quite gone while it runs', () => {
    const near = catVoice(0, 0, 0, false, 50);
    const mid = catVoice(0, 0, 0, false, 700);
    const far = catVoice(0, 0, 0, false, 5000);
    expect(mid.gain).toBeLessThan(near.gain);
    expect(far.gain).toBeLessThan(mid.gain);
    expect(far.gain).toBeGreaterThan(0);
  });

  it('nonsense is held to what an engine can do', () => {
    const r = catRev({ pace: NaN, throttle: 9, inDrift: true, turbo: -3 });
    expect(r.rev).toBeGreaterThanOrEqual(0);
    expect(r.rev).toBeLessThanOrEqual(1);
    const v = catVoice(NaN, 7, -1, false, -100);
    for (const n of Object.values(v)) expect(Number.isFinite(n)).toBe(true);
  });
});

describe('the Snowcat Night: the storm, the radio and the wipers', () => {
  it('the wind howls: louder, higher and wilder as the storm builds, from the first minute', () => {
    const a = stormVoice(catStorm(0).windKmh, false);
    const b = stormVoice(catStorm(900).windKmh, false);
    expect(a.roar).toBeGreaterThan(STORM_SOUND.roar[0] * 2);
    expect(a.howlGain).toBeGreaterThan(0);
    expect(b.roar).toBeGreaterThan(a.roar * 2);
    expect(b.howlGain).toBeGreaterThan(a.howlGain * 3);
    expect(b.howl).toBeGreaterThan(a.howl);
    expect(b.sweep).toBeGreaterThan(a.sweep);
    expect(b.gust).toBeGreaterThan(a.gust);
  });

  it('in the cab the wind is a moan through the seals; out of it, all of it', () => {
    const out = stormVoice(70, false);
    const cab = stormVoice(70, true);
    expect(cab.roar).toBeLessThan(out.roar * 0.5);
    expect(cab.howlGain).toBeLessThan(out.howlGain * 0.5);
    expect(cab.muffle).toBeLessThan(600);
    expect(out.muffle).toBeGreaterThan(10000);
    expect(stormVoice(0, false).howlGain).toBe(0);
  });

  it('the radio plays a small tune of its own on a loop, a bass note under each half bar', () => {
    expect(CAT_RADIO.tune.length).toBe(64);
    const notes = Array.from({ length: 64 }, (_, i) => radioStep(i));
    expect(notes.filter((n) => n.tune !== null).length).toBeGreaterThan(24);
    expect(notes.filter((n) => n.bass !== null).length).toBe(8);
    for (const n of notes) {
      if (n.tune !== null) { expect(n.tune).toBeGreaterThan(150); expect(n.tune).toBeLessThan(700); }
      if (n.bass !== null) expect(n.bass).toBeLessThanOrEqual(220);
    }
    expect(radioStep(64)).toEqual(radioStep(0));
    expect(radioStep(-1)).toEqual(radioStep(63));
    // Quiet: under the engine at its idle from the seat.
    expect(CAT_RADIO.gain).toBeLessThan(CAT_SOUND.quiet);
  });

  it('the wipers go right over and back every 1.3 seconds', () => {
    expect(wiperSweep(0)).toBeCloseTo(0);
    expect(wiperSweep(0.65)).toBeCloseTo(1);
    expect(wiperSweep(1.3)).toBeCloseTo(0);
    for (let t = 0; t < 3; t += 0.05) { expect(wiperSweep(t)).toBeGreaterThanOrEqual(0); expect(wiperSweep(t)).toBeLessThanOrEqual(1); }
  });

  it('it snows hard from the valley road on, harder all night, and is blown flat', () => {
    expect(catSnow(0).count).toBeGreaterThanOrEqual(rescueSnow(0).count * 2.5);
    expect(catSnow(0).size).toBeGreaterThan(rescueSnow(0).size);
    expect(catSnow(1).count).toBeGreaterThan(rescueSnow(1).count);
    expect(catSnow(1).count).toBeGreaterThan(catSnow(0).count);
    expect(catSnow(1).size).toBeGreaterThan(catSnow(0).size);
    // Outside, snow streams across the picture from the first minute; through the windscreen there is less of it.
    expect(catVeil(0, false)).toBeGreaterThan(rescueVeil(0) * 2);
    expect(catVeil(1, false)).toBeGreaterThan(rescueVeil(1));
    expect(catVeil(0.5, true)).toBeLessThan(catVeil(0.5, false));
    expect(catVeil(1, false)).toBeLessThan(0.5);
    expect(catBlow(catStorm(0).windKmh)).toBeGreaterThan(250);
    expect(catBlow(catStorm(900).windKmh)).toBeGreaterThan(catBlow(catStorm(0).windKmh) * 1.8);
  });
});
