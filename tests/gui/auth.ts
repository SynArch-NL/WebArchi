// The GUI tests' session (ADR-0016, iteration 20 workset 4b): the global setup signs in to the web
// of the smoke stack as its first admin with the cookie form and keeps the cookie as a Playwright
// storage state, which every browser context and the `request` fixture load. A test's own mutation
// through `request` sends the web's origin, as the browser does, because the app-api refuses a
// cookie mutation from any other origin. The admin's fixed, documented credentials are those of
// scripts/lib/app-api-secrets.mjs, kept equal by its unit test.

import { fileURLToPath } from 'node:url';

export const WEB_URL = process.env.WEBARCHI_SMOKE_WEB_URL ?? 'https://localhost:5274';
export const WEB_ORIGIN = new URL(WEB_URL).origin;

/** The smoke stack's first admin (`SMOKE_ADMIN_EMAIL`, `SMOKE_ADMIN_PASSWORD`), verified by configuration. */
export const SMOKE_ADMIN = {
  email: 'admin@webarchi-smoke.test',
  password: 'webarchi-smoke-admin-not-secret',
};

/** The storage state with the admin's session cookie, written by the global setup. */
export const ADMIN_STORAGE_STATE = fileURLToPath(
  new URL('../../test-results/gui-auth/admin.json', import.meta.url),
);

/**
 * The classic shell remembered by the browser, for the classic shell's flows: a browser that
 * remembers no shell starts in Modern UI, the touch shell (touch-shell-plan §2.8). The touch
 * shell's flows remember the touch shell themselves.
 */
export const CLASSIC_SHELL = {
  origin: WEB_ORIGIN,
  localStorage: [{ name: 'webarchi.shell', value: 'classic' }],
};

/** A browser without a session that remembers the classic shell. */
export const SIGNED_OUT = { cookies: [], origins: [CLASSIC_SHELL] };

/** The headers of a mutation through the `request` fixture: the web's origin, as a browser sends it. */
export const MUTATION_HEADERS = { origin: WEB_ORIGIN };
