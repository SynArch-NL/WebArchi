// The fixture server's handlers of the administration (ADR-0016, the slice `admin-users`): the
// users as an admin reads them, with the tombstones on request and the directory's filter; a
// created user, with a generated password when the admin gave none; one user with the models it
// owns; the changes, refused for the admin's own level and state as the app-api refuses them; a
// password set; the sessions ended; the tombstone; and the orphan cleanup. Stateless: a test that
// needs to see a call captures it with its own handler.

import type {
  DirectoryEntry,
  NewUserRequest,
  PasswordSetRequest,
  UserPatch,
  UserRecord,
} from '@webarchi/app-api-client';
import { http, HttpResponse } from 'msw';

import { session } from '../fixtures/session.ts';
import { milaRecord, users } from '../fixtures/users.ts';

/** The password the fixture server generates. */
export const GENERATED_PASSWORD = 'quiet-harbor-maple-7421';
export const CREATED_ID = 'c0ffee00-0000-4000-8000-000000000001';

const refusal = (status: number, code: string, message: string) =>
  HttpResponse.json({ statusCode: status, message, code }, { status });

const OWN_ACCOUNT = 'An administrator never changes the level or the state of their own account';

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
    ...(user.username === undefined ? {} : { username: user.username }),
    ...(user.email === undefined ? {} : { email: user.email }),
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
            (item.username ?? '').includes(query) ||
            item.displayName.toLowerCase().includes(query)),
      ),
    });
  }),
  http.post('*/api/users', async ({ request }) => {
    const body = (await request.json()) as NewUserRequest;
    const user: UserRecord = {
      id: CREATED_ID,
      iri: `https://synarch.nl/id/user/${CREATED_ID}`,
      username: body.username,
      displayName: body.displayName,
      level: body.level,
      enabled: true,
      createdAt: '2026-10-31T10:00:00.000Z',
      createdBy: session.user.iri,
      ...(body.email === undefined ? {} : { email: body.email }),
    };
    return HttpResponse.json(
      { user, ...(body.password === undefined ? { password: GENERATED_PASSWORD } : {}) },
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
    const { email, ...rest } = patch;
    const { email: before, ...changed } = { ...record(user), ...rest };
    return HttpResponse.json(
      email === null
        ? changed
        : email === undefined
          ? { ...changed, ...(before === undefined ? {} : { email: before }) }
          : { ...changed, email },
    );
  }),
  http.post('*/api/users/:userId/password', async ({ params, request }) => {
    const body = (await request.json()) as PasswordSetRequest;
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
];
