// Performance budgets (docs/testing.md): run alone, one file at a time, so that other tests do not
// compete for the processor and memory while the time is measured.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['apps/*/test/**/*.performance.ts', 'packages/*/test/**/*.performance.ts'],
    environment: 'node',
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
