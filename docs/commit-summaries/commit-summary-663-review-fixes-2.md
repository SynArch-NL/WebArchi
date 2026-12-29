# Commit summary: the second review fixes of a press outside a text that is edited in a view (#663)

The [first review fixes](commit-summary-663-review-fixes.md) changed behaviour, so they were reviewed again (pull request #668). That review had six findings, and the refutation refuted none (2 P2, 4 P3). Five are fixed here, and one stays.

## Findings

1. **An editor that opened again could begin with an own text that someone else had changed since, and store over theirs without a conflict** (P2). The own texts were kept until every read of the model had ended, so also when the view showed the other user's name already. An own text now has the moment at which its edit was answered (`apps/web/src/editing/ownTexts.ts`), and it counts only while the read that the view shows began before that. It is the order of events in which the view compares its reads with its edits already (ADR-0008), and each view asks for its own read, as another view may still show the text from before.
2. **A pen that acts as a mouse opened the details sheet with a swipe and closed it again at once** (P2). The browser gives such a pen a click after a drag, as it does a mouse, and the rule for the click gave it to the button on which the swipe began. A press that a mouse or a pen lets go more than 10 pixels from where it began, the distance beyond which it is no tap in a view either, is a drag now, and the rule leaves its click where the browser gave it. A finger that moved gets no click from the browser.
3. **A mouse press on a control that the action bar came over did nothing** (P3), though the issue asks for a finger, a pen, and a mouse. The rule for the click left the mouse out, because the browser gives its click to what holds both the press and the release. With the distance of finding 2 it needs no exception: the control that was pressed gets the click, for the first button of the mouse. A menu that opens as the mouse goes down stays open, as React Aria leaves such a click alone.
4. **`docs/testing.md` and `setup.ts` said that every test of the web holds the rule for the click** (P3). Few of them send a click with a press; the texts now say what does hold it.
5. **`docs/testing.md` said that the flow of the action bar over a control runs on a phone** (P3). It runs on the tablet and the PC with touch.

Not fixed:

6. **In the classic shell the text of an editor whose object is gone is told as a refused edit, without the text** (P3), when the user goes to another view by the address or by back. The dock takes the panel out of the page before React ends the editor, so the browser sends a blur, as when the user leaves the field, and nothing in it tells the two apart in every browser. The user does hear that the rename was not done and why. The earlier summary and the comments said that it holds for both shells; they are corrected.

## Tests

- `labelEditorEnds.test.tsx`: someone else's text is there as soon as the view shows it, while the reads of the tree are held, for a name and a note in both shells. With the own text used whatever the view shows, all four fail.
- `ownTexts.test.ts`: an own text against a read that began before the answer and after it, for one view and another.
- `pressedClicks.test.tsx`: the mouse, whose click goes to what holds both; a drag of a mouse and of a pen, at 10 and 11 pixels, and a finger that moved; the mouse's other buttons; and the menu that React Aria opens at the press of a mouse.

## Archi

Nothing ported.

## Validation

- `pnpm check` passes with `main` at `ae83f739` merged in: 9,382 unit and component tests (2 skipped) and the 32 of the performance suite.
- In Chromium, over a stand-in for the app-api: a press of the mouse on "Fit" under the action bar fits the view, as a finger does; a swipe of a pen from the button of the details sheet opens and folds it; and a pen that slides off "Fit" does not fit the view. Every control that shows was pressed with the mouse, in both shells, with a label under edit (110 controls) and without (108): each got its click once, or none where it is disabled or, as the tab of the model tree, replaced at the press; the menu that opens at the press stayed open.
- The smoke suite and the GUI suite were not run here: they run in the pull request's CI, with Trilibre at its current `main`.

## Known limitations

- Those of the first review fixes, but the one of the mouse.
- WebKit was not tried (#206).
