# Commit summary: the own review of the review fixes for addresses that cannot name an ID (#489)

## Scope

The own review of the fix commit `f34758f` of pull request #496, which changes the text that a reader shows for a refused `.` or `..` ID. The coordinator read the diff of `packages/app-api-client/src/` and `apps/web/src/api/queries.ts`, and the tests. This summary records the review; it changes no code.

## Review and outcome

No finding.

- `createAppApi` takes `describeUnaddressable` and passes it to `refuseDotSegments`, so the refusal is still made before the request is built. Only its message changes.
- The web gives the catalogue text `app.unaddressableId` through `i18next`. The text is looked up when a call is refused, not when the client is made, so the catalogue is loaded by then.
- Without the option the client keeps its English message for its other callers (the scripts and the tests), and a test covers the option.
- The two new tests of a view answered with `500` check that the usual message stays, in both shells.

## Validation

- The fix agent's full check at `f34758f` passed.
- HealthyData: no stack ran in this review. The branch's smoke run used `7befee5`.

## Known limitations

As in the review-fixes summary: `pathSegment` keeps its English message. It takes only the IDs of models and templates, which the app-api never makes `.` or `..`.
