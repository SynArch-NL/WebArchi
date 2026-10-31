# Commit summary: iteration 20, workset 5, users

## Scope

Workset 5 of iteration 20 (end-user authentication, authorization, and HTTPS; ADR-0016; the plan's section 2.5), on branch `iteration20`, the fourth workset of pull request B, on the sessions of worksets 4a and 4b: the user routes. Every signed-in user reads the directory; an admin creates users with a given or a generated password, reads one user, changes the display name, the e-mail, the level, and the state, sets a password, ends a user's sessions, and deletes a user as a tombstone (decision 5.12), with the refusals `Forbidden`, `UsernameTaken`, `WeakPassword`, `OwnAccount`, `LastAdmin`, and `UserNotFound`. The parts of the plan's workset 5 that need the grants are moved to workset 6a, where the grants exist.

## Refinement of this workset

- **The grant parts move to workset 6a:** the grants of a deleted user with the admin's takeover of the models the user owned alone (decision 5.12b), the models a user owns in `GET /api/users/:userId`, and the orphan cleanup `POST /api/access/cleanup` need the grants, which workset 6a builds; the plan's rows 5 and 6a say so now. The tombstone of this workset already frees the username, drops the credential, disables the user, and raises the credential version, so every session of the user ends at once.
- **`LastAdmin` guards the store, `OwnAccount` the routes.** Through the routes the actor is always an enabled admin, so the last enabled admin can only be the actor themselves, and `400 OwnAccount` answers first; `LastAdmin` therefore lives in the store, checked under the registry's lock (`guardLastAdmin`), where a race or a later caller without the route's check still cannot take the last admin away. The store's `setEnabled` keeps no guard: the break-glass of the bootstrap uses it on the only admin.
- **Admins are told what they lack by the message,** not yet by a `required` field on the error: the error shape is HealthyData's (development agreements §7), and the field comes with the roles in workset 6a, when `403 Forbidden` has more than one cause.
- **The guards are shared:** `requireSession`, `requireAdmin`, `sessionOf`, `ACCESS_ERROR_STATUS`, and `accessFailure` move from the session routes to `access/route-guards.ts`, and the password problems' messages to `access/password.ts`, so the user routes and the session routes answer alike. Workset 6a replaces the guards by the declaration per route.
- **A tombstone deleted again changes nothing** (`204`), and a tombstone refuses every other change (`404 UserNotFound`), so that an admin's repeated delete is harmless and the names of a deleted user stay as they were.
- **The directory's `includeDeleted` is ignored for anyone but an admin** rather than refused: a user asking for the tombstones gets the directory they may see.
- **A username has no white space** (the schema), is stored trimmed and in lower case (the store), and the password policy counts it in lower case too.

## Changes

- New `apps/app-api/src/routes/users.ts`: `GET /api/users?query=&includeDeleted=` (signed in; the admin's view with e-mail, level, state, creation, and tombstones), `POST /api/users` (`201` with the user and the generated password once; `400 WeakPassword`, `409 UsernameTaken`), `GET /api/users/:userId`, `PATCH /api/users/:userId` (display name, e-mail or `null`, level, state; `400 OwnAccount`, `400 LastAdmin`), `POST /api/users/:userId/password` (given or generated; `mustChangePassword` on by default), `POST /api/users/:userId/sessions/end` (`204`), `DELETE /api/users/:userId` (`204`, the tombstone; `400 OwnAccount`, `400 LastAdmin`); all but the directory for admins (`403 Forbidden`); the schemas `UserRecord`, `DirectoryEntry`, `NewUserRequest`, `UserPatch`, `PasswordSetRequest`, `UserWithPasswordResponse`.
- New `apps/app-api/src/access/route-guards.ts`; `routes/session.ts` uses it. `access/password.ts`: `PASSWORD_PROBLEM_MESSAGES`.
- `apps/app-api/src/access/store.ts`: `updateUser` (the e-mail removable with `null`; disabling raises the credential version) and `deleteUser` (the tombstone), `UserChanges`, the code `LastAdmin` with `guardLastAdmin`; `changeUser` takes a guard that runs under the registry's lock, deletes the credential on request, and writes nothing when `next` answers that the change is already the case.
- `apps/app-api/src/app.ts` (`access.users`, `registerUserRoutes`), `server.ts`, and the test helper `operations-app.ts` wire the user routes; `scripts/generate-app-api-client.mjs` registers them for the contract; `packages/app-api-client` regenerated with the seven routes.
- Tests: new `apps/app-api/test/users-routes.test.ts` (the creation with a given and a generated password, the forced change, the directory for a user and for an admin with a query, the six admin routes refused to a model admin, the refusals of the creation, the changes with `OwnAccount` and `404`, the passwords and the end of the sessions, the tombstone with the freed username and the admin's own account); `access-store.test.ts` (the update, the tombstone, and `LastAdmin` on demoting, disabling, and deleting the only admin).
- `tests/integration/smoke-suite.mjs`: two steps, "users" and "user management" (`docs/testing.md`), with a throw-away user per run, deleted as a tombstone at the end.
- Documentation: `docs/testing.md` (the two smoke rows), `docs/end-user-authentication-plan.md` (the rows of worksets 5 and 6a).

## Archi sources

None. Archi has no users.

## Validation

- `pnpm typecheck`, `eslint` on `apps/app-api`, `scripts`, and `tests/integration`, `pnpm format:check`, `pnpm depcruise`, and `pnpm generate:check` after the client's regeneration: clean.
- `vitest run apps/app-api packages/app-api-client scripts/lib` on 2026-10-31: all tests pass, the user routes' 8 and the store's tombstone test included.
- **Not performed yet:** the smoke suite's two user steps on the smoke stack, for the same reason as worksets 3 to 4b (the machine-wide smoke lock, which pull request A's CI took as soon as the other session released it). The run follows on a clean smoke stack with HealthyData at `main` before pull request B is ready, and is recorded in the commit summary of the workset during which it ran.
- No HealthyData change; no preview rollout (pull request B).

## Known limitations and follow-up

- The grants of a deleted user, the takeover of the models owned alone, the models a user owns, and the orphan cleanup: workset 6a.
- `GET /api/users/:userId` answers the user alone until the grants exist.
- The administration screen is workset 9; until then the routes serve the suites and a bearer client.
