# Commit summary: the access matrix has a reviewed oracle, and its permitted calls answer 2xx (#322)

Refs #322: the first of a few pull requests. The split of the smoke suite into modules with their own context, the read smoke's label oracle, and the shared module of the measure scripts follow.

## Scope

- The 401/403 matrix of the smoke suite took its expected answer per route and role from the declaration (`x-access`) in the running app-api's own OpenAPI document. A declaration loosened by mistake was enforced and expected alike, and nothing failed.
- It counted a permitted call as correct on any status but `401` and `403`. Many permitted reads were `404` by construction, one that answered `500` passed, and permitted mutations were not made at all.
- A comparison of a duration with the budget that had already aborted the same call could not fail, and an assert inside a `finally` took the place of the step's real error.

## Changes

- **The reviewed table,** `apps/app-api/test/access-table.ts`: the 66 routes in ten groups by who may call them, each route with its reason, and each group with the declaration that its routes make. It is written by hand and never generated from the app.
- **Its check in `pnpm check`,** `apps/app-api/test/route-table.test.ts`: the declarations of the committed OpenAPI document equal the table's; the router's routes, the hidden one included, equal its rows; and the comparison finds every other declaration of every route, a route without a row, a row without a route, and a second row. It replaces the test of `apps/app-api/test/authorization.test.ts` that every operation has some declaration, which the comparison includes.
- **The matrix,** `tests/integration/access-matrix.mjs`, in two steps. A role that the table keeps out gets `401 Unauthenticated` or `403 Forbidden`, by status and code; its call names the matrix model in the body too where the route takes it from there (`POST /api/templates`), as a body without a model is refused whoever sends it. A role that it lets in makes the route's call of the new `tests/integration/access-calls.mjs` with real IDs and gets the 2xx listed there.
- **The permitted calls:** the mutations are made too, on what the matrix makes for them (a guest user, models, templates, grants) and takes away again, or as dry runs. A call that ends the caller's session is followed by a new sign-in. Four routes are exceptions with their reason and status: `POST /api/session/code` and `POST /api/session/code/verify` (`400`), and `GET /api/session/oidc/start` and `GET /api/session/oidc/callback` (`303`).
- **The matrix model** is imported from a small file with two related concepts, a property, and a view, and gets an image, and its template a thumbnail, so that every read has something to answer.
- `scripts/lib/access-matrix.test.mjs` runs the matrix without a stack, over an app that answers as told. It replaces `scripts/lib/access-expectations.mjs` and its test, whose oracle followed the declaration.
- **The budgets:** `withinBudget` of `scripts/lib/smoke-runner.mjs` makes the abort itself say which call took more than its budget. It takes the place of the four comparisons that could not fail, in `smoke-suite.mjs` and `read-smoke.mjs`.
- **The clean-ups:** `withCleanUp` of the same module leaves the error of the work in its place and names the clean-up's after it. The thirteen `finally` blocks of `smoke-suite.mjs` that delete or unlink what a step made use it, and the one of `operations-smoke.mjs`. Most of the changed lines of `smoke-suite.mjs` are the indentation of those blocks.
- The floor of passed steps goes from 153 to 154, for the step that was added.
- ADR-0016 records the table, ADR-0021 and `AGENTS.md` ("The checks behind the rules") name it, and `docs/testing.md` says how a route gets its row and its call.

No declaration changes. The table agrees with all 65 declarations of the OpenAPI document and with the hidden route.

## Archi

Nothing ported.

## Validation

- `pnpm check` passes: 5,862 unit tests in 389 files (2 skipped) and 32 performance tests. An earlier run on a loaded machine had one timeout of 5 s in `apps/app-api/test/reader.test.ts`, which this change does not touch; it passed alone and in the full run after it.
- The smoke suite passes on a fresh smoke stack with Trilibre at `0c7ab0c` (`origin/main`): 170 of 170 steps. The matrix made 230 refused calls in 2.5 s and 232 permitted ones in 21 s.
- **A loosened declaration,** in a disposable copy: `GET /api/models/{modelId}/tree/{folderId}/label-preview` from `editor` to `reader`, with the OpenAPI document and the client generated again. Of the 1,636 tests of the app-api, only the new comparison failed. Without generating it again, the check of the generated client fails.
- **A permitted read that answers `500`,** in the same copy: the read of the model tree made to throw. The matrix, run against the app over Trilibre in memory, failed for the reader, the editor, and the owner, and the refusals failed for the loosened label preview.
- Not run: the GUI tests, as nothing of the app-api or the web changes, and the measure scripts, which are untouched.

## Known limitations and follow-up

- The table holds one requirement per route. It does not show that a template's ID under the model routes follows the template rule, nor a model that a body names beside the path (ADR-0021); tests and smoke steps of their own hold those.
- The refusals are judged by their answer, not by what is stored after them.
- `finally` blocks and copied helpers of the measure scripts, and what is left of #322: the later pull requests.
