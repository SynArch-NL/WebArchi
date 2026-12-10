import { defineConfig, mergeConfig } from 'vitest/config';

import viteConfig from './vite.config.ts';

export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      // The longest wait for the screen (`test/setup.ts`).
      setupFiles: ['./test/setup.ts'],
      // Well above that wait of 20 s, with room for the work of a test before it, so that a wait
      // that fails names its assertion rather than "Test timed out", and a single limit for every
      // file instead of one per describe (#462). A test that would hang still ends.
      testTimeout: 60_000,
      hookTimeout: 60_000,
    },
  }),
);
