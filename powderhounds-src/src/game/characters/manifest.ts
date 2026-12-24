/** Editable art sources, gameplay clip ranges, and the frame contract for the Phaser atlas. */
export const CHARACTER_ATLAS = {
  key: 'powderhounds-characters',
  columns: 4,
  logicalWidth: 80,
  logicalHeight: 100,
  anchorX: 40,
  anchorY: 69,
  resolution: 2,
  directions: 32,
  // The field camera keeps its existing scale. The full-resort view uses compact role markers.
  mapIconsBelow: 0.275,
  mapIconsAbove: 0.305,
} as const;

/** Frame indices are inclusive and per clip; directions run clockwise from east. */
export const RIDER_CLIPS = {
  stand: [0, 15, 8],
  walk: [0, 15, 12],
  ready: [0, 15, 10],
  ride: [0, 15, 14],
  // Momentum and air. A push plays once through from the ride's own countdown, so it has no rate of its own.
  tuck: [0, 15, 10],
  push: [0, 15, 0],
  kick: [0, 15, 0],
  air: [0, 15, 8],
  turn: [0, 15, 16],
  carve: [0, 15, 16],
  brake: [0, 15, 16],
  stop: [0, 15, 12],
  regroup: [0, 15, 8],
  assist: [0, 15, 8],
  probe: [0, 15, 12],
  shovel: [0, 15, 14],
  fall: [0, 15, 0],
  recover: [0, 15, 0],
  radio: [0, 15, 8],
  sled: [0, 15, 12],
  inspect: [0, 15, 8],
  seated: [0, 0, 0],
  aboard: [0, 0, 0],
  doze: [0, 0, 0],
  drive: [0, 0, 0],
  saw: [0, 15, 8],
  duck: [0, 15, 12],
  crouch: [0, 15, 6],
} as const;

export const DOG_CLIPS = {
  stand: [0, 15, 6],
  sit: [0, 15, 6],
  walk: [0, 15, 12],
  trot: [0, 15, 14],
  run: [0, 15, 16],
  bound: [0, 15, 16],
  scan: [0, 15, 8],
  search: [0, 15, 12],
  investigate: [0, 15, 9],
  alert: [0, 15, 12],
  dig: [0, 15, 14],
  return: [0, 15, 14],
  rest: [0, 15, 6],
  stalk: [0, 15, 8],
  crouch: [0, 15, 9],
  wind: [0, 15, 7],
  listen: [0, 15, 3],
  'dig-both': [0, 15, 10],
  'dig-side': [0, 15, 15],
  'dig-nose': [0, 15, 7],
  shake: [0, 15, 11],
} as const;

const human = { source: 'src/game/characters/rider-art.ts', lod: ['rig', 'map-icon'], equipmentArt: 'src/game/art/atlas.ts' } as const;
export const CHARACTERS = {
  lead: { ...human, id: 'lead', role: 'patrol-lead', appearance: 'red-rescue', equipment: ['foot', 'ski', 'board', 'snowmobile', 'snowcat'], clips: ['stand', 'walk', 'ready', 'ride', 'tuck', 'push', 'kick', 'air', 'turn', 'carve', 'brake', 'stop', 'regroup', 'assist', 'probe', 'shovel', 'fall', 'recover', 'sled', 'inspect', 'drive', 'duck', 'crouch'] },
  moxie: { id: 'moxie', role: 'rescue-dog', appearance: 'sable-orange-harness', equipment: ['harness'], source: 'src/game/characters/dog-art.ts', clips: DOG_CLIPS, lod: ['rig', 'map-icon'] },
  tomas: { ...human, id: 'tomas', role: 'patrol-support', appearance: 'blue-technical-patrol', equipment: ['foot', 'snowmobile', 'rescue-sled'], clips: ['stand', 'walk', 'radio', 'inspect', 'assist', 'sled', 'drive', 'saw', 'duck', 'crouch'] },
  ines: { ...human, id: 'ines', role: 'snowcat-operator', appearance: 'amber-operations', equipment: ['foot', 'snowcat'], clips: ['seated', 'drive'] },
  // Runtime IDs, equipment and the outfit index come from the scenario or lift-line state.
  guest: { ...human, id: 'guest', role: 'guest-rider', appearance: 'outfit-0..9', equipment: ['foot', 'ski', 'board'], clips: ['stand', 'walk', 'ready', 'ride', 'turn', 'carve', 'brake', 'regroup', 'seated', 'duck', 'crouch'] },
} as const;

export const GUEST_COLORS = ['#8057bd', '#2d9863', '#d06591', '#d39c20', '#db6329', '#4ca8c6', '#d1dce3', '#167e7d', '#a6b936', '#98604a'] as const;
export const characterColor = (look: 'lead' | 'moxie' | 'tomas' | 'ines' | number): string =>
  typeof look === 'number' ? (GUEST_COLORS[look] ?? GUEST_COLORS[0]) : { lead: '#da453e', moxie: '#ee782a', tomas: '#367bbf', ines: '#f0a52e' }[look];
