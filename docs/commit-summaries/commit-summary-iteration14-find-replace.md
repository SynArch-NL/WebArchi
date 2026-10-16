# Commit summary: iteration 14, Find/Replace

## Scope

Workset 6 of iteration 14 (copy, paste, generate view, and find). Find/Replace works in the model tree and in a view: the find read of the app-api for the tree, a modeless dialog opened with Ctrl+F and from the menus of the tree and the view, and Find, Find All, Replace, and Replace All in both, with the rules of `core` from workset 2. Whole Word applies to Replace too, as the user decided on 2026-10-16.

## Main changes

- **The find read** (`GET /api/models/{modelId}/find`, `reader.find`):
  - It answers the nodes of the model tree whose name holds the text, with `matchesInTree`: the model, elements, and views; user folders only with `folders`, relationships only with `relations`; Case Sensitive and Whole Word.
  - The matches come in the order of the tree from the model down, collapsed folders too, each with its folder path; `total` counts them all, and at most `limit` (1000 by default) are answered.
  - `next` is the match after `from` (the first selected object, or the model's ID), or before it with `backward`, with `findNext`; it does not wrap around, as Archi's tree does not. Without `from` it is the first or the last match; an empty `from` asks for none.
  - It only reads. The search and the find share the helpers that order the tree (`folderPaths`, `treeOrder`, `treeGroups`), taken out of the search.
  - The contract (`FindQuery`, `FindMatch`, `FindResponse`), the OpenAPI document, and the generated client.
- **The dialog** (`apps/web/src/workbench/FindReplaceDialog.tsx`, Archi's `FindReplaceDialog`):
  - It is modeless, at the top right of the workbench, with Find and Replace With and their histories for the session, Forward or Backward, Case Sensitive, Whole Word, Include Folders (the tree only), and Include Relations.
  - Its buttons are Find (the default), Find All, Replace, Replace All, and Close. It shows "Not Found" when an action finds nothing, and the reason when a read fails. Escape closes it.
  - The options are remembered for the browser. The dialog closes with the workbench.
- **The parts that it acts on** (`findReplace.ts`): the tree and each view register what the actions do in them; the dialog acts on the part from which it was opened last.
- **The model tree** (`tree/treeFind.ts`, Archi's `TreeModelViewerFindReplaceProvider`):
  - Find reads the next match after the first selected item and selects and shows it; Find All selects every match, with the folders above them opened (`reveal` now takes more items).
  - Replace renames the first selected item when its name matches, and otherwise finds the next one. Replace All renames every match as one "Rename", with the versions read when it starts.
- **A view** (`views/viewFind.ts`, Archi's `DiagramEditorFindReplaceProvider`):
  - It is searched in the browser, in the order of `viewFindCandidates`; Find starts again at the other end, as Archi's does, and Find All selects every match.
  - A replace reads the view again first, so that it changes the texts as they are, and changes the content of a note, or the name that a component shows: its concept's, the referenced view's for a view reference, or its own. A concept shown more than once is renamed once. Replace All is one "Replace Text".
- **Replace All changes at most 1000 names,** the most operations that one compound edit holds. With more matches it changes nothing and says so.
- **The menus:** Find/Replace... (Ctrl+F) before Properties in the menus of the tree and of the view.

## Archi sources

From `archi-master/com.archimatetool.editor/src/com/archimatetool/editor/` (MIT):

- `ui/findreplace/FindReplaceDialog.java`, `ui/findreplace/AbstractFindReplaceProvider.java`, `ui/findreplace/IFindReplaceProvider.java`, and `ui/findreplace/messages.properties`;
- `views/tree/TreeModelViewerFindReplaceProvider.java` and `diagram/DiagramEditorFindReplaceProvider.java` (with `diagram/messages.properties` for "Replace Text");
- `model/impl/DiagramModelReference.java` (`setName` renames the referenced view), from `com.archimatetool.model`.

The rules themselves were ported in workset 2 (`packages/core/src/find-replace.ts`). The dialog and the providers are rebuilt; no code is copied.

## Tests

- **`apps/app-api/test/find.test.ts`:** the cases of Archi's `TreeModelViewerFindReplaceProviderTests` on `testFindReplace.archimate` and Archisurance, each model searched on its own (its counts add up to Archi's, which searches both in one tree); the order of the tree, folders and relations, the next match forward and backward without wrapping, the model as a match, the limit, and the refusals.
- **`apps/app-api/test/health.test.ts`:** the route is in the OpenAPI document.
- **`apps/web/test/viewFind.test.ts`:** what a replace in a view changes: a concept shown twice once, a plain connection, a note's content, a group, a view reference's view; a hidden connection left out; Whole Word and Case Sensitive.
- **`apps/web/test/findReplace.test.tsx`:**
  - in a view: Ctrl+F, Include Folders disabled, Find wrapping around, Backward, Find All, "Not Found", and Escape; Replace that finds the next match first, a single rename, and Replace All as one compound;
  - in the tree: the find read with its parameters and the selection as `from`, the match selected, Find All, Replace All as one compound, and the refusal over 1000 matches.
- **The menu lists** of the tree (`contextMenu.test.tsx`, `treeSelection.test.tsx`, `tests/gui/specs/selection.spec.ts`) and of the view (`viewMenu.test.ts`, `views.test.tsx`) have the new item.
- **`tests/gui/specs/find-replace.spec.ts`** (Playwright, smoke stack, on a copy of Archisurance): in the tree, Find and Find All with Case Sensitive, and Replace All undone by one Undo; in a view, Find wrapping around, Replace with Whole Word, and Replace All with its undo. After every flow the export passes Archi's checker.
- **`tests/integration/read-smoke.mjs`:** the find of the demo model and the kitchen sink against the file: the matches and their count in the order of the tree, with and without folders and relations, and the next match. `smoke-suite.mjs` expects the route in the OpenAPI document.

## Deviations from Archi

- **Whole Word applies to Replace,** and the replacement is inserted as typed (workset 2).
- **The dialog acts on the part from which it was opened last.** Archi's acts on the active part; WebArchi's parts have no shared notion of the active part yet.
- **A replace in a view reads the view again first,** so that a name changed by someone else since the view was read is not overwritten from a stale text.
- **Replace All in the tree renames the matches that the find read answers.** It refuses more than 1000, the limit of one compound edit; Archi has no limit.
- **Find/Replace... is in the context menus,** since WebArchi has no Edit menu (refinement of iteration 14).

## Validation

- **`pnpm check`:** passed, with 1841 tests and the performance tests. Two earlier runs, one next to the GUI tests, timed out three tests under the load of the machine (the first read of `read-routes.test.ts`, the overlap property of `layout.test.ts`, and `operations.property.test.ts`); each passes alone in a tenth of its limit, and the tree read takes the same 0.5 s with the reader before this workset.
- **The GUI flows** `find-replace.spec.ts` (2 of 2) and `selection.spec.ts` (2 of 2) passed on the smoke stack rebuilt with this app-api and web, with the Chromium of Playwright's cache (`WEBARCHI_CHROMIUM`).
- **The smoke suite** (`pnpm smoke:integration`, on a clean `webarchi-smoke` with this app-api): 82 of 82 steps passed. The find reads the demo model in 27 HealthyData calls, as many as the search (28).
- **Preview:** updated with `pnpm stack:preview:update`, with the install profile `demo` and the imported models kept; Find in the Layered View of the demo model selected and showed the match, and "Not Found" showed for a text without one. Nothing in the preview was changed.
- **Not run:** the mutation measurements, since Replace All uses the measured `rename` and `setContent` in a compound; the conflict of two sessions on a Replace All (workset 9).
- **HealthyData:** `main` `a7c0f3a`.

## Known limitations and follow-up

- The conflict of two browser sessions on a Replace All is a case of the acceptance (workset 9).
- Find All in the tree selects at most 1000 matches.
- The search of a view reads the content of a sketch's sticky, as Archi does, while WebArchi draws its name until sketches come (iteration 19).
