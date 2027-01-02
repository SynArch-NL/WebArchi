# Commit summary: the folder view is virtual, and shows every match of Find All (#307)

Closes #307, with the pull request that holds its other items (`commit-summary-307-touch-as-classic.md`).

## Scope

- **The folder view of the touch shell has only the rows in sight in the page,** as the view picker has (#280), so that a folder with thousands of relations opens and scrolls on a phone.
- **`Find All` and `Replace All` of Find/Replace in the model show all their matches,** marked in the folder view, with how many lie in each folder. Until now they showed the sheet of the first.

## Changes

- **`apps/web/src/touch/VirtualRows.tsx`** (new): the virtual rows of the view picker (`ViewPicker.tsx`), which both lists now use. The row with the focus stays in the page, and so does a row that the caller names, the one whose handle is dragged. A row asked for comes to the middle of the list, once.
- **`apps/web/src/touch/Browse.tsx`**: its rows by `VirtualRows`. The path, the button `New`, and the notes lie above what scrolls, and a folder that the user opens shows from its first row. `FolderView.tsx` gives the scrolling element to it.
- **`apps/web/src/touch/TouchModel.tsx`**: several matches open the folder view at the folder of the first that has a row; one match shows its sheet, as before.
- **Texts**: the number of matches, the model itself as one of them, the number below a folder, and a failure to read the folder that no longer names Show in Model alone.
- **Documents**: the touch plan (§2.6, and its table of tests) and `docs/testing.md`.

## Archi

Nothing ported. Archi's Find All selects every match in the model tree (`com.archimatetool.editor/src/com/archimatetool/editor/ui/findreplace`, `views/tree/TreeModelViewerFindReplaceProvider.java`), which expands their folders; the folder view shows one folder at a time, so it tells where the others lie.

## Choices

- **Virtual, and not a recorded limit:** the view picker's rows did it already.
- **The path above what scrolls.** Show in Model and Find All bring a row to the middle of a long list, where the path and the number of matches would be out of sight, and a row far down can now be dragged onto a folder of the path.
- **The folder view, and not a list of matches of its own,** which would be a third place to choose, open, and move an object.

## Tests

- `folderRows.test.tsx` (new), on a folder of 5,000 relations: the rows in the page, and the place that each tells; a folder opened at its first row; the focus and a drag over a scroll; Show in Model, once; and Find All with matches in two folders and the model itself, and with one match.
- `touchMenus.test.tsx`: Show in Model as before; its test of the row that comes in sight moved to the new file.
- **GUI flows**: `touch-shell-tools.spec.ts`, where Replace All shows its two matches in the folder view, and `touch-shell-many-views.spec.ts`, where the folder of 5,002 views holds fewer than 200 rows in the page.
- **Mutations by hand**, each of which made at least one test fail: the focused row not kept; the dragged row not kept; a wrong place told; the row asked for brought back at every read, and brought to the top; the model left out of the number, and named when it is none of the matches; only the nearest folder counted; the folder view for one match; the folder asked for not opened; and a folder opened where the last one was scrolled to.

## Validation

- `pnpm check`: the generated files, format, documents, dependencies, types, and lint passed, and 10,033 tests with 4 skipped, and the 32 timed ones. One test failed, `text-counts.test.mjs`, on the wording of the number in a folder's row, which did not fit one match; it is now "Found: 1". After that, the tests of the texts, `folderRows.test.tsx`, and `touchMenus.test.tsx` passed, with the types and the lint of what changed.
- In Chromium, against the development server with the recorded answers of the component tests and a folder of 5,000 relations, at the sizes of a phone, a tablet, and a PC: 23 to 35 rows in the page, the last row at the end of the scroll, the first match in the middle of the list, and the keyboard going on through rows that were not in the page.
- Not run here: the smoke suite and the GUI flows, which run in CI with Trilibre at its current `main`; so no Trilibre commit was used.

## Known limitations

- Find All shows at most the 5,000 matches of one answer, as in the classic shell, and its dialog says so.
