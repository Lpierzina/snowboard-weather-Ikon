import { PublicTraffic } from './day-off-traffic';
import type { TrafficClearance } from './day-off-traffic';
import { DayOffRescue } from './day-off-rescue';
import type { DayOffRescueState, HazardReport } from './day-off-rescue';
import { daySlideCarry, daySlideContact, type DaySlideContact } from './day-off-slide';
import { DAY_OFF_LIMIT, DAY_OFF_LINE_IDS, DAY_OFF_RULES, measureClock, measureClosed, measureHike, measureRide, newRun, readLanding, runQualifies, sealRun } from './day-off-scoring';
import type { DayOffLine, DayOffResult, RunMeasure } from './day-off-scoring';
import { DOG_SHUTTLE_SPEED, dogShuttleRoute } from './dog-shuttle';
import { add, closestPointOnPolyline, dist, lerp, normalize, sub } from './geometry';
import type { Vec } from './geometry';
import { countGuestsIn } from './guests';
import { BOARD_RANGE, LIFTS } from './lifts';
import type { LiftEvent, LiftId, LiftPermission } from './lifts';
import { MissionSim } from './mission';
import { nearestClear } from './obstacles';
import { elevation } from './relief';
import { ITINERARIES, NODES, ZONES, zoneAt } from './resort';
import type { ZoneId } from './resort';
import { haltRide } from './riding';
import type { RideResult } from './riding';
import { followPath } from './routes';
import { FIRST_TRACKS_SEED } from './scenario';
import { NATURAL_THRESHOLD } from './snowpack';
import { TIMBERLINE, TIMBERLINE_CONNECTORS, TIMBERLINE_ID, atTimberlineFinish, holdTimberline, onTimberline, recordTimberlineInspection, timberlineNotice, timberlineShut, timberlineStart } from './timberline';
import type { TimberlineStatus } from './timberline';
import { OK, no } from './types';
import type { AbilityStatus, Interaction, Result } from './types';
import { TourWeather } from './weather';

export { DAY_OFF_LIMIT } from './day-off-scoring';

export function dayClock(hour: number): string {
  const mins = Math.floor(hour * 60) % (24 * 60);
  return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
}

const RENDEZVOUS_RANGE = 125;
const RUN_OUT_RANGE = 167;
const HOMEWARD_CHECK = { x: 2080, y: 1600 };
const MAIN = LIFTS['summit-express'];
/** Homeward's own ground: the groomed run from the summit to the Cache, where every other line joins it, and this far either side. */
const HOMEWARD_OWN: readonly Vec[] = [NODES.summit, { x: 1960, y: 1150 }, HOMEWARD_CHECK, NODES.cache];
const HOMEWARD_WIDTH = 150;

export type { DayOffLine, DayOffResult } from './day-off-scoring';
/**
 * The weather that holds the Timberline gate and what lifts the hold, apart so the rope does not flap, and how
 * long patrol's recheck takes once it is off. Tighter than the tows' hold: a tight line in the trees wants to be seen.
 */
const TIMBERLINE_HOLD = { below: 0.62, clear: 0.68, reason: 'the visibility in the timber is too poor', recheckSeconds: 18 } as const;
export const DAY_OFF_LINES: Record<DayOffLine, { name: string; detail: string }> = {
  homeward: { name: 'Homeward', detail: 'Groomed · easiest way back to Base Lodge' },
  'north-bowl': { name: 'North Bowl', detail: 'Open alpine powder · joins Homeward at the Cache' },
  'kestrel-chutes': { name: 'Kestrel Chutes', detail: 'Expert alpine terrain · exits toward the Cache' },
  'spruce-glades': { name: 'Spruce Glades', detail: 'Marked tree lanes · enters below the Cache' },
  [TIMBERLINE_ID]: { name: TIMBERLINE.name, detail: 'Double black · tight timber from Hourglass Toe to the Patrol Hut' },
};

export interface DayOffState {
  stage: 'base' | 'ascending' | 'choose-line' | 'riding' | 'run-complete' | 'finished';
  intro: boolean;
  firstSummit: boolean;
  line: DayOffLine | null;
  lineReached: boolean;
  hour: number;
  /** The run being measured. It is never a result: only `results` holds those. */
  current: RunMeasure | null;
  /** Finished runs, each one sealed and validated by the scoring rules. */
  results: DayOffResult[];
  /** The line Replay asked for: picked again at the next upper station if it is still open. */
  replay: DayOffLine | null;
  /** Runs that were started and dropped at a lift or at the end of the day. They are counted here and scored nowhere. */
  unfinished: number;
  endReason: string;
  /** A serious fall and the rescue that follows it. Null on a day nobody is carried down from. */
  rescue: DayOffRescueState | null;
}

/** Whether a spot is on a line's own ground: inside its sector, or on Homeward above the Cache and in no sector. */
export function onDayOffLine(line: DayOffLine, pos: Vec): boolean {
  if (line === TIMBERLINE_ID) return onTimberline(pos);
  const zone = ITINERARIES.find((it) => it.id === line)?.zoneId ?? null;
  const at = zoneAt(pos);
  return zone ? at?.id === zone : !at && closestPointOnPolyline(pos, HOMEWARD_OWN).distance < HOMEWARD_WIDTH;
}

/** The height of each line's own ground along its marked way down, in metres. A run has to lose a share of it there. */
export const DAY_OFF_LINE_VERTICAL: Record<DayOffLine, number> = (() => {
  const out = {} as Record<DayOffLine, number>;
  for (const id of DAY_OFF_LINE_IDS) {
    if (id === TIMBERLINE_ID) {
      out[id] = elevation(TIMBERLINE.gate.x, TIMBERLINE.gate.y) - elevation(TIMBERLINE.foot.x, TIMBERLINE.foot.y);
      continue;
    }
    const it = ITINERARIES.find((candidate) => candidate.id === id)!;
    const way = it.zoneId ? [...it.approach, ...it.descent] : HOMEWARD_OWN;
    let high = -Infinity;
    let low = Infinity;
    for (let i = 0; i < way.length - 1; i++) {
      const steps = Math.max(1, Math.ceil(dist(way[i], way[i + 1]) / 8));
      for (let k = 0; k <= steps; k++) {
        const p = lerp(way[i], way[i + 1], k / steps);
        if (it.zoneId && zoneAt(p)?.id !== it.zoneId) continue;
        const h = elevation(p.x, p.y);
        high = Math.max(high, h);
        low = Math.min(low, h);
      }
    }
    out[id] = high - low;
  }
  return out;
})();

interface Transfer {
  id: LiftId;
  resume: DayOffState['stage'];
  shuttle: { pos: Vec; facing: Vec; path: Vec[]; pathIndex: number };
  unload: 'top' | 'base' | null;
  shuttleDone: boolean;
}

/** Whether the ride reported that its step swept closed ground: a flag, or the sectors it crossed. */
function closedSweep(out: RideResult): boolean {
  const closed = (out as { closed?: unknown }).closed;
  if (closed === true) return true;
  if (typeof closed === 'string') return closed.length > 0;
  if (Array.isArray(closed)) return closed.length > 0;
  return closed instanceof Set && closed.size > 0;
}

/**
 * One off-duty session on the existing mountain. Lift transport and rider
 * ownership stay authoritative in MissionSim; only the day and its runs are new.
 */
export class DayOffSim extends MissionSim {
  private readonly changingWeather: TourWeather;
  private readonly traffic: PublicTraffic;
  private transfer: Transfer | null = null;
  private firstBoardedAt: number | null = null;
  private firstTracksDone = false;
  /** Moxie's feature jumps already credited to a finished run. */
  private moxieJumpsCredited = 0;
  /** The height Summit Express last set the Lead down at, until another lift is boarded: where a full descent starts. */
  private summitHeight: number | null = null;
  private boundaryNoticeAt = 0;
  /** Timberline: the stop the waypoint is on, and whether the Lead was already inside the gate last step. */
  private timberlineStop = 0;
  private insideTimberline = false;
  private timberlinePosted: TimberlineStatus = 'pending-inspection';
  /** When patrol's recheck after a weather hold is done. Null while none is under way. */
  private timberlineRecheckAt: number | null = null;
  private driftLoad = 0;
  // Someone already inside a sector as a live release shuts it can leave. This is not a new entry permission.
  private slideExit: ZoneId | null = null;
  private dogExit: ZoneId | null = null;
  private dogInsideTimberline = false;
  private slideCarry: DaySlideContact | null = null;
  private handingOver = false;
  private readonly rescue = new DayOffRescue({
    state: this.state,
    surfaceAt: (p) => this.snow.surfaceAt(p),
    crewGroundOpen: (p) => this.responseGroundOpen(p),
    say: (from, text, tone) => this.say(from, text, tone),
    log: (tag, text) => this.log(tag, text),
    toast: (text, tone) => this.toast(text, tone),
    emit: (event) => this.emit(event),
    handToMoxie: () => this.handToMoxie(),
    leadInTransit: () => !!this.transfer || !!this.liftNetwork.locate('lead'),
    endDay: (reason) => this.endDay(reason),
    bury: (truth) => this.addMissing([truth])[0],
    stepBuried: (dt) => this.stepBuried(dt),
    located: (id) => this.locate(id, 'moxie'),
    buriedAt: (id) => this.missingAt(id),
    unbury: (id, pos) => this.raisePatient(id, pos),
    mark: (kind, center, radius, label, personId) => this.addMarker(kind, center, radius, label, undefined, personId),
  });

  constructor() {
    super(FIRST_TRACKS_SEED);
    const s = this.state;
    this.changingWeather = new TourWeather(this.scenario);
    this.traffic = new PublicTraffic(this.scenario.seed, s.guests, this.guestBrains);
    s.guests = [];
    s.phase = 'day-off';
    s.liftRunning = true;
    s.timberline = timberlineStart();
    s.radio.length = 0;
    s.dayOff = {
      stage: 'base', intro: true, firstSummit: false, line: null, lineReached: false,
      hour: 7.5, current: null, results: [], replay: null, unfinished: 0, endReason: '', rescue: null,
    };
    s.player.pos = nearestClear(add(MAIN.base, { x: -28, y: 24 }));
    s.player.facing = normalize(sub(MAIN.top, MAIN.base));
    s.player.mode = 'ski';
    this.mount();
    s.moxie.pos = nearestClear(add(s.player.pos, { x: -18, y: 15 }));
    this.say('Dispatch', `Morning, Lead. ${this.scenario.stormBoard[0]}`, 'info');
    this.stepLifts(0);
  }

  get day(): DayOffState {
    return this.state.dayOff!;
  }

  dismissIntro(): void {
    this.day.intro = false;
  }

  private atBase(pos = this.state.player.pos): boolean {
    return dist(pos, NODES.plaza) <= RUN_OUT_RANGE;
  }

  checkLine(id: DayOffLine): string | null {
    if (this.day.rescue) return 'The Lead is hurt';
    const line = id === TIMBERLINE_ID ? null : ITINERARIES.find((it) => it.id === id);
    if (line === undefined) return 'Unknown downhill line';
    if (this.day.stage !== 'choose-line' && this.day.stage !== 'riding') return 'Ride to an upper station first';
    if (this.atBase()) return 'Take another chair to pick a line from the top';
    if (this.state.control.owner !== 'lead') return 'Switch to Lead to choose a line';
    if (this.day.lineReached && this.day.line !== id) return 'Finish the line you started';
    if (!line) return this.checkTimberline();
    const zone = line.zoneId && this.state.zones[line.zoneId];
    if (zone && zone.status !== 'open') return `${ZONES[zone.id].name} ${zone.status === 'needs-recheck' ? 'needs recheck' : 'is closed'}`;
    return null;
  }

  selectLine(id: DayOffLine): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkLine(id);
    if (reason) return no(reason);
    if (this.day.line === id) return OK;
    this.day.stage = 'riding';
    this.day.line = id;
    this.day.lineReached = false;
    this.day.intro = false;
    const it = ITINERARIES.find((candidate) => candidate.id === id);
    this.day.current ??= newRun(this.snow.surfaceAt(this.state.player.pos));
    this.day.current.lineDrop = 0;
    if (!it) this.pointToTimberline(true);
    else this.setWaypoint(it.zoneId ? it.approach[it.approach.length - 1] : HOMEWARD_CHECK, `${DAY_OFF_LINES[id].name} · head this way`);
    return OK;
  }

  checkFinishDay(): string | null {
    if (this.day.rescue) return 'The Lead is being brought down to the Base Aid Station';
    if (this.transfer || this.liftNetwork.locate('lead')) return 'Finish using the lift first';
    if (!this.atBase()) return 'Return to Base Lodge to finish the day';
    return null;
  }

  finishDay(): Result {
    const blocked = this.guard(true);
    if (blocked) return blocked;
    const reason = this.checkFinishDay();
    if (reason) return no(reason);
    this.endDay('You called it a day at Base Lodge.');
    return OK;
  }

  /** Why the run just finished cannot be lined up again, or null. */
  checkReplay(): string | null {
    if (this.day.stage !== 'run-complete' || !this.day.results.length) return 'Finish a run first';
    if (this.state.control.owner !== 'lead') return 'Switch to Lead to replay a run';
    return null;
  }

  /** Line the last run up again: it is picked at the next upper station, where any other open line can still be chosen. */
  replayRun(): Result {
    const blocked = this.guard();
    if (blocked) return blocked;
    const reason = this.checkReplay();
    if (reason) return no(reason);
    const line = this.day.results[this.day.results.length - 1].line;
    if (this.day.replay === line) return OK;
    this.day.replay = line;
    this.setWaypoint(MAIN.base, 'Summit Express · loading');
    this.toast(`${DAY_OFF_LINES[line].name} again: take Summit Express`, 'info');
    return OK;
  }

  /** Stop measuring the run in progress. It was not finished, so it is not a result. */
  private dropRun(): void {
    const day = this.day;
    if (day.current && day.current.distance > 0) day.unfinished++;
    day.current = null;
    day.line = null;
    day.lineReached = false;
  }

  private endDay(reason: string): void {
    this.dropRun();
    this.day.replay = null;
    this.day.stage = 'finished';
    this.day.endReason = reason;
    this.state.liftRunning = false;
    this.state.waypoint = null;
    this.stopLead();
    this.transition('debrief');
  }

  private stopLead(): void {
    const p = this.state.player;
    if (p.ride) haltRide(p.ride);
    if (p.hike) p.hike.speed = 0;
    p.moving = false;
    p.moveTarget = null;
  }

  override abilities(): AbilityStatus[] {
    return [];
  }

  override checkMoxieSearch(): string {
    return 'Moxie is off duty with you today';
  }

  override currentInteraction(): Interaction | null {
    if (this.state.phase !== 'day-off' || this.transfer || !this.leadAcceptsInput()) return null;
    const action = this.liftInteraction();
    if (!action) return null;
    let reason = action.reason;
    if (!reason && dist(this.state.moxie.pos, this.state.player.pos) > RENDEZVOUS_RANGE) reason = 'Wait for Moxie to reach the loading area';
    return reason ? { ...action, ok: false, reason } : action;
  }

  /**
   * Something the Lead hit or came down off, and how hard: the one way a serious incident starts. The riding step
   * reports its own hits; anything else that can hurt a rider reports here. Refused for anything the Lead gets up from.
   */
  reportHazard(report: HazardReport): Result {
    return this.rescue.report(report);
  }

  /**
   * A slide of `zoneId` has reached the Lead and taken them. For whatever models the slide: it has to be running, or
   * to have left its debris. From here until `reportBuried` the Lead is the slide's to carry down, by moving them.
   */
  reportCaught(zoneId: ZoneId): Result {
    return this.rescue.caught(zoneId);
  }

  /** The slide has stopped and the Lead is under it, where they are now. The search for them starts here. */
  reportBuried(): Result {
    return this.rescue.buried();
  }

  /** The Lead cannot be played, whatever would normally hold the switch up. The fall's own "unhurt" line is taken back. */
  private handToMoxie(): void {
    this.dropRun();
    this.day.replay = null;
    this.dismissIntro();
    this.stopLead();
    this.events = this.events.filter((e) => !(e.kind === 'toast' && e.text.includes('Unhurt')));
    if (this.state.control.owner !== 'lead') return;
    this.handingOver = true;
    try {
      this.switchCharacter();
    } finally {
      this.handingOver = false;
    }
  }

  override characterSwitchBlock(): string | null {
    if (this.handingOver) return null;
    if (this.day.rescue) return 'The Lead is hurt and cannot be played';
    return this.transfer ? 'Wait for Moxie’s shuttle to arrive' : super.characterSwitchBlock();
  }

  protected override liftPermission(id: LiftId): LiftPermission | null {
    const parent = super.liftPermission(id);
    if (parent) return parent;
    if (id !== MAIN.id && !this.day.firstSummit) return { status: 'closed', reason: 'Opens after first chair' };
    const wx = this.state.weather;
    if (id !== MAIN.id && (wx.windKmh >= 43 || wx.visibility < 0.44)) return { status: 'suspended', reason: 'Surface lift on wind and visibility hold' };
    return null;
  }

  protected override onLiftEvent(event: LiftEvent): void {
    super.onLiftEvent(event);
    if (event.rider !== 'lead') return;
    const s = this.state;
    const m = s.moxie;
    const lift = LIFTS[event.liftId];
    if (event.cue === 'boarded') {
      this.firstBoardedAt ??= s.clock.shift;
      // A chair or a tow in the middle of a run ends it: a run is one descent, and the next starts from a station.
      const resume = this.day.stage === 'riding' ? 'choose-line' : this.day.stage;
      this.dropRun();
      this.summitHeight = null;
      this.transfer = {
        id: lift.id, resume,
        shuttle: { pos: { ...m.pos }, facing: { ...m.facing }, path: [...dogShuttleRoute(lift.id), lift.top], pathIndex: 0 },
        unload: null, shuttleDone: false,
      };
      this.day.stage = 'ascending';
      this.dismissIntro();
      this.stopLead();
      m.aboard = m.shuttle = true;
      m.moving = false;
      m.cue = 'Secured in the patrol tracked shuttle';
      s.waypoint = null;
      this.say('Dispatch', `Moxie is riding in the tracked shuttle. Meet her at ${lift.id === MAIN.id ? 'Summit Station' : 'the upper terminal'}.`);
    } else if (event.cue === 'unloaded' && this.transfer) {
      this.transfer.unload = dist(event.pos, lift.base) < BOARD_RANGE ? 'base' : 'top';
      // Return via the part of the service route the shuttle has already used.
      if (this.transfer.unload === 'base') {
        const tr = this.transfer;
        const path = tr.shuttle.path.slice(0, tr.shuttle.pathIndex).reverse();
        tr.shuttle.path = [...path, lift.base];
        tr.shuttle.pathIndex = 0;
        tr.shuttleDone = false;
      }
    }
  }

  private stepTransfer(dt: number): void {
    const tr = this.transfer!;
    const m = this.state.moxie;
    if (!tr.shuttleDone) {
      tr.shuttleDone = followPath(tr.shuttle, DOG_SHUTTLE_SPEED, dt);
      m.pos = { ...tr.shuttle.pos };
      m.facing = { ...tr.shuttle.facing };
    }
    if (!tr.shuttleDone || tr.unload === null) return;
    m.aboard = m.shuttle = false;
    m.cue = 'Back with Lead';
    this.transfer = null;
    if (tr.unload === 'base') {
      this.day.stage = tr.resume;
      this.say('Dispatch', 'You and Moxie are back at the loading area.', 'info');
      return;
    }
    this.say('Dispatch', 'Moxie is off the shuttle and back with you.', 'good');
    if (tr.id === MAIN.id) {
      this.day.firstSummit = true;
      const { x, y } = this.state.player.pos;
      this.summitHeight = elevation(x, y);
    }
    this.day.stage = 'choose-line';
    const again = this.day.replay;
    this.day.replay = null;
    if (!again) return;
    const picked = this.selectLine(again);
    if (!picked.ok) this.toast(`${DAY_OFF_LINES[again].name}: ${picked.reason}. Choose another line`, 'warn');
  }

  /** Feature jumps Moxie has made today, as the dog's own controls count them. 0 until they do. */
  private moxieJumps(): number {
    const n = (this.state.control.moxie as { featureJumps?: unknown }).featureJumps;
    return typeof n === 'number' && Number.isInteger(n) && n > 0 ? n : 0;
  }

  /** Rescue work the public has to keep clear of. None on an ordinary day off. */
  protected trafficClearance(): TrafficClearance | null {
    return this.rescue.trafficClearance();
  }

  private activateTraffic(dt: number): void {
    const s = this.state;
    // First chair and first tracks are the Lead's alone. The descent is over with its result, or back at the lodge without one.
    this.firstTracksDone ||= this.day.firstSummit && (this.day.results.length > 0
      || (this.atBase() && !this.transfer && !this.liftNetwork.locate('lead')));
    this.traffic.step({
      clock: s.clock.shift, firstTracksDone: this.firstTracksDone, runs: this.day.results.length,
      guests: s.guests, zones: s.zones, weather: s.weather, liftRunning: s.liftRunning, network: this.liftNetwork,
      rng: this.guestRng, lead: s.player.pos, moxie: s.moxie.pos, clearance: this.trafficClearance(),
    }, dt);
    for (const id of Object.keys(ZONES) as ZoneId[]) s.zones[id].guestsInside = countGuestsIn(s.guests, id);
  }

  private groundOpen(pos: Vec): boolean {
    // Nobody is let through a shut Timberline gate. Somebody already below it when it shuts rides on out.
    if (!this.insideTimberline && timberlineShut(this.state.timberline) && onTimberline(pos)) return false;
    const zone = zoneAt(pos);
    return !zone || (zone.kind !== 'boundary' && (zone.id === this.slideExit || this.state.zones[zone.id].status === 'open'));
  }

  private loadBowl(dt: number): void {
    const s = this.state;
    const id = 'north-bowl';
    const wx = s.weather;
    if (this.day.rescue || s.zones[id].released || wx.windKmh + (wx.gustKmh ?? 0) < 30 || wx.snowRate < 0.45) return;
    // The lee bowl collects snow only while a sustained blowing front supplies it.
    // Once loaded, the regular patrol snowpack decides whether it releases.
    this.driftLoad += 0.0045 * dt * wx.snowRate;
    if (this.driftLoad < 0.025) return;
    this.loadSnowpack(id, this.driftLoad);
    this.driftLoad = 0;
    if (this.instabilityOf(id) < NATURAL_THRESHOLD) return;
    if (zoneAt(s.player.pos)?.id === id && s.zones[id].status === 'open') {
      this.slideExit = id;
      if (this.day.current) measureClosed(this.day.current);
    }
    if (zoneAt(s.moxie.pos)?.id === id && s.zones[id].status === 'open') this.dogExit = id;
    this.naturalReleases();
  }

  private slideReachedLead(from: Vec, to: Vec, dt: number): boolean {
    const hit = daySlideContact(this.state.slides, from, to, dt);
    if (!hit) return false;
    const p = this.state.player;
    const before = p.pos;
    p.pos = hit.at;
    if (!this.reportCaught(hit.zoneId).ok) {
      p.pos = before;
      return false;
    }
    this.slideCarry = hit;
    this.slideExit = null;
    return true;
  }

  private carryLead(): void {
    const carry = this.slideCarry;
    if (!carry) return;
    const s = this.state;
    const slide = s.slides.find((entry) => entry.id === carry.id);
    const at = daySlideCarry(carry, slide?.progress ?? 1);
    s.player.pos = slide ? at : nearestClear(at);
    if (s.player.ride) s.player.ride.pos = s.player.pos;
    if (slide) return;
    this.slideCarry = null;
    this.reportBuried();
  }

  protected override allowsRideFlight(at: Vec): boolean {
    return this.groundOpen(at);
  }

  protected override dogGroundOpen(at: Vec): boolean {
    if (!this.dogInsideTimberline && timberlineShut(this.state.timberline) && onTimberline(at)) return false;
    const id = zoneAt(at)?.id;
    const rescueZone = this.day.rescue?.slideZone;
    // Let her leave a newly closed bowl and search a spent release, but never send her into the live flow.
    return super.dogGroundOpen(at) || (!!id && (id === this.dogExit
      || (id === rescueZone && !this.state.slides.some((slide) => slide.zoneId === id))));
  }

  private measure(from: Vec, out: RideResult | null, dt: number): void {
    const { line, current, lineReached } = this.day;
    if (!line || !current) return;
    const p = this.state.player;
    const ride = p.ride;
    // Ground the rider has no business on: where they stand now, or what the ride says its step swept across.
    // A step that was stopped at the edge went nowhere, and is only left unmeasured.
    const swept = out !== null && closedSweep(out);
    if (!this.groundOpen(p.pos) || (swept && dist(from, p.pos) > 0)) measureClosed(current);
    if (out && ride) {
      const on = onDayOffLine(line, p.pos);
      measureRide(current, {
        dt, moved: out.moved, speed: ride.speed, phase: ride.phase, turnRate: ride.turnRate, down: ride.down,
        from: elevation(from.x, from.y), to: elevation(p.pos.x, p.pos.y), tumbled: out.tumbled,
        landing: readLanding((out as { landing?: unknown }).landing), onLine: on, closed: swept,
      });
      if (!lineReached && out.moved > 0.01 && (line === 'homeward' ? dist(p.pos, HOMEWARD_CHECK) < 225 : on)) {
        this.day.lineReached = true;
        current.snow = ride.surface;
        if (line === TIMBERLINE_ID) this.setWaypoint(TIMBERLINE.finish, 'Patrol Hut · foot of the run', 'patrol-hut');
        else this.setWaypoint(NODES.plaza, 'Base Lodge · runout', 'base-lodge');
      }
    } else if (p.hike && dist(from, p.pos) > 0) {
      measureHike(current, elevation(from.x, from.y));
    }
    const atFinish = line === TIMBERLINE_ID ? atTimberlineFinish : (pos: Vec) => this.atBase(pos);
    if (!this.day.lineReached || !runQualifies(current) || !atFinish(p.pos) || atFinish(from)) return;
    this.completeRun(line, current);
  }

  // -------------------------------------------------------------------------
  // Hourglass Timberline: its gate, and the way to it
  // -------------------------------------------------------------------------

  private checkTimberline(): string | null {
    const gate = this.state.timberline;
    if (gate && timberlineShut(gate)) return timberlineNotice(gate);
    if (!this.day.lineReached && this.state.player.pos.y > TIMBERLINE.gate.y + 40) return `The ${TIMBERLINE.name} gate is above you: take another chair`;
    return null;
  }

  /** Put the waypoint on the next place the way to the gate is given by. `restart` picks it again from where the Lead stands. */
  private pointToTimberline(restart = false): void {
    const p = this.state.player.pos;
    const last = TIMBERLINE_CONNECTORS.length - 1;
    let i = restart ? 0 : this.timberlineStop;
    while (i < last && (dist(p, TIMBERLINE_CONNECTORS[i].pos) < 110 || p.y > TIMBERLINE_CONNECTORS[i].pos.y + 30)) i++;
    if (!restart && i === this.timberlineStop) return;
    this.timberlineStop = i;
    const stop = TIMBERLINE_CONNECTORS[i];
    this.setWaypoint(stop.pos, stop.label, stop.landmarkId);
  }

  /**
   * Patrol's side of the gate. The run is inspected while the first chair is on its way up and the result is
   * given at the top. After that the weather in the timber puts it on hold; when the hold comes off the run
   * needs a recheck, and opens only when patrol has made it. No sector's status is read here.
   */
  private stepTimberline(): void {
    const gate = this.state.timberline;
    if (!gate) return;
    const now = this.state.clock.shift;
    if (gate.status === 'pending-inspection' && this.day.firstSummit) recordTimberlineInspection(gate, true);
    const visibility = this.state.weather.visibility;
    if (gate.hold === null && visibility < TIMBERLINE_HOLD.below) holdTimberline(gate, TIMBERLINE_HOLD.reason);
    else if (gate.hold === TIMBERLINE_HOLD.reason && visibility >= TIMBERLINE_HOLD.clear) {
      holdTimberline(gate, null);
      if (gate.status === 'needs-recheck') this.timberlineRecheckAt = now + TIMBERLINE_HOLD.recheckSeconds;
    }
    if (gate.status !== 'needs-recheck') this.timberlineRecheckAt = null;
    else if (this.timberlineRecheckAt !== null && now >= this.timberlineRecheckAt) recordTimberlineInspection(gate, true);
    if (gate.status !== this.timberlinePosted) this.announceTimberline();

    const riding = this.day.line === TIMBERLINE_ID && this.day.stage === 'riding';
    if (riding && !this.day.lineReached) this.pointToTimberline();
  }

  private announceTimberline(): void {
    const gate = this.state.timberline;
    if (!gate) return;
    const was = this.timberlinePosted;
    this.timberlinePosted = gate.status;
    if (gate.status === 'open') {
      const how = was === 'needs-recheck' ? 'rechecked and open again' : 'inspected and open';
      this.say('Patrol', `${TIMBERLINE.name} is ${how}. Double black: strong riders only. It comes out at the Patrol Hut.`, 'good');
      return;
    }
    const tail = gate.status === 'hold' ? ' The gate is roped, and patrol rechecks the run before it reopens.' : gate.status === 'needs-recheck' ? ' The gate stays roped until that is done.' : '';
    this.say('Patrol', `${timberlineNotice(gate)}.${tail}`, 'warn');
    if (this.day.line !== TIMBERLINE_ID || this.day.stage !== 'riding') return;
    if (this.day.lineReached) {
      if (was === 'open') this.toast('The gate has closed behind you: ride on out to the Patrol Hut', 'warn');
      return;
    }
    this.toast(`${timberlineNotice(gate)}. Pick another line`, 'warn');
    this.day.line = null;
    this.day.stage = 'choose-line';
    this.state.waypoint = null;
  }

  private completeRun(line: DayOffLine, current: RunMeasure): void {
    const jumps = this.moxieJumps();
    const { x, y } = this.state.player.pos;
    const run = sealRun(current, {
      line, gear: this.state.player.gear, weather: this.state.weather.label, hour: this.day.hour,
      lineVertical: DAY_OFF_LINE_VERTICAL[line],
      // All of the height from where the chair set the Lead down, ridden: nothing walked, and no line picked part-way.
      fromSummit: this.summitHeight !== null && current.drop >= this.summitHeight - elevation(x, y) - DAY_OFF_RULES.fullSlack,
      firstToday: !this.day.results.some((earlier) => earlier.line === line && earlier.newLine),
      moxieJumps: Math.max(0, jumps - this.moxieJumpsCredited),
    });
    this.state.waypoint = { pos: { ...MAIN.base }, label: line === TIMBERLINE_ID ? 'Summit Express · along Base Flats' : 'Summit Express · loading', landmarkId: null };
    if (!run) {
      // Measurements that do not hold up as a run are dropped, not rounded into one.
      this.dropRun();
      this.day.stage = 'choose-line';
      this.toast('That run could not be measured, so it was not scored', 'warn');
      return;
    }
    this.moxieJumpsCredited = jumps;
    this.day.results.push(run);
    this.day.current = null;
    this.day.stage = 'run-complete';
    if (this.day.results.length === DAY_OFF_LIMIT) this.endDay('Ten downhill runs complete. That’s a day!');
    else this.toast(`Run ${this.day.results.length} of ${DAY_OFF_LIMIT} complete · ${run.score.toLocaleString('en-US')} points`, 'good');
  }

  protected override tick(dt: number): void {
    const s = this.state;
    s.clock.shift += dt;
    s.clock.phaseElapsed += dt;
    const elapsed = this.firstBoardedAt === null ? 0 : s.clock.shift - this.firstBoardedAt;
    this.day.hour = 7.5 + elapsed / 360 + this.day.results.length * 0.35;
    s.weather = this.changingWeather.sample(elapsed);
    if (this.day.hour >= 8 && s.weather.label === this.scenario.weatherOpening.label) s.weather.label = 'Clear and cold';
    this.snow.setWind(s.weather.windKmh);
    this.loadBowl(dt);
    if (this.day.current) measureClock(this.day.current, dt);

    const transported = this.stepLifts(dt);
    if (this.transfer) this.stepTransfer(dt);
    this.stepTimberline();
    const p = s.player;
    const before = p.pos;
    if (this.day.rescue) this.rescue.step(dt);
    else if (!transported && !this.transfer && s.control.owner === 'lead') {
      let out: RideResult | null = null;
      const entering = { speed: p.ride?.speed ?? 0, heading: p.ride?.heading ?? 0 };
      if (p.hike) this.hikePlayer(dt);
      else out = this.ridePlayer(dt);
      if (out?.closed && s.clock.shift >= this.boundaryNoticeAt) {
        this.toast('Closed terrain: take an open line', 'warn');
        this.boundaryNoticeAt = s.clock.shift + 3;
      }
      // Sample the segment so a skier or hiker cannot step across a thin closed strip.
      const steps = Math.ceil(dist(before, p.pos) / 6);
      for (let i = 1; i <= steps; i++) {
        if (this.groundOpen(lerp(before, p.pos, i / steps))) continue;
        p.pos = before;
        if (p.ride) p.ride.pos = { ...before };
        this.stopLead();
        out = null;
        if (s.clock.shift >= this.boundaryNoticeAt) {
          this.toast('Closed terrain: take an open line', 'warn');
          this.boundaryNoticeAt = s.clock.shift + 3;
        }
        break;
      }
      if (!this.slideReachedLead(before, p.pos, dt) && (!out || !this.rescue.observeRide(entering, out))) this.measure(before, out, dt);
      this.insideTimberline = onTimberline(p.pos);
      if (this.slideExit && zoneAt(p.pos)?.id !== this.slideExit) this.slideExit = null;
    } else if (s.control.owner === 'moxie') {
      this.stopLead();
      if (!transported && !this.transfer && !this.slideReachedLead(p.pos, p.pos, dt)) this.leadStatus('Lead is waiting for Moxie');
    }
    if (this.day.stage === 'finished') return;
    this.stepSlides(dt);
    this.carryLead();
    this.activateTraffic(dt);
    if (!this.transfer) this.stepMoxieControl(dt, {
      playerPos: p.pos, playerFacing: p.facing, playerMode: p.mode, catPos: s.cat.pos,
      truth: this.rescue.scent(), emit: (e) => this.emit(e), say: (text) => this.say('Moxie', text, 'dog'),
      mark: (kind, center, radius, label, personId) => this.addMarker(kind, center, radius, label, undefined, personId),
      onAlert: (id) => this.rescue.onAlert(id), onInterest: () => undefined,
      onBark: () => this.rescue.onBark(),
    });
    // What the player can do for the Lead goes where Moxie's own prompt goes, except while she has a scent to work: that is hers to say.
    if (this.day.rescue?.prompt && s.control.owner === 'moxie' && !this.rescue.scent()) s.control.moxie.interaction = this.day.rescue.prompt;
    this.dogInsideTimberline = onTimberline(s.moxie.pos);
    if (this.dogExit && zoneAt(s.moxie.pos)?.id !== this.dogExit) this.dogExit = null;
    this.trackLandmarks();
  }
}
