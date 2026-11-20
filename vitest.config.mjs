import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Half the processors, set on the command line of `pnpm test` (`--maxWorkers=50%`): with one
    // worker per processor, every worker imports the large modules at the same time, the run took
    // three times as long, and heavy tests hit their timeouts (docs/testing.md). A `maxWorkers` here
    // reaches only the inline project below, not the projects of apps/* and packages/*, and since
    // vitest 5.1 their different count stops the run.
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
