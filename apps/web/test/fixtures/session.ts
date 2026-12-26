// The session of the smoke stack's first admin, as `GET /api/session` and the login answer it
// (ADR-0016), typed by @webarchi/app-api-client, so that a contract change the fixture no longer
// fits fails the typecheck. The user is the one the other fixtures name as the actor of their
// operations. Written by hand after the recording of 2026-10-31; the recorder records it too.

import type { SessionResponse } from '@webarchi/app-api-client';

/** The password the fixture server takes for the admin; any other is refused. */
export const ADMIN_PASSWORD = 'the admin password';
/** The one-time code the fixture server takes for the admin (ADR-0017). */
export const ADMIN_CODE = '24681012';

export const session: SessionResponse = {
  user: {
    id: '9c65d982-8ba8-450d-8c16-d90582294fd8',
    iri: 'https://synarch.nl/id/user/9c65d982-8ba8-450d-8c16-d90582294fd8',
    email: 'admin@webarchi-smoke.test',
    emailVerified: true,
    hasPassword: true,
    currentPasswordRequired: true,
    displayName: 'Administrator',
    level: 'admin',
    mustChangePassword: false,
    signedInWith: 'password',
    localLogin: true,
  },
  expiresAt: '2026-11-07T08:29:21.273Z',
};
