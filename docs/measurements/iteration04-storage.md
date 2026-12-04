# Storage measurements, iteration 4

The measurements of workset 10. They are the basis for decisions A (diagram storage), B (current state or history), and E (models per dataset): ADR-0008, ADR-0009, and ADR-0010.

## Setup

- **Stack:** `webarchi-smoke`, rebuilt clean before each scenario, on the development machine (Windows 11, Docker Desktop).
- **Script:** `tests/integration/measure-storage.mjs` (`pnpm measure:storage fill` and `large`, see [testing.md](../testing.md)). Raw results are in `test-results/measurements/`, which is not committed.
- **HealthyData `main` `45f1402`**, which includes pull request #21 (bulk inserts and ID lists as array parameters; see finding 5). Its validation settings are the defaults:
  - SHACL Core 1.0 with shacl-engine 1.1.2;
  - `SHACL_MAX_DATA_TRIPLES` 250,000;
  - `SHACL_MUTATION_TIMEOUT_MS` 30 s;
  - `SHACL_AUDIT_TIMEOUT_MS` 300 s;
  - a validation worker with a heap of 512 MB.
- **The WebArchi stacks** raise only the request body limit, to 64 MiB.
- **Starting point:** the installation profile `demo` (17,083 asset triples and the demo model with 7,084 triples, so 24,167 triples).
- **Every write goes through the real path:** the app-api import (`POST /api/models/import`, one `all-or-nothing` batch), or `POST /triples/transaction` for a change.

## Triples per model

| Model | Triples | Of which diagram components | Of which bendpoints |
| --- | ---: | ---: | ---: |
| Archisurance (296 concepts, 17 views) | 7,082, plus 3 of provenance per import | 4,514 (64%) | 296 (4%) |
| Kitchen sink (with 4 images) | 3,894 with provenance | | |
| Fill model (`buildLargeModel`, 320 elements, 640 relationships, 13 views) | 20,128, plus 3 of provenance | 10,760 (53%) | 472 (2%) |
| Large model of iteration 3 (10,000 elements, 20,000 relationships, 400 views) | 593,472 | | |

Diagram components (the objects and connections in views, with their bounds and styles) are more than half of every model. Concepts with their properties are most of the rest; folders, views, and the model resource are a few per cent.

## Scenario `fill`: the cost of writing as the dataset grows

At three levels, the script imported Archisurance and then measured:

- a rename of that model, through `POST /triples/transaction` with a dry run and then a commit (one triple deleted, one inserted);
- the export of that model;
- the list of models;
- the dataset audit.

The change, export, list, and audit ran after the import, so on a dataset that was 7,085 triples larger.

| Dataset at the import | Import of Archisurance | Dataset at the change | Change: dry run | Change: commit | Change: total | Export | List | Audit |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 24,167 | 2.1 s | 31,252 | 0.7 s | 1.7 s | 2.4 s | 164 ms | 22 ms | 0.8 s |
| 38,337 | 2.4 s | 45,422 | 1.3 s | 2.8 s | 4.2 s | 156 ms | 9 ms | 1.7 s |
| 140,116 | 9.0 s | 147,201 | 8.0 s | 16.8 s | 24.8 s | 167 ms | 9 ms | 7.8 s |

Every import, including the fill models between the levels:

| Dataset before | Model | Triples | Result | Duration |
| ---: | --- | ---: | --- | ---: |
| 24,167 | Archisurance | 7,085 | 201 | 2.1 s |
| 31,252 | Archisurance | 7,085 | 201 | 2.2 s |
| 38,337 | Archisurance | 7,085 | 201 | 2.4 s |
| 45,422 | fill model | 20,131 | 201 | 5.5 s |
| 65,553 | fill model | 20,131 | 201 | 6.4 s |
| 85,684 | fill model | 20,131 | 201 | 7.7 s |
| 105,815 | fill model | 20,131 | 201 | 8.8 s |
| 125,946 | Archisurance | 7,085 | 201 | 7.0 s |
| 133,031 | Archisurance | 7,085 | 201 | 8.8 s |
| 140,116 | Archisurance | 7,085 | 201 | 9.0 s |
| 147,201 | fill model | (20,131) | 503 `StorageUnavailable` | 14.4 s |

The last import was refused. HealthyData answered 503: "Worker terminated due to reaching memory limit: JS heap out of memory". The level of 250,000 triples was therefore not reached. In an earlier run on `993c2da`, the same refusal came one fill model later, at 167,332 triples.

## Scenario `large`: one large model

The script tried one generated model next to the profile (24,167 triples), from about 197,000 triples down, until one imported. A refused import writes nothing.

| Model | File | Triples | Result | Duration |
| --- | ---: | ---: | --- | ---: |
| `buildLargeModel` at 1 (3,300 elements, 6,600 relationships, 132 views) | 3.4 MB | (196,949) | 503 `StorageUnavailable`: the validation worker ran out of memory | 38.0 s |
| `buildLargeModel` at 0.7 (2,310 elements, 4,620 relationships, 92 views) | 2.4 MB | 138,545 | 201 | 29.8 s |
| Large model of iteration 3 | 10.4 MB | (593,475) | 413 `ModelAboveCapacity`, before anything is written | 1.3 s |

On the stored model of 138,545 triples (162,712 in the dataset):

| Export | Change: dry run | Change: commit | Change: total | List | Audit |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 4.1 s (2.4 MB, the size of the imported file) | 7.1 s | 15.3 s | 22.4 s | 15 ms | 8.2 s |

## Findings

1. **Every write costs a validation of the whole dataset.** HealthyData validates the complete graph with SHACL on every write: a batch, a transaction, and its dry run. The cost therefore grows with the dataset, not with the size of the write.
   - The audit, which is that validation alone, takes 0.8 s at 31,000 triples and 7.8 s at 147,000. It grows faster than the dataset: about 26 µs per stored triple at the first level and 53 µs at the last.
   - Importing Archisurance takes 2.1 s next to the profile and 9.0 s at 140,000 triples.
2. **A small change costs three validations of the whole dataset.** The dry run validates once. The commit validates twice: once the state after the change in memory, and once the database after writing (`assertDatabase`).
   - Renaming a model, which is one triple deleted and one inserted, takes 2.4 s next to the profile and one model, 4.2 s at 45,000 triples, and 24.8 s at 147,000.
   - The budget for an editor mutation (below 1 s, development agreements §9) is not met at any size: not even next to the profile and one model.
3. **The practical capacity is about 160,000 triples, not 250,000.** HealthyData's validation worker has a fixed heap of 512 MB (`resourceLimits.maxOldGenerationSizeMb` in `src/validation/shacl/core-validation.service.ts`).
   - A dataset of 162,712 triples still validated (scenario `large`).
   - Writes that would bring the dataset to 167,000 or 221,000 triples ran out of memory. That happens well before the triple limit, and before the time limit of 30 s.
   - The app-api reports the refusal as 503 `StorageUnavailable`. Its own capacity check (`ModelAboveCapacity`) uses the limit of 250,000 from the capabilities, so it does not see this.
4. **Reads scale with the model, not with the dataset.**
   - The export of Archisurance (reading, mapping back, and writing the file) takes 156–167 ms at every level.
   - The export of a model of 138,545 triples takes 4.1 s, within the hard limit of 10 s per read request.
   - The list of models takes 9–22 ms.
   - Reading without RDF metadata (ADR-0007) keeps the HealthyData calls cheap.
5. **HealthyData `main` `993c2da` refused every batch above 21,845 triples.** It passed one SQL parameter per value, and PostgreSQL takes at most 65,535 per statement. The fill models of 26,000 triples failed with `500 Database query failed`.
   - With the user's approval, this was fixed generically in HealthyData pull request #21 (`45f1402`), which the stacks follow.
   - A batch of 33,000 triples now takes about 28 s in HealthyData's own test. Most of that time goes to one query per new subject (`hasBySubject`).

## Consequences

- **Decision A** ([ADR-0008](../adr/0008-diagram-storage.md)): the granularity of diagram storage is not what limits the budgets. Geometry as a compact literal would save about 15% of the triples of Archisurance (the bounds and bendpoints), while every write keeps validating the whole dataset.
- **Decision B** ([ADR-0009](../adr/0009-current-state-with-provenance.md)): a history in the same dataset would make every later write slower and fill the practical capacity. The dataset holds the current state.
- **Decision E** ([ADR-0010](../adr/0010-models-per-dataset.md)): several models share the cost of every write and the capacity of one dataset. Within the current HealthyData, the cost of a write scales with everything in the dataset.
- **Generic HealthyData improvements** that would change the picture, each to be agreed with the user before any work in HealthyData:
  - a heap for the validation worker that is configurable, or derived from `SHACL_MAX_DATA_TRIPLES`;
  - one validation per commit instead of two;
  - validation of the subjects a write touches, instead of the whole graph (incremental validation);
  - fewer queries per subject in a batch.

## Addendum: HealthyData `main` `e2fc7be` and the capacity budget

After iteration 4, two changes were measured again with the same script and setup, on a clean smoke stack:

- HealthyData pull request #22 (`e2fc7be`):
  - a commit validates once instead of twice;
  - deletions are looked up in sets;
  - a batch does no work per subject;
  - the heap of the validation worker can be configured.
- The app-api refuses a model above the capacity budget of ADR-0010 (120,000 triples).

**Scenario `fill`:**

| Dataset at the change | Change: dry run | Change: commit | Change: total | Before (`45f1402`) |
| ---: | ---: | ---: | ---: | ---: |
| 31,252 | 0.7 s | 0.8 s | 1.5 s | 2.4 s |
| 45,422 | 1.7 s | 2.2 s | 3.9 s | 4.2 s |
| 147,201 | 7.8 s | 8.6 s | 16.3 s | 24.8 s |

- The imports of Archisurance take 1.6–8.6 s, about as before: a batch already validated once.
- A fill model now still imported at 147,201 triples (17.3 s), and the next one was refused at 167,332 with the same memory limit as before. The heap stays at its default of 512 MB.

**Scenario `large`:**

- The models of 197,051 and 138,545 triples are refused at once with 413 `ModelAboveCapacity` (0.3–0.4 s), before anything is written.
- The model of 99,634 triples imports in 19.1 s and exports in 2.1 s.
- A rename of it takes 5.9 s (dry run) plus 7.2 s (commit), and the audit of the dataset takes 5.0 s.

**Conclusions:**

- A small change costs two whole-dataset validations instead of three, and up to a third less time.
- The budget of an editor mutation (below 1 s) is still not met: 1.5 s next to the profile and one model. Validating only what a write touches (incremental validation) is the next step in HealthyData.

## Addendum: incremental validation (HealthyData `main` `a896b3c`)

HealthyData pull requests #23 (`94b4380`) and #24 (`a896b3c`) add incremental validation behind `SHACL_INCREMENTAL_VALIDATION`. A write then validates the focus nodes whose verdict it can change, with what their validation reads, instead of the whole dataset (HealthyData [`docs/architecture/incrementele-validatie.md`](https://github.com/SynArch-NL/HealthyData/blob/a896b3c/docs/architecture/incrementele-validatie.md)). Both WebArchi stacks now run HealthyData with:

- `SHACL_INCREMENTAL_VALIDATION: 'true'`;
- `SHACL_WORKER_MAX_OLD_GENERATION_MB: 2048`.

The script and setup are the same as before, on a clean smoke stack.

**Scenario `fill`:**

| Dataset at the change | Change: dry run | Change: commit | Audit (full) |
| ---: | ---: | ---: | ---: |
| 31,252 | 37 ms | 41 ms | 0.7 s |
| 45,422 | 41 ms | 43 ms | 1.2 s |
| 147,201 | 69 ms | 72 ms | 7.2 s |
| 248,980 | 82 ms | 86 ms | 10.9 s |

- Every import of Archisurance takes 1.6–2.0 s and every fill model 4.7–5.8 s, whatever the size of the dataset.
- The dataset was filled to the limit of 250,000 triples. The next import was refused with 507 `DatasetFull` in 1.0 s.

**Heap of the validation worker.**

- With the default heap of 512 MB, the audit at 248,980 triples ran out of memory (503). Writes did not, because they no longer read the whole dataset.
- A full validation still happens:
  - in the audit;
  - in the first write after HealthyData starts;
  - in a write that changes the shapes.
- Hence the heap of 2048 MB in the stacks. The HealthyData container then used about 1.5 GiB.

**Scenario `large`:**

- The models of 197,051 and 138,545 triples are refused with 413 `ModelAboveCapacity`.
- The model of 99,634 triples imports in 23.7 s and 26.1 s (two runs). That is slower than with full validation (19.1 s): the subgraph of a new model is as large as the model, and assembling it costs more queries than one full read.
- Its export takes 2.0–2.4 s, and a rename takes 67–92 ms (dry run) plus 70–75 ms (commit). The audit afterwards takes 5.0 s.

**Conclusions:**

- **Editor mutation:** a small change now takes well below the budget of 1 s, at every dataset size up to the limit.
- **Cost of a write:** it depends on what the write touches, no longer on the other models in the dataset. That is the condition under which ADR-0010 keeps several models per dataset.
- **Capacity:** with a heap of 2048 MB, full validations fit up to HealthyData's limit of 250,000 triples. The app-api enforces the capacity budget of ADR-0010 (120,000 triples) only for a model on its own. As this scenario shows, the dataset as a whole is bounded by HealthyData's limit. Raising the budget, or enforcing it for the whole dataset, is the user's decision.

## Addendum: a capacity budget of 200,000 triples

On 2026-10-09 the user raised the capacity budget of ADR-0010 from 120,000 to 200,000 triples. The default of `WEBARCHI_DATASET_TRIPLE_BUDGET` changed accordingly. The large scenario ran again on a clean smoke stack, at HealthyData `main` `a896b3c` with incremental validation and a worker heap of 2048 MB.

**Scenario `large`:**

- **Import:** the model of 197,051 triples now passes the budget check. It imports in 47.2 s next to the 24,167 triples of the profile `demo`, which gives a dataset of 221,218 triples.
- **Export:** 4.4 s (3.4 MB), within the hard limit of 10 s for a read.
- **Rename:** 126 ms for the dry run and 133 ms for the commit.
- **Audit (full validation):** 10.0 s, valid.
- **Large model of iteration 3** (593,472 triples): still refused with 413 `ModelAboveCapacity`, in 1.1 s.
- **Memory:** the HealthyData container used 2.7 GiB after the import and the audit.

**Conclusions:**

- **Import:** a model near the budget imports within both time limits that apply to it:
  - HealthyData's 30 s for the validation (`SHACL_MUTATION_TIMEOUT_MS`). The share of the validation in the 47 s was not measured on its own. The full audit of the dataset of 221,218 triples took 10.0 s, which suggests a margin of about three times;
  - the app-api's 120 s for the write.

  That import is slow, as described in the previous addendum.
- **Through the web:** the nginx proxy of the web container allowed 1 MiB and 60 s by default, so an import of this size failed there; it now allows 32 MiB and 180 s for `/api/`.
- **Reads and changes** in such a model stay within their budgets.
