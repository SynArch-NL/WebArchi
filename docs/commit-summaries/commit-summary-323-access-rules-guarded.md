# Commit summary: a one-line change to an access rule fails a test (#323)

## Scope

Issue #323 of the quality review of 2026-12: single lines of security-critical code could be changed without a test failing. This workset adds a test per case of the issue, each shown to fail under the change of one line that the issue names, adds the missing case of the cross-site check to the smoke suite, and writes the rule for access tests into `docs/testing.md`. It changes no runtime code.

`main` moved since the review (#289, #294, #297, #298, #301, #308, #326), so every mutation was first applied to the code as it is on `main` at `71a7082` and run against the tests as they were. The table below says for each one where its line is now, whether a test failed before this workset, and which test fails now.

## Changes

Ten new test files, each a `describe` of its own; no existing test file and no shared helper is changed.

- `apps/app-api/test/cross-site-check.test.ts` (8 tests): a mutation with the session cookie is refused without an `Origin` and without `Sec-Fetch-Site`, and from another origin, for `POST`, `PUT`, `PATCH`, and `DELETE` one by one; with an `Origin` that differs from the own one in the scheme, the port, or the host alone; without an `Origin` when `Sec-Fetch-Site` is anything but `same-origin`; and from another origin that also says `Sec-Fetch-Site: same-origin`. Every refused request is shown to have stored nothing and to have ended no session. The controls: the same requests from the own origin are taken, a read with the cookie is not checked, and a mutation with the bearer header is not checked.
- `apps/app-api/test/last-admin.test.ts` (23 tests): two admins and a user. A demotion to a user or a model admin, disabling, and a deletion of the one enabled admin are refused (`LastAdmin`) while the second admin is disabled, deleted, or demoted, and go through while the second admin is enabled, who then stays. The deletion is reached alone with a tombstone that is stored as enabled, which the store's own writes never leave.
- `apps/app-api/test/oidc-state-spent.test.ts` (4 tests): the provider gives two codes for one authorization request, so the second callback comes with a code that was never exchanged, for the same state, nonce, and PKCE challenge, and is refused for its spent state alone. The control signs in with the second code when it comes first. A callback with another state than the cookie's spends nothing, and another sign-in under way is not spent.
- `apps/app-api/test/session-conditions.test.ts` (17 tests): the authentication over a store of the test's own, with a user that fails one condition each (not stored, disabled, deleted and still enabled, an earlier or a later credential version), for a request and for a response that outlives its request (`holds`), which also ends when the token expires or a password change is required. Through the app: a code mailed before the user was disabled does not sign in, the password of a disabled user answers as a wrong one, and a token of the credential version that the disabled user has now is refused, on three routes, and taken again once the user is enabled.
- `apps/app-api/test/template-mark.test.ts` (9 tests): a real model that its owner alone holds, with an image under the path of a template's first thumbnail, and a second user without a grant. Named as a template, the model is not copied by `POST /api/models { templateId }`, not answered by `GET /api/templates/:id` or its thumbnail route, and not listed, as an ID that is not stored; its owner, whom the authorization of a template's owner lets through, exports, changes, and deletes nothing of it through the template routes; nothing is stored by any of it. The controls do each with a template of the same model. The template rule under the model routes keeps the model closed to the second user and the template open.
- `apps/app-api/test/model-events-held.test.ts` (7 tests): the event route alone, with a check that the test releases. The changes that come while a check is under way are told to nobody before it answers; told in their order after `access` when it passes; never told when it answers no, when the check itself fails, and when the periodic check that no change announced answers no, after which the stream has ended; told without the stream's own change and without those of another model; and held through a second check that a change of the grant asked for meanwhile.
- `apps/app-api/test/grant-to-deleted-user.test.ts` (2 tests) and `apps/app-api/test/break-glass-disabled-admin.test.ts` (2 tests): two neighbours, below.
- `packages/archimate-io/test/unpack-limit-sum.test.ts` (9 tests) and `packages/exchange/test/template-unpack-limit-sum.test.ts` (9 tests): an archive and a template whose entries each stay below the limit and pass it together are refused, with stored and with compressed entries, in both orders; the same entries are read at a limit equal to their sum; entries that the reader skips do not count.
- `tests/integration/smoke-suite.mjs`: the step of the session refusals sends the logout with the cookie three more times through the web: with neither an `Origin` nor `Sec-Fetch-Site`, and without an `Origin` with `Sec-Fetch-Site: cross-site` and `same-site`; each must answer `403 CrossOrigin`. `fetch` adds neither header by itself.
- `docs/testing.md`: the section "Tests of an access rule" with the rule (a real resource of another user in every access test, never an unknown ID alone) and what follows from the review's findings: the control, each check alone, nothing written, a sum over several, and the line changed once. The smoke suite's row of the session refusals names the new cases.

### The mutations

"Before" is `main` at `71a7082` with its own tests: the 1246 tests of `apps/app-api` for a line of the app-api or of `packages/model-rdf`, and the package's own tests for `packages/archimate-io` and `packages/exchange`. "After" names the new file whose tests fail.

| Case | The mutation, as applied | Before | After |
| --- | --- | --- | --- |
| 1 | `apps/app-api/src/access/authentication.ts:320`: `origin === undefined && …` to `\|\|` | survived | killed, `cross-site-check` (3 tests) |
| 1 | `authentication.ts:315`: `DELETE` among the methods that are not checked | survived | killed, `cross-site-check` (5 tests) |
| 2 | `apps/app-api/src/access/store.ts:601`: `other.enabled &&` dropped | survived | killed, `last-admin` (6 tests) |
| 2 | `store.ts:602`: `other.deletedAt === undefined` dropped | survived | killed, `last-admin` (4 tests, the tombstone stored as enabled) |
| 2 | `store.ts:601-602`: both dropped | survived | killed, `last-admin` (12 tests) |
| 3 | `apps/app-api/src/routes/oidc.ts:364`: the spent state not refused (`if (false)`) | survived | killed, `oidc-state-spent` (2 tests) |
| 4 | `apps/app-api/src/routes/session.ts:577`: the code route takes a user with an address, enabled or not | survived | killed, `session-conditions` (1 test) |
| 4 | `session.ts:217`: `user.enabled &&` dropped from `canSignIn`, for the password and the code | killed, by the password sign-in in `users-routes.test.ts` | killed, `session-conditions` (2 tests) |
| 4 | `authentication.ts:305`: `!user.enabled \|\|` dropped | killed, by a test of the user cache in `user-cache.test.ts` (#298) | killed, `session-conditions` (2 tests) |
| 5 | `apps/app-api/src/models/templates.ts:398`: a stored model counts (`triples.length === 0` for no mark), for a new model and the export | survived | killed, `template-mark` |
| 5 | `templates.ts:504`, `:637`, `:680`: the same for the thumbnail, the change, and the delete, one at a time | survived, each | killed, `template-mark`, each |
| 5 | `packages/model-rdf/src/template.ts:88`: the same in `templateMarkOf`, for every route at once | killed, by `GET /api/templates/m1` in `templates.test.ts`, a model in an app without users | killed, `template-mark` |
| 6 | `apps/app-api/src/routes/model-events.ts:339`: `if (still)` to `if (true)` | survived | survives: no test can fail, see below |
| 6 | `model-events.ts:355`: a change is not held during a check | killed, `model-events.test.ts` | killed, `model-events-held` (6 tests) |
| 6 | `model-events.ts:332`: the stream does not end on a failing check | not run | killed, `model-events-held` (4 tests) |
| 7 | `packages/archimate-io/src/read.ts:92`: `unpackedBytes +=` to `=` | killed, by the stored entry of #294 in `read.test.ts` | killed, `unpack-limit-sum` |

The mutation of case 6 that the review names changes nothing that a client can observe, on `main` as at the reviewed commit: a check that fails ends the stream before the held changes are looked at, and `send` writes nothing once the stream has ended, so the changes are dropped with or without the condition. Two lines guard the same thing and no test can reach the second one alone. For a single check, what the promise of ADR-0019 rests on is that changes are held during it and that a failing check ends the stream; each of those lines fails tests when it is changed. That does not hold for a check that is queued behind one under way: a change held by the first check is told when that one passes, before the queued check answers, also when it came after the grant was taken away. No test here guards that order; it is #383 (corrected in the review of the pull request, which found it).

Three first runs reported a mutant as killed by a test that has nothing to do with it (a test that timed out under the load of other runs, and the test under "Known limitations"); each was run again and survived.

### Neighbours of the same kind

Found by changing the lines next to the review's and running the tests, again before and after:

| The mutation | Before | After |
| --- | --- | --- |
| `authentication.ts:320`: `Sec-Fetch-Site: same-origin` counts beside another `Origin` | survived | killed, `cross-site-check` |
| `authentication.ts:320`: every `Sec-Fetch-Site` but `cross-site` counts, `same-site` and none included | survived | killed, `cross-site-check` |
| `authentication.ts:304`: a deleted user keeps the session (`deletedAt` dropped) | survived | killed, `session-conditions` |
| `authentication.ts:399`, `:400`, `:402`: a stream goes on for a deleted user, a disabled user, a user bound to a password change, one at a time | survived, each | killed, `session-conditions`, each |
| `templates.ts:504`, `:637`: the thumbnail and the change with no check at all | survived | killed, `template-mark` |
| `apps/app-api/src/routes/access.ts:87`: a grant is given to a deleted user | survived | killed, `grant-to-deleted-user` |
| `apps/app-api/src/access/local-login.ts:35`: the break-glass holds for a disabled admin | survived | killed, `break-glass-disabled-admin` |

The last one changes the answer only (`403 LocalLoginOff` becomes `401`): a disabled user signs in nowhere, as `canSignIn` refuses it after.

Killed before, and now by the new tests too: the credential version dropped from the authentication (`authentication.ts:306`, `:401`); the template rule that reads every model (`apps/app-api/src/access/authorization.ts:84`); the query's state not compared with the cookie's (`oidc.ts:339`); a disabled user signing in through the provider (`oidc.ts:390`, not covered by a new test); `templates.ts:398` and `:680` with no check at all, which the existing tests kill with the ID of a deleted template; and the sum of a template's entries (`packages/exchange/src/template/template.ts:206`).

## Archi source files

None: nothing is ported.

## Validation

- Targeted: the ten new files pass, 90 tests. Every mutation of the tables was applied once, alone, and the tests run; the file was restored after each.
- `pnpm check` passed: the generator check, typecheck, lint, formatting, the documents, the architecture rules, 4507 unit tests with 2 skipped, and the 20 performance tests.
- On a fresh smoke stack with HealthyData at `main` `f6071c6` (`pnpm healthydata:check` confirmed it): `pnpm smoke:integration` passed, 163 of 163 steps; the step of the session refusals answers `403 CrossOrigin` four times and `204`.
- Not run: the GUI suite, which no part of this change touches and which CI runs on the pull request; the preview rollout, as no runtime code changes.

## Known limitations and follow-up

- Case 6, the condition of `model-events.ts:339`, stays without a test that fails when it changes, for the reason above. Making it testable would mean removing one of the two guards, which is a change to runtime code and outside this issue.
- The repository runs no mutation tool: the tables are one run by hand, and say nothing of lines outside them.
- Seen while running the mutations and in the review, outside this issue and not changed here, each with its issue: a test of `apps/app-api/test/failure-answers.test.ts` ("logs the refusal of a code to verify an address without the address, as it is stored") expects the answer not to contain `550`, and fails when the timestamp of the answer holds those digits (#384); `setEnabled` of the access store takes a tombstone and would store it as enabled, which no route does today (#385); and an event stream tells `deleted` at once also while a check of the caller's access is under way, and tells a change that came after the caller's grant was taken away when a check was already under way (#383).
