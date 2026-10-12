# Commit summary: iteration 9, properties

## Scope

Workset 8 of iteration 9 (the model edits API), on the branch `iteration09`. The properties of concepts, folders, views, and the model are edited as Archi's properties tab edits them:

- add at an index or at the end;
- change key and value;
- remove;
- move;
- sort by key;
- replace the whole list.

Each operation answers its inverse. A property has no ID, so an operation names it by its place in the list. The version of its object covers the whole list.

## Archi sources

Archi's own code, MIT; only behaviour is taken over.

- **`propertysections/UserPropertiesSection`:**
  - `NewPropertyCommand`: inserted at an index, at the end without one;
  - `RemovePropertyCommand`;
  - `MovePropertyCommand`: `list.move`;
  - `SortPropertiesCommand`: sorted by key; a list in order is no command;
  - the key and value through `EObjectFeatureCommand` ("Set Property Name", "Set Property Value").
- **`model/IProperty`:** a key and a value, both empty by default; keys may repeat within one list.

## Deviations

- **Archi sorts with the `Collator` of the default locale.** The app-api sorts with `Intl.Collator('en')`, so that the order does not depend on the server.
- **Archi's multi-selection edits properties of several objects at once.** The operations change one object; a selection of several becomes one compound operation (workset 14).
- **`setProperties` replaces the whole list.** Archi has no such command; it is the inverse of a sort.
- **Archi's Properties Manager** (renaming or deleting a key in the whole model) comes with iteration 15.

## Main changes

**`apps/app-api/src/models/operations.ts`:**

- the property operations change the object read with its properties;
- the object is written with `objectsToTriples`, which names every property by its place;
- the inverse of each:
  - an add's is a remove;
  - a change's sets the old key and value;
  - a remove's adds back at its place;
  - a move's moves back;
  - a sort's or a replacement's sets the old list;
- new code `InvalidIndex` (400), for a place beyond the list.

**The contract:** `AddPropertyOperation`, `SetPropertyOperation`, `RemovePropertyOperation`, `MovePropertyOperation`, `SortPropertiesOperation`, and `SetPropertiesOperation`.

## Tests

**`apps/app-api/test/properties.test.ts` (new)**, over Archisurance:

- properties added at the end and at an index; keys repeat;
- every operation undone by its inverse, back to the same list and the same version;
- a sort by key, and a list in order changes nothing;
- the IRIs of the properties follow their places after a move;
- the properties of a folder, a view, and the model;
- 400 `InvalidIndex`;
- 409 for properties that changed since they were read.

**`tests/integration/operations-smoke.mjs`:** a property is added to a concept of the imported Archisurance, read at the end, and removed through its inverse, back to the earlier version.

## Validation

- **`pnpm check`:** passed with 1097 tests and the 6 performance budgets.
- **Integration smoke:** 55/55 steps; the add took 634 ms, on a smoke stack rebuilt from clean.
- **Preview:** updated with `pnpm stack:preview:update`; install profile `demo` and its data kept.
- **HealthyData:** `main` `a323979`.
