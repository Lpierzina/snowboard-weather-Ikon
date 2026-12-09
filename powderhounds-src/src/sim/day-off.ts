import { PublicTraffic } from './day-off-traffic';
import type { TrafficClearance } from './day-off-traffic';
import { DayOffRescue } from './day-off-rescue';
import type { DayOffRescueState, HazardReport } from './day-off-rescue';
import { DOG_SHUTTLE_SPEED, dogShuttleRoute } from './dog-shuttle';
import { add, dist, lerp, normalize, sub } from './geometry';
import type { Vec } from './geometry';
import { countGuestsIn } from './guests';
import { BOARD_RANGE, LIFTS } from './lifts';
import type { LiftEvent, LiftId, LiftPermission } from './lifts';
import { MissionSim } from './mission';
import { nearestClear } from './obstacles';
import { elevation } from './relief';
import { ITINERARIES, NODES, ZONES, zoneAt } from './resort';
import type { Itinerary, ZoneId } from './resort';
import { haltRide } from './riding';
import type { RideResult, TurnPhase } from './riding';
import { followPath } from './routes';
import { FIRST_TRACKS_SEED } from './scenario';
import type { Surface } from './snow';
import { TIMBERLINE, TIMBERLINE_CONNECTORS, TIMBERLINE_ID, atTimberlineFinish, holdTimberline, onTimberline, recordTimberlineInspection, timberlineNotice, timberlineShut, timberlineStart } from './timberline';
import type { TimberlineStatus } from './timberline';
import { OK, no } from './types';
import type { AbilityStatus, Interaction, Result } from './types';
import { TourWeather } from './weather';

export const DAY_OFF_LIMIT = 10;

export function dayClock(hour: number): string {
  const mins = Math.floor(hour * 60) % (24 * 60);
  return `${String(Math.floor(mins / 60)).padStart(2, '0')}:${String(mins % 60).padStart(2, '0')}`;
}

const RENDEZVOUS_RANGE = 125;
const RUN_OUT_RANGE = 167;
const MIN_RIDE = 900;
const MIN_DROP = 160;
const HOMEWARD_CHECK = { x: 2080, y: 1600 };
const MAIN = LIFTS['summit-express'];

/** A sector's itinerary, or Hourglass Timberline: a run with a gate of its own that ends at the Patrol Hut. */
export type DayOffLine = Itinerary['id'] | typeof TIMBERLINE_ID;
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

interface RideStats {
  distance: number;
  topSpeed: number;
  cleanCarves: number;
  bestCarve: number | null;
  falls: number;
  snow: Surface;
}

export interface DayOffResult extends RideStats {
  line: DayOffLine;
  weather: string;
  hour: number;
}

export interface DayOffState {
  stage: 'base' | 'ascending' | 'choose-line' | 'riding' | 'run-complete' | 'finished';
  intro: boolean;
  firstSummit: boolean;
  line: DayOffLine | null;
  lineReached: boolean;
  hour: number;
  current: RideStats | null;
  results: DayOffResult[];
  endReason: string;
  /** A serious fall and the rescue that follows it. Null on a day nobody is carried down from. */
  rescue: DayOffRescueState | null;
}

interface Transfer {
  id: LiftId;
  resume: DayOffState['stage'];
  shuttle: { pos: Vec; facing: Vec; path: Vec[]; pathIndex: number };
  unload: 'top' | 'base' | null;
  shuttleDone: boolean;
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
  private upperElevation = 0;
  private previousTurn: TurnPhase = 'glide';
  private boundaryNoticeAt = 0;
  /** Timberline: the stop the waypoint is on, and whether the Lead was already inside the gate last step. */
  private timberlineStop = 0;
  private insideTimberline = false;
  private timberlinePosted: TimberlineStatus = 'pending-inspection';
  /** When patrol's recheck after a weather hold is done. Null while none is under way. */
  private timberlineRecheckAt: number | null = null;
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
      hour: 7.5, current: null, results: [], endReason: '', rescue: null,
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
    this.day.current ??= {
      distance: 0, topSpeed: 0, cleanCarves: 0, bestCarve: null, falls: 0,
      snow: this.snow.surfaceAt(this.state.player.pos),
    };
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

  private endDay(reason: string): void {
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

  /** The Lead cannot be played, whatever would normally hold the switch up. The fall's own "unhurt" line is taken back. */
  private handToMoxie(): void {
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
      this.transfer = {
        id: lift.id, resume: this.day.stage,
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
      this.day.line = null;
      this.day.lineReached = false;
      this.day.current = null;
      this.previousTurn = 'glide';
      const { x, y } = this.state.player.pos;
      this.upperElevation = elevation(x, y);
    }
    this.day.stage = this.day.line ? 'riding' : 'choose-line';
  }

  /** Rescue work the public has to keep clear of. None on an ordinary day off. */
  protected trafficClearance(): TrafficClearance | null {
    return null;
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
    return !zone || (zone.kind !== 'boundary' && this.state.zones[zone.id].status === 'open');
  }

  protected override allowsRideFlight(at: Vec): boolean {
    return this.groundOpen(at);
  }

  private measure(from: Vec, out: RideResult | null, dt: number): void {
    const { line, current, lineReached } = this.day;
    if (!line || !current) return;
    const p = this.state.player;
    const ride = p.ride;
    const gap = dist(from, p.pos);
    if (out && ride) {
      current.distance += gap;
      current.topSpeed = Math.max(current.topSpeed, ride.speed);
      if (out.tumbled) current.falls++;
      if (gap > 0 && ride.phase === 'carve' && ride.down === 0 && ride.speed >= 26 && Math.abs(ride.turnRate) >= 0.12) {
        if (this.previousTurn !== 'carve') current.cleanCarves++;
        const radius = ride.speed / Math.abs(ride.turnRate);
        current.bestCarve = Math.min(current.bestCarve ?? radius, radius);
        this.previousTurn = 'carve';
      } else if (ride.phase !== 'carve' || gap < dt) this.previousTurn = ride.phase === 'carve' ? 'glide' : ride.phase;

      const zone = ITINERARIES.find((it) => it.id === line)?.zoneId;
      const reached = line === TIMBERLINE_ID ? onTimberline(p.pos) : zone ? zoneAt(p.pos)?.id === zone : dist(p.pos, HOMEWARD_CHECK) < 225;
      if (!lineReached && gap > 0.01 && reached) {
        this.day.lineReached = true;
        current.snow = ride.surface;
        if (line === TIMBERLINE_ID) this.setWaypoint(TIMBERLINE.finish, 'Patrol Hut · foot of the run', 'patrol-hut');
        else this.setWaypoint(NODES.plaza, 'Base Lodge · runout', 'base-lodge');
      }
    }
    if (line === TIMBERLINE_ID) {
      // Timberline does not come out at Base Lodge: the run is down when the Lead is in the Patrol Hut's yard.
      const down = this.day.lineReached && current.distance >= MIN_RIDE && atTimberlineFinish(p.pos) && !atTimberlineFinish(from);
      if (down && this.upperElevation - elevation(p.pos.x, p.pos.y) >= MIN_DROP) this.completeRun(line, current);
      return;
    }
    if (!this.day.lineReached || current.distance < MIN_RIDE || !this.atBase() || this.atBase(from)) return;
    if (this.upperElevation - elevation(p.pos.x, p.pos.y) < MIN_DROP) return;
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

  private completeRun(line: DayOffLine, current: RideStats): void {
    this.day.results.push({ ...current, line, weather: this.state.weather.label, hour: this.day.hour });
    this.day.current = null;
    this.day.stage = 'run-complete';
    this.state.waypoint = { pos: { ...MAIN.base }, label: line === TIMBERLINE_ID ? 'Summit Express · along Base Flats' : 'Summit Express · loading', landmarkId: null };
    if (this.day.results.length === DAY_OFF_LIMIT) this.endDay('Ten downhill runs complete. That’s a day!');
    else this.toast(`Run ${this.day.results.length} of ${DAY_OFF_LIMIT} complete`, 'good');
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
      if (!out || !this.rescue.observeRide(entering, out)) this.measure(before, out, dt);
      this.insideTimberline = onTimberline(p.pos);
    } else if (s.control.owner === 'moxie') {
      this.stopLead();
      this.leadStatus('Lead is waiting for Moxie');
    }
    if (this.day.stage === 'finished') return;
    this.activateTraffic(dt);
    if (!this.transfer) this.stepMoxieControl(dt, {
      playerPos: p.pos, playerFacing: p.facing, playerMode: p.mode, catPos: s.cat.pos,
      truth: null, emit: (e) => this.emit(e), say: (text) => this.say('Moxie', text, 'dog'),
      mark: () => undefined, onAlert: () => undefined, onInterest: () => undefined,
      onBark: () => this.rescue.onBark(),
    });
    if (this.day.rescue?.prompt && s.control.owner === 'moxie') s.control.moxie.interaction = this.day.rescue.prompt;
    this.trackLandmarks();
  }
}
