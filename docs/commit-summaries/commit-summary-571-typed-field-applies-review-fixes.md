# Commit summary: the review fixes of what is typed in a field (#571)

The own review of the pull request for #571: two reviewers, one for correctness and one for the tests, the documents, and the rules. A check of each finding followed. Twelve findings were left, five P2 and seven P3, and none was refuted.

## Scope

The first version applied what a field held whenever the field went. So it also stored half a word that nobody had left: when another tab deleted one of two selected figures, when a read failed for a moment, and when the screen failed. The scope of the issue now says what decides: **an edit is made only as the user goes to something else**.

## Main changes

- **A place that changed says that the user went** (`Place` and `useLeaving`, `apps/web/src/model/leaving.ts`). A place is a choice of the user that decides which fields show: the address and the shell, the selection, the tab, the object of a sheet over the page, the open group of the default colours, and the item that a shared colour picker shows. A field that goes while its places are as they were sends nothing and says nothing. So does one whose places go along with it, as when the screen fails.
- **The selection as the user made it** (`useUserSelection`, both shells). An object that leaves the selection by itself leaves its key alone. The engine tells the two apart (`onSelectionChange`), and so does the model tree. The fields of the other objects stay, with the text and the focus. The linked model tree, which selects what the user selected in a view, does not make another selection either.
- **What takes the screen away goes first.** The details sheet of a view that left the model goes before the address changes. A lost access allows no edit from that moment on.
- **A field that goes as the session ends or changes sends nothing.** The sign-out here first leaves the field that holds the focus, as a press elsewhere does.
- **The browser's own report is not heard as a field goes.** Chromium reports a change of a number field that has the focus as the page takes it away. The classic number fields and the colour pickers stop listening just before.
- `apps/web/src/editing/goneObjects.ts` is gone: no read in the cache decides any more whether an object exists.

## The findings

1. **A deletion by another tab took the field of several objects away, and applied the half-typed value.** The fields stay for the objects that are left. In the touch shell they also stay when the shown one is deleted. The classic panel is that of the object shown, so it goes with it, and sends nothing.
2. **An old 404 made the edit of an existing object vanish.** What shows an object decides: a panel whose read does not find it goes, and sends nothing. An older error of another read says nothing any more.
3. **A gesture that waited when the user became a reader was not taken back.** Only a field that goes asks for the access of that moment. Every other edit goes as before the pull request, with its refusal.
4. **The error screen said that a text was lost, but it was stored.** A screen that fails gives the typing up, as #328 decided, also when it fails on what the user went to. Its texts and the decision are unchanged.
5. **A classic property cell outlived its row.** Its typing ends as the row goes. Nothing is sent, then or later.
6. **A name typed for several objects was not applied when one was gone.** Those that are left get it when the user goes to something else (`leaveOutGone`, `packages/editing/src/operations.ts`). A name that is entered is still refused as a whole, with its message. So is any edit of several objects of which only the app-api finds that one is gone. The first summary now limits its statement to the figures of a view, for which it held.
7. **A read that failed stored an unfinished text.** Such a panel sends nothing. The text was then lost; since #596 the panel stays when the read gets no answer, and the text with it.
8. **In the Colours tab, a picker that stayed open made a second edit.** What it reports for the item before is no choice for the item shown. A click opens it for that one.
9. **The change did more than its issue said.** The issue now names the classic fields, the fields that stay, Escape, and deleted objects. Taken out: the classic label expression that a refusal gave back is sent again at a blur, as on `main`.
10. **The choices were in no table of decisions.** They are a row in the index (`docs/adr/README.md`) and decision 20 of `docs/touch-shell-plan.md`. ADR-0016 has the rule for the session.
11. **Three parts had no test.** The two that judged an object by the cache are gone. A deleted folder, a deleted view, and the rows typed for two legends have a test.
12. **The 36 mutations were 35.** The first summary now says 35.

## Not fixed

None. Two limits stay:

- A text in a view that someone else deletes is lost, as before #571. So was one in a panel whose read fails; since #596 the panel stays when the read gets no answer.
- In the classic shell, an opacity typed for several figures is lost when the one shown is deleted.

## Tests

- `apps/web/test/leaving.test.tsx`: the findings above, each kind of field at another tab, and the ways in which a field goes while the user stays. Four tests of other files no longer type their text back at the end, as the end of a test is no choice of the user.
- `apps/web/test/leavingWorkbench.test.tsx` is new: the view and the model tree of the whole classic shell, while another tab deletes what is selected.
- `nestedConnections.test.tsx` has the gesture of finding 3. `legend.test.tsx`, `colourPicker.test.tsx`, `appearanceDefaults.test.tsx`, `touchTools.test.tsx`, and the tests of the engine and of `packages/editing` have their parts.
- `formatting.spec.ts`: a new GUI flow, in which another client deletes one of two figures while an opacity is typed for both, and then the other.
- Mutations: 59 one-line changes to the code, each of which fails a test. Among them: a field that applies whatever took it away, each place that says nothing of a move, a selection that is kept taken for a new one, every edit asking for the access of that moment, a cell that outlives its row, a picker heard for the item before, and a number field heard as it goes.

## Validation

- `pnpm check` passed on the final code: 7,440 unit tests passed and 2 skipped, and the 32 performance tests passed.
- On a fresh smoke stack with Trilibre `main` at `337f3a1`: `pnpm smoke:integration` passed its 174 steps, and of the GUI specs `formatting` and `touch-shell-style` 22 tests passed and one failed. That one is the new flow, near its end: its own locator of the heading "Layered View" also matched "Layered Viewpoint" of the hints. By the snapshot of the page at that moment, the heading, the empty Undo, and the absence of a message were as the flow expects. The locator is exact now. The flow has not run to its end since, which the pull request's CI does.
- In Chromium, with the app against the fixtures of the unit tests: the 30 combinations of the first summary each apply once, to their object. Another tab that deletes one of two selected figures, a read of the panel that fails, and a session that ends or changes in another tab send nothing, in both shells. The report of a removed number field was found there: the unit tests' page makes none by itself, so a test now does as Chromium.
- Not run: the rest of the GUI suite, which the pull request's CI runs with the smoke suite, any browser but Chromium (WebKit waits for #206), and the comparison with Archi's images, as nothing is drawn in another way.
