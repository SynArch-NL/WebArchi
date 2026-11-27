// The touch shell's flows in WebKit (touch-shell-plan §2.13, T11), as phones and tablets often run
// Safari: the touch projects of a phone and a tablet, as WebKit's devices, against the web of the
// smoke stack, as the GUI suite runs them (`playwright.config.ts`). The projects keep the names of
// the GUI suite's, which the flows read for what a phone or a tablet shows. The run is a step of
// its own, beside the GUI suite: WebKit needs libraries of its own on the host
// (`playwright install --with-deps webkit`, docs/testing.md). The flows' gestures
// (`touch.ts`) use Chromium's touch input, so in WebKit only the flows of plain taps run as they
// are, until the gestures have a way in WebKit (#206).
//
//   pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:up && pnpm test:gui:webkit'

import { defineConfig, devices } from '@playwright/test';

import suite from './playwright.config.ts';

/** The touch shell's specs, as the GUI suite's touch projects run them. */
const TOUCH_SHELL = /touch-shell[^/]*\.spec\.ts$/;

export default defineConfig({
  ...suite,
  outputDir: '../../test-results/gui-webkit',
  // One test at a time, as before the GUI suite ran in parallel (#232): its workers would disturb
  // what these runs measure, and their flows run alone.
  workers: 1,
  reporter: [
    ['list'],
    ['html', { outputFolder: '../../test-results/gui-webkit-report', open: 'never' }],
  ],
  // A Chromium named for the GUI suite (`WEBARCHI_CHROMIUM`) is not WebKit's.
  use: { ...suite.use, launchOptions: {} },
  projects: [
    { name: 'touch-phone', testMatch: TOUCH_SHELL, use: { ...devices['iPhone 14'] } },
    { name: 'touch-tablet', testMatch: TOUCH_SHELL, use: { ...devices['iPad (gen 7)'] } },
  ],
});
