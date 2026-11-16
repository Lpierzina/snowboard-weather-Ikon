import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, test } from 'vitest';

const root = join(import.meta.dirname, '..', 'src');

function filesUnder(dir: string): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) out.push(...filesUnder(path));
    else if (/\.ts$/.test(name)) out.push(path);
  }
  return out;
}

const simFiles = filesUnder(join(root, 'sim'));
const viewFiles = filesUnder(root).filter((f) => !f.startsWith(join(root, 'sim')));

describe('simulation boundary', () => {
  test('the rules import nothing but each other', () => {
    expect(simFiles.length).toBeGreaterThan(10);
    for (const file of simFiles) {
      const source = readFileSync(file, 'utf8');
      for (const match of source.matchAll(/from\s+'([^']+)'/g)) {
        expect(match[1], `${file} imports ${match[1]}`).toMatch(/^\.\/[a-z-]+$/);
      }
      expect(source, file).not.toMatch(/\bimport\s*\(/);
    }
  });

  test('the rules never touch the browser, Phaser, wall clocks or unseeded randomness', () => {
    const banned = [/\bPhaser\b/, /\bwindow\.\w/, /\bdocument\.\w/, /\bnavigator\.\w/, /\blocalStorage\b/, /\brequestAnimationFrame\b/, /\bsetTimeout\b/, /\bsetInterval\b/, /\bperformance\.now\b/, /\bDate\.now\b/, /\bnew Date\b/, /Math\.random/, /\bHTMLElement\b/, /\bfetch\(/];
    for (const file of simFiles) {
      const code = readFileSync(file, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
      for (const pattern of banned) expect(code, `${file} uses ${pattern}`).not.toMatch(pattern);
    }
  });

  test('the views never read the hidden truth', () => {
    for (const file of viewFiles) {
      const source = readFileSync(file, 'utf8');
      expect(source, file).not.toMatch(/debugReveal/);
      expect(source, file).not.toMatch(/#hidden/);
    }
  });
});
