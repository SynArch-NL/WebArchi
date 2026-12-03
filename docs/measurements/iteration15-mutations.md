# Mutations, iteration 15

The acceptance of iteration 15 asks, as every iteration since 9, that a mutation meets the mutation budget: below 1 s (ADR-0010, development plan). This measures the operations of ADR-0014 and their inverses with the new operations of the iteration (`createProfile`, `setProfile`, `deleteProfile`, `changePropertyKeys` with its inverse `setPropertyLists`, and `addImage` with its inverse `deleteImage`), with `pnpm measure:mutations` (`tests/integration/measure-mutations.mjs`, `docs/testing.md`), as iteration 14 measured them ([iteration14-mutations.md](iteration14-mutations.md)).

## Setup

- **The stack:** `webarchi-smoke`, made clean (`pnpm stack:test:down`, `pnpm stack:test:up`) before the run, with the app-api and web of `iteration15` (workset 8), HealthyData `main` `a7c0f3a` as in iteration 14. Run on 2026-10-16.
- **The machine:** the development machine of the earlier measurements. Docker ran the preview of WebArchi and the preview, smoke, and measurement stacks of another project beside it, which measured at the same time: every operation took longer than in iteration 14, by about a third on Archisurance and a half on the large model (below).
- **The models:**
  - **Archisurance,** imported as a copy, never the demo model: 7,085 triples, imported in 3.3 s.
  - **The largest generated model within the capacity budget** (`buildLargeModel`): 197,051 triples, with 3,300 elements and 132 views, imported in 106 s, after Archisurance is deleted.
- **One run:** an operation, then its inverse from the answer, one at a time, so that the model ends as it began. Ten repetitions on Archisurance, five on the large model; three for the busiest key, and five for the largest image on both models.
- **The operations of this iteration:**
  - `createProfile` of a specialization of the most common element type, and its inverse `deleteProfile`;
  - `setProfile` that renames a specialization, and its inverse;
  - `deleteProfile` of a specialization that the elements of the most common type have (17 in Archisurance, 20 in the large model), and its inverse `createProfile`, which gives it back to them;
  - `changePropertyKeys` that renames a key of 40 properties of 40 elements, and its inverse `setPropertyLists`; in the large model also the key with the most properties (`Key 0` of 1,688 elements);
  - `addImage` of a PNG of 26 KB (Archi's `img2.png`), of an SVG of 2 KB, and of an image of 2 MiB, the largest that a model stores, each with its inverse `deleteImage`.
- **The durations** are those of the HTTP request to the app-api. The HealthyData calls come from `Server-Timing`.

## Results

Medians and 95th percentiles of the operation, and medians of the inverse. "Calls" are the HealthyData calls of the operation. The operations of this iteration are in bold; the others are those of iteration 14, for comparison with its run.

| Operation | Archisurance | p95 | Inverse | Calls | Large model | p95 | Inverse | Calls |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| rename | 0.25 s | 1.76 s | 0.22 s | 5 | 0.37 s | 0.38 s | 0.36 s | 5 |
| new property | 0.25 s | 0.40 s | 0.26 s | 5 | 0.44 s | 0.45 s | 0.41 s | 5 |
| new element | 0.28 s | 0.31 s | 0.25 s | 6 | 0.43 s | 0.47 s | 0.43 s | 6 |
| compound of ten renames | 0.81 s | 1.98 s | 0.74 s | 23 | 0.52 s | 0.55 s | 0.53 s | 23 |
| setFormat of one object | 0.30 s | 0.32 s | 0.28 s | 6 | 0.41 s | 0.45 s | 0.37 s | 6 |
| generateView (17; 13 relationships) | 1.61 s | 2.03 s | 0.60 s | 19 | 1.23 s | 1.43 s | 0.56 s | 19 |
| duplicate of a view (37 objects, 28 connections; 42, 42) | 2.00 s | 2.02 s | 0.68 s | 11 | 2.40 s | 2.84 s | 0.73 s | 9 |
| paste of one object into its view | 0.44 s | 0.56 s | 0.31 s | 21 | 0.66 s | 0.68 s | 0.45 s | 19 |
| **createProfile** | 0.26 s | 0.29 s | 0.25 s | 5 | 0.45 s | 0.56 s | 0.44 s | 5 |
| **setProfile (a rename)** | 0.23 s | 0.25 s | 0.23 s | 6 | 0.34 s | 0.37 s | 0.39 s | 6 |
| **deleteProfile of a specialization of 17; 20 elements** | 0.38 s | 0.41 s | 0.44 s | 7 | 0.63 s | 0.90 s | 0.76 s | 7 |
| **changePropertyKeys of a key of 40 properties** | 0.52 s | 0.58 s | 0.50 s | 6 | 0.66 s | 0.69 s | 0.67 s | 6 |
| **changePropertyKeys of the key of 1,688 properties** | — | — | — | — | 14.40 s | 15.40 s | 14.98 s | 23 |
| **addImage of a PNG of 26 KB** | 0.29 s | 0.35 s | 0.28 s | 5 | 0.45 s | 0.46 s | 0.45 s | 5 |
| **addImage of an SVG of 2 KB** | 0.27 s | 0.31 s | 0.25 s | 6 | 0.42 s | 0.50 s | 0.39 s | 6 |
| **addImage of an image of 2 MiB** | 1.93 s | 2.52 s | 1.33 s | 5 | 2.11 s | 2.13 s | 1.36 s | 5 |

The full run measured every operation of iteration 14 as well; `test-results/measurements/mutations.json` holds them all.

## The key with the most properties, after workset 9

The run above found the change of the large model's busiest key at 14.4 s, of which HealthyData took 9.3 s: the app-api took 5 s of its own. It read the owners of the properties in a few searches, but then filtered all their owned resources for every owner, which grows with the square of the owners (1,688). Workset 9 groups the owned resources by their owner first (`ownedByContainer`, also in the create and delete of a specialization). `node tests/integration/measure-key-rename.mjs` measures that operation alone, on the same model and a clean smoke stack:

| Run | Operation | HealthyData | Inverse | HealthyData |
| ---: | ---: | ---: | ---: | ---: |
| 1 | 12.29 s | 10.25 s | 9.53 s | 9.10 s |
| 2 | 10.08 s | 9.66 s | 9.94 s | 9.59 s |
| 3 | 11.05 s | 10.63 s | 11.48 s | 11.09 s |

The app-api's share is now 0.4 s to 2 s; the rest is HealthyData's dry run and commit of 3,376 changed triples (the key of each property, deleted and inserted), which it validates twice.

## Findings

- **The operations on one specialization, one key of tens of properties, and one image of up to tens of kilobytes meet the budget** on both models: 0.23 s to 0.66 s, their inverses alike.
- **The delete of a specialization that 17 or 20 elements have** takes 0.38 s and 0.63 s: it writes every element without the specialization, and its inverse gives it back to each, in 7 calls.
- **An image of 2 MiB takes 1.9 s to 2.1 s** to add and 1.3 s to delete, nearly all of it in HealthyData, which writes and validates the value (4 MiB of hexadecimal). An image of 26 KB takes 0.29 s to 0.45 s. The default of the refinement is to accept a large image over the budget, as the duplicate of a view is; the user's decision is [#84](https://github.com/SynArch-NL/WebArchi/issues/84).
- **A change of a key across 1,688 properties takes 10 s to 12 s** after the fix of workset 9, nearly all of it HealthyData's validation of the change, as the restore of a large delete is. Archi's manager changes such a key in memory at once. It is the largest edit that one operation makes in WebArchi so far: within the write timeout of the app-api (120 s), but far over the budget. A faster validation of large changes would need a change in HealthyData; whether this edit stays over the budget is [#84](https://github.com/SynArch-NL/WebArchi/issues/84).
- **The other operations** took longer than in iteration 14 because the machine measured another project at the same time: the duplicate of a view 2.00 s and 2.40 s (1.36 s and 1.84 s in iteration 14), a paste of a view as copies 2.75 s and 4.01 s (2.15 s and 2.79 s). Their calls are those of iteration 14.
