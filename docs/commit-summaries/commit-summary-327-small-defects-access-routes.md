# Commit summary: the small defects of the access routes (#327)

## Scope

Issue #327, a low finding of the quality review 2026-12 (#333): seven small defects found in the review of `apps/app-api/src/access` and its routes. Each was reproduced first by a test that failed. All seven were real; the third could not happen through any caller of today, and the sixth, which the review had read and not run, was run against the installer's stand-in for HealthyData.

The branch is `fix/327-small-defects-access-routes` from `main` at `71a7082`.

## Changes

### 1. A public route and a session that must change its password

Reproduced: with the token of a user whose password change is required, `GET /api/session/methods`, `GET /api/docs/openapi.json`, and a sign-in as another user answered `403 PasswordChangeRequired`, while the same routes ignore a token that is expired or forged.

- **`apps/app-api/src/access/authentication.ts`:** a public route refuses no caller for the state of a session it does not need; the refusal stays on every route that needs a session, but the read and the end of the session and the change of the password. The check of the `Origin` of a cookie-carrying mutation is unchanged, on public routes too.
- **`apps/app-api/src/routes/session.ts`:** the description of `mustChangePassword` in the contract says so; the generated client follows (`packages/app-api-client`).
- **Decision:** ADR-0016, with the plan's section 2.4.

### 2. Unlinking an external identity

Reproduced: a session that began through the provider still read `GET /api/session` after an admin unlinked its identity, and would have until its token expired.

- **`apps/app-api/src/access/store.ts`:** `unlinkIdentity` raises the user's credential version in the change that takes the identity away, and answers the user. A token names no identity, so every session of the user ends; the password and the other identities still sign in.
- **`apps/app-api/src/routes/users.ts`:** the route forgets the cached user, so the sessions end at once on the instance, and its description says that they end.
- **`packages/texts/src/en.ts`:** the dialog of a user's identities says that unlinking ends every session of the user.
- **`tests/integration/smoke-suite.mjs`:** the suite unlinks identities of its reader and editor, whose tokens the later steps call with. An unlink that took an identity away now signs that role in again, and the step of the reader's sign-in through the provider checks that the session and the reader's token of before answer `401` after the unlink.
- **Decision:** ADR-0016, with the plan's risk table.

### 3. `setEnabled` and the last enabled admin

Reproduced: `setEnabled(id, false)` disabled the only enabled admin. No caller disables with it today (the bootstrap enables), so nothing could reach it yet.

- **`apps/app-api/src/access/store.ts`:** a disabling runs the guard that `updateUser` and `deleteUser` run, under the registry's lock; an enabling runs none.
- **`apps/app-api/test/bootstrap.test.ts`:** the break-glass test disabled the only admin through the store to set its stage; a second admin now disables the first, which is how an installation gets there.

### 4. The length of a user's IRI

Reproduced: a base IRI of 216 characters loaded. HealthyData takes at most 256 printable characters as `x-on-behalf-of` (its `client-authenticator.ts`, the same limit as `ON_BEHALF_OF_MAX_LENGTH` of the client package); a user's IRI is the base with `user/` and a UUID, 41 characters, and the system actor's the base with 12.

- **`apps/app-api/src/config.ts`:** `loadConfig` measures a user's IRI in its URI form and refuses a base IRI of more than 215 characters with a message that names `WEBARCHI_SEMANTIC_BASE_IRI`, the length, and the bound. The comment that said a user's IRI was checked at the login, which nothing did, is corrected.
- **Decision:** ADR-0016.

### 5. The clock of the user routes

Reproduced: with the app's clock set by a test, an attempt past its hour still verified the address of a user made from it, as `POST /api/users` read the wall clock.

- **`apps/app-api/src/routes/users.ts`:** the route takes `now` from its dependencies, as the session and single sign-on routes do; the wall clock is the default. `apps/app-api/test/operations-app.ts` passes the test's clock.

### 6. The grants on the demo model

Reproduced: after `demo`, a grant on the demo model, and `empty`, the grant was still stored; a later `demo` installed the model under it. Run against `packages/semantic-install/test/fake-healthydata.ts`; the review had only read it.

- **`packages/semantic-install/src/install.ts`:** the installer reads the grants on the demo model (`acc:model`) beside the model. A model that is kept keeps them, untouched and uncounted. Where no demo model is kept they are stale, with whatever else is stored of the model: with the model that `empty` removes, and as remnants of a model that is gone, under either profile. So an installation that an earlier `empty` left with such grants loses them at its next installation. Grants on other models are never read.
- `docs/testing.md` ("Install variants") and `docs/development-agreements.md` say so.

### 7. Test data

Found: two addresses under the top-level name `.nl` (local parts `a` and `w`) in `scripts/lib/preview-mail.test.mjs`, the only addresses in the repository outside the reserved names, and the first name of a person of the project as the user of eleven test files.

- The addresses are `a@example.org` and `w@example.org`.
- The name is replaced by the made-up `Kim` (with `Kim K.`, `kim@example.org`, `sub-kim`), of the same length, in the tests of `apps/app-api`, `packages/oidc-mock`, and `packages/semantic-install`. Nothing else in those tests changed.
- Not changed: the commit summaries of earlier worksets, which are records.

## Comparable places checked

- **Other answers of a public route to a valid session:** only the required password change refused; a deleted or disabled user and an old credential version were already taken for no token. The `Origin` check is meant for every route.
- **Other writes that should end sessions:** a password change, a disabling, a deletion, and "end sessions" raise the version already; linking gives a way in and takes none away.
- **Other writes that take an admin away:** `updateUser` and `deleteUser` had the guard; `setEnabled` was the only one without.
- **Other reads of the wall clock in the routes and the access code:** none but the defaults of an injected clock.
- **Other things the installer removes with the demo model:** the app-api's `deleteModel` removes the model's own triples, the resources that name it, and its grants; the installer now removes the same three.

## Validation

- Targeted: the tests named below, each seen to fail without its fix.
  - `apps/app-api/test/session-routes.test.ts` ("a public route called with a session that must change its password", "the clock of the user routes"), `oidc-routes.test.ts` ("unlinking an identity"), `access-store.test.ts` (two new `describe`s), `config.test.ts` ("the length of an actor's IRI under the base IRI"); `packages/semantic-install/test/install.test.ts` ("the grants on the demo model").
  - Mutations that make them fail: the refusal on a public route put back; the version not raised at the unlink; the route not forgetting the user; the guard taken out of `setEnabled`; the wall clock put back; and the tests of items 4 and 6 failed before their fixes.
- `pnpm check`: passed on the third run (generated files, type check, lint, format, documents, dependency rules; 313 test files with 4,426 tests passed and 2 skipped; 20 performance tests). The first two runs each failed on a time limit under a heavily loaded machine and on nothing else: three tests of 5 s in the first run, which ran beside this branch's own smoke stack, and one in the second, `read-bounds.test.ts` "reads the views of a concept in at most 4 more calls". That test takes 3.2 to 4.3 s alone under the same load, and 3.9 s without this change; no time limit was changed.
- Smoke, on a fresh smoke stack with HealthyData at `origin/main` `f6071c6`: `pnpm smoke:integration`, 163 of 163 steps; the GUI flows `session.spec.ts`, `admin-users.spec.ts`, `access.spec.ts`, and `sso.spec.ts`, 10 of 10 tests in Chromium. The stack was removed afterwards.
- Not run: the rest of the GUI suite, which CI runs; the comparison with Archi's images, which this change does not touch; and anything against the preview. Item 6 was proven with the installer's tests only: the smoke stack always installs `demo`, so no step of the suite switches the profile.

## Known limitations and follow-up

- Unlinking ends every session of the user, not only the ones that began through the identity: a token does not name its identity. Telling them apart would need the identity in the token and a read of the identities with every request.
- Corrected with the review fixes (`commit-summary-327-review-fixes.md`): this section named two more limitations, the actor of a signed-in request under a base IRI beyond ASCII and a name left in a type of the single sign-on routes; both are fixed there. Item 1 named the plan's section 2.5 for 2.4, and item 7 kept a tenant's domain in the test data, which is now a reserved name.

Two test addresses in this summary were described instead of quoted on 2026-12-04 (#291), as the check of #291 refuses an address outside the reserved names in any file.
