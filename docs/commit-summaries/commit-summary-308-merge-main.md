# Commit summary: `main` merged into the failures that are logged (#308)

## Scope

`main` at `a45e42c` is merged into the branch of pull request #366, so that the pull request can merge: since the branch was made, `main` got the table of own versions (#304), the small defects of the web app and the diagram engine (#328), and the IDs and files that the readers cannot handle (#326). A merge, not a rebase.

## The conflict and its resolution

One conflict, in `docs/adr/0014-operations-api.md`, in the table of an operation's answers: #326 added a row for `400 InvalidObject` (a new object with an ID that no object may have) directly above the row of `400 ValidationFailed`, which this branch had reworded (the violations are HealthyData's, the message the app-api's own). Both are kept: the new row of `main`, then this branch's wording of the row below it.

## What was checked in what merged by itself

- `apps/app-api/src/app.ts`: `main`'s router option for the length of a path parameter and this branch's error handler are both there.
- `apps/app-api/src/models/operations.ts` and `apps/app-api/src/routes/model-events.ts`: the refusals that #326 added (`InvalidObject` for an ID, `404 ModelNotFound` for a model ID that is none) are sent as the other refusals of their routes are; the test over the sources, which fails for an answer from 500 up that is written by hand, passes.
- `apps/web/src/health.ts`: since #328 the web reads the state and the duration of a dependency and no `detail`, which this branch takes out of the health answer; the web's old test file that fed a `detail` is gone with #328.
- `docs/adr/README.md`, `docs/development-agreements.md`, `docs/testing.md`: the rows and sentences of both sides are there once.

No Archi source is involved.

## Validation

- Where the two sides meet: `failure-answers.test.ts`, `unreadable-file.test.ts`, and `request-log.test.ts` of the app-api, 173 tests passed.
- `pnpm check` and the smoke suite on the merged tree: see the pull request's description for the run after this commit; the results are recorded there, as this summary is part of the commit they ran on.

## Known limitations and follow-up

- None from the merge.
