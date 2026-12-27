# Commit summary: a change of a way to sign in to one's own account is confirmed with the current password (#600)

Closes #600.

## Scope

The owner's decision of 2026-12-26: a change of a way to sign in is confirmed with the current password. On their own account, an admin gives it for a new address and for a linked identity, however the session began. Another admin makes both changes without it, as for any other user. Two rules go with it, chosen within the issue: where a first password is set, and which sessions a new address ends. [ADR-0017](../adr/0017-email-login-and-one-time-codes.md) records all three.

## The rules

- **The current password.** `PATCH /api/users/{userId}` with a new address and `POST /api/users/{userId}/identities` take `currentPassword` for the caller's own account.
  - Without it or with a wrong one: `401 InvalidCredentials`. For an account without a password: `403 PasswordNotSet`.
  - A wrong one counts as at `POST /api/session/password`, in the same counts: `429 TooManyAttempts` within the limits per address and client, and the fifth in fifteen minutes at the three routes together ends every session of the user.
  - What needs none: another user's account, the own display name, an own address that stays as it is, and the unlink of an own identity.
- **The first password** of an account without one is set in a session begun with a code. `POST /api/session/password` asks for the current password in every other session, and answers `403 PasswordNotSet` where there is none. The session says so (`currentPasswordRequired`).
- **A new address ends the sessions of its user,** whoever changes it, by the credential version.
  - The session in which an admin changes their own address goes on with a new token. It stands for the password from then on, or for the provider if it began there, and keeps its login time, as nobody signed in anew. The session that changes the password goes on by the same function.
  - A request that another tab sent with the token of before leaves the browser's cookie as it is: its refusal clears none, and its answer brings no reissued token. A change by which an admin ends no session of their own brings one when it is due, as every request that writes.
  - The answer that ends the sessions of its own user clears the cookie: the fifth wrong password, "Sign Out Everywhere", and an admin's "End Sessions" and unlink on their own account.
  - What a session or a code of the version before asked for is not written: a password, an own address, an own link, and the verification of an address.
- **Where the local login is off,** a new address of the first admin signs in locally only once the host has configured it, and who signs in through the provider is asked for no code. The app-api refuses nothing for it; the dialog says it before the change.
- **Without mail** no new address is taken, of any user (`503 MailUnavailable`). The dialog says so before the change and asks for no password for it. Where the local login is off as well, the web cannot know it, and the refusal says it.

## Changes

- **One check** (`apps/app-api/src/access/current-password.ts`), which the three routes share: the limits, the count per user, the attempts under way, and their release however the request ends. `compose.ts` makes one of it, so the three routes count together.
- **The credential version** (`apps/app-api/src/access/store.ts`): a new address raises it in the same write, and a write that names a version is refused once the user has another one (`CredentialsChanged`).
- **The session** (`apps/app-api/src/access/authentication.ts`, `route-guards.ts`): `goOn` issues the token of the session that goes on, and `sessionEnded` answers a request whose session ended while it ran, at every route alike. The cookie is cleared for a user who is deleted or disabled, for a token that expired or is not valid, and by the answer that ends the sessions of its own user (`routes/users.ts`, `routes/session.ts`, and the check). `forget` takes the user as a write left it and notes the credential version, by which `reissue` leaves out a token of a lower one.
- **Both shells** share the dialogs.
  - `UserDialog.tsx` and the link of a sign-in attempt in `AttemptsPanel.tsx` ask for the password, name the refusals, and tell the wait (`apps/web/src/session/CurrentPassword.tsx`, which the dialog of the own password uses too).
  - `apps/web/src/users/OwnAccountConfirmation.tsx` says what an admin does who has no password, or who does not know it where no code is offered: without mail, or with the local login off.
  - `apps/web/src/users/NewAddressHint.tsx` says how the user signs in at a new address, by what the installation offers, and which sessions end, for the own address and for another user's; or that none is taken without mail.
  - The menu offers a password by what the session says (`apps/web/src/session/account.tsx`), and the web reads its session again after a new own address (`apps/web/src/users/usersApi.ts`).
- **The contract:** the OpenAPI document and the client (`packages/app-api-client`) are generated from the routes, and the reviewed access table (`apps/app-api/test/access-table.ts`) says what the routes ask for and which sessions end. The comment of the credential version in the access vocabulary names the address.
- **Documents:** ADR-0017, "A change of a way to sign in is confirmed with the current password" and "A new address ends the sessions of its user", with a sentence in [ADR-0016](../adr/0016-end-user-authentication-and-https.md) and two rows in the [ADR index](../adr/README.md); the rules, the route tables, the screens, and decision 10.13 of the [authentication plan](../end-user-authentication-plan.md); the status codes of the development agreements; `docs/testing.md`; and the inventory of `docs/touch-shell-plan.md`.

## Choices within the issue

ADR-0017 gives the reasons and, for each, what was not chosen.

- The refusals: `401 InvalidCredentials` without the password as with a wrong one, and `403 PasswordNotSet` for an account without one. What no password changes is told first (no mail, a malformed identity, another issuer); a taken address or identity is told after the password.
- The unlink of an own identity asks for no password: it takes a way to sign in away, gives none, and ends the sessions.
- A first password is set in a session begun with a code only.
- A new address ends the sessions, but the own one that made the change.
- That session keeps its login time, so it ends thirty days after the sign-in at the latest (ADR-0016), after a new password as after a new address, for every user.
- A token whose credential version was raised leaves the cookie. One that stays behind is refused at every request, and the next sign-in replaces it. This holds for every user whose sessions end so: by a password changed or "Sign Out Everywhere" elsewhere, an admin's "End Sessions", or an unlink.
- No refusal of a new address of the first admin while the local login is off: the host may configure it before the change or after it.

## Comparable places checked

What every route asks for by which a session gives its own account a way to sign in or ends one:

| Route | What it asks for on the own account |
| --- | --- |
| `POST /api/session/password` | the current password, in every session but one begun with a code |
| `PATCH /api/users/{userId}`, a new address | the current password, always |
| `POST /api/users/{userId}/identities` | the current password, always |
| `PATCH /api/users/{userId}`, the level or the state; `POST /api/users/{userId}/password`; `DELETE /api/users/{userId}` | refused, `400 OwnAccount` |
| `DELETE /api/users/{userId}/identities/{index}` | nothing: it takes a way to sign in away, and ends the sessions |
| `POST /api/session/end-all`, `POST /api/users/{userId}/sessions/end`, `DELETE /api/session` | nothing: they end sessions |

The return of single sign-on (`apps/app-api/src/routes/oidc.ts`) links no identity to a user that exists, `POST /api/users` makes another account, and the bootstrap takes its values from the host's configuration.

What the store does with a change of the own user when the credential version was raised while the request ran:

| Change | Its write |
| --- | --- |
| The own password, the own address, an identity linked to the own account | refused, `401 Unauthenticated` |
| `POST /api/session/code/verify`, for an address not verified yet | refused, `401 InvalidCode` |
| A sign-in with a password, a code, or the provider that writes nothing | its token names the version that was read, and has ended |
| The end of the sessions, the unlink of an identity | written: it ends sessions |
| The own display name | written: it is no way to sign in |

- **The event stream of an open model** of an ended session ends at its next check, and the session that goes on opens one again (`apps/app-api/test/model-events.test.ts`).
- **The cookie** is set or cleared in one module (`authentication.ts`); each place where an answer may meet the session that goes on was read: the refusal at the headers and after the body, the answer to a session that ended during its request, and the reissue. So was each answer that ends the sessions of its own user.

## Archi

Nothing ported; Archi has no users.

## Tests

- **The app-api:** `own-account-confirmed.test.ts` has the confirmation, the first password, and the sessions after a new address; `session-deleted-meanwhile.test.ts` a user deleted during each of the three changes; `session-routes.test.ts` the cookie of a session that ended; `access-store.test.ts` the write that names a version; `session-limits.test.ts` five changes of a password at once in one session begun with a code.
- **The web:** `ownAccountConfirmed.test.tsx`, in both shells, with `session.test.tsx` and `admin.test.tsx`.
- **The stack:** a step of the smoke suite with an admin of its own, who signs in through the provider, with a code, and with the password; and flows in the GUI specs `admin-users`, `touch-shell-account`, and `sso`, each with an admin made for the test.
- **Mutations** (81), each of which fails a test: of the check itself, of what needs no password, of the counts and limits, of the order of the refusals, of where a first password is set, of the sessions that end and the one that goes on (its token, its login time, its provider, its cookie), of the token that is reissued and the cookie that is cleared, of the writes that name a version, of the answer to a deleted user, and of the fields and every text of the dialogs.

## Validation

- `pnpm check`: passed, 423 test files with 7,106 tests passed and 2 skipped, and the 32 performance tests.
- Before the newest `main` (#588, #589, #594) was brought in, the smoke suite on a fresh smoke stack with Trilibre at `main`, `0c7ab0c`: 174 of 174 steps passed. The GUI specs `admin-users`, `touch-shell-account`, `sso`, and `session`: 22 tests passed.
- Not run: the rest of the GUI suite, which CI runs, and the preview with this change.

## Known limitations and follow-up

- A wrong password that a session gave before it ended still counts for the credential version of that session. If it is the fifth, it ends every session of the user, the one that goes on included, as ADR-0017 has it for the change of the password.
- A tab whose request with the token of before is refused shows the sign-in, until the tabs have told each other whose the browser is and read the session again by the cookie that both have (`apps/web/src/browserStorage.ts`). That is read from the code and not run in two tabs.
