# Commit summary: the third review of what the event stream missed (#586)

The agent's own review of the last commit of pull request #652 ([its summary](commit-summary-586-review-fixes-2.md)): two P3 findings, both seen in a test, none refuted. Both are fixed.

- **An answer about the model that found an own edit known kept it known for good.** When the stream tells of the user's access, the own edits since the last change that it told are not known any more, as it may have dropped a change before them. Since the commit before, every answer that was compared took away what that goes back to, also one that found no difference and had nothing read again. Now an answer makes a change known only when it finds another one, after which everything is read again, or when nothing was known yet (`KnownChange.answered`).
- **No test held that a failed read of the model counts when the next one is answered before the failure is drawn,** which the commit before gave as the reason to go by the count of failed reads. One does now.

An answer that finds no difference no longer ends the doubt of #607 either: from an own edit in doubt on, only a comparison makes a change known, as the header of `knownChange.ts` says. That costs at most one more read of everything.

## Tests

- `knownChange.test.ts`: an own edit, an answer that finds it known after a failed read, and an `access` after which the next `hello` finds that changes may have been missed.
- `missedChanges.test.tsx`: a read of the model that fails and one that is answered between two draws; what somebody else changed shows. It fails with the mark that the comparison went by before.

## Validation

- `pnpm check` passes: 8,958 unit and component tests (2 skipped) and the 32 of the performance suite.
- Not run: the smoke suite, which the pull request's CI runs on the head with the whole GUI suite.
