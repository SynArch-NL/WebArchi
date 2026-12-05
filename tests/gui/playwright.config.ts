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
//
// The specs run in parallel (#232), the files spread over WEBARCHI_GUI_WORKERS workers (4), and
// the tests of one file in order in one worker. Every flow edits a copy of its own, so the flows do
// not meet. The specs that time what the screen shows run after the rest, one at a time, in the
// projects that end in `-alone` (`ALONE`), as beside the others' writes their reads and events come
// late:
// - those that hold the reads of a view to time the screen, and the tests of other files that time
//   a read so, tagged `@alone`;
// - the live updates, which show another user's changes within 2 s;
// - the touch shell's view picker past one answer of the search (#183), on the phone alone, whose
//   import of 5,002 views and their reads would load the stack under the others' flows.
// The specs that write users, passwords, and grants run in parallel: the app-api lets those writes
// wait for each other (#234).
// `pnpm test:gui` runs the two parts in turn (`run-suite.mjs`), the second also when the first
// failed; each part keeps its own results and report (WEBARCHI_GUI_PART).

import { defineConfig, devices } from '@playwright/test';

import { ADMIN_STORAGE_STATE } from './auth.ts';

const executablePath = process.env.WEBARCHI_CHROMIUM;
/** The touch shell's specs, which the touch projects run and the desktop leaves out. */
const TOUCH_SHELL = /touch-shell[^/\\]*\.spec\.ts$/;
/** The classic shell's specs that run alone, after the parallel ones; a path of any system. */
const ALONE = /[\\/](quick-edits|redraw|live-updates)\.spec\.ts$/;
/** The touch shell's spec that runs alone, on the phone, after the parallel ones. */
const TOUCH_ALONE = /[\\/]touch-shell-many-views\.spec\.ts$/;
/** The devices of the touch shell's projects. */
const TOUCH_DEVICES = {
  'touch-phone': devices['Pixel 7'],
  'touch-tablet': devices['Galaxy Tab S4'],
  'touch-pc': {
    ...devices['Desktop Chrome'],
    viewport: { width: 1440, height: 900 },
    hasTouch: true,
  },
} as const;
/**
 * How many workers run the parallel specs, as Playwright takes them: a number, or a share of the
 * processors such as `50%`. The smoke stack is shared by all of them.
 */
function workersOf(value: string | undefined): number | string {
  if (value === undefined || value === '') {
    return 4;
  }
  if (/^[1-9]\d*$/.test(value)) {
    return Number(value);
  }
  if (/^[1-9]\d?%$|^100%$/.test(value)) {
    return value;
  }
  throw new Error(`WEBARCHI_GUI_WORKERS is a number or a percentage, not "${value}"`);
}
/** The part of the suite that `run-suite.mjs` runs, whose results and report are its own. */
const PART = process.env.WEBARCHI_GUI_PART === 'alone' ? '-alone' : '';

export default defineConfig({
  testDir: './specs',
  outputDir: `../../test-results/gui${PART}`,
  globalSetup: './global-setup.ts',
  fullyParallel: false,
  workers: workersOf(process.env.WEBARCHI_GUI_WORKERS),
  // No retries: a flaky test is a failure to fix, not to hide.
  retries: 0,
  // A test beside three other workers takes about twice as long as alone, as they share the smoke
  // stack: its longest flows took up to 56 s in parallel (#232). The limit catches a hang.
  timeout: 90_000,
  // Every assertion's wait, reads included. Beside the other workers a chain of writes queues behind
  // their validations, and in CI three edits of a property showed "Saving…" for more than 10 s
  // (#232). It is no budget: the measurements of docs/testing.md hold those.
  expect: { timeout: 20_000 },
  reporter: [
    ['list'],
    ['html', { outputFolder: `../../test-results/gui-report${PART}`, open: 'never' }],
  ],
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
    // In parallel.
    { name: 'desktop', testIgnore: [TOUCH_SHELL, ALONE], grepInvert: /@alone/ },
    ...Object.entries(TOUCH_DEVICES).map(([name, device]) => ({
      name,
      testMatch: TOUCH_SHELL,
      testIgnore: TOUCH_ALONE,
      use: device,
    })),
    // Alone: the second part of the suite, which `run-suite.mjs` runs with one worker.
    { name: 'desktop-alone', testMatch: ALONE, workers: 1 },
    // The tests tagged `@alone` in the classic shell's other files.
    {
      name: 'desktop-alone-tests',
      testIgnore: [TOUCH_SHELL, ALONE],
      grep: /@alone/,
      workers: 1,
    },
    {
      name: 'touch-phone-alone',
      testMatch: TOUCH_ALONE,
      use: TOUCH_DEVICES['touch-phone'],
      workers: 1,
    },
  ],
});
