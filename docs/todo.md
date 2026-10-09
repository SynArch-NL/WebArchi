# Todo

The single source for the current state of work. Updated at the start and end of every workset (see `AGENTS.md`). To resume after an interruption: read this file, check `git status`, and continue with the next step.

Last updated: 2026-10-09

## Current

- **Iteration:** follow-up of iteration 4, after its merge in pull request [#5](https://github.com/SynArch-NL/WebArchi/pull/5) (`bb70da0`, 2026-10-09)
- **Branch:** `iteration04`, brought up to `main` at `c742718` (the merge of follow-up pull request [#6](https://github.com/SynArch-NL/WebArchi/pull/6)); pull request [#7](https://github.com/SynArch-NL/WebArchi/pull/7) for F6
- **HealthyData:** the user approved the improvements that the measurements call for, including a look at database indexes (2026-10-09). They are done on HealthyData branches with their own pull requests, as `AGENTS.md` describes.

## Worksets of iteration 4

All commit summaries are in [commit-summaries/](commit-summaries/).

| # | Workset | Status | Commit summary |
| --- | --- | --- | --- |
| 1 | Refine iteration 4 into worksets (HealthyData limits and routes, mapping questions, order, open decisions) | done | `commit-summary-iteration04-refinement.md` |
| 2 | ADR-0007: the RDF mapping of models: IRIs with model scope per kind (model, folder, concept, profile, view, diagram component, and the objects without an Archi ID: bounds, bendpoints, properties, features, metadata entries), which predicates (`am:` for concepts, a generated `mdl:` vocabulary for the tool structure, derived from `METAMODEL_CLASSES`), explicit order, defaults left out, delegated features not stored, provenance, images (decision K), and an estimate of the triples per model | done | `commit-summary-iteration04-mapping-adr.md` |
| 3 | Generator and assets: the `mdl:` vocabulary of the tool structure and the SHACL shapes of model data, generated; the installer installs them; tests validate mapped models with `shacl-engine` as HealthyData does | done | `commit-summary-iteration04-mapping-assets.md` |
| 4 | New isomorphic package `packages/model-rdf`: `modelToTriples` and `triplesToModel`, no HealthyData; round trips of all reference models, the kitchen sink, generated models (fast-check), and the large model with `compareModels`; triple counts per model | done | `commit-summary-iteration04-model-rdf.md` (and the fix `commit-summary-iteration04-string-shapes.md`) |
| 5 | App-api storage layer: HealthyData client for atomic writes (`POST /triples/transaction` with the mutation token in the app-api configuration only, or `POST /triples/batch` all-or-nothing) and for reading all subjects of one model; the request body limit of the WebArchi stacks raised so that one model is one atomic write; a capacity check against the triple limit before writing | done | `commit-summary-iteration04-storage-layer.md` |
| 5a | Images as SVG text (decision K revised by the user: SVG images as `xsd:string`, raster images as `xsd:hexBinary`), and HealthyData `main` `993c2da` taken over (PR #20: large values, error codes) | done | `commit-summary-iteration04-svg-images.md` |
| 6 | `POST /api/models/import`: load (`loadArchimateFile`), refuse a file with model-checker problems, map, write atomically with provenance (`prov:wasAttributedTo`, `prov:generatedAtTime`); the result holds the model ID, the counts, the warnings, and the check report; reason codes for an invalid file, a model above the capacity, and HealthyData's validation errors | done | `commit-summary-iteration04-model-import.md` |
| 7 | `GET /api/models` and `GET /api/models/:id/export`: read a model back from OneDB and write it as `.archimate`; GET routes stay free of side effects | done | `commit-summary-iteration04-model-export.md` |
| 8 | Smoke test on `webarchi-smoke`: import, export, and round trip of Archisurance and the kitchen sink, canonically equal | done | `commit-summary-iteration04-model-smoke.md` |
| 9 | Installation profile `demo`: Archisurance through the same mapping, under the fixed model ID `demo-archisurance`; idempotent, stale triples replaced together with stale assets; the smoke stack installs `demo` | done | `commit-summary-iteration04-demo-profile.md` |
| 10 | Measurements on `webarchi-smoke`: triples per model (Archisurance, kitchen sink, large model), import duration, the duration of one small mutation through `/triples/transaction` at 0, 50k, 150k, and 250k triples, and the behaviour at the SHACL limit; HealthyData `main` `45f1402` taken over (pull request #21: batches above 21,845 triples) | done | `commit-summary-iteration04-measurements.md`, report `measurements/iteration04-storage.md` |
| 11 | ADRs for decisions A (diagram storage), B (current state with provenance), and E (models per dataset) on the measurements, with concrete budgets in the development agreements §9 | done (ADRs proposed, for the user to accept) | `commit-summary-iteration04-storage-decisions.md` |
| 12 | Iteration close: plan update, acceptance, full smoke suite, pull request with GitHub review | done up to the merge: plan, acceptance, smoke suite 22/22, pull request #5 reviewed and fixed; the merge is the user's | `commit-summary-iteration04-close.md`, `commit-summary-iteration04-review-fixes.md` |

## Follow-up of iteration 4

The user's answers at the iteration close (2026-10-09):

- **ADRs:** ADR-0008, ADR-0009, and ADR-0010 are accepted.
- **HealthyData:** work on the improvements may start, and database indexes should be examined too.
- **Install variants:** `empty` and `demo` become install variants that the user can ask for per stack.
- **Mutation token:** the measurement script may use the smoke stack's fixed mutation token, for now.

| # | Workset | Status | Commit summary |
| --- | --- | --- | --- |
| F1 | ADR-0008 to ADR-0010 accepted; AGENTS.md names the measurement script's use of the smoke token; install variants `empty` and `demo` per stack, kept across updates, with `empty` removing the demo model | done | `commit-summary-iteration04-followup-variants.md` |
| F2 | HealthyData: a configurable heap for the validation worker, one validation per commit, and an index analysis with `EXPLAIN ANALYZE` on a filled dataset, with the indexes it calls for; its own pull request | done: HealthyData pull request #22 (`e2fc7be`) | HealthyData `docs/commits/2026-10-09-validation-performance.md` (summarised in `commit-summary-iteration04-followup-capacity.md`) |
| F3 | WebArchi on the new HealthyData `main`: the capacity check against the budget of ADR-0010, the measurements again, and the budgets updated | done | `commit-summary-iteration04-followup-capacity.md` |
| F4 | HealthyData: an analysis of incremental validation (only the subjects that a write touches, and what depends on them), then an implementation if it can keep SHACL's guarantee; the stacks enable it with a worker heap of 2048 MB, and the measurements, budgets, and ADR-0010 are updated | done: HealthyData pull requests #23 (`94b4380`) and #24 (`a896b3c`) | `commit-summary-iteration04-followup-incremental.md` |
| F5 | Follow-up pull request from `iteration04` to `main`, with a GitHub review and its fixes | done: pull request #6 reviewed (8 findings), fixed, and merged by the user (`c742718`) | `commit-summary-iteration04-followup-review-fixes.md` |
| F6 | The capacity budget of ADR-0010 raised to 200,000 triples (the user's decision, 2026-10-09), with the large measurement again | done up to the merge: pull request #7 reviewed (5 findings) and fixed; the merge is the user's | `commit-summary-iteration04-followup-budget.md`, `commit-summary-iteration04-followup-budget-review-fixes.md` |

## Waiting for the user

- **Merge of pull request #7:** after green CI, by the user or on the user's explicit request.

## Next step

After the merge of pull request #7, start iteration 5 (read models and model library) from `docs/development-plan.md`, on a branch that the user asks for.

## Decisions taken

| Decision | Outcome | Record |
| --- | --- | --- |
| A | Diagrams stored as triples, as ADR-0007 maps them | [ADR-0008](adr/0008-diagram-storage.md) |
| B | The current state with provenance as the last change; no history in the validated dataset | [ADR-0009](adr/0009-current-state-with-provenance.md) |
| E | Several models per dataset within a capacity budget of 200,000 triples (raised from 120,000 by the user on 2026-10-09); option 1 stays since HealthyData validates incrementally | [ADR-0010](adr/0010-models-per-dataset.md) |
| D | Relationship rules as data in OneDB, enforced in the app-api | [ADR-0003](adr/0003-relationship-rules-as-data.md) |
| NS | Own vocabularies `am:` and `mdl:` under `https://synarch.nl/ns/`, aligned to `purl.org/archimate`; instance base configurable, default `https://synarch.nl/id/` | [ADR-0005](adr/0005-rdf-namespaces.md) |
| K | Images in OneDB, at most 2 MiB each: SVG images as their SVG source (`xsd:string`), other images as `xsd:hexBinary`; new images preferably SVG (revised by the user on 2026-10-09) | [ADR-0007](adr/0007-rdf-mapping-of-models.md) |
| R | Hybrid kitchen sink model: written by the agent, opened, checked, and saved again by the user in Archi 5.x desktop | development plan §5, iteration 3 |
| I | Commit summaries in `docs/commit-summaries/` | [ADR-0004](adr/0004-commit-summaries-folder.md) |

## Backlog

Known follow-up work from earlier commit summaries, not yet scheduled in an iteration:

- Branch protection for `main` in GitHub (pull request required, CI green).
- Switch to Node 26 LTS once it is available; Node 25+ no longer ships corepack (ADR-0002).
- Add knip and Renovate with the first shared packages.
- Decide the licence of WebArchi itself.
- Check the licence terms of the Open Group XSDs before redistribution (iteration 17).
- The `xsd:string` bug of rdf-validation 0.1.1 is reported upstream (2026-10-09, with the user's approval): issue [rdf-ext/rdf-validation#17](https://github.com/rdf-ext/rdf-validation/issues/17) and pull request [rdf-ext/rdf-validation#18](https://github.com/rdf-ext/rdf-validation/pull/18), from the fork `SynArch-NL/rdf-validation`. Follow them; return to `sh:datatype xsd:string` once a fixed release reaches shacl-engine and HealthyData (`commit-summary-iteration04-string-shapes.md`, analysis in `commit-summary-iteration04-rdf-validation-analysis.md`).
- Before the editing iterations (iteration 9): under the install variant `demo`, every update restores the demo model to the file, so edits to it would not survive an update. Decide then whether the demo model is installed only when it is missing, or stays a fixture (`commit-summary-iteration04-followup-review-fixes.md`).
- HealthyData accepts inserts through `POST /triples` and `POST /triples/batch` without the mutation token; only `POST /triples/transaction` requires it. The stacks listen on `127.0.0.1` only; production hosting (iteration 22) has to close this, generically in HealthyData or in the network.
