import { writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import type { Plugin } from 'vite';
import { defineConfig } from 'vitest/config';
import { sourceHash } from './scripts/source-hash.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const outDir = fileURLToPath(new URL('../powderhounds', import.meta.url));

function recordSourceHash(): Plugin {
  return {
    name: 'powderhounds-source-hash',
    apply: 'build',
    async closeBundle() {
      const info = { sourceHash: await sourceHash(root) };
      await writeFile(`${outDir}/build-info.json`, `${JSON.stringify(info, null, 2)}\n`);
    },
  };
}

// PowderHounds is served from /powderhounds/ inside Powder Chase. The build
// writes straight into the sibling folder that the static site serves.
export default defineConfig({
  base: '/powderhounds/',
  plugins: [recordSourceHash()],
  build: {
    outDir,
    emptyOutDir: true,
    target: 'es2022',
    chunkSizeWarningLimit: 2000,
  },
  server: { port: 5173, strictPort: false },
  test: {
    include: ['tests/**/*.spec.ts'],
    environment: 'node',
  },
});
