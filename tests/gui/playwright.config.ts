// The GUI tests of the web app: Playwright on Chromium against the web of the smoke stack
// (docs/testing.md). The classic shell's flows run on a desktop; the touch shell's flows
// (`touch-shell*.spec.ts`, ADR-0020) run on a phone, a tablet, and a PC with touch, each a
// project of its own. The smoke stack must run with the demo model; the tests may import models
// into it, as the smoke suite does.
//
//   pnpm stack:session bash -c 'trap "pnpm stack:test:down" EXIT; pnpm stack:test:up && pnpm test:gui'
//
// WEBARCHI_SMOKE_WEB_URL points them elsewhere; WEBARCHI_CHROMIUM names a Chromium to use instead
// of Playwright's own (`playwright install chromium`). The web serves TLS from the stack's own CA
// (ADR-0016): Chromium does not read Node's trust store, so it ignores HTTPS errors here, while
// the smoke suite verifies the chain against the exported root (decision 5.13 of the plan). Every
// route of the app-api needs a session: the global setup signs in as the smoke stack's admin and
// keeps the cookie as the storage state that every context loads (auth.ts).

import { defineConfig, devices } from '@playwright/test';

import { ADMIN_STORAGE_STATE } from './auth.ts';

const executablePath = process.env.WEBARCHI_CHROMIUM;
/** The touch shell's specs, which the touch projects run and the desktop leaves out. */
const TOUCH_SHELL = /touch-shell[^/]*\.spec\.ts$/;

export default defineConfig({
  testDir: './specs',
  outputDir: '../../test-results/gui',
  globalSetup: './global-setup.ts',
  fullyParallel: false,
  workers: 1,
  // No retries: a flaky test is a failure to fix, not to hide.
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [['list'], ['html', { outputFolder: '../../test-results/gui-report', open: 'never' }]],
  use: {
    ...devices['Desktop Chrome'],
    baseURL: process.env.WEBARCHI_SMOKE_WEB_URL ?? 'https://localhost:5274',
    ignoreHTTPSErrors: true,
    // The admin's session cookie, which the global setup obtains (auth.ts); the `request` fixture
    // loads it too.
    storageState: ADMIN_STORAGE_STATE,
    viewport: { width: 1440, height: 900 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    ...(executablePath === undefined ? {} : { launchOptions: { executablePath } }),
  },
  projects: [
    { name: 'desktop', testIgnore: TOUCH_SHELL },
    { name: 'touch-phone', testMatch: TOUCH_SHELL, use: { ...devices['Pixel 7'] } },
    { name: 'touch-tablet', testMatch: TOUCH_SHELL, use: { ...devices['Galaxy Tab S4'] } },
    {
      name: 'touch-pc',
      testMatch: TOUCH_SHELL,
      use: { ...devices['Desktop Chrome'], viewport: { width: 1440, height: 900 }, hasTouch: true },
    },
  ],
});
