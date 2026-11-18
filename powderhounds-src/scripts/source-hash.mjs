import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';

const INPUTS = ['src', 'index.html', 'vite.config.ts', 'package-lock.json'];
const BINARY = /\.(webp|png|jpe?g|gif|avif|woff2?)$/i;

async function walk(path) {
  const entries = await readdir(path, { withFileTypes: true }).catch(() => null);
  if (!entries) return [path];
  const nested = await Promise.all(entries.map((entry) => walk(join(path, entry.name))));
  return nested.flat();
}

/**
 * Fingerprint of everything the committed /powderhounds/ build is made from.
 * The build records it; the Powder Chase test suite recomputes it to catch a
 * source change that was committed without rebuilding.
 */
export async function sourceHash(root) {
  const files = (await Promise.all(INPUTS.map((input) => walk(join(root, input))))).flat().sort();
  const hash = createHash('sha256');
  for (const file of files) {
    hash.update(relative(root, file).split(sep).join('/'));
    hash.update('\0');
    // Photos are hashed byte for byte. Text is hashed with its line endings normalised, so a checkout on Windows agrees.
    if (BINARY.test(file)) hash.update(await readFile(file));
    else hash.update((await readFile(file, 'utf8')).replace(/\r\n/g, '\n'));
    hash.update('\0');
  }
  return hash.digest('hex');
}
