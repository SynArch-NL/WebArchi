# Commit summary: the review fixes of the GUI suite's waits (#464)

## Scope

The fixes of the own review of pull request #465 (issue #464). The review had eight candidate findings; after the refutation six held (one P2, five P3) and two were refuted. One of the refuted ones (the width check after the reads in `diagram-editing.spec.ts`) holds in substance but duplicates the P2 finding and is handled with it. Only tests, their comments, and documents change; the code under test does not.

## The findings and what changed

- **Two known limitations link no issue (P2).** The two weak checks named in the known limitations of `commit-summary-464-gui-waits.md` (the `networkidle` wait in `quick-edits.spec.ts` that returns at once, and the width check in `diagram-editing.spec.ts` that repeats the wait before it) are still work. They are now issue #466, which those two lines of the first summary now link, as AGENTS.md asks.
- **The "no second read" guard started at the first read's request (P3).** In "a write answered while ARM asks about a later move starts no read, and one read follows the answer" of `tests/gui/specs/quick-edits.spec.ts`, the pause of `NO_READ_MS` began when the first read of the view was intercepted, so a slow read could use up most of the pause before its own answer, the only thing left that could start a second read. The flow now waits for that read's response (`page.waitForResponse` on a view read, registered before OK is clicked, when no read is under way) and starts the pause there, as the comment of `NO_READ_MS` says.
- **`longPress` no longer bounds how long a long press takes (P3).** Kept, and named here as the trade: before, the finger lifted at 700 ms, so a long press made slower than that would have failed the touch-shell specs; now the helper holds until the menu shows, within the suite's 20 s. The duration is `LONG_PRESS_MS` of `packages/diagram/src/touch.ts` (500 ms, the agent's choice 12 of `docs/touch-shell-plan.md`), whose timer the engine's unit tests check against the constant, not its value. A bound in the GUI suite on how soon the menu shows is the kind of limit on something that must happen that #464 removes, as a busy machine can exceed it with correct code; pinning the constant in a unit test would only repeat it. So no test bounds the value any more; a change to it is a change of the plan's choice and is reviewed as one.
- **`docs/testing.md` called the live updates' 2 s a guard that cannot fail correct code (P3).** The paragraph in "GUI tests" now tells the two kinds of guard apart: a shorter limit on something that must happen can fail correct code on a busy machine and is kept only where it is the promise checked (the live updates' 2 s); a pause after which a flow looks that something did not happen cannot.
- **The survey of the limits misstated their range (P3).** The sentence after the table in `commit-summary-464-gui-waits.md` said 60 s to 240 s; two limits are 30 s (`image-fit.spec.ts`, `touch-shell.spec.ts`). It now says 30 s to 240 s and names the global setup's sign-in (every 5 s within 90 s) and `codeFor`'s looks (every 250 ms) as waits for a state. This corrects a factual statement of the first summary.
- **A comment of `read-only.spec.ts` said the engine switches off d3-zoom's transition (P3).** The engine switches off d3-zoom's double-click handler (`dblclick.zoom` in `packages/diagram/src/dom.ts`); the comment now says so.

Refuted: that `codeFor` can overrun its deadline by one answer of Mailpit (it fails later rather than sooner only when Mailpit itself takes about 20 s per answer, and then fails anyway), and the width check, as above.

## Validation

- `pnpm check` passed: 377 test files, 5,517 tests passed and 2 skipped; the performance budgets passed 24 of 24.
- ESLint, the type check of `tests/gui` (`tsc -p tests/gui --noEmit`), Prettier, and `git diff --check` are clean on what changed.
- No smoke run in this round: the change touches one GUI flow's wait and comments; the smoke suite and the whole GUI suite run in the pull request's CI. The previous round's smoke run used HealthyData 7befee5.
- No mutation was run for the read guard: making a second read start late needs a change to product code inside the stack. The change is argued from `Holds.handle`, which counts a read when it is intercepted.

## Known limitations

- The two weak checks of #466 stay as they are until that issue.
- No test bounds the duration of a long press (above).
