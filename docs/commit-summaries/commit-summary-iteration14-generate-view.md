# Commit summary: iteration 14, Generate View

## Scope

Workset 5 of iteration 14 (copy, paste, generate view, and find). Generate View For... works from the model tree and from a view: the `generateView` operation of the app-api, with the rules of `core` from workset 2 and a layout by ELK, and its dialog. The user approved the addition of `elkjs` on 2026-10-16. The same day the user accepted that a paste of a whole view stays over the mutation budget, and decided that Paste Special keeps its question and that Whole Word applies to Replace; `docs/todo.md` records these decisions.

## Main changes

- **The layout** (`apps/app-api/src/models/layout.ts`):
  - ELK's layered algorithm (`elkjs` 0.12, EPL-2.0 or GPL-3.0, used unmodified as a library) places the objects along the relationships, left to right.
  - The room is whole grid steps: 36 between the objects of a layer and 72 between layers, with a margin of 24.
  - The places are snapped to the grid of 12, so that no two objects overlap.
  - ELK is loaded at its first use.
- **The `generateView` operation** (`buildGenerateView`):
  - It refuses what is not an element, an element that the viewpoint does not allow (400 `NotApplicable`), a viewpoint that is not installed (400 `UnknownViewpoint`), and an unknown element (404).
  - It reads, through the HealthyData API:
    - the relationships of the selected elements, with the classes of their ends and the ends of a related relationship;
    - then those of the elements on the view;
    - then those at the relationships that get a connection, along their chains.

    `generatedViewContent` decides what the view shows. The relationships are taken in the order of their IDs, so that the same model gives the same view.
  - Each object gets the default size of its figure under the model's appearance defaults (`newComponent`, notation's `defaultSize`), and a circular connection gets Archi's three bendpoints.
  - The view is written as one restore at the end of the top-level Views folder; the inverse deletes it.
- **The contract:** `GenerateViewOperation`; the OpenAPI document and the generated client.
- **The app-api's image** (`apps/app-api/Dockerfile`) and `package.json`: `elkjs`, and `@webarchi/notation` for the default sizes.
- **The dialog** (`apps/web/src/workbench/views/GenerateView.tsx`, Archi's `GenerateViewDialog`):
  - It has the view's name, "Generated View for" the first element; the viewpoints that allow every selected element, None first; and "Add all available connections".
  - The last viewpoint, when it fits, and the option are remembered for the browser.
  - The view opens once it is generated, as one "Generate View" in the history.
- **The menus:**
  - Generate View For... (Ctrl+G) in the model tree's menu, after Rename..., enabled when an element is selected;
  - in the view's menu, after Select Objects of Same Type, shown when a selected object shows an element.
- **Documentation:** `docs/technology-choices.md` records `elkjs` as chosen; `docs/testing.md` lists the smoke step, the measurement, and the GUI flow; `docs/todo.md` records the user's decisions of 2026-10-16.

## Archi sources

From `archi-master/com.archimatetool.editor/src/com/archimatetool/editor/` (MIT):

- `tools/GenerateViewCommand.java` (the content, ported in workset 2) and `tools/GenerateViewDialog.java` with `tools/messages.properties`;
- `diagram/actions/GenerateViewAction.java` and `views/tree/actions/GenerateViewAction.java`, with their `messages.properties`;
- `TreeModelView.fillContextMenu` and `ArchimateDiagramEditorContextMenuProvider` (the places in the menus);
- the key M1+G of `plugin.xml`.

ELK's code is not copied; the library is used as it is published.

## Tests

- **`apps/app-api/test/layout.test.ts`:**
  - the source left of its target, on the grid;
  - the same places for the same input;
  - an edge to an object outside the layout, and a loop;
  - no two objects overlapping over 60 random graphs of up to 30 objects of every default size (fast-check).
- **`apps/app-api/test/generate-view.test.ts`** on Archisurance:
  - Client with the elements related to it and the connections of its relationships;
  - the view at the end of the Views folder, and the inverse that deletes it;
  - "Add all available connections";
  - the organisation viewpoint;
  - views of the six elements with the most relationships, and of them together, without overlap;
  - the refusals.
- **`apps/app-api/test/round-trip.test.ts`:** a generated view with every connection. The export passes Archi's checker and reads as the stored model.
- **`apps/web/test/views.test.tsx`:** Ctrl+G in a view, the dialog with its proposed name and the viewpoints for a business actor, the operation sent, the view opened, and the choice remembered. The menu lists of the tree (`contextMenu.test.tsx`, `treeSelection.test.tsx`) and of the view have the new item.
- **`tests/gui/specs/generate-view.spec.ts`** (Playwright, smoke stack): from the tree with Ctrl+G, opened without overlapping figures and undone; from the view's menu with a viewpoint and every connection, offered again by the next dialog. After every flow the export passes Archi's checker. `selection.spec.ts` lists the tree's new item.
- **`tests/integration/operations-smoke.mjs`:** a generated view for an actor with every connection, without overlap, deleted by its inverse.
- **`tests/integration/measure-mutations.mjs`:** a generated view for the element with the most relationships.

## Deviations from Archi

- **The layout is ELK's,** with no two objects overlapping. Archi places the selected elements in a column and the related ones in columns of nine, where a grouping overlaps its neighbours.
- **Chains of connections to connections are followed to their end** (workset 2).
- **The related elements and the connections come in the order of the relationships' IDs.** Archi takes the order of each element's relationships; the layout makes the order of no consequence for the picture.
- **The dialog remembers its choice per browser,** where Archi keeps it in its preferences.

## Validation

- **`pnpm check`:** passed, with 1822 tests and the performance tests.
- **The GUI flows** `generate-view.spec.ts` (2 of 2) and `selection.spec.ts` (2 of 2) passed on the smoke stack rebuilt with this app-api and web, with the Chromium of Playwright's cache (`WEBARCHI_CHROMIUM`).
- **The smoke suite** (`pnpm smoke:integration`, on a clean `webarchi-smoke` with this app-api): 80 of 80 steps passed, with the generated view of an actor in 417 ms.
- **The mutation measurements** (`pnpm measure:mutations` on a clean smoke stack, [measurements/iteration14-mutations.md](../measurements/iteration14-mutations.md), "Generate View, workset 5"): a generated view for the element with the most relationships, with every connection, takes 0.75 s on Archisurance and 0.67 s on the large model, within the budget.
- **Preview:** updated with `pnpm stack:preview:update`, with the install profile `demo` and the imported models kept.
- **HealthyData:** `main` `a7c0f3a`.

## Known limitations and follow-up

- Generate View lays out top-level objects only; it nests nothing, as Archi does.
