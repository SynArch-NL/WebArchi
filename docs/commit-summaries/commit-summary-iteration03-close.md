# Commit summary: iteration 3, close

## Scope

Workset 12 of iteration 3, first part: the acceptance criteria checked one by one, the development plan updated with the result of the iteration, and the full checks and smoke suite run before the pull request. The pull request and its review follow; their fixes get their own commit and summary.

## Main changes

- **Acceptance: older models against Archi itself.** Until now the compatibility handlers were tested with models written in the tests and with one fixture of version 4.9.0. Two old models were added and migrated by the command line of Archi 5.5, as in workset 8; the files Archi saved are frozen fixtures in `packages/archimate-io/test/fixtures/archi-5.5/`:
  - `archimate2.archimate` (version 2.6.0) needs four handlers: sizes of -1, the folders of ArchiMate 2 (Connectors, Derived Relations, Technology, and locations, meanings, and values moving out of Business), text alignment, and the figure swap. It also uses legacy names (`BusinessActivity`, `InfrastructureService`, `Network`, `UsedByRelationship`, `AndJunction`, `DiagramModel`, the `relationship` attribute);
  - `version-4.4.archimate` (version 4.4.0) needs the outline opacity and the figure swap.

  WebArchi's `loadArchimateFile` and serialiser give exactly what Archi saved, apart from the random IDs of added folders. Both fixtures are in the fixture and round-trip tests.
- **The performance budget runs alone.** In a full `pnpm check`, the import of the large model took 5.3 s instead of about 1 s, with the heavy regression tests of workset 11 running in parallel. Measured that way, a budget is unreliable. Now:
  - the budget test is `packages/archimate-io/test/large-model.performance.ts`, outside the unit tests;
  - `pnpm test:performance` (`vitest.performance.config.mjs`) runs it one file at a time, without parallel files;
  - `pnpm check` and CI run it after the unit tests. In that run the import took 1.5 s against the budget of 5 s;
  - the three regression tests with 150,000 objects, in core and archimate-io, have an explicit timeout of 30 s, like the property tests.
- **`docs/development-plan.md`:** the result of iteration 3:
  - what was delivered, and the three acceptance criteria with their evidence;
  - the performance, the method (Archi's command line as a black box), and the findings in Archi that the refinement did not foresee;
  - the deviations from the plan, and what iteration 4 inherits.
- **`docs/testing.md`:** the performance layer and why it runs alone.
- **`docs/todo.md`:** workset 12 in progress.

## Acceptance of iteration 3

| Criterion | Evidence |
| --- | --- |
| Import, export, and import give a canonically equal model for all reference models | `round-trip.test.ts`: six readable test models of Archi, `compatibility_test1`, `model_zipped`, and ten fixture files, plus the kitchen sink (`kitchen-sink.test.ts`) and generated models as XML and archives |
| Archi opens an exported current model without any message; checked once by hand, then frozen | The kitchen sink model, opened, checked, and saved by the user in Archi 5.5 desktop (workset 10); Archi wrote the same model and images |
| Older models are migrated with the same outcome as the Archi handlers | `archimate2` and `version-4.4` (this workset) and `edge-cases` (workset 8), migrated by Archi 5.5, are what WebArchi writes |
| Unit, round-trip, property-based, and performance tests | 437 unit tests and 4 performance tests; the budget is in `docs/testing.md` and the development agreements §9 |

## Validation

- `pnpm check` (generator check, typecheck, lint, format, depcruise, 437 unit tests, 4 performance tests) with its own exit code: passed. `git diff --check`: clean.
- **Smoke suite:** run on a clean smoke stack (`pnpm stack:test:down`, which removes its volume, then `pnpm stack:test:up`). HealthyData was at `origin/main` `e4bbfa1`, which `pnpm healthydata:check` confirmed. 11/11 steps passed.
- **Preview:** not rolled out. Nothing in iteration 3 changes what the app-api or the web serve: the app-api only gains unused core modules, and the generated assets only changed in their header comments. The preview stack was stopped when the workset started (after a restart of Docker Desktop) and was left that way.

## Limitations and follow-up

- The pull request of `iteration03` and its GitHub review follow, as `AGENTS.md` describes.
- The performance budget is calibrated on one development machine; CI is the first other machine to run it.
