# Commit summary: the app-api builds only with end users (#316)

## Scope

Issue #316, a finding of the quality review 2026-12 (#333), reviewed at `1d6aafd`. It still held on `main` at `8c9decb3`: `buildApp` took `access` as optional, the handlers of the lists, the details, and the event stream, and a paste, fell back to an owner who may manage everything, `server.ts` was a script of 330 lines that no test imported, the harness of the tests wired the same services by hand, eleven test files wired an app of their own, and the cache of the users and that of the roles were two implementations.

No installation could start without end users, so nothing was open. The contract does not change, and nothing changes for a signed-in user.

## Changes

### No app without end users, no handler that answers for nobody

- **`apps/app-api/src/app.ts`:** `access` is required, and so are the `events`, whose only builds without them were tests. A guard after the authorization fails a request (`500`) that reaches a route that is not public without a session.
- **`apps/app-api/src/access/route-guards.ts`:** `modelAccessOf` gives the caller's standing on the route's model or template and throws without it, as `sessionOf` does for the session.
- **`apps/app-api/src/routes/models.ts`, `templates.ts`, `read-models.ts`, `model-events.ts`:** each handler whose answer depends on the caller takes the session or the standing from those functions before it reads or writes; the four that make a model or a template do so since the review (`docs/commit-summaries/commit-summary-316-review-fixes.md`). `FULL_ACCESS` is gone, and the stream's check of the caller takes the session instead of the request.
- **Decision:** ADR-0016, with what was not chosen.

### One composition, for the server and the tests

- **`apps/app-api/src/compose.ts`** (`composeApp`) makes every service from the configuration, and `start` runs the bootstrap and the load of the metamodel. What a test may give in its place is one type, `Substitutes`; none of them leaves the end users out.
- **`apps/app-api/src/server.ts`** keeps the environment, the port, and the signals.
- What it held besides has a place where a test reaches it: the keys at start (`src/access/session-key-file.ts`), the choice of the mail's transport (`src/mail/transport.ts`), the retry of the bootstrap (`bootstrapUntilDone`, `src/access/bootstrap.ts`), the provider's client secret (`clientSecretFrom`, `src/access/oidc-client.ts`), and the start line of the log (`startSummary`, `src/config.ts`).

### One cache

- **`apps/app-api/src/access/lookup-cache.ts`** replaces `role-cache.ts` and the maps inside `authentication.ts`. The users keep their 30 s on the clock of the tokens, and the roles their 5 s on the monotonic one. The users' cache is now bounded too, at the 10,000 answers of the roles'.

### Tests

- **`apps/app-api/test/operations-app.ts`** calls `composeApp`, through `loadConfig`. **`test/fixed-owner.ts`** signs a fixed owner of the test's models in, so that most test files did not change.
- The eleven files that built an app of their own use the harness; `test/unused-editor.ts` is gone. Tests of one route module alone share `test/route-alone.ts`.
- New: `no-session.test.ts`, `compose.test.ts`, and `lookup-cache.test.ts`. The tests of the two caches became that last one for the cache itself, `authentication.test.ts` for the users, and `access-data.test.ts` for the roles.
- `docs/testing.md` describes the harness.

## Expectations of tests that changed

These changed, each because the app now has a signed-in user, or because the test now takes the server's composition and the shared harness. One loss was missed: 28 tests of a route's failing storage kept their expectations and no longer reached their route, as the lookup of the owner before it fails alike. The review found them, and `docs/commit-summaries/commit-summary-316-review-fixes.md` says how they reach it again.

- `operations.test.ts`, `models.test.ts`: the last change and the provenance name the signed-in owner, not the system actor. A new test keeps the system actor for an edit outside a request.
- `validation.test.ts`, `models.test.ts`: an ID that no model can have (`a b`) answers `403`, as the authorization comes before the contract's check, in an installation too. The `400` is still asserted, past the authorization.
- `unreadable-file.test.ts`: the IDs `.` and `..` answer `403` for the same reason, which is a new assertion. The `404` of every handler is still asserted, past the authorization.
- `health.test.ts`: the list of the document's paths is the complete one, with the session, user, access, and event routes. There and in `failure-answers.test.ts` the revision is the harness's.
- `models.test.ts`: "writes nothing while listing or exporting" compares the stored triples and the routes called, not only the number of batches.
- `oidc-routes.test.ts`: the limit on callbacks is the app-api's own 100, not one of two that the harness gave.
- Tests of a `404` for a model that is not stored keep it: the owner holds a grant on the missing model (`grantedButGone`), without which the answer is `403`.

## Comparable places checked

- **Other handlers that read the session or the standing:** those of `access.ts`, `users.ts`, and `session.ts` took the session from `sessionOf` already. `oidc.ts` reads no session: two of its routes are public, and the third, `GET /api/session/oidc/attempts`, answers every admin the same, so the hooks and the guard hold it.
- **Other builds of the app:** `scripts/generate-app-api-client.mjs` builds it with stand-ins for the contract alone, and gave the end users already.
- **Other copies of the cache:** none; the session codes, the attempts, and the limits count or expire, and look nothing up.

## Validation

- `pnpm check`: passed, 392 test files with 5,867 tests passed and 2 skipped, and the 32 performance tests.
- The smoke suite on a fresh smoke stack with Trilibre at `main`, `0c7ab0c`: 169 of 169 steps passed. The GUI flows of the session, single sign-on, the access dialog, the administration of users, the live updates, the templates, the library, and the clipboard: 30 tests passed. The rest of the GUI suite was not run locally; CI runs it.
- The contract: `packages/app-api-client` is current without a change.
- Twenty-one mutations, each caught by a test: the guard taken out; the list of models, the standing, and the event stream answering without a session; a paste that asks no role; a key marked not secret accepted, and the key file ignored; the mail's transport chosen wrongly or not at all; a bootstrap that is not tried again, one that is tried again though misconfigured, and a metamodel that is not started; the limits on the starts and the callbacks lifted; and seven of the cache (a lookup set aside that is kept, one kept while a write runs or is held, one kept from its answer, keys that run together, the users' second of margin, and their time in the wrong unit).
- Not run: the preview was not updated from this branch.

## Known limitations and follow-up

- `server.ts` itself, some twenty lines, still runs in a stack only: the smoke suite starts it.
- A route of a model's content that is declared public by mistake and does not depend on the caller would still answer: the guard cannot tell a wrong declaration from a right one. The reviewed table of the declarations is #322.
