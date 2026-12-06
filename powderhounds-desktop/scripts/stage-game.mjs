import { cp, mkdir, readFile, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sourceHash } from '../../powderhounds-src/scripts/source-hash.mjs';

const webSource = fileURLToPath(new URL('../../powderhounds-src/', import.meta.url));
const webBuild = fileURLToPath(new URL('../../powderhounds/', import.meta.url));
const desktopBuild = fileURLToPath(new URL('../dist/', import.meta.url));

// Keep Vite's /powderhounds/ URLs intact without copying the rest of the site.
// Fail on stale assets rather than packaging a different game from this revision.
const info = JSON.parse(await readFile(join(webBuild, 'build-info.json'), 'utf8'));
if (info.sourceHash !== await sourceHash(webSource)) {
  throw new Error('PowderHounds is out of date. Run npm run powderhounds:build at the repository root.');
}

const assets = new Set(await readdir(join(webBuild, 'assets')));
const html = await readFile(join(webBuild, 'index.html'), 'utf8');
const referenced = [...html.matchAll(/(?:src|srcset|href)="\/powderhounds\/assets\/([^"\s]+)[^"]*"/g)].map(([, file]) => file);
if (!referenced.some((file) => file.endsWith('.js')) || !referenced.some((file) => file.endsWith('.css'))
    || referenced.some((file) => !assets.has(file))) {
  throw new Error('The PowderHounds HTML is missing a bundled script, stylesheet, or title asset.');
}

await rm(desktopBuild, { recursive: true, force: true });
const destination = join(desktopBuild, 'powderhounds');
await mkdir(destination, { recursive: true });
await cp(join(webBuild, 'index.html'), join(destination, 'index.html'));
await cp(join(webBuild, 'assets'), join(destination, 'assets'), { recursive: true });
console.log(`Staged PowderHounds with ${assets.size} local assets.`);
