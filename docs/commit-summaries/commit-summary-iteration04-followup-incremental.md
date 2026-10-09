# Commit summary: follow-up of iteration 4, incremental validation (HealthyData `a896b3c`)

## Scope

Workset F4 of the follow-up of iteration 4:

- **HealthyData:** incremental SHACL validation, done with the user's approval in two pull requests and merged through GitHub.
- **WebArchi:** the stacks enable it, the measurements ran again, and the budgets and ADR-0010 are updated.

## HealthyData pull requests #23 and #24

**Pull request #23** (`94b4380`, commits `f6a8b61`, `cb6eb6b`, `a7adc87`), with the Dutch commit note `docs/commits/2026-10-09-incremental-validation.md` and the design in `docs/architecture/incrementele-validatie.md`. With `SHACL_INCREMENTAL_VALIDATION=true`, a write no longer validates the whole dataset:

- **Read patterns:** the shapes determine what the validation of a focus node can read, as path steps followed by a read predicate. For example, `sh:class` reads the type, nested shapes read their own patterns, and `sh:targetObjectsOf` reads the incoming triples.
- **Affected focus nodes:** the subjects of the changed triples, plus the nodes that a pattern reaches when it is walked back from a changed triple.
- **Subgraph:** the triples of those nodes and what their patterns reach. The worker validates it against the known shapes, per shape only the affected targets, with every result that follows from them.
- **Full fallback:**
  - for shapes that are unknown or changed, as a fingerprint in the database shows (the count and highest ID of the shape triples);
  - for a write that touches shapes, lists, or `rdfs:subClassOf`;
  - for shapes with unbounded paths.
- **Default:** the setting is off, so other consumers of HealthyData see no change.
- **Proof:**
  - a randomized equivalence test of 3,000 cases with 17 shape templates: the incremental validation (written and planned) must give exactly the errors of the full one;
  - eleven deliberately broken variants of the analysis and the engine all made it fail;
  - the test also found a real bug in the first design: results of nested shapes name the value node as their focus node. That bug is the reason for the per-shape targeted validation in the worker.
- **Tests:** 204 HealthyData tests passed against a temporary PostgreSQL 16.

**Pull request #24** (`a896b3c`, commit `b2811b0`), with the note `docs/commits/2026-10-09-incremental-triple-limit.md`. An incremental validation does not read the whole dataset, so it did not see `SHACL_MAX_DATA_TRIPLES`. It now counts the stored triples, and a dry run counts the dataset that the change would give. Above the limit it refuses with `ValidationResourceLimit`, as a full validation does.

Both pull requests have a "Claude review" comment review on GitHub, without open findings.

## Main changes in WebArchi

- **Stacks** (`infra/docker/docker-compose.test.yml`, `infra/docker/docker-compose.preview.yml`): HealthyData runs with:
  - `SHACL_INCREMENTAL_VALIDATION: 'true'`;
  - `SHACL_WORKER_MAX_OLD_GENERATION_MB: 2048`. A full validation still happens in the audit, in the first write after a start, and when the shapes change. With the default heap of 512 MB, it ran out of memory at about 160,000 triples.
- **Measurements:** a second addendum in `docs/measurements/iteration04-storage.md`.
- **Development agreements:**
  - the validation row of the storage limits (§3) describes incremental validation and the heap;
  - in the budgets of §9, the editor mutation budget is met, the import budget holds at every dataset size, and the capacity budget explains its relation to the heap.
- **ADR-0010:** the revisit condition is met. The cost of a write no longer depends on the other models, so option 1 stays.
- **Development plan:** iteration 5 inherits the results of the follow-up.
- **`docs/todo.md`:** F4 is done.

No application code changed: the app-api uses the same HealthyData API, and the capacity budget of 120,000 triples stays as ADR-0010 accepted it.

## Validation

All stack tests use HealthyData `main` `a896b3c` (`pnpm healthydata:check`: OK for the smoke stack). `GET /validation/capabilities` reports `incrementalValidation: true` and `workerMaxOldGenerationMb: 2048`.

- `pnpm check`: exit 0 (610 unit and contract tests, plus the performance budgets).
- **Smoke suite** on a clean smoke stack: `pnpm smoke:integration` passes all 22 steps. The import of Archisurance takes 1.6 s.
- **`pnpm measure:storage fill`** on a clean smoke stack:

  | Dataset | Change (dry run + commit) | Audit (full) |
  | ---: | ---: | ---: |
  | 31,252 | 37 + 41 ms | 0.7 s |
  | 147,201 | 69 + 72 ms | 7.2 s |
  | 248,980 | 82 + 86 ms | 10.9 s |

  - The import of Archisurance takes 1.6–2.0 s at every size.
  - The import at the limit is refused with 507 `DatasetFull`.
  - With the heap of 512 MB, the audit at 248,980 triples failed with 503 (out of memory). With 2048 MB the HealthyData container used about 1.5 GB.
- **`pnpm measure:storage large`** on a clean smoke stack:
  - the models of 197,051 and 138,545 triples, and the large model of iteration 3, are refused with 413 `ModelAboveCapacity`;
  - the model of 99,634 triples imports in 26.1 s (23.7 s in an earlier run with the heap of 512 MB, 19.1 s with full validation) and exports in 2.4 s;
  - a rename in it takes 92 ms (dry run) plus 75 ms (commit), and the audit afterwards 5.0 s.
- The smoke stack was rebuilt clean afterwards.
- **Preview:** `pnpm stack:preview:update` rolls out HealthyData `a896b3c` with the new settings. The data and the install variant are kept.

## Limitations and follow-up

- **Capacity budget:** it stays at 120,000 triples, although full validations now fit up to 250,000. Raising it is the user's decision (ADR-0010).
- **Assumption of incremental validation:** the stored dataset conforms. SQL writes outside the HealthyData API could break that. `POST /validation/dataset` still validates in full.
- **Cost of a full validation:** the first write after a HealthyData start validates in full, to learn the shapes. At 250,000 triples that takes about 11 s, within the mutation timeout of 30 s.
- **Import of a large new model:** a model of 99,634 triples imports more slowly than with full validation (24–26 s against 19 s), because its subgraph is as large as the model itself. Imports have no budget of 1 s, and there is room: the app-api allows a write 120 s (`HEALTHYDATA_WRITE_TIMEOUT_MS`), and HealthyData's 30 s apply to the validation alone. Building the subgraph in fewer queries is possible follow-up work in HealthyData.
