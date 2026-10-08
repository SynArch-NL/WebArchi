# Todo

The single source for the current state of work. Updated at the start and end of every workset (see `AGENTS.md`). To resume after an interruption: read this file, check `git status`, and continue with the next step.

Last updated: 2026-10-08

## Current

- **Iteration:** 4, RDF mapping and storage spike (decisions A, B, and E) ([development-plan.md](development-plan.md) §4)
- **Branch:** `iteration04` (from `main` at `92886d7`, after the merge of iteration 3 in pull request #4)
- **Pull request:** not yet opened

## Worksets of iteration 4

All commit summaries are in [commit-summaries/](commit-summaries/).

| # | Workset | Status | Commit summary |
| --- | --- | --- | --- |
| 1 | Refine iteration 4 into worksets (HealthyData limits and routes, mapping questions, order, open decisions) | done | `commit-summary-iteration04-refinement.md` |
| 2 | ADR-0007: the RDF mapping of models: IRIs with model scope per kind (model, folder, concept, profile, view, diagram component, and the objects without an Archi ID: bounds, bendpoints, properties, features, metadata entries), which predicates (`am:` for concepts, a generated `mdl:` vocabulary for the tool structure, derived from `METAMODEL_CLASSES`), explicit order, defaults left out, delegated features not stored, provenance, images (decision K), and an estimate of the triples per model | todo | |
| 3 | Generator and assets: the `mdl:` vocabulary of the tool structure and the SHACL shapes of model data, generated; the installer installs them; tests validate mapped models with `shacl-engine` as HealthyData does | todo | |
| 4 | New isomorphic package `packages/model-rdf`: `modelToTriples` and `triplesToModel`, no HealthyData; round trips of all reference models, the kitchen sink, generated models (fast-check), and the large model with `compareModels`; triple counts per model | todo | |
| 5 | App-api storage layer: HealthyData client for atomic writes (`POST /triples/transaction` with the mutation token in the app-api configuration only, or `POST /triples/batch` all-or-nothing) and for reading all subjects of one model; the request body limit of the WebArchi stacks raised so that one model is one atomic write; a capacity check against the triple limit before writing | todo | |
| 6 | `POST /api/models/import`: load (`loadArchimateFile`), refuse a file with model-checker problems, map, write atomically with provenance (`prov:wasAttributedTo`, `prov:generatedAtTime`); the result holds the model ID, the counts, the warnings, and the check report; reason codes for an invalid file, a model above the capacity, and HealthyData's validation errors | todo | |
| 7 | `GET /api/models` and `GET /api/models/:id/export`: read a model back from OneDB and write it as `.archimate`; GET routes stay free of side effects | todo | |
| 8 | Smoke test on `webarchi-smoke`: import, export, and round trip of Archisurance and the kitchen sink, canonically equal | todo | |
| 9 | Installation profile `demo`: Archisurance through the same mapping | todo | |
| 10 | Measurements on `webarchi-smoke`: triples per model (Archisurance, kitchen sink, large model), import duration, the duration of one small mutation through `/triples/transaction` at 0, 50k, 150k, and 250k triples, and the behaviour at the SHACL limit | todo | |
| 11 | ADRs for decisions A (diagram storage), B (current state with provenance), and E (models per dataset) on the measurements, with concrete budgets in the development agreements §9 | todo | |
| 12 | Iteration close: plan update, acceptance, full smoke suite, pull request with GitHub review | todo | |

## Waiting for the user

- **Decision K for this iteration (images):** the kitchen sink and `model_zipped` contain images. Options:
  1. store images in OneDB as `xsd:hexBinary` resources, with a size limit per image;
  2. keep K deferred: the import keeps the image paths, the export writes no images, and the import reports the images it does not store.

  Recommendation: 1. It keeps OneDB the only storage, `xsd:hexBinary` is one of HealthyData's datatypes, and the round trip stays lossless. The cost is about twice the image size per request, within the raised body limit. This is needed before workset 2 decides the mapping of images.

## Next step

Workset 2: write ADR-0007, the RDF mapping of models. Start from ADR-0005 and ADR-0006 (`am:` for concepts, `mdl:model`, `mdl:archiId`), the identity rules of the development agreements §6 (`<SEMANTIC_BASE_IRI>model/<modelId>/<kind>/<archiId>`), and HealthyData's storage contract. Derive the tool predicates from `METAMODEL_CLASSES`, as the parser and serialiser do, and estimate the triples of Archisurance, the kitchen sink, and the large model under the chosen mapping.

## Decisions taken

| Decision | Outcome | Record |
| --- | --- | --- |
| D | Relationship rules as data in OneDB, enforced in the app-api | [ADR-0003](adr/0003-relationship-rules-as-data.md) |
| NS | Own vocabularies `am:` and `mdl:` under `https://synarch.nl/ns/`, aligned to `purl.org/archimate`; instance base configurable, default `https://synarch.nl/id/` | [ADR-0005](adr/0005-rdf-namespaces.md) |
| R | Hybrid kitchen sink model: written by the agent, opened, checked, and saved again by the user in Archi 5.x desktop | development plan §5, iteration 3 |
| I | Commit summaries in `docs/commit-summaries/` | [ADR-0004](adr/0004-commit-summaries-folder.md) |

## Backlog

Known follow-up work from earlier commit summaries, not yet scheduled in an iteration:

- Branch protection for `main` in GitHub (pull request required, CI green).
- Switch to Node 26 LTS once it is available; Node 25+ no longer ships corepack (ADR-0002).
- Add knip and Renovate with the first shared packages.
- Decide the licence of WebArchi itself.
- Check the licence terms of the Open Group XSDs before redistribution (iteration 17).
- HealthyData accepts inserts through `POST /triples` and `POST /triples/batch` without the mutation token; only `POST /triples/transaction` requires it. The stacks listen on `127.0.0.1` only; production hosting (iteration 22) has to close this, generically in HealthyData or in the network.
