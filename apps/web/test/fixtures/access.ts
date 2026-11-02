// The grants on the demo model and the directory of users, as `GET /api/models/{modelId}/access`
// and `GET /api/users` answer them (ADR-0016), typed by @webarchi/app-api-client. Written by hand
// in the shape of the app-api's answers: the admin of the session fixture owns the model, a user
// reads it, and a third user holds no grant yet.

import type { AccessList, Directory } from '@webarchi/app-api-client';

import { session } from './session.ts';

const USER = 'https://synarch.nl/id/user/';
export const MILA_ID = '2f1c9d4e-5b6a-4c7d-8e9f-0a1b2c3d4e5f';
export const NOOR_ID = '6a7b8c9d-0e1f-4a2b-9c3d-4e5f6a7b8c9d';

export const grants: AccessList = {
  items: [
    {
      user: {
        id: session.user.id,
        iri: session.user.iri,
        email: 'admin@webarchi-smoke.test',
        displayName: 'Administrator',
      },
      role: 'owner',
      grantedBy: 'https://synarch.nl/id/actor/system',
      grantedAt: '2026-10-31T08:28:00.000Z',
    },
    {
      user: {
        id: MILA_ID,
        iri: `${USER}${MILA_ID}`,
        email: 'mila@example.org',
        displayName: 'Mila Jansen',
      },
      role: 'reader',
      grantedBy: session.user.iri,
      grantedAt: '2026-10-31T08:40:00.000Z',
    },
  ],
};

export const directory: Directory = {
  items: [
    {
      id: session.user.id,
      iri: session.user.iri,
      email: 'admin@webarchi-smoke.test',
      displayName: 'Administrator',
    },
    {
      id: MILA_ID,
      iri: `${USER}${MILA_ID}`,
      email: 'mila@example.org',
      displayName: 'Mila Jansen',
    },
    {
      id: NOOR_ID,
      iri: `${USER}${NOOR_ID}`,
      email: 'noor@example.org',
      displayName: 'Noor de Vries',
    },
  ],
};
