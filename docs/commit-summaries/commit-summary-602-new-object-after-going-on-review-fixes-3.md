# Commit summary: a gesture leaves the field, and an open menu and a sheet stay (#602)

The findings of the agent's own review of the second round of pull request #640: one P1, three P2, and two P3. All hold and all are fixed. A review of these fixes found two P2 before they were committed, which are fixed with them.

## The findings

- **What `⊕`, `Add…`, and Paste make in the touch shell, after a field of the details had the focus** (P1): the engine of the canvas keeps the browser from taking the focus out of a field, so the closing menu or picker gave the focus back to that field, and the new object found the user in it. It was then never selected. A gesture that opens a menu or the picker, or draws `⊕`, now leaves the field first, as a press in the classic shell does, and its text applies (`TouchView.tsx`, with `leaveField` of `focusMoves.ts`).
- **The sheet of the next new view** (P2): a new view that showed closed the New View sheet that the user had opened again, with the name typed in it. The review of the fixes found the same for a generated view, and for every other sheet in front, such as the one for a new element (two P2). A sheet of the touch shell that the user opened since they asked now counts as going on while it is open (`wentOn.ts`, told by `touch/BackLayer.tsx`, which every sheet has). So the view stays in the view picker, and a new object is not selected behind the sheet.
- **A menu that is open on what is selected** (P2): a new object took the selection from under it, so Delete from View took away the new object. An open menu now counts as a field or a dialog does (`wentOn.ts`), in both shells. In the touch shell the menu closed until now; it stays, and acts on what it was opened for.
- **Two ways without a test** (P2): what `⊕` brings into the view, and the Redo of a paste, once the user went on.
- **What the rule was compared with** (P3): the header of `wentOn.ts` named the moves of the focus that wait as the same rule, but those ask where the focus was at the request. It states its own rule now.
- **A press beside every figure while nothing is selected** (P3) is no going on, as it changes nothing. The header and the row in [the index of decisions](../adr/README.md) say so.

A sheet that was open before does not count: a new object can be asked for in a sheet that stays, and it would then never be selected. Neither does the sheet of an object, which the selection opens, or the app for a new element: of two new elements, the last one asked for shows.

## The owner's answers

The owner answered the two questions of issue #602 on 2026-12-29, both as built: a new view opens behind the active one in the classic shell and not at all in the touch shell once the user went on, and what the user types meanwhile stays, without the selection of the new object. The row in the index of decisions says so.

## Documents

The row in the index of decisions, the paragraph on menus in ADR-0014, and the plan of the touch shell.

## Tests

- `touchConnectDropped.test.tsx`: a paste from the menu, a note of the picker, and a connection of `⊕`, each with the focus in a field of the details before. The read is held until the menu or the picker has given the focus back; without that wait the tests passed also without the fix. And what `⊕` brings into the view once the user went on.
- `newObjects.test.tsx`: a menu that is open as a new object shows, and the Redo of a note and of a paste.
- `leaving.test.tsx`: the sheets for the next new view and for a new element, with a name typed in them, as a new or a generated view shows. `wentOn.test.ts`: a sheet that opened since, and one that was open before.
- `touchMenus.test.tsx`: the test of a menu that closed for a new object now holds that the menu stays and the object is not selected.

Ten one-line changes of the source each fail a test: the menu in the rule, the field that is left (three), the sheets (no sheet counts, every one does, the one of an object does, and one that closed does), and the two ways that had no test.

## Validation

- `pnpm check` passes with `main` merged in: 8,426 unit and component tests (2 skipped) and the 32 of the performance suite.
- Not run on this commit: the smoke suite and the GUI flows, which CI runs. They passed on the commit before, with Trilibre `main` at `c20816e`.

## Known limitations

Those of the [second round](commit-summary-602-new-object-after-going-on-review-fixes-2.md) stand.
