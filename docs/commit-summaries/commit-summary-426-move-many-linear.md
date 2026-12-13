# Commit summary: a move, a reparent, and a change of connection ends find the end of a list once (#426)

## Scope

Issue #426, found by the work on #359 (pull request #422). `move`, `reparentComponents`, and `setConnectionEnds` (`apps/app-api/src/models/operations.ts`) found the end of a list by a walk over the places taken in it, once for every object that went to its end, so a move of many objects into one folder or container grew with the square of their number. #359 made `restore`, `duplicate`, and `delete` linear through `ListPlaces`, which keeps the end of each list; these three now use it too.

## Changes

- `apps/app-api/src/models/operations.ts`:
  - `buildMove` places each moved object with `ListPlaces.claim` over the places taken in the destination folders, instead of a walk over the folder's list per object.
  - The `reparentComponents` case of `buildComponentEdits` does the same over the places in the destination containers. An object that stays in its container first frees its own place, now through the new `ListPlaces.release`.
  - `buildSetConnectionEnds` claims the wanted places with `ListPlaces.claimIfFree` and puts the others at the end with `ListPlaces.claim`, in two lists (among the connections of a source, and among those that end at a target), instead of `Math.max(...taken)` per connection. That spread also took every place of the list as an argument, which the stack limits.
  - `ListPlaces.release(key, place)` (new) frees a place for a later claim and leaves the end where it is (choice below).
- `apps/app-api/test/operation-work.test.ts`: the model gets an empty folder `gathered`, an empty group `g`, an actor `hub` with two figures, and an association from every shown actor to `hub` whose connection ends at the first figure. Three tests count the places that walks over sets visit (each step of a `Set` iterator, counted while the dry run runs) for 250 and for 1,000 objects: a move of actors into `gathered`, a reparent of figures into `g`, and a change of the connections' target to the second figure of `hub`. Four times the objects must stay below six times the work, as for the other counts in this file. A unit test of `ListPlaces.release`.
- `scripts/lib/mutants.mjs`: the six mutants of the places of a move, a reparent, and a change of connection ends named the walks that this change removes. They now break the same rules at the new code: a move, a reparent, and each list of a change of connection ends that leaves out the places already taken (`position-move-count`, `position-reparent-count`, `position-connection-ends-count`, `position-connection-target-count`), and a move or reparent that takes a given place without asking whether it is free (`position-move-taken-place`, `position-reparent-taken-place`). The rule of `position-list-end-count` names the three operations too.
- `docs/testing.md`: the unit test that counts work names these operations.

## Choices

- **The end after a release.** `release` frees the place but does not lower the end that the list has reached. When an object stays in its container and was its last, and an earlier object of the same reparent already went to that container's end, it now takes the next place after that end instead of its own freed one: the order of the objects is the same, and only the number leaves a gap, as places after a restore or a delete already do. Lowering the end would need a walk over the list again (or a sorted structure), which is what this issue takes away. Before any claim in the list, the end is computed from the places that remain, so a reparent of one object within its container keeps its place as before.

## Comparable places

- Every other operation that writes many objects into one list already uses `ListPlaces` (`restore`, and with it `addComponents`, `duplicate`) or computes the end once (a paste of specializations, `nextPlace`).
- A create of a concept, view, or folder, and a create of a specialization, find the end once for their one object (`Math.max` over the folder's places): not quadratic, and left as they are.
- `reorderComponents` takes only given places and walks nothing per object.

## Validation

- The three new tests fail without the change: the visits grew 15.9, 15.7, and 14.2 times (move 501,506 against about 31,600; reparent 502,502 against about 31,900; connection ends 506,015 against about 35,500). With the change: move 708 and 2,006, reparent 3,534 and 2,017, connection ends 5,029 and 5,031 (what remains is the walks of other sets in the request, which do not grow with the objects).
- Targeted: `pnpm exec vitest run` of `operation-work`, `connection-operations`, `moves`, `moved-relationship`, `view-operations`, `operations`, `inverse-restore`, `model-connections`, and the property tests of the operations: all pass.
- `pnpm mutants` of the six retargeted mutants and `position-list-end-count`: 7 of 7 killed by `positions-after-gap.test.ts`.
- `pnpm check`: passes (387 test files, 5,781 tests, 2 skipped; the script tests 32). A first run failed only on `scripts/lib/mutants.test.mjs`, whose mutants named the removed lines; the list is updated as above.
- Smoke on a fresh smoke stack with HealthyData `main` at `7befee5649575969492edeeb7a3d47a11d9b09bf`: `pnpm smoke:integration` 169 of 169 steps; the GUI flows of `tree.spec.ts`, `diagram-editing.spec.ts` (which drags a figure into a group and out), and `connections.spec.ts` (which moves the target of a connection), 23 of 23. The rest of the GUI suite was not run locally; CI runs it.
- `operation-cost.performance.ts` was not run: it times duplicate, restore, and addComponents, which this change does not alter.

## Known limitations and follow-up

- None from this issue. #427 and #435 cover other costs of the editor.
