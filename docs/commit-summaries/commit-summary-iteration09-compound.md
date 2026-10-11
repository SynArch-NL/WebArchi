# Commit summary: iteration 9, compound operations and concurrent edits

## Scope

Workset 14 of iteration 9 (the model edits API), on the branch `iteration09`.

- **Compound operations:** several operations as one edit, in one transaction, all or nothing, as Archi's `CompoundCommand` serves a selection of several objects.
  - Each operation is built against the state that the ones before it leave.
  - The inverse is a compound of the inverses in reverse order.
  - The model's last change names the compound.
- **Concurrent edits** are tested, in unit tests and as a smoke scenario:
  - two edits of the same version at the same moment: one goes through, the other gets 409;
  - edits of different objects at the same moment both go through.

**The todo is split:** workset 14 of the refinement is now worksets 14 to 16, because the check of a read against the last change changes every read route and its bounds. The close moved to workset 17.

## Archi sources

Archi's own code, MIT; only behaviour is taken over. GEF's `CompoundCommand` is EPL; its behaviour is rebuilt, not its code.

- **`CompoundCommand`**, as the model tree uses it (`NonNotifyingCompoundCommand` in `DuplicateCommandHandler`, `TreeModelViewerDragDropHandler`, and the property sections for several selected objects):
  - its commands run in order;
  - the undo runs their undos in reverse order.

## Deviations

- **A dry run of a compound reports no delete impact.** A delete of several objects is one delete with several targets, which reports it.
- **A compound holds single operations only, no compound in a compound.** Archi nests compound commands; a flat list gives the same order.
- **At most 1000 operations in one compound.**

## Main changes

**`apps/app-api/src/models/overlay.ts` (new):** a HealthyData client whose reads see a pending change:

- triples deleted by ID are left out;
- inserted triples are added with IDs of their own;
- a subject that the change alters is matched against a search by its triples after the change;
- a later delete of an inserted triple, such as the last change of the model that every operation replaces, takes it out of the inserts again.

**`apps/app-api/src/models/operations.ts`:**

- the builders of the operations take their client as a parameter (`builderFor`): HealthyData itself, or the overlay of a compound;
- `buildCompound` builds the operations one after another on one overlay, sums their changes, and replaces the last change with one that names the compound;
- a retry after a collision in HealthyData builds the whole compound again.

**The contract:**

- `SingleOperation`, the union of every operation so far;
- `CompoundOperation` with `operations` (1 to 1000 single operations);
- `Operation` is now a single or a compound operation.

**The generated client:** regenerated.

**Docs:**

- `docs/adr/0014-operations-api.md`: how a compound is built;
- `docs/testing.md`: the new smoke steps;
- `docs/todo.md`: the split of workset 14.

## Tests

**`apps/app-api/test/compound.test.ts` (new):**

- two renames in one compound, with one stored last change, `compound`;
- the inverse of a compound (rename, new folder, move into it, new property) is the inverses in reverse order, and gives every version back; the new folder is gone;
- a new folder and two creates and a move into it in one compound: every object is in the folder, at the places 0, 1, and 2;
- a compound with a stale version answers 409 for that object, and changes nothing;
- a dry run writes nothing; a compound that changes nothing reports `changed: false`;
- two renames of the same version at the same moment: one 200, one 409 `ConflictingChange`, and the stored name is the winner's;
- two renames of different concepts at the same moment: both 200.

**`tests/integration/operations-smoke.mjs`:**

- a compound of three renames of the imported Archisurance, and its inverse back to every version;
- the two concurrent scenarios above, on the real stack, each undone afterwards.

## Validation

- **`pnpm check`:** passed with 1149 tests and the 6 performance budgets.
- **Integration smoke:** 64/64 steps on a smoke stack rebuilt from clean:
  - the compound of three renames took 1121 ms;
  - the same-version pair answered 200 and 409;
  - the pair of different objects answered 200 twice.
- **Preview:** updated with `pnpm stack:preview:update`; install profile `demo` and its data kept.
- **HealthyData:** `main` `a323979`.

## Known limitations and follow-up

- **An operation in a compound cannot name the version of an object that an earlier operation of the same compound created or changed.** The client does not know it yet. A compound therefore serves a selection of several objects, and creates with the client's IDs.
- **Next:** workset 15 checks a read of several calls against the model's last change.
