# Commit summary: iteration 14, review fixes

## Scope

The fixes of the Claude review of pull request [#18](https://github.com/SynArch-NL/WebArchi/pull/18) (iteration 14, copy, paste, generate view, and find), posted as a comment review on GitHub with 18 findings. All 18 are fixed here.

## Fixed

- **1. A paste inside a compound corrupted the concepts it copied** (`apps/app-api/src/models/overlay.ts`). Every overlay numbered its pending triples `pending:1`, `pending:2`, … alike, and the paste's overlay over a compound's took the compound's inserts for its own: it dropped one of its own inserts and lost the delete. Each overlay now numbers its inserts under a prefix of its own. The nested overlay of a reconnect (since iteration 12) was open to the same and is fixed with it. Test: `apps/app-api/test/paste.test.ts`, a compound of a rename and a paste of a group; without the fix, a copied concept has no folder.
- **2. A view Replace could take its names from a read that began before its versions** (`ViewEditor.tsx`, `queries.ts`). TanStack Query joins a read of the view that is under way; a replace now reads the view on its own (`readView`). Test: `apps/web/test/findReplace.test.tsx`, a Replace while an older read of the view answers late, after someone else's rename; without the fix, the rename starts from the older name.
- **3. Whole Word knew ASCII letters only** (`packages/core/src/find-replace.ts`). The boundaries are now set as `\b` sets them, with the letters, marks, and digits of every script: "Café" is a whole word in "Café Bar", "Co" none in "Coördinatie". Recorded as a deviation in the header. Test: `packages/core/test/find-replace.test.ts`; Archi's cases still pass.
- **4. A copy that answered after a later one replaced it on the clipboard** (`clipboard.ts`). Only the copy started last is kept, and none that answers after the clipboard was emptied, as a cut in the tree empties it. Test: `apps/web/test/copyPaste.test.ts`.
- **5. Copy and Cut did not wait for a move by the keys or an edit under way** (`ViewEditor.tsx`, `commandStack.ts`, `EditingContext.tsx`). A copy now makes a resting move at once (`flush`), and reads the snapshot once the edits handed over are done (the view's `order`, then the command stack's new `settled`). Test: `apps/web/test/views.test.tsx`, Ctrl+C right after an arrow key; the move is made before the snapshot is read.
- **6. `selectWhenShown` reset the read shown to a gesture's scene** (`ViewEditor.tsx`). Selecting the pasted objects is now a part of its own (`selectCreated`); the read shown and its versions stay. No test: the state is internal to the editor; the paste flows of `views.test.tsx` and `clipboard.spec.ts` pass.
- **7. Replace in the tree did not reach matches past the first 1000** (`treeFind.ts`, `queries.ts`). The names are read again with the find read's maximum of 5000. Test: `findReplace.test.tsx` checks the limit of that read.
- **8. A snapshot without a concept that a component shows answered 500** (`operations.ts`). The paste refuses it with 400 `InvalidObject` before it reads anything else. Test: `paste.test.ts`, into the same model and another one.
- **9. Select in Model Tree selected nothing when one tree path failed** (`properties/sections.tsx`). It shows what it can read; when it can read nothing, the first failure is the answer. Test: `views.test.tsx`, with the path of one object answering 404.
- **10. A copy too large for the browser's storage left the copy before it there** (`clipboard.ts`). The stored copy is now removed, so that another tab finds none rather than an older one. Test: `copyPaste.test.ts`.
- **11. The two new read routes had no bound** (`docs/adr/0011-read-models-over-healthydata.md`, `tests/integration/read-smoke.mjs`, `tests/integration/operations-smoke.mjs`). ADR-0011 lists the find and the snapshot with their HealthyData calls, and says that the snapshot is the one POST among the reads. The read smoke checks that the find takes no more calls than the search of the same text, the operations smoke that the snapshot takes no more than the view's read and one. `docs/testing.md` says so.
- **12. `docs/archi-analysis.md` misdescribed find/replace and copy and paste.** Archi's find/replace searches names and the text of notes; the connections of a copy are every one between copied objects; §4.6 names the deviations of the refinement, and the strategy is "Port (rules) / Rebuild (actions) / Improve (layout)".
- **13. `THIRD_PARTY_NOTICES.md`** now names the ported test cases in `apps/app-api/test/paste.test.ts`, `apps/app-api/test/find.test.ts`, and `packages/notation/test/scene.test.ts` (`SelectAllActionTests`).
- **14. `commit-summary-iteration14-quick-add.md`** had no "Known limitations and follow-up"; the section is added, marked as added by these fixes.
- **15. The figures of the result in `docs/development-plan.md`** now span the three runs of the iteration: a paste of one object 0.19 to 0.46 s, a Replace All of ten 0.21 to 0.37 s, a paste of a view as references 0.90 to 1.60 s and as copies 1.40 to 2.79 s.
- **16. The licence of `elkjs`** is given as the package declares it, EPL-2.0 or GPL-3.0-or-later, in `docs/technology-choices.md`, `docs/development-plan.md`, `docs/todo.md`, and `apps/app-api/src/models/layout.ts`. The earlier commit summaries keep their wording.
- **17. `docs/todo.md`** no longer claims 409 paths for the paste, which expects no versions, and says that a GUI flow may read the demo model but edits only a model it imports.
- **18. The comment of `SearchCriteria`** in `reader.ts` is back above it.

## Also in this commit

- **Two heavy tests get a limit of 30 s** instead of vitest's 5 s: the overlap property of `apps/app-api/test/layout.test.ts` (sixty layouts by ELK, added in workset 5) and the first test of `apps/app-api/test/read-routes.test.ts`, which starts the app. Alone they take 1.8 s and 0.5 s, but under the load of the full check on this machine they crossed 5 s in three runs of today, each time with every other test passing; nothing in them is weakened.
- **The order of the reads of a view Replace** (`findReplace.test.tsx`) is checked so that the re-read after the Replace before may come in between, as it did in the CI run of the pull request.

## Validation

- **`pnpm check`:** passed in full, with 1861 tests in 154 files and the performance tests. Two runs before it stopped on timeouts under the load of the machine (a vitest worker that did not start, and tests at their limit), each with every test that ran passing; see "Also in this commit".
- **GUI:** on the smoke stack rebuilt with these fixes, 40 of 40 flows passed: `clipboard.spec.ts`, `find-replace.spec.ts`, `select-actions.spec.ts`, `views.spec.ts`, `acceptance.spec.ts` (with the two sessions on a Replace All), `diagram-editing.spec.ts`, and `quick-add.spec.ts`, with the Chromium of Playwright's cache (`WEBARCHI_CHROMIUM`). The full suite passed at the close (89 of 89); these fixes touch no other flow.
- **Smoke tests:** `pnpm smoke:integration` on a clean `webarchi-smoke` passed 82 of 82 steps, with the new bounds: the find of the demo model and the kitchen sink in 27 calls against 28 of the search, and the snapshot within the view's read and one.
- **Preview:** updated with `pnpm stack:preview:update`, with the install profile `demo` and the imported models kept.
- **HealthyData:** `main` `a7c0f3a`.
