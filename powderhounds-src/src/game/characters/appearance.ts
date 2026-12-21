// Which Lead the player chose to be: the female Lead or the male Lead. One person in one uniform, drawn either way.
// And whether the patrol wear their goggles down over their eyes or up on their helmets.
//
// The choice is how the Lead looks and nothing else. The skeleton, the poses, the outfit's measurements, the
// equipment, every rule of the shift and every number the simulation reads are the same for both: the rules never
// see this module. It is held here, beside the painters, because the painters are what read it: every view that
// draws the Lead (the field sprites, the follow camera's solid figure, the machines' drivers, the cut-scenes, the
// portraits) asks `leadAppearance()` as it draws, and `appearanceStamp()` tells a cache that kept a drawing of the
// Lead that it is out of date.
//
// Pure: no DOM, no Phaser. The App sets it from the saved settings before anything is drawn.

export type LeadAppearance = 'female' | 'male';

export const LEAD_APPEARANCES: readonly LeadAppearance[] = ['female', 'male'];

/** The Lead a player who has not chosen plays: the first card on the title screen. */
export const DEFAULT_LEAD_APPEARANCE: LeadAppearance = 'female';

/** What the cards and Settings call each. */
export const LEAD_APPEARANCE_NAME: Readonly<Record<LeadAppearance, string>> = { female: 'Female Lead', male: 'Male Lead' };

/** A saved or asked-for value as a Lead: anything that is not one of the two is the default. */
export function leadAppearanceOf(value: unknown): LeadAppearance {
  return value === 'male' || value === 'female' ? value : DEFAULT_LEAD_APPEARANCE;
}

let current: LeadAppearance = DEFAULT_LEAD_APPEARANCE;
let stamp = 0;

/** The Lead as chosen. */
export function leadAppearance(): LeadAppearance {
  return current;
}

/** Bumped every time the choice changes: a drawing of the Lead kept from before it is out of date. */
export function appearanceStamp(): number {
  return stamp;
}

/**
 * Draws as one of the two whatever is chosen, for the two cards that show both side by side. The choice is back
 * as it was before this returns, and the stamp is not touched: nothing drawn outside it is out of date.
 */
export function drawnAs<T>(as: LeadAppearance, draw: () => T): T {
  const was = current;
  current = as;
  try {
    return draw();
  } finally {
    current = was;
  }
}

/** Chooses the Lead. True if that changed anything. */
export function setLeadAppearance(value: unknown): boolean {
  const next = leadAppearanceOf(value);
  if (next === current) return false;
  current = next;
  stamp++;
  return true;
}

/**
 * The patrol's goggles: the Leads and Tomas (and Ines with them). `auto` has them down over the eyes on the move, on
 * skis, on a board, on a machine or behind a chainsaw, and pushed up on the helmet standing, walking, working or
 * talking; `on` keeps them down and `off` keeps them up. They start `on`: the patrol work out in the snow. How they
 * look and nothing else, like the Lead's appearance.
 */
export type GogglesMode = 'auto' | 'on' | 'off';

export const GOGGLES_MODES: readonly GogglesMode[] = ['on', 'auto', 'off'];

export const DEFAULT_GOGGLES: GogglesMode = 'on';

/** What Settings calls each, and what it says about it. */
export const GOGGLES_NAME: Readonly<Record<GogglesMode, string>> = { auto: 'Auto', on: 'On', off: 'Off' };
export const GOGGLES_NOTE: Readonly<Record<GogglesMode, string>> = {
  auto: 'Down to ride, drive or saw; up on the helmet the rest of the time',
  on: 'Down over the eyes all the time',
  off: 'Up on the helmet all the time',
};

/** A saved or asked-for value as a goggles setting: anything that is not one of the three is the default, `on`. */
export function gogglesOf(value: unknown): GogglesMode {
  return value === 'on' || value === 'off' || value === 'auto' ? value : DEFAULT_GOGGLES;
}

let goggleMode: GogglesMode = DEFAULT_GOGGLES;

/** The goggles as set. */
export function goggles(): GogglesMode {
  return goggleMode;
}

/** Sets the goggles. True if that changed anything; a change bumps the same stamp as the Lead's appearance. */
export function setGoggles(value: unknown): boolean {
  const next = gogglesOf(value);
  if (next === goggleMode) return false;
  goggleMode = next;
  stamp++;
  return true;
}

/**
 * The tint of the patrol's goggle lenses. `mirror` is a dark smoke lens with a mirror coat on it, each of them in
 * their own colour (the Lead's orange to pink, Tomas's gold), throwing back the sky at the top and the snow at the
 * foot; `dark` is plain smoke; `photochromic` darkens in bright sun and clears to a pale amber in flat light, a storm
 * or the dark (`setLensLight`). How they look and nothing else.
 */
export type LensTint = 'mirror' | 'dark' | 'photochromic';

export const LENS_TINTS: readonly LensTint[] = ['mirror', 'dark', 'photochromic'];

export const DEFAULT_LENS: LensTint = 'mirror';

/** What Settings calls each, and what it says about it. */
export const LENS_NAME: Readonly<Record<LensTint, string>> = { mirror: 'Mirror', dark: 'Dark', photochromic: 'Photochromic' };
export const LENS_NOTE: Readonly<Record<LensTint, string>> = {
  mirror: 'Dark smoke with a mirror coat that throws back the light',
  dark: 'Plain dark smoke',
  photochromic: 'Dark in bright sun, clearing to amber in flat light, a storm or the dark',
};

/** A saved or asked-for value as a lens: anything that is not one of the three is the default, `mirror`. */
export function lensOf(value: unknown): LensTint {
  return value === 'mirror' || value === 'dark' || value === 'photochromic' ? value : DEFAULT_LENS;
}

let lensTint: LensTint = DEFAULT_LENS;

/** The lens as set. */
export function lens(): LensTint {
  return lensTint;
}

/** Sets the lens. True if that changed anything; a change bumps the same stamp as the Lead's appearance. */
export function setLens(value: unknown): boolean {
  const next = lensOf(value);
  if (next === lensTint) return false;
  lensTint = next;
  stamp++;
  return true;
}

/** How bright the light is that the patrol are out in, 0 the dark to 1 full sun, in quarters. Full sun to start. */
let glare = 1;

/** The light a photochromic lens has darkened to, 0..1 in quarters. */
export function lensLight(): number {
  return glare;
}

/**
 * The light the patrol are out in, 0 the dark to 1 full sun, for a photochromic lens: the scene sets it each frame.
 * It is kept in quarters and moves only once the light is well past one, so a lens does not flicker between two, and
 * only a photochromic lens is drawn again when it moves. True if the drawings changed.
 */
export function setLensLight(value: number): boolean {
  const light = Number.isFinite(value) ? Math.min(1, Math.max(0, value)) : 1;
  if (Math.abs(light - glare) < 0.18) return false;
  glare = Math.round(light * 4) / 4;
  if (lensTint !== 'photochromic') return false;
  stamp++;
  return true;
}

/** The shades a lens is painted in: its face, the top of it where it throws back the sky, the foot of it, and its glint. */
export interface LensShades { face: string; sky: string; foot: string; glint: string }

function hex(c: string): [number, number, number] {
  const n = Number.parseInt(c.slice(1, 7), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixHex(a: string, b: string, t: number): string {
  const x = hex(a);
  const y = hex(b);
  return `#${x.map((v, i) => Math.round(v + (y[i] - v) * t).toString(16).padStart(2, '0')).join('')}`;
}

/** Smoke: the lens with no coat on it. */
const SMOKE = '#25272f';
/** A photochromic lens at its clearest, in the dark. */
const CLEAR = '#e9b955';

/** The shades of a lens with `coat` as its wearer's mirror colour, as the lens is set and the light is now. */
export function lensShades(coat: string): LensShades {
  if (lensTint === 'dark') {
    return { face: SMOKE, sky: mixHex(SMOKE, '#9aa6b8', 0.4), foot: mixHex(SMOKE, '#000000', 0.25), glint: '#c9d2de' };
  }
  if (lensTint === 'photochromic') {
    const face = mixHex(CLEAR, mixHex(SMOKE, '#4a3428', 0.3), glare);
    return { face, sky: mixHex(face, '#fff2dc', 0.35), foot: mixHex(face, '#000000', 0.22), glint: '#fff6ea' };
  }
  // The mirror: deep in the middle where it shows the smoke under the coat, bright where it catches the sky.
  return { face: mixHex(coat, '#2e0f22', 0.5), sky: mixHex(coat, '#fff7ea', 0.6), foot: mixHex(coat, '#c02a66', 0.55), glint: '#fff6ea' };
}
