# Commit summary: iteration 5, read measurements and budgets

## Scope

Workset 8 of iteration 5: the read routes measured on the smoke stack, for Archisurance and the largest generated model within the capacity budget (197,051 triples), with the budgets of the development agreements §9 calibrated on them. The first run found the search on the large model above the hard limit of 10 s; this workset also contains the change that brings it to about 4 s.

## Main changes

- **`tests/integration/measure-reads.mjs` (new, `pnpm measure:reads`):**
  - per model, it reads one route at a time: the model, the tree and every folder, a sample of 60 concepts with their relations and views (the ones with the most relations first), every view, and three searches;
  - it records the durations and the calls of `Server-Timing`, and writes `test-results/measurements/reads.json`;
  - it imports the large model itself, built as the storage measurements build it.
- `tests/integration/read-smoke.mjs`: `mapLimit` is exported for the measurement.
- **`apps/app-api/src/models/reader.ts`, the fix for the slow search:**
  - **The cause:** HealthyData pages a subject search one page of 100 subjects at a time. All 6,600 relationships of the large model were one class group, so 66 pages in a row. The lookups of ends and of the use in views sent one set of thousands of objects, also paged in a row.
  - **The change:**
    - a set of objects is searched in chunks of 200, in parallel (`searchByObjects`);
    - the search reads relationships per type;
    - at most 12 searches of one read run at the same time (`inParallel`).

    This applies to every lookup by Archi ID, the contents of a view, the use in views, and the class groups of the search.
  - **The effect on the large model:**
    - the search on names went from 21.4 s to 4.4 s, and on documentation and properties from 15.6 s to 4.0 s;
    - the largest folder (360 relationships) went from 1.7 s to 0.69 s.

    For Archisurance, the search makes 26 calls instead of 17 and takes 0.34 s instead of 0.22 s.
- **`docs/measurements/iteration05-reads.md` (new):** the report, with both runs and the change between them.
- **Development agreements §9:**
  - the budget of opening a view is now measured: at most 0.3 s;
  - new budgets for the read models: concept, relations, and views at most 0.2 s at any size; a folder at most 0.5 s for Archisurance and 2 s at the capacity budget; the search at most 1 s and 6 s.
- **ADR-0011:** the bounds of a folder and the search count chunks; the plan of the search reads relationships per type; the reason for chunks and the limit of parallel searches are recorded.
- `docs/testing.md`: the read measurements.
- `docs/todo.md`: workset 8 is done, and the close is next.

## Validation

All stack tests use HealthyData `main` `a896b3c` (`pnpm healthydata:check`: OK).

- `pnpm check`: exit 0 (672 unit and contract tests, plus the performance budgets). The call bounds of the unit tests hold with the chunks.
- **`pnpm measure:reads`** on a clean smoke stack, twice: before and after the change, with the results above and in the report.
- **Smoke suite** on the clean smoke stack after the measurement: `pnpm smoke:integration` passes all 36 steps, the read smoke included.
- **Preview:** `pnpm stack:preview:update` after the commit, for the change of the read layer. The data and the install variant are kept.

## Limitations and follow-up

- **The search on a model at the capacity budget** takes about 4 s: within the hard limit and the new budget of 6 s, but slow next to Archi's local filter. An index of names in the app-api, or a text search in HealthyData, would make it fast. The latter is a HealthyData change that needs the user's approval.
- **Folders in the large model:** a folder with 20 subfolders, or with hundreds of relationships, takes up to 1.2 s, mostly for the probes of `hasChildren` and the lookups of relationship ends.
