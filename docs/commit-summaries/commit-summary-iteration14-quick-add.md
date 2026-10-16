# Commit summary: iteration 14, Quick Add

## Scope

Workset 8 of iteration 14 (copy, paste, generate view, and find). Quick Add works in an ArchiMate view: Shift+A with the pointer over the view opens a popup at the pointer with a filter and the entries of `quickAddEntries` (workset 2), and the chosen entry is created as the palette creates it. The workset changes the web only; the app-api, its contract, and the smoke suite are unchanged.

## Main changes

- **The popup** (`apps/web/src/workbench/views/QuickAdd.tsx`, Archi's `NewElementHandler`):
  - It opens at the pointer, kept within the window, with a filter ("Filter") and a list of the element types that the view's viewpoint allows in the palette's order, a Junction, and Note, Group, and Legend, each with its icon. At most 15 entries show at once; the rest scroll.
  - Typing filters the entries as `quickAddMatch` does (a part of the name, `*` and `?`, camel case, an exact match with a trailing space or `<`), shows the matching parts in bold, and selects the first.
  - The arrows move between the filter and the list, round at its ends, as Archi's do. Enter in the filter adds the only entry left; Enter in the list or a double click adds the selected one. Escape, or the focus leaving the popup, closes it.
- **The creation** (`ViewEditor.tsx`):
  - Shift+A opens the popup only in an ArchiMate view, with the pointer over it, and not while a connection tool is chosen.
  - The new object goes into the container under the pointer, with its top left at the pointer, through the palette's creation (`createAt`, which now takes the tool to use): a new element is a "Create Element" with ARM's question when it lands in an element, and its name is edited in place; a note, a group, or a legend is added as the palette adds it. The palette's tool stays as it is.

## Archi sources

From `archi-master/com.archimatetool.editor/` (MIT):

- `src/com/archimatetool/editor/diagram/actions/NewElementHandler.java` (its entries ported in workset 2) and `actions/messages.properties` ("Filter");
- `src/com/archimatetool/editor/diagram/commands/CreateDiagramArchimateObjectCommand.java` (ARM and the name edited in place after the creation);
- the command "Quick Add New Element" and its key SHIFT+A in `plugin.xml` and `plugin.properties`.

Eclipse's `SearchPattern`, `StyledStringHighlighter`, and `FilteredTableBaseHandler` (EPL) are not copied: their behaviour is rebuilt in `core` (workset 2) and in the popup.

## Tests

- **`apps/web/test/views.test.tsx`:**
  - Shift+A at the pointer: the entries for the Layered viewpoint, Location and Grouping first and Junction, Note, Group, and Legend last; the focus in the filter; "BuAc" leaves Business Actor with its matching parts in bold; Enter adds it into the view at the pointer as a compound of `createElement` and `addComponents`;
  - the arrows round the list and back to the filter, and a note chosen in the list added into the group under the pointer, at the pointer relative to the group;
  - Escape closes the popup, and Shift+A does nothing once the pointer has left the view.
- **`tests/gui/specs/quick-add.spec.ts`** (Playwright, smoke stack, on a copy of Archisurance): a business actor added with a camel case filter, at the pointer, named in place, and undone; and a business service chosen in the list into Handle Claim, with ARM's question and its realization. After every flow the export passes Archi's checker.
- **The palette's creation after the change to `createAt`:** `diagram-editing.spec.ts`, `arm.spec.ts`, and `formatting.spec.ts` (23 flows) passed again.

## Deviations from Archi

- **The container is the palette's:** the nearest object under the pointer that can hold objects, as a creation with the palette finds it. Archi's Quick Add takes the view when the object under the pointer itself holds no objects, such as a note in a group.
- **The popup stays within the window,** as Archi's stays on the monitor.
- **The viewpoint always limits the element types,** as Archi's default preference does; WebArchi has no preferences dialog yet.

## Validation

- **`pnpm check`:** passed, with 1852 tests and the performance tests.
- **The GUI flows** `quick-add.spec.ts` (2 of 2), with `diagram-editing.spec.ts`, `arm.spec.ts`, and `formatting.spec.ts` (23 of 23), passed on the smoke stack rebuilt with this web, with the Chromium of Playwright's cache (`WEBARCHI_CHROMIUM`).
- **The smoke suite** is not affected: this workset changes no app-api route, contract, fixture, or operation. It passed 82 of 82 steps for workset 6 on the same app-api.
- **Preview:** updated with `pnpm stack:preview:update`, with the install profile `demo` and the imported models kept; Shift+A in the Layered View of the demo model opened the popup at the pointer, and "BuAc" left Business Actor with its matching parts in bold. The popup was closed without adding anything.
- **HealthyData:** `main` `a7c0f3a`.

## Known limitations and follow-up

- **"Hide by viewpoint"** is Archi's preference; WebArchi always limits the element types to the viewpoint until a preferences dialog comes (backlog).
- **Quick Add opens only with the pointer over the view,** as Archi's; a keyboard user without a pointer creates through the palette.
- **The popup has no specializations,** as Archi's has none; the palette offers them.

(This section was added by the review fixes of iteration 14, as AGENTS.md asks for it in every commit summary.)
