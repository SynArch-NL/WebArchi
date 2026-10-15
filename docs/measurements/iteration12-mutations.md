# Mutations, iteration 12

The acceptance of iteration 12 asks, as every iteration since 9, that a mutation meets the mutation budget: below 1 s (ADR-0010, development plan). This measures every kind of operation of ADR-0014 and its inverse, now with the connection operations of this iteration, with `pnpm measure:mutations` (`tests/integration/measure-mutations.mjs`, `docs/testing.md`), as iteration 11 measured them ([iteration11-mutations.md](iteration11-mutations.md)).

## Setup

- **The stack:** `webarchi-smoke`, made clean (`pnpm stack:test:down`, `pnpm stack:test:up`) before each run, with the app-api and web of `iteration12` (workset 10, `b8bcecc`), HealthyData `main` `a7c0f3a` as in iteration 11. Two runs on 2026-10-15, one after the other.
- **The machine:** the development machine of the earlier measurements. Docker ran the preview of WebArchi and the preview and smoke stacks of another project beside it.
- **The models:**
  - **Archisurance,** imported as a copy, never the demo model: 7,085 triples, imported in 4.4 s and 3.7 s.
  - **The largest generated model within the capacity budget** (`buildLargeModel`): 197,051 triples, with 3,300 elements and 132 views, imported in 100 s and 94 s (67 s in iteration 11), after Archisurance is deleted.
- **One run:** an operation, then its inverse from the answer, one at a time, so that the model ends as it began. Ten repetitions on Archisurance, five on the large model.
- **The connection operations** act on the largest view of each model:
  - a new relationship from its first element to its second, with its connection, as one compound (Drawing a connection, workset 5);
  - `setBendpoints` with one bendpoint;
  - `reconnect` of the target of a connection to an object of another element, with the propagation to the other views;
  - `invertRelationships` of the relationship of a connection;
  - `setArmSettings` of the model, and `setConnectionRouter` of the view.
- **The durations** are those of the HTTP request to the app-api. The HealthyData time and calls come from `Server-Timing`.

## Results

Medians and 95th percentiles of the operation, and medians of the inverse, of the first run / the second. "Calls" are the HealthyData calls of the operation. The operations of this iteration are in bold.

| Operation | Archisurance | p95 | Inverse | Calls | Large model | p95 | Inverse | Calls |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| rename | 0.24 s / 0.31 s | 1.28 s / 1.22 s | 0.23 s / 0.26 s | 5 | 0.42 s / 0.30 s | 0.56 s / 0.33 s | 0.40 s / 0.29 s | 5 |
| documentation | 0.31 s / 0.22 s | 0.87 s / 0.26 s | 0.38 s / 0.21 s | 5 | 0.38 s / 0.31 s | 0.39 s / 0.35 s | 0.40 s / 0.31 s | 5 |
| new property | 0.28 s / 0.26 s | 0.41 s / 0.32 s | 0.27 s / 0.24 s | 5 | 0.41 s / 0.37 s | 0.48 s / 0.38 s | 0.36 s / 0.34 s | 5 |
| new element | 0.28 s / 0.24 s | 0.33 s / 0.26 s | 0.29 s / 0.24 s | 6 | 0.36 s / 0.35 s | 0.38 s / 0.37 s | 0.34 s / 0.31 s | 6 |
| new relationship | 0.28 s / 0.31 s | 0.32 s / 0.36 s | 0.22 s / 0.26 s | 12 | 0.49 s / 0.51 s | 0.51 s / 0.59 s | 0.38 s / 0.41 s | 12 |
| move to another folder | 0.19 s / 0.23 s | 0.28 s / 0.29 s | 0.19 s / 0.23 s | 10 | 0.34 s / 0.35 s | 0.36 s / 0.36 s | 0.33 s / 0.37 s | 9 |
| duplicate of an element | 0.24 s / 0.28 s | 0.25 s / 0.35 s | 0.21 s / 0.25 s | 7 | 0.34 s / 0.40 s | 0.35 s / 0.44 s | 0.31 s / 0.37 s | 7 |
| compound of ten renames | 0.34 s / 0.43 s | 0.76 s / 0.79 s | 0.31 s / 0.40 s | 23 | 0.43 s / 0.50 s | 0.46 s / 0.53 s | 0.45 s / 0.49 s | 23 |
| delete of the element with the most relationships (17; 13) | 0.52 s / 0.70 s | 0.67 s / 1.53 s | 1.24 s / 1.53 s | 15 | 0.54 s / 0.64 s | 0.61 s / 0.67 s | 1.38 s / 1.67 s | 15 |
| addComponents of one object | 0.30 s / 0.37 s | 0.35 s / 0.40 s | 0.26 s / 0.32 s | 9 | 0.36 s / 0.51 s | 0.43 s / 0.56 s | 0.33 s / 0.44 s | 9 |
| setBounds of one object | 0.24 s / 0.23 s | 0.27 s / 0.27 s | 0.24 s / 0.23 s | 5 | 0.35 s / 0.38 s | 0.39 s / 0.41 s | 0.35 s / 0.39 s | 5 |
| reparentComponents of one object into another | 0.27 s / 0.20 s | 0.36 s / 0.24 s | 0.29 s / 0.21 s | 9 | 0.34 s / 0.53 s | 0.36 s / 0.60 s | 0.35 s / 0.57 s | 9 |
| reorderComponents of one object to the back | 0.27 s / 0.21 s | 0.36 s / 0.24 s | 0.24 s / 0.22 s | 6 | 0.31 s / 0.43 s | 0.36 s / 0.49 s | 0.35 s / 0.41 s | 6 |
| **a new relationship with its connection** (compound) | 0.39 s / 0.32 s | 0.45 s / 0.35 s | 0.29 s / 0.25 s | 21 | 0.52 s / 0.65 s | 0.59 s / 0.74 s | 0.41 s / 0.46 s | 20 |
| **setBendpoints** of one connection | 0.30 s / 0.29 s | 0.37 s / 0.39 s | 0.28 s / 0.25 s | 5 | 0.34 s / 0.37 s | 0.39 s / 0.40 s | 0.36 s / 0.38 s | 5 |
| **reconnect** of a connection to an object of another element | 0.54 s / 0.46 s | 0.63 s / 0.52 s | 0.36 s / 0.33 s | 47 | 0.56 s / 0.51 s | 0.61 s / 0.59 s | 0.44 s / 0.46 s | 41 |
| **invertRelationships** of one relationship with its connection | 0.42 s / 0.35 s | 0.49 s / 0.47 s | 0.36 s / 0.31 s | 29 | 0.46 s / 0.45 s | 0.51 s / 0.48 s | 0.41 s / 0.39 s | 29 |
| **setArmSettings** of the model | 0.30 s / 0.26 s | 0.37 s / 0.28 s | 0.29 s / 0.25 s | 4 | 0.48 s / 0.37 s | 0.62 s / 0.39 s | 0.43 s / 0.36 s | 4 |
| **setConnectionRouter** of the view | 0.25 s / 0.23 s | 0.32 s / 0.26 s | 0.24 s / 0.22 s | 5 | 0.40 s / 0.28 s | 0.45 s / 0.31 s | 0.36 s / 0.29 s | 5 |
| delete from the view of its first object, with its connections and nested objects | 0.35 s / 0.35 s | 0.38 s / 0.43 s | 0.51 s / 0.55 s | 10 | 0.41 s / 0.32 s | 0.50 s / 0.36 s | 0.47 s / 0.38 s | 6 |
| duplicate of the largest view (37 objects and 28 connections; 42 and 42) | 1.61 s / 1.95 s | 1.81 s / 2.20 s | 0.56 s / 0.64 s | 11 | 2.64 s / 2.26 s | 2.77 s / 2.67 s | 0.77 s / 0.66 s | 9 |
| delete of the model | 1.8 s / 1.6 s | | | | 50.8 s / 49.8 s | | | |

**Within the budget:**

- every operation of this iteration, in both runs: 0.23 to 0.65 s at the median, at most 0.74 s at the 95th percentile (the new relationship with its connection on the large model);
  - `reconnect` is the slowest of them at 0.46 to 0.56 s. With 41 to 47 HealthyData calls it reads the connections of the relationship in every view and moves them, and its inverse puts every end back;
  - `invertRelationships` takes 0.35 to 0.46 s with 29 calls;
  - `setBendpoints`, `setArmSettings`, and `setConnectionRouter` change one resource each, at 0.23 to 0.48 s;
- every operation on one object of iteration 11, and the compound of ten renames, at their median.

**Above the budget:**

- **one rename of ten in each run on Archisurance,** at 1.28 s and 1.22 s. The rename is the first operation measured after the import, and its median is 0.24 s and 0.31 s.
- **one delete of the element with 17 relationships on Archisurance** in the second run, at 1.53 s. Its median is 0.52 s and 0.70 s.
- **the restore of that delete** (its inverse): 1.24 s and 1.53 s on Archisurance (0.89 s in iteration 11), and 1.38 s and 1.67 s on the large model (1.11 s). It was accepted above the budget on 2026-10-12, with the duplicate of a view, as a write of many resources in one operation.
  - The restore reads one thing more since workset 3: the stored connections that end at the targets of the restored connections, which decide their places at the target. That read runs in parallel with the other reads of the restore.
  - The difference with iteration 11 comes from the machine, not from that read. Measured alone, with iteration 11 and iteration 12 in turn on the same machine, the two restore equally fast, and the read takes about 18 ms ([iteration12-restore.md](iteration12-restore.md)).
- **the duplicate of a view of about 40 objects and 40 connections:** 1.61 s to 2.64 s (1.16 s and 1.25 s in iteration 11). Its undo, a delete of the copy, takes 0.56 s to 0.77 s.

**Between the runs** a median differs by up to 50% on the same build, in both directions. For example, `reparentComponents` on the large model took 0.34 s and 0.53 s, and the rename on the large model 0.42 s and 0.30 s. The comparison with iteration 11 is therefore rough. The operations on Archisurance are about as fast as in iteration 11. On the large model they are about 0.1 s slower, and so are its import and delete, which no change of this iteration touches.

The raw results are in `test-results/measurements/mutations.json` of the run, not in Git.
