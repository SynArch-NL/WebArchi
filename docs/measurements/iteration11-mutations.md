# Mutations, iteration 11

The acceptance of iteration 11 asks that a mutation meets the mutation budget: below 1 s (ADR-0010, development plan). This measures every kind of operation of ADR-0014 and its inverse, now with the view operations of this iteration, with `pnpm measure:mutations` (`tests/integration/measure-mutations.mjs`, `docs/testing.md`), as iteration 9 measured them ([iteration09-mutations.md](iteration09-mutations.md)).

## Setup

- **The stack:** `webarchi-smoke`, rebuilt with the app-api and web of `iteration11` (workset 11, `8d74422`), HealthyData `main` `a7c0f3a` with pages of up to 1000 items, incremental validation, and a worker heap of 2048 MB. Run on 2026-10-14.
- **The machine:** the development machine of the earlier measurements.
- **The models:**
  - **Archisurance,** imported as a copy, never the demo model: 7,085 triples, imported in 3.2 s. The models of the smoke tests stay in the dataset next to it.
  - **The largest generated model within the capacity budget** (`buildLargeModel`): 197,051 triples, with 3,300 elements, 6,600 relationships, and 132 views, imported in 67 s (109 s in iteration 9), after Archisurance is deleted.
- **One run:** an operation, then its inverse from the answer, one at a time, so that the model ends as it began. Ten runs on Archisurance, five on the large model.
- **The view operations** act on the largest view of each model: an object added for the first element, moved and resized, moved into the first object that can hold it, sent to the back, and the first child of the view deleted from it with what is attached to it.
- **The durations** are those of the HTTP request to the app-api. The HealthyData time and calls come from `Server-Timing`.

## Results

Medians, with the 95th percentile of the operation. "Inverse" is the median of the undo; "HealthyData" is the median of the time in which a HealthyData call was open.

| Operation | Archisurance | p95 | Inverse | HealthyData | Calls | Large model | p95 | Inverse | HealthyData | Calls |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| rename | 0.23 s | 0.27 s | 0.22 s | 0.22 s | 5 | 0.24 s | 0.35 s | 0.24 s | 0.24 s | 5 |
| documentation | 0.27 s | 0.31 s | 0.28 s | 0.26 s | 5 | 0.26 s | 0.28 s | 0.25 s | 0.25 s | 5 |
| new property | 0.28 s | 0.33 s | 0.26 s | 0.27 s | 5 | 0.24 s | 0.28 s | 0.25 s | 0.24 s | 5 |
| new element | 0.24 s | 0.30 s | 0.23 s | 0.23 s | 6 | 0.26 s | 0.27 s | 0.26 s | 0.25 s | 6 |
| new relationship | 0.34 s | 0.52 s | 0.30 s | 0.33 s | 12 | 0.33 s | 0.38 s | 0.23 s | 0.32 s | 12 |
| move to another folder | 0.31 s | 0.36 s | 0.31 s | 0.31 s | 10 | 0.24 s | 0.29 s | 0.24 s | 0.23 s | 9 |
| duplicate of an element | 0.44 s | 0.63 s | 0.39 s | 0.43 s | 7 | 0.24 s | 0.26 s | 0.25 s | 0.24 s | 7 |
| compound of ten renames | 0.57 s | 0.86 s | 0.57 s | 0.55 s | 23 | 0.35 s | 0.36 s | 0.35 s | 0.34 s | 23 |
| delete of the element with the most relationships (17; 13) | 0.40 s | 0.62 s | 0.89 s | 0.39 s | 15 | 0.54 s | 0.57 s | 1.11 s | 0.54 s | 15 |
| **addComponents** of one object | 0.34 s | 0.37 s | 0.30 s | 0.34 s | 9 | 0.26 s | 0.27 s | 0.24 s | 0.26 s | 9 |
| **setBounds** of one object | 0.29 s | 0.36 s | 0.29 s | 0.28 s | 5 | 0.23 s | 0.26 s | 0.23 s | 0.23 s | 5 |
| **reparentComponents** of one object into another | 0.27 s | 0.32 s | 0.29 s | 0.27 s | 9 | 0.23 s | 0.25 s | 0.25 s | 0.22 s | 9 |
| **reorderComponents** of one object to the back | 0.30 s | 0.37 s | 0.28 s | 0.29 s | 6 | 0.23 s | 0.25 s | 0.23 s | 0.23 s | 6 |
| **delete from the view** of its first object, with its connections and nested objects | 0.38 s | 0.50 s | 0.53 s | 0.37 s | 10 | 0.24 s | 0.25 s | 0.25 s | 0.23 s | 6 |
| duplicate of the largest view (37 objects and 28 connections; 42 and 42) | 1.16 s | 1.51 s | 0.39 s | 1.15 s | 11 | 1.25 s | 1.39 s | 0.43 s | 1.24 s | 9 |
| delete of the model | 2.3 s | | | | | 35.1 s | | | | |

**Within the budget:**

- every operation on one object, the five view operations among them: 0.23 to 0.44 s on Archisurance, 0.23 to 0.54 s on the large model; the view operations are no slower than the object operations, since a component is a resource of its own and a change of one does not touch its view (ADR-0014, the refinement of iteration 11);
- a compound of ten renames: 0.57 s and 0.35 s;
- a delete of an element with 17 relationships on Archisurance: 0.40 s; Delete from View of an object with its connections and nested objects: 0.38 s.

**Over the budget, as in iteration 9:**

- the restore of a deleted element with its relationships and components on the large model: 1.11 s (the inverse of the delete; 2.02 s in iteration 9);
- the duplicate of a view of about 40 objects and 40 connections: 1.16 s and 1.25 s (2.15 s and 2.44 s in iteration 9); its undo, a delete of the copy, 0.39 s.

Both are the writes of many resources in one operation; the budget and its exceptions are those of the development agreements §9 and of the [ADR index](../adr/README.md#other-decisions) ("The mutation budget").

**Compared with iteration 9:** the operations on the large model are faster across the board (0.23 to 0.54 s against 0.36 to 1.06 s), and the import of the large model took 67 s against 109 s: HealthyData `main` moved from `a323979` to `a7c0f3a` in between, with pages of up to 1000 items and the incremental validation of every write. The operations on Archisurance are about as fast as before, with the dataset of the smoke tests beside it.

The raw results are in `test-results/measurements/mutations.json` of the run, not in Git.
