import type { Sun } from './heightfield';

/** Degrees clockwise from north and degrees above the horizontal; shared by every visual pass. */
export interface AlpineLight {
  azimuth: number;
  altitude: number;
}

export const DAYLIGHT: Readonly<AlpineLight> = { azimuth: 134, altitude: 30 };

export function lightDirection({ azimuth, altitude }: AlpineLight): Sun {
  const compass = azimuth * Math.PI / 180;
  const rise = altitude * Math.PI / 180;
  const horizontal = Math.cos(rise);
  return { x: Math.sin(compass) * horizontal, y: -Math.cos(compass) * horizontal, up: Math.sin(rise) };
}
