// Single sign-on (iteration 20b, workset O4): the ways to sign in as `GET /api/session/methods`
// answers them, without and with a provider; the external identities of a user; and the sign-in
// attempts that no user holds, as an admin lists them. Written by hand in the shape of the app-api's
// answers, typed by @webarchi/app-api-client.

import type { AttemptList, IdentityList, SignInMethods } from '@webarchi/app-api-client';

import { MILA_ID } from './access.ts';

/** The local login alone, as an installation without a provider offers it. */
export const methods: SignInMethods = {
  password: true,
  code: true,
  provider: null,
  breakGlass: false,
};

export const PROVIDER_NAME = 'Mock provider';
export const ISSUER = 'http://127.0.0.1:3012';

/** The local login beside the provider, as the smoke stack offers them. */
export const providerMethods: SignInMethods = {
  ...methods,
  provider: { name: PROVIDER_NAME },
};

/** The provider alone, with the first admin's break-glass (`WEBARCHI_LOCAL_LOGIN=false`). */
export const providerOnlyMethods: SignInMethods = {
  password: false,
  code: false,
  provider: { name: PROVIDER_NAME },
  breakGlass: true,
};

/** Mila's one identity at the provider. */
export const milaIdentities: IdentityList = {
  items: [
    {
      index: 0,
      iri: `https://synarch.nl/id/user/${MILA_ID}/identity/0`,
      issuer: ISSUER,
      subject: 'sub-mila',
      linkedAt: '2026-11-12T09:00:00.000Z',
      linkedBy: 'https://synarch.nl/id/user/9c65d982-8ba8-450d-8c16-d90582294fd8',
    },
  ],
};

/** The attempts: a verified address with a name, and a bare subject without an address. */
export const attempts: AttemptList = {
  items: [
    {
      issuer: ISSUER,
      subject: 'sub-new',
      email: 'new@example.org',
      emailVerified: true,
      name: 'New One',
      at: '2026-11-12T10:15:00.000Z',
    },
    {
      issuer: ISSUER,
      subject: 'sub-bare',
      at: '2026-11-12T10:05:00.000Z',
    },
  ],
};
