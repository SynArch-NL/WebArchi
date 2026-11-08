// The pixel comparison with Archi's images (compare/archi-images.spec.ts), with the settings of the
// GUI tests, against the web of the smoke stack:
//
//   pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:up && pnpm compare:archi'
//
// The report and the images of the differences go to test-results/archi-images.

import { defineConfig } from '@playwright/test';

import gui from './playwright.config.ts';

export default defineConfig({
  ...gui,
  testDir: './compare',
  outputDir: '../../test-results/archi-images-run',
  timeout: 120_000,
  reporter: [['list']],
});
