// Every browser check can start against either map view while retaining the real in-game switch.
//
//   POWDERHOUNDS_MAP=dimensional npm run e2e     the whole check on the Dimensional Map
//   POWDERHOUNDS_MAP=classic npm run e2e         the whole check on the Classic Top-Down Map
//
// Unset, a page opens on whichever map the game picks for the machine: the Dimensional Map where there
// is graphics hardware, the classic map where WebGL is being run on the processor, as it is in CI.

export function withMap(url) {
  const mode = process.env.POWDERHOUNDS_MAP;
  if (mode !== 'classic' && mode !== 'dimensional') return url;
  const at = new URL(url);
  at.searchParams.set('map-start', mode);
  return at.toString();
}
