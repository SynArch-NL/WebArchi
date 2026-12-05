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
- **What a file may unpack to, and how many objects a request may name** (issue #294, 2026-12-04). Beside the capacity budget, two bounds hold what one request may ask the app-api to take in:
  - **An archive unpacks to no more than a file may be.** The app-api passes its own limit on an uploaded file (`WEBARCHI_IMPORT_MAX_BYTES`, 32 MiB by default) to the readers as the limit on what an archive unpacks to: the model and the images of a model file, the entries of a template, and the model file inside a template, which may be an archive itself, each archive on its own. Until then the readers' default of 512 MiB held, which no caller set. An archive is refused from what its entries declare, before the entry that passes the limit is unpacked: `400` `InvalidFile`, with the problem `ArchiveTooLarge` for a model file and `TemplateTooLarge` for a template, and with the limit's sentence as the message, since the limit is WebArchi's own ([ADR-0007](0007-rdf-mapping-of-models.md)). A stored entry counts with the bytes it holds, whatever it declares: the reader of the archive copies them as they lie, so entries that declare nothing unpacked to any size. The limit bounds the bytes that an archive is unpacked into, not the work of reading it, which [#358](https://github.com/SynArch-NL/WebArchi/issues/358) takes up, each as it was before the limit: a compressed entry is inflated to the end of its stream, whatever it declares, and only the bytes beyond its declaration are dropped, so entries that declare nothing still cost their stream (measured by the review of pull request #356 with the real reader: 0.14 s for every entry that names one stream of 64 MiB, from an upload of some tens of kilobytes); and nothing bounds the number of entries that an archive's directory declares, which the format detection of an import and the readers walk one by one (0.35 s for a million declared entries and 1.47 s for four million, from a file of about a hundred bytes).
  - **Why that number.** The cost of reading a model file grows with its size and, within the limit of 256 levels ([ADR-0007](0007-rdf-mapping-of-models.md)), with its nesting. Measured with the real reader (`loadArchimateFile`) on files of nothing but empty elements, generated at a given depth and timed in one process on the development machine: 0.6 s per MiB of XML at depth 256 (19 s for 32 MiB, which is 32 kB as an archive) and 0.15 s per MiB at depth 3 (4.8 s for 32 MiB); the generated large model, 10.4 MB of XML, reads in 0.7 s. A plain file may be as large as the limit on the file, so with the same number an archive holds no more XML to read than the largest plain file does, however well it compresses; a larger number would add 0.6 s of reading for every MiB, from a few kilobytes of upload. A model within the capacity budget is a few megabytes of XML, and images hardly compress, so the limit is met only by an archive that is close to the limit on the file already: one whose model and images together pass it unpacked needs a higher `WEBARCHI_IMPORT_MAX_BYTES`. The reading and the unpacking run on the thread that serves every request; moving them off that thread, or giving them a budget of time, is not part of this decision ([#358](https://github.com/SynArch-NL/WebArchi/issues/358)).
  - **An array of a request takes at most 100,000 items** (`MAX_OPERATION_ITEMS`), where its size follows a selection or the model, and every array that the contract of a request describes has a `maxItems`, and every record a `maxProperties` ([ADR-0014](0014-operations-api.md)). The items of the lists inside the objects of the model that one operation carries count together against the same limit (issue #359). That is more than a model holds of anything within this budget at its default: at 200,000 triples at most 40,000 elements, of five triples each, 33,000 properties, 22,000 diagram objects, or about 67,000 items inside carried objects, of three triples at least. It holds up to a budget of about 500,000 triples for one kind of object, and about 300,000 for the items inside carried objects. An installation that raises `WEBARCHI_DATASET_TRIPLE_BUDGET` beyond that can hold a model with more; an edit of it whose inverse would carry more than an operation takes is refused with `413` `RequestTooLarge` before anything is written (issue #359). Editing fewer objects at once avoids that only where the inverse grows with the objects edited; an import into such a model, the undo of an import that made one, and the delete of one object that alone holds more are refused however they are made ([ADR-0014](0014-operations-api.md), "The limits of an operation"). The limit does not follow the budget: it is part of the contract that the clients are generated from.
- Before that, the editor's mutation budget (below 1 s) was not met by any option on HealthyData. Meeting it is a precondition for the editing iterations (from iteration 9) and depends on HealthyData work, which the user decides on.
