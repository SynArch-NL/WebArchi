# Commit summary: iteration 4, storage measurements

## Scope

Workset 10 of iteration 4: measurements of the storage of models on `webarchi-smoke`, as the basis for decisions A, B, and E. The workset:

- measured triples per model;
- measured import, change, read, and audit durations as the dataset grows;
- measured the behaviour at HealthyData's limits.

The measurements found a bug in HealthyData `main`. With the user's approval, it was fixed generically in HealthyData pull request #21; the stacks now run `45f1402`.

## Main changes

- **`tests/integration/measure-storage.mjs`** (new, `pnpm measure:storage fill|large`). It is not part of the smoke suite or CI, because it fills the dataset to its limit. It requires a clean smoke stack: the profile `demo` current, no other model, and HealthyData at `main`.
  - **`fill`:** at the installed profile and at about 50,000, 150,000, and 250,000 triples, it measures the import of Archisurance, a rename of that model through `POST /triples/transaction` (dry run and commit), its export, the list, and the dataset audit. Generated fill models (`buildLargeModel`, about 20,000 triples) and copies of Archisurance fill the dataset between the levels. Every import is recorded, and the scenario stops at the first refusal.
  - **`large`:** one generated model from about 197,000 triples down until one imports; its export, a rename, the list, and the audit; and the refusal of the large model of iteration 3.
  - The rename uses the smoke stack's fixed, non-secret test token. The script reads it from the smoke compose definition, so the token is not written down a second time.
  - Results go to `test-results/measurements/storage-<scenario>.json`.
- **`docs/measurements/iteration04-storage.md`** (new): the setup, the triples per model, both scenarios, five findings, and their consequences for A, B, and E.
- **`docs/testing.md`:** a section on the storage measurements.
- **`package.json`:** the script `measure:storage`.
- **`docs/todo.md`:**
  - workset 10 is done;
  - the HealthyData improvements that the measurements call for are listed under "Waiting for the user";
  - the next step is workset 11 (the ADRs).

## Findings (details in the report)

1. HealthyData validates the whole dataset on every write. The audit takes 0.8 s at 31,000 triples and 7.8 s at 147,000, and importing Archisurance takes 2.1 s at the start and 9.0 s at 140,000 triples.
2. A small change costs three whole-dataset validations: one for the dry run and two for the commit. It takes 2.4 s next to the profile and one model, and 24.8 s at 147,000 triples. The budget for an editor mutation (below 1 s) is not met at any size.
3. The practical capacity is about 160,000 triples, not 250,000. HealthyData's validation worker has a fixed heap of 512 MB, and above that size it runs out of memory. The app-api reports that as 503 `StorageUnavailable`.
4. Reads scale with the model, not with the dataset:
   - the export of Archisurance takes 156–167 ms at every level;
   - a model of 138,545 triples exports in 4.1 s, within the limit of 10 s.
5. HealthyData `main` `993c2da` refused every batch above 21,845 triples, because it passed one SQL parameter per value and PostgreSQL takes at most 65,535.

## HealthyData pull request #21

The user approved a HealthyData change for finding 5 ("Ja, fix en merge zelf").

- **Branch:** `claude/large-batches`, from `origin/main`.
- **Commit:** `4566f09` "fix: pass bulk inserts and ID lists as array parameters", with the commit note `docs/commits/2026-10-09-large-batches.md` (in Dutch, as HealthyData's convention asks).
- **Change:** every bulk insert (`Triples`, `valueList`, the `dt*` tables) now reads its rows from `unnest(…) WITH ORDINALITY`. Every ID lookup now uses `= ANY($1::bigint[])` instead of one placeholder per value. Behaviour and the order of new IDs stay the same, so the change is backwards compatible.
- **Tests in HealthyData:**
  - a batch of 33,000 triples and lookups of 70,000 IDs, which fail on `993c2da` and pass with the change;
  - the triples API test now runs with the production body limit.
  - All 187 tests pass against a temporary PostgreSQL 16 container, which was removed afterwards.
- **Review and merge:** the PR was reviewed on GitHub (a "Claude review" comment review, without findings) and merged through GitHub as `45f1402`. The local `main` of `C:\_code\HealthyData` is synced.

## Validation

- `pnpm check`: exit 0.
- **Smoke stack**, rebuilt clean at HealthyData `main` `45f1402` (`pnpm healthydata:check`: OK): `pnpm smoke:integration` passes all 21 steps.
- **Measurements:**
  - both scenarios ran on a clean smoke stack at `45f1402`;
  - the scenario `fill` also ran earlier at `993c2da`, which found finding 5 and gave the same picture for findings 1–3;
  - the smoke stack was rebuilt clean afterwards.
- **Preview:** `pnpm stack:preview:update` brings the preview to HealthyData `45f1402` and keeps its data. The app-api and web code are unchanged in this workset.

## Limitations and follow-up

- The level of 250,000 triples was not reached, because the validation worker runs out of memory first (finding 3). The measurements stop at 147,000 (`fill`) and 162,712 (`large`) triples.
- The measurements are from one development machine. They show the trend and the order of magnitude, not exact budgets for other hardware.
- These HealthyData improvements would change the picture: a configurable worker heap, one validation per commit, incremental validation, and fewer queries per subject in a batch. They are generic and listed for the user under "Waiting for the user"; no HealthyData work starts without approval.
- The app-api's capacity check uses the triple limit from the capabilities and does not know the memory limit of finding 3. A model that would pass the triple limit but not the memory limit is refused with 503 `StorageUnavailable`, not with 413.
- Workset 11 records decisions A, B, and E on these measurements.
