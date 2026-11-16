import { defineConfig } from 'vitest/config';

// PowderHounds is served from /powderhounds/ inside Powder Chase. The build
// writes straight into the sibling folder that the static site serves.
export default defineConfig({
  base: '/powderhounds/',
  build: {
    outDir: '../powderhounds',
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
