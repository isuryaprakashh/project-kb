import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Each test file boots its own in-process Postgres (PGlite); give it time.
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
