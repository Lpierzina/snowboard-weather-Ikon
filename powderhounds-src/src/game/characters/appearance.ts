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

/** What Settings and the title call each, and what it says about it: down over the eyes, up on the helmet, or both by turns. */
export const GOGGLES_NAME: Readonly<Record<GogglesMode, string>> = { auto: 'Auto', on: 'Down', off: 'Up' };
export const GOGGLES_NOTE: Readonly<Record<GogglesMode, string>> = {
  auto: 'Down to ride, drive or saw; up on the helmet the rest of the time',
  on: 'Down over the eyes all the time',
  off: 'Up on the helmet all the time',
};

/** On the go, one press steps the goggles on: Down, Up, Auto, and Down again. */
export function nextGoggles(mode: GogglesMode): GogglesMode {
  return mode === 'on' ? 'off' : mode === 'off' ? 'auto' : 'on';
}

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
 * The tint of the patrol's goggle lenses. `mirror` is a rose-copper lens with a mirror coat on it, each of them in
 * their own colour (the Lead's orange to pink, Tomas's gold), throwing back the sky at the top and the snow at the
 * foot; `dark` is plain smoke; `photochromic` darkens in bright sun and clears to a pale amber in flat light, a storm
 * or the dark (`setLensLight`); `blue` is a cool blue lens under an ice-blue mirror. On the face that is all they are;
 * from behind them, in the Lead's first-person view, the picture is seen through the lens's own colour (`lensView`).
 */
export type LensTint = 'mirror' | 'dark' | 'photochromic' | 'blue';

export const LENS_TINTS: readonly LensTint[] = ['mirror', 'dark', 'photochromic', 'blue'];

export const DEFAULT_LENS: LensTint = 'mirror';

/** What Settings and the title call each, and what it says about it. */
export const LENS_NAME: Readonly<Record<LensTint, string>> = { mirror: 'Mirror', dark: 'Dark', photochromic: 'Photochromic', blue: 'Ice Blue' };
export const LENS_NOTE: Readonly<Record<LensTint, string>> = {
  mirror: 'Rose-copper under a mirror coat: warm, and sharp in flat light',
  dark: 'Plain dark smoke, for bright sun',
  photochromic: 'Dark in bright sun, clearing to amber in flat light, a storm or the dark',
  blue: 'Cool blue under an ice-blue mirror',
};

/** A saved or asked-for value as a lens: anything that is not one of the four is the default, `mirror`. */
export function lensOf(value: unknown): LensTint {
  return value === 'mirror' || value === 'dark' || value === 'photochromic' || value === 'blue' ? value : DEFAULT_LENS;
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
/** The ice-blue mirror. */
const ICE = '#24508f';

/** The shades of a lens with `coat` as its wearer's mirror colour, as the lens is set and the light is now. */
export function lensShades(coat: string): LensShades {
  if (lensTint === 'dark') {
    return { face: SMOKE, sky: mixHex(SMOKE, '#9aa6b8', 0.4), foot: mixHex(SMOKE, '#000000', 0.25), glint: '#c9d2de' };
  }
  if (lensTint === 'photochromic') {
    const face = mixHex(CLEAR, mixHex(SMOKE, '#4a3428', 0.3), glare);
    return { face, sky: mixHex(face, '#fff2dc', 0.35), foot: mixHex(face, '#000000', 0.22), glint: '#fff6ea' };
  }
  if (lensTint === 'blue') {
    // The same ice-blue mirror whoever wears it: deep blue where it shows the lens, pale where it catches the sky.
    return { face: ICE, sky: mixHex(ICE, '#e6f4ff', 0.62), foot: mixHex(ICE, '#05122e', 0.4), glint: '#f2fbff' };
  }
  // The mirror: deep in the middle where it shows the smoke under the coat, bright where it catches the sky.
  return { face: mixHex(coat, '#2e0f22', 0.5), sky: mixHex(coat, '#fff7ea', 0.6), foot: mixHex(coat, '#c02a66', 0.55), glint: '#fff6ea' };
}

/**
 * The world as seen from behind the lens, for the Lead's first-person view: the colour the picture is multiplied by
 * (white would change nothing) and how much of the light the lens keeps, 0..1. A mirror is rose-copper, smoke a
 * neutral grey, a photochromic lens a pale amber in flat light that darkens to brown smoke in full sun, and the blue
 * lens cool. Each tint is a real colour cast: the snow, the sky and the trees all take it.
 */
export interface LensView { multiply: string; keeps: number }

const VIEW: Readonly<Record<Exclude<LensTint, 'photochromic'>, string>> = { mirror: '#f2b49b', dark: '#9a9da3', blue: '#a7c3ee' };
/** A photochromic lens from behind: at its clearest, and darkened in full sun. */
const VIEW_CLEAR = '#ffe39a';
const VIEW_SUN = '#a48f72';

function luma(c: string): number {
  const [r, g, b] = hex(c);
  return (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;
}

/** The view through the lens as it is set and in the light as it is now (`setLensLight`). */
export function lensView(tint: LensTint = lensTint, light: number = glare): LensView {
  const multiply = tint === 'photochromic' ? mixHex(VIEW_CLEAR, VIEW_SUN, Math.min(1, Math.max(0, light))) : VIEW[tint];
  return { multiply, keeps: luma(multiply) };
}
