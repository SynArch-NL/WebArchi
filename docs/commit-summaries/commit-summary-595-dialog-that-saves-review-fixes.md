# Commit summary: the review fixes of the dialog that saves (#595)

The own review of the pull request for #595: correctness and security, and tests and documentation. After the refutation, 8 findings held and no candidate was refuted: five of P2 and three of P3. All are fixed.

## Scope

A modal dialog answers its own `cancel` alone, and no Escape that belongs to an input method. Before, a question or a file chooser within a dialog that was cancelled ended the dialog too. That is older than #595, and in the scope of the issue since this review.

## Findings

1. **Escape within a composition cancelled Manage Templates** (P2), with the texts typed and the templates added in it. An input method takes that Escape to drop what is being composed, and no dialog answers it now. The other dialogs did so before #595 too.
2. **Escape held down started Cancel of Manage Templates again and again** (P3), so that the manager stayed until the key was released. A Cancel that has begun is the last one, and the manager ends without waiting for the new read of the templates.
3. **The GUI flow caught a hook without its Escape in about half of its runs** (P2). It pressed Escape before the browser had taken the focus from the disabled button. It now waits for the focus on the page's body.
4. **The reason against `closedby="none"`** (P2) held for the classic shell alone. The reasons are now those below.
5. **The `cancel` of a question within a dialog ended both** (P2): in the Specializations Manager, a cancelled delete question took the manager with it, and its renames. React passes that event on to the `onCancel` of every ancestor, although it does not bubble in the browser.
6. **A test could not fail, and hid that a file chooser that is left cancelled Manage Templates** (P2). The `cancel` of a file input does bubble.
7. **The first summary listed as measured what was read** (P3): back on a phone. It is corrected there, with the sentence on `closedby="none"` and the one on the mutations of finding 3.
8. **No test held that the focus goes back to where it was rather than to the dialog's first control** (P3). The forced change of a password is now tested with the focus on the new password.

## Changes

- `apps/web/src/dialog/useModalDialog.ts` takes what Cancel does as its first argument, and gives the dialog its `ref` and its key handler: `<dialog {...modal}>`. It listens to `cancel` on the element itself and answers it only when the element is its target. Its one test of Escape leaves out a key of an input method and one that a control took.
- All 15 components with a modal `<dialog>` use it so, and lose their own `onCancel` and Escape. This also holds for the dialogs on `ConfirmDialog`. The three with an Enter of their own (the font, the image gallery, and the gallery of the templates) call the hook's handler first.
- A new dialog cannot leave its Cancel out: without the hook's `ref`, it does not open; without a Cancel, it does not pass the typecheck; and the lint rule on `showModal()` also refuses an `onCancel` on a `<dialog>` (`scripts/lib/lint-rules.mjs`). It could still leave out the hook's key handler, until the second review fixes.
- `apps/web/src/templates/TemplateManagerDialog.tsx`: Cancel, as in finding 2.
- `docs/testing.md` and the index of decisions (`docs/adr/README.md`).

Both shells use the same dialogs. In Modern UI, back sends the topmost dialog its `cancel`, so a question within a dialog now ends alone there too.

The two galleries, the import of CSV files, and the import of a model into the open one also hold a file input, and no longer end when their file chooser is left.

## Why not `closedby="none"` alone

- The page has to answer Escape all the same: the browser sends the dialog no `cancel` for it (measured in headless Chromium 153).
- Chrome knows it since 134 and Firefox since 141, but Safari only since 27.3 of December 2026 (MDN's browser compatibility data). An older browser closes the dialog as before, so that it still has to be shown again.
- By the HTML standard, such a dialog watches for no close request, so that a browser may take back on a phone as a step in the history. The classic shell has no entry there for a dialog, and the step leaves the screen: in headless Chromium, one step back went to the previous address. Modern UI has such an entry, and there the dialog stayed at four steps back. That entry comes again without a tap for a dialog that waits, and Chrome may skip such an entry (`docs/touch-shell-plan.md`, the risks), which would leave the screen. None of this was tried on a phone.

## Archi

Nothing ported.

## Tests

- `apps/web/test/modalDialog.test.tsx`: the `cancel` of a file input in a dialog; the one of a question within it, cancelled in five ways; Escape of an input method, with the focus in a field and nowhere; the forced change of a password with the focus on its second field; and the keys that stay in a dialog.
- `apps/web/test/templates.test.tsx`, on the real Manage Templates: a file chooser that is left, and Escape within a composition, keep the name typed and the template added; and a held Escape sends one delete and one read, and ends the manager while that read is held.
- `apps/web/test/specializationsManager.test.tsx`, on the real manager: a delete question cancelled by back and by Escape keeps the manager and the rename.
- `scripts/lib/lint-listing.test.mjs`: the lint rule on `onCancel`.
- `tests/gui/specs/templates.spec.ts`: the wait of finding 3, and a file chooser that headless Chromium leaves at once.

Mutations that make them fail:

- the listener for Escape on the document removed: 4 unit tests, and the GUI flow in 10 of 10 runs (the unchanged code passed 10 of 10);
- the target of a `cancel` not looked at: 3 unit tests and the flow;
- `isComposing` or the key code of an input method not looked at; a further Cancel that starts, or one that waits for the read; the first control that takes the focus after the one that had it; a `cancel` that is not prevented; the keys not kept in the dialog; a `close` or a `cancel` taken by a dialog that is not on top: unit tests, each of them;
- the mutations of the first summary, on the code as it is now: unit tests, each of them. The flow fails as well when a closed dialog is not shown again, when the one underneath is cancelled too or not shown again, when the focus is not put back, and when a dialog leaves Escape to the browser.

## Validation

- `pnpm check` passes: 7,342 unit and component tests (2 skipped) and the 32 of the performance suite.
- The GUI flow of #595 ran 10 times in Chromium against a stand-in for the app-api, without a failure.
- In headless Chromium, on the built web with the same stand-in: Escape within a composition keeps Manage Templates open; with Escape held down and a read of the templates of one second, the manager was gone within 0.1 s, after one read.
- The smoke suite on a fresh smoke stack with Trilibre `337f3a1` (`origin/main`): 174 of 174 steps.
- The GUI specs `templates`, `specializations` and `touch-shell-back` on that stack: 18 of 18 tests, the last spec in the three touch projects.
- Not run: the other GUI specs, which run in the pull request's CI.
- One test that this change does not touch, of the model tree in `apps/web/test/answeredAgain.test.tsx`, failed once in a run of the web's tests on a loaded machine. It passed three times alone, and in the full check.

## Known limitations

- The fields that take Escape themselves still answer one within a composition, as before: a name edited in place, such as in the model tree, on a view, and in the cells of the managers. So does the font dialog an Enter within one. That is not in the scope of #595, and is issue #621.
- An input method was imitated: by its events in the unit tests, and by the debugging protocol in headless Chromium. No real one was tried, and neither were Firefox, Safari, and a phone.
- The list of checks in `AGENTS.md` names the lint rule by `showModal(` alone; `docs/testing.md` names both parts. The list is issue #622.

Corrected by the second review fixes of #595, which also changed the code ([their summary](commit-summary-595-dialog-that-saves-review-fixes-2.md)): what a new dialog can leave out, and the issues of the two limitations.
