// Every browser check can be run against either map view.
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
  if (at.searchParams.has('map')) {
    at.searchParams.set('map', mode);
    return at.toString();
  }
  // Added as text, so the rest of the address reaches the page exactly as the check wrote it.
  const [rest, hash] = url.split('#');
  return `${rest}${rest.includes('?') ? '&' : '?'}map=${mode}${hash === undefined ? '' : `#${hash}`}`;
}
