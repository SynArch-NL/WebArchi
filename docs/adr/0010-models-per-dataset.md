# 0010. Several models per dataset, within a capacity budget

- Status: Accepted (by the user on 2026-10-09)
- Date: 2026-10-09
- Decides: development agreements §12-E, on the measurements of iteration 4 ([measurements/iteration04-storage.md](../measurements/iteration04-storage.md))
- Builds on: [ADR-0007](0007-rdf-mapping-of-models.md) (models separated by IRI scope and `mdl:model`)

## Context

Decision E asked whether several models share one HealthyData dataset, separated by IRI scope, or whether every model gets a HealthyData instance of its own. The recommendation was several models per dataset, to be revisited after the measurement for A.

A HealthyData instance has one dataset, and SHACL validates that whole dataset on every write. The semantic assets (17,083 triples) are part of every dataset.

Workset 10 measured on HealthyData `main` `45f1402`:

| Dataset at the import | Import of Archisurance | Dataset at the change and audit | Small change | Audit |
| ---: | ---: | ---: | ---: | ---: |
| 24,167 (the profile `demo`) | 2.1 s | 31,252 | 2.4 s | 0.8 s |
| 38,337 | 2.4 s | 45,422 | 4.2 s | 1.7 s |
| 140,116 | 9.0 s | 147,201 | 24.8 s | 7.8 s |

- The practical capacity is about 160,000 triples (the validation worker's heap of 512 MB). It is not the configured 250,000.
- Reads scale with the model and not with the dataset: an export of Archisurance takes about 160 ms at every size, and a model of 138,545 triples exports in 4.1 s.

## Options

1. **Several models in one dataset**, separated by IRI scope (ADR-0007, as built).
2. **One HealthyData instance per model**, each with its own PostgreSQL database and its own copy of the semantic assets.

## Decision

Option 1 for now, within a capacity budget and with a fixed moment to revisit it.

- **Several models per dataset**, as built. Reading, which the coming iterations up to milestone M1 are about, does not depend on the other models in the dataset.
- **A capacity budget of 120,000 triples per dataset**, which leaves room below the measured memory limit (raised to 200,000 on 2026-10-09; see the consequences):
  - That is about 100,000 model triples next to the assets: some 14 models of Archisurance size, or one model of about a sixth of the large model of iteration 3.
  - **Follow-up work in the app-api:** check a model on its own against this budget instead of the configured 250,000, so that a model that cannot fit is refused with `ModelAboveCapacity` before anything is written.
  - **What that check cannot see:** HealthyData does not report how many triples it stores, so a dataset that other models have filled is still detected only by HealthyData's refusal (503). A generic count in HealthyData would close that gap.
- **Option 2 does not meet the mutation budget on its own.** With the assets and only Archisurance in a dataset, a small change still takes 2.4 s against a budget below 1 s. Option 2 would also need:
  - an instance and a database per model;
  - an installation of the assets per model;
  - a registry of which model lives where.
- **Revisit before the editing iterations (iteration 9, the model edits API, on the way to milestone M2), together with the HealthyData improvements** that the measurements call for: incremental validation of the touched subjects, one validation per commit, and a configurable worker heap.
  - If HealthyData validates incrementally, the cost of a write no longer depends on the other models, and option 1 stays.
  - If not, one dataset per model or per small group of models is the fallback, with the routing in the app-api.

## Consequences

- Models remain separated by IRI scope and `mdl:model` (ADR-0007). Every model operation stays within one model.
- The capacity budget goes into the development agreements §9 and into the app-api's capacity check. Since the follow-up of iteration 4, the app-api refuses a model above `WEBARCHI_DATASET_TRIPLE_BUDGET` with `ModelAboveCapacity`. It checks a model on its own: HealthyData does not report how many triples the dataset holds, so the dataset as a whole is bounded by HealthyData's limit of 250,000.
- **Update after iteration 4:** HealthyData validates incrementally since `main` `a896b3c`, and the WebArchi stacks enable it. The cost of a write no longer depends on the other models, so option 1 stays, as the revisit condition above foresaw. A small change takes below 0.1 s per step at every dataset size up to 250,000 triples ([measurements](../measurements/iteration04-storage.md)). With a worker heap of 2048 MB, full validations also fit up to that limit.
- **Budget raised to 200,000 triples** by the user on 2026-10-09, on those measurements; it is the default of `WEBARCHI_DATASET_TRIPLE_BUDGET`. Measured on the smoke stack at HealthyData `a896b3c`:
  - a model of 197,051 triples imports in 47 s next to the assets, which gives a dataset of 221,218 triples;
  - it exports in 4.4 s, within the hard limit of 10 s for a read;
  - a rename in it takes 0.13 s for the dry run and 0.13 s for the commit, and an audit of the dataset 10.0 s;
  - the HealthyData container used up to 2.7 GiB.
- Before that, the editor's mutation budget (below 1 s) was not met by any option on HealthyData. Meeting it is a precondition for the editing iterations (from iteration 9) and depends on HealthyData work, which the user decides on.
