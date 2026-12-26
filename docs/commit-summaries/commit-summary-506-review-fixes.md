# Commit summary: the review fixes of the objects that come by another way (#506)

Refs #506. The review of pull request #584 at `868ecbd`: a full review by angle (correctness; tests and documents), after which another reviewer tried to refute each finding. 13 findings held, of 15 with two that were the same as others, and no candidate was refuted. Four are about the behaviour, of which three are fixed and one is left to an issue; the others are about tests and texts, of which one is left to an issue.

## Scope

11 findings are fixed. Two stay, each as an issue that the texts now link: #586 (correctness-3) and #585 (tests-docs-5).

## Changes of behaviour

- **An object that is nested in the container counts, as a new one does** (correctness-1, correctness-2). Order ▸ and Delete from View (keep children) depend on the children of a container, not on the objects of the view. Another tab's nesting counts from its event on, and the Undo and the Redo of a nesting from when they are asked for until the view has read itself after the answer. So Delete from View (keep children) keeps such a child, and Order ▸ goes in front of it.
  - `packages/editing/src/adds-objects.ts`: `bringsObjects` is new, `addsObjects` and the nestings together; `mayBringObjects`, called `mayAddObjects` before, knows the nestings by their type. `addsObjects` stays without them: the view asks it for its own edits, whose nestings it shows at once.
- **An edit that adds objects counts for every view while it is under way** (correctness-4), from when the command stack gets it until it is answered, refused, or dropped (`EditingContext.tsx`, `AddedObjects.during`). A view that was closed and opened again meanwhile does not know the edit as its own. An import under way counts by this too.

## Choices

- **What counts. Chosen:** an object that comes into a container counts, new or nested there, whoever or whatever brought it. No version of the container or of a sibling changes with it, so no conflict tells of it, and Delete from View (keep children) deleted it with the container.
  - The consequence for the conflicts, right after another tab's nesting and before the view's read: a sibling that the other tab nested elsewhere is no conflict for an Order ▸ any more, which leaves it there; and a container that it nested elsewhere is deleted at its new place by Delete from View (keep children), with its children going to the container that then holds it. ADR-0014 accepts the same after a paste by another tab.
- **Not chosen:** counting every Undo and Redo until the view's read, whatever it did. It would also end the refusals of #585, but it changes what a gesture does after a step that brings nothing, which is the question of that issue. It stays documented in ADR-0014 as not chosen here.

## Tests

- **`apps/web/test/addedObjects.test.tsx`:**
  - another tab's nesting, an Undo of a nesting, and a Redo of one are ways in which an object comes, for both gestures, and the last two also while they are under way (correctness-1, correctness-2);
  - both gestures after a create that was under way when the view was closed and opened again (correctness-4);
  - Order ▸ makes no read of its own after an Undo and after a create that were refused (tests-docs-2), nor after an own nesting, which the view shows;
  - Order ▸ meets the conflict with another tab's move of a sibling (tests-docs-3), and leaves a sibling where another tab nested it.
- **The wait for an edit that is stored and read** (tests-docs-1): `storedAndRead` waits for a read of the view that began while the query client held the last change of the answer. It stands in `apps/web/test/storedView.ts` now, and the touch shell's test, whose wait had the same gap, uses it too. With the answers 25, 40, and 150 ms late, the tests of both files pass, two runs of each.
- **The stored view of the tests** (tests-docs-9) answers the versions of the objects that an edit made or changed, and the last change; and its inverse of a nesting gives the place back, as the app-api's does.
- **`apps/app-api/test/adds-objects.test.ts`** (tests-docs-6): also a nesting, Delete from View (keep children), and a new element with its object, each with its Undo and its Redo, held to what they add and to what they bring into another container; and the Undo of a CSV import, which counts and brings nothing (tests-docs-8). The round trip holds `bringsObjects` as well.
- **`packages/editing/test/adds-objects.test.ts`:** `bringsObjects`, and the nestings among the types of an event.
- **Mutations,** over `addedObjects.test.tsx` and `touchMenus.test.tsx` (53 tests), the editing package's file (30), and the app-api's two (12):
  - another tab's nesting does not count: 3 of the web's fail and 2 of the editing package's; an Undo's or a Redo's does not: 4 of the web's; neither does: 4, 2, and 3; a compound with one is not looked into: 1 of the editing package's and 1 of the app-api's;
  - the view's own nestings count too: 1 of the web's; every Undo and Redo counts until the read: 1;
  - a step or an edit that was refused goes on counting: 2; every change of another tab counts: 1;
  - an edit under way does not count for the other views: 2; an Undo or a Redo under way does not: 6.

## Documents and comments

- **ADR-0014** (correctness-5, tests-docs-8): the bullet of #476 names the ways, nestings among them, when a gesture reads the view itself and so meets no conflict, and what then happens to the other one's change. An import and the Undo of any import count whatever they change. Order ▸ is out of the edits that meet the conflict after an own import, as it is made on a read of its own then. The known limitations link to #585 and #586, and name the edits of a view that was closed and opened again.
- **`docs/testing.md`** and the headers of the app-api's tests (tests-docs-6): the round trip holds the operations as they run there, and a type that brings objects only in another case is left to the review.
- **`arrangeEdits.ts`** (correctness-6): the header and the comments of the two gestures point to `runOnChildren` for the children that they count. The touch shell has no copy of them: both shells use this file.
- **The first commit summary** is corrected where it was wrong: the imports in its table (tests-docs-8), what the round trip holds (tests-docs-6), and the known limitation, which is wider and links to #585 (tests-docs-5). Its row of the nestings says that they count since this review.

No Archi source was ported.

## Validation

- `pnpm check`: green. Unit suites: 409 files, 6,521 tests passed and 2 skipped; performance suite: 7 files, 32 tests.
- Smoke on a fresh smoke stack with Trilibre `main` at `0c7ab0c`, as the gestures' behaviour changed: `pnpm smoke:integration`, 172 of 172 steps passed; the GUI specs `diagram-editing.spec.ts`, `clipboard.spec.ts`, `live-updates.spec.ts`, and `touch-shell-menus.spec.ts`: 18 passed, and 3 in the project of the tests that run alone. The whole smoke suite and GUI suite run in the pull request's CI.
- No GUI spec makes a gesture between another tab's nesting, or an Undo, and the view's read; the unit tests hold that.
- Pull request #583 (#582), which changes how the web reads outside a component, is not in `main` yet. This branch adds no such read. On a trial merge with it, without conflicts, the web's 1,166 tests pass.
- Not run: the comparison with Archi's images (`pnpm compare:archi`), as this changes no drawing.

## Known limitations and follow-up

- An Order ▸ or a Delete from View (keep children) right after an Undo or a Redo that takes an object of the container away or changes it is refused ([#585](https://github.com/SynArch-NL/WebArchi/issues/585)).
- A tab that read the model between a change that its stream missed and the next `hello` does not find that it missed one ([#586](https://github.com/SynArch-NL/WebArchi/issues/586)).
- Of a view that was closed and opened again, a nesting does not count until the view has read itself after its answer, and neither does an edit that had not reached the command stack yet. Delete from View (keep children) of the container right after that deletes the nested object with it. The time for it is that of the answer and the read after it. When the whole workbench was closed and opened again, its edits under way count only when the event stream of the new one tells of them. Both are #587.
