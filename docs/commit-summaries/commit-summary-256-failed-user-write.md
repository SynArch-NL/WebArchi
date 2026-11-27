# Commit summary: a write of users and grants that failed keeps no stale user (#256)

## Scope

Issue #256, a finding of the agent's review of pull request #254 (#246). The branch is `fix/256-failed-user-write` from `main` at `2dc7fe0`.

The authentication keeps a signed-in user for 30 s per instance (ADR-0016). The instance's own writes of a user forgot the kept user only when they succeeded. A write that timed out, such as "sign out everywhere", may still be committed by HealthyData afterwards. A lookup during or after such a write kept the old user, with the old credential version, for up to 30 s, so the sessions that the write ended still worked in this instance until then. The kept roles (F1, #245) already handled this case.

## Changes

- **The access data** (`apps/app-api/src/access/access-data.ts`): `onFailedWrite(listener)` calls the listener after every write of users and grants that failed, with how long HealthyData may still commit it (`unknownOutcomeHoldMs`, the server's write limit to HealthyData). The queue's hook already holds the kept roles at that moment. Every write of a user or its credential goes through that queue: the access store's `changeUser`, `createUser`, `linkIdentity`, and `unlinkIdentity` write through `registry.change`. One shared path therefore covers every route of the issue's scope.
- **The authentication** (`apps/app-api/src/access/authentication.ts`):
  - it takes the writes as a required option (`writes`), so that no caller can leave them out;
  - after a failed write, it forgets every kept user and sets the lookups under way aside;
  - it keeps no lookup asked for before the write's time limit has passed, counted in whole seconds and rounded up. Within that time every request reads the user, so a write that HealthyData commits after all ends the sessions at once.

  The write's user is not known to the queue, and grant writes share it, so this holds every user, as for the roles. Writes that fail are rare, and a missed user costs about 2 ms (#246).
- **The server and the tests' app** pass the access data as the writes (`apps/app-api/src/server.ts`, `apps/app-api/test/operations-app.ts`).
- **ADR-0016** says that after a write of users and grants that failed, no user is kept until the write's time limit has passed.

The routes still forget the written user after a write that succeeded, as before.

No Archi source is involved.

## Tests

`apps/app-api/test/user-cache.test.ts` has new tests:

- after a failed write, no user asked for within the time limit is kept, including a lookup under way at the failure, and users are kept again after it;
- over HealthyData in memory, with the access data as the server makes it: "sign out everywhere" times out on the client, and HealthyData commits it afterwards. Before the commit the old session still holds, and is not kept. Right after the commit it no longer holds;
- per write of the access store, each failing with a known outcome: `createUser`, `markEmailVerified`, `setPassword`, `endSessions`, `setEnabled`, `updateUser`, `deleteUser`, and `linkIdentity`. A kept user is read again at the next request.

Without the authentication's listener, all ten of these tests fail.

## Validation

- `pnpm check` passed: 3247 unit tests, with 1 skipped, and the performance tests.
- On a fresh smoke stack, HealthyData at `origin/main` `f6071c6`:
  - `pnpm smoke:integration`: 152 of 152 steps passed;
  - `pnpm test:gui --trace off access read-only admin-users touch-shell-account`: 14 passed.

## Known limitations

- A failed write holds every user, not only the written one, for the write's time limit (120 s by default). Within it, every request reads its user from HealthyData.
