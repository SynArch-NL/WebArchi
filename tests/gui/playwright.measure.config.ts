// The measurement of opening a view of 500 objects (measure/view-open.spec.ts), with the settings
// of the GUI tests, against the web of the smoke stack:
//
//   pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:up && pnpm measure:view'
//
// The result goes to test-results/measurements/view-open.json.

import { defineConfig } from '@playwright/test';

import gui from './playwright.config.ts';

export default defineConfig({
  ...gui,
  testDir: './measure',
  outputDir: '../../test-results/measure-run',
  timeout: 300_000,
  reporter: [['list']],
});
