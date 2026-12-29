# Commit summary: the tests that the third review of a press outside a text missed (#663)

The [second review fixes](commit-summary-663-review-fixes-2.md) changed behaviour, so they were reviewed once more (pull request #668). That review had four findings (1 P2, 3 P3), and none was refuted. No finding is a fault that a user of the changed code meets for the first time; this workset changes tests and texts, and no behaviour.

## Findings

1. **No test held that a text goes into a conflict when someone else changed it and the view does not show that yet** (P2), for an editor that began with the user's own text. The code did so; a later change could have stored over the other text without a notice, and every test would have passed.
2. **A test sent a release that no browser sends** (P3): the one of a control of React Aria that something covers after the press. In a browser the release goes to what covers it, and React Aria then gives the press up, also when the click is handed to the control. The test now sends what a browser sends, and holds that neither the control nor what covers it is pressed. The header of `pressedClicks.ts` says so. Nothing covers such a control at a press today, but for the menus that open with it, so the control was not made to press itself then. The second summary says in its third finding that the pressed control gets the click: it does, but one of React Aria does nothing with it.
3. **Two conditions had no test that fails without them** (P3): a refused edit takes its text back, so that an editor that opens before the model is read again begins with the text from before; and the second click of a double click of the mouse in a view presses nothing that came there after the first.

Not fixed here:

4. **A name that is edited a third time, while the second edit is under way and no read of the view shows the first, is refused as someone else's change** (P3), and its text is lost; and when someone else puts the old name back and changes the element in another way too, the edit goes over theirs. Both come from the first review fixes. The web compares the name that it reads with the last text of the user's own and with the one that the view shows, and it reads that name before the edit's turn. Issue #567 lets such an edit read in its turn, after which only the last own text can be there; the case is added to that issue and to the known limitations of ADR-0014.

## Tests

- `labelEditorEnds.test.tsx`: the first finding and the refused edit of the third, each for a name and a note in both shells.
- `pressedClicks.test.tsx`: the second finding for a finger and the mouse, and the double tap for a finger, a pen, and the mouse.
- Each of the three conditions was taken out of the code in turn, and the new tests of it fail.

## Archi

Nothing ported.

## Validation

- `pnpm check` passes with `main` at `f77d1962` merged in: 9,419 unit and component tests (2 skipped) and the 32 of the performance suite.
- The smoke suite and the GUI suite were not run here: they run in the pull request's CI, with Trilibre at its current `main`.

## Known limitations

- The case above, until #567 settles it.
- WebKit was not tried (#206).
