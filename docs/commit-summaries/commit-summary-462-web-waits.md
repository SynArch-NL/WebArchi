# Commit summary: the web's tests wait for the screen with a limit that a busy machine does not reach (#462)

## Scope

Issue #462: the unit tests of the web wait for the screen with Testing Library (`waitFor`, `findBy…`), and every wait had a limit on the clock: 5 s, set in `apps/web/test/render.tsx` for the files that import it, Testing Library's 1 s for the others, and lower or higher limits of their own at 19 waits (18 places and the constant `SEARCH`); beside them, 42 describes and 45 single tests set timeouts of their own. On a busy machine happy-dom, jsdom, and React render several times slower, and a wait or a test ran out while the code was correct; the CI of #461 failed on the last wait of "opens the menu of the selection with Archi's items, and Select in Model Tree shows the concept" in `apps/web/test/views.test.tsx`. This workset sets one limit for the waits and one test timeout for the whole web project, and removes the limits of their own that the waits, tests, and describes had. Only tests and their setup change; the code under test does not.

## Changes

- **`apps/web/vitest.config.ts`** (new): the web project's test configuration, the Vite configuration of `apps/web/vite.config.ts` merged with a setup file and a test and hook timeout of 60 s, well above the longest wait, so that a wait that fails names its assertion rather than "Test timed out". `apps/web/tsconfig.node.json` includes it, for the typecheck and the typed lint. The Vite configuration, and with it the build, is unchanged.
- **`apps/web/test/setup.ts`** (new): sets Testing Library's `asyncUtilTimeout` to 20 s for every test file of the web, also those that do not import `render.tsx` (`outline.test.tsx`). Its comment says why: such a wait ends as soon as its state is there, so its limit only bounds a test that would otherwise hang. `render.tsx` no longer sets the 5 s.
- **The limits of their own are gone**, as each was below the new one and only waited for the screen to reach a state:
  - the `{ timeout: … }` of `waitFor` and `findBy…` in `admin`, `editingRenders`, `findReplace`, `readOnly`, `search` (the constant `SEARCH`, 3 s over the classic model tree's search delay, `TEXT_DELAY_MS` of `TreePanel`), `session`, `touchAccount`, `tree`, and `views` (with the comments that said "slower under the load of the full check");
  - the timeouts of 20 s and 30 s of the describes in `create`, `editing`, `editingRenders`, `findReplace`, `move`, `propertiesTab`, `removeAndDuplicate`, `rename`, `treeSelection`, `validator`, and `views`;
  - the timeouts of 15 s to 30 s of single tests in `admin`, `liveUpdates`, `readOnly`, `session`, `touchShell`, `touchViews`, and `workbench`.
- **`apps/web/test/move.test.tsx`**, "shows a moved concept in one folder only while the open folders are read again": its own loop of 300 pauses of 10 ms, which waited for Client to land in Functions and gave up after some 3 s, is a `waitFor` with an interval of 10 ms; it looks at the screen as often as before, and also at every change of it, and keeps the most rows of Client seen.
- **`docs/testing.md`**, the component tests of the web: a paragraph on the waits' limit, the test timeout, and when a wait or test states a limit of its own.

## What keeps a bound of its own

No `waitFor` or `findBy…` of the web names a limit below the new default any more. The fixed pauses stay; this section gives examples, and `docs/commit-summaries/commit-summary-462-review-fixes.md` lists every one: a test that checks that something does not happen waits a pause and then looks, which a busy machine cannot make fail on correct code; it can only make a late regression pass unseen. Those are the pauses before a check for "nothing sent", "nothing read", or "no second dialog" in `editing` ("leaves the keys to an open question: no undo behind it"; "holds the reads while a gesture or a preparation is under way, until it is released"), `removeAndDuplicate`, `readOnly` (`settle`), `label` (no edit sent on a blur without a change), `hints`, `search` (Reveal of a hidden match), `liveUpdates` (`settled`), `touchShell` (no details of Client after a double click), and `views` (the order of the reconnect and the delete behind an unanswered bendpoint). Pauses of 50 ms inside `act` let a change of the query cache that a test makes reach the screen before its next step (`label`, `legend`, `appearance`).

The pauses that check a delay or an order of the product keep their bound, as the delay is what they test:

- `apps/web/test/editing.test.tsx`, "reads the view at once after an undo": the read after an undo within 120 ms, where a read after an edit waits for the quiet time; and "reads the view alone again after a move, after a quiet moment": no read within 120 ms. With fake timers the reads of MSW and TanStack Query would have to be advanced by hand; not done here.
- `apps/web/test/editing.test.tsx`, "starts a read of the model under way again": a read that answers after 300 ms, and a look after 800 ms that no read before the write overwrote the last change. A `waitFor` would pass before a late overwrite lands, so the pause is the test.
- `apps/web/test/touchEdits.test.tsx`: the long press of 650 ms that opens the menu and the 500 ms after it in which the browser's own menu stays suppressed, the delays of the touch shell's long press.
- `apps/web/test/touchModel.test.tsx`: the 650 ms after which the search's text applies (`TEXT_DELAY_MS` of 600 ms); a `findBy…` follows, so a slow machine only waits longer.
- `apps/web/test/queries.test.ts`: three `vi.waitFor` with vitest's default of 1 s over reads of 5 to 20 ms of timers, without a render; a margin of fifty times. They passed under every load below.
- `apps/web/test/modelEvents.test.ts`, `views.test.tsx`, and `liveUpdates.test.tsx` already use fake timers where they test a timer of the product.

All of these passed under the load below.

## The Playwright suite (`tests/gui`)

Looked at only, as the issue asks. Its configuration already gives a test 90 s and `expect` 20 s. Below that, `specs/quick-edits.spec.ts` (an `expect.poll` of 10 s) and `specs/diagram-editing.spec.ts` (an `expect.poll` of 10 s) set limits of their own, `specs/live-updates.spec.ts` gives five expectations `LIVE_MS` of 2 s, the time within which a change reaches another client (the acceptance of #145), and `specs/quick-edits.spec.ts`, `specs/read-only.spec.ts`, `specs/acceptance.spec.ts`, and `touch.ts` wait fixed times (`waitForTimeout`, 100 to 700 ms), mostly for a delay of the product before a check that something did not happen. No change here; deciding for each limit and pause whether it guards a time or waits for a state is follow-up work, #464.

## Validation

- Load: one, three, and five spinning processes per processor (16 processors) beside `pnpm exec vitest run --maxWorkers=50%` of the web project.
  - Before the change: one per processor passed twice; three per processor failed 2 and 1 tests; five per processor failed 10 tests, all with "Test timed out in 5000ms" (`markdown.test.ts`, `touchAccount`, `touchEdits`, `touchLibrary`, `touchModel`, `touchStyle`, `touchTools`, `touchViews`).
  - After the change: five per processor, three runs: 824 of 824 passed each time (146 s, 139 s, and 145 s).
- Without load: the web project took 22.7 s before and 22.6 s after (824 tests).
- `pnpm check`: passed (377 test files, 5,517 tests and 2 skipped; the performance budgets 24 of 24).
- **Not run:** the smoke suite and the GUI suite. Only the web's unit tests, their setup, and a document change; no route, contract, GUI flow, or stack. No HealthyData commit applies.

## Known limitations

- The test timeout of 60 s applies to every test of the web, also to one that hangs, which now takes 60 s to fail instead of 5 to 30 s.
- A wait that fails takes 20 s to say so instead of 5 s.
