# Commit summary: the review fixes of the access-rule tests (#323)

## Scope

The fixes of the Claude review of pull request #379, round 1: the full form, with a reviewer for correctness and one for the tests and documents, and a refutation of every candidate after. Nine candidates; eight findings held (two P2, six P3) and one was merged away as the duplicate of another. Six lead to a change here, one is settled by a record on the issue, and the defects they found in runtime code on `main` are issues of their own (#383, #384, #385). This workset changes tests and documents only, no runtime code.

## Changes

1. **The order of a replay and a queued check is not called guarded** (`correctness-1`, P2). An event stream tells a change that came after the caller's grant was taken away when a check was already under way: the first check's held changes are told before the queued check answers. That is runtime code on `main` and is #383.
   - `docs/commit-summaries/commit-summary-323-access-rules-guarded.md` said that what the promise of ADR-0019 rests on is guarded. That statement was wrong for a queued check and is corrected there: it holds for a single check, and the order with a queued check is #383.
   - The last test of `apps/app-api/test/model-events-held.test.ts` no longer asserts that the change of the first check is told before the second check answers, so that the fix of #383 may tell it later or not at all. It asserts what the promise needs: the change that came during the second check is never told, and the stream ends with `access`. Its title says so. No test of the wrong order is added.
2. **`deleted` told at once during a check** (`correctness-2`, P3): the same function and the same fix as the first, so the same issue, #383, linked from the first summary's known limitations. No test pins it.
3. **The discoveries link their issues** (`tests-docs-1`, P2; `tests-docs-setenabled`, P3). The last bullet of the first summary's known limitations names an issue for each: #383 (the stream), #384 (the test of the refused code mail in `failure-answers.test.ts`, which fails on the clock about once in 330 runs of the file), and #385 (`setEnabled` of the access store takes a deleted user). None is fixed here: each is its own issue.
4. **A Host with a port** (`tests-docs-3`, P3). `apps/app-api/test/cross-site-check.test.ts` gets a test (9 tests now) in which the app is reached at a host with a port: an `Origin` of the same host without the port, on another port, on port 80, on a port that begins with the same digits, and with another scheme is refused for a `PATCH` and a `DELETE`, nothing is stored and the session holds; the control takes both from the host with its port. The refusal's message names the own origin with its port.
5. **Two titles of the spent state** (`correctness-3`, P3; its duplicate `tests-docs-4` merged into it). In `apps/app-api/test/oidc-state-spent.test.ts`, "is spent in its own app only, and another state is not" is now "leaves the state of another sign-in under way unspent" (the test has one app), and "is not spent by a callback that the provider refused, nor by one with another state" is now "is not spent by a callback with another state" (the test sends no refused callback). The refused case is not added: that path clears the state cookie, so a client cannot come back with the state.
6. **Where the rule of a real resource applies** (`tests-docs-5`, P3). In `docs/testing.md`, "Tests of an access rule", the first rule is for a test of a rule that decides by the resource that a request names, and says that a rule without a resource has no such case; the closing paragraph names which test file shows which practice instead of calling all of them examples of each.

### The mutation of the port

| The mutation, as applied | Before this workset | After |
| --- | --- | --- |
| `apps/app-api/src/access/authentication.ts:317`: the own origin from `request.hostname` instead of `request.host` | survived (`cross-site-check`, 8 of 8 pass) | killed, `cross-site-check` (1 test) |

The two mutations of case 6 that the first summary lists as killed were run again against the changed test: a change that is not held during a check fails 6 tests of `model-events-held`, and a stream that does not end on a failing check fails 4, as before.

## Not changed

- **`Closes #323` while the mutation of `if (still)` survives** (`tests-docs-2`, P3): the mutant is equivalent, as the first summary argues, and the review confirmed it by reading and by a run. The first acceptance criterion stands on the issue, so the equivalence is recorded there in a comment; nothing in the diff changes for it, and `Closes #323` stands.
- The defects of #383, #384, and #385: outside this issue.

## Archi source files

None: nothing is ported.

## Validation

- Targeted: `cross-site-check.test.ts`, `model-events-held.test.ts`, and `oidc-state-spent.test.ts`, three runs, 20 of 20 tests each time. The mutations above were applied once each, alone, and the file restored after.
- `pnpm check` passed, after the last change: the generator check, typecheck, lint, formatting, the documents, the architecture rules, 4508 unit tests with 2 skipped, and the 20 performance tests.
- Not run: the smoke suite and the GUI suite, as nothing that they run changed in this workset (three unit test files and two documents); the smoke run of the first workset, with HealthyData at `main` `f6071c6`, stands. No stack ran here, so no HealthyData commit of its own. No preview rollout, as no runtime code changes.

## Known limitations and follow-up

- #383: what a stream tells during a check that is queued behind another, and `deleted` during a check. Its fix adjusts the last test of `model-events-held.test.ts` when it tells the first check's change later or not at all.
- #384: the test of the refused code mail that fails on the clock.
- #385: `setEnabled` and a deleted user.
