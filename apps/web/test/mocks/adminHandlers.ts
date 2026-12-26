// The fixture server's handlers of the administration (ADR-0016, the slice `admin-users`): the
// users as an admin reads them, with the tombstones on request and the directory's filter; a
// created user, with a generated password when the admin gave none; one user with the models it
// owns; the changes and a password set, refused for the admin's own level, state, and password as
// the app-api refuses them, and the own address and an identity of one's own taken with the current
// password only; the sessions ended; the tombstone; and the orphan cleanup. Stateless: a test that
// needs to see a call captures it with its own handler.

import type {
  DirectoryEntry,
  IdentityLinkRequest,
  NewUserRequest,
  PasswordSetRequest,
  UserPatch,
  UserRecord,
} from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';

import { ADMIN_PASSWORD, session } from '../fixtures/session.ts';
import { ISSUER, attempts, milaIdentities } from '../fixtures/sso.ts';
import { milaRecord, users } from '../fixtures/users.ts';

/** The password the fixture server generates. */
export const GENERATED_PASSWORD = 'quiet-harbor-maple-7421';
export const CREATED_ID = 'c0ffee00-0000-4000-8000-000000000001';

const refusal = (status: number, code: string, message: string) =>
  HttpResponse.json({ statusCode: status, message, code }, { status });

const OWN_ACCOUNT = 'An administrator never changes the level or the state of their own account';
const OWN_PASSWORD =
  'An admin never sets their own password here; they change it as every user does';

/** The refusal of a change of the admin's own way to sign in without the current password. */
const unconfirmed = (userId: unknown, body: { readonly currentPassword?: string }) =>
  userId === session.user.id && body.currentPassword !== ADMIN_PASSWORD
    ? refusal(401, 'InvalidCredentials', 'The current password is wrong')
    : undefined;

/** A directory entry as the full record of the user, with the admin as its creator. */
function record(user: DirectoryEntry): UserRecord {
  return {
    id: user.id,
    iri: user.iri,
    displayName: user.displayName,
    level: user.level ?? 'user',
    enabled: user.enabled ?? true,
    createdAt: user.createdAt ?? '2026-10-31T00:00:00.000Z',
    createdBy: session.user.iri,
    ...(user.email === undefined ? {} : { email: user.email }),
    emailVerified: user.emailVerified ?? false,
    ...(user.deletedAt === undefined ? {} : { deletedAt: user.deletedAt }),
  };
}

const found = (userId: string | readonly string[] | undefined) =>
  users.items.find((item) => item.id === userId);

export const adminHandlers = [
  http.get('*/api/users', ({ request }) => {
    const url = new URL(request.url);
    const query = (url.searchParams.get('query') ?? '').toLowerCase();
    const includeDeleted = url.searchParams.get('includeDeleted') === 'true';
    return HttpResponse.json({
      items: users.items.filter(
        (item) =>
          (includeDeleted || item.deletedAt === undefined) &&
          (query === '' ||
            (item.email ?? '').includes(query) ||
            item.displayName.toLowerCase().includes(query)),
      ),
    });
  }),
  http.post('*/api/users', async ({ request }) => {
    const body = (await request.json()) as NewUserRequest;
    const user: UserRecord = {
      id: CREATED_ID,
      iri: `https://synarch.nl/id/user/${CREATED_ID}`,
      displayName: body.displayName,
      email: body.email.toLowerCase(),
      // The app-api verifies the address of a user from an attempt by the attempt's token; this
      // server has no attempts to consult, and answers unverified.
      emailVerified: false,
      level: body.level,
      enabled: true,
      createdAt: '2026-10-31T10:00:00.000Z',
      createdBy: session.user.iri,
    };
    return HttpResponse.json(
      { user, ...(body.generatePassword === true ? { password: GENERATED_PASSWORD } : {}) },
      { status: 201 },
    );
  }),
  http.get('*/api/users/:userId', ({ params }) => {
    if (params.userId === milaRecord.id) {
      return HttpResponse.json(milaRecord);
    }
    const user = found(params.userId);
    return user === undefined
      ? refusal(404, 'UserNotFound', `No user ${String(params.userId)}`)
      : HttpResponse.json({ ...record(user), ownedModels: [] });
  }),
  http.patch('*/api/users/:userId', async ({ params, request }) => {
    const patch = (await request.json()) as UserPatch;
    const user = found(params.userId);
    if (user === undefined) {
      return refusal(404, 'UserNotFound', `No user ${String(params.userId)}`);
    }
    if (user.id === session.user.id && (patch.level !== undefined || patch.enabled !== undefined)) {
      return refusal(400, 'OwnAccount', OWN_ACCOUNT);
    }
    const moved = patch.email !== undefined && patch.email.toLowerCase() !== user.email;
    const refused = moved ? unconfirmed(user.id, patch) : undefined;
    if (refused !== undefined) {
      return refused;
    }
    const changes = { ...patch };
    delete changes.currentPassword;
    const changed = { ...record(user), ...changes };
    // A changed address is unverified again (ADR-0017).
    return HttpResponse.json(
      patch.email === undefined || patch.email === user.email
        ? changed
        : { ...changed, email: patch.email.toLowerCase(), emailVerified: false },
    );
  }),
  http.post('*/api/users/:userId/password', async ({ params, request }) => {
    const body = (await request.json()) as PasswordSetRequest;
    if (params.userId === session.user.id) {
      return refusal(400, 'OwnAccount', OWN_PASSWORD);
    }
    const user = found(params.userId);
    return user === undefined
      ? refusal(404, 'UserNotFound', `No user ${String(params.userId)}`)
      : HttpResponse.json({
          user: record(user),
          ...(body.password === undefined ? { password: GENERATED_PASSWORD } : {}),
        });
  }),
  http.post('*/api/users/:userId/sessions/end', () => new HttpResponse(null, { status: 204 })),
  http.delete('*/api/users/:userId', ({ params }) =>
    params.userId === session.user.id
      ? refusal(400, 'OwnAccount', OWN_ACCOUNT)
      : new HttpResponse(null, { status: 204 }),
  ),
  http.post('*/api/access/cleanup', () => HttpResponse.json({ removed: 2 })),
  // The external identities and the sign-in attempts (iteration 20b): Mila holds one identity;
  // a link answers the record; an unlink answers nothing; the attempts are the fixture's.
  http.get('*/api/users/:userId/identities', ({ params }) =>
    params.userId === milaRecord.id
      ? HttpResponse.json(milaIdentities)
      : found(params.userId) === undefined
        ? refusal(404, 'UserNotFound', `No user ${String(params.userId)}`)
        : HttpResponse.json({ items: [] }),
  ),
  http.post('*/api/users/:userId/identities', async ({ params, request }) => {
    const body = (await request.json()) as IdentityLinkRequest;
    if (body.issuer !== ISSUER) {
      return refusal(400, 'UnknownIssuer', "The issuer is not the configured provider's");
    }
    const refused = unconfirmed(params.userId, body);
    if (refused !== undefined) {
      return refused;
    }
    if (body.subject === 'sub-mila') {
      return refusal(409, 'IdentityTaken', 'Another user holds the identity');
    }
    return HttpResponse.json(
      {
        index: params.userId === milaRecord.id ? 1 : 0,
        iri: `https://synarch.nl/id/user/${String(params.userId)}/identity/0`,
        issuer: body.issuer,
        subject: body.subject,
        linkedAt: '2026-11-12T11:00:00.000Z',
        linkedBy: session.user.iri,
      },
      { status: 201 },
    );
  }),
  http.delete(
    '*/api/users/:userId/identities/:index',
    () => new HttpResponse(null, { status: 204 }),
  ),
  http.get('*/api/session/oidc/attempts', () => HttpResponse.json(attempts)),
];
