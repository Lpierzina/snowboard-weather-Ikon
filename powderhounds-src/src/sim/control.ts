import type { Vec } from './geometry';
import type { MissionState } from './types';
import type { Surface } from './snow';

export type Character = 'lead' | 'moxie';
export type DogGait = 'idle' | 'walk' | 'trot' | 'run' | 'sprint' | 'bound' | 'jump' | 'climb' | 'sniff' | 'dig' | 'bark' | 'sit';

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
}

export interface DogControl {
  heading: number;
  velocity: Vec;
  speed: number;
  jumpHeight: number;
  gait: DogGait;
  surface: Surface;
  clue: number;
  digProgress: number;
  cameraYaw: number;
  cameraDistance?: number;
  interaction: string;
}

export interface ControlOwnership {
  owner: Character;
  notice: string;
  noticeUntil: number;
  camera: 'follow' | 'tactical';
  leadStatus: string;
  moxie: DogControl;
}

export function newControlOwnership(): ControlOwnership {
  return {
    owner: 'lead', notice: '', noticeUntil: 0, camera: 'follow', leadStatus: '',
    moxie: {
      heading: -Math.PI / 2, velocity: { x: 0, y: 0 }, speed: 0, jumpHeight: 0, gait: 'idle',
      surface: 'groomed', clue: 0, digProgress: 0, cameraYaw: 0, interaction: '',
    },
  };
}

/** Public reasons are useful on the HUD before the player attempts a switch. */
export function characterSwitchBlock(s: MissionState): string | null {
  if (s.paused) return 'Resume play to switch characters';
  if (s.phase === 'briefing' || s.phase === 'debrief') return 'Switch once you are on the mountain';
  if (s.tour?.bonus && ['transfer', 'summit', 'tow-top'].includes(s.tour.bonus.stage))
    return 'Wait for lift travel and the group regroup to finish';
  if (Object.values(s.lifts).some((lift) => lift?.queue.includes('lead') || lift?.passengers.some((p) => p.rider === 'lead'))
      || s.moxie.aboard || s.moxie.shuttle)
    return 'Wait for everyone to unload from transport';
  if (s.player.mode === 'towing' || s.player.mode === 'snowcat') return 'Finish transporting the patient first';
  if (s.player.channel) return 'Finish the current interaction first';
  if ((s.player.ride?.down ?? 0) > 0) return 'Wait for the Lead to get up';
  if (s.control.moxie.digProgress > 0) return 'Finish or cancel the investigation first';
  return null;
}
