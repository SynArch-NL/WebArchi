# Todo

The single source for the current state of work. Updated at the start and end of every workset (see `AGENTS.md`). To resume after an interruption: read this file, check `git status`, and continue with the next step.

Last updated: 2026-10-09

## Current

- **Iteration:** 4, RDF mapping and storage spike (decisions A, B, and E) ([development-plan.md](development-plan.md) §4)
- **Branch:** `iteration04` (from `main` at `92886d7`, after the merge of iteration 3 in pull request #4)
- **Pull request:** [#5](https://github.com/SynArch-NL/WebArchi/pull/5), reviewed (Claude review, 11 findings; 9 fixed in `commit-summary-iteration04-review-fixes.md`)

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

## Waiting for the user

- The merge of pull request #5 (iteration 4), with green CI.
- Whether the measurement script may use the smoke stack's fixed mutation token (review finding 11). If yes, AGENTS.md names that use; if not, the script measures changes another way. Default until then: the script stays as it is; it only runs on the smoke stack, by hand.
- Whether to accept ADR-0008 (A: diagrams as triples), ADR-0009 (B: current state with provenance as the last change, no history in the dataset), and ADR-0010 (E: several models per dataset within 120,000 triples, revisited before the editing iterations, from iteration 9). They have the status `Proposed`. Default until then: the code keeps working as these ADRs describe, because it already does. Ask at the iteration close.
- Whether the preview installs the profile `demo` (Archisurance as `demo-archisurance`). Default until then: the preview stays `empty`; the smoke stack installs `demo`. Ask at the iteration close.
- Whether to start generic HealthyData improvements that the measurements call for ([measurements/iteration04-storage.md](measurements/iteration04-storage.md)): a configurable heap for the validation worker (now 512 MB, which limits a dataset to about 160,000 triples), one validation per commit instead of two, and incremental validation of the touched subjects (a small change now costs 2.4 s next to the profile and 24.8 s at 147,000 triples). Each needs the user's approval before any work in HealthyData. Default until then: no HealthyData work; the ADRs of workset 11 take the current behaviour as given. Ask at the iteration close.

## Next step

The check-in with the user at the close of iteration 4:

- The merge of pull request #5, only by the user or on their request, with green CI.
- The proposed ADR-0008, ADR-0009, and ADR-0010.
- The preview profile `demo`.
- The HealthyData improvements.
- The mutation token of the measurement script.

After the merge, iteration 5 (read models and model library) starts on a new branch, once the user asks for it.

## Decisions taken

| Decision | Outcome | Record |
| --- | --- | --- |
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
- HealthyData accepts inserts through `POST /triples` and `POST /triples/batch` without the mutation token; only `POST /triples/transaction` requires it. The stacks listen on `127.0.0.1` only; production hosting (iteration 22) has to close this, generically in HealthyData or in the network.
