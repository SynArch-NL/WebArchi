# Commit summary: the review fixes of a failed read of the open model (#607)

The own review of [the change](commit-summary-607-failed-read-of-the-model.md) had three findings (1 P2, 2 P3), none refuted, all fixed here. The first two have one cause: the last change of an edit no longer went into the model whose read had failed, and two places go by it.

## Findings

1. **While the model's read failed, the Validator did not say that the model has changed since, and said so wrongly after the next Validate** (P2). Fixed: the last change goes into the model beside the failure again, as since #596, and the model is read again as well. The change is smaller for it.
2. **A stream that connected again meanwhile had everything read again, also for a change that it had told itself** (P3). Fixed by the same: `hello` finds that last change.
3. **No test held that a read that began before the edit is started again** (P3). One does now: its answer would tell of the state before the edit, and hide what somebody else changed before it.

## Tests

`apps/web/test/answeredAgain.test.tsx` has three more: a read of the model that is under way as an edit is stored, a stream that connects again with the change that it told, and the Validator's sentence. Six one-line changes, each of which fails at least one test: the failure taken away, no read, a read under way that is left to end, everything below the model read with it, the last change kept out of the model, and a change of the stream that does not count as known.

## Validation

- `pnpm check` passes: 8,368 unit and component tests (2 skipped) and the 32 of the performance suite.
- Not run: the smoke suite and the GUI suite, which the pull request's CI runs.

## Archi

Nothing ported.

## Known limitations and follow-up

- When changes come faster than the model can be read, each starts the read again, and the message stays until they pause. A read from before a change would show the state before it.
- The change of #586, as in the first summary.
