# Commit summary: the review fixes of the GUI checks after the reads (#466)

## Scope

The fixes of the agent's own review of pull request #472 (issue #466). The review kept five findings after its refutation and refuted one candidate (the check of `acceptance.spec.ts` left unchanged, a duplicate of the missing link to #473 below). All five are fixed; only tests, their helpers, and documents change.

## Changes

- **The drag after the lost answer waited 400 ms for the view's freeze to end** (`tests/gui/specs/quick-edits.spec.ts`, "an edit whose answer is lost…"). After an edit whose outcome is not known, the view takes no change until a read that began after it is shown; the flow released the held read, waited `afterTheReads()` (the read answered, then the 400 ms of `ANSWER_DRAWN_MS`), and dragged Client at once, so a page slower than 400 ms to show the read failed correct code. The drag is now `dragOnceTaken`: nothing on the screen says when the freeze ends, so the drag is pressed again until the view takes it. A press on a frozen view only selects and its release ends no edit, so a drag that the view did not take changes nothing; a drag is tried again only while Client is still where it was before the first, so a drag shown late is not made twice. The comment of `ANSWER_DRAWN_MS` in `tests/gui/support.ts` and the paragraph of `docs/testing.md` now say that the guard serves a check, not a next action, which waits for its state itself.
- **A dry run counted as a write** (`tests/gui/support.ts`, `editingRequest`). A reconnect and a delete first send the operation with `dryRun` in its body, which no read follows; a flow that waited after one would have waited out the timeout. A request to the operations route with `dryRun: true` in its body is now no write.
- **A failed view read counted as the read after the last write** (`readsAfterEdits`). A read that failed, or was answered with an error, ended the wait before the retry that shows what is stored. Only a read answered with success (seen in the page's `response` event, which comes before the request finishes) now counts.
- **The follow-up had no issue** (`docs/commit-summaries/commit-summary-466-gui-checks-wait-for-reads.md`, known limitations): the check before `settled()` in `acceptance.spec.ts` and `quietOf`'s 300 ms are issue #473, which the first summary and the pull request now name. That summary is corrected there, since the link was missing.
- **The paragraph of `docs/testing.md` was looser than the helper:** it now says a read that started after the last write *ended*, answered with success, and that a dry run counts as no write.

## Validation

- One smoke run on a fresh smoke stack, HealthyData at `origin/main` (7befee5): the smoke suite passed 169 of 169 steps, and `quick-edits.spec.ts` with `diagram-editing.spec.ts` passed 20 of 20 tests (10 in each of the suite's two runs, the parallel and the alone). The whole smoke and GUI suite runs in the pull request's CI.
- `pnpm check` passed: 377 test files, 5,519 tests passed and 2 skipped; the performance budgets passed 24 of 24.
- In the lost-answer flow's second phase (`failNextViewReads(2)`), the two failing reads no longer count; its `afterTheReads()` ends on the view's own retry, answered with success.
- ESLint, the type check of `tests/gui`, Prettier, `pnpm docs:check`, and `git diff --check` clean on what changed.
- Not shown by a mutation: the dry-run and failed-read rules guard flows that no current flow reaches alone (no flow waits after a dry run, and the failing reads of the lost-answer flow are followed by a poll for the stored place first); removing either rule changes the outcome of no current flow.

## Known limitations

- An edit answered `changed: false` marks nothing stale, so no read follows it either; `readsAfterEdits` cannot tell it from its request and still counts it as a write. No flow ends a wait on one; a flow that does would wait out the timeout, loudly.
- A drag that the view takes but shows only after `dragOnceTaken`'s next try has begun (more than a second after its release) is made twice; the check of the place after it then fails loudly.
