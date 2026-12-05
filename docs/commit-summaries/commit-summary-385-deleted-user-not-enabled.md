# Commit summary: no write but the deletion reaches a deleted user (#385)

## Scope

Issue #385, found in the review of pull request #379 (#323), in the milestone "Quality review 2026-12". `setEnabled` of the access store (`apps/app-api/src/access/store.ts`) wrote a deleted user back with `enabled` as asked. A tombstone stored as enabled is a state that the last-admin guard must not count, and no write should make it. No caller reached it: the only caller that enables is the break-glass reset of the first admin, which finds its user by an address, and a tombstone has none. The issue also asks that the comparable writes through the same function be checked and listed with their outcome.

The branch is `fix/385-deleted-user-not-enabled` from `main` at `28b2faa`.

## The finding, reproduced

Against the store of `main`, the new tests in `apps/app-api/test/access-store.test.ts` show that `setEnabled(tombstone, true)` and `setEnabled(tombstone, false)` resolve and write. Of the comparable writes, `setPassword`, `endSessions`, `setVerifiedEmail`, and `markEmailVerified` (on a tombstone of before iteration 20c that still holds its address) resolved and wrote too, and `updateUser` with an address that another user holds answered `EmailTaken` instead of `UserNotFound`, because its guard ran before its check of the tombstone.

## Changes

- **`apps/app-api/src/access/store.ts`:** `changeUser`, through which every write of a user's own triples goes, refuses a tombstone with `UserNotFound` right after it reads the user under the registry's lock, before the guard and the change see it, as `linkIdentity` refuses it. The deletion is the one write that takes a tombstone, and answers it unchanged as before; it says so with the new option `tombstone: 'unchanged'`. The guard and the related change, positional parameters until now, are passed in the same options object. `updateUser` loses its own check of the tombstone, which `changeUser` now makes before the address is weighed. The interface's comments of `markEmailVerified`, `setVerifiedEmail`, `setPassword`, `endSessions`, and `setEnabled` say that a tombstone is refused.
- **`apps/app-api/test/access-store.test.ts`:** a new block, "no write but the deletion reaches a deleted user (#385)": enabling and disabling a tombstone answer `UserNotFound`, write nothing (the stored triples and the count of transactions are unchanged), and leave the admin the last enabled one; every comparable write answers `UserNotFound` and writes nothing, on a tombstone that holds an address as one of before iteration 20c may; an unlinking finds no identity and writes nothing, and a deletion again answers the tombstone unchanged; and a deletion that commits between `setEnabled`'s read and its dry run makes the retry find the tombstone and refuse it.
- **`apps/app-api/test/users-routes.test.ts`:** `POST /api/users/:userId/sessions/end` of a deleted user answers `404 UserNotFound`, as the change and the password of a deleted user already did.
- **`docs/adr/0016-end-user-authentication-and-https.md`:** the tombstone's bullet says that no other write reaches a tombstone.

### The comparable writes

| Write | Before | Now |
| --- | --- | --- |
| `setEnabled` (enable or disable) | written as asked | `UserNotFound`, nothing written |
| `setPassword` | a credential written back to the tombstone, its version raised; the admin's route refused a tombstone itself, but read it outside the lock | `UserNotFound`, nothing written |
| `endSessions` | the version raised; the admin's route answered `204` | `UserNotFound` (`404`), nothing written |
| `markEmailVerified` | nothing written for a tombstone without an address; a tombstone of before iteration 20c with one was marked verified | `UserNotFound`, nothing written |
| `setVerifiedEmail` | an address written to the tombstone | `UserNotFound`, nothing written |
| `updateUser` | `UserNotFound`, but `EmailTaken` first when the new address was taken | `UserNotFound` before the address is weighed |
| `deleteUser` | the tombstone answered unchanged | unchanged |
| `unlinkIdentity` (not through `changeUser`) | `IdentityNotFound`: the deletion removes a user's identities in its own change since identities exist (#119), and `linkIdentity` refuses a tombstone | unchanged; the case is in the test |
| `linkIdentity` (not through `changeUser`) | `UserNotFound` | unchanged |

## Choices

- **The refusal in `changeUser`, not in `setEnabled` alone.** One check under the lock covers every write of a user's own triples, and a future write is refused by default; the deletion says that it takes a tombstone. A check per write would have left it to each new write to remember.
- **`endSessions` and `markEmailVerified` refuse too.** A tombstone's sessions ended with the deletion, and one without an address has nothing to verify, so both could have answered the tombstone unchanged, as the deletion does. One rule for every write but the deletion is simpler to keep, and it matches the routes of a deleted user, which answer `404` for a change and a password already.

## Validation

- `pnpm exec vitest run` of `access-store`, `users-routes`, `bootstrap`, `last-admin`, `break-glass-disabled-admin`, and `grant-to-deleted-user` in `apps/app-api`: all pass.
- Mutations: with the store of `main`, the three new store tests and the route test fail (every comparable write in the loop fails on its own, checked with `expect.soft`); with the refusal disabled in `changeUser` (`if (false && stored.user.deletedAt !== undefined)`), those four fail, and so does the existing test of the tombstone, whose `updateUser` then succeeds.
- `pnpm check` and the integration smoke on a fresh smoke stack: see the pull request.

## Known limitations and follow-up

- A route of the user's own whose user is deleted in the instant between its read of the user and the store's write now answers `404 UserNotFound` instead of `200` or `204`: the sign-in by code that verifies the address, "sign out everywhere", a password change, and the end of the sessions after too many wrong current passwords. The sign-in's `200` handed out a session that the authentication refuses at once, since it refuses a deleted user.
