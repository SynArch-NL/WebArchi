# Commit summary: iteration 14, Codex review fixes

## Scope

The fixes of the Codex review of pull request [#18](https://github.com/SynArch-NL/WebArchi/pull/18) (iteration 14, copy, paste, generate view, and find), posted at `f8ae57b` as a comment review on GitHub with three P2 findings, in addition to the Claude review (`commit-summary-iteration14-review-fixes.md`). All three were checked in the code and are fixed here, each with a regression test that fails without its fix. The fix of the second finding changes how a replace in the model tree reads, so that a whole class of the same cause goes: a replace no longer depends on a bounded list of matches at all.

## Fixed

- **1. [P2] Find All silently selected only the first 1000 tree matches** (`apps/web/src/workbench/tree/treeFind.ts`, `findReplace.ts`, `FindReplaceDialog.tsx`). Find All now asks for the find read's maximum (5000), and when the model has more matches it says so in the dialog: "Selected the first 5000 of 6000 matches." An action of a provider may answer such a note (`FindOutcome`). Test: `apps/web/test/findReplace.test.tsx`, a find read with a total above its matches.
- **2. [P2] A single Replace could not reach a selected match past the first 5000** (`apps/app-api/src/models/reader.ts`, `read-contract.ts`, `apps/web/src/editing/operations.ts`, `treeFind.ts`).
  - The versions read (`GET /api/models/{modelId}/versions`) now answers each object's name with its version, both from the same read. It is a field added to the answer; the other users of the read are not affected.
  - A replace in the tree reads the selected object's or every match's version and name together (`readCurrent`, which takes the model's from its details) and renames from that name. It no longer reads the matches again, so a match anywhere in the tree is replaced, and a Replace All makes one find read fewer (27 calls less).
  - A rename by someone else after that read still makes the edit conflict (409), and a match whose name no longer matches is left out (Replace finds the next one).
  - Tests: `apps/app-api/test/read-routes.test.ts` (the names of a concept, a view, a folder, and a component); `findReplace.test.tsx`, a Replace of the selected match without any find read, and Replace All in the order find, versions, edit.
- **3. [P2] An older copy still being read in one tab could replace a newer copy from another tab** (`apps/web/src/workbench/clipboard.ts`). Each copy has a mark of its own, kept by its pastes. When another tab's storage event brings a copy with another mark, or empties the clipboard, a copy that this tab is still reading is dropped; a paste in the other tab, which only moves the offset of the same copy, drops nothing. Test: `apps/web/test/copyPaste.test.ts`, both interleavings with a storage event.

## Also in this commit

- **The recorded fixtures of the web** (`apps/web/test/fixtures/operations.ts`) were recorded again on purpose with `scripts/record-web-fixtures.mjs` from a clean smoke stack, as the versions answer has the names now: the versions answer gains the names, and the versions, times, and paths of the freshly imported copy differ. `archisurance.ts` and `metamodel.ts` came out unchanged.
- **The acceptance of two sessions on a Replace All** (`tests/gui/specs/acceptance.spec.ts`) holds the first session's edit instead of its second find read, which no longer exists, while the other session renames a match; the outcome is the same conflict.
- **The read smoke** checks the names of the versions read against the files.
- **Tests that read the versions answer:** `apps/app-api/test/components.test.ts` expects the names too.
- **Documents:** ADR-0011 (the versions read answers names since iteration 14), `docs/testing.md`.

## Validation

- **`pnpm check`:** passed in full, with 1864 tests in 154 files and the performance tests. A run before it found `apps/app-api/test/components.test.ts` still comparing the versions answer without names, which is fixed here; the same run timed out two tests under the load of the machine, as before.
- **GUI:** the full GUI suite passed on the smoke stack rebuilt with these fixes, 89 of 89 flows in 23.4 minutes, among them the two sessions on a Replace All, Find/Replace, and the clipboard flows, with the Chromium of Playwright's cache (`WEBARCHI_CHROMIUM`).
- **Smoke tests:** `pnpm smoke:integration` on a clean `webarchi-smoke` passed 82 of 82 steps, with the names of the versions read checked against the files of the demo model and the kitchen sink.
- **Preview:** updated with `pnpm stack:preview:update`, with the install profile `demo` and the imported models kept.
- **HealthyData:** `main` `a7c0f3a`.
