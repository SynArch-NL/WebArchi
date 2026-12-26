# Commit summary: the second review's fix of the shared model queries (#315)

## Scope

The agent's second review of pull request #579 looked at the fixes of the first one (`dfce0b2`). It left one finding, fixed here. Only texts change: a comment, the title of a test, and documents.

## The finding

- **In a compound the log does not say which operation's read failed, though the texts said that it does** (P3). The stack of the client's error keeps ten frames, the default of Node. In a compound the way from the client to the queries takes most of them, so the builder of the operation is cut off. An edit of one operation and a read of a route reach theirs. The comment in `apps/app-api/src/models/storage-failure.ts`, ADR-0015, the title of the test in `failure-answers.test.ts`, and the first round's summary say so now.
  - Not done: a longer stack for the whole process (`Error.stackTraceLimit`). The line names the call that failed and the request, which is enough to find a Trilibre that does not answer.

## Validation

- `failure-answers.test.ts`, `pnpm docs:check`, and the format check pass. The full check of the first round holds, as no code changes.
- Not run: the smoke suite, which runs in the pull request's CI.

## Follow-up

- None from this round.
