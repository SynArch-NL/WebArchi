# Commit summary: iteration 14, Copy, Cut, Paste, and Paste Special in the view

## Scope

Workset 4 of iteration 14 (copy, paste, generate view, and find). The view's Copy, Cut, Paste, and Paste Special work, on the snapshot read and the `paste` operation of workset 3 and the rules of `core` of workset 2.

## Main changes

- **The clipboard** (`apps/web/src/workbench/clipboard.ts`, Archi's `LocalClipboard`):
  - It holds one copy of components: the snapshot that the app-api answers, with the offset of its last paste.
  - It is kept in the browser's storage, so that another tab, with another model, can paste it. A copy too large for the storage stays in its tab.
  - A paste waits for a copy that is still being read, as Archi's copy is done before a paste can start.
  - It is one with the tree's clipboard (`move.tsx`): a copy in a view replaces a cut in the tree, and a cut a copy.
- **The view** (`ViewEditor.tsx`, `copyPaste.ts`; Archi's `CopyAction`, `CutAction`, `PasteAction`, and `PasteSpecialAction`):
  - **Copy** (Ctrl+C, and the view's menu) reads the snapshot of the selection when it holds an object (`canCopy`).
  - **Cut** (Ctrl+X) copies and then deletes the selected objects from the view, with what is nested in or attached to them, as one "Cut" in the history. A selected connection between objects that stay stays.
  - **Paste** (Ctrl+V) pastes the copy held into a view of the class copied from (`canPaste`), as one "Paste":
    - the top left of the copy goes to the point last pressed in the view since the last copy or paste, or else another 10 past the last paste (`nextPasteOffset`);
    - the pasted objects are selected, also after a redo.
  - **Paste Special** (Ctrl+Shift+V, and the menu) asks which of the two values of Archi's preference to apply: "Always paste a reference to copied element" or "Always paste a duplicate of copied element". The last answer is chosen and kept for the browser.
  - The menu shows Cut, Copy, Paste, and Paste Special with their keys, enabled as Archi enables them; a failed copy shows its reason.
- **The client:** `readSnapshot` (`queries.ts`) and the type `CopySnapshot` (`@webarchi/app-api-client`).
- **Texts:** the menu item, the labels "Paste" and "Cut" (Archi's `CopySnapshot_0` and `CutAction_1`), and the question of Paste Special.
- **`docs/testing.md`:** the new GUI flow.

## Archi sources

From `archi-master/com.archimatetool.editor/src/com/archimatetool/editor/` (MIT):

- `diagram/actions/CopyAction.java`, `CutAction.java`, `PasteAction.java` (the mouse position of a paste, reset after a copy and a paste), `PasteSpecialAction.java`, and `CopySnapshot.java`;
- `ui/LocalClipboard.java`;
- `preferences/DiagramPreferencePage.java` and its `messages.properties` (the two values of "Paste Special behaviour");
- `diagram/actions/messages.properties` (the labels).

## Tests

- **`apps/web/test/copyPaste.test.ts`:**
  - what can be copied and cut;
  - the clipboard, its listeners, and the browser's storage;
  - what can be pasted, also a view reference only within its model;
  - the offset of every paste, the point pressed, and Paste Special's answer.
- **`apps/web/test/viewMenu.test.ts`:** the clipboard group in Archi's order with its keys and when it is enabled.
- **`apps/web/test/views.test.tsx`:**
  - Ctrl+C reads the snapshot of the selection, and Ctrl+V pastes it as one Paste, 10 further on;
  - Ctrl+X copies and deletes as one Cut;
  - Paste Special asks, pastes the duplicate, and keeps the answer;
  - the menu lists of the view.
- **`tests/gui/specs/clipboard.spec.ts`** (Playwright, on the smoke stack, each on its own imported copy of Archisurance):
  - Copy and Paste into the same view as a copy at the point pressed, and its undo;
  - Paste into another view as a reference;
  - Cut and Paste as a move;
  - Paste Special with its question and the answer kept;
  - a paste into another model in another tab of the browser, as copies.

  After every flow the export passes Archi's checker.

## Findings

- **A paste right after a copy found the clipboard empty,** since the copy reads its snapshot from the app-api. A paste now waits for a copy that is being read.
- **The copy forgot the point pressed only once its snapshot was read,** so a press in the meantime was lost. It now forgets it at once.

## Deviations from Archi

- **WebArchi's clipboard lasts until the next copy or cut,** and another tab sees it. Archi's is lost when anything else is copied to the system's clipboard.
- **Paste Special asks** for the value of Archi's preference and keeps the answer, since WebArchi has no preferences dialog yet. Archi pastes at once with the preference.
- **Copy As Image to Clipboard,** between Copy and Paste in Archi's menu, follows in workset 7.

## Validation

- **`pnpm check`:** passed, with 1812 tests and the performance tests.
- **The GUI flow** `clipboard.spec.ts`: 4 of 4 passed on the smoke stack rebuilt with this web. It ran with the Chromium of Playwright's cache (`WEBARCHI_CHROMIUM`), since Playwright 1.63's own is not installed on this machine.
- **The full GUI suite** was not run in this workset. No other flow lists the view's menu, and the tree's menus are unchanged; the iteration's close runs the suite.
- **Smoke tests:** not affected; the app-api is unchanged since workset 3.
- **HealthyData:** `main` `a7c0f3a`, on both stacks.
- **Preview:** updated with `pnpm stack:preview:update`, with the install profile `demo` and the imported models kept.

## Known limitations and follow-up

- A paste of a whole view is over the mutation budget (workset 3; `docs/todo.md`, "Waiting for the user").
- Paste into another tab works within one browser. Two browsers, or two users, do not share the clipboard.
