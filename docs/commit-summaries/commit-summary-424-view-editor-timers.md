# Commit summary: the view editor's zero-delay timers do nothing after the editor has gone (#424)

Closes #424.

## Scope

The view editor (`apps/web/src/workbench/views/ViewEditor.tsx`) leaves two actions for the next task with a zero-delay timer: the rename that the view's menu starts, so that the editor keeps the focus once the menu has given it back, and the close of the Magic Connector's menu, so that a choice reported after the close wins. Neither timer was cleared when the editor unmounted. When the editor went in the task in which its menu closed (its tab or its model's workbench closed by the same action), the timer still ran the editor's code after it had gone, the kind of late work that surfaced as the unhandled `ReferenceError: window is not defined` of #415 once a test environment was torn down. This workset clears both timers when the editor unmounts, and ends the Magic Connector's question at that moment.

## Changes

- **The two timers are kept, and cleared at the unmount.** Each is set through one helper that also clears the same timer set before, so that a menu that reports its close twice leaves one timer. An effect clears both when the editor unmounts.
- **The Magic Connector's question ends when the editor goes.** The unmount ends it at once with no choice, as a close of its menu ends it: also a question whose menu was still open, which on `main` was left waiting for good. Ending it resolves the question's promise only; the connector then returns without writing and sets no state (`magicAt` in `views/connectionEdits.ts`). A question already answered by a choice is not changed, as a promise resolves once.
- **Tests** (`apps/web/test/views.test.tsx`): the menu's Rename chosen and the workbench unmounted in the same task, and the Magic Connector's menu closed with Escape and the workbench unmounted in the same task; in both, the zero-delay timer that the editor set never runs, and nothing is sent. A helper records the zero-delay timers that `ViewEditor.tsx` sets (by the stack at the call) and whether each ran; `openLayeredView` gets a sibling, `renderLayeredView`, that also hands back the unmount.

On `main`, the late rename met an engine that the view's edits had already destroyed (`diagram.current` is cleared at the unmount, `views/viewEdits.ts`), so it returned before `setLabelEdit`; it set no state in practice, but only through that order of teardown. With the timer cleared, nothing of the editor runs after it has gone.

### The comparable places

The other timers of `apps/web/src` were checked and named in #415's commit summary (`commit-summary-415-editing-timer.md`, "The comparable places"); this workset changes none of them. Nothing else in `ViewEditor.tsx` sets a timer.

## Validation

- `pnpm exec vitest run test/views.test.tsx` in `apps/web`: 70 passed.
- Mutations: without clearing the rename's timer at the unmount, the Rename test fails (`expected [ { ran: true } ] to deeply equal [ { ran: false } ]`); without clearing the magic close's timer, the Magic Connector test fails the same way. With the editor of `main`, both fail.
- `pnpm check`: passed (374 test files, 5,453 tests, 2 skipped; the performance suite 24 of 24).
- No smoke run and no GUI spec: no GUI flow changes, as the editor behaves as before while it is mounted; only what runs after its unmount changes. No HealthyData commit was used.

## Known limitations and follow-up

- That the Magic Connector's question ends at the unmount is not observed by a test: its end resolves a promise whose continuation writes nothing and shows nothing. The test shows that the close's timer does not run after the unmount; the end itself rests on the cleanup that calls the question's close.
