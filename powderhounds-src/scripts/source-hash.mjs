import { createHash } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';

const INPUTS = ['src', 'index.html', 'vite.config.ts', 'package-lock.json'];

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
    const text = (await readFile(file, 'utf8')).replace(/\r\n/g, '\n');
    hash.update(relative(root, file).split(sep).join('/'));
    hash.update('\0');
    hash.update(text);
    hash.update('\0');
  }
  return hash.digest('hex');
}
