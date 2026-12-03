# Mutations, iteration 9

The acceptance of iteration 9 asks that a mutation meets the mutation budget: below 1 s (ADR-0010, development plan). This measures every kind of operation of ADR-0014 and its inverse, with `pnpm measure:mutations` (`tests/integration/measure-mutations.mjs`, `docs/testing.md`).

## Setup

- **The stack:** `webarchi-smoke`, rebuilt from clean, with HealthyData `main` `a323979` and the app-api of `iteration09` (workset 16).
- **The machine:** the development machine of the earlier measurements.
- **The models:**
  - **Archisurance,** imported as a copy, never the demo model: 7,085 triples. The demo model stays in the dataset next to it.
  - **The largest generated model within the capacity budget** (`buildLargeModel`, as the read measurements build it): 197,051 triples, with 3,300 elements, 6,600 relationships, and 132 views. It is imported after Archisurance is deleted.
- **One run:** an operation, then its inverse from the answer, one at a time, so that the model ends as it began. Ten runs on Archisurance, five on the large model.
- **The durations** are those of the HTTP request to the app-api. The HealthyData time and calls come from `Server-Timing`.

## Results

Medians, with the 95th percentile of the operation. "Inverse" is the median of the undo; "HealthyData" is the median of the time in which a HealthyData call was open.

| Operation | Archisurance | p95 | Inverse | HealthyData | Calls | Large model | p95 | Inverse | HealthyData | Calls |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| rename | 0.24 s | 0.83 s | 0.24 s | 0.23 s | 5 | 0.41 s | 0.47 s | 0.38 s | 0.40 s | 5 |
| documentation | 0.21 s | 0.22 s | 0.21 s | 0.20 s | 5 | 0.36 s | 0.42 s | 0.37 s | 0.35 s | 5 |
| new property | 0.25 s | 0.34 s | 0.26 s | 0.24 s | 5 | 0.50 s | 0.60 s | 0.52 s | 0.49 s | 5 |
| new element | 0.24 s | 0.31 s | 0.23 s | 0.23 s | 6 | 0.48 s | 0.56 s | 0.45 s | 0.47 s | 6 |
| new relationship | 0.29 s | 0.34 s | 0.23 s | 0.28 s | 12 | 0.68 s | 0.75 s | 0.45 s | 0.66 s | 12 |
| move to another folder | 0.23 s | 0.30 s | 0.23 s | 0.22 s | 10 | 0.44 s | 0.47 s | 0.44 s | 0.43 s | 9 |
| duplicate of an element | 0.28 s | 0.34 s | 0.24 s | 0.27 s | 7 | 0.52 s | 0.58 s | 0.50 s | 0.50 s | 7 |
| compound of ten renames | 0.38 s | 0.61 s | 0.34 s | 0.35 s | 23 | 0.70 s | 0.77 s | 0.68 s | 0.68 s | 23 |
| delete of the element with the most relationships (17; 13) | 0.61 s | 0.75 s | 1.38 s | 0.59 s | 15 | 1.06 s | 1.47 s | 2.02 s | 1.04 s | 15 |
| duplicate of the largest view (37 objects and 28 connections; 42 and 42) | 2.15 s | 2.65 s | 0.80 s | 2.13 s | 11 | 2.44 s | 2.96 s | 0.80 s | 2.42 s | 9 |
| delete of the model | 2.59 s | | | | | 57.7 s | | | | |

The p95 of 0.83 s for a rename on Archisurance is the first run, right after the import.

**Within the budget:**

- every operation on one object: 0.21 to 0.29 s on Archisurance, 0.36 to 0.68 s on the large model;
- a compound of ten renames: 0.38 s and 0.70 s;
- a delete of an element with 17 relationships on Archisurance: 0.61 s.

**Above the budget:**

- the duplicate of a view: 2.15 and 2.44 s;
- the restore after the delete of an element with many relationships: 1.38 and 2.02 s;
- that delete on the large model: 1.06 s;
- the delete of a model: 2.6 s, and 57.7 s for the large model, within the write timeout of 120 s.

**Where the time goes.** Almost all of it is in HealthyData: the app-api's own work is under 30 ms for every operation. For the duplicate of the view of Archisurance, the HealthyData reads were timed separately, straight against HealthyData:

- the view and its five levels of contents, the model, the check of the new ID, and the places in the folder: about 0.4 s together;
- the dry run and the commit: the remaining 1.6 s.

The copy adds about 700 triples. Every write is validated twice: once in the dry run, which gives the state hash, and once in the commit, which needs that hash (ADR-0014). A write that adds many triples, such as a duplicate or a restore, therefore pays for its validation twice. The app-api cannot avoid this through HealthyData's current API.

**A compound read every subject again before workset 16.** Each operation of a compound read the subjects that the operations before it had changed, such as the model: ten renames took 87 HealthyData calls, 0.70 s on Archisurance and 1.02 s on the large model. The overlay of a compound now reads a stored subject once: 23 calls, 0.38 s and 0.70 s.

**The import of the large model** took 106 to 116 s in three runs, close to the app-api's write timeout of 120 s. One earlier attempt failed after 122 s with 503 `StorageUnavailable`; nothing of it was stored. The measurement script falls back to a model of half the size when the import fails. This confirms the import near the timeout as follow-up work ([#94](https://github.com/SynArch-NL/WebArchi/issues/94)).

## Correction (iteration 10): the first edit of a model

The GUI flows of iteration 10 (workset 6) found that the first edit of a model that has no last change yet, just imported or installed, took about 6 s; every later edit took about 0.6 s.

- **The cause:** such a write replaced the model's class triple as its lock (ADR-0014, review fixes of iteration 9). Every resource of a model refers to it with `sh:class mdl:Model` (`shape:ModelResource-model`), so a new class triple made HealthyData validate the whole model again: about 3 s for Archisurance at the dry run, and again at the commit. Dry runs before that first commit took about 3 s each.
- **The measurement above** ran each operation after a first edit of the same model, so its medians did not show it; the first run of the first operation did.
- **The fix:** the write replaces the model's Archi ID triple, unchanged, which no other shape depends on. Only a model without an Archi ID still replaces its class.
- **Measured after the fix,** on the smoke stack with HealthyData `main` `119a9b2`, five imports of Archisurance: the first rename took 0.55 to 0.62 s once the stack had warmed up, the same as the renames after it; before the fix, 5.97 to 6.24 s.

## Opening a view of 500 objects again

The check of a read against the model's last change (workset 15) adds two HealthyData calls to every read. `pnpm measure:view` ([iteration08-view-open.md](iteration08-view-open.md)), three measurements one after another on the same stack:

| Measurement | Opening | Read | Scene | Drawing | Runs (opening) |
| --- | ---: | ---: | ---: | ---: | --- |
| 1 | 1.76 s | 0.99 s | 0.15 s | 0.09 s | |
| 2 | 2.07 s | 1.19 s | 0.21 s | 0.12 s | 1.95, 1.92, 2.55, 2.07, 2.46 s |
| 3 | 1.45 s | 0.89 s | 0.11 s | 0.09 s | 1.40, 1.56, 1.35, 1.95, 1.45 s |

Iteration 8 measured 1.23, 1.97, and 1.25 s on this setup. The two calls of the check take about 10 ms each; the spread between sessions is larger than they are. Measurement 2 is above the budget of 2 s.

## Decision

The user accepted the budget as it stands on 2026-10-12: operations on one object meet it, and the writes that add many triples stay above it for now (the [ADR index](../adr/README.md#other-decisions), "The mutation budget").

## What was asked

- **The budget for writes that add many triples.** A duplicate of a view, a restore of a large delete, and a delete on a large model are above 1 s. Most of their time is HealthyData's validation, done twice per write. Two ways forward, both in HealthyData and so needing approval:
  - a commit that validates once, for example by computing the state hash without the dry run's validation;
  - faster incremental validation of large inserts.

  Without one of them, these operations stay above the budget. The operations on one object meet it.
- **The import of a model near the capacity budget** runs close to the write timeout of 120 s.
