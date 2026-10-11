# Commit summary: iteration 9, moves

## Scope

Workset 9 of iteration 9 (the model edits API), on the branch `iteration09`. Concepts, views, and user folders move to another folder as Archi's model tree moves them on a drop:

- to the end of the folder, in the order of the selection;
- only within the same top-level folder;
- never a folder into itself or into a folder below it;
- an object that is in the folder already stays where it is.

The inverse moves each object back to its earlier folder and place, so an undo gives the objects their earlier versions back.

## Archi sources

Archi's own code, MIT; only behaviour is taken over.

- **`views/tree/TreeModelViewerDragDropHandler`:**
  - `isValidTreeSelection`: only user folders move, never the model or a top-level folder;
  - `hasCommonAncestorFolder`: the objects and the folder lie in the same top-level folder;
  - `canDropObject`: not onto itself, and a folder not into a folder below it;
  - `moveTreeObjects`: an object already in the folder is left out; the others are moved in the order of the selection; one invalid object rejects the whole drop.
- **`views/tree/commands/MoveObjectCommand`, `MoveFolderCommand`:** appended to the end of the folder's list; the undo puts the object back at its old index.
- **Tests mirrored:** `TreeModelViewerDragDropHandlerTests` (same parent, different parent, folders and elements, common ancestor, drop onto itself).

## Deviations

- **Sorting a folder is dropped.** The worksets of iteration 9 named "sorting a folder" next to the moves, and the plan of iteration 10 named sorting in the model tree. Archi has a `SortFolderCommand` and a `SortFolderAction`, but no menu or toolbar creates the action: it is unused code. Archi's model tree always sorts its display itself (`TreeModelViewer`'s comparator: folders first, then by label), and the read model of the tree already does the same. A stored sort would only change the order in an exported file, so the API does not offer it.
- **Places in a folder keep their gaps.** Archi's lists close up when an object leaves. The app-api leaves the places of the other objects as they are, because renumbering them would change their versions. The order is the same; the export writes the objects in the order of their places.
- **An object moves to the end of the folder, or to a given free place.** The given place exists for the inverse, which puts an object back where it was; when another object has taken that place in the meantime, the object goes to the end.
- **A selection that names an object twice** is answered with 400 `InvalidObject`; Archi's selection cannot hold an object twice.

## Main changes

**`apps/app-api/src/models/operations.ts`:**

- `move`: reads each object with its version (409 per object), the folders it comes from and goes to, and the places taken in the destinations; writes each moved object again with its new container and place, plus the last change of the model;
- `folderOf` also answers the chain of folders up to the top-level folder, for the check against a folder's own subtree;
- new code `IntoOwnSubtree` (400).

**The contract:** `MoveOperation` with `moves: [{ target, expected, folder, position? }]`.

**The generated client:** regenerated for the new operation.

**Docs:** the plan of iteration 10 no longer names a stored sort of the model tree; `docs/todo.md` records workset 9 as done without the sort.

## Tests

**`apps/app-api/test/moves.test.ts` (new)**, over Archisurance:

- elements move to the end of another folder in the order of the selection, with their new folder and versions;
- the inverse of a move of elements and a folder gives the earlier places and versions back;
- objects dropped onto their own folder stay: the operation changes nothing;
- a folder moves with its subfolders and elements;
- a view and a relationship move within their own top-level folders;
- 400 `WrongFolder` for a folder in another top-level folder;
- 400 `IntoOwnSubtree` for a folder into itself, its child, and its grandchild;
- 400 `FixedFolder` for a top-level folder, which rejects the whole selection;
- 404 for a missing folder, 409 for a stale version, and 400 `InvalidObject` for an object named twice;
- a dry run writes nothing;
- the exported model holds the object in its new folder.

**`tests/integration/operations-smoke.mjs`:** a concept of the imported Archisurance moves to a new folder and back through its inverse, back to the earlier version; the folder is then deleted through the inverse of its create.

## Validation

- **`pnpm check`:** passed with 1108 tests and the 6 performance budgets.
- **Integration smoke:** 56/56 steps; the move took 310 ms, on a smoke stack rebuilt from clean.
- **Preview:** updated with `pnpm stack:preview:update`; install profile `demo` and its data kept.
- **HealthyData:** `main` `a323979`.

## Known limitations and follow-up

- A move changes the version of the moved object, because its folder and place are part of it; an edit of that object that was read before the move is answered with 409.
- A move to a folder of another model, and a drop of files, are not part of this API.
