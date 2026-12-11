# Commit summary: the GUI suite's quiet wait covers the confirming read, and the acceptance flow checks after the reads (#473)

## Scope

Issue #473, found while working on #466 (pull request #472): two GUI checks did not wait for what they meant to wait for. `quietOf` of `tests/gui/support.ts` waited for 300 ms without a request, while the web starts the read that confirms an edit 200 ms after the last answer (`CONFIRMING_READ_QUIET_MS` of `apps/web/src/editing/EditingContext.tsx`), later on a busy machine; the wait could end just before that read, and the next gesture met it. And in `tests/gui/specs/acceptance.spec.ts`, "edits a view…" checked the moved place of Agent before the reads after the move, so the check passed on what the move drew. Only the tests, their helper, and one paragraph of `docs/testing.md` change; the code under test does not.

## Changes

- **`tests/gui/support.ts`:**
  - `editsOf(page)`, new and not exported, holds what `readsAfterEdits` followed (#466): the writes of a model and the reads of a view, kept by identity, and whether a read of a view that started after the last write ended has been answered with success, with nothing of either under way. Its logic is `readsAfterEdits`'s, moved, not changed.
  - `readsAfterEdits` uses it, and still watches `ANSWER_DRAWN_MS` afterwards.
  - `quietOf` waits for those reads first, and counts a look as quiet only while they are still done and no request is under way: so it cannot end between a write's answer and the read that the answer starts, however late that read starts. Without a write (the measurements, which open a page and edit nothing), it waits as before.
- **`tests/gui/specs/acceptance.spec.ts`**, "edits a view…": the check that Agent stays where the move put it now follows `readsAfterEdits`, made before the move; the `settled()` for the handles follows it.
- **`docs/testing.md`**, "GUI tests": a paragraph of its own on `quietOf` and why it waits for the reads first.

The callers of `quietOf` were checked: the three flows of `acceptance.spec.ts` (each gesture after a write is followed by a read of the open view, a refused one by the read of the whole model), and the two measurements (`tests/gui/measure/view-open.spec.ts`, `tests/gui/measure/touch-shell-gestures.spec.ts`), which write nothing, so their wait is unchanged. Other checks of the suite that follow a read of the view again (`arm.spec.ts`, `connections.spec.ts`, `touch-shell-style.spec.ts`, `diagram-editing.spec.ts`) were looked at: they wait for a state that only the read brings, or were changed by #466, and are not the defect of this issue.

## Validation

- The changed wait and check fail on their regressions, shown by a temporary spec (not committed) on the smoke stack:
  - The acceptance check: the view's reads after a move answered the last body read before it, held back 1.5 s by the spec's route handling so that the test sees the move first. With the check after `readsAfterEdits`, it failed, and the figure was back at its place before the move. With the check before the reads, as before this change, it passed on the stale read: the defect of the issue.
  - `quietOf`: an init script made the page's timers of 100 to 200 ms 3 s longer, as a very busy machine would make the confirming read late. After a move and the wait, the next 5 s saw no read of the view with the new `quietOf`, and one with the `quietOf` from before this change, which had ended before it.
- The changed specs passed on a fresh smoke stack, with HealthyData at `origin/main` (7befee5): `acceptance.spec.ts`, `diagram-editing.spec.ts`, and `quick-edits.spec.ts`, 20 tests in parallel and 10 alone (`quick-edits` and `diagram-editing` use `readsAfterEdits`, whose logic moved). The smoke suite passed 169 of 169 steps, twice (the second run for the temporary spec alone).
- `pnpm check` passed: 380 test files, 5,587 tests passed and 2 skipped; the performance budgets passed 31 of 31. ESLint, the type check of `tests/gui`, Prettier, and `git diff --check` are clean on what changed.
- Not run: the measurements (`view-open`, `touch-shell-gestures`), which use `quietOf` but write nothing, so their wait is as before; the rest of the GUI suite, which the pull request's CI runs.

## Known limitations

- `quietOf` now expects a read of a view after every write of the page. A write that no read of a view follows makes `quietOf` fail after the assertion's limit, with the message "the reads of the view after the edits": one that changes nothing (`changed: false` in its answer), one that changes only the model (`setArmSettings`, `setAppearanceDefaults`: `READS_OF` reads only the model then), one refused with a known outcome and a status other than 409, 404, or 403, and one made with no view open. No flow that uses it makes such a write; the own review found the three after the first. `readsAfterEdits` has had the same expectation since #466.
- After the reads, `quietOf` still asks for 300 ms without a request; a read that something other than an edit starts later than that (none is known) is not covered.
