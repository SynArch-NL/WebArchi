// The measurements with the settings of the GUI tests, against the web of the smoke stack: opening
// a view of 500 objects (measure/view-open.spec.ts, `pnpm measure:view`) and a drag in a view
// (measure/drag.spec.ts, `pnpm measure:drag`). Each command names its own file, so that neither
// runs the other's scenarios:
//
//   pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:up && pnpm measure:view'
//
// The results go to test-results/measurements/.

import { defineConfig } from '@playwright/test';

import gui from './playwright.config.ts';

export default defineConfig({
  ...gui,
  testDir: './measure',
  outputDir: '../../test-results/measure-run',
  // One test at a time, as before the GUI suite ran in parallel (#232): its workers would disturb
  // what these runs measure, and their flows run alone.
  workers: 1,
  timeout: 300_000,
  reporter: [['list']],
});
