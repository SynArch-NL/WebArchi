# Commit summary: a failed read of the open model is made again at an edit (#607)

When a later read of the open model fails, the workbench says so and reads the model again every 15 seconds (#580). The answer of an edit, or a change that the event stream tells, put its last change into what was read of the model. Until #596 that took the failure away without a read. Since #596 the failure stays, but the 15 seconds began anew at every such change, so a user who goes on working could keep the read from being made. Now the model is read again at once then.

## Scope

- An own edit and a change over the event stream while the open model's later read has failed, in both shells.
- The list of the models in the library has the same rule, as the last change of an edit goes in there too. No other query gets data written into it while something looks at its failure: the session's, the only one left, is written by its own answers.

## Main changes

- `apps/web/src/editing/EditingContext.tsx`: the last change goes only into a query that was read. One whose later read failed is read again instead (`putIn`, with `readAgain`). Its answer brings the last change, and only that answer takes the message away.
- A change that the event stream tells counts as known (`known`), as an open stream tells of every change. So the answer after it has nothing else read again.
- The rule of #596 that kept the failure beside new data, and its condition on what counts as known, are gone, as the data does not change any more while the read has failed.
- ADR-0016 and ADR-0019 say so.

## Choice

**After an own edit, the model's answer has everything of the model read again, once.** Somebody else may have changed something before that edit while the stream was away, and the last change of the edit hides it (found by the fourth review of #596). The second criterion of the issue is worded so now. **Not chosen:** to count an own edit as known, which shows an old state without a sign of it.

## Tests

`apps/web/test/answeredAgain.test.tsx`:

- three tests of a model whose later read fails alone, with an own edit and a change over the stream in the workbench, and such a change in the touch shell: the message stays, the model is read once at the change and once after 15 seconds, nothing else is read as if a change had been missed, and what the answer has read again;
- the test of #596 with an own edit after an outage: what somebody else changed meanwhile shows at the answer of the edit now, and not up to 15 seconds later.

`apps/web/test/keptWaits.test.tsx`: the test of #596 in which another edit is answered while the model's own sheet waits. The sheet goes on waiting, the model is read again, and the list of the models, which no screen shows then, is read when it shows again.

Four one-line changes, each of which fails at least two of them: the last change put into a failed read, no read at the change, everything below the model read with it, and a change of the stream that does not count as known.

## Validation

- `pnpm check` passes: 8,360 unit and component tests (2 skipped) and the 32 of the performance suite.
- Not run: the smoke suite and the GUI suite, which the pull request's CI runs, and the comparison with Archi's images, as nothing is drawn in another way.

## Archi

Nothing ported.

## Known limitations and follow-up

- A change that comes while only the event stream is away is not compared yet (#586), as ADR-0019 says.
