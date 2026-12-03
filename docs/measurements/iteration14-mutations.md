# Mutations, iteration 14

The acceptance of iteration 14 asks, as every iteration since 9, that a mutation meets the mutation budget: below 1 s (ADR-0010, development plan). This measures every kind of operation of ADR-0014 and its inverse, now with the snapshot read and the `paste` operation of workset 3, with `pnpm measure:mutations` (`tests/integration/measure-mutations.mjs`, `docs/testing.md`), as iteration 13 measured them ([iteration13-mutations.md](iteration13-mutations.md)).

## Setup

- **The stack:** `webarchi-smoke`, made clean (`pnpm stack:test:down`, `pnpm stack:test:up`) before the run, with the app-api and web of `iteration14` (workset 3), HealthyData `main` `a7c0f3a` as in iteration 13. Runs on 2026-10-15 and 2026-10-16.
- **The machine:** the development machine of the earlier measurements. Docker ran the preview of WebArchi and the preview and smoke stacks of another project beside it.
- **The models:**
  - **Archisurance,** imported as a copy, never the demo model: 7,085 triples, imported in 3.3 s.
  - **The largest generated model within the capacity budget** (`buildLargeModel`): 197,051 triples, with 3,300 elements and 132 views, imported in 68 s, after Archisurance is deleted.
- **One run:** an operation, then its inverse from the answer, one at a time, so that the model ends as it began. Ten repetitions on Archisurance, five on the large model.
- **The copy and paste measurements** act on the largest view of each model (Archisurance's Layered View: 37 objects and 28 connections; 42 and 42 on the large model):
  - the snapshot read of its top-level objects (`POST …/views/{viewId}/snapshot`);
  - `paste` of one object of an element without children into its view, the common case;
  - `paste` of the whole view into itself, so that the concepts are copied;
  - `paste` of the whole view into an empty view, so that the components refer to the concepts.
- **The durations** are those of the HTTP request to the app-api. The HealthyData calls come from `Server-Timing`.

## Results

The last run, on 2026-10-16, with the change to the overlay of workset 3 (below). Medians and 95th percentiles of the operation, and medians of the inverse. "Calls" are the HealthyData calls of the operation. The operations of this iteration are in bold.

| Operation | Archisurance | p95 | Inverse | Calls | Large model | p95 | Inverse | Calls |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| rename | 0.30 s | 1.25 s | 0.30 s | 5 | 0.29 s | 0.35 s | 0.29 s | 5 |
| documentation | 0.25 s | 0.27 s | 0.24 s | 5 | 0.29 s | 0.32 s | 0.29 s | 5 |
| new property | 0.24 s | 0.35 s | 0.22 s | 5 | 0.33 s | 0.35 s | 0.32 s | 5 |
| new element | 0.20 s | 0.27 s | 0.20 s | 6 | 0.31 s | 0.34 s | 0.30 s | 6 |
| new relationship | 0.19 s | 0.22 s | 0.17 s | 12 | 0.40 s | 0.47 s | 0.28 s | 12 |
| move to another folder | 0.17 s | 0.23 s | 0.17 s | 10 | 0.27 s | 0.27 s | 0.30 s | 9 |
| duplicate of an element | 0.18 s | 0.20 s | 0.16 s | 7 | 0.30 s | 0.33 s | 0.28 s | 7 |
| compound of ten renames | 0.29 s | 0.65 s | 0.26 s | 23 | 0.37 s | 0.42 s | 0.38 s | 23 |
| delete of the element with the most relationships (17; 13) | 0.44 s | 0.79 s | 0.95 s | 15 | 0.46 s | 0.51 s | 1.16 s | 15 |
| addComponents of one object | 0.22 s | 0.27 s | 0.19 s | 9 | 0.30 s | 0.36 s | 0.27 s | 9 |
| setBounds of one object | 0.17 s | 0.19 s | 0.17 s | 5 | 0.26 s | 0.30 s | 0.26 s | 5 |
| reparentComponents of one object into another | 0.19 s | 0.21 s | 0.20 s | 9 | 0.24 s | 0.27 s | 0.27 s | 9 |
| reorderComponents of one object to the back | 0.19 s | 0.20 s | 0.18 s | 6 | 0.29 s | 0.35 s | 0.27 s | 6 |
| a new relationship with its connection (compound) | 0.29 s | 0.38 s | 0.23 s | 21 | 0.39 s | 0.43 s | 0.30 s | 20 |
| setBendpoints of one connection | 0.22 s | 0.25 s | 0.20 s | 5 | 0.28 s | 0.31 s | 0.26 s | 5 |
| reconnect to an object of another element | 0.33 s | 0.36 s | 0.26 s | 43 | 0.39 s | 0.44 s | 0.33 s | 37 |
| invertRelationships of one relationship | 0.27 s | 0.34 s | 0.24 s | 29 | 0.34 s | 0.37 s | 0.30 s | 29 |
| setArmSettings of the model | 0.23 s | 0.28 s | 0.21 s | 4 | 0.29 s | 0.30 s | 0.27 s | 4 |
| setConnectionRouter of the view | 0.18 s | 0.20 s | 0.18 s | 5 | 0.28 s | 0.34 s | 0.26 s | 5 |
| setFormat of one object | 0.24 s | 0.34 s | 0.22 s | 6 | 0.32 s | 0.35 s | 0.30 s | 6 |
| compound of setFormat of ten objects | — | — | — | — | 0.43 s | 0.54 s | 0.44 s | 33 |
| setLabelExpression of one object | 0.19 s | 0.22 s | 0.18 s | 6 | 0.35 s | 0.36 s | 0.32 s | 6 |
| setAppearanceDefaults of the model | 0.22 s | 0.29 s | 0.20 s | 4 | 0.32 s | 0.34 s | 0.29 s | 4 |
| delete from the view of its first object | 0.26 s | 0.33 s | 0.38 s | 10 | 0.32 s | 0.38 s | 0.34 s | 6 |
| duplicate of a view (37 objects, 28 connections; 42, 42) | 1.36 s | 1.54 s | 0.45 s | 11 | 1.84 s | 2.01 s | 0.60 s | 9 |
| **snapshot read of a view (a read)** | 0.10 s | 0.13 s | — | — | 0.13 s | 0.13 s | — | — |
| **paste of one object into its view** | 0.34 s | 0.35 s | 0.23 s | 21 | 0.46 s | 0.49 s | 0.33 s | 19 |
| **paste of a view into itself, copies** | 2.15 s | 2.26 s | 0.74 s | 24 | 2.79 s | 3.30 s | 0.84 s | 25 |
| **paste of a view into an empty view, references** | 1.39 s | 1.51 s | 0.54 s | 13 | 1.60 s | 1.84 s | 0.53 s | 13 |

## Findings

- **A paste of one object meets the budget** on both models (0.34 s and 0.46 s), and so does its inverse. It makes 19 to 21 calls: the reads of the snapshot's facts (the concepts, the view's contents, the folders), the restore of the copy, and the checks of `addComponents`.
- **The snapshot read** takes 0.10 s to 0.13 s for the largest view, far within the 2 s of a view.
- **A paste of a whole view is over the budget,** as the duplicate of a view is, which the user accepted on 2026-10-12 for writes that add many triples:
  - as references, 1.39 s and 1.60 s, a little more than the duplicate of the same view, which writes the same components;
  - as copies, 2.15 s and 2.79 s, since it writes the copied concepts too, about twice the triples.

  Nearly all of it is HealthyData's: the calls take 2.12 s of the 2.15 s, and the transaction validates the large insert, which every write validates twice (the writes that add many triples, accepted over the budget: the [ADR index](../adr/README.md#other-decisions), "The mutation budget").
- **The overlay read every new resource of the paste:** in the first runs (2026-10-15), a paste of a view as copies made 82 calls on Archisurance and 144 to 150 on the large model, 58 of them reads of a new concept or what it holds, which the searches of `addComponents` asked the overlay for. `apply` now takes the subjects that a change creates, so a paste makes 24 and 25 calls. The duration hardly changed (2.12 s to 2.15 s on Archisurance), since the reads were short beside the validation of the write.
- **The other operations** take what they took in iteration 13, within the variation between runs. The p95 of a rename on Archisurance (1.25 s) is the first of the run, before the caches are warm, as before.

## Generate View, workset 5

One run on 2026-10-16 (`pnpm measure:mutations`, on a clean smoke stack), with the app-api and web of workset 5 and HealthyData `main` `a7c0f3a`. The machine had less to do beside it than in the run above, so every operation took less.

| Operation | Archisurance | p95 | Inverse | Calls | Large model | p95 | Inverse | Calls |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| rename | 0.13 s | 0.73 s | 0.12 s | 5 | 0.18 s | 0.27 s | 0.20 s | 5 |
| **generateView for the element with the most relationships (17; 13), every connection** | 0.75 s | 0.97 s | 0.26 s | 19 | 0.67 s | 0.69 s | 0.34 s | 19 |
| duplicate of a view (37 objects, 28 connections; 42, 42) | 0.97 s | 1.07 s | 0.34 s | 11 | 1.12 s | 1.18 s | 0.37 s | 9 |
| paste of one object into its view | 0.19 s | 0.25 s | 0.14 s | 21 | 0.30 s | 0.31 s | 0.20 s | 19 |
| paste of a view into itself, copies | 1.40 s | 1.64 s | 0.55 s | 24 | 1.99 s | 2.18 s | 0.65 s | 25 |
| paste of a view into an empty view, references | 0.90 s | 1.06 s | 0.34 s | 13 | 1.07 s | 1.20 s | 0.40 s | 13 |

- **Generate View meets the budget** on both models: 0.75 s and 0.67 s for a view of the element with the most relationships with every connection. It reads in 19 calls (the elements, the relationships at three steps, the classes of their ends, the model's appearance defaults, and the folder), and ELK lays the view out in a few milliseconds.
- **The writes that add many triples** stay where they were against each other: the paste of a whole view as copies over the budget, as references just at it, and the duplicate of a view around it. The user accepted these on 2026-10-12 and 2026-10-16.

## The acceptance, workset 9

One run on 2026-10-16 (`pnpm measure:mutations`, on a clean smoke stack), with the app-api and web of workset 9 and HealthyData `main` `a7c0f3a`. The measurement now reads every generated view before its inverse and stops when two of its objects overlap.

| Operation | Archisurance | p95 | Inverse | Calls | Large model | p95 | Inverse | Calls |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| rename | 0.11 s | 0.89 s | 0.11 s | 5 | 0.25 s | 0.38 s | 0.24 s | 5 |
| compound of ten renames, as a Replace All of ten matches | 0.21 s | 0.52 s | 0.19 s | 23 | 0.28 s | 0.29 s | 0.27 s | 23 |
| **generateView for the element with the most relationships (17; 13), every connection** | 0.73 s | 0.94 s | 0.27 s | 19 | 0.74 s | 0.76 s | 0.39 s | 19 |
| duplicate of a view (37 objects, 28 connections; 42, 42) | 1.07 s | 1.63 s | 0.41 s | 11 | 1.30 s | 1.40 s | 0.43 s | 9 |
| snapshot read of a view (a read) | 0.10 s | 0.11 s | — | — | 0.09 s | 0.10 s | — | — |
| paste of one object into its view | 0.32 s | 0.39 s | 0.21 s | 21 | 0.38 s | 0.41 s | 0.25 s | 19 |
| paste of a view into itself, copies | 2.10 s | 2.57 s | 0.75 s | 24 | 2.43 s | 2.72 s | 0.76 s | 25 |
| paste of a view into an empty view, references | 1.15 s | 1.69 s | 0.41 s | 13 | 1.51 s | 1.54 s | 0.55 s | 13 |

- **No generated view has two objects that overlap:** the views of the element with the most relationships, with every connection, have 16 objects on Archisurance and 14 on the large model, in each of the 10 and 5 runs.
- **A Replace All is a compound of renames,** which the compound of ten renames measures: 0.21 s and 0.28 s, within the budget. A Replace All in the model tree reads the matches, their versions, and their names again before it (the find read twice, 27 calls each, and the versions); in a view, the versions and the view.
- **The rest** is as in the runs above, within the variation between runs: the operations on one object within the budget, the writes that add many triples over it as the user accepted.
