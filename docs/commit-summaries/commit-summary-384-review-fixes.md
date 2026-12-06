# Commit summary: the review fixes of the mail tests that no longer fail on the clock

Refs #384.

## Scope

The review of pull request #418 (reviewer angles, then a second agent that tried to refute every finding; posted as a comment review on `b618d43`). Two candidates were found and both stand after the refutation, each P3; none was refuted. Both are fixed here. Tests and documents only; no runtime code changes.

## Fixed

- **The frame filter dropped more than frames** (`apps/app-api/test/logged-error.ts`): `loggedError` dropped every indented stack line that began with `at`, so a server's answer written into a stack as `    at <answer>` left the line the tests search while the real logger wrote it. The filter now drops only lines in the runtime's frame form, `    at <function> (<path>:<line>:<column>)` or `    at <path>:<line>:<column>`; any other line that begins with `at` stays and is searched.
  - New `apps/app-api/test/logged-error.test.ts`: a stack with frames in both forms, a frame without a place (`at async Promise.all (index 0)`), and two lines that only look like frames (a server's answer with an address): the two frames go, every other line stays, and the line holds no path of a frame. A second test pins that `time`, `pid`, and `hostname` are left out and the error's own fields kept.
- **The summary concluded more than its mutation showed** (`commit-summary-384-mail-tests-not-on-clock.md`): it said that the frame filter hides no leak in a stack, from a mutation that put the server's response on a line the filter keeps; its known limitation said that a dropped line cannot hold the server's text, which held for the runtime's frames only. Both statements are corrected there, with a pointer to this summary.

## Not fixed

None.

## Validation

- Mutations, each failing and passing again when reverted:
  - the review's mutation, `reducedMailError` appending the server's response to the stack as `    at <response>`: 13 tests of `mailer.test.ts` fail (the twelve refusal cases and the hostile-error test); before this fix all 19 passed;
  - the old filter (`/^\s+at /`) in `loggedError`: the helper's stack test fails;
  - a filter that drops no line: the helper's stack test fails.
- A probe on a real error thrown after an `await`: its frames (two in the path form, one `node:internal` frame with a function) are all dropped, the message stays.
- Targeted: `logged-error.test.ts`, `mailer.test.ts`, `graph-mailer.test.ts`, and `failure-answers.test.ts` pass (144 tests).
- `pnpm check`: passed (358 test files, 5198 tests passed, 2 skipped; the scripts' 20 tests).
- No smoke run: tests only, no runtime code changed; no HealthyData commit used.

## Known limitations

- A line that a server's text writes into a stack in the runtime's exact frame form (`    at <text> (<text>:<digits>:<digits>)`) is still dropped and not searched. No source file sets an error's stack today, and the mail errors are built without the server's text (`reducedMailError`), so this needs a deliberate frame-shaped leak.
- The Graph mailer's path has no test that searches the raw log line of a route without the helper, as `failure-answers.test.ts` does for SMTP; with this fix the helper no longer hides a leak there, so none is added.
