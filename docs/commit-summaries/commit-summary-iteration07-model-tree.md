# Commit summary: iteration 7, the model tree

## Scope

Workset 5 of iteration 7, on the branch `iteration07`: the model tree in the tree panel of the workbench, following the GUI slice protocol (development agreements §11).

- **Screen intent.** Browse a model as in Archi's model tree:
  - the model, then its folders and their contents, in Archi's order and with Archi's icons;
  - a concept that no view shows in italics;
  - the selection drives the properties and hints panels.
- **Contract matrix.** No new contracts: `GET /api/models/{modelId}`, `/tree`, and `/tree/{folderId}` of iteration 5, with the end classes and the folder's details of workset 3.
- **Mock/fixture slice.** The recorded fixtures of workset 4 answer the tree and all 26 folders of Archisurance.
- **GUI slice.** The tree panel holds the tree.

## Archi sources

Rebuilt, no code ported:

- **`archi-master/com.archimatetool.editor/src/com/archimatetool/editor/views/tree/TreeModelViewer.java`:**
  - the text, icon, and font of an item (`ModelTreeViewerLabelProvider`): a concept that no view shows is in italics, since `HIGHLIGHT_UNUSED_ELEMENTS_IN_MODEL_TREE` is on by default;
  - the order of the items. The app-api already gives it (`packages/core/src/tree.ts`, iteration 5).
- **`…/views/tree/TreeModelView.java`:**
  - when a model opens, its Views folder is open and the model is selected (`PROPERTY_MODEL_OPENED`);
  - a double click opens the properties or a view (`handleOpenAction`).
- **Defaults** (`…/preferences/PreferenceInitializer.java`):
  - `SHOW_SPECIALIZATION_ICONS_IN_MODEL_TREE` is off, so the tree shows the icon of the class;
  - `TREE_DISPLAY_NODE_INCREMENT` is 0, so a folder shows all its contents.
- **Generated:** the icons, by `scripts/generate-icons.mjs`. Each class gets the image of its UI provider:
  - `providerFor` and `getImage` of `…/editor/ui/factory/**/*UIProvider.java` and of `archi-master/com.archimatetool.canvas/src/com/archimatetool/canvas/factory/*UIProvider.java`;
  - the paths of `IArchiImages.java` and `ICanvasImages.java`;
  - the PNG images and their `@2x` variants from `img/` of both plugins (MIT).
  - The generator refuses Eclipse's own images (`ECLIPSE_IMAGE_*`, under the EPL), which no class uses.

### Deviations from Archi

- **A single selection.** Archi's tree selects several items for its edit actions (delete, drag, copy), which come with the editing iterations.
- **Clicks and keys.**
  - A click selects, and the arrow keys move the selection, as in Archi.
  - A double click or Enter opens or closes a folder. In Archi a double click on a folder opens the properties view, and the native Windows tree also opens the folder; the properties are always visible here.
  - Opening a view by double click follows in workset 8.
- **Long names** end with an ellipsis, with the full text as a tooltip, instead of a horizontal scroll bar. The tree is virtualised, so its rows do not set its width.
- **A folder whose contents could not be read** says so in its row, and is read again when it opens again. Archi reads the whole model into memory and knows no such state.

## Main changes

- **`scripts/lib/archi-icons.mjs`** and **`scripts/generate-icons.mjs`** (new; `pnpm generate:icons`). They read the image constants and the UI providers, and write:
  - 170 icons (87 classes, each with `@2x`, 113 kB) to `apps/web/public/icons/`;
  - `apps/web/src/generated/icons.ts`, which names them.
  - `--check` is part of `pnpm generate:check` and compares byte for byte. The icons are committed, because the web image is built without the Archi submodule.
- **`apps/web/src/icons.tsx`:** `ClassIcon`, a 16 px image with `srcset` for the `@2x` variant.
- **`apps/web/src/workbench/tree/`:**
  - **`ModelTree.tsx`** is built on `@headless-tree/core` and `@headless-tree/react` 1.7, chosen over `react-arborist` because it reads folders asynchronously, with its own ARIA tree and keyboard. `@tanstack/react-virtual` 3.14 virtualises it. In more detail:
    - the folders are read through TanStack Query (`client.query`), so the cache is shared with the other panels;
    - the tree state (open folders, selected item) is held in React. The selected item is the workbench's selection;
    - a folder that could not be read shows the reason and is read again on its next opening.
  - **`items.ts`** holds the items:
    - the model at the top, under IDs that cannot clash with Archi IDs (U+0000, which XML cannot contain);
    - which items open;
    - which concepts are unused;
    - the selection of an item.
  - **`ModelTree.module.css`** gives rows of 22 px, the twisty, the selection, the hover, and the italics.
- **`apps/web/src/api/queries.ts`:** `modelQuery`, `treeQuery`, and `folderQuery` as query options, for `useQuery` and the tree.
- **`apps/web/src/workbench/WorkbenchContext.tsx`:** the selection can be the model; `select` is a property, so it can be passed on.
- **`apps/web/src/workbench/panels.tsx`:** the tree panel shows the tree.
- **`apps/web/src/i18n/en.ts`:** the tree's texts.
- **`apps/web/src/styles.css`:** a hover token in light and dark theme.
- **Dependencies:**
  - `@headless-tree/core` and `@headless-tree/react` `^1.7.0`;
  - `@tanstack/react-virtual` `^3.14.13`. Version 3.14.14 is a day old; pnpm's minimum release age refused it and offered an exclusion in `pnpm-workspace.yaml`. That exclusion is not kept; the previous release is used instead.
- **Tests:**
  - `apps/web/test/tree.test.tsx` covers:
    - the model with its folders and the open Views folder, in the order of the fixtures, with the model selected;
    - a folder read when it opens, with the icons of folder, model, and actor, and the `@2x` `srcset`;
    - a click that selects without opening, and the keys ArrowRight, ArrowDown, ArrowLeft, and Enter;
    - the italics of an unused concept;
    - a folder that could not be read, and is read again.
  - `scripts/lib/archi-icons.test.mjs`:
    - the parsing of image constants and providers;
    - that every element and relationship type, the folder, the model, and the three kinds of view have an icon with `@2x`;
    - the files of a few classes.
  - `tests/integration/smoke-suite.mjs`: the new step "web serves Archi's icons of the model tree".
- **Documentation:**
  - `docs/testing.md`: the generated icons and the new smoke step. Also the generated directories missing from the table (the app-api client), and the spike page step missing from the smoke table;
  - `THIRD_PARTY_NOTICES.md`: the icons, the tree, and the panel layout of workset 4;
  - `docs/todo.md`: workset 5 done, and the next step.

## Validation

- **`pnpm check`:** passed with 807 tests. That includes the icon check, the 5 tests of the tree, and the 6 of the generator.
- **Tree tests:** the five tree tests passed three times in a row, with no flaky failures.
- **Build:** the workbench chunk is 442 kB (105 kB gzipped; 390 kB before); the main chunk is unchanged.
- **Integration smoke:** 38/38 steps passed on a fresh smoke stack, with HealthyData at `main` `a896b3c` (`pnpm healthydata:check`: preview and test OK), and again after the change to `@tanstack/react-virtual` 3.14.13.
- **In the browser** (dev server against the smoke stack, and headless Chromium):
  - the tree of Archisurance and of the kitchen sink, light and dark;
  - sharp icons at a device scale of 2;
  - folders opened by twisty and double click, and the keyboard;
  - with every folder open, 32 rows in the DOM for 157 items.
  - Archisurance has no unused concepts, so the italics are checked by the component test.
- **Preview:** updated with `pnpm stack:preview:update`; install profile `demo` and its data kept. The icons are served there.
- **HealthyData:** `main` `a896b3c`.

## Known limitations and follow-up work

- **Label expressions on folders** (`getAncestorFolderRenderText`, Archi's `TextRenderer`) do not yet change the text or the order of the tree. They come with the port of the label expressions in iteration 8, in the tree's read model.
- **Specialization icons** from the model's images are not shown, as Archi's default. The preference follows when preferences exist.
- **Not yet built:**
  - multiple selection;
  - typing to jump to an item;
  - collapse all;
  - the navigator.
- **Revealing an item in the tree** when it is selected elsewhere (the properties' analysis, a view) follows in worksets 7 and 8.
- **The search and the viewpoint filter** follow in workset 6.
