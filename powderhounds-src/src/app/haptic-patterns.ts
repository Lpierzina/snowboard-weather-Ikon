// Gameplay's finite dual-rumble palette. The light motor supplies texture and the heavy motor
// gives impacts weight. Alerts keep the gaps between pulses silent so riding never masks their signature.

import type { HapticPattern, HapticsEngine } from './haptics';

export type HapticPatternId =
  | 'carve-gentle'
  | 'carve-aggressive'
  | 'ride-brush'
  | 'ride-rough'
  | 'ride-impact'
  | 'ride-tumble'
  | 'ride-push'
  | 'ride-kick'
  | 'ride-tuck'
  | 'ride-takeoff'
  | 'ride-land'
  | 'ride-hard-land'
  | 'ride-trick'
  | 'sled-engine'
  | 'sled-rough'
  | 'sled-traction'
  | 'sled-landing'
  | 'sled-impact'
  | 'sled-tip'
  | 'sled-bog'
  | 'sled-recovered'
  | 'sled-bounce'
  | 'sled-pivot'
  | 'sled-deep-stuck'
  | 'sled-plunge'
  | 'sled-shovel'
  | 'sled-tomas-arrived'
  | 'sled-tow-attached'
  | 'sled-tow-complete'
  | 'cat-secured'
  | 'cat-engine'
  | 'cat-turbo'
  | 'cat-tracks'
  | 'cat-brake'
  | 'cat-impact'
  | 'cat-blocked'
  | 'cat-recovered'
  | 'cat-parked'
  | 'guest-boundary-margin'
  | 'guest-boundary-outside'
  | 'guest-boundary-clear'
  | 'guest-separated'
  | 'guest-fallen'
  | 'moxie-alert'
  | 'moxie-find'
  | 'moxie-scent'
  | 'dog-bound'
  | 'dog-jump'
  | 'dog-land'
  | 'dog-dig'
  | 'dog-bark'
  | 'control-denied'
  | 'camera-change'
  | 'lead-copy'
  | 'lead-staged'
  | 'lead-response'
  | 'switch-to-moxie'
  | 'switch-to-lead'
  | 'avalanche-warning'
  | 'avalanche-active'
  | 'avalanche-impact'
  | 'lift-board'
  | 'lift-grip'
  | 'lift-approach'
  | 'lift-unload'
  | 'bonus-unlocked'
  | 'regroup'
  | 'probe-weak'
  | 'probe-steady'
  | 'probe-improving'
  | 'probe-confirmed'
  | 'rescue-found'
  | 'rescue-step'
  | 'rescue-complete'
  | 'day-incident'
  | 'day-responding'
  | 'day-handoff'
  | 'heli-spool'
  | 'heli-liftoff'
  | 'heli-touchdown'
  | 'heli-skid'
  | 'heli-shutdown'
  | 'heli-hold'
  | 'heli-downwash'
  | 'cliff-warning'
  | 'clean-line'
  | 'expedition-ended'
  | 'completion';

const pattern = (id: HapticPatternId, priority: number, rest: Omit<HapticPattern, 'id' | 'priority'>): HapticPattern => ({ id, priority, ...rest });

export const HAPTIC_PATTERNS: Record<HapticPatternId, HapticPattern> = {
  // Vehicle cues are short, sparse and below operational alerts.
  'sled-engine': pattern('sled-engine', 15, { segments: [{ ms: 65, weak: .14 }], cooldownMs: 1200, retrigger: 'ignore' }),
  'sled-rough': pattern('sled-rough', 17, { segments: [{ ms: 37, weak: .19 }, { ms: 39 }, { ms: 60, weak: .24 }], cooldownMs: 900, retrigger: 'ignore' }),
  'sled-traction': pattern('sled-traction', 24, { segments: [{ ms: 50, weak: .32 }, { ms: 33 }, { ms: 67, weak: .26 }], cooldownMs: 950, retrigger: 'ignore' }),
  'sled-landing': pattern('sled-landing', 28, { segments: [{ ms: 56, strong: .46, weak: .24 }, { ms: 74, strong: .19, to: { strong: 0 } }], cooldownMs: 250 }),
  'sled-impact': pattern('sled-impact', 36, { segments: [{ ms: 54, strong: .76, weak: .54 }, { ms: 74, strong: .3, to: { strong: 0 } }], cooldownMs: 320 }),
  'sled-tip': pattern('sled-tip', 40, { segments: [{ ms: 80, strong: .85, weak: .64 }, { ms: 50 }, { ms: 95, strong: .4 }], cooldownMs: 700 }),
  'sled-bog': pattern('sled-bog', 32, { segments: [{ ms: 55, weak: .3 }, { ms: 55 }, { ms: 95, strong: .28 }], cooldownMs: 700 }),
  'sled-recovered': pattern('sled-recovered', 26, { segments: [{ ms: 47, weak: .23 }, { ms: 53 }, { ms: 82, weak: .45 }], cooldownMs: 500 }),
  'sled-bounce': pattern('sled-bounce', 27, { segments: [{ ms: 45, strong: .37 }, { ms: 38 }, { ms: 62, weak: .29 }], cooldownMs: 260 }),
  'sled-pivot': pattern('sled-pivot', 18, { segments: [{ ms: 140, weak: .19, to: { weak: .08 } }], cooldownMs: 420 }),
  'sled-deep-stuck': pattern('sled-deep-stuck', 34, { segments: [{ ms: 68, strong: .48 }, { ms: 55 }, { ms: 68, strong: .38 }], cooldownMs: 850 }),
  // Through the trestle: one short drop and it is over.
  'sled-plunge': pattern('sled-plunge', 36, { segments: [{ ms: 90, strong: .62 }], cooldownMs: 1200 }),
  'sled-shovel': pattern('sled-shovel', 19, { segments: [{ ms: 65, weak: .23, to: { weak: .06 } }], cooldownMs: 300 }),
  'sled-tomas-arrived': pattern('sled-tomas-arrived', 25, { segments: [{ ms: 55, weak: .29 }, { ms: 45 }, { ms: 70, weak: .36 }], cooldownMs: 500 }),
  'sled-tow-attached': pattern('sled-tow-attached', 31, { segments: [{ ms: 43, strong: .42, weak: .44 }, { ms: 75, weak: .13 }], cooldownMs: 650 }),
  'sled-tow-complete': pattern('sled-tow-complete', 30, { segments: [{ ms: 60, weak: .22 }, { ms: 45 }, { ms: 105, weak: .44, strong: .18 }], cooldownMs: 650 }),
  // --- the evacuation snowcat ----------------------------------------------------
  // A heavier machine than the snowmobile: its cues sit on the low motor, are few, and stay under every alert.
  /** The patient is latched in: two firm clicks, the second settling. */
  'cat-secured': pattern('cat-secured', 31, {
    segments: [{ ms: 60, strong: .34, weak: .2 }, { ms: 70 }, { ms: 90, strong: .42, weak: .16, to: { strong: .1 } }],
    retrigger: 'ignore',
    cooldownMs: 800,
  }),
  /** The Lead takes the sticks: the diesel turns over twice and catches. */
  'cat-engine': pattern('cat-engine', 16, {
    segments: [{ ms: 70, strong: .22 }, { ms: 50 }, { ms: 70, strong: .26 }, { ms: 40 }, { ms: 180, strong: .3, weak: .14, to: { strong: .08, weak: 0 } }],
    retrigger: 'ignore',
    cooldownMs: 1500,
  }),
  /** The turbo comes in: a short swell under the hands as it pulls away or bites into a drift. */
  'cat-turbo': pattern('cat-turbo', 17, { segments: [{ ms: 120, strong: .12, weak: .1, to: { strong: .3, weak: .22 } }, { ms: 260, strong: .3, weak: .22, to: { strong: .08, weak: 0 } }], retrigger: 'ignore', cooldownMs: 900 }),
  /** The belts working: soft snow, a steep pitch, or scrubbing round on the spot. */
  'cat-tracks': pattern('cat-tracks', 17, { segments: [{ ms: 45, strong: .16, weak: .1 }, { ms: 40 }, { ms: 55, strong: .2 }], retrigger: 'ignore', cooldownMs: 700 }),
  /**
   * Hard on the brake at pace: the machine's weight comes onto its nose, under the finger on the brake, and eases
   * as it settles. What the tail lamps and the dip of the tub show. Under every probe, rescue and guest alert.
   */
  'cat-brake': pattern('cat-brake', 29, {
    segments: [{ ms: 90, strong: .72, weak: .2, leftTrigger: .6 }, { ms: 170, strong: .5, weak: .1, leftTrigger: .4, to: { strong: .1, weak: 0, leftTrigger: 0 } }],
    retrigger: 'ignore',
    cooldownMs: 600,
  }),
  /** It met a wall or a tower: one heavy thud that rings off. Nobody aboard is hurt by it. */
  'cat-impact': pattern('cat-impact', 36, { segments: [{ ms: 70, strong: .8, weak: .4 }, { ms: 110, strong: .34, to: { strong: 0 } }], cooldownMs: 400 }),
  /** Held against the edge of its road, a closure or a wall: two flat knocks and a sag. */
  'cat-blocked': pattern('cat-blocked', 38, {
    segments: [{ ms: 80, strong: .5, weak: .3 }, { ms: 60 }, { ms: 80, strong: .5, weak: .3 }, { ms: 60 }, { ms: 120, strong: .3, to: { strong: 0 } }],
    retrigger: 'ignore',
    cooldownMs: 900,
  }),
  /** Back on the middle of its road, the patient still aboard: a light rising pair. */
  'cat-recovered': pattern('cat-recovered', 27, { segments: [{ ms: 50, weak: .24 }, { ms: 55 }, { ms: 90, weak: .42, strong: .14 }], cooldownMs: 500 }),
  /** Standing in the unloading bay: the machine settles on its belts. */
  'cat-parked': pattern('cat-parked', 30, { segments: [{ ms: 120, strong: .36, weak: .12, to: { strong: .08, weak: 0 } }], retrigger: 'ignore', cooldownMs: 1000 }),
  'camera-change': pattern('camera-change', 26, {
    segments: [{ ms: 42, weak: .24 }], retrigger: 'ignore', cooldownMs: 180,
  }),
  'lead-copy': pattern('lead-copy', 46, {
    segments: [{ ms: 46, weak: .22 }, { ms: 45 }, { ms: 46, weak: .34 }], retrigger: 'ignore', cooldownMs: 800,
  }),
  'lead-staged': pattern('lead-staged', 47, {
    segments: [{ ms: 94, weak: .28, strong: .12 }], retrigger: 'ignore', cooldownMs: 800,
  }),
  'lead-response': pattern('lead-response', 50, {
    segments: [{ ms: 64, strong: .24 }, { ms: 50 }, { ms: 84, weak: .26 }], retrigger: 'ignore', cooldownMs: 1000,
  }),
  // --- the ride ---------------------------------------------------------------
  'ride-push': pattern('ride-push', 18, { segments: [{ ms: 56, weak: .22, to: { weak: .05 } }], cooldownMs: 300 }),
  /**
   * A board's one-foot kick: not a pole plant's light tick but one low shove through the back foot, on the heavy motor.
   * Felt apart from the pole push without looking.
   */
  'ride-kick': pattern('ride-kick', 18, { segments: [{ ms: 34 }, { ms: 70, strong: .26, weak: .08, to: { strong: .04, weak: 0 } }], cooldownMs: 340 }),
  /** Folded into a tuck: the faintest settle on the light motor, once, as the drag comes off. Under every other cue. */
  'ride-tuck': pattern('ride-tuck', 12, { segments: [{ ms: 90, weak: .12, to: { weak: .02 } }], retrigger: 'ignore', cooldownMs: 1600 }),
  'ride-takeoff': pattern('ride-takeoff', 23, { segments: [{ ms: 52, weak: .38, to: { weak: .08 } }], cooldownMs: 180 }),
  'ride-land': pattern('ride-land', 29, { segments: [{ ms: 60, strong: .37, weak: .24 }, { ms: 46, weak: .12 }], cooldownMs: 180 }),
  'ride-hard-land': pattern('ride-hard-land', 35, { segments: [{ ms: 85, strong: .67, weak: .27 }, { ms: 68, strong: .22 }], cooldownMs: 220 }),
  /** Into a trick: a light flick on the small motor, felt and gone before the landing. */
  'ride-trick': pattern('ride-trick', 22, { segments: [{ ms: 34, weak: .3 }, { ms: 26 }, { ms: 30, weak: .2 }], cooldownMs: 240 }),
  /** A new edge bites: one light tick, under the finger on the side of the turn. */
  'carve-gentle': pattern('carve-gentle', 20, {
    segments: [{ ms: 45, weak: 0.22, leftTrigger: 0.3, rightTrigger: 0.3, to: { weak: 0.08, leftTrigger: 0.1, rightTrigger: 0.1 } }],
    retrigger: 'restart',
    cooldownMs: 90,
  }),
  /** The carve is laid right over: the heavy motor comes in behind the edge. */
  'carve-aggressive': pattern('carve-aggressive', 22, {
    segments: [
      { ms: 50, strong: 0.42, weak: 0.4, leftTrigger: 0.6, rightTrigger: 0.6 },
      { ms: 90, strong: 0.42, weak: 0.3, leftTrigger: 0.5, rightTrigger: 0.5, to: { strong: 0.12, weak: 0.1, leftTrigger: 0.15, rightTrigger: 0.15 } },
    ],
    retrigger: 'restart',
    cooldownMs: 440,
  }),
  'ride-rough': pattern('ride-rough', 19, {
    segments: [{ ms: 40, weak: .27 }, { ms: 45 }, { ms: 65, weak: .37, strong: .12 }],
    cooldownMs: 600, retrigger: 'ignore',
  }),
  /** A branch brushed past at speed. */
  'ride-brush': pattern('ride-brush', 25, {
    segments: [
      { ms: 30, weak: 0.5 },
      { ms: 25, weak: 0 },
      { ms: 40, weak: 0.3, to: { weak: 0.05 } },
    ],
    retrigger: 'restart',
    cooldownMs: 150,
  }),
  /** Into something solid, and still standing. */
  'ride-impact': pattern('ride-impact', 40, {
    segments: [
      { ms: 60, strong: 0.85, weak: 0.6 },
      { ms: 110, strong: 0.6, weak: 0.3, to: { strong: 0, weak: 0 } },
    ],
    retrigger: 'restart',
    cooldownMs: 120,
  }),
  /** Into something solid, and down: the hit, then the tumble. */
  'ride-tumble': pattern('ride-tumble', 60, {
    segments: [
      { ms: 130, strong: 1, weak: 0.9, leftTrigger: 0.6, rightTrigger: 0.6 },
      { ms: 90, strong: 0.25 },
      { ms: 90, strong: 0.7, weak: 0.4 },
      { ms: 80, strong: 0.15 },
      { ms: 90, strong: 0.5, weak: 0.25 },
      { ms: 260, strong: 0.35, to: { strong: 0 } },
    ],
    retrigger: 'restart',
    cooldownMs: 300,
  }),

  // Day Off: an urgent three-beat call, an answering double tap and a rising medical handoff.
  'day-incident': pattern('day-incident', 82, {
    segments: [{ ms: 125, strong: .95, weak: .7 }, { ms: 80 }, { ms: 94, strong: .75, weak: .55 }, { ms: 70 }, { ms: 155, strong: .62 }],
    duck: 0, interrupt: 'lower', cooldownMs: 1200,
  }),
  'day-responding': pattern('day-responding', 57, {
    segments: [{ ms: 54, weak: .4 }, { ms: 75 }, { ms: 102, weak: .54, strong: .2 }],
    duck: 0, interrupt: 'lower', cooldownMs: 1000,
  }),
  'day-handoff': pattern('day-handoff', 76, {
    segments: [{ ms: 55, weak: .24 }, { ms: 48 }, { ms: 78, weak: .45, strong: .28 }, { ms: 47 }, { ms: 130, weak: .57, strong: .45 }],
    duck: 0, interrupt: 'lower', cooldownMs: 1000,
  }),

  // --- the group --------------------------------------------------------------
  /** A guest is well off the marked line: two soft taps. */
  'guest-boundary-margin': pattern('guest-boundary-margin', 55, {
    segments: [
      { ms: 50, weak: 0.4 },
      { ms: 80, weak: 0 },
      { ms: 50, weak: 0.4 },
    ],
    duck: 0, interrupt: 'lower',
    retrigger: 'ignore',
    cooldownMs: 1500,
  }),
  /** A guest is outside the line's corridor: three escalating taps. */
  'guest-boundary-outside': pattern('guest-boundary-outside', 65, {
    segments: [
      { ms: 60, weak: 0.45, strong: 0.2 },
      { ms: 70, weak: 0 },
      { ms: 60, weak: 0.6, strong: 0.35 },
      { ms: 70, weak: 0 },
      { ms: 90, weak: 0.75, strong: 0.55 },
    ],
    duck: 0, interrupt: 'lower', cooldownMs: 2200,
    retrigger: 'ignore',
  }),
  /** Everyone is back by the line: one tap that lets go. */
  'guest-boundary-clear': pattern('guest-boundary-clear', 42, {
    segments: [{ ms: 90, weak: 0.3, to: { weak: 0 } }],
    retrigger: 'ignore',
    cooldownMs: 1500,
  }),
  /** Somebody is not with the group: two deliberate pulses, then a firm third. */
  'guest-separated': pattern('guest-separated', 80, {
    segments: [
      { ms: 150, strong: 0.8, weak: 0.3 },
      { ms: 100, strong: 0 },
      { ms: 150, strong: 0.8, weak: 0.3 },
      { ms: 100, strong: 0 },
      { ms: 320, strong: 0.95, weak: 0.6, to: { strong: 0.5, weak: 0.2 } },
    ],
    interrupt: 'lower',
    duck: 0,
    retrigger: 'restart',
    cooldownMs: 1000,
  }),
  /** A guest has gone down: two medium pulses, followed by a strong pulse. */
  'guest-fallen': pattern('guest-fallen', 70, {
    segments: [
      { ms: 85, strong: 0.46, weak: 0.32 },
      { ms: 65 },
      { ms: 85, strong: 0.46, weak: 0.32 },
      { ms: 65 },
      { ms: 120, strong: 0.8, weak: 0.4 },
    ],
    duck: 0, interrupt: 'lower',
    retrigger: 'restart',
    cooldownMs: 500,
  }),

  // --- Moxie -------------------------------------------------------------------
  /** Three quick light pulses distinguish her alert from a guest warning. */
  'moxie-alert': pattern('moxie-alert', 75, {
    segments: [
      { ms: 60, weak: 0.8 },
      { ms: 45 },
      { ms: 60, weak: 0.8 },
      { ms: 45 },
      { ms: 80, weak: 0.8, strong: 0.18 },
    ],
    duck: 0, interrupt: 'lower',
    retrigger: 'restart',
    cooldownMs: 800,
  }),
  /** She has found something: scent, or a thing on the surface. Nose up, a short double tap. */
  'moxie-find': pattern('moxie-find', 68, {
    segments: [
      { ms: 95, weak: 0.55, strong: .35 },
      { ms: 80 },
      { ms: 115, weak: 0.64, strong: .44 },
    ],
    duck: 0, interrupt: 'lower',
    retrigger: 'restart',
    cooldownMs: 600,
  }),

  // --- playing as Moxie --------------------------------------------------------
  // Her own body, felt at the riding level and ranked with the ride: under every alert, so none of it masks one.
  /** Bounding through deep snow: a soft double footfall, one for each bound. */
  'dog-bound': pattern('dog-bound', 18, {
    segments: [{ ms: 35, weak: 0.2 }, { ms: 40 }, { ms: 45, weak: 0.28, strong: 0.08 }],
    retrigger: 'ignore',
    cooldownMs: 380,
  }),
  /** She leaves the snow: a quick lift that lets go. */
  'dog-jump': pattern('dog-jump', 21, {
    segments: [{ ms: 55, weak: 0.5, strong: 0.12, to: { weak: 0.1, strong: 0 } }],
    retrigger: 'restart',
    cooldownMs: 150,
  }),
  /** Paws in loose snow, one beat of it. */
  'dog-dig': pattern('dog-dig', 23, {
    segments: [{ ms: 40, weak: 0.38 }, { ms: 35 }, { ms: 55, weak: 0.3, strong: 0.2 }],
    retrigger: 'restart',
    cooldownMs: 200,
  }),
  /** All four feet come down. */
  'dog-land': pattern('dog-land', 24, {
    segments: [
      { ms: 50, strong: 0.5, weak: 0.3 },
      { ms: 70, strong: 0.25, to: { strong: 0 } },
    ],
    retrigger: 'restart',
    cooldownMs: 150,
  }),
  /** Her own bark, on the player's press: one sharp tap. Her alert is `moxie-alert`, whoever is playing her. */
  'dog-bark': pattern('dog-bark', 26, {
    segments: [
      { ms: 45, strong: 0.55, weak: 0.5 },
      { ms: 60, weak: 0.25, to: { weak: 0 } },
    ],
    retrigger: 'restart',
    cooldownMs: 300,
  }),
  /** Scent, with her nose down: a slow light swell, fuller the stronger the scent. Nothing like the taps of a find. */
  'moxie-scent': pattern('moxie-scent', 30, {
    segments: [
      { ms: 120, weak: 0.12, to: { weak: 0.42 } },
      { ms: 140, weak: 0.42, to: { weak: 0 } },
    ],
    retrigger: 'ignore',
    cooldownMs: 1200,
  }),
  /** A press that was refused: a low, flat double knock on the heavy motor. */
  'control-denied': pattern('control-denied', 44, {
    segments: [{ ms: 45, strong: 0.4 }, { ms: 55 }, { ms: 45, strong: 0.4 }],
    retrigger: 'ignore',
    cooldownMs: 400,
  }),
  /** Changed places, to Moxie: light, quick and rising. */
  'switch-to-moxie': pattern('switch-to-moxie', 46, {
    segments: [{ ms: 50, weak: 0.35 }, { ms: 45 }, { ms: 70, weak: 0.6, strong: 0.12 }],
    retrigger: 'restart',
    cooldownMs: 250,
  }),
  /** Changed places, back to the Lead: heavier, and settling. */
  'switch-to-lead': pattern('switch-to-lead', 46, {
    segments: [
      { ms: 70, strong: 0.5, weak: 0.3 },
      { ms: 45 },
      { ms: 60, strong: 0.3, to: { strong: 0 } },
    ],
    retrigger: 'restart',
    cooldownMs: 250,
  }),

  // --- avalanche ---------------------------------------------------------------
  /** Escalating advance warning, reserved for an explicit simulation warning. */
  'avalanche-warning': pattern('avalanche-warning', 85, {
    segments: [
      { ms: 120, strong: .46 }, { ms: 95 },
      { ms: 150, strong: .67, weak: .25 }, { ms: 95 },
      { ms: 190, strong: .95, weak: .38 },
    ],
    duck: 0, interrupt: 'lower',
    retrigger: 'ignore',
    cooldownMs: 3000,
  }),
  'avalanche-active': pattern('avalanche-active', 90, {
    segments: [
      { ms: 210, strong: .83, weak: .48 }, { ms: 105 },
      { ms: 160, strong: .69, weak: .44 }, { ms: 95 },
      { ms: 130, strong: .56, weak: .28 },
    ],
    duck: 0, interrupt: 'lower', retrigger: 'ignore', cooldownMs: 1800,
  }),
  /** A slide has caught someone. Everything else stops for it. */
  'avalanche-impact': pattern('avalanche-impact', 100, {
    segments: [
      { ms: 145, strong: 1, weak: .95 },
      { ms: 100, strong: .7, weak: .4, to: { strong: .14, weak: .08 } },
    ],
    interrupt: 'lower-and-equal',
    duck: 0,
    retrigger: 'restart',
    cooldownMs: 1500,
  }),

  // --- lift and good news ----------------------------------------------------
  // --- the helicopter -------------------------------------------------------------
  // The aircraft is felt, not heard through the hands: a turbine winding up, the skids leaving and finding the snow,
  // the downwash on the snow at the door. All of it under every probe, rescue and guest alert.
  /** The rotor winding up on the pad: a low build that settles, once. */
  'heli-spool': pattern('heli-spool', 16, {
    segments: [{ ms: 420, strong: .06, weak: .1, to: { strong: .2, weak: .24 } }, { ms: 220, strong: .2, weak: .24, to: { strong: .08, weak: .1 } }],
    retrigger: 'ignore',
    cooldownMs: 3000,
  }),
  /** Light on the skids, then off the ground. */
  'heli-liftoff': pattern('heli-liftoff', 24, { segments: [{ ms: 90, strong: .3, weak: .22 }, { ms: 160, strong: .18, weak: .12, to: { strong: 0, weak: 0 } }], cooldownMs: 1500 }),
  /** The skids on the snow: one firm settle. */
  'heli-touchdown': pattern('heli-touchdown', 28, { segments: [{ ms: 70, strong: .46, weak: .26 }, { ms: 110, strong: .16, to: { strong: 0 } }], cooldownMs: 1500 }),
  /** A skid finding uneven snow on a bench. */
  'heli-skid': pattern('heli-skid', 22, { segments: [{ ms: 45, strong: .28 }, { ms: 40 }, { ms: 55, weak: .2 }], cooldownMs: 900 }),
  /** The rotor running down after shutdown. */
  'heli-shutdown': pattern('heli-shutdown', 14, { segments: [{ ms: 500, weak: .2, to: { weak: 0 } }], retrigger: 'ignore', cooldownMs: 3000 }),
  /** The pilot holds for weather: two soft pulses, not an alarm. */
  'heli-hold': pattern('heli-hold', 26, { segments: [{ ms: 70, weak: .3 }, { ms: 90 }, { ms: 70, weak: .3 }], cooldownMs: 4000 }),
  /** Downwash on the snow at the door: a short buffet. */
  /** Close above a lethal cliff's lip: three sharp, separate taps. A warning, ranked with the operational alerts. */
  'cliff-warning': pattern('cliff-warning', 78, {
    segments: [{ ms: 55, strong: .5, weak: .6 }, { ms: 70 }, { ms: 55, strong: .5, weak: .6 }, { ms: 70 }, { ms: 55, strong: .5, weak: .6 }],
    duck: 0, interrupt: 'lower', retrigger: 'ignore', cooldownMs: 2600,
  }),
  /** Every guest landed the same feature clean: a short rising pair. */
  'clean-line': pattern('clean-line', 30, { segments: [{ ms: 50, weak: .3 }, { ms: 50 }, { ms: 80, weak: .45, strong: .12 }], cooldownMs: 1500 }),
  /** The expedition is ended by a fall. One short, low pulse; nothing prolonged and nothing that dramatises it. */
  'expedition-ended': pattern('expedition-ended', 90, { segments: [{ ms: 120, strong: .35 }], retrigger: 'ignore', cooldownMs: 10000 }),
  'heli-downwash': pattern('heli-downwash', 15, { segments: [{ ms: 40, weak: .18 }, { ms: 30 }, { ms: 50, weak: .22 }, { ms: 30 }, { ms: 40, weak: .16 }], cooldownMs: 1600, retrigger: 'ignore' }),
  'lift-board': pattern('lift-board', 29, {
    segments: [{ ms: 90, weak: .42, strong: .18, to: { weak: .16, strong: 0 } }],
  }),
  'lift-grip': pattern('lift-grip', 29, {
    segments: [{ ms: 35, weak: .48 }, { ms: 25 }, { ms: 60, weak: .31, strong: .18 }],
  }),
  'lift-approach': pattern('lift-approach', 26, {
    segments: [{ ms: 65, weak: .22 }],
  }),
  'lift-unload': pattern('lift-unload', 29, {
    segments: [{ ms: 75, weak: .44, strong: .12 }],
  }),
  'bonus-unlocked': pattern('bonus-unlocked', 32, {
    segments: [{ ms: 65, weak: .25 }, { ms: 55 }, { ms: 95, weak: .55 }, { ms: 55 }, { ms: 145, weak: .62, strong: .3 }],
    interrupt: 'lower',
  }),
  /** Everyone is in at the regroup point: a gentle confirmation. */
  regroup: pattern('regroup', 27, {
    segments: [{ ms: 75, weak: .37 }],
    retrigger: 'ignore',
    cooldownMs: 1500,
  }),
  // --- the Echo Probe ----------------------------------------------------------
  // What a ping heard, one shape for each answer, under every alert. A refused ping is `control-denied`.
  /** No signal, a faint one, or one falling away: a single light tick that dies off. */
  'probe-weak': pattern('probe-weak', 30, {
    segments: [{ ms: 50, weak: 0.26, to: { weak: 0.06 } }],
    retrigger: 'restart',
    cooldownMs: 200,
  }),
  /** A signal that is there and no better than the last: one level beat, with a little weight behind it. */
  'probe-steady': pattern('probe-steady', 31, {
    segments: [{ ms: 85, weak: 0.36, strong: 0.14 }],
    retrigger: 'restart',
    cooldownMs: 200,
  }),
  /** Closer than the last ping: two beats, the second fuller and longer. */
  'probe-improving': pattern('probe-improving', 34, {
    segments: [{ ms: 55, weak: 0.3 }, { ms: 60 }, { ms: 110, weak: 0.62, strong: 0.24, to: { weak: 0.4, strong: 0.1 } }],
    retrigger: 'restart',
    cooldownMs: 200,
  }),
  /** A strike: the tip meets something solid, and the hum of it lets go slowly. */
  'probe-confirmed': pattern('probe-confirmed', 48, {
    segments: [
      { ms: 95, strong: 0.9, weak: 0.5 },
      { ms: 45 },
      { ms: 260, strong: 0.5, weak: 0.6, to: { strong: 0, weak: 0.1 } },
    ],
    duck: 0.6,
    retrigger: 'ignore',
    cooldownMs: 600,
  }),

  /** Someone is out of the snow, or in sight. */
  'rescue-found': pattern('rescue-found', 50, {
    segments: [
      { ms: 80, strong: 0.35, weak: 0.3 },
      { ms: 70, strong: 0 },
      { ms: 130, weak: 0.55, strong: 0.2, to: { weak: 0.15, strong: 0 } },
    ],
    duck: 0.6,
    retrigger: 'ignore',
    cooldownMs: 600,
  }),
  /** One step of stabilising done. */
  'rescue-step': pattern('rescue-step', 35, {
    segments: [{ ms: 60, weak: 0.3 }],
    retrigger: 'restart',
    cooldownMs: 200,
  }),
  /** Somebody is safe: stable, handed over, delivered, or back with the group. */
  'rescue-complete': pattern('rescue-complete', 50, {
    segments: [
      { ms: 85, weak: .5, strong: .18 }, { ms: 85 },
      { ms: 140, weak: .65, strong: .36 },
    ],
    duck: 0.6,
    retrigger: 'ignore',
    cooldownMs: 600,
  }),
  /** The day is done and everyone is counted. */
  completion: pattern('completion', 28, {
    segments: [
      { ms: 65, weak: .26 }, { ms: 55 }, { ms: 85, weak: .38 }, { ms: 60 },
      { ms: 125, weak: .5, strong: .18 },
    ],
    duck: 0.5,
    retrigger: 'ignore',
    cooldownMs: 5000,
  }),
};

/** Give an engine the whole table. */
export function installHapticPatterns(engine: HapticsEngine): void {
  for (const p of Object.values(HAPTIC_PATTERNS)) engine.definePattern(p);
}
