# Mutations, iteration 13

The acceptance of iteration 13 asks, as every iteration since 9, that a mutation meets the mutation budget: below 1 s (ADR-0010, development plan). This measures every kind of operation of ADR-0014 and its inverse, now with the format operations of this iteration, with `pnpm measure:mutations` (`tests/integration/measure-mutations.mjs`, `docs/testing.md`), as iteration 12 measured them ([iteration12-mutations.md](iteration12-mutations.md)).

## Setup

- **The stack:** `webarchi-smoke`, made clean (`pnpm stack:test:down`, `pnpm stack:test:up`) before the run, with the app-api and web of `iteration13` (workset 3), HealthyData `main` `a7c0f3a` as in iteration 12. One run on 2026-10-15.
- **The machine:** the development machine of the earlier measurements. Docker ran the preview of WebArchi and the preview and smoke stacks of another project beside it.
- **The models:**
  - **Archisurance,** imported as a copy, never the demo model: 7,085 triples, imported in 3.2 s.
  - **The largest generated model within the capacity budget** (`buildLargeModel`): 197,051 triples, with 3,300 elements and 132 views, imported in 84 s (94 s to 100 s in iteration 12), after Archisurance is deleted.
- **One run:** an operation, then its inverse from the answer, one at a time, so that the model ends as it began. Ten repetitions on Archisurance, five on the large model.
- **The format operations** act on an object added to the largest view of each model, and on the model:
  - `setFormat` of one object: its fill colour, gradient, font, and line width;
  - a compound of `setFormat` of the first ten objects of elements at the top of the view, as a selection of several objects formats them; the largest view of Archisurance has no two at its top, so only the large model measures it;
  - `setLabelExpression` of one object;
  - `setAppearanceDefaults` of the model.
- **The durations** are those of the HTTP request to the app-api. The HealthyData calls come from `Server-Timing`.

## Results

Medians and 95th percentiles of the operation, and medians of the inverse. "Calls" are the HealthyData calls of the operation. The operations of this iteration are in bold.

| Operation | Archisurance | p95 | Inverse | Calls | Large model | p95 | Inverse | Calls |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| rename | 0.20 s | 1.41 s | 0.20 s | 5 | 0.35 s | 0.37 s | 0.32 s | 5 |
| documentation | 0.20 s | 0.22 s | 0.20 s | 5 | 0.32 s | 0.37 s | 0.30 s | 5 |
| new property | 0.24 s | 0.39 s | 0.23 s | 5 | 0.37 s | 0.39 s | 0.35 s | 5 |
| new element | 0.22 s | 0.25 s | 0.23 s | 6 | 0.39 s | 0.41 s | 0.35 s | 6 |
| new relationship | 0.27 s | 0.31 s | 0.21 s | 12 | 0.51 s | 0.52 s | 0.32 s | 12 |
| move to another folder | 0.23 s | 0.25 s | 0.22 s | 10 | 0.35 s | 0.37 s | 0.32 s | 9 |
| duplicate of an element | 0.26 s | 0.29 s | 0.23 s | 7 | 0.37 s | 0.44 s | 0.34 s | 7 |
| compound of ten renames | 0.34 s | 0.83 s | 0.31 s | 23 | 0.45 s | 0.48 s | 0.45 s | 23 |
| delete of the element with the most relationships (17; 13) | 0.50 s | 0.53 s | 1.21 s | 15 | 0.69 s | 0.73 s | 1.55 s | 15 |
| addComponents of one object | 0.27 s | 0.31 s | 0.20 s | 9 | 0.37 s | 0.39 s | 0.35 s | 9 |
| setBounds of one object | 0.21 s | 0.26 s | 0.20 s | 5 | 0.31 s | 0.31 s | 0.31 s | 5 |
| reparentComponents of one object into another | 0.24 s | 0.26 s | 0.24 s | 9 | 0.33 s | 0.38 s | 0.35 s | 9 |
| reorderComponents of one object to the back | 0.21 s | 0.24 s | 0.21 s | 6 | 0.35 s | 0.36 s | 0.32 s | 6 |
| a new relationship with its connection (compound) | 0.33 s | 0.36 s | 0.25 s | 21 | 0.45 s | 0.51 s | 0.37 s | 20 |
| setBendpoints of one connection | 0.23 s | 0.28 s | 0.21 s | 5 | 0.36 s | 0.38 s | 0.34 s | 5 |
| reconnect to an object of another element | 0.36 s | 0.39 s | 0.26 s | 43 | 0.46 s | 0.49 s | 0.40 s | 37 |
| invertRelationships of one relationship | 0.30 s | 0.39 s | 0.26 s | 29 | 0.41 s | 0.44 s | 0.38 s | 29 |
| setArmSettings of the model | 0.22 s | 0.25 s | 0.23 s | 4 | 0.32 s | 0.42 s | 0.31 s | 4 |
| setConnectionRouter of the view | 0.19 s | 0.23 s | 0.20 s | 5 | 0.28 s | 0.32 s | 0.30 s | 5 |
| **setFormat of one object** | 0.25 s | 0.28 s | 0.23 s | 6 | 0.39 s | 0.40 s | 0.33 s | 6 |
| **compound of setFormat of ten objects** | — | — | — | — | 0.48 s | 0.58 s | 0.47 s | 33 |
| **setLabelExpression of one object** | 0.23 s | 0.28 s | 0.21 s | 6 | 0.36 s | 0.37 s | 0.34 s | 6 |
| **setAppearanceDefaults of the model** | 0.24 s | 0.28 s | 0.24 s | 4 | 0.39 s | 0.41 s | 0.36 s | 4 |
| delete from the view of its first object | 0.26 s | 0.33 s | 0.39 s | 10 | 0.32 s | 0.37 s | 0.34 s | 6 |
| duplicate of a view (37 objects, 28 connections; 42, 42) | 1.48 s | 1.68 s | 0.50 s | 11 | 1.93 s | 2.00 s | 0.60 s | 9 |

## Findings

- **The format operations meet the budget** on both models: 0.23 s to 0.25 s on Archisurance and 0.36 s to 0.48 s on the large model, the compound of ten objects included. A `setFormat` reads the class of the component's concept besides the component, one call more than a rename; the compound adds three calls per object, as the compound of ten renames does.
- **Over the budget stay the restore of a large delete and the duplicate of a view,** as in iterations 9 to 12, accepted by the user on 2026-10-12. The p95 of a rename on Archisurance (1.41 s) is the first of the run, before the caches are warm, as in iteration 12.
- **The other operations** take what they took in iteration 12, within the variation between runs.

## The acceptance, workset 11

One run on 2026-10-15 at the end of the iteration (`pnpm measure:mutations`), with the app-api and web of workset 11 and HealthyData `main` `a7c0f3a`, on the smoke stack as the GUI flows and the pixel comparison of that day had left it (not made clean first). Since workset 3, the app-api refuses an object of `addComponents` or `restore` without a class of the metamodel (workset 9), which walks the objects of those operations once more.

| Operation | Archisurance | p95 | Inverse | Large model | p95 | Inverse |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| rename | 0.18 s | 0.24 s | 0.17 s | 0.26 s | 0.33 s | 0.25 s |
| delete of the element with the most relationships (17; 13) | 0.66 s | 0.70 s | 0.91 s | 0.78 s | 0.82 s | 1.29 s |
| addComponents of one object | 0.20 s | 0.27 s | 0.18 s | 0.27 s | 0.29 s | 0.24 s |
| delete from the view of its first object | 0.23 s | 0.25 s | 0.31 s | 0.25 s | 0.29 s | 0.28 s |
| **setFormat of one object** | 0.20 s | 0.22 s | 0.19 s | 0.27 s | 0.29 s | 0.27 s |
| **compound of setFormat of ten objects** | — | — | — | 0.40 s | 0.49 s | 0.36 s |
| **setLabelExpression of one object** | 0.19 s | 0.22 s | 0.17 s | 0.27 s | 0.32 s | 0.27 s |
| **setAppearanceDefaults of the model** | 0.19 s | 0.21 s | 0.18 s | 0.29 s | 0.33 s | 0.27 s |
| duplicate of a view (37 objects, 28 connections; 42, 42) | 1.16 s | 1.26 s | 0.67 s | 1.64 s | 1.73 s | 0.84 s |

- **Every operation of the iteration meets the budget** on both models, a little faster than in workset 3 (the machine had less to do beside it). The check of the classes leaves `addComponents` and the restores within the variation between runs.
- **Over the budget stay the duplicate of a view and the restore of the large delete,** as before, accepted by the user on 2026-10-12.
