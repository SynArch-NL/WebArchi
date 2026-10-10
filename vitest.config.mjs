import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Half the processors: with one worker per processor, every worker imports the large modules at
    // the same time, the run took three times as long, and heavy tests hit their timeouts
    // (docs/testing.md).
    maxWorkers: '50%',
    projects: [
      'apps/*',
      'packages/*',
      {
        test: {
          name: 'scripts',
          include: ['scripts/**/*.test.mjs'],
          environment: 'node',
        },
      },
    ],
  },
});
