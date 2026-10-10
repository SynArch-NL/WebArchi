# Commit summary: iteration 7, remove JointJS

## Scope

Workset 2 of iteration 7, on the branch `iteration07`: JointJS leaves the web app, as ADR-0012 decides. The spike page keeps the own engine, its comparison with the scene, and its measurement mode, until the workbench shows views (workset 8).

## Archi sources

None.

## Main changes

- `apps/web/src/spike/jointjs.ts`: removed (prototype B of iteration 6).
- `apps/web/src/spike/main.ts`:
  - one pane with the own engine;
  - the pane setup no longer waits for the JointJS chunk;
  - the header says what the page is for now.
- `apps/web/package.json` and `pnpm-lock.yaml`: `@joint/core` removed.
- `tests/integration/measure-engines.mjs` and `docs/testing.md`: the measurement covers the own engine. The report of iteration 6 keeps the comparison with JointJS.
- `docs/todo.md`: workset 2 done, and the next step.

## Validation

- **Production build of the web app:** no JointJS chunk any more; the spike page is 200 kB (38 kB gzip).
- `pnpm check` passed with 782 tests: generate check, typecheck, lint, format, dependency rules (209 modules), tests, and performance.
- **Integration smoke:** 37/37 steps passed on a fresh smoke stack, with HealthyData at `main` `a896b3c` (`pnpm healthydata:check`: preview and test OK). This includes the spike page and its script.
- **`pnpm measure:engines`:** the own engine alone draws the three views with a largest deviation of 0 px. With 500 objects it renders in 33 ms and drags a group at 16.8 ms per frame, with 2.4 ms of work per step.
- **Preview:** updated with `pnpm stack:preview:update`, install profile `demo` kept, data kept.
- **HealthyData:** `main` `a896b3c`.

## Known limitations and follow-up work

- The spike page goes when the workbench opens views in its editor area (workset 8); its comparison with the scene and the measurement mode move along or go with it.
