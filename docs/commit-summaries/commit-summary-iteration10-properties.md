# Commit summary: iteration 10, the Properties tab editable

## Scope

Workset 10 of iteration 10, on the branch `iteration10`: the user properties of the selection are edited in the Properties tab as Archi's `UserPropertiesSection` edits them. Its GUI flow found that two edits of one object in a row met their own first change as a conflict; the editing foundation now follows the client's own changes.

## GUI slice

- **Screen intent:** the modeller adds, edits, removes, and orders the user properties of one or several objects, with the model's keys and values as suggestions; Undo and Redo apply.
- **Contract matrix:**
  - `addProperty`, `setProperty`, `removeProperty`, `moveProperty`, `sortProperties`, and `setProperties` of iteration 9;
  - the reads of the selected objects (their properties and versions);
  - `property-keys` and `property-values` (workset 2) for the suggestions.

## Archi sources

Archi's own code (MIT), whose behaviour is rebuilt:

- `propertysections/UserPropertiesSection`:
  - the table of Name and Value, with an icon before a value that holds a link (`HTMLUtils.HTML_LINK_REGEX`), "(blank)" for a key of white space only, and "(multiple values)";
  - the cell editors with the keys of the model and the values used with the key (`getAllUniquePropertyKeysForModel`, `getAllUniquePropertyValuesForKeyForModel`);
  - New after the selected row or at the end, with its name edited at once ("New Property"); for several objects at the end of each;
  - Remove ("Remove Properties"); dragging rows ("Move Property", "Move Properties"); the Name header ("Sort Properties");
  - for several objects, the keys that all have, an edit changing the first property with that key of each; no dragging or sorting then.
- `ui/dialog/UserPropertiesKeySelectionDialog` and New Multiple... ("Add Multiple Properties", "Select the Properties to add to this Element", Select All, Deselect All, Add Selected, Add Unique; "Add Properties").

## Main changes

**`apps/web/src/workbench/properties/propertyRows.ts` (new):** the rows for one or several objects, and the operation of each action as a pure function.

- One row of one object is one operation of its own.
- Several rows of one object are one `setProperties`, as a compound cannot change one object twice (ADR-0014).
- `linkOf` follows Archi's pattern of a link, for the links that a browser opens.

**`apps/web/src/workbench/properties/PropertiesTab.tsx` (new):** the table, its tools, its context menu, and the dialog of New Multiple....

- **Editing a cell:** a double click, a click on a row that is selected alone, or Enter on a row (its name) edits a cell. Enter applies, Tab goes on to the next cell, Escape cancels, and leaving the cell applies.
- **Rows:** Ctrl and Shift select several rows; the arrows move the selection; rows are dragged before another row; a double click below the rows adds one.
- **Reads:** the owners of the properties are the reads of the selected objects (the model, folders, concepts, views), the same reads that the panel shows.

**`apps/web/src/editing/ownVersions.ts` (new), `EditingContext.tsx`, `commandStack.ts`: the fix of edits in a row.**

- **The defect:**
  - an edit expects the version of the read that showed the object;
  - when the client changes the object and edits it again before the panel has read it again (a property's name and then, after Tab, its value; a name and then the documentation), the second edit expects the version before the first;
  - the app-api answered 409, and the second edit was not made.
- **The fix:**
  - a new edit that expects a version that one of this client's own edits replaced expects the version after it, over several edits in a row;
  - a change by someone else still conflicts;
  - an undo or redo sends exactly what its command expects, and makes the object's own changes forgotten, because it returns the object to an earlier version;
  - the command stack tells its executor whether an operation is a new edit, an undo, or a redo.
- **Where else:** every edit goes through the same executor: the tree, the Main tab, the Properties tab, and those of later iterations.

**`apps/web/src/workbench/properties/PropertiesPanel.tsx`:** the Properties tab of the model, folders, concepts, and views is the editable table. The properties of a diagram component without a concept stay read-only until the view operations of iteration 11.

**`apps/web/src/api/queries.ts`:** `propertyValuesQuery`.

**Tests:**

- `apps/web/test/propertyRows.test.ts` (new): the rows of one and of several objects, and every operation, also an unchanged one and a move onto itself.
- `apps/web/test/propertiesTab.test.tsx` (new):
  - a value with suggestions, Enter;
  - a name, Tab, and Escape;
  - a name and then its value in a row, the value expecting the version after the name;
  - New after the selected row with its name edited;
  - Remove of two rows, and Sort;
  - a drag;
  - a link and "(blank)";
  - New Multiple... with Add Unique;
  - two objects with their shared keys and "(multiple values)", edited in one compound.
- `apps/web/test/ownVersions.test.ts` (new): the own changes followed over several edits, another object or someone else's version left alone, an undo or redo forgetting them, and every kind of operation.
- `tests/gui/specs/editing.spec.ts`, on a copy of Archisurance: a property added with New, its name and value applied with Tab and Enter, a link shown, and Remove with its undo.
- `tests/gui/specs/properties.spec.ts`: the viewpoint is checked by its value, the ID.

## Validation

- **Generation, typecheck, lint, formatting, and architecture:** passed.
- **Unit tests:** 1260 tests in 111 files passed with two workers (other sessions share the machine); performance tests 6 of 6.
- **GUI tests:** 31 of 32 on the smoke stack rebuilt with this web app. The one that failed, `properties.spec.ts`, expected the text of the viewpoint's read-only field ("Layered"); since workset 9 it is a list, whose value is the viewpoint's ID. It now expects `layered` and passes. Workset 9 reported 30 of 30 with the same expectation; that run cannot be explained after the fact.
- **Integration smoke:** not run: no app-api, contract, or semantic change; every property operation has its smoke step since iteration 9.
- **Preview:** updated with `pnpm stack:preview:update`, install profile `demo` and its data kept.
- **HealthyData:** `main` `119a9b2`.

## Known limitations and follow-up

- The Properties Manager ("Manage...") comes with iteration 15.
- A link opens with a click on its icon; Archi opens it with a double click.
