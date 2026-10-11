# Commit summary: iteration 8, the user's decisions at the close

## Scope

The decisions that the user took on 2026-10-11 on the questions of the close of iteration 8, on the branch `iteration08`.

## Decisions

- **The pixel tolerance:** 10% of a view's drawing, as proposed. What matters is that WebArchi has Archi's functions; a slight visual difference is no problem. The sketch view stays out of the tolerance until its figures come with iteration 19.
- **Legends** are deferred to a later iteration, with an image from Archi 5.10 to check them against.
- **The start of a connection whose bendpoint lies inside its source** follows the source of Archi 5.10, as WebArchi does now, not the image of Archi 5.5.
- **Decision G:** the interface is English, with the i18n structure of iteration 7 ([ADR-0013](../adr/0013-ui-language.md), now accepted).
- **The CI of the pull request** is watched with Auto-fix.
- **Still open:** the budget of a view of 500 objects. The user asked first what "objects" and a link from components to their view mean.

## Main changes

- **`tests/gui/compare/archi-images.spec.ts`:** the comparison fails every view above 10% of its drawing, except the sketch view; `WEBARCHI_PIXEL_TOLERANCE` still sets another tolerance for a run.
- **`docs/measurements/iteration08-archi-images.md`, `docs/testing.md`:** the agreed tolerance.
- **`docs/adr/0013-ui-language.md`:** accepted; the ADR index, the development agreements §12-G, and the plan's table of decisions say so.
- **`docs/development-plan.md`:** the result of iteration 8 records the tolerance, the deferred legends, and the start of the connection as decided.
- **`docs/todo.md`:**
  - the decisions taken;
  - legends in the backlog;
  - the budget still waiting for the user;
  - the next step.

## Validation

- **`pnpm compare:archi`:** 32 views pass with the tolerance, on the smoke stack of the review fixes, with HealthyData at `main` `a896b3c`.
- **`pnpm check`:** passed with 1008 tests.
- **Integration smoke and GUI tests:** not run. Only the comparison's assertion and documentation changed.
- **HealthyData:** `main` `a896b3c`.
