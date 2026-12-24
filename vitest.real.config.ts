import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/real/**/*.test.ts'],
    environment: 'node',
    setupFiles: ['tests/setup.ts'],
    testTimeout: 420000,
    hookTimeout: 120000,
    pool: 'threads',
    sequence: { concurrent: false },
  },
});
