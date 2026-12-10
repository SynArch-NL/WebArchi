# Commit summary: the GUI suite waits for states and says what its shorter limits guard (#464)

## Scope

Issue #464: the Playwright suite in `tests/gui` had waits with a limit below the suite's default (20 s for `expect`, `playwright.config.ts`) and fixed pauses. On a busy machine, those can fail while the code is correct, as the web's unit tests could before #462. This workset decides, for each limit and pause of the GUI suite (`tests/gui/specs` and the helpers that its specs and global setup use), whether it is a guard or waits for a state. A guard keeps its bound with a comment that says what it guards and why its value; a wait for a state gets the suite's default, or waits for the state itself. Only tests, their helpers, and one paragraph of `docs/testing.md` change; the code under test does not. The other Playwright configurations (`compare/`, `measure/`, WebKit's) time the product on purpose and are not the GUI suite; they are not changed.

## Changes

- **`tests/gui/specs/quick-edits.spec.ts`:**
  - `Holds.release` and `Holds.releaseAll` settle once the released answers have been handed to the page (`route.fulfill` done). The pauses after them now start when the answer is there, not when the flow let it go, which a busy machine could set apart by more than the pause.
  - The pauses are three named guards, each with what it guards and why its value: `ANSWER_DRAWN_MS` (400 ms: a delivered read or refusal moves nothing; an answer is drawn within a frame or two), `NO_READ_MS` (700 ms: no read starts; a read after an answer starts after the quiet time of 200 ms, `CONFIRMING_READ_QUIET_MS`), and `DRAG_SHOWN_MS` (300 ms: a view that takes a drag shows it while the pointer moves). A comment above them says why such a pause cannot fail correct code on a busy machine.
  - The late refusal of drag 3 was answered after a fixed 1,500 ms, and the flow had to make drag 4 within that time; on a busy machine the refusal could come first, and drag 4 would be a new edit, not one waiting behind the refused one. The refusal is now held (`refuseNextWriteWhenReleased`) until drag 4 is on the screen. The refusal of drag 2 keeps its answer after 150 ms, a late answer with nothing behind it.
  - "One read of the view for the two edits" read the count once, right after the stored parent was seen, which can precede the read that starts a quiet time after the answer. It now waits for the one read and then checks, after `NO_READ_MS`, that no second follows.
  - The `expect.poll` of 10 s for the view's own retry, which waits for a state, has the default.
- **`tests/gui/specs/diagram-editing.spec.ts`:** the `expect.poll` of 10 s for the width after the reads waits for a state and has the default.
- **`tests/gui/specs/live-updates.spec.ts`:** `LIVE_MS` (2 s) stays a guard. Its comment says what it guards and why its value: the acceptance of #145, and the fallbacks that the event stream replaces (connecting again after 3 s or 5 s, freshness of 60 s, ADR-0019), which a wait of 20 s would let pass; the clock starts after the editor's write is answered, and the spec runs alone (#232).
- **`tests/gui/specs/read-only.spec.ts`:** the pauses of 400 ms (a double click that must not zoom) and 500 ms (a drop that must read and send nothing) stay as guards, with comments that say so and why their values.
- **`tests/gui/specs/acceptance.spec.ts`:** a comment on `quietOf`: its pauses of 100 ms are how often it looks, and it waits for the quiet itself within the test's timeout.
- **`tests/gui/touch.ts`:** `longPress` held the finger a fixed 700 ms and lifted. On a busy machine the page can run the long press's timer (500 ms) after the lift is delivered, as input goes before timers, and the press then ends before it is one. It now holds at least 700 ms (`LONG_PRESS_HOLD_MS`, the gesture as a person makes it) and then until a menu shows, which every long press of the suite opens. `REST_MS` stays: it is part of a drag's gesture, which its comment now says.
- **`tests/gui/mailpit.ts` and `tests/gui/global-setup.ts`:** the limits of each answer of Mailpit (5 s) and of the web in the global setup (10 s) were below the default and only waited for an answer; they are 20 s, with a comment. The global setup runs right after the stack started, when the machine is at its busiest.
- **`docs/testing.md`**, section "GUI tests": a paragraph on how the suite waits: a wait for a state with the suite's limits, a shorter limit or a pause only as a guard with its comment, and the helpers that wait for states.

## Each limit and pause, decided

| Place | Before | Decision |
|---|---|---|
| `quick-edits` view's own retry | `expect.poll` 10 s | wait for a state: default |
| `diagram-editing` width after the reads | `expect.poll` 10 s | wait for a state: default |
| `live-updates` `LIVE_MS` | 2 s, five expectations | guard of the acceptance of #145: kept, commented |
| `quick-edits` 400 ms (seven places) | pause after a release | guard: `ANSWER_DRAWN_MS`, from delivery |
| `quick-edits` 700 ms | pause after a release | guard: `NO_READ_MS`, from delivery |
| `quick-edits` 300 ms (two places) | pause after a drag | guard: `DRAG_SHOWN_MS` |
| `quick-edits` refusal after 1,500 ms | a race with drag 4 | held until drag 4 is on the screen |
| `quick-edits` one read for two edits | count read at once | waited for, then guarded |
| `read-only` 400 ms and 500 ms | pauses | guards: kept, commented |
| `acceptance` `quietOf` 100 ms | looks | wait for a state already: commented |
| `touch.ts` `longPress` 700 ms | fixed hold | at least 700 ms, then until the menu shows |
| `touch.ts` `REST_MS` 120 ms | rest in a drag | gesture: kept, commented |
| `mailpit.ts` 5 s per answer | `AbortSignal` | wait for an answer: 20 s |
| `global-setup.ts` 10 s per answer | `AbortSignal` | wait for an answer: 20 s |

The limits above the default (30 s to 240 s for imports, exports, images, and large models) are not the pattern of this issue. The global setup's sign-in looks again every 5 s within 90 s, and `codeFor` of `tests/gui/mailpit.ts` looks every 250 ms within its limit: both wait for a state, and their intervals are how often they look. `sheet-record.ts` waits at most 5 s for the page's record after a failure, so that the clean-up runs; its comment already says so.

## Validation

- `pnpm check` passed: 377 test files, 5,517 tests passed and 2 skipped; the performance budgets passed 24 of 24.
- ESLint, the type check of `tests/gui`, Prettier, and `git diff --check` are clean.
- The smoke suite passed 169 of 169 steps on a fresh smoke stack, with HealthyData at `origin/main` (7befee5).
- The GUI specs that this change touches passed, together with the specs that use the long press:
  - 50 in the parallel part (3.4 min), 12 in the part that runs alone (1.4 min);
  - the specs: `quick-edits`, `diagram-editing`, `live-updates`, `read-only`, `touch-shell-menus`, `touch-shell-model`, `touch-shell-style`, `touch-shell-views`, `touch-shell-edits`, `session`.
- No mutation was run: a mutation would change product code inside the stack. Each change is argued from the code instead. A busy runner cannot be reproduced reliably with the stack.

## Known limitations

- `LIVE_MS` can still fail on a machine so busy that an event and its read take more than 2 s; that is the promise it checks, and the spec runs alone for it.
- The guards' pauses can still be too short on a busy machine to see a late change; they then pass a regression unseen, which no pause can avoid.
- `page.waitForLoadState('networkidle')` in `quick-edits.spec.ts` answers at once once the page has loaded (as the comment of `quietOf` in `acceptance.spec.ts` says), so the checks after it do not wait for the reads that it seems to wait for. They are retrying assertions or follow a wait for the state, so they do not fail correct code; whether they see what they mean to see after the reads is outside this issue and is #466.
- The width check after the reads in `diagram-editing.spec.ts` has the same condition as the wait before it and passes at once; making it look after the reads is outside this issue and is #466.
