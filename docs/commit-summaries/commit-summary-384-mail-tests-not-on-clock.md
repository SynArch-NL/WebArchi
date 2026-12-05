# Commit summary: the tests of a refused mail no longer fail on the clock

Closes #384.

## Scope

Tests of the app-api that make sure a refused mail leaves nothing of the mail server's answer in an answer or a log line searched the whole text for a short digit string, the status code `550` or the code `123456`. The whole text also holds what the app-api or the logger adds of its own: the answer's `timestamp`, and the log line's `time`, `pid`, and `hostname`, and the frames of each stack. When one of them held the digits, the test failed with no leak, as it did in a full run when a timestamp's milliseconds were 550 (about once in 330 runs of the file for the answer's three cases).

The tests now search only what can carry the server's text, and the two tests that search for `550` run at a time that holds it. Not included: the error shape and the logger's fields themselves; no runtime code changes.

## Changes

- **`apps/app-api/test/failure-answers.test.ts`**, "logs the refusal of a code to verify an address without the address" (three cases): the answer is made with the clock at a millisecond 550 (only `Date` faked, for the request); the test checks that the `timestamp` does end in `.550Z` and searches the answer without its `timestamp` for `550`. The search for `mx7.internal` stays on the whole body.
- **`apps/app-api/test/logged-error.ts`** (new): `loggedError`, the line that the real logger writes of an error, as the routes log it, without the fields the logger writes on every line (`time`, `pid`, `hostname`) and without the frame lines (`    at ...`) of each stack. The first line of a stack, which repeats the error's message, stays, so a message that leaked into a stack is still found.
- **`apps/app-api/test/mailer.test.ts`**: its own `logged` is replaced by `loggedError`. "keeps no field of an error that is not in the form of its kind" logs at a time whose epoch milliseconds end in `123456550`, the code and the status code that the line must not hold. The refusal tests of the same file searched the whole line for `123456` too; they use the same helper.
- **`apps/app-api/test/graph-mailer.test.ts`**: a comparable place that the issue did not name. Its `logged` searched the whole line for `123456` (in `NEVER_LOGGED`), which a `time` or `pid` can hold; it now uses `loggedError`, in lower case as before.
- The other absence checks of the app-api's tests were looked at: the rest search for texts that a timestamp, process, host, or frame cannot hold (addresses, host names, words), or for texts of at least eight characters (`request-log.test.ts`).

## Validation

- Reproduced first: with the clock fixed at a millisecond 550 and the old assertions, the three cases of `failure-answers.test.ts` and the hostile-error test of `mailer.test.ts` failed on the timestamp (`"time":...550`).
- Mutations, each failing the tests and passing again when reverted:
  - the answer searched whole again for `550`: the three cases fail;
  - the session route sending the server's status code in the answer (`required.level: "550"`): the three cases fail on the new assertion;
  - `loggedError` returning the raw line, or keeping `time`: the hostile-error test fails on `123456`;
  - `reducedMailError` appending the server's response to the stack of the error it builds, on a line of its own: the hostile-error test fails on `550`, the refusal tests of `mailer.test.ts` and `failure-answers.test.ts` on parts of the address. This shows only that a line the filter keeps is searched: the same response appended as an indented `at` line was dropped by the filter and passed `mailer.test.ts` (corrected after the review, `commit-summary-384-review-fixes.md`).
- Targeted: `failure-answers.test.ts`, `mailer.test.ts`, and `graph-mailer.test.ts` pass (142 tests).
- `pnpm check`: passed (357 test files, 5196 tests passed, 2 skipped; the scripts' 20 tests).
- No smoke run: tests only, no runtime code changed; no HealthyData commit used.

## Known limitations

- A frame line of a stack is not searched. A frame that the runtime writes names a place in the code and cannot hold the server's text, but the filter of this commit dropped every indented line that begins with `at`, so a server's text written into a stack in that form was not searched either (corrected after the review: the filter now drops only lines in the runtime's frame form, `commit-summary-384-review-fixes.md`).
