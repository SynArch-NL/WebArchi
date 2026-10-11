# Commit summary: iteration 8, the close

## Scope

Workset 14 of iteration 8, on the branch `iteration08`: the close of the iteration, before its pull request.

## Main changes

- **`docs/development-plan.md`:** the result of iteration 8:
  - what it delivered;
  - the acceptance, criterion by criterion, with the two that wait for the user: the pixel tolerance, and the budget of a view of 500 objects;
  - the findings that the refinement did not foresee;
  - the deviations from the plan.
- **`docs/todo.md`:** the iteration's worksets done, the questions for the user, and the next step: the pull request and its review.

## Validation

All on a smoke stack rebuilt from clean (`pnpm stack:test:down`, `pnpm stack:test:up`), with HealthyData at `main` `a896b3c` (`pnpm healthydata:check`):

- **Integration smoke:** 45/45 steps.
- **GUI tests:** 22/22 passed.
- **`pnpm compare:archi`:** 32 views.
  - At most 9.47% of an ArchiMate view's drawing differs from Archi's image, with a median of 3.63%.
  - The sketch view differs in 12.63%; its figures come with iteration 19.
- **`pnpm check`:** passed with 1006 tests in workset 13. This workset changes documentation only.
- **`pnpm measure:view`:** workset 13; the budget is not met.

## For the user

- **The pixel tolerance:** proposed at 10% for every ArchiMate view, the sketch view excluded until iteration 19.
- **The budget of a view of 500 objects:** not met (1.9 to 5.2 s against 2 s). To decide:
  - a change to HealthyData (a larger or faster page, with approval);
  - a link from components to their view in the RDF mapping;
  - or another budget.
- **Legends:** deferred; proposed for a later iteration, with an image from Archi 5.10.
- **The anchor of a connection whose bendpoint lies inside its source:** WebArchi follows Archi 5.10's source, where Archi 5.5, which made the reference images, starts it at the centre.
- **Decision G:** the UI language ([ADR-0013](../adr/0013-ui-language.md)) is still open.
- **The pull request** of iteration 8, after its review and with green CI.
