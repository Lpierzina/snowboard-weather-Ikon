import type { Vec } from './geometry';
import { clamp, length, sub } from './geometry';
import type { SnowmobileInput } from './snowmobile';

/** Compass input (touch or scripted patrol) and map routes share the vehicle's normal pedals and skis. */
export function sledAssist(
  pos: Vec, facing: Vec, speed: number, input: Vec, target: Vec | null, through: boolean,
): SnowmobileInput {
  const direction = length(input) > .01 ? input : target ? sub(target, pos) : null;
  if (!direction) return { throttle: 0, brake: 0, steer: 0 };
  const gap = length(direction);
  if (gap < .01) return { throttle: 0, brake: .6, steer: 0 };
  const angle = Math.atan2(facing.x * direction.y - facing.y * direction.x, facing.x * direction.x + facing.y * direction.y);
  const turn = Math.abs(angle);
  const heading = Math.atan2(direction.y, direction.x);
  const steer = clamp(angle * 2.4, -1, 1);
  if (turn > .47) return { throttle: 0, brake: .65, steer, assistHeading: heading };
  const cornerPace = 235 - 191 * clamp(turn / .6, 0, 1);
  const goalPace = target ? Math.max(12, Math.sqrt(140 * Math.max(0, gap - 5))) : 200 * clamp(gap, 0, 1);
  const pace = Math.min(cornerPace, target && through ? Math.max(goalPace, 200) : goalPace);
  return {
    throttle: speed > pace + 5 ? 0 : clamp(.3 + (pace - speed) / 65, .26, 1),
    brake: speed > 15 ? clamp((speed - pace - 5) / 49, 0, .9) : 0,
    steer,
    assistHeading: heading,
  };
}
