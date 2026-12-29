# Commit summary: the second review fix of a failed read of the open model (#607)

The external review of [the change](commit-summary-607-failed-read-of-the-model.md), with [its first review fixes](commit-summary-607-failed-read-of-the-model-review-fixes.md), had one finding (P2), which was right and is fixed here.

## Finding

**A change that the event stream tells after an own edit hid one that was missed before it.** Somebody else changes the model while the stream is away and the model's read fails; the user edits, which does not count as known; the stream comes back and tells of a later change. That one counted as known without a condition, so the answer of the model found nothing missed, and the view and the panels kept their content from before the first change. A change of the stream now counts as known only when the last change before it was known (`apps/web/src/editing/EditingContext.tsx`). ADR-0019 says so.

## Tests

`apps/web/test/answeredAgain.test.tsx` has one more: an own edit, then a later change over the stream, while the model's read fails; the view is read again once the model is answered. It fails when the change counts as known without the condition. The other six one-line changes of the first review fixes still fail a test each.

## Validation

- The tests of the live updates, the kept reads, and the answer after a failure pass (143), with the type check and the linter on the changed files.
- Not run: the whole of `pnpm check` after this fix, the smoke suite, and the GUI suite, which the pull request's CI runs.

## Archi

Nothing ported.

## Known limitations and follow-up

- As in the first review fixes.
