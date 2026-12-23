// How big the helicopter is: one number the rules and every picture of it share. The aircraft is built in its own
// units (game/chase/aircraft.ts) and drawn `size` times that on the map; the places the rules put people round it
// (the door, the seats, the basket on the left skid, the way in over it) are in those same units, times `size`.

export const CRAFT = {
  /** World units to one of the aircraft's own. */
  size: 1.2,
} as const;
