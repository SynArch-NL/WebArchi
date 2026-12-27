# Commit summary: the review fixes of creating while the model is still being read (#598)

The own review of the pull request for #598: one reviewer for correctness, one for the tests and the documentation, and a separate check that tried to refute each finding. Eight findings held, two of them P2 and six P3; no candidate was refuted. All eight are fixed.

## Scope

While a new element waited for the folders of the model, its picker was not safe to touch. The message about the wait pushed the rows down under the finger, a name could still be changed without effect, and another use of the same picker could take the waiting creation over. Some statements about an Undo and about leaving the view were too general.

## Main changes

- **No row of the picker moves** (correctness-1). A picker that opens before the folders are read keeps a place of one height above its list, for the message that it waits and for the one of a failed read. A longer text scrolls in it. A picker that opens later, which is the usual case, has no such place.
- **A picker that waits takes no other choice** (correctness-1). The rows are dimmed and do nothing until the folders come or the read fails. This replaces the first version, where another type took the place of the first: a second tap cannot be told from a choice, as the list also moves when the search answers between the two taps. The message says how to give the creation up: "Close to cancel."
- **The search field is read-only while the picker waits** (correctness-2), as the fields of New View are. Escape in it closes the picker.
- **A wait belongs to the use of the picker that it was asked in** (correctness-3): `use` of `useCreateWhenRead`. When the `⊕` of another source takes over the picker of `Add…` or of `⊕`, the wait is given up and nothing is made. The name typed stays in the field, as before.
- **What an Undo does, per use** (tests-docs-1). With New View, `New Element`, and `Add…` it takes back the edit before, and the creation follows. The picker of `⊕` has its place in the order of the view's edits, so the Undo waits for it and takes back the new element with its relationship. The header of `createWhenRead.ts`, the first commit summary, and the decision row said the first of all uses.
- **What leaving the view does, per use** (tests-docs-2). It gives up what waits in the pickers of the view, `Add…` and `⊕`. New View and `New Element` belong to the model and wait on over another view. The decision row said the first of all.
- **The text for a view that is not shown is gone** (tests-docs-4), with its condition in `TouchView.tsx`. No state reaches it: the picker opens only on the engine of the view, which goes only with the view and its picker. The first commit summary named it as a changed behaviour, and is corrected.

The classic shell has no such picker, and nothing of it changes.

## Tests

- `apps/web/test/touchCreateWhileRead.test.tsx`, now 37 tests. New are, for each use of the picker: no other choice and no other name while it waits, Escape in the search field, and leaving the view. Also: the picker taken over by `⊕`, from `Add…` and from another `⊕`; an Undo with New View and with each picker; Enter in the name of New View, twice (tests-docs-5); and a read that fails after the sheet closed, which says nothing in the next one (tests-docs-3).
- `tests/gui/specs/touch-shell-picker.spec.ts`, a new flow on the phone, the tablet, and the PC with touch: two taps at one point with the read of the folders held back. No row moves, an element of the model is not taken, and the view gets the one element that the first tap chose. `holdFolders` moved to `tests/gui/support.ts` for it.
- On the code before this round, 8 of the 37 component tests fail. The others hold what was right already and had no test. Seven mutations each fail at least one test:

| Mutation | Tests that fail |
| --- | --- |
| Another type takes the place of the first | 3 |
| An existing element is taken while it waits | 3 |
| The search field stays editable | 6 |
| The wait does not belong to its use | 2 |
| A failure after the close is kept | 1 |
| Enter in the name of New View does nothing | 1 |
| A closed sheet still creates | 2 |

## Validation

- **Two taps in headless Chromium,** on the web with answers from the recorded fixtures, on a phone (412 by 839), a tablet, and a PC with touch, for each of the first three types. Before this round the rows moved by 72 pixels, 96 for a failed read on the phone, and the second tap made another type or took an element of the model. Now they move by 0, and one element of the type tapped first is made. That also holds when the search answers between the two taps, which puts another type under the finger.
- **`pnpm check`:** green. 429 test files, 7,361 tests passed and 2 skipped, and the 32 performance tests. The new GUI flow got its last change, below, while it ran, and was formatted, linted, and type checked after it.
- **On a fresh smoke stack** with Trilibre `main` at `f1d63cd`: `pnpm smoke:integration`, 174 of 174 steps, and the GUI specs `touch-shell-picker` and `touch-shell-views`, 12 passed and 3 failed. The 3 were the new flow in its three projects. It tapped while React Aria still kept the picker that had just opened transparent and out of reach, where a tap counts as one outside the picker and closes it.
- **The corrected flow has not run on a smoke stack yet.** It waits until the row takes taps. Its steps pass in the headless Chromium above, in the picker of `Add…` on an empty view, on all three devices. A second stack run stopped before its tests: Trilibre's `main` had moved to `337f3a1`, which the preview does not run yet, and `pnpm healthydata:check` refuses that. The pull request's CI runs the flow with the rest of the smoke and GUI suites.
- **Not run:** the comparison with Archi's images, as nothing that a view draws changed.

## Known limitations and follow-up

- A picker that opened before the folders were read keeps its empty place until it closes, also once they are read. Taking it away would move the rows.
- The takeover of a picker by `⊕` is silent: its title changes and the message about the wait goes.
