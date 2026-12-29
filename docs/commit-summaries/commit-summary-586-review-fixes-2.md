# Commit summary: the second review of what the event stream missed (#586)

The agent's own review of the fixes of pull request #652 ([the summary of those](commit-summary-586-review-fixes.md)): two P3 findings, both seen in a test, none refuted. Both are fixed.

- **An own edit that was answered just after the model could be read again was not in doubt.** The doubt of #607 went by whether the last read of the model had failed. Once the answer was there, but not compared yet, an own edit became known and hid a change of someone else that no stream had told. The doubt now lasts until an answer that came after the failure is compared: `KnownChange` counts the failed reads, and an answer that is compared says how many came before it. The comparison in `EditingContext.tsx` goes by the same count, in place of a mark that each failure took away, so that a failure and its recovery between two draws count as well.
- **A last change that was compared while the stream was open did not become known,** so each later failure of the model's read had everything read again for the same change. What is compared is known now, with a stream or without one, as ADR-0019 says. The exception was there for an answer whose read began before what the stream told. Such an answer costs one more read of everything and hides nothing, and it does not come up: a read of the model that is under way when the stream tells of a change begins again.

ADR-0019 says until when the doubt lasts.

## Tests

- `knownChange.test.ts`: an edit in doubt again after a `hello`, one that counts again after the comparison, an answer from before the last failure, and the count of a real query between its answer and the comparison; an answer compared while the stream is open is known, and one from before what the stream told hides nothing.
- `answeredAgain.test.tsx`: a change that no stream told has everything read again once, however often the model's read fails.
- Each of these changes to the code makes at least one test fail: no doubt after a failed read; an answer that does not count while the stream is open; the failures counted at the comparison and not at the answer; and failures that are never settled.

## Validation

- `pnpm check` passes, with `main` at `d70b5544` merged in: 8,956 unit and component tests (2 skipped) and the 32 of the performance suite.
- Not run: the smoke suite, which the pull request's CI runs on the head with the whole GUI suite. It passed before the review fixes (Trilibre `fd524bf`).
