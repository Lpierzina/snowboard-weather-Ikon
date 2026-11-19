// Derives the opening screen's images from the poster in art/. The poster itself is never rewritten.
//
//   node scripts/title-art.mjs        needs ffmpeg with libwebp on the PATH (FFMPEG=/path/to/ffmpeg)
//
// Three files come out, all in src/assets/title/:
//   moxie-leads.webp           the whole poster, 1024 x 576, lettering included
//   moxie-leads-portrait.webp  the character side, 568 x 576, for an upright phone
//   moxie-leads-backdrop.webp  the poster's tones, 48 x 27 and blurred, for the area around it. The lettering is
//                              smoothed out of this one first, so it leaves no pale bar in the blur

import { spawnSync } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url));
const poster = resolve(here, '..', 'art', 'moxie-leads-through-the-storm.jpg');
const outDir = resolve(here, '..', 'src', 'assets', 'title');
const FFMPEG = process.env.FFMPEG ?? 'ffmpeg';

/**
 * The baked-in POWDERHOUNDS lettering ends at x = 443 and Moxie's nose starts near x = 486. A crop from x = 456
 * holds no part of a letter and all of the dog and the Lead. title.css and title-check.mjs use the same numbers.
 */
const PORTRAIT_CROP = { x: 456, y: 0, w: 568, h: 576 };

/** A box around both lines of lettering, a little larger than the letters. */
const LETTERING = { x: 24, y: 190, w: 436, h: 130 };

const webp = (quality) => ['-c:v', 'libwebp', '-quality', String(quality), '-compression_level', '6', '-preset', 'photo'];
const lossless = ['-c:v', 'libwebp', '-lossless', '1', '-compression_level', '6'];
const outputs = [
  { file: 'moxie-leads.webp', args: webp(82) },
  { file: 'moxie-leads-portrait.webp', args: ['-vf', `crop=${PORTRAIT_CROP.w}:${PORTRAIT_CROP.h}:${PORTRAIT_CROP.x}:${PORTRAIT_CROP.y}`, ...webp(82)] },
  { file: 'moxie-leads-backdrop.webp', args: ['-vf', `delogo=x=${LETTERING.x}:y=${LETTERING.y}:w=${LETTERING.w}:h=${LETTERING.h},scale=48:27:flags=area,gblur=sigma=2.2`, ...lossless] },
];

mkdirSync(outDir, { recursive: true });
for (const { file, args } of outputs) {
  const out = resolve(outDir, file);
  const run = spawnSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-y', '-i', poster, ...args, out], { stdio: 'inherit' });
  if (run.error || run.status !== 0) {
    console.error(`ffmpeg could not write ${file}${run.error ? `: ${run.error.message}` : ''}`);
    process.exit(1);
  }
  console.log(`${file}  ${(statSync(out).size / 1024).toFixed(1)} kB`);
}
