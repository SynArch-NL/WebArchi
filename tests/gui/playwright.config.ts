// The GUI tests of the web app: Playwright on desktop Chromium against the web of the smoke stack
// (docs/testing.md). The smoke stack must run with the demo model; the tests may import models
// into it, as the smoke suite does.
//
//   pnpm stack:test:up && pnpm test:gui
//
// WEBARCHI_SMOKE_WEB_URL points them elsewhere; WEBARCHI_CHROMIUM names a Chromium to use instead
// of Playwright's own (`playwright install chromium`). The web serves TLS from the stack's own CA
// (ADR-0016): Chromium does not read Node's trust store, so it ignores HTTPS errors here, while
// the smoke suite verifies the chain against the exported root (decision 5.13 of the plan).

import { defineConfig, devices } from '@playwright/test';

const executablePath = process.env.WEBARCHI_CHROMIUM;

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
    viewport: { width: 1440, height: 900 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
    ...(executablePath === undefined ? {} : { launchOptions: { executablePath } }),
  },
});
