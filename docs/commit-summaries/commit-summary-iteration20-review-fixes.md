# Commit summary: iteration 20, the review fixes of pull request B

## Scope

The fixes for the independent review of pull request B (#44, worksets 3 to 9 of iteration 20; ADR-0016), on branch `iteration20`, in one commit as `AGENTS.md` asks. The review of 2026-10-31 (posted on the pull request as a comment review marked "Claude review"): the finders of the code review skill took the lenses of correctness and regressions, security, missing or weakened tests, and documentation and the agreements; a second agent then tried to refute every one of the fifteen findings against the code, and refuted none (three hold in a narrower form). Every finding is fixed here; none is left.

## The findings and their fixes

| # | Finding | Fix |
|---|---------|-----|
| 1 | The onSend reissue hook ran on the session routes too: a sign-out after a day of use re-set a fresh cookie after the cleared one, and a password change appended a cookie of the old credential version | `app.ts`: the hook skips `/api/session` and its sub-routes, which issue, reissue, and clear their own token. Tests: the sign-out, the cookie password change, and the bearer password change after a day, each with exactly the route's own header |
| 2 | Every transactional write read the registry (the lock) after the guard read it protects, so a competitor committing between the two was not met by the 409: two users with one username, no admin left, no owner left | `store.ts` (`createUser`, the shared `changeUser`) and `grants.ts` (`setGrant`, `removeGrant`, `cleanupOrphans`, `adoptOwnerless`) read the registry first. Test: a competitor that commits during the registry read, before the uniqueness read (`beforeCall` of the memory HealthyData), is refused with `UsernameTaken` |
| 3 | The takeover of a deleted user's models added a second grant for an admin who already held one on the model; the adoption likewise | `grantsTakeover` and `adoptOwnerless` turn the actor's existing grant into the owner grant under its own ID. Tests: one grant per user and model after a takeover and after an adoption |
| 4 | The Template Manager gated on `manage` (an owner or a grant administrator) where the API requires the template's owner (decision 5.16); the note promised what the API refuses | The manager follows `access.owner` for Remove, the name and description, and Download; the note reads "Only the owner of a template may change or remove it."; the component test uses a grant administrator who is not the owner; the summary of workset 8a is corrected |
| 5 | Vite's string proxy target rewrote the Host header, so every cookie mutation on `pnpm dev` would answer 403 CrossOrigin | `vite.config.ts`: `changeOrigin: false`; `docs/testing.md` says why. Not covered by a test (the GUI tests run against the stack); checked by hand with `pnpm dev`: see the validation |
| 6 | CORS allowed no PUT, which the access route needs from a bearer shell on another origin | `PUT` in the methods; `cors.test.ts` and `docs/testing.md` |
| 7 | A public route refused a stale or forged token with 401 instead of treating the request as anonymous | `authentication.ts`: on a public route a token that cannot be used counts as none; the next route that needs the session clears the cookie. Tests: a login despite a stale bearer, the health route with a stale cookie, and the refusal with the cleared cookie on a route that needs the session |
| 8 | `adoptModels` picked `admin` by username alone, demoted or disabled included | `adoptingOwner`: `admin` while it is an enabled admin, else the first enabled admin; unit-tested |
| 9 | The login limiter counted completed failures only; parallel attempts all passed the check | `begin` counts an attempt from its start until `failed`, `succeeded`, or `release` ends it; the attempts under way fill the limit (`Retry-After: 1` for the sixth). Tests: the limiter's unit test and seven parallel wrong logins on the route (five 401, two 429) |
| 10 | `bootstrapUntilDone` retried configuration errors forever (a missing, empty, or unreadable password file; a reset without a file or without the admin) | `BootstrapConfigurationError` and `shouldRetryBootstrap`; the server logs fatal and stops on a configuration error, and retries storage only. Tests: the three configuration errors and the predicate |
| 11 | `docs/testing.md` still named `actor/local` as `x-on-behalf-of`, said the web had no login page until workset 7, and listed the CORS methods without PUT; the plan named the session helper by an old path | The sentences corrected: the user's IRI and `actor/system`; the login and the proxy's Host header on `pnpm dev`; `PUT`; `scripts/lib/app-api-session.mjs` |
| 12 | `ownedModels` of `GET /api/users/:userId` left the templates out, although the takeover transfers them too | The route lists the templates the user owns as well, each item with `kind: 'model' \| 'template'` (the contract, the generated client); the delete confirmation shows a template as "name (template)" and says "models and templates". Test: a template owned alone appears with its kind |
| 13 | The modal effect of `useModalDialog` was repeated in two dialogs of the pull request | The hook moved to `apps/web/src/dialog/`; `AccessDialog` and `ChangePasswordDialog` use it |
| 14 | `modelIri`/`userIri`, `RDF_TERMS.type`, and core's ID pattern were rebuilt by hand | `access.ts` uses the helpers; `RDF_TERMS.type` in the five files; `ACCESS_ID_PATTERN` exported by core and used by the two route schemas |
| 15 | The read-only gating of the tree's and the view's actions was encoded twice | `refusedTreeAction` in `treeMenu.ts` serves the menu and the keys (`TreeRows`); `isReadAction` in `viewMenu.ts` serves the menu and the editor's `act`. Tests: the predicate for the tree; the reader's view menu equals the read actions |

## Changes

- App-api: `app.ts`, `server.ts`, `access/authentication.ts`, `access/bootstrap.ts`, `access/store.ts`, `access/grants.ts`, `access/grant-triples.ts`, `access/registry.ts`, `access/rate-limit.ts`, `healthydata/client.ts`, `routes/session.ts`, `routes/users.ts`, `routes/access.ts`; `packages/core/src/access.ts` (`ACCESS_ID_PATTERN`); the generated client and OpenAPI document (`kind` of an owned model).
- Web: `vite.config.ts`, `templates/TemplateManagerDialog.tsx`, `dialog/useModalDialog.ts` (moved), `access/AccessDialog.tsx`, `session/ChangePasswordDialog.tsx`, `admin/AdminUsers.tsx`, `admin/UserDialog.tsx`, `admin/SetPasswordDialog.tsx`, `workbench/tree/treeMenu.ts`, `workbench/tree/TreeRows.tsx`, `workbench/views/viewMenu.ts`, `workbench/views/ViewEditor.tsx`; the texts.
- Tests: `apps/app-api/test/session-routes.test.ts` (seven tests), `rate-limit.test.ts`, `access-store.test.ts`, `grants.test.ts`, `bootstrap.test.ts`, `authorization.test.ts`, `cors.test.ts`; `apps/web/test/templates.test.tsx`, `viewMenu.test.ts`, new `treeMenu.test.ts`, the users fixture.
- Documentation: `docs/testing.md`, `docs/end-user-authentication-plan.md`, `commit-summary-iteration20-model-access-library.md` (the Template Manager's rule), `docs/todo.md`.

## Archi sources

None.

## Validation

- `pnpm typecheck`, `pnpm lint`, `pnpm format:check`, `pnpm depcruise`, `pnpm generate:check` (the client regenerated for `kind`): clean. `vitest run apps/app-api` on 2026-10-31: 630 tests in 59 files pass, the twelve new or extended tests included; `vitest run apps/web`: 379 tests in 44 files pass.
- The dev proxy (finding 5), by hand on 2026-10-31 with `pnpm dev` against the smoke stack's HealthyData (the documented environment of `docs/testing.md`): the login through `http://localhost:5272` answers 200, a cookie mutation with the browser's origin creates a model (201) and deletes it (204), and a foreign origin is still refused with `403 CrossOrigin` naming `http://localhost:5272` as the app-api's own host.
- The stack run on 2026-10-31 (HealthyData `main` `7a96e79`, checked with `pnpm healthydata:check test`; the smoke stack rebuilt from this tree): 135 of 135 smoke steps (14:35 to 14:39) and 111 of 111 GUI tests (14:39 to 15:00).

## Known limitations and follow-up

- `ConfirmDialog`, `FontDialog`, and `ImageGalleryDialog` keep their own, older copy of the modal effect (before this iteration); a later cleanup can move them to the hook.
- The limiter counts per app-api instance, as before; the attempts under way are counted the same way.
- The dev proxy's Host header is checked by hand, not by a test: the GUI tests run against the smoke stack's nginx.
