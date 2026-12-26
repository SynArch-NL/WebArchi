# Commit summary: the review fixes of the app-api that builds only with end users (#316)

Refs #316, pull request #558. It builds on `docs/commit-summaries/commit-summary-316-end-users-required.md`.

## Scope

The findings of the agent's own review of pull request #558: ten candidates, of which none was refuted and two pairs were one finding each, so eight findings (two P2, six P3). All eight are fixed. Nothing changes for a signed-in user, and the contract does not change.

`main` was merged into the branch first, which brings pnpm 12.30.1 (#552).

## Findings and what changed

- **The four routes that make a model or a template stored one without an owner for a request without a session** (P2, two candidates). `POST /api/models`, `POST /api/models/import`, `POST /api/templates`, and `POST /api/templates/import` take the session first, before the file and before any service (`apps/app-api/src/routes/models.ts`, `templates.ts`). `ownerGrant` (`apps/app-api/src/compose.ts`) fails without a user instead of leaving the grant out. Nothing outside a request came there: the installer stores its models itself, and the bootstrap gives owners to the models that have none. Only a route declared public by mistake would have shown it.
- **28 tests of a route's failing storage no longer reached the route** (P2, two candidates), as the hooks look the owner up in the same storage and answer their own failure alike. All 28 reach it again, and show it: the harness lists the requests that reached a handler (`handled`, `apps/app-api/test/operations-app.ts`), and a case that a hook answers fails.
  - `failure-answers.test.ts` (26): the failing delete of a model has an app of its own, as the app keeps no role for a while after it, which every later case then met. Every failure of a route in the file is held to have reached it (`expectRouteFailure`), also the cases that never lost it.
  - `operations.test.ts` and `model-lifecycle.test.ts` (one each): the owner is looked up while Trilibre still knows the client, and the client is refused from then on. The second no longer runs without any certificate, with which no user can be read; its title says so.
- **No test failed when a paste without a session could copy from every model** (P3). The routes of the operations take the session themselves (`apps/app-api/src/routes/operations.ts`), as the event stream does, and `no-session.test.ts` has them in its table, beside the four routes above.
- **No test held the settings of the first admin that `start` passes on** (P3). A test in `compose.test.ts` starts the app-api three times on one storage: the first admin has to change the password; another password in the file changes nothing at a restart; and it is set with `WEBARCHI_BOOTSTRAP_ADMIN_RESET`.
- **What a test may give in place of the app-api's own parts was listed incompletely** (P3): ADR-0016 and the comment of `Substitutes` name them all, and `docs/testing.md` those that the harness gives.
- **Two statements of the first commit summary were wrong** (P3 each) and are corrected there: `oidc.ts` reads no session, and some expectations changed because the tests take the server's composition, not because of the signed-in user. Its claim that no assertion was dropped missed the 28 tests, and its line on the handlers of `models.ts` and `templates.ts` missed the four routes; both say so now.
- **The header of the one cache said that the access data keeps the users for a few seconds** (P3). It says who makes each cache and for how long: the authentication the users for 30 s, the access data the roles for 5 s. The header of `lookup-cache.test.ts` too.

## Comparable places checked

- **Other fallbacks to the system actor:** the provenance and the last change name it for an edit outside a request, which stays (`requestActor`). The deletion of a model and of a template answer nothing that depends on the caller, so a declaration made public by mistake would let them run, also with the hooks and the guard in place, as both let a public route pass. That is the known limitation of the first summary, which the reviewed table of the declarations is for (#322).
- **Other tests that the conversion took away from their route:** every request of the app-api's suite was recorded with whether it reached its handler, on the commit that the pull request started from and on the branch. Before the fixes the 28 cases differed, and no others. After them no test with a fixed list of requests differs but for two requests for a route that does not exist, whose `404` the hook gives (#295), and the tests whose titles changed, which were read by hand. No answer differs.

## Archi

Nothing ported.

## Validation

- `pnpm check`: passed, 392 test files with 5,875 tests passed and 2 skipped, and the 32 performance tests.
- **Mutations,** nineteen, each caught. The session not taken in each of the four routes; the grant left out again; a paste without a session, and one of anyone, that copies from every model. A refused read answered as `StoredModelInvalid` in `templates.ts`, `reader.ts`, and `operations.ts`: 4, 10, and 13 tests fail, as before the conversion, where 0, 0, and 5 did at the review. No role kept, so that the hooks fail first: 34 tests fail. The owner not looked up first, in each of the three files, and the delete in the shared app. The reset of the first admin always and never, and the password to change never and always.
- Not run: the smoke suite, which runs in the pull request's CI, so no Trilibre commit was tested in this round (`main` was `0c7ab0c` at the first commit). The preview was not updated from this branch.

## Findings not fixed

None.

## Known limitations and follow-up

- None beside those of the first summary.
