# Commit summary: iteration 9, the inverse property and the mutation budget

## Scope

Workset 16 of iteration 9 (the model edits API), on the branch `iteration09`.

- **A property-based test of random operations and their inverses.** Any sequence of operations, undone by its inverses in reverse order, leaves the stored model as it was. It found an error in the restore, which is fixed here.
- **The mutation budget measured** on the smoke stack (`pnpm measure:mutations`), every kind of operation and its inverse, on Archisurance and on the largest model within the capacity budget. The opening of a view of 500 objects was measured again.
- **Fewer HealthyData calls for a compound:** the measurement showed that a compound read the subjects that its earlier operations had changed again and again.

## Archi sources

None ported. The property follows the contract of Archi's command stack: an undo of every command, in reverse order, returns the model to its state before.

## The error found: a restore did not keep the places of what it contains

**The case:**

1. A delete takes a connection out of the list of a diagram object, which leaves a gap in the list.
2. A second delete then takes that diagram object.
3. The restore of the second delete wrote the remaining connections at the places of their order, 0 and 1, not at their stored places, 1 and 2.
4. The restore of the first delete then found the place of its connection taken, and put it at the end.

The model was valid, but the order of the connections changed, and with it their versions.

**The fix:**

- the delete records the stored place of every object within a deleted object (`positions`, by Archi ID), next to the places of the connections at their targets;
- the restore writes them there; `objectsToTriples` of `model-rdf` takes these places as an option;
- `positions` is optional in the contract: without it, the objects within take the places of their order, as before.

**Where else it could occur, checked:**

- **Only the restore writes objects within an object again with their identity.** Renames, documentation, properties, moves, and attribute changes write the object alone.
- **A duplicate writes new objects at the places of their order,** as Archi's copy does.
- **Properties, features, and bendpoints** are named by their index by design (ADR-0014). They have no gaps.

## Deviations

None from Archi. The mutation budget is not met for writes that add many triples; see the measurements.

## Main changes

**`packages/model-rdf/src/to-triples.ts`:** the option `positions` of `objectsToTriples` gives an object with an Archi ID within a written object its stored place in its list.

**`apps/app-api/src/models/deletion.ts`:** `restorableOf` also answers the stored places of the objects within the deleted objects.

**`apps/app-api/src/models/operations.ts`, `operations-contract.ts`:** the inverse of a delete carries them, and the restore passes them on (`RestoreOperation.positions`).

**`apps/app-api/src/models/overlay.ts`:** a compound reads every stored subject once. A search answers whole subject graphs, so they are kept too. HealthyData does not change them during the build, or the commit fails on its state hash and the compound is built again. Ten renames took 87 HealthyData calls before this, and 23 now.

**`tests/integration/measure-mutations.mjs` (new), `pnpm measure:mutations`:**

- every kind of operation and its inverse, one at a time, with the HealthyData time and calls of `Server-Timing`;
- on a copy of Archisurance and on the largest generated model, each deleted afterwards;
- when the import of the largest model fails on the write timeout, it falls back to a model of half the size.

**`apps/app-api/package.json`:** `fast-check` as a development dependency, at the version of `core`.

**Docs:**

- `docs/measurements/iteration09-mutations.md` (new): the results;
- `docs/testing.md`: the property test and the mutation measurements;
- `docs/todo.md`:
  - the decision about the budget for large writes, under "Waiting for the user";
  - the backlog item about the import near the timeout, with the new times;
  - the backlog item about the smoke stack collecting models, done in workset 13, removed.

## Tests

**`apps/app-api/test/operations.property.test.ts` (new):** 20 random sequences of up to six operations on Archisurance in memory, in about 40 s:

- renames, documentation, new and removed properties, moves, creates, relationships, deletes, duplicates of views, and compounds;
- then the inverses in reverse order;
- the stored triples of the mapping are the original ones, the model's last change aside;
- operations that a rule refuses are left out.

150 sequences passed after the fix; before it, about one in a hundred failed on the case above.

**`apps/app-api/test/restore-places.test.ts` (new):** the case above on Archisurance, two deletes undone in reverse order back to the same triples. It fails without the fix.

**`packages/model-rdf/test/partial-write.test.ts`:** the objects within a written object take the given places, gaps included, and the places of their order without them.

**`apps/app-api/test/compound.test.ts`:** a compound of ten renames makes at most 23 HealthyData calls (87 without the overlay's reading once).

## Validation

- **`pnpm check`:** passed with 1157 tests and the 6 performance budgets.
- **Integration smoke:** 64/64 steps on a smoke stack rebuilt from clean.
- **Mutation measurements** ([measurements/iteration09-mutations.md](../measurements/iteration09-mutations.md)):
  - every operation on one object meets the budget of 1 s: 0.21 to 0.29 s on Archisurance, 0.36 to 0.68 s on the large model;
  - a compound of ten renames meets it: 0.38 and 0.70 s;
  - above it are the duplicate of a view (2.15 and 2.44 s), the restore after a delete with many relationships (1.38 and 2.02 s), that delete on the large model (1.06 s), and the delete of a model (2.6 s, and 57.7 s for the large one).
  - Most of that time is HealthyData's validation, which every write runs twice.
- **Opening a view of 500 objects:** medians of 1.76, 2.07, and 1.45 s in three measurements, against 1.23, 1.97, and 1.25 s in iteration 8. The second is above the 2 s budget, within the spread between sessions.
- **Preview:** updated with `pnpm stack:preview:update`; install profile `demo` and its data kept.
- **HealthyData:** `main` `a323979`.

## Known limitations and follow-up

- **The budget for writes that add many triples needs a change in HealthyData,** such as a commit that validates once, or faster validation of large inserts. That needs the user's approval; the question is under "Waiting for the user" in `docs/todo.md`, for the close of iteration 9.
- **The import of the largest model** takes 106 to 116 s, close to the write timeout of 120 s (backlog).
