// The users as an admin reads them (`GET /api/users` with the level, the state, the creation, and
// the tombstones on request) and one user with the models it owns (`GET /api/users/{userId}`), as
// the app-api answers them (ADR-0016), typed by @webarchi/app-api-client. Written by hand in the
// shape of the app-api's answers: the admin of the session fixture, the two users of the access
// fixture, and a deleted account.

import type { Directory, UserRecord } from '@webarchi/app-api-client';

import { MILA_ID, NOOR_ID } from './access.ts';
import { session } from './session.ts';

const USER = 'https://synarch.nl/id/user/';
export const OLD_ID = '0b1c2d3e-4f5a-4b6c-8d7e-9f0a1b2c3d4e';

export const users: Directory = {
  items: [
    {
      id: session.user.id,
      iri: session.user.iri,
      username: 'admin',
      displayName: 'Administrator',
      level: 'admin',
      enabled: true,
      createdAt: '2026-10-30T08:00:00.000Z',
    },
    {
      id: MILA_ID,
      iri: `${USER}${MILA_ID}`,
      username: 'mila',
      displayName: 'Mila Jansen',
      email: 'mila@example.test',
      level: 'user',
      enabled: true,
      createdAt: '2026-10-31T08:30:00.000Z',
    },
    {
      id: NOOR_ID,
      iri: `${USER}${NOOR_ID}`,
      username: 'noor',
      displayName: 'Noor de Vries',
      level: 'model-admin',
      enabled: false,
      createdAt: '2026-10-31T08:35:00.000Z',
    },
    {
      id: OLD_ID,
      iri: `${USER}${OLD_ID}`,
      username: 'old',
      displayName: 'Old Account',
      level: 'user',
      enabled: false,
      createdAt: '2026-10-29T08:00:00.000Z',
      deletedAt: '2026-10-31T09:00:00.000Z',
    },
  ],
};

/** Mila with the model she owns, as `GET /api/users/{userId}` answers for her. */
export const milaRecord: UserRecord = {
  id: MILA_ID,
  iri: `${USER}${MILA_ID}`,
  username: 'mila',
  displayName: 'Mila Jansen',
  email: 'mila@example.test',
  level: 'user',
  enabled: true,
  createdAt: '2026-10-31T08:30:00.000Z',
  createdBy: session.user.iri,
  ownedModels: [
    {
      id: 'demo-archisurance',
      iri: 'https://synarch.nl/id/model/demo-archisurance',
      name: 'Archisurance',
      kind: 'model',
    },
  ],
};
