import type { Vec } from './geometry';
import type { MissionState } from './types';
import type { Surface } from './snow';
import type { DogTrick } from './dog-tricks';

export type Character = 'lead' | 'moxie';
/** `down` is lying on her chest, head up and watching; `sleep` lying, her chin on her paws and her eyes shut. */
export type DogGait = 'idle' | 'walk' | 'trot' | 'run' | 'sprint' | 'bound' | 'jump' | 'climb' | 'sniff' | 'dig' | 'bark' | 'sit' | 'down' | 'sleep';

/** Directions here are world-relative. An input source can rotate a stick into the active camera's axes. */
export interface DogInput extends Vec {
  sprint?: boolean;
  focus?: boolean;
  jump?: boolean;
  investigate?: boolean;
  bark?: boolean;
  cancel?: boolean;
  orbit?: number;
  zoom?: number;
  /** -1..1: tip the follow camera. Negative looks up; positive looks down on her from higher. */
  tilt?: number;
}

/**
 * How far the follow camera tips at the player's hand, in radians, and how fast. `up` is looking up past her at the
 * trees and the slope ahead; `down` is looking down on her and the snow round her from higher.
 */
export const DOG_CAMERA_TILT = { up: -0.8, down: 0.75, rate: 1.15 } as const;

export interface DogControl {
  heading: number;
  velocity: Vec;
  speed: number;
  jumpHeight: number;
  /** Completed jumps off authored terrain, independent of in-place hops. */
  featureJumps: number;
  /** The lip she last left the snow from, played, until a mode that cares about it has read it. */
  lastLeap?: string | null;
  /** A trick under way in the air (dog-tricks.ts), and what she has landed so far. */
  trick?: DogTrick | null;
  tricksLanded?: number;
  trickPoints?: number;
  gait: DogGait;
  surface: Surface;
  clue: number;
  digProgress: number;
  cameraYaw: number;
  cameraDistance?: number;
  /** What the player has tipped the follow camera by, in radians: negative looks up, positive looks down from higher. Left out, level. */
  cameraPitch?: number;
  interaction: string;
}

/**
 * How far the Lead has got with answering Moxie while Moxie is the one being played. Always `idle` under the
 * player's own hands. The words for it are in `leadStatus`; this is the part a HUD or an input layer can branch on.
 *
 * - `idle`: nothing of hers to answer.
 * - `securing-group`: on a tour, the guests are still coming in to the hold. The Lead does not leave an open headcount.
 * - `awaiting-supervision`: on a tour, the response point is out of the group's earshot and nobody is with the guests.
 *   The Lead has asked once and stays with them. `group.supervision` is `requested`.
 * - `preparing`: an approach is available, but the Lead has not started moving yet.
 * - `approaching`: walking to `destination` on a way that has been checked for closures, the map's edge and rock.
 * - `staged`: standing by within `standoff` of `destination`. Probing, digging, treating and bringing a guest back
 *   are the player's, from the Lead's own controls.
 * - `blocked`: no safe way from here. `block` says why.
 */
export type LeadResponsePhase = 'idle' | 'securing-group' | 'awaiting-supervision' | 'preparing' | 'approaching' | 'staged' | 'blocked';

/** What the Lead is answering: scent Moxie is holding a point on, or an alert she has marked. */
export type LeadResponseBasis = 'clue' | 'alert';

/**
 * Why the Lead will not go: closed or unverified terrain on the way, the edge of the map, rock or a cliff band, a
 * thicket that stopped them, a vehicle or a lift they cannot step out of, or a patient they are not leaving.
 */
export type LeadResponseBlock = 'closure' | 'bounds' | 'obstacle' | 'no-progress' | 'transport' | 'patient';

/**
 * Who has the guests while the Lead answers Moxie. `not-needed`: the Lead has not left them. `in-earshot`: the
 * response point is within a shout of the hold. `tomas`: he has walked to the group and is standing with it, where
 * the map shows him. `requested`: nobody yet. For a point she is holding the Lead has asked Tomas over the radio
 * and he is on his way to the group; for a marked find he is needed at the find, and the ask is to the player.
 */
export type LeadSupervision = 'not-needed' | 'in-earshot' | 'tomas' | 'requested';

export interface LeadResponse {
  phase: LeadResponsePhase;
  basis: LeadResponseBasis | null;
  /**
   * The scent strength Moxie was reading when she held the point, 0..1, as her own meter showed it: a surface
   * trace reads as weakly here as it does there. Null for a marked alert, which is a find to check, not a reading.
   */
  confidence: number | null;
  /**
   * Where the Lead is heading: where Moxie stood when she held the point, or the centre of her marked alert area.
   * It does not follow her about. Never a hidden position: both are already on the map.
   */
  destination: Vec | null;
  /** Metres from the Lead to `destination`, and how near to it the Lead stops. */
  distance: number | null;
  standoff: number;
  block: LeadResponseBlock | null;
  /** Shift-clock second the Lead took up this destination. A new destination is a new second. */
  since: number | null;
  /** A guided tour's group: the hold's own count, and who is with them. Null on patrol and with nobody on the line. */
  group: { gathered: number; of: number; supervision: LeadSupervision } | null;
}

export const LEAD_RESPONSE = {
  /** The scent strength that counts: the one Moxie's own scent cue fires at. */
  clue: 0.52,
  /** Seconds she has to stand on scent that strong before it is a point and not a whiff she ran through. */
  hold: 0.5,
  /** A point this far from the last one is a new place to go. Nearer, the Lead keeps the destination they have. */
  reanchor: 120,
  retargetAfter: 4,
  /** How close the Lead comes to a point. An alert keeps the range it always had. */
  standoff: 55,
  /** The share of a walk the Lead goes at on their own, and how many seconds they wait before trying a blocked way again. */
  pace: 0.65,
  retry: 3,
} as const;

export function idleLeadResponse(): LeadResponse {
  return { phase: 'idle', basis: null, confidence: null, destination: null, distance: null, standoff: LEAD_RESPONSE.standoff, block: null, since: null, group: null };
}

export interface ControlOwnership {
  owner: Character;
  notice: string;
  noticeUntil: number;
  camera: 'follow' | 'tactical';
  leadStatus: string;
  /** What the Lead is doing about Moxie's scent or alert while she is played. */
  leadResponse: LeadResponse;
  moxie: DogControl;
}

export function newControlOwnership(): ControlOwnership {
  return {
    owner: 'lead', notice: '', noticeUntil: 0, camera: 'follow', leadStatus: '', leadResponse: idleLeadResponse(),
    moxie: {
      heading: -Math.PI / 2, velocity: { x: 0, y: 0 }, speed: 0, jumpHeight: 0, featureJumps: 0, gait: 'idle',
      surface: 'groomed', clue: 0, digProgress: 0, cameraYaw: 0, interaction: '',
    },
  };
}

/** Public reasons are useful on the HUD before the player attempts a switch. */
export function characterSwitchBlock(s: MissionState): string | null {
  if (s.paused) return 'Resume play to switch characters';
  if (s.phase === 'briefing' || s.phase === 'debrief') return 'Switch once you are on the mountain';
  if (s.tour?.bonus?.stage === 'transfer') return 'Wait for lift travel and the group regroup to finish';
  if (Object.values(s.lifts).some((lift) => lift?.queue.includes('lead') || lift?.passengers.some((p) => p.rider === 'lead'))
      || (s.moxie.aboard && s.player.mode !== 'snowmobile') || s.moxie.shuttle)
    return 'Wait for everyone to unload from transport';
  if (s.player.mode === 'towing' || s.player.mode === 'snowcat') return 'Finish transporting the patient first';
  if (s.player.channel) return 'Finish the current interaction first';
  if ((s.player.ride?.down ?? 0) > 0) return 'Wait for the Lead to get up';
  if (s.control.moxie.digProgress > 0) return 'Finish or cancel the investigation first';
  return null;
}
