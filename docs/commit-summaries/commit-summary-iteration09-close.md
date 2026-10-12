# Commit summary: iteration 9, close

## Scope

Workset 17 of iteration 9 (the model edits API), on the branch `iteration09`: the close of the iteration.

- **The acceptance checked,** with the two checks that were still missing:
  - a smoke step for the operation types without one;
  - a round-trip test of every type of the contract.
- **The development plan** has the result of iteration 9.
- **The full smoke suite** ran on a clean smoke stack.
- **The pull request** follows this commit, with its review.

## Archi sources

None new.

## Main changes

**`apps/app-api/test/round-trip.test.ts` (new):**

- applies one operation of every type of the contract to Archisurance in memory, in 28 steps and a restore;
- checks that every type of `SingleOperation`, and the compound, was applied, so that a new type fails it until it is added;
- exports the model; the file has no problems for Archi's model checker and reads as the stored model (`compareModels`).

**`tests/integration/operations-smoke.mjs`:** a step for the types without a step of their own, on the imported Archisurance:

- a view and a sketch;
- two goals with an influence, and its strength;
- a junction of type or;
- the access type of an access relationship;
- a changed, a moved, and a sorted property.

The model with all of them exports, the file holds the new views, and their 14 inverses undo them.

**`docs/development-plan.md`:** the result of iteration 9, with what was delivered, the acceptance, and the findings that the refinement did not foresee.

**`docs/testing.md`:** the new smoke step and the round-trip test.

**`docs/todo.md`:** iteration 9 done; the next step is the pull request with its review, and then the user's decisions.

## The acceptance of iteration 9

- **Every operation has an OpenAPI contract, 400/404/409 paths, a smoke test, and a round-trip check:** met, see above and the commit summaries of the worksets.
- **The deletion impact matches `DeleteCommandHandlerTests`:** met (workset 6).
- **Two concurrent edits of the same concept produce a predictable conflict:** met (workset 14).
- **A mutation meets the mutation budget:** met for operations on one object and for compounds of renames; not met for writes that add many triples, such as the duplicate of a view or the restore after a large delete ([measurements/iteration09-mutations.md](../measurements/iteration09-mutations.md)). That needs a change in HealthyData; the decision is the user's.

## Validation

- **`pnpm check`:** passed with 1158 tests and the 6 performance budgets.
- **Integration smoke:** 65/65 steps on a smoke stack rebuilt from clean.
- **Preview:** updated with `pnpm stack:preview:update`; install profile `demo` and its data kept.
- **HealthyData:** `main` `a323979`.

## Known limitations and follow-up

- **The mutation budget for writes that add many triples:** a decision for the user (`docs/todo.md`, "Waiting for the user").
- **The import of a model near the capacity budget** runs close to the write timeout (backlog).
- **Iteration 10** makes the model tree and the properties editable with these operations.
