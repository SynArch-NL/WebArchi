# Commit summary: the review fixes of the web's test waits (#462)

## Scope

The fixes of the review of pull request #463 (#462), before it was marked ready. The review left 8 candidate findings; the refutation kept 5 (one P2, four P3) and refuted 3: the outline's waits after the frame (their 1 s was Testing Library's default, never a guard, and the test asserts the order and the coalescing, which still hold), and two duplicates, of the first and the third finding below. All 5 are fixed; none stays. Only tests, their helpers, and documents change; the code under test does not.

## The findings and what changed

1. **The search delays lost their upper bound** (P2). The constant `SEARCH` (3 s) was the only bound on the classic model tree's search delay (`TEXT_DELAY_MS` of `apps/web/src/workbench/tree/TreePanel.tsx`, 600 ms, Archi's `TIMER_DELAY` of `SearchWidget`), and the touch shell's (`TEXT_DELAY_MS` of `apps/web/src/touch/ModelSearch.tsx`) was bounded by its test's wait only. Each shell now has a test that checks the delay with fake timers, apart from the speed of the machine: `apps/web/test/search.test.tsx`, "applies the text 600 ms after the last key press, Archi's TIMER_DELAY", and `apps/web/test/touchModel.test.tsx`, "applies the text 600 ms after the last key press, as the classic search does". The clock is faked (`setTimeout`, `clearTimeout`) only for the typing: a first text, 400 ms, a second text, then no search request after 599 ms and the search of the second text after 600 ms. The real clock comes back before the request is awaited, so a timer still pending then never fires. The delay is written in the tests as 600, Archi's number, rather than read from `TEXT_DELAY_MS`, so that a change of the constant fails. The first summary's statement that `SEARCH` was 3 s over the touch shell's delay is corrected there: it was the classic tree's.
2. **The list of the fixed pauses was incomplete, and some said nowhere what they guard** (P3). The list below is now complete, and `docs/testing.md` points at it. The four pauses without a comment of their own have one: `touchShell.test.tsx` (300 ms, no details of Client after a double click), `views.test.tsx` (300 ms after the move put back), `touchViews.test.tsx` (10 ms after a layer is chosen), and `editingRenders.test.tsx` (50 ms while Undo is busy). The first summary now says that its section gives examples.
3. **Two pauses waited for reads to settle on the clock** (P3). `editingRenders.test.tsx`, "renders neither the view editor nor the tree nor the properties for the busy flag", waited 600 ms after the drag for the read that confirms the move; `liveUpdates.test.tsx`, the opening helper, waited 300 ms for the reads of the opening. Both now wait for the state. A new helper `readsSettled` in `apps/web/test/render.tsx` waits until the query clients of the test read nothing, inside `act`, so that what the answers draw is drawn before it ends, also when React renders it in several tasks, and waits again if what was drawn started a read; the opening helper of `liveUpdates.test.tsx` uses it. In `editingRenders.test.tsx`, the drag is followed by three reads of the view, the last some 200 ms after the one before it (the quiet time of the confirming read), so no count of reads or state of the screen marks the end; a new helper `editAndItsReads` makes the edit on a faked clock (`setTimeout`, `clearTimeout`, `Date`) and runs it, with a task for the server's answers after each 50 ms, until a second of it has passed with no request under way, then waits with `readsSettled`. The fake clock decides when the reads are over, not the speed of the machine. Without a wait for those reads, the test fails at once: the view and the outline render again after the renders are counted. The same pattern was in `readOnly.test.tsx`'s helper `selected`, whose `settle` (100 ms) waited for the reads of the selection before a test counts the reads of a gesture; it now uses `readsSettled` too, and `settle` stays only before the checks that nothing was sent or read.
4. **"Lower or higher limits at 61 places" miscounted** (P3). On `main`, 19 of the 61 `timeout:` lines were waits (18 places and the constant `SEARCH`) and 42 were describes, and 45 single tests set timeouts of their own besides. The first summary's sentence is corrected there.
5. **The survey of `tests/gui` missed `LIVE_MS`, and its follow-up had no issue** (P3). The first summary now names `LIVE_MS` of `specs/live-updates.spec.ts` (2 s on five expectations, the acceptance of #145), and links the follow-up, #464, which decides for each limit and pause of the GUI suite whether it guards a time or waits for a state.

## Every fixed pause of the web's tests

A pause of the kinds below stays: a guard that something does not happen (a pause and then a look, which a busy machine cannot make fail on correct code; it can only let a late regression pass unseen), a delay of the product that the test checks, or a pause that lets a change reach the screen before a test's next step. None waits for a state that the test could wait for directly any more. In `apps/web/test`:

- **Guards that something does not happen:**
  - `editing.test.tsx`: 100 ms after Ctrl+Z on an open question (no undo behind it); in "reading again what an edit changed": 600 ms holding the reads during a gesture, `CONFIRMING_READ_QUIET_MS` plus 100 to 800 ms in the tests of #415 that nothing is read or set after the end, 50 ms in the test of #429, and 100 ms in "reads at once what a workbench opened again shows";
  - `editingRenders.test.tsx`: 100 ms in `activatesOnce` (the view not activated again for the read), 50 ms while Undo is busy (nothing renders);
  - `removeAndDuplicate.test.tsx`: 200 ms (no second delete or dialog), 100 ms (the dry run waits for the rename's answer);
  - `readOnly.test.tsx`: `settle`, 100 ms inside `act`, before checks that a gesture sent or read nothing;
  - `label.test.tsx`: 50 ms after a blur without a change (nothing sent);
  - `hints.test.tsx`: 50 ms (no article and no message);
  - `search.test.tsx`: 50 ms after Reveal of a hidden match (the selection and the tree stay);
  - `liveUpdates.test.tsx`: `settled`, 400 ms before the checks that nothing was read;
  - `touchShell.test.tsx`: 300 ms (no details of Client after a double click);
  - `touchModel.test.tsx`: 50 ms inside `act` before the checks that focus stays, that no question comes back, that no dialog of the copy opens, and that a drag sends nothing;
  - `views.test.tsx`: 100 ms before "its dry run waits for the answer" (four places), 50 ms twice in the order of the reconnect and the delete, 200 ms after a refusal (nothing after it), 300 ms after the move put back (nothing sent, no Undo);
  - `workbench.test.tsx`: 100 ms after sign-out (the workbench writes its layout no more);
  - `touchViews.test.tsx`: 10 ms after a layer is chosen (a finger's choice leaves the field unfocused).
- **Delays and orders of the product:**
  - `editing.test.tsx`: 120 ms and 100 ms around the quiet time of a confirming read, 120 ms after an undo (read at once), and in "starts a read of the model under way again" a read held 300 ms and a look after 800 ms;
  - `touchEdits.test.tsx`: the long press of 650 ms and the 500 ms after it in which the browser's menu stays suppressed;
  - `touchModel.test.tsx`: 650 ms in `clientSheet` for the search's text to apply, with a `findBy…` after it; the delay itself is checked by the fake-timer test of finding 1.
- **Letting a change reach the screen:** 50 ms inside `act` after a test sets the query cache (`label.test.tsx` twice, `legend.test.tsx`, `appearance.test.tsx`), 20 ms inside `act` in `touchEdits.test.tsx`'s `back()` for the browser's `popstate`, and `nextTask` of `views.test.tsx` (a zero-delay timer).
- **Answers that take time on purpose:** `findReplace.test.tsx` (a read of the view answered after 1.5 s) and `queries.test.ts` (reads of 5 to 80 ms, outside a render, with `vi.waitFor`).

## Validation

- Targeted: `search.test.tsx`, `touchModel.test.tsx`, `editingRenders.test.tsx`, `liveUpdates.test.tsx`, and `readOnly.test.tsx`, 57 of 57, twice; beside five spinning processes per processor (16 processors), three runs of 57 of 57.
- Mutations: with `TEXT_DELAY_MS = 6000` in `TreePanel.tsx`, the classic test fails (no search after 600 ms); with 500, it fails (a search after 599 ms); without the `clearTimeout` of its effect, it fails (a search of the first text). The same three mutations of `ModelSearch.tsx` fail the touch shell's test.
- `pnpm check`: passed (377 test files, 5,519 tests and 2 skipped; the performance budgets 24 of 24).
- **Not run:** the smoke suite and the GUI suite; it runs in the pull request's CI. Only the web's unit tests, their helpers, and documents change. No HealthyData commit applies.

## Known limitations

- The fake clock fakes `setTimeout` and `clearTimeout` only, for the typing; MSW and TanStack Query run on the real clock after it, as the rest of the file does.
