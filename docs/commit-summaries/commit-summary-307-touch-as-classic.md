# Commit summary: the touch shell matches, reads, and reports as the classic shell does (#307)

Refs #307. Its folder view and Find All, which both change `touch/Browse.tsx`, follow in a pull request of their own.

## Scope

- **The pickers match the stored name,** in the browser as the app-api does past one answer of 5,000 matches. Until now the browser matched the label, which for an object without a name is the name of its type.
- **The Validator of the touch shell tells that the model changed since,** in its sheet and in the count beside the view, as the classic panel does.
- **The relations and the views of a concept are read while their part of the sheet is in sight,** not for every selection or in a folded sheet.
- **A new view is made with its viewpoint in one operation,** so that one Undo takes it back.

## Changes

- **`apps/web/src/touch/modelSearch.ts`**: a text is looked for in `name`.
- **`apps/web/src/model/validation.ts`**: `changedSince`, the one comparison, which `workbench/validator/ValidatorPanel.tsx` and `touch/ValidatorSheet.tsx` use. The touch sheet now also says when it validated when nothing was found, as the classic panel does. The count (`touch/TouchView.tsx`) has a dashed border then, and its name says why.
- **`apps/web/src/touch/inSight.ts`** (new): whether a part of a sheet is on the screen, by the browser's `IntersectionObserver`.
- **`apps/web/src/touch/ObjectDetails.tsx`**: `useConceptParts` reads the two parts. The sheet shows its fields without waiting for them. A part that could not be read says so in its own place, and one out of sight does not hold the sheet back (#596). `ObjectSheet.tsx` goes by the same parts for the actions in its head.
- **`apps/web/src/touch/touchConnect.ts`, `views/connectionEdits.ts`**: `⊕` shows at every selection of an editor, and asked for the relationships of the selected concept then. It now reads those of both ends as it is dragged. A plain connection, which goes by no relationship, reads none in either shell.
- **The app-api**: `createView` takes an optional `viewpoint`. Without it, nothing changes for a client. `checkViewpoint` (`models/editor/stored-checks.ts`) is the one check of an installed viewpoint, for this operation, `setViewpoint`, and `generateView`. The API description and the generated client follow.
- **Documents**: the touch plan (§2.2, §2.4, §2.7, and decisions 21 to 23) with its row in the index of decisions, ADR-0014, the performance plan (C3), and `docs/testing.md`.

## Archi

Nothing ported. Archi's search of the model tree matches the stored name too (`com.archimatetool.editor/src/com/archimatetool/editor/views/tree/search/SearchFilter.java`). Its New ArchiMate View has no viewpoint (`TreeModelViewActionFactory`); the viewpoint in `New View` was the touch shell's already.

## Choices

- **The stored name, not the label.** The label could only match past 5,000 by a change of the app-api's search, which both shells use. What a user loses: in the pickers, an unnamed object is no longer found by the name of its type, nor a name of several lines by words on both sides of a line break.
- **Parts in sight, not tabs.** Two tabs more would hide the relations and the views behind a tap.
- **One operation, not a compound.** `setViewpoint` expects the version of the view, which only the app-api can compute.

## Tests

- `modelSearch.test.tsx` (new): a text finds the same below and above one answer. `reader.test.ts` of the app-api: it matches the name and not the label.
- `touchTools.test.tsx`: the sheet and the count tell of a change, with issues and without, until the next validation.
- `touchParts.test.tsx` (new), with an observer for the tests (`apps/web/test/inSight.ts`, started by `setup.ts`): nothing is read for a selection, under a folded sheet, or out of sight; each part is read as it shows, and after a change once it shows again; what could not be read again holds the sheet only while it is in sight; and a refusal shows in its part alone. `touchConnectDropped.test.tsx`: `⊕` reads for a drag and not for a selection.
- `creation.test.ts` and `operations-undo.property.test.ts` of the app-api: the view with its viewpoint, its inverse, and the refusals. `touchViews.test.tsx` and `touchCreateWhileRead.test.tsx`: one operation, and one Undo.
- **GUI flows**: `touch-shell.spec.ts` holds in a browser that the two reads come only once the open sheet shows the parts. The flows that use them scroll there first (`partsRead` in `tests/gui/support.ts`), and `detailsRead` waits only for what is in sight.
- `keptPlaces.test.tsx` and `leaving.test.tsx`: a 404 of the relations or the views takes the place of that part, and no longer of all the details; one of the concept itself still does.
- **Mutations by hand**, each of which made at least one test fail: the label in place of the name; `changedSince` with its condition turned; the relations read at once; a part out of sight that still holds the sheet; the actions of the object sheet without the parts; `⊕` that reads for a selection; `⊕` that does not read its source; and the new view without its viewpoint.

## Validation

- `pnpm check`: the generated files, format, documents, dependencies, types, and lint passed, and 10,039 tests with 4 skipped, and the 32 timed ones. One test failed, of `leaving.test.tsx`, which expected a 404 of the relations alone to take all the details; it now answers so for the concept, and its file passed after that (242 tests).
- In Chromium, against the development server with the recorded answers of the component tests, at the sizes of a phone, a tablet, and a PC: no read of the two parts for a selection with the sheet folded, and both once they show.
- Not run here: the smoke suite and the GUI flows, which run in CI with Trilibre at its current `main`; so no Trilibre commit was used.

## Known limitations

- A part that comes in sight for the first time says "Reading…" until it is read, and what lies below it then moves.
