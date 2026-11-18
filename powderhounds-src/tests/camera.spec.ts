// The Patrol Camera: one mapping of subject and action state to a still and a caption, and
// a director that decides which subject is up. The photos illustrate what the mission state
// says is happening, so every claim here is checked against that state: no helicopter in
// the air, cannon firing or drone scanning unless the game started it.

import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';
import type { CameraInput, CameraPreview, CameraSubject } from '../src/app/camera';
import { ABILITY_SUBJECT, CAMERA, CAMERA_HOLD, CAMERA_TIMING, CameraDirector, ROSTER_SUBJECT, SUBJECT_ORDER, cameraEvents, shotFor } from '../src/app/camera';
import { Autopilot } from '../src/sim/autopilot';
import { droneAirborne, droneStatus } from '../src/sim/drone';
import { MissionSim } from '../src/sim/mission';
import type { ZoneId } from '../src/sim/resort';
import { MANAGED_ZONE_IDS } from '../src/sim/resort';
import { ALTERNATE_SEED, DEFAULT_SEED } from '../src/sim/scenario';
import type { MissionState } from '../src/sim/types';
import type { ShiftRun } from './shift';
import { respond } from './shift';

const DT = 1 / 30;
const SEEDS = [DEFAULT_SEED, ALTERNATE_SEED];
const PHOTOS = join(import.meta.dirname, '..', 'src', 'assets', 'camera');

function opening(seed: string): MissionSim {
  const sim = new MissionSim(seed);
  sim.decideSnowcat(false);
  sim.headOut();
  return sim;
}

function onDebris(seed: string): ShiftRun {
  const sim = opening(seed);
  const pilot = new Autopilot(sim);
  sim.reportTerrainSet();
  pilot.runUntil(() => sim.state.phase === 'incident', 30);
  respond({ sim, pilot }, { stageCat: false, evac: 'snowcat' });
  return { sim, pilot };
}

/** A copy of a real state, changed by hand to stand for a moment the test wants. */
function at(seed: string, change: (s: MissionState) => void): MissionState {
  const s = structuredClone(opening(seed).state);
  change(s);
  return s;
}

/** Drive a director the way the HUD does: one call a frame, with a real-time clock the test owns. */
function rig(state: () => MissionState): {
  director: CameraDirector;
  input: { preview: CameraPreview | null; context: CameraSubject | null };
  clock: { now: number };
  frame: (advance?: number) => ReturnType<CameraDirector['update']>;
} {
  const director = new CameraDirector();
  const input: { preview: CameraPreview | null; context: CameraSubject | null } = { preview: null, context: null };
  const clock = { now: 100 };
  const frame = (advance = 1 / 60): ReturnType<CameraDirector['update']> => {
    clock.now += advance;
    const full: CameraInput = { now: clock.now, preview: input.preview, context: input.context, abilities: () => new MissionSim(DEFAULT_SEED).abilities() };
    return director.update(state(), full);
  };
  return { director, input, clock, frame };
}

describe('the shared mapping', () => {
  test('every subject has a standby and an in-action photo, and every photo is an optimised WebP on disk', () => {
    const used = new Set<string>();
    expect(Object.keys(CAMERA).sort()).toEqual([...SUBJECT_ORDER].sort());
    for (const subject of SUBJECT_ORDER) {
      const entry = CAMERA[subject];
      expect(entry.name.length).toBeGreaterThan(2);
      for (const shot of [entry.shots.standby, entry.shots.active, entry.shots.alert]) {
        if (!shot) continue;
        expect(shot.file).toMatch(/^[a-z-]+\.webp$/);
        expect(shot.alt.length, shot.file).toBeGreaterThan(12);
        expect(existsSync(join(PHOTOS, shot.file)), shot.file).toBe(true);
        // A HUD panel photo, not a poster: each one is tens of kilobytes.
        expect(statSync(join(PHOTOS, shot.file)).size, shot.file).toBeLessThan(60_000);
        used.add(shot.file);
      }
      expect(entry.shots.standby.file).not.toBe(entry.shots.active.file);
    }
    expect(CAMERA.moxie.shots.alert, 'Moxie has her own alert pose').toBeDefined();
    expect(readdirSync(PHOTOS).sort()).toEqual([...used].sort());
  });

  test('every ability and every roster card with a photo points at a subject in the table', () => {
    const ids = new MissionSim(DEFAULT_SEED).abilities().map((a) => a.id);
    expect(Object.keys(ABILITY_SUBJECT).sort()).toEqual([...ids].sort());
    for (const subject of [...Object.values(ABILITY_SUBJECT), ...Object.values(ROSTER_SUBJECT)]) expect(SUBJECT_ORDER).toContain(subject);
  });

  test('names keep the spellings the game already uses', () => {
    expect(CAMERA.tomas.name).toBe('Tomas');
    expect(CAMERA.ines.name).toBe('Ines · Snowcat');
    expect(CAMERA.moxie.name).toBe('Moxie');
    expect(CAMERA.cannon.name).toBe('Ridge Cannon');
  });
});

describe('photos follow the mission state', () => {
  test.each(SEEDS)('%s: at the briefing everything is at standby and nothing is in progress', (seed) => {
    const s = new MissionSim(seed).state;
    for (const subject of SUBJECT_ORDER) expect(shotFor(s, subject).state, subject).toBe('standby');
    expect(cameraEvents(s)).toEqual([]);
    expect(shotFor(s, 'lead').shot.caption(s)).toBe('At the Patrol Hut for the briefing');
    expect(shotFor(s, 'tomas').shot.caption(s)).toBe(s.tomas.status);
    expect(shotFor(s, 'helicopter').shot.caption(s)).toBe(s.heli.status);
    expect(shotFor(s, 'ines').shot.caption(s)).toBe(s.cat.status);
    expect(shotFor(s, 'moxie').shot.caption(s)).toBe(s.moxie.cue);
  });

  test('captions are drawn from the current shift, so the two shifts read differently', () => {
    const a = onDebris(DEFAULT_SEED).sim.state;
    const b = onDebris(ALTERNATE_SEED).sim.state;
    expect(a.heli.status).not.toBe(b.heli.status);
    expect(shotFor(a, 'helicopter').shot.caption(a)).toBe(a.heli.status);
    expect(shotFor(b, 'helicopter').shot.caption(b)).toBe(b.heli.status);
  });

  test.each(SEEDS)('%s: the drone photo and caption follow one flight, frame by frame', (seed) => {
    const sim = opening(seed);
    const zone = MANAGED_ZONE_IDS.find((id) => sim.checkDrone(id) === null) as ZoneId | undefined;
    if (!zone) {
      // Wind grounds the drone on this shift: a refused launch must leave the camera at standby.
      expect(sim.launchDrone(MANAGED_ZONE_IDS[0]).ok).toBe(false);
      expect(shotFor(sim.state, 'drone').state).toBe('standby');
      expect(cameraEvents(sim.state).some((e) => e.subject === 'drone')).toBe(false);
      return;
    }
    expect(shotFor(sim.state, 'drone').state).toBe('standby');
    expect(sim.launchDrone(zone).ok).toBe(true);
    const captions = new Set<string>();
    for (let i = 0; i < 120 / DT && sim.state.drone.flight; i++) {
      const s = sim.state;
      if (i === 90) {
        // A second launch while airborne is refused, and a refusal never restarts the flight or the photo.
        const elapsed = s.drone.flight!.elapsed;
        expect(sim.launchDrone(zone).ok).toBe(false);
        expect(s.drone.flight!.elapsed).toBe(elapsed);
      }
      const { state, shot } = shotFor(s, 'drone');
      expect(state === 'active').toBe(droneAirborne(s.drone));
      expect(cameraEvents(s).some((e) => e.key === 'drone')).toBe(droneAirborne(s.drone));
      expect(shot.caption(s)).toBe(droneStatus(s.drone));
      captions.add(shot.caption(s).replace(/\d+%/, 'N%'));
      sim.step(DT);
    }
    expect(sim.state.drone.flight).toBeNull();
    expect(shotFor(sim.state, 'drone').state).toBe('standby');
    const said = [...captions].join(' | ');
    for (const word of ['Launching', 'En route', 'Scanning', 'Returning', 'Landed']) expect(said).toContain(word);
  });

  test('the cannon is shown firing only for a shot the game fired, and only for a few seconds', () => {
    const sim = new MissionSim(ALTERNATE_SEED);
    sim.decideSnowcat(false);
    sim.closeZone('north-bowl');
    // Refused at the briefing, and refused on open terrain once out: neither is a shot.
    expect(sim.fireCannon('north-bowl').ok).toBe(false);
    sim.headOut();
    const pilot = new Autopilot(sim);
    expect(sim.fireCannon('kestrel-chutes').ok).toBe(false);
    expect(shotFor(sim.state, 'cannon').state).toBe('standby');
    expect(cameraEvents(sim.state)).toEqual([]);
    expect(sim.fireCannon('north-bowl').ok).toBe(true);
    expect(shotFor(sim.state, 'cannon').state).toBe('active');
    expect(cameraEvents(sim.state).map((e) => e.key)).toContain('cannon');
    expect(shotFor(sim.state, 'cannon').shot.caption(sim.state)).toMatch(/^Control shot on /);
    pilot.run(CAMERA_HOLD.blast + 0.5);
    expect(shotFor(sim.state, 'cannon').state).toBe('standby');
    expect(cameraEvents(sim.state).map((e) => e.key)).not.toContain('cannon');
    expect(shotFor(sim.state, 'cannon').shot.caption(sim.state)).toMatch(/Crew/);
  });

  test('the helicopter is airborne on the camera only in the states where it is airborne in the game', () => {
    const airborne = { standby: false, grounded: false, inbound: true, landed: false, departing: true, gone: true } as const;
    for (const [state, flying] of Object.entries(airborne)) {
      const s = at(DEFAULT_SEED, (x) => {
        x.heli.state = state as keyof typeof airborne;
      });
      expect(shotFor(s, 'helicopter').state, state).toBe(flying ? 'active' : 'standby');
    }
    // A call the game refuses changes nothing.
    const sim = opening(DEFAULT_SEED);
    expect(sim.callHelicopter().ok).toBe(false);
    expect(shotFor(sim.state, 'helicopter').state).toBe('standby');
    expect(cameraEvents(sim.state).some((e) => e.subject === 'helicopter')).toBe(false);
  });

  test('Moxie: at heel, searching, and her own alert pose, each from her state in the search', () => {
    const { sim, pilot } = onDebris(DEFAULT_SEED);
    pilot.runUntil(() => sim.checkMoxieSearch(null) === null, 60);
    expect(shotFor(sim.state, 'moxie').state).toBe('standby');
    const area = sim.state.incident!.searchArea;
    expect(sim.sendMoxieTo(area.center).ok).toBe(true);
    sim.step(DT);
    expect(sim.state.moxie.state).toBe('ranging');
    expect(shotFor(sim.state, 'moxie')).toMatchObject({ state: 'active', shot: { file: 'moxie-search.webp' } });
    expect(shotFor(sim.state, 'moxie').shot.caption(sim.state)).toBe(sim.state.moxie.cue);
    expect(cameraEvents(sim.state).find((e) => e.subject === 'moxie')).toMatchObject({ key: 'moxie-search', rescue: true });

    const alert = at(DEFAULT_SEED, (x) => {
      x.moxie.state = 'alert';
    });
    expect(shotFor(alert, 'moxie')).toMatchObject({ state: 'alert', shot: { file: 'moxie-alert.webp' } });
    expect(cameraEvents(alert).find((e) => e.subject === 'moxie')).toMatchObject({ key: 'moxie-alert', rescue: true });
  });

  test('the probe is in use only just after a reading, and its caption is the reading in words', () => {
    const { sim, pilot } = onDebris(DEFAULT_SEED);
    expect(shotFor(sim.state, 'probe').state).toBe('standby');
    pilot.runUntil(() => sim.checkPing() === null, 20);
    expect(sim.ping().ok).toBe(true);
    expect(shotFor(sim.state, 'probe').state).toBe('active');
    expect(shotFor(sim.state, 'probe').shot.caption(sim.state)).toMatch(/ · /);
    pilot.run(CAMERA_HOLD.ping + 0.5);
    expect(shotFor(sim.state, 'probe').state).toBe('standby');
    expect(shotFor(sim.state, 'probe').shot.caption(sim.state)).toMatch(/^Last reading: /);
  });

  test('Tomas riding to an incident on his own is shown when asked for, and does not take the camera', () => {
    const { sim } = onDebris(DEFAULT_SEED);
    const s = structuredClone(sim.state);
    s.tomas.state = 'responding';
    expect(shotFor(s, 'tomas').state).toBe('active');
    expect(cameraEvents(s).some((e) => e.subject === 'tomas')).toBe(false);
    s.tomas.state = 'traveling';
    expect(cameraEvents(s).some((e) => e.subject === 'tomas')).toBe(true);
  });

  test('no caption or photo depends on where anyone is buried', () => {
    const { sim } = onDebris(DEFAULT_SEED);
    const a = structuredClone(sim.state);
    const b = structuredClone(sim.state);
    // The public state holds no position for an unlocated person; nothing the camera reads may change with one.
    expect(a.people.every((p) => p.status === 'unlocated' && p.pos === null)).toBe(true);
    for (const p of b.people) p.name = `${p.name} (moved)`;
    for (const subject of SUBJECT_ORDER) {
      expect(shotFor(a, subject).shot.file).toBe(shotFor(b, subject).shot.file);
      expect(shotFor(a, subject).shot.caption(a)).toBe(shotFor(b, subject).shot.caption(b));
    }
  });
});

describe('the director', () => {
  const idle = new MissionSim(DEFAULT_SEED).state;

  test('with nothing going on it shows the lead', () => {
    const { frame } = rig(() => idle);
    expect(frame()).toMatchObject({ subject: 'lead', mode: 'idle', state: 'standby', pinned: false, why: '' });
  });

  test('a pointer has to rest before its preview comes up, and one that moves away quickly cancels it', () => {
    const { input, frame } = rig(() => idle);
    input.preview = { subject: 'moxie' };
    expect(frame(0.05).subject).toBe('lead');
    input.preview = null;
    for (let i = 0; i < 30; i++) expect(frame(1 / 60).subject).toBe('lead');

    input.preview = { subject: 'moxie' };
    frame(0.01);
    expect(frame(CAMERA_TIMING.dwell + 0.01)).toMatchObject({ subject: 'moxie', mode: 'preview', tag: 'Preview' });
    // Crossing the gap to the next card does not blink back to the idle card.
    input.preview = null;
    expect(frame(CAMERA_TIMING.grace / 2).subject).toBe('moxie');
    input.preview = { subject: 'tomas' };
    expect(frame(0.01).subject).toBe('moxie');
    expect(frame(CAMERA_TIMING.dwell + 0.01).subject).toBe('tomas');
    input.preview = null;
    frame(0.01);
    expect(frame(CAMERA_TIMING.grace + 0.01)).toMatchObject({ subject: 'lead', mode: 'idle' });
  });

  test('keyboard focus previews at once', () => {
    const { input, frame } = rig(() => idle);
    input.preview = { subject: 'ines', immediate: true };
    expect(frame(0.001)).toMatchObject({ subject: 'ines', mode: 'preview' });
  });

  test('a pin holds, a hover previews over it, and leaving restores the pin; pinning again unpins', () => {
    const { director, input, clock, frame } = rig(() => idle);
    director.togglePin('moxie', clock.now);
    expect(frame()).toMatchObject({ subject: 'moxie', mode: 'pinned', pinned: true, tag: 'Pinned' });
    input.preview = { subject: 'tomas' };
    frame(0.01);
    expect(frame(CAMERA_TIMING.dwell + 0.01)).toMatchObject({ subject: 'tomas', mode: 'preview', pinned: false });
    input.preview = null;
    frame(0.01);
    expect(frame(CAMERA_TIMING.grace + 0.01)).toMatchObject({ subject: 'moxie', mode: 'pinned' });
    director.togglePin('moxie', clock.now);
    expect(frame()).toMatchObject({ subject: 'lead', mode: 'idle' });
  });

  test('a locked ability shows its standby photo with the reason the game already gives', () => {
    const sim = new MissionSim(DEFAULT_SEED);
    const director = new CameraDirector();
    const reason = sim.abilities().find((a) => a.id === 'helicopter')!;
    expect(reason.ok).toBe(false);
    const f = director.update(sim.state, { now: 1, preview: { subject: 'helicopter', ability: 'helicopter', immediate: true }, context: null, abilities: () => sim.abilities() });
    expect(f).toMatchObject({ subject: 'helicopter', state: 'standby', why: reason.reason });
    expect(f.shot.file).toBe('helicopter-standby.webp');
    // Looking is not using.
    expect(sim.state.heli.state).toBe(new MissionSim(DEFAULT_SEED).state.heli.state);
  });

  test('using a tool shows its photo for a moment without pinning it', () => {
    const { director, clock, frame } = rig(() => idle);
    director.togglePin('moxie', clock.now);
    frame();
    director.note('probe', clock.now, 'probe');
    expect(frame()).toMatchObject({ subject: 'probe', mode: 'info', state: 'standby' });
    expect(director.pin).toBe('moxie');
    expect(frame(CAMERA_TIMING.flash + 0.1)).toMatchObject({ subject: 'moxie', mode: 'pinned' });
  });

  test('a reason for being unavailable never sits over an action in progress', () => {
    const { sim, pilot } = onDebris(DEFAULT_SEED);
    pilot.runUntil(() => sim.checkMoxieSearch(null) === null, 60);
    expect(sim.sendMoxieTo(sim.state.incident!.searchArea.center).ok).toBe(true);
    sim.step(DT);
    // Search is now unavailable because she is already out. Pointing at its button shows her working, not the refusal.
    expect(sim.abilities().find((a) => a.id === 'moxie-search')!.ok).toBe(false);
    const f = new CameraDirector().update(sim.state, { now: 1, preview: { subject: 'moxie', ability: 'moxie-search', immediate: true }, context: null, abilities: () => sim.abilities() });
    expect(f).toMatchObject({ subject: 'moxie', mode: 'action', state: 'active', why: '', status: sim.state.moxie.cue });
  });

  test('an action in progress takes priority over the pin, a hover detours, and the finished status lingers', () => {
    let s = at(ALTERNATE_SEED, () => {});
    const { director, input, clock, frame } = rig(() => s);
    director.togglePin('tomas', clock.now);
    expect(frame().subject).toBe('tomas');

    s = at(ALTERNATE_SEED, (x) => {
      x.moxie.state = 'ranging';
      x.moxie.cue = 'Ranging out, nose down';
    });
    expect(frame()).toMatchObject({ subject: 'moxie', mode: 'action', state: 'active', status: 'Ranging out, nose down', tag: 'In action' });

    input.preview = { subject: 'ines' };
    frame(0.01);
    expect(frame(CAMERA_TIMING.dwell + 0.01)).toMatchObject({ subject: 'ines', mode: 'preview' });
    input.preview = null;
    frame(0.01);
    expect(frame(CAMERA_TIMING.grace + 0.01)).toMatchObject({ subject: 'moxie', mode: 'action' });

    s = at(ALTERNATE_SEED, (x) => {
      x.moxie.cue = 'Back at heel';
    });
    expect(frame()).toMatchObject({ subject: 'moxie', mode: 'done', state: 'standby', status: 'Back at heel', tag: 'Done' });
    expect(frame(CAMERA_TIMING.done + 0.1)).toMatchObject({ subject: 'tomas', mode: 'pinned' });
  });

  test('overlapping actions: the current one stays until it ends, and only a higher-priority rescue event takes over', () => {
    const flying = (x: MissionState): void => {
      x.drone.flight = { ...planFlightStub(x), stage: 'scanning' } as MissionState['drone']['flight'];
    };
    let s = at(ALTERNATE_SEED, flying);
    expect(droneAirborne(s.drone)).toBe(true);
    const { frame } = rig(() => s);
    expect(frame()).toMatchObject({ subject: 'drone', mode: 'action' });

    // Tomas sent to a control point overlaps the flight: lower priority, so nothing changes.
    s = at(ALTERNATE_SEED, (x) => {
      flying(x);
      x.tomas.state = 'traveling';
    });
    const seen = new Set<string>();
    for (let i = 0; i < 240; i++) seen.add(frame().subject);
    expect([...seen]).toEqual(['drone']);

    // A cannon shot outranks the flight but is not a rescue event: the flight keeps the camera.
    s = at(ALTERNATE_SEED, (x) => {
      flying(x);
      x.facts.mitigations.push({ ...x.facts.mitigations[0], tool: 'ridge-cannon', zoneId: 'north-bowl', at: x.clock.shift } as MissionState['facts']['mitigations'][number]);
    });
    expect(cameraEvents(s).map((e) => e.key)).toContain('cannon');
    for (let i = 0; i < 60; i++) expect(frame().subject).toBe('drone');

    // Moxie alerting is a rescue event of higher priority: it takes the camera at once, and keeps it.
    s = at(ALTERNATE_SEED, (x) => {
      flying(x);
      x.moxie.state = 'alert';
    });
    expect(frame()).toMatchObject({ subject: 'moxie', state: 'alert', mode: 'action' });
    for (let i = 0; i < 240; i++) expect(frame().subject).toBe('moxie');

    // When the alert ends its finished status shows, then the flight that is still going comes back.
    s = at(ALTERNATE_SEED, flying);
    expect(frame()).toMatchObject({ subject: 'moxie', mode: 'done' });
    expect(frame(CAMERA_TIMING.done + 0.1)).toMatchObject({ subject: 'drone', mode: 'action' });
  });

  test('the photo changes a handful of times across a busy minute, never every frame', () => {
    const { sim, pilot } = onDebris(ALTERNATE_SEED);
    pilot.runUntil(() => sim.checkMoxieSearch(null) === null, 60);
    const director = new CameraDirector();
    let now = 0;
    let last = '';
    let changes = 0;
    const zone = (['hourglass', ...MANAGED_ZONE_IDS] as ZoneId[]).find((id) => sim.checkDrone(id) === null) ?? null;
    if (zone) sim.launchDrone(zone);
    sim.sendMoxieTo(sim.state.incident!.searchArea.center);
    for (let i = 0; i < 60 / DT; i++) {
      if (i % 120 === 60 && sim.checkPing() === null) sim.ping();
      sim.step(DT);
      now += DT;
      const f = director.update(sim.state, { now, preview: null, context: null, abilities: () => sim.abilities() });
      const key = `${f.subject}/${f.shot.file}`;
      if (key !== last) changes++;
      last = key;
    }
    expect(changes).toBeGreaterThan(0);
    expect(changes).toBeLessThan(16);
  });

  test('a restart or a change of shift clears the pin and whatever was in progress', () => {
    let s = at(ALTERNATE_SEED, (x) => {
      x.moxie.state = 'ranging';
    });
    const { director, clock, frame } = rig(() => s);
    director.togglePin('ines', clock.now);
    director.note('probe', clock.now);
    frame();
    expect(director.event?.key).toBe('moxie-search');
    director.reset();
    s = new MissionSim(DEFAULT_SEED).state;
    expect(director.pin).toBeNull();
    expect(director.event).toBeNull();
    expect(frame()).toMatchObject({ subject: 'lead', mode: 'idle', state: 'standby' });
  });

  test('nothing is in progress at the debrief', () => {
    const s = at(DEFAULT_SEED, (x) => {
      x.phase = 'debrief';
      x.moxie.state = 'ranging';
      x.heli.state = 'inbound';
    });
    expect(cameraEvents(s)).toEqual([]);
  });
});

/** The least of a flight the camera needs: it reads only the stage. */
function planFlightStub(s: MissionState): object {
  return { zoneId: 'north-bowl', elapsed: 4, coverage: 0.3, base: { ...s.drone.pos } };
}
